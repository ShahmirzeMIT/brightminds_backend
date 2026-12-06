import type { CreateStudentInput, Paginated, Student, UserProfile } from '@brightminds/shared';
import { audit } from '../../security/audit';
import { can } from '../../security/permissions';
import { assertStudentAccess } from '../../security/ownership';
import { collectionOf } from '../../config/firebase';
import { ApiError } from '../../utils/api-error';
import { studentsRepository as repo } from './students.repository';

type StudentDoc = Student & { teacherIds?: string[]; userId?: string };
const stripPrivate = ({ teacherIds: _t, userId, ...s }: StudentDoc) => ({ ...s, hasLogin: !!userId }) as Student;
const page = (items: StudentDoc[], total: number, p: number, limit: number): Paginated<Student> =>
  ({ items: items.map(stripPrivate), pagination: { page: p, limit, total, totalPages: Math.ceil(total / limit) } });

/** A login email may belong to one child only (it decides whose account a sign-in becomes). */
async function assertEmailFree(email: string | undefined, selfId?: string) {
  if (!email) return;
  if ((await repo.findByEmail(email)).some((x) => x.id !== selfId)) throw new ApiError(409, 'EMAIL_IN_USE', 'This email is already used by another student');
  const user = await collectionOf('users').where('email', '==', email).limit(1).get();
  if (!user.empty && user.docs[0].data().studentId !== selfId) throw new ApiError(409, 'EMAIL_IN_USE', 'This email already belongs to another account');
}
const empty = (page: number, limit: number): Paginated<Student> => ({ items: [], pagination: { page, limit, total: 0, totalPages: 0 } });

export const studentsService = {
  async create(user: UserProfile, input: CreateStudentInput) {
    await assertEmailFree(input.email);
    // parentId is ALWAYS the authenticated parent; never taken from the body.
    const s = await repo.create({ ...input, parentId: user.id, status: 'active' }, user.id);
    await audit(user.id, 'student.created', { type: 'student', id: s.id });
    return stripPrivate(s);
  },
  async list(user: UserProfile, p: number, limit: number): Promise<Paginated<Student>> {
    if (user.role === 'STUDENT') { // a student sees exactly their own record
      const self = user.studentId ? await repo.get(user.studentId) : null;
      return self ? page([self], 1, 1, limit) : empty(1, limit);
    }
    // Center-scoped lists arrive with the centers module; until then: an empty list, never everything.
    if (user.role === 'CENTER_MANAGER') return empty(p, limit);
    const scope = user.role === 'TEACHER' ? { teacherId: user.id } : can(user.role, 'student:list:all') ? {} : { parentId: user.id };
    const { items, total } = await repo.list({ ...scope, page: p, limit });
    return page(items, total, p, limit);
  },
  async get(user: UserProfile, id: string) {
    const s = await repo.get(id);
    assertStudentAccess(user, s);
    return stripPrivate(s as any);
  },
  async update(user: UserProfile, id: string, patch: Partial<CreateStudentInput>) {
    const current = await repo.get(id);
    assertStudentAccess(user, current);
    if (patch.email !== undefined && patch.email !== (current as StudentDoc).email) {
      // Once the child has signed in, the email is bound to that account and can no longer be swapped.
      if ((current as StudentDoc).userId) throw new ApiError(409, 'EMAIL_LOCKED', 'The student already signs in with their email');
      await assertEmailFree(patch.email, id);
    }
    const s = await repo.update(id, patch);
    await audit(user.id, 'student.updated', { type: 'student', id });
    return stripPrivate(s);
  },
};
