import type { Student } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';

type StudentDoc = Student & { teacherIds?: string[] };
const col = () => collectionOf('students');
const toStudent = (s: FirebaseFirestore.DocumentSnapshot): StudentDoc => {
  const d = s.data()!;
  return { id: s.id, ...d, createdAt: d.createdAt?.toDate?.().toISOString() ?? null } as StudentDoc;
};
export const studentsRepository = {
  async get(id: string) { const s = await col().doc(id).get(); return s.exists ? toStudent(s) : null; },
  async create(data: Omit<Student, 'id' | 'createdAt'>, actorId: string) {
    const ref = col().doc();
    await ref.set({ ...data, teacherIds: [], createdBy: actorId, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    return toStudent(await ref.get());
  },
  async update(id: string, data: Partial<Student>) {
    await col().doc(id).update({ ...data, updatedAt: FieldValue.serverTimestamp() });
    return toStudent(await col().doc(id).get());
  },
  /**
   * Scoped lists use a single equality filter and sort in memory, so they need no composite index
   * (the Firebase project is shared; deploying indexes there is risky). Per-family / per-teacher lists are small.
   */
  async list(opts: { parentId?: string; teacherId?: string; page: number; limit: number }) {
    let q: FirebaseFirestore.Query = col();
    if (opts.parentId) q = q.where('parentId', '==', opts.parentId);
    else if (opts.teacherId) q = q.where('teacherIds', 'array-contains', opts.teacherId);
    else { // admin: everything, single-field order (automatic index)
      const total = (await q.count().get()).data().count;
      const snap = await q.orderBy('createdAt', 'desc').offset((opts.page - 1) * opts.limit).limit(opts.limit).get();
      return { items: snap.docs.map(toStudent), total };
    }
    const all = (await q.get()).docs.map(toStudent).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
    return { items: all.slice((opts.page - 1) * opts.limit, opts.page * opts.limit), total: all.length };
  },
  async findByEmail(email: string) {
    return (await col().where('email', '==', email).limit(5).get()).docs.map(toStudent);
  },
};
