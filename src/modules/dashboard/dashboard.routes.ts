import { Router } from 'express';
import type { DashboardData, UserProfile } from '@brightminds/shared';
import { collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { isStaff, whereIn } from '../../security/scope';
import { dayKey, toIso } from '../../utils/dates';
import { asyncHandler, ok } from '../../utils/http';
import { groupsRepository } from '../groups/groups.repository';
import { addDays, lessonsService } from '../lessons/lessons.service';
import { currentMonth, paymentsService } from '../payments/payments.service';
import { tournamentsService } from '../tournaments/tournaments.service';
import { accessService } from '../access/access.service';

/** Pure (exported for tests): share of present + late marks over all marks. */
export function attendanceRate(sheets: { records: Record<string, string> }[]): number | null {
  const marks = sheets.flatMap((s) => Object.values(s.records ?? {}));
  return marks.length ? Math.round((marks.filter((m) => m === 'present' || m === 'late').length / marks.length) * 100) : null;
}

export async function dashboardFor(user: UserProfile): Promise<DashboardData> {
  const admin = isStaff(user);
  const today = dayKey(new Date());
  const from30 = addDays(today, -29);
  const groups = await groupsRepository.list(admin ? undefined : user.id);
  const groupIds = groups.map((g) => g.id);
  const studentIds = [...new Set(groups.flatMap((g) => g.studentIds))];

  const [counts, todayLessons, upcoming, attendance, results, reports, tournaments, payments, pendingAccess] = await Promise.all([
    admin
      ? Promise.all([
          collectionOf('students').count().get(), collectionOf('users').where('role', '==', 'TEACHER').count().get(), collectionOf('courses').count().get(),
        ]).then(([s, t, c]) => ({ students: s.data().count, teachers: t.data().count, groups: groups.length, courses: c.data().count }))
      : Promise.resolve({ students: studentIds.length, teachers: 1, groups: groups.length, courses: new Set(groups.map((g) => g.courseId).filter(Boolean)).size }),
    lessonsService.list(user, today, today),
    lessonsService.list(user, addDays(today, 1), addDays(today, 7)),
    admin
      ? collectionOf('attendance').where('date', '>=', from30).get().then((s) => s.docs.map((d) => d.data()))
      : whereIn('attendance', 'groupId', groupIds).then((d) => d.map((x) => x.data()).filter((x) => x.date >= from30)),
    // Training sessions per day: a single-field range for admins, per-student lookups for a teacher's own students.
    admin
      ? collectionOf('exerciseResults').where('completedAt', '>=', new Date(`${from30}T00:00:00Z`)).get().then((s) => s.docs.map((d) => d.data()))
      : whereIn('exerciseResults', 'studentId', studentIds).then((d) => d.map((x) => x.data())),
    admin
      ? collectionOf('lessonReports').orderBy('createdAt', 'desc').limit(6).get().then((s) => s.docs)
      : collectionOf('lessonReports').where('teacherId', '==', user.id).get().then((s) => s.docs),
    tournamentsService.list(user),
    admin ? paymentsService.list(user, { month: currentMonth() }).then((p) => p.totals) : Promise.resolve(null),
    admin ? accessService.pendingCount() : Promise.resolve(null),
  ]);

  const perDay = new Map<string, number>();
  for (let i = 0; i < 30; i++) perDay.set(addDays(from30, i), 0);
  for (const r of results) {
    const at = r.completedAt?.toDate?.() as Date | undefined;
    if (!at) continue;
    const k = dayKey(at);
    if (perDay.has(k)) perDay.set(k, perDay.get(k)! + 1);
  }
  const recentReports = reports.map((d) => {
    const x = d.data();
    return { id: d.id, studentId: x.studentId, groupName: x.groupName, teacherName: x.teacherName, date: x.date, rating: x.rating, note: x.note, createdAt: toIso(x.createdAt) };
  }).sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, 6).map(({ createdAt: _c, ...r }) => r);

  return {
    counts, todayLessons, upcomingLessons: upcoming.filter((l) => l.status === 'scheduled').length,
    attendanceRate30: attendanceRate(attendance as { records: Record<string, string> }[]),
    payments,
    pendingAccess,
    activeTournaments: tournaments.filter((t) => t.status === 'active').map(({ id, title, endDate, participants }) => ({ id, title, endDate, participants })),
    recentReports,
    sessions30: [...perDay.entries()].map(([key, sessions]) => ({ key, sessions })),
  };
}

export const dashboardRoutes = Router();
dashboardRoutes.use(authenticate);
dashboardRoutes.get('/', requirePermission('dashboard:read'), asyncHandler(async (req, res) => ok(res, await dashboardFor(req.user!))));
