/**
 * RowsEditor — las filas de series del editor de ejercicio (P24-07, §11.1.3).
 *
 *   · una fila: filas − / + (`StepField boxed`) Series · Reps · % 1RM · RPE;
 *   · varias: tabla con cabecera de las columnas del modo, el número de fila, un
 *     chevron que gira al abrirla y, en la abierta, sus − / +.
 *
 * Solo pinta: `rows` y `onRows(next)`. `orig` = las filas al entrar en el editor
 * (lo cambiado sale en naranja; las reps, con «antes N»). La hace una vez el
 * editor y la usa Preparar (P24-08), por eso vive aparte.
 *
 * `extra` (solo Preparar): suma a la tabla las columnas de peso y % RM:
 *   { kgLabel, kg(i) → texto, kgChg(i), rm(i) → { text, bad } | null }
 */
import { useEffect } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing, FadeIn } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import StepField from '../ui/StepField';
import { ArrowIcon } from '../ui/EditorIcons';
import { GROUPED_ROW_H } from '../ui/EditorRows';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { loOf } from '../../utils/editorRows';

const CHEVRON_MS = 200;

// El chevron de la fila abierta gira 90° (Reanimated, como el de «Cómo progresa»).
export function Chevron({ open, color }) {
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => { p.set(withTiming(open ? 1 : 0, { duration: CHEVRON_MS, easing: Easing.out(Easing.cubic) })); }, [open, p]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.get() * 90}deg` }] }));
  return <Reanimated.View style={style}><ArrowIcon size={11} color={color} /></Reanimated.View>;
}

export default function RowsEditor({ rows, orig, mode, rpeOn, timed, startLabel, sel, onSel, onRows, extra }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const multi  = rows.length > 1;
  // En % el % ya es la cifra del peso: sin columna de % RM.
  const cols   = ['sets', 'reps', ...(extra ? ['kg'] : []), ...(mode === 'pct' ? ['pct'] : []), ...(rpeOn ? ['rpe'] : []), ...(extra && mode !== 'pct' ? ['rm'] : [])];
  const colName = { sets: t('exerciseEditor.rows.colSets'), reps: t(timed ? 'exerciseEditor.rows.colTime' : 'exerciseEditor.rows.colReps'), pct: t('exerciseEditor.rows.colPct'), rpe: t('exerciseEditor.rows.colRpe'), kg: extra?.kgLabel, rm: t('exerciseEditor.rows.colRm') };

  const patch = (i, over) => onRows(rows.map((r, j) => (j === i ? { ...r, ...over } : r)));
  const setTarget = (i, k, v) => {
    const cur = rows[i].target;
    if (!Array.isArray(cur)) return patch(i, { target: v });
    const next = k === 0 ? [v, Math.max(v, cur[1])] : [Math.min(v, cur[0]), v];
    patch(i, { target: next });
  };
  const add = () => { onRows([...rows, { ...rows[rows.length - 1] }]); onSel(rows.length); };
  const remove = (i) => { onRows(rows.filter((_, j) => j !== i)); onSel(Math.max(0, Math.min(i, rows.length - 2))); };

  // Los − / + de una fila, solo las columnas del modo.
  function fields(i) {
    const R = rows[i], O = orig?.[i];
    const before = (v, ov) => (ov != null && ov !== v ? t('exerciseEditor.rows.before', { n: ov }) : undefined);
    const box = (key, props) => (
      <View key={key} style={styles.stepRow}><StepField boxed {...props} /></View>
    );
    const out = [box('sets', {
      label: t('exerciseEditor.fieldSets'), value: R.sets, min: 1, max: 10,
      changed: O && O.sets !== R.sets, onChange: (v) => patch(i, { sets: v }),
    })];
    const range = Array.isArray(R.target);
    const lim = timed ? { min: 5, max: 300, unit: 's' } : { min: 1, max: 50 };
    (range ? [0, 1] : [null]).forEach((k) => {
      const v = k == null ? R.target : R.target[k];
      const ov = O ? (k == null ? loOf(O.target) : Array.isArray(O.target) ? O.target[k] : O.target) : null;
      const label = timed
        ? t(range ? (k === 0 ? 'exerciseEditor.fieldMinTime' : 'exerciseEditor.fieldMaxTime') : 'exerciseEditor.fieldStartTime')
        : t(range ? (k === 0 ? 'exerciseEditor.fieldMinReps' : 'exerciseEditor.fieldMaxReps') : startLabel ? 'exerciseEditor.fieldStartReps' : 'exerciseEditor.fieldFixedReps');
      out.push(box(`t${k}`, {
        label, value: v, ...lim, changed: ov != null && ov !== v, note: before(v, ov),
        onChange: (x) => setTarget(i, k ?? 0, x),
      }));
    });
    if (mode === 'pct') {
      out.push(box('pct', { label: t('exerciseEditor.rows.fieldPct'), value: R.pct ?? 75, min: 30, max: 100, step: 2.5, decimal: true, unit: '%', onChange: (v) => patch(i, { pct: v }) }));
    }
    if (rpeOn) {
      out.push(box('rpe', { label: t('exerciseEditor.rows.fieldRpe'), value: Math.round(R.rpe ?? 8), min: 6, max: 10, step: 1, onChange: (v) => patch(i, { rpe: v }) }));
    }
    return out;
  }

  const cell = (R, k, i) => (k === 'sets' ? R.sets
    : k === 'reps' ? (Array.isArray(R.target) ? `${R.target[0]}–${R.target[1]}` : R.target)
    : k === 'pct' ? R.pct : k === 'kg' ? extra.kg(i) ?? '—' : k === 'rm' ? extra.rm(i)?.text ?? '—' : R.rpe != null ? Math.round(R.rpe) : '—');

  return (
    <View style={styles.group}>
      {!multi ? fields(0) : (
        <>
          <View style={[styles.line, styles.head]}>
            <View style={styles.ixCol} />
            {cols.map((k) => <Text key={k} style={[styles.headText, styles.cellCol]} numberOfLines={1}>{colName[k].toUpperCase()}</Text>)}
            <View style={styles.chCol} />
          </View>
          {rows.map((R, i) => {
            const on = sel === i, O = orig?.[i];
            return (
              <View key={i}>
                <Pressable style={[styles.line, styles.tr]} onPress={() => onSel(i)} accessibilityRole="button" accessibilityState={{ expanded: on }}>
                  <Text style={[styles.ix, on && styles.ixOn]}>{i + 1}</Text>
                  {cols.map((k) => {
                    const chg = (O && ((k === 'sets' && O.sets !== R.sets) || (k === 'reps' && JSON.stringify(O.target) !== JSON.stringify(R.target)))) || (k === 'kg' && extra.kgChg(i));
                    const bad = k === 'rm' && extra.rm(i)?.bad;
                    return <Text key={k} style={[styles.cellText, styles.cellCol, on && styles.cellOn, chg && styles.chg, bad && styles.bad]}>{cell(R, k, i)}</Text>;
                  })}
                  <View style={styles.chCol}><Chevron open={on} color={on ? th.colors.text : th.colors.muted} /></View>
                </Pressable>
                {on && (
                  <Reanimated.View entering={FadeIn.duration(180)} style={styles.sub}>
                    {fields(i)}
                    <Pressable style={styles.stepRow} onPress={() => remove(i)} accessibilityRole="button">
                      <Text style={styles.removeText}>{t('exerciseEditor.rows.remove')}</Text>
                    </Pressable>
                  </Reanimated.View>
                )}
              </View>
            );
          })}
        </>
      )}
      <Pressable style={styles.add} onPress={add} accessibilityRole="button">
        <Text style={styles.addText}><Text style={styles.addPlus}>+</Text>{` ${t('exerciseEditor.rows.add')}`}</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  // Como `optGroup` del editor: el contenedor recorta, 2 de aire entre filas.
  group: { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  // Fila con − / +: el `surface` que pide el control y el alto de `NavRow grouped` (D5).
  stepRow: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, minHeight: GROUPED_ROW_H,
    paddingHorizontal: spacing.lg, justifyContent: 'center',
  },
  // Tabla: número · columnas a partes iguales y centradas · chevron.
  line:    { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, backgroundColor: th.colors.surface },
  head:    { paddingTop: spacing.md, paddingBottom: spacing.xs2 },
  tr:      { height: 50 },
  ixCol:   { width: 28 },
  chCol:   { width: 20, alignItems: 'flex-end' },
  cellCol: { flex: 1, textAlign: 'center' },
  headText: { ...textStyles.caps, color: th.colors.muted },
  ix:      { ...textStyles.indexGlyphSm, color: th.colors.muted, width: 28 },
  ixOn:    { color: th.colors.accent },
  cellText: { ...textStyles.heading, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  cellOn:  { color: th.colors.text },
  chg:     { color: th.colors.orange },
  bad:     { color: th.colors.redText },
  sub:     { gap: spacing.xs, marginTop: spacing.xs },
  removeText: { ...textStyles.bodyStrong, color: th.tint.red50 },
  add: {
    backgroundColor: th.colors.surface, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  addText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  addPlus: { color: th.colors.accent },
});
