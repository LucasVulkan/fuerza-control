import { describe, it, expect } from 'vitest';
import { exSets, migrateExConfig, migrateDefProgression, migratePersistedExConfigs, rowsWith, setSets, adHocLogFields, resolveRx, logRx, migrateLogEntry, withStageIds } from './rx';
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
    // P24-05: effortWhen y exact se descartan al migrar
    expect(m.progression).toEqual({ up: 'weight' });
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
    expect(rx).toMatchObject({ restSec: 150, measure: 'reps', weighted: true,
      inputType: 'weight_reps', mode: 'prog', rpe: 'off', range: true });
    expect(rx.rows).toEqual([{ sets: 4, target: [6, 10] }]);
  });

  it('sin agregados de la primera fila (P24-14): lo que pide está en `rows`', () => {
    const rx = resolveRx({ rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }] }, def);
    for (const k of ['sets', 'minReps', 'maxReps', 'minTime', 'maxTime', 'trackRpe']) expect(rx).not.toHaveProperty(k);
    expect(rx.progression).not.toHaveProperty('type');
    expect(rx.progression).not.toHaveProperty('hold');
  });

  it('DEFAULT_TARGET cuando ni la sesión ni la librería lo dicen', () => {
    const rx = resolveRx({ sets: 3 }, {});
    expect(rx.rows[0].target).toEqual([8, 12]);
    expect(resolveRx({ sets: 3, inputType: 'time' }, {}).rows[0].target).toEqual([20, 40]);
    expect(rx.restSec).toBe(90);
  });

  it('tiempo: el objetivo en segundos', () => {
    const rx = resolveRx({ sets: 2, inputType: 'time', minTime: 30, maxTime: 45 }, { minReps: 5 });
    expect(rx).toMatchObject({ measure: 'time', weighted: false, inputType: 'time', rows: [{ sets: 2, target: [30, 45] }] });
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
    const low = resolveRx({ sets: 1, minReps: 1, maxReps: 1 }, def, { stageDelta: { setsDelta: -3, repsShift: -4 } });
    expect(low.rows).toEqual([{ sets: 1, target: 1 }]);
  });

  it('las series son la suma de las filas', () => {
    const rx = resolveRx({ rows: [{ sets: 2, target: 5 }, { sets: 3, target: [8, 10] }], mode: 'prog', rpe: 'off' }, def);
    expect(exSets(rx)).toBe(5);
    expect(rx.range).toBe(true);
  });
});

describe('migratePersistedExConfigs (carga del store e importData)', () => {
  const old = { exerciseId: 'plank', sets: 2, inputType: 'weight_time', minTime: 30, maxTime: 60 };
  const state = {
    sessionTemplates: { a: { id: 'a', exercises: [old, { exerciseId: 'bench', sets: 3, minReps: 8, maxReps: 8, trackRpe: true }] } },
    freeSessions: { f: { id: 'f', exercises: [{ exerciseId: 'bench', sets: 1 }] } },
    customExercises: { c: { id: 'c', progression: { type: 'effort', targetRpe: 8 } } },
  };

  it('lleva plantillas, sesiones libres y ejercicios propios a la forma nueva', () => {
    const out = migratePersistedExConfigs(state, { bench: { minReps: 5, maxReps: 5 } });
    const [plank, bench] = out.sessionTemplates.a.exercises;
    expect(plank).toMatchObject({ measure: 'time', rows: [{ sets: 2, target: [30, 60] }] });
    expect(bench).toMatchObject({ rows: [{ sets: 3, target: 8 }], rpe: 'log' });
    expect(out.freeSessions.f.exercises[0].rows).toEqual([{ sets: 1, target: 5 }]);
    expect(out.customExercises.c.progression).toMatchObject({ up: 'weight', mode: 'rpe', targetRpe: 8 });
  });

  it('es idempotente y conserva las referencias de lo ya migrado', () => {
    const once = migratePersistedExConfigs(state, {});
    const twice = migratePersistedExConfigs({ ...state, ...once }, {});
    expect(twice).toEqual(once);
    expect(twice.sessionTemplates.a).toBe(once.sessionTemplates.a);
  });

  it('solo devuelve las claves que hay', () => {
    expect(migratePersistedExConfigs({ sessionTemplates: {} }, {})).toEqual({ sessionTemplates: {} });
  });
});

