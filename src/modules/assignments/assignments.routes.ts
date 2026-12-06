import { Router } from 'express';
import { z } from 'zod';
import { createAssignmentSchema, type Assignment, type CreateAssignmentInput, type UserProfile } from '@brightminds/shared';
import { FieldValue } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { assertGroupAccess, assertStudentAccess } from '../../security/ownership';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';
import { groupsRepository } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';
import { studentsRepository } from '../students/students.repository';
import { assignmentsCol, assignmentsRepository, toAssignment } from './assignments.repository';

const newestFirst = (a: Assignment, b: Assignment) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');

export const assignmentsService = {
  async create(user: UserProfile, input: CreateAssignmentInput) {
    const group = await groupsRepository.get(input.groupId);
    assertGroupAccess(user, group);
    const ref = assignmentsCol().doc();
    await ref.set({ ...input, groupName: (group as any).name, createdBy: user.id, completedStudentIds: [], createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'assignment.created', { type: 'assignment', id: ref.id });
    await notificationsService.send(await notificationsService.groupAudience([input.groupId]),
      { type: 'assignment', event: 'assignmentCreated', params: { title: input.title, group: (group as any).name, due: input.dueDate ?? '' },
        title: input.title, body: (group as any).name, link: '/app/assignments' }, user.id);
    return toAssignment(await ref.get());
  },
  async forGroup(user: UserProfile, groupId: string) {
    assertGroupAccess(user, await groupsRepository.get(groupId));
    return (await assignmentsCol().where('groupId', '==', groupId).get()).docs.map(toAssignment).sort(newestFirst);
  },
  async forStudent(user: UserProfile, studentId: string) {
    assertStudentAccess(user, await studentsRepository.get(studentId));
    const groupIds = (await groupsRepository.listForStudent(studentId)).map((g) => g.id).slice(0, 30); // Firestore "in" limit
    if (!groupIds.length) return [];
    return (await assignmentsCol().where('groupId', 'in', groupIds).get()).docs.map(toAssignment).sort(newestFirst);
  },
  async remove(user: UserProfile, id: string) {
    const a = await assignmentsRepository.get(id);
    if (!a) throw ApiError.notFound('Assignment not found');
    assertGroupAccess(user, await groupsRepository.get(a.groupId));
    await assignmentsCol().doc(id).delete();
    await audit(user.id, 'assignment.deleted', { type: 'assignment', id });
  },
};

const listQuery = z.object({ groupId: z.string().min(1).optional(), studentId: z.string().min(1).optional() })
  .refine((q) => !!q.groupId !== !!q.studentId, 'Pass exactly one of groupId or studentId');
export const assignmentsRoutes = Router();
assignmentsRoutes.use(authenticate);
assignmentsRoutes.get('/', requirePermission('assignment:read'), validate(listQuery, 'query'), asyncHandler(async (req, res) => {
  const { groupId, studentId } = req.validatedQuery;
  ok(res, groupId ? await assignmentsService.forGroup(req.user!, groupId) : await assignmentsService.forStudent(req.user!, studentId));
}));
assignmentsRoutes.post('/', requirePermission('assignment:write'), validate(createAssignmentSchema),
  asyncHandler(async (req, res) => ok(res, await assignmentsService.create(req.user!, req.body), 'Assignment created', 201)));
assignmentsRoutes.delete('/:id', requirePermission('assignment:write'),
  asyncHandler(async (req, res) => { await assignmentsService.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
