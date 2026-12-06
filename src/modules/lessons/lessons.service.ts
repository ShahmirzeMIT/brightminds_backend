import { randomUUID } from 'node:crypto';
import type { CreateLessonInput, Lesson, UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf, db } from '../../config/firebase';
import { audit } from '../../security/audit';
import { assertGroupAccess } from '../../security/ownership';
import { visibleGroups, whereIn } from '../../security/scope';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { groupsRepository, type GroupDoc } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';
import { teachersService } from '../teachers/teachers.routes';

export const lessonsCol = () => collectionOf('lessons');
type LessonDoc = Omit<Lesson, 'teacherId' | 'teacherName'>;
const toDoc = (s: FirebaseFirestore.DocumentSnapshot): LessonDoc => {
  const d = s.data()!;
  return { id: s.id, groupId: d.groupId, groupName: d.groupName, seriesId: d.seriesId, title: d.title, date: d.date, startTime: d.startTime,
    durationMin: d.durationMin, mode: d.mode, meetingUrl: d.meetingUrl, room: d.room, note: d.note, status: d.status ?? 'scheduled', createdAt: toIso(d.createdAt) };
};
/** YYYY-MM-DD + n days, calendar arithmetic in UTC so DST never shifts the date. */
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10);
};
const byTime = (a: Lesson, b: Lesson) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);
const fmtDate = (date: string) => `${date.slice(8, 10)}.${date.slice(5, 7)}`;

/** The teacher shown for a lesson is the group's current teacher (it follows reassignment). */
async function withTeachers(docs: LessonDoc[], groups: Map<string, GroupDoc>): Promise<Lesson[]> {
  const teacherIds = [...new Set(docs.map((l) => groups.get(l.groupId)?.teacherId).filter((x): x is string => !!x))];
  const names = await teachersService.names(teacherIds);
  return docs.map((l) => {
    const teacherId = groups.get(l.groupId)?.teacherId ?? '';
    return { ...l, groupName: groups.get(l.groupId)?.name ?? l.groupName, teacherId, teacherName: names.get(teacherId) ?? '—' };
  });
}

async function loadAccessible(user: UserProfile, id: string) {
  const s = await lessonsCol().doc(id).get();
  if (!s.exists) throw ApiError.notFound('Lesson not found');
  const lesson = toDoc(s);
  const group = await groupsRepository.get(lesson.groupId);
  assertGroupAccess(user, group);
  return { lesson, group: group as GroupDoc, ref: s.ref };
}

export const lessonsService = {
  async list(user: UserProfile, from: string, to: string, groupId?: string): Promise<Lesson[]> {
    const scoped = await visibleGroups(user);
    let docs: LessonDoc[];
    let groups: GroupDoc[];
    if (scoped === null) { // admin: one range query on a single field (automatic index)
      groups = await groupsRepository.list();
      docs = (await lessonsCol().where('date', '>=', from).where('date', '<=', to).get()).docs.map(toDoc);
    } else {
      groups = scoped;
      const ids = groups.map((g) => g.id).filter((g) => !groupId || g === groupId);
      docs = (await whereIn('lessons', 'groupId', ids)).map(toDoc).filter((l) => l.date >= from && l.date <= to);
    }
    if (groupId) docs = docs.filter((l) => l.groupId === groupId);
    return (await withTeachers(docs, new Map(groups.map((g) => [g.id, g])))).sort(byTime);
  },

  async create(user: UserProfile, input: CreateLessonInput) {
    const group = await groupsRepository.get(input.groupId);
    assertGroupAccess(user, group);
    const { repeatWeeks = 1, ...fields } = input;
    const seriesId = repeatWeeks > 1 ? randomUUID() : undefined;
    const batch = db.batch();
    const refs = Array.from({ length: repeatWeeks }, (_, i) => {
      const ref = lessonsCol().doc();
      batch.set(ref, { ...fields, date: addDays(input.date, i * 7), groupName: group.name ?? '', seriesId, status: 'scheduled',
        createdBy: user.id, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      return ref;
    });
    await batch.commit();
    await audit(user.id, 'lesson.created', { type: 'group', id: input.groupId }, { count: repeatWeeks, date: input.date });
    const when = `${fmtDate(input.date)} ${input.startTime}${repeatWeeks > 1 ? ` (×${repeatWeeks})` : ''}`;
    await notificationsService.send(await notificationsService.groupAudience([input.groupId]),
      { type: 'lesson', event: 'lessonCreated', params: { title: input.title, when, group: (group as GroupDoc).name },
        title: `${input.title} · ${when}`, body: (group as GroupDoc).name, link: '/app/lessons' });
    const created = await Promise.all(refs.map(async (r) => toDoc(await r.get())));
    return withTeachers(created, new Map([[group.id, group as GroupDoc]]));
  },

  async update(user: UserProfile, id: string, patch: Partial<Lesson>) {
    const { lesson, ref } = await loadAccessible(user, id);
    let group = await groupsRepository.get(patch.groupId ?? lesson.groupId);
    if (patch.groupId && patch.groupId !== lesson.groupId) assertGroupAccess(user, group); // moving it needs access to both groups
    const data: Record<string, unknown> = { ...patch, updatedAt: FieldValue.serverTimestamp() };
    if (patch.groupId) data.groupName = group?.name;
    for (const k of ['meetingUrl', 'room', 'note'] as const) if (k in patch && patch[k] === undefined) data[k] = FieldValue.delete();
    if (patch.mode === 'offline') data.meetingUrl = FieldValue.delete();
    await ref.update(data);
    await audit(user.id, 'lesson.updated', { type: 'lesson', id });
    if (patch.status && patch.status !== lesson.status) {
      const when = `${fmtDate(lesson.date)} ${lesson.startTime}`;
      await notificationsService.send(await notificationsService.groupAudience([lesson.groupId]),
        { type: 'lesson', event: patch.status === 'cancelled' ? 'lessonCancelled' : 'lessonRestored', params: { title: lesson.title, when, group: lesson.groupName },
          title: `${lesson.title} · ${when}`, body: patch.status, link: '/app/lessons' }, user.id);
    }
    return (await withTeachers([toDoc(await ref.get())], new Map(group ? [[group.id, group as GroupDoc]] : [])))[0];
  },

  /** Deletes one lesson, or with `series` this and every later lesson of the same weekly series. */
  async remove(user: UserProfile, id: string, series: boolean) {
    const { lesson, ref } = await loadAccessible(user, id);
    const refs = series && lesson.seriesId
      ? (await lessonsCol().where('seriesId', '==', lesson.seriesId).get()).docs.filter((d) => d.data().date >= lesson.date).map((d) => d.ref)
      : [ref];
    for (let i = 0; i < refs.length; i += 450) { const b = db.batch(); refs.slice(i, i + 450).forEach((r) => b.delete(r)); await b.commit(); }
    await audit(user.id, 'lesson.deleted', { type: 'lesson', id }, { count: refs.length });
    return { deleted: refs.length };
  },
};
