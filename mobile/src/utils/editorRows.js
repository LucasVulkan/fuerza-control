/**
 * La lógica pura del editor de ejercicio por filas (P24-07, docs/specs/
 * P24-programar-por-filas.md §11): cambiar de «Programar por», las filas de
 * volumen y el «¿salen?» de Próximo peso. La pantalla solo pinta.
 */
import { MAX_RELIABLE_REPS, repsInReserve, startKg } from './oneRm';
import { rowOfSet } from './rx';
import { roundToStep, addStep, snapKg } from './weightGrid';

/** Los escalones de peso que ofrece el editor (§11.1.6). */
export const STEP_VALUES = [0.5, 1, 1.25, 2, 2.5, 5];

const DEFAULT_PCT = 75;   // sin peso ni 1RM de partida (una plantilla)
const DEFAULT_RPE = 8;

export const loOf = (target) => (Array.isArray(target) ? target[0] : target);
export const hiOf = (target) => (Array.isArray(target) ? target[1] : target);
/** «8 – 12»: con aire a los lados del guion, y sin partirse en dos líneas. */
export const rangeText = ([lo, hi]) => `${lo}\u00a0–\u00a0${hi}`;
/** «Rango» es de todo el ejercicio: todas las filas llevan `[min, max]`. */
export const isRange = (rows) => rows.some((r) => Array.isArray(r.target));
export const totalSets = (rows) => rows.reduce((n, r) => n + (r.sets ?? 0), 0);

// ── Tipos de fila (P24-17, §20.1) ────────────────────────────────────────────
/** Los tipos cerrados, en el orden de la hoja; sin `type` = normal. */
export const ROW_TYPES = ['normal', 'prev', 'amrap', 'drop', 'rp'];
/** «Las que salgan»: el objetivo es un mínimo («8+»), nunca un rango. */
export const isPlus = (r) => r?.type === 'amrap' || r?.type === 'drop' || r?.type === 'rp';
/** ¿El peso sale de la fila anterior? En % el drop lleva su propio %. */
export const isDerived = (r, mode) => r?.type === 'prev' || r?.type === 'rp'
  || (r?.type === 'drop' && !(mode === 'pct' && r.pct > 0));

/** La fila como normal: lo que queda primera, o sin tipos (Tiempo, sin peso). */
export const asNormal = (r) => ({ sets: r.sets, target: r.target, ...(r.pct > 0 ? { pct: r.pct } : {}), ...(r.rpe > 0 ? { rpe: r.rpe } : {}) });
/** Sin la fila `i`; si queda primera una derivada, pasa a normal (§20.1). */
export const removeRow = (rows, i) => rows.filter((_, j) => j !== i)
  .map((r, j) => (j === 0 && r.type && r.type !== 'amrap' ? asNormal(r) : r));

// ── Una línea por serie (P26-01) ──────────────────────────────────────────────
/** Más series no se añaden desde el editor (las que ya haya de más se ven igual). */
export const MAX_SETS = 10;
/** Cada fila de n series → n filas de 1: así las lleva el editor. */
export const splitRows = (rows) => rows.flatMap((r) => Array.from({ length: Math.max(1, r.sets ?? 1) }, () => ({ ...r, sets: 1 })));
/**
 * Lo contrario: junta las SEGUIDAS idénticas (también `kg`), que es la «fila» que
 * leen el motor y el entreno. Los drops no: cada uno baja desde el de encima. Los
 * «sobre la anterior» sí: todos pesan lo mismo, sobre la serie de antes del grupo.
 */
export function packRows(rows) {
  const id = (r) => JSON.stringify(['target', 'type', 'pct', 'rpe', 'from', 'rest', 'kg'].map((k) => r[k] ?? null));
  return rows.reduce((out, r) => {
    const last = out[out.length - 1];
    if (last && r.type !== 'drop' && id(last) === id(r)) out[out.length - 1] = { ...last, sets: last.sets + r.sets };
    else out.push(r);
    return out;
  }, []);
}

/**
 * El tramo `[desde, hasta]` de series seguidas que comparten el valor `field` de la
 * serie `i` y su tipo: a las que se ofrece cambiar de una vez. `from` lleva también
 * la pausa; `kg` compara la serie entera (en Preparar el peso sale de todo lo demás).
 */
export function sameBlock(rows, i, field) {
  const of = ({ sets, ...r }) => JSON.stringify([ // eslint-disable-line no-unused-vars
    r.type ?? null, field === 'kg' ? Object.entries(r).sort() : field === 'from' ? [r.from, r.rest] : r[field] ?? null,
  ]);
  let [a, b] = [i, i];
  while (a > 0 && of(rows[a - 1]) === of(rows[i])) a--;
  while (b < rows.length - 1 && of(rows[b + 1]) === of(rows[i])) b++;
  return [a, b];
}

