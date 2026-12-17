/**
 * Progression logic v3 (docs/specs/P12-progresion-clara.md §4).
 *
 * ── Data model ──────────────────────────────────────────────────────────────
 * Lives in exConfig.progression (template-level, per-exercise config). Tres
 * preguntas: qué sube (`type`), cuándo (`evaluation`) y cuánto (`increment`):
 *
 * {
 *   type:      'double' | 'reps' | 'time' | 'effort' | 'none'
 *     double  → «Peso · por reglas» (el nombre interno se mantiene): todas las
 *               series llegan a la meta (el máximo del rango, o las reps fijas)
 *               → sube el peso; un fallo grande o el segundo seguido → baja
 *               un 10 % (P18 §3).
 *               Con medida Tiempo, lo mismo en segundos (mínimo y máximo de tiempo)
 *     reps    → la meta es el total de reps + el salto por serie, fija hasta alcanzarla
 *     time    → ídem en segundos (los dos por total, P18 §4)
 *     effort  → reps objetivo @ targetRpe; el peso sale del e1RM de la última
 *               sesión con su RPE (P10-effort-progression.md)
 *     none    → sin chip (lo decide el usuario)
 *
 *   evaluation: {
 *     mode:   'all_complete' | 'part' | 'rpe'    // UI: Todas · La mayoría · RPE máx.
 *     need:   2      // 'part': series que tienen que llegar a la meta (ausente: la mayoría)
 *     maxRpe: 8      // 'rpe': sube solo si ninguna serie pasa de maxRpe (la más dura)
 *     times:  1      // 'double': sesiones seguidas que hay que cumplir la regla antes
 *                    // de subir (P22). 1, 2 o 3; ausente o cualquier otro valor = 1
 *   }
 *
 *   increment: { type: 'fixed' | 'pct', value: 2.5, pct: 5 }
 *
 *   down: 'never' | null
 *     Solo 'double'. 'never' = mantener siempre. Un `{ fails }` antiguo se lee
 *     como ausente: baja con las reglas de P18 §3.3.
 *
 *   targetRpe: 8                      // 'effort'
 *   effortWhen: 'beat' | 'reach'      // 'effort'; ausente → 'beat'
 *
 *   hold: null | 'deload'
 *     Suspende la progresión durante una etapa de descarga. NO oculta el chip:
 *     lo sustituye por uno que dice explícitamente que hay que mantener el
 *     peso. Sin chip, el cliente lee "esto no tiene progresión" y sube el peso
 *     igual — y la descarga no ocurre. Lo escribe `applyRx` al materializar una
 *     etapa (`stageRx.js`); no hay UI por ejercicio.
 * }
 *
 * Fuera de `progression`: `exConfig.weightStep`, el escalón de peso del
 * ejercicio (ausente → el de la librería, o 2,5), o 'exact' en Por esfuerzo
 * (el peso calculado sin redondear al escalón, §5.4-bis).
 *
 * ── Lectura de lo antiguo (sin migrar datos) ────────────────────────────────
 * `type: 'weight'` → 'double' con meta = minReps · `mode: 'pct'` +
 * `pctThreshold` → 'part' con `need = ceil(pct · series)` · `stepped` →
 * 'fixed' con su primer escalón · `minIncrement`, `seed`, `minRir` y `custom`
 * se ignoran. Sin `exConfig.progression`, `resolveProgressionConfig()` mapea el
 * `progressionModel` antiguo de la plantilla o de la librería.
 */

import { e1rmAtLeast, weightForReps } from './oneRm';
import { isBodyweight } from './trainingLoad';
import { inputTypeOf, legacyProg, legacyView, logExRx, resolveRx, setsGiven } from './rx';

// ── Public constants ──────────────────────────────────────────────────────────

export const PROGRESSION_TYPES  = ['double', 'reps', 'time', 'effort', 'none'];
export const EVALUATION_MODES   = ['all_complete', 'part', 'rpe'];
export const INCREMENT_TYPES    = ['fixed', 'pct'];

/**
 * El objetivo cuando ni la sesión ni la librería lo fijan (hay ejercicios de
 * doble progresión sin rango en la librería: paseo del granjero, paseo con
 * maleta, empuje de trineo). UNA sola fuente: el editor lo enseña, el motor
 * progresa con él y la prescripción lo pinta. Cuando cada uno tenía el suyo,
 * el editor decía «8–12, automática» y Inicio «submáx».
 */
export const DEFAULT_TARGET = { minReps: 8, maxReps: 12, minTime: 20, maxTime: 40 };

/** Maps new type names ↔ legacy progressionModel strings (for backward compat). */
export const LEGACY_TYPE_MAP = {
  double: 'double_progression',
  weight: 'double_progression',
  reps:   'double_progression',
  time:   'time_progression',
  effort: 'double_progression',
  none:   'fixed',
};

// `fixed` es el valor de librería para «Fija» (P10-effort-progression.md §3.1).
// `submax` ya no se escribe: queda para leer como Fija lo guardado antes.
export const LEGACY_REVERSE_MAP = {
  double_progression: 'double',
  time_progression:   'time',
  fixed:              'none',
  submax:             'none',
};

/**
 * El salto por defecto según lo que sube: 1 rep, 5 s o el escalón de peso
 * (`step`, o el `weightStep` de la librería si no se da). Antes era siempre el
 * `weightStep`, así que «Reps» subía de 3 en 3 (2,5 redondeado) y «Tiempo» de
 * 2,5 s (P52).
 */
