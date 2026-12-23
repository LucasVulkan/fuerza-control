/**
 * PrepareExerciseCard — un ejercicio de «Preparar» (P25-08, P26-04): tarjeta que
 * crece al abrirla. Cerrada, lo que le saldrá; abierta, la última vez, la tabla de
 * series del editor —con el Peso como uno más— y Sustituir / Nota.
 * `PrepareDock` es la hoja de abajo de su serie: la pinta la pantalla.
 *
 * Todo lo que se cambia es el PARCHE de ese ejercicio (`onWrite(entry)` =
 * `setOverrideTarget`): el programa no se toca. El peso y el % (o el RPE) piden
 * lo mismo y manda lo último que se toca (`linkField`).
 */
import { useState, useMemo } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { FadeIn, LinearTransition } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text, TextInput } from './ui/Text';
import { ClockIcon } from './ui/EditorIcons';
import { Chevron } from './editor/Chevron';
import SeriesTable, { SeriesHead } from './editor/SeriesTable';
import SeriesDock from './editor/SeriesDock';
import { collapseOut, FOLD_MS } from './ui/collapseOut';
import { resolveRx, rowOfSet } from '../utils/rx';
import { progressionChip, referenceRm } from '../utils/progression';
import { recentExerciseRefs } from '../utils/exerciseLinks';
import { isPrepared } from '../utils/sessionOverride';
import {
  nextKgs, cleanRows, derivedKgs, rowOutcome, effortText, repsAt, repsAtPct, splitRows, asNormal, isDerived, pickCell, refBelow, loOf,
} from '../utils/editorRows';
import { patchRows, linkField, summaryRows, doneText, doneSets, effortWhy } from '../utils/prepare';
import { variantLabel } from '../utils/variants';
import { useWeightUnit } from '../hooks/useWeightUnit';
import { spacing, textStyles, withOpacity } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

/**
 * Las cuentas de un ejercicio preparado, para la tarjeta y su hoja. Van sobre las
 * filas juntadas (`rows`, con `k`); lo que se toca, por serie (`sets`, con `i`).
 */
