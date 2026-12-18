import { describe, it, expect } from 'vitest';
import { patchRows, prepTag, summaryRows, hasSendable } from './prepare';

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
});

describe('prepTag', () => {
  it('Personalizado si hay algo preparado; la nota sola no cuenta', () => {
    expect(prepTag({ entry: { rows: [{ kg: 100 }] }, recKgs: [], lastKgs: [], hasHistory: true }).kind).toBe('custom');
    expect(prepTag({ entry: { note: 'x' }, recKgs: [102.5], lastKgs: [100], hasHistory: true })).toEqual({ kind: 'up', delta: 2.5 });
  });
  it('sube con el mayor delta; si no sube, Repite; sin historial, nada', () => {
    expect(prepTag({ recKgs: [100, 107.5], lastKgs: [100, 105], hasHistory: true })).toEqual({ kind: 'up', delta: 2.5 });
    expect(prepTag({ recKgs: [100], lastKgs: [100], hasHistory: true }).kind).toBe('repeat');
    expect(prepTag({ recKgs: [], lastKgs: [], hasHistory: false })).toBeNull();
  });
});

describe('summaryRows', () => {
  const o = { kgs: [100], timed: false, mode: 'prog', rpeOn: true, fmt };
  it('una fila: «3 × 5 · 100 kg · @9.5»; cambiada, marcada', () => {
    expect(summaryRows([{ sets: 3, target: 5, rpe: 9.5 }], [{ sets: 3, target: 5 }], o)).toEqual([{ text: '3 × 5 · 100 kg · @9.5', changed: true }]);
    expect(summaryRows(base, base, o)[0].changed).toBe(false);
  });
  it('varias filas: una pastilla por fila, sin RPE', () => {
    const rows = [{ sets: 2, target: 10 }, { sets: 2, target: 5, kg: 95 }];
    expect(summaryRows(rows, rows.map((r) => ({ sets: r.sets, target: r.target })), { ...o, kgs: [82.5, 95] }))
      .toEqual([{ text: '2×10 · 82.5 kg', changed: false }, { text: '2×5 · 95 kg', changed: true }]);
  });
  it('en % la cifra es el %; en tiempo, segundos', () => {
    expect(summaryRows([{ sets: 3, target: 5, pct: 80 }], [{ sets: 3, target: 5, pct: 80 }], { ...o, mode: 'pct', rpeOn: false })[0].text).toBe('3 × 5 · 80 %');
    expect(summaryRows([{ sets: 3, target: 40 }], [{ sets: 3, target: 40 }], { ...o, timed: true, kgs: [], rpeOn: false })[0].text).toBe('3 × 40 s');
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
