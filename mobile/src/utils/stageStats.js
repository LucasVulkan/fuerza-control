/**
 * Cifras de UNA etapa, sacadas de su plantilla: lo que pintan las tarjetas de
 * etapa y el panel de cifras del editor de programa, y el planificador.
 * Spec: `docs/specs/P14-editor-etapas.md` §5.1.
 *
 * Todo es lo PREVISTO por la plantilla, no lo hecho: las sesiones de una etapa
 * son las de una semana (P08-weeks-model.md §0.4), así que «por semana» es una
 * vuelta a sus sesiones.
 */

import { resolveRx } from './rx';
import { loOf, hiOf } from './editorRows';
import { sessionStats } from './sessionStats';
import { plannedSetsByGroup } from './trainingLoad';

const stageTemplates = (stage, sessionTemplates) =>
  (stage?.days ?? []).map(({ sessionTemplateId }) => sessionTemplates?.[sessionTemplateId]);

/**
 * El tramo de semanas de cada etapa en el calendario previsto: `{ from, to }`
 * (semanas 1-based, `to` null si es sin límite). Usa las `durationWeeks`
 * previstas, no las alargadas del cliente. Después de una sin límite ya no hay
 * calendario: esas etapas dan `null` y se pinta su duración.
 */
export function stageWeekRanges(stages) {
  let start = 1;
  let open  = false;
  return (stages ?? []).map((s) => {
    if (open) return null;
    if (s.durationWeeks == null) { open = true; return { from: start, to: null }; }
    const range = { from: start, to: start + s.durationWeeks - 1 };
    start += s.durationWeeks;
    return range;
  });
}

/** Etapa de descarga: se pinta en azul (P14 §3.3). */
export const isDeload = (stage) => stage?.rx?.progressionHold === 'deload';

/**
 * El tramo de una etapa en palabras: «sem 5-8», «sem 12», «sem 13+», o su
 * duración («4 sem») si va detrás de una sin límite. `range` es su entrada de
 * `stageWeekRanges`. Lo comparten el editor y el tab Programa.
 */
export function stageRangeLabel(stage, range, t) {
  if (!range) return stage.durationWeeks == null ? t('editor.weeksOpen') : t('editor.stageRangeWeeks', { n: stage.durationWeeks });
  if (range.to == null) return t('editor.stageRangeOpen', { from: range.from });
  if (range.to === range.from) return t('editor.stageRangeOne', { from: range.from });
  return t('editor.stageRange', { from: range.from, to: range.to });
}

/**
 * El volumen de una etapa: lo mismo que la tarjeta de sesión del editor dice de
 * una sesión, sumado a las de la etapa.
 */
export function stageVolume(stage, sessionTemplates, allExercises) {
  return stageTemplates(stage, sessionTemplates).reduce((acc, tpl) => {
    const st = sessionStats(tpl, allExercises);
    return { sessions: acc.sessions + 1, exercises: acc.exercises + st.exercises, sets: acc.sets + st.sets };
  }, { sessions: 0, exercises: 0, sets: 0 });
}

/**
 * El rango medio de repeticiones de los ejercicios principales (`isKey`):
 * media de los mínimos y de los máximos de su primera fila, redondeadas. Los de
 * tiempo no cuentan. `null` si la etapa no tiene principales.
 */
export function stageKeyReps(stage, sessionTemplates, allExercises = {}) {
  const keys = stageTemplates(stage, sessionTemplates)
    .flatMap((tpl) => tpl?.exercises ?? [])
    .filter((ex) => ex.isKey)
    .map((ex) => resolveRx(ex, allExercises[ex.exerciseId]))
    .filter((rx) => rx.measure === 'reps');
  if (!keys.length) return null;
  // El objetivo de la primera fila de cada uno.
  const mean = (f) => Math.round(keys.reduce((a, rx) => a + f(rx.rows[0].target), 0) / keys.length);
  return { lo: mean(loOf), hi: mean(hiOf) };
}

/** Minutos por sesión: la media de `sessionStats().minutes` de sus sesiones. 0 sin sesiones. */
export function stageMinutes(stage, sessionTemplates, allExercises) {
  const tpls = stageTemplates(stage, sessionTemplates);
  if (!tpls.length) return 0;
  return Math.round(tpls.reduce((a, tpl) => a + sessionStats(tpl, allExercises).minutes, 0) / tpls.length);
}

/** Series previstas por semana y grupo muscular, `[{ group, sets }]` de más a menos. */
export function stageSetsByGroup(stage, sessionTemplates, allExercises) {
  return plannedSetsByGroup(stageTemplates(stage, sessionTemplates).filter(Boolean), allExercises);
}

/**
 * Índice de la etapa de la que salió (`derivedFromStageId`, lo pone crear con
 * regla), o `null`: hecha a mano, duplicada, o su base ya no existe.
 */
export function stageBaseIdx(stages, idx) {
  const from = stages?.[idx]?.derivedFromStageId;
  if (!from) return null;
  const i = stages.findIndex((s) => s.id === from);
  return i < 0 ? null : i;
}
