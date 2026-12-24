/**
 * Simulador de clientes de P24 «programar por filas»
 * (docs/specs/P24-programar-por-filas.md; §9 motor, §10 lo preparado, §17, §18).
 *
 * Ejercita el camino REAL del store del entrenador: crear cliente, programa y
 * sesiones (`createClient`, `createProgramForClient`, `addExercise`,
 * `updateExerciseParams`), preparar (`setOverrideTarget` con `patchRows`, como
 * `PrepareExerciseCard`), entrenar (`startSession`, `updateSetField`,
 * `saveSession`). Lo que proponen el Workout, el editor y Preparar se calcula con
 * las mismas llamadas que `ExerciseCard.jsx`, `ExerciseEditorInline.jsx` y
 * `PrepareExerciseCard.jsx` (sin importar React).
 *
 * Clientes «con app»: su móvil se emula en el mismo store (su `workoutLog` y
 * `clientSync.pendingOverrides`, que recibe lo enviado con `stampForSend` y
 * filtra con `dropConsumed` como `checkAndPullProgramUpdates`); al bajar su
 * historial el entrenador quita lo gastado con `dropConsumed`, como
 * `downloadClientHistory`. Clientes «sin app»: el entrenador apunta
 * (`startSession(tid, { forClient })`).
 *
 * Determinista: PRNG con semilla y el reloj falso (`vi.setSystemTime`).
 * `P24_SIM_REPORT=<archivo>` escribe ahí las distribuciones y las anomalías.
 */
/* global process */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { useStore } from './useStore.js';
import { resolveRx, rowOfSet, logExRx, logRx } from '../src/utils/rx.js';
import { progressionChip, sessionMet, stepDown } from '../src/utils/progression.js';
import { recentExerciseRefs, recentLinkedExercises, pickLinkedConfig } from '../src/utils/exerciseLinks.js';
import { workingE1rm, workingRm, kgForRpe, weightForReps, epley1RM } from '../src/utils/oneRm.js';
import { planSet } from '../src/utils/setPlan.js';
import { patchRows } from '../src/utils/prepare.js';
import { headOf, headAt, isPrepared, stampForSend, dropConsumed, migrateOverrides } from '../src/utils/sessionOverride.js';
import { nextKgs, cleanRows, loOf, hiOf, switchMode, derivedKgs } from '../src/utils/editorRows.js';
import { formatDone } from '../src/utils/sessionText.js';
import { getPillVariant } from '../src/utils/setDisplay.js';

const DAY = 864e5;
const WEEK = 7 * DAY;
const T0 = Date.UTC(2027, 0, 4, 17, 0); // un lunes
const BW = 80;                           // peso corporal del atleta (asistidos)
const t = (k) => k;
const round2 = (x) => Math.round(x * 100) / 100;
const isMult = (kg, step) => Math.abs(kg / step - Math.round(kg / step)) < 1e-6;
const iso = (ms) => new Date(ms).toISOString();
const shiftT = (target, d) => (Array.isArray(target)
  ? [Math.max(1, target[0] + d), Math.max(1, target[1] + d)] : Math.max(1, target + d));
const logged = (sets) => (sets ?? []).filter((s) => s.done || s.weight || s.reps || s.time);

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Ejercicios / reglas (sin etapas) ─────────────────────────────────────────
const P = (evaluation = {}, extra = {}) => ({ up: 'weight', evaluation: { mode: 'all_complete', ...evaluation }, ...extra });
const SCEN = {
  fijas:    { ex: 'squat_barbell', rm: 120, cfg: { mode: 'prog', rows: [{ sets: 3, target: 5 }], rpe: 'log', progression: P() } },
  rango:    { ex: 'bench_press_barbell', rm: 85, cfg: { mode: 'prog', rows: [{ sets: 3, target: [8, 12] }], rpe: 'off', progression: P({ mode: 'part' }) } },
  dosSes:   { ex: 'overhead_press_barbell', rm: 55, cfg: { mode: 'prog', rows: [{ sets: 3, target: 5 }], rpe: 'log', progression: P({ times: 2 }) } },
  tresNo:   { ex: 'deadlift_conventional', rm: 150, cfg: { mode: 'prog', rows: [{ sets: 3, target: 5 }], rpe: 'off', progression: P({ times: 3 }, { down: 'never' }) } },
  freno:    { ex: 'incline_bench_press_barbell', rm: 75, cfg: { mode: 'prog', rows: [{ sets: 3, target: 6 }], rpe: 'log', progression: P({ mode: 'rpe', maxRpe: 8 }) } },
  filas:    { ex: 'front_squat_barbell', rm: 100, cfg: { mode: 'prog', rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }, { sets: 1, target: 3 }], rpe: 'log', progression: P() } },
  pctInc:   { ex: 'leg_press_standard', rm: 220, cfg: { mode: 'prog', rows: [{ sets: 3, target: [10, 12] }], rpe: 'off', weightStep: 1.25, progression: P({}, { increment: { type: 'pct', pct: 5 } }) } },
  escalon5: { ex: 'hack_squat', rm: 160, cfg: { mode: 'prog', rows: [{ sets: 3, target: 8 }], rpe: 'off', weightStep: 5, progression: P({ mode: 'part' }) } },
  rpeObj:   { ex: 'bicep_curl_supination', rm: 22, cfg: { mode: 'prog', rows: [{ sets: 3, target: [10, 12] }], rpe: 'log', progression: P({ mode: 'rpe', maxRpe: 8 }) } },   // P25-01: el techo de esfuerzo es el freno
  reps:     { ex: 'pull_up_supine', kind: 'bw', reps: 9, cfg: { measure: 'reps', weighted: false, mode: 'prog', rows: [{ sets: 3, target: [6, 10] }], rpe: 'off', progression: { up: 'reps' } } },
  tiempoPeso: { ex: 'side_plank', kind: 'wtime', rm: 40, secs: 45, cfg: { measure: 'time', mode: 'prog', rows: [{ sets: 3, target: [30, 45] }], rpe: 'off', progression: P() } },
  tiempo:   { ex: 'plank', kind: 'time', secs: 50, cfg: { measure: 'time', weighted: false, mode: 'prog', rows: [{ sets: 3, target: [30, 60] }], rpe: 'off', progression: { up: 'time' } } },
  asistido: { ex: 'pull_up_assisted', kind: 'assist', rm: 72, cfg: { mode: 'prog', rows: [{ sets: 3, target: [5, 8] }], rpe: 'off', progression: P() } },
  pctEst:   { ex: 'romanian_deadlift', rm: 120, cfg: { mode: 'pct', rows: [{ sets: 3, target: 5, pct: 75 }], rpe: 'log', oneRm: { kind: 'est' } } },
  pctFijo:  { ex: 'box_squat_barbell', rm: 130, fixed: 2.5, cfg: { mode: 'pct', rows: [{ sets: 3, target: 5, pct: 80 }, { sets: 1, target: 3, pct: 85 }], rpe: 'log' } },
  pctFijo0: { ex: 'trap_bar_deadlift', rm: 160, fixed: 0, cfg: { mode: 'pct', rows: [{ sets: 3, target: 5, pct: 75 }], rpe: 'log' } },
  // P24-16: como mucho cada 2 semanas y, si no cumple dos veces seguidas, deshace una subida.
  pctFijo5: { ex: 'push_press_barbell', rm: 70, fixed: 5, rule: { upEvery: 2, onFail: 'undo' }, cfg: { mode: 'pct', rows: [{ sets: 4, target: 3, pct: 82.5 }], rpe: 'log' } },
  rpeModo:  { ex: 'close_grip_bench_press', rm: 80, cfg: { mode: 'rpe', rows: [{ sets: 3, target: 6, rpe: 8 }], rpe: 'target' } },
};
// El mismo ejercicio en dos sesiones: sin vincular (otra programación) o vinculado.
const DUAL_B = { ex: 'bench_press_barbell', cfg: { mode: 'prog', rows: [{ sets: 4, target: 5 }], rpe: 'log', progression: P() } };

// ── Perfiles ─────────────────────────────────────────────────────────────────
const PROFILES = {
  honesto:     { rpe: 1 },
  sinRpe:      { rpe: 0 },
  aVeces:      { rpe: 0.4 },
  conservador: { rpe: 1, reserve: 2, rpeBias: -1 },
  sePasa:      { rpe: 0.7, over: 0.35 },
  irregular:   { rpe: 0.5, skipSession: 0.2, skipSet: 0.15, pause: true, tapOnly: 0.1 },
  nuevo:       { rpe: 1 },                // empieza tarde, sin historial
  sinApp:      { rpe: 0.5, noApp: true }, // el entrenador apunta por él
};
const PROFILE_LIST = ['honesto', 'sinRpe', 'aVeces', 'conservador', 'sePasa', 'irregular', 'nuevo', 'sinApp', 'honesto', 'sinApp'];

// ── Anomalías ────────────────────────────────────────────────────────────────
// Códigos conocidos y confirmados con caso mínimo (abajo, en `it.fails`): la
// simulación los cuenta y los reporta pero no rompe la suite por ellos.
// A1, A2, A5 y A6 ya arreglados: sin excepciones.
const KNOWN = new Set([]);
const found = new Map();
let lastCase = null;
const dumps = {};
function fail(code, msg, ctx) {
  if (process.env.P24_DUMP && lastCase && !dumps[code]) dumps[code] = { msg, ctx, ...JSON.parse(JSON.stringify(lastCase)) };
  const f = found.get(code) ?? { n: 0, ex: [] };
  f.n++;
  if (f.ex.length < 3) f.ex.push(`${msg} | ${ctx}`);
  found.set(code, f);
}
const checks = {};
const check = (ok, code, msg, ctx) => { checks[code] = (checks[code] ?? 0) + 1; if (!ok) fail(code, msg, ctx); };

