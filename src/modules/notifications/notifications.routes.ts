import { Router } from 'express';
import { broadcastSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { notificationsService as svc } from './notifications.service';

export const notificationsRoutes = Router();
notificationsRoutes.use(authenticate);
notificationsRoutes.get('/', asyncHandler(async (req, res) => ok(res, await svc.list(req.user!))));
notificationsRoutes.post('/read-all', asyncHandler(async (req, res) => ok(res, { updated: await svc.markAllRead(req.user!) })));
notificationsRoutes.post('/:id/read', asyncHandler(async (req, res) => { await svc.markRead(req.user!, req.params.id); ok(res, null); }));
// Access is decided in the service: admins reach any audience, a teacher only their own group, everyone else gets 403/404.
notificationsRoutes.post('/broadcast', validate(broadcastSchema), asyncHandler(async (req, res) => ok(res, await svc.broadcast(req.user!, req.body), 'Sent', 201)));
