import { describe, it, expect } from 'vitest';
import { PRESETS, applyStructure, copyProgram, structureKey, structureOf, structuresIn } from './structures';
import { resolveRx } from './rx';

const preset = (id) => PRESETS.find((p) => p.id === id);
const bench  = { exerciseId: 'b', mode: 'prog', rows: [{ sets: 3, target: 5 }], rpe: 'off', restSec: 120, oneRm: { kind: 'fixed', value: 100 }, trainerNote: 'x', isKey: true, warmup: { mode: 'auto', sets: 2, restSec: 60 }, progression: { up: 'weight', evaluation: { mode: 'part', maxRpe: 8 }, increment: { type: 'fixed', value: 5, pct: 2.5 } } };
const plank  = { exerciseId: 'p', measure: 'time', mode: 'prog', rows: [{ sets: 2, target: 40 }], rpe: 'off', restSec: 60 };
const free   = { exerciseId: 'f', measure: 'reps', weighted: false, mode: 'prog', rows: [{ sets: 2, target: 10 }], rpe: 'off', restSec: 60 };
const put    = (ex, s) => ({ ...ex, ...applyStructure(ex, undefined, s) });

describe('applyStructure', () => {
  it('en un ejercicio con peso pone series, forma de programar y descanso, y nada más', () => {
    const u = applyStructure(bench, undefined, preset('top'));
    expect(u).toMatchObject({ mode: 'rpe', rpe: 'target', restSec: 180, rows: [{ sets: 1, target: 3, rpe: 8 }, { sets: 3, target: 5, type: 'prev', from: -10 }] });
    for (const k of ['oneRm', 'trainerNote', 'isKey', 'warmup', 'progression', 'weightStep']) expect(u).not.toHaveProperty(k);
  });
  it('en uno de tiempo, solo las series y el descanso', () => {
    for (const p of PRESETS) {
      const ex = put(plank, p);
      expect(resolveRx(ex)).toMatchObject({ measure: 'time', mode: 'prog', restSec: p.restSec });
      expect(ex.rows).toEqual([{ sets: p.rows.reduce((n, r) => n + r.sets, 0), target: 40 }]);
    }
  });
  it('sin peso, series y reps sin tipos, en Progresión', () => {
    expect(put(free, preset('top'))).toMatchObject({ mode: 'prog', rows: [{ sets: 1, target: 3 }, { sets: 3, target: 5 }] });
    expect(put(free, preset('drop')).rows).toEqual([{ sets: 2, target: [10, 15] }, { sets: 1, target: 8 }]);
  });
  it('si progresa por reps: valor de inicio en Progresión, y sube peso en %', () => {
    const ex = { ...bench, progression: { up: 'reps' } };
    expect(put(ex, preset('hyper'))).toMatchObject({ rows: [{ sets: 3, target: 8 }], progression: { up: 'reps' } });
    expect(resolveRx(put(ex, preset('pyramid'))).progression.up).toBe('weight');
  });
  it('la propia no cambia nada, y otra vez encima tampoco', () => {
    for (const ex of [bench, plank, free, ...PRESETS.map((p) => put(bench, p))]) {
      expect(resolveRx(put(ex, structureOf(ex)))).toEqual(resolveRx(ex));
    }
  });
  it('copiada de otro lleva también su calentamiento', () => {
    expect(put({ ...bench, warmup: null }, structureOf(bench)).warmup).toEqual(bench.warmup);
  });
});

describe('copyProgram', () => {
  it('copia la forma y la regla, no las series', () => {
    const u = copyProgram({ ...bench, rows: [{ sets: 4, target: 12 }], progression: { up: 'none' } }, undefined, bench);
    expect(u).toMatchObject({ mode: 'prog', rows: [{ sets: 4, target: 12 }], progression: { up: 'weight', evaluation: { mode: 'part' }, increment: { value: 5 } } });
  });
  it('a %: un % con el que salgan sus reps; en tiempo no cabe', () => {
    const src = put(bench, preset('pyramid'));
    expect(copyProgram({ ...bench, rows: [{ sets: 3, target: 5 }] }, undefined, src).rows).toEqual([{ sets: 3, target: 5, pct: 75 }]);
    expect(copyProgram({ ...bench, rows: [{ sets: 3, target: 15 }] }, undefined, src).rows[0].pct).toBeLessThan(75);
    expect(copyProgram(plank, undefined, src)).toBeNull();
  });
});

it('structuresIn: sin repetir, sin la actual y la más usada antes', () => {
  const a = put(bench, preset('strength')), b = put(bench, preset('hyper'));
  const list = structuresIn([{ exercises: [bench, a] }, { exercises: [b, b] }], {}, structureKey(structureOf(bench)));
  expect(list.map((x) => [x.s.rows[0].sets, x.n])).toEqual([[3, 2], [5, 1]]);
});
