import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import {
  CONTRACT_FILE_MAX_BYTES, CONTRACT_FILE_TYPES, CONTRACT_MAX_FILES, CONTRACT_PROGRAMS, CONTRACT_SIGN_FIELDS, STAFF_ROLES,
  type Contract, type ContractStatus, type ContractTemplate, type CreateContractInput, type PreviewContractInput, type SignContractInput, type UserProfile,
} from '@brightminds/shared';
import { FieldValue, collectionOf } from '../../config/firebase';
import { env } from '../../config/env';
import { bucket, safeName, streamToStorage, toMediaList, type StoredFile } from '../../config/storage';
import { audit } from '../../security/audit';
import { can } from '../../security/permissions';
import { ApiError } from '../../utils/api-error';
import { dayKey, toIso } from '../../utils/dates';
import { notificationsService } from '../notifications/notifications.service';
import { buildContractPdf } from './contract-pdf';

export const contractsCol = () => collectionOf('contracts');
/** Short, readable reference printed on the PDF so a returned scan can be matched to its contract. */
export const contractReference = (id: string) => `BM-${id.slice(0, 6).toUpperCase()}`;
const filesFolder = (id: string) => `${env.STORAGE_PREFIX}/contracts/${id}/`;
/** A family can change the files only while the contract is waiting for them. */
const EDITABLE: ContractStatus[] = ['sent', 'rejected'];

async function toContract(s: FirebaseFirestore.DocumentSnapshot): Promise<Contract> {
  const d = s.data()!;
  return {
    id: s.id, studentId: d.studentId, studentName: d.studentName, parentId: d.parentId, parentName: d.parentName ?? '',
    courseId: d.courseId, courseName: d.courseName, template: d.template, price: d.price, durationMonths: d.durationMonths,
    programs: d.programs ?? [], format: d.format, groupLanguage: d.groupLanguage ?? 'az', contractDate: d.contractDate,
    status: d.status, files: await toMediaList(d.files), rejectReason: d.rejectReason,
    signedOnline: d.signedOnline ? { name: d.signedOnline.name, at: toIso(d.signedOnline.at) } : undefined,
    submittedAt: toIso(d.submittedAt), reviewedAt: toIso(d.reviewedAt), createdAt: toIso(d.createdAt),
  };
}

/** Pure (exported for tests): the programme keys the admin picked must exist on the chosen template. */
export function invalidPrograms(template: ContractTemplate, programs: string[]) {
  const allowed: readonly string[] = CONTRACT_PROGRAMS[template];
  return programs.filter((p) => !allowed.includes(p));
}

async function load(id: string) {
  const ref = contractsCol().doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw ApiError.notFound('Contract not found');
  return { ref, snap, data: snap.data()! };
}
/** Staff see every contract; a family member only the contracts addressed to them. */
function assertCanRead(user: UserProfile, data: FirebaseFirestore.DocumentData) {
  if (can(user.role, 'contract:manage')) return;
  if (can(user.role, 'contract:sign') && data.parentId === user.id) return;
  throw ApiError.notFound('Contract not found'); // not 403: do not reveal that the contract exists
}
function assertSigner(user: UserProfile, data: FirebaseFirestore.DocumentData) {
  if (!can(user.role, 'contract:sign') || data.parentId !== user.id) throw ApiError.notFound('Contract not found');
}
/** Pure (exported for tests): the typed answers as PDF field values; throws if a required one is missing. */
export function signValues(template: ContractTemplate, fields: Record<string, string>): Record<string, string> {
  const missing = CONTRACT_SIGN_FIELDS[template].filter((k) => !fields[k]?.trim());
  if (missing.length) throw new ApiError(422, 'MISSING_FIELDS', `Fill in: ${missing.join(', ')}`, missing.map((path) => ({ path, message: 'Required' })));
  const f = (k: string) => fields[k].trim();
  return template === 'parent'
    ? { parent_name: f('parentName'), parent_id_card: f('parentIdCard'), child_name: f('childName'), parent_address: f('parentAddress'), parent_phone: f('parentPhone') }
    : { student_name: f('studentName'), student_id_card: f('studentIdCard'), student_name_id: `${f('studentName')} · ${f('studentIdCard')}` };
}
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);
/** "12.12.2026 14:05" in Baku time, for the printed signature stamp. */
const bakuTime = (d: Date) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Baku', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  .format(d).replace(',', '');
const activeAdmins = async () => (await collectionOf('users').where('role', 'in', STAFF_ROLES).where('status', '==', 'active').get()).docs.map((d) => d.id);
const sortRows = (a: Contract, b: Contract) => (b.createdAt ?? '').localeCompare(a.createdAt ?? '');


