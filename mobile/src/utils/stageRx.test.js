import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { exSets, resolveRx } from './rx';
import { loOf, hiOf } from './editorRows';
import { applyRx, isNoopRx, DEFAULT_RX, LADDER_IDS, RX_FIELDS, SCOPES, buildRungs, newRung, describeRx, fieldLabelKey } from './stageRx';

// Ejercicios como los escribe `buildExConfig` / el editor.
const squat  = { exerciseId: 'squat_barbell', isKey: true,  sets: 4, restSec: 120, minReps: 5, maxReps: 8, order: 1 };
const curl   = { exerciseId: 'curl_dumbbell', isKey: false, sets: 3, restSec: 60,  minReps: 8, maxReps: 12, order: 2 };
// De tiempo: `buildExConfig` deja minReps/maxReps FUERA en time_progression.
const plank  = { exerciseId: 'plank', isKey: false, sets: 3, restSec: 45, minTime: 30, maxTime: 60, order: 3 };
const LIB = {
  squat_barbell: { id: 'squat_barbell', weightStep: 5 },
  curl_dumbbell: { id: 'curl_dumbbell', weightStep: 2.5 },
  plank:         { id: 'plank', progressionModel: 'time_progression' },
};
const SESSION = [squat, curl, plank];
// La salida de applyRx va en filas (P24-03): series totales y objetivo de la primera fila.
const v = (ex) => {
  const { rows } = resolveRx(ex, LIB[ex.exerciseId]);
  return { sets: exSets({ rows }), minReps: loOf(rows[0].target), maxReps: hiOf(rows[0].target) };
};

describe('isNoopRx', () => {
  it('treats absent / default / all-zero rules as identity', () => {
    expect(isNoopRx(null)).toBe(true);
    expect(isNoopRx(DEFAULT_RX)).toBe(true);
    expect(isNoopRx({ scope: 'keys' })).toBe(true);   // el alcance solo no cambia nada
  });

  it('spots a real rule', () => {
    expect(isNoopRx({ setsDelta: 1 })).toBe(false);
    expect(isNoopRx({ progressionHold: 'deload' })).toBe(false);
  });
});

describe('applyRx — identidad', () => {
  it('returns the very same array when the rule changes nothing', () => {
    expect(applyRx(SESSION, null, LIB)).toBe(SESSION);
    expect(applyRx(SESSION, DEFAULT_RX, LIB)).toBe(SESSION);
  });

  it('never mutates the source exercises', () => {
    const before = JSON.stringify(SESSION);
    applyRx(SESSION, { setsDelta: 2, repsShift: -3, restPct: 50 }, LIB);
    expect(JSON.stringify(SESSION)).toBe(before);
  });
});

describe('applyRx — series, repeticiones y descanso', () => {
  it('adds sets', () => {
    const [s, c] = applyRx(SESSION, { setsDelta: 1 }, LIB);
    expect(v(s).sets).toBe(5);
    expect(v(c).sets).toBe(3 + 1);
  });

  it('never goes below one set, however negative the delta', () => {
    const [s] = applyRx([{ ...squat, sets: 1 }], { setsDelta: -2 }, LIB);
    expect(v(s).sets).toBe(1);
  });

  it('SHIFTS the rep range instead of replacing it', () => {
    const [s, c] = applyRx(SESSION, { repsShift: -3 }, LIB);
    expect([v(s).minReps, v(s).maxReps]).toEqual([2, 5]);    // 5-8  → 2-5
    expect([v(c).minReps, v(c).maxReps]).toEqual([5, 9]);    // 8-12 → 5-9
  });

  it('keeps min ≤ max and never drops below one rep', () => {
    const [s] = applyRx([{ ...squat, minReps: 2, maxReps: 3 }], { repsShift: -4 }, LIB);
    expect(v(s).minReps).toBe(1);
    expect(v(s).maxReps).toBeGreaterThanOrEqual(v(s).minReps);
  });

  it('leaves timed exercises out of the rep shift but still adjusts the rest', () => {
    const [, , p] = applyRx(SESSION, { repsShift: -3, restPct: 100 }, LIB);
    expect(p.rows[0].target).toEqual([30, 60]);   // segundos intactos, sin desplazar
    expect(p.restSec).toBe(90);
  });

  it('scales the rest and floors it at 15s', () => {
    const [s] = applyRx(SESSION, { restPct: 25 }, LIB);
    expect(s.restSec).toBe(150);
    const [, , p] = applyRx(SESSION, { restPct: -90 }, LIB);
    expect(p.restSec).toBe(15);
  });
});

