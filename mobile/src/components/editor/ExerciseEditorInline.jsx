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
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, TextInput } from '../ui/Text';
import { useTranslation } from 'react-i18next';
import { useNavigation } from '@react-navigation/native';
import { useStore } from '../../../store/useStore';
import { progressionRule, progressionChip, DEFAULT_TARGET } from '../../utils/progression';
import { resolveRx } from '../../utils/rx';
import {
  initProgForm, patchProgForm, buildProgression, needsRpe, libraryStep,
} from '../../utils/progressionForm';
import { workingRm, repsInReserve } from '../../utils/oneRm';
import {
  STEP_VALUES, isRange, totalSets, withRange, switchMode, cleanRows, rowsLine, nextCheck, nextKgs, pctForReps, loOf, hiOf,
} from '../../utils/editorRows';
import { exerciseLinkGroups, exerciseInstanceCount, recentExerciseRefs, templateChainIds } from '../../utils/exerciseLinks';
import { headOf, isPrepared } from '../../utils/sessionOverride';
import { summaryRows } from '../../utils/prepare';
import { warmupSteps } from '../../utils/warmup';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, lh, LINE } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import SegmentedControl from '../ui/SegmentedControl';
import { ArrowIcon, ProgressionIcon, VariantIcon, WarmupIcon, LockIcon, CloseIcon, LinkIcon } from '../ui/EditorIcons';
import EditorIdentityCard from './EditorIdentityCard';
import { deepEqual } from '../../utils/editorDraft';
import VariantPicker from '../ui/VariantPicker';
import AnimatedHeight from '../ui/AnimatedHeight';
import { variantLabel, cleanVariant, variantDims } from '../../utils/variants';
import { decompose, compose, canBeUnilateral } from '../../utils/exerciseIdentity';
import StepField from '../ui/StepField';
import { OptionRow, ToggleRow, NavRow, NoteRow, CHEVRON_GREY, GROUPED_ROW_H } from '../ui/EditorRows';
import { GRID } from '../workout/grid';
import DragSheet from '../DragSheet';
import ProgressionSheet, { OneRmSheet, Bold } from './ProgressionSheet';
import RowsEditor from './RowsEditor';
import NextPreview from './NextPreview';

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
        <CloseIcon size={16} color={th.tint.red50} />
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

// ─── ExerciseEditorInline ─────────────────────────────────────────────────────

// Editor state derived from an exConfig — used at mount and to re-sync after
// joining a link group (which may adopt the group's config).
const EMPTY_LOG = [];

