import type { UserProfile } from '@brightminds/shared';
import { collectionOf } from '../config/firebase';
import { groupsRepository, type GroupDoc } from '../modules/groups/groups.repository';

/** The students a parent or student account may see (their children / themselves). Staff: not applicable. */
export async function ownStudentIds(user: UserProfile): Promise<string[]> {
  if (user.role === 'STUDENT') return user.studentId ? [user.studentId] : [];
  if (user.role === 'PARENT') return (await collectionOf('students').where('parentId', '==', user.id).get()).docs.map((d) => d.id);
  return [];
}

/**
 * Groups whose school data (lessons, tournaments, materials…) this user may read.
 * `null` means "every group" (admins).
 */
export async function visibleGroups(user: UserProfile): Promise<GroupDoc[] | null> {
  if (user.role === 'ADMIN' || user.role === 'SUPER_ADMIN') return null;
  if (user.role === 'TEACHER') return groupsRepository.list(user.id);
  const sids = await ownStudentIds(user);
  const seen = new Map<string, GroupDoc>();
  for (const sid of sids) for (const g of await groupsRepository.listForStudent(sid)) seen.set(g.id, g);
  return [...seen.values()];
}

/** Firestore "in" accepts at most 30 values: query in chunks and merge. */
export async function whereIn(collection: string, field: string, values: string[]) {
  const out: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (let i = 0; i < values.length; i += 30) {
    out.push(...(await collectionOf(collection).where(field, 'in', values.slice(i, i + 30)).get()).docs);
  }
  return out;
}

export const isStaff = (user: UserProfile) => user.role === 'ADMIN' || user.role === 'SUPER_ADMIN';