describe('applyRx — filas', () => {
  const two = { exerciseId: 'squat_barbell', isKey: true, restSec: 120, measure: 'reps', mode: 'prog', rpe: 'off',
    rows: [{ sets: 2, target: [5, 8] }, { sets: 1, target: 3 }], weightStep: null };

  it('adds the sets to every row and shifts every target', () => {
    const [e] = applyRx([two], { setsDelta: 1, repsShift: -2 }, LIB);
    expect(e.rows).toEqual([{ sets: 3, target: [3, 6] }, { sets: 2, target: 1 }]);
    expect(two.rows[0].sets).toBe(2);   // el original no se muta
  });

  it('writes the deload in the new form', () => {
    const [e] = applyRx([two], { progressionHold: 'deload' }, LIB);
    expect(e.deload).toBe(true);
    expect(e.progression.hold).toBeUndefined();
  });
});

describe('applyRx — alcance', () => {
  it('touches only the keys', () => {
    const [s, c] = applyRx(SESSION, { scope: 'keys', setsDelta: 1 }, LIB);
    expect(v(s).sets).toBe(5);
    expect(c).toBe(curl);               // sin tocar, misma referencia
  });

  it('touches only the accessories', () => {
    const [s, c] = applyRx(SESSION, { scope: 'accessories', setsDelta: -1 }, LIB);
    expect(s).toBe(squat);
    expect(v(c).sets).toBe(2);
  });
});

describe('applyRx — progresión', () => {
  it('a stage never touches the increment: a saved incrementScale is ignored (decisión del usuario, 27-oct-2026)', () => {
    const ex = { ...curl, progression: { type: 'double', increment: { type: 'fixed', value: 5 } } };
    expect(applyRx([ex], { incrementScale: 0.5 }, LIB)[0]).toBe(ex);
    const [d] = applyRx([ex], { incrementScale: 0.5, progressionHold: 'deload' }, LIB);
    expect(d.progression.increment.value).toBe(5);
  });

  it('does not write step or direction, and writes down only when it was saved', () => {
    const [s] = applyRx(SESSION, { progressionHold: 'deload' }, LIB);
    expect(s.progression).not.toHaveProperty('step');
    expect(s.progression).not.toHaveProperty('direction');
    expect(s.progression).not.toHaveProperty('down');
    const saved = { ...squat, progression: { type: 'double', down: { fails: 2 } } };
    expect(applyRx([saved], { progressionHold: 'deload' }, LIB)[0].progression.down).toEqual({ fails: 2 });
    const never = { ...squat, progression: { type: 'double', down: 'never' } };
    expect(applyRx([never], { progressionHold: 'deload' }, LIB)[0].progression.down).toBe('never');
  });

  it("keeps a saved 'weight' type: its goal is minReps, 'double' would move it to maxReps", () => {
    const w = { ...squat, progression: { type: 'weight' } };
    expect(applyRx([w], { progressionHold: 'deload' }, LIB)[0].progression.goalFloor).toBe(true);
  });

  it('marks a deload without losing the rest of the progression config', () => {
    const [s] = applyRx(SESSION, { progressionHold: 'deload' }, LIB);
    expect(s.deload).toBe(true);
    expect(s.progression.up).toBe('weight');          // resuelta, no vacía
    expect(s.progression.increment.value).toBe(5);      // el incremento no se toca
  });

  it('leaves progression alone when the rule does not mention it', () => {
    const [s] = applyRx(SESSION, { setsDelta: 1 }, LIB);
    expect(s.progression).toBeUndefined();
  });
});

