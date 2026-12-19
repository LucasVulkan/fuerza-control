/**
 * Lo preparado para la PRÓXIMA vez de una sesión de un cliente: un parche, no
 * una edición del programa (P24-06, docs/specs/P24-programar-por-filas.md §10).
 *
 *   overrides[templateId] = {
 *     templateId,
 *     queue: [   // la primera (la cabeza) es la próxima; hoy la UI solo usa una
 *       { id, createdAt, updatedAt, sentAt?,
 *         exercises: { [exerciseId]: { rows?: [{ sets, target, kg?, pct?, rpe? }] (completas),
 *           base?: [{ sets, target, pct?, rpe? }] (las del programa al preparar), replaceWith?, note? } } },
 *     ],
 *   }
 *
 * `resolveRx(…, { patch })` lo aplica como última capa. Consumir = quitar la
 * cabeza; si la cola queda vacía, se borra la plantilla.
 */

const has = (v) => v != null && v !== '';
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

/** Entrada de ejercicio de antes (`{ weight, reps, time, rpe, note }`) → parche con filas. Idempotente. */
function migrateExEntry(e) {
  if (!e || e.rows || e.replaceWith) return e;
  const { weight, reps, time, rpe, note, ...rest } = e;
  const row = {};
  const kg = num(weight), target = num(reps ?? time), r = num(rpe);
  if (kg != null) row.kg = kg;
  if (target != null) row.target = target;
  if (r != null) row.rpe = r;
  const out = { ...rest, ...(Object.keys(row).length ? { rows: [row] } : {}), ...(has(note) ? { note } : {}) };
  return Object.keys(out).length ? out : null;
}

/**
 * Lo preparado de antes (`{ templateId, createdAt, exercises }`) → cola de uno.
 * Pura e idempotente: con `queue` devuelve el mismo objeto.
 */
export function migrateOverride(ov) {
  if (!ov || ov.queue) return ov;
  const { templateId, createdAt, updatedAt, sentAt, exercises } = ov;
  const ex = {};
  for (const [id, e] of Object.entries(exercises ?? {})) {
    const m = migrateExEntry(e);
    if (m) ex[id] = m;
  }
  return {
    templateId,
    queue: [{
      id: `${templateId}_${createdAt ?? ''}`, createdAt, updatedAt: updatedAt ?? createdAt,
      ...(sentAt ? { sentAt } : {}), exercises: ex,
    }],
  };
}

/** Un mapa `{ [templateId]: override }` entero, en la forma nueva; misma referencia si nada cambia. */
export function migrateOverrides(map) {
  if (!map) return map;
  let changed = false;
  const out = Object.fromEntries(Object.entries(map).map(([tid, ov]) => {
    const m = migrateOverride(ov);
    if (m !== ov) changed = true;
    return [tid, m];
  }));
  return changed ? out : map;
}

/** La cabeza de la cola (la próxima), o null. */
export const headOf = (ov) => migrateOverride(ov)?.queue?.[0] ?? null;

/** La cabeza que vale para un entreno con fecha `at` (ms): la de fecha igual o posterior a su envío (o creación), o null. */
export function headAt(ov, at) {
  const head = headOf(ov);
  return head && at >= new Date(head.sentAt ?? head.createdAt ?? 0).getTime() ? head : null;
}

/** ¿Hay en este ejercicio algo que no sea solo la nota? */
export function isPrepared(entry) {
  return !!entry && (!!entry.replaceWith
    || (entry.rows ?? []).some((r) => r && ['sets', 'target', 'kg', 'pct', 'rpe'].some((k) => has(r[k]))));
}

/** True si la cabeza no lleva nada preparado ni nota (se puede tirar). */
export function isEmptyOverride(override) {
  return !Object.values(headOf(override)?.exercises ?? {}).some(
    (e) => isPrepared(e) || (e?.note ?? '').trim() !== '',
  );
}

/**
 * Estado de lo preparado, derivado del historial del cliente que el entrenador
 * ya baja: gastado cuando hay un entreno de esa plantilla en o después de que se
 * enviara (o creara) la cabeza.
 *
 * @returns {'none'|'pending'|'consumed'}
 */
export function overrideStatus(override, clientSessions) {
  const head = headOf(override);
  if (!head) return 'none';
  // Editada después de enviarla: es para la próxima y aún no ha salido (A3).
  if (head.sentAt && (head.updatedAt ?? '') > head.sentAt) return 'pending';
  const base = head.sentAt ?? head.createdAt;
  const from = base ? new Date(base).getTime() : 0;
  const consumed = (clientSessions ?? []).some(
    (s) => s.sessionTemplateId === override.templateId && (s.timestamp ?? 0) >= from,
  );
  return consumed ? 'consumed' : 'pending';
}

/** Quita la cabeza de la plantilla (el consumo); sin cola, la plantilla. Pura. */
export function consumeOverride(overrides, templateId) {
  if (!overrides || !(templateId in overrides)) return overrides ?? {};
  const { [templateId]: ov, ...rest } = overrides;
  const queue = (migrateOverride(ov)?.queue ?? []).slice(1);
  return queue.length ? { ...rest, [templateId]: { ...migrateOverride(ov), queue } } : rest;
}

/**
 * Lo que se sube al enviar: re-sella (`createdAt` y `sentAt` = now) solo la
 * cabeza que cambió desde el último envío (sin `sentAt`, o `updatedAt >
 * sentAt`); el resto va tal cual, para que una sesión ya hecha no «reviva» lo
 * que consumió. Pura.
 */
export function stampForSend(overrides, now) {
  return Object.fromEntries(Object.entries(overrides ?? {}).map(([tid, raw]) => {
    const ov = migrateOverride(raw);
    const [head, ...tail] = ov.queue;
    const changed = !head.sentAt || (head.updatedAt ?? '') > head.sentAt;
    return [tid, changed ? { ...ov, queue: [{ ...head, createdAt: now, sentAt: now }, ...tail] } : ov];
  }));
}

/**
 * Quita la cabeza que el historial del cliente ya consumió. Solo las enviadas
 * (una sin `sentAt` no le ha llegado, así que nada la ha gastado), salvo
 * `requireSent: false` (el móvil del cliente, donde todo lo recibido ya se envió). Pura.
 */
export function dropConsumed(overrides, sessions, { requireSent = true } = {}) {
  return Object.keys(overrides ?? {}).reduce(
    (acc, tid) => (
      (!requireSent || headOf(overrides[tid])?.sentAt) && overrideStatus(overrides[tid], sessions) === 'consumed'
        ? consumeOverride(acc, tid) : acc),
    overrides ?? {},
  );
}
