import { z } from 'zod';

/* ---------- Roles ---------- */
export const ROLES = ['SUPER_ADMIN', 'ADMIN', 'CENTER_MANAGER', 'TEACHER', 'PARENT', 'STUDENT'] as const;
export type Role = (typeof ROLES)[number];
export const STAFF_ROLES: Role[] = ['SUPER_ADMIN', 'ADMIN'];

/* ---------- API contract ---------- */
export interface ApiSuccess<T> { success: true; data: T; message?: string }
export interface ApiErrorBody {
  success: false;
  error: { code: string; message: string; details?: unknown[] };
}
export interface Paginated<T> {
  items: T[];
  pagination: { page: number; limit: number; total: number; totalPages: number };
}
export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
});

/* ---------- Users ---------- */
export const USER_STATUSES = ['active', 'inactive', 'pending', 'rejected'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
/** A self-registered account (Google or email/password) as the admin sees it on the access screen. */
/**
 * Who someone says they are when they register themselves. Only a wish: the account gets a role when an
 * admin approves it, and the admin can change the choice.
 *  - parent  → PARENT (adds their children);
 *  - student → STUDENT bound to a new student record of their own;
 *  - trainee → a teacher who wants to LEARN (teacher-training programmes): a STUDENT account of kind "trainee";
 *  - teacher → TEACHER, someone who teaches lessons at the school.
 */
export const SIGNUP_ROLES = ['parent', 'student', 'trainee', 'teacher'] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];
export interface AccessRequest {
  id: string; displayName: string; email: string | null; status: 'pending' | 'rejected';
  provider: 'google' | 'password' | 'other'; createdAt: string | null;
  signupAs: SignupRole; age: number | null;
}
export const approveAccessSchema = z.object({ signupAs: z.enum(SIGNUP_ROLES).optional() }).default({});
export type ApproveAccessInput = z.infer<typeof approveAccessSchema>;
export interface UserProfile {
  id: string;
  email: string | null;
  displayName: string;
  role: Role;
  /** pending/rejected: a self-registered account waiting for (or refused) admin approval; it cannot use the API. */
  status: UserStatus;
  studentId?: string; // only for STUDENT accounts
  /** What the person chose at self-registration (see SIGNUP_ROLES). */
  signupAs?: SignupRole;
  locale: 'az' | 'en' | 'ru' | 'tr';
}
export const registerParentSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  locale: z.enum(['az', 'en', 'ru', 'tr']).default('az'),
  signupAs: z.enum(SIGNUP_ROLES).default('parent'),
  /** Only for students: the age goes onto their student record. */
  age: z.number().int().optional(),
  acceptedTerms: z.literal(true),
  acceptedPrivacy: z.literal(true),
}).superRefine((v, ctx) => {
  if (v.signupAs === 'student' && (v.age === undefined || v.age < 5 || v.age > 18))
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['age'], message: 'Age 5–18 is required for students' });
}).transform(({ age, ...v }) => (v.signupAs === 'student' ? { ...v, age } : v));
export type RegisterParentInput = z.infer<typeof registerParentSchema>;

/* ---------- Students ---------- */
// Optional login email: when this address signs in (Google or verified email) it becomes the child's own STUDENT account.
const optionalEmail = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().trim().toLowerCase().email().optional());
export const createStudentSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().min(1).max(60),
  age: z.number().int().min(5).max(18),
  email: optionalEmail,
  leaderboardOptIn: z.boolean().default(false),
});
export const updateStudentSchema = createStudentSchema.partial();
export type CreateStudentInput = z.infer<typeof createStudentSchema>;
export interface Student {
  id: string;
  parentId: string;
  firstName: string;
  lastName: string;
  age: number;
  /** "trainee": an adult teacher learning a teacher-training programme (self-registered). Absent = a child. */
  kind?: 'trainee';
  email?: string;            // login email for the child's own account
  hasLogin?: boolean;        // the child has already signed in with that email
  points?: number;
  status: 'active' | 'inactive';
  leaderboardOptIn: boolean;
  createdAt: string;
}

/* ---------- Training (mirrors the reference trainer's settings) ---------- */
export const OPERATIONS = ['addsub', 'multiply', 'divide'] as const;
export type Operation = (typeof OPERATIONS)[number];

