import type { Group, StudentBrief } from '@brightminds/shared';
import { db, FieldValue, collectionOf } from '../../config/firebase';
import { toIso } from '../../utils/dates';

export type GroupDoc = Omit<Group, 'teacherName'>;
export const groupsCol = () => collectionOf('groups');
const toGroup = (s: FirebaseFirestore.DocumentSnapshot): GroupDoc => {
  const d = s.data()!;
  return { id: s.id, name: d.name, teacherId: d.teacherId, schedule: d.schedule, courseId: d.courseId || undefined, studentIds: d.studentIds ?? [], createdAt: toIso(d.createdAt) };
};

export const groupsRepository = {
  async get(id: string) { const s = await groupsCol().doc(id).get(); return s.exists ? toGroup(s) : null; },
  async list(teacherId?: string) {
    const q = teacherId ? groupsCol().where('teacherId', '==', teacherId) : groupsCol();
    return (await q.get()).docs.map(toGroup).sort((a, b) => a.name.localeCompare(b.name));
  },
  async listForStudent(studentId: string) {
    return (await groupsCol().where('studentIds', 'array-contains', studentId).get()).docs.map(toGroup);
  },
  async create(data: { name: string; teacherId: string; schedule?: string; courseId?: string }, actorId: string) {
    const ref = groupsCol().doc();
    await ref.set({ ...data, studentIds: [], createdBy: actorId, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    return toGroup(await ref.get());
  },
  async update(id: string, patch: Partial<Pick<GroupDoc, 'name' | 'teacherId' | 'schedule' | 'studentIds' | 'courseId'>>) {
    // An optional field sent empty (key present, value undefined) means "clear it".
    const data: Record<string, unknown> = { ...patch, updatedAt: FieldValue.serverTimestamp() };
    for (const k of ['courseId', 'schedule'] as const) if (k in patch && patch[k] === undefined) data[k] = FieldValue.delete();
    await groupsCol().doc(id).update(data);
    return toGroup(await groupsCol().doc(id).get());
  },
  async remove(id: string) { await groupsCol().doc(id).delete(); },
  async students(ids: string[]): Promise<StudentBrief[]> {
    if (!ids.length) return [];
    const snaps = await db.getAll(...ids.map((i) => collectionOf('students').doc(i)));
    return snaps.filter((s) => s.exists).map((s) => {
      const d = s.data()!;
      return { id: s.id, firstName: d.firstName, lastName: d.lastName, points: d.points ?? 0 };
    }).sort((a, b) => a.firstName.localeCompare(b.firstName));
  },
  /**
   * students.teacherIds is what row-level access checks read. Recompute it from the groups each student
   * belongs to, so it can never drift (a student in two groups of one teacher keeps access when leaving one).
   */
  async syncTeacherIds(studentIds: string[]) {
    for (const sid of new Set(studentIds)) {
      const groups = await this.listForStudent(sid);
      const ref = collectionOf('students').doc(sid);
      if ((await ref.get()).exists) await ref.update({ teacherIds: [...new Set(groups.map((g) => g.teacherId))] });
    }
  },
};
