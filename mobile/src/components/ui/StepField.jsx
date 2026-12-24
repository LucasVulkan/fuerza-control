/**
 * StepField — contador ±, primitiva del rediseño FormaFit.
 *
 * Es el componente `Exercice editor elements` de Figma en sus dos
 * disposiciones: `Caja` (`142:1119`) y `Horizontal` (`160:1198`). Lo usan el
 * editor de ejercicio (grid de VOLUMEN y hojas) y la hoja de etapa del editor
 * de programa.
 */
import { useState, useEffect, useRef } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './Text';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';
import { useSwipeLock } from '../../hooks/useSiblingSwipe';

// ─── StepField (Exercice editor elements / Caja `142:1119` + Horizontal `160:1198`)
//
// Dos disposiciones del mismo componente, las dos de Figma:
//   · `Caja` (por defecto) — label centrado arriba y la fila ±/valor/± abajo.
//     Se usa en el grid 2×2 de VOLUMEN. Figma dibuja dos versiones dentro del
//     propio grid (alto 68 con los botones centrados / hug con los botones a
//     los bordes): es una inconsistencia del mock, aquí van todas iguales.
//   · `Horizontal` — label a la izquierda y los controles a la derecha. Es la
//     que usan las hojas, donde el alto vertical es caro.
// ─── Tres reglas del stepper, cerradas en QA. No romperlas. ──────────────────
//
// 1. **El fondo lo lleva el NÚMERO, no el ±.** La zona del valor va en una celda
//    `bg` —la misma que las celdas del grid de series del entreno (`SetRow`)— y
//    eso es lo que dice "esto se escribe". Los ± van sin caja, sostenidos por el
//    acento pleno. Antes era al revés (± en `surface2`, valor transparente) y
//    con ocho ajustes seguidos en la hoja del planificador el resultado eran
//    veinticuatro rectángulos idénticos. (Excepción en prueba, 23-oct-2026: en
//    la Caja el − y el + son franjas de todo el alto, pegadas a los bordes.)
// 2. **La celda del valor SIEMPRE cae sobre `surface`**, o desaparece. De ahí
//    `flat`: sin él la caja del control es `surface` y la celda contrasta; con
//    él la caja no se pinta y el contenedor es quien pone el `surface` (una
//    tarjeta de peldaño, una fila de etapa). Usar `flat` SOLO dentro de algo ya
//    pintado en `surface`. El cuerpo de una hoja es `bg` desde que `DragSheet`
//    unificó los modales: ahí va SIN `flat`.
// 3. **La caja llega hasta el título.** El label va SIEMPRE por la prop `label`,
//    nunca pintado fuera por el llamante: el fondo tiene que cubrir el título y
//    los controles, no solo los ±. Con `flat` lo cubre la tarjeta de dentro.
export const STEP_BTN = 34;   // caja del botón ± (Figma 30; subido en QA)
// Separación entre los ± y la celda del número, en la variante Horizontal. El
// QA cerró 14 cuando los ± tenían caja propia y el valor no; con la celda del
// valor pintada la referencia se invierte y los ± tienen que quedar pegados a
// ella o parecen dos glifos sueltos en mitad de la fila.
const STEP_GAP  = spacing.xs2;
const GLYPH_W   = 13;   // largo de la barra del − / +
const GLYPH_T   = 2;    // grosor — sin caja detrás, súbelo si se queda flojo en pantalla
// Ancho FIJO de la zona del número: con y sin unidad tiene que medir lo mismo,
// o los botones ± bailan de una fila a otra (QA). Subido de 68 a 76 y el input
// de dentro de 44 a 52 porque un valor de 4 caracteres ("6.75") se cortaba por
// la izquierda: el `width` del TextInput recorta, no crece.
const VALUE_W   = 76;
const VALUE_INPUT_W = 52;
// Holgura sobre el ancho medido del número. Un `TextInput` necesita más caja que
// el `Text` que mide lo mismo —el cursor pide su sitio y Android redondea el
// layout de la línea—, y quedarse corto no ajusta: recorta el primer dígito. Es
// el botón de calibrado de este campo: si vuelve a cortarse en algún dispositivo,
// sube esto antes de tocar nada más.
const MEASURE_SLACK = 6;
// Radio de la celda del valor. La celda de `SetRow` es 44×r11; a 34 de alto la
// proporción sale en 8. No es `radius.sm` a propósito: la celda tiene que
// leerse como la del entreno, no como una caja más de la hoja.
const VALUE_R   = 8;
// El cambio de cifra con ±: la nueva sale al momento, con un empujón de 6 dp desde
// el lado al que va. Avisar a la pantalla espera a que se pare de pulsar: repintarla
// entera en cada toque retrasaba la cifra medio segundo (23-dic).
const COMMIT_MS  = 250;
const NUM_IN_MS  = 160;
const NUM_SHIFT  = 6;

