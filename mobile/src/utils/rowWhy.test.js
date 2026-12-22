import { describe, it, expect } from 'vitest';
import { rowWhy, rowDelta, rowRule, rmInfo } from './rowWhy';
import { resolveRx } from './rx';

const t = (k, p) => (p ? `${k} ${JSON.stringify(p)}` : k);
const rxOf = (rows, extra = {}) => resolveRx({ rows, ...extra }, null);
const last = (row, weight, reps) => reps.map((r) => ({ row, weight, reps: String(r) }));

describe('rowDelta', () => {
  const rx = rxOf([{ sets: 3, target: 5 }]);
  it('con peso: contra la primera serie de esa fila', () => {
    expect(rowDelta({ rx, ri: 0, kgs: [102.5], lastSets: last(0, '100', [5, 5]) })).toMatchObject({ dir: 'up', field: 'kg', unit: 'kg', amount: 2.5, good: true });
    expect(rowDelta({ rx, ri: 0, kgs: [95], lastSets: last(0, '100', [5]) })).toMatchObject({ dir: 'down', amount: 5, good: false });
    expect(rowDelta({ rx, ri: 0, kgs: [100], lastSets: last(0, '100', [5]) }).dir).toBe('same');
  });
  it('sin última vez de esa fila: primera vez', () => {
    expect(rowDelta({ rx: rxOf([{ sets: 1, target: 5 }, { sets: 1, target: 5 }]), ri: 1, kgs: [100, 90], lastSets: last(0, '100', [5]) }).dir).toBe('first');
  });
  it('sin peso: las reps (o los segundos)', () => {
    const r = rxOf([{ sets: 3, target: 16 }], { measure: 'reps', weighted: false });
    expect(rowDelta({ rx: r, ri: 0, lastSets: last(0, '', [14]) })).toMatchObject({ dir: 'up', field: 'reps', unit: 'reps', amount: 2 });
    const tm = rxOf([{ sets: 3, target: 35 }], { measure: 'time', weighted: false });
    expect(rowDelta({ rx: tm, ri: 0, lastSets: [{ row: 0, time: '30' }] })).toMatchObject({ unit: 's', amount: 5 });
  });
  it('asistida: bajar el número es progreso', () => {
    expect(rowDelta({ rx, ri: 0, kgs: [25], lastSets: last(0, '30', [5]), assist: true })).toMatchObject({ dir: 'down', good: true });
  });
});

describe('rowWhy', () => {
  const base = { t, kgs: [100, 90], lastSets: [...last(0, '100', [5]), ...last(1, '90', [8])] };
  it('normal: el motivo del motor y solo la condición para subir', () => {
    const r = rowWhy(rxOf([{ sets: 3, target: 5 }]), 0, { ...base, chip: { why: 'Salió bien' }, rule: { action: 'Sube 2,5 kg', when: 'cuando todas lleguen a 5', down: 'Si falla, baja' } });
    expect(r.why).toBe('Salió bien');
    expect(r.rule).toBe('workout.row.upWhen {"when":"cuando todas lleguen a 5"}.');
    // En rango, el motivo solo (la meta va en la regla, no dos veces).
    expect(rowWhy(rxOf([{ sets: 3, target: '12-15' }]), 0, { ...base, chip: { reason: 'range', why: 'Llega a 15…' } }).why).toContain('workout.row.whyRange');
  });
  it('«= Igual» siempre lleva motivo', () => {
    const r = rowWhy(rxOf([{ sets: 3, target: 5 }]), 0, { ...base, kgs: [100], chip: {}, rule: { action: 'Sube 2,5 kg' } });
    expect(r.delta.dir).toBe('same');
    expect(r.why).toBe('workout.row.hold');
  });
  it('sobre la anterior: de lo previsto o, si ya está apuntada, de lo levantado', () => {
    const rx = rxOf([{ sets: 1, target: 5 }, { sets: 1, target: 8, type: 'prev', from: -10 }]);
    expect(rowWhy(rx, 1, base).why).toContain('workout.row.prev ');
    expect(rowWhy(rx, 1, base).why).toContain('"kg":"100 kg"');
    const done = rowWhy(rx, 1, { ...base, sets: [{ weight: '105', done: true }, {}] });
    expect(done.why).toContain('workout.row.prevLifted');
    expect(done.why).toContain('105 kg');
    expect(done.rule).toBe('');
  });
  it('drop y descanso-pausa llevan «las que salgan»', () => {
    const rx = rxOf([{ sets: 1, target: 5 }, { sets: 1, target: 8, type: 'drop', from: -20 }, { sets: 1, target: 3, type: 'rp', rest: 15 }]);
    expect(rowWhy(rx, 1, base).why).toBe('workout.row.drop {"pct":20} workout.row.min {"n":8}');
    expect(rowWhy(rx, 2, base).why).toBe('workout.row.rp {"sec":15} workout.row.min {"n":3}');
    expect(rowWhy(rx, 1, base).rule).toBe('');
  });
  it('% 1RM: con 1RM fijo dice cuánto sube; sin él, nada (lo dice «Tu 1RM»)', () => {
    const rx = rxOf([{ sets: 1, target: 5, pct: 85, type: 'amrap' }], { mode: 'pct', oneRm: { kind: 'fixed', kg: 100, upOnSuccess: 2.5, upEvery: 4 } });
    const r = rowWhy(rx, 0, { ...base, kgs: [85], chip: { oneRm: 100 } });
    expect(r.why).toContain('"pct":85');
    expect(r.why).toContain('workout.row.min');
    expect(r.rule).toContain('workout.row.pctFixedUp');
    expect(rowWhy(rxOf([{ sets: 1, target: 5, pct: 85 }], { mode: 'pct' }), 0, { ...base, kgs: [85] }).rule).toBe('');
  });
  it('preparada por el entrenador: sin motivo ni regla', () => {
    const patch = { rows: [{ sets: 3, target: 5, kg: 70 }], base: [{ sets: 3, target: 5 }] };
    const rx = resolveRx({ rows: [{ sets: 3, target: 5 }] }, null, { patch });
    expect(rowWhy(rx, 0, { ...base, kgs: [70], chip: { why: 'x' } })).toMatchObject({ why: '', rule: '' });
  });
  it('peso de partida (P25-03): dice de qué 1RM y RPE sale, también la primera vez', () => {
    const chip = { reason: 'start', startRpe: 8, oneRm: 123.3, why: 'x', rows: [{ kg: 92.5, start: true }, { kg: 80 }] };
    const rx = rxOf([{ sets: 3, target: 8 }, { sets: 1, target: 5 }]);
    const o = { t, chip, kgs: [92.5, 80], lastSets: last(1, '80', [5]) };
    expect(rowWhy(rx, 0, { ...o, firstTime: { kind: 'weight', value: '8 reps' } }).why).toBe('workout.row.start {"rm":"123.5 kg","reps":8,"rpe":8}');
    expect(rowRule(rx, 0, o)).toBe('workout.row.ruleStart');
    expect(rowWhy(rx, 1, o).why).toBe('workout.row.hold');   // la fila que no cambió sigue con su peso
  });
  it('primera vez: lo de hoy de firstTimeRx', () => {
    const r = rowWhy(rxOf([{ sets: 3, target: 10 }]), 0, { t, kgs: [], lastSets: [], firstTime: { kind: 'weight', value: '10 reps' } });
    expect(r.delta.dir).toBe('first');
    expect(r.why).toContain('workout.progSheet.firstWeight');
  });
});

