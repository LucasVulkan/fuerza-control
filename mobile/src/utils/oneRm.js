/**
 * Estimated 1RM (one-rep max) helpers — Epley formula.
 *
 * e1RM = weight × (1 + reps / 30)
 *
 * Reliable up to ~10-12 reps; sets above 12 reps are ignored (the formula
 * increasingly overestimates as reps climb). All values in kg (storage unit) —
 * callers convert for display via useWeightUnit.
 */

import { sameVariant } from './variants';
import { roundToStep } from './weightGrid';

// Exportada para que la ficha de la métrica interpole el valor real en vez de
// tenerlo tecleado en el JSON de i18n (ver docs/specs/T02-metric-transparency.md §2.1).
export const MAX_RELIABLE_REPS = 12;

/**
 * e1RM for a single set, or null when not computable.
 * When RPE is provided (5–10), effective reps = reps + reps-in-reserve:
 * 100×5 @RPE8 means 2 more reps were possible → estimate as a 7-rep max.
 */
export function epley1RM(weight, reps, rpe = null) {
  const w = parseFloat(weight);
  let   r = parseInt(reps, 10);
  if (!w || w <= 0 || !r || r < 1) return null;
  const rpeNum = parseFloat(rpe);
  if (r > MAX_RELIABLE_REPS) return null;
  if (rpeNum > 0 && rpeNum <= 10) {
    // reps in reserve, con tope: cota baja, como e1rmAtLeast (T12 §4.1). Un RPE
    // por debajo de 5 cuenta como 5: muy fácil no puede bajar el 1RM (QA P48).
    r = Math.min(MAX_RELIABLE_REPS, r + (10 - Math.max(5, rpeNum)));
  }
  if (r === 1) return w;
  return w * (1 + r / 30);
}

/**
 * e1RM «como mínimo» de una serie con RPE, para la progresión por esfuerzo.
 * Donde `epley1RM` se calla, esta da una cota baja: un RPE por debajo de 5
 * cuenta como 5 (al menos 5 en recámara) y más de MAX_RELIABLE_REPS reps
 * equivalentes cuentan como MAX_RELIABLE_REPS (al menos una 12RM). Descartar
 * esas series dejaba solo las duras y el peso no subía por mucho que sobrara
 * (QA P48). null sin peso, reps o RPE.
 */
export function e1rmAtLeast(weight, reps, rpe) {
  const w = parseFloat(weight);
  const r = parseInt(reps, 10);
  const p = parseFloat(rpe);
  if (!(w > 0) || !(r >= 1) || !(p > 0)) return null;
  const eq = Math.min(MAX_RELIABLE_REPS, r + 10 - Math.min(10, Math.max(5, p)));
  return eq === 1 ? w : w * (1 + eq / 30);
}

/**
 * La inversa de `epley1RM`: el peso para hacer `reps` a `rpe` con un 1RM
 * `e1rm`. null si las reps equivalentes (reps + recámara) pasan de
 * MAX_RELIABLE_REPS. La usa la progresión por esfuerzo
 * (docs/specs/P10-effort-progression.md §2.2).
 */
export function weightForReps(e1rm, reps, rpe) {
  const r = reps + (10 - rpe);
  if (!(e1rm > 0) || r < 1 || r > MAX_RELIABLE_REPS) return null;
  return r === 1 ? e1rm : e1rm / (1 + r / 30);
}