export function defaultIncrement(type, def, step) {
  if (type === 'reps') return 1;
  if (type === 'time') return 5;
  return step ?? (def?.weightStep > 0 ? def.weightStep : 2.5);
}

/**
 * ¿Lo típico de este ejercicio es subir reps? Los de peso corporal que la
 * librería no lastra por defecto (`weightStep` 0: hollow, rueda, crunch…). Solo
 * decide el valor por defecto: todo ejercicio se puede lastrar si lo eliges
 * (QA P55.5). Un `def` desconocido cuenta como con carga.
 */
function typicallyReps(def) {
  return isBodyweight(def) && !(def.weightStep > 0);
}

/**
 * ¿La medida del ejercicio es tiempo? Misma lectura que el editor y la
 * prescripción: `inputType`, y sin él el modelo de progresión. Con medida
 * Tiempo, «Peso» (`double`) evalúa en segundos (P61, §8.2).
 */
export function isTimed(exConfig, def) {
  const input = inputTypeOf(exConfig, def);
  return input === 'time' || input === 'weight_time';
}

// ── resolveProgressionConfig ──────────────────────────────────────────────────

/**
 * El escalón de peso del ejercicio: el suyo, el de la librería o 2,5 (§4.1).
 * En Por esfuerzo el de la librería es como mucho 2,5: ahí es la resolución de
 * la carga, no el salto de la automática, y a 5 kg un punto de RPE (+2,8 %) no
 * movía el peso por debajo de ~90 kg (QA P48, otra vez en QA P54.3).
 */
function resolveStep(ec, d, type) {
  if (ec.weightStep > 0) return ec.weightStep;
  const lib = d.weightStep > 0 ? d.weightStep : 2.5;
  return type === 'effort' ? Math.min(lib, 2.5) : lib;
}

/**
 * Returns a fully normalized progression config (§4.1).
 * Priority: exConfig.progression > def.progression (el alta de un ejercicio propio,
 * §12) > legacy exConfig fields > def fields > defaults.
 *
 * Exported so the exercise editor can initialize its state from existing data.
 *
 * `step` y `direction` son del ejercicio, no se guardan en la plantilla:
 * `applyRx` no los escribe. Tampoco `down` si no venía guardado: ausente es
 * `null` y el chip pone el valor por defecto con las series de la sesión.
 *
 * @param {object} exConfig  Template exercise config
 * @param {object} def       Library / custom exercise definition (fallback defaults)
 * @returns {object}         Fully populated progression config
 */
export function resolveProgressionConfig(exConfig, def) {
  // La forma nueva (filas) se lee con los campos viejos que usa esta función.
  const ec = legacyView(exConfig) ?? {};
  const d  = def     ?? {};
  // Un ejercicio propio guarda su progresión entera en el `def` (P65): vale
  // mientras la plantilla no tenga la suya.
  const dp = d.progression?.up ? legacyProg(d.progression, d.progression.mode, d.progression.targetRpe) : d.progression;
  const defProg = !ec.progression?.type && dp?.type ? dp : null;
  const p  = ec.progression?.type ? ec.progression : defProg;
  // La dirección es del ejercicio (asistido = baja), no un ajuste: el
  // editor guardaba siempre 'increase' y una asistida editada pedía MÁS
  // asistencia (P52). `p.direction` solo cuenta si el ejercicio ya no existe.
  const direction = d.progressionDirection ?? p?.direction ?? 'increase';
  let type = p
    ? (p.type === 'weight' ? 'double' : p.type)
    : (LEGACY_REVERSE_MAP[ec.progressionModel ?? d.progressionModel ?? 'double_progression'] ?? 'double');
  // Sin progresión guardada, lo típico del ejercicio: los de peso corporal que
  // la librería no lastra vienen en Doble y proponían kilos; por defecto suben
  // reps (§5.3-bis). Elegir Peso en la hoja se respeta. Los asistidos no
  // cambian. Se mira el `def` original: `{}` de `def ?? {}` pasaría por peso
  // corporal.
  if (!p && type === 'double' && direction === 'increase' && typicallyReps(def)) type = 'reps';
  const step = resolveStep(ec, d, type);

  const ev   = p?.evaluation ?? {};
  const mode = ev.mode === 'pct' ? 'part' : (EVALUATION_MODES.includes(ev.mode) ? ev.mode : 'all_complete');
  const sets = ec.sets ?? d.sets ?? 3;
  // La mayoría simple (P18 §3.1: 2 de 3, 3 de 4, 3 de 5). Un `need` o un
  // `pctThreshold` guardados se respetan. `- 1e-9`: 0,7 · 10 da 7,000…01 y el
  // techo lo subiría a 8.
  const need = ev.need ?? (ev.pctThreshold != null
    ? Math.max(1, Math.ceil(ev.pctThreshold * sets - 1e-9))
    : Math.floor(sets / 2) + 1);

  const inc = p?.increment ?? {};
  return {
    type,
    direction,
    step,
    // 'exact' solo vale en Por esfuerzo; en Por reglas se lee como ausente. El
    // `step` de arriba sigue siendo un número (stageRx y defaultIncrement
    // hacen cuentas con él).
    // En un ejercicio propio, Exacto vive en el `def` junto a su progresión.
    exact: type === 'effort' && (ec.weightStep === 'exact' || (!!defProg && d.weightStep === 'exact')),
    evaluation: { mode, need, maxRpe: ev.maxRpe ?? 8, ...(ev.times === 2 || ev.times === 3 ? { times: ev.times } : {}) },
    increment: {
      type:  inc.type === 'pct' ? 'pct' : 'fixed',
      value: (inc.type === 'stepped' ? inc.steps?.[0]?.value : undefined) ?? inc.value ?? defaultIncrement(type, d, step),
      pct:   inc.pct ?? 5,
    },
    down:       p?.down ?? null,
    targetRpe:  p?.targetRpe ?? 8,
    effortWhen: p?.effortWhen ?? 'beat',
    hold:       p?.hold ?? null,
  };
}

