import { describe, expect, it } from 'vitest';
import { lawFormula, trainingConfigSchema } from '@brightminds/shared';
import { classifyStep, generateExample, stepLaws, generateSeries, minPlausibleMs } from '../modules/training/training.engine';

const cfg = (o = {}) => trainingConfigSchema.parse(o);
// deterministic LCG so failures are reproducible
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);

describe('Flash Anzan engine', () => {
  it('computes the answer exactly (spec example 12,8,15,6,9 = 50)', () => {
    expect([12, 8, 15, 6, 9].reduce((a, b) => a + b)).toBe(50);
    for (let s = 1; s <= 200; s++) {
      const ex = generateExample(cfg({ digits: 2, count: 6 }), seeded(s));
      expect(ex.numbers.reduce((a, b) => a + b, 0)).toBe(ex.answer);
    }
  });
  it('never goes negative when allowNegativeResult=false', () => {
    for (let s = 1; s <= 300; s++) {
      let t = 0;
      for (const n of generateExample(cfg({ digits: 1, count: 10 }), seeded(s)).numbers) { t += n; expect(t).toBeGreaterThanOrEqual(0); }
    }
  });
  it('respects digit count', () => {
    for (let s = 1; s <= 100; s++) for (const n of generateExample(cfg({ digits: 3 }), seeded(s)).numbers) expect(Math.abs(n)).toBeGreaterThanOrEqual(100);
  });
  it('classifies soroban laws correctly', () => {
    expect(classifyStep(3, 4)).toBe('five');   // 3+4 = +5-1
    expect(classifyStep(2, 5)).toBe('direct');
    expect(classifyStep(7, 5)).toBe('ten');    // 7+5 = +10-5
    expect(classifyStep(8, 4)).toBe('ten');    // 8+4 = +10-6
    expect(classifyStep(7, -4)).toBe('five');  // 7-4 = -5+1
    expect(classifyStep(3, -5)).toBe('ten');   // needs borrow
    expect(classifyStep(2, 2)).toBe('direct');
  });
  it('forbidding both laws yields only direct steps', () => {
    for (let s = 1; s <= 100; s++) {
      let t = 0;
      for (const n of generateExample(cfg({ lawsFive: [], lawsTen: [], count: 6 }), seeded(s)).numbers) {
        expect(classifyStep(t, n)).toBe('direct'); t += n;
      }
    }
  });
  it('labels laws like the reference trainer', () => {
    expect(lawFormula('five', -4)).toBe('-4 (-5+1)');
    expect(lawFormula('five', 1)).toBe('+1 (-4+5)');
    expect(lawFormula('ten', 1)).toBe('+1 (-9+10)');
    expect(lawFormula('ten', -9)).toBe('-9 (-10+1)');
  });
  it('detects exact laws, combined laws and multi-digit columns', () => {
    expect(stepLaws(3, 4)).toEqual([{ kind: 'five', code: 4 }]);
    expect(stepLaws(8, 4)).toEqual([{ kind: 'ten', code: 4 }]);
    expect(stepLaws(5, 6)).toEqual([{ kind: 'ten', code: 6 }, { kind: 'five', code: -4 }]); // +1 −5 +10
    expect(stepLaws(12, -6)).toEqual([{ kind: 'ten', code: -6 }, { kind: 'five', code: 4 }]); // −10 +5 −1
    expect(stepLaws(34, 21)).toEqual([{ kind: 'five', code: 2 }, { kind: 'five', code: 1 }]);  // tens 3+2, units 4+1
    expect(stepLaws(95, 7)).toEqual([{ kind: 'ten', code: 7 }, { kind: 'five', code: -3 }, { kind: 'ten', code: 1 }]); // 5+7 = −5+2+10, carry into a full tens column
  });
  it('legacy allow/forbid values still parse', () => {
    const c = cfg({ lawsFive: 'forbid', lawsTen: 'allow' });
    expect(c.lawsFive).toEqual([]);
    expect(c.lawsTen).toBe('any');
    expect(trainingConfigSchema.safeParse({ lawsFive: [7] }).success).toBe(false);
  });
  it('picked laws: only those are used and every example practises one', () => {
    for (let s = 1; s <= 150; s++) {
      const ex = generateExample(cfg({ lawsFive: [1, -2], lawsTen: [], count: 6 }), seeded(s));
      let t = 0, hit = false;
      for (const n of ex.numbers) {
        for (const l of stepLaws(t, n)) { expect(l.kind).toBe('five'); expect([1, -2]).toContain(l.code); hit = true; }
        t += n;
      }
      expect(hit).toBe(true);
    }
    for (let s = 1; s <= 100; s++) {
      const ex = generateExample(cfg({ lawsFive: 'any', lawsTen: [7], digits: 2, count: 5 }), seeded(s));
      let t = 0, hit = false;
      for (const n of ex.numbers) { for (const l of stepLaws(t, n)) { if (l.kind === 'ten') { expect(l.code).toBe(7); hit = true; } } t += n; }
      expect(hit).toBe(true);
    }
  });
  it('multiplication and division produce whole-number answers', () => {
    const m = generateExample(cfg({ operation: 'multiply', digits: 2 }), seeded(4));
    expect(m.numbers[0] * m.numbers[1]).toBe(m.answer);
    const d = generateExample(cfg({ operation: 'divide', digits: 2 }), seeded(5));
    expect(d.numbers[0] / d.numbers[1]).toBe(d.answer);
    expect(Number.isInteger(d.answer)).toBe(true);
  });
  it('generates the configured number of examples', () => expect(generateSeries(cfg({ examples: 7 }))).toHaveLength(7));
  it('anti-cheat floor scales with interval', () => expect(minPlausibleMs(cfg({ examples: 2, count: 5, intervalMs: 1000 }))).toBe(8000));
  it('rejects out-of-range settings', () => {
    expect(trainingConfigSchema.safeParse({ intervalMs: 10 }).success).toBe(false);
    expect(trainingConfigSchema.safeParse({ digits: 9 }).success).toBe(false);
  });
});