/**
 * Soroban laws, identified by the signed digit being added/subtracted in a column.
 * Laws on 5 («Братья»): +1…+4 done as +5−n, −1…−4 done as −5+n.
 * Laws on 10 («Друзья»; with a 5-law inside also «Товарищи»): +1…+9 done as +10−n, −1…−9 done as −10+n.
 */
export const FIVE_LAWS = [-4, -3, -2, -1, 1, 2, 3, 4] as const;
export const TEN_LAWS = [1, 2, 3, 4, 5, 6, 7, 8, 9, -9, -8, -7, -6, -5, -4, -3, -2, -1] as const;
/** Human formula, e.g. lawFormula('five', 1) = "+1 (-4+5)", lawFormula('ten', -3) = "-3 (-10+7)". */
export function lawFormula(kind: 'five' | 'ten', code: number) {
  const base = kind === 'five' ? 5 : 10;
  const n = Math.abs(code);
  const sign = code > 0 ? '+' : '-';
  return code > 0 ? `${sign}${n} (-${base - n}+${base})` : `${sign}${n} (-${base}+${base - n})`;
}
/** 'any' = every law allowed («Любой»); [] = no laws; [codes] = only these, and each example practises one of them. */
export type LawSelection = 'any' | number[];
const lawSelection = (codes: readonly number[]) => z.preprocess(
  (v) => (v === 'allow' ? 'any' : v === 'forbid' ? [] : v), // legacy values from older saved configs
  z.union([z.literal('any'), z.array(z.number().int().refine((n) => codes.includes(n), 'Unknown law')).max(codes.length)
    .transform((a) => [...new Set(a)])]),
).default('any') as z.ZodType<LawSelection, z.ZodTypeDef, unknown>;

export const trainingConfigSchema = z.object({
  operation: z.enum(OPERATIONS).default('addsub'),
  digits: z.number().int().min(1).max(3).default(1),          // «Разрядность чисел»
  count: z.number().int().min(2).max(20).default(5),          // «Количество чисел в примере»
  examples: z.number().int().min(1).max(50).default(5),       // «Количество примеров»
  intervalMs: z.number().int().min(150).max(5000).default(1000), // «Пауза при показе чисел»
  startPauseMs: z.number().int().min(0).max(10000).default(1500), // «Пауза перед стартом»
  answerPauseSec: z.number().int().min(3).max(300).default(20),  // «Пауза для ввода ответа»
  resultPauseMs: z.number().int().min(0).max(10000).default(1500), // «Пауза для показа результата»
  allowNegativeResult: z.boolean().default(false),
  lawsFive: lawSelection(FIVE_LAWS),  // «Законы на 5»
  lawsTen: lawSelection(TEN_LAWS),    // «Законы на 10»
  // presentation options (client side only, but validated + saved with the session)
  voiceNumbers: z.boolean().default(false),
  voiceHints: z.boolean().default(false),
  randomPosition: z.boolean().default(false),
  randomColor: z.boolean().default(false),
  randomFont: z.boolean().default(false),
  hideResult: z.boolean().default(false),   // «Не показывать результат после примера»
  fontSize: z.number().int().min(24).max(320).default(300), // capped by the stage size on screen
});
export type TrainingConfig = z.infer<typeof trainingConfigSchema>;

export const createSessionSchema = z.object({
  studentId: z.string().min(1),
  config: trainingConfigSchema,
  assignmentId: z.string().min(1).optional(), // when set, the server uses the assignment's config, not this one
  tournamentId: z.string().min(1).optional(), // same: the tournament's config is used
}).refine((b) => !(b.assignmentId && b.tournamentId), 'Pass at most one of assignmentId or tournamentId');
export const submitAnswerSchema = z.object({
  index: z.number().int().min(0).max(49),
  answer: z.number().finite().nullable(), // null = skipped / timeout
});

export interface TrainingExample { numbers: number[]; operation: Operation }
export interface SessionStarted {
  sessionId: string;
  config: TrainingConfig;
  examples: TrainingExample[]; // numbers to DISPLAY; answers are never included
}
export interface AnswerFeedback {
  index: number;
  correct: boolean | null;       // null when config.hideResult
  correctAnswer: number | null;  // revealed only AFTER submission, and not when hideResult
  completed: boolean;
  summary?: SessionSummary; // present once the last example is answered
}
export interface SessionSummary {
  sessionId: string;
  correct: number;
  total: number;
  accuracy: number;
  points: number;
  suspicious: boolean;
}