// ── Internal helpers ──────────────────────────────────────────────────────────

/**
 * Computes the increment amount for the next step.
 *
 * `step` solo en peso (Doble, asistidos): 'pct' redondea al múltiplo de `step`
 * más cercano, nunca por debajo de él. En Reps y Tiempo (`step` null) el
 * escalón es de kilos y no aplica: entero, mínimo 1 (§4.4).
 *
 * @param {number}      currentValue  Current weight / reps / time
 * @param {object}      incrConfig    increment sub-object from the progression config
 * @param {number|null} step          Escalón de peso; null en Reps y Tiempo
 * @returns {number}
 */
function computeIncrement(currentValue, incrConfig, step) {
  if (incrConfig.type === 'pct') {
    const raw = Math.max(0, currentValue) * (incrConfig.pct / 100);
    return step ? Math.max(step, Math.round(raw / step) * step) : Math.max(1, Math.round(raw));
  }
  return incrConfig.value ?? step ?? 1;
}

/**
 * Counts sets that actually met the minimum threshold.
 *
 * A set with logged reps < minReps (or time < minTime) counts as FAILED.
 * A set marked done without entering reps/time counts as qualifying —
 * the user confirmed completion but chose not to log the numbers.
 *
 * @param {array}  doneSets Sets with any logged data
 * @param {object} targets  { minReps, minTime }
 * @returns {number}
 */
function countQualifyingSets(doneSets, targets) {
  const { minReps = 0, minTime = 0 } = targets;
  return doneSets.filter((s) => {
    const reps = parseInt(s.reps) || 0;
    const time = parseFloat(s.time) || 0;
    if (minTime > 0 && time > 0) return time >= minTime;
    if (minReps > 0 && reps > 0) return reps >= minReps;
    // No metric data entered → only the done tick confirms completion
    return !!s.done;
  }).length;
}

// El RPE de la serie más dura: una serie a RPE 9,5 no se compensa con otras a 7.
function maxRpeOf(doneSets) {
  const rpes = doneSets.map((s) => parseFloat(s.rpe)).filter((v) => v > 0);
  return rpes.length ? Math.max(...rpes) : null;
}

// ── Chip builders (one per progression type) ──────────────────────────────────

/** Un total repartido entre `n` series, con el sobrante en las primeras: 34 en 3 → 12/11/11. */
export const splitTotal = (total, n) =>
  Array.from({ length: n }, (_, i) => Math.floor(total / n) + (i < total % n ? 1 : 0));

/**
 * Reps y Tiempo (P18 §4): una meta por total. Meta = total + el salto por
 * serie; se queda fija hasta alcanzarla. Hacer menos que la meta pero no menos
 * que la sesión anterior no es fallo. Fallar = menos en total que la anterior:
 * al primero la meta sigue; al segundo seguido, meta = total de ese día + el
 * salto por serie.
 *
 * La meta depende de toda la cadena, así que viaja en el log: `lastGoal` es
 * el `goal` que la app pedía el día de la última sesión (`{ total, misses }`),
 * y el chip devuelve el `goal` de hoy, que `saveSession` guarda. Sin `goal`
 * (lo anterior a P18) la última sesión cuenta como la primera.
 */
function chipVolume(prog, doneSets, n, t, { timed = false, earlier = [], lastGoal = null } = {}) {
  const key = timed ? 'time' : 'reps';
  const sum = (sets) => loggedSets(sets).reduce((a, s) => a + (parseFloat(s[key]) || 0), 0);
  const total = sum(doneSets);
  if (!total) return null;
  const add = n * Math.max(1, Math.round(computeIncrement(total / n, prog.increment, null)));
  const prev = earlier.length ? sum(earlier[0]) : null;
  // Otro número de series que la última vez: la meta es el total escalado, sin
  // salto (la serie de más ya es la progresión) y sin mirar la cadena (T12 §3.2).
  const m = loggedSets(doneSets).length;
  const resized = m !== n;
  const goal = resized ? null : lastGoal?.total;

  let meta = goal;
  let misses = 0;
  let reason;
  if (resized) { meta = Math.round((total * n) / m); reason = 'first'; }
  else if (goal == null || total >= goal) { meta = total + add; reason = goal == null ? 'first' : 'reached'; }
  else if (prev == null || total >= prev) reason = prev != null && total > prev ? 'improving' : 'same';
  else if ((lastGoal.misses ?? 0) + 1 >= 2) { meta = total + add; reason = 'secondFail'; }
  else { misses = (lastGoal.misses ?? 0) + 1; reason = 'fail'; }

  const amount = (v) => (timed ? `${v} s` : String(v));
  return {
    type: goal == null || meta > goal ? 'up' : meta < goal ? 'down' : 'hold',
    icon: '→', reason, volume: true, timed,
    why: t(`progression.next.vol_${reason}`, { total: amount(total) }),
    goal: { total: meta, misses },
    perSet: splitTotal(meta, n),
    lastTotal: total,
    suggestedWeight: null, suggestedTime: null,
  };
}

