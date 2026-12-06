import type { RequestHandler } from 'express';
import type { UserProfile } from '@brightminds/shared';
import { auth, collectionOf } from '../config/firebase';
import { authService } from '../modules/auth/auth.service';
import { ApiError } from '../utils/api-error';
import { statusError } from '../security/account-status';

/** Step 1: verify the Firebase ID token (signature, expiry, revocation). */
export const verifyToken: RequestHandler = async (req, _res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw ApiError.unauthorized();
    const decoded = await auth.verifyIdToken(header.slice(7), true);
    req.firebaseUid = decoded.uid;
    req.firebaseEmail = decoded.email ?? null;
    req.firebaseEmailVerified = decoded.email_verified === true;
    next();
  } catch (e) {
    next(e instanceof ApiError ? e : ApiError.unauthorized('Invalid or expired token'));
  }
};

/** Step 2a: load the trusted profile (role/status come from Firestore, never from the client), whatever its status. */
export const loadProfile: RequestHandler = (req, res, next) => {
  verifyToken(req, res, async (err?: unknown) => {
    if (err) return next(err);
    try {
      const snap = await collectionOf('users').doc(req.firebaseUid!).get();
      // First sign-in of an invited teacher or a student whose email a parent/admin registered.
      const user = snap.exists ? ({ id: snap.id, ...snap.data() } as UserProfile)
        : await authService.claimByEmail(req.firebaseUid!, req.firebaseEmail ?? null, !!req.firebaseEmailVerified);
      if (!user) throw new ApiError(403, 'PROFILE_REQUIRED', 'Account profile has not been created');
      req.user = user;
      next();
    } catch (e) { next(e); }
  });
};

/** Step 2b: the profile, and only an active account gets through. Every API route uses this. */
export const authenticate: RequestHandler = (req, res, next) => {
  loadProfile(req, res, (err?: unknown) => next(err ?? statusError(req.user!) ?? undefined));
};
