import { Router } from 'express';
import { z } from 'zod';
import { isoDate, saveAttendanceSchema, type GroupAttendance, type StudentAttendanceEntry, type UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { authenticate } from '../../middleware/authenticate';
import { requirePermission } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { audit } from '../../security/audit';
import { assertGroupAccess, assertStudentAccess } from '../../security/ownership';
import { ApiError } from '../../utils/api-error';
import { asyncHandler, ok } from '../../utils/http';
import { groupsRepository } from '../groups/groups.repository';
import { studentsRepository } from '../students/students.repository';

const col = () => collectionOf('attendance');
const docId = (groupId: string, date: string) => `${groupId}_${date}`; // one sheet per group per day → idempotent saves

export const attendanceService = {
  async forGroup(user: UserProfile, groupId: string, date: string): Promise<GroupAttendance> {
    assertGroupAccess(user, await groupsRepository.get(groupId));
    const s = await col().doc(docId(groupId, date)).get();
    return { groupId, date, records: s.exists ? s.data()!.records : {} };
  },
  async save(user: UserProfile, input: GroupAttendance): Promise<GroupAttendance> {
    const group = await groupsRepository.get(input.groupId);
    assertGroupAccess(user, group);
    const members = new Set((group as any).studentIds as string[]);
    if (Object.keys(input.records).some((k) => !members.has(k))) throw new ApiError(422, 'INVALID_STUDENT', 'Student is not in this group');
    await col().doc(docId(input.groupId, input.date)).set({
      groupId: input.groupId, groupName: (group as any).name, date: input.date, records: input.records,
      studentIds: Object.keys(input.records), updatedBy: user.id, updatedAt: FieldValue.serverTimestamp(),
    });
    await audit(user.id, 'attendance.saved', { type: 'group', id: input.groupId }, { date: input.date });
    return input;
  },
  async forStudent(user: UserProfile, studentId: string): Promise<StudentAttendanceEntry[]> {
    assertStudentAccess(user, await studentsRepository.get(studentId));
    const snap = await col().where('studentIds', 'array-contains', studentId).get(); // sorted in memory: no composite index
    return snap.docs.sort((a, b) => String(b.data().date).localeCompare(String(a.data().date))).slice(0, 120).map((d) => {
      const x = d.data();
      return { date: x.date, groupId: x.groupId, groupName: x.groupName, status: x.records[studentId] };
    });
  },
};

export const attendanceRoutes = Router();
attendanceRoutes.use(authenticate);
attendanceRoutes.get('/', requirePermission('attendance:read'), validate(z.object({ groupId: z.string().min(1), date: isoDate }), 'query'),
  asyncHandler(async (req, res) => ok(res, await attendanceService.forGroup(req.user!, req.validatedQuery.groupId, req.validatedQuery.date))));
attendanceRoutes.put('/', requirePermission('attendance:write'), validate(saveAttendanceSchema),
  asyncHandler(async (req, res) => ok(res, await attendanceService.save(req.user!, req.body), 'Saved')));
attendanceRoutes.get('/student/:studentId', requirePermission('attendance:read'),
  asyncHandler(async (req, res) => ok(res, await attendanceService.forStudent(req.user!, req.params.studentId))));
