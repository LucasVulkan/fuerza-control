import { describe, it, expect } from 'vitest';
import { progressionChip } from './progression';
import { logRx, resolveRx } from './rx';

// P24-12 — % 1RM: la referencia no decae; 1RM fijo (docs/specs/P24-programar-por-filas.md §17.3)
const t = () => '';
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const DAY = 24 * 3600 * 1000;
const set = (weight, reps, extra = {}) => ({ weight: String(weight), reps: String(reps), row: 0, done: true, ...extra });
const pct = (oneRm) => ({ exerciseId: 'sq', mode: 'pct', rpe: 'log', rows: [{ sets: 3, target: 5, pct: 80 }], oneRm });
const chipAt = (ex, logs, at) => progressionChip(ex, BB, [], t, { logs, at });
const entry = (ts, ex, reps, chip) => ({
  timestamp: ts,
  exercises: [{ exerciseId: 'sq', sets: reps.map((r) => set(chip.suggestedWeight, r)), rx: logRx(resolveRx(ex, BB), { kgs: [chip.suggestedWeight], ref: chip.oneRm }) }],
});

describe('% estimado: la referencia no decae', () => {
  const ex = pct({ kind: 'est' });
  const run = (repsOf) => {
    const logs = [{ timestamp: 0, exercises: [{ exerciseId: 'sq', sets: [set(100, 5, { rpe: '8' })] }] }];
    const kgs = [];
    for (let w = 1; w <= 16; w++) {
      const chip = chipAt(ex, logs, w * 7 * DAY);
      kgs.push(chip.suggestedWeight);
      logs.push(entry(w * 7 * DAY, ex, repsOf(w), chip));
    }
    return kgs;
  };

  it('cumpliendo cada semana sin RPE: 97,5 siempre', () => {
    expect(new Set(run(() => [5, 5, 5]))).toEqual(new Set([97.5]));
  });
  it('si falla en la semana 6, baja y no vuelve a subir sola', () => {
    const kgs = run((w) => (w === 6 ? [3, 3, 2] : [5, 5, 5]));
    expect(kgs.slice(0, 6)).toEqual(Array(6).fill(97.5));
    expect(kgs[6]).toBeLessThan(97.5);
    kgs.slice(7).forEach((kg, i) => expect(kg).toBeLessThanOrEqual(kgs[6 + i]));
  });
});

describe('% fijo: una subida cada 7 días', () => {
  const ex = pct({ kind: 'fixed', kg: 125, setAt: 0, upOnSuccess: 2.5 });
  const done = (days) => days.map((d) => entry(d * DAY, ex, [5, 5, 5], { suggestedWeight: 100, oneRm: 125 }));
  it('días 1, 2, 8 y 9 → 130, no 135', () => {
    expect(chipAt(ex, done([1, 2, 8, 9]), 10 * DAY).oneRm).toBe(130);
  });
  it('solo el día 1 → 127,5', () => {
    expect(chipAt(ex, done([1]), 10 * DAY).oneRm).toBe(127.5);
  });
});

describe('% en descarga', () => {
  it('hold + reason deload, con el mismo peso', () => {
    const logs = [{ timestamp: 0, exercises: [{ exerciseId: 'sq', sets: [set(100, 5, { rpe: '8' })] }] }];
    const base = chipAt(pct({ kind: 'est' }), logs, DAY);
    const c = chipAt({ ...pct({ kind: 'est' }), progression: { up: 'weight' }, deload: true }, logs, DAY);
    expect(c).toMatchObject({ type: 'hold', icon: '→', reason: 'deload', pct: true, suggestedWeight: base.suggestedWeight, oneRm: base.oneRm });
  });
});
