import { deflateSync } from 'node:zlib';
import { test, expect } from '../../fixtures/test';
import { expectError, expectOk } from '../../assertions/expectApi';

/**
 * The whole contract round trip against the emulators: the admin sends a contract, the family downloads the
 * filled-in PDF, uploads the signed copy and sends it, the admin sends it back once and then approves it.
 */
const PDF = Buffer.from('%PDF-1.4\n% signed contract (test)\n%%EOF\n');

/** A small real PNG (a diagonal "stroke") — stands in for the signature drawn on the pad. */
function signaturePng(w = 120, h = 40): string {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const td = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0); td.copy(out, 4); out.writeUInt32BE(crc(td), 8 + data.length); return out;
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (Math.abs(x / 3 - y) < 1.5) { const o = y * (1 + w * 4) + 1 + x * 4; raw[o] = 15; raw[o + 1] = 31; raw[o + 2] = 115; raw[o + 3] = 255; }
  }
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

test.describe('contracts', () => {
  test('send → download → upload → submit → reject → resubmit → approve', async ({ request, loginAs, adminApi, teacherApi }) => {
    const parent = await loginAs('PARENT');
    const other = await loginAs('PARENT');
    const course = await expectOk(await adminApi.raw.post('courses', { name: 'Mental Arifmetika', monthlyFee: 120, durationWeeks: 40 }), 201);
    expect(course.contractTemplate).toBe('parent');
    const student = await expectOk(await parent.api.raw.post('students', { firstName: 'Aylin', lastName: 'Test', age: 8 }), 201);
    const terms = { studentId: student.id, courseId: course.id, price: 120, durationMonths: 10, programs: ['mental'], format: 'hybrid', groupLanguage: 'az' };

    // Programmes must exist on the course's template.
    await expectError(await adminApi.raw.post('contracts', { ...terms, programs: ['accounting'] }), 422, 'INVALID_PROGRAM');
    // Families and teachers cannot send contracts.
    await expectError(await parent.api.raw.post('contracts', terms), 403);
    const sent = await expectOk(await adminApi.raw.post('contracts', terms), 201);
    expect(sent).toMatchObject({ status: 'sent', template: 'parent', studentName: 'Aylin Test', courseName: 'Mental Arifmetika', files: [] });
    await expectError(await adminApi.raw.post('contracts', terms), 409); // one open contract per student and course

    // The family sees it (this is what locks their panel); nobody else does.
    const mine = await expectOk(await parent.api.raw.get('contracts'));
    expect(mine.map((c: { id: string }) => c.id)).toEqual([sent.id]);
    expect(await expectOk(await other.api.raw.get('contracts'))).toEqual([]);
    await expectError(await other.api.raw.get(`contracts/${sent.id}/pdf`), 404);
    await expectError(await teacherApi.raw.get('contracts'), 403);

    // The fillable PDF downloads for the family.
    const pdf = await parent.api.raw.get(`contracts/${sent.id}/pdf`);
    expect(pdf.status()).toBe(200);
    expect(pdf.headers()['content-type']).toContain('application/pdf');
    expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');

    const auth = { Authorization: `Bearer ${parent.user.token}` };
    const upload = (name: string, type: string, data: Buffer, headers = auth) =>
      request.post(`contracts/${sent.id}/files`, { params: { name }, headers: { ...headers, 'Content-Type': type }, data });

    await expectError(await parent.api.raw.post(`contracts/${sent.id}/submit`), 422, 'NO_FILES');
    await expectError(await upload('notes.txt', 'text/plain', Buffer.from('hi')), 415, 'UNSUPPORTED_TYPE');
    await expectError(await upload('x.pdf', 'application/pdf', PDF, { Authorization: `Bearer ${other.user.token}` }), 404);
    const withFile = await expectOk(await upload('muqavile.pdf', 'application/pdf', PDF), 201);
    expect(withFile.files).toHaveLength(1);
    expect(withFile.files[0]).toMatchObject({ name: 'muqavile.pdf', contentType: 'application/pdf' });

    const submitted = await expectOk(await parent.api.raw.post(`contracts/${sent.id}/submit`));
    expect(submitted.status).toBe('submitted');
    await expectError(await upload('late.pdf', 'application/pdf', PDF), 409); // files are frozen once sent

    // Sent back with a reason; the family can fix it and send again.
    await expectError(await adminApi.raw.post(`contracts/${sent.id}/reject`, { reason: '' }), 422, 'VALIDATION_ERROR');
    const rejected = await expectOk(await adminApi.raw.post(`contracts/${sent.id}/reject`, { reason: 'Şəxsiyyət vəsiqəsi yazılmayıb' }));
    expect(rejected).toMatchObject({ status: 'rejected', rejectReason: 'Şəxsiyyət vəsiqəsi yazılmayıb' });
    await expectOk(await parent.api.raw.delete(`contracts/${sent.id}/files/0`));
    await expectOk(await upload('page-1.jpg', 'image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0xd9])), 201);
    await expectOk(await parent.api.raw.post(`contracts/${sent.id}/submit`));

    await expectError(await parent.api.raw.post(`contracts/${sent.id}/approve`), 403);
    const approved = await expectOk(await adminApi.raw.post(`contracts/${sent.id}/approve`));
    expect(approved).toMatchObject({ status: 'approved' });
    expect(approved.rejectReason).toBeUndefined();

    // Once approved, a new contract for the same course is possible (e.g. next year); delete cleans up.
    const next = await expectOk(await adminApi.raw.post('contracts', terms), 201);
    await expectOk(await adminApi.raw.delete(`contracts/${next.id}`));
    expect((await expectOk(await parent.api.raw.get('contracts'))).map((c: { status: string }) => c.status)).toEqual(['approved']);
  });

  test('a course can use the student contract', async ({ loginAs, adminApi }) => {
    const parent = await loginAs('PARENT');
    const course = await expectOk(await adminApi.raw.post('courses', { name: 'Mühasibat uçotu', contractTemplate: 'student' }), 201);
    const student = await expectOk(await parent.api.raw.post('students', { firstName: 'Rəşad', lastName: 'Test', age: 17 }), 201);
    const base = { studentId: student.id, courseId: course.id, price: 900, durationMonths: 6, format: 'online' };
    await expectError(await adminApi.raw.post('contracts', { ...base, programs: ['earlyDev'] }), 422, 'INVALID_PROGRAM');
    const c = await expectOk(await adminApi.raw.post('contracts', { ...base, programs: ['accounting'] }), 201);
    expect(c.template).toBe('student');
    const pdf = await parent.api.raw.get(`contracts/${c.id}/pdf`);
    expect(pdf.status()).toBe(200);
  });

  test('signing on the site makes the signed PDF and sends it', async ({ request, loginAs, adminApi }) => {
    const parent = await loginAs('PARENT');
    const other = await loginAs('PARENT');
    const course = await expectOk(await adminApi.raw.post('courses', { name: 'Zəka', monthlyFee: 100 }), 201);
    const student = await expectOk(await parent.api.raw.post('students', { firstName: 'Nərmin', lastName: 'Test', age: 6 }), 201);
    const c = await expectOk(await adminApi.raw.post('contracts', {
      studentId: student.id, courseId: course.id, price: 100, durationMonths: 9, programs: ['zeka'], format: 'inPerson', groupLanguage: 'az',
    }), 201);
    const signature = signaturePng();
    await expectError(await parent.api.raw.post(`contracts/${c.id}/sign`, { fields: {}, signature: 'data:image/png;base64,AAAA', agree: true }), 422);
    const fields = { parentName: 'Leyla Məmmədova Əli qızı', parentIdCard: 'AA1234567', childName: 'Nərmin Test', parentAddress: 'Bakı, Nizami küç. 10', parentPhone: '+994501234567' };
    const sign = (body: unknown, who = parent) => who.api.raw.post(`contracts/${c.id}/sign`, body);

    await expectError(await sign({ fields, signature, agree: false }), 422, 'VALIDATION_ERROR');
    await expectError(await sign({ fields, signature: 'data:image/jpeg;base64,AAAA', agree: true }), 422, 'VALIDATION_ERROR');
    await expectError(await sign({ fields: { ...fields, parentIdCard: '' }, signature, agree: true }), 422, 'MISSING_FIELDS');
    await expectError(await sign({ fields, signature, agree: true }, other), 404);
    await expectError(await adminApi.raw.post(`contracts/${c.id}/sign`, { fields, signature, agree: true }), 403);

    // Preview: the same PDF, nothing saved, still waiting for the signature.
    await expectError(await parent.api.raw.post(`contracts/${c.id}/preview`, { fields: { ...fields, parentPhone: '' }, signature }), 422, 'MISSING_FIELDS');
    await expectError(await other.api.raw.post(`contracts/${c.id}/preview`, { fields, signature }), 404);
    const preview = await parent.api.raw.post(`contracts/${c.id}/preview`, { fields, signature });
    expect(preview.status()).toBe(200);
    expect(preview.headers()['content-type']).toContain('application/pdf');
    expect((await preview.body()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await expectOk(await parent.api.raw.get('contracts')))[0]).toMatchObject({ status: 'sent', files: [] });

    const signed = await expectOk(await sign({ fields, signature, agree: true }));
    expect(signed.status).toBe('submitted');
    expect(signed.signedOnline).toMatchObject({ name: 'Leyla Məmmədova Əli qızı' });
    expect(signed.files).toHaveLength(1);
    expect(signed.files[0]).toMatchObject({ contentType: 'application/pdf' });
    expect(signed.files[0].name).toMatch(/imzali\.pdf$/);
    // The emulator applies storage.rules to plain URLs; production serves signed URLs instead.
    const file = await request.get(signed.files[0].url, { headers: { Authorization: 'Bearer owner' } });
    expect(file.status()).toBe(200);
    expect((await file.body()).subarray(0, 5).toString()).toBe('%PDF-');

    await expectError(await sign({ fields, signature, agree: true }), 409); // already sent
    await expectError(await parent.api.raw.post(`contracts/${c.id}/preview`, { fields, signature }), 409);
    expect(await expectOk(await adminApi.raw.post(`contracts/${c.id}/approve`))).toMatchObject({ status: 'approved' });
  });
});
