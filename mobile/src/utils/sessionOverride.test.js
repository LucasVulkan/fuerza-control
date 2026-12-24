import { describe, test, expect } from 'vitest';
import {
  isEmptyOverride,
  isPrepared,
  overrideStatus,
  consumeOverride,
  stampForSend,
  dropConsumed,
  migrateOverride,
  migrateOverrides,
  headOf,
  headAt,
} from './sessionOverride';
import { exSets, resolveRx, logRx } from './rx';
import { progressionChip, sessionMet } from './progression';

const DAY = 86400000;
const T0  = Date.parse('2026-02-01T10:00:00Z');
const C0  = new Date(T0).toISOString();

// Una cola de uno con lo que se le diga a la cabeza.
const q = (tid, head = {}) => ({ templateId: tid, queue: [{ id: `${tid}1`, createdAt: C0, updatedAt: C0, exercises: { e: { rows: [{ kg: 80 }] } }, ...head }] });

describe('migrateOverride (P24-06)', () => {
  const old = { templateId: 'A', createdAt: C0, sentAt: C0, exercises: {
    sq: { weight: '85', reps: 5, rpe: 8, note: 'suave' },
    pl: { time: '45' },
    vacio: { weight: '' },
  } };

  test('de antes → cola de uno: weight→kg, reps/time→target, rpe→rpe, números', () => {
    const m = migrateOverride(old);
    expect(m.templateId).toBe('A');
    expect(m.queue).toHaveLength(1);
    expect(m.queue[0]).toMatchObject({ createdAt: C0, updatedAt: C0, sentAt: C0 });
    expect(m.queue[0].exercises).toEqual({
      sq: { rows: [{ kg: 85, target: 5, rpe: 8 }], note: 'suave' },
      pl: { rows: [{ target: 45 }] },
    });
  });
  test('idempotente: la forma nueva sale igual (misma referencia)', () => {
    const m = migrateOverride(old);
    expect(migrateOverride(m)).toBe(m);
  });
  test('migrateOverrides: mapa entero; misma referencia si nada cambia; null tal cual', () => {
    const map = migrateOverrides({ A: old });
    expect(map.A.queue).toBeDefined();
    expect(migrateOverrides(map)).toBe(map);
    expect(migrateOverrides(undefined)).toBeUndefined();
  });
});

describe('isPrepared / isEmptyOverride', () => {
  test('solo la nota no es preparado; filas con algo o un sustituto, sí', () => {
    expect(isPrepared({ note: 'x' })).toBe(false);
    expect(isPrepared({ rows: [{}] })).toBe(false);
    expect(isPrepared({ rows: [{ kg: 85 }] })).toBe(true);
    expect(isPrepared({ replaceWith: 'press' })).toBe(true);
    expect(isPrepared(null)).toBe(false);
  });
  test('sin ejercicios → vacío; la nota sola, no; la nota en blanco, vacío', () => {
    expect(isEmptyOverride(q('A', { exercises: {} }))).toBe(true);
    expect(isEmptyOverride(null)).toBe(true);
    expect(isEmptyOverride(q('A', { exercises: { e: { note: 'suave hoy' } } }))).toBe(false);
    expect(isEmptyOverride(q('A', { exercises: { e: { note: '   ' } } }))).toBe(true);
    expect(isEmptyOverride(q('A'))).toBe(false);
  });
});

describe('overrideStatus (sobre la cabeza)', () => {
  const ov = q('push');

  test('ninguna sesión de la plantilla → pending', () => {
    expect(overrideStatus(ov, [{ sessionTemplateId: 'pull', timestamp: T0 + DAY }])).toBe('pending');
  });
  test('una sesión de la plantilla después → consumed; antes, no', () => {
    expect(overrideStatus(ov, [{ sessionTemplateId: 'push', timestamp: T0 + DAY }])).toBe('consumed');
    expect(overrideStatus(ov, [{ sessionTemplateId: 'push', timestamp: T0 - DAY }])).toBe('pending');
  });
  test('manda sentAt sobre createdAt', () => {
    const sent = q('push', { sentAt: new Date(T0 + 2 * DAY).toISOString() });
    expect(overrideStatus(sent, [{ sessionTemplateId: 'push', timestamp: T0 + DAY }])).toBe('pending');
  });
  test('null → none; la forma de antes también se entiende', () => {
    expect(overrideStatus(null, [])).toBe('none');
    expect(overrideStatus({ templateId: 'push', createdAt: C0, exercises: {} }, [{ sessionTemplateId: 'push', timestamp: T0 + DAY }])).toBe('consumed');
  });
});

