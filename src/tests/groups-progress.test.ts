import { describe, expect, it } from 'vitest';
import { trainingConfigSchema, type UserProfile } from '@brightminds/shared';
import { canManageGroup } from '../security/ownership';
import { can } from '../security/permissions';
import { scoreGroupSession } from '../modules/training/group-scoring';
import { aggregateProgress } from '../modules/progress/progress.aggregate';
import { pointsForCorrect } from '../modules/training/training.engine';

const u = (role: UserProfile['role'], id: string): UserProfile => ({ id, role, email: null, displayName: 'x', status: 'active', locale: 'az' });

describe('group access', () => {
  const g = { id: 'g1', teacherId: 't1' };
  it('teacher manages only own groups', () => { expect(canManageGroup(u('TEACHER', 't1'), g)).toBe(true); expect(canManageGroup(u('TEACHER', 't2'), g)).toBe(false); });
  it('admin manages all, parent none', () => { expect(canManageGroup(u('ADMIN', 'a'), g)).toBe(true); expect(canManageGroup(u('PARENT', 't1'), g)).toBe(false); });
  it('only admins create teachers and groups', () => {
    for (const r of ['TEACHER', 'PARENT', 'STUDENT', 'CENTER_MANAGER'] as const) { expect(can(r, 'teacher:manage')).toBe(false); expect(can(r, 'group:manage')).toBe(false); }
    expect(can('ADMIN', 'teacher:manage')).toBe(true);
  });
  it('parents read but never write teacher data', () => {
    expect(can('PARENT', 'report:read')).toBe(true); expect(can('PARENT', 'report:write')).toBe(false);
    expect(can('PARENT', 'attendance:write')).toBe(false); expect(can('PARENT', 'assignment:write')).toBe(false); expect(can('PARENT', 'training:group')).toBe(false);
  });
});

describe('group scoring', () => {
  const cfg = trainingConfigSchema.parse({ examples: 3 });
  const students = [{ id: 'a', firstName: 'Ali', lastName: 'B' }, { id: 'b', firstName: 'Nur', lastName: 'C' }];
  it('counts correct answers per student, missing = wrong, sorted by points', () => {
    const scores = scoreGroupSession(cfg, [5, 7, 9], { 0: { a: 5, b: 5 }, 1: { a: 7, b: null }, 2: { a: 1 } }, students);
    expect(scores.map((s) => [s.studentId, s.correct, s.accuracy])).toEqual([['a', 2, 67], ['b', 1, 33]]);
    expect(scores[0].points).toBe(2 * pointsForCorrect(cfg));
  });
});

describe('progress aggregation', () => {
  const now = new Date('2026-11-30T09:00:00Z');
  const at = (iso: string, correct = 4, total = 5, points = 40) => ({ completedAt: new Date(iso), correct, total, points });
  it('buckets by school-timezone day and month, with gaps filled', () => {
    // 2026-11-29T21:30Z is already 30 Nov in Baku (UTC+4)
    const p = aggregateProgress('s', [at('2026-11-29T21:30:00Z'), at('2026-11-30T08:00:00Z', 5, 5, 50), at('2026-10-02T10:00:00Z')], now);
    expect(p.days).toHaveLength(30);
    expect(p.months).toHaveLength(12);
    const today = p.days[p.days.length - 1];
    expect(today).toMatchObject({ key: '2026-11-30', sessions: 2, correct: 9, total: 10, accuracy: 90, points: 90 });
    expect(p.months.at(-1)!.key).toBe('2026-11');
    expect(p.months.at(-2)).toMatchObject({ key: '2026-10', sessions: 1 });
    expect(p.totals).toMatchObject({ sessions: 3, points: 130, streak: 1 });
  });
  it('streak survives until the end of the next day', () => {
    const p = aggregateProgress('s', [at('2026-11-29T08:00:00Z'), at('2026-11-28T08:00:00Z'), at('2026-11-26T08:00:00Z')], now);
    expect(p.totals.streak).toBe(2);
  });
});
