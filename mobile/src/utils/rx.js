/**
 * La forma de lo que pide un ejercicio (`exConfig`) y la única manera de leerla
 * (docs/specs/P24-programar-por-filas.md §4.1, §4.2, §16).
 *
 *   migrateExConfig(old, def)  forma vieja → filas (idempotente)
 *   resolveRx(exConfig, def)   rx completa; acepta las dos formas
 *
 * Forma nueva guardada: `measure`, `weighted: false` (solo si no se apunta
 * peso), `mode` 'prog'|'rpe', `rows: [{ sets, target, rpe? }]`, `rpe`
 * 'off'|'log'|'target', `progression: { up, evaluation, increment, down, … }`,
 * `deload`, `weightStep`. P24-05: ya no hay `effortWhen` ni `exact` (se descartan al migrar).
 *
 * Importa de `progression.js` y éste de aquí (ciclo): solo se llaman en tiempo
 * de ejecución, nunca al cargar el módulo.
 */
import { generateId } from './formatters';
import { DEFAULT_TARGET, LEGACY_REVERSE_MAP, resolveProgressionConfig } from './progression';

const DEFAULT_REST_SEC = 90;

/** El tipo de entrada («weight_reps»…), con la cadena de hoy cuando no hay `measure` guardado. */
export function inputTypeOf(ec, d) {
  if (ec?.measure) return ec.weighted === false ? ec.measure : `weight_${ec.measure}`;
  return ec?.inputType ?? d?.inputType
    ?? ((ec?.progressionModel ?? d?.progressionModel) === 'time_progression' ? 'time' : 'weight_reps');
}

const UP_OF = { double: 'weight', weight: 'weight', effort: 'weight', reps: 'reps', time: 'time', none: 'none' };

/** Progresión vieja `{ type, … }` → nueva `{ up, … }`. En un `def` lleva además `mode` y `targetRpe`. */
export function newProg(p, { forDef = false } = {}) {
  const rest = { ...p };
  for (const k of ['type', 'hold', 'targetRpe', 'effortWhen', 'exact']) delete rest[k];
  return {
    up: UP_OF[p.type] ?? 'weight',
    ...(p.type === 'weight' ? { goalFloor: true } : {}),
    ...(forDef ? { mode: p.type === 'effort' ? 'rpe' : 'prog', ...(p.targetRpe != null ? { targetRpe: p.targetRpe } : {}) } : {}),
    ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)),
  };
}

/** Lo contrario, para `resolveProgressionConfig` (que sigue trabajando con `type`). */
export function legacyProg(p, mode, targetRpe, hold) {
  if (!p?.up && mode !== 'rpe') return undefined;
  const rest = { ...p };
  for (const k of ['up', 'goalFloor', 'mode', 'targetRpe']) delete rest[k];
  return {
    ...rest,
    type: mode === 'rpe' ? 'effort' : p?.up === 'weight' ? (p.goalFloor ? 'weight' : 'double') : p?.up,
    ...(targetRpe != null ? { targetRpe } : {}),
    ...(hold ? { hold } : {}),
  };
}

/** La forma nueva vista con los campos viejos que lee `resolveProgressionConfig`. */
export function legacyView(ec) {
  if (!ec?.rows) return ec;
  const p = ec.progression;
  return {
    sets: sumSets(ec.rows),
    weightStep: ec.weightStep ?? undefined,
    progression: legacyProg(p, ec.mode, ec.rows[0]?.rpe, ec.deload ? 'deload' : null),
  };
}

const sumSets = (rows) => rows.reduce((n, r) => n + (r.sets ?? 0), 0);

/** Las series que pide un ejercicio de plantilla; 0 si no dice (sin librería, para listas y totales). */
export const exSets = (ex) => (ex?.rows ? sumSets(ex.rows) : ex?.sets ?? 0);

/** Cambia las series totales (forma vieja o filas; con filas, la diferencia va a la primera). */
export function setSets(ex, n) {
  if (!ex.rows) return { ...ex, sets: n };
  const [first, ...rest] = ex.rows;
  return { ...ex, rows: [{ ...first, sets: Math.max(1, first.sets + n - sumSets(ex.rows)) }, ...rest] };
}

/**
 * Cambia la primera fila de un ejercicio de una fila: sus series y/o su
 * objetivo (`lo`/`hi`; igual = fijo). Devuelve `{ rows }`, listo para
 * `updateExerciseParams`. Para los editores sencillos (constructor, ad hoc).
 */
export function rowsWith(exConfig, def, { sets, lo, hi }) {
  const [first, ...rest] = resolveRx(exConfig, def).rows;
  const target = lo == null ? first.target : (hi == null || hi === lo ? lo : [lo, hi]);
  return { rows: [{ ...first, sets: sets ?? first.sets, target }, ...rest] };
}

