import { Router } from 'express';
import { createStudentSchema, paginationQuery, updateStudentSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { studentsService } from './students.service';

export const studentsRoutes = Router();
studentsRoutes.use(authenticate);
studentsRoutes.get('/', validate(paginationQuery, 'query'), asyncHandler(async (req, res) => {
  const { page, limit } = req.validatedQuery;
  ok(res, await studentsService.list(req.user!, page, limit));
}));
studentsRoutes.post('/', requirePermission('student:create'), validate(createStudentSchema),
  asyncHandler(async (req, res) => ok(res, await studentsService.create(req.user!, req.body), 'Student created', 201)));
studentsRoutes.get('/:id', requirePermission('student:read'), asyncHandler(async (req, res) => ok(res, await studentsService.get(req.user!, req.params.id))));
studentsRoutes.patch('/:id', requirePermission('student:update'), validate(updateStudentSchema),
  asyncHandler(async (req, res) => ok(res, await studentsService.update(req.user!, req.params.id, req.body))));
