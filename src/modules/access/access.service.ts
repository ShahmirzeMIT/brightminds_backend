import { STAFF_ROLES, type AccessRequest, type Role, type SignupRole, type UserProfile } from '@brightminds/shared';
import { auth, collectionOf, db, FieldValue } from '../../config/firebase';
import { logger } from '../../config/logger';
import { sendMail } from '../../config/mailer';
import { audit } from '../../security/audit';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { notificationsService } from '../notifications/notifications.service';
import { accountApprovedMail } from './access.email';

/** How the person signs in, read from Firebase Auth (shown to the admin; never used for decisions). */
async function providers(uids: string[]): Promise<Map<string, AccessRequest['provider']>> {
  const map = new Map<string, AccessRequest['provider']>();
  for (let i = 0; i < uids.length; i += 100) {
    const { users } = await auth.getUsers(uids.slice(i, i + 100).map((uid) => ({ uid })));
    for (const u of users) {
      const ids = u.providerData.map((p) => p.providerId);
      map.set(u.uid, ids.includes('google.com') ? 'google' : ids.includes('password') ? 'password' : 'other');
    }
  }
  return map;
}

/**
 * Approval of self-registered accounts. Registration creates a PARENT with status "pending"; it can only
 * read its own profile until an admin approves it here. Teacher invites and student logins are created by
 * staff or parents, so they never come through this queue.
 */
export const accessService = {
  /** In-app notification to every active admin: someone is waiting for approval. */
  async notifyAdmins(user: UserProfile) {
    const admins = await collectionOf('users').where('role', 'in', STAFF_ROLES).where('status', '==', 'active').get();
    await notificationsService.send(admins.docs.map((d) => d.id), {
      type: 'access', event: 'accessRequested', params: { name: user.displayName, email: user.email ?? '', as: user.signupAs ?? 'parent' }, link: '/app/access',
      title: `Access request: ${user.displayName}`, body: user.email ?? '',
    });
  },

  async pendingCount() {
    return (await collectionOf('users').where('status', '==', 'pending').count().get()).data().count;
  },

  /** Pending requests first, then rejected ones (an admin can still approve those later). Newest first. */
  async list(): Promise<AccessRequest[]> {
    const docs = (await collectionOf('users').where('status', 'in', ['pending', 'rejected']).get()).docs;
    const how = await providers(docs.map((d) => d.id));
    return docs.map((d) => {
      const x = d.data();
      return { id: d.id, displayName: x.displayName, email: x.email ?? null, status: x.status, provider: how.get(d.id) ?? 'other', createdAt: toIso(x.createdAt),
        signupAs: x.signupAs ?? 'parent', age: x.signupAge ?? null };
    }).sort((a, b) => (a.status === b.status ? (b.createdAt ?? '').localeCompare(a.createdAt ?? '') : a.status === 'pending' ? -1 : 1));
  },

  async load(id: string) {
    const ref = collectionOf('users').doc(id);
    const snap = await ref.get();
    const status = snap.data()?.status;
    if (!snap.exists || (status !== 'pending' && status !== 'rejected')) throw ApiError.notFound('Access request not found');
    return { ref, user: { id: snap.id, ...snap.data() } as UserProfile & { signupAge?: number } };
  },

  /**
   * Activates the account with the role that matches what the person chose (or what the admin changed it to)
   * and emails them that they can sign in now. Students and teacher-trainees get a student record of their own,
   * so groups, attendance and training work for them exactly as for a child added by a parent.
   */
  async approve(actor: UserProfile, id: string, override?: SignupRole) {
    const { ref, user } = await this.load(id);
    const as: SignupRole = override ?? user.signupAs ?? 'parent';
    const role: Role = as === 'teacher' ? 'TEACHER' : as === 'parent' ? 'PARENT' : 'STUDENT';
    const changes: Record<string, unknown> = { status: 'active', role, signupAs: as, approvedBy: actor.id, approvedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() };
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(ref);
      const status = fresh.data()?.status;
      if (status !== 'pending' && status !== 'rejected') throw ApiError.conflict('Access request was already handled');
      if (role === 'STUDENT') {
        // The person is their own "parent" on the record, so bills and ownership checks point at them.
        const [firstName, ...rest] = user.displayName.trim().split(/\s+/);
        const studentRef = collectionOf('students').doc();
        tx.set(studentRef, {
          parentId: id, userId: id, firstName, lastName: rest.join(' '), age: as === 'student' ? (user.signupAge ?? null) : null,
          ...(as === 'trainee' ? { kind: 'trainee' } : {}), ...(user.email ? { email: user.email.toLowerCase() } : {}),
          status: 'active', leaderboardOptIn: false, teacherIds: [], createdBy: actor.id,
          createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
        });
        changes.studentId = studentRef.id;
      } else if (fresh.data()?.studentId) {
        changes.studentId = FieldValue.delete(); // never possible today; keeps a PARENT/TEACHER free of a student binding
      }
      tx.update(ref, changes);
    });
    await audit(actor.id, 'access.approved', { type: 'user', id }, { role, signupAs: as });
    // The account is active either way; a mail problem must not undo the approval, so it is only reported.
    let emailSent = false;
    if (user.email) {
      try { emailSent = (await sendMail(accountApprovedMail({ ...user, email: user.email }))).sent; }
      catch (e) { logger.error({ err: e, userId: id }, 'approval email failed'); }
    }
    return { emailSent };
  },

  async reject(actor: UserProfile, id: string) {
    const { ref, user } = await this.load(id);
    if (user.status === 'rejected') return;
    await ref.update({ status: 'rejected', rejectedBy: actor.id, rejectedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await audit(actor.id, 'access.rejected', { type: 'user', id });
  },
};