/* ---------- Shared helpers ---------- */
const id = z.string().trim().min(1).max(128);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/* ---------- Teachers (admin) ---------- */
export const createTeacherSchema = z.object({
  displayName: z.string().trim().min(2).max(80),
  email: z.string().trim().toLowerCase().email(),
  // Optional: without a password the teacher simply signs in with Google using this email.
  password: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8).max(100).optional()),
  locale: z.enum(['az', 'en', 'ru', 'tr']).default('az'),
});
export type CreateTeacherInput = z.infer<typeof createTeacherSchema>;
/** Staff roles shown on the Teachers page. An admin can move people between TEACHER and ADMIN; SUPER_ADMIN is never changed there. */
export const STAFF_LIST_ROLES = ['TEACHER', 'ADMIN', 'SUPER_ADMIN'] as const;
export type StaffListRole = (typeof STAFF_LIST_ROLES)[number];
export const setStaffRoleSchema = z.object({ role: z.enum(['TEACHER', 'ADMIN']) });
export type SetStaffRoleInput = z.infer<typeof setStaffRoleSchema>;
export interface TeacherSummary { id: string; displayName: string; email: string | null; role: StaffListRole; status: 'active' | 'inactive' | 'invited' }

/* ---------- Groups ---------- */
export const createGroupSchema = z.object({
  name: z.string().trim().min(1).max(80),
  teacherId: id,
  schedule: z.string().trim().max(120).optional(),
  courseId: z.preprocess((v) => (v === '' || v === null ? undefined : v), id.optional()),
});
export const updateGroupSchema = createGroupSchema.partial();
export const groupMembersSchema = z.object({ studentIds: z.array(id).max(40) });
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export interface StudentBrief { id: string; firstName: string; lastName: string; points?: number }
export interface Group {
  id: string;
  name: string;
  teacherId: string;
  teacherName: string;
  schedule?: string;
  courseId?: string;
  studentIds: string[];
  createdAt: string | null;
}
export interface GroupDetail extends Group { students: StudentBrief[] }

/* ---------- Group training (one screen, many students) ---------- */
export const createGroupSessionSchema = z.object({ groupId: id, config: trainingConfigSchema });
export const submitGroupAnswersSchema = z.object({
  index: z.number().int().min(0).max(49),
  answers: z.record(id, z.number().finite().nullable()), // studentId → answer (null = no answer)
});
export interface GroupSessionStarted {
  sessionId: string;
  config: TrainingConfig;
  examples: TrainingExample[];
  students: StudentBrief[];
}
export interface GroupStudentScore { studentId: string; name: string; correct: number; total: number; accuracy: number; points: number }
export interface GroupAnswerFeedback {
  index: number;
  correctAnswer: number;
  perStudent: Record<string, boolean>;
  completed: boolean;
  summary?: { sessionId: string; total: number; students: GroupStudentScore[] };
}

/* ---------- Attendance ---------- */
export const ATTENDANCE_STATUSES = ['present', 'late', 'absent', 'excused'] as const;
export type AttendanceStatus = (typeof ATTENDANCE_STATUSES)[number];
export const saveAttendanceSchema = z.object({
  groupId: id,
  date: isoDate,
  records: z.record(id, z.enum(ATTENDANCE_STATUSES)),
});
export interface GroupAttendance { groupId: string; date: string; records: Record<string, AttendanceStatus> }
export interface StudentAttendanceEntry { date: string; groupId: string; groupName: string; status: AttendanceStatus }

/* ---------- Assignments ---------- */
export const createAssignmentSchema = z.object({
  groupId: id,
  title: z.string().trim().min(1).max(120),
  note: z.string().trim().max(500).optional(),
  dueDate: isoDate.optional(),
  config: trainingConfigSchema,
});
export type CreateAssignmentInput = z.infer<typeof createAssignmentSchema>;
export interface Assignment {
  id: string;
  groupId: string;
  groupName: string;
  title: string;
  note?: string;
  dueDate?: string;
  config: TrainingConfig;
  createdBy: string;
  createdAt: string | null;
  completedStudentIds: string[];
}

