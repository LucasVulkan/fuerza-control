import { describe, it, expect } from 'vitest';
import {
  programTemplateIds, linkGroupTemplateIds, lastLinkedExercise,
  exerciseLinkGroups, exerciseInstanceCount, pickLinkedConfig,
  templateChainIds, lastExerciseRef, LINKED_CONFIG_KEYS,
  recentLinkedExercises, recentExerciseRefs,
} from './exerciseLinks';

const TPLS = {
  tplA: { label: 'A', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }, { exerciseId: 'bench' }] },
  tplB: { label: 'B', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }] },
  tplC: { label: 'C', exercises: [{ exerciseId: 'squat', linkGroup: 'g2' }] },
  tplD: { label: 'D', exercises: [{ exerciseId: 'squat' }] }, // heavy day, unlinked
};
const getTpl = (id) => TPLS[id];

const flatProgram   = { days: [{ sessionTemplateId: 'tplA' }, { sessionTemplateId: 'tplB' }] };
const stagedProgram = {
  stages: [
    { days: [{ sessionTemplateId: 'tplA' }, { sessionTemplateId: 'tplB' }] },
    { days: [{ sessionTemplateId: 'tplC' }, { sessionTemplateId: 'tplD' }] },
  ],
};

describe('programTemplateIds', () => {
  it('reads flat and staged programs', () => {
    expect(programTemplateIds(flatProgram)).toEqual(['tplA', 'tplB']);
    expect(programTemplateIds(stagedProgram)).toEqual(['tplA', 'tplB', 'tplC', 'tplD']);
    expect(programTemplateIds(null)).toEqual([]);
  });
});

describe('linkGroupTemplateIds', () => {
  it('returns only members of the same group', () => {
    expect(linkGroupTemplateIds(stagedProgram, 'squat', 'g1', getTpl)).toEqual(['tplA', 'tplB']);
    expect(linkGroupTemplateIds(stagedProgram, 'squat', 'g2', getTpl)).toEqual(['tplC']);
  });
  it('no group → empty', () => {
    expect(linkGroupTemplateIds(stagedProgram, 'squat', null, getTpl)).toEqual([]);
  });
});

describe('lastLinkedExercise', () => {
  const log = [
    { sessionTemplateId: 'tplA', timestamp: 100, exercises: [{ exerciseId: 'squat', sets: [{ weight: '100' }] }] },
    { sessionTemplateId: 'tplD', timestamp: 200, exercises: [{ exerciseId: 'squat', sets: [{ weight: '140' }] }] },
    { sessionTemplateId: 'tplB', timestamp: 150, exercises: [{ exerciseId: 'squat', sets: [{ weight: '105' }] }] },
  ];

  it('returns the most recent performance within the group only', () => {
    const ex = lastLinkedExercise(log, ['tplA', 'tplB'], 'squat');
    expect(ex.sets[0].weight).toBe('105'); // tplD (140, newer) is outside the group
  });

  it('skips entries where the exercise is missing', () => {
    const log2 = [
      ...log,
      { sessionTemplateId: 'tplB', timestamp: 300, exercises: [{ exerciseId: 'bench', sets: [{ weight: '80' }] }] },
    ];
    expect(lastLinkedExercise(log2, ['tplA', 'tplB'], 'squat').sets[0].weight).toBe('105');
  });

  it('no entries → null', () => {
    expect(lastLinkedExercise(log, ['tplC'], 'squat')).toBeNull();
  });
});

describe('exerciseLinkGroups', () => {
  it('collects groups with session labels', () => {
    const groups = exerciseLinkGroups(stagedProgram, 'squat', getTpl);
    expect(groups).toHaveLength(2);
    expect(groups.find((g) => g.id === 'g1').sessions).toEqual(['A', 'B']);
    expect(groups.find((g) => g.id === 'g2').sessions).toEqual(['C']);
  });
});

describe('exerciseInstanceCount', () => {
  it('counts sessions containing the exercise', () => {
    expect(exerciseInstanceCount(stagedProgram, 'squat', getTpl)).toBe(4);
    expect(exerciseInstanceCount(stagedProgram, 'bench', getTpl)).toBe(1);
  });
});

