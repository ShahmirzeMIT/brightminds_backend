import type { CreatePaymentInput, Payment, PaymentTotals, UserProfile } from '@brightminds/shared';
import { FieldValue, collectionOf, db } from '../../config/firebase';
import { audit } from '../../security/audit';
import { ApiError } from '../../utils/api-error';
import { dayKey, toIso } from '../../utils/dates';
import { groupsRepository } from '../groups/groups.repository';
import { notificationsService } from '../notifications/notifications.service';

export const paymentsCol = () => collectionOf('payments');
const docId = (studentId: string, month: string) => `${studentId}_${month}`; // one bill per student per month → generating twice is harmless
const toPayment = (s: FirebaseFirestore.DocumentSnapshot): Payment => {
  const d = s.data()!;
  return { id: s.id, studentId: d.studentId, studentName: d.studentName, parentId: d.parentId, month: d.month, amount: d.amount ?? 0,
    status: d.status ?? 'unpaid', method: d.method, note: d.note, paidAt: toIso(d.paidAt), createdAt: toIso(d.createdAt) };
};
export const currentMonth = () => dayKey(new Date()).slice(0, 7);
const sortRows = (a: Payment, b: Payment) => b.month.localeCompare(a.month) || a.studentName.localeCompare(b.studentName);

/** Pure (exported for tests): a month's expected vs collected money. */
export function totalsFor(month: string, rows: Payment[]): PaymentTotals {
  const paid = rows.filter((p) => p.status === 'paid');
  const sum = (r: Payment[]) => Math.round(r.reduce((n, p) => n + p.amount, 0) * 100) / 100;
  return { month, count: rows.length, paidCount: paid.length, expected: sum(rows), paid: sum(paid), due: sum(rows) - sum(paid) };
}

/** Pure (exported for tests): monthly fee per student = the sum of their courses' fees, falling back to a default. */
export function feesByStudent(groups: { studentIds: string[]; courseId?: string }[], courseFee: Map<string, number>, fallback?: number) {
  const courses = new Map<string, Set<string>>();
  for (const g of groups) for (const sid of g.studentIds) {
    if (!courses.has(sid)) courses.set(sid, new Set());
    if (g.courseId && courseFee.has(g.courseId)) courses.get(sid)!.add(g.courseId);
  }
  const out = new Map<string, number>();
  for (const [sid, set] of courses) {
    const fee = [...set].reduce((n, c) => n + (courseFee.get(c) ?? 0), 0);
    if (fee > 0) out.set(sid, fee); else if (fallback !== undefined && fallback > 0) out.set(sid, fallback);
  }
  return out;
}

async function studentInfo(id: string) {
  const s = await collectionOf('students').doc(id).get();
  if (!s.exists) throw new ApiError(422, 'INVALID_STUDENT', 'Student not found');
  const d = s.data()!;
  return { name: `${d.firstName} ${d.lastName}`, parentId: d.parentId as string };
}
const notifyDue = (parentId: string, p: { studentName: string; month: string; amount: number }) =>
  notificationsService.send([parentId], { type: 'payment', event: 'paymentDue', params: { student: p.studentName, month: p.month, amount: String(p.amount) },
    title: `${p.studentName} · ${p.month}`, body: `${p.amount} AZN`, link: '/app/payments' });

