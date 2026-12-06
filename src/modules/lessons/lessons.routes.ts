import { Router } from 'express';
import { z } from 'zod';
import { createLessonSchema, lessonsQuerySchema, updateLessonSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';
import { lessonsService as svc } from './lessons.service';

const MAX_RANGE_DAYS = 120;
export const lessonsRoutes = Router();
lessonsRoutes.use(authenticate);
lessonsRoutes.get('/', requirePermission('lesson:read'), validate(lessonsQuerySchema, 'query'), asyncHandler(async (req, res) => {
  const { from, to, groupId } = req.validatedQuery;
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > MAX_RANGE_DAYS) throw ApiError.badRequest(`At most ${MAX_RANGE_DAYS} days per request`);
  ok(res, await svc.list(req.user!, from, to, groupId));
}));
lessonsRoutes.post('/', requirePermission('lesson:manage'), validate(createLessonSchema), asyncHandler(async (req, res) => ok(res, await svc.create(req.user!, req.body), 'Lesson created', 201)));
lessonsRoutes.patch('/:id', requirePermission('lesson:manage'), validate(updateLessonSchema), asyncHandler(async (req, res) => ok(res, await svc.update(req.user!, req.params.id, req.body))));
lessonsRoutes.delete('/:id', requirePermission('lesson:manage'), validate(z.object({ series: z.enum(['true', 'false']).default('false') }), 'query'),
  asyncHandler(async (req, res) => ok(res, await svc.remove(req.user!, req.params.id, req.validatedQuery.series === 'true'), 'Deleted')));