// Fallo grande: faltan más de este tanto de las reps del mínimo, sumando las de
// todas las series (P18 §3.2). Valor de partida del prototipo; se ajusta en el visor.
export const BIG_FAIL = 0.15;

const round2 = (x) => Math.round(x * 100) / 100;

/**
 * Bajar (P18 §3.3): −10 % redondeado al escalón y como mínimo un escalón
 * (100 → 90 · 39 → 35 · 10 → 7,5). En una asistida, +10 % de ayuda.
 */
export function stepDown(w, step, assist = false) {
  const toStep = (kg) => round2(Math.round(kg / step) * step);
  return assist ? Math.max(toStep(w * 1.1), round2(w + step))
    : Math.max(0, Math.min(toStep(w * 0.9), round2(w - step)));
}

/**
 * Una sesión de «Peso · por reglas» en números (P18 §3.1-3.2). Un valor por
 * cada serie apuntada; ✓ sin número cuenta como la meta (confirmó que la
 * hizo). Una de las `n` que no se hizo impide subir, pero no es un fallo:
 * saltarse una serie no baja el peso.
 */
function judgeDouble(prog, sets, { n, floor, goal, timed }) {
  const key = timed ? 'time' : 'reps';
  const logged = loggedSets(sets);
  const vals = logged.slice(0, n).map((s) => {
    const v = parseFloat(s[key]) || 0;
    return v > 0 ? v : (s.done ? goal : 0);
  });
  const ev = prog.evaluation;
  const atGoal = vals.filter((v) => v >= goal).length;
  // La mayoría (§3.1): con rango, además ninguna serie bajo el mínimo.
  const need = Math.min(Math.max(ev.need, 1), n);
  const reached = ev.mode === 'part'
    ? atGoal >= need && (goal === floor || vals.every((v) => v >= floor))
    : atGoal === n;
  const rpe = ev.mode === 'rpe' ? maxRpeOf(logged) : null;
  const rpeOver = rpe != null && rpe > ev.maxRpe;
  const missing = vals.reduce((a, v) => a + Math.max(0, floor - v), 0);
  return {
    w: Math.max(0, ...logged.map((s) => parseFloat(s.weight) || 0)),
    total: vals.reduce((a, v) => a + v, 0),
    up: reached && !rpeOver,
    rpeOver: reached && rpeOver,
    rpe, missing, need,
    big: floor > 0 && missing / (floor * n) > BIG_FAIL,
  };
}

// Mejorar no es fallar (§3.2): un fallo leve con más reps en total que la
// anterior con el mismo peso cuenta como sesión sin fallo.
const improved = (cur, prev) => !cur.big && prev?.w === cur.w && cur.total > prev.total;
const failed = (cur, prev) => cur.missing > 0 && !improved(cur, prev);

/**
 * «Peso · por reglas» (P18 §3): sube → baja → mantener. `goal` es la meta (el
 * máximo del rango, o las reps fijas) y `floor` el suelo (`minReps`). Con medida
 * Tiempo (`timed`, P61) son los segundos. En asistidas (`assist`) el peso es la
 * ayuda: subir es quitarla y bajar, ponerla.
 *
 * `earlier` (`progressionHistory`): las sesiones anteriores, para la racha de
 * fallos y la mejora. Solo cuentan con el mismo peso: tras subir o bajar, la
 * racha empieza de cero (§3.4).
 */
