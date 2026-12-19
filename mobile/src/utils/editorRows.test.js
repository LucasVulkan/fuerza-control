import { describe, it, expect } from 'vitest';
import { switchMode, withRange, cleanRows, rowsLine, nextCheck, pctForReps, isRange, totalSets } from './editorRows';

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
  it('guarda % solo en modo %, y RPE solo si se pide', () => {
    const r = [{ sets: 3, target: 5, pct: 80, rpe: 8 }];
    expect(cleanRows(r, { mode: 'prog', rpe: 'log' })).toEqual([{ sets: 3, target: 5 }]);
    expect(cleanRows(r, { mode: 'pct', rpe: 'target' })).toEqual(r);
    expect(cleanRows(r, { mode: 'rpe', rpe: 'target' })).toEqual([{ sets: 3, target: 5, rpe: 8 }]);
  });
  it('la línea de volumen', () => {
    expect(rowsLine([{ sets: 3, target: 5 }], { mode: 'prog' })).toBe('3 × 5');
    expect(rowsLine(rows, { mode: 'prog' })).toBe('2 × 8 / 2 × 5 / 1 × 3');
    expect(rowsLine([{ sets: 3, target: 5, pct: 80, rpe: 8 }], { mode: 'pct', rpeOn: true })).toBe('3 × 5 · 80 % @8');
    expect(rowsLine([{ sets: 3, target: [20, 40] }], { mode: 'prog', timed: true })).toBe('3 × 20–40 s');
  });
});

describe('nextCheck (§11.1.5)', () => {
  const e1rm = 123;
  it('sin RPE objetivo, lo que sale cuadra: sin botón', () => {
    const c = nextCheck({ e1rm, kg: 100, reps: 5 });
    expect(c.bad).toBe(false);
    expect(c.fix).toBeNull();
    expect(c.pct).toBe(81);
  });
  it('no salen: «RPE +10», reps de menos y botón para bajar', () => {
    const c = nextCheck({ e1rm, kg: 110, reps: 8 });
    expect(c.bad).toBe(true);
    expect(c.short).toBeGreaterThan(0);
    expect(c.fix).toBeLessThan(110);
    expect(c.up).toBe(false);
  });
  it('con RPE objetivo que no cuadra: sube o baja al peso de ese RPE', () => {
    const lo = nextCheck({ e1rm, kg: 80, reps: 5, want: 9 });
    expect(lo.miss).toBe(true);
    expect(lo.up).toBe(true);
    expect(lo.fix).toBeGreaterThan(80);
    const ok = nextCheck({ e1rm, kg: 100, reps: 5, want: 8 });
    expect(ok.ok || ok.fix == null || ok.fix !== 100).toBe(true);
  });
  it('cambiar reps no cambia el peso: bajar reps baja el RPE estimado', () => {
    expect(nextCheck({ e1rm, kg: 100, reps: 3 }).est).toBeLessThan(nextCheck({ e1rm, kg: 100, reps: 5 }).est);
  });
  it('más de 12 reps, sin cálculo; sin 1RM, nada', () => {
    expect(nextCheck({ e1rm, kg: 60, reps: 15 }).na).toBe(true);
    expect(nextCheck({ e1rm: null, kg: 60, reps: 5 })).toBeNull();
  });
});

describe('nextCheck con atLeast y pctForReps (P24-15 §18.4)', () => {
  const e1rm = 123;
  it('atLeast y no salen: unknown, sin bad ni fix', () => {
    const c = nextCheck({ e1rm, kg: 110, reps: 8, atLeast: true });
    expect(c.unknown).toBe(true);
    expect(c.bad).toBeUndefined();
    expect(c.fix).toBeUndefined();
  });
  it('atLeast y salen: atLeast, sin miss ni fix aunque haya RPE objetivo', () => {
    const c = nextCheck({ e1rm, kg: 80, reps: 5, want: 9, atLeast: true });
    expect(c.atLeast).toBe(true);
    expect(c.bad).toBe(false);
    expect(c.miss).toBe(false);
    expect(c.fix).toBeNull();
  });
  it('sin atLeast, como siempre', () => {
    expect(nextCheck({ e1rm, kg: 110, reps: 8 }).bad).toBe(true);
    expect(nextCheck({ e1rm, kg: 80, reps: 5, want: 9 }).miss).toBe(true);
  });
  it('pctForReps: ya salen → el mismo %; si no, baja hasta que salen; mínimo 30', () => {
    expect(pctForReps({ e1rm: 100, reps: 5, from: 80 })).toBe(80);
    const p = pctForReps({ e1rm: 100, reps: 10, from: 90 });
    expect(p).toBeLessThan(90);
    expect(nextCheck({ e1rm: 100, kg: Math.round(100 * p / 100 / 2.5) * 2.5, reps: 10 }).bad).toBe(false);
    expect(pctForReps({ e1rm: 100, reps: 80, from: 80 })).toBe(30);
  });
});
