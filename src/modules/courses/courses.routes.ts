import { Router } from 'express';
import { createCourseSchema, updateCourseSchema, type Course, type CreateCourseInput, type UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { can } from '../../security/permissions';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { asyncHandler, ok } from '../../utils/http';
import { groupsCol } from '../groups/groups.repository';

const col = () => collectionOf('courses');

/** Courses with live group / student counts (one read of the groups collection, small at school scale). */
async function withCounts(docs: FirebaseFirestore.DocumentSnapshot[]): Promise<Course[]> {
  const groups = (await groupsCol().get()).docs.map((g) => g.data());
  return docs.map((s) => {
    const d = s.data()!;
    const mine = groups.filter((g) => g.courseId === s.id);
    return {
      id: s.id, name: d.name, description: d.description, level: d.level, ageFrom: d.ageFrom, ageTo: d.ageTo,
      durationWeeks: d.durationWeeks, lessonsPerWeek: d.lessonsPerWeek, monthlyFee: d.monthlyFee, color: d.color ?? '#5b4bdb',
      status: d.status ?? 'active', contractTemplate: d.contractTemplate === 'student' ? 'student' as const : 'parent' as const, groupCount: mine.length,
      studentCount: new Set(mine.flatMap((g) => (g.studentIds as string[]) ?? [])).size, createdAt: toIso(d.createdAt),
    };
  }).sort((a, b) => (a.status === b.status ? a.name.localeCompare(b.name) : a.status === 'active' ? -1 : 1));
}

export const coursesService = {
  list: async () => withCounts((await col().get()).docs),
  async create(user: UserProfile, input: CreateCourseInput) {
    const ref = col().doc();
    await ref.set({ ...input, createdBy: user.id, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'course.created', { type: 'course', id: ref.id });
    return (await withCounts([await ref.get()]))[0];
  },
  async update(user: UserProfile, id: string, patch: Partial<CreateCourseInput>) {
    const ref = col().doc(id);
    if (!(await ref.get()).exists) throw ApiError.notFound('Course not found');
    await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'course.updated', { type: 'course', id });
    return (await withCounts([await ref.get()]))[0];
  },
  async remove(user: UserProfile, id: string) {
    const ref = col().doc(id);
    if (!(await ref.get()).exists) throw ApiError.notFound('Course not found');
    // Groups keep running without a course rather than being deleted with it.
    if (!(await groupsCol().where('courseId', '==', id).limit(1).get()).empty) throw ApiError.conflict('Move or archive the groups of this course first');
    await ref.delete();
    await audit(user.id, 'course.deleted', { type: 'course', id });
  },
};

export const coursesRoutes = Router();
coursesRoutes.use(authenticate);
// Fees are financial data: only roles that can see payments get them (teachers never do).
const forViewer = (user: UserProfile, courses: Course[]) => (can(user.role, 'payment:manage') ? courses : courses.map(({ monthlyFee: _fee, ...c }) => c));
coursesRoutes.get('/', requirePermission('course:read'), asyncHandler(async (req, res) => ok(res, forViewer(req.user!, await coursesService.list()))));
coursesRoutes.post('/', requirePermission('course:manage'), validate(createCourseSchema), asyncHandler(async (req, res) => ok(res, await coursesService.create(req.user!, req.body), 'Course created', 201)));
coursesRoutes.patch('/:id', requirePermission('course:manage'), validate(updateCourseSchema), asyncHandler(async (req, res) => ok(res, await coursesService.update(req.user!, req.params.id, req.body))));
coursesRoutes.delete('/:id', requirePermission('course:manage'), asyncHandler(async (req, res) => { await coursesService.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
