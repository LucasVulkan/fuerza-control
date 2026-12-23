import { describe, test, expect } from 'vitest';
import { epley1RM, bestSetE1RM, weightForReps, e1rmAtLeast } from './oneRm';

describe('epley1RM', () => {
  test('1 rep = the weight itself', () => {
    expect(epley1RM(100, 1)).toBe(100);
  });

  test('Epley formula: 100kg × 5 ≈ 116.7', () => {
    expect(epley1RM(100, 5)).toBeCloseTo(116.7, 1);
  });

  test('ignores sets above 12 reps (formula unreliable)', () => {
    expect(epley1RM(100, 15)).toBeNull();
  });

  test('null when weight or reps missing/invalid', () => {
    expect(epley1RM(0, 5)).toBeNull();
    expect(epley1RM(100, '')).toBeNull();
    expect(epley1RM(100, 0)).toBeNull();
  });

  describe('RIR adjustment from RPE', () => {
    test('RPE 8 on 5 reps → estimated as a 7-rep max (higher e1RM)', () => {
      // 100×5 @8 means 2 reps in reserve → 7 effective reps
      expect(epley1RM(100, 5, '8')).toBeCloseTo(123.3, 1);
    });

    test('RPE 10 = 0 RIR → same as raw reps', () => {
      expect(epley1RM(100, 5, '10')).toBeCloseTo(116.7, 1);
    });

    test('effective reps over 12 → capped at 12 (cota baja, T12 §4.1)', () => {
      // 10 reps @7 = 13 effective reps → se cuentan 12: 100 × 1,4
      expect(epley1RM(100, 10, '7')).toBeCloseTo(140, 6);
      // 100×11 @8 ya no desaparece; 100×10 sin RPE sigue en 133
      expect(epley1RM(100, 11, '8')).toBeCloseTo(140, 6);
      expect(epley1RM(100, 10)).toBeCloseTo(133.3, 1);
    });

    test('más de 12 reps apuntadas sigue dando null, con o sin RPE', () => {
      expect(epley1RM(100, 13, '8')).toBeNull();
      expect(epley1RM(100, 13)).toBeNull();
    });

    test('RPE below 5 counts as 5 (lower bound); above 10 is ignored', () => {
      expect(epley1RM(100, 5, '3')).toBeCloseTo(100 * (1 + 10 / 30), 1);
      expect(epley1RM(100, 5, '11')).toBeCloseTo(116.7, 1);
    });
  });
});

describe('bestSetE1RM', () => {
  test('returns the highest e1RM across sets, skipping invalid ones', () => {
    const sets = [
      { weight: '80',  reps: '8', done: true },   // ~101.3
      { weight: '90',  reps: '3', done: true },   // ~99
      { weight: '100', reps: '',  done: true },   // no reps → skipped
    ];
    expect(bestSetE1RM(sets)).toBeCloseTo(101.3, 1);
  });

  test('null on empty / undefined', () => {
    expect(bestSetE1RM([])).toBeNull();
    expect(bestSetE1RM(undefined)).toBeNull();
  });
});

describe('weightForReps (inversa de epley1RM)', () => {
  test('ida y vuelta: 80 × 5 @8 → e1RM → 5 @8 da 80', () => {
    const e = epley1RM(80, 5, 8);
    expect(weightForReps(e, 5, 8)).toBeCloseTo(80, 6);
  });
  test('una rep al fallo es el propio 1RM', () => {
    expect(weightForReps(100, 1, 10)).toBe(100);
  });
  test('reps equivalentes > 12 → null; 12 todavía vale', () => {
    expect(weightForReps(100, 10, 7)).toBeNull();
    expect(weightForReps(100, 10, 8)).toBeCloseTo(100 / 1.4, 6);
  });
  test('sin 1RM → null', () => {
    expect(weightForReps(0, 5, 8)).toBeNull();
    expect(weightForReps(null, 5, 8)).toBeNull();
  });
});

