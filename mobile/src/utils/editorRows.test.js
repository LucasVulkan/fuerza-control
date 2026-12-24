import { describe, it, expect } from 'vitest';
import { switchMode, withRange, cleanRows, rowsLine, nextCheck, rowOutcome, refBelow, effortText, pctForReps, isRange, totalSets, splitRows, packRows, derivedKgs, sameBlock, retype, rescope, stepOutcome } from './editorRows';

const rows = [{ sets: 2, target: 8 }, { sets: 2, target: 5 }, { sets: 1, target: 3 }];

describe('switchMode (§11.1.2)', () => {
  it('a %: cada fila recibe el % de su peso actual / 1RM, a 2,5 %', () => {
    const out = switchMode(rows, 'pct', { kgs: [85, 100, 110], e1rm: 125 });
    expect(out.map((r) => r.pct)).toEqual([67.5, 80, 87.5]);
  });
  it('a %: sin peso ni 1RM, 75; no pisa un % ya puesto; cota 40–100', () => {
    expect(switchMode([{ sets: 3, target: 5 }], 'pct').map((r) => r.pct)).toEqual([75]);
    expect(switchMode([{ sets: 3, target: 5, pct: 90 }], 'pct', { kgs: [10], e1rm: 100 })[0].pct).toBe(90);
    expect(switchMode([{ sets: 3, target: 5 }], 'pct', { kgs: [10], e1rm: 100 })[0].pct).toBe(40);
  });
  it('a RPE: reps fijas y RPE 8 en cada fila', () => {
    const out = switchMode([{ sets: 3, target: [8, 12] }, { sets: 1, target: [5, 8], rpe: 9 }], 'rpe');
    expect(out).toEqual([{ sets: 3, target: 8, rpe: 8 }, { sets: 1, target: 5, rpe: 9 }]);
  });
  it('a Progresión no toca las filas', () => {
    expect(switchMode(rows, 'prog')).toBe(rows);
  });
});

describe('filas', () => {
  it('Rango ↔ fijas en todas las filas', () => {
    const r = withRange(rows, true);
    expect(isRange(r)).toBe(true);
    expect(r[0].target).toEqual([8, 12]);
    expect(withRange(r, false).map((x) => x.target)).toEqual([8, 5, 3]);
    expect(totalSets(rows)).toBe(5);
  });
  it('guarda % solo en modo %, y RPE solo en modo RPE', () => {
    const r = [{ sets: 3, target: 5, pct: 80, rpe: 8 }];
    expect(cleanRows(r, { mode: 'prog' })).toEqual([{ sets: 3, target: 5 }]);
    expect(cleanRows(r, { mode: 'pct' })).toEqual([{ sets: 3, target: 5, pct: 80 }]);
    expect(cleanRows(r, { mode: 'rpe' })).toEqual([{ sets: 3, target: 5, rpe: 8 }]);
  });
  it('la línea de volumen', () => {
    expect(rowsLine([{ sets: 3, target: 5 }], { mode: 'prog' })).toBe('3 × 5');
    expect(rowsLine(rows, { mode: 'prog' })).toBe('2 × 8 / 2 × 5 / 1 × 3');
    expect(rowsLine([{ sets: 3, target: 5, pct: 80, rpe: 8 }], { mode: 'pct', rpeOn: true })).toBe('3 × 5 · 80 % @8');
    expect(rowsLine([{ sets: 3, target: [20, 40] }], { mode: 'prog', timed: true })).toBe('3 × 20\u00a0–\u00a040 s');
  });
});

describe('nextCheck', () => {
  const e1rm = 123;
  it('lo que sale: %, RPE y recámara', () => {
    expect(nextCheck({ e1rm, kg: 100, reps: 5 })).toEqual({ pct: 81, rir: 2, est: 8, bad: false });
    expect(nextCheck({ e1rm, kg: 110, reps: 8 }).bad).toBe(true);
    expect(nextCheck({ e1rm, kg: 100, reps: 3 }).est).toBeLessThan(nextCheck({ e1rm, kg: 100, reps: 5 }).est);
  });
  it('más de 12 reps, sin cálculo; sin 1RM, nada; con el 1RM como mínimo no se sabe si no llega', () => {
    expect(nextCheck({ e1rm, kg: 60, reps: 15 }).na).toBe(true);
    expect(nextCheck({ e1rm: null, kg: 60, reps: 5 })).toBeNull();
    expect(nextCheck({ e1rm, kg: 110, reps: 8, atLeast: true }).unknown).toBe(true);
  });
});

