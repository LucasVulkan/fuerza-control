import { describe, it, expect } from 'vitest';
import { sessionToText, formatDone, SEP, parseSessionText, readAnswer, parseRx, exerciseIndex, resolveName } from './sessionText';
import { compose } from './exerciseIdentity';
import { EXERCISE_LIBRARY as LIB } from '../data/exerciseLibrary';
import es from '../locales/es.json';
import en from '../locales/en.json';

// Un `t` de verdad en miniatura: claves con punto, plural `_one/_other` e
// interpolación. Así el test lee los textos que verá el cliente.
const makeT = (dict) => (key, opts = {}) => {
  const get = (k) => k.split('.').reduce((o, p) => o?.[p], dict);
  const plural = opts.count != null ? get(`${key}_${opts.count === 1 ? 'one' : 'other'}`) : null;
  const raw = plural ?? get(key) ?? key;
  return String(raw).replace(/\{\{(\w+)\}\}/g, (_, v) => opts[v] ?? '');
};
const t = makeT(es);

const sets = (weight, reps, n) => Array.from({ length: n }, () => ({ weight, reps, done: true }));

describe('sessionToText', () => {
  const template = {
    label: 'C',
    name: 'Pierna fuerza',
    exercises: [
      { exerciseId: 'squat_barbell', sets: 4, minReps: 6, maxReps: 6 },
      { exerciseId: 'bulgarian_split_squat', sets: 3, minReps: 10, maxReps: 10 },
      { exerciseId: 'plank', sets: 3, inputType: 'time', minTime: 40, maxTime: 40, progressionModel: 'time_progression' },
      { exerciseId: 'burpee', sets: 3 },
    ],
    blocks: [{
      id: 'b1', format: 'amrap', capSec: 720, name: null,
      movements: [{ exerciseId: 'burpee', amount: 10, unit: 'reps' }, { exerciseId: 'burpee', amount: 200, unit: 'm' }],
    }],
  };

  it('una línea por ejercicio: nombre · receta, y los dos puntos para contestar', () => {
    const lines = sessionToText(template, LIB, t, { language: 'es' }).split('\n');
    expect(lines[0]).toBe('Sesión C · Pierna fuerza');
    expect(lines[1]).toBe('Sentadilla con barra · 4x6:');
    expect(lines[2]).toBe('Sentadilla búlgara · 3x10 c/p:');
    expect(lines[3]).toBe(`${LIB.plank.name} · 3x40s:`);
    expect(lines[4]).toBe(`${LIB.burpee.name} · 3x8-12:`);
    expect(lines[5]).toBe(`AMRAP 12' · 10 ${LIB.burpee.name}, 200 m ${LIB.burpee.name}:`);
    expect(lines[6]).toBe('');
    expect(lines[7]).toBe(es.sessionText.howTo);
  });

  it('con historial, el peso de hoy: el que sugiere el motor, o el último', () => {
    // 4x6 a 100 completas en doble progresión con tope en 6 → toca subir.
    const last = { squat_barbell: { sets: sets(100, 6, 4) }, bulgarian_split_squat: { sets: sets(20, 7, 3) } };
    const text = sessionToText(template, LIB, t, {
      language: 'es', fmtWeight: (kg) => `${kg}kg`, recentExercises: (ex) => (last[ex.exerciseId] ? [last[ex.exerciseId]] : []),
    });
    const [, squat, bulg, plank] = text.split('\n');
    expect(squat).toMatch(/^Sentadilla con barra · 4x6 · 10\d(\.5)?kg:$/);
    expect(squat).not.toBe('Sentadilla con barra · 4x6 · 100kg:');
    // Se quedó corto (7 de 10): el motor pide bajar, y eso es lo que sale.
    expect(bulg).toMatch(/^Sentadilla búlgara · 3x10 c\/p · 1\d(\.5)?kg:$/);
    // Sin historial ni peso, la línea no cambia.
    expect(plank).toBe(`${LIB.plank.name} · 3x40s:`);
  });

  it('Por esfuerzo: «3x5 @RPE8» y el peso que calcula el motor, que el pegado sigue leyendo', () => {
    const tpl = { label: 'A', name: 'Fuerza', exercises: [
      { exerciseId: 'skull_crusher', sets: 3, minReps: 5, maxReps: 5, progression: { type: 'effort', targetRpe: 8 } },
    ] };
    // 80 × 5 a RPE 6: más fácil de lo previsto → 82.5 con paso 2.5 (P10-effort-progression.md §2.2; con RPE 7 sería 80 desde P24-05).
    const last = { sets: [1, 2, 3].map(() => ({ weight: '80', reps: '5', rpe: '6', done: true })) };
    const line = sessionToText(tpl, LIB, t, { language: 'es', fmtWeight: (kg) => `${kg}kg`, recentExercises: () => [last] })
      .split('\n')[1];
    expect(line).toBe(`${LIB.skull_crusher.name} · 3x5 @RPE8 · 82.5kg:`);
    expect(parseRx('3x5 @RPE8')).toEqual({ sets: 3, reps: 5 });
  });

  it('una sesión libre sin letra titula solo con el nombre', () => {
    const text = sessionToText({ name: 'Brazos', exercises: [] }, LIB, t, { language: 'es' });
    expect(text.split('\n')[0]).toBe('Brazos');
    // Una sin nombre propio se llama «Sesión A»: no sale dos veces.
    expect(sessionToText({ label: 'A', name: 'Sesión A', exercises: [] }, LIB, t, { language: 'es' })
      .split('\n')[0]).toBe('Sesión A');
  });

  // Lo que hace fiable la C22: el nombre de cada línea, cortado en el primer
  // ` · `, encuentra SU ejercicio y ningún otro. Para toda la biblioteca y en
  // los dos idiomas.
  it.each([['es', 'name', es], ['en', 'nameEn', en]])('ida y vuelta de nombres (%s)', (language, field, dict) => {
    const norm  = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const index = new Map();
    for (const [id, def] of Object.entries(LIB)) {
      const k = norm(def[field] ?? def.name);
      index.set(k, [...(index.get(k) ?? []), id]);
    }
    const ids  = Object.keys(LIB);
    const text = sessionToText(
      { exercises: ids.map((exerciseId) => ({ exerciseId, sets: 3 })) },
      LIB, makeT(dict), { language },
    );
    const back = text.split('\n').filter((l) => l.endsWith(':')).map((l) => index.get(norm(l.split(SEP)[0])));
    expect(back).toEqual(ids.map((id) => [id]));
  });
});

