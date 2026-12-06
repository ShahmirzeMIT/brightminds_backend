import type { LawSelection, Operation, TrainingConfig, TrainingExample } from '@brightminds/shared';

export type Rng = () => number;
export interface GeneratedExample extends TrainingExample { answer: number }
export type Law = 'direct' | 'five' | 'ten';

const randInt = (rng: Rng, min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
const magnitude = (rng: Rng, digits: number) => (digits === 1 ? randInt(rng, 1, 9) : randInt(rng, 10 ** (digits - 1), 10 ** digits - 1));

export interface LawUse { kind: 'five' | 'ten'; code: number }

/** Applies a single-digit move `d` (−9…9) to column `col`, recording every law the soroban needs. */
function applyDigit(cols: number[], col: number, d: number, out: LawUse[]) {
  if (d === 0) return;
  while (cols.length <= col) cols.push(0);
  const u = cols[col];
  if (d > 0) {
    if (u + d >= 10) {
      out.push({ kind: 'ten', code: d });               // +d = +10 − (10−d)
      const c = 10 - d;
      if (u >= 5 && c < 5 && u - c < 5) out.push({ kind: 'five', code: -c }); // −(10−d) itself needs −5+… («Товарищи»)
      cols[col] = u + d - 10;
      applyDigit(cols, col + 1, 1, out);                // carry
    } else {
      if (u < 5 && d < 5 && u + d >= 5) out.push({ kind: 'five', code: d });
      cols[col] = u + d;
    }
  } else {
    const n = -d;
    if (u < n) {
      out.push({ kind: 'ten', code: d });               // −n = −10 + (10−n)
      const c = 10 - n;
      if (u < 5 && c < 5 && u + c >= 5) out.push({ kind: 'five', code: c });
      cols[col] = u - n + 10;
      if (col + 1 < cols.length) applyDigit(cols, col + 1, -1, out); // borrow (absent only when the total crosses zero)
    } else {
      if (u >= 5 && n < 5 && u - n < 5) out.push({ kind: 'five', code: d });
      cols[col] = u - n;
    }
  }
}

/**
 * Every soroban law («Братья/Друзья/Товарищи») used when `delta` is added to `runningTotal`.
 * Columns are processed from the highest digit to the units, as on the abacus; carries/borrows are followed.
 * Steps that cross zero (negative totals) are classified on the units column only.
 */
export function stepLaws(runningTotal: number, delta: number): LawUse[] {
  const out: LawUse[] = [];
  if (runningTotal < 0 || runningTotal + delta < 0) {
    applyDigit([Math.abs(runningTotal) % 10], 0, Math.sign(delta) * (Math.abs(delta) % 10), out);
    return out;
  }
  const cols = String(runningTotal).split('').reverse().map(Number);
  const digits = String(Math.abs(delta)).split('').reverse().map(Number);
  for (let col = digits.length - 1; col >= 0; col--) applyDigit(cols, col, Math.sign(delta) * digits[col], out);
  return out;
}

/** Strongest law used in a step: 'ten' > 'five' > 'direct'. */
export function classifyStep(runningTotal: number, delta: number): Law {
  const laws = stepLaws(runningTotal, delta);
  return laws.some((l) => l.kind === 'ten') ? 'ten' : laws.length ? 'five' : 'direct';
}

/** Accepts current and legacy ('allow' / 'forbid') stored values. */
function normalizeLaws(v: unknown): LawSelection {
  if (v === 'any' || v === 'allow' || v === undefined) return 'any';
  if (v === 'forbid') return [];
  return Array.isArray(v) ? v : 'any';
}
const allowed = (sel: LawSelection, code: number) => sel === 'any' || sel.includes(code);
const targeted = (sel: LawSelection, code: number) => sel !== 'any' && sel.includes(code);

function addSub(cfg: TrainingConfig, rng: Rng): GeneratedExample {
  const five = normalizeLaws(cfg.lawsFive), ten = normalizeLaws(cfg.lawsTen);
  const stepOk = (laws: LawUse[]) => laws.every((l) => allowed(l.kind === 'five' ? five : ten, l.code));
  const practises = (laws: LawUse[]) => laws.some((l) => targeted(l.kind === 'five' ? five : ten, l.code));
  // When specific laws are picked, every example must practise at least one of them.
  const mustPractise = (five !== 'any' && five.length > 0) || (ten !== 'any' && ten.length > 0);

  for (let attempt = 0; attempt < 200; attempt++) {
    const numbers: number[] = [];
    let total = 0;
    let practised = false;
    let failed = false;
    for (let i = 0; i < cfg.count && !failed; i++) {
      const plain: number[] = [], drill: number[] = [];
      for (let t = 0; t < 120; t++) {
        const sign = i === 0 ? 1 : rng() < 0.5 ? 1 : -1;
        const cand = sign * magnitude(rng, cfg.digits);
        if (!cfg.allowNegativeResult && total + cand < 0) continue;
        const laws = stepLaws(total, cand);
        if (!stepOk(laws)) continue;
        (mustPractise && practises(laws) ? drill : plain).push(cand);
      }
      // Prefer the chosen laws so they show up often, not just once per example.
      const lastStep = i === cfg.count - 1;
      const pool = drill.length && (rng() < 0.6 || (lastStep && !practised)) ? drill : plain.length ? plain : drill;
      if (!pool.length) { failed = true; break; }
      const picked = pool[Math.floor(rng() * pool.length)];
      if (drill.includes(picked)) practised = true;
      numbers.push(picked);
      total += picked;
    }
    if (!failed && (!mustPractise || practised)) return { numbers, operation: 'addsub', answer: total };
  }
  throw new Error('Unable to generate an example for this configuration');
}

function multiply(cfg: TrainingConfig, rng: Rng): GeneratedExample {
  const a = magnitude(rng, cfg.digits), b = magnitude(rng, cfg.digits);
  return { numbers: [a, b], operation: 'multiply', answer: a * b };
}
function divide(cfg: TrainingConfig, rng: Rng): GeneratedExample {
  // Whole-number division only: dividend = divisor × quotient.
  const divisor = Math.max(2, magnitude(rng, cfg.digits)), quotient = magnitude(rng, cfg.digits);
  return { numbers: [divisor * quotient, divisor], operation: 'divide', answer: quotient };
}

export function generateExample(cfg: TrainingConfig, rng: Rng = Math.random): GeneratedExample {
  const gen: Record<Operation, typeof addSub> = { addsub: addSub, multiply, divide };
  return gen[cfg.operation](cfg, rng);
}
export function generateSeries(cfg: TrainingConfig, rng: Rng = Math.random): GeneratedExample[] {
  return Array.from({ length: cfg.examples }, () => generateExample(cfg, rng));
}

/** Server-side scoring. Points are never accepted from the client. */
export function pointsForCorrect(cfg: TrainingConfig) {
  return 10 + 5 * (cfg.digits - 1) + (cfg.count >= 5 ? 5 : 0);
}
/** Lower bound on how long a human needs just to *watch* the series. */
export function minPlausibleMs(cfg: TrainingConfig) {
  return Math.floor(cfg.examples * cfg.count * cfg.intervalMs * 0.8);
}
export function sessionLifetimeMs(cfg: TrainingConfig) {
  const perExample = cfg.startPauseMs + cfg.count * cfg.intervalMs + cfg.answerPauseSec * 1000 + cfg.resultPauseMs;
  return cfg.examples * perExample + 120_000; // + grace for network / tab switches
}