describe('e1rmAtLeast (cota baja para Por esfuerzo)', () => {
  test('en rango, igual que epley1RM', () => {
    expect(e1rmAtLeast('80', '5', '8')).toBeCloseTo(epley1RM(80, 5, 8), 6);
  });
  test('RPE por debajo de 5 cuenta como 5', () => {
    expect(e1rmAtLeast(70, 5, 3)).toBeCloseTo(e1rmAtLeast(70, 5, 5), 6);
  });
  test('más de 12 reps equivalentes cuentan como 12', () => {
    expect(e1rmAtLeast(50, 10, 5)).toBeCloseTo(50 * 1.4, 6);
  });
  test('sin peso, reps o RPE → null', () => {
    expect(e1rmAtLeast('', 5, 8)).toBeNull();
    expect(e1rmAtLeast(50, '', 8)).toBeNull();
    expect(e1rmAtLeast(50, 5, '')).toBeNull();
  });
});

describe('I01-01 — huecos de mutación', () => {
  // P10 §2.2: «las que den `null` no cuentan» (sin peso válido no hay e1RM)
  // mata oneRm.js:23 (`w <= 0` → false)
  test('epley1RM: peso negativo → null', () => {
    expect(epley1RM(-100, 5)).toBeNull();
  });

  // P10 §2.2: «las que den `null` no cuentan» (sin reps válidas no hay e1RM)
  // mata oneRm.js:23:29 (`!r` → false)
  test('epley1RM: reps vacías → null', () => {
    expect(epley1RM(100, '')).toBeNull();
  });

  // P10 §2.2: suma la recámara con RPE 5-10 (RPE 5 = 5 en recámara → 10RM)
  // mata oneRm.js:25:7 (`rpeNum >= 5` → `> 5`)
  test('epley1RM: RPE 5 en el límite suma 5 reps de recámara', () => {
    expect(epley1RM(100, 5, 5)).toBeCloseTo(133.33, 2);
  });

  // P10 §2.2: «fuera de ahí la serie cuenta como hecha al fallo» (RPE 11 no suma recámara)
  // mata oneRm.js:25:22 (`rpeNum <= 10` → true)
  test('epley1RM: RPE 11 fuera de rango cuenta como al fallo', () => {
    expect(epley1RM(100, 5, 11)).toBeCloseTo(116.67, 2);
  });

  // P10 §2.2: devuelve `null` por encima de `MAX_RELIABLE_REPS = 12`; 12 todavía vale
  // mata oneRm.js:28 (`r > 12` → `r >= 12`)
  test('epley1RM: 12 reps todavía valen', () => {
    expect(epley1RM(100, 12)).toBeCloseTo(140, 6);
  });

  // P10 §2.2 paso 1 (series con peso, reps y RPE) + cota baja «RPE < 5 cuenta como 5»
  // mata oneRm.js:45:9 (`w > 0` → `w >= 0`)
  test('e1rmAtLeast: peso 0 → null', () => {
    expect(e1rmAtLeast(0, 5, 8)).toBeNull();
  });

  // P10 §2.2: 1 rep con RPE 8 = 1 + 2 en recámara = 3RM → 100 × (1 + 3/30)
  // mata oneRm.js:45:21 (`r >= 1` → `r > 1`)
  test('e1rmAtLeast: 1 rep con RPE 8 es una 3RM', () => {
    expect(e1rmAtLeast(100, 1, 8)).toBeCloseTo(110, 6);
  });

  // P10 §2.2 paso 1: sin RPE la serie no cuenta (RPE 0 = no apuntado)
  // mata oneRm.js:45:34 (`p > 0` → `p >= 0`)
  test('e1rmAtLeast: RPE 0 → null', () => {
    expect(e1rmAtLeast(100, 5, 0)).toBeNull();
  });

  // P10 §2.2: «r === 1 → e1rm» (una rep al fallo es el propio peso)
  // mata oneRm.js:47 (`eq === 1` → false)
  test('e1rmAtLeast: 1 rep a RPE 10 es el propio peso', () => {
    expect(e1rmAtLeast(100, 1, 10)).toBe(100);
  });

  // T02 tabla `e1rm`: «mejor e1RM» (ni la primera ni la última serie: la mejor)
  // mata oneRm.js:68:24 (`best === null || v > best` → `&&` / `false`: gana la primera)
  //  y oneRm.js:68 (→ true: gana la última)
  test('bestSetE1RM: devuelve la mejor serie, esté donde esté', () => {
    const sets = [
      { weight: '80',  reps: '5', rpe: '8', done: true },
      { weight: '100', reps: '5', rpe: '8', done: true },
      { weight: '60',  reps: '5', rpe: '8', done: true },
    ];
    expect(bestSetE1RM(sets)).toBeCloseTo(123.33, 2);
  });
});