describe('readAnswer (§6.2)', () => {
  const rx = { sets: 4, reps: 6 };
  const w  = (list) => list?.map((s) => [s.weight, s.reps, s.time, s.rpe]);

  it('vacío es que no lo hizo; «ok» es la receta con el peso del texto', () => {
    expect(readAnswer('', rx, 100)).toBeNull();
    expect(readAnswer('  ', rx, 100)).toBeNull();
    expect(w(readAnswer('ok', rx, 102.5))).toEqual(Array(4).fill([102.5, 6, '', '']));
    // Con un rango, «ok» es el de abajo: lo seguro (QA 28-sep, «¿12 o 15?»).
    expect(w(readAnswer('OK', parseRx('3x12-15'), 4))).toEqual(Array(3).fill([4, 12, '', '']));
    // «ok» sin receta (texto a mano) no dice nada.
    expect(readAnswer('ok', null)).toBeNull();
  });

  it('un número: ese peso en todas las series, con las reps de la receta', () => {
    expect(w(readAnswer('105', rx, 100))).toEqual(Array(4).fill([105, 6, '', '']));
    expect(w(readAnswer('105kg', rx))).toEqual(Array(4).fill([105, 6, '', '']));
  });

  it('una lista: una serie por elemento, AxB es peso × reps', () => {
    expect(w(readAnswer('100x6 100x6 95x5', rx))).toEqual([[100, 6, '', ''], [100, 6, '', ''], [95, 5, '', '']]);
    expect(w(readAnswer('100 x 6, 100 x 6', rx))).toEqual([[100, 6, '', ''], [100, 6, '', '']]);
    expect(w(readAnswer('100 100 95', rx))).toEqual([[100, 6, '', ''], [100, 6, '', ''], [95, 6, '', '']]);
    expect(w(readAnswer('100 100 95, la última me costó', rx)).length).toBe(3);
  });

  it('NxR suelto son series × reps; NxRxW y NxR W llevan peso', () => {
    expect(w(readAnswer('3x10', null))).toEqual(Array(3).fill(['', 10, '', '']));
    expect(w(readAnswer('4x6 100', null))).toEqual(Array(4).fill([100, 6, '', '']));
    expect(w(readAnswer('4x6x100', null))).toEqual(Array(4).fill([100, 6, '', '']));
    expect(w(readAnswer('4x6 @100kg', null))).toEqual(Array(4).fill([100, 6, '', '']));
    // Con más de 10 delante ya es un peso, en todas las series de la receta.
    expect(w(readAnswer('100x6', rx))).toEqual(Array(4).fill([100, 6, '', '']));
  });

  it('la coma solo separa con espacio: 102,5 es decimal', () => {
    expect(w(readAnswer('102,5', rx))).toEqual(Array(4).fill([102.5, 6, '', '']));
    expect(w(readAnswer('100, 95', rx))).toEqual([[100, 6, '', ''], [95, 6, '', '']]);
  });

  it('RPE: pegado a una serie es de esa serie; al final de la línea, de todas', () => {
    expect(w(readAnswer('100x6@8 100x6 @8 95x5@9', rx)).map((s) => s[3])).toEqual(['8', '8', '9']);
    expect(w(readAnswer('4x6 100 @8', null))).toEqual(Array(4).fill([100, 6, '', '8']));
    expect(w(readAnswer('100 100 @7.5', rx)).map((s) => s[3])).toEqual(['7.5', '7.5']);
  });

  it('tiempo: con receta de tiempo los números son segundos', () => {
    const rxT = { sets: 3, time: 40 };
    expect(w(readAnswer('ok', rxT))).toEqual(Array(3).fill(['', '', 40, '']));
    expect(w(readAnswer('40 35 30', rxT))).toEqual([['', '', 40, ''], ['', '', 35, ''], ['', '', 30, '']]);
    expect(w(readAnswer("1' 45s", rxT))).toEqual([['', '', 60, ''], ['', '', 45, '']]);
  });
});

