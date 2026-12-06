/**
 * Demo school: four logins plus enough linked data that every screen has something to show.
 *
 *   npm run seed:demo -w backend               create, or rebuild from scratch (safe to run again)
 *   npm run seed:demo -w backend -- --remove   delete every demo login, record and file
 *
 * Every Firestore record written here carries `demo: true` and every file lives under `<STORAGE_PREFIX>/demo/`,
 * so removal never touches real data. The password comes from DEMO_PASSWORD. Remove all of it before going live.
 */
import { trainingConfigSchema, type TrainingConfig } from '@brightminds/shared';
import { auth, collectionOf, db, FieldValue, Timestamp } from '../config/firebase';
import { env } from '../config/env';
import { bucket } from '../config/storage';
import { pointsForCorrect } from '../modules/training/training.engine';
import { dayKey } from '../utils/dates';

const PASSWORD = process.env.DEMO_PASSWORD || 'Demo2026!';
// `.test` is a reserved domain: these addresses can never belong to a real person or receive mail.
const LOGINS = {
  superadmin: { email: 'superadmin@brightminds.test', name: 'Demo Super Admin', role: 'SUPER_ADMIN' },
  admin: { email: 'admin@brightminds.test', name: 'Demo Admin', role: 'ADMIN' },
  teacher: { email: 'teacher@brightminds.test', name: 'Səbinə Kərimova', role: 'TEACHER' },
  parent: { email: 'parent@brightminds.test', name: 'Günay Məmmədova', role: 'PARENT' },
  student: { email: 'student@brightminds.test', name: 'Aylin Məmmədova', role: 'STUDENT' },
} as const;
const COLLECTIONS = ['users', 'students', 'courses', 'groups', 'lessons', 'attendance', 'assignments', 'tournaments', 'trainingSessions',
  'exerciseResults', 'lessonReports', 'materials', 'payments', 'notifications'];
const FILES = `${env.STORAGE_PREFIX}/demo/`;

