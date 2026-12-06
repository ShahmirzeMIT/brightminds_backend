import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@brightminds/shared';
import { canAccessStudent } from '../security/ownership';
import { can } from '../security/permissions';
import { staffChangeError } from '../security/staff';
import { statusError } from '../security/account-status';

const u = (role: UserProfile['role'], id: string, extra = {}): UserProfile =>
  ({ id, role, email: null, displayName: 'x', status: 'active', locale: 'en', ...extra });
const student = { id: 's1', parentId: 'p1', teacherIds: ['t1'] };

describe('row-level ownership', () => {
  it('parent: only own child', () => { expect(canAccessStudent(u('PARENT', 'p1'), student)).toBe(true); expect(canAccessStudent(u('PARENT', 'p2'), student)).toBe(false); });
  it('student: only self', () => { expect(canAccessStudent(u('STUDENT', 'u9', { studentId: 's1' }), student)).toBe(true); expect(canAccessStudent(u('STUDENT', 'u8', { studentId: 's2' }), student)).toBe(false); });
  it('teacher: only assigned', () => { expect(canAccessStudent(u('TEACHER', 't1'), student)).toBe(true); expect(canAccessStudent(u('TEACHER', 't2'), student)).toBe(false); });
  it('admin: all', () => expect(canAccessStudent(u('ADMIN', 'a'), student)).toBe(true));
});
describe('role permissions', () => {
  it('students cannot create students', () => expect(can('STUDENT', 'student:create')).toBe(false));
  it('teachers cannot list all students', () => expect(can('TEACHER', 'student:list:all')).toBe(false));
  it('parents cannot list all students', () => expect(can('PARENT', 'student:list:all')).toBe(false));
});
describe('staff role management', () => {
  const sa = { id: 'sa', role: 'SUPER_ADMIN' as const }, admin = { id: 'a1', role: 'ADMIN' as const };
  it('only a super admin can make a teacher an admin, or demote an admin', () => {
    expect(staffChangeError(sa, 't1', 'TEACHER', 'role')).toBeNull();
    expect(staffChangeError(sa, 'a2', 'ADMIN', 'role')).toBeNull();
    expect(can('SUPER_ADMIN', 'staff:role')).toBe(true);
  });
  it('a regular admin cannot change any role', () => {
    expect(can('ADMIN', 'staff:role')).toBe(false);
    expect(staffChangeError(admin, 't1', 'TEACHER', 'role')).toBe('SUPER_ADMIN_ONLY');
  });
  it('a regular admin can switch teachers on/off but not other admins', () => {
    expect(staffChangeError(admin, 't1', 'TEACHER', 'status')).toBeNull();
    expect(staffChangeError(admin, 'a2', 'ADMIN', 'status')).toBe('SUPER_ADMIN_ONLY');
  });
  it('nobody changes themselves', () => expect(staffChangeError(sa, 'sa', 'SUPER_ADMIN', 'role')).toBe('SELF_CHANGE'));
  it('super admins are protected', () => expect(staffChangeError(sa, 's2', 'SUPER_ADMIN', 'status')).toBe('PROTECTED_ACCOUNT'));
  it('parents and students are not managed here', () => expect(staffChangeError(sa, 'p1', 'PARENT', 'role')).toBe('NOT_STAFF'));
});
describe('teachers never see money', () => {
  it('no payment access for teachers', () => { expect(can('TEACHER', 'payment:read')).toBe(false); expect(can('TEACHER', 'payment:manage')).toBe(false); });
});
describe('account approval', () => {
  it('only an active account may use the API', () => {
    expect(statusError({ status: 'active' })).toBeNull();
    expect(statusError({ status: 'pending' })?.code).toBe('ACCOUNT_PENDING');
    expect(statusError({ status: 'rejected' })?.code).toBe('ACCOUNT_REJECTED');
    expect(statusError({ status: 'inactive' })?.code).toBe('ACCOUNT_INACTIVE');
  });
  it('only admins approve accounts', () => {
    expect(can('ADMIN', 'access:approve')).toBe(true); expect(can('SUPER_ADMIN', 'access:approve')).toBe(true);
    for (const r of ['TEACHER', 'PARENT', 'STUDENT', 'CENTER_MANAGER'] as const) expect(can(r, 'access:approve')).toBe(false);
  });
});

describe('self-registration "who are you?"', () => {
  const base = { displayName: 'Test User', acceptedTerms: true, acceptedPrivacy: true };
  it('defaults to parent and never accepts a role from the request', async () => {
    const { registerParentSchema } = await import('@brightminds/shared');
    const r = registerParentSchema.parse({ ...base, role: 'SUPER_ADMIN', status: 'active' });
    expect(r.signupAs).toBe('parent');
    expect(r).not.toHaveProperty('role');
    expect(r).not.toHaveProperty('status');
  });
  it('requires an age only for students and drops it for everyone else', async () => {
    const { registerParentSchema } = await import('@brightminds/shared');
    expect(registerParentSchema.safeParse({ ...base, signupAs: 'student' }).success).toBe(false);
    expect(registerParentSchema.parse({ ...base, signupAs: 'student', age: 12 })).toMatchObject({ age: 12 });
    expect(registerParentSchema.parse({ ...base, signupAs: 'teacher', age: 40 })).not.toHaveProperty('age');
    expect(registerParentSchema.safeParse({ ...base, signupAs: 'ADMIN' }).success).toBe(false);
  });
});
