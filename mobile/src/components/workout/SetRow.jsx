/**
 * SetRow — fila de una serie individual (SetsGrid, spec §4.5).
 *
 * inputType: 'weight_reps' | 'reps' | 'time' | 'weight_time'
 *
 * Layouts (columnas del spec: 26 | 1fr… | 42 [| 42], gap 10):
 *   weight_reps  →  [S1] [peso] [reps] [✓]
 *   reps         →  [S1] [reps]        [✓]
 *   time         →  [S1] [seg]  [▶]    [✓]
 *   weight_time  →  [S1] [peso] [seg]  [▶] [✓]
 *
 * El botón ▶/⏸ arranca un cronómetro local que rellena el campo
 * de tiempo en vivo. Pausa/reanuda sin perder el tiempo acumulado.
 */

import { View, TouchableOpacity, StyleSheet, PanResponder, Keyboard, Pressable, Animated } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import Chevron from './Chevron';
import Svg, { Path, Rect } from 'react-native-svg';
import { useState, useRef, useEffect, useCallback } from 'react';
import { useSharedValue, withTiming, Easing } from 'react-native-reanimated';
import { spacing, borders, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { useStore } from '../../../store/useStore';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import {
  scrubRuler, scrubValueAt, scrubEdge, scrubPan, scrubPanDir, scrubPanMs,
  scrubTape, scrubTapeAt, scrubTapeWindow, scrubDiffText, SCRUB_TAPE, SCRUB_TAPE_SMOOTH_MS, SCRUB_CANCEL_DY,
} from '../../utils/scrubScale';
import { GRID } from './grid';
import ScrubRuler, { SCRUB_MS } from './ScrubRuler';

const STEP_PX  = 8;
// Regla que corre: la marca persigue el valor nuevo (suavizado, ver scrubScale).
const TAPE_SMOOTH = { duration: SCRUB_TAPE_SMOOTH_MS, easing: Easing.out(Easing.quad) };
const smoothTo = (pos) => (SCRUB_TAPE_SMOOTH_MS > 0 ? withTiming(pos, TAPE_SMOOTH) : pos);
const H_THRESH = 12;

// El chevron (siempre en tint/accent-50 en la casilla activa) vive en ./Chevron.

// ── TimerButton ───────────────────────────────────────────────────────────────

function TimerButton({ onTime }) {
  const styles = useThemedStyles(makeStyles);
  const th = useTheme();
  const [running,  setRunning]  = useState(false);
  const baseRef    = useRef(0);      // accumulated seconds before current segment
  const startRef   = useRef(null);   // Date.now() when current segment started
  const intervalRef = useRef(null);
  const onTimeRef  = useRef(onTime);

  useEffect(() => { onTimeRef.current = onTime; }, [onTime]);
  useEffect(() => () => clearInterval(intervalRef.current), []);

  function toggle() {
    if (running) {
      // Pause — accumulate elapsed and commit
      clearInterval(intervalRef.current);
      intervalRef.current = null;
      const segSec = Math.round((Date.now() - startRef.current) / 1000);
      baseRef.current += segSec;
      setRunning(false);
      onTimeRef.current(String(baseRef.current));
    } else {
      // Start / resume
      startRef.current = Date.now();
      intervalRef.current = setInterval(() => {
        const total = Math.round((Date.now() - startRef.current) / 1000) + baseRef.current;
        onTimeRef.current(String(total));
      }, 500);
      setRunning(true);
    }
  }

  const iconColor = running ? th.colors.accent : th.colors.mutedLight;
  return (
    <TouchableOpacity
      style={[styles.timerBtn, running && styles.timerBtnRunning]}
      onPress={toggle}
      hitSlop={6}
    >
      {/* SVG y no glifos: el ▐▐ no se centraba. Picos redondeados 1 px. */}
      <Svg width={16} height={16} viewBox="0 0 16 16">
        {running ? (
          <>
            <Rect x={3.5} y={2} width={3.5} height={12} rx={1} fill={iconColor} />
            <Rect x={9} y={2} width={3.5} height={12} rx={1} fill={iconColor} />
          </>
        ) : (
          // El trazo de 2 con unión redonda redondea los picos con radio 1.
          <Path d="M4.5 3 L13 8 L4.5 13 Z" fill={iconColor} stroke={iconColor} strokeWidth={2} strokeLinejoin="round" />
        )}
      </Svg>
    </TouchableOpacity>
  );
}

// ── InputCell ─────────────────────────────────────────────────────────────────
//
// Dos modos de gesto, según `scrubField`:
//  · sin él (o en tiempo): el de siempre — la cifra cambia en la casilla mientras
//    arrastras, con chevrones y borde lima.
//  · con él ('weight' | 'reps' | 'rpe' | 'time', preferencia «Regla al deslizar», U10-01):
//    la casilla NO cambia durante el gesto. Avisa a SetRow (que pinta la regla y
//    la burbuja) y al soltar guarda el valor, sin animación.

function InputCell({
  value,
  prevValue  = '',
  prevSource = 'plan',   // 'plan' / 'derived' (gris) | 'coach' (azul, objetivo del entrenador) | 'adj' (naranja, ajustado entre series)
  prevPlus   = false,   // «las que salgan»: el gris lleva un «+» detrás
  held,                 // con el reloj pulsado (P24 §13.1): lo de la última vez en esta serie, '' si no hay; undefined = normal
  onChangeText,
  keyboardType,
  scrollStep = 1,
  showHint   = false,   // fila activa → estado "Current" del Input Field (105:2416)
  isDone     = false,   // serie marcada como hecha → texto en accent tint-50
  scrubField,           // 'weight' | 'reps' | 'rpe' | 'time' → modo regla; sin valor → gesto de siempre
  scrubUnit  = 'kg',
  rowWidth   = 0,
  measureRow,           // (cb) mide la View de la fila al activarse: hace falta la x del dedo en ella
  onScrubStart,         // ({ field, ruler, value, cell, initial, hasValue, prevValue, prevSource }) al activarse, con la medida ya hecha
  onScrubMove,          // ({ value?, ruler?, edge?, cancel? }) solo lo que cambia
  onScrubEnd,           // () al soltar o al cancelarse
  tapePos,              // shared value: valor (continuo) en la marca de la regla que corre
  pivot      = false,   // peso: en la burbuja sin regla, la cifra de las unidades no se mueve
}) {
  const th       = useTheme();
  const styles   = useThemedStyles(makeStyles);
  const inputRef = useRef(null);
  const [editing,      setEditing]      = useState(false);
  const [scrollActive, setScrollActive] = useState(false);
  // Sin regla: valor al empezar a deslizar, para la burbuja con la diferencia.
  const [swipeStart,   setSwipeStart]   = useState(0);

  const [localValue, setLocalValue] = useState(
    value !== null && value !== undefined && value !== '' ? String(value) : '',
  );

  const editingRef    = useRef(false);
  const isSwiping     = useRef(false);
  const localValueRef = useRef(
    parseFloat(value !== '' && value != null ? value : prevValue) || 0,
  );
  const onChangeRef   = useRef(onChangeText);
  const scrollStepRef = useRef(scrollStep);
  const lastDxRef     = useRef(0);
  const liveRef       = useRef({});      // props que lee el gesto (creado una sola vez)
  const cellRect      = useRef({ x: 0, width: 0 });
  // Mientras dura la regla: { pending, ruler, value, initial, rowPageX, fingerX, edge,
  // cancel, panTimer }. `pending` = gesto ya reclamado pero aún sin la medida de la
  // fila (se ignoran los moves).
  const scrubRef      = useRef(null);
  // Animated value for the accent overlay — fades in when scroll starts, out when it ends
  const accentAnim    = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!isSwiping.current) {
      const str = value !== null && value !== undefined && value !== '' ? String(value) : '';
      setLocalValue(str);
      localValueRef.current = parseFloat(value !== '' && value != null ? value : prevValue) || 0;
    }
  }, [value, prevValue]);

  useEffect(() => { onChangeRef.current   = onChangeText; }, [onChangeText]);
  useEffect(() => { scrollStepRef.current = scrollStep;   }, [scrollStep]);
  useEffect(() => {
    liveRef.current = {
      scrubField, scrubUnit, rowWidth, measureRow, onScrubStart, onScrubMove, onScrubEnd, tapePos,
      prevValue, prevSource, hasValue: value !== null && value !== undefined && value !== '',
    };
  });
  // El avance automático por los bordes no sobrevive a la casilla.
  useEffect(() => () => clearTimeout(scrubRef.current?.panTimer), []);

  const openEditor = useCallback(() => {
    editingRef.current = true;
    setEditing(true);
    setTimeout(() => inputRef.current?.focus(), 30);
  }, []);

  const closeEditor = useCallback(() => {
    editingRef.current = false;
    setEditing(false);
  }, []);

  const fadeIn  = useCallback(() => {
    Animated.timing(accentAnim, { toValue: 1, duration: 80,  useNativeDriver: true }).start();
  }, []);
  const fadeOut = useCallback(() => {
    Animated.timing(accentAnim, { toValue: 0, duration: 220, useNativeDriver: true }).start();
  }, []);

  // Valor bajo el dedo con la regla y la x actuales: lo cambia y avisa a SetRow.
  // En la regla que corre, el valor sale de lo arrastrado y la regla se desplaza.
  const retarget = useCallback((sc, extra) => {
    const patch = { ...extra };
    let v;
    if (sc.tape) {
      const at = scrubTapeAt(sc.ruler, sc.fingerX - sc.fingerX0, sc.value);
      liveRef.current.tapePos.value = smoothTo(at.pos);
      if (at.rewindow) { sc.ruler = scrubTapeWindow(sc.ruler, at.pos); patch.ruler = sc.ruler; }
      v = at.value;
    } else {
      v = scrubValueAt(sc.ruler, sc.fingerX);
    }
    if (v !== sc.value) { sc.value = v; patch.value = v; }
    return patch;
  }, []);

  const stopPan = useCallback((sc) => {
    if (sc) { clearTimeout(sc.panTimer); sc.panTimer = null; }
  }, []);

  // Un paso de regla cada cierto tiempo mientras el dedo siga a menos de 24 dp del
  // borde (peso y reps); más deprisa cuanto más cerca. El RPE no llega aquí.
  const panTickRef = useRef(null);
  useEffect(() => {
    panTickRef.current = (sc) => {
      sc.panTimer = null;
      if (scrubRef.current !== sc || sc.cancel) return;
      const rowW = liveRef.current.rowWidth;
      const dir = scrubPanDir(sc.fingerX, rowW);
      if (!dir) return;
      const next = scrubPan(sc.ruler, dir);
      if (next !== sc.ruler) {
        sc.ruler = next;
        liveRef.current.onScrubMove?.(retarget(sc, { ruler: next }));
      }
      sc.panTimer = setTimeout(() => panTickRef.current?.(sc), scrubPanMs(sc.fingerX, rowW));
    };
  });
  const panTick = useCallback((sc) => panTickRef.current?.(sc), []);

  // Soltar o cancelar en modo regla: cierra la capa y, si el valor cambió respecto
  // al de la casilla, lo guarda en el siguiente frame (como el gesto de siempre).
  // Soltar en modo cancelar no guarda nada.
  const finishScrub = useCallback(() => {
    const sc = scrubRef.current;
    scrubRef.current  = null;
    isSwiping.current = false;
    stopPan(sc);
    if (!sc || sc.pending) return;      // la medida no llegó: la capa nunca se abrió
    liveRef.current.onScrubEnd?.();
    if (sc.cancel || sc.value === sc.initial) return;
    const val = sc.value;
    localValueRef.current = val;
    // La casilla ya enseña el número nuevo bajo la capa, que se desvanece al encoger
    // (el efecto de `value` lo confirmará cuando el padre devuelva el valor guardado).
    setLocalValue(String(val));
    requestAnimationFrame(() => { onChangeRef.current(String(val)); });
  }, [stopPan]);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder:        () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        !editingRef.current
        && Math.abs(gs.dx) > H_THRESH
        && Math.abs(gs.dx) > Math.abs(gs.dy) * 2,
      // En modo regla el ScrollView no puede robar el gesto a media regla.
      onPanResponderTerminationRequest: () => !scrubRef.current,
      onPanResponderGrant: (e, gs) => {
        Keyboard.dismiss();
        isSwiping.current = true;
        lastDxRef.current = 0;
        const live = liveRef.current;
        if (live.scrubField && live.measureRow) {
          // La marca sale bajo el dedo: hace falta su x dentro de la fila. Hasta que
          // llega la medida el gesto ya es nuestro (pending → no se puede robar).
          const field  = live.scrubField;
          const sc     = {
            pending: true, ruler: null, value: 0, initial: localValueRef.current, rowPageX: 0,
            fingerX: 0, edge: 0, cancel: false, panTimer: null,
            tape: SCRUB_TAPE && !!live.tapePos, pans: !(SCRUB_TAPE && live.tapePos) && field !== 'rpe',
          };
          const fingerPageX = gs.moveX || e.nativeEvent.pageX;
          scrubRef.current = sc;
          live.measureRow((_x, _y, w, _h, pageX) => {
            if (scrubRef.current !== sc) return;   // se soltó antes de que llegara la medida
            const lv = liveRef.current;
            const rowW  = w || lv.rowWidth;
            // Regla que corre: la marca, fija sobre el centro de la casilla.
            const ruler = sc.tape
              ? scrubTape(field, sc.initial, cellRect.current.x + cellRect.current.width / 2, rowW, { unit: lv.scrubUnit })
              : scrubRuler(field, sc.initial, fingerPageX - pageX, rowW, { unit: lv.scrubUnit });
            if (sc.tape) lv.tapePos.value = ruler.start;
            sc.fingerX0 = fingerPageX - pageX;
            sc.pending = false;
            sc.rowPageX = pageX;
            sc.ruler = ruler;
            sc.value = ruler.start;
            sc.fingerX = fingerPageX - pageX;
            const prevNum = parseFloat(lv.prevValue);
            lv.onScrubStart?.({
              field, ruler, value: ruler.start, cell: { ...cellRect.current },
              initial: sc.initial, hasValue: lv.hasValue,
              prevValue: Number.isFinite(prevNum) ? prevNum : null, prevSource: lv.prevSource,
            });
          });
          return;
        }
        setSwipeStart(localValueRef.current);
        setScrollActive(true);
        fadeIn();
      },
      onPanResponderMove: (_, gs) => {
        const sc = scrubRef.current;
        if (sc) {
          if (sc.pending) return;
          const lv = liveRef.current;
          sc.fingerX = gs.moveX - sc.rowPageX;
          const cancel = gs.dy < -SCRUB_CANCEL_DY;
          if (cancel !== sc.cancel) {
            sc.cancel = cancel;
            if (cancel) {
              // Modo cancelar: la marca vuelve a la partida y la regla se apaga; no se
              // avanza por los bordes.
              stopPan(sc);
              sc.edge = 0;
              if (sc.tape) lv.tapePos.value = smoothTo(sc.ruler.originValue);
              lv.onScrubMove?.({ cancel: true, value: sc.initial, edge: 0 });
              return;
            }
            // Volver a bajar retoma el valor bajo el dedo.
            const patch = retarget(sc, { cancel: false });
            patch.value = sc.value;
            const edge = sc.pans ? scrubEdge(sc.fingerX, lv.rowWidth) : 0;
            sc.edge = edge;
            patch.edge = edge;
            lv.onScrubMove?.(patch);
          } else if (!cancel) {
            const patch = retarget(sc, {});
            const edge = sc.pans ? scrubEdge(sc.fingerX, lv.rowWidth) : 0;
            if (edge !== sc.edge) { sc.edge = edge; patch.edge = edge; }
            if (Object.keys(patch).length) lv.onScrubMove?.(patch);
          } else {
            return;
          }
          // Avance por los bordes: arranca al entrar en la zona y se limpia al salir.
          if (!sc.cancel && sc.pans && scrubPanDir(sc.fingerX, lv.rowWidth)) {
            if (!sc.panTimer) sc.panTimer = setTimeout(() => panTick(sc), scrubPanMs(sc.fingerX, lv.rowWidth));
          } else {
            stopPan(sc);
          }
          return;
        }
        const currSteps = Math.trunc(gs.dx / STEP_PX);
        const lastSteps = Math.trunc(lastDxRef.current / STEP_PX);
        const delta     = currSteps - lastSteps;
        if (delta !== 0) {
          const next = Math.max(
            0,
            Math.round((localValueRef.current + delta * scrollStepRef.current) * 100) / 100,
          );
          localValueRef.current = next;
          setLocalValue(String(next));
          lastDxRef.current = gs.dx;
        }
      },
      onPanResponderRelease: () => {
        if (scrubRef.current) { finishScrub(); return; }
        isSwiping.current = false;
        setScrollActive(false);
        lastDxRef.current = 0;
        const val = localValueRef.current;
        requestAnimationFrame(() => { onChangeRef.current(String(val)); });
        fadeOut();
      },
      onPanResponderTerminate: () => {
        if (scrubRef.current) { finishScrub(); return; }
        isSwiping.current = false;
        setScrollActive(false);
        lastDxRef.current = 0;
        const val = localValueRef.current;
        requestAnimationFrame(() => { onChangeRef.current(String(val)); });
        fadeOut();
      },
    })
  ).current;

  // Con el reloj de la cabecera pulsado: la casilla enseña lo de la última vez y
  // nada más (lo apuntado hoy se tapa), sin chevrones ni gestos.
  if (held !== undefined) {
    return (
      <View style={styles.inputCell}>
        <View style={[styles.input, styles.inputHeld]}>
          <Text style={styles.valueTextHeld} numberOfLines={1}>{held !== '' && held != null ? String(held) : '–'}</Text>
        </View>
      </View>
    );
  }

  if (editing) {
    return (
      <View style={styles.inputCell}>
        <TextInput
          ref={inputRef}
          style={[styles.input, styles.inputEditing]}
          autoFocus
          value={localValue}
          onChangeText={(v) => { setLocalValue(v); onChangeText(v); }}
          keyboardType={keyboardType}
          placeholder="—"
          placeholderTextColor={th.colors.muted2}
          selectTextOnFocus
          returnKeyType="done"
          textAlign="center"
          onBlur={closeEditor}
          onSubmitEditing={() => { Keyboard.dismiss(); closeEditor(); }}
        />
      </View>
    );
  }

  const displayStr = localValue !== '' ? localValue : '';
  const showPrev   = displayStr === '' && prevValue !== '';
  const renderStr  = showPrev ? `${prevValue}${prevPlus ? '+' : ''}` : displayStr;

  const dotIdx = renderStr.indexOf('.');
  const intStr = renderStr ? (dotIdx >= 0 ? renderStr.slice(0, dotIdx) : renderStr) : '';
  const decStr = dotIdx >= 0 ? renderStr.slice(dotIdx) : '';
  // Ghost: valor sugerido aún no confirmado. El spec lo quiere en limeGhost pero
  // el usuario prefiere el gris original (muted2) — la lima competía demasiado con
  // las series ya completadas. El objetivo del entrenador conserva su azul.
  const ghostStyle = showPrev
    ? (prevSource === 'coach' ? styles.valueTextCoach
      : prevSource === 'adj' ? styles.valueTextAdj
        : showHint ? styles.valueTextGhostActive : styles.valueTextGhost)
    : null;
  // La celda ACTIVA mantiene la lógica y el look previos (borde accent-50 +
  // chevrones) — excepción explícita a la regla "sin bordes" del spec.
  const isCurrent = showHint;

  return (
    <View
      style={styles.inputCell}
      onLayout={(e) => {
        const { x, width } = e.nativeEvent.layout;
        cellRect.current = { x, width };
      }}
      {...panResponder.panHandlers}
    >
      <Pressable
        onPress={openEditor}
        style={[
          styles.input,
          isDone && styles.inputDone,
          isCurrent && styles.inputCurrent,
        ]}
      >
        {renderStr ? (
          scrubField ? (
            // Modo regla: la cifra entera, decimal incluido, centrada (la casilla no
            // cambia mientras arrastras, así que no hace falta el pivote del entero).
            <Text style={[styles.valueText, isDone && styles.valueTextDone, ghostStyle]} numberOfLines={1}>
              {renderStr}
            </Text>
          ) : (
            <View style={styles.numRow}>
              <View style={styles.decPart} />
              <Text style={[styles.valueText, isDone && styles.valueTextDone, ghostStyle]}>{intStr}</Text>
              <Text style={[styles.valueText, styles.decPart, isDone && styles.valueTextDone, ghostStyle]} numberOfLines={1}>{decStr}</Text>
            </View>
          )
        ) : (
          <Text style={styles.placeholder}>–</Text>
        )}
      </Pressable>

      {/* Accent outline — fades in on scroll start, out on release */}
      <Animated.View
        pointerEvents="none"
        style={[styles.inputAccentOverlay, { opacity: accentAnim }]}
      />

      {/* Sin regla: la diferencia con el valor de partida, en una burbuja encima.
          En peso la cifra de las unidades no se mueve: el entero (con signo) va en
          una caja fija alineada a la derecha y el decimal en la suya, que aparece o
          se vacía. En el resto, centrada. */}
      {scrollActive && (() => {
        const diff = scrubDiffText(parseFloat(localValue) || 0, swipeStart) || '0';
        const dot  = diff.indexOf('.');
        return (
          <View style={styles.swipeBubble} pointerEvents="none">
            {pivot ? (
              <>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.swipeBubbleText, styles.swipeBubbleInt]}>
                  {dot < 0 ? diff : diff.slice(0, dot)}
                </Text>
                <Text allowFontScaling={false} numberOfLines={1} style={[styles.swipeBubbleText, styles.swipeBubbleDec]}>
                  {dot < 0 ? '' : diff.slice(dot)}
                </Text>
              </>
            ) : (
              <Text allowFontScaling={false} numberOfLines={1} style={styles.swipeBubbleText}>{diff}</Text>
            )}
          </View>
        );
      })()}

      {(scrollActive || showHint) && (
        <View style={styles.arrowOverlay} pointerEvents="none">
          <Chevron direction="left"  size={9} color={th.tint.accent50} />
          <Chevron direction="right" size={9} color={th.tint.accent50} />
        </View>
      )}
    </View>
  );
}