describe('applyRx — lo que NUNCA puede tocar', () => {
  it('keeps every id and identity field', () => {
    const rich = [{
      ...squat, linkGroup: 'lnk_1', supersetWithNext: true, dropset: { drops: 2 },
      warmup: { mode: 'auto', sets: 2 }, trainerNote: 'ojo con la rodilla', limitationNote: 'x',
    }];
    const [s] = applyRx(rich, { setsDelta: 1, repsShift: -2, restPct: 50, progressionHold: 'deload' }, LIB);
    expect(s.exerciseId).toBe('squat_barbell');
    expect(s.order).toBe(1);
    expect(s.linkGroup).toBe('lnk_1');
    expect(s.supersetWithNext).toBe(true);
    expect(s.dropset).toEqual({ drops: 2 });
    expect(s.warmup).toEqual({ mode: 'auto', sets: 2 });
    expect(s.trainerNote).toBe('ojo con la rodilla');
    expect(s.limitationNote).toBe('x');
    expect(s.isKey).toBe(true);
  });

  it('survives an empty session', () => {
    expect(applyRx([], { setsDelta: 1 }, LIB)).toEqual([]);
  });
});

describe('applyRx — los peldaños derivan de la BASE, no del anterior', () => {
  // La regla que evita que un +1 se convierta en +3 sin querer.
  it('two rungs from the same base give absolute deltas', () => {
    const rung2 = applyRx(SESSION, { setsDelta: 1 }, LIB);
    const rung3 = applyRx(SESSION, { setsDelta: 2 }, LIB);
    expect(v(rung2[0]).sets).toBe(5);
    expect(v(rung3[0]).sets).toBe(6);
  });
});

describe('buildRungs', () => {
  it('hands back two work stages and a deload, whatever the preset', () => {
    for (const id of LADDER_IDS) {
      expect(buildRungs(id).filter((r) => r.kind === 'work'), id).toHaveLength(2);
      expect(buildRungs(id).filter((r) => r.kind === 'deload'), id).toHaveLength(1);
    }
  });

  it('the deload always stops the progression', () => {
    // Sin `progressionHold` la app seguiria sugiriendo subir peso durante la
    // descarga, y la descarga no ocurriria.
    for (const id of LADDER_IDS) {
      const last = buildRungs(id).at(-1);
      expect(last.rx.progressionHold, id).toBe('deload');
      expect(last.rx.setsDelta, id).toBeLessThan(0);
    }
  });

  it('hands back fresh rx objects, so editing one rung cannot leak into another', () => {
    const a = buildRungs('linear');
    const b = buildRungs('linear');
    a.at(-1).rx.setsDelta = -3;
    expect(b.at(-1).rx.setsDelta).toBe(-1);
  });

  it('intensification only moves the rep range of the KEY lifts', () => {
    // Los accesorios viven en rango de hipertrofia haga el bloque lo que haga:
    // es la misma regla que ya aplica el generador.
    for (const r of buildRungs('intensification').filter((x) => x.kind === 'work')) {
      expect(r.rx.scope).toBe('keys');
      expect(r.rx.repsShift).toBeLessThan(0);
    }
  });

  it('volume adds its sets to the accessories, not to the heavy basics', () => {
    for (const r of buildRungs('volume').filter((x) => x.kind === 'work')) {
      expect(r.rx.scope).toBe('accessories');
      expect(r.rx.setsDelta).toBeGreaterThan(0);
    }
  });

  it('every rung a preset produces is a real rule', () => {
    for (const id of LADDER_IDS) {
      for (const r of buildRungs(id)) {
        expect(isNoopRx(r.rx), id).toBe(false);
        expect(r.durationWeeks, id).toBeGreaterThan(0);
      }
    }
  });

  it('applied to a real session, every rung stays within the hard floors', () => {
    for (const id of LADDER_IDS) {
      for (const r of buildRungs(id)) {
        for (const ex of applyRx(SESSION, r.rx, LIB)) {
          expect(v(ex).sets, id).toBeGreaterThanOrEqual(1);
          expect(v(ex).minReps, id).toBeGreaterThanOrEqual(1);
          expect(ex.restSec, id).toBeGreaterThanOrEqual(15);
        }
      }
    }
  });

  it('an unknown preset still yields the linear default instead of blowing up', () => {
    expect(buildRungs(undefined)).toHaveLength(3);
    expect(buildRungs(undefined)[0].rx.setsDelta).toBe(1);
  });
});