// Ancho de las franjas ± de la Caja: el área táctil de siempre y un poco más.
const STRIP_W = 40;

// Variante `boxed` (P24-07, D1): − / + en una caja `surface2` de 34 visibles con
// 44 de área táctil, y el número suelto (sin celda detrás) en `heading`.
const BOX_TOUCH   = 44;
const BOX_INPUT_W = 64;

/**
 * Un ± que se nota al pulsar: un círculo lima tenue aparece de golpe bajo el
 * glifo y se apaga al soltar, y el glifo se encoge un poco. Sin caja en reposo
 * (regla 1). Con `side` es una FRANJA de todo el alto de la Caja, pegada a su
 * borde (`left` / `right`), y al pulsar se ilumina la franja entera.
 */
function StepButton({ onPress, plus, sf, side, boxed, big, label }) {
  const { t } = useTranslation();
  const name = [t(`exerciseEditor.series.${plus ? 'plus' : 'minus'}`), label].filter(Boolean).join(': ');
  const p = useSharedValue(0);
  const ring  = useAnimatedStyle(() => ({ opacity: p.get(), transform: [{ scale: 0.7 + 0.3 * p.get() }] }));
  const glyph = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.18 * p.get() }] }));
  const fill  = useAnimatedStyle(() => ({ opacity: p.get() }));
  if (boxed) {
    return (
      <Pressable
        style={big ? sf.bigBtn : sf.boxBtn}
        onPress={onPress}
        onPressIn={() => p.set(1)}
        onPressOut={() => p.set(withTiming(0, { duration: 260 }))}
        accessibilityRole="button" accessibilityLabel={name}
      >
        <View style={[sf.boxFace, big && sf.bigFace]}>
          <Reanimated.View style={[sf.stripPress, fill]} />
          <Reanimated.View style={[sf.glyphBox, glyph]}>
            <View style={sf.glyphBar} />
            {plus && <View style={[sf.glyphBar, sf.glyphBarV]} />}
          </Reanimated.View>
        </View>
      </Pressable>
    );
  }
  return (
    <Pressable
      style={side ? [sf.strip, side === 'left' ? sf.stripLeft : sf.stripRight] : sf.stepBtn}
      onPress={onPress}
      onPressIn={() => p.set(1)}
      onPressOut={() => p.set(withTiming(0, { duration: 260 }))}
      hitSlop={side ? 0 : 4}
      accessibilityRole="button" accessibilityLabel={name}
    >
      <Reanimated.View style={[side ? sf.stripPress : sf.stepRing, side ? fill : ring]} />
      <Reanimated.View style={[sf.glyphBox, glyph]}>
        <View style={sf.glyphBar} />
        {plus && <View style={[sf.glyphBar, sf.glyphBarV]} />}
      </Reanimated.View>
    </Pressable>
  );
}