/**
 * La config de un ad hoc (forma nueva) como la guarda el log: lo que no es de
 * las filas, y su `rx` compacta (`logRx`). Sin filas, solo las series hechas.
 */
export function adHocLogFields(config, def, nSets = 1) {
  const { rows, ...rest } = config ?? {};
  const rx = rows ? logRx(resolveRx({ rows }, def)) : { rows: [{ sets: nSets }] };
  return { ...rest, rx, source: 'free' };
}

/** ¿Dice el ejercicio o la librería cuántas series? Si no, `resolveRx` pone 3 y algún lector prefiere otra cosa. */
export const setsGiven = (ex, def) => !!(ex?.rows || ex?.sets != null || def?.sets != null);

/** `def` de un ejercicio propio (P65) con su `progression` en la forma nueva. Idempotente. */
export function migrateDefProgression(def) {
  if (!def?.progression?.type) return def;
  return { ...def, progression: newProg(def.progression, { forDef: true }) };
}

/**
 * Forma vieja (`sets`, `minReps`…) → filas. Idempotente: con `rows` devuelve el
 * mismo objeto. Rellena con la librería y `DEFAULT_TARGET` el objetivo que la
 * vieja no traía, para que la lectura salga igual.
 */
export function migrateExConfig(old, def) {
  if (!old || old.rows) return old;
  const d = def ?? {};
  const { sets, minReps, maxReps, minTime, maxTime, inputType, trackRpe, progressionModel, progression: p, weightStep, ...rest } = old;

  // `minReps: null` con `minTime` es la marca de las plantillas de tiempo sin `inputType`.
  const nullReps = !inputType && minReps === null && minTime != null;
  const timed = nullReps || /time/.test(inputTypeOf(old, d));
  const lo = timed ? minTime ?? d.minTime ?? DEFAULT_TARGET.minTime : minReps ?? d.minReps ?? DEFAULT_TARGET.minReps;
  const hi = timed ? maxTime ?? d.maxTime ?? DEFAULT_TARGET.maxTime : maxReps ?? d.maxReps ?? DEFAULT_TARGET.maxReps;
  const effort = p?.type === 'effort';
  const row = { sets: sets ?? d.sets ?? 3, target: lo === hi ? lo : [lo, hi], ...(effort ? { rpe: p.targetRpe ?? 8 } : {}) };

  const measure = inputType ? (/time/.test(inputType) ? 'time' : 'reps')
    : nullReps || progressionModel === 'time_progression' ? 'time' : undefined;

  let progression;
  if (p?.type) progression = newProg(p);
  else {
    // `progressionModel` suelto; 'double_progression' no se guarda: sin progresión
    // guardada, el motor aplica lo típico del ejercicio (typicallyReps).
    const type = progressionModel && progressionModel !== 'double_progression' ? LEGACY_REVERSE_MAP[progressionModel] : null;
    if (type) progression = { up: UP_OF[type] };
  }

  return {
    ...rest,
    ...(measure ? { measure } : {}),
    ...(inputType === 'time' || inputType === 'reps' ? { weighted: false } : {}),
    mode: effort ? 'rpe' : 'prog',
    rows: [row],
    rpe: effort ? 'target' : trackRpe ? 'log' : 'off',
    ...(progression ? { progression } : {}),
    ...(p?.type && p.hold === 'deload' ? { deload: true } : {}),
    weightStep: weightStep > 0 ? weightStep : null,
  };
}

const mapValues = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));

/**
 * Lleva a la forma nueva todo lo que guarda o recibe el store: las plantillas
 * (`sessionTemplates`, `userPrograms` y `freeSessions` de un fichero) y los
 * ejercicios propios (`customExercises`, su `progression`). Idempotente; solo
 * devuelve las claves que hay, y deja la misma referencia donde nada cambia.
 * `lib` = librería base (los ejercicios propios del propio `state` se añaden).
 */
export function migratePersistedExConfigs(state, lib = {}) {
  const out = {};
  const custom = state.customExercises;
  if (custom) out.customExercises = mapValues(custom, migrateDefProgression);
  const defs = { ...lib, ...(out.customExercises ?? {}) };
  const tpl = (t) => {
    if (!t?.exercises?.some((e) => e && !e.rows)) return t;
    return { ...t, exercises: t.exercises.map((e) => migrateExConfig(e, defs[e?.exerciseId])) };
  };
  for (const k of ['sessionTemplates', 'userPrograms', 'freeSessions']) {
    if (state[k]) out[k] = mapValues(state[k], tpl);
  }
  return out;
}

const bounds = (target) => (Array.isArray(target) ? target : [target, target]);

