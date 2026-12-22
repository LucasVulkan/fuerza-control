import { describe, it, expect } from 'vitest';
import { getProgression } from './progression';

// P24-10 — el motor solo mira las sesiones con el objetivo de hoy (docs/specs/P24-programar-por-filas.md §17.1)
const t = (k) => k;
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const set = (weight, reps, row = 0) => ({ weight: String(weight), reps: String(reps), row, done: true });
const sets = (w, reps, row = 0) => reps.map((r) => set(w, r, row));
const ex = (rows) => ({
  exerciseId: 'sq', mode: 'prog', rpe: 'off', rows,
  progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 } },
});
const range = ex([{ sets: 3, target: [8, 12] }]);
const rx812 = { rows: [{ sets: 3, target: [8, 12] }] };
const rx5 = { rows: [{ sets: 3, target: 5 }] };

describe('P24-10 — solo cuentan los entrenos con el objetivo de hoy', () => {
  it('3×5 con 100 cumplido; hoy 3×8–12: peso de partida, del 1RM a RPE 8 (P25-03)', () => {
    const c = getProgression(range, BB, sets(100, [5, 5, 5]), t, { lastRx: rx5 });
    expect(c).toMatchObject({ type: 'hold', reason: 'start', why: 'progression.next.start', suggestedWeight: 87.5 });
    expect(c.rows).toEqual([{ kg: 87.5, start: true }]);
  });

  it('un preparado suelto 3×5 con 110 se salta: decide con el de 90 kg', () => {
    const c = getProgression(range, BB, sets(110, [5, 5, 5]), t, {
      lastRx: rx5, earlier: [sets(90, [10, 9, 8])], earlierRx: [rx812],
    });
    expect(c).toMatchObject({ type: 'hold', suggestedWeight: 90 });
    expect(c.reason).not.toBe('changed');
  });

  it('mismo objetivo con otro peso preparado (95) y cumplido: sube desde 95', () => {
    const c = getProgression(range, BB, sets(95, [12, 12, 12]), t, {
      lastRx: rx812, earlier: [sets(90, [10, 9, 8])], earlierRx: [rx812],
    });
    expect(c).toMatchObject({ type: 'up', suggestedWeight: 97.5 });
  });

  it('sin lastRx no cambia nada: juzga con lo de hoy', () => {
    const c = getProgression(ex([{ sets: 3, target: 5 }]), BB, sets(100, [5, 5, 5]), t);
    expect(c).toMatchObject({ type: 'up', suggestedWeight: 102.5 });
  });

  it('varias filas: 2×8 + 2×5 → hoy 2×6 + 2×5: la que cambia parte del 1RM, la otra sigue con su peso', () => {
    const today = ex([{ sets: 2, target: 6 }, { sets: 2, target: 5 }]);
    const lastRx = { rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }] };
    const c = getProgression(today, BB, [...sets(60, [8, 8], 0), ...sets(80, [5, 5], 1)], t, { lastRx });
    expect(c).toMatchObject({ type: 'hold', reason: 'start' });
    expect(c.rows).toEqual([{ kg: 72.5, start: true }, { kg: 80 }]);
  });

  it('cambiar solo el número de series no es cambiar de objetivo', () => {
    const c = getProgression(ex([{ sets: 4, target: 5 }]), BB, sets(100, [5, 5, 5]), t, { lastRx: rx5 });
    expect(c).toMatchObject({ type: 'up', suggestedWeight: 102.5 });
  });

  it('en asistidas, el chip de mantener lleva assist', () => {
    const asst = { ...ex([{ sets: 3, target: [8, 12] }]), progression: { up: 'weight', direction: 'decrease', increment: { type: 'fixed', value: 2.5 } } };
    const c = getProgression(asst, BB, sets(20, [5, 5, 5]), t, { lastRx: rx5 });
    expect(c).toMatchObject({ type: 'hold', reason: 'changed', suggestedWeight: 20, assist: true });
  });
});
