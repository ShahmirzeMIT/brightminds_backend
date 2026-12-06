import type { Student, UserProfile } from '@brightminds/shared';
import { ApiError } from '../utils/api-error';

type StudentRef = Pick<Student, 'id' | 'parentId'> & { teacherIds?: string[] };

/** Row-level check: may this authenticated user act on this student? */
export function canAccessStudent(user: UserProfile, student: StudentRef): boolean {
  switch (user.role) {
    case 'SUPER_ADMIN':
    case 'ADMIN':
      return true;
    case 'PARENT':
      return student.parentId === user.id;
    case 'STUDENT':
      return user.studentId === student.id;
    case 'TEACHER':
      return !!student.teacherIds?.includes(user.id);
    default:
      return false; // CENTER_MANAGER scoping arrives with the centers module (Phase 2)
  }
}
export function assertStudentAccess(user: UserProfile, student: StudentRef | null): asserts student is StudentRef {
  // 404 (not 403) for non-owners so existence of other families' children is not revealed.
  if (!student || !canAccessStudent(user, student)) throw ApiError.notFound('Student not found');
}

type GroupRef = { id: string; teacherId: string };
/** Admins manage every group; a teacher only the groups they teach. Others: 404. */
export function canManageGroup(user: UserProfile, group: GroupRef): boolean {
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN') return true;
  return user.role === 'TEACHER' && group.teacherId === user.id;
}
export function assertGroupAccess(user: UserProfile, group: GroupRef | null): asserts group is GroupRef {
  if (!group || !canManageGroup(user, group)) throw ApiError.notFound('Group not found');
}
