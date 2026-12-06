import { describe, expect, it, vi } from 'vitest';

// The modules under test import the Firebase config at load time; the pure functions never touch it.
vi.mock('../config/firebase', () => ({ db: {}, collectionOf: () => ({}), FieldValue: {}, auth: {}, Timestamp: {} }));
vi.mock('../config/storage', () => ({ bucket: () => ({}), claimUpload: vi.fn(), toMedia: vi.fn(), toMediaList: vi.fn() }));

import { createLessonSchema, createMaterialSchema, createTournamentSchema, trainingConfigSchema, updateLessonSchema } from '@brightminds/shared';
import { attendanceRate } from '../modules/dashboard/dashboard.routes';
import { addDays } from '../modules/lessons/lessons.service';
import { feesByStudent, totalsFor } from '../modules/payments/payments.service';
import { rankStandings } from '../modules/tournaments/tournaments.service';
import { can } from '../security/permissions';

describe('tournament standings', () => {
  const r = (studentId: string, correct: number, accuracy: number, at: number, suspicious = false) => ({ studentId, correct, total: 10, accuracy, points: correct, suspicious, completedAtMs: at });
  it('keeps each student\'s best attempt and counts attempts', () => {
    const s = rankStandings([r('a', 5, 50, 1), r('a', 8, 80, 2), r('b', 7, 70, 3)]);
    expect(s.map((x) => [x.rank, x.studentId, x.bestCorrect, x.attempts])).toEqual([[1, 'a', 8, 2], [2, 'b', 7, 1]]);
  });
  it('breaks ties by accuracy, then by who finished first', () => {
    const s = rankStandings([r('late', 8, 80, 20), r('early', 8, 80, 10), r('acc', 8, 90, 30)]);
    expect(s.map((x) => x.studentId)).toEqual(['acc', 'early', 'late']);
  });
  it('a suspiciously fast run scores zero but still uses an attempt', () => {
    const s = rankStandings([r('a', 10, 100, 1, true), r('b', 3, 30, 2)]);
    expect(s.map((x) => [x.studentId, x.bestCorrect, x.attempts])).toEqual([['b', 3, 1], ['a', 0, 1]]);
  });
});

describe('payments', () => {
  const fee = new Map([['c1', 50], ['c2', 30]]);
  it('sums the fees of each student\'s distinct courses', () => {
    const f = feesByStudent([{ studentIds: ['s1', 's2'], courseId: 'c1' }, { studentIds: ['s1'], courseId: 'c2' }, { studentIds: ['s1'], courseId: 'c1' }], fee);
    expect(Object.fromEntries(f)).toEqual({ s1: 80, s2: 50 });
  });
  it('uses the default amount only for students without a paid course, and skips them without one', () => {
    expect(Object.fromEntries(feesByStudent([{ studentIds: ['s3'] }], fee, 40))).toEqual({ s3: 40 });
    expect(feesByStudent([{ studentIds: ['s3'] }], fee).size).toBe(0);
  });
  it('totals expected, collected and due money', () => {
    const p = (amount: number, status: 'paid' | 'unpaid') => ({ id: 'x', studentId: 's', studentName: 'n', parentId: 'p', month: '2026-12', amount, status, paidAt: null, createdAt: null });
    expect(totalsFor('2026-12', [p(50, 'paid'), p(30, 'unpaid'), p(20.5, 'paid')])).toEqual({ month: '2026-12', count: 3, paidCount: 2, expected: 100.5, paid: 70.5, due: 30 });
  });
});

describe('dashboard + dates', () => {
  it('attendance rate counts present and late as attended', () => {
    expect(attendanceRate([{ records: { a: 'present', b: 'late' } }, { records: { a: 'absent', b: 'excused' } }])).toBe(50);
    expect(attendanceRate([])).toBeNull();
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-28', 7)).toBe('2027-01-04');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('input safety', () => {
  const lesson = { groupId: 'g', title: 'Mental 1', date: '2026-12-10', startTime: '17:30' };
  it('an online lesson needs an https meeting link', () => {
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'online' }).success).toBe(false);
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'online', meetingUrl: 'javascript:alert(1)' }).success).toBe(false);
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'online', meetingUrl: 'http://zoom.us/j/1' }).success).toBe(false);
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'online', meetingUrl: 'https://meet.google.com/abc-defg-hij' }).success).toBe(true);
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'offline' }).success).toBe(true);
  });
  it('rejects bad times and keeps weekly repeats bounded', () => {
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'offline', startTime: '25:00' }).success).toBe(false);
    expect(createLessonSchema.safeParse({ ...lesson, mode: 'offline', repeatWeeks: 27 }).success).toBe(false);
    expect(updateLessonSchema.safeParse({ status: 'cancelled' }).success).toBe(true);
  });
  it('a material is either a link or a file, never both or neither', () => {
    const base = { title: 'Abakus', type: 'video' as const };
    expect(createMaterialSchema.safeParse(base).success).toBe(false);
    expect(createMaterialSchema.safeParse({ ...base, url: 'https://youtu.be/x', file: { path: 'p', name: 'n' } }).success).toBe(false);
    expect(createMaterialSchema.safeParse({ ...base, url: 'https://youtu.be/x' }).success).toBe(true);
  });
  it('a tournament cannot end before it starts', () => {
    const t = { title: 'Dekabr kuboku', groupIds: ['g'], config: trainingConfigSchema.parse({}) };
    expect(createTournamentSchema.safeParse({ ...t, startDate: '2026-12-10', endDate: '2026-12-01' }).success).toBe(false);
    expect(createTournamentSchema.safeParse({ ...t, startDate: '2026-12-01', endDate: '2026-12-10' }).success).toBe(true);
  });
});

describe('permissions for the new modules', () => {
  it('only admins manage courses, payments and school-wide announcements', () => {
    for (const r of ['TEACHER', 'PARENT', 'STUDENT', 'CENTER_MANAGER'] as const) {
      expect(can(r, 'course:manage')).toBe(false); expect(can(r, 'payment:manage')).toBe(false); expect(can(r, 'notification:broadcast')).toBe(false);
    }
  });
  it('teachers schedule lessons and run tournaments; families only read', () => {
    expect(can('TEACHER', 'lesson:manage')).toBe(true); expect(can('TEACHER', 'tournament:manage')).toBe(true);
    for (const r of ['PARENT', 'STUDENT'] as const) { expect(can(r, 'lesson:manage')).toBe(false); expect(can(r, 'material:manage')).toBe(false); expect(can(r, 'lesson:read')).toBe(true); }
  });
  it('payments are visible to parents but not to students or teachers', () => {
    expect(can('PARENT', 'payment:read')).toBe(true); expect(can('STUDENT', 'payment:read')).toBe(false); expect(can('TEACHER', 'payment:read')).toBe(false);
  });
  it('only staff and teachers can upload files', () => {
    expect(can('TEACHER', 'upload:create')).toBe(true); expect(can('PARENT', 'upload:create')).toBe(false); expect(can('STUDENT', 'upload:create')).toBe(false);
  });
});