/* ---------- Lesson reports (teacher → parent) ---------- */
export const createReportSchema = z.object({
  groupId: id,
  studentId: id,
  date: isoDate,
  rating: z.number().int().min(1).max(5),
  topics: z.string().trim().max(200).optional(),
  note: z.string().trim().min(1).max(2000),
  media: z.array(z.lazy(() => uploadRefSchema)).max(10).default([]), // photos / videos from the lesson
});
export type CreateReportInput = z.input<typeof createReportSchema>;
export interface LessonReport extends Omit<CreateReportInput, 'media'> {
  media: MediaFile[];
  id: string;
  groupName: string;
  teacherId: string;
  teacherName: string;
  createdAt: string | null;
}

/* ---------- Progress (parent / teacher dashboards) ---------- */
export interface ProgressBucket { key: string; sessions: number; correct: number; total: number; accuracy: number; points: number }
export interface StudentProgress {
  studentId: string;
  days: ProgressBucket[];   // last 30 days, key = YYYY-MM-DD, oldest first, empty days included
  months: ProgressBucket[]; // last 12 months, key = YYYY-MM, oldest first
  totals: { sessions: number; accuracy: number; points: number; streak: number };
}

/* ---------- Uploads (Firebase Storage, through the API) ---------- */
export const UPLOAD_MAX_BYTES = 50 * 1024 * 1024; // 50 MB: enough for a short lesson video
export const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf'] as const;
/** What the client gets back after an upload and sends when attaching the file to a report or material. */
export const uploadRefSchema = z.object({ path: z.string().min(1).max(300), name: z.string().trim().min(1).max(200) });
export type UploadRef = z.infer<typeof uploadRefSchema>;
export interface UploadResult extends UploadRef { contentType: string; size: number }
/** A stored file as shown to readers: `url` is a short-lived signed link. */
export interface MediaFile { name: string; contentType: string; size: number; url: string }

const optionalText = (max: number) => z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.string().trim().max(max).optional());
/** https links only: blocks javascript:/data: URLs that would run in the reader's browser. */
export const httpsUrl = z.string().trim().max(500).url().refine((u) => /^https:\/\//i.test(u), 'Only https:// links are allowed');
const optionalUrl = z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), httpsUrl.optional());
const yearMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Expected YYYY-MM');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected HH:mm');
const optionalInt = (min: number, max: number) => z.preprocess((v) => (v === null || v === '' ? undefined : v), z.number().int().min(min).max(max).optional());

/* ---------- Courses ---------- */
export const createCourseSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: optionalText(1000),
  level: optionalText(40),
  ageFrom: optionalInt(3, 18),
  ageTo: optionalInt(3, 18),
  durationWeeks: optionalInt(1, 104),
  lessonsPerWeek: optionalInt(1, 7),
  monthlyFee: z.preprocess((v) => (v === null || v === '' ? undefined : v), z.number().min(0).max(100_000).optional()),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#5b4bdb'),
  status: z.enum(['active', 'archived']).default('active'),
  /** Which enrolment contract a family signs for this course (see Contracts). */
  contractTemplate: z.enum(['parent', 'student']).default('parent'),
}).refine((c) => c.ageFrom === undefined || c.ageTo === undefined || c.ageFrom <= c.ageTo, { path: ['ageTo'], message: 'ageTo must be ≥ ageFrom' });
export const updateCourseSchema = createCourseSchema.innerType().partial();
export type CreateCourseInput = z.input<typeof createCourseSchema>;
export interface Course extends Omit<z.infer<typeof createCourseSchema>, never> { id: string; groupCount: number; studentCount: number; createdAt: string | null }

/* ---------- Lessons (schedule + online meeting link) ---------- */
export const LESSON_MODES = ['online', 'offline'] as const;
export type LessonMode = (typeof LESSON_MODES)[number];
const lessonFields = {
  groupId: id,
  title: z.string().trim().min(1).max(120),
  date: isoDate,
  startTime: hhmm,
  durationMin: z.number().int().min(15).max(240).default(60),
  mode: z.enum(LESSON_MODES).default('online'),
  meetingUrl: optionalUrl,
  room: optionalText(80),
  note: optionalText(1000),
};
const needsLink = (l: { mode?: LessonMode; meetingUrl?: string }) => l.mode !== 'online' || !!l.meetingUrl;
export const createLessonSchema = z.object({ ...lessonFields, repeatWeeks: z.number().int().min(1).max(26).default(1) })
  .refine(needsLink, { path: ['meetingUrl'], message: 'An online lesson needs a meeting link' });
