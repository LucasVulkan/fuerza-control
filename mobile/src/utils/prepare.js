/**
 * La lógica pura de Preparar (P24-08, docs/specs/P24-programar-por-filas.md §12):
 * qué parche escribir al cambiar las filas, cómo se enlazan el peso y el % o el
 * RPE, y el resumen de la tarjeta cerrada. La pantalla solo pinta.
 */
import { isPrepared } from './sessionOverride';
import { resolveRx } from './rx';
import { stepKg } from './weightGrid';
import { isPlus, isDerived, splitRows, packRows, totalSets, rangeText, loOf, repsAt, repsAtPct } from './editorRows';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lo que se guarda de `rows` (las filas efectivas, con `kg` si se fijó) como
 * parche del ejercicio (P24-13): las filas enteras y `base`, las del programa
 * al prepararlo (sin `kg`). Las series van juntadas (P26-01) y se comparan con las
 * del programa juntadas; `base` se guarda tal cual, que es con lo que se mira
 * luego si el programa ha cambiado. Devuelve `{ rows, base }`; sin nada cambiado
 * (iguales a `base` y sin `kg`), `{ rows: null, base: null }` y el store quita la clave.
 */
export function patchRows(rows, base) {
  const clean = ({ sets, target, pct, rpe, type, from, rest }) => ({
    sets, target, ...(pct != null ? { pct } : {}), ...(rpe != null ? { rpe } : {}),
    // El tipo de fila (P24-17) viaja entero: `base` lo compara con el programa.
    ...(type ? { type } : {}), ...(from != null ? { from } : {}), ...(rest != null ? { rest } : {}),
  });
  const cleanBase = base.map(clean);
  const packed = packRows(splitRows(rows));
  if (!packed.some((r) => r.kg > 0) && same(packed.map(clean), packRows(splitRows(cleanBase)))) return { rows: null, base: null };
  return { rows: packed.map((r) => ({ ...clean(r), ...(r.kg > 0 ? { kg: r.kg } : {}) })), base: cleanBase };
}

/**
 * Cambiar un campo de una fila en Preparar (P25 §12.4): el % (o el RPE) y el peso
 * piden lo mismo, y manda lo último que se toca.
 *   · `kg`: queda puesto a mano y el % y el RPE vuelven a los del programa (`base`);
 *     igual a lo calculado (`calcKg`) o null = sin poner;
 *   · `pct` / `rpe`: sueltan el peso, que se vuelve a calcular;
 *   · series y reps: no mueven un peso puesto a mano.
 */
export function linkField(row, base, field, value, calcKg = null) {
  const { kg, ...rest } = row; // eslint-disable-line no-unused-vars
  if (field === 'pct' || field === 'rpe') return { ...rest, [field]: value };
  if (field !== 'kg') return { ...row, [field]: value };
  if (value == null || value === calcKg) return rest;
  return { ...rest, ...(base?.pct != null ? { pct: base.pct } : {}), ...(base?.rpe != null ? { rpe: base.rpe } : {}), kg: value };
}

/**
 * La línea de cada fila en la tarjeta cerrada: «3 × 5 · 102,5 kg · 80 %», en
 * piezas `{ text, changed }` (lo cambiado va en naranja) y entera (`text`).
 * Sin peso (null), «— kg»; `undefined`, no se dice; sin `weighted`, solo las reps. `goals[i]`: el % o el RPE que
 * sale de un peso puesto a mano, en vez del del programa.
 */
export function summaryRows(rows, base, { kgs = [], goals = [], timed, mode, weighted = true, unit = 'kg', fmt, num = String }) {
  return rows.map((r, i) => {
    const b = base[i] ?? {};
    const diff = (...ks) => ks.some((k) => !same(r[k], b[k]));
    const tgt = Array.isArray(r.target) ? rangeText(r.target) : `${r.target}${isPlus(r) ? '+' : ''}`;
    const pin = r.kg > 0;
    const goal = goals[i] ?? (pin || isDerived(r, mode) ? null
      : mode === 'pct' && r.pct > 0 ? `${num(r.pct)} %` : mode === 'rpe' && r.rpe > 0 ? `RPE ${num(r.rpe)}` : null);
    const load = diff('pct', 'rpe', 'type', 'from', 'rest');
    const parts = [
      { text: `${r.sets} × `, changed: diff('sets') },
      { text: `${tgt}${timed ? ' s' : ''}`, changed: diff('target', 'type') },
      weighted && kgs[i] !== undefined ? { text: ` · ${kgs[i] > 0 ? fmt(kgs[i]) : `— ${unit}`}`, changed: pin || load } : null,
      weighted && goal ? { text: ` · ${goal}`, changed: pin || load } : null,
    ].filter(Boolean);
    return { parts, text: parts.map((p) => p.text).join(''), changed: parts.some((p) => p.changed) };
  });
}

