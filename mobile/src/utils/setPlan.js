/**
 * setPlan — el gris de cada serie: lo que el Workout sugiere en una casilla
 * vacía y lo que un ✓ sin escribir guarda.
 *
 * Spec: `docs/specs/P18-motor-progresion.md` §5 (deshace P12 §6.1, «el gris es
 * el plan»): el gris es SIEMPRE lo que hiciste en esa serie la última vez; la
 * meta la dice la línea de progresión. El objetivo del entrenador sigue ganando.
 *
 * Antes se decidía en dos sitios que se copiaban a mano (la tarjeta y el
 * guardado); si divergían, lo que se veía en gris no era lo que se guardaba.
 * Esta función pura es la única fuente. No convierte unidades: los pesos salen
 * en kg, como strings; pasarlos a lo que el usuario ve es cosa de la pantalla.
 */

import { rowOfSet } from './rx';
import { isDerived } from './editorRows';

const has = (v) => v != null && v !== '';

/** El primero que tenga valor: entrenador → última vez → nada. */
function ref(coach, last) {
  if (has(coach)) return { value: String(coach), source: 'coach' };
  if (has(last))  return { value: String(last),  source: 'last' };
  return { value: '', source: 'none' };
}

/**
 * @param {object} p
 * @param {array}  p.lastSets  series de la última sesión
 * @param {object} p.rx        `resolveRx(…, { patch })`: lo preparado (`rx.prepared`) manda en gris→azul
 * @param {number} p.index     índice de la serie
 * @param {array}  [p.kgs]     los kg de hoy por fila (`derivedKgs`): en una fila derivada
 *                             (P24-17) el gris es ese, no la última vez
 * @returns {{ weight: Ref, reps: Ref, time: Ref, rpe: Ref }}  Ref = { value, source }
 *   source: 'coach' (azul) · 'last' / 'derived' (gris) · 'none'
 */
export function planSet({ lastSets, rx, index, kgs }) {
  const last = lastSets?.[index];
  const ri = rowOfSet(rx?.rows ?? [], index);
  const row = rx?.prepared?.[ri];
  // Un objetivo en rango no es un número que proponer: se queda la última vez.
  const fixed = Array.isArray(row?.target) ? undefined : row?.target;
  const timed = rx?.measure === 'time';
  return {
    weight: kgs && isDerived(rx.rows[ri], rx.mode) && !has(row?.kg)
      ? (has(kgs[ri]) ? { value: String(kgs[ri]), source: 'derived' } : { value: '', source: 'none' })
      : ref(row?.kg, last?.weight),
    reps:   ref(timed ? undefined : fixed, last?.reps),
    time:   ref(timed ? fixed : undefined, last?.time),
    rpe:    ref(row?.rpe),
  };
}
