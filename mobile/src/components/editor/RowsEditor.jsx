/**
 * RowsEditor — las filas de series de un ejercicio (P24-07; hoja por fila, P25-06):
 *
 *   · una fila: sus campos en el sitio (`RowFields`);
 *   · varias: la tabla; tocar una fila llama a `onOpenRow(i)` y quien la usa abre
 *     su hoja (`RowSheet`) con los mismos `RowFields`. La tabla no cambia.
 *
 * Solo pinta: `rows` y `onRows(next)`. `orig` = las filas al entrar en el editor
 * (lo cambiado sale en naranja; las reps, con «antes N»). Lo usan el editor y
 * Preparar, que añade:
 *   · `extra` (tabla) = { kgLabel, kg(i), kgChg(i), effort(i) }: las columnas Kg y
 *     RPE estimado, en vez de las del modo;
 *   · `field(clave, props, i)` (campos): cambia las props de un campo;
 *   · `kgField(i)`: las props del campo Peso, que va el último.
 *
 * `sub(i)`: una línea pequeña bajo el % (los kilos que salen); `warn(i)`: el aviso
 * bajo la fila.
 *
 * Tipos de fila (P24-17, §20.6; maqueta tipos-fila-3.html), solo con `typed`
 * (reps y con peso): «+ Añadir fila» abre la hoja de tipos, y los campos empiezan
 * con «Tipo de fila ›» y enseñan solo los de su tipo.
 */
