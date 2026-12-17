import { describe, it, expect } from 'vitest';
import { migrateExConfig, migrateDefProgression, resolveRx } from './rx';
import { resolveProgressionConfig, DEFAULT_TARGET } from './progression';

const bench = { sets: 3, minReps: 8, maxReps: 12, restSec: 120, tempo: '3010' };

describe('migrateExConfig', () => {
  it('rango → una fila con [min, max], y lo que no cambia se queda', () => {
    const m = migrateExConfig({ exerciseId: 'bench', ...bench });
    expect(m).toEqual({
      exerciseId: 'bench', restSec: 120, tempo: '3010',
      mode: 'prog', rows: [{ sets: 3, target: [8, 12] }], rpe: 'off', weightStep: null,
    });
  });

  it('fijo si min = max', () => {
    expect(migrateExConfig({ sets: 5, minReps: 5, maxReps: 5 }).rows).toEqual([{ sets: 5, target: 5 }]);
  });

  it('tiempo sin peso: measure time + weighted false + segundos', () => {
    const m = migrateExConfig({ sets: 3, inputType: 'time', minTime: 30, maxTime: 60 });
    expect(m.measure).toBe('time');
    expect(m.weighted).toBe(false);
    expect(m.rows).toEqual([{ sets: 3, target: [30, 60] }]);
    expect(m.inputType).toBeUndefined();
  });

  it('tiempo con peso: measure time sin weighted', () => {
    const m = migrateExConfig({ sets: 2, inputType: 'weight_time', minTime: 20, maxTime: 20 });
    expect(m.measure).toBe('time');
    expect('weighted' in m).toBe(false);
    expect(m.rows[0].target).toBe(20);
  });

  it('reps sin peso', () => {
    const m = migrateExConfig({ sets: 3, inputType: 'reps', minReps: 10, maxReps: 15 });
    expect(m).toMatchObject({ measure: 'reps', weighted: false });
  });

  it('effort con targetRpe → mode rpe, rpe target, rpe en la fila', () => {
    const m = migrateExConfig({ sets: 3, minReps: 5, maxReps: 5, progression: { type: 'effort', targetRpe: 8.5, effortWhen: 'reach' }, weightStep: 'exact' });
    expect(m.mode).toBe('rpe');
    expect(m.rpe).toBe('target');
    expect(m.rows).toEqual([{ sets: 3, target: 5, rpe: 8.5 }]);
    expect(m.progression).toMatchObject({ up: 'weight', effortWhen: 'reach', exact: true });
    expect(m.weightStep).toBeNull();
  });

  it('trackRpe → rpe log', () => {
    expect(migrateExConfig({ sets: 3, minReps: 8, maxReps: 8, trackRpe: true }).rpe).toBe('log');
  });

  it('progression.type → up', () => {
    const up = (type) => migrateExConfig({ sets: 3, minReps: 8, maxReps: 8, progression: { type } }).progression.up;
    expect([up('double'), up('weight'), up('reps'), up('time'), up('none')]).toEqual(['weight', 'weight', 'reps', 'time', 'none']);
  });

  it('conserva evaluation, increment y down', () => {
    const m = migrateExConfig({ sets: 3, minReps: 8, maxReps: 12, progression: {
      type: 'double', evaluation: { mode: 'part', need: 2 }, increment: { type: 'fixed', value: 5 }, down: 'never' } });
    expect(m.progression).toEqual({ up: 'weight', evaluation: { mode: 'part', need: 2 }, increment: { type: 'fixed', value: 5 }, down: 'never' });
  });

  it('progressionModel suelto: time → measure y up; double no guarda progresión', () => {
    const t = migrateExConfig({ sets: 3, progressionModel: 'time_progression' });
    expect(t.measure).toBe('time');
    expect(t.progression).toEqual({ up: 'time' });
    expect(migrateExConfig({ sets: 3, progressionModel: 'fixed' }).progression).toEqual({ up: 'none' });
    expect('progression' in migrateExConfig({ sets: 3, progressionModel: 'double_progression' })).toBe(false);
  });

  it('hold deload → deload true', () => {
    const m = migrateExConfig({ sets: 3, minReps: 8, maxReps: 8, progression: { type: 'double', hold: 'deload' } });
    expect(m.deload).toBe(true);
    expect(m.progression.hold).toBeUndefined();
  });

  it('weightStep numérico se queda; sin él, null', () => {
    expect(migrateExConfig({ sets: 3, minReps: 8, maxReps: 8, weightStep: 5 }).weightStep).toBe(5);
  });

  it('rellena lo que falta con la librería y DEFAULT_TARGET', () => {
    expect(migrateExConfig({ exerciseId: 'x' }, { sets: 4, minReps: 6, maxReps: 10 }).rows).toEqual([{ sets: 4, target: [6, 10] }]);
    expect(migrateExConfig({ exerciseId: 'x' }).rows).toEqual([{ sets: 3, target: [DEFAULT_TARGET.minReps, DEFAULT_TARGET.maxReps] }]);
  });

  it('es idempotente', () => {
    const once = migrateExConfig({ sets: 3, minReps: 8, maxReps: 12, trackRpe: true });
    expect(migrateExConfig(once)).toBe(once);
  });
});

