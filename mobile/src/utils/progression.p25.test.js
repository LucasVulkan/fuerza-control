import { describe, it, expect } from 'vitest';
import { getProgression, progressionChip, referenceRm } from './progression';
import { resolveRx, logRx } from './rx';
import { kgForRpe, workingRm } from './oneRm';

// P25-02 (un 1RM en los tres modos) y P25-03 (peso de partida) — docs/specs/P25-editor-y-preparar.md §6 y §7
const t = (k) => k;
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const DAY = 864e5;
const AT = 1_800_000_000_000;
const fixed = (kg, extra) => ({ kind: 'fixed', kg, setAt: new Date(AT - 60 * DAY).toISOString(), ...extra });
const cfg = (target, extra = {}) => ({
  exerciseId: 'sq', mode: 'prog', rpe: 'log', rows: [{ sets: 3, target }],
  progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 } }, ...extra,
});
/** Un entreno: con lo que pedía `ec`, el peso, las reps y el RPE hechos. */
const did = (ec, w, reps, rpe) => ({
  exerciseId: 'sq', rx: logRx(resolveRx(ec, BB)),
  sets: [0, 1, 2].map(() => ({ weight: w, reps, rpe, row: 0, done: true })),
});
/** El chip de hoy con esos entrenos, el más reciente primero, uno por semana. */
const next = (ec, list, def = BB) => progressionChip(ec, def, list, t, {
  logs: list.map((e, i) => ({ timestamp: AT - (i + 1) * 7 * DAY, exercises: [e] })), at: AT,
});

describe('P25-02 — el 1RM de referencia', () => {
  const rpe = (extra) => ({ exerciseId: 'sq', mode: 'rpe', rows: [{ sets: 3, target: 5, rpe: 8 }], ...extra });
  it('fijo en modo RPE: peso sin historial y sin RPE apuntado, y no lo mueve lo que apunte', () => {
    const want = kgForRpe(120, 5, 8, 2.5);
    expect(next(rpe({ oneRm: fixed(120) }), [])).toMatchObject({ reason: 'start', suggestedWeight: want, oneRm: 120 });
    expect(next(rpe({ oneRm: fixed(120) }), [did(rpe(), 95, 5, null)])).toMatchObject({ suggestedWeight: want });
    expect(next(rpe({ oneRm: fixed(120) }), [did(rpe(), 95, 5, 10)])).toMatchObject({ suggestedWeight: want });
  });
  it('estimado en modo RPE: sin RPE apuntado mantiene; sin historial, null', () => {
    expect(next(rpe(), [did(rpe(), 90, 5, null)])).toMatchObject({ noRpe: true, suggestedWeight: 90 });
    expect(next(rpe(), [])).toBeNull();
  });
  it('sin RPE apuntado, cambiar reps o RPE mueve el peso; lo mismo, lo mantiene', () => {
    const cfgOf = (target, r) => rpe({ rows: [{ sets: 3, target, rpe: r }] });
    const kg = (target, r, last = did(cfgOf(7, 8), 100, 7, null)) => next(cfgOf(target, r), [last]).suggestedWeight;
    expect([kg(7, 8), kg(4, 8), kg(10, 8), kg(7, 10), kg(7, 6)]).toEqual([100, 107.5, 92.5, 105, 95]);
    // Más de 12 reps con la recámara: igual, con el RPE apuntado.
    const many = did(cfgOf(15, 8), 30, 15, 8);
    expect([kg(15, 8, many), kg(10, 8, many), kg(20, 8, many)]).toEqual([30, 32.5, 27.5]);
    // Solo una serie cambiada: las demás siguen con su peso.
    const split = next(rpe({ rows: [{ sets: 1, target: 4, rpe: 8 }, { sets: 2, target: 7, rpe: 8 }] }), [did(cfgOf(7, 8), 100, 7, null)]);
    expect(split.rows.map((r) => r.kg)).toEqual([107.5, 100]);
  });
  it('la subida del fijo cuenta los entrenos en % y RPE, no los de Progresión', () => {
    const rx = resolveRx(rpe({ oneRm: fixed(120, { upOnSuccess: 2.5 }) }), BB);
    const logs = (e) => [{ timestamp: AT - DAY, exercises: [e] }];
    expect(referenceRm(rx, logs(did(rpe(), 95, 5, 8)), { exerciseId: 'sq', at: AT }).ref).toBe(122.5);
    expect(referenceRm(rx, logs(did(cfg(5), 95, 5, 8)), { exerciseId: 'sq', at: AT }).ref).toBe(120);
  });
  it('estimado: dice de qué serie sale', () => {
    const r = referenceRm(resolveRx(cfg(5), BB), [{ timestamp: AT - DAY, exercises: [did(cfg(5), 100, 5, 8)] }], { exerciseId: 'sq', at: AT });
    expect(r).toMatchObject({ exact: true, fixed: false, from: { weight: 100, reps: 5, rpe: 8, timestamp: AT - DAY } });
  });
});