describe('pickLinkedConfig', () => {
  it('copies only shared-config fields', () => {
    const cfg = pickLinkedConfig({
      exerciseId: 'squat', order: 2, linkGroup: 'g1',
      rows: [{ sets: 3, target: [8, 12] }], restSec: 90, rpe: 'log',
      progression: { up: 'weight' },
    });
    expect(cfg).toEqual({
      rows: [{ sets: 3, target: [8, 12] }], restSec: 90, rpe: 'log',
      progression: { up: 'weight' },
    });
    expect(cfg.exerciseId).toBeUndefined();
    expect(cfg.linkGroup).toBeUndefined();
  });

  it('carries isKey — estar vinculado es compartir la estructura ENTERA', () => {
    // Si una sentadilla es la principal de un día y accesoria de otro, su
    // programación ya difiere y no deberían compartir grupo. La salida es
    // desvincular, no una excepción que el usuario no puede adivinar.
    expect(pickLinkedConfig({ exerciseId: 'squat', isKey: true, rows: [{ sets: 4, target: 5 }] })).toEqual({ isKey: true, rows: [{ sets: 4, target: 5 }] });
    expect(LINKED_CONFIG_KEYS).toContain('isKey');
  });

  it('carries weightStep — el escalón viaja con el grupo', () => {
    expect(LINKED_CONFIG_KEYS).toContain('weightStep');
    expect(pickLinkedConfig({ exerciseId: 'squat', weightStep: 5, rows: [{ sets: 4, target: 5 }] })).toEqual({ weightStep: 5, rows: [{ sets: 4, target: 5 }] });
  });
});

// ── Cadena de etapas (docs/specs/P06-stage-planner.md §4.1) ─────────────────────

describe('templateChainIds', () => {
  // Etapa 3 → etapa 2 → etapa 1, mismo día de la semana.
  const CHAIN = {
    tpl3: { id: 'tpl3', derivedFrom: 'tpl2', exercises: [] },
    tpl2: { id: 'tpl2', derivedFrom: 'tpl1', exercises: [] },
    tpl1: { id: 'tpl1', exercises: [] },
  };
  const get = (id) => CHAIN[id];

  it('walks back through every stage it descends from', () => {
    expect(templateChainIds('tpl3', get)).toEqual(['tpl3', 'tpl2', 'tpl1']);
  });

  it('always includes the template itself, chain or not', () => {
    expect(templateChainIds('tpl1', get)).toEqual(['tpl1']);
    expect(templateChainIds('nope', get)).toEqual(['nope']);
  });

  it('stops at a deleted ancestor instead of throwing', () => {
    const broken = { tplX: { id: 'tplX', derivedFrom: 'gone' } };
    expect(templateChainIds('tplX', (id) => broken[id])).toEqual(['tplX', 'gone']);
  });

  it('cannot hang on a circular derivedFrom', () => {
    const loop = { a: { derivedFrom: 'b' }, b: { derivedFrom: 'a' } };
    expect(templateChainIds('a', (id) => loop[id])).toEqual(['a', 'b']);
  });
});

describe('lastExerciseRef', () => {
  const TPLS_CHAIN = {
    tpl2: { id: 'tpl2', derivedFrom: 'tpl1', exercises: [{ exerciseId: 'squat' }] },
    tpl1: { id: 'tpl1', exercises: [{ exerciseId: 'squat' }] },
    tplLinkA: { id: 'tplLinkA', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }] },
    tplLinkB: { id: 'tplLinkB', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }] },
  };
  const get = (id) => TPLS_CHAIN[id];
  const program = {
    stages: [
      { days: [{ sessionTemplateId: 'tpl1' }, { sessionTemplateId: 'tplLinkA' }] },
      { days: [{ sessionTemplateId: 'tpl2' }, { sessionTemplateId: 'tplLinkB' }] },
    ],
  };
  const setsOf = (kg) => [{ weight: String(kg), reps: '5', done: true }];
  const log = [
    { sessionTemplateId: 'tpl1',     timestamp: 100, exercises: [{ exerciseId: 'squat', sets: setsOf(100) }] },
    { sessionTemplateId: 'tplLinkA', timestamp: 200, exercises: [{ exerciseId: 'squat', sets: setsOf(80) }] },
  ];

  it('finds the reference through the stage chain — the bug this fixes', () => {
    // tpl2 es la sesión de la etapa NUEVA: nunca se ha entrenado bajo ese id.
    // Sin la cadena esto era null → ni chip de progresión ni pesos fantasma.
    const ref = lastExerciseRef({
      workoutLog: log, program, templateId: 'tpl2',
      exConfig: { exerciseId: 'squat' }, getTemplate: get,
    });
    expect(ref?.sets[0].weight).toBe('100');
  });

  it('a link group wins over the chain — it is an explicit trainer decision', () => {
    const ref = lastExerciseRef({
      workoutLog: log, program, templateId: 'tplLinkB',
      exConfig: { exerciseId: 'squat', linkGroup: 'g1' }, getTemplate: get,
    });
    expect(ref?.sets[0].weight).toBe('80');
  });

  it('returns null when the exercise has never been logged', () => {
    expect(lastExerciseRef({
      workoutLog: log, program, templateId: 'tpl2',
      exConfig: { exerciseId: 'bench' }, getTemplate: get,
    })).toBeNull();
  });

  it('is null-safe on a missing exConfig', () => {
    expect(lastExerciseRef({ workoutLog: log, program, templateId: 'tpl2', exConfig: null, getTemplate: get })).toBeNull();
  });
});

