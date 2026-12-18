import { describe, it, expect } from 'vitest';
import { getProgression, progressionChip, sessionMet, betweenSetsKg } from './progression';
import { resolveRx } from './rx';

// P24-05 — el motor por filas, por % y por RPE (docs/specs/P24-programar-por-filas.md §9)
const t = () => '';
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const set = (weight, reps, row, extra = {}) => ({ weight: String(weight), reps: String(reps), row, done: true, ...extra });

describe('sessionMet — juzga contra la rx del entreno', () => {
  const log = (reps, rx = {}, extra = {}) => ({
    sets: reps.map((r) => set(100, r, 0, extra)),
    rx: { rows: [{ sets: 3, target: 5 }], evaluation: { mode: 'all_complete' }, ...rx },
  });

  it('todas: llegan las tres; si falta una, no', () => {
    expect(sessionMet(log([5, 5, 5]))).toMatchObject({ met: true, reason: 'met' });
    expect(sessionMet(log([5, 5, 4]))).toMatchObject({ met: false, partial: true, failedBig: false, reason: 'missing' });
  });
  it('la mayoría: 2 de 3', () => {
    expect(sessionMet(log([5, 5, 4], { evaluation: { mode: 'part', need: 2 } })).met).toBe(true);
    expect(sessionMet(log([5, 4, 4], { evaluation: { mode: 'part', need: 2 } })).met).toBe(false);
  });
  it('freno de RPE: cumple pero una serie pasa del máximo', () => {
    const rx = { evaluation: { mode: 'rpe', maxRpe: 8 } };
    expect(sessionMet(log([5, 5, 5], rx, { rpe: '8' })).met).toBe(true);
    expect(sessionMet(log([5, 5, 5], rx, { rpe: '9' }))).toMatchObject({ met: false, reason: 'rpe' });
  });
  it('fallo grande (P18): faltan más del 15 % de las reps', () => {
    expect(sessionMet(log([5, 3, 3]))).toMatchObject({ met: false, failedBig: true, reason: 'bigFail' });
  });
  it('cada serie contra el objetivo de su fila, y contra la rx del log, no la de hoy', () => {
    const l = { rx: { rows: [{ sets: 1, target: 10 }, { sets: 2, target: 5 }] }, sets: [set(60, 10, 0), set(80, 5, 1), set(80, 5, 1)] };
    expect(sessionMet(l).met).toBe(true);
    // 5 reps en la fila que pedía 10: no cumple, aunque hoy se pidiera 5
    expect(sessionMet({ ...l, sets: [set(60, 5, 0), set(80, 5, 1), set(80, 5, 1)] }).met).toBe(false);
  });
});

describe('Progresión por filas (§9.1)', () => {
  const ex = {
    exerciseId: 'sq', mode: 'prog', rpe: 'off',
    rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }, { sets: 1, target: 3 }],
    progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 } },
  };
  const last = [set(60, 8, 0), set(60, 8, 0), set(80, 5, 1), set(80, 5, 1), set(100, 3, 2)];

  it('cumplida: suben todas las filas a la vez, cada una desde su peso', () => {
    const c = getProgression(ex, BB, last, t);
    expect(c).toMatchObject({ type: 'up', suggestedWeight: 62.5 });
    expect(c.rows).toEqual([{ kg: 62.5 }, { kg: 82.5 }, { kg: 102.5 }]);
  });
  it('una fila que falla 2 reps: no sube ninguna', () => {
    const c = getProgression(ex, BB, [set(60, 8, 0), set(60, 8, 0), set(80, 5, 1), set(80, 5, 1), set(100, 1, 2)], t);
    expect(c.type).toBe('hold');
    expect(c.rows).toEqual([{ kg: 60 }, { kg: 80 }, { kg: 100 }]);
  });
  it('la fila nueva hereda el peso de la anterior más cercana', () => {
    // la última vez solo había dos filas (sin la de 1×3): la tercera parte del peso de la segunda.
    // P24-10: otras filas = otro objetivo, así que mantiene en vez de subir.
    const lastRx = { rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }] };
    const c = getProgression(ex, BB, last.slice(0, 4), t, { lastRx });
    expect(c.rows).toEqual([{ kg: 60 }, { kg: 80 }, { kg: 80 }]);
  });
  it('con una fila, igual que antes: rows[0] = suggestedWeight', () => {
    const one = { ...ex, rows: [{ sets: 3, target: 5 }] };
    const c = getProgression(one, BB, [set(100, 5, 0), set(100, 5, 0), set(100, 5, 0)], t);
    expect(c.suggestedWeight).toBe(102.5);
    expect(c.rows).toEqual([{ kg: 102.5 }]);
  });
  it('baja a todas igual (−10 %) con un fallo grande', () => {
    const c = getProgression(ex, BB, [set(60, 4, 0), set(60, 4, 0), set(80, 2, 1), set(80, 2, 1), set(100, 1, 2)], t);
    expect(c).toMatchObject({ type: 'down', reason: 'bigFail' });
    expect(c.rows.map((r) => r.kg)).toEqual([55, 72.5, 90]);
  });
});

