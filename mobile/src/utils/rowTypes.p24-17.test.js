import { describe, it, expect } from 'vitest';
import { derivedKgs, rowsLine, switchMode, cleanRows } from './editorRows';
import { getProgression, sessionMet } from './progression';
import { exerciseState, epley1RM } from './oneRm';
import { planSet } from './setPlan';
import { resolveRx, logRx } from './rx';

// P24-17 — tipos de fila (docs/specs/P24-programar-por-filas.md §20)
const t = () => '';
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const set = (weight, reps, row, extra = {}) => ({ weight: String(weight), reps: String(reps), row, done: true, ...extra });
const top = { sets: 2, target: 5 };

describe('derivedKgs (§20.3)', () => {
  const kgs = [100, null, null];
  it('−10 %, +5 % y el mismo, al escalón', () => {
    expect(derivedKgs([top, { sets: 3, target: 5, type: 'prev', from: -10 }], kgs)).toEqual([100, 90]);
    expect(derivedKgs([top, { sets: 3, target: 5, type: 'prev', from: 5 }], kgs)).toEqual([100, 105]);
    expect(derivedKgs([top, { sets: 2, target: 3, type: 'rp', rest: 15 }], [101, null], { step: 2.5 })).toEqual([101, 101]);
  });
  it('encadenada: cuelga de otra derivada', () => {
    const rows = [top, { sets: 3, target: 5, type: 'prev', from: -10 }, { sets: 1, target: 8, type: 'drop', from: -10 }];
    expect(derivedKgs(rows, kgs)).toEqual([100, 90, 80]);
  });
  it('sin peso en la anterior, sin peso', () => {
    expect(derivedKgs([top, { sets: 3, target: 5, type: 'prev', from: -10 }], [null, null])).toEqual([null, null]);
  });
  it('con las series del entreno: lo levantado en la anterior', () => {
    const rows = [top, { sets: 3, target: 5, type: 'prev', from: -10 }];
    const sets = [set(105, 5, 0), { weight: '', reps: '', done: false }];
    expect(derivedKgs(rows, [100, null], { sets })).toEqual([100, 95]);
    // sin `row`, por posición; las no hechas no cuentan
    expect(derivedKgs(rows, [100, null], { sets: [{ weight: '110', done: false }] })).toEqual([100, 90]);
  });
  it('lo preparado gana', () => {
    expect(derivedKgs([top, { sets: 3, target: 5, type: 'prev', from: -10, kg: 85 }], [100, null])).toEqual([100, 85]);
  });
  it('en % el drop con su % no deriva', () => {
    expect(derivedKgs([top, { sets: 1, target: 8, type: 'drop', from: -20, pct: 60 }], [100, 75], { mode: 'pct' })).toEqual([100, 75]);
  });
});

describe('rowsLine (§20.6)', () => {
  it('«2 × 5 / 3 × 5 −10 % / 1 × 8+ −20 %» y «2 × 3+ =»', () => {
    const rows = [top, { sets: 3, target: 5, type: 'prev', from: -10 }, { sets: 1, target: 8, type: 'drop', from: -20 }];
    expect(rowsLine(rows, { mode: 'prog' })).toBe('2 × 5 / 3 × 5 −10 % / 1 × 8+ −20 %');
    expect(rowsLine([top, { sets: 2, target: 3, type: 'rp', rest: 15 }], { mode: 'prog' })).toBe('2 × 5 / 2 × 3+ =');
    expect(rowsLine([{ sets: 1, target: 5, type: 'amrap' }], { mode: 'prog' })).toBe('1 × 5+');
  });
});

describe('el motor (§20.4)', () => {
  const ex = (rows, extra = {}) => ({ exerciseId: 'sq', mode: 'prog', rpe: 'off', rows, progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 } }, ...extra });

  it('«8+»: el mínimo cumple', () => {
    const log = (reps) => ({ rx: { rows: [{ sets: 1, target: 8, type: 'amrap' }] }, sets: [set(100, reps, 0)] });
    expect(sessionMet(log(12)).met).toBe(true);
    expect(sessionMet(log(8)).met).toBe(true);
    expect(sessionMet(log(7)).met).toBe(false);
  });
  it('la derivada sale del peso que pide la regla', () => {
    const e = ex([top, { sets: 3, target: 5, type: 'prev', from: -10 }]);
    const c = getProgression(e, BB, [set(100, 5, 0), set(100, 5, 0), set(90, 5, 1), set(90, 5, 1), set(90, 5, 1)], t);
    expect(c.type).toBe('up');
    expect(c.rows.map((r) => r.kg)).toEqual([102.5, 92.5]);
  });
  it('una bajada que no llega impide subir', () => {
    const e = ex([{ sets: 3, target: 5 }, { sets: 1, target: 8, type: 'drop', from: -20 }]);
    const c = getProgression(e, BB, [set(100, 5, 0), set(100, 5, 0), set(100, 5, 0), set(80, 6, 1)], t);
    expect(c.type).toBe('hold');
    expect(c.suggestedWeight).toBe(100);
  });
  it('RPE por encima del que pedía un entreno guardado: no sube y no es fallo; las filas de hoy no lo piden (P25-01)', () => {
    const e = ex([{ sets: 3, target: 5, rpe: 8 }], { rpe: 'target' });
    const hard = [set(100, 5, 0, { rpe: '9' }), set(100, 5, 0, { rpe: '9' }), set(100, 5, 0, { rpe: '9' })];
    const log = { rx: { rpe: 'target', rows: [{ sets: 3, target: 5, rpe: 8 }] }, sets: hard };
    expect(getProgression(e, BB, hard, t).type).toBe('up');
    expect(getProgression(e, BB, hard, t, { lastRx: log.rx })).toMatchObject({ type: 'hold', reason: 'rpe', suggestedWeight: 100 });
    expect(sessionMet(log)).toMatchObject({ met: false, failedBig: false, reason: 'rpe' });
  });
  it('sin RPE apuntado se juzga por las reps', () => {
    const e = ex([{ sets: 3, target: 5, rpe: 8 }], { rpe: 'target' });
    expect(getProgression(e, BB, [set(100, 5, 0), set(100, 5, 0), set(100, 5, 0)], t).type).toBe('up');
  });
});