// Mismo desplazamiento que `applyRx` (stageRx.js) sobre un objetivo.
export function shiftTarget(target, s) {
  const [a, b] = bounds(target);
  const lo = Math.max(1, a + s);
  const hi = Math.max(lo, b + s);
  return Array.isArray(target) ? [lo, hi] : lo;
}

const PATCH_KEYS = ['sets', 'target', 'pct', 'rpe'];
const sameVal = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// ¿Son `base` (las filas del programa al preparar) las filas de hoy?
const sameRows = (base, rows) => Array.isArray(base) && base.length === rows.length
  && rows.every((r, i) => PATCH_KEYS.every((k) => sameVal(base[i][k], r[k])));

/**
 * La prescripción completa de un ejercicio, sin huecos. Acepta la forma vieja
 * (la migra al vuelo) y la nueva.
 *
 * `stageDelta` = { setsDelta, repsShift }: la regla de etapa, sobre las filas.
 * `patch` = lo preparado para este ejercicio (§10, P24-13), la ÚLTIMA capa:
 * `rows` completas (`sets`, `target`, `kg`, `pct`, `rpe`) y `base`, las filas del
 * programa al prepararlo. Si las filas de hoy ya no son `base` (o no hay `base`),
 * se descarta (`patchDropped: true`) y valen las del programa.
 * `prepared` = por fila, lo que el parche cambia respecto a `base` (más `kg`), o null:
 * lo que es «del entrenador».
 * Los agregados (`sets`, `minReps`…) valen lo de hoy con una fila.
 */
export function resolveRx(exConfig, def, { stageDelta, patch } = {}) {
  const d = def ?? {};
  const ex = migrateExConfig(exConfig ?? {}, def);
  const inputType = inputTypeOf(ex, d);
  const timed = /time/.test(inputType);
  const measure = timed ? 'time' : 'reps';

  const libLo = timed ? d.minTime ?? DEFAULT_TARGET.minTime : d.minReps ?? DEFAULT_TARGET.minReps;
  const libHi = timed ? d.maxTime ?? DEFAULT_TARGET.maxTime : d.maxReps ?? DEFAULT_TARGET.maxReps;
  const { setsDelta = 0, repsShift = 0 } = stageDelta ?? {};
  let rows = (ex.rows?.length ? ex.rows : [{ sets: d.sets ?? 3 }]).map((r) => {
    let target = r.target ?? (libLo === libHi ? libLo : [libLo, libHi]);
    if (repsShift && !timed) target = shiftTarget(target, repsShift);
    return { ...r, sets: setsDelta ? Math.max(1, r.sets + setsDelta) : r.sets, target };
  });
  // Lo preparado, la última capa (§10, P24-13): filas enteras + `base` (las del programa al prepararlo).
  // Si las filas de hoy ya no son `base` (o no hay `base`), el parche se descarta sin borrarse.
  const patchDropped = !!patch?.rows?.length && !sameRows(patch.base, rows);
  let prepared = null;
  if (patch?.rows?.length && !patchDropped) {
    prepared = patch.rows.map((p, i) => {
      const b = patch.base[i];
      const o = {};
      for (const k of PATCH_KEYS) if (p[k] != null && (!b || !sameVal(p[k], b[k]))) o[k] = p[k];
      if (p.kg > 0) o.kg = p.kg;
      return o;
    });
    rows = patch.rows;
  }
  const [lo, hi] = bounds(rows[0].target);

  const progression = resolveProgressionConfig(ex, def);
  const rpe = ex.rpe ?? 'off';
  return {
    measure, weighted: inputType.startsWith('weight_'), inputType,
    mode: ex.mode ?? 'prog', rpe, rows, prepared, patchDropped, range: rows.some((r) => Array.isArray(r.target)),
    progression,
    weightStep: progression.step,
    restSec: ex.restSec ?? d.restSec ?? DEFAULT_REST_SEC,
    deload: progression.hold === 'deload',
    goalFloor: !!ex.progression?.goalFloor,
    oneRm: ex.oneRm ?? null,
    betweenSets: !!ex.betweenSets,
    // Agregados: con una fila, lo que leían los lectores de hoy.
    sets: sumSets(rows),
    minReps: timed ? libVal(d, 'minReps') : lo,
    maxReps: timed ? libVal(d, 'maxReps') : hi,
    minTime: timed ? lo : libVal(d, 'minTime'),
    maxTime: timed ? hi : libVal(d, 'maxTime'),
    trackRpe: rpe !== 'off',
  };
}

/** Fila (índice en `rx.rows`) a la que pertenece la serie `i`. */
export function rowOfSet(rows, i) {
  let left = i;
  for (let r = 0; r < rows.length; r++) {
    left -= rows[r].sets ?? 0;
    if (left < 0) return r;
  }
  return rows.length - 1;
}

// El objetivo de la otra medida: librería o por defecto.
const libVal = (d, k) => d[k] ?? DEFAULT_TARGET[k];