describe('escritores sencillos sobre filas', () => {
  const ex = { exerciseId: 'bench', rows: [{ sets: 3, target: [8, 12] }, { sets: 1, target: 5 }], mode: 'prog', rpe: 'off' };

  it('rowsWith cambia la primera fila: series y/o objetivo', () => {
    expect(rowsWith(ex, {}, { sets: 4 }).rows).toEqual([{ sets: 4, target: [8, 12] }, { sets: 1, target: 5 }]);
    expect(rowsWith(ex, {}, { lo: 6, hi: 6 }).rows[0]).toEqual({ sets: 3, target: 6 });
    expect(rowsWith(undefined, { sets: 2 }, { lo: 5, hi: 8 }).rows).toEqual([{ sets: 2, target: [5, 8] }]);
  });

  it('setSets reparte la diferencia en la primera fila y respeta la forma vieja', () => {
    expect(setSets(ex, 3).rows.map((r) => r.sets)).toEqual([2, 1]);
    expect(setSets({ sets: 4 }, 2)).toEqual({ sets: 2 });
  });

  it('adHocLogFields devuelve la rx compacta para el log (P24-04)', () => {
    const a = adHocLogFields({ restSec: 60, rows: [{ sets: 3, target: [6, 8] }] }, {});
    expect(a).toMatchObject({ restSec: 60, source: 'free', rx: { measure: 'reps', rows: [{ sets: 3, target: [6, 8] }] } });
    expect(adHocLogFields({ rows: [{ sets: 1, target: 40 }] }, { inputType: 'time' }).rx).toMatchObject({ measure: 'time', rows: [{ sets: 1, target: 40 }] });
    expect(adHocLogFields(undefined, {}, 2)).toEqual({ rx: { rows: [{ sets: 2 }] }, source: 'free' });
  });
});

describe('P24-04 — el entreno guarda lo pedido', () => {
  const programs = { p1: { stages: [{ id: 'e1', days: [{ sessionTemplateId: 'tA' }] }, { id: 'e2', days: [{ sessionTemplateId: 'tB' }] }] } };
  const old = {
    id: 'l1', sessionTemplateId: 'tB',
    exercises: [
      { exerciseId: 'bench', totalSets: 3, minReps: 8, maxReps: 12, goal: { total: 30, misses: 0 }, sets: [{ weight: '60', reps: '10' }] },
      { exerciseId: 'plank', totalSets: 2, deload: true, sets: [{ time: '30' }] },
      { exerciseId: 'curl', isAdHoc: true, minReps: 10, maxReps: 10, sets: [{ weight: '10', reps: '10' }] },
    ],
  };

  it('migra una entrada vieja a una fila, con stageId, row y source', () => {
    const e = migrateLogEntry(old, programs);
    expect(e.stageId).toBe('e2');
    const [a, b, c] = e.exercises;
    expect(a).toMatchObject({ source: 'program', rx: { mode: 'prog', goal: { total: 30, misses: 0 }, rows: [{ sets: 3, target: [8, 12] }] } });
    expect(a).not.toHaveProperty('totalSets');
    expect(a).not.toHaveProperty('minReps');
    expect(a.sets[0].row).toBe(0);
    expect(b.rx).toMatchObject({ deload: true, rows: [{ sets: 2 }] });
    expect(c).toMatchObject({ source: 'free', rx: { rows: [{ sets: 1, target: 10 }] } });
  });
  it('es idempotente y deja stageId null si la sesión ya no está', () => {
    const e = migrateLogEntry(old, programs);
    expect(migrateLogEntry(e, programs)).toBe(e);
    expect(migrateLogEntry({ ...old, sessionTemplateId: 'zz' }, programs).stageId).toBeNull();
  });
  it('withStageIds da id a las etapas que no lo tienen, y es idempotente', () => {
    const p = withStageIds({ stages: [{ days: [] }, { id: 'x', days: [] }] });
    expect(p.stages[0].id).toBeTruthy();
    expect(p.stages[1].id).toBe('x');
    expect(withStageIds(p)).toBe(p);
  });
  it('logRx guarda lo necesario para juzgar y pintar, con el peso pedido', () => {
    const rx = resolveRx({ rows: [{ sets: 3, target: [8, 12] }], progression: { up: 'weight' } }, {});
    expect(logRx(rx, { kgs: [60] })).toMatchObject({
      measure: 'reps', mode: 'prog', rows: [{ sets: 3, target: [8, 12], kg: 60 }], up: 'weight',
      evaluation: { mode: 'all_complete' },
    });
  });
  it('logRx guarda el kg de cada fila (lo preparado manda) y ref solo en % y RPE (P24-11)', () => {
    const rx = resolveRx({ rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5, kg: 90 }], progression: { up: 'weight' } }, {});
    const out = logRx(rx, { kgs: [80, 100], ref: 123.456 });
    expect(out.rows.map((r) => r.kg)).toEqual([80, 90]);
    expect(out).not.toHaveProperty('ref');
    expect(logRx({ ...rx, mode: 'pct' }, { kgs: [80], ref: 123.456 }).ref).toBe(123.46);
    expect(logRx({ ...rx, mode: 'rpe' }, { ref: 100 }).ref).toBe(100);
    expect(logRx(rx).rows[0]).not.toHaveProperty('kg');
  });
});