import { Children, useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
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
import { loOf, ROW_TYPES, isPlus, isDerived, fromText, effortText, asNormal } from '../../utils/editorRows';

const CHEVRON_MS = 200;
// El ejemplo de cada tipo en la hoja (§20.6.1), en lima.
const EXAMPLE = { normal: '3 × 5', prev: '3 × 5 · −10 %', amrap: '1 × 5+', drop: '1 × 8+ · −20 %', rp: '2 × 3+ · 15 s' };
const KEY = { normal: 'Normal', prev: 'Prev', amrap: 'Amrap', drop: 'Drop', rp: 'Rp' };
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

// El chevron de lo que se abre en el sitio gira 90° (Reanimated, como el de «Cómo progresa»).
export function Chevron({ open, color }) {
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => { p.set(withTiming(open ? 1 : 0, { duration: CHEVRON_MS, easing: Easing.out(Easing.cubic) })); }, [open, p]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.get() * 90}deg` }] }));
  return <Reanimated.View style={style}><ArrowIcon size={11} color={color} /></Reanimated.View>;
}

/** Los campos de un grupo, separados por una línea fina con sangría (P25 §10.1). */
function LinedFields({ children }) {
  const styles = useThemedStyles(makeStyles);
  return Children.toArray(children).map((c, i) => (
    <View key={i} style={styles.lined}>
      {i > 0 && <View style={styles.hair} />}
      {c}
    </View>
  ));
}

// La hoja de tipos (§20.6.1): nombre, frase y ejemplo; lo que no vale, en gris con su porqué.
// `index` = la fila cuyo tipo se elige (`rows.length` = una nueva).
function TypeSheet({ visible, onClose, title, index, current, mode, rmFixed, onPick }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const offWhy = (k) => (index === 0 && k !== 'normal' && k !== 'amrap' ? t('exerciseEditor.rows.offFirst')
    : mode === 'pct' && k === 'prev' ? t('exerciseEditor.rows.offPct') : null);
  return (
    <DragSheet visible={visible} onClose={onClose} title={title}>
      <Section>
        {ROW_TYPES.map((k) => {
          const why = offWhy(k);
          return (
            <SheetRow
              key={k}
              label={t(`exerciseEditor.rows.t${KEY[k]}`)}
              labelColor={current === k ? th.colors.accent : undefined}
              sub={why ?? t(`exerciseEditor.rows.d${KEY[k]}${k === 'amrap' && rmFixed ? 'Fixed' : ''}`)}
              subLines={3}
              disabled={!!why}
              status={why ? null : <Text style={styles.example}>{EXAMPLE[k]}</Text>}
              onPress={why ? undefined : () => onPick(k)}
              accessibilityRole="button"
              accessibilityState={{ selected: current === k, disabled: !!why }}
            />
          );
        })}
      </Section>
    </DragSheet>
  );
}

/** Los campos de la fila `index`: los de su tipo y los del modo. */
export function RowFields({ rows, index: i, orig, mode, rpeOn, timed, typed, startLabel, rmFixed, onRows, field, kgField, warn }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [typeOpen, setTypeOpen] = useState(false);
  const R = typed || !rows[i].type ? rows[i] : asNormal(rows[i]);
  const O = orig?.[i];

  const patch = (over) => onRows(rows.map((r, j) => (j === i ? { ...r, ...over } : r)));
  const setTarget = (k, v) => {
    const cur = R.target;
    if (!Array.isArray(cur)) return patch({ target: v });
    patch({ target: k === 0 ? [v, Math.max(v, cur[1])] : [Math.min(v, cur[0]), v] });
  };
  // Cambiar el tipo conserva las series.
  const pick = (k) => onRows(rows.map((r, j) => (j === i ? { ...makeRow(k, rows[i - 1] ?? r, { mode, rpeOn }), sets: r.sets } : r)));
  const before = (v, ov) => (ov != null && ov !== v ? t('exerciseEditor.rows.before', { n: ov }) : undefined);
  const box = (key, props) => (
    <View key={key} style={styles.stepRow}><StepField boxed {...props} {...field?.(key, props, i)} /></View>
  );

  const out = [];
  if (typed) {
    out.push(
      <Pressable key="type" style={[styles.stepRow, styles.typeRow]} onPress={() => setTypeOpen(true)} accessibilityRole="button">
        <Text style={styles.typeLabel}>{t('exerciseEditor.rows.type')}</Text>
        <View style={styles.typeValue}>
          <Text style={styles.typeText}>{t(`exerciseEditor.rows.t${KEY[R.type ?? 'normal']}`)}</Text>
          <ArrowIcon size={11} color={th.colors.mutedLight} />
        </View>
      </Pressable>,
    );
  }
  out.push(box('sets', {
    label: t('exerciseEditor.fieldSets'), value: R.sets, min: 1, max: 10,
    changed: O && O.sets !== R.sets, onChange: (v) => patch({ sets: v }),
  }));
  // «Las que salgan»: un mínimo, «8+».
  if (isPlus(R)) {
    out.push(box('target', { label: t('exerciseEditor.rows.fieldMin'), value: loOf(R.target), min: 1, max: 50, unit: '+', onChange: (v) => patch({ target: v }) }));
  }
  const range = Array.isArray(R.target);
  const lim = timed ? { min: 5, max: 300, unit: 's' } : { min: 1, max: 50 };
  (isPlus(R) ? [] : range ? [0, 1] : [null]).forEach((k) => {
    const v = k == null ? R.target : R.target[k];
    const ov = O ? (k == null ? loOf(O.target) : Array.isArray(O.target) ? O.target[k] : O.target) : null;
    const label = timed
      ? t(range ? (k === 0 ? 'exerciseEditor.fieldMinTime' : 'exerciseEditor.fieldMaxTime') : 'exerciseEditor.fieldStartTime')
      : t(range ? (k === 0 ? 'exerciseEditor.fieldMinReps' : 'exerciseEditor.fieldMaxReps') : startLabel ? 'exerciseEditor.fieldStartReps' : 'exerciseEditor.fieldFixedReps');
    out.push(box(k == null ? 'target' : `target${k}`, {
      label, value: v, ...lim, changed: ov != null && ov !== v, note: before(v, ov),
      onChange: (x) => setTarget(k ?? 0, x),
    }));
  });
  if (isDerived(R, mode) && R.type !== 'rp') {
    const drop = R.type === 'drop';
    out.push(box('from', { label: t('exerciseEditor.rows.fieldFrom'), value: R.from ?? (drop ? -20 : -10), min: -50, max: drop ? -5 : 50, step: 5, unit: '%', onChange: (v) => patch({ from: v }) }));
  }
  if (R.type === 'rp') {
    out.push(box('rest', { label: t('exerciseEditor.rows.fieldRestBefore'), value: R.rest ?? 15, min: 5, max: 60, step: 5, unit: 's', onChange: (v) => patch({ rest: v }) }));
  }
  if (mode === 'pct' && R.type !== 'rp') {
    out.push(
      <View key="pct">
        {box('pct', { label: t('exerciseEditor.rows.fieldPct'), value: R.pct ?? 75, min: 30, max: 100, step: 2.5, decimal: true, unit: '%', onChange: (v) => patch({ pct: v }) })}
        {warn ? <Text style={[styles.warn, styles.warnField]}>{`⚠ ${warn}`}</Text> : null}
      </View>,
    );
  }
  if (rpeOn && (!R.type || R.type === 'amrap')) {
    out.push(box('rpe', { label: t('exerciseEditor.rows.fieldRpe'), value: Math.round(R.rpe ?? 8), min: 6, max: 10, step: 1, onChange: (v) => patch({ rpe: v }) }));
  }
  const kg = kgField?.(i);
  if (kg) out.push(<View key="kg" style={styles.stepRow}><StepField boxed {...kg} /></View>);

  return (
    <>
      <LinedFields>{out}</LinedFields>
      {typed && (
        <TypeSheet
          visible={typeOpen} onClose={() => setTypeOpen(false)} title={t('exerciseEditor.rows.type')}
          index={i} current={R.type ?? 'normal'} mode={mode} rmFixed={rmFixed} onPick={pick}
        />
      )}
    </>
  );
}

// `rmFixed`: el 1RM es fijo, así que «Las que salgan» no lo toca (su frase lo calla).
export default function RowsEditor({ rows: rowsIn, orig, mode, rpeOn, timed, typed, startLabel, onOpenRow, onRows, extra, rmFixed, field, kgField, sub, warn }) {
  const { t, i18n } = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  // Sin tipos (Tiempo o sin peso) todas son normales.
  const rows   = typed ? rowsIn : rowsIn.map((r) => (r.type ? asNormal(r) : r));
  const [adding, setAdding] = useState(false);
  const cols = ['sets', 'reps', ...(extra ? ['kg', 'est'] : [
    ...(mode === 'pct' ? ['pct'] : []), ...(rpeOn ? ['rpe'] : []), ...(rows.some((r) => isDerived(r, mode)) ? ['from'] : []),
  ])];
  const colName = {
    sets: t('exerciseEditor.rows.colSets'), reps: t(timed ? 'exerciseEditor.rows.colTime' : 'exerciseEditor.rows.colReps'),
    pct: t('exerciseEditor.rows.colPct'), rpe: t('exerciseEditor.rows.colRpe'), est: t('exerciseEditor.rows.colRpe'),
    kg: extra?.kgLabel, from: t('exerciseEditor.rows.colWeight'),
  };
  const fromCell = (R) => `${fromText(R)}${R.type === 'drop' ? ` · ${t('exerciseEditor.rows.noRest')}` : R.type === 'rp' ? ` · ${R.rest ?? 15} s` : ''}`;
  const cell = (R, k, i) => (k === 'sets' ? R.sets
    : k === 'reps' ? (Array.isArray(R.target) ? `${R.target[0]}–${R.target[1]}` : `${R.target}${isPlus(R) ? '+' : ''}`)
    : k === 'pct' ? (R.type === 'rp' ? '=' : <>{String(R.pct ?? 75).replace('.', i18n.language?.startsWith('es') ? ',' : '.')}<Text style={styles.unit}> %</Text></>)
    : k === 'kg' ? extra.kg(i) ?? '—' : k === 'est' ? effortText(extra.effort(i)).rpe
    : k === 'from' ? (isDerived(R, mode) ? fromCell(R) : '·')
    : R.rpe != null && (!R.type || R.type === 'amrap') ? Math.round(R.rpe) : '—');

  return (
    <View style={styles.group}>
      {rows.length === 1 ? (
        <View style={styles.one}>
          <RowFields
            rows={rows} index={0} orig={orig} mode={mode} rpeOn={rpeOn} timed={timed} typed={typed} startLabel={startLabel}
            rmFixed={rmFixed} onRows={onRows} field={field} kgField={kgField} warn={warn?.(0)}
          />
        </View>
      ) : (
        <>
          <View style={[styles.line, styles.head]}>
            <View style={styles.ixCol} />
            {cols.map((k) => <Text key={k} style={[styles.headText, styles.cellCol]} numberOfLines={1}>{colName[k].toUpperCase()}</Text>)}
            <View style={styles.chCol} />
          </View>
          {rows.map((R, i) => {
            const O = orig?.[i];
            const w = warn?.(i);
            return (
              <Pressable key={i} style={styles.tr} onPress={() => onOpenRow(i)} accessibilityRole="button">
                <View style={[styles.line, styles.cells, !extra && mode === 'pct' && styles.cellsPct]}>
                  <Text style={styles.ix}>{isDerived(R, mode) ? '↳' : i + 1}</Text>
                  {cols.map((k) => {
                    const chg = (O && ((k === 'sets' && O.sets !== R.sets) || (k === 'reps' && JSON.stringify(O.target) !== JSON.stringify(R.target)))) || (k === 'kg' && extra.kgChg(i));
                    const est = k === 'est' ? extra.effort(i) : null;
                    const small = k === 'pct' ? sub?.(i) : null;
                    return (
                      <View key={k} style={styles.cellBox}>
                        <Text style={[styles.cellText, k === 'from' && styles.cellSmall, k === 'est' && styles.dim, chg && styles.chg, est?.bad && styles.bad]} numberOfLines={1}>{cell(R, k, i)}</Text>
                        {small ? <Text style={styles.unit} numberOfLines={1}>{small}</Text> : null}
                      </View>
                    );
                  })}
                  <View style={styles.chCol}><ArrowIcon size={11} color={th.colors.muted} /></View>
                </View>
                {w ? <Text style={[styles.warn, styles.warnRow]}>{`⚠ ${w}`}</Text> : null}
              </Pressable>
            );
          })}
        </>
      )}
      <Pressable
        style={styles.add} accessibilityRole="button"
        onPress={typed ? () => setAdding(true) : () => onRows([...rows, { ...rows[rows.length - 1] }])}
      >
        <Text style={styles.addText}><Text style={styles.addPlus}>+</Text>{` ${t('exerciseEditor.rows.add')}`}</Text>
      </Pressable>

      <TypeSheet
        visible={adding} onClose={() => setAdding(false)} title={t('exerciseEditor.rows.addTitle')}
        index={rows.length} mode={mode} rmFixed={rmFixed}
        onPick={(k) => onRows([...rows, makeRow(k, rows[rows.length - 1], { mode, rpeOn })])}
      />
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  // Como `optGroup` del editor: el contenedor recorta, 2 de aire entre filas.
  group: { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  one:   { backgroundColor: th.colors.surface },
  // Fila con − / +: el `surface` que pide el control y el alto de `NavRow grouped` (D5).
  lined: { backgroundColor: th.colors.surface },
  hair:  { height: StyleSheet.hairlineWidth, backgroundColor: th.colors.border, marginLeft: spacing.lg },
  stepRow: { minHeight: GROUPED_ROW_H, paddingHorizontal: spacing.lg, justifyContent: 'center' },
  // Tabla: número · columnas a partes iguales y centradas · chevron.
  line:    { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg },
  head:    { backgroundColor: th.colors.surface, paddingTop: spacing.md, paddingBottom: spacing.xs2 },
  tr:      { backgroundColor: th.colors.surface },
  cells:   { height: 50 },
  cellsPct: { height: 58 },   // el % lleva los kilos debajo
  ixCol:   { width: 28 },
  chCol:   { width: 20, alignItems: 'flex-end' },
  cellCol: { flex: 1, textAlign: 'center' },
  cellBox: { flex: 1, alignItems: 'center' },
  headText: { ...textStyles.caps, color: th.colors.muted },
  // El número de fila, siempre lima: en gris se leía como un dato más (21-dic, usuario).
  ix:      { ...textStyles.indexGlyphSm, color: th.colors.accent, width: 28 },
  cellText: { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  cellSmall: { ...textStyles.labelStrong },
  unit:    { ...textStyles.label, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  dim:     { color: th.colors.mutedLight },
  chg:     { color: th.colors.orange },
  bad:     { color: th.colors.redText },
  warn:    { ...textStyles.label, color: th.colors.orange },
  warnRow: { textAlign: 'center', paddingHorizontal: spacing.lg, paddingBottom: spacing.sm2 },
  warnField: { paddingHorizontal: spacing.lg, paddingBottom: spacing.md, marginTop: -spacing.xs2 },
  // «Tipo de fila · Normal ›», como una fila de ajustes.
  typeRow:   { minHeight: OPT_ROW_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  typeLabel: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  typeValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typeText:  { ...textStyles.bodyStrong, color: th.colors.text },
  example:   { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'] },
  add: {
    backgroundColor: th.colors.surface, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
  addText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  addPlus: { color: th.colors.accent },
});
