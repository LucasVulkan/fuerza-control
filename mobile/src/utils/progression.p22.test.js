import { describe, it, expect } from 'vitest';
import { getProgression, progressionChip, resolveProgressionConfig, progressionRule } from './progression';

// P22-01 (docs/specs/P22-veces-seguidas.md §2-§3). `t` devuelve clave + opciones:
// aquí se comprueban type, reason, streak y suggestedWeight, no los textos.
const tk = (k, o) => `${k}${o ? JSON.stringify(o) : ''}`;
const BB = { equipment: ['barbell'], weightStep: 2.5 };
const ASSISTED = { progressionDirection: 'decrease', weightStep: 2.5 };

const ses = (weight, reps, rpe = '') => reps.map((r) => ({ weight: String(weight), reps: String(r), rpe, done: true }));
const cfg = (sets, minReps, maxReps, evaluation = {}) => ({
  sets, minReps, maxReps, progression: { type: 'double', evaluation: { mode: 'all_complete', ...evaluation } },
});
const run = (c, def, sets, earlier = []) => getProgression(c, def, sets, tk, { earlier });

describe('P22-01 — tabla de la spec (§2): 3×8-12, +2,5 kg, Todas, 2 veces', () => {
  const c = cfg(3, 8, 12, { times: 2 });
  const s1 = ses(30, [12, 12, 12]);
  const s2 = ses(30, [12, 12, 11]);
  const s3 = ses(30, [12, 12, 12]);
  const s4 = ses(30, [12, 12, 12]);
  const s5 = ses(30, [12, 12, 12]);

  it('sesión 1: 1 de 2, 30 kg «otra vez»', () => {
    const chip = run(c, BB, s1);
    expect(chip).toMatchObject({ type: 'hold', reason: 'streak', streak: { count: 1, of: 2 }, suggestedWeight: 30 });
    expect(chip.why).toContain('progression.next.toUpRepeat');
  });
  it('sesión 2: 12/12/11 → cuenta a cero, 30 kg', () => {
    const chip = run(c, BB, s2, [s1]);
    expect(chip).toMatchObject({ type: 'hold', suggestedWeight: 30 });
    expect(chip.reason).not.toBe('streak');
  });
  it('sesión 3: la cuenta vuelve a empezar, 1 de 2', () => {
    expect(run(c, BB, s3, [s2, s1])).toMatchObject({ reason: 'streak', streak: { count: 1, of: 2 }, suggestedWeight: 30 });
  });
  it('sesión 4: 2 de 2 → sube a 32,5 kg', () => {
    expect(run(c, BB, s4, [s3, s2])).toMatchObject({ type: 'up', suggestedWeight: 32.5 });
  });
  it('sesión 5: 30 kg cuando tocaban 32,5 → fallo por peso, recomienda 32,5', () => {
    expect(run(c, BB, s5, [s4, s3])).toMatchObject({ type: 'hold', reason: 'lowerWeight', suggestedWeight: 32.5 });
  });
});