// ── Atleta ───────────────────────────────────────────────────────────────────
function capacity(a, kind, kg, setIdx, form) {
  const fat = 1 - (kind === 'bw' ? 0.07 : kind === 'time' ? 0.06 : 0.025) * setIdx;
  if (kind === 'bw') return Math.max(0, Math.floor(a.reps * form * fat));
  if (kind === 'time') return Math.max(0, Math.floor(a.secs * form * fat));
  if (kind === 'wtime') return Math.max(0, Math.floor(a.secs * 1.5 * form * fat * (1 - kg / a.rm)));
  const load = kind === 'assist' ? BW - kg : kg;
  if (!(load > 0)) return 30;
  const eff = a.rm * form * fat;
  return load > eff ? 0 : Math.max(1, Math.floor(30 * (eff / load - 1)));
}
function guessKg(a, kind, reps, step) {
  if (kind === 'wtime') return Math.floor((a.rm * 0.2) / step) * step;
  const load = (a.rm * 0.9) / (1 + (reps + 2) / 30);
  if (kind === 'assist') return Math.max(0, Math.ceil((BW - load) / step) * step);
  return Math.max(step, Math.floor(load / step) * step);
}
function grow(a, kind) {
  const d = 1 / (1 + a.n / 25);
  if (kind === 'wtime') { a.secs += 0.5 * d; a.rm *= 1 + 0.004 * d; }
  else if (kind === 'bw') a.reps += 0.12 * d;
  else if (kind === 'time') a.secs += 0.8 * d;
  else a.rm *= 1 + 0.006 * d;
  a.n++;
}
function detrain(a, kind, now) {
  if (a.last == null) return;
  const gapW = (now - a.last) / WEEK;
  if (gapW <= 1.5) return;
  const f = Math.max(0.85, 1 - 0.015 * (gapW - 1.5));
  if (kind === 'bw') a.reps *= f; else if (kind === 'time') a.secs *= f; else a.rm *= f;
}

// ── El store ─────────────────────────────────────────────────────────────────
const S = () => useStore.getState();
const lib = () => S().getEffectiveLibrary();

function resetStore() {
  useStore.setState((s) => ({
    profile: { ...s.profile, isPro: true, freeClientIds: [] },
    clients: {}, programs: {}, sessionTemplates: {}, clientLogs: {}, workoutLog: [],
    clientSync: { ...s.clientSync, pendingOverrides: {} },
  }));
}

/** Lo que pedirá la sesión, por las tres pantallas (Workout, editor, Preparar). */
function screens({ exConfig, def, ownerLog, program, tid, overrideEx, now }) {
  const getT = (id) => S().sessionTemplates[id];
  const exLog = ownerLog.filter((e) => e.exercises?.some((x) => x.exerciseId === exConfig.exerciseId));
  const refs = recentExerciseRefs({ workoutLog: ownerLog, program, templateId: tid, exConfig, getTemplate: getT }, 3);
  const recent = refs.map((r) => r.exercise);
  // Workout (ExerciseCard ~146-171)
  const rx = resolveRx(exConfig, def, { patch: overrideEx });
  const chipCfg = rx.prepared ? { ...exConfig, rows: rx.rows.map((r) => ({ ...r, kg: undefined })) } : exConfig;
  const chip = progressionChip(chipCfg, def, recent.length ? recent : [null], t, { logs: exLog, at: now });
  const proposed = rx.rows.map((_, i) => rx.prepared?.[i]?.kg ?? chip?.rows?.[i]?.kg ?? null);
  // Editor (ExerciseEditorInline ~399-430), con el borrador = el programa guardado
  const edChip = progressionChip(exConfig, def, recent, t, { logs: exLog, at: now });
  const edRows = resolveRx(exConfig, def).rows;
  const ed = nextKgs(edRows, recent[0]?.sets, edChip?.rows);
  // Preparar (PrepareExerciseCard ~46-68)
  const exNow = { ...exConfig, rows: cleanRows(rx.rows, { mode: rx.mode }) };
  const prChip = progressionChip(exNow, def, recent, t, { logs: exLog, at: now });
  const pr = nextKgs(rx.rows, recent[0]?.sets, prChip?.rows);
  const prKgs = rx.rows.map((_, k) => rx.prepared?.[k]?.kg ?? pr.recKgs[k] ?? pr.lastKgs[k]);
  return { refs, recent, exLog, rx, chip, proposed, ed, edChip, prChip, prKgs, pr };
}

// ── Oráculos ─────────────────────────────────────────────────────────────────
function judge(ex, ev, timed) {
  const lrx = logExRx(ex);
  // P24-17 §20.4: «8+» tiene meta = mínimo; con RPE objetivo, cada fila con el suyo.
  const plus = (r) => ['amrap', 'drop', 'rp'].includes(r.type);
  const rows = lrx.rows.map((r) => ({ sets: r.sets, floor: loOf(r.target), goal: plus(r) || lrx.goalFloor ? loOf(r.target) : hiOf(r.target),
    rpeT: lrx.rpe === 'target' && r.rpe > 0 ? r.rpe : 0 }));
  const n = rows.reduce((a, r) => a + r.sets, 0);
  const items = logged(ex.sets).map((s) => {
    const row = rows[s.row] ? s.row : 0;
    const v = parseFloat(timed ? s.time : s.reps) || 0;
    return { row, v: v > 0 ? v : s.done ? rows[row].goal : 0, w: parseFloat(s.weight) || 0, rpe: parseFloat(s.rpe) || 0 };
  });
  const vals = items.slice(0, n);
  const atGoal = vals.filter((x) => x.v >= rows[x.row].goal).length;
  const need = Math.min(Math.max(ev.need ?? 1, 1), n);
  const reached = ev.mode === 'part'
    ? atGoal >= need && vals.every((x) => rows[x.row].goal === rows[x.row].floor || x.v >= rows[x.row].floor)
    : atGoal === n;
  const rpes = items.map((x) => x.rpe).filter((v) => v > 0);
  const rpeOver = (ev.mode === 'rpe' && rpes.length > 0 && Math.max(...rpes) > ev.maxRpe)
    || vals.some((x) => rows[x.row].rpeT > 0 && x.v >= rows[x.row].goal && x.rpe > rows[x.row].rpeT);
  const missing = vals.reduce((a, x) => a + Math.max(0, rows[x.row].floor - x.v), 0);
  const floorSum = rows.reduce((a, r) => a + r.floor * r.sets, 0);
  const wRows = rows.map((_, r) => Math.max(0, ...items.filter((x) => x.row === r).map((x) => x.w)));
  const failedAny = items.some((x) => x.v < rows[x.row].floor);
  return { met: reached && !rpeOver, missing, big: floorSum > 0 && missing / floorSum > 0.15, wRows, w: wRows[0], failedAny };
}
const carry = (arr, n) => { let last = null; return Array.from({ length: n }, (_, i) => { if (arr[i] > 0) last = arr[i]; return last; }); };

// El 1RM del peso de partida (24-dic): sin RPE apuntado, la serie cuenta como RPE 8;
// si no llegó a las reps que pedía, como al fallo.
const startRm = (log, id, now) => {
  const { e1rm, exact, from } = workingRm(log, id, now);
  return exact || !from ? e1rm : from.weight * (1 + (from.reps + (from.short ? 0 : 2)) / 30);
};