describe('rowOutcome (P25 §7.4, §10.3): lo mismo en la hoja, la tabla y Próxima sesión', () => {
  const o = (over) => rowOutcome({ mode: 'prog', row: { sets: 3, target: 5 }, kg: 100, ref: 123, ...over });
  it('%: sale del % y las reps, también sin peso ni 1RM, y avisa', () => {
    expect(o({ mode: 'pct', row: { target: 5, pct: 80 }, kg: null, ref: null })).toMatchObject({ rir: 2, est: 8, bad: false });
    expect(o({ mode: 'pct', row: { target: 8, pct: 87.5 } })).toMatchObject({ rir: -4, bad: true });
  });
  it('una rep al 100 % sale: no avisa', () => {
    expect(o({ mode: 'pct', row: { target: 1, pct: 100 } })).toMatchObject({ rir: 0, est: 10, bad: false });
    expect(o({ row: { target: 1 }, kg: 123, pinned: true }).bad).toBe(false);
    expect(o({ row: { target: 1 }, kg: 125, pinned: true }).bad).toBe(true);
  });
  it('RPE: el de la fila, aunque el redondeo del peso dé otro', () => {
    expect(o({ mode: 'rpe', row: { target: 5, rpe: 9 }, kg: 60 })).toMatchObject({ est: 9, rir: 1, bad: false });
  });
  it('peso de partida: su RPE', () => {
    expect(o({ row: { target: 15 }, startRpe: 8 })).toMatchObject({ est: 8, rir: 2 });
  });
  it('Progresión: lo estima el 1RM y nunca avisa', () => {
    expect(o({})).toMatchObject({ est: 8, rir: 2, bad: false });
    expect(o({ kg: 120 })).toMatchObject({ est: 10, rir: 0, bad: false });
    expect(o({ atLeast: true, kg: 90 }).le).toBe(true);
    expect(o({ atLeast: true, kg: 120 })).toBeNull();
    expect(o({ row: { target: 15 } })).toBeNull();
    expect(o({ ref: null })).toBeNull();
  });
  it('puesto a mano (Preparar): manda el 1RM y sí avisa, en cualquier modo', () => {
    expect(o({ mode: 'rpe', row: { target: 5, rpe: 8 }, kg: 120, pinned: true }).bad).toBe(true);
    expect(o({ mode: 'pct', row: { target: 5, pct: 80 }, kg: 60, pinned: true }).rir).toBeGreaterThan(5);
  });
  it('una fila que sale de la anterior no lleva el RPE de partida', () => {
    expect(o({ row: { target: 5, type: 'prev', from: -10 }, kg: 90, startRpe: 8 }).est).toBeLessThan(8);
  });
  it('los textos cortos', () => {
    expect(effortText(null)).toEqual({ rpe: '—', rir: '—' });
    expect(effortText({ rir: -3, est: 10, bad: true })).toEqual({ rpe: '10+', rir: '−3' });
    expect(effortText({ rir: 7, est: 3 })).toEqual({ rpe: '≤5', rir: '5+' });
    expect(effortText({ rir: 2, est: 8, le: true })).toEqual({ rpe: '≤8', rir: '2' });
  });
});

describe('pctForReps', () => {
  it('ya salen → el mismo %; si no, baja hasta que salen y el aviso se va; mínimo 30', () => {
    expect(pctForReps({ reps: 5, from: 80 })).toBe(80);
    const pct = pctForReps({ reps: 8, from: 87.5 });
    expect(pct).toBeLessThan(87.5);
    expect(rowOutcome({ mode: 'pct', row: { target: 8, pct } }).bad).toBe(false);
    expect(pctForReps({ reps: 80, from: 80 })).toBe(30);
  });
});

