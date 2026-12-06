import type { AppNotification, BroadcastInput, NotificationEvent, NotificationType, UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf, db } from '../../config/firebase';
import { logger } from '../../config/logger';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { can } from '../../security/permissions';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { groupsRepository } from '../groups/groups.repository';

const col = () => collectionOf('notifications');
const toNotification = (s: FirebaseFirestore.DocumentSnapshot): AppNotification => {
  const d = s.data()!;
  return { id: s.id, type: d.type, event: d.event, params: d.params, title: d.title, body: d.body, link: d.link, read: !!d.read, createdAt: toIso(d.createdAt) };
};
export interface NewNotification { type: NotificationType; event?: NotificationEvent; params?: Record<string, string>; title: string; body: string; link?: string }

/** Parents and the students' own accounts for these students. */
async function familyOf(studentIds: string[]): Promise<string[]> {
  if (!studentIds.length) return [];
  const snaps = await db.getAll(...[...new Set(studentIds)].map((id) => collectionOf('students').doc(id)));
  return snaps.filter((s) => s.exists).flatMap((s) => [s.data()!.parentId, s.data()!.userId]).filter((x): x is string => !!x);
}

export const notificationsService = {
  familyOf,
  /** Everyone linked to these groups: parents, student accounts and the group teacher. */
  async groupAudience(groupIds: string[], { includeTeacher = false } = {}) {
    const groups = (await Promise.all(groupIds.map((g) => groupsRepository.get(g)))).filter((g): g is NonNullable<typeof g> => !!g);
    const ids = await familyOf(groups.flatMap((g) => g.studentIds));
    if (includeTeacher) ids.push(...groups.map((g) => g.teacherId).filter((t) => !t.startsWith('invite:')));
    return ids;
  },

  /**
   * Fan-out write, one document per recipient. Notifications are a side effect: a failure here is
   * logged and never fails the action that triggered it (the lesson / report is already saved).
   */
  async send(userIds: string[], n: NewNotification, exceptUserId?: string) {
    const targets = [...new Set(userIds)].filter((u) => u && u !== exceptUserId);
    try {
      for (let i = 0; i < targets.length; i += 450) {
        const batch = db.batch();
        for (const userId of targets.slice(i, i + 450)) {
          batch.set(col().doc(), { userId, ...n, read: false, createdAt: FieldValue.serverTimestamp() });
        }
        await batch.commit();
      }
    } catch (e) { logger.error({ err: e, type: n.type }, 'notification fan-out failed'); }
    return targets.length;
  },

  async list(user: UserProfile) {
    // Equality filter only; newest first in memory (keeps the shared project free of composite indexes).
    const docs = (await col().where('userId', '==', user.id).get()).docs.map(toNotification);
    return docs.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 100);
  },
  async markRead(user: UserProfile, id: string) {
    const ref = col().doc(id); const s = await ref.get();
    if (!s.exists || s.data()!.userId !== user.id) throw ApiError.notFound('Notification not found');
    await ref.update({ read: true });
  },
  async markAllRead(user: UserProfile) {
    const unread = (await col().where('userId', '==', user.id).get()).docs.filter((d) => !d.data().read);
    for (let i = 0; i < unread.length; i += 450) {
      const batch = db.batch(); unread.slice(i, i + 450).forEach((d) => batch.update(d.ref, { read: true })); await batch.commit();
    }
    return unread.length;
  },

  /** Admin (any audience) or a teacher (own group only) sends an announcement. */
  async broadcast(user: UserProfile, input: BroadcastInput) {
    const isAdmin = can(user.role, 'notification:broadcast');
    if (!isAdmin && user.role !== 'TEACHER') throw ApiError.forbidden();
    let recipients: string[];
    if (input.audience === 'group') {
      assertGroupAccess(user, await groupsRepository.get(input.groupId!));
      recipients = await this.groupAudience([input.groupId!]);
    } else {
      if (!isAdmin) throw ApiError.forbidden();
      const roles = input.audience === 'parents' ? ['PARENT'] : input.audience === 'teachers' ? ['TEACHER'] : ['PARENT', 'TEACHER', 'STUDENT'];
      recipients = (await Promise.all(roles.map((r) => collectionOf('users').where('role', '==', r).get())))
        .flatMap((s) => s.docs.filter((d) => d.data().status !== 'inactive').map((d) => d.id));
    }
    const sent = await this.send(recipients, { type: 'announcement', title: input.title, body: input.body, link: '/app/notifications' }, user.id);
    await audit(user.id, 'notification.broadcast', { type: 'audience', id: input.audience }, { sent });
    return { sent };
  },
};
