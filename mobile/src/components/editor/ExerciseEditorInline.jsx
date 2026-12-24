/**
 * ExerciseEditorInline — editor de un ejercicio, rediseño FormaFit (Figma
 * `123:1511` "Exercice Editor" + componentes `Exercice editor elements`
 * `160:1197` y `Option blocks` `176:1902`/`176:1952`).
 *
 * Estructura del mock, de arriba abajo: tarjeta de identidad (P16-03; antes RESUMEN) →
 * VOLUMEN (segmented REPS/TIME + grid 2×2 de cajas ±) → CALENTAMIENTO →
 * PROGRESIÓN → OPCIONES (lista agrupada) + Vinculación (tarjeta aparte).
 *
 * Tres piezas de la app no existen en el mock y se resolvieron con el patrón
 * "fila + hoja" que Figma sí usa para Progresión y Tempo (decisión del usuario):
 *   · Calentamiento — sección propia con una fila que abre su DragSheet.
 *   · Progresión — una sola fila (título + la frase de la regla) que abre la
 *     hoja con sus pasos: qué sube, cómo, cuándo sube, cuánto y cuándo baja
 *     (P12-progresion-clara.md §5; la lógica de qué se ofrece vive en
 *     `utils/progressionForm.js`).
 *   · Tempo — la fila muestra el valor y abre una hoja con el input.
 * Los botones Sustituir / Eliminar del final tampoco están en Figma: son
 * funcionalidad pedida aparte, con el lenguaje de los botones que descubre el
 * swipe en el editor de sesión (surface2 / tint-red-30).
 *
 * Toda la lógica (autosave con debounce, vinculación, progresión, calentamiento)
 * se conserva tal cual; esto es un restyle + reorganización de la UI.
 */
import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { View, ScrollView, Pressable, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useStore } from '../../../store/useStore';
import { progressionRule, progressionChip, referenceRm, DEFAULT_TARGET } from '../../utils/progression';
import { resolveRx, rowOfSet } from '../../utils/rx';
import {
  initProgForm, patchProgForm, buildProgression, needsRpe, libraryStep,
} from '../../utils/progressionForm';
import { workingRm, weightForReps } from '../../utils/oneRm';
import {
  STEP_VALUES, isRange, totalSets, withRange, switchMode, cleanRows, nextKgs, lastByRow, stepOutcome, pctForReps, loOf, hiOf,
  isDerived, asNormal, pickCell, splitRows, packRows, fromText, repsAtPct, rowOutcome,
} from '../../utils/editorRows';
import { exerciseLinkGroups, exerciseInstanceCount, programTemplateIds, recentExerciseRefs, templateChainIds } from '../../utils/exerciseLinks';
import { headOf, isPrepared } from '../../utils/sessionOverride';
import { roundToStep } from '../../utils/weightGrid';
import { summaryRows, doneText, effortWhy, stepText } from '../../utils/prepare';
import { warmupSteps } from '../../utils/warmup';
import { applyStructure, copyProgram, restText, structureKey, structureOf } from '../../utils/structures';
import { changeWithUndo } from '../../hooks/useEditorDraft';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, lh, LINE } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import SegmentedControl from '../ui/SegmentedControl';
import { ArrowIcon, StructureIcon, VariantIcon, LockIcon, CloseIcon, LinkIcon } from '../ui/EditorIcons';
import EditorIdentityCard from './EditorIdentityCard';
import { deepEqual } from '../../utils/editorDraft';
import VariantPicker from '../ui/VariantPicker';
import AnimatedHeight from '../ui/AnimatedHeight';
import { variantLabel, cleanVariant, variantDims } from '../../utils/variants';
import { decompose, compose, canBeUnilateral } from '../../utils/exerciseIdentity';
import StepField from '../ui/StepField';
import { OptionRow, ToggleRow, NavRow, NoteRow, QuickChip, CHEVRON_GREY } from '../ui/EditorRows';
import { GRID } from '../workout/grid';
import DragSheet from '../DragSheet';
import SheetRow from '../ui/SheetRow';
import { Section } from '../ui/MenuList';
import ProgressionSheet, { OneRmSheet } from './ProgressionSheet';
import StructureSheet, { CopyTo } from './StructureSheet';
import SeriesTable, { SeriesHead, ROW_H } from './SeriesTable';
import SeriesDock, { Dock, DockHint, QuickRow, Stepper } from './SeriesDock';
import { useDockScroll } from '../../hooks/useDockScroll';
import NextPreview from './NextPreview';
import { Chevron } from './Chevron';

// ─── WarmupStepRow ────────────────────────────────────────────────────────────

function WarmupStepRow({ index, step, onChange, onRemove }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [pctDraft, setPctDraft] = useState(String(step.pct));
  const [repsDraft, setRepsDraft] = useState(String(step.reps));
  useEffect(() => { setPctDraft(String(step.pct)); }, [step.pct]);
  useEffect(() => { setRepsDraft(String(step.reps)); }, [step.reps]);

  function commitPct() {
    const n = parseInt(pctDraft, 10);
    const c = isNaN(n) ? step.pct : Math.min(100, Math.max(1, n));
    setPctDraft(String(c));
    onChange({ ...step, pct: c });
  }
  function commitReps() {
    const n = parseInt(repsDraft, 10);
    const c = isNaN(n) ? step.reps : Math.min(50, Math.max(1, n));
    setRepsDraft(String(c));
    onChange({ ...step, reps: c });
  }

  return (
    <View style={styles.warmupStepRow}>
      <Text style={styles.warmupStepIdx}>{`C${index + 1}`}</Text>
      <View style={styles.warmupField}>
        <TextInput
          style={styles.warmupFieldInput}
          keyboardType="numeric"
          value={pctDraft}
          onChangeText={(v) => setPctDraft(v.replace(/[^0-9]/g, ''))}
          onBlur={commitPct}
          selectTextOnFocus
        />
        <Text style={styles.warmupFieldUnit}>%</Text>
      </View>
      <Text style={styles.warmupStepUnit}>×</Text>
      <View style={styles.warmupField}>
        <TextInput
          style={styles.warmupFieldInput}
          keyboardType="numeric"
          value={repsDraft}
          onChangeText={(v) => setRepsDraft(v.replace(/[^0-9]/g, ''))}
          onBlur={commitReps}
          selectTextOnFocus
        />
      </View>
      <TouchableOpacity style={styles.warmupStepRemove} onPress={onRemove} hitSlop={8}>
        <CloseIcon size={16} color={th.colors.redText} />
      </TouchableOpacity>
    </View>
  );
}

/**
 * El cuerpo de la hoja Variante. Va aparte para montarse solo al abrirla:
 * `identityCheck` junta la librería entera y se llamaba dos veces por toque (P25-04).
 */
function VariantSheetBody({ templateId, exerciseId, def, lib, ident, dims, showUni, variant, onVariant, onIdentity }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const identityCheck = useStore((s) => s.identityCheck);
  const rootDef = lib[ident.root];
  const apartOn = !!ident.variant;
  const chosen  = cleanVariant(variant, def);
  const baseOf  = (uni) => {
    const c = compose({ root: ident.root, uni, variant: null }, lib);
    return (c.def ?? lib[c.id])?.name ?? c.id;
  };
  // Encender unilateral con aparte puesto: la variante fija pierde la anchura.
  const uniVariant = ident.variant && !ident.uni
    ? (ident.variant.grip ? { grip: ident.variant.grip } : null)
    : ident.variant;
  const uniTarget   = { root: ident.root, uni: !ident.uni, variant: uniVariant };
  const apartTarget = { root: ident.root, uni: ident.uni, variant: apartOn ? null : chosen };
  const uniCheck    = showUni ? identityCheck(templateId, exerciseId, uniTarget) : null;
  const apartCheck  = apartOn || chosen ? identityCheck(templateId, exerciseId, apartTarget) : null;
  const showApart   = dims.length > 0 || apartOn;
  const blockedHint = (check) => t(check.linked ? 'variants.blockedLinked' : 'variants.blocked', { name: check.name });

  return (
    <AnimatedHeight>
      <View style={styles.sheetBody}>
        {/* Arriba lo que solo informa; con «Ejercicio aparte» es fija. */}
        {apartOn ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={styles.groupCaption}>{t('variants.fixedTitle').toUpperCase()}</Text>
            <View style={styles.optGroup}>
              <OptionRow
                label={variantLabel(ident.variant, t)}
                hint={t('variants.fixedHint')}
                right={<LockIcon size={14} color={th.colors.mutedLight} />}
              />
            </View>
          </View>
        ) : dims.length > 0 ? (
          <View>
            {/* Pasos con SegmentedControl, como la hoja de Progresión (QA P44). */}
            <VariantPicker def={def} value={variant} onChange={onVariant} />
            <Text style={[styles.hint, styles.variantHint]}>
              {ident.uni && rootDef?.variants?.width && !def?.variants?.width
                ? `${t('variants.howHint')} ${t('variants.widthNA')}`
                : t('variants.howHint')}
            </Text>
          </View>
        ) : null}

        {/* Abajo lo que cambia el ejercicio: otro historial, otra progresión. */}
        {showUni || ident.natural || showApart ? (
          <View style={{ gap: spacing.sm }}>
            <Text style={styles.groupCaption}>{t('variants.identityTitle').toUpperCase()}</Text>
            <View style={styles.optGroup}>
              {ident.natural ? (
                <OptionRow label={t('variants.oneHand')} hint={t('variants.alreadyUnilateral')} />
              ) : showUni ? (
                <ToggleRow
                  label={t('variants.unilateral')}
                  hint={uniCheck?.blocked ? blockedHint(uniCheck) : t('variants.unilateralHint')}
                  value={ident.uni}
                  alwaysHint
                  warn={!!uniCheck?.blocked}
                  disabled={!!uniCheck?.blocked}
                  onChange={() => onIdentity(uniTarget)}
                />
              ) : null}
              {showApart ? (
                <ToggleRow
                  label={t('variants.apart')}
                  hint={
                    apartCheck?.blocked ? blockedHint(apartCheck)
                      : apartOn ? t('variants.apartHintOn', { base: baseOf(ident.uni) })
                        : chosen ? t('variants.apartHintOff', { name: apartCheck.name, base: baseOf(ident.uni) })
                          : t('variants.apartNeedsVariant')
                  }
                  value={apartOn}
                  alwaysHint
                  warn={!!apartCheck?.blocked}
                  disabled={!!apartCheck?.blocked || (!apartOn && !chosen)}
                  onChange={() => onIdentity(
                    apartTarget,
                    apartOn ? null : t('variants.toastApart', { name: apartCheck.name }),
                  )}
                />
              ) : null}
            </View>
          </View>
        ) : null}
      </View>
    </AnimatedHeight>
  );
}

