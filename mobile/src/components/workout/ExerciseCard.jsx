/**
 * ExerciseCard — Exercise Card Spec v6 (formfit-exercise-card-spec.md).
 *
 * Geometría (paddings, gaps, alturas, radios, tamaños/tracking de fuente) tomada
 * LITERAL del spec; solo el color se mapea a los tokens que ya existen en la app:
 *
 *   spec              → token
 *   bg / cellFill     → colors.bg
 *   card              → colors.surface
 *   cardHead/btnFill  → colors.surface2
 *   text              → colors.text
 *   muted             → colors.mutedLight
 *   muted2            → colors.muted
 *   lime              → colors.accent
 *   limeGhost         → colors.muted2 (el usuario prefiere el gris original al
 *                       lima del spec para los valores sugeridos)
 *   limeDim           → tint.accent10
 *
 * Regla de identidad del spec: ningún elemento lleva borde. Las dos excepciones
 * conservadas a petición del usuario son la celda ACTIVA (borde accent-50 +
 * chevrones, SetRow) y la línea izquierda del bloque de superserie.
 *
 * inputType: 'weight_reps' | 'reps' | 'time' | 'weight_time'
 *   Sale de resolveRx (utils/rx.js).
 */

import { View, TouchableOpacity, StyleSheet, Animated, Easing } from 'react-native';
import { Text, MAX_FONT_SCALE } from '../ui/Text';
import Svg, { Path, Rect } from 'react-native-svg';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing as REasing } from 'react-native-reanimated';
import { Fragment, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import SetRow from './SetRow';
import DonePills from '../ui/DonePills';
import RowGoalLine from './RowGoalLine';
import RowSheet from './RowSheet';
import { RestBar, AdjBar } from './RowBars';
import { GRID } from './grid';
import NotesModal from './NotesModal';
import { useStore, ownerLogOf } from '../../../store/useStore';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { progressionChip, progressionRule, betweenSetsKg } from '../../utils/progression';
import { resolveRx, rowOfSet } from '../../utils/rx';
import { isPrepared } from '../../utils/sessionOverride';
import { planSet, lastOfSet, todayKgs } from '../../utils/setPlan';
import { isPlus, loOf, hiOf, lastByRow } from '../../utils/editorRows';
import { rowWhy, rowDelta, rowRule, rmInfo } from '../../utils/rowWhy';
import { exerciseState } from '../../utils/oneRm';
import { numText } from '../../utils/formatters';
import { warmupSteps, computeWarmupWeights, resolveWorkWeight } from '../../utils/warmup';
import { firstTimeRx } from '../../utils/prescription';
import { DIM_ORDER, variantDims, isEmptyVariant, sameVariant, displayVariant } from '../../utils/variants';
import VariantPicker from '../ui/VariantPicker';
import AnimatedHeight from '../ui/AnimatedHeight';
import DragSheet from '../DragSheet';
import { isExerciseDone } from '../../utils/exerciseStatus';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';


// Icono de nota delante de las notas fijas (P24 §13.2).
const NOTE_ICON = 18;
// ── Geometría del spec ────────────────────────────────────────────────────────
// Radios: botones pequeños 9 · esquina interior de una superserie 4. La tarjeta
// usa `radius.lg` y las casillas el 11 de GRID.RADIUS (./grid.js).
const R_CARD  = 16;
const R_SMALL = 9;
// Esquina interior de un miembro de superserie — las dos cards del par se pegan
// (gap 2, SupersetBlock) y aplanan las esquinas que se tocan.
const R_INNER = 4;

// Las reps de una fila como se escriben: «5», «8–12», «5+» (las que salgan).
const repsText = (row, timed) => (Array.isArray(row.target)
  ? `${loOf(row.target)}–${hiOf(row.target)}` : `${row.target}${isPlus(row) && !timed ? '+' : ''}`);

// ── NoteIcon — el icono de notas de la card y de la cabecera de sesión ───────
// Icono de notas ÚNICO de la app (WorkoutScreen lo importa). Tiene estado: sin
// notas va todo gris; con notas (o el campo abierto) el folio sigue gris y las
// líneas pasan a lima — iconos a dos colores, docs/mockups/iconos-dos-colores.html.
//
// El spec lo fija en 17×17; subido a 21 a petición del usuario (se quedaba
// pequeño dentro del botón de 32).

// El de la maqueta del Workout (P24-09, 21-dic, usuario): hoja con tres líneas, a
// un color. El punto lima de la cabecera dice si hay nota; las notas fijas lo usan a 18.
export function NoteIcon({ size = 21 }) {
  const th = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={th.colors.mutedLight} strokeWidth={1.7} strokeLinecap="round">
      <Rect x={5} y={3.5} width={14} height={17} rx={2.5} />
      <Path d="M8.5 9h7M8.5 12.5h7M8.5 16h4" />
    </Svg>
  );
}

// ── ExerciseCard ──────────────────────────────────────────────────────────────

// U10-04 · relleno de una fila del calentamiento: ancho = su %, y el color
// cambia con un fundido de 300 ms. El primer render fija el color sin animar.
function WarmupFill({ pct, color, style }) {
  const bg = useSharedValue(color);
  useEffect(() => {
    bg.value = withTiming(color, { duration: 300, easing: REasing.bezier(0.35, 0, 0.15, 1) });
  }, [color, bg]);
  const anim = useAnimatedStyle(() => ({ backgroundColor: bg.value }));
  return <Reanimated.View pointerEvents="none" style={[style, { width: `${pct}%` }, anim]} />;
}