describe('parseRx', () => {
  it('lee las recetas que escribe sessionToText', () => {
    expect(parseRx('4x6')).toEqual({ sets: 4, reps: 6 });
    expect(parseRx('3x8-12')).toEqual({ sets: 3, reps: 8 });
    expect(parseRx('3x10 c/p')).toEqual({ sets: 3, reps: 10 });
    expect(parseRx('3x40s')).toEqual({ sets: 3, time: 40 });
    expect(parseRx('3x20-40s')).toEqual({ sets: 3, time: 20 });
    expect(parseRx('3 series')).toEqual({ sets: 3 });
    expect(parseRx('102.5kg')).toBeNull();
  });
});

// Textos reales (§6.1): cada uno que salió mal entra aquí tal cual.
describe('textos reales', () => {
  it('QA 28-sep: «16kgx11», segundos con rango, vacío y «ok» con rango', () => {
    const { header, lines } = parseSessionText([
      'Sesión A · Sesión A',
      'Aperturas con mancuernas · 3x12-15 · 7kg:15x12 16kgx11 16x11',
      'Back lever · 3x3-15s: 12 13',
      'Burpee · 3 series · 4.5kg:',
      'Abducción en máquina · 3x12-15 · 4kg: ok',
      '',
      es.sessionText.howTo,
    ].join('\n'));
    expect(header).toEqual(['Sesión A', 'Sesión A']);
    const read = lines.filter((l) => !l.ignored).map((l) => readAnswer(l.answer, l.rx, l.hint)
      ?.map((s) => [s.weight, s.reps, s.time]) ?? null);
    expect(read).toEqual([
      // «16kgx11» era una serie perdida: `\b` no separa «kg» de «x».
      [[15, 12, ''], [16, 11, ''], [16, 11, '']],
      // Un ejercicio de segundos con rango: son segundos, no pesos.
      [['', '', 12], ['', '', 13]],
      null,
      Array(3).fill([4, 12, '']),
    ]);
  });
});

