/**
 * SeriesDock — la hoja de una serie (P26-02, §5.3): sale abajo sin oscurecer ni
 * tapar la tabla, y tocar otro número con ella abierta solo le cambia el contenido.
 * Va DEBAJO del ScrollView de la pantalla, en el sitio del pie (`useDockScroll`).
 *
 *   Dock        el marco: título, «Listo» y el botón atrás de Android, que la cierra
 *   QuickRow    los valores habituales
 *   Stepper     `StepField` centrado sobre su caja
 *   SeriesDock  el contenido según `sel`
 *
 * `pickCell(rows, i, campo, field)` (editorRows) arma el `sel` al tocar una celda.
 */
import { useEffect, useRef } from 'react';
import { View, Pressable, ScrollView, StyleSheet, BackHandler, useWindowDimensions } from 'react-native';
import Reanimated, { SlideInDown } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import StepField from '../ui/StepField';
import SegmentedControl from '../ui/SegmentedControl';
import { MenuRow, Section } from '../ui/MenuList';
import { Bold } from './ProgressionSheet';
import { Chevron } from './Chevron';
import { spacing, textStyles, lh, LINE, withOpacity } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { ROW_TYPES, MAX_SETS, isDerived, isPlus, loOf, rangeText, effortText, removeRow, retype, pickCell } from '../../utils/editorRows';

const KEY = { normal: 'Normal', prev: 'Prev', amrap: 'Amrap', drop: 'Drop', rp: 'Rp' };
const EXAMPLE = { normal: '5', prev: '−10 %', amrap: '5+', drop: '−20 %', rp: '15 s' };
const PRESETS = {
  target: [3, 5, 6, 8, 10, 12],
  range:  [[5, 8], [6, 10], [8, 12], [10, 15], [12, 20]],
  pct:    [65, 70, 75, 80, 85, 90],
  rpe:    [6, 7, 8, 9, 10],
};

export function Dock({ title, onDone, children }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const { height } = useWindowDimensions();
  const done = useRef(onDone);
  useEffect(() => { done.current = onDone; });
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { done.current(); return true; });
    return () => sub.remove();
  }, []);
  return (
    <Reanimated.View entering={SlideInDown.duration(200)} style={styles.dock}>
      <View style={styles.top}>
        <View style={styles.flex}>{typeof title === 'string' ? <Text style={styles.title}>{title}</Text> : title}</View>
        <Pressable style={styles.done} onPress={onDone} accessibilityRole="button">
          <Text style={styles.doneText}>{t('exerciseEditor.dock.done')}</Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: height * 0.5 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" bounces={false}>
        {children}
      </ScrollView>
    </Reanimated.View>
  );
}

