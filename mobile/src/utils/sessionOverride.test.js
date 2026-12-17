import { describe, test, expect } from 'vitest';
import {
  isEmptyOverride,
  overrideStatus,
  consumeOverride,
  stampForSend,
  dropConsumed,
} from './sessionOverride';

const DAY = 86400000;
const T0  = Date.parse('2026-02-01T10:00:00Z');

describe('isEmptyOverride', () => {
  test('no exercises → empty', () => {
    expect(isEmptyOverride({ exercises: {} })).toBe(true);
    expect(isEmptyOverride(null)).toBe(true);
  });
  test('a weight target makes it non-empty', () => {
    expect(isEmptyOverride({ exercises: { dom: { weight: 22.5 } } })).toBe(false);
  });
  test('a note alone makes it non-empty', () => {
    expect(isEmptyOverride({ exercises: { dom: { note: 'suave hoy' } } })).toBe(false);
  });
  test('a time or rpe target makes it non-empty', () => {
    expect(isEmptyOverride({ exercises: { plank: { time: 45 } } })).toBe(false);
    expect(isEmptyOverride({ exercises: { sq: { rpe: 8 } } })).toBe(false);
  });
  test('blank note only → still empty', () => {
    expect(isEmptyOverride({ exercises: { dom: { note: '   ' } } })).toBe(true);
  });
});

describe('overrideStatus', () => {
  const ov = { templateId: 'push', createdAt: new Date(T0).toISOString(), exercises: {} };

  test('no matching session yet → pending', () => {
    const sessions = [{ sessionTemplateId: 'pull', timestamp: T0 + DAY }];
    expect(overrideStatus(ov, sessions)).toBe('pending');
  });
  test('session of this template after creation → consumed', () => {
    const sessions = [{ sessionTemplateId: 'push', timestamp: T0 + DAY }];
    expect(overrideStatus(ov, sessions)).toBe('consumed');
  });
  test('an earlier session of this template does not consume it', () => {
    const sessions = [{ sessionTemplateId: 'push', timestamp: T0 - DAY }];
    expect(overrideStatus(ov, sessions)).toBe('pending');
  });
  test('null override → none', () => {
    expect(overrideStatus(null, [])).toBe('none');
  });
});

describe('consumeOverride', () => {
  test('removes the template entry and does not mutate the input', () => {
    const overrides = { push: { templateId: 'push' }, pull: { templateId: 'pull' } };
    const next = consumeOverride(overrides, 'push');
    expect(next).toEqual({ pull: { templateId: 'pull' } });
    expect(overrides.push).toBeDefined(); // original untouched
  });
  test('missing template is a no-op', () => {
    const overrides = { pull: { templateId: 'pull' } };
    expect(consumeOverride(overrides, 'push')).toEqual(overrides);
  });
  test('undefined map → empty object', () => {
    expect(consumeOverride(undefined, 'push')).toEqual({});
  });
});

describe('stampForSend / dropConsumed (P24-01)', () => {
  const mk = (tid, extra) => ({ templateId: tid, createdAt: '2026-02-01T10:00:00.000Z', exercises: { e: { reps: 5 } }, ...extra });
  const NOW = '2026-02-03T10:00:00.000Z';

  test('sin sentAt → se re-sella', () => {
    const out = stampForSend({ A: mk('A') }, NOW);
    expect(out.A.createdAt).toBe(NOW);
    expect(out.A.sentAt).toBe(NOW);
  });

  test('ya enviado y sin cambios → tal cual', () => {
    const ov = mk('A', { sentAt: '2026-02-02T10:00:00.000Z', updatedAt: '2026-02-01T09:00:00.000Z' });
    expect(stampForSend({ A: ov }, NOW).A).toBe(ov);
  });

  test('editado tras el envío → se re-sella', () => {
    const ov = mk('B', { sentAt: '2026-02-02T10:00:00.000Z', updatedAt: '2026-02-02T11:00:00.000Z' });
    expect(stampForSend({ B: ov }, NOW).B.createdAt).toBe(NOW);
  });

  test('caso spec: A hecha, se edita B y se envía → A no se re-sella', () => {
    const A = mk('A', { createdAt: '2026-02-02T10:00:00.000Z', sentAt: '2026-02-02T10:00:00.000Z' });
    const B = mk('B', { createdAt: '2026-02-02T10:00:00.000Z', sentAt: '2026-02-02T10:00:00.000Z', updatedAt: '2026-02-02T12:00:00.000Z' });
    const out = stampForSend({ A, B }, NOW);
    expect(out.A.createdAt).toBe('2026-02-02T10:00:00.000Z');
    expect(out.B.createdAt).toBe(NOW);
  });

  test('dropConsumed quita las consumidas y deja las pendientes', () => {
    const A = mk('A', { createdAt: '2026-02-02T10:00:00.000Z', sentAt: '2026-02-02T10:00:00.000Z' });
    const B = mk('B', { createdAt: '2026-02-02T10:00:00.000Z', sentAt: '2026-02-02T10:00:00.000Z' });
    const log = [{ sessionTemplateId: 'A', timestamp: Date.parse('2026-02-02T18:00:00Z') }];
    expect(Object.keys(dropConsumed({ A, B }, log))).toEqual(['B']);
  });

  test('dropConsumed no quita lo que aún no se ha enviado', () => {
    const A = mk('A', { createdAt: '2026-02-02T10:00:00.000Z' });
    const log = [{ sessionTemplateId: 'A', timestamp: Date.parse('2026-02-02T18:00:00Z') }];
    expect(Object.keys(dropConsumed({ A }, log))).toEqual(['A']);
  });
});
