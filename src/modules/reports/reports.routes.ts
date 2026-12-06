import { Router } from 'express';
import { z } from 'zod';
import { createReportSchema, type CreateReportInput, type LessonReport, type UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { claimUpload, toMediaList, type StoredFile } from '../../config/storage';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { assertGroupAccess, assertStudentAccess } from '../../security/ownership';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { asyncHandler, ok } from '../../utils/http';
import { groupsRepository } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';
import { studentsRepository } from '../students/students.repository';

const col = () => collectionOf('lessonReports');
const toReport = async (s: FirebaseFirestore.DocumentSnapshot): Promise<LessonReport> => {
  const d = s.data()!;
  return { id: s.id, groupId: d.groupId, groupName: d.groupName, studentId: d.studentId, teacherId: d.teacherId, teacherName: d.teacherName,
    date: d.date, rating: d.rating, topics: d.topics, note: d.note, media: await toMediaList(d.media as StoredFile[] | undefined), createdAt: toIso(d.createdAt) };
};
const toReports = (docs: FirebaseFirestore.DocumentSnapshot[]) => Promise.all(docs.map(toReport));

// Sorted in memory so the queries need no composite index.
const newest = (r: LessonReport[], n: number) => r.sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? '').localeCompare(a.createdAt ?? '')).slice(0, n);

export const reportsService = {
  async create(user: UserProfile, input: CreateReportInput) {
    const group = await groupsRepository.get(input.groupId);
    assertGroupAccess(user, group);
    if (!(group as any).studentIds.includes(input.studentId)) throw new ApiError(422, 'INVALID_STUDENT', 'Student is not in this group');
    // Each attached file must be one this teacher uploaded; type and size are read from Storage.
    const media = await Promise.all((input.media ?? []).map((m) => claimUpload(user, m)));
    const ref = col().doc();
    await ref.set({ ...input, media, groupName: (group as any).name, teacherId: user.id, teacherName: user.displayName, createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'report.created', { type: 'student', id: input.studentId });
    await notificationsService.send(await notificationsService.familyOf([input.studentId]),
      { type: 'report', event: 'reportCreated', params: { teacher: user.displayName, group: (group as any).name },
        title: `${user.displayName}: ${(group as any).name}`, body: input.note.slice(0, 160), link: '/app/reports' });
    return toReport(await ref.get());
  },
  async forStudent(user: UserProfile, studentId: string) {
    assertStudentAccess(user, await studentsRepository.get(studentId));
    return newest(await toReports((await col().where('studentId', '==', studentId).get()).docs), 60);
  },
  async forGroup(user: UserProfile, groupId: string) {
    assertGroupAccess(user, await groupsRepository.get(groupId));
    return newest(await toReports((await col().where('groupId', '==', groupId).get()).docs), 100);
  },
};

const listQuery = z.object({ groupId: z.string().min(1).optional(), studentId: z.string().min(1).optional() })
  .refine((q) => !!q.groupId !== !!q.studentId, 'Pass exactly one of groupId or studentId');
export const reportsRoutes = Router();
reportsRoutes.use(authenticate);
reportsRoutes.get('/', requirePermission('report:read'), validate(listQuery, 'query'), asyncHandler(async (req, res) => {
  const { groupId, studentId } = req.validatedQuery;
  ok(res, groupId ? await reportsService.forGroup(req.user!, groupId) : await reportsService.forStudent(req.user!, studentId));
}));
reportsRoutes.post('/', requirePermission('report:write'), validate(createReportSchema),
  asyncHandler(async (req, res) => ok(res, await reportsService.create(req.user!, req.body), 'Report sent', 201)));
