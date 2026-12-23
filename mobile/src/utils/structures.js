/**
 * Estructuras (P26-05, §8): las series con sus reps y tipos, la forma de programar,
 * el descanso y el calentamiento de un ejercicio, para ponerlas en otro. Nunca llevan
 * el ejercicio, los pesos, el 1RM, la nota ni la regla de progresión. Todo puro.
 */
import { resolveRx } from './rx';
import { asNormal, cleanRows, isDerived, isRange, loOf, packRows, pctForReps, splitRows, switchMode, totalSets, withRange } from './editorRows';
import { buildProgression, initProgForm, needsRpe, patchProgForm } from './progressionForm';

const reps = (mode, restSec, rows) => ({ measure: 'reps', mode, restSec, rows });

/** Las habituales. Sin calentamiento (`warmup` ausente): se queda el que hubiera. */
export const PRESETS = [
  { id: 'strength', ...reps('prog', 180, [{ sets: 5, target: 5 }]) },
  { id: 'hyper',    ...reps('prog', 90,  [{ sets: 3, target: [8, 12] }]) },
  { id: 'top',      ...reps('rpe', 180,  [{ sets: 1, target: 3, rpe: 8 }, { sets: 3, target: 5, type: 'prev', from: -10 }]) },
  { id: 'pyramid',  ...reps('pct', 150,  [[8, 70], [6, 75], [4, 80], [2, 87.5]].map(([target, pct]) => ({ sets: 1, target, pct }))) },
  { id: 'drop',     ...reps('prog', 60,  [{ sets: 2, target: [10, 15] }, { sets: 1, target: 8, type: 'drop', from: -20 }]) },
];

/** «2 min» · «1:30» · «45 s». */
export const restText = (s) => (s % 60 === 0 && s > 0 ? `${s / 60} min` : s > 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`);

/** % 1RM, RPE y tipos de serie: solo con peso y reps. */
const typed = (rx) => rx.weighted && rx.measure === 'reps';

const formOf = (exConfig, def, rx, rows = rx.rows) => {
  const ctx = { def, sets: totalSets(rows), metric: rx.measure, range: isRange(rows) };
  return { ctx, form: { ...initProgForm(exConfig, def, ctx), how: 'rules' } };
};

export function structureOf(exConfig, def) {
  const rx = resolveRx(exConfig, def);
  return {
    measure: rx.measure, mode: rx.mode, betweenSets: rx.betweenSets,
    rows: packRows(splitRows(cleanRows(rx.rows, rx))),
    restSec: rx.restSec, warmup: exConfig.warmup ?? null,
  };
}

/** Dos ejercicios con la misma clave tienen la misma estructura. */
export const structureKey = (s) => JSON.stringify([s.measure, s.mode, !!s.betweenSets, s.rows, s.restSec, s.warmup ?? null]);

/**
 * Lo que se guarda al poner `rows` y `mode` en un ejercicio, como lo dejaría su
 * editor. `rule` = la regla que se copia (`copyProgram`); sin ella la suya no se
 * toca, salvo que en % y RPE lo que sube tiene que ser el peso.
 */
function updatesFor(exConfig, def, rx, { rows, mode, betweenSets, rule }) {
  const { ctx, form } = formOf(exConfig, def, rx, rows);
  let f = rule ? patchProgForm(patchProgForm(form, { up: rule.up }, ctx), rule, ctx) : form;
  if (mode !== 'prog' && f.up !== 'weight') f = patchProgForm(f, { up: 'weight' }, ctx);
  // Reps o Tiempo como progresión piden un solo valor de inicio.
  const next = f.up === rx.measure ? withRange(rows, false) : rows;
  const rpe = mode === 'rpe' ? 'target' : mode === 'pct' || rx.rpe === 'target' || needsRpe(f, ctx) ? 'log' : rx.rpe;
  return {
    mode, rpe,
    rows: packRows(cleanRows(next, { mode, measure: rx.measure })),
    betweenSets: mode === 'rpe' && betweenSets ? true : undefined,
    ...(rule || f.up !== form.up ? { progression: buildProgression(f, ctx).progression } : {}),
  };
}

/** Poner una estructura en un ejercicio → los cambios para `updateExerciseParams`. */
export function applyStructure(exConfig, def, s) {
  const rx  = resolveRx(exConfig, def);
  const own = splitRows(rx.rows);
  // Con otra medida (reps ↔ tiempo) solo valen cuántas series son y el descanso.
  const same = s.measure === rx.measure;
  let rows = splitRows(s.rows).map((r, i) => (same ? r : own[Math.min(i, own.length - 1)]));
  if (!typed(rx)) rows = rows.map(asNormal);
  return {
    ...updatesFor(exConfig, def, rx, {
      rows, mode: !typed(rx) ? 'prog' : same ? s.mode : rx.mode, betweenSets: same ? s.betweenSets : rx.betweenSets,
    }),
    restSec: s.restSec,
    ...(s.warmup !== undefined && typed(rx) ? { warmup: s.warmup } : {}),
  };
}

/**
 * Copiar solo la forma de programar y su regla: las series y las reps se quedan.
 * null = ahí no cabe (% o RPE en un ejercicio de tiempo o sin peso).
 */
export function copyProgram(exConfig, def, src, srcDef) {
  const rx = resolveRx(exConfig, def), from = resolveRx(src, srcDef);
  if (from.mode !== 'prog' && !typed(rx)) return null;
  const { step, targetRpe, how, ...rule } = formOf(src, srcDef, from).form; // eslint-disable-line no-unused-vars
  let rows = rx.rows;
  if (from.mode !== rx.mode) {
    rows = switchMode(rows, from.mode);
    // Sin su peso a mano, un % con el que salgan sus reps (como mucho el 75 de partida).
    if (from.mode === 'pct') rows = rows.map((r) => (isDerived(r, 'pct') ? r : { ...r, pct: pctForReps({ reps: loOf(r.target), from: r.pct }) }));
  }
  return updatesFor(exConfig, def, rx, { rows, mode: from.mode, betweenSets: from.betweenSets, rule });
}

/** Las que ya se usan en esas sesiones, de más a menos: `[{ s, n }]`, sin repetir ni la de clave `skip`. */
export function structuresIn(templates, lib, skip) {
  const byKey = new Map();
  for (const ex of templates.flatMap((tpl) => tpl?.exercises ?? [])) {
    const s = structureOf(ex, lib[ex.exerciseId]);
    const key = structureKey(s);
    if (key !== skip) byKey.set(key, { s, n: (byKey.get(key)?.n ?? 0) + 1 });
  }
  return [...byKey.values()].sort((a, b) => b.n - a.n);
}