describe('textos reales, las reps', () => {
  it('QA 28-sep: «80 70 60 x13» son 13 en las tres, con espacio o pegado', () => {
    const rx = { sets: 3, reps: 12 };
    const w  = (list) => list.map((s) => [s.weight, s.reps]);
    expect(w(readAnswer('80 70 60 x13', rx))).toEqual([[80, 13], [70, 13], [60, 13]]);
    expect(w(readAnswer('80, 70, 60 x 13', rx))).toEqual([[80, 13], [70, 13], [60, 13]]);
    expect(w(readAnswer('80/70/60 x13 @8', rx))).toEqual([[80, 13], [70, 13], [60, 13]]);
    expect(readAnswer('80 70 60 x13 @8', rx).map((s) => s.rpe)).toEqual(['8', '8', '8']);
    expect(w(readAnswer('80 70 60x13', rx))).toEqual([[80, 13], [70, 13], [60, 13]]);
    expect(w(readAnswer('100 100 95x5', rx))).toEqual([[100, 5], [100, 5], [95, 5]]);
    // «3 x 10» sigue siendo series × reps: hace falta una lista delante.
    expect(w(readAnswer('3 x 10', null))).toEqual(Array(3).fill(['', 10]));
  });
});

describe('textos reales, la cabecera', () => {
  it('QA 28-sep: el nombre del cliente en su propia línea no se come la de la sesión', () => {
    const { header, lines } = parseSessionText('Ana García\nSesión A · Sesión A\nBurpee · 3 series: ok');
    expect(header).toEqual(['Ana García', 'Sesión A', 'Sesión A']);
    expect(lines.map((l) => l.name)).toEqual(['Burpee']);
  });
});

describe('parseSessionText', () => {
  it('cabecera, líneas nuestras, a mano, notas e instrucciones', () => {
    const { header, lines } = parseSessionText([
      '*Ana García · Sesión C · Pierna fuerza*',
      'Sentadilla con barra · 4x6 · 102.5kg: 105',
      'Sentadilla búlgara · 3x10 c/p:',
      "AMRAP 12' · 10 Burpee: 5+3",
      'press banca 80 80 75',
      'me costó mucho hoy',
      '',
      es.sessionText.howTo,
    ].join('\n'));
    expect(header).toEqual(['Ana García', 'Sesión C', 'Pierna fuerza']);
    expect(lines.map((l) => (l.ignored ? null : [l.name, l.answer]))).toEqual([
      ['Sentadilla con barra', '105'],
      ['Sentadilla búlgara', ''],
      ["AMRAP 12'", '5+3'],
      ['press banca', '80 80 75'],
      null,
      null,
    ]);
    expect(lines[0]).toMatchObject({ rx: { sets: 4, reps: 6 }, hint: 102.5, block: false });
    expect(lines[2].block).toBe(true);
  });

  it('un for time se contesta con «12:30»: parte por el primer «:»', () => {
    const { lines } = parseSessionText('For time 3 rondas · 10 Burpee: 12:30');
    expect(lines[0]).toMatchObject({ block: true, answer: '12:30' });
  });

  it('sin cabecera: la primera línea con números ya es un ejercicio', () => {
    const { header, lines } = parseSessionText('sentadilla 100 100 95\nbanca 60x8, 60x8');
    expect(header).toBeNull();
    expect(lines.map((l) => l.name)).toEqual(['sentadilla', 'banca']);
  });
});