describe('P25-03 — peso de partida', () => {
  const e1rm = 100 * (1 + 7 / 30);   // 100 × 5 a RPE 8
  const last5 = did(cfg(5), 100, 5, 8);
  it('reps cambiadas de 5 a 8: el del 1RM a RPE 8', () => {
    expect(next(cfg(8), [last5])).toMatchObject({ type: 'hold', reason: 'start', suggestedWeight: kgForRpe(e1rm, 8, 8, 2.5), startRpe: 8 });
  });
  it('de 5 a 12 reps también baja: sin el tope de 12 de `weightForReps`', () => {
    expect(kgForRpe(e1rm, 12, 8, 2.5)).toBeNull();
    expect(next(cfg(12), [last5]).suggestedWeight).toBe(85);
  });
  it('sin RPE apuntado cuenta RPE 8, no al fallo: menos reps nunca bajan el peso', () => {
    const noRpe = did(cfg(5), 100, 5, null);
    for (const n of [3, 4, 6, 8]) {
      expect(next(cfg(n), [noRpe]).suggestedWeight).toBe(next(cfg(n), [last5]).suggestedWeight);
    }
    expect(next(cfg(4), [noRpe]).suggestedWeight).toBeGreaterThan(100);   // antes, 97,5
  });
  it('si no llegó a las reps, sí fue al fallo', () => {
    const c = next(cfg(8), [did(cfg(5), 100, 4, null)]);
    expect(c.suggestedWeight).toBe(kgForRpe(100 * (1 + 4 / 30), 8, 8, 2.5));
  });
  it('un RPE de partida mayor pide más peso', () => {
    const at10 = cfg(8, { progression: { up: 'weight', startRpe: 10 } });
    expect(next(at10, [last5]).suggestedWeight).toBeGreaterThan(next(cfg(8), [last5]).suggestedWeight);
  });
  it('una preparada con otras reps se salta: sigue desde la de 5', () => {
    expect(next(cfg(5), [did(cfg(8), 85, 8, 8), last5])).toMatchObject({ reason: 'up', suggestedWeight: 102.5 });
  });
  it('una preparada con las mismas reps manda, también si era más ligera', () => {
    expect(next(cfg(5), [did(cfg(5), 80, 5, 5), last5])).toMatchObject({ reason: 'up', suggestedWeight: 82.5 });
  });
  it('sin historial: con 1RM fijo hay peso; sin él, null', () => {
    expect(next(cfg(5, { oneRm: fixed(120) }), [])).toMatchObject({ reason: 'start', suggestedWeight: kgForRpe(120, 5, 8, 2.5) });
    expect(next(cfg(5), [])).toBeNull();
  });
  it('el fijo manda también en la partida', () => {
    expect(next(cfg(8, { oneRm: fixed(100) }), [last5]).suggestedWeight).toBe(75);
  });
  it('asistido o por tiempo: repite, como antes', () => {
    expect(next(cfg(8), [last5], { ...BB, progressionDirection: 'decrease' })).toMatchObject({ reason: 'changed', suggestedWeight: 100 });
    const timed = (s) => cfg(s, { measure: 'time' });
    const e = { ...did(timed(30), 40, null, null), sets: [{ weight: 40, time: 30, row: 0, done: true }] };
    expect(next(timed(45), [e])).toMatchObject({ reason: 'changed', suggestedWeight: 40 });
  });
  it('sin historial propio no hay descarga que mantener: null, no un peso vacío', () => {
    expect(getProgression(cfg(5, { deload: true }), BB, [], t)).toBeNull();
  });
  it('el 1RM no baja por un día ligero', () => {
    const logs = [did(cfg(5), 80, 5, 5), last5].map((e, i) => ({ timestamp: AT - (i + 1) * 7 * DAY, exercises: [e] }));
    expect(workingRm(logs, 'sq', AT).e1rm).toBeCloseTo(e1rm);
  });
});