function chipDouble(prog, doneSets, n, floor, goal, t, { timed = false, assist = false, earlier = [], judges = null } = {}) {
  // Cada sesión se juzga contra lo que ella pedía (`judges`, P24-04); sin eso, contra lo de hoy.
  const today = { n, floor, goal, timed };
  const jLast = judges?.last ?? today;
  const jEarlier = judges?.earlier ?? [];
  const judge = (sets, j = today) => judgeDouble(prog, sets, j);
  const cur = judge(doneSets, jLast);
  const [prev, prev2] = earlier.slice(0, 2).map((s, i) => judge(s, jEarlier[i] ?? today));
  const w = cur.w;
  const ev = prog.evaluation;

  // Los textos (§6): la meta para subir, dicha igual en todos los mensajes.
  const unit = (v) => (timed ? `${v} s` : v);
  const amount = (v) => (timed ? `${v} s` : t('progression.next.reps', { count: v }));
  const part = ev.mode === 'part' && cur.need < n;
  // Las cifras llevan su unidad («Llega a 15 reps»): un número suelto no se entiende.
  const goalLine = (again, repeat) => t('progression.next.goal', {
    goal: amount(goal),
    series: part ? t('progression.next.seriesPart', { need: cur.need, count: n }) : t('progression.next.seriesAll', { count: n }),
    extra: part && goal !== floor ? t('progression.next.extraRange', { min: amount(floor) })
      : ev.mode === 'rpe' ? t('progression.next.extraRpe', { max: ev.maxRpe }) : '',
    purpose: t(`progression.next.${assist ? 'toAssist' : repeat ? 'toUpRepeat' : again ? 'toUpAgain' : 'toUp'}`),
  });
  const missingLine = () => t('progression.next.missing', { count: cur.missing, amount: amount(cur.missing), min: unit(floor) });
  const base = { icon: '→', suggestedTime: null, ...(assist ? { assist: true } : {}) };

  // Veces seguidas (P22, solo con times > 1). `rec`: el peso que el motor recomendó
  // tras la sesión anterior; usar menos (en asistidas, más ayuda) es un fallo leve
  // que pone la cuenta a cero y vuelve a recomendar `rec`. Si la anterior también
  // fue fallo (de peso o de reps), o faltan muchas reps, baja −10 % desde `rec`
  // (salvo «Nunca baja»). Faltar reps en una sesión por debajo de `rec` no añade más
  // reglas que ese «muchas reps»: lo demás lo cubre el mantener.
  const times = ev.times;
  let rec = null;
  let prevFailed = false;
  if (times > 1 && earlier.length) {
    const before = chipDouble(prog, earlier[0], n, floor, goal, t, {
      timed, assist, earlier: earlier.slice(1), judges: { last: jEarlier[0], earlier: jEarlier.slice(1) },
    });
    rec = before.suggestedWeight;
    prevFailed = ['lowerWeight', 'fail', 'bigFail', 'secondFail'].includes(before.reason);
  }
  if (rec != null && (assist ? w > rec : w < rec)) {
    const down = (prevFailed || cur.big) && prog.down !== 'never' && rec > 0;
    return { ...base, type: down ? 'down' : 'hold', icon: down ? '⬇' : '→', reason: 'lowerWeight',
      why: t(`progression.next.${assist ? 'lowerAssist' : 'lowerWeight'}`, { weight: t('progression.withWeight', { kg: rec }) }),
      suggestedWeight: down ? stepDown(rec, prog.step, assist) : rec };
  }

  if (cur.up) {
    if (times > 1) {
      // La cuenta incluye la última sesión y sigue con las anteriores que cumplieron con el mismo peso.
      let count = 1;
      for (const [i, s] of earlier.entries()) {
        const j = judge(s, jEarlier[i] ?? today);
        if (!j.up || j.w !== w) break;
        count++;
      }
      if (count < times) {
        return { ...base, suggestedWeight: w, type: 'hold', reason: 'streak', streak: { count, of: times },
          why: t('progression.next.streak', { count, of: times, next: goalLine(false, true) }) };
      }
    }
    const inc = computeIncrement(w, prog.increment, prog.step);
    return { ...base, type: 'up', icon: '⬆', reason: 'up', why: cap(goalLine(true)),
      suggestedWeight: assist ? Math.max(0, round2(w - inc)) : round2(w + inc) };
  }
  if (cur.missing > 0 && !improved(cur, prev)) {
    const second = prev?.w === w && failed(prev, prev2);
    if ((cur.big || second) && prog.down !== 'never' && w > 0) {
      // Nunca por debajo de lo recién completado (T12 §3.4); en asistidas, al revés.
      let down = stepDown(w, prog.step, assist);
      if (prev?.up && prev.w !== w) down = assist ? (prev.w > w ? Math.min(down, prev.w) : down) : (prev.w < w ? Math.max(down, prev.w) : down);
      return { ...base, type: 'down', icon: '⬇', reason: cur.big ? 'bigFail' : 'secondFail', missing: cur.missing,
        why: cur.big ? missingLine() : t('progression.next.secondFail'), suggestedWeight: down };
    }
    return { ...base, type: 'hold', reason: 'fail', missing: cur.missing, why: missingLine(), suggestedWeight: w || null };
  }
  if (cur.missing > 0) {
    return { ...base, type: 'hold', reason: 'improving', suggestedWeight: w || null,
      why: t('progression.next.improving', { total: amount(cur.total), next: goalLine(false) }) };
  }
  return { ...base, type: 'hold', reason: cur.rpeOver ? 'rpe' : 'range', suggestedWeight: w || null,
    why: cur.rpeOver ? t('progression.next.rpeOver', { rpe: Math.round(cur.rpe * 10) / 10, max: ev.maxRpe }) : cap(goalLine(false)) };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * El 1RM de una sesión: la media de lo que dan sus series con peso, reps y RPE
 * (cota baja por serie, `e1rmAtLeast`: una serie fácil sube el peso, nunca lo
 * baja ni se descarta, QA P48). `null` si ninguna lo da.
 */
function sessionE1rm(sets) {
  const v = sets.map((s) => e1rmAtLeast(s.weight, s.reps, s.rpe)).filter((x) => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
}

/** Las series de una sesión que cuentan: con algo apuntado o con ✓. */
const loggedSets = (sets) => (sets ?? []).filter((s) => s.done || s.weight || s.reps || s.time);

/**
 * Por esfuerzo (P10-effort-progression.md §4.2): el e1RM es la media del de cada
 * sesión (§6.5: las tres últimas con RPE, no solo la última; un error de medio
 * punto al apuntar el RPE ya movía el peso más que un escalón); el peso
 * siguiente, el que da `targetRpe` a las reps objetivo, redondeado al escalón
 * del ejercicio (`step`).
 *
 * `history.earlier`: series de las sesiones anteriores a la última, ya sin las
 * de descarga, de más reciente a más antigua. `history.lastDeload`: la última
 * fue de descarga (series fáciles, la estimación menos fiable): no cuenta, y el
 * 1RM sale de las anteriores. La última que NO es de descarga y no da 1RM sigue
 * siendo «apunta el RPE»: la media no sustituye a apuntarlo.
 *
 * `effortWhen: 'reach'` (§4.4): si el cálculo deja el peso igual y todas las
 * series llegaron a las reps objetivo, sube un escalón.
 */
function chipEffort(prog, doneSets, n, targetReps, t, { earlier = [], lastDeload = false } = {}) {
  const maxW = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
  const keep = (why) => ({
    effort: true, type: 'hold', icon: '→', msg: t('progression.effort_noWeight'), why: t(why),
    suggestedWeight: maxW || null, suggestedTime: null, e1rm: null, raw: null, e1rmSessions: null,
    // Sin RPE no hay cálculo: la tarjeta lo dice en la línea, donde iría el 1RM.
    noRpe: why === 'progression.why_effortNoRpe',
  });

  const lastE1rm = sessionE1rm(doneSets);
  if (lastE1rm === null && !lastDeload) return keep('progression.why_effortNoRpe');

  const sessions = [lastDeload ? null : lastE1rm, ...earlier.map((s) => sessionE1rm(loggedSets(s)))]
    .filter((v) => v !== null)
    .slice(0, 3);
  if (!sessions.length) return keep('progression.why_effortNoRpe');

  const e1rm = sessions.reduce((a, b) => a + b, 0) / sessions.length;
  const raw  = weightForReps(e1rm, targetReps, prog.targetRpe);
  if (raw === null) return keep('progression.why_effortUnreliable');

  // Exacto (§5.4-bis): el cálculo tal cual, a 0,1 kg; sin escalón no hay
  // «Al llegar» que valga (el peso se mueve con cualquier cambio).
  const toWeight = (r) => (prog.exact ? Math.round(r * 10) / 10 : Math.round(r / prog.step) * prog.step);
  const next = toWeight(raw);
  const type = next > maxW ? 'up' : next < maxW ? 'down' : 'hold';

  if (!prog.exact && type === 'hold' && prog.effortWhen === 'reach'
      && countQualifyingSets(doneSets, { minReps: targetReps }) >= n) {
    return {
      effort: true, type: 'up', icon: '⬆',
      msg: t('progression.effort_noWeight'), why: t('progression.why_effortReached'),
      suggestedWeight: maxW + prog.step, suggestedTime: null, e1rm, raw, e1rmSessions: sessions.length,
    };
  }

  let why = { up: 'why_effortEasier', down: 'why_effortHarder', hold: 'why_effortOnTarget' }[type];
  // Mantiene por la media, pero la última sesión sola movería el peso (T12 §3.5).
  if (type === 'hold' && !lastDeload && lastE1rm !== null) {
    const rawLast = weightForReps(lastE1rm, targetReps, prog.targetRpe);
    if (rawLast !== null) {
      const alone = toWeight(rawLast);
      if (alone > maxW) why = 'why_effortAlmostUp';
      else if (alone < maxW) why = 'why_effortAlmostDown';
    }
  }
  return {
    // `effort`: la tarjeta lo rotula «Peso objetivo» sea cual sea la dirección.
    effort: true,
    type, icon: { up: '⬆', down: '⬇', hold: '→' }[type],
    msg: t('progression.effort_noWeight'), why: t(`progression.${why}`),
    suggestedWeight: next, suggestedTime: null, e1rm, raw, e1rmSessions: sessions.length,
  };
}

// ── Main entry point ──────────────────────────────────────────────────────────

/**
 * Las opciones de `getProgression` a partir de las últimas veces del ejercicio
 * (objetos del log, la más reciente primero: la primera es la `lastSets` de
 * hoy). Las de descarga no entran en `earlier` y la última dice si lo fue
 * (§6.5). La tarjeta y el guardado salen de aquí, para que el plan guardado sea
 * el que se ve.
 *
 * @param {object[]} recent  `recentExerciseRefs(...).map((r) => r.exercise)`
 */
export function progressionHistory(recent) {
  const [last, ...rest] = recent ?? [];
  const kept = rest.filter((ex) => !logExRx(ex).deload);
  const lastRx = last ? logExRx(last) : null;
  return {
    earlier: kept.map((ex) => ex.sets),
    lastDeload: !!lastRx?.deload,
    // Lo que la app pedía el día de la última sesión en Reps y Tiempo (P18 §4.2).
    lastGoal: lastRx?.goal ?? null,
    // Lo que pedía cada sesión (P24-04): con eso se juzga, no con lo de hoy.
    lastRx,
    earlierRx: kept.map(logExRx),
  };
}

/**
 * Lo que pedía un entreno (su `rx` guardada), para juzgarlo: series, suelo y
 * meta de su primera fila (hoy hay una). Lo que su rx no dice —un entreno sin
 * objetivo guardado— sale de hoy (`today`).
 */
function judgedBy(lrx, today) {
  const rows = lrx?.rows ?? [];
  const n = rows.length && rows.every((r) => r.sets > 0) ? rows.reduce((a, r) => a + r.sets, 0) : today.n;
  const timed = lrx?.measure ? lrx.measure === 'time' : today.timed;
  const tgt = rows[0]?.target;
  if (tgt == null) return { ...today, n, timed };
  const [lo, hi] = Array.isArray(tgt) ? tgt : [tgt, tgt];
  return { n, timed, floor: lo, goal: lrx.goalFloor ? lo : hi };
}

/**
 * Generates a progression chip for ExerciseCard.
 *
 * @param {object}   exConfig   Template exercise config (sets, minReps, progression, …)
 * @param {object}   def        Library / custom exercise definition (fallback defaults)
 * @param {array}    lastSets   Sets logged in the last session for this exercise
 * @param {function} t          i18next translate function
 * @param {object}   [opts]     `earlier`, `lastDeload` (§6.5), `lastGoal` (P18 §4.2) y
 *                              `lastRx` / `earlierRx` (P24-04): ver `progressionHistory`.
 * @returns chip object | null
 */
export function getProgression(exConfig, def, lastSets, t, { earlier = [], lastDeload = false, lastGoal = null, lastRx = null, earlierRx = [] } = {}) {
  if (!lastSets?.length) return null;

  const doneSets = lastSets.filter((s) => s.done || s.weight || s.reps || s.time);
  if (!doneSets.length) return null;

  const rx = resolveRx(exConfig, def);
  const prog = rx.progression;
  if (prog.type === 'none') return null;

  const { minReps, maxReps, minTime, maxTime } = rx;
  // Sin series ni en la sesión ni en la librería, las que se hicieron.
  const totalSets = setsGiven(exConfig, def) ? rx.sets : doneSets.length;

  // Descarga: la progresión se suspende ANTES de mirar el rendimiento. Da igual
  // lo bien que saliera la sesión — el bloque pide mantener. `reason` deja el
  // `type` intacto ('hold') para todo el que ya consuma el chip, y permite a la
  // tarjeta pintarlo distinto de un mantenimiento normal.
  if (prog.hold === 'deload') {
    const maxW = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
    const weightStr = maxW > 0 ? t('progression.withWeight', { kg: maxW }) : t('progression.sameWeight');
    return {
      type: 'hold', reason: 'deload', icon: '→',
      msg: t('progression.deload_hold', { weightStr }), why: t('progression.why_deload'),
      suggestedWeight: maxW || null, suggestedTime: null,
    };
  }

  if (prog.type === 'effort') {
    return chipEffort(prog, doneSets, totalSets, minReps, t, { earlier, lastDeload });
  }

  if (prog.type === 'reps' || prog.type === 'time') {
    return chipVolume(prog, doneSets, totalSets, t, { timed: prog.type === 'time', earlier, lastGoal });
  }

  // Lo guardado como `type: 'weight'` (reps fijas, sin rango en el motor) tenía
  // por meta el mínimo: leerlo con `maxReps` cambiaría cuándo sube (§4.1).
  // Tiempo + Peso (P61): la misma doble progresión sobre segundos.
  const timed = rx.measure === 'time';
  const floor = timed ? minTime : minReps;
  const goal  = rx.goalFloor ? floor : (timed ? maxTime : maxReps);

  // `assist`: el número es la AYUDA; la tarjeta no puede decir «Subir a 17,5»
  // cuando lo que toca es quitar ayuda (QA P52).
  const judges = lastRx || earlierRx.length
    ? { last: judgedBy(lastRx, { n: totalSets, floor, goal, timed }), earlier: earlierRx.map((r) => judgedBy(r, { n: totalSets, floor, goal, timed })) }
    : null;
  return chipDouble(prog, doneSets, totalSets, floor, goal, t, { timed, assist: prog.direction === 'decrease', earlier, judges });
}

/**
 * EL chip de un ejercicio (P18 §2.6): la tarjeta del Workout, `saveSession` y
 * el texto para WhatsApp lo sacan de aquí, para que digan lo mismo.
 *
 * @param {object[]} recent  las últimas veces del ejercicio, la más reciente
 *   primero (`recentExerciseRefs(..., 3).map((r) => r.exercise)`)
 */
export function progressionChip(exConfig, def, recent, t) {
  // Reps y Tiempo no cuentan la descarga: su total no es una meta (T12 §3.1).
  // La tarjeta pasa `[lastExercise]`, que es null la primera vez.
  recent = (recent ?? []).filter(Boolean);
  const prog = resolveProgressionConfig(exConfig, def);
  if ((prog.type === 'reps' || prog.type === 'time') && prog.hold !== 'deload') {
    const kept = recent.filter((ex) => !logExRx(ex).deload);
    if (kept.length) recent = kept;
  }
  const last = recent?.[0]?.sets;
  if (!last?.length) return null;
  try { return getProgression(exConfig, def, last, t, progressionHistory(recent)); }
  catch { return null; }
}

// ── progressionRule ───────────────────────────────────────────────────────────

/**
 * La regla de la progresión en una frase (§5.2): la que enseña el editor bajo
 * «Progresión» y en su Resumen, y la ficha del Workout (P56). Lee la misma
 * config resuelta que el motor, así que no puede decir otra cosa.
 *
 * `unit`: la unidad de peso que se pinta (el editor pasa la del usuario).
 *
 * @param {object} exConfig  Template exercise config
 * @param {object} def       Library / custom exercise definition
 * @param {function} t       i18next translate function
 * @param {string} [unit]
 * @param {object} [opts]
 * @param {boolean} [opts.short]  versión de una línea para la ficha del editor
 *   (QA P64): solo cuánto sube y hacia dónde; el «cuándo» y el «baja si…» se
 *   quedan en la frase larga del Resumen.
 * @returns {string}
 */
// `parts`: la regla en piezas para la ficha del Workout (U10-04) — `action` es
// lo que pasa («Sube 2,5 kg»), `when` la condición y `down` cuándo baja.
export function progressionRule(exConfig, def, t, unit = 'kg', { short = false, parts = false } = {}) {
  const rx = resolveRx(exConfig, def);
  const prog = rx.progression;
  if (prog.type === 'none') return parts ? { action: t('progression.rule.none') } : short ? '' : t('progression.rule.none');

  const { minReps, maxReps, minTime, maxTime, sets: n } = rx;

  if (prog.type === 'effort') {
    if (short) return t('progression.rule.effortShort', { reps: minReps, rpe: prog.targetRpe });
    const reach = prog.effortWhen === 'reach' && !prog.exact;
    if (parts) return {
      action: t('progression.rule.effortAction', { reps: minReps, rpe: prog.targetRpe }),
      when:   t(reach ? 'progression.rule.effortWhenReach' : 'progression.rule.effortWhenBeat'),
    };
    return t(reach ? 'progression.rule.effortReach' : 'progression.rule.effortBeat',
      { reps: minReps, rpe: prog.targetRpe });
  }

  const ev   = prog.evaluation;
  const when = ev.mode === 'part'
    ? t('progression.rule.whenPart', { need: Math.min(Math.max(ev.need, 1), n), n })
    : ev.mode === 'rpe'
      ? t('progression.rule.whenRpe', { rpe: ev.maxRpe })
      : t('progression.rule.whenAll');

  const inc = prog.increment;
  // P22: «· 2 veces seguidas», solo en Peso y Ayuda.
  const rep = ev.times > 1 ? t('progression.rule.timesSuffix', { count: ev.times }) : '';
  if (prog.type === 'reps' || prog.type === 'time') {
    const timed = prog.type === 'time';
    const text  = inc.type === 'pct' ? `${inc.pct} %`
      : timed ? `${inc.value} s` : t('progression.rule.incReps', { count: inc.value });
    const what = t(timed ? 'progression.rule.whatTime' : 'progression.rule.whatReps');
    if (short) return t('progression.rule.totalShort', { inc: text });
    // En la tarjeta y la ficha, corto: qué sube y cuándo. La explicación entera
    // (`totalUp`) va al pie de la hoja de Progresión.
    if (parts) return { action: t('progression.rule.totalAction', { inc: text }), when: t('progression.rule.totalWhen') };
    return t('progression.rule.totalUp', { inc: text, what });
  }

  // Tiempo + Peso (P61): la meta son los segundos.
  const timed = rx.measure === 'time';
  const legacy = rx.goalFloor;
  const goal = timed ? `${legacy ? minTime : maxTime} s` : legacy ? minReps : maxReps;
  const text = inc.type === 'pct' ? `${inc.pct} %` : `${inc.value} ${unit}`;
  const assist = prog.direction === 'decrease';
  if (short) {
    return t(assist ? 'progression.rule.assistShort' : 'progression.rule.weightShort', {
      inc: text,
      goal: timed ? goal : t('progression.rule.incReps', { count: goal }),
    }) + rep;
  }
  if (parts) return {
    action: t(assist ? 'progression.rule.assistAction' : 'progression.rule.weightAction', { inc: text }),
    when:   t('progression.rule.whenGoal', { when, goal: timed ? goal : t('progression.rule.incReps', { count: goal }) }) + rep,
    down:   prog.down === 'never' ? null
      : t(assist ? 'progression.rule.assistDownLine' : 'progression.rule.weightDownLine'),
  };
  const head = t(assist ? 'progression.rule.assistUp' : 'progression.rule.weightUp',
    { inc: text, when, goal: timed ? goal : t('progression.rule.incReps', { count: goal }) }) + rep;
  if (prog.down === 'never') return head;
  return head + t(assist ? 'progression.rule.assistDown' : 'progression.rule.weightDown');
}

// ── summarizeSets ─────────────────────────────────────────────────────────────

/**
 * Summarizes a completed exercise into a short display string.
 * Supports both legacy call signature (exerciseDef, doneSets, weightFmt)
 * and new signature (exConfig, def, doneSets, weightFmt).
 */
export function summarizeSets(exConfigOrDef, defOrDoneSets, doneSetsOrFmt, weightFmtArg) {
  const isLegacy = Array.isArray(defOrDoneSets);
  const exConfig = isLegacy ? exConfigOrDef : exConfigOrDef;
  const def      = isLegacy ? null          : defOrDoneSets;
  const doneSets = isLegacy ? defOrDoneSets : doneSetsOrFmt;
  const weightFmt = (isLegacy ? doneSetsOrFmt : weightFmtArg) ?? ((kg) => `${kg}kg`);

  if (!doneSets?.length) return '—';

  const prog = resolveProgressionConfig(exConfig, def);

  if (prog.type === 'time') {
    const times = doneSets.map((s) => s.time).filter(Boolean);
    return times.length ? times.join('/') + 's' : '—';
  }
  if (prog.type === 'none') {
    const total = doneSets.reduce((acc, s) => acc + (parseInt(s.reps) || 0), 0);
    const maxW  = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
    if (!total) return '—';
    return maxW > 0 ? `${total} reps · ${weightFmt(maxW)}` : `${total} reps tot.`;
  }
  // double, weight, reps
  const maxW     = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
  const repsList = doneSets.map((s) => s.reps).filter(Boolean).join('/');
  if (maxW > 0) return `${weightFmt(maxW)} · ${repsList}`;
  if (repsList) return `${repsList} reps`;
  return '—';
}