// ── SetRow ────────────────────────────────────────────────────────────────────

export default function SetRow({
  index,
  set,
  label,               // overrides the default "S{index+1}" (used by drop rows: "D1"…)
  inputType,           // 'weight_reps' | 'reps' | 'time' | 'weight_time'
  weightDisplay,
  prevWeightDisplay,
  prevReps,
  prevTime,
  prevWeightSource = 'plan',
  prevRepsSource   = 'plan',
  prevTimeSource   = 'plan',
  prevRpe,
  prevRpeSource    = 'plan',
  prevRepsPlus     = false,
  held,                // { weight, reps, time, rpe } de la última vez (reloj pulsado), o null
  onWeightChange,
  onRepsChange,
  onTimeChange,
  onToggleDone,
  onActivate,          // al empezar a deslizar una casilla: esta pasa a ser la serie que toca
  showHint,
  weightScrollStep,
  isActive,
  onCopyPrev,
  showRpe = false,     // exercise has 'Registrar RPE' enabled
  onRpeChange,
}) {
  const styles = useThemedStyles(makeStyles);
  const numLabel = label ?? `S${index + 1}`;

  // ── Regla al deslizar (U10-01) ──
  // El estado del gesto vive aquí: la capa cubre TODA la fila, no solo la casilla
  // que se arrastra. `InputCell` avisa; SetRow pinta `ScrubRuler`.
  const ruler = useStore((s) => s.profile?.scrubRuler ?? true);
  const { unit } = useWeightUnit();
  const [rowWidth, setRowWidth] = useState(0);
  const rowRef = useRef(null);
  const measureRow = useCallback((cb) => rowRef.current?.measure(cb), []);
  const tapePos = useSharedValue(0);
  // { id, field, ruler, value, cell, closing, initial, hasValue, prevValue, prevSource, edge, cancel }
  const [scrub, setScrub] = useState(null);
  const scrubId    = useRef(0);
  const closeTimer = useRef(null);
  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const onScrubStart = useCallback((info) => {
    clearTimeout(closeTimer.current);
    scrubId.current += 1;
    setScrub({ id: scrubId.current, ...info, edge: 0, cancel: false, closing: false });
    onActivate?.();
  }, [onActivate]);
  // `patch` trae solo lo que cambia: { value, ruler, edge, cancel }.
  const onScrubMove = useCallback((patch) => {
    setScrub((sc) => (sc && !sc.closing ? { ...sc, ...patch } : sc));
  }, []);
  const onScrubEnd = useCallback(() => {
    setScrub((sc) => (sc ? { ...sc, closing: true } : sc));
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setScrub(null), SCRUB_MS + 30);
  }, []);
  // Peso, reps, RPE y segundos (U10-12); apagada la preferencia, el gesto de siempre.
  const scrubProps = (field) => (ruler ? {
    scrubField: field, scrubUnit: unit, rowWidth, measureRow, onScrubStart, onScrubMove, onScrubEnd, tapePos,
  } : null);

  return (
    <View
      ref={rowRef}
      collapsable={false}
      style={[styles.row, scrub && styles.rowScrubbing]}
      onLayout={(e) => setRowWidth(e.nativeEvent.layout.width)}
    >
      {onCopyPrev ? (
        <TouchableOpacity onPress={onCopyPrev} hitSlop={8}>
          <Text style={[styles.setNum, set.done && styles.setNumDone, isActive && styles.setNumActive]}>{numLabel}</Text>
        </TouchableOpacity>
      ) : (
        <Text style={[styles.setNum, set.done && styles.setNumDone, isActive && styles.setNumActive]}>{numLabel}</Text>
      )}

      {/* ── weight_reps ── */}
      {inputType === 'weight_reps' && (
        <>
          <InputCell
            value={weightDisplay}
            prevValue={prevWeightDisplay ?? ''}
            prevSource={prevWeightSource}
            held={held ? (held.weight ?? '') : undefined}
            onChangeText={onWeightChange}
            keyboardType="decimal-pad"
            scrollStep={weightScrollStep ?? 0.5}
            showHint={showHint}
            isDone={set.done}
            pivot
            {...scrubProps('weight')}
          />
          <InputCell
            value={set.reps ?? ''}
            prevValue={prevReps ?? ''}
            prevSource={prevRepsSource}
            prevPlus={prevRepsPlus}
            held={held ? (held.reps ?? '') : undefined}
            onChangeText={onRepsChange}
            keyboardType="numeric"
            scrollStep={1}
            showHint={showHint}
            isDone={set.done}
            {...scrubProps('reps')}
          />
        </>
      )}

      {/* ── reps only ── */}
      {inputType === 'reps' && (
        <InputCell
          value={set.reps ?? ''}
          prevValue={prevReps ?? ''}
          prevSource={prevRepsSource}
          prevPlus={prevRepsPlus}
          held={held ? (held.reps ?? '') : undefined}
          onChangeText={onRepsChange}
          keyboardType="numeric"
          scrollStep={1}
          showHint={showHint}
          isDone={set.done}
          {...scrubProps('reps')}
        />
      )}

      {/* ── time only ── */}
      {inputType === 'time' && (
        <>
          <InputCell
            value={set.time ?? ''}
            prevValue={prevTime ?? ''}
            prevSource={prevTimeSource}
            held={held ? (held.time ?? '') : undefined}
            onChangeText={onTimeChange}
            keyboardType="numeric"
            scrollStep={5}
            showHint={showHint}
            isDone={set.done}
            {...scrubProps('time')}
          />
          <TimerButton onTime={onTimeChange} />
        </>
      )}

      {/* ── weight + time ── */}
      {inputType === 'weight_time' && (
        <>
          <InputCell
            value={weightDisplay}
            prevValue={prevWeightDisplay ?? ''}
            prevSource={prevWeightSource}
            held={held ? (held.weight ?? '') : undefined}
            onChangeText={onWeightChange}
            keyboardType="decimal-pad"
            scrollStep={weightScrollStep ?? 0.5}
            showHint={showHint}
            isDone={set.done}
            pivot
            {...scrubProps('weight')}
          />
          <InputCell
            value={set.time ?? ''}
            prevValue={prevTime ?? ''}
            prevSource={prevTimeSource}
            held={held ? (held.time ?? '') : undefined}
            onChangeText={onTimeChange}
            keyboardType="numeric"
            scrollStep={5}
            showHint={showHint}
            isDone={set.done}
            {...scrubProps('time')}
          />
          <TimerButton onTime={onTimeChange} />
        </>
      )}

      {/* ── RPE (opt-in per exercise) ── */}
      {showRpe && (
        <InputCell
          value={set.rpe ?? ''}
          prevValue={prevRpe ?? ''}
          prevSource={prevRpeSource}
          held={held ? (held.rpe ?? '') : undefined}
          onChangeText={onRpeChange}
          keyboardType="decimal-pad"
          isDone={set.done}
          {...scrubProps('rpe')}
        />
      )}

      {/* ── Done — Icons Serie uncheck/Current Uncheck/done (105:2459/2479, 106:2701) ── */}
      <TouchableOpacity
        style={[
          styles.doneBtn,
          set.done && styles.doneBtnActive,
        ]}
        onPress={() => { Keyboard.dismiss(); onToggleDone(); }}
        hitSlop={8}
      >
        <Text style={[
          styles.doneMark,
          isActive && !set.done && styles.doneMarkCurrent,
          set.done && styles.doneMarkActive,
        ]}>✓</Text>
      </TouchableOpacity>

      {scrub && rowWidth > 0 ? (
        <ScrubRuler
          key={scrub.id}
          field={scrub.field}
          ruler={scrub.ruler}
          value={scrub.value}
          cell={scrub.cell}
          rowWidth={rowWidth}
          closing={scrub.closing}
          initial={scrub.initial}
          hasValue={scrub.hasValue}
          prevValue={scrub.prevValue}
          prevSource={scrub.prevSource}
          edge={scrub.edge}
          cancel={scrub.cancel}
          tapePos={SCRUB_TAPE ? tapePos : null}
        />
      ) : null}
    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────

const makeStyles = (th) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           GRID.GAP,
  },
  // Mientras se arrastra una regla, la fila sube sobre las filas vecinas (la
  // burbuja asoma por encima de la suya).
  rowScrubbing: { zIndex: 20 },
  // Label "S1" (§4.5) — 12/800, muted, tabular. Fila completada → lime.
  setNum: {
    ...textStyles.labelStrong,
    width:       GRID.LABEL_W,
    color:       th.colors.mutedLight,
    fontVariant: ['tabular-nums'],
  },
  setNumDone: {
    color: th.colors.accent,
  },
  setNumActive: {
    color: th.colors.accent,
  },

  inputCell: { flex: 1 },

  // Celda input (§4.5) — alto 44, radius 11, bg cellFill, contenido centrado 15px.
  input: {
    width:             '100%',
    height:            GRID.CELL_H,
    backgroundColor:   th.colors.bg,
    borderRadius:      GRID.RADIUS,
    paddingHorizontal: spacing.sm,
    alignItems:        'center',
    justifyContent:    'center',
  },
  // Completada: bg limeDim, texto lime.
  inputDone: {
    backgroundColor: th.tint.accent10,
  },
  inputEditing: {
    backgroundColor:   th.colors.bg,
    borderWidth:       borders.thin,
    borderColor:       th.colors.accent,
    borderRadius:      GRID.RADIUS,
    ...textStyles.itemTitle,
    color:             th.colors.text,
    textAlign:         'center',
    paddingHorizontal: spacing.xs,
  },
  // Celda ACTIVA — se conserva tal cual (excepción a la regla "sin bordes").
  inputCurrent: {
    borderWidth: 0.5,
    borderColor: th.tint.accent50,
  },
  inputAccentOverlay: {
    position:        'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    borderWidth:     borders.thin,
    borderColor:     th.colors.accent,
    borderRadius:    GRID.RADIUS,
    backgroundColor: th.tint.accent10,
  },

  // Estados de celda (§4.5): valor del usuario 800/text · ghost 700/limeGhost
  // (o azul si es objetivo del coach) · completada lime · vacía 600/muted2.
  valueText: {
    ...textStyles.itemTitle,
    fontFamily:  'Inter_800ExtraBold',
    color:       th.colors.text,
    textAlign:   'center',
    fontVariant: ['tabular-nums'],
  },
  valueTextDone: {
    color: th.colors.accent,
  },
  // El gris es el objetivo de hoy (P24 §13.4): `muted`, y `mutedLight` en la serie que toca.
  valueTextGhost: { fontFamily: 'Inter_700Bold', color: th.colors.muted },
  valueTextGhostActive: { fontFamily: 'Inter_700Bold', color: th.colors.mutedLight },
  valueTextAdj: { fontFamily: 'Inter_700Bold', color: th.colors.orange },
  // Con el reloj pulsado: la última vez, en el texto y sobre `surface3`.
  inputHeld: { backgroundColor: th.colors.surface3 },
  valueTextHeld: {
    ...textStyles.itemTitle,
    fontFamily:  'Inter_700Bold',
    color:       th.colors.text,
    textAlign:   'center',
    fontVariant: ['tabular-nums'],
  },
  valueTextCoach: { fontFamily: 'Inter_700Bold', color: th.colors.blue },
  placeholder: {
    ...textStyles.itemTitleQuiet,
    color:     th.colors.muted,
    textAlign: 'center',
  },

  numRow: {
    flexDirection: 'row',
    alignItems:    'baseline',
    flexWrap:      'nowrap',
  },
  decPart: {
    width:     36,
    textAlign: 'left',
  },

  // Burbuja de la diferencia (sin regla): lima como la de la regla, sobre la casilla.
  swipeBubble: {
    position:          'absolute',
    bottom:            GRID.CELL_H + 6,
    alignSelf:         'center',
    flexDirection:     'row',
    alignItems:        'center',
    paddingHorizontal: spacing.sm,
    height:            28,
    justifyContent:    'center',
    backgroundColor:   th.colors.accent,
    borderRadius:      9,
    zIndex:            10,
  },
  swipeBubbleText: {
    ...textStyles.itemTitle,
    lineHeight:  20,
    color:       th.colors.onAccent,
    fontVariant: ['tabular-nums'],
  },
  // Anchos en em del cuerpo (como la burbuja de ScrubRuler): signo + tres cifras · «.5».
  swipeBubbleInt: { width: Math.ceil(2.6 * textStyles.itemTitle.fontSize) + 4, textAlign: 'right' },
  swipeBubbleDec: { width: Math.ceil(0.96 * textStyles.itemTitle.fontSize) + 4, textAlign: 'left' },
  arrowOverlay: {
    position:          'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: 5,
  },

  // Botón check (§4.5) — 42 × 44, radius 11, bg btnFill, ✓ 15px muted.
  doneBtn: {
    width:           GRID.BTN_W,
    height:          GRID.CELL_H,
    borderRadius:    GRID.RADIUS,
    backgroundColor: th.colors.btnFill,
    alignItems:      'center',
    justifyContent:  'center',
  },
  doneBtnActive: {
    backgroundColor: th.colors.accent,
  },
  doneMark: { ...textStyles.itemTitle, color: th.colors.mutedLight },
  // Activa (aún sin marcar): solo cambia el color del icono frente a las pendientes.
  doneMarkCurrent: { color: th.tint.accent50 },
  doneMarkActive:  { fontFamily: 'Inter_900Black', color: th.colors.onAccent },

  // Botón play (§4.5) — misma caja que el check.
  timerBtn: {
    width:           GRID.BTN_W,
    height:          GRID.CELL_H,
    borderRadius:    GRID.RADIUS,
    backgroundColor: th.colors.btnFill,
    alignItems:      'center',
    justifyContent:  'center',
  },
  timerBtnRunning: {
    backgroundColor: th.tint.accent10,
  },
});
