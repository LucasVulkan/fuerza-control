/**
 * SeriesDock — la hoja de una serie (P26-02, §5.3): sale abajo sin oscurecer ni
 * tapar la tabla, y tocar otro número con ella abierta solo le cambia el contenido.
 * Va DEBAJO del ScrollView de la pantalla, en el sitio del pie (`useDockScroll`).
 *
 *   Dock        el marco: título, «Listo» y el botón atrás de Android, que la cierra
 *   QuickRow    los valores habituales
 *   Stepper     una fila de ajuste: el nombre a la izquierda, − 5 + a la derecha y su nota debajo
 *   SeriesDock  el contenido según `sel`
 *
 * `pickCell(rows, i, campo, field)` (editorRows) arma el `sel` al tocar una celda.
 */
import { useEffect, useRef, useState } from 'react';
import { View, Pressable, ScrollView, StyleSheet, BackHandler, Platform, AccessibilityInfo, useWindowDimensions } from 'react-native';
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
import { ROW_TYPES, MAX_SETS, isDerived, isPlus, loOf, rangeText, effortText, removeRow, retype, rescope, pickCell } from '../../utils/editorRows';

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

export function Stepper({ hint, ...props }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.field}>
      <StepField boxed big {...props} />
      {hint ? <View style={styles.fieldHint}><DockHint text={hint} /></View> : null}
    </View>
  );
}

/** Una frase de ayuda; `**negrita**`. */
export function DockHint({ text }) {
  const styles = useThemedStyles(makeStyles);
  return <Bold text={text} style={styles.hint} boldStyle={styles.strong} />;
}

/**
 *   rows, onRows   las series separadas; `onRows(filas, aviso)`: con aviso lleva Deshacer
 *   typed          se puede cambiar el tipo (reps y con peso); si no, la S solo duplica o quita
 *   setField       `(fila, i, campo, valor) → fila`; Preparar enlaza ahí peso y % o RPE
 *   kgText(i)      el peso que pone la app, en texto · `why(i)`: de dónde sale · `onPrepare`: el enlace a Preparar
 *   kgField(i)     las props del peso (y `hint`), donde se cambia (Preparar)
 *   goal           el % o el RPE que sale de un peso puesto a mano, en vez del de la fila
 *   stepNote(i)    `stepText`: a qué RPE sale de verdad el peso redondeado al escalón
 *   est            `{ effort(i), text(i) }`: el RPE estimado y su explicación
 */