describe('% 1RM (§9.2)', () => {
  const pct = (oneRm) => ({ exerciseId: 'sq', mode: 'pct', rpe: 'log', rows: [{ sets: 3, target: 5, pct: 80 }], oneRm });
  const DAY = 24 * 3600 * 1000;
  const entry = (timestamp, sets) => ({ timestamp, exercises: [{ exerciseId: 'sq', sets, rx: { mode: 'pct', rows: [{ sets: 3, target: 5, pct: 80 }] } }] });
  const sets5 = [set(100, 5, 0), set(100, 5, 0), set(100, 5, 0)];

  it('1RM estimado: 80 % de 116,7 = 93,3 → al más cercano, 92,5', () => {
    const logs = [entry(10 * DAY, sets5)];
    const c = progressionChip(pct({ kind: 'est' }), BB, [], t, { logs, at: 11 * DAY });
    expect(c).toMatchObject({ suggestedWeight: 92.5, rows: [{ kg: 92.5 }] });
  });
  it('sin 1RM: sin peso', () => {
    const c = progressionChip(pct({ kind: 'est' }), BB, [], t, { logs: [], at: DAY });
    expect(c).toMatchObject({ suggestedWeight: null, rows: [{ kg: null }] });
  });
  it('1RM fijo 125 sin subida: 100', () => {
    const logs = [entry(10 * DAY, sets5)];
    const c = progressionChip(pct({ kind: 'fixed', kg: 125, setAt: 0, upOnSuccess: 0 }), BB, [], t, { logs, at: 11 * DAY });
    expect(c.rows).toEqual([{ kg: 100 }]);
  });
  it('1RM fijo 125 con +2,5 al cumplir todas: tras cumplir pasa a 102,5; si no cumple, se queda', () => {
    const fixed = pct({ kind: 'fixed', kg: 125, setAt: 0, upOnSuccess: 2.5 });
    expect(progressionChip(fixed, BB, [], t, { logs: [], at: DAY }).rows).toEqual([{ kg: 100 }]);
    const met = [entry(10 * DAY, sets5)];
    expect(progressionChip(fixed, BB, [], t, { logs: met, at: 11 * DAY }).rows).toEqual([{ kg: 102.5 }]);
    const missed = [entry(10 * DAY, [set(100, 5, 0), set(100, 5, 0), set(100, 4, 0)])];
    expect(progressionChip(fixed, BB, [], t, { logs: missed, at: 11 * DAY }).rows).toEqual([{ kg: 100 }]);
    // los entrenos anteriores a setAt no cuentan
    expect(progressionChip({ ...fixed, oneRm: { ...fixed.oneRm, setAt: 20 * DAY } }, BB, [], t, { logs: met, at: 30 * DAY }).rows).toEqual([{ kg: 100 }]);
  });
});

describe('RPE (§9.3) y escalón (§9.6)', () => {
  const rpe = (rows, extra = {}) => ({ exerciseId: 'sq', mode: 'rpe', rpe: 'target', rows, ...extra });
  const last = [set(80, 5, 0, { rpe: '7' }), set(80, 5, 0, { rpe: '7' }), set(80, 5, 0, { rpe: '7' })];

  it('cada fila a su RPE: 5 @8 → 80; 3 @9 → 87,5 (siempre hacia abajo al escalón)', () => {
    const c = getProgression(rpe([{ sets: 3, target: 5, rpe: 8 }, { sets: 1, target: 3, rpe: 9 }]), BB, last, t);
    expect(c.rows).toEqual([{ kg: 80 }, { kg: 87.5 }]);
  });
  it('escalón 1,25 (el del ejercicio manda)', () => {
    const c = getProgression(rpe([{ sets: 3, target: 5, rpe: 8 }], { weightStep: 1.25 }), BB, last, t);
    expect(c.suggestedWeight).toBe(81.25);
  });
  it('sin RPE apuntado: mantiene y lo pide', () => {
    const c = getProgression(rpe([{ sets: 3, target: 5, rpe: 8 }]), BB, [set(80, 5, 0)], t);
    expect(c).toMatchObject({ type: 'hold', noRpe: true, suggestedWeight: 80 });
  });
});

describe('Ajustar entre series (§9.4)', () => {
  const ex = { mode: 'rpe', rpe: 'target', rows: [{ sets: 3, target: 5, rpe: 8 }, { sets: 1, target: 3 }], betweenSets: true };
  const rx = resolveRx(ex, BB);
  const sets = [set(100, 5, 0, { rpe: '9' }), { weight: '', reps: '', row: 0 }, { weight: '', reps: '', row: 0 }, { weight: '', reps: '', row: 1 }];

  it('una serie a RPE 9 con objetivo 8: las siguientes de su fila bajan (e1RM 120 → 97,3 → 95)', () => {
    expect(betweenSetsKg(rx, sets, 0)).toEqual({ kg: 95, indexes: [1, 2] });
  });
  it('a RPE 7 (más fácil) suben: 100 × 5 @7 → e1RM 113,3 → 91,9 → 90 ya no; sube con RPE 6', () => {
    expect(betweenSetsKg(rx, [set(100, 5, 0, { rpe: '6' }), sets[1]], 0).kg).toBe(105);
  });
  it('escalón 1,25', () => {
    expect(betweenSetsKg(rx, sets, 0, 1.25).kg).toBe(96.25);
  });
  it('sin interruptor, sin RPE objetivo en la fila o sin RPE apuntado: nada', () => {
    expect(betweenSetsKg(resolveRx({ ...ex, betweenSets: false }, BB), sets, 0)).toBeNull();
    expect(betweenSetsKg(rx, [...sets.slice(0, 3), set(100, 3, 1, { rpe: '9' })], 3)).toBeNull();
    expect(betweenSetsKg(rx, [set(100, 5, 0), sets[1]], 0)).toBeNull();
  });
});
