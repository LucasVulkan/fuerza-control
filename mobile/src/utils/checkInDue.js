// Cuándo toca el cuestionario de seguimiento (C11 §6.1). Puro.
//
// `request` = `client.checkIn`: `{ every: 1 | 2 | 4 (semanas), weekday: 0..6 (getDay: 1 = lunes), since: 'YYYY-MM-DD' }`.
// Los días que tocan son el primer `weekday` desde `since` y luego cada `every` semanas.
// C11-04 añade aquí `checkInDue` (el último que tocó y está sin enviar) sobre el mismo ancla.

const DAY_MS = 86400000;
const parse = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** El primer día que toca: el primer `weekday` en `since` o después. */
function anchorOf(request) {
  const d = parse(request.since);
  d.setDate(d.getDate() + ((request.weekday - d.getDay() + 7) % 7));
  return d;
}

/** El próximo día que toca en `from` o después ('YYYY-MM-DD'), o null sin petición. */
export function nextCheckInDate(request, from) {
  if (!request?.every || request.weekday == null || !request.since) return null;
  const anchor = anchorOf(request);
  const start  = parse(from);
  if (start <= anchor) return toIso(anchor);
  const step   = 7 * request.every;
  const days   = Math.round((start - anchor) / DAY_MS);
  const next   = new Date(anchor);
  next.setDate(anchor.getDate() + Math.ceil(days / step) * step);
  return toIso(next);
}
