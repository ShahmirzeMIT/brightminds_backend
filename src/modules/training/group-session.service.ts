import type { GroupAnswerFeedback, GroupSessionStarted, StudentBrief, TrainingConfig, UserProfile } from '@brightminds/shared';
import { db, FieldValue, collectionOf } from '../../config/firebase';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { ApiError } from '../../utils/api-error';
import { groupsRepository } from '../groups/groups.repository';
import { scoreGroupSession } from './group-scoring';
import { generateSeries, type GeneratedExample } from './training.engine';

interface GroupSessionDoc {
  groupId: string; createdBy: string; config: TrainingConfig; examples: GeneratedExample[];
  students: StudentBrief[]; answers: Record<string, Record<string, number | null>>;
  status: 'active' | 'completed'; startedAtMs: number; expiresAtMs: number;
}
const col = () => collectionOf('groupSessions');
const GROUP_SESSION_TTL_MS = 3 * 60 * 60 * 1000; // teacher-paced, so a generous fixed window

export const groupSessionService = {
  async start(user: UserProfile, groupId: string, config: TrainingConfig): Promise<GroupSessionStarted> {
    const group = await groupsRepository.get(groupId);
    assertGroupAccess(user, group);
    const students = await groupsRepository.students((group as any).studentIds ?? []);
    if (!students.length) throw new ApiError(422, 'EMPTY_GROUP', 'This group has no students yet');
    let examples: GeneratedExample[];
    try { examples = generateSeries(config); } catch { throw new ApiError(422, 'UNSATISFIABLE_CONFIG', 'These settings cannot produce an example; relax the laws or digit settings'); }
    const now = Date.now();
    const ref = col().doc();
    const doc: GroupSessionDoc = { groupId, createdBy: user.id, config, examples, students, answers: {}, status: 'active', startedAtMs: now, expiresAtMs: now + GROUP_SESSION_TTL_MS };
    await ref.set({ ...doc, createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'group-session.started', { type: 'group', id: groupId }, { sessionId: ref.id });
    return { sessionId: ref.id, config, students, examples: examples.map(({ numbers, operation }) => ({ numbers, operation })) };
  },

  async submit(user: UserProfile, sessionId: string, index: number, input: Record<string, number | null>): Promise<GroupAnswerFeedback> {
    return db.runTransaction(async (tx) => {
      const ref = col().doc(sessionId);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()!.createdBy !== user.id) throw ApiError.notFound('Session not found');
      const s = snap.data() as GroupSessionDoc;
      if (s.status !== 'active') throw ApiError.conflict('Session already completed');
      if (Date.now() > s.expiresAtMs) throw new ApiError(410, 'SESSION_EXPIRED', 'Session expired');
      if (index >= s.examples.length) throw ApiError.badRequest('Invalid example index');
      if (s.answers[String(index)]) throw ApiError.conflict('Example already answered');
      const memberIds = new Set(s.students.map((x) => x.id));
      const stranger = Object.keys(input).find((k) => !memberIds.has(k));
      if (stranger) throw new ApiError(422, 'INVALID_STUDENT', 'Answer submitted for a student outside this session');

      // Students without an entry are recorded as "no answer".
      const row = Object.fromEntries(s.students.map((x) => [x.id, input[x.id] ?? null]));
      const answers = { ...s.answers, [String(index)]: row };
      const correctAnswer = s.examples[index].answer;
      const perStudent = Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === correctAnswer]));
      const completed = Object.keys(answers).length === s.examples.length;
      const feedback: GroupAnswerFeedback = { index, correctAnswer, perStudent, completed };
      if (!completed) { tx.update(ref, { [`answers.${index}`]: row }); return feedback; }

      const scores = scoreGroupSession(s.config, s.examples.map((e) => e.answer), answers, s.students);
      tx.update(ref, { [`answers.${index}`]: row, status: 'completed' });
      for (const sc of scores) {
        tx.set(collectionOf('exerciseResults').doc(`${sessionId}_${sc.studentId}`), {
          studentId: sc.studentId, createdBy: user.id, mode: 'group', groupId: s.groupId, operation: s.config.operation,
          digits: s.config.digits, count: s.config.count, intervalMs: s.config.intervalMs,
          correct: sc.correct, total: sc.total, accuracy: sc.accuracy, points: sc.points, suspicious: false,
          completedAt: FieldValue.serverTimestamp(),
        });
        if (sc.points > 0) tx.update(collectionOf('students').doc(sc.studentId), { points: FieldValue.increment(sc.points) });
      }
      return { ...feedback, summary: { sessionId, total: s.examples.length, students: scores } };
    });
  },
};
