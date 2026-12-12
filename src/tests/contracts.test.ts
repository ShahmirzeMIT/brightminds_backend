import { describe, expect, it, vi } from 'vitest';

// The service imports the Firebase config at load time; the pure functions under test never touch it.
vi.mock('../config/firebase', () => ({ db: {}, collectionOf: () => ({}), FieldValue: {}, auth: {}, Timestamp: {} }));
vi.mock('../config/storage', () => ({ bucket: () => ({}), safeName: (n: string) => n, streamToStorage: vi.fn(), toMediaList: vi.fn() }));

import { PDFDocument } from 'pdf-lib';
import { CONTRACT_PROGRAMS, createContractSchema, createCourseSchema, rejectContractSchema } from '@brightminds/shared';
import { buildContractPdf, contractTemplateProgramKeys } from '../modules/contracts/contract-pdf';
import { contractReference, invalidPrograms, signValues } from '../modules/contracts/contracts.service';
import { can } from '../security/permissions';

const base = { reference: 'BM-TEST01', contractDate: '2026-12-12', price: 120, durationMonths: 10, format: 'hybrid' as const, groupLanguage: 'az' as const };

describe('contract PDF', () => {
  it('fills the parent template: two pages, family fields pre-filled, terms printed (not editable)', async () => {
    const bytes = await buildContractPdf({ ...base, template: 'parent', programs: ['mental'], parentName: 'Günay Məmmədova', studentName: 'Aylin Məmmədova' });
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBe(2);
    const form = pdf.getForm();
    expect(form.getFields().map((f) => f.getName()).sort()).toEqual(['child_name', 'parent_address', 'parent_id_card', 'parent_name', 'parent_phone']);
    expect(form.getTextField('parent_name').getText()).toBe('Günay Məmmədova');
    expect(form.getTextField('child_name').getText()).toBe('Aylin Məmmədova');
    expect(form.getTextField('parent_id_card').getText()).toBeUndefined();
    // the price is page content, not a form field the family could change
    expect(form.getFields().some((f) => /price|amount/i.test(f.getName()))).toBe(false);
  });

  it('fills the student template with its own fields', async () => {
    const pdf = await PDFDocument.load(await buildContractPdf({ ...base, template: 'student', programs: ['accounting'], studentName: 'Rəşad Əliyev' }));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getForm().getFields().map((f) => f.getName()).sort()).toEqual(['student_id_card', 'student_name', 'student_name_id']);
  });

  it('every programme a template offers has a place on that PDF', () => {
    for (const t of ['parent', 'student'] as const) expect(contractTemplateProgramKeys(t).sort()).toEqual([...CONTRACT_PROGRAMS[t]].sort());
  });
});

// 1×1 transparent PNG: enough for pdf-lib to embed.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

describe('signing on the site', () => {
  it('maps the typed answers to the PDF fields and requires all of them', () => {
    const parent = { parentName: 'Sahil Məmmədov', parentIdCard: 'AA 1234567', childName: 'Shahmirza', parentAddress: 'Bakı', parentPhone: '+994501234567' };
    expect(signValues('parent', parent)).toMatchObject({ parent_name: 'Sahil Məmmədov', child_name: 'Shahmirza', parent_phone: '+994501234567' });
    expect(() => signValues('parent', { ...parent, parentIdCard: '  ' })).toThrow(/parentIdCard/);
    expect(signValues('student', { studentName: 'Rəşad Əliyev', studentIdCard: '5ABCD12' }))
      .toEqual({ student_name: 'Rəşad Əliyev', student_id_card: '5ABCD12', student_name_id: 'Rəşad Əliyev · 5ABCD12' });
  });
  it('the signed PDF has no editable fields left', async () => {
    const values = signValues('parent', { parentName: 'Sahil', parentIdCard: 'AA1', childName: 'Shahmirza', parentAddress: 'Bakı', parentPhone: '050' });
    const pdf = await PDFDocument.load(await buildContractPdf({ ...base, template: 'parent', programs: ['mental'], values, signature: { png: PNG, stamp: 'Elektron imzalanıb: Sahil' } }));
    expect(pdf.getPageCount()).toBe(2);
    expect(pdf.getForm().getFields()).toHaveLength(0);
  });
});

describe('contract rules', () => {
  it('programmes must belong to the course\'s template', () => {
    expect(invalidPrograms('parent', ['mental', 'zeka'])).toEqual([]);
    expect(invalidPrograms('parent', ['accounting'])).toEqual(['accounting']);
    expect(invalidPrograms('student', ['graphicDesign', 'earlyDev'])).toEqual(['earlyDev']);
  });
  it('validates the admin\'s terms', () => {
    const ok = { studentId: 's1', courseId: 'c1', price: 120, durationMonths: 10, programs: ['mental', 'mental'], format: 'online' };
    expect(createContractSchema.parse(ok)).toMatchObject({ programs: ['mental'], groupLanguage: 'az' });
    expect(createContractSchema.safeParse({ ...ok, programs: [] }).success).toBe(false);
    expect(createContractSchema.safeParse({ ...ok, format: 'mail' }).success).toBe(false);
    expect(createContractSchema.safeParse({ ...ok, durationMonths: 0 }).success).toBe(false);
    expect(rejectContractSchema.safeParse({ reason: ' ' }).success).toBe(false);
  });
  it('courses default to the parent contract', () => {
    expect(createCourseSchema.parse({ name: 'Mental' }).contractTemplate).toBe('parent');
    expect(createCourseSchema.parse({ name: 'Mühasibat', contractTemplate: 'student' }).contractTemplate).toBe('student');
  });
  it('only admins manage contracts; families sign their own; teachers neither', () => {
    expect(can('ADMIN', 'contract:manage')).toBe(true); expect(can('SUPER_ADMIN', 'contract:manage')).toBe(true);
    expect(can('PARENT', 'contract:sign')).toBe(true); expect(can('PARENT', 'contract:manage')).toBe(false);
    expect(can('STUDENT', 'contract:sign')).toBe(true);
    expect(can('TEACHER', 'contract:sign')).toBe(false); expect(can('TEACHER', 'contract:manage')).toBe(false);
  });
  it('builds a short reference for the printed PDF', () => { expect(contractReference('abcdef123')).toBe('BM-ABCDEF'); });
});