// `decimal`: admite decimales aunque el paso no sea menor que 1 (un salto de peso
// que sube de 2.5 en 2.5 y deja escribir 7.5).
// `boxed` (P24-07): la variante del editor nuevo, siempre horizontal y sin celda
// del número; el label es opcional (una fila que ya lo pinta aparte). `changed`
// pone el número en azul. `steps`: lista
// de valores permitidos (0,5 · 1 · 1,25…); el − / + salta al vecino y lo
// escrito se ajusta al más cercano.
// Solo `boxed` (P25-08): `sub` va bajo el rótulo y `value` null es «—»: el primer + pone
// `start`. `big`: el mismo, más grande, para cuando es lo único que se cambia (`SeriesDock`).
export default function StepField({ label, value, onChange, min, max, step = 1, unit, horizontal, flat, decimal, boxed, big, changed, steps, sub, start, a11yLabel = label }) {
  const sf = useThemedStyles(makeSf);
  const swipeLock = useSwipeLock();   // un deslizamiento que empieza aquí no cambia de ejercicio (P16-04)
  const [draft, setDraft] = useState(String(value ?? ''));
  // Ancho real del número, medido con un clon invisible: el TextInput no crece
  // con su contenido, así que con `width` fijo el número se centraba en SU caja
  // y la unidad quedaba colgando a la derecha, con el conjunto descentrado
  // dentro de la celda. Midiendo, el input se ajusta al número, la unidad queda
  // pegada y es el par "30 s" el que va centrado. Solo se mide si hay unidad.
  const [numW, setNumW] = useState(0);
  // Escribiendo, la caja no encoge: la primera tecla tras seleccionarlo todo deja
  // un dígito y el input se estrechaba con el foco puesto; en Android perdía el
  // foco y el blur ajustaba ese dígito al mínimo (el «30» del % y del descanso,
  // 21-dic). Solo crece; al salir vuelve a ajustarse al número.
  const [focusW, setFocusW] = useState(0);
  // Con el input ajustado al número, tocarlo es tocar dos dígitos: la celda
  // entera se vuelve el área táctil y enfoca.
  const inputRef = useRef(null);
  const pendingRef = useRef(null);   // la cifra que ya se ve y aún no se ha avisado
  useEffect(() => { if (pendingRef.current == null) setDraft(String(value ?? '')); }, [value]);
  const numVal   = Number(value);
  const decimals = decimal ?? step < 1;

  // Redondeo a 2 decimales: sumar 0.25 repetidamente arrastra error binario.
  const round  = (n) => Math.round(n * 100) / 100;

  const numOp = useSharedValue(1);
  const numY  = useSharedValue(0);
  const numStyle = useAnimatedStyle(() => ({ opacity: numOp.get(), transform: [{ translateY: numY.get() }] }));
  const stepTimer  = useRef(null);
  // Al avisar, el `onChange` de ahora: entre el toque y el aviso puede haber cambiado a qué series va.
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  // Al desmontarse a medias (se toca otra celda o «Listo» con la cifra sin avisar o
  // escribiéndose) se escribe lo último: si no, se perdía.
  const flush = useRef(null);
  useEffect(() => {
    flush.current = () => {
      if (pendingRef.current != null) onChange(pendingRef.current);
      else if (focusW > 0 && draft !== String(value ?? '')) handleBlur();
    };
  });
  useEffect(() => () => { clearTimeout(stepTimer.current); flush.current?.(); }, []);

  function stepBy(dir) {
    const from = pendingRef.current ?? numVal;
    const empty = value == null && pendingRef.current == null;
    if (empty && dir < 0) return;
    const at   = steps ? steps.findIndex((v) => v === from) : -1;
    const to   = empty ? start ?? min : steps
      ? steps[Math.min(steps.length - 1, Math.max(0, (at < 0 ? nearestIdx(steps, from) : at) + dir))]
      : round(Math.min(max, Math.max(min, from + dir * step)));
    if (to === from) return;   // en el tope no pasa nada: ni vibra ni se mueve
    Haptics.selectionAsync().catch(() => {});
    pendingRef.current = to;
    setDraft(String(to));
    numOp.set(0.3);
    numY.set(dir * NUM_SHIFT);
    numOp.set(withTiming(1, { duration: NUM_IN_MS }));
    numY.set(withTiming(0, { duration: NUM_IN_MS }));
    clearTimeout(stepTimer.current);
    stepTimer.current = setTimeout(() => { pendingRef.current = null; latest.current(to); }, COMMIT_MS);
  }

  // Los campos con mínimo negativo (los deltas del planificador: −3 reps,
  // −1 serie) admiten el signo, y solo al principio. Sin esto el teclado dejaba
  // escribir "3" en un campo cuyo máximo es 0 y el valor se clampaba a 0.
  const signed = min < 0;
  function handleChangeText(v) {
    // Con el teclado en español el decimal es una coma.
    const body = (decimals ? v.replace(',', '.').replace(/[^0-9.]/g, '') : v.replace(/[^0-9]/g, ''));
    setDraft(signed && v.trim().startsWith('-') ? `-${body}` : body);
  }
  const maxW = boxed ? BOX_INPUT_W : VALUE_INPUT_W;
  const fitW = Math.min(numW + MEASURE_SLACK, maxW);
  const inputW = Math.max(fitW, focusW);
  function handleBlur() {
    setFocusW(0);
    clearTimeout(stepTimer.current); pendingRef.current = null;
    const n = decimals ? parseFloat(draft) : parseInt(draft, 10);
    if (!isNaN(n)) {
      const c = steps ? steps[nearestIdx(steps, n)] : round(Math.min(max, Math.max(min, n)));
      setDraft(String(c)); onChange(c);
    }
    else setDraft(String(value ?? ''));
  }

  const vText = boxed ? [sf.boxValueText, big && sf.bigValueText, changed && sf.changed] : sf.valueText;
  const valueCell = (
      <Pressable accessible={false} style={boxed ? sf.boxValueWrap : sf.valueWrap} onPress={() => inputRef.current?.focus()}>
        <Reanimated.View style={[sf.valueRow, numStyle]}>
        {!!unit && (
          <Text
            style={[vText, sf.valueMirror]}
            numberOfLines={1} accessible={false} importantForAccessibility="no"
            onLayout={(e) => setNumW(e.nativeEvent.layout.width)}
          >
            {draft || (value == null ? '—' : '0')}
          </Text>
        )}
        <TextInput
          ref={inputRef}
          accessibilityLabel={[a11yLabel, unit].filter(Boolean).join(', ') || undefined}
          style={[vText, sf.valueInput, boxed && sf.boxInput,
            !!unit && numW > 0 && { width: inputW }]}
          keyboardType={decimals ? 'decimal-pad' : (signed ? 'numbers-and-punctuation' : 'numeric')}
          value={draft}
          onChangeText={handleChangeText}
          onFocus={() => setFocusW(Math.max(1, fitW))}
          onBlur={handleBlur}
          placeholder={value == null ? '—' : undefined}
          placeholderTextColor={sf.empty.color}
          selectTextOnFocus
        />
        {!!unit && <Text style={sf.unit}>{unit}</Text>}
        </Reanimated.View>
      </Pressable>
  );

  if (boxed) {
    return (
      <View {...swipeLock} style={sf.boxRow}>
        {!!label && (
          <View style={sf.boxLabel}>
            <Text style={sf.labelHorizontal} numberOfLines={1}>{label}</Text>
            {!!sub && <Text style={sf.boxSub}>{sub}</Text>}
          </View>
        )}
        <View style={sf.boxControls}>
          <StepButton sf={sf} boxed big={big} label={a11yLabel} onPress={() => stepBy(-1)} />
          {valueCell}
          <StepButton sf={sf} boxed big={big} label={a11yLabel} plus onPress={() => stepBy(1)} />
        </View>
      </View>
    );
  }

  if (horizontal) {
    return (
      <View {...swipeLock} style={[sf.cardHorizontal, flat && sf.flatHorizontal]}>
        <Text style={sf.labelHorizontal} numberOfLines={1}>{label}</Text>
        <View style={sf.controlsHorizontal}>
          <StepButton sf={sf} label={a11yLabel} onPress={() => stepBy(-1)} />
          {valueCell}
          <StepButton sf={sf} label={a11yLabel} plus onPress={() => stepBy(1)} />
        </View>
      </View>
    );
  }

  // Caja: rótulo y cifra en el centro; el − y el + son franjas de todo el alto
  // pegadas a los bordes (prueba del 23-oct-2026).
  return (
    <View {...swipeLock} style={[sf.card, flat && sf.flat]}>
      <StepButton sf={sf} label={a11yLabel} side="left" onPress={() => stepBy(-1)} />
      {/* ponytail: con las franjas el centro mide ~80 dp en un móvil de 360; un
          rótulo largo («Tiempo de inicio») encoge hasta un 75 %. Si no basta,
          franjas más estrechas o el rótulo en dos líneas con la caja más alta. */}
      <Text style={[sf.label, sf.labelBox]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text>
      {valueCell}
      <StepButton sf={sf} label={a11yLabel} side="right" plus onPress={() => stepBy(1)} />
    </View>
  );
}

const nearestIdx = (list, v) => list.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(list[b] - v) ? i : b), 0);