describe('ida y vuelta completa', () => {
  it('lo que sale de sessionToText, con «ok» detrás, se lee entero y cada línea da su ejercicio', () => {
    const template = {
      label: 'C', name: 'Pierna fuerza',
      exercises: [
        { exerciseId: 'squat_barbell', sets: 4, minReps: 6, maxReps: 6 },
        { exerciseId: 'bulgarian_split_squat', sets: 3, minReps: 10, maxReps: 10 },
        { exerciseId: 'plank', sets: 3, inputType: 'time', minTime: 40, maxTime: 40, progressionModel: 'time_progression' },
      ],
    };
    const last = { squat_barbell: { sets: sets(100, 6, 4) } };
    const text = sessionToText(template, LIB, t, {
      language: 'es', clientName: 'Ana García', recentExercises: (ex) => (last[ex.exerciseId] ? [last[ex.exerciseId]] : []),
    }).split('\n').map((l) => (l.endsWith(':') ? `${l} ok` : l)).join('\n');

    const { header, lines } = parseSessionText(text);
    expect(header).toEqual(['Ana García', 'Sesión C', 'Pierna fuerza']);
    const find = exerciseIndex(LIB, {}, template.exercises.map((e) => e.exerciseId));
    const read = lines.filter((l) => !l.ignored);
    expect(read.map((l) => find(l.name))).toEqual(['squat_barbell', 'bulgarian_split_squat', 'plank']);
    expect(read.map((l) => readAnswer(l.answer, l.rx, l.hint).length)).toEqual([4, 3, 3]);
    expect(readAnswer(read[0].answer, read[0].rx, read[0].hint)[0]).toMatchObject({ reps: 6 });
    expect(read[0].hint).toBeGreaterThan(100);
    expect(lines.filter((l) => l.ignored)).toHaveLength(1); // las instrucciones
  });

  it('los alias del entrenador resuelven lo escrito a mano', () => {
    const find = exerciseIndex(LIB, { banca: 'squat_barbell', fantasma: 'no_existe' });
    expect(find('Banca')).toBe('squat_barbell');
    expect(find('fantasma')).toBeNull();
    expect(find('SENTADILLA CON BARRA')).toBe('squat_barbell');
  });
});

// P09-exercise-variants.md §5.2: la variante viaja con « · » y el lector la separa.
describe('variantes en el texto', () => {
  const template = {
    label: 'B', name: 'Tirón',
    exercises: [
      { exerciseId: 'pulldown', sets: 3, minReps: 8, maxReps: 10, variant: { grip: 'pronated', width: 'wide' } },
      { exerciseId: 'cable_row', sets: 3, minReps: 10, maxReps: 12 },
    ],
  };

  it('la variante va detrás del nombre, antes de la receta', () => {
    const text = sessionToText(template, LIB, t, { language: 'es' });
    expect(text).toContain(`Jalón al pecho${SEP}Prono${SEP}Ancho${SEP}3x8-10:`);
    expect(text).toContain(`Remo en polea${SEP}3x10-12:`);
  });

  it('ida y vuelta: el nombre y su variante se reconocen', () => {
    const text = sessionToText(template, LIB, t, { language: 'es' }).replace('3x8-10:', '3x8-10: 60x10 60x9 55x10');
    const { lines } = parseSessionText(text);
    const find = exerciseIndex(LIB);
    const jalon = lines.find((l) => l.name.startsWith('Jalón'));
    expect(jalon.rx).toEqual({ sets: 3, reps: 8 });
    expect(resolveName(jalon.nameSegs, find)).toEqual({ exerciseId: 'pulldown', variant: { grip: 'pronated', width: 'wide' } });
    const remo = lines.find((l) => l.name.startsWith('Remo'));
    expect(resolveName(remo.nameSegs, find)).toEqual({ exerciseId: 'cable_row', variant: null });
  });

  it('un ejercicio aparte que existe gana al nombre con variante', () => {
    const { id, def } = compose({ root: 'pulldown', variant: { grip: 'pronated', width: 'wide' } }, LIB);
    const find = exerciseIndex({ ...LIB, [id]: def });
    expect(resolveName(['Jalón al pecho', 'Prono', 'Ancho'], find)).toEqual({ exerciseId: id, variant: null });
  });

  it('lo que sobra y no es variante se ignora; en inglés también se lee', () => {
    const find = exerciseIndex(LIB);
    expect(resolveName(['Jalón al pecho', 'agarre raro'], find)).toEqual({ exerciseId: 'pulldown', variant: null });
    expect(resolveName(['Lat Pulldown', 'Neutral'], find)).toEqual({ exerciseId: 'pulldown', variant: { grip: 'neutral' } });
  });
});