/**
 * ¿Hay algo que enviar en la cabeza de la cola? La nota y el sustituto valen
 * siempre; las filas, solo si siguen encajando con el programa (un parche
 * descartado, `patchDropped`, no le llegaría al cliente). `lib` = la librería.
 */
export function hasSendable(override, template, lib = {}) {
  const byId = new Map((template?.exercises ?? []).map((ex) => [ex.exerciseId, ex]));
  return Object.entries(override?.exercises ?? {}).some(([id, entry]) => {
    if (!entry) return false;
    if (entry.replaceWith || (entry.note ?? '').trim()) return true;
    if (!isPrepared(entry) || !byId.has(id)) return false;
    return !resolveRx(byId.get(id), lib[id], { patch: entry }).patchDropped;
  });
}

/** Las series que se hicieron, en orden. */
export const doneSets = (sets) => (sets ?? []).filter((s) => s.done || [s.weight, s.reps, s.time].some((v) => parseFloat(v) > 0));

/**
 * Por qué sale ese RPE estimado: «Con su 1RM (≈ 123 kg), con 102,5 kg salen unas 6
 * reps y le pides 5». En %, sin el 1RM. null si no hay con qué. `own` = para uno mismo.
 */
export function effortWhy(t, { mode, row, kg, rm, rmTxt, pinned = false, own, kgTxt, num }) {
  const o = { rm: rmTxt, reps: loOf(row.target), context: own };
  if (mode === 'pct' && !pinned && !isDerived(row, mode)) return t('exerciseEditor.dock.estPct', { ...o, pct: num(row.pct), max: repsAtPct(row.pct) });
  return rm > 0 && kg > 0 ? t('exerciseEditor.dock.estKg', { ...o, kg: kgTxt(kg), max: repsAt(rm, kg) }) : null;
}

/** Lo que dice la hoja cuando el escalón no llega al RPE pedido (`stepOutcome`): `{ off, title, sub, note }` o null. */
export function stepText(t, { o, want, kg, reps, step, kgTxt, num }) {
  if (!o) return null;
  const k = (key, x) => t(`exerciseEditor.dock.${key}`, { kg: kgTxt(kg), reps, step: kgTxt(stepKg(step)), ...x });
  if (!o.off) return { off: false, sub: k('stepOk', { rpe: num(want) }) };
  const say = (est) => (est <= 5 ? k('stepLow') : num(est));
  return {
    off: true, note: `≈ RPE ${o.est > 10 ? '10+' : o.est <= 5 ? '≤5' : num(o.est)}`,
    title: `⚠ ${o.est > 10 ? k('stepNoReps') : k('stepOff', { rpe: say(o.est) })}`,
    sub: !o.other ? k('stepWhy') : k(o.otherEst > 10 ? 'stepWhyNoReps' : 'stepWhyOther', { other: kgTxt(o.other), rpe: say(o.otherEst) }),
  };
}

/**
 * Lo que hizo una sesión en una línea: «3 × 5 · 100 kg a RPE 8 + 1 × 5 · 90 kg».
 * El RPE solo si todas las series son iguales, y el más alto.
 */
export function doneText(sets, { timed = false, fmt, num, rpe: atRpe }) {
  const done = doneSets(sets);
  const groups = packRows(done.map((s) => {
    const kg = parseFloat(s.weight) || 0;
    return { sets: 1, target: parseFloat(timed ? s.time : s.reps) || 0, ...(kg > 0 ? { kg } : {}) };
  }));
  const rpe = Math.max(0, ...done.map((s) => parseFloat(s.rpe) || 0));
  return groups.map((g) => [
    `${totalSets([g])}${g.target > 0 ? ` × ${num(g.target)}${timed ? ' s' : ''}` : ''}`, g.kg ? fmt(g.kg) : null,
  ].filter(Boolean).join(' · ')).join(' + ') + (groups.length === 1 && rpe > 0 ? ` ${atRpe(num(rpe))}` : '');
}