// ── Lo que guarda un entreno (P24-04, §4.4) ──────────────────────────────────

const UP_OF_TYPE = { reps: 'reps', time: 'time', none: 'none' };

/**
 * La `rx` de un ejercicio resuelta ese día, COMPACTA (el historial se sube a
 * Supabase): solo lo que hace falta para juzgar y pintar. `kgs` = el peso pedido de
 * cada fila (lo preparado manda); `ref` = el 1RM usado, solo en % y RPE; `goal` = la meta
 * total de P18 en Reps/Tiempo.
 */
export function logRx(rx, { kgs, ref, goal } = {}) {
  return {
    measure: rx.measure, mode: rx.mode, rpe: rx.rpe,
    rows: rx.rows.map((r, i) => ({
      sets: r.sets, target: r.target,
      ...(r.kg > 0 ? { kg: r.kg } : kgs?.[i] > 0 ? { kg: kgs[i] } : {}),
      ...(r.pct != null ? { pct: r.pct } : {}),
      ...(r.rpe != null ? { rpe: r.rpe } : {}),
    })),
    ...(ref > 0 && (rx.mode === 'pct' || rx.mode === 'rpe') ? { ref: Math.round(ref * 100) / 100 } : {}),
    evaluation: rx.progression.evaluation,
    up: UP_OF_TYPE[rx.progression.type] ?? 'weight',
    ...(rx.deload ? { deload: true } : {}),
    ...(goal ? { goal } : {}),
    ...(rx.goalFloor ? { goalFloor: true } : {}),
  };
}

const LEGACY_LOG_KEYS = ['totalSets', 'minReps', 'maxReps', 'minTime', 'maxTime', 'goal', 'deload'];

/** La rx de un ejercicio de un entreno viejo: una fila con lo que guardaba, `deload` y `goal`. */
function legacyLogRx(ex, fillSets = false) {
  const timed = ex.minTime != null;
  const lo = timed ? ex.minTime : ex.minReps;
  const hi = (timed ? ex.maxTime : ex.maxReps) ?? lo;
  const sets = ex.totalSets ?? (fillSets ? ex.sets?.length : undefined);
  return {
    ...(timed ? { measure: 'time' } : {}),
    mode: 'prog',
    rows: [{ ...(sets ? { sets } : {}), ...(lo != null ? { target: lo === hi ? lo : [lo, hi] } : {}) }],
    ...(ex.deload ? { deload: true } : {}),
    ...(ex.goal ? { goal: ex.goal } : {}),
  };
}

/** La rx de un ejercicio del log: la guardada o, si es de antes, la derivada de sus campos viejos. */
export const logExRx = (ex) => ex?.rx ?? legacyLogRx(ex ?? {});

/** Ejercicio de un entreno viejo → forma nueva (`rx`, `source`, `row`). Idempotente. */
export function migrateLogExercise(ex, free = false) {
  if (!ex || ex.rx) return ex;
  const rest = { ...ex };
  for (const k of LEGACY_LOG_KEYS) delete rest[k];
  return {
    ...rest,
    rx: legacyLogRx(ex, true),
    source: ex.isAdHoc || free ? 'free' : 'program',
    sets: (ex.sets ?? []).map((s) => (s.row == null ? { ...s, row: 0 } : s)),
  };
}

/** La etapa del programa que contiene esa sesión (null si ya no está). */
function stageIdOf(templateId, programs) {
  for (const p of Object.values(programs ?? {})) {
    const st = (p?.stages ?? []).find((s) => (s.days ?? []).some((d) => d.sessionTemplateId === templateId));
    if (st) return st.id ?? null;
  }
  return null;
}

/**
 * Entrada vieja del historial → forma nueva (§8.2). Idempotente: devuelve la
 * misma referencia si no cambia nada. Sin `programs` no toca `stageId`.
 */
export function migrateLogEntry(entry, programs) {
  if (!entry) return entry;
  const free = entry.free === true || entry.sessionTemplateId === '__free__';
  const stale = (entry.exercises ?? []).some((e) => !e.rx);
  const needStage = programs && !('stageId' in entry);
  if (!stale && !needStage) return entry;
  return {
    ...entry,
    ...(stale ? { exercises: entry.exercises.map((e) => migrateLogExercise(e, free)) } : {}),
    ...(needStage ? { stageId: free ? null : stageIdOf(entry.sessionTemplateId, programs) } : {}),
  };
}

/** Las etapas sin `id` reciben uno (§4.4). Idempotente; misma referencia si todas lo tienen. */
export function withStageIds(program) {
  if (!program?.stages?.some((s) => !s.id)) return program;
  return { ...program, stages: program.stages.map((s) => (s.id ? s : { ...s, id: generateId('stage') })) };
}
