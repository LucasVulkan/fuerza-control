/**
 * PrepareExerciseCard — un ejercicio de «Preparar» (P25-08, §12; maqueta
 * preparar-4.html): tarjeta plegable. Cerrada, una línea por fila con lo que
 * saldrá; abierta, la última vez, los campos de la fila —con el Peso como uno
 * más— o la tabla y su hoja, y Sustituir / Nota.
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
import DonePills from './ui/DonePills';
import RowsEditor, { RowFields, Chevron } from './editor/RowsEditor';
import RowSheet from './editor/RowSheet';
import { collapseOut, FOLD_MS } from './ui/collapseOut';
import { resolveRx } from '../utils/rx';
import { progressionChip, referenceRm } from '../utils/progression';
import { recentExerciseRefs } from '../utils/exerciseLinks';
import { isPrepared } from '../utils/sessionOverride';
import { nextKgs, cleanRows, derivedKgs, removeRow, rowOutcome, effortText, repsAt, repsAtPct } from '../utils/editorRows';
import { patchRows, linkField, summaryRows } from '../utils/prepare';
import { variantLabel } from '../utils/variants';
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
  const { label: unit, toDisplay, toKg } = useWeightUnit();
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const kgTxt = (kg) => `${num(toDisplay(kg))} ${unit}`;

  const [openRow, setOpenRow] = useState(null);   // la fila abierta en su hoja
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState(entry?.note ?? '');

  // El programa y el programa + lo preparado (la última capa, P24-06).
  const base = resolveRx(exConfig, def).rows;
  const rx = resolveRx(exConfig, def, { patch: entry });
  const rows = rx.rows;
  const { mode, measure } = rx;
  const timed = measure === 'time';
  const rpeOn = mode === 'rpe';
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
  const effort = (k) => (timed || !weighted || chip?.assist ? null : rowOutcome({
    mode, row: rows[k], kg: kgs[k], ref: rm, atLeast, pinned: pinned(k), startRpe: chip?.rows?.[k]?.start ? chip.startRpe : null,
  }));
  const pctOf = (k) => (rm > 0 && kgs[k] > 0 ? Math.round((kgs[k] / rm) * 100) : null);

  // Escribir = el parche de este ejercicio.
  const write = (next) => { const p = patchRows(next, base); onWrite({ rows: p.rows, base: p.base }); };
  const link = (k, field, value) => write(rows.map((x, j) => (j === k ? linkField(x, base[k], field, value, calcOf(k)) : x)));
  const reset = () => { setOpenRow(null); onWrite({ rows: null, base: null, replaceWith: null }); };

  // Los campos: los del modo, con «en el programa: 5» si se han cambiado, y el Peso.
  const inProgram = (v) => ({ changed: true, sub: t('nextSession.inProgram', { value: v }), subTone: 'orange', note: undefined });
  const field = (key, props, k) => {
    const b = base[k];
    if (key === 'pct' || key === 'rpe') {
      const link1 = { onChange: (v) => link(k, key, v) };
      if (pinned(k)) {
        const e = effort(k);
        const v = key === 'pct' ? pctOf(k) : e && !e.bad ? e.est : null;
        // Del «≈ 82 %» se sale al 2,5 más cercano.
        if (key === 'pct') link1.onChange = (x) => link(k, key, Math.round(x / 2.5) * 2.5);
        return { ...link1, value: v, approx: v != null, start: rows[k][key], sub: t('nextSession.fromWeight') };
      }
      return { ...link1, ...(b && b[key] !== rows[k][key] ? inProgram(`${num(b[key] ?? 0)}${key === 'pct' ? ' %' : ''}`) : null) };
    }
    if (!b) return null;
    if (key === 'sets') return b.sets !== rows[k].sets ? inProgram(b.sets) : { changed: false };
    if (!key.startsWith('target')) return null;
    const i = Number(key.slice(6) || 0);
    const was = Array.isArray(b.target) ? b.target[i] : b.target;
    return was !== props.value ? inProgram(was) : { changed: false, note: undefined };
  };
  const kgField = (k) => {
    if (!weighted) return null;
    const c = calcOf(k), kg = kgs[k];
    const e = effort(k), pct = pctOf(k);
    const out = [
      pinned(k) && c > 0 ? t('nextSession.calculated', { kg: kgTxt(c) }) : null,
      mode !== 'rpe' && e ? `RPE ${effortText(e).rpe}` : null,
      mode !== 'pct' && pct != null ? t('nextSession.ofRm', { pct }) : null,
    ].filter(Boolean).join(' · ');
    return {
      label: t('nextSession.weight'), unit, decimal: true, min: 0, max: toDisplay(600), step: toDisplay(step),
      value: kg > 0 ? toDisplay(kg) : null, start: toDisplay(step * 4), changed: pinned(k),
      sub: out || (kg > 0 ? undefined : t('nextSession.noWeight')), subTone: pinned(k) ? 'orange' : undefined,
      onChange: (v) => link(k, 'kg', v > 0 && v !== toDisplay(c) ? toKg(v) : null),
    };
  };
  // El único aviso, y no bloquea (§12.4): decide el entrenador.
  const warnOf = (k) => {
    if (!effort(k)?.bad) return null;
    const max = pinned(k) ? repsAt(rm, kgs[k]) : repsAtPct(rows[k].pct);
    return t(!max ? 'nextSession.overRm' : rm > 0 ? 'nextSession.withRm' : 'exerciseEditor.rows.tooMany', { rm: rmTxt, pct: num(rows[k].pct ?? 0), max });
  };

  const prepared = isPrepared(live);
  const goals = rows.map((_, k) => {
    if (!pinned(k)) return null;
    if (mode === 'pct') return pctOf(k) != null ? `≈ ${pctOf(k)} %` : null;
    const e = effort(k);
    return mode === 'rpe' && e ? `RPE ${e.bad ? '' : '≈ '}${effortText(e).rpe}` : null;
  });
  const sum = summaryRows(rows, base, { kgs: rows.map((_, k) => kgs[k] ?? null), goals, timed, mode, weighted, unit, fmt: kgTxt, num });
  const multi = rows.length > 1;
  const sheetRow = multi && openRow != null && openRow < rows.length ? openRow : null;
  const name = (replaceDef ?? def)?.name ?? exConfig.exerciseId;
  const variant = replaceDef ? '' : variantLabel(exConfig.variant, t);
  const rowProps = {
    rows, orig: base, mode, rpeOn, timed, typed: !timed && weighted, startLabel: rx.progression.up === 'reps' && !timed,
    onRows: write, field, kgField, rmFixed: fixed,
  };
  const warn = (k) => { const w = warnOf(k); return w ? <Text style={styles.warn}>{`⚠ ${w}`}</Text> : null; };

  return (
    <View style={styles.wrap}>
      {rx.patchDropped && <Text style={styles.dropped}>{t('nextSession.dropped')}</Text>}
      <Reanimated.View layout={LinearTransition.duration(FOLD_MS)} style={styles.card}>
        <Pressable style={styles.head} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
          <View style={styles.headText}>
            <Text style={styles.name} numberOfLines={2}>
              {name}{variant ? <Text style={styles.variant}>{` · ${variant}`}</Text> : null}
            </Text>
            {sum.map((r, i) => (
              <Text key={i} style={styles.sum} numberOfLines={1}>
                {r.parts.map((p, j) => (p.changed ? <Text key={j} style={styles.chg}>{p.text}</Text> : p.text))}
              </Text>
            ))}
          </View>
          {prepared && (
            <View style={styles.tag}><Text style={styles.tagText}>{t('nextSession.tagCustom')}</Text></View>
          )}
          <Chevron open={open} color={th.colors.muted} />
        </Pressable>

        {open && (
          <Reanimated.View entering={FadeIn.duration(180)} exiting={collapseOut} style={styles.body}>
            {replaceDef && <Text style={styles.replaces}>{t('nextSession.replaces', { name: def?.name ?? exConfig.exerciseId })}</Text>}

            {lastEx ? (
              <View style={styles.last}>
                <Text style={styles.lastText}>
                  {`${t('exerciseEditor.next.last')} · `}
                  <Text style={styles.lastDate}>
                    {new Date(refs[0].timestamp).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric' }).replace(',', '')}
                  </Text>
                </Text>
                <DonePills sets={lastEx.sets} rx={lastEx.rx} unit={unit} />
                {rmTxt && weighted && (
                  <View style={styles.pill}><Text style={styles.pillText}>1RM <Text style={styles.pillStrong}>{rmTxt}</Text></Text></View>
                )}
              </View>
            ) : (
              <Text style={styles.lastText}>{t(kgs.some((k) => k > 0) || !weighted ? 'nextSession.neverDone' : 'nextSession.neverDoneNoWeight', { name: clientName })}</Text>
            )}

            {/* A sangre: los campos traen su propio margen. */}
            <View style={styles.rows}>
              <RowsEditor
                {...rowProps} onOpenRow={setOpenRow}
                extra={{ kgLabel: unit, kg: (k) => (kgs[k] > 0 ? num(toDisplay(kgs[k])) : null), kgChg: pinned, effort }}
              />
            </View>
            {!multi && warn(0)}

            {prepared && (
              <Pressable style={styles.reset} onPress={reset} accessibilityRole="button">
                <Text style={styles.resetText}>{t('nextSession.backToRec')}</Text>
              </Pressable>
            )}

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

      <RowSheet
        index={sheetRow}
        title={sheetRow != null ? `${t('exerciseEditor.rowSheet.title', { n: sheetRow + 1 })} · ${name}` : ''}
        onClose={() => setOpenRow(null)}
        action={sheetRow != null && JSON.stringify(rows[sheetRow]) !== JSON.stringify(base[sheetRow]) && base[sheetRow]
          ? { label: t('nextSession.backToRec'), onPress: () => write(rows.map((x, j) => (j === sheetRow ? base[j] : x))) } : null}
        onRemove={() => write(removeRow(rows, openRow))}
      >
        {sheetRow != null && <><RowFields {...rowProps} index={sheetRow} />{warn(sheetRow)}</>}
      </RowSheet>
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

  body: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  replaces: { ...textStyles.label, color: th.colors.mutedLight },
  reset: { minHeight: 44, justifyContent: 'center' },
  resetText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  last: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs2 },
  lastText: { ...textStyles.body, color: th.colors.mutedLight },
  lastDate: { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.text },
  pill: { backgroundColor: th.colors.surface2, borderRadius: th.radius.sm, paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm },
  pillText: { ...textStyles.label, color: th.colors.mutedLight },
  pillStrong: { ...textStyles.labelStrong, color: th.colors.text },
  rows: { marginHorizontal: -spacing.lg },
  warn: { ...textStyles.label, color: th.colors.orange, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  tools: { flexDirection: 'row', gap: spacing.sm },
  tool: { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface2, alignItems: 'center', justifyContent: 'center' },
  toolText: { ...textStyles.bodyStrong, color: th.colors.text },
  noteInput: {
    ...textStyles.body, minHeight: 44, backgroundColor: th.colors.bg, borderRadius: th.radius.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm2, color: th.colors.text, textAlignVertical: 'top',
  },
});
