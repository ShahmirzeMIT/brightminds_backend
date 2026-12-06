import type { SessionSummary, TrainingConfig } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import type { GeneratedExample } from './training.engine';

export interface SessionDoc {
  studentId: string; createdBy: string; config: TrainingConfig; examples: GeneratedExample[];
  answers: Record<string, { value: number | null; atMs: number }>;
  status: 'active' | 'completed'; startedAtMs: number; expiresAtMs: number; assignmentId?: string; tournamentId?: string;
}
export const sessions = () => collectionOf('trainingSessions');
export const results = () => collectionOf('exerciseResults');

export const trainingRepository = {
  async createSession(doc: SessionDoc) {
    const ref = sessions().doc();
    await ref.set({ ...doc, createdAt: FieldValue.serverTimestamp() });
    return ref.id;
  },
  async listResults(studentId: string, page: number, limit: number) {
    // Equality filter + in-memory sort: no composite index needed.
    const all = (await results().where('studentId', '==', studentId).get()).docs.map((d) => {
      const x = d.data();
      return { id: d.id, ...x, completedAt: x.completedAt?.toDate?.().toISOString() ?? null };
    }).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return { items: all.slice((page - 1) * limit, page * limit), total: all.length };
  },
  writeResultInTx(tx: FirebaseFirestore.Transaction, sessionId: string, s: SessionDoc, summary: SessionSummary) {
    tx.set(results().doc(sessionId), { // doc id = session id → idempotent, no duplicate results
      studentId: s.studentId, createdBy: s.createdBy, mode: 'flash-anzan', operation: s.config.operation,
      digits: s.config.digits, count: s.config.count, intervalMs: s.config.intervalMs,
      correct: summary.correct, total: summary.total, accuracy: summary.accuracy, points: summary.points,
      suspicious: summary.suspicious, completedAt: FieldValue.serverTimestamp(), ...(s.assignmentId ? { assignmentId: s.assignmentId } : {}),
      ...(s.tournamentId ? { tournamentId: s.tournamentId } : {}),
    });
    if (s.assignmentId) tx.update(collectionOf('assignments').doc(s.assignmentId), { completedStudentIds: FieldValue.arrayUnion(s.studentId) });
    if (summary.points > 0) tx.update(collectionOf('students').doc(s.studentId), { points: FieldValue.increment(summary.points) });
  },
};