describe('una línea por serie (P26-01)', () => {
  const four = [{ sets: 4, target: 5 }];
  const edit = (r, i, over) => r.map((x, j) => (j === i ? { ...x, ...over } : x));
  it('separar y juntar devuelve lo mismo', () => {
    const r = [{ sets: 1, target: 3, rpe: 8 }, { sets: 3, target: 5, type: 'prev', from: -10 }, { sets: 2, target: 3, type: 'rp', rest: 15 }];
    expect(splitRows(r)).toHaveLength(6);
    expect(packRows(splitRows(r))).toEqual(r);
  });
  it('cambiar la 3ª de cuatro da tres filas; dejarla igual, una', () => {
    const cut = edit(splitRows(four), 2, { target: 3 });
    expect(packRows(cut)).toEqual([{ sets: 2, target: 5 }, { sets: 1, target: 3 }, { sets: 1, target: 5 }]);
    expect(packRows(edit(cut, 2, { target: 5 }))).toEqual(four);
  });
  it('tres «sobre la anterior» se juntan y pesan lo mismo; los drops bajan en cascada', () => {
    const prev = packRows([{ sets: 1, target: 5 }, ...splitRows([{ sets: 3, target: 5, type: 'prev', from: -10 }])]);
    expect(prev).toHaveLength(2);
    expect(derivedKgs(prev, [100, null])).toEqual([100, 90]);
    const drop = packRows([{ sets: 1, target: 5 }, ...splitRows([{ sets: 2, target: 8, type: 'drop', from: -20 }])]);
    expect(derivedKgs(drop, [100, null, null])).toEqual([100, 80, 65]);
  });
  it('con otro peso no se juntan', () => {
    expect(packRows([{ sets: 1, target: 5, kg: 100 }, { sets: 1, target: 5 }])).toHaveLength(2);
  });
  it('el tramo que comparte un valor', () => {
    const r = [{ target: 5, pct: 80 }, { target: 5, pct: 75 }, { target: 5, pct: 75 }, { target: [5, 8] }, { target: [5, 8] },
      { target: 5, type: 'prev', from: -10 }, { target: 3, type: 'prev', from: -10 }];
    expect(sameBlock(r, 0, 'target')).toEqual([0, 2]);
    expect(sameBlock(r, 0, 'pct')).toEqual([0, 0]);
    expect(sameBlock(r, 2, 'pct')).toEqual([1, 2]);
    expect(sameBlock(r, 4, 'target')).toEqual([3, 4]);
    expect(sameBlock(r, 5, 'target')).toEqual([5, 5]);   // el tipo cuenta
    expect(sameBlock(r, 6, 'from')).toEqual([5, 6]);
  });
  it('cambiar el tipo de una serie conserva sus reps y no toca las demás', () => {
    const r = splitRows([{ sets: 3, target: [5, 8] }]);
    const amrap = retype(r, 2, 'amrap', { mode: 'prog' });
    expect(amrap).toEqual([r[0], r[1], { sets: 1, type: 'amrap', target: 5 }]);
    expect(retype(amrap, 2, 'normal', { mode: 'prog' })[2]).toEqual({ sets: 1, target: [5, 9] });
    expect(retype([{ sets: 1, target: 5, pct: 80 }, { sets: 1, target: 5, pct: 80 }], 1, 'drop', { mode: 'pct' })[1]).toMatchObject({ pct: 65 });
  });
});

describe('bajar a mano un peso calculado para un RPE', () => {
  const row = { sets: 3, target: 7, rpe: 9 };
  const est = (kg) => rowOutcome({
    mode: 'rpe', row, kg, pinned: true, ref: refBelow({ ref: 60, kg, calc: 45, reps: 7, want: 9 }),
  }).est;
  it('45 kg sale a RPE 9: 42,5 no puede ser 5, y subir se cuenta con el 1RM', () => {
    expect(est(42.5)).toBe(7);
    expect(est(40)).toBe(4);   // se enseña «≤5»
    expect(est(47.5)).toBe(9);
    expect(est(50)).toBe(10);
  });
});

describe('rescope: cambiar «Aplicar a» a mitad de un cambio', () => {
  const was = [5, 5, 5, 8].map((target) => ({ sets: 1, target, rpe: 8 }));
  const reps = (rows) => rows.map((r) => r.target);
  it('a una sola: las demás del tramo vuelven a como estaban', () => {
    const now = was.map((r, i) => (i < 3 ? { ...r, target: 7 } : r));
    expect(reps(rescope(now, was, 1, [0, 2], false))).toEqual([5, 7, 5, 8]);
  });
  it('a todas: cogen solo lo cambiado en la tocada, y nada de fuera del tramo', () => {
    const now = was.map((r, i) => (i === 1 ? { ...r, target: 7 } : r));
    expect(rescope(now, was, 1, [0, 2], true)).toEqual([7, 7, 7, 8].map((target) => ({ sets: 1, target, rpe: 8 })));
  });
  it('un campo quitado (el peso a mano) también se copia', () => {
    const kg = was.map((r) => ({ ...r, kg: 100 }));
    const now = kg.map((r, i) => (i === 0 ? was[0] : r));
    expect(rescope(now, kg, 0, [0, 1], true).map((r) => r.kg ?? null)).toEqual([null, null, 100, 100]);
  });
});

describe('stepOutcome: el RPE que sale cuando el escalón no afina', () => {
  const ref = 40 * (1 + 7 / 30);   // 40 kg × 5 a RPE 8
  const o = (want, kg, step = 2.5) => stepOutcome({ want, reps: 5, kg, ref, step });
  it('pide 9 y sale el mismo peso que a 8: avisa, y dice el del otro lado', () => {
    expect(o(9, 40)).toEqual({ est: 8, off: true, other: 42.5, otherEst: 10 });
    expect(o(7, 40)).toMatchObject({ est: 8, off: true, other: 37.5, otherEst: 6 });
  });
  it('si llega, no avisa; con un escalón menor, tampoco', () => {
    expect(o(8, 40)).toMatchObject({ est: 8, off: false });
    expect(o(9, 41.25, 1.25)).toMatchObject({ est: 9, off: false });
  });
  it('un peso que no sale de redondear no dice nada', () => expect(o(9, 45)).toBeNull());
});