/** Valores habituales en fila: `items` = `[{ id, label }]` o números sueltos. */
export function QuickRow({ items, value, onPick }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.quick}>
      {items.map((x) => {
        const { id, label, wide } = typeof x === 'object' ? x : { id: x, label: x };
        const on = id === value;
        return (
          <Pressable key={id} style={[styles.chip, wide && styles.chipWide, on && styles.chipOn]} onPress={() => onPick(id)} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stepper(props) {
  const styles = useThemedStyles(makeStyles);
  return <View style={styles.stepper}><StepField boxed big {...props} /></View>;
}

/** Una frase de ayuda; `**negrita**`. */
export function DockHint({ text, center, warn }) {
  const styles = useThemedStyles(makeStyles);
  return <Bold text={text} style={[styles.hint, center && styles.center, warn && styles.warn]} boldStyle={styles.strong} />;
}

/**
 *   rows, onRows   las series separadas
 *   typed          se puede cambiar el tipo (reps y con peso); si no, la S solo duplica o quita
 *   setField       `(fila, i, campo, valor) → fila`; Preparar enlaza ahí peso y % o RPE
 *   kgText(i)      el peso que pone la app, en texto · `why(i)`: de dónde sale · `onPrepare`: el enlace a Preparar
 *   kgField(i)     las props del peso (y `hint`), donde se cambia (Preparar)
 *   goal           el % o el RPE que sale de un peso puesto a mano, en vez del de la fila
 *   est            `{ effort(i), text(i) }`: el RPE estimado y su explicación
 */
export default function SeriesDock({
  sel, onSel, rows, onRows, mode, timed, typed, startLabel, own, setField, kgText, why, onPrepare, kgField, goal, est,
}) {
  const { t, i18n } = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { i, c, b, all } = sel;
  const r = rows[i];
  const d = (key, o) => t(`exerciseEditor.dock.${key}`, o);
  const ctx = own ? { context: 'own' } : null;
  const [from, to] = all ? b : [i, i];
  const type  = r.type ?? 'normal';
  const close = () => onSel(null);

  const patch = (fn) => onRows(rows.map((x, j) => (j >= from && j <= to ? fn(x, j) : x)));
  const set   = (field, v) => patch((x, j) => (setField ? setField(x, j, field, v) : { ...x, [field]: v }));
  // Un extremo del rango arrastra al otro si lo cruza.
  const setEnd = (k, v) => set('target', k === 0 ? [v, Math.max(v, r.target[1])] : [Math.min(v, r.target[0]), v]);

  if (c === 'est') {
    const o = est.effort(i);
    const e = effortText(o);
    return (
      <Dock title={d('estTitle', { n: i + 1 })} onDone={close}>
        {!o ? <DockHint text={d('estNone', ctx)} /> : (
          <View style={styles.piece}>
            {o.bad ? <Text style={[styles.big, styles.warn]}>{t('exerciseEditor.next.noReps')}</Text> : (
              <Text style={styles.big}>
                <Text style={styles.bigUnit}>RPE </Text>{e.rpe}<Text style={styles.bigUnit}>{'  =  RIR '}</Text>{e.rir}
              </Text>
            )}
            <DockHint
              center text={[o.bad ? null : o.rir >= 5 ? d('leftMany', ctx) : d('left', { count: o.rir, ...ctx }), est.text(i)].filter(Boolean).join(' ')}
            />
          </View>
        )}
      </Dock>
    );
  }

  const title = (
    <Pressable
      style={styles.who} onPress={() => onSel({ ...sel, type: !sel.type })}
      accessibilityRole="button" accessibilityState={{ expanded: !!sel.type }}
    >
      <Text style={styles.ix}>{`S${i + 1}`}</Text>
      {typed && <Text style={styles.title}>{t(`exerciseEditor.rows.t${KEY[type]}`)}</Text>}
      <Chevron open={!!sel.type} color={th.colors.accent} />
    </Pressable>
  );

  if (sel.type) {
    const offWhy = (k) => (i === 0 && k !== 'normal' && k !== 'amrap' ? t('exerciseEditor.rows.offFirst')
      : mode === 'pct' && k === 'prev' ? t('exerciseEditor.rows.offPct') : null);
    const pick = (k) => {
      const next = k === type ? rows : retype(rows, i, k, { mode });
      if (next !== rows) onRows(next);
      onSel(pickCell(next, i, 'target'));
    };
    return (
      <Dock title={title} onDone={close}>
        {typed && <Section style={styles.types}>
          {ROW_TYPES.map((k) => {
            const off = offWhy(k);
            return (
              <MenuRow
                key={k} label={t(`exerciseEditor.rows.t${KEY[k]}`)} labelColor={type === k ? th.colors.accent : undefined}
                sub={off ?? t(`exerciseEditor.rows.d${KEY[k]}`)} subLines={3}
                disabled={!!off} status={off ? null : <Text style={styles.example}>{EXAMPLE[k]}</Text>}
                onPress={off ? undefined : () => pick(k)} accessibilityRole="button" accessibilityState={{ selected: type === k, disabled: !!off }}
              />
            );
          })}
        </Section>}
        <View style={styles.quick}>
          <Pressable
            style={[styles.chip, rows.length >= MAX_SETS && styles.off]} disabled={rows.length >= MAX_SETS} accessibilityRole="button"
            onPress={() => { onRows([...rows.slice(0, i + 1), ...rows.slice(i)]); close(); }}
          >
            <Text style={styles.chipText}>{d('duplicate', { n: i + 1 })}</Text>
          </Pressable>
          {rows.length > 1 && (
            <Pressable style={styles.chip} onPress={() => { onRows(removeRow(rows, i)); close(); }} accessibilityRole="button">
              <Text style={[styles.chipText, styles.danger]}>{d('remove', { n: i + 1 })}</Text>
            </Pressable>
          )}
        </View>
      </Dock>
    );
  }

  const key = `${i}${c}${type}`;   // otra celda, otro campo: el borrador del anterior se cierra
  const scope = b[1] > b[0] && (
    <SegmentedControl
      options={[
        { id: 'all', label: b[1] - b[0] + 1 === rows.length ? d('scopeAll', { n: rows.length }) : d('scopeSome', { a: b[0] + 1, b: b[1] + 1 }) },
        { id: 'one', label: d('scopeOne', { n: i + 1 }) },
      ]}
      value={all ? 'all' : 'one'}
      onChange={(v) => onSel({ ...sel, all: v === 'all' })}
    />
  );
  const presets = (items, value, onPick) => <QuickRow items={items} value={value} onPick={onPick} />;
  const num = (n) => String(n).replace('.', i18n.language?.startsWith('es') ? ',' : '.');

  let body;
  if (c === 'target') {
    const lim = timed ? { min: 5, max: 300 } : { min: 1, max: 50 };
    body = Array.isArray(r.target) ? (
      <>
        <View style={styles.pair}>
          {[0, 1].map((k) => (
            <Stepper big={false} key={`${key}${k}`} {...lim} value={r.target[k]} unit={d(k ? 'max' : 'min')} onChange={(v) => setEnd(k, v)} />
          ))}
        </View>
        {!timed && presets(PRESETS.range.map((x) => ({ id: x.join('–'), label: rangeText(x) })), r.target.join('–'), (id) => set('target', id.split('–').map(Number)))}
      </>
    ) : (
      <>
        <View style={styles.piece}>
        <Stepper key={key} {...lim} value={loOf(r.target)} unit={timed ? 's' : isPlus(r) ? d('orMore') : t('exerciseEditor.next.reps', { count: loOf(r.target) })} onChange={(v) => set('target', v)} />
        {startLabel ? <DockHint center text={t('exerciseEditor.fieldStartReps')} /> : null}
        </View>
        {!timed && presets(PRESETS.target, r.target, (v) => set('target', v))}
      </>
    );
  } else if (c === 'pct') {
    body = (
      <>
        <Stepper key={key} value={goal ?? r.pct ?? 75} min={30} max={100} step={2.5} decimal unit="%" onChange={(v) => set('pct', v)} />
        {presets(PRESETS.pct, goal ?? r.pct, (v) => set('pct', v))}
      </>
    );
  } else if (c === 'rpe') {
    const rpe = goal ?? Math.round(r.rpe ?? 8);
    body = (
      <>
        <View style={styles.piece}>
        <Stepper key={key} value={rpe} min={6} max={10} unit="RPE" onChange={(v) => set('rpe', v)} />
        <DockHint center text={`RIR ${num(10 - rpe)} · ${d('left', { count: 10 - rpe, ...ctx })}`} />
        </View>
        {presets(PRESETS.rpe, rpe, (v) => set('rpe', v))}
      </>
    );
  } else if (kgField) {
    const { hint, ...kf } = kgField(i);
    body = (
      <>
        <View style={styles.piece}>
          <Stepper key={key} {...kf} onChange={(v) => set('kg', v)} />
          {hint ? <DockHint center text={hint} /> : null}
        </View>
        {rows.slice(from, to + 1).some((x) => x.kg > 0) && presets([{ id: 'calc', label: t('nextSession.backToRec') }], null, () => set('kg', null))}
      </>
    );
  } else {
    const drop = r.type === 'drop';
    body = (
      <>
        {!isDerived(r, mode) ? null : r.type === 'rp'
          ? <Stepper key={key} value={r.rest ?? 15} min={5} max={60} step={5} unit="s" onChange={(v) => set('rest', v)} />
          : <Stepper key={key} value={r.from ?? (drop ? -20 : -10)} min={-50} max={drop ? -5 : 50} step={5} unit="%" onChange={(v) => set('from', v)} />}
        <View style={styles.piece}>
          {kgText(i) ? (<>
            <Text style={styles.big}>{kgText(i)}</Text>
            <Text style={[styles.center, styles.title]}>{d('suggested')}</Text>
          </>) : null}
          {why(i) ? <DockHint center text={why(i)} /> : null}
        </View>
        {onPrepare && (
          <Pressable onPress={onPrepare} accessibilityRole="button" hitSlop={8}>
            <Text style={[styles.hint, styles.center]}>{d('otherKg')} <Text style={styles.link}>{d('prepareLink')}</Text></Text>
          </Pressable>
        )}
      </>
    );
  }
  return <Dock title={title} onDone={close}>{body}{scope || null}</Dock>;
}

const makeStyles = (th) => StyleSheet.create({
  dock: {
    flexShrink: 1, backgroundColor: th.colors.bg, borderTopLeftRadius: th.radius.lg, borderTopRightRadius: th.radius.lg,
    borderWidth: 1, borderBottomWidth: 0, borderColor: th.colors.border, paddingHorizontal: spacing.lg, paddingTop: spacing.sm,
  },
  top:   { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing.md },
  flex:  { flex: 1, minWidth: 0 },
  // Tres distancias: lo que explica un valor, pegado a él (`piece`); entre apartados, aire; y más antes del borde.
  body:  { gap: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.xxl },
  piece: { gap: spacing.sm2 },
  title: { ...textStyles.bodyStrong, color: th.colors.text },
  who:   { flexDirection: 'row', alignItems: 'center', gap: spacing.sm2, minHeight: 44, alignSelf: 'flex-start' },
  ix:    { ...textStyles.heading, color: th.colors.accent },
  done:  { minHeight: 44, justifyContent: 'center', paddingLeft: spacing.lg },
  doneText: { ...textStyles.button, color: th.colors.accent },

  stepper: { alignSelf: 'center', backgroundColor: th.colors.surface, borderRadius: th.radius.lg },
  pair:    { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  types:   { marginBottom: 0 },
  quick:   { flexDirection: 'row', gap: spacing.sm },
  chip:    { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface, alignItems: 'center', justifyContent: 'center' },
  chipWide: { flex: 1.8 },
  chipOn:  { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  chipText:   { ...textStyles.bodyStrong, color: th.colors.text, fontVariant: ['tabular-nums'] },
  chipTextOn: { color: th.colors.accent },
  off:     { opacity: 0.35 },
  danger:  { color: th.tint.red50 },
  example: { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'] },

  hint:    { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  strong:  { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.text },
  link:    { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.blue },
  center:  { textAlign: 'center' },
  big:     { ...textStyles.title, color: th.colors.text, textAlign: 'center', fontVariant: ['tabular-nums'] },
  bigUnit: { ...textStyles.body, color: th.colors.mutedLight },
  warn:    { color: th.colors.orange },
});
