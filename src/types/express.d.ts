import type { UserProfile } from '@brightminds/shared';
declare global {
  namespace Express {
    interface Request {
      firebaseUid?: string;
      firebaseEmail?: string | null;
      firebaseEmailVerified?: boolean;
      user?: UserProfile;
      validatedQuery?: any;
    }
  }
}
export {};