export const updateLessonSchema = z.object({ ...lessonFields, status: z.enum(['scheduled', 'cancelled']) }).partial()
  .refine((l) => l.mode === undefined || needsLink(l), { path: ['meetingUrl'], message: 'An online lesson needs a meeting link' });
export const lessonsQuerySchema = z.object({ from: isoDate, to: isoDate, groupId: id.optional() })
  .refine((q) => q.from <= q.to, 'from must be ≤ to');
export type CreateLessonInput = z.input<typeof createLessonSchema>;
export interface Lesson {
  id: string; groupId: string; groupName: string; teacherId: string; teacherName: string; seriesId?: string;
  title: string; date: string; startTime: string; durationMin: number; mode: LessonMode;
  meetingUrl?: string; room?: string; note?: string; status: 'scheduled' | 'cancelled'; createdAt: string | null;
}

/* ---------- Tournaments ---------- */
export const createTournamentSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: optionalText(1000),
  startDate: isoDate,
  endDate: isoDate,
  groupIds: z.array(id).min(1).max(30),
  attemptsLimit: z.number().int().min(1).max(10).default(3),
  config: trainingConfigSchema,
}).refine((t) => t.startDate <= t.endDate, { path: ['endDate'], message: 'endDate must be ≥ startDate' });
export type CreateTournamentInput = z.input<typeof createTournamentSchema>;
export type TournamentStatus = 'upcoming' | 'active' | 'finished';
export interface Tournament {
  id: string; title: string; description?: string; startDate: string; endDate: string;
  groupIds: string[]; groupNames: string[]; attemptsLimit: number; config: TrainingConfig;
  status: TournamentStatus; participants: number; createdBy: string; createdAt: string | null;
}
export interface TournamentStanding {
  rank: number; studentId: string; name: string; isMine: boolean; // isMine = the viewer's own child / self
  bestCorrect: number; bestAccuracy: number; bestPoints: number; attempts: number;
}
export interface TournamentDetail extends Tournament { standings: TournamentStanding[]; myAttempts: Record<string, number> }

/* ---------- Materials (video / PDF / image / link) ---------- */
export const MATERIAL_TYPES = ['video', 'pdf', 'image', 'link', 'interactive'] as const;
export type MaterialType = (typeof MATERIAL_TYPES)[number];
export const createMaterialSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: optionalText(1000),
  type: z.enum(MATERIAL_TYPES),
  url: optionalUrl,
  file: uploadRefSchema.optional(),
  courseId: z.preprocess((v) => (v === '' || v === null ? undefined : v), id.optional()),
  groupIds: z.array(id).max(30).default([]), // empty = every student and parent
}).refine((m) => !!m.url !== !!m.file, { path: ['url'], message: 'Give either a link or a file' });
export type CreateMaterialInput = z.input<typeof createMaterialSchema>;
export interface Material {
  id: string; title: string; description?: string; type: MaterialType; url: string; file?: Omit<MediaFile, 'url'>;
  courseId?: string; groupIds: string[]; createdBy: string; createdByName: string; createdAt: string | null;
}

/* ---------- Payments (tracked by the admin, no card gateway) ---------- */
export const PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export type PaymentStatus = 'unpaid' | 'paid';
export const createPaymentSchema = z.object({
  studentId: id, month: yearMonth, amount: z.number().min(0).max(100_000),
  status: z.enum(['unpaid', 'paid']).default('unpaid'), method: z.enum(PAYMENT_METHODS).optional(), note: optionalText(300),
});
export const updatePaymentSchema = createPaymentSchema.pick({ amount: true, status: true, method: true, note: true }).partial();
export const generatePaymentsSchema = z.object({ month: yearMonth, defaultAmount: z.number().min(0).max(100_000).optional() });
export const paymentsQuerySchema = z.object({ month: yearMonth.optional(), studentId: id.optional() });
export type CreatePaymentInput = z.input<typeof createPaymentSchema>;
export interface Payment {
  id: string; studentId: string; studentName: string; parentId: string; month: string; amount: number;
  status: PaymentStatus; method?: PaymentMethod; note?: string; paidAt: string | null; createdAt: string | null;
}
export interface PaymentTotals { month: string; count: number; paidCount: number; expected: number; paid: number; due: number }