describe('consumeOverride: quita la cabeza', () => {
  test('cola de uno → desaparece la plantilla, sin mutar la entrada', () => {
    const overrides = { push: q('push'), pull: q('pull') };
    const next = consumeOverride(overrides, 'push');
    expect(Object.keys(next)).toEqual(['pull']);
    expect(overrides.push).toBeDefined();
  });
  test('cola de dos → pasa la siguiente a cabeza', () => {
    const two = { templateId: 'push', queue: [{ id: 'a', exercises: {} }, { id: 'b', exercises: {} }] };
    const next = consumeOverride({ push: two }, 'push');
    expect(headOf(next.push).id).toBe('b');
    expect(two.queue).toHaveLength(2);
  });
  test('plantilla ausente → igual; mapa indefinido → {}', () => {
    const overrides = { pull: q('pull') };
    expect(consumeOverride(overrides, 'push')).toEqual(overrides);
    expect(consumeOverride(undefined, 'push')).toEqual({});
  });
});

describe('stampForSend / dropConsumed (P24-01, sobre la cabeza)', () => {
  const NOW = '2026-02-03T10:00:00.000Z';
  const SENT = '2026-02-02T10:00:00.000Z';

  test('sin sentAt → se re-sella la cabeza', () => {
    const h = headOf(stampForSend({ A: q('A') }, NOW).A);
    expect(h.createdAt).toBe(NOW);
    expect(h.sentAt).toBe(NOW);
  });
  test('ya enviado y sin cambios → tal cual', () => {
    const ov = q('A', { sentAt: SENT, updatedAt: C0 });
    expect(stampForSend({ A: ov }, NOW).A).toBe(ov);
  });
  test('editado tras el envío → se re-sella', () => {
    const ov = q('B', { sentAt: SENT, updatedAt: '2026-02-02T11:00:00.000Z' });
    expect(headOf(stampForSend({ B: ov }, NOW).B).createdAt).toBe(NOW);
  });
  test('caso spec: A hecha, se edita B y se envía → A no se re-sella', () => {
    const A = q('A', { createdAt: SENT, sentAt: SENT });
    const B = q('B', { createdAt: SENT, sentAt: SENT, updatedAt: '2026-02-02T12:00:00.000Z' });
    const out = stampForSend({ A, B }, NOW);
    expect(headOf(out.A).createdAt).toBe(SENT);
    expect(headOf(out.B).createdAt).toBe(NOW);
  });
  test('solo se re-sella la cabeza; el resto de la cola va igual', () => {
    const ov = { templateId: 'A', queue: [{ id: 'a', exercises: {} }, { id: 'b', createdAt: C0, exercises: {} }] };
    const out = stampForSend({ A: ov }, NOW).A;
    expect(out.queue[0].sentAt).toBe(NOW);
    expect(out.queue[1]).toBe(ov.queue[1]);
  });
  test('dropConsumed quita las consumidas y deja las pendientes', () => {
    const A = q('A', { createdAt: SENT, sentAt: SENT });
    const B = q('B', { createdAt: SENT, sentAt: SENT });
    const log = [{ sessionTemplateId: 'A', timestamp: Date.parse('2026-02-02T18:00:00Z') }];
    expect(Object.keys(dropConsumed({ A, B }, log))).toEqual(['B']);
  });
  test('dropConsumed no quita una cabeza editada tras el envío y sin reenviar (A3)', () => {
    const A = q('A', { createdAt: SENT, sentAt: SENT, updatedAt: '2026-02-03T09:00:00.000Z' });
    const log = [{ sessionTemplateId: 'A', timestamp: Date.parse('2026-02-02T18:00:00Z') }];
    expect(Object.keys(dropConsumed({ A }, log))).toEqual(['A']);
  });
  test('headAt: la cabeza solo vale para un entreno con fecha igual o posterior a su envío (A4)', () => {
    const A = q('A', { createdAt: SENT, sentAt: SENT });
    expect(headAt(A, Date.parse(SENT) - DAY)).toBeNull();
    expect(headAt(A, Date.parse(SENT))).toBe(headOf(A));
  });
  test('dropConsumed no quita lo que aún no se ha enviado (salvo requireSent: false, el móvil del cliente)', () => {
    const A = q('A');
    const log = [{ sessionTemplateId: 'A', timestamp: T0 + DAY }];
    expect(Object.keys(dropConsumed({ A }, log))).toEqual(['A']);
    expect(Object.keys(dropConsumed({ A }, log, { requireSent: false }))).toEqual([]);
  });
});

