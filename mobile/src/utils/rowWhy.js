/**
 * rowWhy — lo que dice la hoja de una fila del Workout (P24 §13.5) y la
 * dirección de su línea de objetivo (§13.3), frente a la última vez. Pura: sin
 * store ni reloj; la pantalla pasa lo que ya tiene calculado.
 */
import { isDerived, isPlus, loOf } from './editorRows';
import { rowOfSet } from './rx';
import { stepKg, snapKg } from './weightGrid';

/** Texto de «primera vez» de la hoja, según qué se busca (`firstTimeRx().kind`). */
export const FIRST_TODAY = {
  weight: 'workout.progSheet.firstWeight', effort: 'workout.progSheet.firstEffort',
  bodyweight: 'workout.progSheet.firstBodyweight', time: 'workout.progSheet.firstTime',
};

const startOf = (rows, ri) => rows.slice(0, ri).reduce((n, r) => n + (r.sets ?? 0), 0);
const num = (v) => parseFloat(v) || 0;

/**
 * Hacia dónde va una fila frente a la primera serie de esa misma fila la última
 * vez (§13.3). Con peso, compara el peso; sin peso, las reps (o los segundos).
 * `good`: ¿es progreso? Sube el número, salvo en asistidas (`assist`: el número
 * es la ayuda, y menos ayuda es progreso).
 *
 * @returns {{ dir: 'first'|'same'|'up'|'down', field: 'kg'|'reps', unit: 'kg'|'reps'|'s', amount: number, good: boolean }}
 */
export function rowDelta({ rx, ri, kgs, lastSets, perSet, assist = false }) {
  const timed = rx.measure === 'time';
  const l = (lastSets ?? []).find((s) => (s.row ?? 0) === ri);
  const unit = timed ? 's' : 'reps';
  if (!l) return { dir: 'first', field: 'reps', unit, amount: 0, good: false };
  const kg = num(kgs?.[ri]);
  const useKg = rx.weighted && kg > 0 && num(l.weight) > 0;
  const today = useKg ? kg : num(perSet?.[startOf(rx.rows, ri)] ?? loOf(rx.rows[ri].target));
  const before = useKg ? snapKg(num(l.weight)) : num(timed ? l.time : l.reps);
  const d = Math.round((today - before) * 100) / 100;
  return {
    dir: d > 0 ? 'up' : d < 0 ? 'down' : 'same',
    field: useKg ? 'kg' : 'reps', unit: useKg ? 'kg' : unit, amount: Math.abs(d),
    good: assist ? d < 0 : d > 0,
  };
}

/**
 * La regla de la derecha de la línea de objetivo (§13.3): solo cuando la fila no
 * sale de la progresión normal. `''` si no hay.
 */
export function rowRule(rx, ri, { t, chip, lastSets }) {
  const row = rx.rows[ri];
  if (row.type === 'prev') return t('workout.row.rulePrev', { from: `${row.from > 0 ? '+' : '−'}${Math.abs(row.from ?? 0)} %`, n: ri });
  if (row.type === 'drop' && isDerived(row, rx.mode)) return t('workout.row.ruleDrop', { pct: Math.abs(row.from ?? 0) });
  if (row.type === 'rp') return t('workout.row.ruleRp', { sec: row.rest ?? 15 });
  if (row.pct > 0) return t('workout.row.rulePct', { pct: row.pct });
  if (ri === 0 && chip?.reason === 'deload') return t('workout.row.ruleDeload');
  if (chip?.rows?.[ri]?.start) return t('workout.row.ruleStart');
  if (ri === 0 && chip?.reason === 'changed') return t('workout.row.ruleChanged');
  if (!(lastSets ?? []).some((s) => (s.row ?? 0) === ri)) return t('workout.row.ruleFirst');
  return '';
}

// Motivos cuyo `why` del motor repite la meta: en la hoja, el motivo solo.
const WHY_OF = { range: 'whyRange', up: 'whyUp', improving: 'whyImproving', streak: 'whyStreak' };

// «Normal» y «las demás»: las piezas de la regla, en una frase.
function joinRule({ action, when, down }) {
  const s = [action, when, down].filter(Boolean).reduce((acc, p) => (acc ? `${acc}${/^\p{Ll}/u.test(p) ? ' ' : '. '}${p}` : p), '');
  return s && !/[.!?]$/.test(s) ? `${s}.` : s;
}

/**
 * @param {object} rx  `resolveRx(…, { patch })`
 * @param {number} ri  fila
 * @param {object} ctx
 * @param {function} ctx.t         i18next
 * @param {function} [ctx.fmt]     kg → «100 kg» en la unidad del usuario
 * @param {object}  [ctx.chip]     `progressionChip(…)`
 * @param {number[]} [ctx.kgs]     `todayKgs`
 * @param {object[]} [ctx.sets]    las series de hoy (`{ weight, done }`)
 * @param {object[]} [ctx.lastSets]
 * @param {number[]} [ctx.perSet]
 * @param {boolean} [ctx.assist]
 * @param {{kind: string, value: string}} [ctx.firstTime]  `firstTimeRx`, sin historial
 * @param {{action?: string, when?: string, down?: string}} [ctx.rule]  `progressionRule(…, { parts: true })`
 * @returns {{ delta: object, why: string, rule: string }}
 */
