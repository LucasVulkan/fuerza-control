/**
 * La lógica pura del editor de ejercicio por filas (P24-07, docs/specs/
 * P24-programar-por-filas.md §11): cambiar de «Programar por», las filas de
 * volumen y el «¿salen?» de Próximo peso. La pantalla solo pinta.
 */
import { MAX_RELIABLE_REPS, repsInReserve, estRpe, kgForRpe } from './oneRm';
import { rowOfSet } from './rx';

/** Los escalones de peso que ofrece el editor (§11.1.6). */
export const STEP_VALUES = [0.5, 1, 1.25, 2, 2.5, 5];

const DEFAULT_PCT = 75;   // sin peso ni 1RM de partida (una plantilla)
const DEFAULT_RPE = 8;

export const loOf = (target) => (Array.isArray(target) ? target[0] : target);
export const hiOf = (target) => (Array.isArray(target) ? target[1] : target);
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

const round2 = (n) => Math.round(n * 100) / 100;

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
    out.push(r.type === 'rp' ? base : round2(Math.round((base * (1 + (r.from ?? 0) / 100)) / step) * step));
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
 * Lo que se guarda de cada fila: el % solo en modo %, el RPE solo si se pide.
 * El tipo (P24-17) solo con reps (`measure` 'time' lo quita); las derivadas no
 * llevan RPE y 'rp' tampoco % (usa el peso de la anterior).
 */
export function cleanRows(rows, { mode, rpe, measure }) {
  const keepRpe = mode === 'rpe' || rpe === 'target';
  return rows.map(({ sets, target, pct, rpe: r, type, from, rest }) => {
    const ty = measure === 'time' ? undefined : type;
    return {
      sets, target,
      ...(ty ? { type: ty } : {}),
      ...(ty && from != null ? { from } : {}),
      ...(ty === 'rp' && rest != null ? { rest } : {}),
      ...(mode === 'pct' && pct > 0 && ty !== 'rp' && ty !== 'prev' ? { pct } : {}),
      ...(keepRpe && r > 0 && (!ty || ty === 'amrap') ? { rpe: r } : {}),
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
    const tgt = Array.isArray(r.target) ? `${r.target[0]}–${r.target[1]}` : `${r.target}${isPlus(r) ? '+' : ''}`;
    const der = isDerived(r, mode);
    return `${r.sets} × ${tgt}${timed ? ' s' : ''}${der ? ` ${fromText(r)}` : ''}${!der && mode === 'pct' && r.pct > 0 ? ` · ${r.pct} %` : ''}${rpeOn && r.rpe > 0 ? ` @${r.rpe}` : ''}`;
  }).join(' / ');
}

/**
 * ¿Salen las reps con ese peso? (§11.1.5, las cajas y el botón ancho).
 *   - `pct`: % del 1RM del peso; `fix`: el peso al que llevaría el botón (o null);
 *   - `na`: más de 12 reps, sin cálculo;
 *   - `bad`: no salen (`short` reps de menos, RPE «+10»);
 *   - `miss`: con RPE objetivo (`want`), lo que sale se aleja más de 1 punto;
 *   - `ok`: cuadra con el RPE objetivo.
 * El botón solo sale si no cuadra y el peso cambia al menos un escalón.
 */
export function nextCheck({ e1rm, kg, reps, want = null, step = 2.5, atLeast = false }) {
  if (!(e1rm > 0) || !(kg > 0) || !(reps > 0)) return null;
  const pct = Math.round((kg / e1rm) * 100);
  if (reps > MAX_RELIABLE_REPS) return { e1rm, kg, pct, na: true };
  const rir = Math.max(-reps, repsInReserve(e1rm, kg, reps));
  const est = estRpe(e1rm, kg, reps);
  const bad = rir < 0;
  // 1RM «como mínimo» (sin RPE apuntado): si la cuenta no llega, no se sabe (§18.4)
  if (atLeast && bad) return { e1rm, kg, pct, unknown: true };
  const ok = want != null && Math.abs(est - want) <= 1;
  const miss = !atLeast && want != null && !ok;
  const target = want ?? (bad ? 10 : null);
  const to = target == null ? null : kgForRpe(e1rm, reps, target, step);
  const delta = to == null ? 0 : to - kg;
  const fix = (bad || miss) && Math.abs(delta) >= step - 1e-9 ? to : null;
  return { e1rm, kg, pct, reps, want, rir, est, bad, miss, ok, short: bad ? -rir : 0, fix, up: fix != null && fix > kg, ...(atLeast ? { atLeast } : {}) };
}

/**
 * El mayor % (de 2,5 en 2,5 hacia abajo desde `from`, mínimo 30) cuyo peso
 * deja salir `reps`; el peso se redondea al escalón más cercano, como el motor.
 */
export function pctForReps({ e1rm, reps, step = 2.5, from }) {
  let pct = from;
  while (pct > 30) {
    const kg = Math.round((e1rm * pct) / 100 / step) * step;
    if (kg > 0 && repsInReserve(e1rm, kg, reps) >= 0) return pct;
    pct -= 2.5;
  }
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
    const m = Math.max(0, ...(lastSets ?? []).filter((x) => (x.row ?? 0) === k).map((x) => parseFloat(x.weight) || 0));
    return [...acc, m > 0 ? m : acc[k - 1] ?? null];
  }, []);
  return { lastKgs, recKgs: rows.map((_, k) => chipRows?.[k]?.kg ?? null) };
}
