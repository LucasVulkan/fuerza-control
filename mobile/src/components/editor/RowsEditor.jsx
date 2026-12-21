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
 *
 * Tipos de fila (P24-17, §20.6; maqueta tipos-fila-3.html), solo con `typed`
 * (reps y con peso): «+ Añadir fila» abre la hoja de tipos; la fila abierta
 * empieza con «Tipo de fila ›» y enseña solo los campos de su tipo. Pulsar la
 * abierta la cierra (`sel` −1).
 */
import { useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing, FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import StepField from '../ui/StepField';
import { ArrowIcon } from '../ui/EditorIcons';
import { GROUPED_ROW_H, OPT_ROW_H } from '../ui/EditorRows';
import DragSheet from '../DragSheet';
import SheetRow from '../ui/SheetRow';
import { Section } from '../ui/MenuList';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { loOf, ROW_TYPES, isPlus, isDerived, fromText } from '../../utils/editorRows';

const CHEVRON_MS = 200;
// Abrir una fila baja un poco y cerrarla sube (21-dic, usuario): orienta. Las de
// debajo se desplazan con el mismo tiempo en vez de saltar.
const SUB_SHIFT = 8;
const SUB_IN  = FadeInDown.duration(200).withInitialValues({ opacity: 0, transform: [{ translateY: -SUB_SHIFT }] });
const SUB_OUT = FadeOutUp.duration(160);
const ROW_MOVE = LinearTransition.duration(200);
// El ejemplo de cada tipo en la hoja (§20.6.1), en lima.
const EXAMPLE = { normal: '3 × 5', prev: '3 × 5 · −10 %', amrap: '1 × 5+', drop: '1 × 8+ · −20 %', rp: '2 × 3+ · 15 s' };
const AnimatedPressable = Reanimated.createAnimatedComponent(Pressable);
const KEY = { normal: 'Normal', prev: 'Prev', amrap: 'Amrap', drop: 'Drop', rp: 'Rp' };
// La fila como normal: lo que queda primera, o sin tipos (Tiempo, sin peso).
const asNormal = (r) => ({ sets: r.sets, target: r.target, ...(r.pct > 0 ? { pct: r.pct } : {}), ...(r.rpe > 0 ? { rpe: r.rpe } : {}) });

/** Una fila nueva del tipo `type`, con los valores de creación (§20.1) sobre `base` (la anterior). */
function makeRow(type, base, { mode, rpeOn }) {
  const r = {
    normal: { sets: base.sets, target: base.target },
    prev:   { sets: 3, target: base.target, from: -10 },
    amrap:  { sets: 1, target: loOf(base.target) },
    drop:   { sets: 1, target: 8, from: -20 },
    rp:     { sets: 2, target: 3, rest: 15 },
  }[type];
  return {
    ...r, ...(type !== 'normal' ? { type } : {}),
    ...(mode === 'pct' && type !== 'rp' && type !== 'prev' ? { pct: Math.max(30, (base.pct ?? 75) - (type === 'drop' ? 15 : 0)) } : {}),
    ...(rpeOn && (type === 'normal' || type === 'amrap') ? { rpe: base.rpe ?? 8 } : {}),
  };
}

// El chevron de la fila abierta gira 90° (Reanimated, como el de «Cómo progresa»).
export function Chevron({ open, color }) {
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => { p.set(withTiming(open ? 1 : 0, { duration: CHEVRON_MS, easing: Easing.out(Easing.cubic) })); }, [open, p]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.get() * 90}deg` }] }));
  return <Reanimated.View style={style}><ArrowIcon size={11} color={color} /></Reanimated.View>;
}

// `rmFixed`: el 1RM es fijo, así que «Las que salgan» no lo toca (su frase lo calla).
export default function RowsEditor({ rows: rowsIn, orig, mode, rpeOn, timed, typed, startLabel, sel, onSel, onRows, extra, rmFixed }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  // Sin tipos (Tiempo o sin peso) todas son normales.
  const rows   = typed ? rowsIn : rowsIn.map((r) => (r.type ? asNormal(r) : r));
  const multi  = rows.length > 1;
  const [sheet, setSheet] = useState(null);   // la hoja de tipos: 'add' | índice de la fila | null
  const anyDer = rows.some((r) => isDerived(r, mode));
  // En % el % ya es la cifra del peso: sin columna de % RM.
  const cols   = ['sets', 'reps', ...(extra ? ['kg'] : []), ...(mode === 'pct' ? ['pct'] : []), ...(rpeOn ? ['rpe'] : []), ...(extra && mode !== 'pct' ? ['rm'] : []), ...(anyDer ? ['from'] : [])];
  const colName = { sets: t('exerciseEditor.rows.colSets'), reps: t(timed ? 'exerciseEditor.rows.colTime' : 'exerciseEditor.rows.colReps'), pct: t('exerciseEditor.rows.colPct'), rpe: t('exerciseEditor.rows.colRpe'), kg: extra?.kgLabel, rm: t('exerciseEditor.rows.colRm'), from: t('exerciseEditor.rows.colWeight') };

  const patch = (i, over) => onRows(rows.map((r, j) => (j === i ? { ...r, ...over } : r)));
  const setTarget = (i, k, v) => {
    const cur = rows[i].target;
    if (!Array.isArray(cur)) return patch(i, { target: v });
    const next = k === 0 ? [v, Math.max(v, cur[1])] : [Math.min(v, cur[0]), v];
    patch(i, { target: next });
  };
  const add = () => { onRows([...rows, { ...rows[rows.length - 1] }]); onSel(rows.length); };
  // La primera fila no deriva: si queda primera una derivada, pasa a normal (§20.1).
  const remove = (i) => {
    const next = rows.filter((_, j) => j !== i);
    onRows(next.map((r, j) => (j === 0 && r.type && r.type !== 'amrap' ? asNormal(r) : r)));
    onSel(Math.max(0, Math.min(i, rows.length - 2)));
  };
  // Elegir en la hoja: una fila nueva, o cambiar el tipo conservando las series.
  const ix = sheet === 'add' ? rows.length : sheet;
  const offWhy = (k) => (ix === 0 && k !== 'normal' && k !== 'amrap' ? t('exerciseEditor.rows.offFirst')
    : mode === 'pct' && k === 'prev' ? t('exerciseEditor.rows.offPct') : null);
  const pick = (k) => {
    if (sheet === 'add') { onRows([...rows, makeRow(k, rows[rows.length - 1], { mode, rpeOn })]); onSel(rows.length); return; }
    const row = { ...makeRow(k, rows[ix - 1] ?? rows[ix], { mode, rpeOn }), sets: rows[ix].sets };
    onRows(rows.map((r, j) => (j === ix ? row : r)));
  };
  const fromCell = (R) => `${fromText(R)}${R.type === 'drop' ? ` · ${t('exerciseEditor.rows.noRest')}` : R.type === 'rp' ? ` · ${R.rest ?? 15} s` : ''}`;

  // Los − / + de una fila, solo las columnas del modo.
  function fields(i) {
    const R = rows[i], O = orig?.[i];
    const before = (v, ov) => (ov != null && ov !== v ? t('exerciseEditor.rows.before', { n: ov }) : undefined);
    const box = (key, props) => (
      <View key={key} style={styles.stepRow}><StepField boxed {...props} /></View>
    );
    const der = isDerived(R, mode);
    const out = typed ? [(
      <Pressable key="type" style={[styles.stepRow, styles.typeRow]} onPress={() => setSheet(i)} accessibilityRole="button">
        <Text style={styles.typeLabel}>{t('exerciseEditor.rows.type')}</Text>
        <View style={styles.typeValue}>
          <Text style={styles.typeText}>{t(`exerciseEditor.rows.t${KEY[R.type ?? 'normal']}`)}</Text>
          <ArrowIcon size={11} color={th.colors.mutedLight} />
        </View>
      </Pressable>
    )] : [];
    out.push(box('sets', {
      label: t('exerciseEditor.fieldSets'), value: R.sets, min: 1, max: 10,
      changed: O && O.sets !== R.sets, onChange: (v) => patch(i, { sets: v }),
    }));
    // «Las que salgan»: un mínimo, «8+».
    if (isPlus(R)) {
      out.push(box('min', { label: t('exerciseEditor.rows.fieldMin'), value: loOf(R.target), min: 1, max: 50, unit: '+', onChange: (v) => patch(i, { target: v }) }));
    }
    const range = Array.isArray(R.target);
    const lim = timed ? { min: 5, max: 300, unit: 's' } : { min: 1, max: 50 };
    (isPlus(R) ? [] : range ? [0, 1] : [null]).forEach((k) => {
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
    if (der && R.type !== 'rp') {
      const drop = R.type === 'drop';
      out.push(box('from', { label: t('exerciseEditor.rows.fieldFrom'), value: R.from ?? (drop ? -20 : -10), min: -50, max: drop ? -5 : 50, step: 5, unit: '%', onChange: (v) => patch(i, { from: v }) }));
    }
    if (R.type === 'rp') {
      out.push(box('rest', { label: t('exerciseEditor.rows.fieldRestBefore'), value: R.rest ?? 15, min: 5, max: 60, step: 5, unit: 's', onChange: (v) => patch(i, { rest: v }) }));
    }
    if (mode === 'pct' && R.type !== 'rp') {
      out.push(box('pct', { label: t('exerciseEditor.rows.fieldPct'), value: R.pct ?? 75, min: 30, max: 100, step: 2.5, decimal: true, unit: '%', onChange: (v) => patch(i, { pct: v }) }));
    }
    if (rpeOn && (!R.type || R.type === 'amrap')) {
      out.push(box('rpe', { label: t('exerciseEditor.rows.fieldRpe'), value: Math.round(R.rpe ?? 8), min: 6, max: 10, step: 1, onChange: (v) => patch(i, { rpe: v }) }));
    }
    return out;
  }

  const cell = (R, k, i) => (k === 'sets' ? R.sets
    : k === 'reps' ? (Array.isArray(R.target) ? `${R.target[0]}–${R.target[1]}` : `${R.target}${isPlus(R) ? '+' : ''}`)
    : k === 'pct' ? (R.type === 'rp' ? '=' : R.pct) : k === 'kg' ? extra.kg(i) ?? '—' : k === 'rm' ? extra.rm(i)?.text ?? '—'
    : k === 'from' ? (isDerived(R, mode) ? fromCell(R) : '·')
    : R.rpe != null && (!R.type || R.type === 'amrap') ? Math.round(R.rpe) : '—');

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
              <Reanimated.View key={i} style={on && styles.block} layout={ROW_MOVE}>
                <Pressable style={[styles.line, styles.tr]} onPress={() => onSel(on ? -1 : i)} accessibilityRole="button" accessibilityState={{ expanded: on }}>
                  <Text style={styles.ix}>{isDerived(R, mode) ? '↳' : i + 1}</Text>
                  {cols.map((k) => {
                    const chg = (O && ((k === 'sets' && O.sets !== R.sets) || (k === 'reps' && JSON.stringify(O.target) !== JSON.stringify(R.target)))) || (k === 'kg' && extra.kgChg(i));
                    const bad = k === 'rm' && extra.rm(i)?.bad;
                    return <Text key={k} style={[styles.cellText, styles.cellCol, k === 'from' && styles.cellSmall, on && styles.cellOn, chg && styles.chg, bad && styles.bad]} numberOfLines={1}>{cell(R, k, i)}</Text>;
                  })}
                  <View style={styles.chCol}><Chevron open={on} color={on ? th.colors.text : th.colors.muted} /></View>
                </Pressable>
                {on && (
                  <Reanimated.View entering={SUB_IN} exiting={SUB_OUT} style={styles.sub}>
                    {fields(i)}
                    <Pressable style={styles.stepRow} onPress={() => remove(i)} accessibilityRole="button">
                      <Text style={styles.removeText}>{t('exerciseEditor.rows.remove')}</Text>
                    </Pressable>
                  </Reanimated.View>
                )}
              </Reanimated.View>
            );
          })}
        </>
      )}
      <AnimatedPressable layout={ROW_MOVE} style={styles.add} onPress={typed ? () => setSheet('add') : add} accessibilityRole="button">
        <Text style={styles.addText}><Text style={styles.addPlus}>+</Text>{` ${t('exerciseEditor.rows.add')}`}</Text>
      </AnimatedPressable>

      {/* La hoja de tipos (§20.6.1): nombre, frase y ejemplo; lo que no vale, en gris con su porqué. */}
      <DragSheet
        visible={sheet != null}
        onClose={() => setSheet(null)}
        title={t(sheet === 'add' ? 'exerciseEditor.rows.addTitle' : 'exerciseEditor.rows.type')}
      >
        <Section>
          {ROW_TYPES.map((k) => {
            const why = offWhy(k);
            const cur = sheet !== 'add' && (rows[ix]?.type ?? 'normal') === k;
            return (
              <SheetRow
                key={k}
                label={t(`exerciseEditor.rows.t${KEY[k]}`)}
                labelColor={cur ? th.colors.accent : undefined}
                sub={why ?? t(`exerciseEditor.rows.d${KEY[k]}${k === 'amrap' && rmFixed ? 'Fixed' : ''}`)}
                subLines={3}
                disabled={!!why}
                status={why ? null : <Text style={styles.example}>{EXAMPLE[k]}</Text>}
                onPress={why ? undefined : () => pick(k)}
                accessibilityRole="button"
                accessibilityState={{ selected: cur, disabled: !!why }}
              />
            );
          })}
        </Section>
      </DragSheet>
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
  // El número de fila, siempre lima: en gris se leía como un dato más (21-dic, usuario).
  ix:      { ...textStyles.indexGlyphSm, color: th.colors.accent, width: 28 },
  cellText: { ...textStyles.heading, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  cellOn:  { color: th.colors.text },
  chg:     { color: th.colors.orange },
  bad:     { color: th.colors.redText },
  sub:     { gap: spacing.xs },
  // La fila abierta, un bloque (§20.6.3): aire alrededor y sus propias esquinas; dentro, el hueco fino.
  block:   { marginVertical: spacing.sm, borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  cellSmall: { ...textStyles.labelStrong },
  // «Tipo de fila · Normal ›», como una fila de ajustes.
  typeRow:   { minHeight: OPT_ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typeLabel: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  typeValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typeText:  { ...textStyles.bodyStrong, color: th.colors.text },
  example:   { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'] },
  removeText: { ...textStyles.bodyStrong, color: th.tint.red50 },
  add: {
    backgroundColor: th.colors.surface, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  addText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  addPlus: { color: th.colors.accent },
});