describe('P22-01 — reglas sueltas', () => {
  it('3 veces: hacen falta tres seguidas', () => {
    const c = cfg(3, 8, 12, { times: 3 });
    const s = ses(30, [12, 12, 12]);
    expect(run(c, BB, s)).toMatchObject({ reason: 'streak', streak: { count: 1, of: 3 } });
    expect(run(c, BB, s, [s])).toMatchObject({ reason: 'streak', streak: { count: 2, of: 3 } });
    expect(run(c, BB, s, [s, s])).toMatchObject({ type: 'up', suggestedWeight: 32.5 });
  });

  it('La mayoría (2 de 3, sin bajar del mínimo) cuenta como éxito', () => {
    const c = cfg(3, 12, 15, { mode: 'part', need: 2, times: 2 });
    const s = ses(60, [15, 15, 13]);
    expect(run(c, BB, s)).toMatchObject({ reason: 'streak', streak: { count: 1, of: 2 } });
    expect(run(c, BB, s, [s])).toMatchObject({ type: 'up', suggestedWeight: 62.5 });
  });

  it('el freno de RPE rompe la cuenta: una sesión que llega arriba pero pasa del RPE no cuenta', () => {
    const c = cfg(3, 10, 12, { mode: 'rpe', maxRpe: 8, times: 2 });
    const ok = ses(60, [12, 12, 12], '8');
    const hard = ses(60, [12, 12, 12], '9.5');
    expect(run(c, BB, hard, [ok])).toMatchObject({ type: 'hold', reason: 'rpe' });
    expect(run(c, BB, ok, [hard, ok])).toMatchObject({ reason: 'streak', streak: { count: 1, of: 2 } });
    expect(run(c, BB, ok, [ok])).toMatchObject({ type: 'up', suggestedWeight: 62.5 });
  });

  it('subir de peso a mitad de racha la reinicia: solo cuentan las sesiones con el mismo peso', () => {
    const c = cfg(3, 8, 12, { times: 2 });
    expect(run(c, BB, ses(32.5, [12, 12, 12]), [ses(30, [12, 12, 12])]))
      .toMatchObject({ reason: 'streak', streak: { count: 1, of: 2 } });
  });

  it('un segundo fallo seguido (por peso) baja −10 % desde el recomendado, al escalón', () => {
    const c = cfg(3, 8, 12, { times: 2 });
    const full = ses(30, [12, 12, 12]);
    const light = ses(25, [12, 12, 12]);
    // Tras dos sesiones a 30 se recomienda 32,5; 25 es fallo, y otro 25 es el segundo seguido.
    expect(run(c, BB, light, [full, full])).toMatchObject({ type: 'hold', reason: 'lowerWeight', suggestedWeight: 32.5 });
    // Con solo 3 sesiones de historia, la recomendada tras la primera es 30 (1 de 2): −10 % → 27,5.
    expect(run(c, BB, light, [light, full])).toMatchObject({ type: 'down', suggestedWeight: 27.5 });
  });

  it('«Nunca baja» se respeta en el segundo fallo por peso', () => {
    const c = { ...cfg(3, 8, 12, { times: 2 }), progression: { type: 'double', down: 'never', evaluation: { mode: 'all_complete', times: 2 } } };
    const full = ses(30, [12, 12, 12]);
    const light = ses(25, [12, 12, 12]);
    expect(run(c, BB, light, [light, full])).toMatchObject({ type: 'hold', suggestedWeight: 30 });
  });

  it('un fallo de reps grande con menos peso del recomendado baja desde el recomendado', () => {
    const c = cfg(3, 8, 12, { times: 2 });
    const full = ses(30, [12, 12, 12]);
    expect(run(c, BB, ses(27.5, [6, 6, 6]), [full, full])).toMatchObject({ type: 'down', suggestedWeight: 30 });
  });

  it('asistida: menos ayuda es mejor; más ayuda que la recomendada es fallo', () => {
    const c = cfg(3, 5, 8, { times: 2 });
    const s = ses(30, [8, 8, 8]);
    expect(run(c, ASSISTED, s)).toMatchObject({ reason: 'streak', assist: true, suggestedWeight: 30 });
    expect(run(c, ASSISTED, s, [s])).toMatchObject({ type: 'up', assist: true, suggestedWeight: 27.5 });
    // Tocaba 27,5 de ayuda; con 32,5 hay más ayuda → fallo por peso.
    expect(run(c, ASSISTED, ses(32.5, [8, 8, 8]), [s, s]))
      .toMatchObject({ type: 'hold', reason: 'lowerWeight', assist: true, suggestedWeight: 27.5 });
    // Con 25 hay menos ayuda: no es fallo, y al ser otro peso la cuenta empieza.
    expect(run(c, ASSISTED, ses(25, [8, 8, 8]), [s, s]))
      .toMatchObject({ reason: 'streak', streak: { count: 1, of: 2 } });
  });

  it('una sesión de descarga en medio no rompe la cuenta ni cuenta como fallo', () => {
    const c = cfg(3, 8, 12, { times: 2 });
    const full = ses(30, [12, 12, 12]);
    const recent = [{ sets: full }, { sets: ses(20, [12, 12, 12]), deload: true }, { sets: full }];
    expect(progressionChip(c, BB, recent, tk)).toMatchObject({ type: 'up', suggestedWeight: 32.5 });
  });

  it('times ausente (o inválido) = 1: sube a la primera, como antes', () => {
    const s = ses(30, [12, 12, 12]);
    expect(run(cfg(3, 8, 12), BB, s)).toMatchObject({ type: 'up', reason: 'up', suggestedWeight: 32.5 });
    expect(run(cfg(3, 8, 12, { times: 5 }), BB, s)).toMatchObject({ type: 'up', suggestedWeight: 32.5 });
    expect(resolveProgressionConfig(cfg(3, 8, 12), BB).evaluation.times).toBeUndefined();   // ausente = 1
    expect(resolveProgressionConfig(cfg(3, 8, 12, { times: 3 }), BB).evaluation.times).toBe(3);
    // Con 1 no hay regla del peso recomendado: usar menos peso no es fallo.
    expect(run(cfg(3, 8, 12, { times: 1 }), BB, ses(27.5, [12, 12, 12]), [s, s])).toMatchObject({ type: 'up' });
  });

  it('progressionRule añade « · N veces seguidas» solo con N > 1', () => {
    const rule = (c) => progressionRule(c, BB, tk, 'kg', { short: true });
    expect(rule(cfg(3, 8, 12, { times: 2 }))).toContain('progression.rule.timesSuffix{"count":2}');
    expect(rule(cfg(3, 8, 12))).not.toContain('timesSuffix');
  });
});