/** Los dos botones de arriba: lo que hay puesto y, debajo, en qué consiste. */
function Tile({ title, sub, narrow, onPress }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable style={[styles.tile, narrow && styles.tileNarrow]} onPress={onPress} accessibilityRole="button">
      <View style={narrow ? null : styles.flex}>
        <Text style={styles.tileTitle} numberOfLines={1}>{title}</Text>
        <Text style={styles.tileSub} numberOfLines={1}>{sub}</Text>
      </View>
      <ArrowIcon size={10} color={th.colors.accent} />
    </Pressable>
  );
}

// ─── ExerciseEditorInline ─────────────────────────────────────────────────────

// Editor state derived from an exConfig — used at mount and to re-sync after
// joining a link group (which may adopt the group's config).
const EMPTY_LOG = [];
const REST_QUICK = [60, 90, 120, 150, 180];

function computeInitial(exConfig, def) {
  // `def.inputType`: un ejercicio propio de Tiempo lo trae del alta (P65).
  const rx = resolveRx(exConfig, def);
  // Una fila por serie (P26-01): se juntan al guardar y para el motor.
  const rows0 = splitRows(rx.rows).map(({ sets, target, pct, rpe, type, from, rest }) => ({
    sets, target, ...(pct > 0 ? { pct } : {}), ...(rpe > 0 ? { rpe } : {}),
    ...(type ? { type } : {}), ...(from != null ? { from } : {}), ...(rest != null ? { rest } : {}),
  }));
  const ctx = { def, sets: totalSets(rows0), metric: rx.measure, range: isRange(rows0) };
  // La hoja ya no tiene Esfuerzo: ahora es el modo RPE (`how` siempre 'rules').
  const prog = { ...initProgForm(exConfig, def, ctx), how: 'rules' };
  // Reps y Tiempo como progresión piden un solo valor de inicio (§5.1).
  const startOne = (prog.up === 'reps' && rx.measure === 'reps') || (prog.up === 'time' && rx.measure === 'time');
  const w = exConfig.warmup ?? null;

  return {
    rows:           startOne ? withRange(rows0, false) : rows0,
    measure:        rx.measure,
    mode:           rx.mode,
    // Lo que pide la progresión se enciende solo (§5.4).
    rpe:            rx.rpe === 'off' && needsRpe(prog, ctx) ? 'log' : rx.rpe,
    oneRm:          rx.oneRm ?? { kind: 'est' },
    betweenSets:    rx.betweenSets,
    restSec:        exConfig.restSec      ?? 90,
    isKey:          exConfig.isKey        ?? false,
    variant:        exConfig.variant      ?? null,
    tempo:          exConfig.tempo        ?? '',
    trainerNote:    exConfig.trainerNote  ?? '',
    prog,
    supersetWithNext: exConfig.supersetWithNext ?? false,
    warmupMode:        w ? w.mode : 'none',
    warmupSets:        w?.mode === 'auto' ? w.sets : 2,
    warmupCustomSteps: w?.mode === 'custom' ? w.steps : [{ pct: 50, reps: 8 }],
    warmupRestSec:     w?.restSec ?? 60,
  };
}

// Lo que el editor guarda: la forma de P24 §4.1 (filas, modo, RPE, 1RM…). `hold`
// de la etapa (`deload`) no se toca: no sale en los updates y se conserva.
function buildUpdates(s, def) {
  const pctx = { def, sets: totalSets(s.rows), metric: s.measure, range: isRange(s.rows) };
  const { progression, weightStep } = buildProgression(s.prog, pctx);
  // En modo RPE el RPE siempre va en las filas.
  const rpe = s.mode === 'rpe' ? 'target' : s.rpe === 'target' ? 'log' : s.rpe;
  const warmup = s.warmupMode === 'auto'
    ? { mode: 'auto', sets: s.warmupSets, restSec: s.warmupRestSec }
    : s.warmupMode === 'custom'
      ? { mode: 'custom', steps: s.warmupCustomSteps, restSec: s.warmupRestSec }
      : null;

  return {
    // El editor siempre apunta peso: `weighted` se vacía.
    weighted: undefined,
    measure: s.measure,
    mode: s.mode,
    rows: packRows(cleanRows(s.rows, { mode: s.mode, measure: s.measure })),
    rpe,
    progression,
    // Uno por ejercicio, en los tres modos (P25-02); estimado = sin guardar.
    oneRm: s.oneRm?.kind === 'fixed' ? s.oneRm : undefined,
    betweenSets: s.betweenSets && rpe === 'target' ? true : undefined,
    // Solo si difiere del escalón de la librería (§5.5); null lo deja a ella.
    weightStep,
    restSec:      s.restSec,
    isKey:        s.isKey,
    // Solo informa (P09-exercise-variants.md §2.3); vacía se guarda null. Un
    // ejercicio aparte conserva su variante fija: es lo que permite deshacerlo.
    variant:      def?.derived?.variant ?? cleanVariant(s.variant, def) ?? null,
    tempo:        s.tempo.trim() || null,
    trainerNote:  s.trainerNote.trim() || null,
    supersetWithNext: s.supersetWithNext || null,
    warmup,
  };
}

// Las reps (o segundos) de una fila nueva al cambiar de medida, de la librería.
function defTarget(measure, range, def) {
  const time = measure === 'time';
  const lo = (time ? def?.minTime : def?.minReps) ?? DEFAULT_TARGET[time ? 'minTime' : 'minReps'];
  const hi = (time ? def?.maxTime : def?.maxReps) ?? DEFAULT_TARGET[time ? 'maxTime' : 'maxReps'];
  return range && hi > lo ? [lo, hi] : lo;
}