describe('newRung', () => {
  it('a work stage is born with an EMPTY rule — a literal copy of the base', () => {
    // Es lo que hacia el viejo "Etapa nueva". Y por eso la pantalla tiene que
    // guardarlo como `rx: null`: `{}` es truthy, y una etapa con `rx` deja de
    // poder ser la base del plan para siempre.
    const r = newRung('work');
    expect(r.kind).toBe('work');
    expect(isNoopRx(r.rx)).toBe(true);
    expect(r.durationWeeks).toBeGreaterThan(0);
  });

  it('a deload stage is born holding the progression', () => {
    const r = newRung('deload');
    expect(r.rx.progressionHold).toBe('deload');
    expect(r.durationWeeks).toBe(1);
  });

  it('hands back a fresh object every time', () => {
    const a = newRung('deload');
    a.rx.setsDelta = -3;
    expect(newRung('deload').rx.setsDelta).toBe(-1);
  });
});

describe('RX_FIELDS', () => {
  it('covers every delta that applyRx knows how to apply', () => {
    // Al reves que antes: ya no se comprueba que cada campo lo escriba algun
    // peldano —desde que todos los campos son editables en todas las etapas
    // (spec 14.2.4) eso es falso por diseno— sino que no falte ninguno.
    expect(RX_FIELDS.map((f) => f.key).sort()).toEqual(['repsShift', 'restPct', 'setsDelta']);
    for (const f of RX_FIELDS) {
      expect(f.min, f.key).toBeLessThanOrEqual(0);
      expect(f.max, f.key).toBeGreaterThan(0);
      expect(f.step, f.key).toBeGreaterThan(0);
    }
  });

  it('never asks for a label that does not exist, in either language', () => {
    // El descanso NO tiene variante por alcance: pedir `restPct_keys` pintaba
    // la clave en crudo en la hoja de intensificacion.
    const ES = JSON.parse(readFileSync(new URL('../locales/es.json', import.meta.url), 'utf8'));
    const EN = JSON.parse(readFileSync(new URL('../locales/en.json', import.meta.url), 'utf8'));
    const seen = new Set();
    for (const f of RX_FIELDS) for (const scope of SCOPES) seen.add(fieldLabelKey(f, scope));
    for (const scope of SCOPES) seen.add(`planner.scopes.${scope}`);
    seen.add('planner.fields.scope');

    expect(seen.size).toBeGreaterThan(0);
    for (const key of seen) {
      const path = key.split('.');
      for (const dict of [ES, EN]) {
        const value = path.reduce((acc, k) => (acc == null ? acc : acc[k]), dict);
        expect(value, key).toBeTruthy();
      }
    }
  });
});

describe('describeRx', () => {
  const t = (k, o) => (o ? `${k}(${JSON.stringify(o)})` : k);

  it('says nothing about a rule that changes nothing', () => {
    expect(describeRx(null, t)).toEqual([]);
    expect(describeRx(DEFAULT_RX, t)).toEqual([]);
  });

  it('names the scope so "+1 serie" is never ambiguous', () => {
    expect(describeRx({ setsDelta: 1 }, t)[0]).toContain('rxParts.setsUp');
    expect(describeRx({ scope: 'accessories', setsDelta: 1 }, t)[0]).toContain('rxParts.setsUp_accessories');
    expect(describeRx({ scope: 'keys', repsShift: -3 }, t)[0]).toContain('rxParts.repsDown_keys');
  });

  it('lists every part of a compound rule', () => {
    const parts = describeRx({ scope: 'keys', repsShift: -5, restPct: 50, progressionHold: 'deload' }, t);
    expect(parts).toHaveLength(3);
  });

  it('reports the deload', () => {
    expect(describeRx({ progressionHold: 'deload' }, t)).toEqual(['planner.rxParts.deload']);
  });
});
