import { describe, it, expect } from 'vitest';
import { regionOf, telUrl, whatsappUrl } from './phone';

describe('phone', () => {
  it('saca la región del locale', () => {
    expect(regionOf('es-ES')).toBe('ES');
    expect(regionOf('en_GB')).toBe('GB');
    expect(regionOf('es')).toBe(null);
  });
  it('tel sin espacios', () => {
    expect(telUrl('612 448 903')).toBe('tel:612448903');
    expect(telUrl('')).toBe(null);
  });
  it('wa.me con el prefijo que toca', () => {
    expect(whatsappUrl('612 448 903', 'ES')).toBe('https://wa.me/34612448903');
    expect(whatsappUrl('+44 7700 900123', 'ES')).toBe('https://wa.me/447700900123');
    expect(whatsappUrl('0044 7700 900123', 'ES')).toBe('https://wa.me/447700900123');
    expect(whatsappUrl('612448903', 'JP')).toBe(null);
    expect(whatsappUrl('', 'ES')).toBe(null);
  });
});
