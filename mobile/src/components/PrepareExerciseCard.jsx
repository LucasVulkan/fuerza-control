/**
 * PrepareExerciseCard — un ejercicio de «Preparar» (P24-08, §12): tarjeta
 * plegable. Cerrada, nombre + resumen + etiqueta (↑ sube / = repite /
 * personalizado); abierta, las filas, «Próxima sesión» (el mismo bloque que el
 * editor, D6), volver a la progresión, «Programado por» y Sustituir / Nota.
 *
 * Todo lo que se cambia es el PARCHE de ese ejercicio (`onWrite(entry)` =
 * `setOverrideTarget`): por fila, solo lo cambiado respecto al programa. El
 * editor de ejercicio lee la misma entrada.
 */
import { useState, useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './ui/Text';
import RowsEditor, { Chevron } from './editor/RowsEditor';
import NextSessionBlock from './editor/NextSessionBlock';
import { collapseOut, FOLD_MS } from './ui/collapseOut';
import { resolveRx } from '../utils/rx';
import { progressionChip } from '../utils/progression';
import { workingRm } from '../utils/oneRm';
import { recentExerciseRefs } from '../utils/exerciseLinks';
import { isPrepared } from '../utils/sessionOverride';
import { nextCheck, nextKgs, cleanRows, loOf } from '../utils/editorRows';
import { patchRows, prepTag, summaryRows } from '../utils/prepare';
import { useWeightUnit } from '../hooks/useWeightUnit';
import { spacing, textStyles, withOpacity } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

export default function PrepareExerciseCard({
  exConfig, def, replaceDef, clientName, log, program, templateId, getTemplate, entry, now,
  open, onToggle, onWrite, onSubstitute,
}) {
  const { t, i18n } = useTranslation();
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { label: unit, toDisplay } = useWeightUnit();
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const kgTxt = (kg) => `${num(toDisplay(kg))} ${unit}`;

  const [sel, setSel] = useState(0);              // la fila abierta de la tabla
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(entry?.note ?? '');

  // El programa y el programa + lo preparado (la última capa, P24-06).
  const base = resolveRx(exConfig, def).rows;
  const rx = resolveRx(exConfig, def, { patch: entry });
  const rows = rx.rows;
  const { mode, measure } = rx;
  const timed = measure === 'time';
  const rpeOn = mode === 'rpe' || rx.rpe === 'target';
  const open1 = Math.min(sel, rows.length - 1);   // −1: todas cerradas (P24-17)
  const r = Math.max(0, open1);
  const live = rx.patchDropped ? { ...entry, rows: undefined } : entry;   // lo descartado no cuenta

  // Última vez, lo recomendado (con las filas ya cambiadas: cambiar reps no mueve el peso) y 1RM.
  // Solo los entrenos con este ejercicio, una vez (cada toque repinta todas las tarjetas).
  const exLog = useMemo(() => (log ?? []).filter((e) => e.exercises?.some((x) => x.exerciseId === exConfig.exerciseId)), [log, exConfig.exerciseId]);
  const refs = recentExerciseRefs({ workoutLog: exLog, program, templateId, exConfig, getTemplate }, 3);
  const lastEx = refs[0]?.exercise ?? null;
  const exNow = { ...exConfig, rows: cleanRows(rows, { mode, rpe: rx.rpe, measure }) };
  const chip = refs.length || mode === 'pct' ? progressionChip(exNow, def, refs.map((x) => x.exercise), t, { logs: exLog, at: now }) : null;
  const wrm = useMemo(() => workingRm(exLog, exConfig.exerciseId, now), [exLog, exConfig.exerciseId, now]);
  const e1rm = wrm.e1rm;
  // Sin RPE apuntado el 1RM es una cota baja (P24-15 §18.4); el fijo del entrenador es exacto.
  const atLeast = !wrm.exact && !(mode === 'pct' && rx.oneRm?.kind === 'fixed');
  const { lastKgs, recKgs } = nextKgs(rows, lastEx?.sets, chip?.rows);
  const pins = rows.map((_, k) => rx.prepared?.[k]?.kg ?? null);
  const kgs = rows.map((_, k) => pins[k] ?? recKgs[k] ?? lastKgs[k]);
  const step = rx.weightStep;
  const recKg = recKgs[r];
  const curKg = kgs[r];
  const check = lastEx && !timed && curKg > 0
    ? nextCheck({ e1rm, kg: curKg, reps: loOf(rows[r].target), want: rpeOn ? rows[r].rpe : null, step, atLeast })
    : null;

  // Escribir = el parche de este ejercicio. Peso fijado igual a lo recomendado = sin fijar.
  const write = (next) => { const p = patchRows(next, base); onWrite({ rows: p.rows, base: p.base }); };
  const pinKg = (kg) => write(rows.map((x, k) => (k === r ? { ...x, kg: kg === recKg ? null : kg } : x)));
  const reset = () => { setSel(0); onWrite({ rows: null, base: null, replaceWith: null }); };

  const tag = prepTag({ entry: live, recKgs, lastKgs, hasHistory: !!lastEx });
  const sum = summaryRows(rows, base, { kgs, timed, mode, rpeOn, fmt: kgTxt, num });
  const multi = rows.length > 1;
  const name = (replaceDef ?? def)?.name ?? exConfig.exerciseId;
  const src = mode === 'pct'
    ? t('exerciseEditor.next.srcPct', { pct: rows[r].pct, rm: toDisplay(Math.round((chip?.oneRm ?? 0) * 2) / 2) })
    : mode === 'rpe' ? t('exerciseEditor.next.srcRpe', { rpe: rows[r].rpe }) : t('exerciseEditor.next.srcProg');

  // En la tabla (varias filas): peso de cada fila y su % RM, rojo si las reps no salen.
  const rm = (i) => {
    const c = timed || !(kgs[i] > 0) ? null : nextCheck({ e1rm, kg: kgs[i], reps: loOf(rows[i].target), atLeast });
    return c ? { text: `${c.pct} %`, bad: !!c.bad } : null;
  };
  const extra = multi ? { kgLabel: unit, kg: (i) => (kgs[i] > 0 ? num(toDisplay(kgs[i])) : null), kgChg: (i) => pins[i] > 0, rm } : undefined;

  const tagStyle = tag && [styles.tag, tag.kind === 'up' ? styles.tagUp : tag.kind === 'custom' ? styles.tagCustom : styles.tagRepeat];
  const tagText = tag && [styles.tagText, tag.kind === 'up' ? styles.tagUpText : tag.kind === 'custom' ? styles.tagCustomText : styles.tagRepeatText];
  const programmedBy = t(mode === 'pct' ? 'nextSession.byPct' : mode === 'rpe' ? 'nextSession.byRpe' : 'nextSession.byProg');

  return (
    <View style={styles.wrap}>
      {rx.patchDropped && <Text style={styles.dropped}>{t('nextSession.dropped')}</Text>}
      <Reanimated.View layout={LinearTransition.duration(FOLD_MS)} style={styles.card}>
        <Pressable style={styles.head} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <View style={styles.headText}>
            <Text style={styles.name} numberOfLines={2}>{name}</Text>
            {multi ? (
              <View style={styles.pills}>
                {sum.map((s, i) => (
                  <View key={i} style={styles.pill}><Text style={[styles.pillText, s.changed && styles.chg]}>{s.text}</Text></View>
                ))}
              </View>
            ) : (
              <Text style={[styles.sum, sum[0].changed && styles.chg]}>{sum[0].text}</Text>
            )}
          </View>
          {tag && (
            <View style={tagStyle}>
              <Text style={tagText}>
                {tag.kind === 'up' ? t('nextSession.tagUp', { kg: kgTxt(tag.delta) })
                  : t(tag.kind === 'custom' ? 'nextSession.tagCustom' : 'nextSession.tagRepeat')}
              </Text>
            </View>
          )}
          <Chevron open={open} color={th.colors.muted} />
        </Pressable>

        {open && (
          <Reanimated.View entering={FadeIn.duration(180)} exiting={collapseOut} style={styles.body}>
            {replaceDef && <Text style={styles.replaces}>{t('nextSession.replaces', { name: def?.name ?? exConfig.exerciseId })}</Text>}

            <RowsEditor
              rows={rows} orig={base} mode={mode} rpeOn={rpeOn} timed={timed}
              typed={!timed && rx.weighted} startLabel={rx.progression.up === 'reps' && !timed} sel={open1} onSel={setSel}
              onRows={write} extra={extra}
            />

            <NextSessionBlock
              clientName={clientName}
              history={!!lastEx}
              last={lastEx ? {
                date: new Date(refs[0].timestamp).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric' }).replace(',', ''),
                sets: lastEx.sets, rx: lastEx.rx,
              } : null}
              row={r} multi={multi}
              src={src}
              rec={recKg}
              delta={mode === 'prog' && recKg != null ? Math.round((recKg - (lastKgs[r] ?? recKg)) * 100) / 100 : null}
              cur={curKg ?? null}
              pinned={pins[r] != null && pins[r] !== recKg}
              check={check}
              step={step}
              onKg={pinKg}
              onUse={() => pinKg(recKg)}
              onFix={pinKg}
            />

            {isPrepared(live) && (
              <Pressable style={styles.reset} onPress={reset} accessibilityRole="button">
                <Text style={styles.resetText}>{t('nextSession.backToRec')}</Text>
              </Pressable>
            )}

            <View style={styles.by}>
              <Text style={styles.byLabel}>{t('nextSession.programmedBy')}</Text>
              <Text style={styles.byValue}>{programmedBy}</Text>
            </View>

            <View style={styles.tools}>
              <Pressable style={styles.tool} onPress={onSubstitute} accessibilityRole="button">
                <Text style={styles.toolText}>{t('nextSession.substitute')}</Text>
              </Pressable>
              <Pressable style={styles.tool} onPress={() => setNoteOpen(true)} accessibilityRole="button">
                <Text style={styles.toolText}>{t('nextSession.addNote')}</Text>
              </Pressable>
            </View>

            {(noteOpen || !!entry?.note) && (
              <TextInput
                style={styles.noteInput}
                value={noteDraft}
                onChangeText={setNoteDraft}
                onBlur={() => onWrite({ note: noteDraft.trim() })}
                placeholder={t('nextSession.notePlaceholder')}
                placeholderTextColor={th.colors.muted}
                multiline
                autoFocus={noteOpen && !entry?.note}
              />
            )}
          </Reanimated.View>
        )}
      </Reanimated.View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  wrap: { gap: spacing.sm },
  dropped: { ...textStyles.label, color: th.colors.orange, paddingHorizontal: spacing.xs2 },
  card: { backgroundColor: th.colors.surface, borderRadius: th.radius.md, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  headText: { flex: 1, minWidth: 0 },
  name: { ...textStyles.itemTitleQuiet, color: th.colors.text },
  sum: { ...textStyles.bodyStrong, color: th.colors.mutedLight, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  chg: { color: th.colors.orange },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs2, marginTop: spacing.sm },
  pill: { backgroundColor: th.colors.surface2, borderRadius: th.radius.sm, paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm },
  pillText: { ...textStyles.label, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  tag: { borderRadius: th.radius.full, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  tagText: { ...textStyles.caps },
  tagUp: { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  tagUpText: { color: th.colors.accent },
  tagCustom: { backgroundColor: withOpacity(th.colors.orange, 0.15) },
  tagCustomText: { color: th.colors.orange },
  tagRepeat: { backgroundColor: th.colors.surface3 },
  tagRepeatText: { color: th.colors.text },

  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  replaces: { ...textStyles.label, color: th.colors.mutedLight },
  reset: { minHeight: 44, justifyContent: 'center' },
  resetText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  by: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  byLabel: { ...textStyles.labelStrong, color: th.colors.mutedLight },
  byValue: { ...textStyles.labelStrong, color: th.colors.text },
  tools: { flexDirection: 'row', gap: spacing.sm },
  tool: { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface2, alignItems: 'center', justifyContent: 'center' },
  toolText: { ...textStyles.bodyStrong, color: th.colors.text },
  noteInput: {
    ...textStyles.body, minHeight: 44, backgroundColor: th.colors.bg, borderRadius: th.radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm2, color: th.colors.text, textAlignVertical: 'top',
  },
});
