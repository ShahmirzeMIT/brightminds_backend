import { ROLES, USER_STATUSES, type Role, type UserStatus } from '@brightminds/shared';

// Re-exported so tests import roles/statuses from one place.
export { ROLES, USER_STATUSES };
export type { Role, UserStatus };

export const PROJECT_ID='brightminds-dev'
export const AUTH_EMULATOR_URL='http://127.0.0.1:9099'	
export const FIRESTORE_EMULATOR_URL='http://127.0.0.1:8080'	
export const FAKE_API_KEY='fake-api-key'	
export const COLLECTION_PREFIX='bm_'	
export const DEFAULT_PASSWORD ='Test1234!'