export default function ExerciseCard({
  exConfig,
  def,
  setsState,
  lastExercise,
  recentSessions,          // las 3 últimas veces, [{ timestamp, exercise }], la más reciente primero (la 1ª es lastExercise)
  onFieldChange,
  onToggleDone,
  onActivateSet,           // (i) al empezar a deslizar una casilla de la serie i: pasa a ser la que toca
  onAddSet,
  groupLetter,             // superserie: "A"/"B"… — se concatena al número ("03A")
  orderNumber,             // "01"/"02"… posición del ejercicio en la sesión (WorkoutScreen)
  groupPos,                // superserie: 'first' | 'mid' | 'last' — aplana esquinas interiores
  trainerName,
  clientNote,
  onClientNoteChange,
  overrideEx,
  activeSetIndex = -1,
  hideAddSetBtn = false,   // superset: un único botón compartido debajo del grupo (WorkoutScreen)
  onEditTarget,            // solo los ad-hoc: la línea de objetivo abre su hoja (ver abajo)
  showLast = false,        // el reloj de la cabecera, mantenido: las casillas enseñan la última vez (P24 §13.1)
}) {
  const { t, i18n } = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { label: weightLabel, isLb, toDisplay, toKg, scrollStep: weightScrollStep } = useWeightUnit();

  // Trainer note (instructions written in the program editor)
  const trainerNote = exConfig.trainerNote?.trim() || null;
  // Coach next-session prescription (one-off): blue target ghosts + line + note.
  // `overrideEx` = el parche de lo preparado (P24-06); `rx.prepared` es null si se descartó.
  const rx = resolveRx(exConfig, def, { patch: overrideEx });
  const hasCoachTarget = !!rx.prepared && isPrepared(overrideEx);
  const coachNote = overrideEx?.note?.trim() || null;
  // RPE column (opt-in per exercise from the program editor)
  const { inputType } = rx;
  const trackRpe = rx.rpe !== 'off';
  // Client feedback note input visibility
  const [noteInputOpen, setNoteInputOpen] = useState(false);
  const hasClientNote = !!clientNote?.trim();

  const hasTimer = inputType === 'time' || inputType === 'weight_time';

  // ── Chip de progresión ─────────────────────────────────────────────────────
  // Va antes que el calentamiento: este rampa hacia el peso del plan (§6.2). El
  // mismo que guarda `saveSession` (P18 §2.6).
  // El log de quien entrena (el del cliente si es su sesión), como el Workout;
  // «hoy» se fija al montar: la utilidad no lee el reloj (P24-05). Apuntando tarde, el día del entreno (A4).
  const workoutLog = useStore((s) => ownerLogOf(s));
  // Solo los entrenos con este ejercicio: el chip se rehace en cada tecla y el % y
  // el RPE recorren el log para el 1RM. Filtrado una vez, solo cuando cambia el log.
  const exLog = useMemo(() => (workoutLog ?? []).filter((e) => e.exercises?.some((x) => x.exerciseId === exConfig.exerciseId)), [workoutLog, exConfig.exerciseId]);
  const [now] = useState(() => useStore.getState().activeSession.loggedAt ?? Date.now());
  // Memo: recorre el log (el 1RM del % y del RPE) y antes se rehacía en CADA render
  // de la pantalla, también al mantener el reloj de la última vez (21-dic).
  const progression = useMemo(() => progressionChip(rx.prepared ? { ...exConfig, rows: rx.rows.map((r) => ({ ...r, kg: undefined })) } : exConfig, def,
    recentSessions?.length ? recentSessions.map((r) => r.exercise) : [lastExercise], t,
    { logs: exLog, at: now }),
  // `rx` sale de exConfig + def + overrideEx en cada render: esas son sus dependencias.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [exConfig, def, overrideEx, recentSessions, lastExercise, exLog, now, t, isLb]);
  // Los kg de hoy por fila (lo preparado, el motor o la última vez; las derivadas
  // sacadas de lo levantado, P24-17 §20.3): la línea de objetivo y el gris de `planSet`.
  const lastSets = lastExercise?.sets;
  // Por filas de hoy: si se cambió una serie, las demás se comparan con la suya.
  const lastRows = lastByRow(lastSets, progression?.from);
  const kgsToday = todayKgs({ rx, chip: progression, lastSets, sets: setsState });
  const perSet = progression?.volume ? progression.perSet : null;
  const timed = rx.measure === 'time';

  // ── Warmup (spec §4.3/§4.4) ───────────────────────────────────────────────
  // Informational only — NOT part of setsState, nothing is persisted. Purely
  // recalculated on every render from the current work weight; marking a row
  // only flips local "done" styling and optionally fires the rest timer.
  const startRestTimer = useStore((s) => s.startRestTimer);
  const warmupStepsArr = exConfig.warmup ? warmupSteps(exConfig.warmup) : [];
  const hasWarmup = warmupStepsArr.length > 0;
  const [warmupDone, setWarmupDone] = useState(() => new Set());
  // Reabrir a mano la sección colapsada (§4.4: el chevron reexpande).
  const [warmupReopened, setWarmupReopened] = useState(false);
  // I01 §13.1: al marcar la primera serie del calentamiento la base se congela;
  // ni lo que escribas después ni el plan la mueven. Se suelta al desmarcarlas todas.
  const [warmupBase, setWarmupBase] = useState(null);

  const firstWorkWeight = setsState[0]?.weight;
  const typedFirstWorkWeight = firstWorkWeight !== '' && firstWorkWeight != null
    ? parseFloat(firstWorkWeight) : undefined;
  const workWeightKg = !hasWarmup ? null
    : warmupDone.size > 0 && warmupBase != null ? warmupBase
    : resolveWorkWeight(rx.prepared?.[0]?.kg, lastExercise, typedFirstWorkWeight, progression, { warmupStarted: warmupDone.size > 0 });
  const warmupComputed = computeWarmupWeights(warmupStepsArr, workWeightKg, { lb: isLb, assist: !!progression?.assist });
  const warmupNoReference = hasWarmup && workWeightKg == null;
  const warmupRestSec = exConfig.warmup?.restSec ?? 60;
  const warmupAllDone = hasWarmup && warmupDone.size >= warmupStepsArr.length;
  const warmupCollapsed = warmupAllDone && !warmupReopened;
  const warmupNext = warmupStepsArr.findIndex((_, i) => !warmupDone.has(i));

  function toggleWarmupRow(i) {
    if (warmupDone.size === 0) setWarmupBase(workWeightKg);
    else if (warmupDone.size === 1 && warmupDone.has(i)) setWarmupBase(null);
    setWarmupDone((prev) => {
      const next = new Set(prev);
      if (next.has(i)) {
        next.delete(i);
      } else {
        next.add(i);
        if (warmupRestSec > 0) startRestTimer(warmupRestSec, def?.name ?? exConfig.exerciseId);
      }
      return next;
    });
    // El último ✓: se deja ver en lima (fundido de 300 ms) y luego se pliega.
    // ponytail: setTimeout sin limpiar; un setState tras desmontar no hace nada.
    const completes = !warmupDone.has(i) && warmupDone.size + 1 >= warmupStepsArr.length;
    if (completes) {
      setWarmupReopened(true);
      setTimeout(() => setWarmupReopened(false), 350);
    } else {
      setWarmupReopened(false);
    }
  }

  const name = def
    ? (i18n.language === 'en' ? (def.nameEn ?? def.name) : def.name)
    : exConfig.exerciseId;

  // ── Variante de hoy (P09-exercise-variants.md §5.1) ─────────────────────────────
  // La del programa, salvo que hoy se haya cambiado en la hoja. Solo informa: se
  // apunta en el registro y el programa no cambia.
  const programVariant = exConfig.variant ?? null;
  const todayVariants  = useStore((s) => s.activeSession.variants);
  const setSessionVariant = useStore((s) => s.setSessionVariant);
  const hasToday = !!todayVariants && Object.prototype.hasOwnProperty.call(todayVariants, exConfig.exerciseId);
  const variant  = hasToday ? todayVariants[exConfig.exerciseId] : programVariant;
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);
  // Sin variante en el programa no hay nada que cambiar hoy (decisión del usuario).
  const canChangeVariant = variantDims(def).length > 0 && (!isEmptyVariant(programVariant) || hasToday);
  // Un ejercicio aparte ya lleva la variante en el nombre: no se repite.
  const shown = displayVariant(variant, def);
  const variantParts = DIM_ORDER.filter((d) => shown?.[d]).map((d) => ({
    dim:     d,
    label:   t(`variants.options.${d}.${variant[d]}`),
    changed: variant[d] !== programVariant?.[d],
  }));

  const allDone = isExerciseDone(setsState);
  // Ya completo al montar (volver a la sesión): nace plegado, sin animar. Si se
  // plegaba animando, el Reanimated.View con `entering` que lo envuelve en
  // WorkoutScreen se quedaba con la altura desplegada → huecos y solapes.
  const [collapsed,  setCollapsed]  = useState(allDone);
  const [manualOpen, setManualOpen] = useState(false);
  const isCollapsed          = collapsed && !manualOpen;

  // ── Animated.Value height + opacity (React Native built-in, Expo Go safe) ──
  //
  // KEY DESIGN: maxH is UNCONSTRAINED (3000) whenever the card is fully expanded.
  // This lets the card grow naturally when sets are added without ever clipping.
  // Only during collapse/expand ANIMATIONS does maxH take a specific value.
  //
  //   Idle-expanded : maxH = 3000  (content drives height, no clip)
  //   Collapsing    : maxH animates  expandedH → collapsedH
  //   Idle-collapsed: maxH = collapsedH (snapped to real measured value)
  //   Expanding     : maxH animates  collapsedH → expandedH, then reset to 3000
  //
  const UNCONSTRAINED = 3000;
  const maxH        = useRef(new Animated.Value(UNCONSTRAINED)).current;
  const contentOpacity = useRef(new Animated.Value(1)).current;
  // Progreso del check del header: 0 = expandido (se ve el número "03A"),
  // 1 = colapsado (se ve el ✓). Crossfade en el MISMO hueco, sin desplazar el
  // título (§3: el header es Num | NameBlock | NoteButton en las dos vistas).
  const checkProgress = useRef(new Animated.Value(allDone ? 1 : 0)).current;
  const numOpacity = checkProgress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const expandedH   = useRef(0);
  const collapsedH  = useRef(80);
  const isCollapsedRef = useRef(false);
  isCollapsedRef.current = isCollapsed;

  const onCardLayout = useCallback((e) => {
    const h = e.nativeEvent.layout.height;
    if (isCollapsedRef.current) {
      // collapsedH.current is kept up-to-date by the hidden absolutely-positioned
      // measurement view, so it always reflects the real natural height of the
      // collapsed content (unaffected by maxH clamping).
      // Just snap maxH if it drifted from the target (e.g. right after an animation).
      const target = collapsedH.current;
      if (target > 0 && Math.abs(maxH._value - target) > 2) maxH.setValue(target);
    } else {
      // Expanded: track the natural content height for the next collapse.
      // DO NOT constrain maxH — keeping it at UNCONSTRAINED lets the card grow
      // freely whenever sets are added.
      if (h > expandedH.current) expandedH.current = h;
    }
  }, [maxH]);

  const HEIGHT_CFG  = { duration: 220, easing: Easing.inOut(Easing.ease), useNativeDriver: false };
  // useNativeDriver: false so that setValue(0) takes effect synchronously on the
  // JS side — prevents the 1-frame native-thread lag that caused the flicker where
  // collapsed content briefly reappeared during the expand animation.
  const OPACITY_CFG = { duration: 180, easing: Easing.inOut(Easing.ease), useNativeDriver: false };

  // Collapse: fade out + aplasta altura, cambia contenido al terminar (opacity sigue en 0)
  const startCollapse = useCallback((onDone) => {
    // maxH may be UNCONSTRAINED (3000) — snap to actual content height first
    // so the animation starts from the real size with no visual jump.
    // collapsedH.current is always accurate thanks to the hidden measurement view.
    // Mismo razonamiento que en startExpand: sin medida previa, arrancar desde
    // UNCONSTRAINED en vez de un número fijo (400) — el View ya está pintado a su
    // altura real (el maxHeight de 3000 no la afecta), así que animar "desde 3000"
    // se ve igual que animar desde la altura real, sin arriesgar un salto visual.
    const from = expandedH.current  > 0 ? expandedH.current  : UNCONSTRAINED;
    const to   = collapsedH.current > 40 ? collapsedH.current : 80;
    maxH.setValue(from);
    contentOpacity.setValue(1);
    Animated.timing(maxH,           { ...HEIGHT_CFG,  toValue: to }).start(({ finished }) => {
      if (finished) onDone(); // opacity sigue en 0 → useEffect se encarga del fade in
    });
    Animated.timing(contentOpacity, { ...OPACITY_CFG, toValue: 0 }).start();
    // Crossfade número → check, en paralelo a la altura.
    Animated.timing(checkProgress,  { ...HEIGHT_CFG,  toValue: 1 }).start();
  }, []);

  // Fade in del contenido activo después de cada cambio de estado colapsado/expandido.
  //
  // Doing the fade-in here (post-commit) instead of inside startExpand/startCollapse
  // guarantees that React has already swapped the rendered content before the animation
  // begins. Starting the fade-in inside startExpand caused the flicker: native-driver
  // opacity was animating upward while collapsed content was still in the tree.
  //
  // When switching TO collapsed we also call maxH.setValue(UNCONSTRAINED) first.
  // Why: on navigation return the component remounts with collapsedH.current=80 (ref
  // reset). The allDone useEffect fires synchronously (before native onLayout arrives)
  // and runs startCollapse with to=80. By the time the animation finishes, the
  // measurement view has usually updated collapsedH.current to the real height, but
  // onCardLayout may not re-fire because the card height didn't change (still 80).
  // Setting UNCONSTRAINED here forces a layout pass → onCardLayout fires → reads the
  // now-correct collapsedH.current → snaps maxH to the real collapsed height.
  // Content is invisible (opacity=0) throughout so the brief height change is harmless.
  const prevIsCollapsedRef = useRef(isCollapsed);
  useEffect(() => {
    const wasCollapsed = prevIsCollapsedRef.current;
    prevIsCollapsedRef.current = isCollapsed;
    if (isCollapsed === wasCollapsed) return; // no change

    if (isCollapsed) {
      // Release maxH so onCardLayout fires and can snap to the real measured height.
      maxH.setValue(UNCONSTRAINED);
    }

    // Content has just switched — fade it in from 0 (set by startCollapse/startExpand)
    Animated.timing(contentOpacity, {
      toValue: 1, duration: 150, easing: Easing.out(Easing.ease), useNativeDriver: false,
    }).start();
  }, [isCollapsed]);

  // Expand: solo anima la altura. El contenido expandido se muestra a opacidad
  // plena de INMEDIATO (revelado según crece la altura), NO se oculta para hacer
  // un fade-in. Fiar la visibilidad a un fade-in disparado por el useEffect de
  // [isCollapsed] dejaba la card "gris" (contentOpacity clavado en 0, contenido
  // montado e interactivo pero invisible) cuando ese efecto no llegaba a restaurar
  // la opacidad. Poner 1 aquí es a prueba de fallos y además cancela cualquier
  // fade-out de un colapso en curso.
  const startExpand = useCallback(() => {
    const from = collapsedH.current > 0 ? collapsedH.current : 80;
    // Sin medida previa (card ya completada al montar, expandedH.current nunca
    // se midió) usar UNCONSTRAINED en vez de un número fijo: el View para de crecer
    // en su tamaño natural, así que se ve igual sin arriesgar hueco/recorte.
    const to = expandedH.current > 0 ? expandedH.current : UNCONSTRAINED;
    maxH.setValue(from);
    contentOpacity.setValue(1);
    Animated.timing(maxH, { ...HEIGHT_CFG, toValue: to }).start(({ finished }) => {
      // Release the constraint so the card can grow freely if sets are added.
      if (finished) maxH.setValue(UNCONSTRAINED);
    });
    // Crossfade check → número, en paralelo a la altura.
    Animated.timing(checkProgress, { ...HEIGHT_CFG, toValue: 0 }).start();
  }, []);

  // Colapsar cuando todas las series están hechas
  useEffect(() => {
    if (allDone && !collapsed) {
      startCollapse(() => setCollapsed(true));
    }
  }, [allDone]);

  // Descolapsar cuando alguna serie se deshace.
  // Guard against isCollapsed (not just collapsed) so that when the user presses
  // "+" on a collapsed card — which sets manualOpen=true and adds an undone set
  // in the same event batch — this effect sees isCollapsed=false and skips the
  // second startExpand() that would reset contentOpacity to 0 and blank the card.
  useEffect(() => {
    if (!allDone && isCollapsed) {
      setCollapsed(false);
      setManualOpen(false);
      startExpand();
    }
  }, [allDone]);

  const handleOpen = useCallback(() => {
    setManualOpen(true);
    startExpand();
  }, [startExpand]);

  const handleCollapse = useCallback(() => {
    startCollapse(() => setManualOpen(false));
  }, [startCollapse]);

  function handleCopyFromPrev(setIdx) {
    const prev = setsState[setIdx - 1];
    if (!prev) return;
    if (prev.weight != null && prev.weight !== '')
      onFieldChange(setIdx, 'weight', String(prev.weight));
    if (prev.reps != null && prev.reps !== '')
      onFieldChange(setIdx, 'reps', String(prev.reps));
    if (prev.time != null && prev.time !== '')
      onFieldChange(setIdx, 'time', String(prev.time));
  }

  // Sin historial la hoja de la fila dice qué buscar (`firstTimeRx`). No en los
  // ejercicios añadidos sobre la marcha (`onEditTarget`): no tienen progresión que explicar.
  const firstTime = !lastSets?.length && !hasCoachTarget && !onEditTarget
    ? firstTimeRx(def, exConfig) : null;

  // ── Las filas del programa (P24 §13.2) ──────────────────────────────────────
  // Cada serie con su fila (la sesión en curso no la guarda hasta terminar).
  const setsWithRow = setsState.map((s, i) => ({ ...s, row: rowOfSet(rx.rows, i) }));
  const rowIndexes = rx.rows.map((_, ri) => setsWithRow.flatMap((s, i) => (s.row === ri ? [i] : [])));

  // ── Ajustar entre series (§13.4) ────────────────────────────────────────────
  // La propuesta de cada fila: la de la última serie apuntada con RPE que deja
  // otro peso al resto de su fila. Lo aceptado vive en la sesión (`betweenAdj`) y
  // solo vale mientras la propuesta siga siendo la misma; si no, se quita.
  const storedAdj = useStore((s) => s.activeSession.betweenAdj?.[exConfig.exerciseId]);
  const setBetweenAdj = useStore((s) => s.setBetweenAdj);
  const proposals = {};
  if (rx.betweenSets) {
    setsWithRow.forEach((set_, i) => {
      if (!set_.done) return;
      const p = betweenSetsKg(rx, setsWithRow, i);
      if (!p) return;
      const base = kgsToday[set_.row];
      if (p.kg === base) { delete proposals[set_.row]; return; }
      proposals[set_.row] = { from: i, kg: p.kg, rpe: parseFloat(set_.rpe), up: p.kg > base };
    });
  }
  const adj = {};
  for (const [ri, a] of Object.entries(storedAdj ?? {})) {
    const p = proposals[ri];
    if (p && p.from === a.from && p.kg === a.kg) adj[ri] = a;
  }
  const adjKey = `${JSON.stringify(proposals)}|${JSON.stringify(storedAdj ?? {})}`;
  useEffect(() => {
    for (const ri of Object.keys(storedAdj ?? {})) {
      if (!adj[ri]) setBetweenAdj(exConfig.exerciseId, ri, null);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adjKey]);

  // ── La hoja de una fila (§13.5) ─────────────────────────────────────────────
  const [sheetRi, setSheetRi] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const kgText = (kg) => `${numText(toDisplay(kg), i18n.language)} ${weightLabel}`;
  const rowSummary = (ri) => {
    const row = rx.rows[ri];
    return [
      `${row.sets} × ${repsText(row, timed)} ${timed ? t('workout.row.sec') : t('workout.row.reps')}`,
      kgsToday[ri] > 0 ? kgText(kgsToday[ri]) : null,
      row.rpe > 0 ? `${t('workout.row.rpe')} ${numText(row.rpe, i18n.language)}` : null,
    ].filter(Boolean).join(' · ');
  };
  const rowSheet = (() => {
    if (sheetRi == null || sheetRi >= rx.rows.length) return null;
    const w = rowWhy(rx, sheetRi, {
      t, fmt: kgText, chip: progression, kgs: kgsToday, sets: setsWithRow, lastSets: lastRows, perSet,
      assist: !!progression?.assist, firstTime, timed,
      rule: progressionRule(exConfig, def, t, weightLabel, { parts: true }),
    });
    const prep = rx.prepared?.[sheetRi];
    let coach = null;
    if (prep && Object.keys(prep).length) {
      // Lo que decía el programa de lo que el entrenador cambió.
      const base = overrideEx?.base?.[sheetRi];
      const was = [
        base && (prep.sets != null || prep.target != null) ? `${base.sets} × ${repsText(base, timed)} ${timed ? t('workout.row.sec') : t('workout.row.reps')}` : null,
        prep.kg != null && progression?.rows?.[sheetRi]?.kg > 0 ? kgText(progression.rows[sheetRi].kg) : null,
        prep.rpe != null && base?.rpe > 0 ? `${t('workout.row.rpe')} ${numText(base.rpe, i18n.language)}` : null,
      ].filter(Boolean).join(' · ');
      coach = { name: trainerName, was };
    }
    return (
      <RowSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={name}
        summary={rowSummary(sheetRi)}
        n={sheetRi + 1}
        total={rx.rows.length}
        delta={w.delta}
        why={w.why}
        rule={w.rule}
        last={(lastRows ?? []).filter((s) => (s.row ?? 0) === sheetRi)}
        rm={rx.weighted ? rmInfo({ rx, chip: progression, e1rm: exerciseState(exLog, exConfig.exerciseId, { at: now }).e1rm }) : null}
        coach={coach}
        timed={timed}
      />
    );
  })();

  // ── Piezas compartidas del render ───────────────────────────────────────────
  // El header (num/check + nombre/target + notas) es PERSISTENTE: se pinta una
  // sola vez FUERA del crossfade, así al colapsar/expandir NO parpadea. Solo el
  // cuerpo hace fade out/in; el número hace crossfade con el ✓ en su mismo hueco.
  const numLabel = `${orderNumber ?? ''}${groupLetter ?? ''}`;

  const numSlot = (animated) => (
    <View style={styles.numSlot}>
      {animated ? (
        <>
          <Animated.Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.num, hasCoachTarget && styles.numCoach, { opacity: numOpacity }]}>{numLabel}</Animated.Text>
          <Animated.Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.num, styles.numOverlay, { opacity: checkProgress }]}>✓</Animated.Text>
        </>
      ) : (
        <Text style={[styles.num, hasCoachTarget && styles.numCoach]}>{numLabel}</Text>
      )}
    </View>
  );

  const nameBlock = (
    <>
      <View style={styles.nameRow}>
        {/* La variante detrás del nombre, en gris y sin subrayado
            (P09-exercise-variants.md §4.3): mismo estilo, solo cambia el color. */}
        <Text style={styles.name} numberOfLines={2}>
          {name}
          {/* Pulsable solo desplegada: plegada, tocar la cabecera la despliega.
              Lo cambiado hoy va en acento. */}
          {variantParts.length ? (
            <Text
              style={styles.nameVariant}
              onPress={canChangeVariant && !isCollapsed ? () => setVariantSheetOpen(true) : undefined}
              suppressHighlighting
            >
              {variantParts.map((p) => (
                <Text key={p.dim} style={p.changed ? styles.nameVariantChanged : null}>{` · ${p.label}`}</Text>
              ))}
            </Text>
          ) : null}
        </Text>
      </View>
    </>
  );

  // NoteButton (§3): 32×32, radius 9, sin fondo, marginTop −5. Punto de 6px
  // cuando hay notas.
  const noteBtn = onClientNoteChange ? (
    <TouchableOpacity
      style={styles.noteBtn}
      onPress={() => setNoteInputOpen((v) => !v)}
      hitSlop={8}
      activeOpacity={0.7}
    >
      <NoteIcon />
      {hasClientNote ? <View style={styles.noteDot} /> : null}
    </TouchableOpacity>
  ) : null;

  // Header persistente. Tap sobre el título = expandir (si colapsado) o colapsar
  // (si se reabrió a mano, manualOpen); en una card en curso no hace nada. El icono
  // de notas queda fuera del área táctil del título (su propio onPress).
  // Principal y el tempo, ENCIMA de «01 Nombre» y alineados con el número (21-dic, usuario).
  const keyLine = (exConfig.tempo || exConfig.isKey) ? (
    <Text style={styles.keyLine} numberOfLines={1}>
      {exConfig.isKey ? <Text style={styles.keyInline}>{t('common.keyExercise')}</Text> : null}
      {exConfig.isKey && exConfig.tempo ? ' · ' : ''}
      {exConfig.tempo ? <Text style={styles.tempoInline}>{exConfig.tempo}</Text> : null}
    </Text>
  ) : null;

  const renderHeader = (animated) => (
    <>
    {keyLine}
    <View style={[styles.header, keyLine && styles.headerAfterKey]}>
      {numSlot(animated)}
      <TouchableOpacity
        style={styles.headerNameTap}
        onPress={isCollapsed ? handleOpen : (manualOpen ? handleCollapse : undefined)}
        disabled={!isCollapsed && !manualOpen}
        activeOpacity={0.7}
      >
        {nameBlock}
      </TouchableOpacity>
      {noteBtn}
    </View>
    </>
  );

  // Resumen de lo hecho, plegada la tarjeta: una pastilla por grupo de series iguales (§13.8).
  const pillsBlock = (
    <View style={styles.collapsedPillsRow}>
      <DonePills sets={setsWithRow} rx={rx} />
    </View>
  );

  // Contenido del measurer (oculto): layout colapsado COMPLETO (header estático
  // + pills), así collapsedH ya cuenta con el header definitivo.
  const measurerContent = (
    <>
      {renderHeader(false)}
      {pillsBlock}
    </>
  );

  const cornerStyle = groupPos === 'first' ? styles.cardGroupFirst
    : groupPos === 'mid'  ? styles.cardGroupMid
    : groupPos === 'last' ? styles.cardGroupLast
    : null;

  // ── Un bloque por fila del programa (§13.2): su línea de objetivo y sus series ──
  const colHeader = (
    <View style={styles.colHeader}>
      <View style={{ width: GRID.LABEL_W }} />
      {inputType === 'reps' ? (
        <Text style={styles.colLabel}>{t('workout.reps').toUpperCase()}</Text>
      ) : inputType === 'time' ? (
        <Text style={styles.colLabel}>{t('workout.timeSec').toUpperCase()}</Text>
      ) : inputType === 'weight_time' ? (
        <>
          <Text style={styles.colLabel}>{weightLabel.toUpperCase()}</Text>
          <Text style={styles.colLabel}>{t('workout.timeSec').toUpperCase()}</Text>
        </>
      ) : (
        // weight_reps (default)
        <>
          <Text style={styles.colLabel}>{weightLabel.toUpperCase()}</Text>
          <Text style={styles.colLabel}>{t('workout.reps').toUpperCase()}</Text>
        </>
      )}
      {/* Play btn — header vacío */}
      {hasTimer && <View style={{ width: GRID.BTN_W }} />}
      {trackRpe && <Text style={styles.colLabel}>RPE</Text>}
      {/* Check btn — header vacío */}
      <View style={{ width: GRID.BTN_W }} />
    </View>
  );

  const renderSet = (wi) => {
    const set = setsState[wi];
    const ri = setsWithRow[wi].row;
    const row = rx.rows[ri];
    // El gris es el objetivo de hoy de esa serie (`planSet`, §13.4), o lo del
    // entrenador en azul. ✓ guarda lo que se ve, y `saveSession` usa la misma función.
    const plan = planSet({ lastSets, rx, index: wi, kgs: kgsToday, perSet, adj: adj });
    // `planSet` devuelve kg; la pantalla pinta en la unidad del usuario.
    const weightRef = plan.weight.value !== ''
      ? { ...plan.weight, value: String(toDisplay(plan.weight.value)) } : plan.weight;
    // Con el reloj pulsado, lo de esa misma serie la última vez (misma fila y posición).
    const l = showLast ? lastOfSet({ lastSets, rows: rx.rows, index: wi }) : null;
    const held = showLast ? {
      weight: l?.weight > 0 ? String(toDisplay(l.weight)) : '',
      reps: l?.reps ?? '', time: l?.time ?? '', rpe: l?.rpe ?? '',
    } : null;
    const isActive = wi === activeSetIndex;
    // Antes de una serie de drop o de descanso-pausa que es la que toca (§13.4).
    const restBar = isActive && wi > 0 && (row.type === 'drop' || row.type === 'rp') ? (
      row.type === 'drop'
        ? <RestBar strong={t('workout.row.restDropStrong')} rest={t('workout.row.restDropRest')} />
        : <RestBar strong={t('workout.row.restRpStrong', { sec: row.rest ?? 15 })} rest={t('workout.row.restRpRest')} />
    ) : null;
    const p = proposals[ri];
    const adjBar = p && p.from === wi ? (
      <AdjBar
        why={t('workout.row.adjWhy', { n: wi + 1, rpe: numText(p.rpe, i18n.language) })}
        want={t('workout.row.adjWant', { want: numText(row.rpe, i18n.language) })}
        tail={t('workout.row.adjRest')}
        kg={kgText(p.kg)}
        applied={!!adj[ri]}
        button={adj[ri] ? t('workout.row.adjUndo') : t(p.up ? 'workout.row.adjRaise' : 'workout.row.adjLower', { kg: kgText(p.kg) })}
        onPress={() => setBetweenAdj(exConfig.exerciseId, ri, adj[ri] ? null : { from: p.from, kg: p.kg })}
      />
    ) : null;

    return (
      <Fragment key={wi}>
        {restBar}
        <SetRow
          index={wi}
          set={set}
          inputType={inputType}
          isActive={isActive}
          held={held}
          showRpe={trackRpe}
          onRpeChange={(v) => {
            if (v === '') { onFieldChange(wi, 'rpe', ''); return; }
            const cleaned = String(v).replace(',', '.');
            const n = parseFloat(cleaned);
            if (isNaN(n)) return;
            onFieldChange(wi, 'rpe', n > 10 ? '10' : n < 0 ? '0' : cleaned);
          }}
          onCopyPrev={wi > 0 ? () => handleCopyFromPrev(wi) : undefined}
          weightDisplay={
            set.weight !== '' && set.weight != null
              ? String(toDisplay(set.weight))
              : ''
          }
          prevWeightDisplay={weightRef.value}
          prevReps={plan.reps.value}
          prevTime={plan.time.value}
          prevWeightSource={weightRef.source}
          prevRepsSource={plan.reps.source}
          prevRepsPlus={!!plan.reps.plus}
          prevTimeSource={plan.time.source}
          prevRpe={plan.rpe.value}
          prevRpeSource={plan.rpe.source}
          weightScrollStep={weightScrollStep}
          showHint={isActive}
          onWeightChange={(v) => {
            onFieldChange(wi, 'weight', v !== '' ? String(toKg(parseFloat(v))) : '');
          }}
          onRepsChange={(v) => {
            onFieldChange(wi, 'reps', v);
          }}
          onTimeChange={(v) => {
            onFieldChange(wi, 'time', v);
          }}
          onActivate={onActivateSet ? () => onActivateSet(wi) : undefined}
          onToggleDone={() => {
            if (!set.done) {
              const needsWeight = inputType === 'weight_reps' || inputType === 'weight_time';
              const needsReps   = inputType === 'weight_reps' || inputType === 'reps';
              const needsTime   = inputType === 'time'        || inputType === 'weight_time';
              // Lo mismo que se ve en gris (`plan`, en kg): el objetivo de hoy.
              if (needsWeight && (set.weight === '' || set.weight == null) && plan.weight.value !== '') {
                onFieldChange(wi, 'weight', plan.weight.value);
              }
              if (needsReps && (set.reps === '' || set.reps == null) && plan.reps.value !== '') {
                onFieldChange(wi, 'reps', plan.reps.value);
              }
              if (needsTime && (set.time === '' || set.time == null) && plan.time.value !== '') {
                onFieldChange(wi, 'time', plan.time.value);
              }
            }
            onToggleDone(wi);
          }}
        />
        {adjBar}
      </Fragment>
    );
  };

  const rowsBlock = rx.rows.map((row, ri) => {
    const idxs = rowIndexes[ri];
    return (
      <View key={ri} style={ri > 0 && styles.rowDivider}>
        <RowGoalLine
          row={row}
          prepared={rx.prepared?.[ri]}
          kg={kgsToday[ri]}
          timed={timed}
          delta={rowDelta({ rx, ri, kgs: kgsToday, lastSets: lastRows, perSet, assist: !!progression?.assist })}
          rule={onEditTarget ? '' : rowRule(rx, ri, { t, chip: progression, lastSets: lastRows })}
          done={idxs.length > 0 && idxs.every((i) => setsState[i].done)}
          onPress={onEditTarget ?? (() => { setSheetRi(ri); setSheetOpen(true); })}
        />
        <View style={styles.setList}>
          {ri === 0 ? colHeader : null}
          {idxs.map(renderSet)}
        </View>
      </View>
    );
  });

  // ── Animated.View root — maxHeight drives the height animation ──
  return (
    <Animated.View
      style={[styles.card, cornerStyle, { maxHeight: maxH }]}
      onLayout={onCardLayout}
    >

      {/*
        Hidden off-flow measurement view.
        position:'absolute' removes it from yoga's flex flow so the parent's
        maxHeight does NOT constrain its layout. left/right:0 gives it the
        card's width (same pill-wrap behaviour). top:0 + no bottom = height
        is natural content height. onLayout always reflects the true collapsed
        height, keeping collapsedH.current accurate before any animation starts.
      */}
      <View
        pointerEvents="none"
        style={styles.collapsedMeasurer}
        onLayout={(e) => {
          const h = e.nativeEvent.layout.height;
          collapsedH.current = h;
          // Safety snap: if the card is already collapsed and maxH is wrong
          // (e.g. this onLayout fired after onCardLayout used a stale default),
          // correct it now. This covers the navigation-return case where the
          // collapse animation ends before the first native onLayout arrives.
          if (isCollapsedRef.current && h > 0 && Math.abs(maxH._value - h) > 2) {
            maxH.setValue(h);
          }
        }}
      >
        {measurerContent}
      </View>

      {/* Header persistente compartido — fuera del crossfade, no parpadea al
          colapsar/expandir; el ✓ hace crossfade con el número. */}
      {renderHeader(true)}

      <Animated.View style={{ opacity: contentOpacity }}>

      {isCollapsed ? (

        /* ── Collapsed view — solo las pills (el header ya está arriba) ── */
        <TouchableOpacity onPress={handleOpen} activeOpacity={0.85}>
          {pillsBlock}
        </TouchableOpacity>

      ) : (

        <>
        {/* ── Expanded view — Body (spec §4), padding 12 16 14 ── */}
        <View style={styles.body}>

          {/* Notas, antes de la primera fila (§13.2): las fijas —la del programa y la
              tuya— sin fondo y enteras; la del entrenador para hoy, en una caja azul. */}
          {trainerNote || hasClientNote || coachNote ? (
            <View style={styles.notes}>
              {trainerNote ? (
                <View style={styles.noteFixed}>
                  <View style={styles.noteIcon}><NoteIcon size={NOTE_ICON} /></View>
                  <Text style={styles.noteText}>
                    {trainerName ? <Text style={styles.noteName}>{trainerName}: </Text> : null}
                    {trainerNote}
                  </Text>
                </View>
              ) : null}
              {hasClientNote ? (
                <View style={styles.noteFixed}>
                  <View style={styles.noteIcon}><NoteIcon size={NOTE_ICON} /></View>
                  <Text style={styles.noteText}>{clientNote.trim()}</Text>
                </View>
              ) : null}
              {coachNote ? (
                <View style={styles.noteToday}>
                  <Text style={styles.noteTodayHead}>
                    {trainerName ? t('workout.row.todayNote', { name: trainerName }) : t('workout.row.todayNoteNoName')}
                  </Text>
                  <Text style={styles.noteTodayText}>{coachNote}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* U10-04: plegar y desplegar el calentamiento anima la altura. */}
          {hasWarmup ? (
          <AnimatedHeight>
          {/* ── WarmupSection colapsada (§4.4) ── */}
          {warmupCollapsed ? (
            <TouchableOpacity
              style={styles.warmupCollapsed}
              onPress={() => setWarmupReopened(true)}
              activeOpacity={0.7}
            >
              <Svg width={18} height={12} viewBox="0 0 18 12">
                <Rect x={0} y={8} width={4} height={4} rx={1} fill={th.colors.accent} />
                <Rect x={7} y={5} width={4} height={7} rx={1} fill={th.colors.accent} />
                <Rect x={14} y={1} width={4} height={11} rx={1} fill={th.colors.accent} />
              </Svg>
              <Text style={styles.warmupCollapsedText} numberOfLines={1}>
                {t('workout.warmup.collapsedSummary', {
                  label: t('workout.warmup.blockLabel'),
                  count: warmupStepsArr.length,
                  weight: workWeightKg != null ? `${toDisplay(workWeightKg)} ${weightLabel}` : '—',
                })}
              </Text>
              <Text style={styles.warmupCollapsedChevron}>⌄</Text>
            </TouchableOpacity>
          ) : null}

          {/* ── WarmupSection expandida (§4.3) ── */}
          {!warmupCollapsed ? (
            <View style={styles.warmupSection}>
              <View style={styles.sectionLabelRow}>
                <Text style={styles.sectionLabel}>{t('workout.warmup.blockLabel').toUpperCase()}</Text>
                <Text style={styles.sectionLabelMeta}>
                  {warmupRestSec > 0
                    ? t('workout.warmup.restLabel', { sec: warmupRestSec })
                    : t('workout.warmup.noTimer')}
                </Text>
              </View>
              {warmupNoReference ? (
                <Text style={styles.warmupBanner}>{t('workout.warmup.noReference')}</Text>
              ) : null}
              <View style={styles.warmupRows}>
                {warmupComputed.map((step, wi) => {
                  const done = warmupDone.has(wi);
                  const isNext = wi === warmupNext;
                  const hasWeight = step.weightKg != null;
                  // toDisplay() ya convierte a la unidad activa — NO usar fmt() aquí,
                  // que además añade el sufijo de unidad (duplicaría "Kg").
                  const numStr = hasWeight ? String(toDisplay(step.weightKg)) : `${warmupStepsArr[wi].pct}%`;
                  return (
                    <View key={wi} style={styles.warmupRow}>
                      {/* U10-04: caja de 34 sin fondo propio; el relleno es la rampa. */}
                      <View style={styles.warmupBar}>
                        <WarmupFill
                          pct={warmupStepsArr[wi].pct}
                          color={done ? th.tint.accent10 : th.colors.surface2}
                          style={styles.warmupFill}
                        />
                        <Text style={[styles.warmupRowLabel, isNext && styles.warmupRowLabelNext]}>{`C${wi + 1}`}</Text>
                        <Text style={styles.warmupDetail} numberOfLines={1}>
                          <Text style={[styles.warmupWeight, done && styles.warmupTextOff]}>{numStr}</Text>
                          {hasWeight ? <Text style={[styles.warmupWeight, done && styles.warmupTextOff]}>{` ${weightLabel}`}</Text> : null}
                          <Text style={[styles.warmupTimes, done && styles.warmupTextOff]}>{' × '}</Text>
                          <Text style={[styles.warmupReps, done && styles.warmupTextOff]}>{step.reps}</Text>
                        </Text>
                      </View>
                      <TouchableOpacity
                        style={[styles.warmupCheck, done && styles.warmupCheckDone]}
                        onPress={() => toggleWarmupRow(wi)}
                        activeOpacity={0.7}
                      >
                        <Text style={[
                          styles.warmupCheckMark,
                          isNext && styles.warmupCheckMarkNext,
                          done && styles.warmupCheckMarkDone,
                        ]}>✓</Text>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            </View>
          ) : null}
          </AnimatedHeight>
          ) : null}

          {/* SectionLabel "SERIES" — solo si hay sección de aproximación (§2) */}
          {hasWarmup ? (
            <Text style={styles.sectionLabel}>{t('workout.setsSectionLabel').toUpperCase()}</Text>
          ) : null}

          {rowsBlock}

          {/* AddSetLink (§4.6) — oculto en superset, el grupo comparte un único enlace */}
          {!hideAddSetBtn && (
            <TouchableOpacity style={[styles.addLink, styles.addSetLink]} onPress={onAddSet} activeOpacity={0.7}>
              <Text style={[styles.addLinkText, styles.addSetPlus]}>+</Text>
              <Text style={styles.addLinkText}>{t('workout.addSetBtn')}</Text>
            </TouchableOpacity>
          )}

        </View>
        </>

      )}

      </Animated.View>

      {/* Variante solo por hoy (P09-exercise-variants.md §5.1, maqueta §4A) */}
      {canChangeVariant && (
        <DragSheet
          visible={variantSheetOpen}
          onClose={() => setVariantSheetOpen(false)}
          title={t('variants.title')}
        >
          <AnimatedHeight>
            <View style={styles.variantSheet}>
              <View style={{ gap: spacing.sm }}>
                <Text style={styles.variantCaption}>{t('variants.todayTitle').toUpperCase()}</Text>
                {/* Sin desmarcar (hoy se cambia, no se deja en blanco) y con el
                    icono de volver en cada fila cambiada (QA P43). Igual que el
                    programa → sin cambio de hoy. */}
                <VariantPicker
                  def={def}
                  value={variant}
                  resetTo={programVariant}
                  allowDeselect={false}
                  onChange={(next) => setSessionVariant(
                    exConfig.exerciseId,
                    sameVariant(next, programVariant) ? undefined : next,
                  )}
                />
              </View>
              <Text style={styles.variantHint}>{t('variants.todayHint')}</Text>
            </View>
          </AnimatedHeight>
        </DragSheet>
      )}

      {/* La hoja de una fila (P24 §13.5): el porqué, la última vez y el 1RM. */}
      {rowSheet}

      {/* Nota del ejercicio — mismo modal que las notas de sesión, título = nombre del ejercicio */}
      {onClientNoteChange && (
        <NotesModal
          visible={noteInputOpen}
          title={name}
          value={clientNote ?? ''}
          onChange={onClientNoteChange}
          onClose={() => setNoteInputOpen(false)}
          placeholder={t('workout.clientNotePlaceholder')}
          hint={t('workout.notesSavedWith')}
        />
      )}
    </Animated.View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const makeStyles = (th) => StyleSheet.create({
  // §2 — ExerciseCard (bg surface, radius lg, overflow hidden). El marginBottom 14
  // del spec lo aporta el `gap` del ScrollView (WorkoutScreen).
  card: {
    backgroundColor: th.colors.surface,
    // 16 y no `radius.lg` (18): decisión del usuario, 21-dic.
    borderRadius:    R_CARD,
    overflow:        'hidden',
    // Borde transparente OBLIGATORIO (no decorativo): en Android, un View con
    // overflow:'hidden' + borderRadius NO recompone/pinta sus hijos de forma fiable
    // salvo que tenga un borde que fuerce la capa de recorte — sin él la card queda
    // "gris" (fondo visible, contenido montado pero sin pintar).
    borderWidth: 1,
    borderColor: 'transparent',
  },
  // Superserie: el par se lee como un bloque partido en dos — esquinas
  // interiores a radio 4, exteriores a 16 (la separación de 2px la pone
  // SupersetBlock).
  cardGroupFirst: { borderBottomLeftRadius: R_INNER, borderBottomRightRadius: R_INNER },
  cardGroupMid:   { borderRadius: R_INNER },
  cardGroupLast:  { borderTopLeftRadius: R_INNER, borderTopRightRadius: R_INNER },

  // §3 Header — sin banda (P24 §13.2): fila centrada, padding 14 12 0 16, gap 6.
  header: {
    flexDirection:   'row',
    // El número va con la PRIMERA línea del nombre (mismo lineHeight, 24).
    alignItems:      'flex-start',
    gap:             spacing.sm,
    paddingTop:      14,
    paddingRight:    12,
    paddingBottom:   0,
    paddingLeft:     16,
  },
  // Hueco del número — el ✓ del estado colapsado hace crossfade encima, sin
  // desplazar el nombre.
  numSlot: {},
  num: {
    ...textStyles.heading,
    lineHeight:  24,
    color:       th.colors.accent,
    fontVariant: ['tabular-nums'],
  },
  // Lo preparado por el entrenador: el número, en azul (§13.2).
  numCoach: { color: th.colors.blue },
  numOverlay: {
    position:  'absolute',
    left: 0, right: 0, top: 0,
    textAlign: 'center',
  },
  // NameBlock (§3) — `flex: 1` reparte el ancho sobrante de la fila. OJO: no
  // anidar aquí otro View con `flex: 1`; en un contenedor en columna eso implica
  // `flexBasis: 0` en vertical y colapsa la altura del bloque, dejando el target
  // ("3 × 12") fuera de la banda del header.
  headerNameTap: { flex: 1, minWidth: 0 },
  nameRow: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm,
    flexWrap:      'wrap',
  },
  // ExtraBold y no Black: a 17 px la negra pesaba más que el número de serie,
  // que es el dato que hay que cazar de un vistazo entre repetición y
  // repetición. El número se queda en Black — el contraste es el que ordena.
  name: {
    ...textStyles.heading,
    lineHeight: 24,
    color:      th.colors.text,
    flexShrink: 1,
  },
  nameVariant: { color: th.colors.mutedLight },
  nameVariantChanged: { color: th.colors.accent },
  variantSheet:   { gap: spacing.lg, paddingBottom: spacing.sm },
  variantCaption: { ...textStyles.caps, color: th.colors.accent },
  variantHint:    { ...textStyles.body, color: th.colors.mutedLight },
  keyInline: {
    color:      th.colors.accent,
    fontFamily: 'Inter_700Bold',
  },
  // Editable: subrayado punteado, que es lo que dice "esto se toca" sin meter
  // un botón en una tarjeta que no tiene ninguno.
  targetEditable: {
    color:                    th.colors.accent,
    textDecorationLine:       'underline',
    textDecorationStyle:      'dotted',
    textDecorationColor:      th.tint.accent50,
  },
  // Principal · tempo: encima de la cabecera, con el número (padding izquierdo 16).
  keyLine: {
    ...textStyles.labelStrong,
    color:       th.colors.mutedLight,
    paddingTop:  12,
    paddingLeft: 16,
    paddingRight: 12,
  },
  headerAfterKey: { paddingTop: 2 },
  tempoInline: { color: th.colors.muted },
  // NoteButton — 32×32, radius 9, sin fondo, marginTop −5 (alinea ópticamente
  // con la 1ª línea del nombre).
  noteBtn: {
    width:          32,
    height:         32,
    borderRadius:   R_SMALL,
    alignItems:     'center',
    justifyContent: 'center',
    flexShrink:     0,
    // Cabecera alineada arriba: el botón (32) centrado con la 1.ª línea (24).
    marginTop:      -4,
  },
  noteDot: {
    position:        'absolute',
    top: 3, right: 3,
    width: 6, height: 6,
    borderRadius:    3,
    backgroundColor: th.colors.accent,
  },

  // §4 Body — padding 12 16 14.
  body: {
    paddingTop:    10,
    paddingBottom: 14,
    paddingHorizontal: 12,
  },
  // Un bloque por fila: del segundo en adelante, una raya con 12 de aire a cada lado.
  rowDivider: {
    marginTop:      12,
    paddingTop:     12,
    borderTopWidth: 1,
    borderTopColor: th.colors.border,
  },

  // §4.2 SectionLabel — 10/700 uppercase, tracking 0.14em, muted2, mb 8.
  sectionLabel: { ...textStyles.caps, color: th.colors.muted, marginBottom: 8 },
  sectionLabelRow: {
    flexDirection:  'row',
    justifyContent: 'space-between',
    alignItems:     'baseline',
  },
  // Meta de descanso — no está en el spec, se conserva de la implementación
  // previa alineada a la derecha del SectionLabel.
  sectionLabelMeta: { ...textStyles.label, color: th.colors.muted, marginBottom: 8 },

  // §4.3 WarmupSection expandida — grid 26 | 1fr | 42, gap 6/10, mb 14.
  warmupSection: {
    marginBottom: 14,
  },
  warmupBanner: {
    ...textStyles.label,
    color:        th.colors.mutedLight,
    marginBottom: 6,
  },
  warmupRows: {
    gap: 6,
  },
  warmupRow: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           10,
  },
  // U10-04: etiqueta + detalle en una caja del alto del ✓, sin fondo; detrás, el relleno.
  warmupBar: {
    flex:          1,
    height:        GRID.CELL_H,
    flexDirection: 'row',
    alignItems:    'center',
    gap:           10,
    paddingLeft:   8,
  },
  warmupFill: {
    position:     'absolute',
    left:         0,
    top:          0,
    bottom:       0,
    borderRadius: th.radius.sm,
  },
  warmupRowLabel: {
    ...textStyles.labelStrong,
    width:       GRID.LABEL_W,
    color:       th.colors.muted,
    fontVariant: ['tabular-nums'],
  },
  warmupRowLabelNext: { color: th.colors.accent },
  warmupDetail: {
    ...textStyles.body,
    flex:        1,
    fontVariant: ['tabular-nums'],
  },
  warmupWeight: { fontFamily: 'Inter_800ExtraBold', color: th.colors.text },
  warmupTimes:  { fontFamily: 'Inter_500Medium',    color: th.colors.mutedLight },
  warmupReps:   { fontFamily: 'Inter_700Bold',      color: th.colors.mutedLight },
  // Fila completada: todo el texto se apaga a muted2.
  warmupTextOff: { color: th.colors.muted },
  // Igual que el ✓ de las series (SetRow `doneBtn`).
  warmupCheck: {
    width:           GRID.BTN_W,
    height:          GRID.CELL_H,
    borderRadius:    GRID.RADIUS,
    backgroundColor: th.colors.btnFill,
    alignItems:      'center',
    justifyContent:  'center',
  },
  warmupCheckDone: {
    backgroundColor: th.colors.accent,
  },
  warmupCheckMark: { ...textStyles.itemTitle, color: th.colors.mutedLight },
  warmupCheckMarkNext: { color: th.tint.accent50 },
  warmupCheckMarkDone: { fontFamily: 'Inter_900Black', color: th.colors.onAccent },

  // §4.4 WarmupSection colapsada — row, gap 8, padding 2 0 14.
  warmupCollapsed: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           8,
    paddingTop:    2,
    paddingBottom: 14,
  },
  warmupCollapsedText: {
    ...textStyles.labelStrong,
    flexShrink:  1,
    color:       th.colors.muted,
    fontVariant: ['tabular-nums'],
  },
  warmupCollapsedChevron: {
    ...textStyles.body,
    marginLeft: 'auto',
    color:      th.colors.mutedLight,
  },

  // §4.5 SetsGrid — headers de columna (mismo estilo que SectionLabel, centrado).
  colHeader: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           10,
    marginBottom:  -2,
  },
  colLabel: {
    ...textStyles.caps,
    flex:      1,
    color:     th.colors.muted,
    textAlign: 'center',
  },
  setList: {
    gap:       8,
    marginTop: 10,
  },

  // §4.6 AddSetLink — texto centrado, sin caja. padding 6 0 2, "+" con 6px de
  // separación (gap, no un espacio en el texto).
  addLink: {
    flexDirection:  'row',
    justifyContent: 'center',
    alignItems:     'center',
    gap:            6,
    paddingTop:     6,
    paddingBottom:  2,
  },
  addLinkText: { ...textStyles.button, color: th.colors.mutedLight },
  addSetLink:  { marginTop: 12 },
  addSetPlus:  { color: th.colors.accent },

  // Notas (P24 §13.2): columna de 8 antes de la primera fila. Las fijas, sin fondo.
  notes:     { gap: spacing.sm2, marginBottom: 10 },
  noteFixed: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm2, paddingHorizontal: spacing.xs2 },
  noteIcon:  { marginTop: 1 },
  noteText:  { ...textStyles.body, lineHeight: 20, flex: 1, color: th.colors.text },
  noteName:  { ...textStyles.bodyStrong, color: th.colors.accent },
  // La del entrenador para hoy: caja azul al 12 %.
  noteToday: {
    backgroundColor:   withOpacity(th.colors.blue, 0.12),
    borderRadius:      th.radius.md,
    paddingVertical:   9,
    paddingHorizontal: 12,
  },
  noteTodayHead: { ...textStyles.labelStrong, lineHeight: 16, color: th.colors.blue },
  noteTodayText: { ...textStyles.body, lineHeight: 20, color: th.colors.text, marginTop: 1 },

  // Hidden measurement view (absolutely positioned, opacity 0)
  collapsedMeasurer: {
    position: 'absolute',
    opacity:  0,
    left:     0,
    right:    0,
    top:      0,
  },

  // Resumen de series colapsado — el hueco alrededor de las pastillas de `DonePills`.
  collapsedPillsRow: {
    flexDirection:     'row',
    flexWrap:          'wrap',
    gap:               spacing.sm,
    paddingHorizontal: 16,
    paddingTop:        12,
    paddingBottom:     14,
  },
});