// `eyebrow`, `corner` y `onCardLayout` son de la tarjeta de identidad (P16-03):
// la ceja que arma la pantalla, el hueco de la esquina para el botón de lista
// de P16-04 y la medida que pliega la cabecera.
export default function ExerciseEditorInline({
  templateId, exConfig, def, nextName, onSubstitute, onDelete, onIdentityChange,
  eyebrow, corner, onCardLayout, onScroll, onNext,
}) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const navigation             = useNavigation();
  const { t, i18n }            = useTranslation();
  const { label: weightLabel, toDisplay, stepShown, stepFrom } = useWeightUnit();
  const updateExerciseParams   = useStore((s) => s.updateExerciseParams);
  const setExerciseLinkGroup   = useStore((s) => s.setExerciseLinkGroup);
  const sessionTemplatesAll    = useStore((s) => s.sessionTemplates);
  const exerciseLibrary        = useStore((s) => s.exerciseLibrary);
  const customExercises        = useStore((s) => s.customExercises);
  const changeExerciseIdentity = useStore((s) => s.changeExerciseIdentity);
  const showToast              = useStore((s) => s.showToast);
  // De quién es el programa: con un cliente, «Próxima sesión de {nombre}» (P24 §11.1.5).
  // Solo su programa y su historial (P25-04): los de los demás no repintan el editor.
  const ownerProgram = useStore((s) => s.programs[s.sessionTemplates[templateId]?.programId]);
  const ownerId    = ownerProgram?.owner ?? 'me';
  const isClient   = ownerId !== 'me';
  const clientName = useStore((s) => s.clients[ownerId]?.name);
  const ovRaw      = useStore((s) => s.clients[ownerId]?.nextOverrides?.[templateId]);
  const fullLog    = useStore((s) => (isClient ? s.clientLogs[ownerId] : s.workoutLog) ?? EMPTY_LOG);
  const lib = useMemo(() => ({ ...exerciseLibrary, ...customExercises }), [exerciseLibrary, customExercises]);

  // Perezoso: `useRef(computeInitial(…))` lo recalculaba en cada repintado (P25-04).
  const [i] = useState(() => computeInitial(exConfig, def));

  const [rows,           setRows]           = useState(i.rows);
  const [measure,        setMeasure]        = useState(i.measure);
  const [mode,           setMode]           = useState(i.mode);
  const [rpe,            setRpe]            = useState(i.rpe);
  const [oneRm,          setOneRm]          = useState(i.oneRm);
  const [betweenSets,    setBetweenSets]    = useState(i.betweenSets);
  // Lo que se cambia en la hoja de abajo: una celda (`pickCell`), `{ c: 'warm' }` o `{ c: 'rest' }`.
  const [selRaw,         setSel]            = useState(null);
  const [restSec,        setRestSec]        = useState(i.restSec);
  const [isKey,          setIsKey]          = useState(i.isKey);
  const [variant,        setVariant]        = useState(i.variant);
  const [tempo,          setTempo]          = useState(i.tempo);
  const [trainerNote,    setTrainerNote]    = useState(i.trainerNote);
  const [prog,           setProg]           = useState(i.prog);
  const [supersetWithNext, setSupersetWithNext] = useState(i.supersetWithNext);
  const [warmupMode,        setWarmupMode]        = useState(i.warmupMode);
  const [warmupSets,        setWarmupSets]        = useState(i.warmupSets);
  const [warmupCustomSteps, setWarmupCustomSteps] = useState(i.warmupCustomSteps);
  const [warmupRestSec,     setWarmupRestSec]     = useState(i.warmupRestSec);
  const [repsOpen,        setRepsOpen]        = useState(false);
  const [sheetOpen,       setSheetOpen]       = useState(false);
  const [oneRmOpen,       setOneRmOpen]       = useState(false);
  const [structOpen,      setStructOpen]      = useState(false);
  const [tempoSheetOpen,  setTempoSheetOpen]  = useState(false);
  const [linkOpen,        setLinkOpen]        = useState(false);
  const [moreOpen,        setMoreOpen]        = useState(false);  // Más ajustes, plegado al entrar
  // «Cambiado a % 1RM · Deshacer», dentro de la hoja: un aviso de la app quedaría detrás.
  const [undoMode,        setUndoMode]        = useState(null);
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);
  const dock = useDockScroll();
  const [now] = useState(() => Date.now());   // «hoy» de las cuentas del 1RM
  // Las filas de cada medida, para recuperarlas al volver (Reps ↔ Tiempo).
  const memoRows = useRef({});

  const stateRef  = useRef(null);
  const dirtyRef  = useRef(false);
  const timerRef  = useRef(null);
  const updateRef = useRef(updateExerciseParams);
  useEffect(() => { updateRef.current = updateExerciseParams; }, [updateExerciseParams]);

  const cur = {
    rows, measure, mode, rpe, oneRm, betweenSets, restSec, isKey, variant, tempo, trainerNote,
    prog,
    supersetWithNext,
    warmupMode, warmupSets, warmupCustomSteps, warmupRestSec,
  };
  stateRef.current = cur;
  // La configuración que saldría de aquí, una vez por cambio (P25-04): de ella
  // salen las filas resueltas, el chip, la regla y lo preparado.
  const exNow = useMemo(() => ({ ...exConfig, ...buildUpdates(cur, def) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [exConfig, def, rows, measure, mode, rpe, oneRm, betweenSets, restSec, isKey, variant, tempo, trainerNote,
      prog, supersetWithNext, warmupMode, warmupSets, warmupCustomSteps, warmupRestSec]);

  // Lo que se escribe en el store a partir del estado del editor: la
  // configuración entera y normalizada.
  const buildUpd = useCallback((s) => buildUpdates(s, def), [def]);

  const commitValues = useCallback((s) => {
    const updates = buildUpd(s);
    // De vuelta a como estaba al entrar en el editor (P16-01): se escribe lo
    // original tal cual, no su versión normalizada (`tempo: null`…
    // que antes no estaban), para que el borrador no cuente como cambiado.
    const orig = useStore.getState().ui._editorDraft?.snapshot.templates[templateId]
      ?.exercises?.find((e) => e.exerciseId === exConfig.exerciseId);
    if (orig && deepEqual(updates, buildUpd(computeInitial(orig, def)))) {
      for (const k of Object.keys(updates)) updates[k] = orig[k];
    }
    updateRef.current(templateId, exConfig.exerciseId, updates);
  }, [templateId, exConfig.exerciseId, def, buildUpd]);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    dirtyRef.current = true;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { commitValues(stateRef.current); }, 400);
    return () => clearTimeout(timerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, measure, mode, rpe, oneRm, betweenSets, restSec, isKey, variant, tempo, trainerNote,
      prog,
      supersetWithNext, warmupMode, warmupSets, warmupCustomSteps, warmupRestSec]);

  useEffect(() => {
    return () => {
      if (dirtyRef.current) { clearTimeout(timerRef.current); commitValues(stateRef.current); }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Cross-session linking ───────────────────────────────────────────────────
  const getTpl       = useCallback((tid) => sessionTemplatesAll[tid], [sessionTemplatesAll]);
  const linkGroups   = useMemo(() => exerciseLinkGroups(ownerProgram, exConfig.exerciseId, getTpl), [ownerProgram, exConfig.exerciseId, getTpl]);
  const showLinking  = useMemo(() => exerciseInstanceCount(ownerProgram, exConfig.exerciseId, getTpl) > 1, [ownerProgram, exConfig.exerciseId, getTpl]);
  const currentGroup = exConfig.linkGroup ?? null;

  function applyValues(v) {
    setRows(v.rows);           setMeasure(v.measure);     setMode(v.mode);
    setRpe(v.rpe);             setOneRm(v.oneRm);         setBetweenSets(v.betweenSets);
    setRestSec(v.restSec);     setTempo(v.tempo);
    setVariant(v.variant);
    setIsKey(v.isKey);
    setTrainerNote(v.trainerNote);
    setProg(v.prog);
    setSupersetWithNext(v.supersetWithNext);
    setWarmupMode(v.warmupMode);   setWarmupSets(v.warmupSets);
    setWarmupCustomSteps(v.warmupCustomSteps); setWarmupRestSec(v.warmupRestSec);
  }

  function handleLinkSelect(gid) {
    if (gid !== '__new__' && (gid ?? null) === currentGroup) return;
    // Flush pending edits first so the debounced commit can't clobber the
    // config adopted from the group.
    flush();
    setExerciseLinkGroup(templateId, exConfig.exerciseId, gid);
    // Joining a group may adopt its config — re-sync the editor's local state.
    reload();
  }

  // Un cambio con su Deshacer de 5 s: devuelve las series y cómo se programan. Escribe
  // también en el store, por si el editor ya se ha cerrado (ahí los `set` no hacen nada).
  function undoable(msg, change) {
    const { rows: r, measure: me, mode: mo, rpe: rp, prog: pr } = stateRef.current;
    change();
    showToast(msg, 5000, 'neutral', { label: t('editor.toastUndo'), onPress: () => {
      setSel(null);
      setRows(r); setMeasure(me); setMode(mo); setRpe(rp); setProg(pr);
      commitValues({ ...stateRef.current, rows: r, measure: me, mode: mo, rpe: rp, prog: pr });
    } });
  }

  // Escribir ya lo pendiente del autoguardado / volver a leer este ejercicio del store.
  function flush() {
    clearTimeout(timerRef.current);
    if (dirtyRef.current) { commitValues(stateRef.current); dirtyRef.current = false; }
  }
  function reload() {
    clearTimeout(timerRef.current);
    const fresh = useStore.getState().getEffectiveTemplate(templateId)
      ?.exercises?.find((e) => e.exerciseId === exConfig.exerciseId);
    if (fresh) applyValues(computeInitial(fresh, def));
  }

  // ── Estructuras y copiar a otros (P26-05) ───────────────────────────────────
  function putStructure(s, name) {
    flush();
    setSel(null);
    changeWithUndo({
      templateId, changes: [{ exerciseId: exConfig.exerciseId, updates: applyStructure(exNow, def, s) }],
      msg: t('structures.toastOne', { name }), label: t('editor.toastUndo'), onUndo: reload,
    });
    reload();
  }
  // `make(ex, def)`: lo que cambia en cada uno de los marcados.
  function copyTo(ids, make, toast) {
    flush();
    changeWithUndo({
      templateId, changes: others.filter((e) => ids.includes(e.exerciseId)).map((e) => ({ exerciseId: e.exerciseId, updates: make(e, lib[e.exerciseId]) })),
      msg: t(toast, { count: ids.length }), label: t('editor.toastUndo'),
    });
  }
  const others  = (sessionTemplatesAll[templateId]?.exercises ?? []).filter((e) => e.exerciseId !== exConfig.exerciseId);
  const asItems = (list) => list.map((e) => ({ id: e.exerciseId, name: lib[e.exerciseId]?.name ?? e.exerciseId }));
  // Las sesiones de donde salen las de «En este programa»: el programa entero o, suelta, ella sola.
  const progTpls = useMemo(() => (ownerProgram ? programTemplateIds(ownerProgram) : [templateId]).map((tid) => sessionTemplatesAll[tid]),
    [ownerProgram, templateId, sessionTemplatesAll]);

  function addWarmupStep() {
    setWarmupCustomSteps((prev) => (prev.length >= 6 ? prev : [...prev, { pct: 50, reps: 8 }]));
  }
  function updateWarmupStep(idx, next) {
    setWarmupCustomSteps((prev) => prev.map((st, i2) => (i2 === idx ? next : st)));
  }
  function removeWarmupStep(idx) {
    setWarmupCustomSteps((prev) => prev.filter((_, i2) => i2 !== idx));
  }
  const warmupRampHint = warmupSteps({ mode: 'auto', sets: warmupSets })
    .map((st) => t('exerciseEditor.warmup.rampStep', { pct: st.pct, reps: st.reps }))
    .join(' · ');

  const isTime = measure === 'time';
  const range  = isRange(rows);
  const rpeOn  = mode === 'rpe';
  const ctx    = { def, sets: totalSets(rows), metric: measure, range };
  const lockRpe = needsRpe(prog, ctx);
  const assist  = def?.progressionDirection === 'decrease';
  const libStep = libraryStep(def, mode === 'rpe');
  const stepEff = prog.step ?? libStep;
  const startOne = prog.up === 'reps' && !isTime;   // Reps de inicio: no hay rango

  // ── Cambios que dejan el resto coherente de una vez (§5.3, §11.1) ───────────
  // Filas, medida y regla se normalizan juntas: lo que deja de valer vuelve al
  // primero válido, RPE se enciende si la regla lo pide y Reps o Tiempo como
  // progresión piden un solo valor de inicio.
  // `nextRpe`: el RPE que queda (al cambiar de modo, el estado aún es el de antes).
  function commitRows(nextRows, nextMeasure, progPatch = {}, nextRpe = rpe) {
    const c  = { def, sets: totalSets(nextRows), metric: nextMeasure, range: isRange(nextRows) };
    const np = patchProgForm(prog, progPatch, c);
    const one = (np.up === 'reps' && nextMeasure === 'reps') || (np.up === 'time' && nextMeasure === 'time');
    setRows(one ? withRange(nextRows, false) : nextRows);
    setMeasure(nextMeasure);
    if (!deepEqual(np, prog)) setProg(np);
    setRpe(nextRpe === 'off' && needsRpe(np, c) ? 'log' : nextRpe);
  }
  function patchProg(patch) {
    const np = patchProgForm(prog, patch, ctx);
    setProg(np);
    if (rpe === 'off' && needsRpe(np, ctx)) setRpe('log');
    if ((np.up === 'reps' && !isTime) || (np.up === 'time' && isTime)) setRows(withRange(rows, false));
  }

  // ── La próxima sesión del cliente: su historial, lo recomendado y lo preparado ─
  // Solo los entrenos con este ejercicio, filtrados una vez: cada toque repinta el
  // editor y recorrer el historial entero varias veces por toque lo hacía lento.
  const log     = useMemo(() => fullLog.filter((e) => e.exercises?.some((x) => x.exerciseId === exConfig.exerciseId)), [fullLog, exConfig.exerciseId]);
  const refs    = useMemo(() => recentExerciseRefs({ workoutLog: log, program: ownerProgram, templateId, exConfig, getTemplate: getTpl }, 3),
    [log, ownerProgram, templateId, exConfig, getTpl]);
  const lastEx  = refs[0]?.exercise ?? null;
  const chip    = useMemo(() => progressionChip(exNow, def, refs.map((x) => x.exercise), t, { logs: log, at: now }),
    [exNow, def, refs, t, log, now]);
  const wrm     = useMemo(() => workingRm(log, exConfig.exerciseId, now), [log, exConfig.exerciseId, now]);
  const e1rm    = wrm.e1rm;
  // Las cuentas van sobre las series juntadas (`packed`, lo que lee el motor) y se
  // reparten por serie con `at`.
  const packed  = exNow.rows;
  const at      = rows.map((_, k) => rowOfSet(packed, k));
  const { lastKgs, recKgs } = nextKgs(packed, lastByRow(lastEx?.sets, chip?.from), chip?.rows);

  // La vista previa (P24-15, §18): lo que pedirá la sesión con la regla del borrador,
  // sin lo preparado. En % el 1RM es el que usó el motor; fijo = exacto.
  const weighted = useMemo(() => resolveRx(exConfig, def).weighted, [exConfig, def]);
  const rmRef    = useMemo(() => referenceRm(resolveRx(exNow, def), log, { exerciseId: exConfig.exerciseId, at: now }), [exNow, def, log, exConfig.exerciseId, now]);
  const stepKg   = useMemo(() => resolveRx(exNow, def).weightStep, [exNow, def]);
  const fixedRm  = rmRef.fixed;
  const atLeast  = !wrm.exact && !fixedRm;
  const rmUsed   = rmRef.ref;
  const rmPrefix = fixedRm ? '' : atLeast ? '≥ ' : '≈ ';
  const numFmt   = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const fmtKg    = (kg) => `${numFmt(toDisplay(kg))} ${weightLabel}`;
  // «≈ 123 kg»: el estimado, sin decimales; el fijo, tal cual.
  const fmtRm    = (kg, prefix) => `${prefix}${numFmt(prefix ? Math.round(toDisplay(kg)) : toDisplay(kg))} ${weightLabel}`;
  const goPrepare = () => navigation.navigate('NextSession', { clientId: ownerId, templateId });
  const own      = isClient ? undefined : 'own';   // «tu 1RM» en vez de «su 1RM»
  const nx       = (key, o) => t(`exerciseEditor.next.${key}`, o);
  const kgs      = packed.map((_, i) => { const kg = recKgs[i] ?? lastKgs[i]; return kg > 0 ? kg : null; });
  const first    = !refs.length && !kgs.some(Boolean);   // primera vez y sin 1RM: no hay peso que calcular
  const firstTxt = weighted ? nx(`first${{ prog: 'Prog', pct: 'Pct', rpe: 'Rpe' }[mode]}`, { name: clientName, context: own }) : null;
  // De dónde sale el peso de una fila (P25 §10.3); lo que no es suyo lo dice el motor.
  const srcOf = (row, i) => {
    if (isDerived(row, mode)) {
      if (row.type === 'rp') return t('workout.row.rp', { sec: row.rest ?? 15 });
      return kgs[i - 1] ? t('workout.row.prev', { from: fromText(row), kg: fmtKg(kgs[i - 1]) }) : null;
    }
    if (!kgs[i]) return firstTxt;
    const rm = fmtRm(rmUsed ?? 0, rmPrefix);
    const reps = loOf(row.target);
    if (mode === 'pct') return rmUsed > 0 ? t('exerciseEditor.out.pct', { pct: numFmt(row.pct), rm, context: own }) : chip?.why;
    if (chip?.rows?.[i]?.start) return t('exerciseEditor.out.start', { reps, rpe: chip.startRpe, rm: fmtRm(chip.oneRm, fixedRm ? '' : '≈ '), context: own });
    if (mode === 'rpe' && rmUsed > 0 && !chip?.noRpe && !chip?.rows?.[i]?.moved) {
      return weightForReps(rmUsed, reps, row.rpe) ? t('exerciseEditor.out.rpe', { rpe: row.rpe, rm, context: own }) : t('exerciseEditor.out.noCalc');
    }
    const up = Math.round((kgs[i] - (lastKgs[i] ?? 0)) * 100) / 100;
    if (up > 0 && lastKgs[i] > 0 && chip?.reason === 'up') return t('exerciseEditor.out.up', { kg: fmtKg(lastKgs[i]), up: fmtKg(up), context: own });
    if (!up && chip?.reason !== 'deload' && chip?.reason !== 'changed') return t('exerciseEditor.out.same');
    return chip?.why;
  };
  // Lo que saldrá de cada fila: lo leen la tabla, su hoja y Próxima sesión.
  const lines = packed.map((row, i) => {
    const cr = chip?.rows?.[i];
    const effort = isTime || !weighted || chip?.assist ? null
      : rowOutcome({ mode, row, kg: kgs[i], ref: rmUsed, atLeast, startRpe: cr?.start ? chip.startRpe : null });
    // Solo un peso calculado para el RPE de la fila (los demás no lo prometen).
    const calc = {
      want: mode === 'rpe' && !isTime && weighted && !chip?.assist && !isDerived(row, mode) ? row.rpe : null,
      reps: loOf(row.target), kg: kgs[i], step: stepKg,
    };
    return {
      effort, src: srcOf(row, i),
      step: stepText(t, { ...calc, o: stepOutcome({ ...calc, ref: cr?.ref ?? rmUsed }), kgTxt: fmtKg, num: numFmt }),
      warn: effort?.bad ? t('exerciseEditor.rows.tooMany', { pct: numFmt(row.pct), max: repsAtPct(row.pct) }) : null,
    };
  });
  const badAt = lines.findIndex((l) => l.warn);   // el único aviso (P25 §10.4): en %, más reps de las que salen
  const lastTpl = refs[0]?.templateId;
  const lastTxt = refs.length ? [
    `${nx('last')}: ${new Date(refs[0].timestamp).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric' }).replace(',', '')}`,
    // De otra sesión (vinculado, o el motor cogió la de otra del programa): se dice cuál.
    lastTpl && !templateChainIds(templateId, getTpl).includes(lastTpl) ? (getTpl(lastTpl)?.label ?? getTpl(lastTpl)?.name) : null,
    doneText(lastEx.sets, { timed: lastEx.rx?.measure ? lastEx.rx.measure === 'time' : isTime, fmt: fmtKg, num: numFmt, rpe: (n) => nx('atRpe', { rpe: n }) }),
  ].filter(Boolean).join(' · ') : null;
  // Lo preparado que vale: no se descartó (P24-13) y lleva algo. Solo se enseña, no se toca.
  const prepEntry = headOf(ovRaw)?.exercises?.[exConfig.exerciseId];
  const preparedText = (() => {
    if (!isPrepared(prepEntry)) return null;
    const prepRx = resolveRx(exNow, def, { patch: prepEntry });
    if (prepRx.patchDropped) return null;
    if (!prepRx.prepared) return t('exerciseEditor.next.preparedSub', { name: lib[prepEntry.replaceWith]?.name ?? prepEntry.replaceWith });
    return summaryRows(prepRx.rows, resolveRx(exNow, def).rows, {
      kgs: prepRx.rows.map((x) => x.kg), timed: isTime, mode, fmt: fmtKg, num: numFmt,
    }).map((x) => x.text).join(' + ');
  })();

  // Próxima sesión (P26 §6.2): por qué ese peso, en dos palabras.
  const upKg = mode === 'prog' && !chip?.assist
    ? kgs.map((kg, i) => (lastKgs[i] > 0 && kg > lastKgs[i] ? kg - lastKgs[i] : 0)).find(Boolean) : 0;
  const whyNext = chip?.reason === 'deload' ? 'deload'
    : first && weighted ? 'first'
      : mode !== 'prog' && rmUsed > 0 ? 'rm'
        : chip?.reason === 'start' && kgs.some(Boolean) ? 'start'
          : upKg ? 'up'
            : chip?.type === 'up' ? (chip.assist ? 'assistDown' : isTime ? 'upTime' : 'upReps')
              : chip?.type === 'down' ? (chip.assist ? 'assistUp' : 'down')
                : weighted ? 'same' : 'sameGoal';
  const nextCard = badAt >= 0 ? (() => {
    const { pct, target } = packed[badAt];
    const to = pctForReps({ reps: loOf(target), from: pct });
    return {
      tone: 'warn', title: `⚠ ${lines[badAt].warn}`, sub: nx('badSub', { n: at.indexOf(badAt) + 1, reps: loOf(target) }),
      go: nx('fix', { pct: numFmt(to) }),
      onPress: () => { setSel(null); commitRows(rows.map((x, k) => (at[k] === badAt ? { ...x, pct: to } : x)), measure); },
    };
  })() : {
    tone: preparedText ? 'blue' : upKg ? 'accent' : null,
    title: preparedText ? `${nx('prepared')} ${preparedText}` : nx('head', { what: nx(`why.${whyNext}`, { kg: fmtKg(upKg || 0) }) }),
    sub: lastTxt ?? (whyNext === 'first' ? nx('firstSub', { name: clientName }) : nx('neverDone')),
    go: nx('prepare'), onPress: goPrepare,
  };

  // ── «Programar por» y «Series» ────────────────────────────────────────────
  function changeMode(m) {
    if (m === mode) return;
    // Juntadas: tres «sobre la anterior» seguidas salen de la misma, no en cascada.
    const groups = packRows(rows);
    const next = splitRows(switchMode(groups, m, { kgs: groups.map((_, g) => kgs[at[totalSets(groups.slice(0, g))]]), e1rm: rmUsed }));
    setMode(m);
    // Deshacer lo devuelve todo como estaba, no solo las reps.
    setUndoMode({
      mode, rows, rpe, prog,
      msg: range && !isRange(next) ? t('exerciseEditor.rangeToFixed') : t('exerciseEditor.modeChanged', { mode: t(`exerciseEditor.programByOpt.${m}`) }),
    });
    commitRows(next, measure, m !== 'prog' && prog.up !== 'weight' ? { up: 'weight' } : {},
      m === 'rpe' ? 'target' : m === 'pct' || rpe === 'target' ? 'log' : rpe);
  }
  // Rango · Reps fijas · Tiempo; pasar entre Reps y Tiempo recuerda las filas de cada una.
  function selectSeries(id) {
    if (id === 'time') {
      if (isTime) return;
      memoRows.current.reps = rows;
      const next = memoRows.current.time ?? rows.map((x) => ({ ...x, target: defTarget('time', range, def) }));
      // % y RPE piden reps: con Tiempo vuelve a Progresión.
      if (mode !== 'prog') setMode('prog');
      commitRows(next, 'time', {}, rpe === 'target' ? 'log' : rpe);
      return;
    }
    const wantRange = id === 'range';
    if (isTime) {
      memoRows.current.time = rows;
      const back = memoRows.current.reps ?? rows.map((x) => ({ ...x, target: defTarget('reps', wantRange, def) }));
      commitRows(withRange(back, wantRange), 'reps');
    } else commitRows(withRange(rows, wantRange), 'reps');
  }

  const warmupCount = warmupMode === 'auto'
    ? warmupSets
    : warmupMode === 'custom' ? warmupCustomSteps.length : 0;

  // Lo que dicen los dos botones de arriba. «+2,5 kg · todas llegan · 2 sesiones» (Peso,
  // sin asistencia); lo demás, la frase corta del motor que decide.
  const times = prog.times ?? 1;
  const ruleTxt = mode !== 'prog' ? t(`exerciseEditor.tile.${mode === 'rpe' && betweenSets ? 'between' : 'rm'}`)
    : prog.up === 'weight' && !assist ? [
      prog.incType === 'pct' ? `+${prog.incPct} %` : `+${numFmt(stepShown(prog.incValue))} ${weightLabel}`,
      t(`exerciseEditor.ruleSub.${prog.when === 'part' ? 'part' : 'all'}`),
      times > 1 ? t('exerciseEditor.ruleSub.times', { count: times }) : null,
      prog.when === 'rpe' ? t('exerciseEditor.ruleBrake', { rpe: prog.maxRpe }) : null,
    ].filter(Boolean).join(' · ')
      : prog.up === 'none' ? t('exerciseEditor.tile.none') : progressionRule(exNow, def, t, weightLabel, { short: true });

  // «Vinculado con la sesión C · cambia en las dos» (solo las otras sesiones del grupo).
  const myTpl     = getTpl(templateId);
  const linkedTo  = !currentGroup ? [] : (linkGroups.find((g) => g.id === currentGroup)?.sessions ?? [])
    .filter((l) => l !== (myTpl?.label ?? myTpl?.name ?? '?'));
  const linkedTxt = linkedTo.length > 1
    ? `${linkedTo.slice(0, -1).join(', ')}${t('editor.idAnd')}${linkedTo[linkedTo.length - 1]}`
    : linkedTo[0];

  // ── Qué ejercicio es: unilateral y ejercicio aparte (P09-exercise-variants.md §6) ─
  // Los dos interruptores cambian el ejercicio (otro historial); la variante de
  // arriba solo informa.
  const dims    = variantDims(def);
  const ident   = useMemo(() => decompose(exConfig.exerciseId, lib), [exConfig.exerciseId, lib]);
  const rootDef = lib[ident.root];
  const apartOn = !!ident.variant;
  const showUni = !ident.natural && (ident.uni || canBeUnilateral(rootDef, lib));

  function applyIdentity(target, toast) {
    // Lo pendiente del autoguardado va al ejercicio de ahora, antes de cambiarlo.
    if (dirtyRef.current) { clearTimeout(timerRef.current); commitValues(stateRef.current); dirtyRef.current = false; }
    const res = changeExerciseIdentity(templateId, exConfig.exerciseId, target);
    if (!res.id || res.id === exConfig.exerciseId) return;
    // La hoja sigue abierta (QA P44): el editor cambia de ejercicio sin
    // remontarse, así que el estado local tiene que coger la variante que quedó
    // (a una mano pierde la anchura; el aparte la fija).
    const now = useStore.getState().sessionTemplates[templateId]?.exercises
      ?.find((e) => e.exerciseId === res.id);
    setVariant(now?.variant ?? null);
    if (toast) showToast(toast, 2200, 'success');
    onIdentityChange?.(res.id);
  }

  // Fila VARIANTE: sale si hay algo dentro de la hoja. El subtítulo lo nombra.
  const showVariantRow = dims.length > 0 || showUni || apartOn;
  const dimsSub = [...(showUni ? ['unilateral'] : []), ...dims].map((d, n) => {
    const w = t(`variants.dim.${d}`);
    return n === 0 ? w : w.toLowerCase();
  }).join(' · ');
  const rowTitle = variantLabel(apartOn ? ident.variant : variant, t) || t('variants.none');

  // ── La tabla y su hoja (P26-02) ───────────────────────────────────────────
  const typed = !isTime && weighted;
  const shown = typed ? rows : rows.map((r) => (r.type ? asNormal(r) : r));
  const sel   = selRaw && (selRaw.i == null || selRaw.i < rows.length) ? selRaw : null;
  const setRowsNow = (next, msg) => (msg ? undoable(msg, () => commitRows(next, measure)) : commitRows(next, measure));
  // Quitar la última solo avisa si se pierde algo: distinta de la de antes.
  const lessRows = () => {
    const n = rows.length;
    setSel(null);
    setRowsNow(rows.slice(0, -1), packRows(rows.slice(-2)).length > 1 ? t('exerciseEditor.dock.toastRemoved', { n }) : null);
  };
  const onCell = (k, c, e) => {
    // El peso lo calcula la app: solo se cambia el de una derivada (su % o su pausa).
    const next = pickCell(rows, k, c, c === 'est' ? null : c === 'kg' ? (isDerived(rows[k], mode) ? 'from' : null) : c);
    dock.onTap(e, (next.b[1] - k) * ROW_H);
    setSel(next);
  };
  const openDock = (c, e) => { dock.onTap(e); setSel(sel?.c === c ? null : { c }); };
  const estText = (k) => effortWhy(t, {
    mode, row: packed[at[k]], kg: kgs[at[k]], rm: rmUsed, rmTxt: fmtRm(rmUsed ?? 0, rmPrefix), own, kgTxt: fmtKg, num: numFmt,
  });
  const warmPick  = warmupMode === 'custom' ? 'custom' : warmupMode === 'none' ? 0 : warmupSets;
  const dockNode  = !sel ? null
    : sel.c === 'rest' ? (
      <Dock title={t('exerciseEditor.dock.rest')} onDone={() => setSel(null)}>
        <Stepper label={t('exerciseEditor.fieldRest')} value={restSec} onChange={setRestSec} min={15} max={600} step={15} unit="s" />
        <QuickRow items={REST_QUICK} value={restSec} onPick={setRestSec} />
      </Dock>
    ) : sel.c === 'warm' ? (
      <Dock title={t('exerciseEditor.warmup.title')} onDone={() => setSel(null)}>
        <QuickRow
          items={[{ id: 0, label: t('exerciseEditor.warmup.no') }, 1, 2, 3, 4, { id: 'custom', label: t('exerciseEditor.warmup.byHand'), wide: true }]}
          value={warmPick}
          onPick={(v) => { setWarmupMode(v === 'custom' ? 'custom' : v ? 'auto' : 'none'); if (v > 0) setWarmupSets(v); }}
        />
        {warmupMode === 'none' && <DockHint text={t('exerciseEditor.warmup.noneHint')} />}
        {warmupMode === 'auto' && <DockHint text={warmupRampHint} />}
        {warmupMode === 'custom' && (
          <View style={{ gap: spacing.sm }}>
            {warmupCustomSteps.map((step, idx) => (
              <WarmupStepRow
                key={idx} index={idx} step={step}
                onChange={(next) => updateWarmupStep(idx, next)}
                onRemove={() => removeWarmupStep(idx)}
              />
            ))}
            <TouchableOpacity
              style={[styles.addStepBtn, warmupCustomSteps.length >= 6 && styles.addStepBtnDisabled]}
              onPress={addWarmupStep}
              disabled={warmupCustomSteps.length >= 6}
            >
              <Text style={styles.addStepText}>
                <Text style={styles.addPlus}>+</Text>{` ${t('exerciseEditor.warmup.addStep')}`}
              </Text>
            </TouchableOpacity>
          </View>
        )}
        {warmupMode !== 'none' && (
          <StepField horizontal unit="s" label={t('exerciseEditor.warmup.restLabel')} value={warmupRestSec} onChange={setWarmupRestSec} min={0} max={180} />
        )}
        {warmupMode !== 'none' && warmupRestSec === 0 && <DockHint text={t('exerciseEditor.warmup.noTimer')} />}
      </Dock>
    ) : (
      <SeriesDock
        sel={sel} onSel={setSel} rows={shown} onRows={setRowsNow} mode={mode} timed={isTime} typed={typed}
        startLabel={startOne} own={!isClient}
        kgText={(k) => (kgs[at[k]] ? fmtKg(kgs[at[k]]) : null)} why={(k) => lines[at[k]]?.src} stepNote={(k) => lines[at[k]]?.step} onPrepare={isClient && clientName ? goPrepare : undefined}
        est={{ effort: (k) => lines[at[k]]?.effort, text: estText, up: (k) => chip?.reason === 'up' && kgs[at[k]] > lastKgs[at[k]] }}
      />
    );

  return (
    <View style={styles.fill}>
    <View {...dock.box}>
    <ScrollView
      ref={dock.scrollRef} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled"
      onScroll={(e) => { dock.onScroll(e); onScroll?.(e); }} scrollEventThrottle={16}
    >
    <View style={styles.container}>

      {/* ══ TARJETA DE IDENTIDAD (P16-03): volumen, regla que sube y vinculación ══ */}
      <EditorIdentityCard
        eyebrow={eyebrow}
        clientName={isClient ? clientName : undefined}
        name={def?.name ?? exConfig.exerciseId}
        corner={corner}
        onLayout={onCardLayout}
      >
        {linkedTxt ? (
          <View style={styles.linkedRow}>
            <LinkIcon size={13} color={th.colors.text} />
            <Text style={styles.linkedText}>
              {t('editor.idLinked', { count: linkedTo.length, sessions: linkedTxt })}
              <Text style={styles.linkedHint}>{` ${t('editor.idLinkedHint', { count: linkedTo.length })}`}</Text>
            </Text>
          </View>
        ) : null}
      </EditorIdentityCard>

      {/* ══ DOS BOTONES: Programar por y el 1RM ═════════════════════════════ */}
      <View style={styles.quickRow}>
        <Tile title={t(`exerciseEditor.programByOpt.${mode}`)} sub={ruleTxt} onPress={() => { setSel(null); setSheetOpen(true); }} />
        {typed && (
          <Tile
            narrow title={rmUsed > 0 ? fmtRm(rmUsed, rmPrefix) : '—'}
            sub={t(`exerciseEditor.tile.${rmUsed > 0 ? (fixedRm ? 'rmFixed' : 'rmEst') : 'rmNone'}`)}
            onPress={() => setOneRmOpen(true)}
          />
        )}
      </View>

      <View style={styles.quickRow}>
        <QuickChip label={`★ ${t('exerciseEditor.quickKey')}`} on={isKey} onPress={() => setIsKey(!isKey)} />
        <QuickChip
          label={t('exerciseEditor.quickLog')}
          on={mode !== 'prog' || rpe !== 'off'}
          locked={mode !== 'prog' || lockRpe}
          onPress={() => setRpe(rpe === 'off' ? 'log' : 'off')}
        />
        <QuickChip
          label={t('exerciseEditor.fieldRest')}
          value={restText(restSec)}
          on={sel?.c === 'rest'}
          onPress={(e) => openDock('rest', e)}
        />
      </View>

      {/* ══ SERIES ═══════════════════════════════════════════════════════════ */}
      <View style={styles.block}>
        <SeriesHead
          n={rows.length}
          onLess={lessRows}
          onMore={() => { setSel(null); setRowsNow([...rows, { ...rows[rows.length - 1] }]); }}
        >
          <Pressable style={styles.repsPill} hitSlop={spacing.xs} onPress={() => { setSel(null); setRepsOpen(true); }} accessibilityRole="button">
            <Text style={styles.repsPillText}>{t(`exerciseEditor.repsMode.${isTime ? 'time' : range ? 'range' : 'fixed'}`)}</Text>
            <ArrowIcon size={10} color={th.colors.mutedLight} />
          </Pressable>
        </SeriesHead>
        <SeriesTable
          rows={shown} mode={mode} timed={isTime} weighted={weighted} unit={weightLabel}
          sel={sel} onCell={onCell}
          kg={at.map((k) => (kgs[k] ? numFmt(toDisplay(kgs[k])) : null))} effort={at.map((k) => lines[k]?.effort)} kgNote={at.map((k) => lines[k]?.step?.note)}
          warm={{
            text: warmupCount > 0 ? t('exerciseEditor.warmup.line', { n: warmupCount }) : t('exerciseEditor.warmup.lineNone'),
            on: sel?.c === 'warm', onPress: (e) => openDock('warm', e),
          }}
        />
      </View>

      {/* ══ PRÓXIMA SESIÓN DE {CLIENTE}; en el programa propio, solo el aviso ══ */}
      {((isClient && !!clientName) || badAt >= 0) && (
        <NextPreview {...nextCard} />
      )}

      {/* ══ MÁS AJUSTES, plegado ═════════════════════════════════════════════ */}
      <View style={styles.more}>
        <Pressable
          style={styles.moreHead} onPress={() => setMoreOpen(!moreOpen)}
          accessibilityRole="button" accessibilityState={{ expanded: moreOpen }}
        >
          <View style={styles.flex}>
            <Text style={styles.moreTitle}>{t('exerciseEditor.sectionMore')}</Text>
            {!moreOpen && <Text style={styles.moreSub} numberOfLines={1}>{t('exerciseEditor.moreSub')}</Text>}
          </View>
          <Chevron open={moreOpen} color={moreOpen ? th.colors.accent : th.colors.mutedLight} />
        </Pressable>
        {moreOpen && (<>
        <View style={styles.optGroup}>
          {showVariantRow && (
            <NavRow
              grouped
              icon={<VariantIcon size={15} color={th.colors.accent} />}
              title={t('variants.section')}
              strong={rowTitle}
              subtitle={dimsSub}
              onPress={() => setVariantSheetOpen(true)}
            />
          )}
          {/* Escalón de peso: − / + entre 0,5 · 1 · 1,25 · 2 · 2,5 · 5; cambiado, en azul */}
          <OptionRow
            label={t('exerciseEditor.stepRow.title')}
            hint={stepEff === libStep ? t('exerciseEditor.stepRow.lib') : t('exerciseEditor.stepRow.changed', { kg: numFmt(stepShown(libStep)), unit: weightLabel })}
            right={(
              <StepField
                boxed steps={STEP_VALUES.map(stepShown)} min={stepShown(STEP_VALUES[0])} max={stepShown(STEP_VALUES[STEP_VALUES.length - 1])} decimal
                unit={weightLabel} value={stepShown(stepEff)} changed={stepEff !== libStep} a11yLabel={t('exerciseEditor.stepRow.title')}
                onChange={(v) => patchProg({ step: stepFrom(v) === libStep ? null : stepFrom(v) })}
              />
            )}
          />
          {!!nextName && (
            <ToggleRow
              label={t('exerciseEditor.supersetLabel')}
              hint={t('exerciseEditor.supersetNextHint', { name: nextName })}
              alwaysHint
              value={supersetWithNext}
              onChange={setSupersetWithNext}
            />
          )}
          <OptionRow
            label={t('exerciseEditor.tempoLabel')}
            onPress={() => setTempoSheetOpen(true)}
            right={(
              <View style={styles.tempoValueRow}>
                <Text style={styles.tempoValue}>{tempo || '—'}</Text>
                <ArrowIcon size={9.23} color={CHEVRON_GREY} />
              </View>
            )}
          />
          {/* Solo si el ejercicio está en más sesiones */}
          {showLinking && (
            <OptionRow
              label={t('exerciseEditor.linkLabel')}
              onPress={() => setLinkOpen(true)}
              right={(
                <View style={styles.tempoValueRow}>
                  <Text style={styles.tempoValue}>{linkedTxt || t('exerciseEditor.linkNone')}</Text>
                  <ArrowIcon size={9.23} color={CHEVRON_GREY} />
                </View>
              )}
            />
          )}
          <NoteRow
            label={t('exerciseEditor.trainerNoteLabel')}
            value={trainerNote}
            onChangeText={setTrainerNote}
            placeholder={t('exerciseEditor.trainerNotePlaceholder')}
            hint={t('exerciseEditor.trainerNoteHint')}
          />
        </View>
      <View style={styles.btnRow}>
        <TouchableOpacity style={styles.substituteBtn} onPress={onSubstitute} activeOpacity={0.8}>
          <Text style={styles.substituteBtnText}>{t('exerciseEditor.substituteBtn')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} activeOpacity={0.8}>
          <Text style={styles.deleteBtnText}>{t('common.delete')}</Text>
        </TouchableOpacity>
      </View>
        </>)}
      </View>

    </View>
    </ScrollView>
    </View>

      {dockNode ?? (
        <View style={styles.foot}>
          <Pressable style={[styles.footBtn, !(nextName && onNext) && styles.flex]} onPress={() => setStructOpen(true)} accessibilityRole="button">
            <StructureIcon size={16} color={th.colors.accent} />
            <Text style={styles.footText}>{t('structures.title')}</Text>
            <ArrowIcon size={10} color={th.colors.accent} />
          </Pressable>
          {nextName && onNext ? (
          <Pressable style={styles.footNext} onPress={onNext} accessibilityRole="button" accessibilityLabel={`${t('exerciseEditor.nextExercise')} ${nextName}`}>
            <Text style={[styles.flex, styles.footText, styles.nextText]} numberOfLines={1}>{nextName}</Text>
            <ArrowIcon size={10} color={th.colors.mutedLight} />
          </Pressable>
          ) : null}
        </View>
      )}

      {/* ══ HOJA: estructuras ════════════════════════════════════════════════ */}
      <StructureSheet
        visible={structOpen} onClose={() => setStructOpen(false)} title={t('structures.title')} hint={t('structures.hint')}
        sessions={progTpls} lib={lib} skip={structureKey(structureOf(exNow, def))} onPick={putStructure}
      >
        <CopyTo
          title={t('structures.copyThis')} sub={t('structures.copyThisSub')} items={asItems(others)}
          onCopy={(ids) => copyTo(ids, (e, d) => applyStructure(e, d, structureOf(exNow, def)), 'structures.toastMany')}
        />
      </StructureSheet>

      {/* ══ HOJA: vinculado con ══════════════════════════════════════════════ */}
      <DragSheet visible={linkOpen} onClose={() => setLinkOpen(false)} title={t('exerciseEditor.linkLabel')} doneLabel={t('exerciseEditor.dock.done')}>
        <View style={styles.sheetBody}>
          <View style={styles.linkList}>
            <TouchableOpacity
              style={[styles.linkPill, !currentGroup && styles.linkPillActive]}
              onPress={() => handleLinkSelect(null)}
              activeOpacity={0.7}
            >
              <Text style={[styles.linkPillText, !currentGroup && styles.linkPillTextActive]}>
                {t('exerciseEditor.linkNone')}
              </Text>
            </TouchableOpacity>
            {linkGroups.map((g, idx) => (
              <TouchableOpacity
                key={g.id}
                style={[styles.linkPill, currentGroup === g.id && styles.linkPillActive]}
                onPress={() => handleLinkSelect(g.id)}
                activeOpacity={0.7}
              >
                <Text style={[styles.linkPillText, currentGroup === g.id && styles.linkPillTextActive]}>
                  {t('exerciseEditor.linkGroupN', { n: idx + 1 })} · {g.sessions.join(', ')}
                </Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={styles.addStepBtn}
              onPress={() => handleLinkSelect('__new__')}
              activeOpacity={0.7}
            >
              <Text style={styles.addStepText}>
                <Text style={styles.addPlus}>+</Text>{` ${t('exerciseEditor.linkNew')}`}
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.hint}>{t('exerciseEditor.linkHint')}</Text>
        </View>
      </DragSheet>

      {/* ══ HOJA: el tipo de reps ════════════════════════════════════════════ */}
      <DragSheet visible={repsOpen} onClose={() => setRepsOpen(false)} title={t('exerciseEditor.repsMode.title')} doneLabel={t('exerciseEditor.dock.done')}>
        <Section>
          {[['fixed', '5'], ['range', '8–12'], ['time', '40 s']].map(([id, ex]) => {
            const why = id !== 'range' ? null : startOne ? t('exerciseEditor.repsMode.offStart') : mode === 'rpe' ? t('exerciseEditor.repsMode.offRpe') : null;
            const on  = id === (isTime ? 'time' : range ? 'range' : 'fixed');
            return (
              <SheetRow
                key={id} label={t(`exerciseEditor.repsMode.${id}`)} labelColor={on ? th.colors.accent : undefined}
                sub={why ?? t(`exerciseEditor.repsMode.${id}Sub`)} subLines={2} disabled={!!why}
                status={why ? null : <Text style={styles.example}>{ex}</Text>}
                onPress={why ? undefined : () => selectSeries(id)}
                accessibilityRole="button" accessibilityState={{ selected: on, disabled: !!why }}
              />
            );
          })}
        </Section>
      </DragSheet>

      {/* ══ HOJA: variante ══════════════════════════════════════════════════ */}
      <DragSheet
        visible={variantSheetOpen}
        onClose={() => setVariantSheetOpen(false)}
        title={t('variants.title')} doneLabel={t('exerciseEditor.dock.done')}
      >
        <VariantSheetBody
          templateId={templateId} exerciseId={exConfig.exerciseId} def={def} lib={lib}
          ident={ident} dims={dims} showUni={showUni} variant={variant} onVariant={setVariant} onIdentity={applyIdentity}
        />
      </DragSheet>

      {/* ══ HOJA: tempo ══════════════════════════════════════════════════════ */}
      <DragSheet
        visible={tempoSheetOpen}
        onClose={() => setTempoSheetOpen(false)}
        title={t('exerciseEditor.tempoLabel')} doneLabel={t('exerciseEditor.dock.done')}
      >
        <View style={styles.sheetBody}>
          <TextInput
            style={styles.tempoInput}
            value={tempo}
            onChangeText={(v) => setTempo(v.replace(/[^0-9Xx]/g, '').toUpperCase().slice(0, 4))}
            maxLength={4}
            placeholder="—"
            placeholderTextColor={th.colors.mutedLight}
            autoCapitalize="characters"
            returnKeyType="done"
          />
          <Text style={styles.hint}>{t('exerciseEditor.tempoHint')}</Text>
        </View>
      </DragSheet>

      {/* ══ HOJA: Programar por ══════════════════════════════════════════════ */}
      <DragSheet
        visible={sheetOpen}
        onClose={() => { setSheetOpen(false); setUndoMode(null); }}
        title={t('exerciseEditor.programBy')}
        // Alto fijo: los apartados se abren y cierran y la hoja no debe saltar.
        tall
        doneLabel={t('exerciseEditor.dock.done')}
      >
        <View style={styles.sheetBody}>
          <View style={styles.pair}>
            <SegmentedControl
              options={['prog', 'pct', 'rpe'].map((id) => ({
                id, label: t(`exerciseEditor.programByOpt.${id}`), disabled: id !== 'prog' && !typed,
              }))}
              value={mode}
              onChange={changeMode}
            />
            {mode !== 'prog' && <Text style={styles.hint}>{t(`exerciseEditor.programByHint.${mode}`)}</Text>}
          </View>
          {undoMode && (
            <View style={styles.undo}>
              <Text style={[styles.flex, styles.undoText]}>{undoMode.msg}</Text>
              <Pressable
                hitSlop={12} accessibilityRole="button"
                onPress={() => { setMode(undoMode.mode); setRows(undoMode.rows); setRpe(undoMode.rpe); setProg(undoMode.prog); setUndoMode(null); }}
              >
                <Text style={styles.undoGo}>{t('editor.toastUndo')}</Text>
              </Pressable>
            </View>
          )}
          {mode === 'prog' && (
            <ProgressionSheet
              prog={prog} ctx={ctx} onPatch={patchProg}
              minReps={loOf(rows[0].target)} maxReps={hiOf(rows[0].target)}
              minTime={loOf(rows[0].target)} maxTime={hiOf(rows[0].target)}
              oneRm={weighted && rmRef.start > 0 ? { kg: rmRef.start, prefix: fixedRm ? '' : '≈ ' } : null}
            />
          )}
          {rpeOn && (
            <View style={styles.optGroup}>
              <ToggleRow
                label={t('exerciseEditor.between.title')} hint={t('exerciseEditor.between.on')} alwaysHint
                value={betweenSets} onChange={setBetweenSets}
              />
            </View>
          )}
          {/* Solo a los que les cabe: % y RPE no van con tiempo ni sin peso. */}
          <CopyTo
            title={t('structures.copyMode')} sub={t('structures.copyModeSub')}
            items={asItems(sheetOpen ? others.filter((e) => copyProgram(e, lib[e.exerciseId], exNow, def)) : [])}
            onCopy={(ids) => copyTo(ids, (e, d) => copyProgram(e, d, exNow, def), 'structures.toastMode')}
          />
        </View>
      </DragSheet>

      {/* ══ HOJA: 1RM de referencia ═══════════════════════════════════════════ */}
      <DragSheet
        visible={oneRmOpen}
        onClose={() => setOneRmOpen(false)}
        title={t('exerciseEditor.oneRm.title')}
        doneLabel={t('exerciseEditor.dock.done')}
      >
        <OneRmSheet
          oneRm={oneRm}
          step={stepEff}
          start={e1rm > 0 ? roundToStep(e1rm, stepEff) : null}
          est={e1rm > 0 ? { text: fmtRm(e1rm, wrm.exact ? '≈ ' : '≥ '), from: wrm.from } : null}
          onChange={setOneRm}
        />
      </DragSheet>

    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const makeStyles = (th) => StyleSheet.create({

  fill: { flex: 1 },
  repsPill: { height: 40, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingLeft: spacing.lg, paddingRight: spacing.md, borderRadius: th.radius.md, backgroundColor: th.colors.surface },
  repsPillText: { ...textStyles.bodyStrong, color: th.colors.text },
  example: { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'] },

  // Frame raíz (123:1511): padding `space/lg`, gap `space/md`. El padding
  // superior lo pone la cabecera del modal, que vive en SessionEditorScreen.
  container: {
    paddingHorizontal: spacing.lg,
    // El mismo aire bajo la cabecera que el editor de sesión (`scrollContent`).
    paddingTop:        spacing.md,
    paddingBottom:     spacing.xl,
    gap:               spacing.md,
  },

  // Cada "Bloque" del mock: etiqueta de sección + su contenido, gap `space/md`.
  block: { gap: spacing.md },

  flex: { flex: 1, minWidth: 0 },
  tile: {
    flex: 1, minWidth: 0, minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.sm2,
    paddingHorizontal: spacing.lg, borderRadius: th.radius.md, backgroundColor: th.colors.surface,
  },
  tileNarrow: { flex: undefined },
  tileTitle:  { ...textStyles.bodyStrong, color: th.colors.text, fontVariant: ['tabular-nums'] },
  tileSub:    { ...textStyles.label, color: th.colors.mutedLight },

  // Más ajustes: tras una línea y sin tarjeta.
  more:      { gap: spacing.md, borderTopWidth: 1, borderTopColor: th.colors.border, marginTop: spacing.md, paddingTop: spacing.xs2 },
  moreHead:  { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xs },
  moreTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  moreSub:   { ...textStyles.label, color: th.colors.mutedLight },

  foot:     { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm2, borderTopWidth: 1, borderTopColor: th.colors.border },
  footNext: {
    flex: 1, minWidth: 0, height: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm2,
    paddingHorizontal: spacing.lg, borderRadius: th.radius.md, backgroundColor: th.colors.surface,
  },
  footBtn:   { height: 44, flexDirection: 'row', gap: spacing.sm2, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: th.radius.md, backgroundColor: th.colors.surface },
  footText:  { ...textStyles.button, color: th.colors.text },
  nextText:  { color: th.colors.mutedLight, textAlign: 'right' },

  undo:     { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44, paddingHorizontal: spacing.lg, borderRadius: th.radius.md, backgroundColor: th.colors.surface },
  undoText: { ...textStyles.body, color: th.colors.text },
  undoGo:   { ...textStyles.button, color: th.colors.accent },

  // ── Tarjeta de identidad: vinculado (P16-03) ──────────────────────────────
  linkedRow:  { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  linkedText: { ...textStyles.labelStrong, color: th.colors.text, flex: 1 },
  linkedHint: { ...textStyles.label, color: th.colors.mutedLight },

  // Título de grupo dentro de una hoja: el mismo tratamiento que `secLabel`, sin
  // su aire de arriba (en la hoja ya lo da el gap).
  groupCaption: { ...textStyles.caps, color: th.colors.mutedLight },
  variantHint:  { marginTop: spacing.md },

  hint: { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  quickRow: { flexDirection: 'row', gap: spacing.sm },

  // El contenedor recorta: por eso las filas solo llevan `radius/xxs` y las
  // esquinas exteriores salen del clip, igual que en Figma.
  optGroup: {
    borderRadius: th.radius.md,
    overflow:     'hidden',
    gap:          spacing.xs,
  },
  tempoValueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tempoValue:    { ...textStyles.bodyStrong, color: th.colors.mutedLight },

  // ── Vinculación (Option blocks / Vinculacion, 176:1952) ───────────────────
  linkList: { gap: spacing.sm },
  // 9 es literal de Figma (no hay token de espaciado con ese valor).
  linkPill: {
    backgroundColor:   th.colors.surface2,
    borderRadius:      th.radius.xs,
    paddingHorizontal: 9,
    paddingVertical:   spacing.sm,
  },
  linkPillActive:     { backgroundColor: th.colors.accent },
  linkPillText:       { ...textStyles.button, color: th.colors.text },
  linkPillTextActive: { color: th.colors.onAccent },

  // ── Acciones ──────────────────────────────────────────────────────────────
  btnRow: { flexDirection: 'row', gap: spacing.sm, paddingTop: spacing.md },
  substituteBtn: {
    flex:            1,
    alignItems:      'center',
    paddingVertical: spacing.md,
    backgroundColor: th.colors.surface2,
    borderRadius:    th.radius.sm,
  },
  substituteBtnText: { ...textStyles.button, color: th.colors.text },
  // Sin fondo, solo texto (QA): mismo tratamiento que "Descartar sesión".
  deleteBtn: {
    flex:            1,
    alignItems:      'center',
    paddingVertical: spacing.md,
  },
  deleteBtnText: { ...textStyles.button, color: th.colors.redText },

  // ── Calentamiento (hoja) ──────────────────────────────────────────────────
  // Los campos son los MISMOS Input Field del grid de series del workout
  // (`workout/grid.js` + `SetRow`): misma geometría, mismo fondo y misma
  // tipografía, para que un paso de calentamiento se escriba igual en los dos
  // sitios.
  warmupStepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  warmupStepIdx: { ...textStyles.button, color: th.tint.accent50, width: GRID.LABEL_W },
  // El "%" va DENTRO de la celda, no suelto al lado (QA).
  // La celda va en `surface` (en el workout es `bg`): la hoja ya es `bg` y una
  // celda del mismo color desaparecería.
  warmupField: {
    flex:            1,
    height:          GRID.CELL_H,
    backgroundColor: th.colors.surface,
    borderRadius:    GRID.RADIUS,
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    gap:             spacing.xs,
  },
  warmupFieldInput: {
    width:              40,
    height:             GRID.CELL_H,
    ...textStyles.itemTitle,
    fontFamily:         'Inter_800ExtraBold',
    color:              th.colors.text,
    textAlign:          'center',
    textAlignVertical:  'center',
    includeFontPadding: false,
    paddingVertical:    0,
    fontVariant:        ['tabular-nums'],
  },
  warmupFieldUnit:     { ...textStyles.label, color: th.colors.mutedLight },
  warmupStepUnit:      { ...textStyles.label, color: th.colors.mutedLight },
  warmupStepRemove:    { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  // Mismo botón de añadir que el resto de la app: texto plano, sin caja.
  addStepBtn:         { alignItems: 'center', paddingVertical: spacing.md },
  addStepBtnDisabled: { opacity: 0.35 },
  addStepText:        { ...textStyles.button, color: th.tint.accent50 },
  addPlus:            { color: th.colors.accent },

  // ── Tempo (hoja) ──────────────────────────────────────────────────────────
  tempoInput: {
    alignSelf:          'center',
    minWidth:           140,
    height:             48,
    backgroundColor:    th.colors.surface,
    borderRadius:       th.radius.sm,
    ...textStyles.code,
    color:              th.colors.text,
    textAlign:          'center',
    textAlignVertical:  'center',
    includeFontPadding: false,
    paddingVertical:    0,
  },

  // ── Cuerpo de las hojas ───────────────────────────────────────────────────
  pair:      { gap: spacing.sm2 },
  sheetBody: { gap: spacing.xl, paddingBottom: spacing.sm },
});