describe('formatDone (P24 §13.2)', () => {
  const S = (weight, reps, rpe, row) => ({ weight, reps, rpe, done: true, ...(row != null ? { row } : {}) });

  it('series seguidas iguales en una pastilla, con el RPE de cada una', () => {
    const p = formatDone([S(100, 5, 7.5), S(100, 5, 8), S(100, 5, 8.5)]);
    expect(p.map((x) => x.text)).toEqual(['3× 5 · 100 kg @7,5/8/8,5']);
    expect(p[0]).toMatchObject({ n: 3, label: '5 · 100 kg @7,5/8/8,5' });
  });

  it('si cambian reps o peso, otra pastilla; el N× solo con más de una', () => {
    const p = formatDone([S(100, 5, 8), S(100, 5, 9), S(100, 4, 10)]);
    expect(p.map((x) => x.text)).toEqual(['2× 5 · 100 kg @8/9', '4 · 100 kg @10']);
    expect(formatDone([S(100, 5), S(105, 5), S(100, 5)]).map((x) => x.text))
      .toEqual(['5 · 100 kg', '5 · 105 kg', '5 · 100 kg']);
  });

  it('sin RPE no hay @; una serie sin RPE entre otras sale con –', () => {
    expect(formatDone([S(80, 8), S(80, 8)])[0].text).toBe('2× 8 · 80 kg');
    expect(formatDone([S(80, 8, 7), S(80, 8)])[0].text).toBe('2× 8 · 80 kg @7/–');
  });

  it('con filas, nunca se agrupa entre filas (por `row` o por las series de la rx)', () => {
    const rx = { rows: [{ sets: 1 }, { sets: 1 }] };
    expect(formatDone([S(100, 5), S(100, 5)], rx).map((x) => [x.row, x.text])).toEqual([[0, '5 · 100 kg'], [1, '5 · 100 kg']]);
    expect(formatDone([S(100, 5, null, 0), S(100, 5, null, 0)]).map((x) => x.text)).toEqual(['2× 5 · 100 kg']);
  });

  it('en tiempo, segundos; sin peso, solo lo demás; unidad y decimal a elección', () => {
    const rx = { measure: 'time' };
    expect(formatDone([{ time: 40, done: true }, { time: 40, done: true }], rx)[0].text).toBe('2× 40 s');
    expect(formatDone([S(102.5, 5)], null, { unit: 'lb', decimal: '.' })[0].text).toBe('5 · 102.5 lb');
  });

  it('ignora lo no hecho', () => {
    expect(formatDone([S(100, 5), { weight: '', reps: '', done: false }]).map((x) => x.text)).toEqual(['5 · 100 kg']);
  });
});
