import { Router } from 'express';
import { createPaymentSchema, generatePaymentsSchema, paymentsQuerySchema, updatePaymentSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { paymentsService as svc } from './payments.service';

export const paymentsRoutes = Router();
paymentsRoutes.use(authenticate);
// Parents read their own children's bills (scoped in the service by parentId); admins read and manage all.
paymentsRoutes.get('/', requirePermission('payment:read'), validate(paymentsQuerySchema, 'query'), asyncHandler(async (req, res) => ok(res, await svc.list(req.user!, req.validatedQuery))));
paymentsRoutes.post('/generate', requirePermission('payment:manage'), validate(generatePaymentsSchema), asyncHandler(async (req, res) => ok(res, await svc.generate(req.user!, req.body.month, req.body.defaultAmount), 'Generated', 201)));
paymentsRoutes.post('/', requirePermission('payment:manage'), validate(createPaymentSchema), asyncHandler(async (req, res) => ok(res, await svc.create(req.user!, req.body), 'Created', 201)));
paymentsRoutes.patch('/:id', requirePermission('payment:manage'), validate(updatePaymentSchema), asyncHandler(async (req, res) => ok(res, await svc.update(req.user!, req.params.id, req.body))));
paymentsRoutes.delete('/:id', requirePermission('payment:manage'), asyncHandler(async (req, res) => { await svc.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