function usePrepared({ exConfig, def, log, program, templateId, getTemplate, entry, now, onWrite }) {
  const { t, i18n } = useTranslation();
  const { label: unit, toDisplay, toKg } = useWeightUnit();
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const kgTxt = (kg) => `${num(toDisplay(kg))} ${unit}`;

  // El programa y el programa + lo preparado (la última capa, P24-06).
  const base = resolveRx(exConfig, def).rows;
  const rx = resolveRx(exConfig, def, { patch: entry && { ...entry, replaceWith: undefined } });
  const rows = rx.rows;
  const { mode, measure } = rx;
  const timed = measure === 'time';
  const { weighted } = rx;
  const live = rx.patchDropped ? { ...entry, rows: undefined } : entry;   // lo descartado no cuenta

  // Última vez, lo calculado con las filas ya cambiadas (otras reps, otro peso) y el 1RM.
  // Solo los entrenos con este ejercicio, una vez (cada toque repinta todas las tarjetas).
  const exLog = useMemo(() => (log ?? []).filter((e) => e.exercises?.some((x) => x.exerciseId === exConfig.exerciseId)), [log, exConfig.exerciseId]);
  const refs = recentExerciseRefs({ workoutLog: exLog, program, templateId, exConfig, getTemplate }, 3);
  const lastEx = refs[0]?.exercise ?? null;
  const exNow = { ...exConfig, rows: cleanRows(rows, { mode, measure }) };
  const chip = progressionChip(exNow, def, refs.map((x) => x.exercise), t, { logs: exLog, at: now });
  const { ref: rm, exact, fixed } = referenceRm(resolveRx(exNow, def), exLog, { exerciseId: exConfig.exerciseId, at: now });
  const atLeast = !exact && !fixed;   // sin RPE apuntado, el 1RM es una cota baja (P24-15 §18.4)
  const rmTxt = rm > 0 ? `${fixed ? '' : atLeast ? '≥ ' : '≈ '}${num(fixed ? toDisplay(rm) : Math.round(toDisplay(rm)))} ${unit}` : null;
  const step = rx.weightStep;
  const { lastKgs, recKgs } = nextKgs(rows, lastEx?.sets, chip?.rows);
  const calc = rows.map((_, k) => recKgs[k] ?? lastKgs[k]);
  // Una fila que sale de la anterior sigue también a un peso puesto a mano en ella.
  const kgs = derivedKgs(rows, calc, { step, mode });
  const calcOf = (k) => derivedKgs(rows.map((x, j) => (j === k ? { ...x, kg: null } : x)), calc, { step, mode })[k];
  const pinned = (k) => rows[k].kg > 0;
  // Puesto a mano, o sale de uno que lo está: se juzga igual.
  const byHand = (k) => pinned(k) || (k > 0 && isDerived(rows[k], mode) && byHand(k - 1));
  const startRpe = (k) => (chip?.rows?.[k]?.start ? chip.startRpe : null);
  // Sin RPE apuntado, la cuenta que hizo el motor para esa fila.
  const refRow = (k) => chip?.rows?.[k]?.ref;
  const refOf = (k) => {
    if (!pinned(k)) return byHand(k) ? refOf(k - 1) : rm;
    const want = mode === 'rpe' ? rows[k].rpe : startRpe(k);
    return refBelow({ ref: refRow(k) ?? rm, kg: kgs[k], calc: recKgs[k], reps: loOf(rows[k].target), want });
  };
  const effort = (k) => (timed || !weighted || chip?.assist ? null : rowOutcome({
    mode, row: rows[k], kg: kgs[k], ref: refOf(k), atLeast: atLeast && !refRow(k), pinned: byHand(k), startRpe: startRpe(k),
  }));
  const pctOf = (k) => (rm > 0 && kgs[k] > 0 ? Math.round((kgs[k] / rm) * 100) : null);

  // Por serie: a qué fila va cada una y cómo estaba en el programa.
  const sets = splitRows(rows), was = splitRows(base);
  const at = sets.map((_, i) => rowOfSet(rows, i));

  // Escribir = el parche de este ejercicio.
  const write = (next) => { const p = patchRows(next, base); onWrite({ rows: p.rows, base: p.base }); };
  const setField = (x, i, field, v) => {
    const c = calcOf(at[i]);
    // Volver al peso calculado es dejarlo sin poner.
    const val = field !== 'kg' ? v : v > 0 && v !== toDisplay(c) ? toKg(v) : null;
    return linkField(x, was[i], field, val, c);
  };
  // Con el peso puesto a mano, el % y el RPE salen de él.
  const goalOf = (k) => {
    if (!pinned(k)) return null;
    const e = effort(k);
    return mode === 'pct' ? pctOf(k) : mode === 'rpe' && e && !e.bad ? e.est : null;
  };
  const kgField = (i) => {
    const k = at[i], kg = kgs[k], c = calcOf(k), pct = pctOf(k), e = effort(k);
    return {
      unit, decimal: true, min: 0, max: toDisplay(600), step: toDisplay(step),
      value: kg > 0 ? toDisplay(kg) : null, start: toDisplay(step * 4), changed: pinned(k),
      hint: [
        // Lo que sale del peso que se ve, y aparte el de la app: juntos, el % parecía del calculado.
        [
          e && (mode !== 'rpe' || pinned(k)) ? `RPE ${effortText(e).rpe}` : null,
          mode !== 'pct' && pct != null ? t('nextSession.ofRm', { pct }) : null,
        ].filter(Boolean).join(' · '),
        pinned(k) && c > 0 && c !== kg ? t('nextSession.calculated', { kg: kgTxt(c) }) : null,
      ].filter(Boolean).join('\n') || (kg > 0 ? null : t('nextSession.noWeight')),
    };
  };
  // El único aviso, y no bloquea (§12.4): decide el entrenador.
  const warnOf = (k) => {
    if (!effort(k)?.bad) return null;
    const max = byHand(k) ? repsAt(refOf(k), kgs[k]) : repsAtPct(rows[k].pct);
    return t(!max ? 'nextSession.overRm' : byHand(k) ? 'nextSession.withKg' : 'exerciseEditor.rows.tooMany', { rm: rmTxt, kg: kgTxt(kgs[k] ?? 0), pct: num(rows[k].pct ?? 0), max });
  };

  const estText = (i) => {
    const k = at[i];
    return effortWhy(t, { mode, row: rows[k], kg: kgs[k], rm: refOf(k), rmTxt, pinned: byHand(k), kgTxt, num });
  };
  return {
    rx, rows, base, sets, was, at, mode, timed, weighted, live, refs, lastEx, rmTxt, kgs, unit, num, kgTxt, toDisplay, fixed,
    pinned, pctOf, effort, goalOf, warnOf, write, setField, kgField, estText,
    typed: !timed && weighted, date: refs[0] && new Date(refs[0].timestamp),
  };
}

