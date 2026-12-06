import type { Role } from '@brightminds/shared';

export type StaffChangeError = 'SELF_CHANGE' | 'PROTECTED_ACCOUNT' | 'NOT_STAFF' | 'SUPER_ADMIN_ONLY';

/**
 * Who may change another staff member's role or status (the caller already holds 'teacher:manage').
 * - Nobody changes their own role or status, so the person in charge can never lock themselves out.
 * - SUPER_ADMIN accounts are never changed from the app.
 * - Only TEACHER and ADMIN accounts are managed here (not parents or students).
 * - Only a SUPER_ADMIN changes roles or touches ADMIN accounts; an ADMIN manages teachers only.
 * Returns an error code, or null when the change is allowed.
 */
export function staffChangeError(actor: { id: string; role: Role }, targetId: string, targetRole: Role, kind: 'role' | 'status'): StaffChangeError | null {
  if (actor.id === targetId) return 'SELF_CHANGE';
  if (targetRole === 'SUPER_ADMIN') return 'PROTECTED_ACCOUNT';
  if (targetRole !== 'TEACHER' && targetRole !== 'ADMIN') return 'NOT_STAFF';
  if (actor.role !== 'SUPER_ADMIN' && (kind === 'role' || targetRole === 'ADMIN')) return 'SUPER_ADMIN_ONLY';
  return null;
}
