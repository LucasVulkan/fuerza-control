/**
 * setPlan — el gris de cada serie: lo que el Workout enseña en una casilla
 * vacía y lo que un ✓ sin escribir guarda.
 *
 * Spec: `docs/specs/P24-programar-por-filas.md` §13.4 (deshace P18 §5): el gris
 * es el OBJETIVO DE HOY de esa serie, no la última vez (esa se ve con el reloj
 * de la cabecera, `lastOfSet`). Lo preparado por el entrenador sigue ganando.
 *
 * Esta función pura es la única fuente: la tarjeta y `saveSession` la usan, así
 * que lo que se ve en gris es lo que se guarda. No convierte unidades: los pesos
 * salen en kg, como strings; pasarlos a lo que el usuario ve es cosa de la pantalla.
 */

import { rowOfSet } from './rx';
import { isDerived, isPlus, derivedKgs, nextKgs, loOf } from './editorRows';

const has = (v) => v != null && v !== '';
const none = { value: '', source: 'none' };

/**
 * La serie de la última vez que ocupa el mismo sitio que la `index` de hoy: la
 * misma posición dentro de la misma fila (arregla el 1.10 de la revisión: antes
 * iba por posición en el ejercicio). `rows` = las filas de hoy.
 */
export function lastOfSet({ lastSets, rows, index }) {
  if (!rows?.length) return lastSets?.[index];
  const ri = rowOfSet(rows, index);
  const pos = index - rows.slice(0, ri).reduce((n, r) => n + (r.sets ?? 0), 0);
  return (lastSets ?? []).filter((s) => (s.row ?? 0) === ri)[pos];
}

/**
 * Los kg de hoy por fila: lo preparado, si no lo que dice el motor, si no (fuera
 * de % 1RM) lo que se levantó la última vez en esa fila; y las filas derivadas
 * sacadas de lo levantado hoy (P24-17 §20.3). El `kgs` de `planSet`.
 *
 * @param {object} p
 * @param {object} p.rx        `resolveRx(…, { patch })`
 * @param {object} [p.chip]    `progressionChip(…)`
 * @param {array}  [p.lastSets]
 * @param {array}  [p.sets]    las series de hoy (para las derivadas)
 */
export function todayKgs({ rx, chip, lastSets, sets }) {
  const { lastKgs } = nextKgs(rx.rows, lastSets, null);
  const base = rx.rows.map((_, i) => rx.prepared?.[i]?.kg ?? chip?.rows?.[i]?.kg ?? (rx.mode === 'pct' ? null : lastKgs[i]));
  return derivedKgs(rx.rows, base, { sets, step: rx.weightStep, mode: rx.mode });
}

/**
 * @param {object} p
 * @param {array}  p.lastSets  series de la última sesión (solo para las reps de un rango)
 * @param {object} p.rx        `resolveRx(…, { patch })`: lo preparado (`rx.prepared`) va en azul
 * @param {number} p.index     índice de la serie
 * @param {array}  [p.kgs]     los kg de hoy por fila (`todayKgs`)
 * @param {array}  [p.perSet]  la meta de cada serie en Reps/Tiempo por progresión (`chip.perSet`)
 * @param {object} [p.adj]     `betweenAdj[ejercicio]`: `{ [fila]: { from, kg } }`, el peso ajustado entre series
 * @returns {{ weight: Ref, reps: Ref, time: Ref, rpe: Ref }}  Ref = { value, source, plus? }
 *   source: 'coach' (azul) · 'plan' / 'derived' (gris) · 'adj' (naranja) · 'none'
 */
export function planSet({ lastSets, rx, index, kgs, perSet, adj }) {
  const rows = rx?.rows ?? [];
  const ri = rowOfSet(rows, index);
  const row = rows[ri];
  const prep = rx?.prepared?.[ri];
  const timed = rx?.measure === 'time';

  let weight = none;
  const a = adj?.[ri];
  if (a && index > a.from) weight = { value: String(a.kg), source: 'adj' };
  else if (has(prep?.kg)) weight = { value: String(prep.kg), source: 'coach' };
  else if (has(kgs?.[ri])) weight = { value: String(kgs[ri]), source: row && isDerived(row, rx.mode) ? 'derived' : 'plan' };

  // Reps o segundos: la meta de la serie (progresión por volumen), si no el
  // objetivo fijo de la fila; con rango, lo de esa misma serie la última vez y
  // si no hay, el mínimo. Con «las que salgan», el mínimo (con `+` en pantalla).
  const prog = perSet?.[index];
  const field = timed ? 'time' : 'reps';
  let goal = none;
  if (has(prog) && !has(prep?.target)) goal = { value: String(prog), source: 'plan' };
  else if (row?.target != null) {
    const source = has(prep?.target) ? 'coach' : 'plan';
    if (!Array.isArray(row.target)) goal = { value: String(row.target), source };
    else {
      const l = lastOfSet({ lastSets, rows, index })?.[field];
      goal = { value: String(has(l) ? l : loOf(row.target)), source };
    }
    if (isPlus(row) && !timed) goal = { ...goal, plus: true };
  } else {
    const l = lastOfSet({ lastSets, rows, index })?.[field];
    if (has(l)) goal = { value: String(l), source: 'plan' };
  }

  return {
    weight,
    reps: timed ? none : goal,
    time: timed ? goal : none,
    rpe:  has(row?.rpe) ? { value: String(row.rpe), source: has(prep?.rpe) ? 'coach' : 'plan' } : none,
  };
}
