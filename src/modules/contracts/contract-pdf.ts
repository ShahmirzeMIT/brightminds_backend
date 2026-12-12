import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ContractFormat, ContractLanguage, ContractTemplate } from '@brightminds/shared';

/**
 * Fills the school's own contract PDFs (backend/assets/contracts) for one family:
 *  - what the admin decided (date, price, duration, programmes, format, group language) is printed onto the page,
 *    so the family cannot change it;
 *  - what the family has to write (names, ID card, address, phone) becomes fillable PDF form fields,
 *    pre-filled where we already know the answer.
 * The signature lines stay empty: the family signs there (on paper, or with a PDF app's "Fill & Sign").
 *
 * Coordinates are PDF points from the bottom-left corner; `y` is the baseline of the printed line,
 * measured on the original files. If the school changes a template, re-measure these.
 */

type Spot = { page: number; x: number; y: number };
type Blank = Spot & { w: number };
type FieldDef = { name: string; at: Blank[]; prefill?: 'parentName' | 'studentName' };
interface TemplateDef {
  file: string;
  /** The bullet ("•") printed before each programme line; it is replaced by a tick when chosen. */
  programs: Record<string, Spot>;
  /** Format options: 'tick' replaces the bullet before the option, 'underline' underlines the word. */
  formats: Record<ContractFormat, Blank>;
  formatStyle: 'tick' | 'underline';
  languages?: Record<ContractLanguage, Blank>;
  price: Blank;
  priceSuffix: string;
  duration: Blank;
  durationSuffix: string;
  /** “day” month 20year, as printed on the template. */
  dates: { day: Blank; month: Blank; year: Blank }[];
  fields: FieldDef[];
  /** The family's "İmza: ____" line: a signature drawn on the site is placed on it, the stamp just under it. */
  signature: Blank & { h: number };
  stamp: Spot;
}

const TEMPLATES: Record<ContractTemplate, TemplateDef> = {
  parent: {
    file: 'parent.pdf',
    programs: {
      earlyDev: { page: 0, x: 26.5, y: 604 }, preschool: { page: 0, x: 26.5, y: 589 }, zeka: { page: 0, x: 26.5, y: 574 },
      mental: { page: 0, x: 26.5, y: 559 }, reading: { page: 0, x: 26.5, y: 544 }, handwriting: { page: 0, x: 26.5, y: 529 },
    },
    formats: {
      inPerson: { page: 1, x: 26.5, y: 570.1, w: 0 }, online: { page: 1, x: 26.5, y: 555.1, w: 0 }, hybrid: { page: 1, x: 26.5, y: 540.1, w: 0 },
    },
    formatStyle: 'tick',
    languages: {
      az: { page: 0, x: 135.4, y: 632.8, w: 56 }, en: { page: 0, x: 197.5, y: 632.8, w: 29.5 }, ru: { page: 0, x: 258.6, y: 632.8, w: 16 },
    },
    price: { page: 0, x: 473, y: 370.9, w: 107 },
    priceSuffix: ' AZN',
    duration: { page: 1, x: 128, y: 525.1, w: 30 },
    durationSuffix: '',
    dates: [
      { day: { page: 0, x: 384.5, y: 786.8, w: 23 }, month: { page: 0, x: 415.5, y: 786.8, w: 75 }, year: { page: 0, x: 509.5, y: 786.8, w: 15 } },
      { day: { page: 0, x: 378.5, y: 753, w: 24 }, month: { page: 0, x: 411, y: 753, w: 72 }, year: { page: 0, x: 498, y: 753, w: 24 } },
    ],
    fields: [
      { name: 'parent_name', prefill: 'parentName', at: [{ page: 0, x: 131, y: 718.7, w: 240 }, { page: 1, x: 397, y: 94.6, w: 181 }] },
      { name: 'parent_id_card', at: [{ page: 0, x: 221, y: 703.7, w: 150 }, { page: 1, x: 472, y: 79.9, w: 109 }] },
      { name: 'child_name', prefill: 'studentName', at: [{ page: 0, x: 191, y: 647.8, w: 340 }] },
      { name: 'parent_address', at: [{ page: 1, x: 393, y: 64.6, w: 186 }] },
      { name: 'parent_phone', at: [{ page: 1, x: 396, y: 49.6, w: 183 }] },
    ],
    signature: { page: 1, x: 358, y: 22.2, w: 120, h: 24 },
    stamp: { page: 1, x: 300, y: 12 },
  },
  student: {
    file: 'student.pdf',
    programs: {
      mental: { page: 0, x: 18.4, y: 677.5 }, reading: { page: 0, x: 18.4, y: 662.5 }, handwriting: { page: 0, x: 18.4, y: 647.5 },
      school: { page: 0, x: 18.4, y: 632.5 }, funMath: { page: 0, x: 18.4, y: 617.5 }, logic: { page: 0, x: 18.4, y: 602.5 },
      accounting: { page: 0, x: 214.4, y: 678.3 }, graphicDesign: { page: 0, x: 214.4, y: 663.5 },
    },
    formats: {
      inPerson: { page: 0, x: 131, y: 557.5, w: 26 }, online: { page: 0, x: 166.5, y: 557.5, w: 33 }, hybrid: { page: 0, x: 208.5, y: 557.5, w: 29 },
    },
    formatStyle: 'underline',
    price: { page: 0, x: 144, y: 501.1, w: 26 },
    priceSuffix: '',
    duration: { page: 0, x: 115, y: 572.5, w: 79 },
    durationSuffix: ' ay',
    dates: [],
    fields: [
      { name: 'student_name_id', prefill: 'studentName', at: [{ page: 0, x: 213, y: 757, w: 336 }] },
      { name: 'student_name', prefill: 'studentName', at: [{ page: 1, x: 410, y: 448.8, w: 169 }] },
      { name: 'student_id_card', at: [{ page: 1, x: 415, y: 433.8, w: 165 }] },
    ],
    signature: { page: 1, x: 401, y: 378.3, w: 140, h: 34 },
    stamp: { page: 1, x: 372, y: 366 },
  },
};