/** Lo elegido al tocar la celda `c` de la serie `i`: empieza en todo el tramo igual a `field`. */
export const pickCell = (rows, i, c, field = c) => (c === 'type'
  ? { i, c: 'target', b: sameBlock(rows, i, 'target'), all: true, type: true }
  : { i, c, b: field ? sameBlock(rows, i, field) : [i, i], all: true });

/**
 * Cambiar «Aplicar a» a mitad de un cambio: `was` = las series al empezarlo. A una
 * sola, las demás del tramo vuelven a como estaban; a todas, cogen lo cambiado en `i`.
 */
export function rescope(rows, was, i, [a, b], all) {
  const id = (v) => JSON.stringify(v ?? null);
  const diff = Object.fromEntries(Object.keys({ ...was[i], ...rows[i] })
    .filter((k) => id(rows[i][k]) !== id(was[i][k])).map((k) => [k, rows[i][k]]));
  return rows.map((r, j) => (j === i || j < a || j > b ? r : all ? { ...was[j], ...diff } : was[j]));
}

/** La serie `i` con otro tipo (§20.1): conserva sus reps, y el % o el RPE si el tipo los lleva. */
export function retype(rows, i, type, { mode }) {
  const r = rows[i];
  const base = i > 0 ? rows[i - 1] : r;
  const lo = loOf(r.target);
  const pct = r.pct ?? base.pct ?? DEFAULT_PCT;
  const next = {
    sets: 1,
    ...(type !== 'normal' ? { type } : {}),
    target: type === 'normal' || type === 'prev'
      ? (isRange(rows) && !Array.isArray(r.target) ? [lo, Math.min(50, lo + 4)] : r.target) : lo,
    ...(type === 'prev' ? { from: -10 } : type === 'drop' ? { from: -20 } : type === 'rp' ? { rest: 15 } : {}),
    ...(mode === 'pct' && type !== 'rp' ? { pct: type === 'drop' ? Math.max(30, pct - 15) : pct } : {}),
    ...(mode === 'rpe' && (type === 'normal' || type === 'amrap') ? { rpe: r.rpe ?? DEFAULT_RPE } : {}),
  };
  return rows.map((x, j) => (j === i ? next : x));
}


/**
 * Los kg de cada fila con las derivadas rellenas (§20.3): `kgs` = los del motor
 * (o los propuestos de hoy). Derivada = peso de la anterior × (1 + from/100), al
 * escalón más cercano ('rp': el mismo). Peso de la anterior: con `sets` (el
 * entreno en curso), el mayor apuntado en sus series hechas; si no, el propuesto.
 * Lo preparado (`rows[i].kg`) manda. Sin peso en la anterior, null.
 */
export function derivedKgs(rows, kgs, { sets, step = 2.5, mode } = {}) {
  const lifted = (j) => Math.max(0, ...(sets ?? [])
    .filter((s, i) => s.done && (s.row ?? rowOfSet(rows, i)) === j)
    .map((s) => parseFloat(s.weight) || 0));
  const out = [];
  rows.forEach((r, i) => {
    const own = r.kg > 0 ? r.kg : kgs?.[i] ?? null;
    if (i === 0 || !isDerived(r, mode) || r.kg > 0) { out.push(own); return; }
    const base = lifted(i - 1) || out[i - 1];
    if (!(base > 0)) { out.push(null); return; }
    out.push(r.type === 'rp' ? base : roundToStep(base * (1 + (r.from ?? 0) / 100), step));
  });
  return out;
}

/** Rango ↔ reps fijas en todas las filas (fijo = el mínimo; rango = mínimo + 4). */
export function withRange(rows, range) {
  return rows.map((r) => {
    if (isPlus(r)) return r;   // «8+» no tiene rango
    const lo = loOf(r.target);
    if (range) return Array.isArray(r.target) ? r : { ...r, target: [lo, Math.min(50, lo + 4)] };
    return Array.isArray(r.target) ? { ...r, target: lo } : r;
  });
}

/** RPE objetivo: cada fila sin RPE recibe 8. */
export const withRpe = (rows) => rows.map((r) => (r.rpe > 0 ? r : { ...r, rpe: DEFAULT_RPE }));

/**
 * Al cambiar «Programar por» (§11.1.2). A %: cada fila recibe el % de su peso
 * actual / 1RM, a 2,5 % (`kgs[i]`; sin peso o sin 1RM, 75 %). A RPE: reps fijas
 * y RPE 8 en cada fila. A Progresión no toca las filas.
 */