describe('resolveRx · lo preparado guarda filas enteras (P24-13)', () => {
  const prog = (rows, extra) => ({ exerciseId: 'sq', rows, mode: 'prog', rpe: 'off', ...extra });
  const base = [{ sets: 3, target: [8, 12] }];
  const patch = { rows: [{ sets: 3, target: 5, kg: 110 }], base };

  it('las filas del parche mandan y prepared trae solo lo cambiado más el kg', () => {
    const rx = resolveRx(prog([{ sets: 3, target: [8, 12] }]), {}, { patch });
    expect(rx.patchDropped).toBe(false);
    expect(rx.rows).toEqual(patch.rows);
    expect(rx.prepared).toEqual([{ target: 5, kg: 110 }]);
  });
  it('si el programa cambia las reps, se descarta y valen las del programa', () => {
    const rx = resolveRx(prog([{ sets: 3, target: 10 }]), {}, { patch });
    expect(rx.patchDropped).toBe(true);
    expect(rx.rows).toEqual([{ sets: 3, target: 10 }]);
    expect(rx.prepared).toBeNull();
  });
  it('solo kg preparado y el programa cambia reps (5 → 8): descartado', () => {
    const p = { rows: [{ sets: 3, target: 5, kg: 110 }], base: [{ sets: 3, target: 5 }] };
    expect(resolveRx(prog([{ sets: 3, target: 5 }]), {}, { patch: p }).patchDropped).toBe(false);
    expect(resolveRx(prog([{ sets: 3, target: 8 }]), {}, { patch: p }).patchDropped).toBe(true);
  });
  it('cambiar el descanso o la progresión no la descarta', () => {
    const ex = prog([{ sets: 3, target: [8, 12] }], { restSec: 120, progression: { up: 'reps' } });
    expect(resolveRx(ex, {}, { patch }).patchDropped).toBe(false);
  });
  it('fila añadida: vale y prepared[1] trae todos sus campos', () => {
    const p = { rows: [{ sets: 3, target: 5 }, { sets: 2, target: 3, rpe: 9, kg: 90 }], base: [{ sets: 3, target: 5 }] };
    const rx = resolveRx(prog([{ sets: 3, target: 5 }]), {}, { patch: p });
    expect(rx.patchDropped).toBe(false);
    expect(rx.rows).toEqual([p.rows[0], { sets: 2, target: 3, kg: 90 }]);   // sin modo RPE, la fila no lo lleva (P25-01)
  });
  it('P25-01: RPE objetivo y «entre series» solo en modo RPE; en los demás se apunta', () => {
    const ex = { rows: [{ sets: 3, target: 5, rpe: 8 }], rpe: 'target', betweenSets: true };
    for (const mode of ['prog', 'pct']) {
      expect(resolveRx({ ...ex, mode })).toMatchObject({ rpe: 'log', betweenSets: false, rows: [{ sets: 3, target: 5 }] });
      expect(resolveRx({ ...ex, mode }).rows[0]).not.toHaveProperty('rpe');
    }
    expect(resolveRx({ ...ex, mode: 'rpe' })).toMatchObject({ rpe: 'target', betweenSets: true, rows: [{ rpe: 8 }] });
  });
  it('un parche sin base se descarta', () => {
    expect(resolveRx(prog([{ sets: 3, target: 5 }]), {}, { patch: { rows: [{ sets: 3, target: 5, kg: 100 }] } }).patchDropped).toBe(true);
  });
});