const MONTHS_AZ = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr'];
const INK = rgb(0.06, 0.12, 0.45); // dark blue: filled-in values read as "written in", not part of the print
const SIZE = 10;

/** backend/assets, whether we run from src (tsx) or from dist (node dist/src/server.js). */
function assetsDir() {
  const candidates = [resolve(process.cwd(), 'assets'), resolve(__dirname, '../../../assets'), resolve(__dirname, '../../../../assets')];
  const dir = candidates.find((d) => existsSync(join(d, 'contracts')));
  if (!dir) throw new Error('Contract templates not found (backend/assets/contracts)');
  return dir;
}
const cache = new Map<string, Buffer>();
const asset = (rel: string) => {
  if (!cache.has(rel)) cache.set(rel, readFileSync(join(assetsDir(), rel)));
  return cache.get(rel)!;
};

/** Covers the printed underscores with white, writes the value (smaller if it would not fit) and draws a fresh line under it. */
function writeOnBlank(page: PDFPage, font: PDFFont, b: Blank, text: string) {
  const size = Math.max(6.5, Math.min(SIZE, (SIZE * (b.w - 3)) / font.widthOfTextAtSize(text, SIZE)));
  page.drawRectangle({ x: b.x - 0.5, y: b.y - 3, width: b.w + 1, height: 12.5, color: rgb(1, 1, 1) });
  page.drawText(text, { x: b.x + 1.5, y: b.y + 0.5, size, font, color: INK });
  page.drawLine({ start: { x: b.x, y: b.y - 1.5 }, end: { x: b.x + b.w, y: b.y - 1.5 }, thickness: 0.6, color: rgb(0, 0, 0) });
}
/** Replaces a bullet with a tick. */
function tick(page: PDFPage, s: Spot) {
  page.drawRectangle({ x: s.x - 1, y: s.y - 1.5, width: 7, height: 10, color: rgb(1, 1, 1) });
  page.drawSvgPath('M 0 4.5 L 3.2 8 L 9 0', { x: s.x - 1.5, y: s.y + 8.5, borderColor: INK, borderWidth: 1.6 });
}
function underline(page: PDFPage, b: Blank) {
  page.drawLine({ start: { x: b.x, y: b.y - 2 }, end: { x: b.x + b.w, y: b.y - 2 }, thickness: 1.4, color: INK });
}

export interface ContractPdfInput {
  template: ContractTemplate;
  reference: string; // printed small on every page, so a returned scan can be matched to its contract
  contractDate: string; // YYYY-MM-DD
  price: number;
  durationMonths: number;
  programs: string[];
  format: ContractFormat;
  groupLanguage: ContractLanguage;
  parentName?: string;
  studentName?: string;
  /** Signed on the site: what the family typed (by PDF field name). The fields are then flattened, so nobody can edit them. */
  values?: Record<string, string>;
  /** Signed on the site: the drawn signature (PNG) and a line saying who signed when. */
  signature?: { png: Uint8Array; stamp: string };
}

