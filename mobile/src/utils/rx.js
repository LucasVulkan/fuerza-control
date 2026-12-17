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
 * `deload`, `weightStep`.
 *
 * Importa de `progression.js` y éste de aquí (ciclo): solo se llaman en tiempo
 * de ejecución, nunca al cargar el módulo.
 */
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
function newProg(p, { forDef = false } = {}) {
  const rest = { ...p };
  for (const k of ['type', 'hold', 'targetRpe']) delete rest[k];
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
  for (const k of ['up', 'goalFloor', 'exact', 'mode', 'targetRpe']) delete rest[k];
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
    weightStep: p?.exact ? 'exact' : ec.weightStep ?? undefined,
    progression: legacyProg(p, ec.mode, ec.rows[0]?.rpe, ec.deload ? 'deload' : null),
  };
}

const sumSets = (rows) => rows.reduce((n, r) => n + (r.sets ?? 0), 0);

/** Las series que pide un ejercicio de plantilla; 0 si no dice (sin librería, para listas y totales). */
export const exSets = (ex) => (ex?.rows ? sumSets(ex.rows) : ex?.sets ?? 0);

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

  const timed = /time/.test(inputTypeOf(old, d));
  const lo = timed ? minTime ?? d.minTime ?? DEFAULT_TARGET.minTime : minReps ?? d.minReps ?? DEFAULT_TARGET.minReps;
  const hi = timed ? maxTime ?? d.maxTime ?? DEFAULT_TARGET.maxTime : maxReps ?? d.maxReps ?? DEFAULT_TARGET.maxReps;
  const effort = p?.type === 'effort';
  const row = { sets: sets ?? d.sets ?? 3, target: lo === hi ? lo : [lo, hi], ...(effort ? { rpe: p.targetRpe ?? 8 } : {}) };

  const measure = inputType ? (/time/.test(inputType) ? 'time' : 'reps')
    : progressionModel === 'time_progression' ? 'time' : undefined;

  let progression;
  if (p?.type) progression = newProg(p);
  else {
    // `progressionModel` suelto; 'double_progression' no se guarda: sin progresión
    // guardada, el motor aplica lo típico del ejercicio (typicallyReps).
    const type = progressionModel && progressionModel !== 'double_progression' ? LEGACY_REVERSE_MAP[progressionModel] : null;
    if (type) progression = { up: UP_OF[type] };
  }
  if (progression && effort && weightStep === 'exact') progression.exact = true;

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

const bounds = (target) => (Array.isArray(target) ? target : [target, target]);

// Mismo desplazamiento que `applyRx` (stageRx.js) sobre un objetivo.
function shiftTarget(target, s) {
  const [a, b] = bounds(target);
  const lo = Math.max(1, a + s);
  const hi = Math.max(lo, b + s);
  return Array.isArray(target) ? [lo, hi] : lo;
}

/**
 * La prescripción completa de un ejercicio, sin huecos. Acepta la forma vieja
 * (la migra al vuelo) y la nueva.
 *
 * `stageDelta` = { setsDelta, repsShift }: la regla de etapa, sobre las filas.
 * Los agregados (`sets`, `minReps`…) valen lo de hoy con una fila.
 */
export function resolveRx(exConfig, def, { stageDelta } = {}) {
  const d = def ?? {};
  const ex = migrateExConfig(exConfig ?? {}, def);
  const inputType = inputTypeOf(ex, d);
  const timed = /time/.test(inputType);
  const measure = timed ? 'time' : 'reps';

  const libLo = timed ? d.minTime ?? DEFAULT_TARGET.minTime : d.minReps ?? DEFAULT_TARGET.minReps;
  const libHi = timed ? d.maxTime ?? DEFAULT_TARGET.maxTime : d.maxReps ?? DEFAULT_TARGET.maxReps;
  const { setsDelta = 0, repsShift = 0 } = stageDelta ?? {};
  const rows = (ex.rows?.length ? ex.rows : [{ sets: d.sets ?? 3 }]).map((r) => {
    let target = r.target ?? (libLo === libHi ? libLo : [libLo, libHi]);
    if (repsShift && !timed) target = shiftTarget(target, repsShift);
    return { ...r, sets: setsDelta ? Math.max(1, r.sets + setsDelta) : r.sets, target };
  });
  const [lo, hi] = bounds(rows[0].target);

  const progression = resolveProgressionConfig(ex, def);
  const rpe = ex.rpe ?? 'off';
  return {
    measure, weighted: inputType.startsWith('weight_'), inputType,
    mode: ex.mode ?? 'prog', rpe, rows, range: rows.some((r) => Array.isArray(r.target)),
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

// El objetivo de la otra medida: librería o por defecto.
const libVal = (d, k) => d[k] ?? DEFAULT_TARGET[k];