function oracleProg(rx, chip, recent, ctx, { exLog, exerciseId, now }) {
  const prog = rx.progression;
  if (rx.mode !== 'prog' || prog.up !== 'weight' || prog.deload || !recent.length) return;
  if (!chip) { fail('I2-noChip', 'Progresión por peso con historial y sin chip', ctx); return; }
  const timed = rx.measure === 'time';
  const assist = prog.direction === 'decrease';
  const step = prog.step;
  const today = rx.rows.map((r) => ({ floor: loOf(r.target), goal: rx.goalFloor ? loOf(r.target) : hiOf(r.target) }));
  const [last, ...rest] = recent;
  const cand = [last, ...rest.filter((ex) => !logExRx(ex).deload)];
  // P26 (24-dic): cada fila de hoy es la de la última vez que pide lo mismo, la más
  // cercana por serie; no la de su misma posición. -1 = ninguna.
  const plus = (x) => ['amrap', 'drop', 'rp'].includes(x?.type);
  const startOf = (rows, i) => rows.slice(0, i).reduce((n, r) => n + (r.sets ?? 0), 0);
  const matchOf = (ex) => {
    const lrx = logExRx(ex);
    if (!lrx?.rows?.some((r) => r.target != null)) return today.map((_, i) => i);
    if ((lrx.measure ? lrx.measure === 'time' : timed) !== timed) return today.map(() => -1);
    return today.map((g, i) => {
      const goal = plus(rx.rows[i]) ? g.floor : g.goal;
      let best = -1; let dist = Infinity;
      lrx.rows.forEach((r, k) => {
        if (loOf(r.target) !== g.floor || (lrx.goalFloor || plus(r) ? loOf(r.target) : hiOf(r.target)) !== goal) return;
        const d = k === i ? -1 : Math.abs(startOf(lrx.rows, k) - startOf(rx.rows, i));
        if (d < dist) { best = k; dist = d; }
      });
      return best;
    });
  };
  const kept = cand.filter((ex) => matchOf(ex).some((k) => k >= 0));
  const kgs = (chip.rows ?? []).map((r) => r.kg);
  if (!kept.length) {
    const lastMax = carry(rx.rows.map((_, r) => Math.max(0, ...logged(last.sets).filter((s) => (s.row ?? 0) === r).map((s) => parseFloat(s.weight) || 0))), rx.rows.length);
    // P25-03: con 1RM (y peso por reps), peso de partida a RPE 8.
    const o = rx.oneRm;
    const ref = o?.kind === 'fixed' ? chip.oneRm : startRm(exLog, exerciseId, now);
    if (ref > 0 && !timed && !assist && rx.weighted) {
      check(chip.reason === 'start', 'I2-start', `objetivo cambiado con 1RM y reason=${chip.reason}`, ctx);
      rx.rows.forEach((r, i) => {
        const want = round2(Math.round(ref / (1 + (today[i].floor + 2) / 30) / step) * step);
        if (!r.type || r.type === 'amrap') check(kgs[i] === want, 'I2-startKg', `fila ${i}: partida ${kgs[i]} ≠ ${want} (1RM ${ref})`, ctx);
      });
      return;
    }
    check(chip.reason === 'changed', 'I2-changed', `objetivo cambiado y reason=${chip.reason} (esperado changed)`, ctx);
    check(JSON.stringify(kgs) === JSON.stringify(lastMax), 'I2-changedKg', `objetivo cambiado: kgs ${JSON.stringify(kgs)} ≠ última vez ${JSON.stringify(lastMax)}`, ctx);
    return;
  }
  // «La mayoría» de una sesión es la de SUS series (spec §2.3 y P18 §3.1: 2 de 3, 3 de 4).
  // No la de las series de hoy: un día preparado con más series se juzga con las suyas.
  const nLog = (logExRx(kept[0]).rows ?? []).reduce((a, r) => a + (r.sets ?? 0), 0);
  const evLog = { ...prog.evaluation, need: Math.floor(nLog / 2) + 1 };
  const j = judge(kept[0], evLog, timed);
  // La fila que pide otra cosa que la última vez no lleva regla: sale del 1RM.
  const m = matchOf(kept[0]);
  const wLast = carry(j.wRows, j.wRows.length);
  const base = m.map((k) => (k >= 0 ? wLast[k] : null));
  const rm = rx.oneRm?.kind === 'fixed' ? chip.oneRm : startRm(exLog, exerciseId, now);
  if (rm > 0 && !timed && !assist && rx.weighted) {
    m.forEach((k, i) => {
      if (k >= 0 || (rx.rows[i].type && rx.rows[i].type !== 'amrap')) return;
      const want = round2(Math.round(rm / (1 + (today[i].floor + 2) / 30) / step) * step);
      check(kgs[i] === want, 'I2-startKg', `fila ${i}: partida ${kgs[i]} ≠ ${want} (1RM ${rm})`, ctx);
    });
  }
  const inc = (w) => (prog.increment.type === 'pct' ? Math.max(step, Math.round((w * prog.increment.pct) / 100 / step) * step) : prog.increment.value);
  const times = prog.evaluation.times ?? 1;
  const dirDown = (kg, b) => (assist ? kg > b + 1e-9 : kg < b - 1e-9);
  // I8: «¿cumplió?» es UNA función (§9.5): con la regla de hoy, lo mismo que el motor.
  let sm = null;
  try { sm = sessionMet(kept[0], { evaluation: prog.evaluation }); } catch (e) { fail('I8-throw', `sessionMet lanza: ${e.message}`, ctx); }
  if (sm && times === 1 && !['lowerWeight'].includes(chip.reason)) {
    check(sm.met === (chip.reason === 'up'), 'I8-sessionMet', `sessionMet.met=${sm.met} y el motor dice ${chip.reason}`, ctx);
  }
  if (times === 1) {
    if (j.met) {
      check(chip.reason === 'up', 'I2-metNoUp', `cumplió (w ${j.w}) y reason=${chip.reason}`, ctx);
      base.forEach((b, i) => {
        if (b == null) return;
        const want = assist ? Math.max(0, round2(b - inc(b))) : round2(b + inc(b));
        check(kgs[i] === want, 'I2-upAmount', `fila ${i}: ${kgs[i]} ≠ ${want} (desde ${b})`, ctx);
      });
    } else {
      check(chip.type !== 'up', 'I2-upNotMet', `no cumplió y sube (reason ${chip.reason})`, ctx);
    }
  } else if (chip.reason === 'up') {
    const streak = kept.slice(0, times).map((ex) => judge(ex, prog.evaluation, timed));
    check(streak.length === times && streak.every((x) => x.met && x.w === j.w), 'I2-upStreak', `sube sin ${times} sesiones seguidas cumplidas con ${j.w}`, ctx);
  }
  // Bajadas: solo por las reglas.
  base.forEach((b, i) => {
    if (b == null || kgs[i] == null || !dirDown(kgs[i], b)) return;
    const okReason = ['bigFail', 'secondFail', 'lowerWeight'].includes(chip.reason);
    check(okReason, 'I3-downNoRule', `fila ${i} baja ${b}→${kgs[i]} con reason=${chip.reason}`, ctx);
    if (prog.down === 'never') check(chip.reason === 'lowerWeight' && !dirDown(kgs[i], j.w), 'I3-downNever', `«No baja» y baja ${b}→${kgs[i]} (${chip.reason})`, ctx);
    if (chip.reason === 'bigFail') check(j.big, 'I3-bigFalse', `bigFail sin fallo grande (missing ${j.missing})`, ctx);
    if (chip.reason !== 'lowerWeight') {
      const floorKg = stepDown(b, step, assist);
      check(assist ? kgs[i] <= floorKg + 1e-9 : kgs[i] >= floorKg - 1e-9, 'I3-downTooMuch', `fila ${i} baja ${b}→${kgs[i]} (más de −10 %: ${floorKg})`, ctx);
    }
  });
}

function oraclePct(rx, chip, exLog, exerciseId, now, ctx) {
  if (rx.mode !== 'pct') return;
  if (!chip) { fail('I4-noChip', 'en % siempre hay chip', ctx); return; }
  const o = rx.oneRm ?? { kind: 'est' };
  const step = rx.progression.step;
  const pctEntries = exLog.filter((e) => e.timestamp <= now)
    .flatMap((e) => (e.exercises ?? []).filter((x) => x.exerciseId === exerciseId && logExRx(x).mode !== 'prog').map((x) => ({ x, ts: e.timestamp })))
    .sort((a, b) => b.ts - a.ts);
  let ref;
  if (o.kind === 'fixed') {
    const from = Date.parse(o.setAt);
    // P24-16 (§19.3): por fecha, una subida como mucho por periodo de `upEvery`
    // semanas; dos fallos seguidos → `onFail`.
    const every = o.upEvery || 1;
    ref = o.kg;
    let lastUp = null, streak = 0;
    for (const p of o.upOnSuccess > 0 ? [...pctEntries].reverse().filter((q) => q.ts >= from) : []) {
      const j = judge(p.x, { mode: 'all_complete' }, false);
      if (j.met) {
        const per = Math.floor((p.ts - from) / (every * WEEK));
        if (per !== lastUp) { ref += o.upOnSuccess; lastUp = per; }
        streak = 0;
      } else if (j.failedAny && ++streak === 2) {
        if (o.onFail === 'undo') ref = Math.max(o.kg, ref - o.upOnSuccess);
        if (o.onFail === 'drop') ref = round2(Math.round((ref * 0.9) / step) * step);
        streak = 0;
      } else if (!j.failedAny) streak = 0;
    }
    check(chip.oneRm === ref, 'I4-fixedRef', `1RM fijo ${chip.oneRm} ≠ ${ref}`, ctx);
    check(ref <= o.kg + (o.upOnSuccess || 0) * (Math.floor((now - from) / (every * WEEK)) + 1), 'I4-fixedRate', `1RM fijo sube más de una vez por periodo (${ref})`, ctx);
    rx.rows.forEach((r, i) => check(chip.rows?.[i]?.kg > 0, 'I4-fixedNoKg', `1RM fijo sin peso en la fila ${i}`, ctx));
  } else {
    const lastP = pctEntries.find((p) => logExRx(p.x).mode === 'pct');
    const held = lastP && !judge(lastP.x, { mode: 'all_complete' }, false).failedAny ? logExRx(lastP.x).ref : null;
    ref = Math.max(workingE1rm(exLog, exerciseId, now) ?? 0, held ?? 0) || null;
    check(Math.abs((chip.oneRm ?? 0) - (ref ?? 0)) < 1e-6, 'I4-estRef', `1RM est ${chip.oneRm} ≠ ${ref}`, ctx);
    if (held) check((chip.oneRm ?? 0) >= held - 0.01, 'I4-estDecay', `referencia baja ${held}→${chip.oneRm} sin fallar`, ctx);
  }
  rx.rows.forEach((r, i) => {
    const want = ref > 0 && r.pct > 0 ? round2(Math.round((ref * r.pct) / 100 / step) * step) : null;
    check((chip.rows?.[i]?.kg ?? null) === want, 'I4-pctKg', `fila ${i}: ${chip.rows?.[i]?.kg} ≠ ${want}`, ctx);
  });
}

function oracleRpe(rx, chip, recent, exLog, exerciseId, now, ctx) {
  if (rx.mode !== 'rpe' || rx.progression.deload || !recent.length) return;
  if (!chip) { fail('I5-noChip', 'RPE con historial sin chip', ctx); return; }
  const last = recent[0];
  const has = logged(last.sets).some((s) => parseFloat(s.rpe) > 0);
  const maxW = Math.max(0, ...logged(last.sets).filter((s) => (s.row ?? 0) === 0).map((s) => parseFloat(s.weight) || 0));
  const fixed = rx.oneRm?.kind === 'fixed';   // P25-02: el fijo manda también en RPE
  if (!has && !fixed) {
    // Pide lo mismo que la última vez → el mismo peso; con otras reps u otro RPE, se mueve (P26-04).
    const was = last.rx?.rows?.[0], row = rx.rows[0];
    const same = !was || (loOf(was.target) === loOf(row.target) && (was.rpe ?? 8) === (row.rpe ?? rx.progression.targetRpe));
    check(chip.noRpe && (!same || chip.suggestedWeight === (maxW || null)), 'I5-invent', `sin RPE apuntado propone ${chip.suggestedWeight} (última ${maxW})`, ctx);
    return;
  }
  const e = fixed ? chip.oneRm : workingE1rm(exLog, exerciseId, now);
  if (fixed) check(e >= rx.oneRm.kg * 0.8, 'I5-fixedRef', `RPE con fijo ${rx.oneRm.kg} usa ${e}`, ctx);
  rx.rows.forEach((r, i) => {
    const want = kgForRpe(e, loOf(r.target), r.rpe ?? rx.progression.targetRpe, rx.progression.step);
    if (i === 0 && want == null) return;
    check(chip.rows?.[i]?.kg === want, 'I5-kgForRpe', `fila ${i}: ${chip.rows?.[i]?.kg} ≠ kgForRpe ${want} (1RM ${e?.toFixed(1)})`, ctx);
  });
}