// ── P24-02: un solo 1RM ──────────────────────────────────────────────────────
import { exerciseState, repsInReserve, estRpe, kgForRpe, workingE1rm, workingRm } from './oneRm';
import { detectPRs } from './sessionRecap';
import { sessionLoads } from './trainingLoad';
import { EXERCISE_LIBRARY } from '../data/exerciseLibrary';
import { metricValue } from './improvement';

const DAY = 86400000;
const T0 = 1_700_000_000_000;
const ent = (id, ts, sets, exerciseId = 'bench') => ({
  id, timestamp: ts, sessionTemplateId: 't', exercises: [{ exerciseId, sets }],
});
const set = (weight, reps, rpe) => ({ weight: String(weight), reps: String(reps), rpe, done: true });

describe('exerciseState', () => {
  const log = [ent('a', T0, [set(100, 5)]), ent('b', T0 + 7 * DAY, [set(110, 5)])];

  test('sin datos', () => {
    expect(exerciseState([], 'bench')).toEqual({ e1rm: null, last: null, best: null });
    expect(exerciseState(log, 'squat').e1rm).toBeNull();
  });

  test('at por defecto = último entreno; best y last', () => {
    const s = exerciseState(log, 'bench');
    expect(s.e1rm).toBeCloseTo(110 * (1 + 5 / 30), 5);
    expect(s.best).toMatchObject({ weight: 110, reps: 5, timestamp: T0 + 7 * DAY });
    expect(s.last.timestamp).toBe(T0 + 7 * DAY);
    expect(s.last.sets).toHaveLength(1);
  });

  test('at distinto da 1RM distinto, sin reloj', () => {
    expect(exerciseState(log, 'bench', { at: T0 + DAY }).e1rm).toBeCloseTo(100 * (1 + 5 / 30), 5);
    // fuera de las 4 semanas
    expect(exerciseState(log, 'bench', { at: T0 + 7 * DAY + 5 * 7 * DAY }).e1rm).toBeNull();
  });

  test('RPE 8 sube el 1RM frente a sin RPE', () => {
    const sin = exerciseState([ent('a', T0, [set(100, 5)])], 'bench').e1rm;
    const con = exerciseState([ent('a', T0, [set(100, 5, '8')])], 'bench').e1rm;
    expect(con).toBeGreaterThan(sin);
  });

  test('más de 12 reps no cuenta', () => {
    expect(exerciseState([ent('a', T0, [set(50, 15)])], 'bench').e1rm).toBeNull();
  });

  test('variante: filtra solo si se pide', () => {
    const l = [{ id: 'a', timestamp: T0, exercises: [{ exerciseId: 'bench', variant: { grip: 'wide' }, sets: [set(100, 5)] }] }];
    expect(exerciseState(l, 'bench').e1rm).not.toBeNull();
    expect(exerciseState(l, 'bench', { variant: { grip: 'narrow' } }).e1rm).toBeNull();
  });
});

describe('mismo 1RM desde todos los sitios', () => {
  const log = [
    ent('a', T0, [set(100, 5, '8')]),
    ent('b', T0 + 7 * DAY, [set(105, 5, '8')]),
  ];
  const ref = exerciseState([log[0]], 'bench').e1rm;

  test('improvement (métrica e1rm de una sesión)', () => {
    expect(metricValue(log[0].exercises[0].sets, 'e1rm', {})).toBeCloseTo(Math.round(ref * 10) / 10, 5);
  });

  test('sessionRecap (PR de e1RM): el récord es lo levantado, sin RPE (T12 §4.3)', () => {
    const prs = detectPRs(log[1], log);
    expect(prs[0]).toMatchObject({ kind: 'e1rm' });
    expect(prs[0].prev).toBeCloseTo(exerciseState([log[0]], 'bench').best.e1rm, 5);
    expect(prs[0].value).toBeCloseTo(105 * (1 + 5 / 30), 5);
  });

  test('trainingLoad: la carga de b se mide contra el 1RM de a', () => {
    const l = [ent('a', T0, [set(100, 5, '8')], 'squat_barbell'), ent('b', T0 + 7 * DAY, [set(105, 5, '8')], 'squat_barbell')];
    const loads = sessionLoads(l, EXERCISE_LIBRARY);
    expect(loads[1].external).toBeCloseTo(5 * (105 / ref), 6);
  });
});

