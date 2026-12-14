// Una métrica del cliente por fecha, juntando todas sus fuentes (C11 §4.3).
// Los datos se quedan donde se capturan; aquí solo se juntan. Puro.
//
//   bodySeries(client, clientLog, checkIns, 'bodyWeight')
//     → [{ date: 'YYYY-MM-DD', value, source: 'checkin' | 'card' | 'recap' }]
//
// Peso: `client.bodyWeight`, `entry.bodyWeight` del log y `checkIn.bodyWeight`.
// Medidas: `client.measures` y `checkIn.values`. Mismo día y varias fuentes:
// gana el cuestionario, luego la ficha, luego el recap.

const RANK = { checkin: 3, card: 2, recap: 1 };

/** Día local de un timestamp (ms). */
function dayOf(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const num = (v) => (v == null || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function bodySeries(client, clientLog, checkIns, metricId) {
  const points = [];
  const add = (date, value, source) => { const v = num(value); if (date && v != null) points.push({ date, value: v, source }); };

  if (metricId === 'bodyWeight') {
    (client?.bodyWeight ?? []).forEach((e) => add(e.date, e.weight, 'card'));
    (clientLog ?? []).forEach((e) => { if (e?.timestamp) add(dayOf(e.timestamp), e.bodyWeight, 'recap'); });
    (checkIns ?? []).forEach((c) => add(c.date, c.bodyWeight, 'checkin'));
  } else {
    (client?.measures ?? []).forEach((r) => add(r.date, r.values?.[metricId], 'card'));
    (checkIns ?? []).forEach((c) => add(c.date, c.values?.[metricId], 'checkin'));
  }

  const byDay = new Map();
  points.forEach((p) => {
    const cur = byDay.get(p.date);
    if (!cur || RANK[p.source] > RANK[cur.source]) byDay.set(p.date, p);
  });
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}
