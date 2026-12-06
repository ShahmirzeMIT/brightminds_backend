import type { Role, UserStatus } from '../config/constants';

/** A user created in the emulator: Auth account + Firestore profile (bm_users/{uid}). */
export interface TestUser {
  uid: string;
  email: string;
  token: string;
  role: Role;
  status: UserStatus;
}

let counter = 0;

/** Unique email per call, so tests never collide with each other. */
export const uniqueEmail = (prefix = 'user') =>
  `${prefix.toLowerCase()}-${Date.now()}-${++counter}@test.com`;
