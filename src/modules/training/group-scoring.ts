import type { GroupStudentScore, StudentBrief, TrainingConfig } from '@brightminds/shared';
import { pointsForCorrect } from './training.engine';

/** Pure: final per-student scores of a group session. Unanswered examples count as wrong. */
export function scoreGroupSession(
  config: TrainingConfig,
  correctAnswers: number[],
  answers: Record<string, Record<string, number | null>>, // exampleIndex → studentId → answer
  students: StudentBrief[],
): GroupStudentScore[] {
  const total = correctAnswers.length;
  return students.map((st) => {
    const correct = correctAnswers.reduce((n, ans, i) => n + (answers[String(i)]?.[st.id] === ans ? 1 : 0), 0);
    return {
      studentId: st.id, name: `${st.firstName} ${st.lastName}`, correct, total,
      accuracy: total ? Math.round((correct / total) * 100) : 0,
      points: correct * pointsForCorrect(config),
    };
  }).sort((a, b) => b.points - a.points || a.name.localeCompare(b.name));
}
