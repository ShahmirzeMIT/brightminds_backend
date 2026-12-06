import { Router } from 'express';
import { createTeacherSchema, setStaffRoleSchema, STAFF_LIST_ROLES, type CreateTeacherInput, type Role, type TeacherSummary, type UserProfile } from '@brightminds/shared';
import { auth, db, FieldValue, collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { staffChangeError } from '../../security/staff';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';
import { teacherInviteId } from '../auth/auth.service';

const invites = () => collectionOf('teacherInvites');
const isInvite = (id: string) => id.startsWith('invite:');

const toSummary = (d: FirebaseFirestore.DocumentSnapshot): TeacherSummary => {
  const x = d.data()!;
  return { id: d.id, displayName: x.displayName, email: x.email ?? null, role: x.role, status: x.status };
};

const STAFF_ERRORS = {
  SELF_CHANGE: [403, 'You cannot change your own role or status'],
  PROTECTED_ACCOUNT: [403, 'This account cannot be changed'],
  NOT_STAFF: [404, 'Teacher not found'],
  SUPER_ADMIN_ONLY: [403, 'Only the super admin can do this'],
} as const;
/** Loads a staff account and checks the actor may change it. */
async function loadChangeableStaff(actor: UserProfile, id: string, kind: 'role' | 'status') {
  const ref = collectionOf('users').doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw ApiError.notFound('Teacher not found');
  const code = staffChangeError(actor, id, snap.data()!.role as Role, kind);
  if (code) throw new ApiError(STAFF_ERRORS[code][0], code, STAFF_ERRORS[code][1]);
  return { ref, snap };
}

export const teachersService = {
  async list(): Promise<TeacherSummary[]> {
    const [snap, inv] = await Promise.all([collectionOf('users').where('role', 'in', [...STAFF_LIST_ROLES]).get(), invites().get()]);
    const pending = inv.docs.map((d): TeacherSummary => ({ id: teacherInviteId(d.id), displayName: d.data().displayName, email: d.id, role: 'TEACHER', status: 'invited' }));
    return [...snap.docs.map(toSummary), ...pending].sort((a, b) => a.displayName.localeCompare(b.displayName));
  },
  /** Only admins reach this. The role is fixed server-side; the Auth user and the profile are created together. */
  async create(actor: UserProfile, input: CreateTeacherInput): Promise<TeacherSummary> {
    const taken = await collectionOf('users').where('email', '==', input.email).limit(1).get();
    if (!taken.empty || (await invites().doc(input.email).get()).exists) throw new ApiError(409, 'EMAIL_TAKEN', 'This email is already registered');
    if (!input.password) {
      // Invite: the teacher signs in with Google using this email and becomes TEACHER (see authService.claimByEmail).
      await invites().doc(input.email).set({ displayName: input.displayName, locale: input.locale, createdBy: actor.id, createdAt: FieldValue.serverTimestamp() });
      await audit(actor.id, 'teacher.invited', { type: 'invite', id: input.email });
      return { id: teacherInviteId(input.email), displayName: input.displayName, email: input.email, role: 'TEACHER', status: 'invited' };
    }
    let uid: string;
    try {
      uid = (await auth.createUser({ email: input.email, password: input.password, displayName: input.displayName })).uid;
    } catch (e: any) {
      if (e?.code === 'auth/email-already-exists') throw new ApiError(409, 'EMAIL_TAKEN', 'This email is already registered');
      throw e;
    }
    const profile: Omit<UserProfile, 'id'> = { email: input.email, displayName: input.displayName, locale: input.locale, role: 'TEACHER', status: 'active' };
    try {
      await collectionOf('users').doc(uid).set({ ...profile, createdBy: actor.id, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    } catch (e) {
      await auth.deleteUser(uid).catch(() => undefined); // no orphan Auth account without a profile
      throw e;
    }
    await audit(actor.id, 'teacher.created', { type: 'user', id: uid });
    return { id: uid, displayName: input.displayName, email: input.email, role: 'TEACHER', status: 'active' };
  },
  async setStatus(actor: UserProfile, id: string, status: 'active' | 'inactive') {
    if (isInvite(id)) { // deactivating a pending invite withdraws it
      if (status === 'inactive') await invites().doc(id.slice(7)).delete();
      await audit(actor.id, 'teacher.invite-withdrawn', { type: 'invite', id });
      return null;
    }
    const { ref } = await loadChangeableStaff(actor, id, 'status');
    await ref.update({ status, updatedAt: FieldValue.serverTimestamp() });
    await auth.updateUser(id, { disabled: status === 'inactive' });
    if (status === 'inactive') await auth.revokeRefreshTokens(id);
    await audit(actor.id, `teacher.${status}`, { type: 'user', id });
    return toSummary(await ref.get());
  },
  /** Promote a teacher to admin or demote an admin to teacher. Takes effect on the user's next request (role is read from Firestore). */
  async setRole(actor: UserProfile, id: string, role: 'TEACHER' | 'ADMIN') {
    if (isInvite(id)) throw new ApiError(422, 'INVITE_PENDING', 'The teacher has not signed in yet; change the role after the first sign-in');
    const { ref, snap } = await loadChangeableStaff(actor, id, 'role');
    const from = snap.data()!.role as Role;
    if (from !== role) {
      await ref.update({ role, updatedAt: FieldValue.serverTimestamp() });
      await audit(actor.id, 'staff.role-changed', { type: 'user', id }, { from, to: role });
    }
    return toSummary(await ref.get());
  },
  async names(ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)].filter(Boolean);
    const users = unique.filter((i) => !isInvite(i)), pending = unique.filter(isInvite);
    const out = new Map<string, string>();
    if (users.length) for (const s of await db.getAll(...users.map((i) => collectionOf('users').doc(i)))) if (s.exists) out.set(s.id, s.data()!.displayName);
    if (pending.length) for (const s of await db.getAll(...pending.map((i) => invites().doc(i.slice(7))))) if (s.exists) out.set(teacherInviteId(s.id), s.data()!.displayName);
    return out;
  },
};

export const teachersRoutes = Router();
teachersRoutes.use(authenticate, requirePermission('teacher:manage'));
teachersRoutes.get('/', asyncHandler(async (_req, res) => ok(res, await teachersService.list())));
teachersRoutes.post('/', validate(createTeacherSchema), asyncHandler(async (req, res) => ok(res, await teachersService.create(req.user!, req.body), 'Teacher created', 201)));
teachersRoutes.patch('/:id/status', asyncHandler(async (req, res) => {
  const status = req.body?.status;
  if (status !== 'active' && status !== 'inactive') throw ApiError.badRequest('status must be active or inactive');
  ok(res, await teachersService.setStatus(req.user!, req.params.id, status));
}));
teachersRoutes.patch('/:id/role', requirePermission('staff:role'), validate(setStaffRoleSchema), asyncHandler(async (req, res) => {
  ok(res, await teachersService.setRole(req.user!, req.params.id, req.body.role));
}));
