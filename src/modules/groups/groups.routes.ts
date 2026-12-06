import { Router } from 'express';
import { createGroupSchema, groupMembersSchema, updateGroupSchema, type CreateGroupInput, type Group, type GroupDetail, type UserProfile } from '@brightminds/shared';
import { collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';
import { teachersService } from '../teachers/teachers.routes';
import { groupsRepository as repo, type GroupDoc } from './groups.repository';

async function assertTeacher(teacherId: string) {
  if (teacherId.startsWith('invite:')) {
    if (!(await collectionOf('teacherInvites').doc(teacherId.slice(7)).get()).exists) throw new ApiError(422, 'INVALID_TEACHER', 'Selected teacher does not exist');
    return;
  }
  const s = await collectionOf('users').doc(teacherId).get();
  // admins can teach groups too (e.g. a teacher promoted to admin keeps their groups)
  if (!s.exists || !['TEACHER', 'ADMIN'].includes(s.data()!.role)) throw new ApiError(422, 'INVALID_TEACHER', 'Selected teacher does not exist');
}
async function assertCourse(courseId?: string) {
  if (courseId && !(await collectionOf('courses').doc(courseId).get()).exists) throw new ApiError(422, 'INVALID_COURSE', 'Selected course does not exist');
}
async function withNames(groups: GroupDoc[]): Promise<Group[]> {
  const names = await teachersService.names(groups.map((g) => g.teacherId));
  return groups.map((g) => ({ ...g, teacherName: names.get(g.teacherId) ?? '—' }));
}

export const groupsService = {
  async list(user: UserProfile) {
    return withNames(await repo.list(user.role === 'TEACHER' ? user.id : undefined));
  },
  async get(user: UserProfile, id: string): Promise<GroupDetail> {
    const g = await repo.get(id);
    assertGroupAccess(user, g);
    const [withName] = await withNames([g as GroupDoc]);
    return { ...withName, students: await repo.students(withName.studentIds) };
  },
  async create(user: UserProfile, input: CreateGroupInput) {
    await assertTeacher(input.teacherId);
    await assertCourse(input.courseId);
    const g = await repo.create(input, user.id);
    await audit(user.id, 'group.created', { type: 'group', id: g.id });
    return (await withNames([g]))[0];
  },
  async update(user: UserProfile, id: string, patch: Partial<CreateGroupInput>) {
    const before = await repo.get(id);
    if (!before) throw ApiError.notFound('Group not found');
    if (patch.teacherId) await assertTeacher(patch.teacherId);
    await assertCourse(patch.courseId);
    const g = await repo.update(id, patch);
    if (patch.teacherId && patch.teacherId !== before.teacherId) await repo.syncTeacherIds(g.studentIds);
    await audit(user.id, 'group.updated', { type: 'group', id });
    return (await withNames([g]))[0];
  },
  async setMembers(user: UserProfile, id: string, studentIds: string[]) {
    const before = await repo.get(id);
    if (!before) throw ApiError.notFound('Group not found');
    const unique = [...new Set(studentIds)];
    const found = await repo.students(unique);
    if (found.length !== unique.length) throw new ApiError(422, 'INVALID_STUDENT', 'One or more students do not exist');
    await repo.update(id, { studentIds: unique });
    await repo.syncTeacherIds([...before.studentIds, ...unique]);
    await audit(user.id, 'group.members', { type: 'group', id }, { count: unique.length });
    return this.get(user, id);
  },
  async remove(user: UserProfile, id: string) {
    const g = await repo.get(id);
    if (!g) throw ApiError.notFound('Group not found');
    await repo.remove(id);
    await repo.syncTeacherIds(g.studentIds);
    await audit(user.id, 'group.deleted', { type: 'group', id });
  },
};

export const groupsRoutes = Router();
groupsRoutes.use(authenticate);
groupsRoutes.get('/', requirePermission('group:read'), asyncHandler(async (req, res) => ok(res, await groupsService.list(req.user!))));
groupsRoutes.get('/:id', requirePermission('group:read'), asyncHandler(async (req, res) => ok(res, await groupsService.get(req.user!, req.params.id))));
groupsRoutes.post('/', requirePermission('group:manage'), validate(createGroupSchema), asyncHandler(async (req, res) => ok(res, await groupsService.create(req.user!, req.body), 'Group created', 201)));
groupsRoutes.patch('/:id', requirePermission('group:manage'), validate(updateGroupSchema), asyncHandler(async (req, res) => ok(res, await groupsService.update(req.user!, req.params.id, req.body))));
groupsRoutes.put('/:id/students', requirePermission('group:manage'), validate(groupMembersSchema), asyncHandler(async (req, res) => ok(res, await groupsService.setMembers(req.user!, req.params.id, req.body.studentIds))));
groupsRoutes.delete('/:id', requirePermission('group:manage'), asyncHandler(async (req, res) => { await groupsService.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