export function switchMode(rows, mode, { kgs = [], e1rm = null } = {}) {
  if (mode === 'pct') {
    const out = [];
    rows.forEach((r, i) => {
      // En % no hay «sobre la anterior» (§20.2): normal, con el % equivalente (80 % y −10 % → 72,5 %).
      if (r.type === 'prev' && i > 0) {
        const { sets, target, rpe } = r;
        const pct = Math.min(100, Math.max(30, Math.round(((out[i - 1].pct ?? DEFAULT_PCT) * (1 + (r.from ?? 0) / 100)) / 2.5) * 2.5));
        out.push({ sets, target, ...(rpe > 0 ? { rpe } : {}), pct });
        return;
      }
      if (r.pct > 0) { out.push(r); return; }
      const pct = kgs[i] > 0 && e1rm > 0 ? Math.round((kgs[i] / e1rm) * 100 / 2.5) * 2.5 : DEFAULT_PCT;
      out.push({ ...r, pct: Math.min(100, Math.max(40, pct)) });
    });
    // En % lo razonable son reps fijas (21-dic, usuario); el rango se puede poner luego.
    return withRange(out, false);
  }
  if (mode === 'rpe') return withRpe(withRange(rows, false));
  return rows;
}

/**
 * Lo que se guarda de cada fila: el % solo en modo %, el RPE solo en modo RPE.
 * El tipo (P24-17) solo con reps (`measure` 'time' lo quita); las derivadas no
 * llevan RPE y 'rp' tampoco % (usa el peso de la anterior).
 */
export function cleanRows(rows, { mode, measure }) {
  return rows.map(({ sets, target, pct, rpe: r, type, from, rest }) => {
    const ty = measure === 'time' ? undefined : type;
    return {
      sets, target,
      ...(ty ? { type: ty } : {}),
      ...(ty && from != null ? { from } : {}),
      ...(ty === 'rp' && rest != null ? { rest } : {}),
      ...(mode === 'pct' && pct > 0 && ty !== 'rp' && ty !== 'prev' ? { pct } : {}),
      ...(mode === 'rpe' && r > 0 && (!ty || ty === 'amrap') ? { rpe: r } : {}),
    };
  });
}

/** «−10 %» · «+5 %» · «=»: el peso de una derivada sobre la anterior. */
export const fromText = (r) => (r.type === 'rp' || !r.from ? '=' : `${r.from > 0 ? '+' : '−'}${Math.abs(r.from)} %`);

/**
 * «3 × 5» · «3 × 8–12» · «3 × 30 s», con `· 80 %` y `@8` por fila (§11.1.1).
 * Tipos de fila (§20.6): «1 × 8+» las que salgan y, en una derivada, «−10 %» o «=».
 */
export function rowsLine(rows, { mode, rpeOn, timed }) {
  return rows.map((r) => {
    const tgt = Array.isArray(r.target) ? rangeText(r.target) : `${r.target}${isPlus(r) ? '+' : ''}`;
    const der = isDerived(r, mode);
    return `${r.sets} × ${tgt}${timed ? ' s' : ''}${der ? ` ${fromText(r)}` : ''}${!der && mode === 'pct' && r.pct > 0 ? ` · ${r.pct} %` : ''}${rpeOn && r.rpe > 0 ? ` @${r.rpe}` : ''}`;
  }).join(' / ');
}

/**
 * ¿Salen las reps con ese peso y ese 1RM? `rir` = las que quedan en recámara
 * (negativo: las que faltan) y `est` = el RPE estimado. `na`: más de 12 reps, sin
 * cálculo (`anyReps` lo hace igual: un peso puesto a mano siempre dice algo); `unknown`: el 1RM es «como mínimo» (sin RPE apuntado) y no llega.
 */
export function nextCheck({ e1rm, kg, reps, atLeast = false, anyReps = false }) {
  if (!(e1rm > 0) || !(kg > 0) || !(reps > 0)) return null;
  const pct = Math.round((kg / e1rm) * 100);
  if (reps > MAX_RELIABLE_REPS && !anyReps) return { pct, na: true };
  const rir = repsAt(e1rm, kg) - reps;
  const bad = rir < 0;
  if (atLeast && bad) return { pct, unknown: true };
  return { pct, rir, est: Math.min(10, 10 - rir), bad };
}

/** Las reps que salen con ese peso, hasta el fallo. Hasta el propio 1RM, una siempre (Epley daba 0). */
export const repsAt = (e1rm, kg) => (kg <= e1rm ? Math.max(1, repsInReserve(e1rm, kg, 0)) : 0);
/** Lo mismo a un % del 1RM (no hace falta el 1RM). */
export const repsAtPct = (pct) => repsAt(100, pct);