/** Best e1RM across the sets of one logged exercise, or null. */
export function bestSetE1RM(sets) {
  let best = null;
  for (const s of sets ?? []) {
    if (!(s.done || s.weight || s.reps)) continue;
    const v = epley1RM(s.weight, s.reps, s.rpe);
    if (v !== null && (best === null || v > best)) best = v;
  }
  return best;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const E1RM_WEEKS = 4; // I01 §13.5: igual que performanceWeekly

/**
 * El estado del atleta en un ejercicio (P24 §4.3, §6): el ÚNICO 1RM de la app.
 *
 * @param {Array<{timestamp:number, date?:string, exercises:Array}>} logs  workoutLog
 * @param {string} exerciseId
 * @param {{ variant?: object, at?: number }} [opts]
 *   - `variant`: solo los entrenos hechos con esa variante (`sameVariant`).
 *     Sin `variant`, todos: una variante no separa historial (P09 §2.4); lo que
 *     lo separa es el id (ejercicio «aparte», exerciseIdentity).
 *   - `weeks`: ventana del 1RM (4). Solo Carga pasa 6 (`REF_WEEKS`), pendiente de unificar.
 *   - `at`: «hoy» (timestamp). Por defecto, el último entreno del ejercicio. La
 *     utilidad no lee el reloj: quien necesite «ahora» pasa `Date.now()`.
 * @returns {{ e1rm: number|null, from: object|null, last: object|null, best: object|null }}
 *   - from: la serie de la que sale `e1rm`: `{ weight, reps, rpe, timestamp }`, y
 *     `short` si no llegó a las reps que pedía;
 *   - e1rm: mejor Epley (con RPE) de las 4 semanas hasta `at`, incluida;
 *   - last: último entreno hasta `at`: `{ timestamp, date, rx, sets }`;
 *   - best: mejor serie hasta `at`: `{ weight, reps, rpe, e1rm, timestamp }`.
 */
export function exerciseState(logs, exerciseId, { variant, at, weeks = E1RM_WEEKS } = {}) {
  const hist = [];
  for (const entry of logs ?? []) {
    for (const ex of entry.exercises ?? []) {
      if (ex.exerciseId !== exerciseId) continue;
      if (variant !== undefined && !sameVariant(variant, ex.variant)) continue;
      const sets = (ex.sets ?? []).filter((s) => s.done || s.weight || s.reps);
      if (sets.length) hist.push({ entry, ex, sets });
    }
  }
  if (!hist.length) return { e1rm: null, last: null, best: null };
  hist.sort((a, b) => a.entry.timestamp - b.entry.timestamp);
  const today = at ?? hist[hist.length - 1].entry.timestamp;
  const upto  = hist.filter((h) => h.entry.timestamp <= today);
  if (!upto.length) return { e1rm: null, last: null, best: null };

  const since = today - weeks * WEEK_MS;
  let from = null;
  let e1rm = null;
  let exact = false;
  let best = null;
  // ¿Se quedó corta? Entonces fue al fallo, aunque no se apuntara el RPE.
  const short = (ex, s) => {
    const target = ex.rx?.rows?.[s.row ?? 0]?.target;
    return parseInt(s.reps, 10) < (Array.isArray(target) ? target[0] : target);
  };
  for (const { entry, ex, sets } of upto) {
    for (const s of sets) {
      // Tipos de fila (P24-17 §20.5): «las que salgan» es al fallo (RPE 10 si no se
      // apunta, exacto); drop set y descanso-pausa van fatigadas y no cuentan.
      const type = ex.rx?.rows?.[s.row ?? 0]?.type;
      const amrap = type === 'amrap' && !(parseFloat(s.rpe) > 0);
      const v = type === 'drop' || type === 'rp' ? null : epley1RM(s.weight, s.reps, amrap ? 10 : s.rpe);
      if (v !== null && entry.timestamp > since && (e1rm === null || v > e1rm)) {
        e1rm = v; exact = amrap || parseFloat(s.rpe) > 0;
        from = { weight: parseFloat(s.weight), reps: parseInt(s.reps, 10), rpe: parseFloat(s.rpe) || null, timestamp: entry.timestamp, ...(short(ex, s) ? { short: true } : {}) };
      }
      // El récord es lo levantado, sin RPE: lo mismo más fácil no es récord (T12 §4.3).
      const pr = epley1RM(s.weight, s.reps);
      if (pr !== null && (best === null || pr > best.e1rm)) {
        best = { weight: parseFloat(s.weight), reps: parseInt(s.reps, 10), rpe: s.rpe ?? null, e1rm: pr, timestamp: entry.timestamp };
      }
    }
  }
  const l = upto[upto.length - 1];
  return { e1rm, exact, from, best, last: { timestamp: l.entry.timestamp, date: l.entry.date, rx: l.ex.rx, sets: l.sets } };
}

/**
 * El 1RM con el que se calcula un peso (% y RPE): el de las 4 semanas hasta
 * `at` y, si en ellas no hay nada (vuelve tras un parón), el de las 4 semanas
 * que acaban en su último entreno. Sin esto, el cliente que vuelve se quedaba
 * sin peso. Progreso y Carga siguen con `exerciseState` tal cual.
 */
export function workingRm(logs, exerciseId, at) {
  const now = exerciseState(logs, exerciseId, { at });
  const s = now.e1rm != null ? now : exerciseState(logs, exerciseId);
  return { e1rm: s.e1rm ?? null, exact: !!s.exact, from: s.from ?? null };
}

export const workingE1rm = (logs, exerciseId, at) => workingRm(logs, exerciseId, at).e1rm;

/** Reps que quedaban en recámara con `kg` × `reps`, dado un 1RM (inversa de Epley). */
export function repsInReserve(e1rm, kg, reps) {
  return Math.floor(30 * (e1rm / kg - 1) + 0.25) - reps;
}

/** RPE estimado de `kg` × `reps` con ese 1RM. */
export function estRpe(e1rm, kg, reps) {
  return Math.min(10, 10 - repsInReserve(e1rm, kg, reps));
}

/** Peso de partida (P25-03): `reps` a `rpe` con ese 1RM, al escalón más cercano y sin tope de reps. */
export function startKg(e1rm, reps, rpe, step) {
  return roundToStep(e1rm / (1 + (reps + 10 - rpe) / 30), step);
}

/** `weightForReps` redondeado al escalón más cercano (hacia abajo, 47,4 se quedaba en 45: 2 puntos de RPE). */
export function kgForRpe(e1rm, reps, rpe, step) {
  const w = weightForReps(e1rm, reps, rpe);
  if (w === null) return null;
  return step > 0 ? roundToStep(w, step) : w;
}