function computeInitial(exConfig, def) {
  // `def.inputType`: un ejercicio propio de Tiempo lo trae del alta (P65).
  const rx = resolveRx(exConfig, def);
  const rows0 = rx.rows.map(({ sets, target, pct, rpe, type, from, rest }) => ({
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
    rows: cleanRows(s.rows, { mode: s.mode, measure: s.measure }),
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
  templateId, exConfig, def, hasNextExercise, onSubstitute, onDelete, onIdentityChange,
  eyebrow, corner, onCardLayout,
}) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const navigation             = useNavigation();
  const { t, i18n }            = useTranslation();
  const { label: weightLabel, toDisplay } = useWeightUnit();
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
  const [sel,            setSel]            = useState(0);   // la fila abierta de la tabla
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
  const [sheetOpen,       setSheetOpen]       = useState(false);
  const [oneRmOpen,       setOneRmOpen]       = useState(false);
  const [warmupSheetOpen, setWarmupSheetOpen] = useState(false);
  const [tempoSheetOpen,  setTempoSheetOpen]  = useState(false);
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);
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
    clearTimeout(timerRef.current);
    if (dirtyRef.current) { commitValues(stateRef.current); dirtyRef.current = false; }
    setExerciseLinkGroup(templateId, exConfig.exerciseId, gid);
    // Joining a group may adopt its config — re-sync the editor's local state.
    const fresh = useStore.getState().getEffectiveTemplate(templateId)
      ?.exercises?.find((e) => e.exerciseId === exConfig.exerciseId);
    if (fresh) applyValues(computeInitial(fresh, def));
  }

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
  const r = Math.min(sel, rows.length - 1);         // la fila abierta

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
  const { lastKgs, recKgs } = nextKgs(rows, lastEx?.sets, chip?.rows);

  // La vista previa (P24-15, §18): lo que pedirá la sesión con la regla del borrador,
  // sin lo preparado. En % el 1RM es el que usó el motor; fijo = exacto.
  const weighted = useMemo(() => resolveRx(exConfig, def).weighted, [exConfig, def]);
  const fixedRm  = oneRm?.kind === 'fixed';
  const atLeast  = !wrm.exact && !fixedRm;
  const rmUsed   = chip?.oneRm ?? (fixedRm ? oneRm.kg : e1rm);
  const rmPrefix = fixedRm ? '' : atLeast ? '≥ ' : '≈ ';
  const numFmt   = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const fmtKg    = (kg) => `${numFmt(toDisplay(kg))} ${weightLabel}`;
  const lines = rows.map((row, i) => {
    const cr  = chip?.rows?.[i];
    const kg  = recKgs[i] ?? lastKgs[i];
    // Lo que da el motor para esa fila (progresión por reps o tiempo) o el objetivo de la fila.
    const v    = (isTime ? cr?.time : cr?.reps) ?? row.target;
    const goal = Array.isArray(v) ? `${v[0]}–${v[1]}` : String(v);
    const target = isTime ? t('exerciseEditor.next.secs', { n: goal })
      : weighted ? goal
        : Array.isArray(v) ? `${goal} ${t('exerciseEditor.next.reps', { count: 2 })}` : t('exerciseEditor.next.onlyReps', { count: v });
    const check = !isTime && weighted && !chip?.assist && kg > 0 && rmUsed > 0
      ? nextCheck({ e1rm: rmUsed, kg, reps: loOf(row.target), want: rpeOn ? row.rpe : null, step: stepEff, atLeast })
      : null;
    return { kg: kg > 0 ? kg : null, target, check, want: rpeOn ? row.rpe : null };
  });
  const badAt = mode === 'pct' ? lines.findIndex((l) => l.check?.bad) : -1;
  const fix = badAt >= 0
    ? { row: badAt, pct: pctForReps({ e1rm: rmUsed, reps: loOf(rows[badAt].target), step: stepEff, from: rows[badAt].pct }) }
    : null;
  // En % 1RM, cuántas reps caben a ese % hasta el fallo (Epley), sin hacer falta
  // historial ni 1RM: avisa SIEMPRE que se piden más (21-dic, usuario).
  const tooMany = mode === 'pct' && !isTime
    ? rows.map((R, k) => ({ n: k + 1, pct: R.pct, want: loOf(R.target), max: R.pct > 0 ? repsInReserve(100, R.pct, 0) : null }))
      .find((x) => x.max != null && x.want > x.max)
    : null;
  const lastTpl = refs[0]?.templateId;
  const last = refs.length ? {
    date: new Date(refs[0].timestamp).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric' }).replace(',', ''),
    sets: lastEx.sets, rx: lastEx.rx,
    // De otra sesión (vinculado, o el motor cogió la de otra del programa): se dice cuál.
    session: lastTpl && !templateChainIds(templateId, getTpl).includes(lastTpl) ? (getTpl(lastTpl)?.label ?? getTpl(lastTpl)?.name) : null,
  } : null;
  // Lo preparado que vale: no se descartó (P24-13) y lleva algo. Solo se enseña, no se toca.
  const prepEntry = headOf(ovRaw)?.exercises?.[exConfig.exerciseId];
  const preparedText = (() => {
    if (!isPrepared(prepEntry)) return null;
    const prepRx = resolveRx(exNow, def, { patch: prepEntry });
    if (prepRx.patchDropped) return null;
    if (!prepRx.prepared) return t('exerciseEditor.next.preparedSub', { name: lib[prepEntry.replaceWith]?.name ?? prepEntry.replaceWith });
    return summaryRows(prepRx.rows, resolveRx(exNow, def).rows, {
      kgs: prepRx.rows.map((x) => x.kg), timed: isTime, mode, rpeOn, fmt: fmtKg, num: numFmt,
    }).map((x) => x.text).join(' + ');
  })();

  // ── «Programar por» y «Series» ────────────────────────────────────────────
  function changeMode(m) {
    if (m === mode) return;
    const kgs = rows.map((_, k) => recKgs[k] ?? lastKgs[k]);
    setMode(m);
    commitRows(switchMode(rows, m, { kgs, e1rm }), measure, m !== 'prog' && prog.up !== 'weight' ? { up: 'weight' } : {},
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

  // ── Live summary ────────────────────────────────────────────────────────────
  // El calentamiento abre la prescripción, así que va delante: "C×2 · 3 × 8–12…".
  const warmupCount = warmupMode === 'auto'
    ? warmupSets
    : warmupMode === 'custom' ? warmupCustomSteps.length : 0;
  const volumeLine = [
    warmupCount > 0 ? t('exerciseEditor.warmup.summaryCount', { n: warmupCount }) : null,
    rowsLine(rows, { mode, rpeOn, timed: isTime }),
    t('exerciseEditor.restSummary', { s: restSec }),
    // El 1RM del ejercicio, redondeado como la cápsula de la vista previa: fijo
    // tal cual, estimado «≈», cota baja «≥».
    weighted && rmUsed > 0
      ? `${t('exerciseEditor.next.rmChip')} ${rmPrefix}${numFmt(Math.round(toDisplay(rmUsed)))} ${weightLabel}`
      : null,
  ].filter(Boolean).join(' · ');

  // La frase de la regla sale del mismo motor que decide (§5.2): la tarjeta, la
  // fila y la hoja dicen lo mismo.
  // La tarjeta dice solo cuándo sube (P16-03, D10): `parts` ya no trae la cola «baja si…».
  const rulePieces = progressionRule(exNow, def, t, weightLabel, { parts: true });
  const ruleSep    = rulePieces.when && rulePieces.when[0] === rulePieces.when[0].toUpperCase() ? ' · ' : ' ';
  // La ficha de PROGRAMACIÓN tiene una línea: la frase entera ya está en la tarjeta.
  const ruleShort = progressionRule(exNow, def, t, weightLabel, { short: true });
  const progTitle = prog.up === 'none'
    ? t('exerciseEditor.progTitle.none')
    : t(`exerciseEditor.progTitle.${prog.up === 'weight' ? (assist ? 'assist' : 'weight') : prog.up}`);
  // «+2,5 kg · todas llegan · 2 sesiones» (Peso, sin asistencia); lo demás, como siempre.
  const times = prog.times ?? 1;
  const ruleNav = prog.up === 'weight' && !assist
    ? {
      strong: prog.incType === 'pct' ? `+${prog.incPct} %` : `+${prog.incValue} ${weightLabel}`,
      sub: [t(`exerciseEditor.ruleSub.${prog.when === 'part' ? 'part' : 'all'}`), times > 1 ? t('exerciseEditor.ruleSub.times', { count: times }) : null].filter(Boolean).join(' · '),
    }
    : { strong: progTitle, sub: ruleShort };
  const oneRmNav = oneRm?.kind === 'fixed'
    ? {
      strong: t('exerciseEditor.oneRm.fixed'),
      // La regla entera (P24-16): cuánto, cada cuánto y qué pasa si no cumple.
      sub: oneRm.upOnSuccess > 0
        ? [t(`exerciseEditor.oneRm.${oneRm.upEvery > 1 ? 'subFixedEvery' : 'subFixedUp'}`,
          { kg: toDisplay(oneRm.kg), up: String(oneRm.upOnSuccess).replace('.', ','), unit: weightLabel, count: oneRm.upEvery }),
        oneRm.onFail ? t(`exerciseEditor.oneRm.${oneRm.onFail === 'undo' ? 'failUndo' : 'failDrop'}`).toLowerCase() : null,
        ].filter(Boolean).join(' · ')
        : t('exerciseEditor.oneRm.subFixed', { kg: toDisplay(oneRm.kg), unit: weightLabel }),
    }
    : { strong: t('exerciseEditor.oneRm.est'), sub: t('exerciseEditor.oneRm.subEst') };

  const warmupRestTxt = warmupRestSec > 0
    ? t('exerciseEditor.warmup.restShort', { s: warmupRestSec })
    : t('exerciseEditor.warmup.noTimer');
  // «Ninguno» ya lo dice todo en la ficha.
  const warmupRowSub = warmupMode === 'none'
    ? null
    : warmupMode === 'auto'
      ? t('exerciseEditor.warmup.rowAutoSub',   { sets: warmupSets, rest: warmupRestTxt })
      : t('exerciseEditor.warmup.rowCustomSub', { n: warmupCustomSteps.length, rest: warmupRestTxt });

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

  return (
    <View style={styles.container}>

      {/* ══ TARJETA DE IDENTIDAD (P16-03): volumen, regla que sube y vinculación ══ */}
      <EditorIdentityCard
        eyebrow={eyebrow}
        clientName={isClient ? clientName : undefined}
        name={def?.name ?? exConfig.exerciseId}
        line={volumeLine}
        corner={corner}
        onLayout={onCardLayout}
      >
        <View style={styles.ruleRow}>
          <View style={styles.ruleIcon}><ProgressionIcon size={13} color={th.colors.accent} /></View>
          {mode === 'prog' ? (
            <Text style={styles.ruleText}>
              <Text style={styles.ruleStrong}>{rulePieces.action}</Text>
              {rulePieces.when ? `${ruleSep}${rulePieces.when}` : ''}
            </Text>
          ) : (
            <Bold
              text={t(`exerciseEditor.cardRule.${mode === 'pct' ? 'pct' : betweenSets ? 'rpeBetween' : 'rpe'}`)}
              style={styles.ruleText} boldStyle={styles.ruleStrong}
            />
          )}
        </View>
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

      {/* ══ PROGRAMAR POR (P24-07): de qué depende el peso ═══════════════════ */}
      <View style={styles.block}>
        <Text style={styles.secLabel}>{t('exerciseEditor.programBy').toUpperCase()}</Text>
        <SegmentedControl
          options={['prog', 'pct', 'rpe'].map((id) => ({
            id, label: t(`exerciseEditor.programByOpt.${id}`), disabled: id !== 'prog' && isTime,
          }))}
          value={mode}
          onChange={changeMode}
        />
        <Text style={styles.modeHint}>{t(`exerciseEditor.programByHint.${mode}`)}</Text>
      </View>

      {/* ══ SERIES ═══════════════════════════════════════════════════════════ */}
      <View style={styles.block}>
        <Text style={styles.secLabel}>{t('exerciseEditor.sectionSeries').toUpperCase()}</Text>
        {/* Rango · Reps fijas · Tiempo (P23-01). Con Reps como progresión no hay
            rango, y el modo RPE pide reps fijas (P23-02). */}
        <SegmentedControl
          options={[
            { id: 'range', label: t('exerciseEditor.repsMode.range'), disabled: startOne || mode === 'rpe' },
            { id: 'fixed', label: t('exerciseEditor.repsMode.fixed') },
            { id: 'time',  label: t('exerciseEditor.metricTime') },
          ]}
          value={isTime ? 'time' : range ? 'range' : 'fixed'}
          onChange={selectSeries}
        />
        <RowsEditor
          rows={rows} orig={i.rows} mode={mode} rpeOn={rpeOn} timed={isTime}
          typed={!isTime && weighted} startLabel={startOne} sel={r} onSel={setSel}
          onRows={(next) => commitRows(next, measure)}
          rmFixed={mode === 'pct' && oneRm?.kind === 'fixed'}
        />
        {tooMany ? (
          <Text style={styles.warnHint}>
            {(() => {
              const s = t('exerciseEditor.rows.tooMany', { pct: numFmt(tooMany.pct), max: tooMany.max, want: tooMany.want });
              return rows.length > 1 ? t('exerciseEditor.rows.rowN', { n: tooMany.n }) + s : s.charAt(0).toUpperCase() + s.slice(1);
            })()}
          </Text>
        ) : null}
        {/* Descanso: aparte, vale para todas las filas */}
        <View style={styles.optGroup}>
          <View style={styles.stepRow}>
            <StepField boxed label={t('exerciseEditor.fieldRest')} value={restSec} onChange={setRestSec} min={30} max={300} unit="s" />
          </View>
        </View>
      </View>

      {/* ══ PRÓXIMA SESIÓN DE {CLIENTE} (solo el programa de un cliente) ═════ */}
      {isClient && !!clientName && (
        <NextPreview
          clientName={clientName}
          last={last}
          weighted={weighted}
          lines={lines}
          oneRm={rmUsed}
          atLeast={atLeast}
          why={chip?.why}
          // Sin historial, el motor no da peso (salvo % con 1RM fijo): el texto en vez de la tarjeta
          empty={refs.length || fixedRm ? null : t('exerciseEditor.next.empty', { name: clientName })}
          fix={fix}
          onFix={() => commitRows(rows.map((x, k) => (k === fix.row ? { ...x, pct: fix.pct } : x)), measure)}
          preparedText={preparedText}
          onPrepare={() => navigation.navigate('NextSession', { clientId: ownerId, templateId })}
        />
      )}

      {/* ══ PROGRAMACIÓN (P64 — maqueta link-exercises §1A) ═════════════════
          Un grupo de fichas: título = nombre de la ficha, meta = valor en
          negrita · resto en gris. Las hojas que abren no cambian. */}
      <View style={styles.block}>
        <Text style={styles.secLabel}>{t('exerciseEditor.sectionProgramming').toUpperCase()}</Text>
        <View style={styles.optGroup}>
          {mode === 'prog' && (
            <NavRow
              grouped
              icon={<ProgressionIcon size={15} color={th.colors.accent} />}
              title={t('exerciseEditor.sectionProgression')}
              strong={ruleNav.strong}
              subtitle={ruleNav.sub}
              onPress={() => setSheetOpen(true)}
            />
          )}
          {mode === 'pct' && (
            <NavRow
              grouped
              icon={<ProgressionIcon size={15} color={th.colors.accent} />}
              title={t('exerciseEditor.oneRm.title')}
              strong={oneRmNav.strong}
              subtitle={oneRmNav.sub}
              onPress={() => setOneRmOpen(true)}
            />
          )}
          {rpeOn && (
            <ToggleRow
              label={t('exerciseEditor.between.title')}
              hint={t(`exerciseEditor.between.${betweenSets ? 'on' : 'off'}`)}
              alwaysHint
              value={betweenSets}
              onChange={setBetweenSets}
            />
          )}
          {/* Escalón de peso: − / + entre 0,5 · 1 · 1,25 · 2 · 2,5 · 5; cambiado, en naranja */}
          <OptionRow
            label={t('exerciseEditor.stepRow.title')}
            hint={stepEff === libStep ? t('exerciseEditor.stepRow.lib') : t('exerciseEditor.stepRow.changed', { kg: libStep, unit: weightLabel })}
            warn={stepEff !== libStep}
            right={(
              <StepField
                boxed steps={STEP_VALUES} min={STEP_VALUES[0]} max={STEP_VALUES[STEP_VALUES.length - 1]} decimal
                unit={weightLabel} value={stepEff} changed={stepEff !== libStep}
                onChange={(v) => patchProg({ step: v === libStep ? null : v })}
              />
            )}
          />
          <NavRow
            grouped
            icon={<WarmupIcon size={15} color={th.colors.accent} />}
            title={t('exerciseEditor.warmup.title')}
            strong={t(`exerciseEditor.warmup.${warmupMode}`)}
            subtitle={warmupRowSub}
            onPress={() => setWarmupSheetOpen(true)}
          />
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
        </View>
      </View>

      {/* ══ OPCIONES (Option blocks, 176:1902 + 176:1952) ════════════════════ */}
      <Text style={styles.secLabel}>{t('exerciseEditor.sectionOptions').toUpperCase()}</Text>

      <View style={styles.optGroup}>
        {/* Marca el ejercicio como básico del día. Además de leerse de un
            vistazo en la lista de la sesión, es lo que permite que una regla de
            etapa distinga keys de accesorios (P06-stage-planner.md §5). */}
        <ToggleRow
          label={t('exerciseEditor.isKeyLabel')}
          hint={t('exerciseEditor.isKeyHint')}
          value={isKey}
          onChange={setIsKey}
        />
        {/* RPE: No · Apunta · Objetivo (D4: el segmentado en su fila). En % siempre
            se apunta; en modo RPE va en las series y no hay selector. */}
        {mode === 'rpe' ? (
          <OptionRow label={t('exerciseEditor.rpeOpt.title')} hint={t('exerciseEditor.rpeOpt.hintRpeMode')} />
        ) : (
          <View style={styles.segRow}>
            <View style={styles.segMeta}>
              <Text style={styles.optRowLabel}>{t('exerciseEditor.rpeOpt.title')}</Text>
              <Text style={styles.optRowHint}>
                {t(mode === 'pct' ? 'exerciseEditor.rpeOpt.hintPct'
                  : `exerciseEditor.rpeOpt.${rpe === 'off' ? 'hintOff' : 'hintLog'}`)}
              </Text>
            </View>
            <SegmentedControl
              options={(mode === 'pct' ? ['log'] : ['off', 'log']).map((id) => ({
                id, label: t(`exerciseEditor.rpeOpt.${id}`), disabled: id === 'off' && lockRpe,
              }))}
              value={rpe}
              onChange={setRpe}
            />
          </View>
        )}
        {hasNextExercise && (
          <ToggleRow
            label={t('exerciseEditor.supersetLabel')}
            hint={t('exerciseEditor.supersetHint')}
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
        <NoteRow
          label={t('exerciseEditor.trainerNoteLabel')}
          value={trainerNote}
          onChangeText={setTrainerNote}
          placeholder={t('exerciseEditor.trainerNotePlaceholder')}
          hint={t('exerciseEditor.trainerNoteHint')}
        />
      </View>

      {/* Vinculación entre sesiones — solo si el ejercicio existe en más sesiones */}
      {showLinking && (
        <Text style={styles.secLabel}>{t('exerciseEditor.linkLabel').toUpperCase()}</Text>
      )}
      {showLinking && (
        <View style={styles.linkCard}>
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
          <Text style={styles.optRowHint}>{t('exerciseEditor.linkHint')}</Text>
        </View>
      )}

      {/* ══ ACCIONES (no están en Figma) ═════════════════════════════════════ */}
      <View style={styles.btnRow}>
        <TouchableOpacity style={styles.substituteBtn} onPress={onSubstitute} activeOpacity={0.8}>
          <Text style={styles.substituteBtnText}>{t('exerciseEditor.substituteBtn')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} activeOpacity={0.8}>
          <Text style={styles.deleteBtnText}>{t('common.delete')}</Text>
        </TouchableOpacity>
      </View>

      {/* ══ HOJA: variante ══════════════════════════════════════════════════ */}
      <DragSheet
        visible={variantSheetOpen}
        onClose={() => setVariantSheetOpen(false)}
        title={t('variants.title')}
      >
        <VariantSheetBody
          templateId={templateId} exerciseId={exConfig.exerciseId} def={def} lib={lib}
          ident={ident} dims={dims} showUni={showUni} variant={variant} onVariant={setVariant} onIdentity={applyIdentity}
        />
      </DragSheet>

      {/* ══ HOJA: calentamiento ══════════════════════════════════════════════ */}
      <DragSheet
        visible={warmupSheetOpen}
        onClose={() => setWarmupSheetOpen(false)}
        title={t('exerciseEditor.warmup.title')}
      >
        <View style={styles.sheetBody}>
          <SegmentedControl
            options={['none', 'auto', 'custom'].map((id) => ({
              id, label: t(`exerciseEditor.warmup.${id}`),
            }))}
            value={warmupMode}
            onChange={setWarmupMode}
          />

          {warmupMode === 'auto' && (
            <View style={{ gap: spacing.sm }}>
              <StepField
                horizontal
                label={t('exerciseEditor.warmup.setsLabel')}
                value={warmupSets}
                onChange={setWarmupSets}
                min={1}
                max={4}
              />
              <Text style={styles.hint}>{warmupRampHint}</Text>
            </View>
          )}

          {warmupMode === 'custom' && (
            <View style={{ gap: spacing.sm }}>
              {warmupCustomSteps.map((step, idx) => (
                <WarmupStepRow
                  key={idx}
                  index={idx}
                  step={step}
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
            <View style={{ gap: spacing.sm }}>
              <StepField
                horizontal unit="s"
                label={t('exerciseEditor.warmup.restLabel')}
                value={warmupRestSec}
                onChange={setWarmupRestSec}
                min={0}
                max={180}
              />
              {warmupRestSec === 0 && (
                <Text style={styles.hint}>{t('exerciseEditor.warmup.noTimer')}</Text>
              )}
            </View>
          )}
        </View>
      </DragSheet>

      {/* ══ HOJA: tempo ══════════════════════════════════════════════════════ */}
      <DragSheet
        visible={tempoSheetOpen}
        onClose={() => setTempoSheetOpen(false)}
        title={t('exerciseEditor.tempoLabel')}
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

      {/* ══ HOJA: configuración de la progresión ═════════════════════════════ */}
      <DragSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        title={t('exerciseEditor.sectionProgression')}
        // Alto fijo: elegir «Qué sube» abre y cierra bloques y la hoja no debe saltar.
        tall
        doneLabel={t('common.accept')}
      >
        <ProgressionSheet
          name={def?.name ?? exConfig.exerciseId}
          prog={prog}
          ctx={ctx}
          minReps={loOf(rows[0].target)}
          maxReps={hiOf(rows[0].target)}
          minTime={loOf(rows[0].target)}
          maxTime={hiOf(rows[0].target)}
          onPatch={patchProg}
          oneRm={weighted && rmUsed > 0 ? { kg: rmUsed, prefix: rmPrefix } : null}
        />
      </DragSheet>

      {/* ══ HOJA: 1RM de referencia (modo %) ═════════════════════════════════ */}
      <DragSheet
        visible={oneRmOpen}
        onClose={() => setOneRmOpen(false)}
        title={t('exerciseEditor.oneRm.title')}
        doneLabel={t('common.accept')}
      >
        <OneRmSheet
          oneRm={oneRm}
          step={stepEff}
          start={e1rm > 0 ? Math.round(e1rm / stepEff) * stepEff : null}
          onChange={setOneRm}
        />
      </DragSheet>

    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const makeStyles = (th) => StyleSheet.create({

  // Frame raíz (123:1511): padding `space/lg`, gap `space/md`. El padding
  // superior lo pone la cabecera del modal, que vive en SessionEditorScreen.
  container: {
    paddingHorizontal: spacing.lg,
    // El mismo aire bajo la cabecera que el editor de sesión (`scrollContent`).
    paddingTop:        spacing.md,
    paddingBottom:     spacing.xxl + spacing.lg,
    gap:               spacing.md,
  },

  // Cada "Bloque" del mock: etiqueta de sección + su contenido, gap `space/md`.
  block: { gap: spacing.md },

  // ── Tarjeta de identidad: regla de progresión y vinculado (P16-03) ────────
  ruleRow:    { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm2 },
  ruleIcon:   { marginTop: 3 },
  ruleText:   { ...textStyles.label, color: th.tint.accent50, lineHeight: 17, flex: 1 },
  ruleStrong: { ...textStyles.labelStrong, color: th.colors.accent },
  linkedRow:  { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  linkedText: { ...textStyles.labelStrong, color: th.colors.text, flex: 1 },
  linkedHint: { ...textStyles.label, color: th.colors.mutedLight },

  // Título de grupo dentro de una hoja: el mismo tratamiento que `secLabel`, sin
  // su aire de arriba (en la hoja ya lo da el gap).
  groupCaption: { ...textStyles.caps, color: th.colors.mutedLight },
  variantHint:  { marginTop: spacing.md },

  // ── Etiquetas de sección (123:1635) ───────────────────────────────────────
  secLabel: {
    ...textStyles.caps,
    color:      th.colors.mutedLight,
    paddingTop: spacing.md,
  },


  hint: { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  // La línea gris bajo «Programar por»: 12 en la maqueta (P24-07).
  // Pegada al segmentado (21-dic, usuario): el `gap` del bloque la separaba de más.
  modeHint: { ...textStyles.label, color: th.colors.mutedLight, marginTop: -spacing.sm },
  // Aviso de fiabilidad de Por esfuerzo: el naranja de `optRowWarn` (EditorRows).
  warnHint: { ...textStyles.body, color: th.colors.orange, lineHeight: lh(textStyles.body.fontSize, LINE.row) },

  // NavRow/OptionRow/ToggleRow/NoteRow viven en `ui/EditorRows.jsx` (compartidos
  // con el alta de ejercicio). `optRowLabel`/`optRowHint` se quedan aquí: se
  // reutilizan sueltos fuera de esos componentes (hint de vinculación, fila de
  // incremento mínimo).
  optRowLabel: { ...textStyles.bodyStrong, color: th.colors.text },
  optRowHint:  { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },

  // El contenedor recorta: por eso las filas solo llevan `radius/xxs` y las
  // esquinas exteriores salen del clip, igual que en Figma.
  optGroup: {
    borderRadius: th.radius.md,
    overflow:     'hidden',
    gap:          spacing.xs,
  },
  // Fila de Volumen dentro de `optGroup`: el `surface` que la celda del
  // contador necesita debajo (StepField `flat`).
  stepRow: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.xxs,
    minHeight:         GROUPED_ROW_H,
    paddingHorizontal: spacing.lg,
    justifyContent:    'center',
  },

  // Una opción con su segmentado en su propia fila bajo el título (D4).
  segRow: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.xxs,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.md,
    gap:               spacing.md,
  },
  segMeta: { gap: spacing.xs },

  tempoValueRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  tempoValue:    { ...textStyles.bodyStrong, color: th.colors.mutedLight },

  // ── Vinculación (Option blocks / Vinculacion, 176:1952) ───────────────────
  linkCard: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.md,
    gap:               spacing.sm,
  },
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
  deleteBtnText: { ...textStyles.button, color: th.tint.red50 },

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
  sheetBody: { gap: spacing.lg, paddingBottom: spacing.sm },
});
