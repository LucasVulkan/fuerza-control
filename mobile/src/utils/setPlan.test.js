import { describe, it, expect } from 'vitest';
import { planSet, lastOfSet, todayKgs } from './setPlan';
import { resolveRx } from './rx';

const rxOf = (rows, extra = {}, patch) => resolveRx({ rows, ...extra }, null, patch ? { patch } : undefined);
const last = (row, weight, reps) => reps.map((r) => ({ row, weight, reps: String(r), done: true }));

// P24-09 §13.4: el gris es el objetivo de hoy de esa serie, no la última vez.
describe('planSet — el gris es el objetivo de hoy (P24 §13.4)', () => {
  it('fila fija: el peso de su fila y sus reps', () => {
    const rx = rxOf([{ sets: 3, target: 5 }]);
    const p = planSet({ rx, index: 1, kgs: [102.5], lastSets: last(0, '100', [5, 5, 5]) });
    expect(p.weight).toEqual({ value: '102.5', source: 'plan' });
    expect(p.reps).toEqual({ value: '5', source: 'plan' });
  });
  it('no mira el peso de la última vez si no hay peso de hoy', () => {
    const rx = rxOf([{ sets: 3, target: 5 }]);
    expect(planSet({ rx, index: 0, lastSets: last(0, '100', [5]) }).weight).toEqual({ value: '', source: 'none' });
  });
  it('rango: las reps de esa misma serie la última vez; sin ellas, el mínimo', () => {
    const rx = rxOf([{ sets: 3, target: [8, 12] }]);
    const lastSets = last(0, '60', [12, 11]);
    expect([0, 1, 2].map((index) => planSet({ rx, index, lastSets }).reps.value)).toEqual(['12', '11', '8']);
    expect(planSet({ rx, index: 0 }).reps.value).toBe('8');
  });
  it('rango con dos filas: cada serie mira su fila y su posición', () => {
    const rx = rxOf([{ sets: 1, target: [5, 8] }, { sets: 2, target: [8, 12] }]);
    const lastSets = [...last(0, '100', [7]), ...last(1, '80', [10, 9])];
    expect([0, 1, 2].map((index) => planSet({ rx, index, lastSets }).reps.value)).toEqual(['7', '10', '9']);
  });
  it('«las que salgan»: el mínimo, marcado con +', () => {
    const rx = rxOf([{ sets: 1, target: 5, type: 'amrap' }]);
    expect(planSet({ rx, index: 0 }).reps).toEqual({ value: '5', source: 'plan', plus: true });
  });
  it('fila derivada: su peso, de tipo derived', () => {
    const rx = rxOf([{ sets: 1, target: 5 }, { sets: 2, target: 8, type: 'prev', from: -10 }]);
    const p = planSet({ rx, index: 1, kgs: [100, 90] });
    expect(p.weight).toEqual({ value: '90', source: 'derived' });
  });
  it('tiempo: los segundos del objetivo, sin reps', () => {
    const rx = rxOf([{ sets: 3, target: 35 }], { measure: 'time', weighted: false });
    const p = planSet({ rx, index: 0 });
    expect(p.time).toEqual({ value: '35', source: 'plan' });
    expect(p.reps.value).toBe('');
  });
  it('el RPE objetivo de la fila', () => {
    const rx = rxOf([{ sets: 2, target: 5, rpe: 8 }], { mode: 'rpe' });
    expect(planSet({ rx, index: 1 }).rpe).toEqual({ value: '8', source: 'plan' });
    expect(planSet({ rx: rxOf([{ sets: 2, target: 5 }]), index: 1 }).rpe.source).toBe('none');
  });
  it('Reps por progresión: cada serie toma su meta', () => {
    const rx = rxOf([{ sets: 3, target: [8, 12] }]);
    expect([0, 1, 2].map((index) => planSet({ rx, index, perSet: [12, 11, 11] }).reps.value)).toEqual(['12', '11', '11']);
  });
  it('lo preparado por el entrenador gana y va en azul', () => {
    const patch = { rows: [{ sets: 3, target: 5, kg: 70 }], base: [{ sets: 3, target: 8 }] };
    const rx = rxOf([{ sets: 3, target: 8 }], {}, patch);
    const p = planSet({ rx, index: 0, kgs: [60], lastSets: last(0, '60', [12]) });
    expect(p.weight).toEqual({ value: '70', source: 'coach' });
    expect(p.reps).toEqual({ value: '5', source: 'coach' });
  });
  it('un kg preparado null o vacío no cuenta', () => {
    const patch = { rows: [{ sets: 3, target: 8, kg: null }], base: [{ sets: 3, target: 8 }] };
    const rx = rxOf([{ sets: 3, target: 8 }], {}, patch);
    expect(planSet({ rx, index: 0, kgs: [60] }).weight).toEqual({ value: '60', source: 'plan' });
  });
  it('ajustar entre series: las que quedan de su fila, en naranja', () => {
    const rx = rxOf([{ sets: 3, target: 5, rpe: 8 }]);
    const adj = { 0: { from: 0, kg: 97.5 } };
    const w = (index) => planSet({ rx, index, kgs: [100], adj }).weight;
    expect(w(0)).toEqual({ value: '100', source: 'plan' });
    expect(w(1)).toEqual({ value: '97.5', source: 'adj' });
    expect(w(2).value).toBe('97.5');
  });
  it('sin historial ni rx, vacío', () => {
    const p = planSet({ lastSets: undefined, index: 0 });
    for (const f of ['weight', 'reps', 'time', 'rpe']) expect(p[f], f).toEqual({ value: '', source: 'none' });
  });
});

describe('lastOfSet — la misma posición dentro de la misma fila', () => {
  const rows = [{ sets: 1 }, { sets: 3 }];
  const lastSets = [{ row: 0, reps: '5' }, { row: 1, reps: '10' }, { row: 1, reps: '9' }];
  it('con filas de distinto número de series', () => {
    expect([0, 1, 2, 3].map((index) => lastOfSet({ lastSets, rows, index })?.reps)).toEqual(['5', '10', '9', undefined]);
  });
  it('series sin fila cuentan como fila 0; sin filas, por posición', () => {
    expect(lastOfSet({ lastSets: [{ reps: '4' }], rows, index: 0 }).reps).toBe('4');
    expect(lastOfSet({ lastSets, rows: [], index: 1 }).reps).toBe('10');
  });
});

describe('todayKgs', () => {
  it('lo preparado, luego el motor, luego la última vez', () => {
    const rx = rxOf([{ sets: 1, target: 5 }, { sets: 1, target: 5 }, { sets: 1, target: 5 }]);
    const chip = { rows: [{ kg: 105 }, { kg: null }, { kg: null }] };
    expect(todayKgs({ rx, chip, lastSets: [{ row: 0, weight: '100' }, { row: 1, weight: '80' }] })).toEqual([105, 80, 80]);
  });
  it('en % 1RM no se cae a la última vez', () => {
    const rx = rxOf([{ sets: 1, target: 5, pct: 80 }], { mode: 'pct' });
    expect(todayKgs({ rx, chip: null, lastSets: [{ row: 0, weight: '100' }] })).toEqual([null]);
  });
  it('la derivada sale de lo levantado hoy', () => {
    const rx = rxOf([{ sets: 1, target: 5 }, { sets: 1, target: 5, type: 'prev', from: -10 }]);
    const sets = [{ weight: '105', done: true }, { weight: '' }];
    expect(todayKgs({ rx, chip: { rows: [{ kg: 100 }, { kg: null }] }, sets, lastSets: [] })).toEqual([100, 95]);
  });
});
