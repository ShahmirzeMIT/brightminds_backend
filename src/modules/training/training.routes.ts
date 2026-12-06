import { Router } from 'express';
import { z } from 'zod';
import { createGroupSessionSchema, createSessionSchema, paginationQuery, submitAnswerSchema, submitGroupAnswersSchema } from '@brightminds/shared';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { answerLimiter } from '../../middleware/rate-limiter';
import { validate } from '../../middleware/validate';
import { asyncHandler, ok } from '../../utils/http';
import { groupSessionService } from './group-session.service';
import { trainingService } from './training.service';

export const trainingRoutes = Router();
trainingRoutes.use(authenticate);

trainingRoutes.post('/sessions', requirePermission('training:run'), validate(createSessionSchema),
  asyncHandler(async (req, res) => ok(res, await trainingService.startSession(req.user!, req.body.studentId, req.body.config, req.body.assignmentId, req.body.tournamentId), 'Session started', 201)));

trainingRoutes.post('/sessions/:id/answers', requirePermission('training:run'), answerLimiter, validate(submitAnswerSchema),
  asyncHandler(async (req, res) => ok(res, await trainingService.submitAnswer(req.user!, req.params.id, req.body.index, req.body.answer))));

const resultsQuery = paginationQuery.extend({ studentId: z.string().min(1) });
trainingRoutes.get('/results', requirePermission('results:read'), validate(resultsQuery, 'query'),
  asyncHandler(async (req, res) => {
    const { studentId, page, limit } = req.validatedQuery;
    ok(res, await trainingService.listResults(req.user!, studentId, page, limit));
  }));

trainingRoutes.post('/group-sessions', requirePermission('training:group'), validate(createGroupSessionSchema),
  asyncHandler(async (req, res) => ok(res, await groupSessionService.start(req.user!, req.body.groupId, req.body.config), 'Session started', 201)));
trainingRoutes.post('/group-sessions/:id/answers', requirePermission('training:group'), answerLimiter, validate(submitGroupAnswersSchema),
  asyncHandler(async (req, res) => ok(res, await groupSessionService.submit(req.user!, req.params.id, req.body.index, req.body.answers))));