// ── La simulación ────────────────────────────────────────────────────────────
const stats = { sessions: 0, exSessions: 0, sets: 0, actions: {}, byProfile: {}, ratio: {}, streaks: {}, osc: {}, stuck: {}, sources: {} };
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

async function simulateSeed(seed) {
  const rnd = mulberry32(seed * 7919);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  resetStore();
  vi.setSystemTime(T0 - 2 * DAY);
  const keys = Object.keys(SCEN).sort(() => rnd() - 0.5);
  const clients = [];

  for (let ci = 0; ci < PROFILE_LIST.length; ci++) {
    const profName = PROFILE_LIST[ci];
    const prof = PROFILES[profName];
    const cid = await S().createClient(`C${seed}-${ci}`);
    const nSes = rnd() < 0.5 ? 2 : 3;
    const pid = S().createProgramForClient(cid, nSes, 'P', null, { openEditor: false });
    const tids = S().programs[pid].stages[0].days.map((d) => d.sessionTemplateId);
    const dual = pick(['none', 'unlinked', 'linked']);
    // 8-10 escenarios en rotación (todos salen en varios clientes).
    const mine = Array.from({ length: 8 + Math.floor(rnd() * 3) }, (_, k) => keys[(ci * 5 + k) % keys.length]);
    const used = tids.map(() => new Set());
    const scenOf = {};
    mine.forEach((k, k2) => {
      const s = SCEN[k];
      let ti = k2 % nSes;
      while (used[ti].has(s.ex) && ti < nSes) ti++;
      if (ti >= nSes || used[ti].has(s.ex)) return;
      used[ti].add(s.ex);
      scenOf[`${tids[ti]}:${s.ex}`] = k;
    });
    if (dual !== 'none') {
      for (const [ti, cfg] of [[0, SCEN.rango.cfg], [1, dual === 'linked' ? SCEN.rango.cfg : DUAL_B.cfg]]) {
        for (const [key, k] of Object.entries(scenOf)) if (key.startsWith(tids[ti]) && SCEN[k].ex === 'bench_press_barbell') delete scenOf[key];
        used[ti].add('bench_press_barbell');
        scenOf[`${tids[ti]}:bench_press_barbell`] = { dual, cfg, link: dual === 'linked' ? `lnk_${cid}` : undefined };
      }
    }
    for (const [key, k] of Object.entries(scenOf)) {
      const [tid, ex] = key.split(':');
      const s = typeof k === 'string' ? SCEN[k] : k;
      S().addExercise(tid, ex);
      const cfg = { ...s.cfg };
      if (typeof k === 'string' && SCEN[k].fixed != null) {
        const step = resolveRx(cfg, lib()[ex]).weightStep;
        cfg.oneRm = { kind: 'fixed', kg: Math.round((SCEN[k].rm * 0.92) / step) * step, setAt: iso(T0 - 2 * DAY), upOnSuccess: SCEN[k].fixed, ...SCEN[k].rule };
      }
      if (s.link) cfg.linkGroup = s.link;
      S().updateExerciseParams(tid, ex, cfg);
    }
    // El atleta: un 1RM «verdadero» por ejercicio, con algo de dispersión.
    const athlete = {};
    for (const key of Object.keys(scenOf)) {
      const ex = key.split(':')[1];
      if (athlete[ex]) continue;
      const k = Object.keys(SCEN).find((x) => SCEN[x].ex === ex) ?? 'rango';
      const s = SCEN[k];
      const f = 0.85 + rnd() * 0.3;
      athlete[ex] = { kind: s.kind ?? 'w', rm: (s.rm ?? 85) * f, reps: (s.reps ?? 9) * f, secs: (s.secs ?? 50) * f, n: 0, last: null };
    }
    clients.push({
      cid, profName, prof, tids, app: !prof.noApp && ci % 2 === 0, athlete, scenOf, dual,
      weeks: 16 + Math.floor(rnd() * 15), start: profName === 'nuevo' ? 4 + Math.floor(rnd() * 4) : 0,
      pause: prof.pause ? 6 + Math.floor(rnd() * 6) : -1, pauseLen: 5 + Math.floor(rnd() * 2),
      phoneLog: [], sent: {}, turn: 0, series: {}, deloadOn: null,
    });
  }

  for (const c of clients) {
    for (let w = c.start; w < c.start + c.weeks; w++) {
      if (w >= c.pause && w < c.pause + c.pauseLen) continue;
      const days = c.tids.length === 3 ? [0, 2, 4] : [0, 3];
      for (const d of days) {
        const now = T0 + w * WEEK + d * DAY + Math.floor(rnd() * 3) * 3600e3;
        if (c.prof.skipSession && rnd() < c.prof.skipSession) continue;
        const tid = c.tids[c.turn % c.tids.length];
        c.turn++;
        // El entrenador, la víspera.
        if (rnd() < 0.22) trainerAction(c, tid, now - DAY + 3600e3, rnd, pick);
        if (rnd() < 0.05) programChange(c, pick(c.tids), null, now - DAY + 7200e3, rnd, pick);
        await runSession(c, tid, now, rnd, seed);
      }
    }
    healthCheck(c, seed);
  }
}

function weightedExs(tpl) { return (tpl?.exercises ?? []).filter((e) => resolveRx(e, lib()[e.exerciseId]).weighted); }

function send(c, at) {
  if (!c.app) return;
  vi.setSystemTime(at);
  const nx = stampForSend(S().clients[c.cid].nextOverrides ?? {}, iso(at));
  useStore.setState((s) => ({ clients: { ...s.clients, [c.cid]: { ...s.clients[c.cid], nextOverrides: nx, overridesDirty: false } } }));
  c.sent = nx;
}

function trainerAction(c, tid0, at, rnd, pick) {
  vi.setSystemTime(at);
  const tid = rnd() < 0.85 ? tid0 : pick(c.tids);
  const tpl = S().sessionTemplates[tid];
  const exs = weightedExs(tpl);
  if (!exs.length) return;
  const exConfig = pick(exs);
  const id = exConfig.exerciseId;
  const def = lib()[id];
  const base = resolveRx(exConfig, def).rows;
  const sc = screens({ exConfig, def, ownerLog: S().clientLogs[c.cid] ?? [], program: S().programs[tpl.programId], tid, overrideEx: null, now: at });
  const kind = pick(['peso', 'peso', 'reps', 'filaMas', 'filaMenos', 'prepCambio', 'nota', 'sustituto']);
  bump(stats.actions, kind);
  const step = sc.rx.weightStep;
  const write = (next) => S().setOverrideTarget(c.cid, tid, id, patchRows(next, base));
  if (kind === 'peso' || kind === 'prepCambio') {
    const r = Math.floor(rnd() * base.length);
    const rec = sc.prKgs[r];
    if (!(rec > 0)) return;
    write(base.map((x, k) => (k === r ? { ...x, kg: Math.max(step, rec + step * pick([-2, -1, 1, 2])) } : x)));
    if (kind === 'prepCambio') programChange(c, tid, id, at + 600e3, rnd, pick, 'reps');
  } else if (kind === 'reps') write(base.map((x) => ({ ...x, target: shiftT(x.target, pick([-2, 2])) })));
  else if (kind === 'filaMas') write([...base, { ...base[base.length - 1] }]);
  else if (kind === 'filaMenos') write(base.length > 1 ? base.slice(0, -1) : base.map((x) => ({ ...x, sets: Math.max(1, x.sets - 1) })));
  else if (kind === 'nota') S().setOverrideTarget(c.cid, tid, id, { note: 'Ojo con la técnica' });
  else S().setOverrideTarget(c.cid, tid, id, { replaceWith: 'goblet_squat' });
  send(c, at + 900e3);
}

