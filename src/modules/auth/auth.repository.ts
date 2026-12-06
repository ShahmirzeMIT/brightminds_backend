import type { UserProfile } from '@brightminds/shared';
import { db, FieldValue, collectionOf } from '../../config/firebase';
export const authRepository = {
  async findById(uid: string) {
    const s = await collectionOf('users').doc(uid).get();
    return s.exists ? ({ id: s.id, ...s.data() } as UserProfile) : null;
  },
  /** Transactional create: a second call can never overwrite an existing (possibly elevated) profile. */
  async createParent(uid: string, data: Omit<UserProfile, 'id'>) {
    const ref = collectionOf('users').doc(uid);
    await db.runTransaction(async (tx) => {
      if ((await tx.get(ref)).exists) return;
      tx.set(ref, { ...data, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    });
    return this.findById(uid);
  },
};
