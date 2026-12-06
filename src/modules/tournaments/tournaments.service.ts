import type { CreateTournamentInput, TrainingConfig, Tournament, TournamentDetail, TournamentStanding, TournamentStatus, UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf, db } from '../../config/firebase';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { isStaff, ownStudentIds, visibleGroups } from '../../security/scope';
import { ApiError } from '../../utils/api-error';
import { dayKey, toIso } from '../../utils/dates';
import { groupsRepository } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';

export const tournamentsCol = () => collectionOf('tournaments');
const statusOf = (start: string, end: string, today = dayKey(new Date())): TournamentStatus => (today < start ? 'upcoming' : today > end ? 'finished' : 'active');

type TournamentDoc = Omit<Tournament, 'status' | 'participants'> & { participantIds: string[] };
const toDoc = (s: FirebaseFirestore.DocumentSnapshot): TournamentDoc => {
  const d = s.data()!;
  return { id: s.id, title: d.title, description: d.description, startDate: d.startDate, endDate: d.endDate, groupIds: d.groupIds ?? [],
    groupNames: d.groupNames ?? [], attemptsLimit: d.attemptsLimit ?? 3, config: d.config, createdBy: d.createdBy, createdAt: toIso(d.createdAt),
    participantIds: d.participantIds ?? [] };
};
const toPublic = ({ participantIds, ...t }: TournamentDoc): Tournament => ({ ...t, status: statusOf(t.startDate, t.endDate), participants: participantIds.length });

/** Pure ranking (exported for tests): best attempt per student by correct answers, then accuracy, then who got there first. */
export function rankStandings(
  results: { studentId: string; correct: number; total: number; accuracy: number; points: number; suspicious?: boolean; completedAtMs: number }[],
): Omit<TournamentStanding, 'name' | 'isMine'>[] {
  const best = new Map<string, { correct: number; accuracy: number; points: number; at: number; attempts: number }>();
  for (const r of results) {
    const cur = best.get(r.studentId);
    const attempts = (cur?.attempts ?? 0) + 1;
    const score = r.suspicious ? { correct: 0, accuracy: 0, points: 0 } : { correct: r.correct, accuracy: r.accuracy, points: r.points };
    const better = !cur || score.correct > cur.correct || (score.correct === cur.correct && score.accuracy > cur.accuracy)
      || (score.correct === cur.correct && score.accuracy === cur.accuracy && r.completedAtMs < cur.at);
    best.set(r.studentId, better ? { ...score, at: r.completedAtMs, attempts } : { ...cur!, attempts });
  }
  return [...best.entries()]
    .sort(([, a], [, b]) => b.correct - a.correct || b.accuracy - a.accuracy || a.at - b.at)
    .map(([studentId, b], i) => ({ rank: i + 1, studentId, bestCorrect: b.correct, bestAccuracy: b.accuracy, bestPoints: b.points, attempts: b.attempts }));
}

async function canSee(user: UserProfile, t: TournamentDoc) {
  const groups = await visibleGroups(user);
  return groups === null || groups.some((g) => t.groupIds.includes(g.id));
}