describe('recentLinkedExercises / recentExerciseRefs (P56 §6.5)', () => {
  const sets = (kg) => [{ weight: String(kg), reps: '5', done: true }];
  const log = [
    { sessionTemplateId: 'tplA', timestamp: 100, exercises: [{ exerciseId: 'squat', sets: sets(80) }] },
    { sessionTemplateId: 'tplB', timestamp: 300, exercises: [{ exerciseId: 'squat', sets: sets(90) }] },
    { sessionTemplateId: 'tplA', timestamp: 200, exercises: [{ exerciseId: 'squat', sets: [] }] },   // sin series: no cuenta
    { sessionTemplateId: 'tplA', timestamp: 250, exercises: [{ exerciseId: 'squat', sets: sets(85) }] },
    { sessionTemplateId: 'tplC', timestamp: 400, exercises: [{ exerciseId: 'squat', sets: sets(99) }] }, // otro grupo
  ];

  it('las n últimas con series, la más reciente primero y con su fecha', () => {
    const r = recentLinkedExercises(log, ['tplA', 'tplB'], 'squat', 3);
    expect(r.map((x) => x.timestamp)).toEqual([300, 250, 100]);
    expect(r[0].exercise.sets[0].weight).toBe('90');
    expect(r.map((x) => x.templateId)).toEqual(['tplB', 'tplA', 'tplA']);
    expect(recentLinkedExercises(log, ['tplA', 'tplB'], 'squat', 2)).toHaveLength(2);
    expect(recentLinkedExercises(log, ['tplA', 'tplB'], 'nada', 3)).toEqual([]);
  });

  it('lastLinkedExercise es la primera de recentLinkedExercises', () => {
    expect(lastLinkedExercise(log, ['tplA', 'tplB'], 'squat')).toBe(
      recentLinkedExercises(log, ['tplA', 'tplB'], 'squat', 1)[0].exercise);
  });

  it('recentExerciseRefs: grupo vinculado o cadena de plantillas, y lastExerciseRef no cambia', () => {
    const tpls = {
      tplA: { id: 'tplA', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }] },
      tplB: { id: 'tplB', exercises: [{ exerciseId: 'squat', linkGroup: 'g1' }] },
      tplC: { id: 'tplC', exercises: [{ exerciseId: 'squat' }] },
    };
    const program = { days: [{ sessionTemplateId: 'tplA' }, { sessionTemplateId: 'tplB' }, { sessionTemplateId: 'tplC' }] };
    const args = { workoutLog: log, program, templateId: 'tplB', exConfig: { exerciseId: 'squat', linkGroup: 'g1' }, getTemplate: (id) => tpls[id] };
    expect(recentExerciseRefs(args, 3).map((x) => x.timestamp)).toEqual([300, 250, 100]);
    expect(lastExerciseRef(args).sets[0].weight).toBe('90');
    // sin vincular: solo la cadena de su propia plantilla
    const solo = { ...args, templateId: 'tplC', exConfig: { exerciseId: 'squat' } };
    expect(recentExerciseRefs(solo, 3).map((x) => x.timestamp)).toEqual([400]);
    expect(recentExerciseRefs({ ...args, exConfig: null }, 3)).toEqual([]);
  });

  it('respaldo: sin historial propio, la última vez en cualquier sesión del programa', () => {
    // Flexiones movidas de B a A: los entrenos de B siguen, pero A no los veía.
    const tpls = {
      tplA: { id: 'tplA', exercises: [{ exerciseId: 'pushup' }] },
      tplB: { id: 'tplB', exercises: [] },
    };
    const program = { days: [{ sessionTemplateId: 'tplA' }, { sessionTemplateId: 'tplB' }] };
    const moved = [
      { sessionTemplateId: 'tplB',   timestamp: 100, exercises: [{ exerciseId: 'pushup', sets: sets(0) }] },
      { sessionTemplateId: 'tplOld', timestamp: 200, exercises: [{ exerciseId: 'pushup', sets: sets(5) }] }, // otro programa
    ];
    const args = { workoutLog: moved, program, templateId: 'tplA', exConfig: { exerciseId: 'pushup' }, getTemplate: (id) => tpls[id] };
    expect(recentExerciseRefs(args, 3).map((x) => x.timestamp)).toEqual([100]);
    // con historial propio ya no se mezcla el de otras sesiones
    const own = [...moved, { sessionTemplateId: 'tplA', timestamp: 50, exercises: [{ exerciseId: 'pushup', sets: sets(10) }] }];
    expect(recentExerciseRefs({ ...args, workoutLog: own }, 3).map((x) => x.timestamp)).toEqual([50]);
  });
});