/** La hoja de la serie que se está cambiando (`sel`, de `pickCell`). */
export function PrepareDock({ sel, onSel, ...props }) {
  const p = usePrepared(props);
  if (sel.i >= p.sets.length) return null;
  const goal = p.goalOf(p.at[sel.i]);
  return (
    <SeriesDock
      sel={sel} onSel={onSel} rows={p.typed ? p.sets : p.sets.map(asNormal)} onRows={p.write} mode={p.mode} timed={p.timed} typed={p.typed}
      startLabel={p.rx.progression.up === 'reps' && !p.timed} setField={p.setField} kgField={p.kgField}
      goal={goal == null ? null : p.mode === 'pct' ? Math.round(goal / 2.5) * 2.5 : Math.round(goal)}
      est={{ effort: (i) => p.effort(p.at[i]), text: p.estText }}
    />
  );
}

export default function PrepareExerciseCard({ replaces, clientName, open, onToggle, onSubstitute, sel, onSel, onTap, ...props }) {
  const { exConfig, def, entry, onWrite } = props;
  const { t, i18n } = useTranslation();
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const p = usePrepared(props);
  const { rows, base, sets, was, at, mode, timed, weighted, typed, kgs, unit, num, toDisplay, lastEx, pinned, effort } = p;
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(entry?.note ?? '');
  const [held, setHeld] = useState(false);   // mientras se mantiene «Última vez»

  const prepared = isPrepared(p.live);
  // Lo que sale de un peso puesto a mano: «≈ 7», «≤5» o, si no llega, «10+».
  const aimed = rows.map((_, k) => {
    if (!pinned(k)) return null;
    if (mode === 'pct') return p.pctOf(k) != null ? `≈ ${p.pctOf(k)}` : null;
    const rpe = mode === 'rpe' && effort(k) ? effortText(effort(k)).rpe : null;
    return rpe && /^\d+$/.test(rpe) ? `≈ ${rpe}` : rpe;
  });
  const goals = aimed.map((g) => (g == null ? null : mode === 'pct' ? `${g} %` : `RPE ${g}`));
  const sum = summaryRows(rows, base, { kgs: rows.map((_, k) => kgs[k] ?? null), goals, timed, mode, weighted, unit, fmt: p.kgTxt, num });
  const name = def?.name ?? exConfig.exerciseId;
  const variant = variantLabel(exConfig.variant, t);
  const day = (o) => p.date.toLocaleDateString(i18n.language, o).replace(',', '');
  const lastTxt = lastEx ? [
    `${t('exerciseEditor.next.last')}: ${day({ weekday: 'short', day: 'numeric' })}`,
    doneText(lastEx.sets, { timed: lastEx.rx?.measure ? lastEx.rx.measure === 'time' : timed, fmt: p.kgTxt, num, rpe: (n) => t('exerciseEditor.next.atRpe', { rpe: n }) }),
    p.rmTxt && weighted ? `1RM ${p.rmTxt}` : null,
  ].filter(Boolean).join(' · ')
    : t(kgs.some((k) => k > 0) || !weighted ? 'nextSession.neverDone' : 'nextSession.neverDoneNoWeight', { name: clientName });

  // Lo que hizo ese día, por orden: si hizo más series que ahora, salen todas.
  const done = held && lastEx ? doneSets(lastEx.sets).map((s) => {
    const v = (x) => (parseFloat(x) > 0 ? num(parseFloat(x)) : null);
    return { reps: v(timed ? s.time : s.reps), kg: parseFloat(s.weight) > 0 ? num(toDisplay(parseFloat(s.weight))) : null, rpe: v(s.rpe) };
  }) : null;
  const shown = typed ? sets : sets.map(asNormal);
  const chg = (i, c) => {
    const b = was[i], x = sets[i], same = (f) => JSON.stringify(b?.[f]) === JSON.stringify(x[f]);
    if (c === 'est') return false;
    if (c === 'kg') return x.kg > 0 || !same('from') || !same('rest');
    return c === 'target' ? !same('target') || !same('type') : !(x.kg > 0) && !same(c);
  };
  const setSets = (next) => { onSel(null); p.write(next); };

  return (
    <View style={styles.wrap}>
      {p.rx.patchDropped && <Text style={styles.dropped}>{t('nextSession.dropped')}</Text>}
      <Reanimated.View layout={LinearTransition.duration(FOLD_MS)} style={styles.card}>
        <Pressable style={styles.head} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <View style={styles.headText}>
            <Text style={styles.name} numberOfLines={2}>
              {name}{variant ? <Text style={styles.variant}>{` · ${variant}`}</Text> : null}
            </Text>
            <Text style={styles.sum}>
              {open ? lastTxt : sum.map((r, i) => (
                <Text key={i}>
                  {i > 0 ? ' / ' : ''}{r.parts.map((x, j) => (x.changed ? <Text key={j} style={styles.chg}>{x.text}</Text> : x.text))}
                </Text>
              ))}
            </Text>
          </View>
          {prepared && (
            <View style={styles.tag}><Text style={styles.tagText}>{t('nextSession.tagCustom')}</Text></View>
          )}
          <Chevron open={open} color={open ? th.colors.accent : th.colors.muted} />
        </Pressable>

        {open && (
          <Reanimated.View entering={FadeIn.duration(180)} exiting={collapseOut} style={styles.body}>
            {replaces && <Text style={[styles.replaces, styles.pad]}>{t('nextSession.replaces', { name: replaces })}</Text>}

            <View style={styles.pad}>
              <SeriesHead
                bare n={sets.length} title={done ? day({ weekday: 'short', day: 'numeric', month: 'short' }) : null}
                onLess={() => setSets(sets.slice(0, -1))}
                onMore={() => setSets([...sets, { ...sets[sets.length - 1] }])}
              >
                {lastEx && (
                  // Mantener pulsado, como el reloj del Workout.
                  <Pressable
                    style={[styles.clock, held && styles.clockOn]} onPressIn={() => setHeld(true)} onPressOut={() => setHeld(false)}
                    accessibilityRole="button" accessibilityLabel={t('workout.row.clock')}
                  >
                    <ClockIcon size={16} color={held ? th.colors.onAccent : th.colors.mutedLight} />
                    <Text style={[styles.clockText, held && styles.clockTextOn]}>{t('nextSession.lastTime')}</Text>
                  </Pressable>
                )}
              </SeriesHead>
            </View>
            {/* A sangre y sin fondo: no es otra tarjeta dentro. */}
            <SeriesTable
              bare editKg mode={mode} timed={timed} weighted={weighted} unit={unit}
              rows={done && done.length > shown.length ? [...shown, ...Array(done.length - shown.length).fill(asNormal(shown[0]))] : shown}
              held={done} sel={sel} onCell={(i, c, e) => { onTap(e); onSel(pickCell(sets, i, c, c === 'est' ? null : c)); }}
              kg={at.map((k) => (kgs[k] > 0 ? num(toDisplay(kgs[k])) : null))} effort={at.map(effort)}
              goal={at.map((k) => aimed[k])}
              chg={chg} warn={at.map(p.warnOf)}
            />

            <View style={[styles.pad, styles.end]}>
              {prepared && (
                <Pressable style={styles.reset} onPress={() => { onSel(null); onWrite({ rows: null, base: null, replaceWith: null }); }} accessibilityRole="button">
                  <Text style={styles.resetText}>{t('nextSession.backToRec')}</Text>
                </Pressable>
              )}

              <View style={styles.tools}>
                <Pressable style={styles.tool} onPress={onSubstitute} accessibilityRole="button">
                  <Text style={styles.toolText}>{t('nextSession.substitute')}</Text>
                </Pressable>
                <Pressable style={styles.tool} onPress={() => { onSel(null); setNoteOpen(true); }} accessibilityRole="button">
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
            </View>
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
  variant: { ...textStyles.label, color: th.colors.mutedLight },
  sum: { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  chg: { ...textStyles.labelStrong, color: th.colors.orange },
  tag: { borderRadius: th.radius.full, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm, backgroundColor: withOpacity(th.colors.orange, 0.15) },
  tagText: { ...textStyles.labelStrong, color: th.colors.orange },

  body: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border, paddingTop: spacing.md, paddingBottom: spacing.lg, gap: spacing.sm },
  pad:  { paddingHorizontal: spacing.lg },
  end:  { gap: spacing.md, paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border },
  clock: { height: 40, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: th.radius.md, backgroundColor: th.colors.surface2 },
  clockOn: { backgroundColor: th.colors.accent },
  clockText: { ...textStyles.bodyStrong, color: th.colors.text },
  clockTextOn: { color: th.colors.onAccent },
  replaces: { ...textStyles.label, color: th.colors.mutedLight },
  reset: { minHeight: 44, justifyContent: 'center' },
  resetText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  tools: { flexDirection: 'row', gap: spacing.sm },
  tool: { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface2, alignItems: 'center', justifyContent: 'center' },
  toolText: { ...textStyles.bodyStrong, color: th.colors.text },
  noteInput: {
    ...textStyles.body, minHeight: 44, backgroundColor: th.colors.bg, borderRadius: th.radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm2, color: th.colors.text, textAlignVertical: 'top',
  },
});