export function rowWhy(rx, ri, ctx) {
  const { t, fmt = (kg) => `${kg} kg`, chip, kgs, sets, lastSets, perSet, assist, firstTime, rule } = ctx;
  const row = rx.rows[ri];
  const delta = rowDelta({ rx, ri, kgs, lastSets, perSet, assist });
  const min = isPlus(row) ? ` ${t('workout.row.min', { n: loOf(row.target) })}` : '';
  const kg = kgs?.[ri];
  const lifted = (j) => Math.max(0, ...(sets ?? [])
    .filter((s, i) => s.done && (s.row ?? rowOfSet(rx.rows, i)) === j).map((s) => num(s.weight)));

  if (row.type === 'prev') {
    const above = lifted(ri - 1);
    const from = `${row.from > 0 ? '+' : '−'}${Math.abs(row.from ?? 0)} %`;
    return { delta, why: t(above ? 'workout.row.prevLifted' : 'workout.row.prev', { from, kg: fmt(above || kgs?.[ri - 1] || 0) }), rule: '' };
  }
  if (row.type === 'drop' && isDerived(row, rx.mode)) return { delta, why: t('workout.row.drop', { pct: Math.abs(row.from ?? 0) }) + min, rule: '' };
  if (row.type === 'rp') return { delta, why: t('workout.row.rp', { sec: row.rest ?? 15 }) + min, rule: '' };
  if (row.pct > 0) {
    const o = rx.oneRm;
    const ref = chip?.oneRm ?? o?.kg ?? 0;
    return {
      delta,
      why: t('workout.row.pct', { pct: row.pct, rm: fmt(ref), kg: fmt(kg ?? 0) }) + min,
      // Solo el motivo y, si lo hay, lo que hace subir (21-dic, usuario): el «de dónde
      // sale el 1RM» ya lo dice «Tu 1RM».
      rule: o?.kind === 'fixed' && o.upOnSuccess > 0
        ? t('workout.row.pctFixedUp', { kg: fmt(stepKg(o.upOnSuccess)), count: o.upEvery || 1 }) : '',
    };
  }
  if (rx.prepared?.[ri] && Object.keys(rx.prepared[ri]).length) return { delta, why: '', rule: '' };
  // Peso de partida (P25-03): sin un peso anterior para estas reps, sale del 1RM. También la primera vez.
  if (chip?.rows?.[ri]?.start) {
    return { delta, why: t('workout.row.start', { rm: fmt(Math.round(chip.oneRm * 2) / 2), reps: loOf(row.target), rpe: chip.startRpe ?? row.rpe }), rule: '' };
  }
  if (delta.dir === 'first' && firstTime) return { delta, why: t(FIRST_TODAY[firstTime.kind], { what: firstTime.value }), rule: '' };

  // Una línea con el motivo y otra con el objetivo que hace subir, sin cuánto sube
  // ni cuándo baja (21-dic, usuario). El `why` del motor en estos casos ya lleva la
  // meta dentro («Llega a 15 reps…»): aquí va solo el motivo, la meta es la regla.
  const k = WHY_OF[chip?.reason];
  const why = k ? t(`workout.row.${k}${k === 'whyRange' && ctx.timed ? 'Time' : ''}`, { count: chip.streak?.count, of: chip.streak?.of })
    : (chip?.reason !== 'start' && chip?.why) || (delta.dir === 'same' ? t('workout.row.hold') : '');
  const when = rule?.when ?? '';
  // «cuando todas…» / «al completar…» → «Sube cuando todas…»; el de RPE ya empieza por «Sube».
  const goal = !when ? '' : /^\p{Ll}/u.test(when) ? t(assist ? 'workout.row.assistWhen' : 'workout.row.upWhen', { when }) : when;
  return { delta, why, rule: joinRule({ when: goal }) };
}

/**
 * La caja «Tu 1RM» de la hoja: fijo (del programa), estimado con lo que se apunta
 * (RPE) o con la última vez. Sin peso o sin 1RM, null. `e1rm` = el de `exerciseState`.
 *
 * @returns {{ kg: number, kind: 'fixed'|'noted'|'last' } | null}
 */
export function rmInfo({ rx, chip, e1rm }) {
  if (!rx.weighted) return null;
  if (rx.oneRm?.kind === 'fixed' && rx.oneRm.kg > 0) return { kg: chip?.oneRm ?? rx.oneRm.kg, kind: 'fixed' };
  if (chip?.e1rm > 0 || (rx.mode === 'rpe' && chip?.oneRm > 0)) return { kg: chip.e1rm ?? chip.oneRm, kind: 'noted' };
  if (rx.mode === 'pct' && chip?.oneRm > 0) return { kg: chip.oneRm, kind: 'noted' };
  return e1rm > 0 ? { kg: e1rm, kind: 'last' } : null;
}