/* ---------- small helpers ---------- */
const today = dayKey(new Date());
const addDays = (date: string, n: number) => { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = Sunday
const at = (date: string, hhmm: string) => Timestamp.fromDate(new Date(`${date}T${hhmm}:00+04:00`)); // school time (Baku)
let seed = 7;
const rand = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; // deterministic: same demo every run
const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const D = { demo: true };

/** Batched writer: Firestore allows 500 writes per batch. */
function writer() {
  let batch = db.batch(); let n = 0; const done: Promise<unknown>[] = [];
  return {
    set(ref: FirebaseFirestore.DocumentReference, data: object) { batch.set(ref, { ...data, ...D }); if (++n % 400 === 0) { done.push(batch.commit()); batch = db.batch(); } },
    async flush() { done.push(batch.commit()); await Promise.all(done); return n; },
  };
}

/* ---------- demo files (generated, so the repo needs no binary assets) ---------- */
const POSTER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">
<rect width="800" height="560" fill="#f5f3ff"/><text x="400" y="70" font-family="Arial" font-size="38" font-weight="700" text-anchor="middle" fill="#1e1b4b">Abakus: muncuqların dəyəri</text>
<rect x="110" y="110" width="580" height="380" rx="28" fill="none" stroke="#5b4bdb" stroke-width="14"/><line x1="110" y1="220" x2="690" y2="220" stroke="#5b4bdb" stroke-width="10"/>
${[0, 1, 2, 3, 4].map((i) => { const x = 200 + i * 100; return `<line x1="${x}" y1="118" x2="${x}" y2="482" stroke="#a78bfa" stroke-width="6"/>
<ellipse cx="${x}" cy="${i % 2 ? 195 : 150}" rx="40" ry="20" fill="#f59e0b"/>${[0, 1, 2, 3].map((b) => `<ellipse cx="${x}" cy="${b <= i % 4 ? 250 + b * 44 : 300 + b * 44}" rx="40" ry="20" fill="${b <= i % 4 ? '#7c3aed' : '#ddd6fe'}"/>`).join('')}`; }).join('')}
<text x="400" y="535" font-family="Arial" font-size="24" text-anchor="middle" fill="#475569">Yuxarı muncuq = 5 · Aşağı muncuq = 1</text></svg>`;

/** A one-page PDF worksheet written by hand (valid xref offsets; ASCII only for the built-in font). */
function worksheetPdf(title: string, lines: string[]) {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);
  const text = [`BT /F1 26 Tf 60 780 Td (${esc(title)}) Tj ET`, ...lines.map((l, i) => `BT /F1 15 Tf 60 ${730 - i * 28} Td (${esc(l)}) Tj ET`)].join('\n');
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${Buffer.byteLength(text)} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  let out = '%PDF-1.4\n'; const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out);
}
async function putFile(name: string, contentType: string, data: Buffer | string) {
  const path = `${FILES}${name}`;
  const buf = typeof data === 'string' ? Buffer.from(data) : data;
  await bucket().file(path).save(buf, { contentType, resumable: false });
  return { path, name, contentType, size: buf.length };
}

/* ---------- logins ---------- */
async function upsertLogin(email: string, displayName: string) {
  try {
    const u = await auth.getUserByEmail(email);
    await auth.updateUser(u.uid, { password: PASSWORD, displayName, emailVerified: true, disabled: false });
    return u.uid;
  } catch (e: any) {
    if (e?.code !== 'auth/user-not-found') throw e;
    return (await auth.createUser({ email, password: PASSWORD, displayName, emailVerified: true })).uid;
  }
}

async function clearData() {
  let n = 0;
  for (const c of COLLECTIONS) {
    const docs = (await collectionOf(c).where('demo', '==', true).get()).docs;
    for (let i = 0; i < docs.length; i += 400) { const b = db.batch(); docs.slice(i, i + 400).forEach((d) => b.delete(d.ref)); await b.commit(); }
    n += docs.length;
  }
  await bucket().deleteFiles({ prefix: FILES }).catch(() => undefined);
  return n;
}

/* ---------- the demo school ---------- */
async function seedAll() {
  const uid = {} as Record<keyof typeof LOGINS, string>;
  for (const k of Object.keys(LOGINS) as (keyof typeof LOGINS)[]) uid[k] = await upsertLogin(LOGINS[k].email, LOGINS[k].name);
  const cleared = await clearData();
  const w = writer();
  const T2 = 'demo-teacher-2', P2 = 'demo-parent-2', P3 = 'demo-parent-3';

  // People. Only the five logins can sign in; the rest exist so lists, groups and leaderboards look real.
  const user = (id: string, email: string, displayName: string, role: string, extra = {}) =>
    w.set(collectionOf('users').doc(id), { email, displayName, role, status: 'active', locale: 'az', createdAt: FieldValue.serverTimestamp(), ...extra });
  user(uid.superadmin, LOGINS.superadmin.email, LOGINS.superadmin.name, 'SUPER_ADMIN');
  user(uid.admin, LOGINS.admin.email, LOGINS.admin.name, 'ADMIN');
  user(uid.teacher, LOGINS.teacher.email, LOGINS.teacher.name, 'TEACHER');
  user(T2, 'rauf@brightminds.test', 'Rauf Hüseynov', 'TEACHER');
  user(uid.parent, LOGINS.parent.email, LOGINS.parent.name, 'PARENT');
  user(P2, 'nigar@brightminds.test', 'Nigar Həsənova', 'PARENT');
  user(P3, 'elchin@brightminds.test', 'Elçin Quliyev', 'PARENT');
  user(uid.student, LOGINS.student.email, LOGINS.student.name, 'STUDENT', { studentId: 'demo-s1' });

  const courses = [
    { id: 'demo-c1', name: 'Mental arifmetika — Başlanğıc', description: 'Abakusla tanışlıq, birbaşa toplama-çıxma, 5 və 10 qaydaları, flash kartlarla sürət.', level: '1-ci səviyyə', ageFrom: 6, ageTo: 7, durationWeeks: 16, lessonsPerWeek: 2, monthlyFee: 60, color: '#5b4bdb' },
    { id: 'demo-c2', name: 'Mental arifmetika — Orta', description: 'İkirəqəmli ədədlər, qarışıq qaydalar, zehni hesabın sürəti və diqqət.', level: '2-ci səviyyə', ageFrom: 8, ageTo: 10, durationWeeks: 20, lessonsPerWeek: 2, monthlyFee: 70, color: '#0891b2' },
    { id: 'demo-c3', name: 'Yaddaş inkişafı', description: 'Yaddaş və diqqəti gücləndirən oyunlar, şəkil və rəqəm ardıcıllıqları.', level: 'Hamı üçün', ageFrom: 6, ageTo: 12, durationWeeks: 8, lessonsPerWeek: 1, monthlyFee: 40, color: '#db2777' },
  ];
  courses.forEach(({ id, ...c }) => w.set(collectionOf('courses').doc(id), { ...c, status: 'active', createdBy: uid.admin, createdAt: at(addDays(today, -90), '10:00') }));

  const students = [
    { id: 'demo-s1', firstName: 'Aylin', lastName: 'Məmmədova', age: 7, parentId: uid.parent, email: LOGINS.student.email, userId: uid.student },
    { id: 'demo-s2', firstName: 'Kamran', lastName: 'Məmmədov', age: 9, parentId: uid.parent },
    { id: 'demo-s3', firstName: 'Nərmin', lastName: 'Həsənova', age: 9, parentId: P2 },
    { id: 'demo-s4', firstName: 'Orxan', lastName: 'Quliyev', age: 6, parentId: P3 },
    { id: 'demo-s5', firstName: 'Leyla', lastName: 'Həsənova', age: 10, parentId: P2 },
    { id: 'demo-s6', firstName: 'Zəhra', lastName: 'Quliyeva', age: 7, parentId: P3 },
    { id: 'demo-s7', firstName: 'Murad', lastName: 'Həsənov', age: 8, parentId: P2 },
    { id: 'demo-s8', firstName: 'Elvin', lastName: 'Quliyev', age: 11, parentId: P3 },
  ];
  const groups = [
    { id: 'demo-g1', name: 'Mental-1 (6–7 yaş)', teacherId: uid.teacher, courseId: 'demo-c1', schedule: 'B.e., Ç. 17:00', studentIds: ['demo-s1', 'demo-s4', 'demo-s6'],
      slots: [{ day: 1, time: '17:00', mode: 'online' }, { day: 3, time: '17:00', mode: 'online' }] },
    { id: 'demo-g2', name: 'Mental-2 (8–10 yaş)', teacherId: uid.teacher, courseId: 'demo-c2', schedule: 'Ç.a. onlayn, C.a. sinifdə 18:00', studentIds: ['demo-s2', 'demo-s3', 'demo-s5', 'demo-s7'],
      slots: [{ day: 2, time: '18:00', mode: 'online' }, { day: 4, time: '18:00', mode: 'offline' }] },
    { id: 'demo-g3', name: 'Yaddaş klubu', teacherId: T2, courseId: 'demo-c3', schedule: 'Şənbə 11:00', studentIds: ['demo-s2', 'demo-s5', 'demo-s8'],
      slots: [{ day: 6, time: '11:00', mode: 'offline' }] },
  ] as const;
  const groupsOf = (sid: string) => groups.filter((g) => (g.studentIds as readonly string[]).includes(sid));
  const name = (sid: string) => { const s = students.find((x) => x.id === sid)!; return `${s.firstName} ${s.lastName}`; };

  // Points are added below from the training history, then written with the student.
  const points: Record<string, number> = {};
  groups.forEach(({ slots: _s, ...g }) => w.set(collectionOf('groups').doc(g.id), { ...g, studentIds: [...g.studentIds], createdBy: uid.admin, createdAt: at(addDays(today, -80), '10:00') }));

  // Lessons: 3 weeks back to 3 weeks ahead on each group's weekdays; attendance for every past one.
  const topics = ['Birbaşa toplama', '5 qaydası ilə toplama', '5 qaydası ilə çıxma', '10 qaydası', 'Flash kartlar', 'Təkrar və mini-test', 'Zehni hesab: sürət', 'Diqqət oyunları'];
  let lessonCount = 0, sheetCount = 0;
  for (const g of groups) {
    for (let d = -21; d <= 21; d++) {
      const date = addDays(today, d);
      const slot = g.slots.find((s) => s.day === weekday(date));
      if (!slot) continue;
      const cancelled = d === 9 && g.id === 'demo-g2';
      w.set(collectionOf('lessons').doc(`demo-l-${g.id}-${date}`), {
        groupId: g.id, groupName: g.name, seriesId: `demo-series-${g.id}-${slot.day}`, title: topics[(lessonCount++) % topics.length], date, startTime: slot.time, durationMin: g.id === 'demo-g3' ? 45 : 60,
        mode: slot.mode, ...(slot.mode === 'online' ? { meetingUrl: 'https://meet.google.com/' } : { room: g.id === 'demo-g3' ? '3-cü otaq' : '2-ci otaq' }),
        note: d === 2 ? 'Abakusunuzu gətirməyi unutmayın.' : undefined, status: cancelled ? 'cancelled' : 'scheduled', createdBy: g.teacherId, createdAt: at(addDays(today, -25), '09:00'),
      });
      if (d < 0) {
        const records = Object.fromEntries(g.studentIds.map((sid) => [sid, pick(['present', 'present', 'present', 'present', 'present', 'late', 'absent', 'excused'] as const)]));
        w.set(collectionOf('attendance').doc(`${g.id}_${date}`), { groupId: g.id, groupName: g.name, date, records, studentIds: [...g.studentIds], updatedBy: g.teacherId, updatedAt: at(date, '19:00') });
        sheetCount++;
      }
    }
  }

  // Training history: every student practises on most days of the last 6 weeks; better students score higher.
  const skill: Record<string, number> = { 'demo-s1': .86, 'demo-s2': .78, 'demo-s3': .93, 'demo-s4': .64, 'demo-s5': .88, 'demo-s6': .72, 'demo-s7': .8, 'demo-s8': .9 };
  const configFor = (sid: string): TrainingConfig => trainingConfigSchema.parse({ digits: groupsOf(sid).some((g) => g.courseId === 'demo-c2') ? 2 : 1, count: 5, examples: 10, intervalMs: 900 });
  let resultCount = 0;
  const result = (sid: string, date: string, hhmm: string, extra: Record<string, unknown> = {}, cfg = configFor(sid)) => {
    const correct = Math.max(2, Math.min(cfg.examples, Math.round(cfg.examples * (skill[sid] + (rand() - .5) * .25))));
    const p = correct * pointsForCorrect(cfg);
    points[sid] = (points[sid] ?? 0) + p;
    const id = `demo-r-${++resultCount}`;
    w.set(collectionOf('exerciseResults').doc(id), { studentId: sid, createdBy: uid.parent, mode: 'flash-anzan', operation: cfg.operation, digits: cfg.digits, count: cfg.count,
      intervalMs: cfg.intervalMs, correct, total: cfg.examples, accuracy: Math.round((correct / cfg.examples) * 100), points: p, suspicious: false, completedAt: at(date, hhmm), ...extra });
    return { id, correct };
  };
  for (const s of students) {
    for (let d = -42; d <= 0; d++) {
      if (rand() < .45) continue;
      const sessions = rand() < .3 ? 2 : 1;
      for (let k = 0; k < sessions; k++) result(s.id, addDays(today, d), `${16 + k}:${String(Math.floor(rand() * 50) + 10)}`);
    }
  }

  // Homework: some done, some not.
  const cfg1 = trainingConfigSchema.parse({ digits: 1, count: 5, examples: 10, intervalMs: 1000 });
  const cfg2 = trainingConfigSchema.parse({ digits: 2, count: 4, examples: 8, intervalMs: 1200 });
  const homework = [
    { id: 'demo-a1', groupId: 'demo-g1', title: '5 qaydası — 10 misal', note: 'Hər gün bir dəfə, sakit mühitdə.', dueDate: addDays(today, 3), config: cfg1, done: ['demo-s4'] },
    { id: 'demo-a2', groupId: 'demo-g1', title: 'Birbaşa toplama — sürət', dueDate: addDays(today, -2), config: { ...cfg1, intervalMs: 800 }, done: ['demo-s1', 'demo-s6'] },
    { id: 'demo-a3', groupId: 'demo-g2', title: 'İkirəqəmli ədədlər', note: 'Səhv etsəniz, yenidən başlayın.', dueDate: addDays(today, 5), config: cfg2, done: ['demo-s3'] },
    { id: 'demo-a4', groupId: 'demo-g3', title: 'Rəqəm ardıcıllığı', dueDate: addDays(today, 6), config: { ...cfg1, examples: 6 }, done: [] },
  ];
  for (const a of homework) {
    const g = groups.find((x) => x.id === a.groupId)!;
    w.set(collectionOf('assignments').doc(a.id), { groupId: a.groupId, groupName: g.name, title: a.title, note: a.note, dueDate: a.dueDate, config: a.config,
      completedStudentIds: a.done, createdBy: g.teacherId, createdAt: at(addDays(today, -4), '19:30') });
    for (const sid of a.done) result(sid, addDays(today, -1), '18:15', { assignmentId: a.id }, a.config as TrainingConfig);
  }

  // Tournaments: one running (with standings), one upcoming, one finished.
  const tours = [
    { id: 'demo-t1', title: 'Dekabr kuboku', description: 'İlk 3 yerə medal və sertifikat. Hər şagirdin 3 cəhdi var.', startDate: addDays(today, -3), endDate: addDays(today, 6), groupIds: ['demo-g1', 'demo-g2'], players: ['demo-s3', 'demo-s5', 'demo-s1', 'demo-s7', 'demo-s4', 'demo-s2'] },
    { id: 'demo-t2', title: 'Yeni il sprinti', description: 'Sürət yarışı: 1,5 saniyəlik fasilə.', startDate: addDays(today, 10), endDate: addDays(today, 17), groupIds: ['demo-g2', 'demo-g3'], players: [] },
    { id: 'demo-t3', title: 'Noyabr çempionatı', startDate: addDays(today, -32), endDate: addDays(today, -25), groupIds: ['demo-g1'], players: ['demo-s1', 'demo-s6', 'demo-s4'] },
  ];
  let sessionCount = 0;
  for (const t of tours) {
    w.set(collectionOf('tournaments').doc(t.id), { title: t.title, description: t.description, startDate: t.startDate, endDate: t.endDate, groupIds: t.groupIds,
      groupNames: t.groupIds.map((g) => groups.find((x) => x.id === g)!.name), attemptsLimit: 3, config: cfg1, participantIds: t.players, createdBy: uid.teacher, createdAt: at(addDays(t.startDate, -2), '12:00') });
    for (const sid of t.players) {
      const tries = sid === 'demo-s1' ? 2 : 1 + Math.floor(rand() * 3);
      for (let k = 0; k < tries; k++) {
        const date = addDays(t.startDate, Math.min(k + 1, 6));
        result(sid, date, `19:${10 + k * 15}`, { tournamentId: t.id }, cfg1);
        w.set(collectionOf('trainingSessions').doc(`demo-ts-${++sessionCount}`), { studentId: sid, createdBy: uid.parent, tournamentId: t.id, config: cfg1, examples: [], answers: {},
          status: 'completed', startedAtMs: Date.parse(`${date}T15:00:00Z`), expiresAtMs: Date.parse(`${date}T16:00:00Z`), createdAt: at(date, '19:00') });
      }
    }
  }

  // Students (now that their points are known). teacherIds drives teacher access to the child.
  for (const s of students) {
    const { userId, email, ...rest } = s as typeof s & { userId?: string; email?: string };
    w.set(collectionOf('students').doc(s.id), { ...rest, ...(email ? { email } : {}), ...(userId ? { userId } : {}), teacherIds: [...new Set(groupsOf(s.id).map((g) => g.teacherId))],
      status: 'active', leaderboardOptIn: s.id !== 'demo-s8', points: points[s.id] ?? 0, createdBy: s.parentId, createdAt: at(addDays(today, -85), '10:00') });
  }

  // Files in Storage: a poster (photo for reports + image material) and two PDF worksheets.
  const poster = await putFile('abakus-poster.svg', 'image/svg+xml', POSTER_SVG);
  const sheet = await putFile('5-qaydasi-is-vereqi.pdf', 'application/pdf', worksheetPdf('5 qaydasi - is vereqi', [
    'Ad, soyad: ______________________', '', '1)  4 + 3 = ____        6)  3 + 4 = ____', '2)  2 + 4 = ____        7)  4 + 4 = ____',
    '3)  3 + 3 = ____        8)  1 + 4 = ____', '4)  4 + 2 = ____        9)  2 + 3 = ____', '5)  1 + 4 = ____       10)  4 + 1 = ____', '', 'Cavablar: 7 6 6 6 5 7 8 5 5 5']));
  const guide = await putFile('valideynler-ucun-beledci.pdf', 'application/pdf', worksheetPdf('Valideynler ucun beledci', [
    'Evde gundelik 10-15 deqiqe meshq kifayetdir.', 'Ushagi suretle yox, diqqetle hesablamaga teshviq edin.', 'Ev tapshiriqlarini BrightMinds-de "Tapshiriqlar" bolmesinden acin.',
    'Netice ve hesabatlari "Neticeler" ve "Hesabatlar" bolmesinde izleyin.']));

  const materials = [
    { id: 'demo-m1', title: 'Abakus: muncuqların dəyəri (poster)', description: 'Yuxarı muncuq 5, aşağı muncuq 1 — divardan asmaq üçün.', type: 'image', file: poster, courseId: 'demo-c1', groupIds: [] },
    { id: 'demo-m2', title: '5 qaydası — iş vərəqi', description: '10 misal, cavablar səhifənin sonunda.', type: 'pdf', file: sheet, courseId: 'demo-c1', groupIds: ['demo-g1'] },
    { id: 'demo-m3', title: 'Valideynlər üçün bələdçi', description: 'Evdə necə məşq etmək lazımdır.', type: 'pdf', file: guide, groupIds: [] },
    { id: 'demo-m4', title: 'Abakus video dərsləri (YouTube)', description: 'Zehni arifmetika üzrə video dərslər seçimi.', type: 'link', url: 'https://www.youtube.com/results?search_query=mental+arithmetic+abacus', courseId: 'demo-c2', groupIds: [] },
    { id: 'demo-m5', title: 'Yaddaş oyunları toplusu', description: 'Evdə oynamaq üçün sadə yaddaş oyunları.', type: 'link', url: 'https://www.youtube.com/results?search_query=memory+games+for+kids', courseId: 'demo-c3', groupIds: ['demo-g3'] },
  ];
  materials.forEach(({ id, ...m }, i) => w.set(collectionOf('materials').doc(id), { ...m, createdBy: uid.teacher, createdByName: LOGINS.teacher.name, createdAt: at(addDays(today, -12 + i * 2), '13:00') }));

  // Teacher reports after recent lessons; Aylin's newest one has photos.
  const notes = [
    ['Bu gün çox diqqətli idi, 5 qaydasını tam mənimsəyib. Evdə hər gün 10 dəqiqə məşq etməsi tövsiyə olunur.', 5, '5 qaydası'],
    ['Sürət yaxşıdır, amma tələsəndə səhv edir. Diqqətə çalışaq.', 4, 'Flash kartlar'],
    ['Dərsdə aktiv idi, yoldaşlarına kömək etdi. Afərin!', 5, 'Mini-test'],
    ['Ev tapşırığını yarımçıq edib. Bu həftə bitirməsini xahiş edirik.', 3, 'Təkrar'],
  ] as const;
  let reportCount = 0;
  for (const g of groups) {
    for (const sid of g.studentIds) {
      for (let k = 0; k < 2; k++) {
        const [note, rating, topic] = notes[(reportCount + k) % notes.length];
        const date = addDays(today, -1 - k * 5 - (g.id === 'demo-g3' ? 2 : 0));
        w.set(collectionOf('lessonReports').doc(`demo-rep-${++reportCount}`), { groupId: g.id, groupName: g.name, studentId: sid, teacherId: g.teacherId,
          teacherName: g.teacherId === T2 ? 'Rauf Hüseynov' : LOGINS.teacher.name, date, rating, topics: topic, note,
          media: sid === 'demo-s1' && k === 0 ? [{ ...poster, name: 'dərsdən-foto.svg' }] : [], createdAt: at(date, '19:30') });
      }
    }
  }

  // Payments: last two months mostly paid, this month mixed.
  const month0 = today.slice(0, 7);
  const monthOf = (n: number) => { const d = new Date(`${month0}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };
  const fee = (sid: string) => [...new Set(groupsOf(sid).map((g) => g.courseId))].reduce((n, c) => n + courses.find((x) => x.id === c)!.monthlyFee, 0);
  for (const s of students) {
    for (const n of [-2, -1, 0]) {
      const month = monthOf(n);
      const paid = n < 0 ? !(n === -1 && s.id === 'demo-s4') : ['demo-s1', 'demo-s3', 'demo-s5', 'demo-s8'].includes(s.id);
      w.set(collectionOf('payments').doc(`${s.id}_${month}`), { studentId: s.id, studentName: name(s.id), parentId: s.parentId, month, amount: fee(s.id),
        status: paid ? 'paid' : 'unpaid', ...(paid ? { method: pick(['cash', 'card', 'transfer'] as const), paidAt: at(`${month}-0${3 + Math.floor(rand() * 6)}`, '12:00') } : { paidAt: null }),
        createdBy: uid.admin, createdAt: at(`${month}-01`, '09:00') });
    }
  }

  // Notifications for each login, a mix of read and unread.
  const notify = (userId: string, minutesAgo: number, n: { type: string; event?: string; params?: Record<string, string>; title: string; body: string; link: string }, read = false) =>
    w.set(collectionOf('notifications').doc(), { userId, ...n, read, createdAt: Timestamp.fromMillis(Date.now() - minutesAgo * 60_000) });
  const whenToday = `${today.slice(8, 10)}.${today.slice(5, 7)}`;
  const announce = { type: 'announcement', title: 'Bayram günlərinin cədvəli', body: '31 dekabr – 2 yanvar dərs olmayacaq. Bayramınız mübarək!', link: '/app/notifications' };
  for (const u of [uid.parent, uid.student]) {
    notify(u, 25, { type: 'lesson', event: 'lessonCreated', params: { title: '5 qaydası ilə toplama', when: `${whenToday} 17:00`, group: 'Mental-1 (6–7 yaş)' }, title: '5 qaydası ilə toplama', body: 'Mental-1', link: '/app/lessons' });
    notify(u, 180, { type: 'report', event: 'reportCreated', params: { teacher: LOGINS.teacher.name, group: 'Mental-1 (6–7 yaş)' }, title: LOGINS.teacher.name, body: notes[0][0], link: '/app/reports' });
    notify(u, 60 * 20, { type: 'assignment', event: 'assignmentCreated', params: { title: '5 qaydası — 10 misal', group: 'Mental-1 (6–7 yaş)', due: '' }, title: '5 qaydası — 10 misal', body: 'Mental-1', link: '/app/assignments' }, true);
    notify(u, 60 * 70, { type: 'tournament', event: 'tournamentCreated', params: { title: 'Dekabr kuboku', from: addDays(today, -3), to: addDays(today, 6) }, title: 'Dekabr kuboku', body: '', link: '/app/tournaments' }, true);
    notify(u, 60 * 96, announce, true);
  }
  notify(uid.parent, 60 * 30, { type: 'payment', event: 'paymentDue', params: { student: 'Kamran Məmmədov', month: month0, amount: String(fee('demo-s2')) }, title: 'Kamran Məmmədov', body: '', link: '/app/payments' });
  notify(uid.teacher, 40, { type: 'tournament', event: 'tournamentCreated', params: { title: 'Yeni il sprinti', from: addDays(today, 10), to: addDays(today, 17) }, title: 'Yeni il sprinti', body: '', link: '/app/tournaments' });
  notify(uid.teacher, 60 * 96, announce, true);
  notify(uid.admin, 60 * 96, announce, true);

  const written = await w.flush();
  console.log(`\nDemo school ready (${written} records; replaced ${cleared} old demo records).`);
  console.log(`Logins (password: ${PASSWORD}):`);
  for (const [k, a] of Object.entries(LOGINS)) console.log(`  ${k.padEnd(8)} ${a.email.padEnd(28)} ${a.role}`);
}

async function removeAll() {
  for (const a of Object.values(LOGINS)) {
    try { await auth.deleteUser((await auth.getUserByEmail(a.email)).uid); } catch (e: any) { if (e?.code !== 'auth/user-not-found') throw e; }
  }
  const n = await clearData();
  // Sessions/results created by hand while trying the demo reference demo students but are not flagged.
  let extra = 0;
  for (const c of ['trainingSessions', 'exerciseResults', 'lessonReports']) {
    for (let i = 1; i <= 8; i++) for (const d of (await collectionOf(c).where('studentId', '==', `demo-s${i}`).get()).docs) { await d.ref.delete(); extra++; }
  }
  console.log(`Removed the demo logins, ${n + extra} demo records and the demo files.`);
}

(process.argv.includes('--remove') ? removeAll() : seedAll()).then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