describe('rmInfo', () => {
  const wr = rxOf([{ sets: 3, target: 5 }]);
  it('fijo, estimado con lo que se apunta o con la última vez', () => {
    expect(rmInfo({ rx: resolveRx({ rows: [{ sets: 1, target: 5 }], oneRm: { kind: 'fixed', kg: 100 } }, null), chip: null, e1rm: 90 })).toEqual({ kg: 100, kind: 'fixed' });
    expect(rmInfo({ rx: wr, chip: { e1rm: 125 }, e1rm: 90 })).toEqual({ kg: 125, kind: 'noted' });
    expect(rmInfo({ rx: wr, chip: null, e1rm: 112.5 })).toEqual({ kg: 112.5, kind: 'last' });
  });
  it('sin peso o sin 1RM, nada', () => {
    expect(rmInfo({ rx: rxOf([{ sets: 1, target: 5 }], { measure: 'reps', weighted: false }), chip: null, e1rm: 90 })).toBeNull();
    expect(rmInfo({ rx: wr, chip: null, e1rm: null })).toBeNull();
  });
});

describe('rowRule — la regla de la derecha de la línea', () => {
  const rows = [{ sets: 1, target: 5 }, { sets: 1, target: 8, type: 'prev', from: -10 }, { sets: 1, target: 8, type: 'drop', from: -20 }, { sets: 1, target: 3, type: 'rp', rest: 15 }, { sets: 1, target: 5, pct: 85 }];
  const rx = rxOf(rows);
  const lastSets = [0, 1, 2, 3, 4].map((row) => ({ row, weight: '100', reps: '5' }));
  const rule = (ri, extra) => rowRule(rx, ri, { t, lastSets, ...extra });
  it('una por tipo de fila', () => {
    expect(rule(0)).toBe('');
    expect(rule(1)).toBe('workout.row.rulePrev {"from":"−10 %","n":1}');
    expect(rule(2)).toBe('workout.row.ruleDrop {"pct":20}');
    expect(rule(3)).toBe('workout.row.ruleRp {"sec":15}');
    expect(rule(4)).toBe('workout.row.rulePct {"pct":85}');
  });
  it('descarga y objetivo nuevo, solo en la primera fila', () => {
    expect(rule(0, { chip: { reason: 'deload' } })).toBe('workout.row.ruleDeload');
    expect(rule(0, { chip: { reason: 'changed' } })).toBe('workout.row.ruleChanged');
    expect(rule(1, { chip: { reason: 'deload' } })).toContain('rulePrev');
  });
  it('sin última vez: primera vez', () => {
    expect(rule(0, { lastSets: [] })).toBe('workout.row.ruleFirst');
  });
});