function programChange(c, tid, exId, at, rnd, pick, forced) {
  vi.setSystemTime(at);
  const tpl = S().sessionTemplates[tid];
  const exConfig = exId ? tpl.exercises.find((e) => e.exerciseId === exId) : pick(tpl.exercises);
  if (!exConfig) return;
  const id = exConfig.exerciseId;
  const def = lib()[id];
  const rx = resolveRx(exConfig, def);
  const rows = cleanRows(rx.rows, { mode: rx.mode });
  const kind = forced ?? pick(['reps', 'series', 'filaMas', 'filaMenos', 'modo', 'pctRpe', 'descarga']);
  bump(stats.actions, `programa:${kind}`);
  let up = null;
  if (kind === 'reps') up = { rows: rows.map((r) => ({ ...r, target: shiftT(r.target, pick([-2, -1, 1, 2])) })) };
  else if (kind === 'series') up = { rows: rows.map((r, i) => (i === 0 ? { ...r, sets: Math.max(1, r.sets + pick([-1, 1])) } : r)) };
  else if (kind === 'filaMas') up = { rows: [...rows, { ...rows[rows.length - 1] }] };
  else if (kind === 'filaMenos' && rows.length > 1) up = { rows: rows.slice(0, -1) };
  else if (kind === 'pctRpe' && rx.mode === 'pct') up = { rows: rows.map((r) => ({ ...r, pct: Math.min(95, Math.max(50, r.pct + pick([-5, 5]))) })) };
  else if (kind === 'pctRpe' && rx.mode === 'rpe') up = { rows: rows.map((r) => ({ ...r, rpe: Math.min(10, Math.max(6, (r.rpe ?? 8) + pick([-1, 1]))) })) };
  else if (kind === 'modo' && rx.weighted && rx.measure === 'reps' && rx.progression.direction !== 'decrease') {
    const to = pick(['prog', 'pct', 'rpe'].filter((m) => m !== rx.mode));
    const log = S().clientLogs[c.cid] ?? [];
    if (to === 'pct') up = { mode: 'pct', rows: switchMode(rows, 'pct', { kgs: [], e1rm: workingE1rm(log, id, at) }), rpe: rx.rpe === 'off' ? 'log' : rx.rpe, oneRm: { kind: 'est' } };
    else if (to === 'rpe') up = { mode: 'rpe', rows: switchMode(rows, 'rpe'), rpe: 'target' };
    else up = { mode: 'prog', rows: rows.map((r) => ({ sets: r.sets, target: r.target, ...(r.rpe != null ? { rpe: r.rpe } : {}) })), oneRm: undefined, progression: exConfig.progression?.up ? exConfig.progression : P() };
  } else if (kind === 'descarga' && rx.mode !== 'pct' && (exConfig.progression?.up || rx.mode === 'rpe')) {
    up = { deload: true };
    c.deloadOn = { tid, id };
  }
  if (up) S().updateExerciseParams(tid, id, up);
  if (c.app) send(c, at + 60e3);
}

async function runSession(c, tid, now, rnd, seed) {
  vi.setSystemTime(now);
  if (c.app) {
    // El móvil del cliente: su historial y lo que le llegó (C10, checkAndPullProgramUpdates).
    const pending = dropConsumed(migrateOverrides(c.sent ?? {}), c.phoneLog, { requireSent: false });
    useStore.setState((s) => ({ workoutLog: c.phoneLog, clientSync: { ...s.clientSync, pendingOverrides: pending } }));
    S().startSession(tid);
  } else {
    S().startSession(tid, { forClient: c.cid });
  }
  const st = S();
  const tpl = st.sessionTemplates[tid];
  const program = st.programs[tpl.programId];
  const ownerLog = c.app ? st.workoutLog : (st.clientLogs[c.cid] ?? []);
  const ovMap = c.app ? st.clientSync.pendingOverrides : st.clients[c.cid].nextOverrides;
  const head = headOf(ovMap?.[tid]);
  const headOk = head && now >= new Date(head.sentAt ?? head.createdAt ?? 0).getTime();
  const plan = {};
  const logsRpe = rnd() < c.prof.rpe;
  const form = 0.97 + rnd() * 0.06;
  const tapOnly = c.prof.tapOnly && rnd() < c.prof.tapOnly;

  for (const exConfig of tpl.exercises) {
    const id = exConfig.exerciseId;
    const def = lib()[id];
    const ctx = `semilla ${seed} · ${c.profName} (${c.cid}) · sem ${Math.floor((now - T0) / WEEK)} · ${tpl.label} · ${id}`;
    const overrideEx = head?.exercises?.[id] ?? null;
    let sc;
    try { sc = screens({ exConfig, def, ownerLog, program, tid, overrideEx, now }); } catch (e) { fail('I1-throw', `lanza: ${e.message}`, ctx); continue; }
    const { rx, chip, proposed, recent, exLog } = sc;
    const step = rx.weightStep;
    // I1: números sanos
    for (const [i, kg] of proposed.entries()) {
      if (kg == null) continue;
      check(Number.isFinite(kg) && kg >= 0, 'I1-nan', `fila ${i} propone ${kg}`, ctx);
      if (!rx.prepared?.[i]?.kg) check(isMult(kg, step), 'I1-step', `fila ${i} propone ${kg}, no múltiplo de ${step}`, ctx);
    }
    if (chip?.volume) check(chip.perSet.reduce((x, y) => x + y, 0) === chip.goal.total && chip.perSet.length === rx.rows.reduce((x, r) => x + r.sets, 0), 'I1-volGoal', `perSet ${chip.perSet} ≠ meta ${chip.goal?.total}`, ctx);
    if (chip?.perSet) check(chip.perSet.every((v) => Number.isInteger(v) && v >= 0), 'I1-perSet', `perSet ${chip.perSet}`, ctx);
    // I2-I5: el motor
    lastCase = { exConfig, overrideEx, now, recent, chip: chip && { reason: chip.reason, rows: chip.rows, suggestedWeight: chip.suggestedWeight } };
    oracleProg(rx, chip, recent, ctx, { exLog, exerciseId: id, now });
    oraclePct(rx, chip, exLog, id, now, ctx);
    oracleRpe(rx, chip, recent, exLog, id, now, ctx);
    if (rx.progression.deload && chip) check(chip.reason === 'deload' && chip.type === 'hold', 'I2-deload', `descarga y reason=${chip.reason}`, ctx);
    if (rx.progression.deload && chip && rx.mode !== 'pct' && recent.length) {
      // Descarga = mantener: cada fila con SU peso de la última vez (§9.1, por filas).
      const lastRow = rx.rows.map((_, r) => Math.max(0, ...logged(recent[0].sets).filter((x) => (x.row ?? 0) === r).map((x) => parseFloat(x.weight) || 0)) || null);
      rx.rows.forEach((_, i) => check((chip.rows?.[i]?.kg ?? null) === lastRow[i], 'I2-deloadRow', `descarga: fila ${i} propone ${chip.rows?.[i]?.kg}, la última vez ${lastRow[i]}`, ctx));
    }
    if (rx.rows.length > 1 && chip?.type && chip.suggestedWeight > 0 && rx.mode !== 'rpe' && recent.length) {
      // La flecha del chip compara la fila 1 con la fila 1 de la última vez, no con la más pesada.
      // Solo si el motor juzga esa última vez: en Progresión, con otro objetivo se salta (P24-10). En asistidas, subir es quitar ayuda.
      const lastRows = logExRx(recent[0]).rows ?? [];
      const isPlus = (r) => ['amrap', 'drop', 'rp'].includes(r?.type);
      const judged = rx.mode !== 'prog' || rx.rows.every((r, i) => lastRows[i]?.target == null
        || (isPlus(r) === isPlus(lastRows[i]) && loOf(lastRows[i].target) === loOf(r.target) && hiOf(lastRows[i].target) === hiOf(r.target)));
      const last0 = Math.max(0, ...logged(recent[0].sets).filter((x) => (x.row ?? 0) === 0).map((x) => parseFloat(x.weight) || 0));
      const sign = rx.progression.direction === 'decrease' ? -1 : 1;
      const dir = sign * (chip.suggestedWeight - last0) > 0 ? 'up' : chip.suggestedWeight !== last0 ? 'down' : 'hold';
      if (judged && last0 > 0 && chip.reason !== 'deload') check(chip.type === dir || ['changed', 'start'].includes(chip.reason), 'I1-arrow', `fila 1: ${last0}→${chip.suggestedWeight} y el chip dice ${chip.type}`, ctx);
    }
    // I7: las tres pantallas
    if (!rx.prepared) {
      rx.rows.forEach((_, i) => check((sc.edChip?.rows?.[i]?.kg ?? null) === (chip?.rows?.[i]?.kg ?? null), 'I7-editor',
        `editor ${sc.edChip?.rows?.[i]?.kg} ≠ Workout ${chip?.rows?.[i]?.kg} (fila ${i})`, ctx));
    }
    rx.rows.forEach((_, i) => {
      if (proposed[i] != null) check(sc.prKgs[i] === proposed[i], 'I7-prepare', `Preparar ${sc.prKgs[i]} ≠ Workout ${proposed[i]} (fila ${i})`, ctx);
    });
    // I7: el mismo ejercicio en dos sesiones. Sin vincular, cada una su última vez (§18.1);
    // vinculado, el grupo comparte historial y programación.
    if (!exConfig.linkGroup && recentLinkedExercises(ownerLog, [tid], id, 1).length) {
      check(sc.refs.every((r) => r.templateId === tid), 'I7-ownSession', `sin vincular y la última vez es de otra sesión (${sc.refs.map((r) => r.templateId)})`, ctx);
    }
    if (exConfig.linkGroup) {
      for (const otid of c.tids) {
        const o = S().sessionTemplates[otid].exercises.find((e) => e.exerciseId === id && e.linkGroup === exConfig.linkGroup);
        if (o) check(JSON.stringify(pickLinkedConfig(o)) === JSON.stringify(pickLinkedConfig(exConfig)), 'I7-linkedCfg', 'vinculados con distinta programación', ctx);
      }
    }
    // Lo que pasa en el Workout: las series que enseña son las que valen hoy, lo preparado incluido (A1).
    const slots = S().activeSession.setsState[id]?.length ?? 0;
    const want = rx.rows.reduce((a, r) => a + r.sets, 0);
    if (rx.prepared && slots !== want) fail('I6-extraRow', `lo preparado pide ${want} series y el Workout enseña ${slots}`, ctx);

    // El atleta
    const a = c.athlete[id];
    if (!a) continue;
    detrain(a, a.kind, now);
    const lastSets = recent[0]?.sets ?? [];
    const written = [];
    for (let i = 0; i < slots; i++) {
      if (c.prof.skipSet && rnd() < c.prof.skipSet) continue;
      const row = rowOfSet(rx.rows, i);
      const target = rx.rows[row].target;
      const g = planSet({ lastSets, rx, index: i });
      if (tapOnly && (g.weight.value !== '' || !rx.weighted)) {
        if (g.reps.value === '' && g.time.value === '') continue;
        S().updateSetField(id, i, 'done', true); written.push(i); continue;
      }
      let kg = null;
      if (rx.weighted) {
        kg = proposed[row] ?? (g.weight.value !== '' ? parseFloat(g.weight.value) : guessKg(a, a.kind, hiOf(target), step));
        if (c.prof.over && rnd() < c.prof.over && a.kind !== 'assist') kg += step;
      }
      const aim = chip?.perSet?.[i] ?? hiOf(target);
      const max = capacity(a, a.kind, kg, i, form * (0.97 + rnd() * 0.06));
      let done = Math.min(aim, max);
      if (c.prof.reserve) done = Math.min(aim, Math.max(1, max - c.prof.reserve));
      if (done <= 0) continue;
      const rpeReal = Math.min(10, Math.max(5, 10 - (max - done)));
      if (rx.weighted) S().updateSetField(id, i, 'weight', String(kg));
      S().updateSetField(id, i, rx.measure === 'time' ? 'time' : 'reps', String(done));
      if (rx.rpe !== 'off' && logsRpe) S().updateSetField(id, i, 'rpe', String(Math.max(5, Math.round(rpeReal + (c.prof.rpeBias ?? 0)))));
      S().updateSetField(id, i, 'done', true);
      written.push(i);
    }
    plan[id] = { rx, chip, proposed, written, sc, ctx, overrideEx, a };
    stats.sets += written.length;
  }

  const res = S().saveSession();
  stats.sessions++;
  bump(stats.byProfile, `${c.profName}:sesiones`);
  if (!res?.ok) return;
  const st2 = S();
  const log2 = c.app ? st2.workoutLog : st2.clientLogs[c.cid];
  const entry = log2.find((e) => e.id === res.entryId);
  check(entry?.timestamp === now, 'I6-ts', `timestamp ${entry?.timestamp} ≠ ${now}`, `semilla ${seed} · ${c.cid}`);

  for (const [id, p] of Object.entries(plan)) {
    const lx = entry.exercises.find((x) => x.exerciseId === id);
    if (!lx) continue;
    stats.exSessions++;
    const { rx, chip, proposed, written, ctx, overrideEx, a } = p;
    // I6: lo guardado
    check(lx.rx.rows.length === rx.rows.length, 'I6-rows', `log con ${lx.rx.rows.length} filas, se pidieron ${rx.rows.length}`, ctx);
    rx.rows.forEach((_, i) => {
      const want = proposed[i] > 0 ? proposed[i] : undefined;
      check(lx.rx.rows[i]?.kg === want, 'I6-kg', `log fila ${i} kg ${lx.rx.rows[i]?.kg} ≠ propuesto ${want}`, ctx);
    });
    lx.sets.forEach((s, k) => check(s.row === rowOfSet(rx.rows, written[k] ?? k), 'I6-row', `serie ${k} (casilla ${written[k]}) con row ${s.row}`, ctx));
    const prep = !!(headOk && rx.prepared && isPrepared(overrideEx));
    check(lx.source === (prep ? 'prepared' : 'program'), 'I6-source', `source ${lx.source}, esperado ${prep ? 'prepared' : 'program'}`, ctx);
    bump(stats.sources, lx.source);
    if (rx.mode === 'pct' && chip?.oneRm) check(lx.rx.ref === round2(chip.oneRm), 'I6-ref', `rx.ref ${lx.rx.ref} ≠ ${round2(chip.oneRm)}`, ctx);
    if (chip?.goal) check(JSON.stringify(lx.rx.goal) === JSON.stringify(chip.goal), 'I6-goal', `rx.goal ${JSON.stringify(lx.rx.goal)} ≠ ${JSON.stringify(chip.goal)}`, ctx);
    if (rx.mode === 'rpe' && chip?.e1rm) check(lx.rx.ref === round2(chip.e1rm), 'I6-ref', `rx.ref ${lx.rx.ref} ≠ ${round2(chip.e1rm)}`, ctx);
    if (rx.patchDropped) {
      const prog = resolveRx(st2.sessionTemplates[tid].exercises.find((e) => e.exerciseId === id), lib()[id]).rows;
      check(JSON.stringify(lx.rx.rows.map((r) => [r.sets, r.target])) === JSON.stringify(prog.map((r) => [r.sets, r.target])), 'I6-dropped', 'lo descartado se aplicó', ctx);
      bump(stats.actions, 'descartado-en-sesión');
    }
    // I8: lectores
    let met;
    try {
      met = sessionMet(lx);
      lx.sets.forEach((s) => getPillVariant(s, lx.rx));
      const fd = formatDone(lx.sets, lx.rx);
      check(fd.length >= 1 && fd.length <= lx.sets.length, 'I8-formatDone', `${fd.length} pastillas para ${lx.sets.length} series`, ctx);
    } catch (e) { fail('I8-throw', `lector lanza: ${e.message}`, ctx); }
    // Serie para la salud (I9)
    const k = `${c.cid}:${tid}:${id}`;
    const ser = (c.series[k] ??= { profile: c.profName, mode: rx.mode, up: rx.progression.up, kind: a.kind, oneRm: rx.oneRm, pts: [] });
    const floor = loOf(rx.rows[0].target);
    const maxKg = a.kind === 'w' && rx.weighted ? weightForReps(a.rm, Math.min(floor, 12), 10) : null;
    ser.pts.push({ sets: formatDone(lx.sets, lx.rx).map((g) => g.text).join(' + '), rows: lx.rx.rows.map((r) => `${r.sets}x${r.target}`).join('/'), ts: now, kg: proposed[0], ref: lx.rx.ref, done: Math.max(0, ...lx.sets.map((s) => parseFloat(s.weight) || 0)), met: met?.met, fail: met && !met.met && (met.reason === 'missing' || met.reason === 'bigFail'), reason: chip?.reason, maxKg, mode: rx.mode, changed: chip?.reason === 'changed' });
    if (written.length) { grow(a, a.kind); a.last = now; }
  }

  // Gasto de lo preparado (P24-06): el móvil y, al bajar el historial, el entrenador.
  if (headOk) {
    const after = headOf((c.app ? st2.clientSync.pendingOverrides : st2.clients[c.cid].nextOverrides)?.[tid]);
    check(after?.id !== head.id, 'I6-notConsumed', 'lo preparado sigue tras entrenar', `semilla ${seed} · ${c.cid} · ${tid}`);
  }
  if (c.app) {
    c.phoneLog = st2.workoutLog;
    useStore.setState((s) => ({
      workoutLog: [],
      clientLogs: { ...s.clientLogs, [c.cid]: c.phoneLog },
      clients: { ...s.clients, [c.cid]: { ...s.clients[c.cid], nextOverrides: dropConsumed(s.clients[c.cid].nextOverrides, c.phoneLog) } },
    }));
  }
  // La descarga dura una sesión.
  if (c.deloadOn && c.deloadOn.tid === tid) {
    S().updateExerciseParams(tid, c.deloadOn.id, { deload: undefined });
    c.deloadOn = null;
  }
}

