import { Router } from 'express';
import { authRoutes } from '../modules/auth/auth.routes';
import { studentsRoutes } from '../modules/students/students.routes';
import { trainingRoutes } from '../modules/training/training.routes';
import { assignmentsRoutes } from '../modules/assignments/assignments.routes';
import { attendanceRoutes } from '../modules/attendance/attendance.routes';
import { groupsRoutes } from '../modules/groups/groups.routes';
import { progressRoutes } from '../modules/progress/progress.routes';
import { reportsRoutes } from '../modules/reports/reports.routes';
import { teachersRoutes } from '../modules/teachers/teachers.routes';
import { coursesRoutes } from '../modules/courses/courses.routes';
import { dashboardRoutes } from '../modules/dashboard/dashboard.routes';
import { lessonsRoutes } from '../modules/lessons/lessons.routes';
import { materialsRoutes } from '../modules/materials/materials.routes';
import { notificationsRoutes } from '../modules/notifications/notifications.routes';
import { paymentsRoutes } from '../modules/payments/payments.routes';
import { tournamentsRoutes } from '../modules/tournaments/tournaments.routes';
import { uploadsRoutes } from '../modules/uploads/uploads.routes';
import { enquiriesRoutes } from '../modules/enquiries/enquiries.routes';
import { accessRoutes } from '../modules/access/access.routes';
import { contractsRoutes } from '../modules/contracts/contracts.routes';

export const apiRouter = Router();
apiRouter.get('/health', (_req, res) => res.json({ success: true, data: { status: 'ok' } }));
apiRouter.use('/auth', authRoutes);
apiRouter.use('/students', studentsRoutes);
apiRouter.use('/training', trainingRoutes);
apiRouter.use('/teachers', teachersRoutes);
apiRouter.use('/groups', groupsRoutes);
apiRouter.use('/attendance', attendanceRoutes);
apiRouter.use('/assignments', assignmentsRoutes);
apiRouter.use('/reports', reportsRoutes);
apiRouter.use('/progress', progressRoutes);
apiRouter.use('/courses', coursesRoutes);
apiRouter.use('/lessons', lessonsRoutes);
apiRouter.use('/tournaments', tournamentsRoutes);
apiRouter.use('/materials', materialsRoutes);
apiRouter.use('/payments', paymentsRoutes);
apiRouter.use('/contracts', contractsRoutes); // enrolment contracts: admin sends, family signs and uploads back
apiRouter.use('/notifications', notificationsRoutes);
apiRouter.use('/dashboard', dashboardRoutes);
apiRouter.use('/uploads', uploadsRoutes);
apiRouter.use('/access', accessRoutes); // admins: approve self-registered accounts
apiRouter.use('/enquiries', enquiriesRoutes); // public: website trial-lesson form
