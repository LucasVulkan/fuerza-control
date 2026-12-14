import { describe, it, expect } from 'vitest';
import { bodySeries } from './bodySeries';
import { parseMetricValue, toDisplayValue, withMeasures, withoutMeasure, displayUnit, metricCatalog } from './metrics';

const ts = (d) => new Date(`${d}T10:00:00`).getTime();

describe('bodySeries', () => {
  it('peso: junta ficha, recap y cuestionario; el mismo día gana cuestionario > ficha > recap', () => {
    const client = { bodyWeight: [{ date: '2026-12-01', weight: 72 }, { date: '2026-12-03', weight: 71.5 }] };
    const log = [{ timestamp: ts('2026-12-01'), bodyWeight: 73 }, { timestamp: ts('2026-12-02'), bodyWeight: 72.4 }, { timestamp: ts('2026-12-04') }];
    const checkIns = [{ date: '2026-12-03', bodyWeight: 71 }];
    expect(bodySeries(client, log, checkIns, 'bodyWeight')).toEqual([
      { date: '2026-12-01', value: 72, source: 'card' },
      { date: '2026-12-02', value: 72.4, source: 'recap' },
      { date: '2026-12-03', value: 71, source: 'checkin' },
    ]);
  });

  it('medidas: de la ficha y del cuestionario, ignora días sin ese valor', () => {
    const client = { measures: [{ date: '2026-12-01', values: { waist: 80, hip: 95 } }, { date: '2026-12-05', values: { hip: 94 } }] };
    const checkIns = [{ date: '2026-12-08', values: { waist: 79 } }];
    expect(bodySeries(client, [], checkIns, 'waist').map((p) => [p.date, p.value, p.source])).toEqual([
      ['2026-12-01', 80, 'card'], ['2026-12-08', 79, 'checkin'],
    ]);
  });

  it('sin datos: vacío', () => {
    expect(bodySeries({}, null, null, 'bodyWeight')).toEqual([]);
  });
});

describe('metrics', () => {
  it('cm ↔ in y kg ↔ lb solo con lb; lo demás tal cual', () => {
    expect(parseMetricValue('80', 'cm', false)).toBe(80);
    expect(parseMetricValue('31,5', 'cm', true)).toBe(80.01);
    expect(toDisplayValue(80.01, 'cm', true)).toBe(31.5);
    expect(toDisplayValue(100, 'kg', true)).toBe(220.5);
    expect(parseMetricValue('12', 's', true)).toBe(12);
    expect(displayUnit('cm', true)).toBe('in');
    expect(displayUnit('reps', true)).toBe('reps');
    expect(parseMetricValue('', 'cm', false)).toBeNull();
    expect(parseMetricValue('abc', 'cm', false)).toBeNull();
  });

  it('withMeasures funde el día y ordena; withoutMeasure quita solo ese valor', () => {
    let m = withMeasures([], '2026-12-05', { waist: 80 });
    m = withMeasures(m, '2026-12-01', { hip: 95 });
    m = withMeasures(m, '2026-12-05', { hip: 94 });
    expect(m).toEqual([{ date: '2026-12-01', values: { hip: 95 } }, { date: '2026-12-05', values: { waist: 80, hip: 94 } }]);
    m = withoutMeasure(m, '2026-12-05', 'waist');
    expect(m[1]).toEqual({ date: '2026-12-05', values: { hip: 94 } });
    expect(withoutMeasure(m, '2026-12-01', 'hip')).toHaveLength(1);
  });

  it('una propia no pisa una de serie', () => {
    expect(metricCatalog({ waist: { id: 'waist', name: 'x' } }).waist.name).toBeUndefined();
  });
});