function healthCheck(c, seed) {
  for (const [k, s] of Object.entries(c.series)) {
    const pts = s.pts;
    if (pts.length < 6) continue;
    const key = `${s.profile}:${s.mode}:${s.up}`;
    bump(stats.byProfile, `${key}:n`, pts.length);
    bump(stats.byProfile, `${key}:fail`, pts.filter((p) => p.fail).length);
    let run = 0, maxRun = 0;
    for (const p of pts) { run = p.fail ? run + 1 : 0; maxRun = Math.max(maxRun, run); }
    (stats.streaks[s.profile] ??= []).push(maxRun);
    (stats.worst ??= []).push({ maxRun, k: `${seed} ${s.profile} ${k}`, pts });
    const ratios = pts.filter((p) => p.kg > 0 && p.maxKg > 0).map((p) => p.kg / p.maxKg);
    if (ratios.length) (stats.ratio[`${s.profile}:${s.mode}`] ??= []).push(...ratios.slice(-8));
    // Oscilación: cambios de dirección del peso propuesto en las últimas 12.
    const kgs = pts.slice(-12).map((p) => p.kg).filter((x) => x > 0);
    let flips = 0, prevDir = 0;
    for (let i = 1; i < kgs.length; i++) {
      const d = Math.sign(kgs[i] - kgs[i - 1]);
      if (d && prevDir && d !== prevDir) flips++;
      if (d) prevDir = d;
    }
    (stats.osc[s.profile] ??= []).push(flips);
    // Clavado: 6+ sesiones seguidas con el mismo peso pudiendo (sin fallo y con recámara).
    let same = 0, stuckMax = 0;
    for (let i = 1; i < pts.length; i++) {
      same = pts[i].kg === pts[i - 1].kg && pts[i].kg > 0 && !pts[i].changed ? same + 1 : 0;
      stuckMax = Math.max(stuckMax, same);
    }
    (stats.stuck[`${s.profile}:${s.mode}:${s.up}`] ??= []).push(stuckMax);
    // Duras: el honesto que sigue lo propuesto en Progresión por peso.
    if (s.profile === 'honesto' && s.mode === 'prog' && s.up === 'weight' && s.kind === 'w') {
      const ctx = `semilla ${seed} · ${k}`;
      check(maxRun <= 8, 'I9-failRun', `${maxRun} sesiones falladas seguidas`, ctx);
      const first = pts.find((p) => p.kg > 0)?.kg;
      const lastKg = pts[pts.length - 1].kg;
      if (first && lastKg) check(lastKg >= first, 'I9-noProgress', `de ${first} a ${lastKg} en ${pts.length} sesiones`, ctx);
    }
    // P24-16: en % fijo con «deshace la subida», cada dos fallos seguidos el 1RM
    // baja una subida hasta el número puesto: la racha queda acotada por arriba.
    if (s.oneRm?.onFail === 'undo') {
      const { kg: floor, upOnSuccess: up } = s.oneRm;
      let n = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        n = pts[i].fail && pts[i].mode === 'pct' ? n + 1 : 0;
        if (n < 2) continue;
        n = 0;
        check(pts[i + 1].mode !== 'pct' || pts[i + 1].ref <= Math.max(floor, pts[i].ref - up) + 1e-9, 'I9-undo',
          `tras dos fallos el 1RM pasa de ${pts[i].ref} a ${pts[i + 1].ref}`, `semilla ${seed} · ${s.profile} · ${k}`);
      }
      (stats.streaks['undo:' + s.profile] ??= []).push(maxRun);
    }
  }
}