export const contractTemplateProgramKeys = (t: ContractTemplate) => Object.keys(TEMPLATES[t].programs);

export async function buildContractPdf(input: ContractPdfInput): Promise<Uint8Array> {
  const def = TEMPLATES[input.template];
  const pdf = await PDFDocument.load(asset(join('contracts', def.file)));
  pdf.registerFontkit(fontkit);
  // Embedded whole (not subset): the family's PDF app uses this font for the letters they type (ə, ş, ğ, ı…).
  const font = await pdf.embedFont(asset(join('fonts', 'DejaVuSerif.ttf')), { subset: false });
  const pages = pdf.getPages();
  const page = (n: number) => pages[n];

  const [y, m, d] = input.contractDate.split('-').map(Number);
  for (const line of def.dates) {
    writeOnBlank(page(line.day.page), font, line.day, String(d));
    writeOnBlank(page(line.month.page), font, line.month, MONTHS_AZ[m - 1]);
    writeOnBlank(page(line.year.page), font, line.year, String(y).slice(2));
  }
  const price = Number.isInteger(input.price) ? String(input.price) : input.price.toFixed(2);
  writeOnBlank(page(def.price.page), font, def.price, price + def.priceSuffix);
  writeOnBlank(page(def.duration.page), font, def.duration, String(input.durationMonths) + def.durationSuffix);
  for (const p of input.programs) { const s = def.programs[p]; if (s) tick(page(s.page), s); }
  const f = def.formats[input.format];
  if (def.formatStyle === 'tick') tick(page(f.page), f); else underline(page(f.page), f);
  if (def.languages) { const l = def.languages[input.groupLanguage]; underline(page(l.page), l); }

  const form = pdf.getForm();
  for (const fd of def.fields) {
    const field = form.createTextField(fd.name);
    const value = input.values?.[fd.name] ?? (fd.prefill === 'parentName' ? input.parentName : fd.prefill === 'studentName' ? input.studentName : undefined);
    if (value) field.setText(value);
    // A long answer shrinks to fit its narrowest line instead of being cut off.
    const narrowest = Math.min(...fd.at.map((b) => b.w));
    const size = value ? Math.max(6, Math.min(SIZE, (SIZE * (narrowest - 4)) / font.widthOfTextAtSize(value, SIZE))) : SIZE;
    for (const b of fd.at) {
      // The printed underscores are swapped for a clean line, and the field itself is transparent and borderless,
      // so the line shows in every PDF app and typed text does not sit on top of underscores.
      const pg = page(b.page);
      pg.drawRectangle({ x: b.x - 0.5, y: b.y - 3, width: b.w + 1, height: 12.5, color: rgb(1, 1, 1) });
      pg.drawLine({ start: { x: b.x, y: b.y - 1.5 }, end: { x: b.x + b.w, y: b.y - 1.5 }, thickness: 0.6, color: rgb(0, 0, 0) });
      field.addToPage(pg, { x: b.x, y: b.y - 1, width: b.w, height: 11.5, borderWidth: 0, borderColor: undefined, backgroundColor: undefined, textColor: INK, font });
    }
    field.setFontSize(size);
  }
  form.updateFieldAppearances(font);
  if (input.values) form.flatten();

  if (input.signature) {
    const img = await pdf.embedPng(input.signature.png);
    const s = def.signature;
    const scale = Math.min(s.w / img.width, s.h / img.height);
    const pg = page(s.page);
    // Sits on the line, the way a pen signature would.
    pg.drawImage(img, { x: s.x, y: s.y - 4, width: img.width * scale, height: img.height * scale });
    // Kept inside the page: shifted left (and, if it is very long, made smaller) so it never runs off the edge.
    const stampSize = Math.max(4.5, Math.min(6, (6 * (pg.getWidth() - 24)) / font.widthOfTextAtSize(input.signature.stamp, 6)));
    const stampX = Math.min(def.stamp.x, pg.getWidth() - 12 - font.widthOfTextAtSize(input.signature.stamp, stampSize));
    pg.drawText(input.signature.stamp, { x: stampX, y: def.stamp.y, size: stampSize, font, color: rgb(0.35, 0.35, 0.45) });
  }

  for (const p of pages) p.drawText(`BrightMinds · ${input.reference}`, { x: p.getWidth() - 150, y: 3, size: 6.5, font, color: rgb(0.55, 0.55, 0.6) });
  pdf.setTitle(`Müqavilə ${input.reference}`);
  return pdf.save();
}
