import { describe, it, expect, afterEach } from 'vitest';
import { setGridUnit, stepKg, roundToStep, addStep, snapKg, KG_TO_LB } from './weightGrid';
import { getProgression, stepDown, progressionRule } from './progression';
import { startKg, kgForRpe } from './oneRm';
import { stepOutcome, derivedKgs } from './editorRows';

// Las cuentas de `useWeightUnit` en libras (un hook no se puede llamar aquí).
const toLb = (kg) => Math.round(kg * KG_TO_LB * 2) / 2;
const toKg = (lb) => Math.round((lb / KG_TO_LB) * 100) / 100;
const t = (k, o) => (o ? `${k}${JSON.stringify(o)}` : k);
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const ex = (x = {}) => ({ exerciseId: 'sq', mode: 'prog', rpe: 'log', rows: [{ sets: 3, target: 5 }], progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 }, evaluation: { mode: 'all_complete' } }, ...x });
const sets = (kg, reps, rpe) => reps.map((r) => ({ weight: String(kg), reps: String(r), rpe, row: 0, done: true }));

afterEach(() => setGridUnit('kg'));

describe('en libras todo sale cargable (2,5 kg ↔ 5 lb)', () => {
  it('escalón, subida, bajada, %, RPE, partida y «sobre la anterior», de 45 a 600 lb', () => {
    setGridUnit('lb');
    const bad = [];
    for (let lb = 45; lb <= 600; lb += 5) {
      const kg = toKg(lb);
      const at = (what, v, want) => { const x = toLb(v); if (x % 5 !== 0 || (want != null && x !== want)) bad.push(`${what} ${lb} → ${x}`); };
      const next = (cfg, reps, rpe) => getProgression(ex(cfg), BB, sets(kg, reps, rpe), t, { lastRx: { rows: [{ sets: 3, target: 5 }] } }).suggestedWeight;
      at('escrito', kg, lb);
      at('sube', next({}, [5, 5, 5]), lb + 5);
      at('mantiene', next({}, [5, 5, 4]), lb);
      at('baja', stepDown(kg, 2.5));
      at('fallo grande', next({}, [3, 2, 2]));
      at('partida', next({ rows: [{ sets: 3, target: 8 }] }, [5, 5, 5], '8'));
      at('%', next({ mode: 'pct', rows: [{ sets: 3, target: 5, pct: 77.5 }] }, [5, 5, 5], '8'));
      at('RPE', next({ mode: 'rpe', rpe: 'target', rows: [{ sets: 3, target: 5, rpe: 9 }] }, [5, 5, 5], '8'));
      at('−10 %', derivedKgs([{ sets: 1, target: 5 }, { sets: 1, target: 5, type: 'prev', from: -10 }], [kg, null], { step: 2.5, mode: 'prog' })[1]);
    }
    expect(bad).toEqual([]);
  });

  it('un entreno guardado a cuartos de kg (como antes) cuenta como lo que se escribió', () => {
    setGridUnit('lb');
    expect(toLb(getProgression(ex(), BB, sets(102, [5, 5, 5]), t).suggestedWeight)).toBe(230);   // 225 lb
    // 2 veces seguidas: 230 lb viejo (104,25) no es «menos» que los 230 que se pedían.
    const twice = ex({ progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 }, evaluation: { mode: 'all_complete', times: 2 } } });
    const c = getProgression(twice, BB, sets(104.25, [5, 5, 5]), t, { earlier: [sets(102, [5, 5, 5]), sets(102, [5, 5, 5])] });
    expect(c.reason).toBe('streak');
  });

  it('el aviso del escalón y la regla hablan en libras', () => {
    setGridUnit('lb');
    const ref = toKg(90) * (1 + 7 / 30);
    const kg = startKg(ref, 5, 9, 2.5);
    expect(toLb(stepOutcome({ want: 9, reps: 5, kg, ref, step: 2.5 }).other ?? toKg(95)) % 5).toBe(0);
    expect(toLb(stepKg(2.5))).toBe(5);
    expect(progressionRule(ex(), BB, t, 'lb', { short: true })).toContain('"inc":"5 lb"');
  });

  it('en kg no cambia nada', () => {
    expect([stepKg(2.5), snapKg(102.13), roundToStep(101, 2.5), addStep(41, 2.5), kgForRpe(123.3, 5, 8, 2.5)]).toEqual([2.5, 102.13, 100, 43.5, 100]);
  });
});