const makeSf = (th) => StyleSheet.create({
  card: {
    flex:            1,
    height:          82,
    backgroundColor: th.colors.surface,
    borderRadius:    th.radius.sm,
    padding:         spacing.md,
    // Las franjas ± van fuera del flujo: el centro deja su ancho a cada lado.
    paddingHorizontal: STRIP_W,
    alignItems:      'center',
    justifyContent:  'space-between',
    overflow:        'hidden',
  },
  // Horizontal (160:1198): px `space/md`, py `space/sm`.
  cardHorizontal: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    gap:               spacing.md,
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.sm,
  },
  // `flat`: la caja no se pinta y el contenedor pone el `surface` que la celda
  // del valor necesita debajo. Sin inset horizontal, para que la fila ocupe todo
  // el ancho de la tarjeta que la contiene.
  flat:           { backgroundColor: 'transparent' },
  flatHorizontal: {
    backgroundColor:   'transparent',
    paddingHorizontal: 0,
    paddingVertical:   spacing.xs2,
  },

  // Las dos variantes al mismo cuerpo. Iban a 12 y se leían como metadato; se
  // probó la caja del grid a 16 —el título de tarjeta de `NavRow`— y el usuario
  // prefirió las dos a 14: un ± con su rótulo es una fila de opción con botones,
  // no una tarjeta, y a 16 el rótulo pesaba más que el número que hay debajo.
  label:           { ...textStyles.bodyStrong, color: th.colors.text, textAlign: 'center' },
  labelHorizontal: { ...textStyles.bodyStrong, color: th.colors.text, flexShrink: 1 },
  // En la Caja el rótulo puede asomar un poco sobre las franjas.
  labelBox:        { alignSelf: 'stretch', marginHorizontal: -spacing.sm },

  controlsHorizontal: { flexDirection: 'row', alignItems: 'center', gap: STEP_GAP },

  // Sin fondo (regla 1) pero conservando los 34×34 de área táctil.
  stepBtn: {
    width:          STEP_BTN,
    height:         STEP_BTN,
    alignItems:     'center',
    justifyContent: 'center',
  },
  // El − y el + van dibujados con Views y con las coordenadas puestas a mano
  // (no con glifos ni con centrado automático): así quedan clavados en el
  // centro de la caja sin depender de las métricas de la fuente. El + son dos
  // barras iguales, una girada 90° sobre su propio centro.
  glyphBar: {
    position:        'absolute',
    width:           GLYPH_W,
    height:          GLYPH_T,
    left:            (STEP_BTN - GLYPH_W) / 2,
    top:             (STEP_BTN - GLYPH_T) / 2,
    borderRadius:    GLYPH_T / 2,
    backgroundColor: th.colors.accent,
  },
  glyphBarV: { transform: [{ rotate: '90deg' }] },
  // Franjas ± de la Caja: todo el alto, pegadas al borde; la tarjeta (con
  // `overflow: hidden`) les redondea las esquinas de fuera.
  strip: {
    position:        'absolute',
    top:             0,
    bottom:          0,
    width:           STRIP_W,
    backgroundColor: th.colors.surface2,
    alignItems:      'center',
    justifyContent:  'center',
  },
  stripLeft:  { left: 0 },
  stripRight: { right: 0 },
  // La franja entera se ilumina al pulsar.
  stripPress: { ...StyleSheet.absoluteFillObject, backgroundColor: withOpacity(th.colors.accent, 0.14) },
  // La caja de 34 donde van dibujados el − y el + (sus barras se colocan a mano
  // dentro de ella).
  glyphBox: { width: STEP_BTN, height: STEP_BTN },
  // El círculo de la pulsación: solo existe mientras se pulsa.
  stepRing: {
    position:        'absolute',
    width:           STEP_BTN,
    height:          STEP_BTN,
    borderRadius:    STEP_BTN / 2,
    backgroundColor: withOpacity(th.colors.accent, 0.18),
  },

  valueWrap: {
    width:           VALUE_W,
    height:          STEP_BTN,
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    backgroundColor: th.colors.bg,
    borderRadius:    VALUE_R,
  },
  // Número + unidad, lo que se mueve al cambiar de cifra (la celda se queda).
  // La separación que se VE entre el número y la unidad es este gap más medio
  // `MEASURE_SLACK`: la holgura del input va centrada, así que se reparte a los
  // dos lados. A 4 quedaba suelta; con 2 sale en los ~5 del diseño.
  valueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs },
  // La tipografía va aparte porque la comparten el input y el clon que lo mide:
  // si divergen, el ancho medido no es el que se pinta.
  valueText: {
    ...textStyles.itemTitle,
    color:              th.colors.text,
    textAlign:          'center',
    includeFontPadding: false,
  },
  valueInput: {
    width:              VALUE_INPUT_W,
    textAlignVertical:  'center',
    backgroundColor:    'transparent',
    height:             STEP_BTN,
    paddingVertical:    0,
    // En Android el EditText trae padding horizontal propio, que `backgroundColor:
    // transparent` no quita: con la caja ajustada al número se lo comía por los
    // lados. Va a 0 explícitamente.
    paddingHorizontal:  0,
  },
  // Fuera del flujo y transparente: solo está para que `onLayout` dé el ancho.
  valueMirror: { position: 'absolute', opacity: 0 },
  unit: { ...textStyles.label, color: th.colors.mutedLight },

  // ── `boxed` (P24-07, D1) ──────────────────────────────────────────────────
  boxRow:      { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  boxLabel:    { flex: 1, minWidth: 0, gap: spacing.xs },
  boxSub:      { ...textStyles.label, color: th.colors.mutedLight },
  empty:       { color: th.colors.muted },
  boxControls: { flexDirection: 'row', alignItems: 'center' },
  // 44 de área táctil alrededor de la caja de 34.
  boxBtn:  { width: BOX_TOUCH, height: BOX_TOUCH, alignItems: 'center', justifyContent: 'center' },
  boxFace: {
    width: STEP_BTN, height: STEP_BTN, borderRadius: th.radius.sm, overflow: 'hidden',
    backgroundColor: th.colors.surface2, alignItems: 'center', justifyContent: 'center',
  },
  boxValueWrap: { minWidth: 72, alignItems: 'center', justifyContent: 'center' },
  boxValueText: { ...textStyles.heading, color: th.colors.text, textAlign: 'center', includeFontPadding: false },
  boxInput:     { width: BOX_INPUT_W },
  bigBtn:       { width: 60, height: 60, alignItems: 'center', justifyContent: 'center' },
  bigFace:      { width: 48, height: 48, borderRadius: th.radius.md },
  bigValueText: { ...textStyles.title },
  changed:      { color: th.colors.blue },
});
