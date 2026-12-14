import { describe, it, expect } from 'vitest';
import { nextCheckInDate } from './checkInDue';

describe('nextCheckInDate', () => {
  // 14-dic-2026 es lunes.
  it('el primero es el primer día elegido desde que se pide (hoy incluido)', () => {
    expect(nextCheckInDate({ every: 1, weekday: 1, since: '2026-12-14' }, '2026-12-14')).toBe('2026-12-14');
    expect(nextCheckInDate({ every: 1, weekday: 5, since: '2026-12-14' }, '2026-12-14')).toBe('2026-12-18');
    expect(nextCheckInDate({ every: 2, weekday: 0, since: '2026-12-16' }, '2026-12-16')).toBe('2026-12-20');
  });
  it('después, cada `every` semanas desde el primero', () => {
    const r = { every: 2, weekday: 1, since: '2026-12-14' };
    expect(nextCheckInDate(r, '2026-12-15')).toBe('2026-12-28');
    expect(nextCheckInDate(r, '2026-12-28')).toBe('2026-12-28');
    expect(nextCheckInDate({ ...r, every: 4 }, '2027-01-01')).toBe('2027-01-11');
  });
  it('sin petición, null', () => {
    expect(nextCheckInDate(null, '2026-12-14')).toBeNull();
    expect(nextCheckInDate({ every: 1, weekday: null, since: '2026-12-14' }, '2026-12-14')).toBeNull();
  });
});
