/**
 * Progression logic v3 (docs/specs/P12-progresion-clara.md §4; forma por filas,
 * P24 §4.1, §9).
 *
 * El motor lee la forma nueva del ejercicio (`rx.js`): `mode` 'prog' | 'pct' |
 * 'rpe' y, en 'prog', `progression: { up, goalFloor?, evaluation, increment, down }`:
 *
 *   up  'weight' → «Peso · por reglas»: todas las series llegan a la meta (el
 *                  máximo del rango, o el mínimo con `goalFloor`) → sube el peso;
 *                  un fallo grande o el segundo seguido → baja un 10 % (P18 §3).
 *                  Con medida Tiempo, lo mismo en segundos
 *       'reps'   → la meta es el total de reps + el salto por serie (P18 §4)
 *       'time'   → ídem en segundos
 *       'none'   → sin chip (lo decide el usuario)
 *
 *   evaluation: {
 *     mode:   'all_complete' | 'part' | 'rpe'    // UI: Todas · La mayoría · RPE máx.
 *     need:   2      // 'part': series que tienen que llegar a la meta (ausente: la mayoría)
 *     maxRpe: 8      // 'rpe': sube solo si ninguna serie pasa de maxRpe (la más dura)
 *     times:  1      // Peso: sesiones seguidas cumpliendo antes de subir (P22). 1, 2 o 3
 *   }
 *   increment: { type: 'fixed' | 'pct', value: 2.5, pct: 5 }
 *   down: 'never' | null    // solo Peso. 'never' = mantener siempre
 *
 * `mode` 'rpe': el peso de cada fila sale del 1RM y el RPE de la fila (§9.3);
 * 'pct': del % de la fila y el 1RM de referencia (§9.2). `deload` (lo escribe
 * `applyRx` en una etapa de descarga) suspende la progresión con un chip que
 * dice que hay que mantener: sin chip, el cliente sube el peso igual.
 *
 * Lo guardado en la forma vieja (`type`, `hold`, `progressionModel`…) lo
 * traduce `migrateExConfig`; un `stepped`, un `pctThreshold` o un `{ fails }`
 * antiguos se leen aquí como su equivalente.
 */

import { roundToStep, addStep, stepKg, snapKg, LB_PER_STEP_KG } from './weightGrid';
import { epley1RM, workingRm, kgForRpe, startKg, weightForReps } from './oneRm';
import { isBodyweight } from './trainingLoad';
import { loOf, hiOf, isPlus, derivedKgs } from './editorRows';
import { exSets, inputTypeOf, logExRx, migrateDefProgression, migrateExConfig, resolveRx, setsGiven } from './rx';

// ── Public constants ──────────────────────────────────────────────────────────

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

// El `progressionModel` de la librería → qué sube. `fixed` es «Fija»
// (P10-effort-progression.md §3.1); `submax` ya no se escribe: se lee como Fija.
export const LEGACY_REVERSE_MAP = {
  double_progression: 'weight',
  time_progression:   'time',
  fixed:              'none',
  submax:             'none',
};

/**
 * El salto por defecto según lo que sube (`up`): 1 rep, 5 s o el escalón de peso
 * (`step`, o el `weightStep` de la librería si no se da). Antes era siempre el
 * `weightStep`, así que «Reps» subía de 3 en 3 (2,5 redondeado) y «Tiempo» de
 * 2,5 s (P52).
 */