/** The contract PDF with the family's values and drawn signature (shared by preview and signing). */
async function signedPdf(id: string, data: FirebaseFirestore.DocumentData, input: PreviewContractInput, stamp: string | ((signer: string) => string)) {
  const values = signValues(data.template, input.fields);
  const png = Buffer.from(input.signature.slice(input.signature.indexOf(',') + 1), 'base64');
  if (png.length < 100 || !png.subarray(0, 4).equals(PNG_MAGIC)) throw new ApiError(422, 'INVALID_SIGNATURE', 'Draw your signature');
  const signer = data.template === 'parent' ? values.parent_name : values.student_name;
  const bytes = await buildContractPdf({
    template: data.template, reference: contractReference(id), contractDate: data.contractDate, price: data.price,
    durationMonths: data.durationMonths, programs: data.programs ?? [], format: data.format, groupLanguage: data.groupLanguage ?? 'az',
    values, signature: { png, stamp: typeof stamp === 'string' ? stamp : stamp(signer) },
  });
  return { bytes, signer };
}

export const contractsService = {
  async list(user: UserProfile, q: { studentId?: string }) {
    const query = can(user.role, 'contract:manage')
      ? (q.studentId ? contractsCol().where('studentId', '==', q.studentId) : contractsCol())
      : contractsCol().where('parentId', '==', user.id); // equality filters only: no composite indexes needed
    const rows = await Promise.all((await query.get()).docs.map(toContract));
    return rows.filter((c) => !q.studentId || c.studentId === q.studentId).sort(sortRows);
  },

  async create(user: UserProfile, input: CreateContractInput & { programs: string[] }) {
    const [student, course] = await Promise.all([collectionOf('students').doc(input.studentId).get(), collectionOf('courses').doc(input.courseId).get()]);
    if (!student.exists) throw new ApiError(422, 'INVALID_STUDENT', 'Student not found');
    if (!course.exists) throw new ApiError(422, 'INVALID_COURSE', 'Course not found');
    const st = student.data()!; const co = course.data()!;
    const template: ContractTemplate = co.contractTemplate === 'student' ? 'student' : 'parent';
    const wrong = invalidPrograms(template, input.programs);
    if (wrong.length) throw new ApiError(422, 'INVALID_PROGRAM', `Not on this contract: ${wrong.join(', ')}`);
    // One open contract per student and course; a new one is possible once the previous one is approved (or deleted).
    const open = (await contractsCol().where('studentId', '==', input.studentId).get()).docs
      .some((d) => d.data().courseId === input.courseId && d.data().status !== 'approved');
    if (open) throw ApiError.conflict('This student already has an open contract for this course');
    const parent = await collectionOf('users').doc(st.parentId).get();

    const ref = contractsCol().doc();
    const studentName = `${st.firstName} ${st.lastName}`.trim();
    await ref.set({
      studentId: input.studentId, studentName, parentId: st.parentId, parentName: parent.data()?.displayName ?? '',
      courseId: input.courseId, courseName: co.name, template, price: input.price, durationMonths: input.durationMonths,
      programs: input.programs, format: input.format, groupLanguage: input.groupLanguage ?? 'az', contractDate: dayKey(new Date()),
      status: 'sent', files: [], createdBy: user.id, createdAt: FieldValue.serverTimestamp(),
    });
    await audit(user.id, 'contract.created', { type: 'contract', id: ref.id }, { studentId: input.studentId, courseId: input.courseId });
    await notificationsService.send([st.parentId], { type: 'contract', event: 'contractSent', params: { student: studentName, course: co.name },
      title: `${studentName} · ${co.name}`, body: 'Contract', link: '/app/contracts' });
    return toContract(await ref.get());
  },

  /** The contract to fill in: the school's template with the admin's terms printed on it and fillable fields for the family. */
  async pdf(user: UserProfile, id: string) {
    const { data } = await load(id);
    assertCanRead(user, data);
    const bytes = await buildContractPdf({
      template: data.template, reference: contractReference(id), contractDate: data.contractDate, price: data.price,
      durationMonths: data.durationMonths, programs: data.programs ?? [], format: data.format, groupLanguage: data.groupLanguage ?? 'az',
      parentName: data.parentName, studentName: data.studentName,
    });
    return { bytes, fileName: `muqavile-${contractReference(id)}.pdf` };
  },

  /** Adds one file (the filled-in PDF, or a photo / scan of a signed page) to the family's answer. */
  async addFile(user: UserProfile, id: string, req: Request, name: string) {
    const { ref, data } = await load(id);
    assertSigner(user, data);
    if (!EDITABLE.includes(data.status)) throw ApiError.conflict('This contract has already been sent');
    if ((data.files?.length ?? 0) >= CONTRACT_MAX_FILES) throw new ApiError(422, 'TOO_MANY_FILES', `At most ${CONTRACT_MAX_FILES} files`);
    const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (!(CONTRACT_FILE_TYPES as readonly string[]).includes(type)) throw new ApiError(415, 'UNSUPPORTED_TYPE', 'Only PDF files and photos (JPG, PNG, WEBP)');
    const path = `${filesFolder(id)}${randomUUID()}-${safeName(name)}`;
    const size = await streamToStorage(req, path, type, CONTRACT_FILE_MAX_BYTES, user.id);
    const file: StoredFile = { path, name, contentType: type, size };
    await ref.update({ files: FieldValue.arrayUnion(file), updatedAt: FieldValue.serverTimestamp() });
    return toContract(await ref.get());
  },

  async removeFile(user: UserProfile, id: string, index: number) {
    const { ref, data } = await load(id);
    assertSigner(user, data);
    if (!EDITABLE.includes(data.status)) throw ApiError.conflict('This contract has already been sent');
    const files: StoredFile[] = data.files ?? [];
    const file = files[index];
    if (!file) throw ApiError.notFound('File not found');
    await ref.update({ files: files.filter((_, i) => i !== index), updatedAt: FieldValue.serverTimestamp() });
    await bucket().file(file.path).delete({ ignoreNotFound: true }).catch(() => undefined);
    return toContract(await ref.get());
  },

  /**
   * Signed on the site: the family's typed details and drawn signature go into the PDF (fields flattened), which is stored
   * as the contract's only file, and the contract goes to the admin. Who signed, when and from where is kept as evidence.
   */
  /** Shows the family exactly what will be sent: their values and signature on the PDF, marked as a preview. */
  async previewSigned(user: UserProfile, id: string, input: PreviewContractInput) {
    const { data } = await load(id);
    assertSigner(user, data);
    if (!EDITABLE.includes(data.status)) throw ApiError.conflict('This contract has already been sent');
    const { bytes } = await signedPdf(id, data, input, 'ÖNİZLƏMƏ · hələ imzalanmayıb və göndərilməyib');
    return { bytes, fileName: `muqavile-${contractReference(id)}-onizleme.pdf` };
  },

  async signOnline(user: UserProfile, id: string, input: SignContractInput, meta: { ip?: string; userAgent?: string }) {
    const { ref, data } = await load(id);
    assertSigner(user, data);
    if (!EDITABLE.includes(data.status)) throw ApiError.conflict('This contract has already been sent');
    const now = new Date();
    const { bytes, signer } = await signedPdf(id, data, input, (name) => `Elektron imzalanıb: ${name} · ${bakuTime(now)} (Bakı) · ${user.email ?? user.id}`);
    const name = `muqavile-${contractReference(id)}-imzali.pdf`;
    const path = `${filesFolder(id)}${randomUUID()}-${name}`;
    await bucket().file(path).save(Buffer.from(bytes), { contentType: 'application/pdf', resumable: false, metadata: { metadata: { uploadedBy: user.id } } });
    const old: StoredFile[] = data.files ?? [];
    await ref.update({
      files: [{ path, name, contentType: 'application/pdf', size: bytes.length } satisfies StoredFile],
      status: 'submitted', submittedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      signedOnline: { name: signer, email: user.email ?? null, at: FieldValue.serverTimestamp(), ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null },
    });
    // Earlier uploads (e.g. from a round the admin sent back) are replaced by the signed PDF.
    await Promise.all(old.map((f) => bucket().file(f.path).delete({ ignoreNotFound: true }).catch(() => undefined)));
    await audit(user.id, 'contract.signed', { type: 'contract', id }, { online: true });
    await notificationsService.send(await activeAdmins(), { type: 'contract', event: 'contractSubmitted',
      params: { student: data.studentName, course: data.courseName }, title: `${data.studentName} · ${data.courseName}`, body: 'Contract signed', link: '/app/contracts' });
    return toContract(await ref.get());
  },

  async submit(user: UserProfile, id: string) {
    const { ref, data } = await load(id);
    assertSigner(user, data);
    if (!EDITABLE.includes(data.status)) throw ApiError.conflict('This contract has already been sent');
    if (!data.files?.length) throw new ApiError(422, 'NO_FILES', 'Upload the signed contract first');
    await ref.update({ status: 'submitted', submittedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    await audit(user.id, 'contract.submitted', { type: 'contract', id });
    await notificationsService.send(await activeAdmins(), { type: 'contract', event: 'contractSubmitted',
      params: { student: data.studentName, course: data.courseName }, title: `${data.studentName} · ${data.courseName}`, body: 'Contract submitted', link: '/app/contracts' });
    return toContract(await ref.get());
  },

  async review(user: UserProfile, id: string, decision: 'approved' | 'rejected', reason?: string) {
    const { ref, data } = await load(id);
    if (data.status !== 'submitted') throw ApiError.conflict('Only a submitted contract can be reviewed');
    await ref.update({
      status: decision, rejectReason: decision === 'rejected' ? reason : FieldValue.delete(),
      reviewedAt: FieldValue.serverTimestamp(), reviewedBy: user.id, updatedAt: FieldValue.serverTimestamp(),
    });
    await audit(user.id, `contract.${decision}`, { type: 'contract', id });
    await notificationsService.send([data.parentId], {
      type: 'contract', event: decision === 'approved' ? 'contractApproved' : 'contractRejected',
      params: { student: data.studentName, course: data.courseName, reason: reason ?? '' },
      title: `${data.studentName} · ${data.courseName}`, body: reason ?? '', link: '/app/contracts',
    });
    return toContract(await ref.get());
  },

  async remove(user: UserProfile, id: string) {
    const { ref, data } = await load(id);
    await ref.delete();
    await Promise.all(((data.files ?? []) as StoredFile[]).map((f) => bucket().file(f.path).delete({ ignoreNotFound: true }).catch(() => undefined)));
    await audit(user.id, 'contract.deleted', { type: 'contract', id });
  },
};
