/**
 * Next-session prescription ("override") — a trainer's one-off targets for the
 * NEXT occurrence of a client's session, consumed once the client trains it.
 *
 * This is NOT editing the program: it's a lightweight, single-use layer on top
 * of it. Anything meant to persist belongs in the program instead.
 *
 * Shape (MVP — exercise-level targets):
 *   override = {
 *     templateId,
 *     createdAt,                                   // ISO string
 *     exercises: { [exerciseId]: { weight?, reps?, note? } },
 *   }
 *
 * Designed to grow without breaking: per-set targets (`sets: [...]`), a one-off
 * set count, and a one-off exercise substitution (`replaceWith`) slot into the
 * per-exercise entry later.
 */

/** True when the override carries no actual prescription (safe to drop). */
export function isEmptyOverride(override) {
  const ex = override?.exercises ?? {};
  return !Object.values(ex).some(
    (e) => e && (e.weight != null || e.reps != null || e.time != null || e.rpe != null
                 || (e.note ?? '').trim() !== ''),
  );
}

/**
 * Override status, derived from the client's history the trainer already pulls
 * (no extra sync plumbing): consumed once a session of this template is logged
 * at or after the override was created.
 *
 * @returns {'none'|'pending'|'consumed'}
 */
export function overrideStatus(override, clientSessions) {
  if (!override) return 'none';
  const created = override.createdAt ? new Date(override.createdAt).getTime() : 0;
  const consumed = (clientSessions ?? []).some(
    (s) => s.sessionTemplateId === override.templateId && (s.timestamp ?? 0) >= created,
  );
  return consumed ? 'consumed' : 'pending';
}

/** Removes a template's override from the map (the consume step). Pure. */
export function consumeOverride(overrides, templateId) {
  if (!overrides || !(templateId in overrides)) return overrides ?? {};
  const { [templateId]: _drop, ...rest } = overrides;
  return rest;
}

/**
 * Lo que se sube al enviar: re-sella (`createdAt` y `sentAt` = now) solo lo que
 * cambió desde el último envío (sin `sentAt`, o `updatedAt > sentAt`); el resto
 * va tal cual, para que una sesión ya hecha no «reviva» lo que consumió. Pure.
 */
export function stampForSend(overrides, now) {
  return Object.fromEntries(Object.entries(overrides ?? {}).map(([tid, ov]) => {
    const changed = !ov.sentAt || (ov.updatedAt ?? '') > ov.sentAt;
    return [tid, changed ? { ...ov, createdAt: now, sentAt: now } : ov];
  }));
}

/**
 * Quita las prescripciones que el historial del cliente ya consumió. Solo las
 * enviadas: una sin `sentAt` no le ha llegado, así que nada la ha gastado. Pure.
 */
export function dropConsumed(overrides, sessions) {
  return Object.keys(overrides ?? {}).reduce(
    (acc, tid) => (overrides[tid].sentAt && overrideStatus(overrides[tid], sessions) === 'consumed' ? consumeOverride(acc, tid) : acc),
    overrides ?? {},
  );
}
