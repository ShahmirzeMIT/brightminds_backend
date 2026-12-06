import { Router } from 'express';
import { approveAccessSchema } from '@brightminds/shared';
import { validate } from '../../middleware/validate';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { asyncHandler, ok } from '../../utils/http';
import { accessService } from './access.service';

/** Admin screen "Access requests": approve or reject self-registered accounts. */
export const accessRoutes = Router();
accessRoutes.use(authenticate, requirePermission('access:approve'));
accessRoutes.get('/', asyncHandler(async (_req, res) => ok(res, await accessService.list())));
accessRoutes.post('/:id/approve', validate(approveAccessSchema), asyncHandler(async (req, res) => ok(res, await accessService.approve(req.user!, req.params.id, req.body.signupAs), 'Approved')));
accessRoutes.post('/:id/reject', asyncHandler(async (req, res) => { await accessService.reject(req.user!, req.params.id); ok(res, null, 'Rejected'); }));
