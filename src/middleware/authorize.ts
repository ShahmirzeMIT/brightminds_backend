import type { RequestHandler } from 'express';
import { can, Permission } from '../security/permissions';
import { ApiError } from '../utils/api-error';

export const requirePermission = (...perms: Permission[]): RequestHandler => (req, _res, next) => {
  const user = req.user;
  if (!user) return next(ApiError.unauthorized());
  if (!perms.every((p) => can(user.role, p))) return next(ApiError.forbidden());
  next();
};