export default function SeriesDock({
  sel, onSel, rows, onRows, mode, timed, typed, startLabel, own, setField, kgText, why, onPrepare, kgField, goal, stepNote, est,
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

  // Cómo estaban las series al empezar a cambiar esta celda. `b` nace con cada toque
  // en la tabla (`pickCell`), así que dice si sigue siendo la misma.
  const [snap, setSnap] = useState(null);
  const was = snap?.b === b ? snap : null;
  const patch = (fn) => {
    setSnap((s) => (s?.b === b ? s : { b, rows, kg: kgText?.(i) }));
    onRows(rows.map((x, j) => (j >= from && j <= to ? fn(x, j) : x)));
  };
  const setScope = (v) => {
    if (was) onRows(rescope(rows, was.rows, i, b, v === 'all'));
    onSel({ ...sel, all: v === 'all' });
  };
  // El peso que sale de lo que se cambia. Siempre a la vista: si saliera solo al
  // cambiar, la hoja crecería y el + se movería bajo el dedo.
  const kgNow  = c === 'target' || c === 'pct' || c === 'rpe' ? kgText?.(i) : null;
  const kgLine = !kgNow ? null : was?.kg && was.kg !== kgNow ? d('kgWas', { kg: kgNow, was: was.kg }) : d('kgNow', { kg: kgNow });
  // El escalón no siempre llega al RPE pedido: el RPE se queda y aquí se dice cuál saldrá.
  const step = c === 'rpe' || c === 'kg' ? stepNote?.(i) : null;
  const say = !was ? null : step?.off ? `${step.title}. ${step.sub}` : kgLine?.replaceAll('**', '') ?? null;
  useEffect(() => { if (say && Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(say); }, [say]);
  const set   = (field, v) => patch((x, j) => (setField ? setField(x, j, field, v) : { ...x, [field]: v }));
  // Un extremo del rango arrastra al otro si lo cruza.
  const setEnd = (k, v) => set('target', k === 0 ? [v, Math.max(v, r.target[1])] : [Math.min(v, r.target[0]), v]);

  if (c === 'est') {
    const o = est.effort(i);
    const e = effortText(o);
    return (
      <Dock title={d('estTitle', { n: i + 1 })} onDone={close}>
        {!o ? <DockHint text={d('estNone', ctx)} /> : (
          <View style={styles.info}>
            {o.bad ? <Text style={[styles.big, styles.warn]}>{t('exerciseEditor.next.noReps')}</Text> : (
              <Text style={styles.big}>
                <Text style={styles.bigUnit}>RPE </Text>{e.rpe}<Text style={styles.bigUnit}>{'  =  RIR '}</Text>{e.rir}
              </Text>
            )}
            <DockHint
              text={[o.bad ? null : o.rir >= 5 ? d('leftMany', ctx) : d('left', { count: o.rir, ...ctx }), est.text(i), est.up?.(i) ? d('afterUp') : null].filter(Boolean).join(' ')}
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
      {typed && sel.type ? <Text style={styles.title}>{d('typeOf', { n: i + 1 })}</Text> : (<>
        <Text style={styles.ix}>{`S${i + 1}`}</Text>
        {typed && <Text style={styles.title}>{t(`exerciseEditor.rows.t${KEY[type]}`)}</Text>}
      </>)}
      <Chevron open={!!sel.type} color={th.colors.accent} />
    </Pressable>
  );

  if (sel.type) {
    const offWhy = (k) => (i === 0 && k !== 'normal' && k !== 'amrap' ? t('exerciseEditor.rows.offFirst')
      : mode === 'pct' && k === 'prev' ? t('exerciseEditor.rows.offPct') : null);
    const pick = (k) => {
      const end = sel.rest ? rows.length - 1 : i;
      let next = rows;
      for (let j = i; j <= end; j++) if ((next[j].type ?? 'normal') !== k) next = retype(next, j, k, { mode });
      const name = t(`exerciseEditor.rows.t${KEY[k]}`);
      if (next !== rows) onRows(next, end > i ? d('toastTypeMany', { a: i + 1, b: end + 1, type: name }) : d('toastType', { n: i + 1, type: name }));
      onSel(pickCell(next, i, 'target'));
    };
    return (
      <Dock title={title} onDone={close}>
        {typed && i < rows.length - 1 && (
          <Scope
            many={i ? d('scopeSome', { a: i + 1, b: rows.length }) : d('scopeAll', { n: rows.length })} one={d('scopeOne', { n: i + 1 })}
            value={sel.rest ? 'all' : 'one'} onChange={(v) => onSel({ ...sel, rest: v === 'all' })}
          />
        )}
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
            <Pressable style={styles.chip} onPress={() => { onRows(removeRow(rows, i), d('toastRemoved', { n: i + 1 })); close(); }} accessibilityRole="button">
              <Text style={[styles.chipText, styles.danger]}>{d('remove', { n: i + 1 })}</Text>
            </Pressable>
          )}
        </View>
      </Dock>
    );
  }

  const key = `${i}${c}${type}`;   // otra celda, otro campo: el borrador del anterior se cierra
  const scope = b[1] > b[0] && (
    <Scope
      many={b[1] - b[0] + 1 === rows.length ? d('scopeAll', { n: rows.length }) : d('scopeSome', { a: b[0] + 1, b: b[1] + 1 })}
      one={d('scopeOne', { n: i + 1 })} value={all ? 'all' : 'one'} onChange={setScope}
    />
  );
  const presets = (items, value, onPick) => <QuickRow items={items} value={value} onPick={onPick} />;
  const num = (n) => String(n).replace('.', i18n.language?.startsWith('es') ? ',' : '.');

  let body;
  if (c === 'target') {
    const lim = { ...(timed ? { min: 5, max: 300 } : { min: 1, max: 50 }), unit: timed ? 's' : undefined };
    body = Array.isArray(r.target) ? (
      <>
        <View style={styles.fields}>
          {[0, 1].map((k) => (
            <Stepper key={`${key}${k}`} {...lim} label={d(k ? 'max' : 'min')} value={r.target[k]} onChange={(v) => setEnd(k, v)} />
          ))}
        </View>
        {!timed && presets(PRESETS.range.map((x) => ({ id: x.join('–'), label: rangeText(x) })), r.target.join('–'), (id) => set('target', id.split('–').map(Number)))}
      </>
    ) : (
      <>
        <Stepper
          key={key} {...lim} value={loOf(r.target)} onChange={(v) => set('target', v)}
          label={timed ? t('exerciseEditor.rows.colTime') : startLabel ? t('exerciseEditor.fieldStartReps') : d(isPlus(r) ? 'repsMin' : 'reps')}
        />
        {!timed && presets(PRESETS.target, r.target, (v) => set('target', v))}
      </>
    );
  } else if (c === 'pct') {
    body = (
      <>
        <Stepper key={key} label={t('exerciseEditor.rows.colPct')} value={goal ?? r.pct ?? 75} min={30} max={100} step={2.5} decimal unit="%" onChange={(v) => set('pct', v)} />
        {presets(PRESETS.pct, goal ?? r.pct, (v) => set('pct', v))}
      </>
    );
  } else if (c === 'rpe') {
    const rpe = goal ?? Math.round(r.rpe ?? 8);
    body = (
      <>
        <Stepper
          key={key} label={t('exerciseEditor.rows.colRpe')} value={rpe} min={6} max={10} onChange={(v) => set('rpe', v)}
          hint={`RIR ${num(10 - rpe)} · ${d('left', { count: 10 - rpe, ...ctx })}`}
        />
        {presets(PRESETS.rpe, rpe, (v) => set('rpe', v))}
      </>
    );
  } else if (kgField) {
    body = (
      <>
        <Stepper key={key} label={d('weight')} {...kgField(i)} onChange={(v) => set('kg', v)} />
        {rows.slice(from, to + 1).some((x) => x.kg > 0) && presets([{ id: 'calc', label: t('nextSession.backToRec') }], null, () => set('kg', null))}
      </>
    );
  } else {
    const drop = r.type === 'drop';
    body = (
      <>
        {!isDerived(r, mode) ? null : r.type === 'rp'
          ? <Stepper key={key} label={t('exerciseEditor.rows.tagRp')} value={r.rest ?? 15} min={5} max={60} step={5} unit="s" onChange={(v) => set('rest', v)} />
          : <Stepper key={key} label={d('weight')} value={r.from ?? (drop ? -20 : -10)} min={-50} max={drop ? -5 : 50} step={5} unit="%" onChange={(v) => set('from', v)} />}
        <View style={styles.info}>
          {kgText(i) ? <Text style={styles.say}><Text style={styles.big}>{kgText(i)}</Text>{` ${d('suggested')}`}</Text> : null}
          {why(i) ? <DockHint text={why(i)} /> : null}
          {own ? <DockHint text={d('ownKg')} /> : null}
          {onPrepare && (
            <Pressable style={styles.linkRow} onPress={onPrepare} accessibilityRole="button" hitSlop={8}>
              <Text style={styles.hint}>{d('otherKg')} <Text style={styles.link}>{d('prepareLink')}</Text></Text>
            </Pressable>
          )}
        </View>
      </>
    );
  }
  return (
    <Dock title={title} onDone={close}>
      {scope || null}
      {body}
      {step && (step.off || c === 'rpe') ? (
        <View style={[styles.step, step.off && styles.stepOff]} accessibilityLiveRegion="polite">
          {step.off ? <Text style={styles.stepTitle}>{step.title}</Text> : <DockHint text={kgLine} />}
          <Text style={styles.stepSub}>{step.sub}</Text>
        </View>
      ) : kgLine ? <View accessibilityLiveRegion="polite"><DockHint text={kgLine} /></View> : null}
    </Dock>
  );
}

/** «Aplicar a»: encima de lo que se cambia, para verlo antes de tocar. */
function Scope({ many, one, value, onChange }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.scope}>
      <Text style={styles.scopeText}>{t('exerciseEditor.dock.applyTo')}</Text>
      <View style={styles.flex}>
        <SegmentedControl options={[{ id: 'all', label: many }, { id: 'one', label: one }]} value={value} onChange={onChange} />
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  dock: {
    flexShrink: 1, backgroundColor: th.colors.bg, borderTopLeftRadius: th.radius.lg, borderTopRightRadius: th.radius.lg,
    borderWidth: 1, borderBottomWidth: 0, borderColor: th.colors.border, paddingHorizontal: spacing.lg, paddingTop: spacing.sm,
  },
  top:   { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: spacing.md },
  flex:  { flex: 1, minWidth: 0 },
  // De arriba abajo: a qué series va, la fila que se cambia, sus valores habituales y el peso que sale.
  body:  { gap: spacing.lg, paddingTop: spacing.xs2, paddingBottom: spacing.xxl },
  fields:    { gap: spacing.xs2 },
  field:     { backgroundColor: th.colors.surface, borderRadius: th.radius.md, paddingLeft: spacing.lg, paddingRight: spacing.xs2, paddingVertical: spacing.xs2 },
  fieldHint: { paddingRight: spacing.md, paddingBottom: spacing.sm2 },
  info:      { backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg, gap: spacing.sm2 },
  // Mide lo mismo con aviso (título y dos líneas) y sin él: el + no se mueve bajo el dedo.
  step:      { backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg, gap: spacing.xs2, minHeight: 92, justifyContent: 'center' },
  stepOff:   { backgroundColor: withOpacity(th.colors.orange, 0.15) },
  stepTitle: { ...textStyles.bodyStrong, color: th.colors.orange },
  stepSub:   { ...textStyles.label, color: th.colors.mutedLight },
  say:       { ...textStyles.itemTitleQuiet, color: th.colors.text, lineHeight: 26 },
  linkRow:   { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border, paddingTop: spacing.md, marginTop: spacing.xs2 },
  scope:     { flexDirection: 'row', alignItems: 'center', gap: spacing.lg },
  scopeText: { ...textStyles.body, color: th.colors.mutedLight },
  title: { ...textStyles.bodyStrong, color: th.colors.text },
  who:   { flexDirection: 'row', alignItems: 'center', gap: spacing.sm2, minHeight: 44, alignSelf: 'flex-start' },
  ix:    { ...textStyles.heading, color: th.colors.accent },
  done:  { minHeight: 44, justifyContent: 'center', paddingLeft: spacing.lg },
  doneText: { ...textStyles.button, color: th.colors.accent },

  types:   { marginBottom: 0 },
  quick:   { flexDirection: 'row', gap: spacing.sm },
  chip:    { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface, alignItems: 'center', justifyContent: 'center' },
  chipWide: { flex: 1.8 },
  chipOn:  { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  chipText:   { ...textStyles.bodyStrong, color: th.colors.text, fontVariant: ['tabular-nums'] },
  chipTextOn: { color: th.colors.accent },
  off:     { opacity: 0.35 },
  danger:  { color: th.colors.redText },
  example: { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'] },

  hint:    { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  strong:  { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.text },
  link:    { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.blue },
  big:     { ...textStyles.title, color: th.colors.text, fontVariant: ['tabular-nums'] },
  bigUnit: { ...textStyles.body, color: th.colors.mutedLight },
  warn:    { color: th.colors.orange },
});