describe('migrateDefProgression', () => {
  it('pasa la progresión de un ejercicio propio a la forma nueva, e idempotente', () => {
    const d = migrateDefProgression({ id: 'c', progression: { type: 'effort', targetRpe: 9 } });
    expect(d.progression).toEqual({ up: 'weight', mode: 'rpe', targetRpe: 9 });
    expect(migrateDefProgression(d)).toBe(d);
    expect(resolveProgressionConfig({}, d)).toEqual(resolveProgressionConfig({}, { id: 'c', progression: { type: 'effort', targetRpe: 9 } }));
  });
});

describe('resolveRx', () => {
  const def = { sets: 4, minReps: 6, maxReps: 10, restSec: 150, weightStep: 2.5 };

  it('lee la librería cuando la sesión no fija nada', () => {
    const rx = resolveRx({ exerciseId: 'x' }, def);
    expect(rx).toMatchObject({ sets: 4, minReps: 6, maxReps: 10, restSec: 150, measure: 'reps', weighted: true,
      inputType: 'weight_reps', mode: 'prog', rpe: 'off', trackRpe: false, range: true });
    expect(rx.rows).toEqual([{ sets: 4, target: [6, 10] }]);
  });

  it('DEFAULT_TARGET cuando ni la sesión ni la librería lo dicen', () => {
    const rx = resolveRx({ sets: 3 }, {});
    expect([rx.minReps, rx.maxReps, rx.minTime, rx.maxTime]).toEqual([8, 12, 20, 40]);
    expect(rx.restSec).toBe(90);
  });

  it('tiempo: los agregados de reps salen de la librería', () => {
    const rx = resolveRx({ sets: 2, inputType: 'time', minTime: 30, maxTime: 45 }, { minReps: 5 });
    expect(rx).toMatchObject({ measure: 'time', weighted: false, inputType: 'time', minTime: 30, maxTime: 45, minReps: 5, maxReps: 12 });
  });

  it('measure sin guardar: def.inputType y luego progressionModel', () => {
    expect(resolveRx({ sets: 3 }, { inputType: 'weight_time' }).inputType).toBe('weight_time');
    expect(resolveRx({ sets: 3 }, { progressionModel: 'time_progression' }).inputType).toBe('time');
  });

  it('misma salida con la forma vieja y la nueva', () => {
    const olds = [
      { sets: 3, minReps: 8, maxReps: 12, progression: { type: 'double', increment: { type: 'fixed', value: 5 }, hold: 'deload' }, weightStep: 5 },
      { sets: 4, minReps: 5, maxReps: 5, trackRpe: true, progression: { type: 'effort', targetRpe: 7.5 }, weightStep: 'exact' },
      { sets: 3, inputType: 'time', minTime: 30, maxTime: 60, progression: { type: 'time' } },
      { sets: 3, minReps: 10, maxReps: 10, progression: { type: 'weight' } },
      { sets: 3, minReps: 8, maxReps: 12 },
    ];
    for (const o of olds) {
      const a = resolveRx(o, def);
      const b = resolveRx(migrateExConfig(o, def), def);
      expect(b).toEqual(a);
      expect(resolveProgressionConfig(migrateExConfig(o, def), def)).toEqual(resolveProgressionConfig(o, def));
    }
  });

  it('weight legado: la meta es el mínimo', () => {
    expect(resolveRx({ sets: 3, minReps: 8, maxReps: 10, progression: { type: 'weight' } }, def).goalFloor).toBe(true);
  });

  it('delta de etapa: ±series a cada fila, ±reps a cada target, con suelos', () => {
    const rx = resolveRx({ sets: 3, minReps: 8, maxReps: 12 }, def, { stageDelta: { setsDelta: -1, repsShift: 2 } });
    expect(rx.rows).toEqual([{ sets: 2, target: [10, 14] }]);
    expect(rx.sets).toBe(2);
    const low = resolveRx({ sets: 1, minReps: 1, maxReps: 1 }, def, { stageDelta: { setsDelta: -3, repsShift: -4 } });
    expect(low.rows).toEqual([{ sets: 1, target: 1 }]);
  });

  it('las series son la suma de las filas', () => {
    const rx = resolveRx({ rows: [{ sets: 2, target: 5 }, { sets: 3, target: [8, 10] }], mode: 'prog', rpe: 'off' }, def);
    expect(rx.sets).toBe(5);
    expect(rx.range).toBe(true);
  });
});
