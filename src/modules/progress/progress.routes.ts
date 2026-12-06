import { Router } from 'express';
import { collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { assertStudentAccess } from '../../security/ownership';
import { asyncHandler, ok } from '../../utils/http';
import { studentsRepository } from '../students/students.repository';
import { aggregateProgress } from './progress.aggregate';

export const progressRoutes = Router();
progressRoutes.use(authenticate);
progressRoutes.get('/:studentId', requirePermission('results:read'), asyncHandler(async (req, res) => {
  const { studentId } = req.params;
  assertStudentAccess(req.user!, await studentsRepository.get(studentId));
  const since = Date.now() - 366 * 86_400_000;
  // Equality filter only (no composite index); the date window is applied in memory.
  const snap = await collectionOf('exerciseResults').where('studentId', '==', studentId).get();
  const results = snap.docs.map((d) => d.data()).filter((x) => x.completedAt?.toDate && x.completedAt.toMillis() >= since)
    .map((x) => ({ completedAt: x.completedAt.toDate() as Date, correct: x.correct ?? 0, total: x.total ?? 0, points: x.points ?? 0 }));
  ok(res, aggregateProgress(studentId, results));
}));
