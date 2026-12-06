import { Router } from 'express';
import { registerParentSchema } from '@brightminds/shared';
import { auth } from '../../config/firebase';
import { loadProfile, verifyToken } from '../../middleware/authenticate';
import { statusError } from '../../security/account-status';
import { validate } from '../../middleware/validate';
import { authLimiter } from '../../middleware/rate-limiter';
import { asyncHandler, ok } from '../../utils/http';
import { authService } from './auth.service';

export const authRoutes = Router();
// Token only (profile does not exist yet)
authRoutes.post('/register-parent', authLimiter, verifyToken, validate(registerParentSchema),
  asyncHandler(async (req, res) => ok(res, await authService.registerParent(req.firebaseUid!, req.firebaseEmail ?? null, req.body), 'Registered', 201)));
// A pending or rejected account still gets its profile, so the app can show "waiting for approval";
// every other route rejects it (authenticate). A deactivated account gets an error as before.
authRoutes.get('/me', loadProfile, asyncHandler(async (req, res) => {
  const user = req.user!;
  if (user.status === 'inactive') throw statusError(user)!;
  ok(res, user);
}));
/**
 * Server-side logout: revokes every refresh token of the caller, so this session (and any stolen copy of
 * its token) stops working at once; verifyIdToken(..., checkRevoked=true) rejects older ID tokens.
 * The uid comes from the verified token, never from the request body. verifyToken (not authenticate),
 * so a deactivated or not-yet-registered account can still log out.
 */
authRoutes.post('/log-out', verifyToken, asyncHandler(async (req, res) => {
  await auth.revokeRefreshTokens(req.firebaseUid!);
  ok(res, null, 'Logged out');
}));
