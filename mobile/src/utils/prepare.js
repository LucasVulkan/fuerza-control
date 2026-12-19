/**
 * La lógica pura de Preparar (P24-08, docs/specs/P24-programar-por-filas.md §12):
 * qué parche escribir al cambiar las filas, la etiqueta de la tarjeta cerrada y
 * su resumen. La pantalla solo pinta.
 */
import { isPrepared } from './sessionOverride';
import { resolveRx } from './rx';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Lo que se guarda de `rows` (las filas efectivas, con `kg` si se fijó) como
 * parche del ejercicio (P24-13): las filas enteras y `base`, las del programa
 * al prepararlo (sin `kg`). Devuelve `{ rows, base }`; sin nada cambiado
 * (iguales a `base` y sin `kg`), `{ rows: null, base: null }` y el store quita la clave.
 */
export function patchRows(rows, base) {
  const clean = ({ sets, target, pct, rpe, type, from, rest }) => ({
    sets, target, ...(pct != null ? { pct } : {}), ...(rpe != null ? { rpe } : {}),
    // El tipo de fila (P24-17) viaja entero: `base` lo compara con el programa.
    ...(type ? { type } : {}), ...(from != null ? { from } : {}), ...(rest != null ? { rest } : {}),
  });
  const cleanBase = base.map(clean);
  if (!rows.some((r) => r.kg > 0) && same(rows.map(clean), cleanBase)) return { rows: null, base: null };
  return { rows: rows.map((r) => ({ ...clean(r), ...(r.kg > 0 ? { kg: r.kg } : {}) })), base: cleanBase };
}

/**
 * La etiqueta de la tarjeta cerrada: `custom` si hay algo preparado (naranja);
 * si no, «↑ +2,5» cuando el motor sube (`recKgs` − `lastKgs` en alguna fila),
 * «= Repite» cuando no; null si aún no hay historial.
 */
export function prepTag({ entry, recKgs, lastKgs, hasHistory }) {
  if (isPrepared(entry)) return { kind: 'custom' };
  if (!hasHistory) return null;
  const up = Math.max(0, ...recKgs.map((rec, i) => (rec != null && lastKgs[i] != null ? rec - lastKgs[i] : 0)));
  return up > 0 ? { kind: 'up', delta: Math.round(up * 100) / 100 } : { kind: 'repeat' };
}

/**
 * El resumen de la tarjeta cerrada, una cadena por fila: «3 × 5 · 100 kg · @9,5»
 * con una sola fila; «2×10 · 82,5 kg» (una pastilla) con varias. `changed` = la
 * fila difiere del programa o tiene peso fijado. `fmt` pinta un peso (ya en la
 * unidad del usuario) y `num` un número suelto (el RPE, el %); en modo % la cifra es el %, no los kg.
 */
export function summaryRows(rows, base, { kgs, timed, mode, rpeOn, fmt, num = String }) {
  const multi = rows.length > 1;
  return rows.map((r, i) => {
    const tgt = Array.isArray(r.target) ? `${r.target[0]}–${r.target[1]}` : r.target;
    const load = mode === 'pct' && r.pct > 0 ? `${num(r.pct)} %` : kgs[i] > 0 ? fmt(kgs[i]) : null;
    const text = [
      `${r.sets}${multi ? '×' : ' × '}${tgt}${timed ? ' s' : ''}`,
      load,
      !multi && rpeOn && r.rpe > 0 ? `@${num(r.rpe)}` : null,
    ].filter(Boolean).join(' · ');
    const changed = r.kg > 0 || !base[i] || ['sets', 'target', 'pct', 'rpe', 'type', 'from', 'rest'].some((k) => !same(r[k], base[i][k]));
    return { text, changed };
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
