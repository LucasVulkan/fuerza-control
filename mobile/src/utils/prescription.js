/**
 * targetLabel — la prescripción de un ejercicio en una línea: «4 × 5 reps».
 *
 * Vivía dentro de `workout/ExerciseCard.jsx` como `buildTarget`, que era el
 * único sitio que la pintaba. La Home la necesita ahora para la lista de
 * ejercicios de la sesión desplegada (docs/specs/U04-home-sesiones-plegables.md
 * §4.3), así que sale aquí entera — con todas sus ramas, que no son pocas:
 * reps, tiempo, rango min–max y unilateral, más el fallback a los
 * valores del ejercicio de la librería cuando la sesión no los fija.
 *
 * `compact` es lo único nuevo: la misma frase sin las palabras que en una lista
 * apretada se dan por supuestas («reps», «por lado») y sin los espacios del
 * `×`. Es texto para leer de un vistazo, no una ficha.
 *
 *   targetLabel(def, ex, t)                    → "4 × 5 reps"
 *   targetLabel(def, ex, t, { compact: true }) → "4×5"
 *
 * Con progresión Reps o Tiempo Qué pides guarda solo el inicio (progresion-clara
 * §4.4), no un rango: sin `today` se pinta con un «+» («3 × 8+ reps», «3 × 30+ s»,
 * «sube desde ahí»). `today` es la meta de hoy cuando hay historial a mano
 * (`{ reps }` o `{ time }`, la del chip): «3 × 9 reps». Los demás tipos no
 * cambian.
 */
import { resolveRx, setsGiven } from './rx';
import { isBodyweight } from './trainingLoad';
import { loOf, hiOf } from './editorRows';

/**
 * «RPE 8 (2 en recámara)»: el RPE es lo que el cliente apunta en su columna y
 * la recámara lo que se entiende; juntos le enseñan la equivalencia
 * (P10-effort-progression.md §5.1).
 */
export function effortLabel(rpe, t) {
  const rir = 10 - rpe;
  return rir === 0 ? t('workout.effortFailure') : t('workout.effortTarget', { rpe, count: rir });
}

export function targetLabel(def, exConfig, t, { compact = false, today = null } = {}) {
  if (!def) return '';
  // Lo que falta sale del mismo sitio que en el editor y el motor: si no, el
  // editor enseña «8–12» y aquí no hay nada que pintar.
  const { measure, rows, progression: prog } = resolveRx(exConfig, def);
  // Sin series en ninguna parte, 0 (como antes).
  const given = setsGiven(exConfig, def);
  // En compacto el «por lado» se cae: la fila no da para el matiz, y el nombre
  // del ejercicio ya suele decirlo.
  const unilateral = (!compact && def.isUnilateral)
    ? ` ${t('workout.perSide', 'por lado')}`
    : '';
  const x = compact ? '×' : ' × ';
  // Una parte por fila: «2 × 8 / 2 × 5 reps».
  const line = (f) => rows.map((r) => `${given ? r.sets : 0}${x}${f(loOf(r.target), hiOf(r.target))}`).join(' / ');

  if (measure === 'time') {
    if (prog.up === 'time') return `${line((lo) => today?.time ?? `${lo}+`)} s${unilateral}`;
    return `${line((lo, hi) => `${lo}–${hi}`)} s${unilateral}`;
  }

  // Por esfuerzo: reps objetivo (min = max) y el RPE.
  if (prog.mode === 'rpe') {
    return compact
      ? `${line((lo) => lo)} @RPE${prog.targetRpe}`
      : `${line((lo) => lo)} reps${unilateral} · ${effortLabel(prog.targetRpe, t)}`;
  }

  // reps y weight_reps (por defecto)
  const body = prog.up === 'reps'
    ? line((lo) => today?.reps ?? `${lo}+`)
    : line((lo, hi) => (lo === hi ? `${lo}` : `${lo}–${hi}`));
  return compact ? body : `${body} reps${unilateral}`;
}

/**
 * La fila «Primera vez» del Workout (P56 §6.3): sin historial no hay chip, así
 * que se lee la progresión de la config. Devuelve qué buscar y la prescripción
 * sin las series (la primera fila), como en la cabecera, o `null` si la progresión es Fija.
 *
 *   kind  'effort' (5 @ RPE 8) · 'time' (30–60 s, 30+ s) · 'bodyweight' (6–12,
 *         «haz las que puedas», sin carga sea cual sea Qué sube) · 'weight' (8–12 reps)
 */
export function firstTimeRx(def, exConfig) {
  const { progression: prog, measure, rows } = resolveRx(exConfig, def);
  if (prog.up === 'none') return null;
  const lo = loOf(rows[0].target);
  const hi = hiOf(rows[0].target);

  if (measure === 'time') {
    const v = prog.up === 'time' ? `${lo}+` : lo === hi ? `${lo}` : `${lo}–${hi}`;
    return { kind: 'time', value: `${v} s` };
  }
  if (prog.mode === 'rpe') return { kind: 'effort', value: `${lo} @ RPE ${prog.targetRpe}` };
  const range = prog.up === 'reps' ? `${lo}+` : lo === hi ? `${lo}` : `${lo}–${hi}`;
  return isBodyweight(def)
    ? { kind: 'bodyweight', value: range }
    : { kind: 'weight', value: `${range} reps` };
}

/**
 * El nombre del ejercicio en el idioma de la app, cayendo al id cuando el
 * ejercicio ya no está en la librería (un backup viejo, un personalizado
 * borrado).
 *
 * El idioma va por parámetro y no por hook para que esto siga siendo una
 * función pura: la llama tanto una pantalla como un `map` dentro de un `useMemo`.
 */
export function exerciseName(def, language, fallbackId) {
  if (!def) return fallbackId;
  return language?.startsWith('en') ? (def.nameEn ?? def.name) : def.name;
}