export const tournamentsService = {
  async list(user: UserProfile): Promise<Tournament[]> {
    const all = (await tournamentsCol().get()).docs.map(toDoc);
    const groups = await visibleGroups(user);
    const mine = groups === null ? all : all.filter((t) => groups.some((g) => t.groupIds.includes(g.id)));
    const order: Record<TournamentStatus, number> = { active: 0, upcoming: 1, finished: 2 };
    return mine.map(toPublic).sort((a, b) => order[a.status] - order[b.status] || b.startDate.localeCompare(a.startDate));
  },

  async create(user: UserProfile, input: CreateTournamentInput) {
    const groups = await Promise.all(input.groupIds.map((g) => groupsRepository.get(g)));
    groups.forEach((g) => assertGroupAccess(user, g)); // a teacher may only enter their own groups
    const ref = tournamentsCol().doc();
    await ref.set({ ...input, groupNames: groups.map((g) => g!.name), participantIds: [], createdBy: user.id, createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'tournament.created', { type: 'tournament', id: ref.id });
    await notificationsService.send(await notificationsService.groupAudience(input.groupIds),
      { type: 'tournament', event: 'tournamentCreated', params: { title: input.title, from: input.startDate, to: input.endDate },
        title: input.title, body: `${input.startDate} – ${input.endDate}`, link: '/app/tournaments' }, user.id);
    return toPublic(toDoc(await ref.get()));
  },

  async remove(user: UserProfile, id: string) {
    const s = await tournamentsCol().doc(id).get();
    if (!s.exists) throw ApiError.notFound('Tournament not found');
    const t = toDoc(s);
    if (!isStaff(user)) { // a teacher deletes only a tournament they created
      if (t.createdBy !== user.id) throw ApiError.notFound('Tournament not found');
    }
    await s.ref.delete();
    await audit(user.id, 'tournament.deleted', { type: 'tournament', id });
  },

  async detail(user: UserProfile, id: string): Promise<TournamentDetail> {
    const s = await tournamentsCol().doc(id).get();
    if (!s.exists) throw ApiError.notFound('Tournament not found');
    const t = toDoc(s);
    if (!(await canSee(user, t))) throw ApiError.notFound('Tournament not found');

    const results = (await collectionOf('exerciseResults').where('tournamentId', '==', id).get()).docs.map((d) => {
      const x = d.data();
      return { studentId: x.studentId, correct: x.correct ?? 0, total: x.total ?? 0, accuracy: x.accuracy ?? 0, points: x.points ?? 0,
        suspicious: !!x.suspicious, completedAtMs: x.completedAt?.toMillis?.() ?? 0 };
    });
    const ranked = rankStandings(results);
    const studentDocs = ranked.length ? await db.getAll(...ranked.map((r) => collectionOf('students').doc(r.studentId))) : [];
    const info = new Map(studentDocs.filter((d) => d.exists).map((d) => [d.id, d.data()!]));
    const staff = user.role === 'TEACHER' || isStaff(user);
    const own = new Set(await ownStudentIds(user));
    // Families see other children only as "First L." (and only those who opted into leaderboards); staff see full names.
    const standings: TournamentStanding[] = ranked.map((r) => {
      const st = info.get(r.studentId);
      const full = st ? `${st.firstName} ${st.lastName}` : '—';
      const name = staff || own.has(r.studentId) ? full : st?.leaderboardOptIn ? `${st.firstName} ${String(st.lastName ?? '').slice(0, 1)}.` : '';
      return { ...r, name, isMine: own.has(r.studentId) };
    });
    const myAttempts = Object.fromEntries([...own].map((sid) => [sid, standings.find((x) => x.studentId === sid)?.attempts ?? 0]));
    return { ...toPublic(t), standings, myAttempts };
  },

  /**
   * The config a student must play with. Checks: the student is in one of the tournament's groups,
   * the tournament is running today, and attempts are left. Attempts count started sessions, so
   * abandoning a bad run does not give a free retry.
   */
  async configFor(tournamentId: string, studentId: string): Promise<TrainingConfig> {
    const s = await tournamentsCol().doc(tournamentId).get();
    if (!s.exists) throw ApiError.notFound('Tournament not found');
    const t = toDoc(s);
    const inGroup = (await groupsRepository.listForStudent(studentId)).some((g) => t.groupIds.includes(g.id));
    if (!inGroup) throw ApiError.notFound('Tournament not found');
    const status = statusOf(t.startDate, t.endDate);
    if (status !== 'active') throw new ApiError(409, status === 'upcoming' ? 'TOURNAMENT_NOT_STARTED' : 'TOURNAMENT_FINISHED', status === 'upcoming' ? 'The tournament has not started yet' : 'The tournament is over');
    const started = (await collectionOf('trainingSessions').where('tournamentId', '==', tournamentId).get()).docs.filter((d) => d.data().studentId === studentId).length;
    if (started >= t.attemptsLimit) throw new ApiError(409, 'NO_ATTEMPTS_LEFT', 'No attempts left');
    await s.ref.update({ participantIds: FieldValue.arrayUnion(studentId) });
    return t.config;
  },
};