/**
 * El esfuerzo que saldrá de una fila (P25 §7.4 y §10.3): lo usan la hoja de la
 * fila, la tabla y Próxima sesión, para que digan lo mismo. `{ est, rir, bad, le }`
 * (`le` = «como mucho») o null si no se puede saber.
 *   · en %, sale del % y las reps, haya peso o no; es el único modo que avisa (`bad`);
 *   · si el peso se calculó para un RPE (modo RPE o partida, `startRpe`), es ese RPE;
 *   · si no, lo estima el 1RM (`ref`), y nunca avisa: si la regla ha subido, sube.
 * `pinned`: el peso lo puso el entrenador (Preparar): manda el 1RM y sí avisa.
 */
export function rowOutcome({ mode, row, kg, ref, atLeast = false, startRpe = null, pinned = false }) {
  const reps = loOf(row.target);
  if (!pinned && mode === 'pct' && row.pct > 0 && !isDerived(row, mode)) {
    const rir = repsAtPct(row.pct) - reps;
    return { rir, est: Math.min(10, 10 - rir), bad: rir < 0, le: false };
  }
  const want = pinned || isDerived(row, mode) ? null : mode === 'rpe' ? row.rpe : startRpe;
  if (want > 0) return { est: want, rir: 10 - want, bad: false, le: false };
  const c = nextCheck({ e1rm: ref, kg, reps, atLeast, anyReps: pinned });
  if (!c || c.na || c.unknown) return null;
  if (c.bad && !pinned) return { est: 10, rir: 0, bad: false, le: atLeast };
  return { est: c.est, rir: c.rir, bad: c.bad, le: atLeast };
}

/**
 * El 1RM con el que se juzga un peso bajado a mano. El calculado para un RPE se
 * redondea al escalón y se enseña con ESE RPE (46,2 → 45 kg «a RPE 9»); contando con
 * el 1RM entero, un escalón menos saltaba de más. Por debajo del
 * calculado se cuenta desde él; por encima, el 1RM.
 */
export function refBelow({ ref, kg, calc, reps, want }) {
  if (!(want > 0) || !(calc > 0) || !(kg < calc) || !(ref > 0)) return ref;
  return Math.min(ref, calc * (1 + (reps + 10 - want) / 30));
}

/**
 * El RPE que da de verdad un peso calculado para un RPE, si el escalón no deja
 * afinar (P26, 24-dic). El RPE pedido no se toca: esto solo informa. `ref`: el 1RM
 * de esa cuenta. `{ est, off, other, otherEst }` (`other`: el peso del otro lado) o
 * null si ese peso no sale de redondear al escalón.
 */
export function stepOutcome({ want, reps, kg, ref, step }) {
  if (!(want > 0) || !(kg > 0) || !(ref > 0) || startKg(ref, reps, want, step) !== kg) return null;
  const est = 10 - repsInReserve(ref, kg, reps);
  const off = Math.abs(est - want) >= 1;
  const other = addStep(kg, est < want ? step : -step);
  return { est, off, other: off && other > 0 ? other : null, otherEst: off && other > 0 ? 10 - repsInReserve(ref, other, reps) : null };
}

/** Las series de la última vez con la fila de hoy (`chip.from`), cuando cambiar una serie corre las demás. */
export const lastByRow = (sets, from) => (!from ? sets
  : from.flatMap((j, row) => (sets ?? []).filter((s) => (s.row ?? 0) === j).map((s) => ({ ...s, row }))));

/** Los textos cortos de `rowOutcome`: RPE «8 · ≤5 · 10+» y recámara «2 · 5+ · −3». */
export function effortText(o) {
  if (!o) return { rpe: '—', rir: '—' };
  if (o.bad) return { rpe: '10+', rir: `−${-o.rir}` };
  if (o.rir >= 5) return { rpe: '≤5', rir: '5+' };
  return { rpe: `${o.le ? '≤' : ''}${o.est}`, rir: String(o.rir) };
}

/** El mayor % (de 2,5 en 2,5 hacia abajo desde `from`, mínimo 30) al que salen `reps`. */
export function pctForReps({ reps, from }) {
  let pct = from;
  while (pct > 30 && repsAtPct(pct) < reps) pct -= 2.5;
  return Math.max(30, pct);
}

/**
 * Los pesos de cada fila de la próxima sesión: `lastKgs` = el mayor de la última
 * vez en cada fila (la que no lo tiene hereda el de la anterior) y `recKgs` = lo
 * que recomienda el motor (`chipRows` = `chip.rows`). El editor y Preparar leen
 * lo mismo por aquí.
 */
export function nextKgs(rows, lastSets, chipRows) {
  const lastKgs = rows.reduce((acc, _, k) => {
    const m = Math.max(0, ...(lastSets ?? []).filter((x) => (x.row ?? 0) === k).map((x) => snapKg(parseFloat(x.weight) || 0)));
    return [...acc, m > 0 ? m : acc[k - 1] ?? null];
  }, []);
  return { lastKgs, recKgs: rows.map((_, k) => chipRows?.[k]?.kg ?? null) };
}