export function defaultIncrement(up, def, step) {
  if (up === 'reps') return 1;
  if (up === 'time') return 5;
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
 * El escalón de peso del ejercicio: el suyo, el de la librería o 2,5 (§9.6).
 * El mismo para todo: subida, −10 %, % 1RM y RPE. En RPE el de la librería
 * es como mucho 2,5: a 5 kg un punto de RPE no movía el peso por debajo de
 * ~90 kg (QA P48, P54.3). El que pones tú en el ejercicio se respeta.
 */
function resolveStep(ec, d, rpe) {
  if (ec.weightStep > 0) return ec.weightStep;
  const lib = d.weightStep > 0 ? d.weightStep : 2.5;
  return rpe ? Math.min(lib, 2.5) : lib;
}

/**
 * La progresión resuelta de un ejercicio, sin huecos: `mode` ('prog' | 'pct' |
 * 'rpe'), `up` (en RPE siempre 'weight'), `deload`, `direction`, `step`,
 * `evaluation`, `increment`, `down` y `targetRpe` (el RPE de la primera fila).
 * Acepta la forma vieja (la migra). Prioridad: la de la plantilla > la del `def`
 * (el alta de un ejercicio propio, §12) > el `progressionModel` de la librería.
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
  const ec = migrateExConfig(exConfig ?? {}, def);
  const d  = def ?? {};
  // Un ejercicio propio guarda su progresión entera en el `def` (P65): vale
  // mientras la plantilla no tenga la suya (el modo RPE ya es una).
  const dp  = migrateDefProgression(d).progression;
  const own = !!ec.progression?.up || ec.mode === 'rpe';
  const p   = own ? ec.progression ?? {} : dp?.up ? dp : null;
  const rpe = own ? ec.mode === 'rpe' : p?.mode === 'rpe';
  // La dirección es del ejercicio (asistido = baja), no un ajuste: el
  // editor guardaba siempre 'increase' y una asistida editada pedía MÁS
  // asistencia (P52). `p.direction` solo cuenta si el ejercicio ya no existe.
  const direction = d.progressionDirection ?? p?.direction ?? 'increase';
  let up = rpe ? 'weight' : p ? p.up : LEGACY_REVERSE_MAP[d.progressionModel ?? 'double_progression'] ?? 'weight';
  // Sin progresión guardada, lo típico del ejercicio: los de peso corporal que
  // la librería no lastra vienen en Peso y proponían kilos; por defecto suben
  // reps (§5.3-bis). Elegir Peso en la hoja se respeta. Los asistidos no
  // cambian. Se mira el `def` original: `{}` de `def ?? {}` pasaría por peso
  // corporal.
  if (!p && up === 'weight' && direction === 'increase' && typicallyReps(def)) up = 'reps';
  const step = resolveStep(ec, d, rpe);

  const ev   = p?.evaluation ?? {};
  const mode = ev.mode === 'pct' ? 'part' : (EVALUATION_MODES.includes(ev.mode) ? ev.mode : 'all_complete');
  const sets = exSets(ec);
  // Un `need` o un `pctThreshold` guardados se respetan. Sin ellos, la mayoría
  // simple se cuenta con las series de la sesión que se juzga (`judgeSets`, A2).
  // `- 1e-9`: 0,7 · 10 da 7,000…01 y el techo lo subiría a 8.
  const need = ev.need ?? (ev.pctThreshold != null
    ? Math.max(1, Math.ceil(ev.pctThreshold * sets - 1e-9))
    : undefined);

  const inc = p?.increment ?? {};
  return {
    mode: ec.mode === 'pct' ? 'pct' : rpe ? 'rpe' : 'prog',
    up,
    direction,
    step,
    evaluation: { mode, ...(need != null ? { need } : {}), maxRpe: ev.maxRpe ?? 8, ...(ev.times === 2 || ev.times === 3 ? { times: ev.times } : {}) },
    increment: {
      type:  inc.type === 'pct' ? 'pct' : 'fixed',
      value: (inc.type === 'stepped' ? inc.steps?.[0]?.value : undefined) ?? inc.value ?? defaultIncrement(up, d, step),
      pct:   inc.pct ?? 5,
    },
    down:       p?.down ?? null,
    // El RPE del peso de partida: sin peso anterior para las reps de hoy (P25-03).
    startRpe:   p?.startRpe ?? 8,
    targetRpe:  (own ? ec.rows[0]?.rpe : p?.targetRpe) ?? 8,
    // La descarga la escribe `applyRx` con la progresión: sin la suya, no hay.
    deload:     own && !!ec.deload,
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
    return step ? Math.max(step, Math.round(raw / stepKg(step)) * step) : Math.max(1, Math.round(raw));
  }
  return incrConfig.value ?? step ?? 1;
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


/**
 * Bajar (P18 §3.3): −10 % redondeado al escalón y como mínimo un escalón
 * (100 → 90 · 39 → 35 · 10 → 7,5). En una asistida, +10 % de ayuda.
 */
export function stepDown(w, step, assist = false) {
  return assist ? Math.max(roundToStep(w * 1.1, step), addStep(w, step))
    : Math.max(0, Math.min(roundToStep(w * 0.9, step), addStep(w, -step)));
}

/**
 * Una sesión en números (P18 §3.1-3.2, por filas: P24 §9.1). Cada serie se juzga
 * contra el objetivo de SU fila (`s.row`; sin él, por posición). `rows` =
 * [{ sets, floor, goal }]. Un valor por cada serie apuntada; ✓ sin número cuenta
 * como la meta (confirmó que la hizo). Una de las que se piden que no se hizo
 * impide subir, pero no es un fallo: saltarse una serie no baja el peso.
 * `wRows` = el mayor peso hecho en cada fila; `w`, el de la primera.
 * Fila con RPE objetivo (`rpeT`, P24-17 §20.4): llegar a las reps pasándose de
 * ese RPE es «cumplida pero dura» (`rpeOver`): no sube y no es fallo.
 */
function judgeSets(ev, sets, { rows, timed }) {
  const key = timed ? 'time' : 'reps';
  const exp = rows.flatMap((r, row) => Array.from({ length: r.sets }, () => row));
  const n = exp.length;
  const items = loggedSets(sets).map((s, i) => {
    const row = s.row != null && rows[s.row] ? s.row : exp[Math.min(i, n - 1)] ?? 0;
    const { floor, goal, rpeT } = rows[row];
    const v = parseFloat(s[key]) || 0;
    return { row, floor, goal, rpeT, sRpe: parseFloat(s.rpe) || 0, v: v > 0 ? v : (s.done ? goal : 0), weight: snapKg(parseFloat(s.weight) || 0) };
  });
  const vals = items.slice(0, n);
  const atGoal = vals.filter((x) => x.v >= x.goal).length;
  // La mayoría (§3.1: 2 de 3, 3 de 4, 3 de 5), de SUS series; con rango, además ninguna serie bajo el mínimo.
  const need = Math.min(Math.max(ev.need ?? Math.floor(n / 2) + 1, 1), n);
  const reached = ev.mode === 'part'
    ? atGoal >= need && vals.every((x) => x.goal === x.floor || x.v >= x.floor)
    : atGoal === n;
  const rpe = ev.mode === 'rpe' ? maxRpeOf(loggedSets(sets)) : null;
  const evOver = rpe != null && rpe > ev.maxRpe;
  // Sin RPE apuntado se juzga solo por las reps.
  const hard = vals.find((x) => x.rpeT > 0 && x.v >= x.goal && x.sRpe > x.rpeT);
  const rpeOver = evOver || !!hard;
  const missing = vals.reduce((a, x) => a + Math.max(0, x.floor - x.v), 0);
  const floorSum = rows.reduce((a, r) => a + r.floor * r.sets, 0);
  const wRows = rows.map((_, r) => Math.max(0, ...items.filter((x) => x.row === r).map((x) => x.weight)));
  return {
    w: wRows[0], wRows,
    total: vals.reduce((a, x) => a + x.v, 0),
    up: reached && !rpeOver,
    rpeOver: reached && rpeOver,
    rpe: evOver || !hard ? rpe : hard.sRpe, maxRpe: evOver || !hard ? ev.maxRpe : hard.rpeT,
    missing, need, atGoal,
    big: floorSum > 0 && missing / floorSum > BIG_FAIL,
  };
}

/** La evaluación con sus valores por defecto (`need` = la mayoría simple, `maxRpe` 8). */
function normEval(ev, n) {
  const mode = EVALUATION_MODES.includes(ev?.mode) ? ev.mode : 'all_complete';
  return { mode, need: ev?.need ?? Math.floor(n / 2) + 1, maxRpe: ev?.maxRpe ?? 8 };
}

/** Los objetivos por fila de lo que pedía un entreno (su `rx` compacta): `{ rows: [{ sets, floor, goal }], timed }`. */
function rowsOfRx(lrx, today) {
  const lrows = lrx?.rows ?? [];
  const timed = lrx?.measure ? lrx.measure === 'time' : today.timed;
  const t0 = today.rows[0];
  const bd = (target, plus = false) => {
    if (target == null) return { floor: t0.floor, goal: t0.goal };
    const [lo, hi] = Array.isArray(target) ? target : [target, target];
    return { floor: lo, goal: plus || lrx.goalFloor ? lo : hi };
  };
  // «8+» (P24-17): suelo y meta son las reps mínimas; el RPE objetivo de cada fila, si lo pedía.
  const rpeT = (r) => (lrx.rpe === 'target' && r.rpe > 0 ? { rpeT: r.rpe } : {});
  if (lrows.length && lrows.every((r) => r.sets > 0)) {
    return { timed, rows: lrows.map((r) => ({ sets: r.sets, ...bd(r.target, isPlus(r)), ...rpeT(r) })) };
  }
  return { timed, rows: [{ sets: today.rows.reduce((a, r) => a + r.sets, 0), ...bd(lrows[0]?.target) }] };
}

/**
 * «¿Cumplió?» (P24 §9.5): un ejercicio de un entreno (`logEx` del workoutLog)
 * juzgado contra SU `rx`, no contra la de hoy: cada serie contra el objetivo de
 * su fila, todas / la mayoría, freno de RPE y fallo grande (P18). Es la única
 * que dice «cumplió»: el motor, el 1RM fijo del % y lo que venga la usan.
 *
 * `evaluation` (opcional): la regla con la que juzgar; sin ella, la que guardó
 * el entreno (el motor pasa la de hoy, que es lo que el programa pide ahora).
 *
 * @returns {{ met: boolean, partial: boolean, failedBig: boolean, reason: string }}
 *   - met: cumplió la regla;
 *   - partial: no cumplió pero llegó a la meta en alguna serie;
 *   - failedBig: fallo grande (P18 §3.2);
 *   - reason: 'met' | 'rpe' (cumplió pero pasó el freno) | 'bigFail' | 'missing' | 'range'.
 */
export function sessionMet(logEx, { evaluation } = {}) {
  const sets = loggedSets(logEx?.sets);
  const lrx = logExRx(logEx);
  const flat = { timed: lrx.measure === 'time', rows: [{ sets: sets.length || 1, floor: 0, goal: 0 }] };
  const j = rowsOfRx(lrx, flat);
  const ev = normEval(evaluation ?? lrx.evaluation, j.rows.reduce((a, r) => a + r.sets, 0));
  const cur = judgeSets(ev, sets, j);
  return {
    met: cur.up,
    partial: !cur.up && cur.atGoal > 0,
    failedBig: cur.big,
    reason: cur.up ? 'met' : cur.rpeOver ? 'rpe' : cur.big ? 'bigFail' : cur.missing > 0 ? 'missing' : 'range',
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
function chipDouble(prog, doneSets, today, t, { assist = false, earlier = [], judges = null } = {}) {
  const ctx = {};
  const res = decideDouble(prog, doneSets, today, t, { assist, earlier, judges }, ctx);
  return { ...res, rows: rowsDouble(res, ctx, today, prog, assist) };
}

/**
 * El peso de cada fila (P24 §9.1): si sube, todas a la vez un `increment` desde
 * SU peso (el mayor hecho en esa fila); si baja, el −10 % a todas. La fila sin
 * historial (nueva, o más filas que la última vez) hereda el peso de la fila
 * anterior más cercana que lo tenga; sin ninguna, sin peso. La primera fila es
 * `suggestedWeight`, tal cual lo decidió el motor.
 */
function rowsDouble(res, { cur, recRows }, today, prog, assist) {
  let last = null;
  const base = today.rows.map((_, r) => { if (cur.wRows[r] > 0) last = cur.wRows[r]; return last; });
  return base.map((b, r) => {
    if (r === 0) return { kg: res.suggestedWeight ?? null };
    if (b == null) return { kg: null };
    if (res.reason === 'up') {
      const inc = computeIncrement(b, prog.increment, prog.step);
      return { kg: assist ? Math.max(0, addStep(b, -inc)) : addStep(b, inc) };
    }
    if (res.reason === 'bigFail' || res.reason === 'secondFail') return { kg: stepDown(b, prog.step, assist) };
    if (res.reason === 'lowerWeight') {
      const rec = recRows?.[r]?.kg ?? b;
      return { kg: res.type === 'down' ? stepDown(rec, prog.step, assist) : rec };
    }
    return { kg: b };
  });
}

function decideDouble(prog, doneSets, today, t, { assist, earlier, judges }, ctx) {
  const { timed } = today;
  const n = today.rows.reduce((a, r) => a + r.sets, 0);
  const { floor, goal } = today.rows[0];
  // Cada sesión se juzga contra lo que ella pedía (`judges`, P24-04); sin eso, contra lo de hoy.
  const jLast = judges?.last ?? today;
  const jEarlier = judges?.earlier ?? [];
  const judge = (sets, j = today) => judgeSets(prog.evaluation, sets, j);
  const cur = judge(doneSets, jLast);
  ctx.cur = cur;
  const [prev, prev2] = earlier.slice(0, 2).map((s, i) => judge(s, jEarlier[i] ?? today));
  const w = cur.w;
  const ev = prog.evaluation;

  // Los textos (§6): la meta para subir, dicha igual en todos los mensajes.
  const unit = (v) => (timed ? `${v} s` : v);
  const amount = (v) => (timed ? `${v} s` : t('progression.next.reps', { count: v }));
  // Lo que se pide para la próxima: la mayoría de las series de hoy.
  const need = Math.min(Math.max(ev.need ?? Math.floor(n / 2) + 1, 1), n);
  const part = ev.mode === 'part' && need < n;
  // Las cifras llevan su unidad («Llega a 15 reps»): un número suelto no se entiende.
  const goalLine = (again, repeat) => t('progression.next.goal', {
    goal: amount(goal),
    series: part ? t('progression.next.seriesPart', { need, count: n }) : t('progression.next.seriesAll', { count: n }),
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
    const before = chipDouble(prog, earlier[0], today, t, {
      assist, earlier: earlier.slice(1), judges: { last: jEarlier[0], earlier: jEarlier.slice(1) },
    });
    ctx.recRows = before.rows;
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
      suggestedWeight: assist ? Math.max(0, addStep(w, -inc)) : addStep(w, inc) };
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
    why: cur.rpeOver ? t('progression.next.rpeOver', { rpe: Math.round(cur.rpe * 10) / 10, max: cur.maxRpe }) : cap(goalLine(false)) };
}

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Las series de una sesión que cuentan: con algo apuntado o con ✓. */
const loggedSets = (sets) => (sets ?? []).filter((s) => s.done || s.weight || s.reps || s.time);

/** Los entrenos del ejercicio para `exerciseState`: los reales (`logs`) o, sin ellos, las últimas veces. */
const logsFor = (exerciseId, lastSets, earlier, logs) => logs
  ?? [lastSets, ...earlier].map((sets, i) => ({ timestamp: -i, exercises: [{ exerciseId, sets }] }));

/** El mayor peso apuntado en cada una de las `n` filas (las series sin `row` cuentan en la primera). */
const maxByRow = (sets, n) => Array.from({ length: n }, (_, r) =>
  Math.max(0, ...sets.filter((s) => (s.row ?? 0) === r).map((s) => snapKg(parseFloat(s.weight) || 0))));

/**
 * RPE (P24 §9.3, antes «Por esfuerzo»): el peso de cada fila es el que da
 * `rpe` a sus reps según el 1RM del ejercicio (`exerciseState`: el mejor Epley,
 * con RPE, de las últimas semanas, o el fijo del entrenador: `referenceRm`),
 * al escalón más cercano (`kgForRpe`). Con el estimado, sin RPE apuntado
 * en la última sesión no hay cálculo: mantiene y lo pide. La primera vez, con
 * 1RM ya hay peso; sin él, null.
 *
 * Sin cálculo (sin RPE apuntado, o más de 12 reps con las de recámara) una fila
 * mantiene su peso si pide lo mismo que la última vez. Si pide otras reps u otro RPE,
 * su peso se mueve desde lo que levantó, contando con que salió al RPE que se le
 * pedía (`moved`). `ref`: el 1RM que sale de esa cuenta, solo para esa fila.
 */
function chipEffort(rx, doneSets, t, { exerciseId, earlier, logs, at, lastRx }) {
  const prog = rx.progression;
  const { rows } = rx;
  const first = !doneSets.length;
  const maxes = maxByRow(doneSets, rows.length);
  const hold = (why, extra = {}) => ({
    effort: true, type: 'hold', icon: '→', msg: t('progression.effort_noWeight'), why: t(why),
    suggestedWeight: maxes[0] || null, suggestedTime: null, e1rm: null, raw: null, e1rmSessions: null,
    // Sin RPE no hay cálculo: la tarjeta lo dice en la línea, donde iría el 1RM.
    noRpe: why === 'progression.why_effortNoRpe',
    rows: maxes.map((kg) => ({ kg: kg || null })), ...extra,
  });
  const reps = (r) => (Array.isArray(r.target) ? r.target[0] : r.target);
  const rpeOf = (r) => r.rpe ?? prog.targetRpe;
  // La fila `i` desde lo que se hizo. Con otras filas que la última vez, por orden de serie.
  const fromLast = (r, i) => {
    const nth = rows.slice(0, i).reduce((n, x) => n + x.sets, 0);
    const j = !lastRx || lastRx.rows?.length === rows.length ? i : doneSets[Math.min(nth, doneSets.length - 1)]?.row ?? 0;
    const was = lastRx?.rows?.[j];
    const best = doneSets.filter((s) => (s.row ?? 0) === j).sort((a, b) => (parseFloat(b.weight) || 0) - (parseFloat(a.weight) || 0))[0];
    const kg = parseFloat(best?.weight) || 0;
    if (!kg || !(reps(was ?? {}) > 0)) return { kg: kg || null };
    const did = parseInt(best.reps, 10) || reps(was);
    const wasRpe = was.rpe ?? 8;
    const ref = kg * (1 + (did + 10 - (parseFloat(best.rpe) || (did < reps(was) ? 10 : wasRpe))) / 30);
    if (reps(r) === reps(was) && rpeOf(r) === wasRpe) return { kg, ref };
    return { kg: startKg(ref, reps(r), rpeOf(r), prog.step), ref, moved: true };
  };
  const holdOrMove = (why) => {
    const own = rows.map(fromLast);
    if (!own.some((r) => r.moved)) return hold(why, { rows: own });
    const kg = own[0].kg;
    return hold('progression.why_effortMoved', {
      noRpe: why === 'progression.why_effortNoRpe', rows: own, suggestedWeight: kg,
      ...(kg > maxes[0] ? { type: 'up', icon: '⬆' } : kg < maxes[0] ? { type: 'down', icon: '⬇' } : {}),
    });
  };
  const { ref: e1rm, fixed } = referenceRm(rx, logsFor(exerciseId, doneSets, earlier, logs), { exerciseId, at });
  if (first && e1rm == null) return null;
  if (e1rm == null || !(fixed || first || doneSets.some((s) => parseFloat(s.rpe) > 0))) return holdOrMove('progression.why_effortNoRpe');

  const kgs = rows.map((r) => kgForRpe(e1rm, reps(r), rpeOf(r), prog.step));
  if (kgs[0] === null) return first ? null : holdOrMove('progression.why_effortUnreliable');

  const type = first ? 'hold' : kgs[0] > maxes[0] ? 'up' : kgs[0] < maxes[0] ? 'down' : 'hold';
  const why = first || fixed ? 'why_effortRm' : { up: 'why_effortEasier', down: 'why_effortHarder', hold: 'why_effortOnTarget' }[type];
  return {
    // `effort`: la tarjeta lo rotula «Peso objetivo» sea cual sea la dirección.
    effort: true,
    type, icon: { up: '⬆', down: '⬇', hold: '→' }[type],
    ...(first ? { reason: 'start' } : {}),
    msg: t('progression.effort_noWeight'), why: t(`progression.${why}`, ...(why === 'why_effortRm' ? [{ rpe: rpeOf(rows[0]) }] : [])),
    suggestedWeight: kgs[0], suggestedTime: null,
    e1rm, oneRm: e1rm, raw: weightForReps(e1rm, reps(rows[0]), rpeOf(rows[0])), e1rmSessions: 1,
    rows: kgs.map((kg, i) => (kg === null && !first ? fromLast(rows[i], i) : { kg, ...(first ? { start: true } : {}) })),
  };
}

/**
 * El 1RM con el que se calculan los pesos de hoy (P25-02), el mismo en los tres
 * modos. `fixed`: el que puso el entrenador más su regla (P24 §19.3:
 * `upOnSuccess` como mucho cada `upEvery` semanas, `onFail`), contado en los
 * entrenos en % o RPE desde `setAt` (`sessionMet`), sin estado; manda siempre, la
 * app no lo corrige. `est`: el del ejercicio (`workingRm`); en % no baja sin fallo.
 *
 * @param {object} rx     `resolveRx(...)`
 * @param {object[]} all  los entrenos (workoutLog)
 * @returns {{ ref: number|null, exact: boolean, fixed: boolean, from: object|null, start: number|null }}
 *   exact: fijo o con RPE apuntado; si no, es una cota baja. from: la serie del estimado.
 */
export function referenceRm(rx, all, { exerciseId, at } = {}) {
  const o = rx.oneRm ?? { kind: 'est' };
  let ref;
  if (o.kind === 'fixed') {
    const from = typeof o.setAt === 'string' ? Date.parse(o.setAt) : o.setAt;
    ref = o.kg > 0 ? o.kg : null;
    // P24-16 (§19.3): recorrido por fecha desde `setAt`. Como mucho una subida por
    // periodo de `upEvery` semanas; dos no-cumplidos seguidos → `onFail`.
    if (ref && o.upOnSuccess > 0) {
      const period = (o.upEvery || 1) * 7 * 864e5;
      const runs = all.filter((e) => (from == null || e.timestamp >= from) && (at == null || e.timestamp <= at))
        .flatMap((e) => (e.exercises ?? []).filter((ex) => ex.exerciseId === exerciseId && logExRx(ex).mode !== 'prog')
          .map((ex) => ({ ts: e.timestamp, res: sessionMet(ex, { evaluation: { mode: 'all_complete' } }) })))
        .sort((a, b) => a.ts - b.ts);
      let lastUp = null;
      let streak = 0;
      for (const { ts, res } of runs) {
        if (res.met) {
          const p = Math.floor((ts - (from ?? 0)) / period);
          if (p !== lastUp) { ref += stepKg(o.upOnSuccess); lastUp = p; }
          streak = 0;
        } else if (res.reason === 'missing' || res.reason === 'bigFail') {
          // Una serie saltada no es fallar (§17.3): solo cuentan las reps por debajo.
          if (++streak < 2) continue;
          if (o.onFail === 'undo') ref = Math.max(o.kg, ref - stepKg(o.upOnSuccess));
          else if (o.onFail === 'drop') ref = roundToStep(ref * 0.9, rx.progression.step);
          streak = 0;
        } else streak = 0;
      }
    }
    return { ref, exact: true, fixed: true, from: null, start: ref };
  }
  const est = workingRm(all, exerciseId, at);
  ref = est.e1rm;
  if (rx.mode === 'pct') {
    // P24-12: la referencia solo baja si el último entreno en % falló (no por antigüedad).
    const last = all.filter((e) => at == null || e.timestamp <= at)
      .flatMap((e) => (e.exercises ?? []).filter((ex) => ex.exerciseId === exerciseId && logExRx(ex).mode === 'pct').map((ex) => ({ ex, ts: e.timestamp })))
      .sort((a, b) => b.ts - a.ts)[0];
    const res = last && sessionMet(last.ex, { evaluation: { mode: 'all_complete' } });
    const held = res && res.reason !== 'missing' && res.reason !== 'bigFail' ? logExRx(last.ex).ref : null;
    ref = Math.max(ref ?? 0, held ?? 0) || null;
  }
  // Para el peso de partida: sin RPE apuntado, `ref` cuenta esa serie como al fallo y el
  // peso salía corto. Se supone RPE 8, como en modo RPE; si no llegó a las reps, sí fue al fallo.
  const { from } = est;
  const start = est.exact || !from ? ref : from.weight * (1 + (from.reps + (from.short ? 0 : 2)) / 30);
  return { ref: ref ?? null, exact: est.exact, fixed: false, from, start: start ?? null };
}

/**
 * % 1RM (P24 §9.2): el peso de cada fila es su % del 1RM de referencia
 * (`referenceRm`), redondeado al escalón MÁS CERCANO. Sin 1RM no hay peso: lo
 * apunta el cliente.
 */
function chipPct(rx, lastSets, earlier, t, { exerciseId, logs, at }) {
  const { ref } = referenceRm(rx, logsFor(exerciseId, lastSets, earlier, logs), { exerciseId, at });
  const step = rx.progression.step;
  const rows = rx.rows.map((r) => ({
    kg: ref > 0 && r.pct > 0 ? roundToStep((ref * r.pct) / 100, step) : null,
  }));
  // La fila 1 contra la fila 1 de la última vez (A6), no contra la más pesada.
  const lastW = maxByRow(lastSets ?? [], 1)[0];
  const next = rows[0].kg;
  const type = !next || !lastW ? 'hold' : next > lastW ? 'up' : next < lastW ? 'down' : 'hold';
  return {
    pct: true, type, icon: { up: '⬆', down: '⬇', hold: '→' }[type],
    why: t(ref > 0 ? 'progression.why_pct' : 'progression.why_pctNoRm'),
    suggestedWeight: next, suggestedTime: null, oneRm: ref > 0 ? ref : null, rows,
  };
}

/**
 * «Ajustar entre series» (P24 §9.4): al apuntar la serie `setIndex` con RPE, el
 * peso de las SIGUIENTES de su fila que aún no están hechas, para llegar al RPE
 * objetivo de la fila: `kgForRpe(epley1RM(esa serie), reps, rpe objetivo, escalón)`.
 * Pura. Solo con `rx.betweenSets` y RPE objetivo en la fila; si no, `null`.
 *
 * @param {object} rx        `resolveRx(...)`
 * @param {object[]} sets    las series del ejercicio: `{ weight, reps, rpe, row, done }`
 * @param {number} setIndex  la serie recién apuntada
 * @param {number} [step]    escalón; por defecto el de la rx
 * @returns {{ kg: number, indexes: number[] } | null}
 */
export function betweenSetsKg(rx, sets, setIndex, step = rx.progression?.step ?? 2.5) {
  const cur = sets?.[setIndex];
  const row = cur?.row ?? 0;
  const target = rx?.rows?.[row];
  if (!rx?.betweenSets || !(target?.rpe > 0) || !cur) return null;
  const e1rm = epley1RM(cur.weight, cur.reps, cur.rpe);
  const reps = Array.isArray(target.target) ? target.target[0] : target.target;
  const kg = e1rm == null || !(parseFloat(cur.rpe) > 0) ? null : kgForRpe(e1rm, reps, target.rpe, step);
  if (kg == null) return null;
  const indexes = sets.flatMap((s, i) => (i > setIndex && (s.row ?? 0) === row && !s.done ? [i] : []));
  return indexes.length ? { kg, indexes } : null;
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
 * Generates a progression chip for ExerciseCard.
 *
 * @param {object}   exConfig   Template exercise config (sets, minReps, progression, …)
 * @param {object}   def        Library / custom exercise definition (fallback defaults)
 * @param {array}    lastSets   Sets logged in the last session for this exercise
 * @param {function} t          i18next translate function
 * @param {object}   [opts]     `earlier`, `lastDeload` (§6.5), `lastGoal` (P18 §4.2) y
 *                              `lastRx` / `earlierRx` (P24-04): ver `progressionHistory`.
 *                              `logs` (el workoutLog) y `at` (hoy, `Date.now()` de la
 *                              pantalla) para el 1RM del % y del RPE (P24-05); sin `logs`,
 *                              las últimas veces (`lastSets` + `earlier`) y el último entreno.
 * @returns chip object | null. `rows: [{ kg, reps?, time? }]`: el peso (y en Reps/Tiempo
 *   lo que toca en cada serie) por fila; `suggestedWeight` es el de la primera.
 */
export function getProgression(exConfig, def, lastSets, t, opts = {}) {
  const chip = rawProgression(exConfig, def, lastSets, t, opts);
  // Las filas derivadas (P24-17 §20.3) no llevan regla: su peso sale de la anterior.
  const rx = chip?.rows && resolveRx(exConfig, def);
  if (!rx?.rows.some((r) => r.type)) return chip;
  const kgs = derivedKgs(rx.rows, chip.rows.map((r) => r.kg), { step: rx.progression.step, mode: rx.mode });
  return { ...chip, rows: chip.rows.map((r, i) => ({ ...r, kg: kgs[i] })) };
}

function rawProgression(exConfig, def, lastSets, t, { earlier = [], lastGoal = null, lastRx = null, earlierRx = [], logs = null, at } = {}) {
  const rx = resolveRx(exConfig, def);
  const prog = rx.progression;
  const exerciseId = exConfig?.exerciseId;
  const doneSets = loggedSets(lastSets);
  if (prog.mode !== 'pct' && prog.up === 'none') return null;
  const ctx = { exerciseId, earlier, logs, at };
  const pct = () => chipPct(rx, lastSets, earlier, t, { exerciseId, logs, at });

  // Descarga, antes que nada: la progresión se suspende sin mirar el rendimiento.
  // Da igual lo bien que saliera la sesión — el bloque pide mantener. `reason`
  // deja el `type` en 'hold' y permite a la tarjeta pintarlo distinto. En %, el
  // peso de su % (P24-12).
  if (prog.deload && (doneSets.length || prog.mode === 'pct')) {
    if (prog.mode === 'pct') return { ...pct(), type: 'hold', icon: '→', reason: 'deload', why: t('progression.why_deload') };
    // Cada fila mantiene SU peso (A5); la primera es `suggestedWeight`.
    const maxes = maxByRow(doneSets, rx.rows.length);
    const maxW = maxes[0];
    const weightStr = maxW > 0 ? t('progression.withWeight', { kg: maxW }) : t('progression.sameWeight');
    return {
      type: 'hold', reason: 'deload', icon: '→',
      msg: t('progression.deload_hold', { weightStr }), why: t('progression.why_deload'),
      suggestedWeight: maxW || null, suggestedTime: null,
      rows: maxes.map((kg) => ({ kg: kg || null })),
    };
  }

  switch (prog.mode) {
    case 'pct': return pct();
    case 'rpe': return chipEffort(rx, doneSets, t, { ...ctx, lastRx });
    default:    return chipProg(rx, setsGiven(exConfig, def), doneSets, t, { ...ctx, lastGoal, lastRx, earlierRx });
  }
}

/**
 * Peso de partida (P25-03, §7): sin una sesión con las reps de hoy, el peso sale
 * del 1RM de referencia para llegar a `startRpe`, al escalón más cercano. Sin el
 * tope de 12 reps de `weightForReps`: aquí se baja desde un 1RM conocido, no se
 * estima uno. Solo se usa una vez; después manda la regla. `keep[i]` > 0 = la
 * fila sigue con ese peso. null si no es Peso por reps o no hay 1RM.
 */
function startChip(rx, keep, t, { exerciseId, lastSets = [], earlier = [], logs, at }) {
  const { up, direction, step, startRpe } = rx.progression;
  if (up !== 'weight' || direction === 'decrease' || rx.measure === 'time' || !rx.weighted) return null;
  const { ref: rm, start: ref } = referenceRm(rx, logsFor(exerciseId, lastSets, earlier, logs), { exerciseId, at });
  if (!(ref > 0)) return null;
  const rows = rx.rows.map((r, i) => (keep[i] > 0 ? { kg: keep[i] }
    : { kg: startKg(ref, loOf(r.target), startRpe, step), start: true, ...(ref !== rm ? { ref } : {}) }));
  return { type: 'hold', icon: '→', reason: 'start', why: t('progression.next.start', { rpe: startRpe }),
    suggestedWeight: rows[0].kg, suggestedTime: null, oneRm: ref, startRpe, rows };
}

/** Modo Progresión: sube el peso (Peso · por reglas) o el total (Reps · Tiempo). */
function chipProg(rx, given, doneSets, t, ctx) {
  const { earlier, lastGoal, lastRx, earlierRx } = ctx;
  const prog = rx.progression;
  // La primera vez solo hay peso si lo da el 1RM (peso de partida, P25-03).
  if (!doneSets.length) return startChip(rx, [], t, ctx);
  const timed = rx.measure === 'time';
  // Las filas de hoy con su suelo y su meta. Sin series ni en la sesión ni en la
  // librería, las que se hicieron. Lo guardado como `goalFloor` (reps fijas, sin
  // rango en el motor) tenía por meta el mínimo: leerlo con el máximo cambiaría
  // cuándo sube (§4.1). Tiempo + Peso (P61): lo mismo en segundos.
  const todayRows = rx.rows.map((r, i) => {
    const [lo, hi] = Array.isArray(r.target) ? r.target : [r.target, r.target];
    return {
      sets: given || i > 0 ? r.sets : doneSets.length, floor: lo, goal: isPlus(r) || rx.goalFloor ? lo : hi,
    };
  });
  const today = { timed, rows: todayRows };

  if (prog.up === 'reps' || prog.up === 'time') {
    const chip = chipVolume(prog, doneSets, given ? exSets(rx) : doneSets.length, t, { timed: prog.up === 'time', earlier, lastGoal });
    if (!chip) return chip;
    // Cada fila con su peso y lo que toca en su primera serie.
    const maxes = maxByRow(doneSets, rx.rows.length);
    let at0 = 0;
    chip.rows = rx.rows.map((r, i) => {
      const per = chip.perSet?.[at0];
      at0 += todayRows[i].sets;
      return { kg: maxes[i] || null, ...(per != null ? { [prog.up]: per } : {}) };
    });
    return chip;
  }

  // `assist`: el número es la AYUDA; la tarjeta no puede decir «Subir a 17,5»
  // cuando lo que toca es quitar ayuda (QA P52).
  const assist = prog.direction === 'decrease';
  // Cada fila de hoy busca la suya en un entreno por lo que PIDE (mínimo y meta), no por
  // su posición: con una serie por linea, cambiar S2 parte la fila y corre las demas.
  const starts = (rows) => rows.map((_, i) => rows.slice(0, i).reduce((n, r) => n + r.sets, 0));
  const match = (lrx) => {
    if (!lrx?.rows?.some((r) => r.target != null)) return todayRows.map((_, i) => i);
    const j = rowsOfRx(lrx, today);
    if (j.timed !== timed) return todayRows.map(() => -1);
    const [a, b] = [starts(todayRows), starts(j.rows)];
    return todayRows.map((r, i) => {
      const same = j.rows.map((_, k) => k).filter((k) => j.rows[k].floor === r.floor && j.rows[k].goal === r.goal);
      if (same.includes(i)) return i;
      return same.sort((x, y) => Math.abs(b[x] - a[i]) - Math.abs(b[y] - a[i]))[0] ?? -1;
    });
  };
  const all = [{ sets: doneSets, rx: lastRx }, ...earlier.map((sets, i) => ({ sets, rx: earlierRx[i] }))]
    .map((s) => ({ ...s, m: match(s.rx) }));
  const kept = all.filter((s) => s.m.some((k) => k >= 0));
  // Peso de partida desde el 1RM para las filas sin peso en `keep`.
  const fresh = (keep) => startChip(rx, keep, t, { ...ctx, lastSets: doneSets });
  if (!kept.length) {
    const start = fresh([]);
    if (start) return start;
    // Han cambiado las reps y no hay 1RM: repite el peso de la última vez, por fila (la que no lo tiene, el de la anterior).
    const maxes = maxByRow(doneSets, todayRows.length);
    let prev = null;
    const rows = maxes.map((kg) => { if (kg > 0) prev = kg; return { kg: prev }; });
    return { type: 'hold', icon: '→', reason: 'changed', why: t('progression.next.changed'),
      suggestedWeight: rows[0].kg, suggestedTime: null, rows, ...(assist ? { assist: true } : {}) };
  }
  const [first, ...rest] = kept;
  const frame = first.rx?.rows?.some((r) => r.target != null) ? rowsOfRx(first.rx, today) : today;
  const judges = lastRx || earlierRx.length
    ? { last: rowsOfRx(first.rx, today), earlier: rest.map((s) => rowsOfRx(s.rx, today)) }
    : null;
  const chip = chipDouble(prog, loggedSets(first.sets), { ...frame, timed }, t, { assist, earlier: rest.map((s) => s.sets), judges });
  // La regla juzga la sesión entera; la fila que pide otra cosa sale del 1RM (sin él, la de antes).
  const known = first.m.map((k) => chip.rows[k]?.kg ?? null);
  const start = known.some((kg) => !(kg > 0)) ? fresh(known) : null;
  let prev = known.find((kg) => kg > 0) ?? null;
  const rows = known.map((kg, i) => {
    if (!(kg > 0) && start) return start.rows[i];
    if (kg > 0) prev = kg;
    return { kg: kg ?? prev };
  });
  // `from[i]`: la fila de la última vez que hace de fila i de hoy (-1 = ninguna), si no es la misma.
  const moved = first === all[0] && first.m.some((k, i) => k !== i);
  return { ...chip, rows, suggestedWeight: rows[0].kg, ...(moved ? { from: first.m } : {}),
    ...(start ? { startRpe: start.startRpe, oneRm: start.oneRm } : {}) };
}

/**
 * EL chip de un ejercicio (P18 §2.6): la tarjeta del Workout, `saveSession` y
 * el texto para WhatsApp lo sacan de aquí, para que digan lo mismo.
 *
 * @param {object[]} recent  las últimas veces del ejercicio, la más reciente
 *   primero (`recentExerciseRefs(..., 3).map((r) => r.exercise)`)
 * @param {{ logs?: object[], at?: number }} [ctx]  el workoutLog y «hoy» para el
 *   1RM del % y del RPE (`getProgression`); la pantalla pasa `Date.now()`.
 */
export function progressionChip(exConfig, def, recent, t, ctx = {}) {
  // Reps y Tiempo no cuentan la descarga: su total no es una meta (T12 §3.1).
  // La tarjeta pasa `[lastExercise]`, que es null la primera vez.
  recent = (recent ?? []).filter(Boolean);
  const prog = resolveProgressionConfig(exConfig, def);
  if ((prog.up === 'reps' || prog.up === 'time') && !prog.deload) {
    const kept = recent.filter((ex) => !logExRx(ex).deload);
    if (kept.length) recent = kept;
  }
  try {
    return getProgression(exConfig, def, recent[0]?.sets ?? [], t, { ...progressionHistory(recent), ...ctx });
  } catch { return null; }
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
  if (prog.up === 'none') return parts ? { action: t('progression.rule.none') } : short ? '' : t('progression.rule.none');

  // La meta de la primera fila (con varias, se afina en P24-09).
  const n = exSets(rx);
  const lo = loOf(rx.rows[0].target);
  const hi = hiOf(rx.rows[0].target);

  if (prog.mode === 'rpe') {
    if (short) return t('progression.rule.effortShort', { reps: lo, rpe: prog.targetRpe });
    if (parts) return {
      action: t('progression.rule.effortAction', { reps: lo, rpe: prog.targetRpe }),
      when:   t('progression.rule.effortWhenBeat'),
    };
    return t('progression.rule.effortBeat',
      { reps: lo, rpe: prog.targetRpe });
  }

  const ev   = prog.evaluation;
  const when = ev.mode === 'part'
    ? t('progression.rule.whenPart', { need: Math.min(Math.max(ev.need ?? Math.floor(n / 2) + 1, 1), n), n })
    : ev.mode === 'rpe'
      ? t('progression.rule.whenRpe', { rpe: ev.maxRpe })
      : t('progression.rule.whenAll');

  const inc = prog.increment;
  // P22: «· 2 veces seguidas», solo en Peso y Ayuda.
  const rep = ev.times > 1 ? t('progression.rule.timesSuffix', { count: ev.times }) : '';
  if (prog.up === 'reps' || prog.up === 'time') {
    const timed = prog.up === 'time';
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
  const goal = timed ? `${rx.goalFloor ? lo : hi} s` : rx.goalFloor ? lo : hi;
  const text = inc.type === 'pct' ? `${inc.pct} %` : `${unit === 'lb' ? inc.value * LB_PER_STEP_KG : inc.value} ${unit}`;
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

  if (prog.up === 'time') {
    const times = doneSets.map((s) => s.time).filter(Boolean);
    return times.length ? times.join('/') + 's' : '—';
  }
  if (prog.up === 'none') {
    const total = doneSets.reduce((acc, s) => acc + (parseInt(s.reps) || 0), 0);
    const maxW  = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
    if (!total) return '—';
    return maxW > 0 ? `${total} reps · ${weightFmt(maxW)}` : `${total} reps tot.`;
  }
  // weight, reps
  const maxW     = Math.max(0, ...doneSets.map((s) => parseFloat(s.weight) || 0));
  const repsList = doneSets.map((s) => s.reps).filter(Boolean).join('/');
  if (maxW > 0) return `${weightFmt(maxW)} · ${repsList}`;
  if (repsList) return `${repsList} reps`;
  return '—';
}
