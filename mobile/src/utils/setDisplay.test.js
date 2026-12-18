import { describe, it, expect } from 'vitest';
import { getPillVariant } from './setDisplay';

describe('getPillVariant · cada serie contra su fila (P24-11)', () => {
  const ex = { rows: [{ sets: 2, target: 8 }, { sets: 2, target: 5 }] };
  it('una serie de la fila 2 con 5 reps está hecha', () => {
    expect(getPillVariant({ weight: '100', reps: '5', done: true, row: 1 }, ex)).toBe('done');
  });
  it('con 5 reps en la fila 1 sigue a medias', () => {
    expect(getPillVariant({ weight: '100', reps: '5', done: true, row: 0 }, ex)).toBe('partial');
  });
});
