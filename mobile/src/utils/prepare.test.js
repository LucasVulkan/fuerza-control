import { describe, it, expect } from 'vitest';
import { doneText, patchRows, linkField, summaryRows, hasSendable } from './prepare';
import { splitRows } from './editorRows';

const base = [{ sets: 3, target: 5 }];
const fmt = (kg) => `${kg} kg`;

describe('patchRows', () => {
  it('filas enteras y base limpia (sin kg)', () => {
    expect(patchRows([{ sets: 3, target: 3 }], base)).toEqual({ rows: [{ sets: 3, target: 3 }], base });
    expect(patchRows([{ sets: 3, target: 8, kg: 100, rpe: 9 }], base))
      .toEqual({ rows: [{ sets: 3, target: 8, rpe: 9, kg: 100 }], base });
  });
  it('filas iguales a base y sin kg: nada que guardar', () => {
    expect(patchRows([{ sets: 3, target: 5 }], base)).toEqual({ rows: null, base: null });
    expect(patchRows([{ sets: 3, target: 5, kg: null }], base)).toEqual({ rows: null, base: null });
  });
  it('con otro número de filas van enteras', () => {
    const out = patchRows([{ sets: 3, target: 5 }, { sets: 2, target: 3, kg: 90 }], base);
    expect(out.base).toEqual(base);
    expect(out.rows[1]).toEqual({ sets: 2, target: 3, kg: 90 });
  });
  it('el programa con dos filas seguidas iguales: sin cambios, nada; con ellos, `base` tal cual (P26-01)', () => {
    const two = [{ sets: 1, target: 5 }, { sets: 2, target: 5 }];
    expect(patchRows(splitRows(two), two)).toEqual({ rows: null, base: null });
    expect(patchRows(splitRows(two).map((r) => ({ ...r, kg: 90 })), two)).toEqual({ rows: [{ sets: 3, target: 5, kg: 90 }], base: two });
  });
});

describe('linkField (P25 §12.4)', () => {
  const pctBase = { sets: 3, target: 5, pct: 80 };
  it('mover el % o el RPE suelta el peso', () => {
    expect(linkField({ ...pctBase, kg: 110 }, pctBase, 'pct', 85)).toEqual({ sets: 3, target: 5, pct: 85 });
    expect(linkField({ sets: 3, target: 5, rpe: 8, kg: 90 }, { sets: 3, target: 5, rpe: 8 }, 'rpe', 9)).toEqual({ sets: 3, target: 5, rpe: 9 });
  });
  it('mover el peso lo deja puesto y el % vuelve al del programa', () => {
    expect(linkField({ sets: 3, target: 5, pct: 85 }, pctBase, 'kg', 115, 112.5)).toEqual({ ...pctBase, kg: 115 });
  });
  it('un peso igual a lo calculado no se guarda', () => {
    expect(linkField({ sets: 3, target: 5, kg: 100 }, base[0], 'kg', 102.5, 102.5)).toEqual({ sets: 3, target: 5 });
  });
  it('series y reps no mueven un peso puesto a mano', () => {
    expect(linkField({ sets: 3, target: 5, kg: 100 }, base[0], 'target', 8)).toEqual({ sets: 3, target: 8, kg: 100 });
  });
});

describe('summaryRows', () => {
  const o = { kgs: [100], timed: false, mode: 'prog', fmt };
  const chg = (r) => r.parts.map((p) => p.changed);
  it('Progresión: «3 × 5 · 100 kg», sin nada cambiado', () => {
    expect(summaryRows(base, base, o)[0]).toMatchObject({ text: '3 × 5 · 100 kg', changed: false });
  });
  it('marca cada pieza cambiada', () => {
    expect(chg(summaryRows([{ sets: 4, target: 5 }], base, o)[0])).toEqual([true, false, false]);
    expect(chg(summaryRows([{ sets: 3, target: 8 }], base, o)[0])).toEqual([false, true, false]);
    expect(chg(summaryRows([{ sets: 3, target: 5, kg: 100 }], base, o)[0])).toEqual([false, false, true]);
  });
  it('% y RPE detrás; con el peso a mano, el que sale de él', () => {
    const p = [{ sets: 3, target: 5, pct: 80 }];
    expect(summaryRows(p, p, { ...o, mode: 'pct' })[0].text).toBe('3 × 5 · 100 kg · 80 %');
    expect(summaryRows([{ ...p[0], kg: 105 }], p, { ...o, mode: 'pct', kgs: [105], goals: ['≈ 84 %'] })[0].text).toBe('3 × 5 · 105 kg · ≈ 84 %');
    const q = [{ sets: 1, target: 5, rpe: 8, type: 'amrap' }];
    expect(summaryRows(q, q, { ...o, mode: 'rpe' })[0].text).toBe('1 × 5+ · 100 kg · RPE 8');
  });
  it('sin peso, «— kg»; sin carga ni eso; en tiempo, segundos', () => {
    expect(summaryRows(base, base, { ...o, kgs: [null] })[0].text).toBe('3 × 5 · — kg');
    expect(summaryRows([{ sets: 3, target: 40 }], [{ sets: 3, target: 40 }], { ...o, timed: true, weighted: false })[0].text).toBe('3 × 40 s');
  });
});

describe('hasSendable', () => {
  const tpl = { exercises: [{ exerciseId: 'sq', mode: 'prog', rpe: 'off', rows: [{ sets: 3, target: 5 }] }] };
  const ov = (entry) => ({ exercises: { sq: entry } });

  it('un peso preparado que encaja se envía', () => {
    expect(hasSendable(ov({ rows: [{ sets: 3, target: 5, kg: 100 }], base: [{ sets: 3, target: 5 }] }), tpl)).toBe(true);
  });
  it('un parche descartado por cambiar las filas del programa no', () => {
    // Se preparó con 2 filas sobre un programa de 2; el programa ahora tiene 1.
    const dropped = { rows: [{ sets: 3, target: 5, kg: 100 }, { sets: 3, target: 5, kg: 90 }], base: [{ sets: 3, target: 5 }, { sets: 3, target: 5 }] };
    expect(hasSendable(ov(dropped), tpl)).toBe(false);
  });
  it('la nota y el sustituto se envían aunque las filas se hayan descartado', () => {
    expect(hasSendable(ov({ rows: [{ sets: 3, target: 5, kg: 100 }, { sets: 3, target: 5, kg: 90 }], note: 'ojo' }), tpl)).toBe(true);
    expect(hasSendable(ov({ replaceWith: 'fs' }), tpl)).toBe(true);
  });
  it('nada preparado, nada que enviar', () => {
    expect(hasSendable(null, tpl)).toBe(false);
    expect(hasSendable(ov({}), tpl)).toBe(false);
  });
});

it('doneText: lo que hizo, en una línea', () => {
  const o = { fmt: (kg) => `${kg} kg`, num: String, rpe: (n) => `a RPE ${n}` };
  const set = (weight, reps, rpe) => ({ weight, reps, rpe, done: true });
  expect(doneText([set(100, 5, 7), set('100', '5', 8), set(100, 5)], o)).toBe('3 × 5 · 100 kg a RPE 8');
  expect(doneText([set(100, 5, 9), set(90, 8), { reps: '', weight: '' }], o)).toBe('1 × 5 · 100 kg + 1 × 8 · 90 kg');
  expect(doneText([{ time: 40, done: true }, { time: 40, done: true }], { ...o, timed: true })).toBe('2 × 40 s');
});