// ── Tests ────────────────────────────────────────────────────────────────────
describe('P24 · simulador de clientes', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });

  it('8-10 clientes × 16-30 semanas × 2-3 sesiones, tres semillas: sin anomalías nuevas', async () => {
    for (const seed of [1, 2, 3]) await simulateSeed(seed);
    if (process.env.P24_SIM_REPORT) (await import('node:fs')).writeFileSync(process.env.P24_SIM_REPORT, printReport());
    if (process.env.P24_DUMP) (await import('node:fs')).writeFileSync(process.env.P24_DUMP, JSON.stringify(dumps, null, 1));
    expect(stats.sessions).toBeGreaterThan(500);
    const unknown = [...found.entries()].filter(([k]) => !KNOWN.has(k))
      .map(([k, v]) => `${k} ×${v.n}\n    ${v.ex.join('\n    ')}`);
    expect(unknown, unknown.join('\n')).toEqual([]);
  }, 120000);
});

// ── Casos mínimos de lo encontrado ───────────────────────────────────────────
// `it.fails`: lo que DEBERÍA pasar según la spec y hoy no pasa. Si alguien lo
// arregla, el test se pone en rojo: pasarlo entonces a `it`.
describe('P24 · casos mínimos del simulador', () => {
  beforeAll(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterAll(() => { vi.useRealTimers(); });

  async function oneSession(exerciseId, cfg) {
    resetStore();
    vi.setSystemTime(T0);
    const cid = await S().createClient('mín');
    const pid = S().createProgramForClient(cid, 1, 'P', null, { openEditor: false });
    const tid = S().programs[pid].stages[0].days[0].sessionTemplateId;
    S().addExercise(tid, exerciseId);
    S().updateExerciseParams(tid, exerciseId, cfg);
    const exConfig = () => S().sessionTemplates[tid].exercises[0];
    return { cid, tid, exConfig, def: lib()[exerciseId] };
  }
  const doneSets = (rows) => rows.map(([w, r, rpe]) => ({ weight: String(w), reps: String(r), ...(rpe ? { rpe: String(rpe) } : {}), done: true, row: 0, time: '' }));

  // A1 (spec §10, §16.11, P24-08): Preparar escribe `sets` y filas nuevas, pero
  // `startSession` y `syncSessionSets` crean las casillas con `exSets` de la
  // PLANTILLA. Lo preparado se juzga (y se guarda en `rx`) con 5 series y el
  // cliente solo ve 3: no puede hacer las de la fila nueva y la sesión no cumple.
  it('A1 · una fila añadida en Preparar sale en el Workout', async () => {
    const { cid, tid, exConfig, def } = await oneSession('squat_barbell', SCEN.fijas.cfg);
    const base = resolveRx(exConfig(), def).rows;
    S().setOverrideTarget(cid, tid, 'squat_barbell', patchRows([...base, { sets: 2, target: 3 }], base));
    vi.setSystemTime(T0 + DAY);
    S().startSession(tid, { forClient: cid });
    const rx = resolveRx(exConfig(), def, { patch: headOf(S().clients[cid].nextOverrides[tid]).exercises.squat_barbell });
    expect(rx.rows.reduce((a, r) => a + r.sets, 0)).toBe(5);
    expect(S().activeSession.setsState.squat_barbell).toHaveLength(5);   // antes: 3
  });

  // A2 (spec §2.4 «La mayoría», P18 §3.1 «2 de 3, 3 de 4»; §9.5 «nadie copia el
  // juicio»): el motor cuenta «la mayoría» con las series de HOY (`need` de
  // `resolveProgressionConfig` sobre el ejercicio actual) y la aplica a la sesión
  // anterior, que tenía otras. `sessionMet` del mismo entreno dice que cumplió.
  it('A2 · «La mayoría» juzga la última sesión con sus propias series', () => {
    const def = lib().hack_squat;
    const cfg3 = { exerciseId: 'hack_squat', ...SCEN.escalon5.cfg };            // 3×8, La mayoría
    const last = { exerciseId: 'hack_squat', source: 'program', rx: logRx(resolveRx(cfg3, def), { kgs: [135] }), sets: doneSets([[135, 8], [135, 8], [135, 7]]) };
    expect(sessionMet(last).met).toBe(true);                                     // 2 de 3
    const cfg4 = { ...cfg3, rows: [{ sets: 4, target: 8 }] };                    // el programa pasa a 4×8
    const chip = progressionChip(cfg4, def, [last], t);
    expect(chip.reason).toBe('up');                                              // antes: 'fail' (pedía 3 de 3)
    expect(chip.suggestedWeight).toBe(140);
  });

  // A3 (p24-estado §4 «sin reproducir»): una cabeza enviada, gastada por el
  // cliente, y editada después por el entrenador (para la siguiente) se borra al
  // bajar el historial si aún no se ha reenviado: `dropConsumed` mira `sentAt`
  // y no `updatedAt > sentAt` (que `stampForSend` sí mira).
  it('A3 · lo editado tras entrenar el cliente no se borra al bajar su historial', async () => {
    const { cid, tid, exConfig, def } = await oneSession('squat_barbell', SCEN.fijas.cfg);
    const base = resolveRx(exConfig(), def).rows;
    vi.setSystemTime(T0 + DAY);
    S().setOverrideTarget(cid, tid, 'squat_barbell', patchRows([{ ...base[0], kg: 100 }], base));
    const sent = stampForSend(S().clients[cid].nextOverrides, iso(T0 + DAY));
    useStore.setState((s) => ({ clients: { ...s.clients, [cid]: { ...s.clients[cid], nextOverrides: sent } } }));
    const history = [{ id: 'l1', sessionTemplateId: tid, timestamp: T0 + 2 * DAY, exercises: [] }];   // el cliente entrena
    vi.setSystemTime(T0 + 3 * DAY);
    S().setOverrideTarget(cid, tid, 'squat_barbell', patchRows([{ ...base[0], kg: 105 }], base));     // para la próxima
    const left = dropConsumed(S().clients[cid].nextOverrides, history);             // downloadClientHistory ~4848
    expect(headOf(left[tid])?.exercises?.squat_barbell?.rows?.[0]?.kg).toBe(105);   // antes: se borraba
  });

  // A4 (spec §10 consumo «fecha igual o posterior a sentAt/createdAt»): el
  // entrenador apunta tarde (loggedAt anterior a lo preparado). El Workout
  // (`WorkoutScreen` ~318) mira la fecha del entreno con `headAt`, como
  // `saveSession`: no enseña lo preparado, se guarda `source: 'program'` y la
  // cabeza sigue para la próxima.
  it('A4 · apuntar tarde: lo que enseña el Workout es lo que se guarda', async () => {
    const { cid, tid } = await oneSession('squat_barbell', SCEN.fijas.cfg);
    const base = resolveRx(S().sessionTemplates[tid].exercises[0], lib().squat_barbell).rows;
    vi.setSystemTime(T0 + 5 * DAY);
    S().setOverrideTarget(cid, tid, 'squat_barbell', patchRows([{ ...base[0], kg: 100 }], base));
    S().startSession(tid, { forClient: cid, loggedAt: T0 + 2 * DAY });
    const shown = headAt(S().clients[cid].nextOverrides[tid], S().activeSession.loggedAt);   // lo que pinta el Workout
    expect(shown).toBeNull();
    for (let i = 0; i < 3; i++) { S().updateSetField('squat_barbell', i, 'weight', '90'); S().updateSetField('squat_barbell', i, 'reps', '5'); }
    S().saveSession();
    const lx = S().clientLogs[cid][0].exercises[0];
    expect(lx.source).toBe('program');
    expect(headOf(S().clients[cid].nextOverrides[tid])?.exercises?.squat_barbell?.rows?.[0]?.kg).toBe(100);   // sigue para la próxima
  });

  // P2 (decidido el 19-dic, P24-16 §19.1): con `epley1RM` un RPE por debajo de 5
  // cuenta como 5, así que 3×5 al 75 % nunca estima más que el 1RM de referencia.
  // Es lo correcto: una serie con 5 en recámara no dice nada del 1RM. Estimado
  // con series fáciles NO sube; quien quiera que suba al cumplir elige Fijo con subida.
  function p2(oneRm) {
    const def = lib().romanian_deadlift;
    const cfg = { exerciseId: 'romanian_deadlift', ...SCEN.pctEst.cfg, oneRm };   // 3×5 al 75 %
    const logs = [{ id: 'l0', sessionTemplateId: 't', timestamp: T0, exercises: [{ exerciseId: 'romanian_deadlift', source: 'program', rx: logRx(resolveRx(cfg, def), { kgs: [75], ref: 100 }), sets: doneSets([[100, 1, 10]]) }] }];
    let kg = null;
    for (let w = 1; w <= 12; w++) {
      const at = T0 + w * WEEK;
      const recent = [...logs].reverse().map((e) => e.exercises[0]);
      const chip = progressionChip(cfg, def, recent, t, { logs, at });
      kg = chip.rows[0].kg;
      logs.push({ id: `l${w}`, sessionTemplateId: 't', timestamp: at, exercises: [{ exerciseId: 'romanian_deadlift', source: 'program', rx: logRx(resolveRx(cfg, def), { kgs: [kg], ref: chip.oneRm }), sets: doneSets([[kg, 5, 5], [kg, 5, 5], [kg, 5, 5]]) }] });
    }
    return kg;
  }
  it('P2 · % 1RM estimado con series fáciles no sube; fijo con subida sí', () => {
    expect(p2({ kind: 'est' })).toBe(75);
    expect(p2({ kind: 'fixed', kg: 100, setAt: iso(T0), upOnSuccess: 2.5 })).toBeGreaterThan(75);
  });

  // A5 (§9.1 «cada fila desde su propio peso»; P24-12 descarga = mantener): en
  // descarga, `getProgression` (progression.js ~673-681) pone en la fila 1 el
  // MAYOR peso de todas las series (`maxW`), no el de la fila 1.
  it('A5 · descarga con varias filas: cada fila mantiene su peso', () => {
    const def = lib().front_squat_barbell;
    const cfg = { exerciseId: 'front_squat_barbell', ...SCEN.filas.cfg };       // 2×8 + 2×5 + 1×3
    const sets = [[80, 8], [80, 8], [90, 5], [90, 5], [95, 3]].map(([w, r], i) => ({ weight: String(w), reps: String(r), done: true, row: i < 2 ? 0 : i < 4 ? 1 : 2 }));
    const last = { exerciseId: 'front_squat_barbell', source: 'program', rx: logRx(resolveRx(cfg, def), { kgs: [80, 90, 95] }), sets };
    const chip = progressionChip({ ...cfg, deload: true }, def, [last], t);
    expect(chip.reason).toBe('deload');
    expect(chip.rows.map((r) => r.kg)).toEqual([80, 90, 95]);                   // antes: [95, 90, 95]
  });

  // A6 (P24-14 «la cabecera enseña todas las filas»): en % con varias filas el
  // chip compara el peso de la fila 1 con el mayor de la última sesión
  // (`chipPct`, progression.js ~582-584): sube la fila 1 y dice «baja» (⬇). La
  // tarjeta hace la misma cuenta para el delta (`ExerciseCard` ~435-442), así
  // que en Progresión con filas también pinta «−12,5» al subir 2,5 la fila 1.
  it('A6 · % con varias filas: el chip sube si sube la fila 1', () => {
    const def = lib().box_squat_barbell;
    const cfg = { exerciseId: 'box_squat_barbell', ...SCEN.pctFijo.cfg, oneRm: { kind: 'fixed', kg: 120, setAt: iso(T0), upOnSuccess: 2.5 } };
    const sets = [[95, 5], [95, 5], [95, 5], [102.5, 3]].map(([w, r], i) => ({ weight: String(w), reps: String(r), done: true, row: i < 3 ? 0 : 1 }));
    const logs = [{ id: 'l1', sessionTemplateId: 't', timestamp: T0 + DAY, exercises: [{ exerciseId: 'box_squat_barbell', source: 'program', rx: logRx(resolveRx(cfg, def), { kgs: [95, 102.5], ref: 120 }), sets }] }];
    const chip = progressionChip(cfg, def, [logs[0].exercises[0]], t, { logs, at: T0 + 8 * DAY });
    expect(chip.rows[0].kg).toBeGreaterThan(95);                                 // 1RM 122,5 → 97,5
    expect(chip.type).toBe('up');                                                // antes: 'down'
  });

  // P24-17 (§20.3, §20.7.6-7): top + bajada por el camino real. El gris de la
  // derivada sale de lo levantado en la fila anterior (como `ExerciseCard`), el
  // log guarda el tipo y, antes de un drop set, no arranca el descanso.
  it('P24-17 · top + bajada: la derivada sale de lo levantado', async () => {
    const cfg = { mode: 'prog', rpe: 'log', progression: P(), rows: [{ sets: 2, target: 5 }, { sets: 3, target: 5, type: 'prev', from: -10 }, { sets: 1, target: 8, type: 'drop', from: -20 }] };
    const { cid, tid, exConfig, def } = await oneSession('squat_barbell', cfg);
    const rests = [];
    useStore.setState({ startRestTimer: (sec) => rests.push(sec) });
    vi.setSystemTime(T0 + DAY);
    S().startSession(tid, { forClient: cid });
    const rx = resolveRx(exConfig(), def);
    const gray = (i) => {
      const sets = S().activeSession.setsState.squat_barbell;
      const kgs = derivedKgs(rx.rows, rx.rows.map(() => null), { sets, step: rx.weightStep, mode: rx.mode });
      return planSet({ lastSets: [], rx, index: i, kgs }).weight.value;
    };
    const doSet = (i, w, r) => { S().updateSetField('squat_barbell', i, 'weight', String(w)); S().updateSetField('squat_barbell', i, 'reps', String(r)); S().toggleSetDone('squat_barbell', i); };
    expect(gray(2)).toBe('');                       // sin peso en la anterior: lo apunta el cliente
    doSet(0, 100, 5);
    expect(gray(2)).toBe('90');
    doSet(1, 105, 5);
    expect(gray(2)).toBe('95');                     // el mayor levantado en la fila
    for (const i of [2, 3, 4]) doSet(i, gray(i), 5);
    expect(gray(5)).toBe('75');                     // 95 × 0,8 = 76 → 75, al escalón más cercano
    expect(rests).toHaveLength(4);                  // la serie 4 va antes del drop set: sin descanso
    doSet(5, gray(5), 10);
    S().saveSession();
    const lx = S().clientLogs[cid][0].exercises[0];
    expect(lx.rx.rows.map((r) => r.type ?? null)).toEqual([null, 'prev', 'drop']);
    expect(lx.rx.rows[2].from).toBe(-20);
  });

  // P24-17 (§20.5): «las que salgan» es al fallo: el 1RM sube sin RPE apuntado y es exacto.
  it('P24-17 · «las que salgan»: el 1RM sube sin RPE apuntado', async () => {
    const cfg = { mode: 'prog', rpe: 'off', progression: P(), rows: [{ sets: 2, target: 5 }, { sets: 1, target: 5, type: 'amrap' }] };
    const { cid, tid } = await oneSession('squat_barbell', cfg);
    const rms = [];
    for (const [w, k] of [[100, 1], [105, 2]]) {
      vi.setSystemTime(T0 + k * WEEK);
      S().startSession(tid, { forClient: cid });
      for (const i of [0, 1, 2]) { S().updateSetField('squat_barbell', i, 'weight', String(w)); S().updateSetField('squat_barbell', i, 'reps', i === 2 ? '8' : '5'); }
      S().saveSession();
      rms.push(workingRm(S().clientLogs[cid], 'squat_barbell', T0 + k * WEEK));
    }
    expect(rms[0]).toMatchObject({ e1rm: epley1RM(100, 8, 10), exact: true, from: { weight: 100, reps: 8 } });
    expect(rms[1].e1rm).toBeCloseTo(epley1RM(105, 8, 10));
    expect(rms[1].e1rm).toBeGreaterThan(rms[0].e1rm);
  });
});

function printReport() {
  const q = (arr) => {
    if (!arr?.length) return '—';
    const s = [...arr].sort((a, b) => a - b);
    const at = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
    return `n=${s.length} p10=${at(0.1).toFixed(2)} p50=${at(0.5).toFixed(2)} p90=${at(0.9).toFixed(2)} máx=${s[s.length - 1].toFixed(2)}`;
  };
  const lines = [`sesiones ${stats.sessions} · ejercicios-sesión ${stats.exSessions} · series ${stats.sets}`,
    `acciones ${JSON.stringify(stats.actions)}`, `source ${JSON.stringify(stats.sources)}`, `comprobaciones ${JSON.stringify(checks)}`, 'tasa de fallo por perfil:modo:sube'];
  for (const k of Object.keys(stats.byProfile).filter((x) => x.endsWith(':n')).sort()) {
    const b = k.slice(0, -2);
    lines.push(`  ${b}: ${(100 * (stats.byProfile[`${b}:fail`] ?? 0) / stats.byProfile[k]).toFixed(1)} % de ${stats.byProfile[k]}`);
  }
  lines.push('peso propuesto / peso máx. para el mínimo de reps (1RM verdadero):');
  for (const [k, v] of Object.entries(stats.ratio)) lines.push(`  ${k}: ${q(v)}`);
  lines.push('racha máx. de fallos:'); for (const [k, v] of Object.entries(stats.streaks)) lines.push(`  ${k}: ${q(v)}`);
  lines.push('cambios de dirección (últimas 12):'); for (const [k, v] of Object.entries(stats.osc)) lines.push(`  ${k}: ${q(v)}`);
  lines.push('sesiones seguidas con el mismo peso:'); for (const [k, v] of Object.entries(stats.stuck)) lines.push(`  ${k}: ${q(v)}`);
  for (const w of (stats.worst ?? []).filter((x) => !process.env.P24_PROF || x.k.includes(process.env.P24_PROF)).sort((a, b) => b.maxRun - a.maxRun).slice(0, Number(process.env.P24_WORST ?? 0))) {
    lines.push(`PEOR ${w.maxRun} ${w.k}`);
    for (const p of w.pts) lines.push(`   ${new Date(p.ts).toISOString().slice(0, 10)} prop=${p.kg} ${p.reason ?? '-'} rows=${p.rows} hecho=${p.sets} ${p.fail ? 'FALLO' : ''}`);
  }
  lines.push('anomalías:'); for (const [k, v] of found) lines.push(`  ${k} ×${v.n}\n    ${v.ex.join('\n    ')}`);
  return lines.join('\n');
}