/* ---------- Contracts (enrolment agreement: the admin sends it, the family fills it in, signs and uploads it back) ---------- */
/** parent = agreement with a child's parent; student = agreement with the (adult) student themself. Chosen by the course. */
export const CONTRACT_TEMPLATES = ['parent', 'student'] as const;
export type ContractTemplate = (typeof CONTRACT_TEMPLATES)[number];
/** The programme lines printed on each template, in print order; the admin ticks the ones that apply. */
export const CONTRACT_PROGRAMS = {
  parent: ['earlyDev', 'preschool', 'zeka', 'mental', 'reading', 'handwriting'],
  student: ['mental', 'reading', 'handwriting', 'school', 'funMath', 'logic', 'accounting', 'graphicDesign'],
} as const satisfies Record<ContractTemplate, readonly string[]>;
export type ContractProgram = (typeof CONTRACT_PROGRAMS)[ContractTemplate][number];
export const CONTRACT_FORMATS = ['inPerson', 'online', 'hybrid'] as const;
export type ContractFormat = (typeof CONTRACT_FORMATS)[number];
/** Group language (parent template only: "Azərbaycan, ingilis və ya rus"). */
export const CONTRACT_LANGUAGES = ['az', 'en', 'ru'] as const;
export type ContractLanguage = (typeof CONTRACT_LANGUAGES)[number];
/** sent → the family must sign; submitted → waiting for the admin; rejected → the family must send it again. */
export type ContractStatus = 'sent' | 'submitted' | 'approved' | 'rejected';
/** While a contract is in one of these states, the family's panel is locked until they send it. */
export const CONTRACT_PENDING: readonly ContractStatus[] = ['sent', 'rejected'];
export const CONTRACT_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export const CONTRACT_FILE_MAX_BYTES = 15 * 1024 * 1024;
export const CONTRACT_MAX_FILES = 6;
export const createContractSchema = z.object({
  studentId: id,
  courseId: id,
  price: z.number().min(0).max(100_000),
  durationMonths: z.number().int().min(1).max(36),
  programs: z.array(z.string().max(40)).min(1).max(8).transform((a) => [...new Set(a)]),
  format: z.enum(CONTRACT_FORMATS),
  groupLanguage: z.enum(CONTRACT_LANGUAGES).default('az'),
});
export type CreateContractInput = z.input<typeof createContractSchema>;
export const rejectContractSchema = z.object({ reason: z.string().trim().min(3).max(500) });
/** What the family types when signing on the site, per template (all required). */
export const CONTRACT_SIGN_FIELDS = {
  parent: ['parentName', 'parentIdCard', 'childName', 'parentAddress', 'parentPhone'],
  student: ['studentName', 'studentIdCard'],
} as const satisfies Record<ContractTemplate, readonly string[]>;
export type ContractSignField = (typeof CONTRACT_SIGN_FIELDS)[ContractTemplate][number];
/** A drawn signature, cropped and exported as PNG by the browser (a few KB; the cap keeps it under the JSON body limit). */
export const CONTRACT_SIGNATURE_MAX_CHARS = 90_000;
export const signContractSchema = z.object({
  fields: z.record(z.string().max(40), z.string().trim().max(150)).refine((o) => Object.keys(o).length <= 10, 'Too many fields'),
  signature: z.string().max(CONTRACT_SIGNATURE_MAX_CHARS).regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, 'Expected a PNG signature'),
  agree: z.literal(true),
});
export type SignContractInput = z.infer<typeof signContractSchema>;
/** Same as signing, minus the consent: renders the signed PDF for a look before sending; nothing is saved. */
export const previewContractSchema = signContractSchema.omit({ agree: true });
export type PreviewContractInput = z.infer<typeof previewContractSchema>;
export const contractsQuerySchema = z.object({ studentId: id.optional() });
export interface Contract {
  id: string; studentId: string; studentName: string; parentId: string; parentName: string;
  courseId: string; courseName: string; template: ContractTemplate;
  price: number; durationMonths: number; programs: string[]; format: ContractFormat; groupLanguage: ContractLanguage;
  /** YYYY-MM-DD: the day the admin sent it; printed as the contract date. */
  contractDate: string;
  status: ContractStatus; files: MediaFile[]; rejectReason?: string;
  /** Set when the family signed on the site (rather than uploading their own copy). */
  signedOnline?: { name: string; at: string | null };
  submittedAt: string | null; reviewedAt: string | null; createdAt: string | null;
}