describe('repsInReserve / estRpe / kgForRpe', () => {
  test('RIR con 1RM 100: 80 kg × 5', () => {
    // floor(30 · 0,25 + 0,25) − 5 = 7 − 5 = 2
    expect(repsInReserve(100, 80, 5)).toBe(2);
    expect(estRpe(100, 80, 5)).toBe(8);
  });
  test('estRpe tope 10', () => {
    expect(estRpe(100, 100, 5)).toBe(10);
  });
  test('kgForRpe redondea al escalón más cercano', () => {
    // weightForReps(100, 5, 8) = 100 / (1 + 7/30) ≈ 81,08
    expect(kgForRpe(100, 5, 8, 1.25)).toBe(81.25);
    expect(kgForRpe(100, 5, 8, 2.5)).toBe(80);
    expect(kgForRpe(100, 5, 7, 2.5)).toBe(80);   // 100/(1+8/30) = 78,95
    expect(kgForRpe(100, 5, 7, 1.25)).toBe(78.75);
  });
  test('kgForRpe null si no hay peso', () => {
    expect(kgForRpe(100, 12, 5, 2.5)).toBeNull();
  });
});

describe('workingE1rm — el 1RM con el que se calcula un peso', () => {
  const DAY = 864e5;
  const log = (daysAgo, now) => [{ timestamp: now - daysAgo * DAY, exercises: [{ exerciseId: 'sq', sets: [{ weight: '100', reps: '5', done: true }] }] }];
  const now = 1_800_000_000_000;
  test('dentro de las 4 semanas: el de exerciseState', () => {
    expect(workingE1rm(log(3, now), 'sq', now)).toBeCloseTo(116.67, 1);
  });
  test('vuelve tras 5 semanas: el de su último entreno, no null', () => {
    expect(exerciseState(log(35, now), 'sq', { at: now }).e1rm).toBeNull();
    expect(workingE1rm(log(35, now), 'sq', now)).toBeCloseTo(116.67, 1);
  });
  test('sin historial: null', () => {
    expect(workingE1rm([], 'sq', now)).toBeNull();
  });
});

describe('exact y workingRm (P24-15 §18.4)', () => {
  const now = 1_800_000_000_000;
  const log = (rpe, daysAgo = 3) => [{ timestamp: now - daysAgo * 864e5, exercises: [{ exerciseId: 'sq', sets: [{ weight: '100', reps: '5', rpe, done: true }] }] }];
  test('exact: la serie que da el 1RM tenía RPE apuntado', () => {
    expect(exerciseState(log(8), 'sq', { at: now }).exact).toBe(true);
    expect(exerciseState(log(undefined), 'sq', { at: now }).exact).toBe(false);
  });
  test('workingRm: e1rm y exact, con la misma marcha atrás que workingE1rm', () => {
    expect(workingRm(log(8), 'sq', now).exact).toBe(true);
    const back = workingRm(log(undefined, 35), 'sq', now);
    expect(back.e1rm).toBeCloseTo(116.67, 1);
    expect(back.exact).toBe(false);
    expect(workingRm([], 'sq', now)).toEqual({ e1rm: null, exact: false, from: null });
    expect(workingRm(log(8), 'sq', now).from).toEqual({ weight: 100, reps: 5, rpe: 8, timestamp: now - 3 * 864e5 });
    expect(workingE1rm(log(8), 'sq', now)).toBe(workingRm(log(8), 'sq', now).e1rm);
  });
});
