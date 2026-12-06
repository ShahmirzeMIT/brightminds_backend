import type { ProgressBucket, StudentProgress } from '@brightminds/shared';
import { dayKey, monthKey } from '../../utils/dates';

export interface ResultPoint { completedAt: Date; correct: number; total: number; points: number }
const DAY = 86_400_000;

const bucket = (key: string): ProgressBucket => ({ key, sessions: 0, correct: 0, total: 0, accuracy: 0, points: 0 });
const add = (b: ProgressBucket, r: ResultPoint) => { b.sessions++; b.correct += r.correct; b.total += r.total; b.points += r.points; };
const finish = (b: ProgressBucket) => ({ ...b, accuracy: b.total ? Math.round((b.correct / b.total) * 100) : 0 });

/** Pure: daily (30 d) and monthly (12 mo) buckets, oldest first, empty periods included so charts have no gaps. */
export function aggregateProgress(studentId: string, results: ResultPoint[], now = new Date()): StudentProgress {
  const days = new Map<string, ProgressBucket>();
  for (let i = 29; i >= 0; i--) { const k = dayKey(new Date(now.getTime() - i * DAY)); days.set(k, bucket(k)); }
  const months = new Map<string, ProgressBucket>();
  const [y, m] = monthKey(now).split('-').map(Number);
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    months.set(k, bucket(k));
  }
  const all = bucket('all');
  const activeDays = new Set<string>();
  for (const r of results) {
    const dk = dayKey(r.completedAt);
    activeDays.add(dk);
    const db_ = days.get(dk); if (db_) add(db_, r);
    const mb = months.get(monthKey(r.completedAt)); if (mb) add(mb, r);
    add(all, r);
  }
  // Streak: consecutive active days ending today (or yesterday, so it doesn't reset before today's practice).
  let streak = 0;
  let cursor = now.getTime();
  if (!activeDays.has(dayKey(new Date(cursor)))) cursor -= DAY;
  while (activeDays.has(dayKey(new Date(cursor)))) { streak++; cursor -= DAY; }
  const total = finish(all);
  return {
    studentId,
    days: [...days.values()].map(finish),
    months: [...months.values()].map(finish),
    totals: { sessions: total.sessions, accuracy: total.accuracy, points: total.points, streak },
  };
}
