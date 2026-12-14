// Medidas y tests del cliente (docs/specs/C11-herramientas-entrenador.md §4, C11-02).
// Las de serie viven solo aquí (nombre por clave `metrics.<id>`); en el estado van
// solo las propias del entrenador (`state.metrics`). Se guarda siempre en métrico y
// se convierte al pintar: solo `cm` (→ in) y `kg` (→ lb); el resto se pinta tal cual.

export const METRIC_DEFAULTS = [
  { id: 'waist',   unit: 'cm', kind: 'body', better: null },
  { id: 'hip',     unit: 'cm', kind: 'body', better: null },
  { id: 'chest',   unit: 'cm', kind: 'body', better: null },
  { id: 'arm',     unit: 'cm', kind: 'body', better: null },
  { id: 'thigh',   unit: 'cm', kind: 'body', better: null },
  { id: 'calf',    unit: 'cm', kind: 'body', better: null },
  { id: 'bodyFat', unit: '%',  kind: 'body', better: 'down' },
];

/** Unidades que se ofrecen al crear un test. */
export const METRIC_UNITS = ['kg', 'cm', 's', 'reps', 'm'];

const CM_PER_IN = 2.54;
const KG_TO_LB  = 2.2046;   // el mismo que useWeightUnit

/** `{ [id]: def }` con las de serie y las propias. Una propia no pisa una de serie. */
export function metricCatalog(custom) {
  return { ...(custom ?? {}), ...Object.fromEntries(METRIC_DEFAULTS.map((m) => [m.id, m])) };
}

/** Nombre a pintar: el propio, o el traducido de las de serie. */
export const metricName = (def, t) => def?.name ?? t(`metrics.${def?.id}`);

/** Unidad a pintar con la preferencia de peso. */
export function displayUnit(unit, isLb) {
  if (!isLb) return unit;
  return unit === 'cm' ? 'in' : unit === 'kg' ? 'lb' : unit;
}

const round1 = (n) => Math.round(n * 10) / 10;

/** Valor guardado (métrico) → número a pintar, con un decimal. */
export function toDisplayValue(value, unit, isLb) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (isLb && unit === 'cm') return round1(n / CM_PER_IN);
  if (isLb && unit === 'kg') return round1(n * KG_TO_LB);
  return round1(n);
}

/** Texto escrito en la unidad del usuario → valor métrico (2 decimales), o null si no vale. */
export function parseMetricValue(text, unit, isLb) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (!s) return null;
  let n = Number(s);
  if (!Number.isFinite(n) || n < 0) return null;
  if (isLb && unit === 'cm') n *= CM_PER_IN;
  if (isLb && unit === 'kg') n /= KG_TO_LB;
  return Math.round(n * 100) / 100;
}

/**
 * `client.measures` con `values` del día `date` fundidos (un valor nuevo pisa al de ese día).
 * Filas ordenadas por fecha.
 */
export function withMeasures(measures, date, values) {
  const rows = measures ?? [];
  const cur = rows.find((r) => r.date === date);
  const next = { date, values: { ...(cur?.values ?? {}), ...values } };
  return [...rows.filter((r) => r.date !== date), next].sort((a, b) => a.date.localeCompare(b.date));
}

/** `client.measures` sin el valor `metricId` del día `date`; la fila se va si se queda vacía. */
export function withoutMeasure(measures, date, metricId) {
  return (measures ?? []).flatMap((r) => {
    if (r.date !== date) return [r];
    const values = Object.fromEntries(Object.entries(r.values ?? {}).filter(([k]) => k !== metricId));
    return Object.keys(values).length ? [{ ...r, values }] : [];
  });
}
