import type { Role } from '@brightminds/shared';
// Central permission map. Authorization is ALWAYS evaluated here on the server.
// Row-level scoping (which group / which child) is checked separately in security/ownership.ts.
export type Permission =
  | 'student:create' | 'student:list:all' | 'student:read' | 'student:update'
  | 'training:run' | 'training:group' | 'results:read'
  | 'teacher:manage' | 'group:manage' | 'group:read'
  | 'attendance:write' | 'attendance:read'
  | 'assignment:write' | 'assignment:read'
  | 'report:write' | 'report:read'
  | 'course:manage' | 'course:read'
  | 'lesson:manage' | 'lesson:read'
  | 'tournament:manage' | 'tournament:read'
  | 'material:manage' | 'material:read'
  | 'payment:manage' | 'payment:read'
  | 'notification:broadcast' | 'upload:create' | 'dashboard:read'
  | 'access:approve' // approve / reject self-registered accounts
  | 'staff:role'; // promote/demote teacher <-> admin: SUPER_ADMIN only

const ALL: Permission[] = [
  'student:create', 'student:list:all', 'student:read', 'student:update', 'training:run', 'training:group', 'results:read',
  'teacher:manage', 'group:manage', 'group:read', 'attendance:write', 'attendance:read',
  'assignment:write', 'assignment:read', 'report:write', 'report:read',
  'course:manage', 'course:read', 'lesson:manage', 'lesson:read', 'tournament:manage', 'tournament:read',
  'material:manage', 'material:read', 'payment:manage', 'payment:read', 'notification:broadcast', 'upload:create', 'dashboard:read',
  'access:approve',
];
export const rolePermissions: Record<Role, Permission[]> = {
  SUPER_ADMIN: [...ALL, 'staff:role'],
  ADMIN: ALL,
  CENTER_MANAGER: ['student:list:all', 'student:read', 'results:read', 'group:read', 'attendance:read', 'assignment:read', 'report:read',
    'course:read'],
  // Teachers manage lessons, tournaments and materials, but only for their own groups (checked row-level).
  TEACHER: ['student:read', 'training:run', 'training:group', 'results:read', 'group:read', 'attendance:write', 'attendance:read',
    'assignment:write', 'assignment:read', 'report:write', 'report:read', 'course:read', 'lesson:manage', 'lesson:read',
    'tournament:manage', 'tournament:read', 'material:manage', 'material:read', 'upload:create', 'dashboard:read'],
  PARENT: ['student:create', 'student:read', 'student:update', 'training:run', 'results:read', 'attendance:read', 'assignment:read', 'report:read',
    'lesson:read', 'tournament:read', 'material:read', 'payment:read'],
  STUDENT: ['student:read', 'training:run', 'results:read', 'attendance:read', 'assignment:read', 'report:read',
    'lesson:read', 'tournament:read', 'material:read'],
};
export const can = (role: Role, p: Permission) => rolePermissions[role].includes(p);
