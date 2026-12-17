import { describe, it, expect } from 'vitest';
import { warmupSteps, computeWarmupWeights, resolveWorkWeight } from './warmup';

describe('warmupSteps', () => {
  it('auto ramp for 1 set', () => {
    expect(warmupSteps({ mode: 'auto', sets: 1 })).toEqual([{ pct: 60, reps: 5 }]);
  });

  it('auto ramp for 2 sets', () => {
    expect(warmupSteps({ mode: 'auto', sets: 2 })).toEqual([
      { pct: 45, reps: 8 },
      { pct: 70, reps: 4 },
    ]);
  });

  it('auto ramp for 3 sets', () => {
    expect(warmupSteps({ mode: 'auto', sets: 3 })).toEqual([
      { pct: 40, reps: 10 },
      { pct: 60, reps: 6 },
      { pct: 80, reps: 3 },
    ]);
  });

  it('auto ramp for 4 sets', () => {
    expect(warmupSteps({ mode: 'auto', sets: 4 })).toEqual([
      { pct: 40, reps: 10 },
      { pct: 55, reps: 8 },
      { pct: 70, reps: 5 },
      { pct: 85, reps: 2 },
    ]);
  });

  it('custom mode returns its own steps untransformed', () => {
    const steps = [{ pct: 33, reps: 7 }, { pct: 91, reps: 1 }];
    expect(warmupSteps({ mode: 'custom', steps })).toBe(steps);
  });

  it('null config → no steps', () => {
    expect(warmupSteps(null)).toEqual([]);
  });
});

describe('computeWarmupWeights', () => {
  it('rounds to the nearest 2.5 kg (spec example: 40% of 83 → 32.5)', () => {
    const out = computeWarmupWeights([{ pct: 40, reps: 10 }], 83);
    expect(out).toEqual([{ weightKg: 32.5, reps: 10 }]);
  });

  it('rounds down when closer to the lower multiple', () => {
    // 60% of 100 = 60 → already a multiple, stays 60
    expect(computeWarmupWeights([{ pct: 60, reps: 5 }], 100)).toEqual([{ weightKg: 60, reps: 5 }]);
  });

  it('rounds up when closer to the higher multiple', () => {
    // 85% of 120 = 102 → nearest 2.5 is 102.5
    expect(computeWarmupWeights([{ pct: 85, reps: 2 }], 120)).toEqual([{ weightKg: 102.5, reps: 2 }]);
  });

  it('null work weight → every weightKg is null, reps untouched', () => {
    const steps = [{ pct: 45, reps: 8 }, { pct: 70, reps: 4 }];
    expect(computeWarmupWeights(steps, null)).toEqual([
      { weightKg: null, reps: 8 },
      { weightKg: null, reps: 4 },
    ]);
  });
});

describe('resolveWorkWeight', () => {
  it('trainer override wins over everything', () => {
    const overrideEx = 90;   // el kg pedido de la 1.ª fila (P24-06)
    const lastExercise = { sets: [{ weight: '80', reps: '5', time: '', done: true }] };
    expect(resolveWorkWeight(overrideEx, lastExercise, 70)).toBe(90);
  });

  it('no override → falls back to the top set of the last session', () => {
    const lastExercise = {
      sets: [
        { weight: '70', reps: '8', time: '', done: true },
        { weight: '80', reps: '5', time: '', done: true },
        { weight: '75', reps: '5', time: '', done: true },
      ],
    };
    expect(resolveWorkWeight(null, lastExercise, 60)).toBe(80);
  });

  it('no override, no last exercise → falls back to the typed first work weight', () => {
    expect(resolveWorkWeight(null, null, 65)).toBe(65);
    expect(resolveWorkWeight(undefined, { sets: [] }, 65)).toBe(65);
  });

  it('nothing available → null', () => {
    expect(resolveWorkWeight(null, null, null)).toBeNull();
    expect(resolveWorkWeight(undefined, undefined, undefined)).toBeNull();
  });

  it('P56: el peso del plan va tras el del entrenador y antes de la última sesión', () => {
    const lastExercise = { sets: [{ weight: '60', reps: '12', done: true }] };
    expect(resolveWorkWeight(null, lastExercise, 50, { suggestedWeight: 62.5 })).toBe(62.5);
    expect(resolveWorkWeight(90, lastExercise, 50, { suggestedWeight: 62.5 })).toBe(90);
  });

  it('I01 §13.3: en asistidos la base es la ayuda que propone la progresión; sin número, la cascada', () => {
    const lastExercise = { sets: [{ weight: '20', reps: '8', done: true }] };
    expect(resolveWorkWeight(null, lastExercise, null, { assist: true, suggestedWeight: 17.5 })).toBe(17.5);
    expect(resolveWorkWeight(null, lastExercise, null, { suggestedWeight: null })).toBe(20);
    expect(resolveWorkWeight(null, null, 65, { suggestedWeight: 0 })).toBe(65);
  });
});

describe('I01 §13 — calentamiento', () => {
  const lastExercise = { sets: [{ weight: '60', reps: '8', done: true }] };

  it('I01 §13.1: sin calentamiento marcado, lo escrito en la 1.ª serie manda sobre plan y última vez', () => {
    expect(resolveWorkWeight(null, lastExercise, 70, { suggestedWeight: 62.5 }, { warmupStarted: false })).toBe(70);
  });

  it('I01 §13.1: con una serie del calentamiento marcada, vuelve la cascada', () => {
    expect(resolveWorkWeight(null, lastExercise, 70, { suggestedWeight: 62.5 }, { warmupStarted: true })).toBe(62.5);
  });

  it('I01 §13.1: sin nada escrito sigue la cascada, y el entrenador manda siempre', () => {
    expect(resolveWorkWeight(null, lastExercise, undefined, { suggestedWeight: 62.5 }, { warmupStarted: false })).toBe(62.5);
    expect(resolveWorkWeight(90, lastExercise, 70, null, { warmupStarted: false })).toBe(90);
  });

  it('I01 §13.2: en lb cada peso es múltiplo de 5 lb tras toDisplay (redondeo a 0,5 lb de useWeightUnit)', () => {
    const toDisplay = (kg) => Math.round(kg * 2.2046 * 2) / 2;
    const out = computeWarmupWeights(AUTO3, 83, { lb: true }); // 83 kg = 183 lb → 40/60/80 % = 73,2 · 109,8 · 146,4 lb
    expect(out.map((s) => toDisplay(s.weightKg))).toEqual([75, 110, 145]);
  });

  it('I01 §13.3: asistida 30 kg con rampa 40/60/80 → 48 · 42 · 36 sin redondear; con el paso de 2,5 kg, 47,5 · 42,5 · 35', () => {
    const out = computeWarmupWeights(AUTO3, 30, { assist: true });
    expect(out.map((s) => s.weightKg)).toEqual([47.5, 42.5, 35]);
  });
});

const AUTO3 = [{ pct: 40, reps: 10 }, { pct: 60, reps: 6 }, { pct: 80, reps: 3 }];

describe('I01-01 — huecos de mutación', () => {
  // T05 §2: «Peso del top set de la última sesión» (el mayor, esté donde esté, ignorando el 0)
  // mata warmup.js:62:9 y warmup.js:62:22 (un 0 no puede ser el top set)
  it('el top set de la última sesión ignora las series a 0', () => {
    const lastExercise = {
      sets: [
        { weight: '60', reps: '8', time: '', done: true },
        { weight: '0',  reps: '8', time: '', done: true },
      ],
    };
    expect(resolveWorkWeight(null, lastExercise, '50')).toBe(60);
  });
});
