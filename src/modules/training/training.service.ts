import type { AnswerFeedback, Paginated, SessionStarted, TrainingConfig, UserProfile } from '@brightminds/shared';
import { db } from '../../config/firebase';
import { ApiError } from '../../utils/api-error';
import { assertStudentAccess } from '../../security/ownership';
import { assignmentsRepository } from '../assignments/assignments.repository';
import { studentsRepository } from '../students/students.repository';
import { tournamentsService } from '../tournaments/tournaments.service';
import { generateSeries, minPlausibleMs, pointsForCorrect, sessionLifetimeMs } from './training.engine';
import { SessionDoc, sessions, trainingRepository } from './training.repository';

export const trainingService = {
  async startSession(user: UserProfile, studentId: string, requested: TrainingConfig, assignmentId?: string, tournamentId?: string): Promise<SessionStarted> {
    const student = await studentsRepository.get(studentId);
    assertStudentAccess(user, student);
    if (student.status !== 'active') throw ApiError.forbidden('Student account is inactive');
    // Homework and tournaments run with the teacher's settings; whatever the client sent is ignored.
    const config = assignmentId ? await assignmentsRepository.configFor(assignmentId, studentId)
      : tournamentId ? await tournamentsService.configFor(tournamentId, studentId) : requested;

    let examples;
    try { examples = generateSeries(config); } catch { throw new ApiError(422, 'UNSATISFIABLE_CONFIG', 'These settings cannot produce an example; relax the laws or digit settings'); }
    const now = Date.now();
    const id = await trainingRepository.createSession({
      studentId, createdBy: user.id, config, examples, answers: {}, status: 'active', ...(assignmentId ? { assignmentId } : {}), ...(tournamentId ? { tournamentId } : {}),
      startedAtMs: now, expiresAtMs: now + sessionLifetimeMs(config),
    });
    // The answer field is deliberately NOT part of the response.
    return { sessionId: id, config, examples: examples.map(({ numbers, operation }) => ({ numbers, operation })) };
  },

  async submitAnswer(user: UserProfile, sessionId: string, index: number, value: number | null): Promise<AnswerFeedback> {
    return db.runTransaction(async (tx) => {
      const ref = sessions().doc(sessionId);
      const snap = await tx.get(ref);
      // Non-owners get 404: other users' sessions must not be discoverable.
      if (!snap.exists || snap.data()!.createdBy !== user.id) throw ApiError.notFound('Session not found');
      const s = snap.data() as SessionDoc;
      if (s.status !== 'active') throw ApiError.conflict('Session already completed');
      if (Date.now() > s.expiresAtMs) throw new ApiError(410, 'SESSION_EXPIRED', 'Session expired');
      if (index >= s.examples.length) throw ApiError.badRequest('Invalid example index');
      if (s.answers[String(index)]) throw ApiError.conflict('Example already answered'); // duplicate-submission guard

      const nowMs = Date.now();
      const answers = { ...s.answers, [String(index)]: { value, atMs: nowMs } };
      const correct = value !== null && value === s.examples[index].answer;
      const completed = Object.keys(answers).length === s.examples.length;
      const hide = s.config.hideResult;

      const feedback: AnswerFeedback = {
        index, completed,
        correct: hide ? null : correct,
        correctAnswer: hide ? null : s.examples[index].answer,
      };
      if (!completed) { tx.update(ref, { [`answers.${index}`]: answers[String(index)] }); return feedback; }

      const totalCorrect = s.examples.reduce((n, ex, i) => n + (answers[String(i)]?.value === ex.answer ? 1 : 0), 0);
      const suspicious = nowMs - s.startedAtMs < minPlausibleMs(s.config);
      const summary = {
        sessionId, correct: totalCorrect, total: s.examples.length,
        accuracy: Math.round((totalCorrect / s.examples.length) * 100),
        points: suspicious ? 0 : totalCorrect * pointsForCorrect(s.config), suspicious,
      };
      tx.update(ref, { [`answers.${index}`]: answers[String(index)], status: 'completed' });
      trainingRepository.writeResultInTx(tx, sessionId, s, summary);
      return { ...feedback, summary };
    });
  },

  async listResults(user: UserProfile, studentId: string, page: number, limit: number): Promise<Paginated<unknown>> {
    assertStudentAccess(user, await studentsRepository.get(studentId));
    const { items, total } = await trainingRepository.listResults(studentId, page, limit);
    return { items, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  },
};