describe('exerciseState (§20.5)', () => {
  const entry = (rows, sets) => [{ timestamp: 1000, exercises: [{ exerciseId: 'sq', rx: { rows }, sets }] }];
  it('una serie «las que salgan» sin RPE cuenta como RPE 10 y es exacta', () => {
    const s = exerciseState(entry([{ sets: 1, target: 5, type: 'amrap' }], [set(100, 7, 0)]), 'sq');
    expect(s.e1rm).toBeCloseTo(epley1RM(100, 7, 10));
    expect(s.exact).toBe(true);
  });
  it('drop set y descanso-pausa no entran en el 1RM', () => {
    const rows = [{ sets: 1, target: 5 }, { sets: 1, target: 8, type: 'drop', from: -20 }, { sets: 1, target: 3, type: 'rp', rest: 15 }];
    const s = exerciseState(entry(rows, [set(100, 5, 0), set(95, 12, 1), set(100, 6, 2)]), 'sq');
    expect(s.e1rm).toBeCloseTo(epley1RM(100, 5));
  });
});

describe('planSet en fila derivada (§20.7.5)', () => {
  const rx = resolveRx({ rows: [top, { sets: 3, target: 5, type: 'prev', from: -10 }] }, BB);
  const last = Array.from({ length: 5 }, () => set(70, 5, 0));
  it('el gris de la derivada es el de hoy; el de la normal, el de su fila (P24-09)', () => {
    expect(planSet({ lastSets: last, rx, index: 3, kgs: [100, 90] }).weight).toEqual({ value: '90', source: 'derived' });
    expect(planSet({ lastSets: last, rx, index: 0, kgs: [100, 90] }).weight).toEqual({ value: '100', source: 'plan' });
    // sin kgs ya no se mira la última vez: el gris es el objetivo de hoy
    expect(planSet({ lastSets: last, rx, index: 3 }).weight).toEqual({ value: '', source: 'none' });
  });
});

describe('los datos (§20.7.1)', () => {
  const rows = [top, { sets: 1, target: 8, type: 'drop', from: -20 }, { sets: 2, target: 3, type: 'rp', rest: 15 }];
  it('resolveRx y logRx conservan type, from y rest', () => {
    const rx = resolveRx({ rows }, BB);
    expect(rx.rows).toEqual(rows);
    expect(logRx(rx).rows).toEqual(rows);
  });
  it('lo preparado se descarta si cambia el tipo de una fila del programa', () => {
    const patch = { rows: [{ ...top, kg: 100 }, rows[1]], base: [top, rows[1]] };
    expect(resolveRx({ rows: [top, rows[1]] }, BB, { patch }).patchDropped).toBe(false);
    expect(resolveRx({ rows: [top, { ...rows[1], type: 'rp', rest: 15 }] }, BB, { patch }).patchDropped).toBe(true);
  });
  it('al pasar a %: «sobre la anterior» → normal con el % equivalente', () => {
    const out = switchMode([{ sets: 2, target: 5, pct: 80 }, { sets: 3, target: 5, type: 'prev', from: -10 }], 'pct');
    expect(out[1]).toEqual({ sets: 3, target: 5, pct: 72.5 });
    expect(switchMode([{ sets: 2, target: 5, pct: 35 }, { sets: 3, target: 5, type: 'prev', from: -50 }], 'pct')[1].pct).toBe(30);
  });
  it('cleanRows: las derivadas sin RPE, «rp» sin %, y en Tiempo sin tipo', () => {
    const r = cleanRows([{ ...top, rpe: 8 }, { sets: 1, target: 8, type: 'drop', from: -20, rpe: 8 }], { mode: 'rpe' });
    expect(r).toEqual([{ ...top, rpe: 8 }, { sets: 1, target: 8, type: 'drop', from: -20 }]);
    expect(cleanRows([{ sets: 2, target: 3, type: 'rp', rest: 15, pct: 80 }], { mode: 'pct' })).toEqual([{ sets: 2, target: 3, type: 'rp', rest: 15 }]);
    expect(cleanRows([{ sets: 2, target: 30, type: 'amrap' }], { mode: 'prog', measure: 'time' })).toEqual([{ sets: 2, target: 30 }]);
  });
});