/* ---------- Notifications ---------- */
export const NOTIFICATION_TYPES = ['lesson', 'report', 'assignment', 'payment', 'tournament', 'material', 'announcement', 'enquiry', 'access', 'contract'] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];
export const NOTIFICATION_EVENTS = ['lessonCreated', 'lessonCancelled', 'lessonRestored', 'reportCreated', 'assignmentCreated', 'tournamentCreated', 'materialCreated', 'paymentDue', 'paymentPaid', 'trialRequested', 'courseRequested', 'accessRequested',
  'contractSent', 'contractSubmitted', 'contractApproved', 'contractRejected'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];
/**
 * System notifications carry `event` + `params` so each reader sees them in their own language;
 * `title`/`body` are the fallback text (and the only text of an announcement).
 */
export interface AppNotification {
  id: string; type: NotificationType; event?: NotificationEvent; params?: Record<string, string>;
  title: string; body: string; link?: string; read: boolean; createdAt: string | null;
}
export const broadcastSchema = z.object({
  title: z.string().trim().min(2).max(120),
  body: z.string().trim().min(1).max(1000),
  audience: z.enum(['all', 'parents', 'teachers', 'group']),
  groupId: id.optional(),
}).refine((b) => b.audience !== 'group' || !!b.groupId, { path: ['groupId'], message: 'Choose a group' });
export type BroadcastInput = z.infer<typeof broadcastSchema>;

/* ---------- Public website: trial-lesson requests ---------- */
export const ENQUIRY_PROGRAMS = ['mental', 'memory', 'logic', 'reading', 'handwriting', 'teacherLogic', 'teacherReading', 'unsure'] as const;
export type EnquiryProgram = (typeof ENQUIRY_PROGRAMS)[number];
/** Teacher-training courses: the applicant is an adult, so there is no child age. */
export const TEACHER_PROGRAMS: readonly EnquiryProgram[] = ['teacherLogic', 'teacherReading'];
export const enquirySchema = z.object({
  parentName: z.string().trim().min(2).max(80),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a valid phone number'),
  childAge: z.coerce.number().int().optional(), // required (4–16) for children's programmes, checked below
  program: z.enum(ENQUIRY_PROGRAMS).default('unsure'),
  message: z.string().trim().max(1000).optional(),
  locale: z.enum(['az', 'en', 'ru', 'tr']).default('az'),
  website: z.string().max(0).optional(), // honeypot: real people leave this hidden field empty
}).superRefine((v, ctx) => {
  if (TEACHER_PROGRAMS.includes(v.program)) return;
  if (v.childAge === undefined) ctx.addIssue({ code: 'custom', path: ['childAge'], message: 'Required' });
  else if (v.childAge < 4 || v.childAge > 16) ctx.addIssue({ code: 'custom', path: ['childAge'], message: 'Age must be 4–16' });
}).transform((v) => (TEACHER_PROGRAMS.includes(v.program) ? { ...v, childAge: undefined } : v)); // adults: no child age
export type EnquiryInput = z.infer<typeof enquirySchema>;

/* ---------- Dashboard (admin: whole school, teacher: own groups) ---------- */
export interface DashboardData {
  counts: { students: number; teachers: number; groups: number; courses: number };
  todayLessons: Lesson[];
  upcomingLessons: number; // next 7 days
  attendanceRate30: number | null;
  payments: PaymentTotals | null; // admins only
  pendingAccess: number | null; // admins only: self-registered accounts waiting for approval
  activeTournaments: Pick<Tournament, 'id' | 'title' | 'endDate' | 'participants'>[];
  recentReports: Pick<LessonReport, 'id' | 'studentId' | 'groupName' | 'teacherName' | 'date' | 'rating' | 'note'>[];
  sessions30: { key: string; sessions: number }[]; // training sessions per day, last 30 days
}
