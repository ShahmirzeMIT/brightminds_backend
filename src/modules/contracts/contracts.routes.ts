import { Router } from 'express';
import { z } from 'zod';
import { contractsQuerySchema, createContractSchema, previewContractSchema, rejectContractSchema, signContractSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requireAnyPermission, requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { contractsService as svc } from './contracts.service';

/**
 * Enrolment contracts. The admin sends one (terms decided by the school), the family downloads the PDF,
 * fills in and signs it, uploads it back (PDF or photos) and submits; the admin approves or sends it back.
 * Row-level access (a family sees only its own contracts) is checked in the service.
 */
export const contractsRoutes = Router();
contractsRoutes.use(authenticate);
const anyRole = requireAnyPermission('contract:manage', 'contract:sign');

contractsRoutes.get('/', anyRole, validate(contractsQuerySchema, 'query'), asyncHandler(async (req, res) => ok(res, await svc.list(req.user!, req.validatedQuery))));
contractsRoutes.post('/', requirePermission('contract:manage'), validate(createContractSchema), asyncHandler(async (req, res) => ok(res, await svc.create(req.user!, req.body), 'Created', 201)));
contractsRoutes.get('/:id/pdf', anyRole, asyncHandler(async (req, res) => {
  const { bytes, fileName } = await svc.pdf(req.user!, req.params.id);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(bytes));
}));
contractsRoutes.post('/:id/files', requirePermission('contract:sign'), validate(z.object({ name: z.string().trim().min(1).max(200) }), 'query'),
  asyncHandler(async (req, res) => ok(res, await svc.addFile(req.user!, req.params.id, req, req.validatedQuery.name), 'Uploaded', 201)));
contractsRoutes.delete('/:id/files/:index', requirePermission('contract:sign'),
  asyncHandler(async (req, res) => ok(res, await svc.removeFile(req.user!, req.params.id, Number(req.params.index)))));
contractsRoutes.post('/:id/preview', requirePermission('contract:sign'), validate(previewContractSchema), asyncHandler(async (req, res) => {
  const { bytes, fileName } = await svc.previewSigned(req.user!, req.params.id, req.body);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${fileName}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(Buffer.from(bytes));
}));
contractsRoutes.post('/:id/sign', requirePermission('contract:sign'), validate(signContractSchema), asyncHandler(async (req, res) => {
  const forwarded = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  ok(res, await svc.signOnline(req.user!, req.params.id, req.body, { ip: forwarded || req.ip, userAgent: req.headers['user-agent'] }));
}));
contractsRoutes.post('/:id/submit', requirePermission('contract:sign'), asyncHandler(async (req, res) => ok(res, await svc.submit(req.user!, req.params.id))));
contractsRoutes.post('/:id/approve', requirePermission('contract:manage'), asyncHandler(async (req, res) => ok(res, await svc.review(req.user!, req.params.id, 'approved'))));
contractsRoutes.post('/:id/reject', requirePermission('contract:manage'), validate(rejectContractSchema),
  asyncHandler(async (req, res) => ok(res, await svc.review(req.user!, req.params.id, 'rejected', req.body.reason))));
contractsRoutes.delete('/:id', requirePermission('contract:manage'), asyncHandler(async (req, res) => { await svc.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
