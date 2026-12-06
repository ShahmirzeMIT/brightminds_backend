import type { Assignment, TrainingConfig } from '@brightminds/shared';
import { collectionOf } from '../../config/firebase';
import { ApiError } from '../../utils/api-error';
import { toIso } from '../../utils/dates';
import { groupsRepository } from '../groups/groups.repository';

export const assignmentsCol = () => collectionOf('assignments');
export const toAssignment = (s: FirebaseFirestore.DocumentSnapshot): Assignment => {
  const d = s.data()!;
  return { id: s.id, groupId: d.groupId, groupName: d.groupName, title: d.title, note: d.note, dueDate: d.dueDate, config: d.config,
    createdBy: d.createdBy, createdAt: toIso(d.createdAt), completedStudentIds: d.completedStudentIds ?? [] };
};
export const assignmentsRepository = {
  async get(id: string) { const s = await assignmentsCol().doc(id).get(); return s.exists ? toAssignment(s) : null; },
  /** The config a student must train with for this homework. 404 unless the student is in the assignment's group. */
  async configFor(assignmentId: string, studentId: string): Promise<TrainingConfig> {
    const a = await this.get(assignmentId);
    const group = a ? await groupsRepository.get(a.groupId) : null;
    if (!a || !group?.studentIds.includes(studentId)) throw ApiError.notFound('Assignment not found');
    return a.config;
  },
};
