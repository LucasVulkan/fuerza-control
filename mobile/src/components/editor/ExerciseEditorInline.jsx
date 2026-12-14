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
import { useStore } from '../../../store/useStore';
import { DEFAULT_TARGET, progressionRule } from '../../utils/progression';
import {
  initProgForm, patchProgForm, buildProgression, isEffort as isEffortForm, needsRpe,
} from '../../utils/progressionForm';
import { MAX_RELIABLE_REPS } from '../../utils/oneRm';
import { exerciseLinkGroups, exerciseInstanceCount } from '../../utils/exerciseLinks';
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
import ProgressionSheet from './ProgressionSheet';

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

// ─── ExerciseEditorInline ─────────────────────────────────────────────────────

// Editor state derived from an exConfig — used at mount and to re-sync after
// joining a link group (which may adopt the group's config).
function computeInitial(exConfig, def) {
  // `def.inputType`: un ejercicio propio de Tiempo lo trae del alta (P65).
  const initInputType = exConfig.inputType ?? def?.inputType ?? (
    (exConfig.progressionModel ?? def?.progressionModel) === 'time_progression' ? 'time' : 'weight_reps'
  );
  const initMetric = initInputType === 'time' || initInputType === 'weight_time' ? 'time' : 'reps';

  const sets    = exConfig.sets    ?? 3;
  const minReps = exConfig.minReps ?? def?.minReps ?? DEFAULT_TARGET.minReps;
  const maxReps = exConfig.maxReps ?? def?.maxReps ?? DEFAULT_TARGET.maxReps;
  const minTime = exConfig.minTime ?? def?.minTime ?? DEFAULT_TARGET.minTime;
  const maxTime = exConfig.maxTime ?? def?.maxTime ?? DEFAULT_TARGET.maxTime;
  // «Rango» o «Reps fijas» se deduce de lo guardado (§5.1); con Reps y Tiempo
  // no hay rango, solo un inicio (§4.4).
  const range = minReps !== maxReps;
  const ctx = { def, sets, metric: initMetric, range };
  const prog = initProgForm(exConfig, def, ctx);
  const startReps = prog.up === 'reps' && initMetric === 'reps';
  const startTime = prog.up === 'time' && initMetric === 'time';

  const w = exConfig.warmup ?? null;

  return {
    sets,
    restSec:        exConfig.restSec      ?? 90,
    minReps,
    maxReps:        startReps ? minReps : maxReps,
    minTime,
    maxTime:        startTime ? minTime : maxTime,
    repsMode:       range && !startReps ? 'range' : 'fixed',
    metric:         initMetric,
    isKey:          exConfig.isKey        ?? false,
    variant:        exConfig.variant      ?? null,
    tempo:          exConfig.tempo        ?? '',
    trainerNote:    exConfig.trainerNote  ?? '',
    // Lo que pide la progresión se enciende solo (§5.4).
    trackRpe:       (exConfig.trackRpe ?? false) || needsRpe(prog, ctx),
    prog,
    dropset:        exConfig.dropset ?? false,
    supersetWithNext: exConfig.supersetWithNext ?? false,
    warmupMode:        w ? w.mode : 'none',
    warmupSets:        w?.mode === 'auto' ? w.sets : 2,
    warmupCustomSteps: w?.mode === 'custom' ? w.steps : [{ pct: 50, reps: 8 }],
    warmupRestSec:     w?.restSec ?? 60,
  };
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
  const { t }                  = useTranslation();
  const { label: weightLabel } = useWeightUnit();
  const updateExerciseParams   = useStore((s) => s.updateExerciseParams);
  const setExerciseLinkGroup   = useStore((s) => s.setExerciseLinkGroup);
  const programs               = useStore((s) => s.programs);
  const sessionTemplatesAll    = useStore((s) => s.sessionTemplates);
  const exerciseLibrary        = useStore((s) => s.exerciseLibrary);
  const customExercises        = useStore((s) => s.customExercises);
  const identityCheck          = useStore((s) => s.identityCheck);
  const changeExerciseIdentity = useStore((s) => s.changeExerciseIdentity);
  const showToast              = useStore((s) => s.showToast);
  const lib = useMemo(() => ({ ...exerciseLibrary, ...customExercises }), [exerciseLibrary, customExercises]);

  const initialRef = useRef(computeInitial(exConfig, def));

  const i = initialRef.current;

  const [sets,           setSets]           = useState(i.sets);
  const [restSec,        setRestSec]        = useState(i.restSec);
  const [minReps,        setMinReps]        = useState(i.minReps);
  const [maxReps,        setMaxReps]        = useState(i.maxReps);
  const [minTime,        setMinTime]        = useState(i.minTime);
  const [maxTime,        setMaxTime]        = useState(i.maxTime);
  const [metric,         setMetric]         = useState(i.metric);
  const [isKey,          setIsKey]          = useState(i.isKey);
  const [variant,        setVariant]        = useState(i.variant);
  const [tempo,          setTempo]          = useState(i.tempo);
  const [trainerNote,    setTrainerNote]    = useState(i.trainerNote);
  const [repsMode,       setRepsMode]       = useState(i.repsMode);
  const [trackRpe,       setTrackRpe]       = useState(i.trackRpe);
  const [prog,           setProg]           = useState(i.prog);
  const [dropset,        setDropset]        = useState(i.dropset);
  const [supersetWithNext, setSupersetWithNext] = useState(i.supersetWithNext);
  const [warmupMode,        setWarmupMode]        = useState(i.warmupMode);
  const [warmupSets,        setWarmupSets]        = useState(i.warmupSets);
  const [warmupCustomSteps, setWarmupCustomSteps] = useState(i.warmupCustomSteps);
  const [warmupRestSec,     setWarmupRestSec]     = useState(i.warmupRestSec);
  const [sheetOpen,       setSheetOpen]       = useState(false);
  const [warmupSheetOpen, setWarmupSheetOpen] = useState(false);
  const [tempoSheetOpen,  setTempoSheetOpen]  = useState(false);
  const [variantSheetOpen, setVariantSheetOpen] = useState(false);

  const stateRef  = useRef(null);
  const dirtyRef  = useRef(false);
  const timerRef  = useRef(null);
  const updateRef = useRef(updateExerciseParams);
  useEffect(() => { updateRef.current = updateExerciseParams; }, [updateExerciseParams]);

  stateRef.current = {
    sets, restSec, minReps, maxReps, minTime, maxTime, metric, repsMode, isKey, variant, tempo, trainerNote,
    trackRpe, prog,
    dropset, supersetWithNext,
    warmupMode, warmupSets, warmupCustomSteps, warmupRestSec,
  };

  const stageHold = exConfig.progression?.hold ?? null;
  // Lo que se escribe en el store a partir del estado del editor: la
  // configuración entera y normalizada (`hold`: el de la etapa, ver abajo).
  const buildUpdates = useCallback((s, hold) => {
    const isTimeMode = s.metric === 'time';
    const inputType  = s.metric === 'time' ? 'weight_time' : 'weight_reps';
    const pctx = { def, sets: s.sets, metric: s.metric, range: s.repsMode === 'range' };
    const { progression, weightStep, progressionModel } = buildProgression(s.prog, pctx);
    const warmup = s.warmupMode === 'auto'
      ? { mode: 'auto', sets: s.warmupSets, restSec: s.warmupRestSec }
      : s.warmupMode === 'custom'
        ? { mode: 'custom', steps: s.warmupCustomSteps, restSec: s.warmupRestSec }
        : null;

    const updates = {
      sets: s.sets, restSec: s.restSec, inputType,
      isKey:        s.isKey,
      // Solo informa (P09-exercise-variants.md §2.3); vacía se guarda null. Un
      // ejercicio aparte conserva su variante fija: es lo que permite deshacerlo.
      variant:      def?.derived?.variant ?? cleanVariant(s.variant, def) ?? null,
      tempo:        s.tempo.trim() || null,
      trainerNote:  s.trainerNote.trim() || null,
      // Lo que pide la progresión (Por esfuerzo, RPE máx.) se guarda encendido (§5.4).
      trackRpe:     s.trackRpe || needsRpe(s.prog, pctx),
      dropset:      s.dropset || null,
      supersetWithNext: s.supersetWithNext || null,
      warmup,
      progressionModel,
      // `hold` lo escribe la etapa (applyRx), no la hoja: sin él, tocar un
      // ejercicio de una etapa de descarga cancelaba la descarga.
      progression: hold ? { ...progression, hold } : progression,
      // Solo si difiere del escalón de la librería (§5.5); null lo deja a ella.
      weightStep,
    };

    // Reps y Tiempo piden un solo valor de inicio, y Por esfuerzo reps fijas
    // (§5.1): min = max.
    const oneReps = s.repsMode === 'fixed' || progression.type === 'reps' || progression.type === 'effort';
    if (isTimeMode) {
      updates.minTime = s.minTime; updates.maxTime = progression.type === 'time' ? s.minTime : s.maxTime;
      updates.minReps = null;      updates.maxReps = null;
    } else {
      updates.minReps = s.minReps; updates.maxReps = oneReps ? s.minReps : s.maxReps;
    }
    return updates;
  }, [def]);

  const commitValues = useCallback((s) => {
    const updates = buildUpdates(s, stageHold);
    // De vuelta a como estaba al entrar en el editor (P16-01): se escribe lo
    // original tal cual, no su versión normalizada (`tempo: null`, `inputType`…
    // que antes no estaban), para que el borrador no cuente como cambiado.
    const orig = useStore.getState().ui._editorDraft?.snapshot.templates[templateId]
      ?.exercises?.find((e) => e.exerciseId === exConfig.exerciseId);
    if (orig && deepEqual(updates, buildUpdates(computeInitial(orig, def), orig.progression?.hold ?? null))) {
      for (const k of Object.keys(updates)) updates[k] = orig[k];
    }
    updateRef.current(templateId, exConfig.exerciseId, updates);
  }, [templateId, exConfig.exerciseId, stageHold, def, buildUpdates]);

  const isFirstRender = useRef(true);
  useEffect(() => {
    if (isFirstRender.current) { isFirstRender.current = false; return; }
    dirtyRef.current = true;
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => { commitValues(stateRef.current); }, 400);
    return () => clearTimeout(timerRef.current);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sets, restSec, minReps, maxReps, minTime, maxTime, metric, repsMode, isKey, variant, tempo, trainerNote,
      trackRpe, prog, dropset,
      supersetWithNext, warmupMode, warmupSets, warmupCustomSteps, warmupRestSec]);

  useEffect(() => {
    return () => {
      if (dirtyRef.current) { clearTimeout(timerRef.current); commitValues(stateRef.current); }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Cross-session linking ───────────────────────────────────────────────────
  const getTpl       = (tid) => sessionTemplatesAll[tid];
  const ownerProgram = programs[getTpl(templateId)?.programId];
  const linkGroups   = exerciseLinkGroups(ownerProgram, exConfig.exerciseId, getTpl);
  const showLinking  = exerciseInstanceCount(ownerProgram, exConfig.exerciseId, getTpl) > 1;
  const currentGroup = exConfig.linkGroup ?? null;

  function applyValues(v) {
    setSets(v.sets);           setRestSec(v.restSec);
    setMinReps(v.minReps);     setMaxReps(v.maxReps);
    setMinTime(v.minTime);     setMaxTime(v.maxTime);
    setMetric(v.metric);       setRepsMode(v.repsMode);   setTempo(v.tempo);
    setVariant(v.variant);
    setIsKey(v.isKey);
    setTrainerNote(v.trainerNote);
    setTrackRpe(v.trackRpe);   setProg(v.prog);
    setDropset(v.dropset);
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

  const isTime = metric === 'time';

  // ── Progresión: lo que se ofrece sale de `progressionForm` (§5.3) ───────────
  const ctx = { def, sets, metric, range: repsMode === 'range' };
  // Un cambio deja el estado coherente de una vez, sin pasar por un render a
  // medias: lo que deja de valer vuelve al primero válido (§5.3), Registrar RPE
  // se enciende si la progresión lo pide (§5.4) y Reps o Tiempo piden un solo
  // valor de inicio, el mínimo del rango (§5.1).
  function settle(next, c) {
    setProg(next);
    if (needsRpe(next, c)) setTrackRpe(true);
    if (next.up === 'reps' && c.metric === 'reps') { setMaxReps(minReps); setRepsMode('fixed'); }
    if (next.up === 'time' && c.metric === 'time') setMaxTime(minTime);
  }
  const patchProg = (patch) => {
    // Por esfuerzo pide reps fijas: con Rango se pasa sola, en el mismo cambio (P23-02).
    const c = patch.how === 'effort' && ctx.range ? { ...ctx, range: false } : ctx;
    if (c !== ctx) { setMaxReps(minReps); setRepsMode('fixed'); }
    settle(patchProgForm(prog, patch, c), c);
  };
  // Volumen puede dejar sin valer lo elegido: menos series, otra medida, un Rango.
  function changeVolume(over, apply) {
    const c = { ...ctx, ...over };
    apply();
    settle(patchProgForm(prog, {}, c), c);
  }
  const effort    = isEffortForm(prog, ctx);
  const lockRpe   = needsRpe(prog, ctx);
  const assist    = def?.progressionDirection === 'decrease';
  // Reps y Tiempo piden un solo valor de inicio, no un rango (§5.1).
  const startReps = prog.up === 'reps' && !isTime;
  const startTime = prog.up === 'time' && isTime;

  const effortRir = 10 - prog.targetRpe;
  // Misma regla que el motor: pasado MAX_RELIABLE_REPS no calcula (§2.3).
  const effortUnreliable = effort && minReps + effortRir >= MAX_RELIABLE_REPS;
  const effortWarn = effortUnreliable ? (
    <Text style={styles.warnHint}>{t('exerciseEditor.effortUnreliable', { max: MAX_RELIABLE_REPS })}</Text>
  ) : null;

  // Rango y Reps fijas; desde Tiempo pasan también a reps, todo en un solo
  // cambio para que `settle` vea el estado coherente (P23-01).
  function selectRepsMode(m) {
    changeVolume({ metric: 'reps', range: m === 'range' }, () => {
      setMetric('reps');
      setMaxReps(m === 'fixed' ? minReps : Math.min(50, minReps + 4));
      setRepsMode(m);
    });
  }

  // ── Live summary ────────────────────────────────────────────────────────────
  const rangeTxt = isTime
    ? `${minTime === maxTime ? minTime : `${minTime}–${maxTime}`} s`
    : effort
      ? t('exerciseEditor.effortVolume', { reps: minReps, rpe: prog.targetRpe })
      : `${minReps === maxReps ? minReps : `${minReps}–${maxReps}`} reps`;
  // El calentamiento abre la prescripción, así que va delante: "C×2 · 3 × 8–12…".
  const warmupCount = warmupMode === 'auto'
    ? warmupSets
    : warmupMode === 'custom' ? warmupCustomSteps.length : 0;
  const volumeLine = [
    warmupCount > 0 ? t('exerciseEditor.warmup.summaryCount', { n: warmupCount }) : null,
    `${sets} × ${rangeTxt}`,
    t('exerciseEditor.restSummary', { s: restSec }),
    dropset ? t('exerciseEditor.dropsetSummary') : null,
  ].filter(Boolean).join(' · ');

  // La frase de la regla sale del mismo motor que decide (§5.2): la tarjeta, la
  // fila y la hoja dicen lo mismo.
  // `inputType` de ahora: con otra medida elegida y sin guardar, la frase
  // seguiría hablando de reps (P61).
  const ruleCfg = { ...exConfig, sets, minReps, maxReps, minTime, maxTime, inputType: isTime ? 'weight_time' : 'weight_reps', ...buildProgression(prog, ctx) };
  // La tarjeta dice solo cuándo sube (P16-03, D10): `parts` ya no trae la cola «baja si…».
  const rulePieces = progressionRule(ruleCfg, def, t, weightLabel, { parts: true });
  const ruleSep    = rulePieces.when && rulePieces.when[0] === rulePieces.when[0].toUpperCase() ? ' · ' : ' ';
  // La ficha de PROGRAMACIÓN tiene una línea: la frase entera ya está en la tarjeta.
  const ruleShort = progressionRule(ruleCfg, def, t, weightLabel, { short: true });
  const progTitle = prog.up === 'none'
    ? t('exerciseEditor.progTitle.none')
    : effort
      ? t('exerciseEditor.progTitle.effort')
      : t(`exerciseEditor.progTitle.${prog.up === 'weight' ? (assist ? 'assist' : 'weight') : prog.up}`);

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
  const ident   = decompose(exConfig.exerciseId, lib);
  const rootDef = lib[ident.root];
  const apartOn = !!ident.variant;
  const showUni = !ident.natural && (ident.uni || canBeUnilateral(rootDef, lib));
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
  const uniCheck    = showUni ? identityCheck(templateId, exConfig.exerciseId, uniTarget) : null;
  const apartCheck  = apartOn || chosen ? identityCheck(templateId, exConfig.exerciseId, apartTarget) : null;
  const showApart   = dims.length > 0 || apartOn;
  const blockedHint = (check) => t(check.linked ? 'variants.blockedLinked' : 'variants.blocked', { name: check.name });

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
        name={def?.name ?? exConfig.exerciseId}
        line={volumeLine}
        corner={corner}
        onLayout={onCardLayout}
      >
        <View style={styles.ruleRow}>
          <View style={styles.ruleIcon}><ProgressionIcon size={13} color={th.colors.accent} /></View>
          <Text style={styles.ruleText}>
            <Text style={styles.ruleStrong}>{rulePieces.action}</Text>
            {rulePieces.when ? `${ruleSep}${rulePieces.when}` : ''}
          </Text>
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

      {/* ══ VOLUMEN ══════════════════════════════════════════════════════════ */}
      <View style={styles.block}>
        <Text style={styles.secLabel}>{t('exerciseEditor.sectionVolume').toUpperCase()}</Text>
        {/* Rango · Reps fijas · Tiempo (P23-01). Con Reps como progresión no hay
            rango: el campo de abajo es solo el inicio. */}
        <SegmentedControl
          options={[
            { id: 'range', label: t('exerciseEditor.repsMode.range'), disabled: startReps },
            { id: 'fixed', label: t('exerciseEditor.repsMode.fixed') },
            { id: 'time',  label: t('exerciseEditor.metricTime') },
          ]}
          value={isTime ? 'time' : repsMode}
          onChange={(m) => (m === 'time' ? changeVolume({ metric: 'time' }, () => setMetric('time')) : selectRepsMode(m))}
        />

        <View style={styles.optGroup}>
          <View style={styles.stepRow}>
            <StepField horizontal flat label={t('exerciseEditor.fieldSets')} value={sets} onChange={(v) => changeVolume({ sets: v }, () => setSets(v))} min={1} max={8} />
          </View>

          {startTime ? (
            <View style={styles.stepRow}>
              <StepField horizontal flat label={t('exerciseEditor.fieldStartTime')} value={minTime} onChange={(v) => { setMinTime(v); setMaxTime(v); }} min={5} max={300} unit="s" />
            </View>
          ) : isTime ? (
            <>
              <View style={styles.stepRow}>
                <StepField horizontal flat label={t('exerciseEditor.fieldMinTime')} value={minTime} onChange={(v) => { setMinTime(v); if (v > maxTime) setMaxTime(v); }} min={5} max={300} unit="s" />
              </View>
              <View style={styles.stepRow}>
                <StepField horizontal flat label={t('exerciseEditor.fieldMaxTime')} value={maxTime} onChange={(v) => { setMaxTime(v); if (v < minTime) setMinTime(v); }} min={5} max={300} unit="s" />
              </View>
            </>
          ) : startReps || repsMode === 'fixed' ? (
            <View style={styles.stepRow}>
              <StepField horizontal flat label={t(startReps ? 'exerciseEditor.fieldStartReps' : 'exerciseEditor.fieldFixedReps')} value={minReps} onChange={(v) => { setMinReps(v); setMaxReps(v); }} min={1} max={50} />
            </View>
          ) : (
            <>
              <View style={styles.stepRow}>
                <StepField horizontal flat label={t('exerciseEditor.fieldMinReps')} value={minReps} onChange={(v) => { setMinReps(v); if (v > maxReps) setMaxReps(v); }} min={1} max={50} />
              </View>
              <View style={styles.stepRow}>
                <StepField horizontal flat label={t('exerciseEditor.fieldMaxReps')} value={maxReps} onChange={(v) => { setMaxReps(v); if (v < minReps) setMinReps(v); }} min={1} max={50} />
              </View>
            </>
          )}

          <View style={styles.stepRow}>
            <StepField horizontal flat label={t('exerciseEditor.fieldRest')} value={restSec} onChange={setRestSec} min={30} max={300} unit="s" />
          </View>
        </View>
        {effortWarn}
      </View>

      {/* ══ PROGRAMACIÓN (P64 — maqueta link-exercises §1A) ═════════════════
          Un grupo de fichas: título = nombre de la ficha, meta = valor en
          negrita · resto en gris. Las hojas que abren no cambian. */}
      <View style={styles.block}>
        <Text style={styles.secLabel}>{t('exerciseEditor.sectionProgramming').toUpperCase()}</Text>
        <View style={styles.optGroup}>
          <NavRow
            grouped
            icon={<ProgressionIcon size={15} color={th.colors.accent} />}
            title={t('exerciseEditor.sectionProgression')}
            strong={progTitle}
            subtitle={ruleShort}
            onPress={() => setSheetOpen(true)}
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
        <ToggleRow
          label={t('exerciseEditor.trackRpeLabel')}
          value={trackRpe || lockRpe}
          disabled={lockRpe}
          alwaysHint={lockRpe}
          hint={lockRpe ? t('exerciseEditor.trackRpeLocked') : undefined}
          onChange={setTrackRpe}
        />
        {!isTime && (
          <ToggleRow
            label={t('exerciseEditor.dropsetLabel')}
            hint={t('exerciseEditor.dropsetHint')}
            value={dropset}
            onChange={setDropset}
          />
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
                <VariantPicker def={def} value={variant} onChange={setVariant} />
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
                      onChange={() => applyIdentity(uniTarget)}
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
                      onChange={() => applyIdentity(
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
          minReps={minReps}
          maxReps={maxReps}
          minTime={minTime}
          maxTime={maxTime}
          onPatch={patchProg}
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