export const paymentsService = {
  async list(user: UserProfile, q: { month?: string; studentId?: string }) {
    let rows: Payment[];
    if (user.role === 'PARENT') {
      rows = (await paymentsCol().where('parentId', '==', user.id).get()).docs.map(toPayment)
        .filter((p) => (!q.month || p.month === q.month) && (!q.studentId || p.studentId === q.studentId));
    } else if (q.studentId) {
      rows = (await paymentsCol().where('studentId', '==', q.studentId).get()).docs.map(toPayment).filter((p) => !q.month || p.month === q.month);
    } else {
      rows = (await paymentsCol().where('month', '==', q.month ?? currentMonth()).get()).docs.map(toPayment);
    }
    rows.sort(sortRows);
    return { items: rows, totals: totalsFor(q.month ?? currentMonth(), rows.filter((p) => p.month === (q.month ?? currentMonth()))) };
  },

  async generate(user: UserProfile, month: string, defaultAmount?: number) {
    const groups = await groupsRepository.list();
    const courseFee = new Map((await collectionOf('courses').get()).docs
      .filter((c) => c.data().status !== 'archived' && typeof c.data().monthlyFee === 'number').map((c) => [c.id, c.data().monthlyFee as number]));
    const fees = feesByStudent(groups, courseFee, defaultAmount);
    const ids = [...fees.keys()];
    if (!ids.length) return { created: 0, skipped: 0 };
    const existing = new Set((await db.getAll(...ids.map((sid) => paymentsCol().doc(docId(sid, month))))).filter((s) => s.exists).map((s) => s.id));
    const students = new Map((await db.getAll(...ids.map((sid) => collectionOf('students').doc(sid)))).filter((s) => s.exists && s.data()!.status !== 'inactive').map((s) => [s.id, s.data()!]));
    const todo = ids.filter((sid) => students.has(sid) && !existing.has(docId(sid, month)));
    for (let i = 0; i < todo.length; i += 400) {
      const batch = db.batch();
      for (const sid of todo.slice(i, i + 400)) {
        const st = students.get(sid)!;
        batch.set(paymentsCol().doc(docId(sid, month)), { studentId: sid, studentName: `${st.firstName} ${st.lastName}`, parentId: st.parentId, month,
          amount: fees.get(sid), status: 'unpaid', createdBy: user.id, createdAt: FieldValue.serverTimestamp() });
      }
      await batch.commit();
    }
    for (const sid of todo) { const st = students.get(sid)!; await notifyDue(st.parentId, { studentName: `${st.firstName} ${st.lastName}`, month, amount: fees.get(sid)! }); }
    await audit(user.id, 'payment.generated', { type: 'month', id: month }, { created: todo.length });
    return { created: todo.length, skipped: ids.length - todo.length };
  },

  async create(user: UserProfile, input: CreatePaymentInput) {
    const ref = paymentsCol().doc(docId(input.studentId, input.month));
    if ((await ref.get()).exists) throw ApiError.conflict('This student already has a bill for that month');
    const st = await studentInfo(input.studentId);
    await ref.set({ ...input, studentName: st.name, parentId: st.parentId, paidAt: input.status === 'paid' ? FieldValue.serverTimestamp() : null,
      createdBy: user.id, createdAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'payment.created', { type: 'payment', id: ref.id });
    if (input.status !== 'paid') await notifyDue(st.parentId, { studentName: st.name, month: input.month, amount: input.amount });
    return toPayment(await ref.get());
  },

  async update(user: UserProfile, id: string, patch: Partial<Pick<Payment, 'amount' | 'status' | 'method' | 'note'>>) {
    const ref = paymentsCol().doc(id); const before = await ref.get();
    if (!before.exists) throw ApiError.notFound('Payment not found');
    const data: Record<string, unknown> = { ...patch, updatedBy: user.id, updatedAt: FieldValue.serverTimestamp() };
    if (patch.status === 'paid' && before.data()!.status !== 'paid') data.paidAt = FieldValue.serverTimestamp();
    if (patch.status === 'unpaid') { data.paidAt = null; data.method = FieldValue.delete(); }
    await ref.update(data);
    await audit(user.id, 'payment.updated', { type: 'payment', id }, { status: patch.status });
    const p = toPayment(await ref.get());
    if (patch.status === 'paid' && before.data()!.status !== 'paid') {
      await notificationsService.send([p.parentId], { type: 'payment', event: 'paymentPaid', params: { student: p.studentName, month: p.month, amount: String(p.amount) },
        title: `${p.studentName} · ${p.month}`, body: `${p.amount} AZN`, link: '/app/payments' });
    }
    return p;
  },

  async remove(user: UserProfile, id: string) {
    const ref = paymentsCol().doc(id);
    if (!(await ref.get()).exists) throw ApiError.notFound('Payment not found');
    await ref.delete();
    await audit(user.id, 'payment.deleted', { type: 'payment', id });
  },
};