describe('resolveRx con parche (§10)', () => {
  const ex = { exerciseId: 'sq', rows: [{ sets: 3, target: [8, 12] }] };
  const BB = { equipment: ['barbell'], weightStep: 2.5 };

  test('filas enteras con kg; prepared solo lo cambiado respecto a base', () => {
    const two = { mode: 'rpe', rows: [{ sets: 2, target: 8 }, { sets: 1, target: 5 }] };
    const base = two.rows;
    const rx = resolveRx(two, BB, { patch: { base, rows: [{ sets: 2, target: 8, kg: 85 }, { target: 3, sets: 2, rpe: 9 }] } });
    expect(rx.rows).toEqual([{ sets: 2, target: 8, kg: 85 }, { sets: 2, target: 3, rpe: 9 }]);
    expect(exSets(rx)).toBe(4);
    expect(rx.prepared).toEqual([{ kg: 85 }, { sets: 2, target: 3, rpe: 9 }]);
    expect(rx.patchDropped).toBe(false);
  });
  test('va después de la etapa (base = las filas con la etapa ya aplicada)', () => {
    const base = [{ sets: 4, target: [10, 14] }];
    const rx = resolveRx(ex, BB, { stageDelta: { setsDelta: 1, repsShift: 2 }, patch: { base, rows: [{ sets: 4, target: 5 }] } });
    expect(rx.rows[0]).toMatchObject({ sets: 4, target: 5 });
  });
  test('fila añadida al preparar → vale', () => {
    const rx = resolveRx(ex, BB, { patch: { base: [{ sets: 3, target: [8, 12] }], rows: [{ sets: 3, target: [8, 12], kg: 85 }, { sets: 1, target: 5, kg: 80 }] } });
    expect(rx.patchDropped).toBe(false);
  });
  test('programa con otro número de filas que base → se descarta y avisa', () => {
    const rx = resolveRx(ex, BB, { patch: { base: [{ sets: 3, target: [8, 12] }, { sets: 1, target: 5 }], rows: [{ sets: 3, target: [8, 12], kg: 85 }, { sets: 1, target: 5, kg: 80 }] } });
    expect(rx.patchDropped).toBe(true);
    expect(rx.prepared).toBeNull();
    expect(rx.rows).toEqual([{ sets: 3, target: [8, 12] }]);
  });
  test('sin filas en el parche (solo nota) → nada que aplicar ni descartar', () => {
    const rx = resolveRx(ex, BB, { patch: { note: 'suave' } });
    expect(rx.patchDropped).toBe(false);
    expect(rx.prepared).toBeNull();
  });
  test('logRx guarda el kg pedido de cada fila', () => {
    const rx = resolveRx({ rows: [{ sets: 2, target: 8 }, { sets: 1, target: 5 }] }, BB, { patch: { base: [{ sets: 2, target: 8 }, { sets: 1, target: 5 }], rows: [{ sets: 2, target: 8, kg: 85 }, { sets: 1, target: 5, kg: 90 }] } });
    expect(logRx(rx).rows.map((r) => r.kg)).toEqual([85, 90]);
  });
});

describe('Probar P24-06', () => {
  const BB = { equipment: ['barbell'], weightStep: 2.5 };
  const t = () => '';
  const ex = { exerciseId: 'sq', rows: [{ sets: 3, target: [8, 12] }], progression: { up: 'weight', increment: { type: 'fixed', value: 2.5 } } };
  const done = (kg, reps) => reps.map((r) => ({ weight: String(kg), reps: String(r), row: 0, done: true }));
  const entry = (rx, kg, reps) => ({ exerciseId: 'sq', sets: done(kg, reps), rx: logRx(rx) });

  test('preparas 85, hace 85 y la siguiente vuelve a la progresión desde 85', () => {
    const rx = resolveRx(ex, BB, { patch: { base: [{ sets: 3, target: [8, 12] }], rows: [{ sets: 3, target: [8, 12], kg: 85 }] } });
    expect(rx.rows[0].kg).toBe(85);
    const chip = progressionChip(ex, BB, [entry(rx, 85, [12, 12, 12])], t);
    expect(chip.suggestedWeight).toBe(87.5);
  });
  test('preparas 3×5 en un 3×8–12 y lo cumple: se juzga contra 3×5 y la siguiente sale de su 1RM', () => {
    const rx = resolveRx(ex, BB, { patch: { base: [{ sets: 3, target: [8, 12] }], rows: [{ sets: 3, target: 5 }] } });
    const log = entry(rx, 80, [5, 5, 5]);
    expect(sessionMet(log).met).toBe(true);
    const chip = progressionChip(ex, BB, [log], t);
    // Sin ninguna a 8–12: peso de partida (P25-03), 80×5 → 1RM 93,3 → 8 a RPE 8.
    expect(chip).toMatchObject({ type: 'hold', reason: 'start', suggestedWeight: 75 });
  });
});

test('con sustituto, los kilos preparados para el otro no le llegan al ejercicio del programa', () => {
  const rows = [{ sets: 3, target: 5 }];
  const patch = { rows: [{ sets: 3, target: 5, kg: 140 }], base: rows };
  expect(resolveRx({ exerciseId: 'x', rows }, {}, { patch }).rows[0].kg).toBe(140);
  expect(resolveRx({ exerciseId: 'x', rows }, {}, { patch: { ...patch, replaceWith: 'y' } }).rows[0].kg).toBeUndefined();
});
