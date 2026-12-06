import type { RegisterParentInput, UserProfile } from '@brightminds/shared';
import { collectionOf, db, FieldValue } from '../../config/firebase';
import { groupsRepository } from '../groups/groups.repository';
import { studentsRepository } from '../students/students.repository';
import { audit } from '../../security/audit';
import { authRepository } from './auth.repository';
import { accessService } from '../access/access.service';

export const teacherInviteId = (email: string) => `invite:${email}`;

export const authService = {
  /**
   * Turns a first sign-in into the right account, based on a VERIFIED email only (Google accounts are verified;
   * an unverified password account can never claim someone else's child or teacher invite):
   *  - a pending teacher invite → TEACHER (groups assigned to the invite move to the new uid);
   *  - exactly one active, unclaimed student with that email → STUDENT bound to that student record.
   */
  async claimByEmail(uid: string, rawEmail: string | null, verified: boolean): Promise<UserProfile | null> {
    if (!rawEmail || !verified) return null;
    const email = rawEmail.toLowerCase();
    const userRef = collectionOf('users').doc(uid);

    const inviteRef = collectionOf('teacherInvites').doc(email);
    if ((await inviteRef.get()).exists) {
      const created = await db.runTransaction(async (tx) => {
        const [u, inv] = [await tx.get(userRef), await tx.get(inviteRef)];
        if (u.exists || !inv.exists) return false;
        const d = inv.data()!;
        tx.set(userRef, { email, displayName: d.displayName, locale: d.locale ?? 'az', role: 'TEACHER', status: 'active', createdBy: d.createdBy,
          createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        tx.delete(inviteRef);
        return true;
      });
      if (created) {
        const groups = await collectionOf('groups').where('teacherId', '==', teacherInviteId(email)).get();
        for (const g of groups.docs) await g.ref.update({ teacherId: uid, updatedAt: FieldValue.serverTimestamp() });
        await groupsRepository.syncTeacherIds(groups.docs.flatMap((g) => g.data().studentIds ?? []));
        await audit(uid, 'teacher.claimed', { type: 'user', id: uid });
      }
      return authRepository.findById(uid);
    }

    const free = (await studentsRepository.findByEmail(email)).filter((x) => !(x as { userId?: string }).userId && x.status === 'active');
    if (free.length !== 1) return null; // none, or ambiguous → never guess
    const student = free[0];
    const studentRef = collectionOf('students').doc(student.id);
    const created = await db.runTransaction(async (tx) => {
      const [u, st] = [await tx.get(userRef), await tx.get(studentRef)];
      if (u.exists || !st.exists || st.data()!.userId || st.data()!.email !== email) return false;
      tx.set(userRef, { email, displayName: `${student.firstName} ${student.lastName}`, locale: 'az', role: 'STUDENT', status: 'active', studentId: student.id,
        createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      tx.update(studentRef, { userId: uid, updatedAt: FieldValue.serverTimestamp() });
      return true;
    });
    if (created) await audit(uid, 'student.claimed', { type: 'student', id: student.id });
    return authRepository.findById(uid);
  },

  /**
   * Public self-registration (Google or email/password). The person says who they are (parent, student,
   * teacher-trainee or course teacher), but that is only stored as `signupAs`: the account is created as a
   * PENDING placeholder and gets its real role when an admin approves it (accessService.approve), which also
   * emails the user. Role and status are fixed here, never read from the request.
   */
  async registerParent(uid: string, email: string | null, input: RegisterParentInput) {
    const existing = await authRepository.findById(uid);
    if (existing) return existing;
    const created = await authRepository.createParent(uid, {
      email, displayName: input.displayName, locale: input.locale, role: 'PARENT', status: 'pending', signupAs: input.signupAs,
      ...('age' in input && input.age !== undefined ? { signupAge: input.age } : {}),
    } as Omit<UserProfile, 'id'>);
    await audit(uid, 'user.registered', { type: 'user', id: uid }, { signupAs: input.signupAs, status: 'pending' });
    await accessService.notifyAdmins(created!);
    return created!;
  },
};
