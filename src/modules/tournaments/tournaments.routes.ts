import { Router } from 'express';
import { createTournamentSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { tournamentsService as svc } from './tournaments.service';

export const tournamentsRoutes = Router();
tournamentsRoutes.use(authenticate);
tournamentsRoutes.get('/', requirePermission('tournament:read'), asyncHandler(async (req, res) => ok(res, await svc.list(req.user!))));
tournamentsRoutes.get('/:id', requirePermission('tournament:read'), asyncHandler(async (req, res) => ok(res, await svc.detail(req.user!, req.params.id))));
tournamentsRoutes.post('/', requirePermission('tournament:manage'), validate(createTournamentSchema), asyncHandler(async (req, res) => ok(res, await svc.create(req.user!, req.body), 'Tournament created', 201)));
tournamentsRoutes.delete('/:id', requirePermission('tournament:manage'), asyncHandler(async (req, res) => { await svc.remove(req.user!, req.params.id); ok(res, null, 'Deleted'); }));
