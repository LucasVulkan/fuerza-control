/**
 * ProgressionSheet — cómo progresa un ejercicio (P18 §7, P26 §6.1): una lista de
 * apartados con su valor a la vista; tocar uno lo despliega en el sitio y cierra
 * el que hubiera. Lo usan la hoja «Programar por» del editor y el alta de
 * ejercicio propio.
 *
 * Solo pinta. Lo de «dejar el estado coherente» tras un cambio (encender RPE,
 * pasar a un solo valor de inicio…) toca las series de cada pantalla y se queda
 * en quien la usa: aquí solo sale `onPatch(patch)`.
 *
 * `prog` es el formulario de `utils/progressionForm`; `ctx` = { def, sets,
 * metric, range }; min y max, lo que piden las series (para decir cuándo sube).
 */
import { useState, useEffect } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, {
  useSharedValue, useAnimatedStyle, withTiming, Easing, interpolate, FadeIn, LinearTransition,
} from 'react-native-reanimated';
import { Text } from '../ui/Text';
import { useTranslation } from 'react-i18next';
import { startKg } from '../../utils/oneRm';
import { upOptions, libraryStep } from '../../utils/progressionForm';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, lh, LINE } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import SegmentedControl from '../ui/SegmentedControl';
import StepField from '../ui/StepField';
import NumberChips from '../ui/NumberChips';
import AnimatedHeight from '../ui/AnimatedHeight';
import { Chevron } from './Chevron';

const UP_ORDER = ['weight', 'reps', 'time', 'none'];
// El mismo ritmo que AnimatedHeight (220 ms, out cubic): todo lo que se mueve va a la vez.
const SLIDE = LinearTransition.duration(220).easing(Easing.out(Easing.cubic));

// El relleno de lo elegido, como las fichas de etapa (StageCards) y las pestañas
// de Inicio: se llena de lima desde la esquina de arriba a la derecha.
const FILL_MS  = 450;
const EMPTY_MS = 200;

function useFill(on) {
  const p = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(on ? 1 : 0, { duration: on ? FILL_MS : EMPTY_MS, easing: Easing.out(Easing.cubic) }));
  }, [on, p]);
  return p;
}

/**
 * Un botón que se rellena al elegirlo. `face(on)` pinta su contenido con los
 * colores de cada estado; las dos caras se funden mientras entra el lima.
 * `bg` es el fondo en reposo; `faceStyle`, la colocación de las dos caras.
 */
export function FillButton({ on, disabled, onPress, style, bg, faceStyle, face, a11yLabel }) {
  const th = useTheme();
  const p  = useFill(on);
  const [r, setR] = useState(0);
  const circle = useAnimatedStyle(() => ({ transform: [{ scale: p.get() }] }));
  const offS   = useAnimatedStyle(() => ({ opacity: interpolate(p.get(), [0, 0.6], [1, 0], 'clamp') }));
  const onS    = useAnimatedStyle(() => ({ opacity: interpolate(p.get(), [0.4, 1], [0, 1], 'clamp') }));
  return (
    <Pressable
      onPress={onPress}
      style={style}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityState={{ selected: on, disabled }}
    >
      {({ pressed }) => (
        <View
          style={[fillStyles.box, { backgroundColor: bg }, pressed && fillStyles.pressed, disabled && fillStyles.off]}
          onLayout={(e) => setR(Math.ceil(Math.hypot(e.nativeEvent.layout.width, e.nativeEvent.layout.height)))}
        >
          <Reanimated.View style={[faceStyle, offS]}>{face(false)}</Reanimated.View>
          <Reanimated.View
            pointerEvents="none"
            style={[fillStyles.circle, { width: r * 2, height: r * 2, borderRadius: r, right: -r, top: -r, backgroundColor: th.colors.accent }, circle]}
          />
          <Reanimated.View pointerEvents="none" style={[StyleSheet.absoluteFill, faceStyle, onS]}>{face(true)}</Reanimated.View>
        </View>
      )}
    </Pressable>
  );
}

const fillStyles = StyleSheet.create({
  box:     { overflow: 'hidden', flexGrow: 1 },
  circle:  { position: 'absolute' },
  pressed: { transform: [{ scale: 0.96 }] },
  off:     { opacity: 0.4 },
});

/** Un apartado: título, el valor elegido y un chevron que gira. Su cuerpo va debajo, pegado. */
function SettingRow({ title, value, open, onToggle, children }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  // `layout`: al abrir o cerrar una fila, las de debajo se deslizan al ritmo de
  // AnimatedHeight en vez de saltar (él solo anima el borde de abajo de la hoja).
  return (
    <Reanimated.View layout={SLIDE}>
      <Pressable
        onPress={onToggle}
        style={({ pressed }) => [styles.row, open && styles.rowOpen, pressed && styles.rowPressed]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Text style={[styles.rowTitle, open && styles.rowTitleOn]}>{title}</Text>
        <Text style={styles.rowValue}>{value}</Text>
        <Chevron open={open} color={open ? th.colors.accent : th.colors.muted} />
      </Pressable>
      {/* Solo entra con un fundido: un `exiting` retrasaría el alto de la hoja y
          abrir una fila cerrando otra sumaría dos animaciones en vez de una. */}
      {open && <Reanimated.View entering={FadeIn.duration(180)} style={styles.rowBody}>{children}</Reanimated.View>}
    </Reanimated.View>
  );
}

/** «**negrita** y el resto»: la parte que importa de cada frase va en negrita. */
export function Bold({ text, style, boldStyle }) {
  return (
    <Text style={style}>
      {text.split('**').map((part, i) => (i % 2 ? <Text key={i} style={boldStyle}>{part}</Text> : part))}
    </Text>
  );
}

// `withStep`: el alta de ejercicio propio no tiene otra fila de Escalón, así que
// la hoja se lo sigue enseñando; en el editor vive en Más ajustes.
// `oneRm` = { kg, prefix }: el 1RM de hoy, para el ejemplo del peso de partida.
export default function ProgressionSheet({ prog, ctx, minReps, maxReps, minTime, maxTime, onPatch, withStep = false, oneRm = null }) {
  const styles = useThemedStyles(makeStyles);
  const { t, i18n } = useTranslation();
  const { label: weightLabel, toDisplay, stepShown, stepFrom } = useWeightUnit();
  const [openRow, setOpenRow] = useState(null);   // un apartado abierto como mucho
  const { def, sets } = ctx;
  const isTime    = ctx.metric === 'time';
  const repsFixed = !ctx.range;
  const assist    = def?.progressionDirection === 'decrease';
  const isWeight  = prog.up === 'weight';
  const hasStart  = isWeight && !assist && !isTime;   // peso de partida (P25-03)
  const libStep   = libraryStep(def, false);

  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const sayKey = isWeight
    ? (assist ? 'assist' : isTime ? 'weightTime' : repsFixed ? 'weightFixed' : 'weight')
    : prog.up;

  // La meta de Peso: el máximo del rango o las reps fijas; con Tiempo, los segundos.
  const repsTxt = (n) => t('progression.next.reps', { count: n });
  const goalTxt  = isTime ? `${maxTime} s` : repsTxt(repsFixed ? minReps : maxReps);
  const floorTxt = isTime ? `${minTime} s` : repsTxt(minReps);
  const majority = Math.floor(sets / 2) + 1;
  const times = prog.times ?? 1;   // P22: veces seguidas

  const hint = (txt) => <Text style={styles.hint}>{txt}</Text>;
  // El escalón del ejercicio es el salto más pequeño que permite su material: a él
  // se redondea el peso cuando sube un % y cuando baja un 10 %.
  const step = prog.step ?? libStep;
  const rk = (k, o) => t(`exerciseEditor.sheet.rows.${k}`, o);
  const seg = (ids, label, value, onChange) => (
    <SegmentedControl options={ids.map((id) => ({ id, label: label(id) }))} value={value} onChange={onChange} />
  );
  const stepControl = (
    <StepField horizontal flat label={t('exerciseEditor.stepSizeLabel')} unit={weightLabel}
      value={stepShown(step)} onChange={(v) => onPatch({ step: stepFrom(v) })} min={stepShown(0.25)} max={stepShown(10)} step={stepShown(0.25)} />
  );
  const upName = (id) => t(`exerciseEditor.sheet.tiles.${id === 'weight' && assist ? 'assist' : id}`);
  const offered = upOptions(ctx);
  const rows = [{
    id: 'up', title: rk('what'), value: upName(prog.up),
    body: (
      <View>
        {seg(UP_ORDER.filter((id) => offered.includes(id)), upName, prog.up, (id) => onPatch({ up: id, how: 'rules' }))}
        <Bold text={t(`exerciseEditor.sheet.say.${sayKey}`)} style={styles.hint} boldStyle={styles.sayBold} />
      </View>
    ),
  }];
  if (isWeight) {
    const pct = prog.incType === 'pct';
    rows.push({
      id: 'inc', title: rk(assist ? 'howMuchAssist' : 'howMuch'),
      value: `${assist ? '' : '+'}${pct ? `${prog.incPct} %` : `${num(stepShown(prog.incValue))} ${weightLabel}`}`,
      body: (<>
        {seg(['fixed', 'pct'], (id) => (id === 'pct' ? rk('optPct') : rk(`opt_${weightLabel}`)), prog.incType, (id) => onPatch({ incType: id }))}
        {pct ? (
          <View>
            <StepField horizontal flat unit="%" label={rk('each')} value={prog.incPct} onChange={(v) => onPatch({ incPct: v })} min={1} max={50} />
            {hint(rk('roundTo', { step: num(stepShown(step)), unit: weightLabel }))}
          </View>
        ) : (
          <StepField horizontal flat decimal unit={weightLabel} label={rk('each')} value={stepShown(prog.incValue)}
            onChange={(v) => onPatch({ incValue: stepFrom(v) })} min={stepShown(step)} max={stepShown(20)} step={stepShown(step)} />
        )}
      </>),
    });
    rows.push({
      id: 'when', title: t('exerciseEditor.sheet.when'),
      value: [
        prog.when === 'part' ? rk('whenPart', { goal: goalTxt, need: majority, n: sets }) : rk('whenAll', { goal: goalTxt, count: sets }),
        times > 1 ? t('exerciseEditor.ruleSub.times', { count: times }) : null,
      ].filter(Boolean).join(' · '),
      body: (
        <View style={styles.whenBody}>
          {/* Todas · La mayoría (D4): el segmentado en su fila, y debajo lo que significa. */}
          <View>
          <SegmentedControl
            options={[
              { id: 'all', label: t('exerciseEditor.sheet.allTitle') },
              { id: 'part', label: t('exerciseEditor.sheet.partTitle'), disabled: sets < 2 },
            ]}
            value={prog.when === 'part' ? 'part' : 'all'}
            onChange={(id) => onPatch({ when: id === 'part' ? 'part' : prog.when === 'rpe' ? 'rpe' : 'all_complete' })}
          />
          {hint(prog.when === 'part'
            ? t(repsFixed || isTime ? 'exerciseEditor.sheet.partSub' : 'exerciseEditor.sheet.partSubRange',
              { need: majority, n: sets, goal: goalTxt, min: floorTxt })
            : t('exerciseEditor.sheet.allSub', { n: sets, goal: goalTxt }))}
          </View>
          <View>
          <Text style={[styles.timesLabel, styles.timesGap]}>{rk('timesLabel')}</Text>
          <NumberChips values={[1, 2, 3]} value={times} onChange={(id) => onPatch({ times: id })} onSurface />
          {hint(rk('timesHint'))}
          </View>
        </View>
      ),
    });
    rows.push({
      id: 'down', title: rk('down'),
      value: prog.down === 'never' ? rk('downNever') : rk(assist ? 'downFailValAssist' : 'downFailVal'),
      body: (
        <View>
          {seg(['fail', 'never'], (id) => t(`exerciseEditor.sheet.downOpt.${id === 'fail' && assist ? 'failAssist' : id}`), prog.down, (id) => onPatch({ down: id }))}
          {hint(t(prog.down === 'never' ? 'exerciseEditor.sheet.downNeverHint'
            : assist ? 'exerciseEditor.sheet.downFailHintAssist' : 'exerciseEditor.sheet.downFailHint'))}
        </View>
      ),
    });
    const brakeSeg = seg(['no', 'rpe'], (id) => t(`exerciseEditor.sheet.brakeOpt.${id}`), prog.when === 'rpe' ? 'rpe' : 'no',
      (id) => onPatch({ when: id === 'rpe' ? 'rpe' : 'all_complete' }));
    rows.push({
      id: 'brake', title: rk('brake'),
      value: prog.when === 'rpe' ? rk('brakeVal', { rpe: prog.maxRpe }) : t('exerciseEditor.sheet.brakeOpt.no'),
      body: prog.when !== 'rpe' ? (
        <View>
          {brakeSeg}
          {hint(t('exerciseEditor.sheet.brakeOffHint'))}
        </View>
      ) : (<>
        {brakeSeg}
        <View>
          <StepField horizontal flat label={t('exerciseEditor.sheet.brakeMax')} value={prog.maxRpe}
            onChange={(v) => onPatch({ maxRpe: v })} min={6} max={10} />
          {hint(t('exerciseEditor.sheet.brakeOnHint', { rpe: prog.maxRpe }))}
        </View>
      </>),
    });
    if (hasStart) {
      const kg = oneRm?.kg > 0 ? startKg(oneRm.kg, minReps, prog.startRpe, step) : 0;
      rows.push({
        id: 'start', title: rk('start'), value: rk('startVal', { rpe: prog.startRpe }),
        body: (
          <View>
            <StepField horizontal flat label={rk('startRpe')} value={prog.startRpe}
              onChange={(v) => onPatch({ startRpe: v })} min={6} max={10} />
            {hint(rk('startHint'))}
            {kg > 0 && (
              <Bold
                text={rk('startToday', { rm: `${oneRm.prefix}${Math.round(toDisplay(oneRm.kg))}`, unit: weightLabel, count: minReps, kg: toDisplay(kg) })}
                style={styles.hint} boldStyle={styles.sayBold}
              />
            )}
          </View>
        ),
      });
    }
    if (withStep) {
      rows.push({
        id: 'step', title: rk('step'), value: `${num(stepShown(step))} ${weightLabel}`,
        body: (
          <View>
            {stepControl}
            {hint(t('exerciseEditor.sheet.stepHint', { step: num(stepShown(step)), unit: weightLabel }))}
          </View>
        ),
      });
    }
  } else if (prog.up === 'reps' || prog.up === 'time') {
    const reps = prog.up === 'reps';
    rows.push({
      id: 'inc', title: rk('howMuch'),
      value: reps ? `+${repsTxt(prog.incValue)}` : `+${prog.incValue} s`,
      body: (
        <StepField horizontal flat label={rk('each')} unit={reps ? rk('repsUnit') : 's'} value={prog.incValue}
          onChange={(v) => onPatch({ incValue: v })} min={reps ? 1 : 5} max={reps ? 5 : 30} step={reps ? 1 : 5} />
      ),
    });
  }

  return (
    <AnimatedHeight>
      <View style={styles.group}>
        {rows.map((r) => (
          <SettingRow
            key={r.id} title={r.title} value={r.value}
            open={openRow === r.id} onToggle={() => setOpenRow(openRow === r.id ? null : r.id)}
          >
            {r.body}
          </SettingRow>
        ))}
      </View>
    </AnimatedHeight>
  );
}

/**
 * El cuerpo de la hoja «1RM de referencia» (P24-07 §11.2): de dónde sale el 1RM
 * del que cada fila toma su %. `oneRm` = { kind: 'est' } | { kind: 'fixed', kg,
 * setAt, upOnSuccess, upEvery?, onFail? }; `onChange(oneRm)`. `start` = el kg con el que arranca Fijo
 * (el 1RM estimado de hoy, si lo hay); `est` = { text, from } lo estimado y su serie. Cambiar el kg guarda `setAt` = hoy.
 */
export function OneRmSheet({ oneRm, step, start, est, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const th     = useTheme();
  const { t, i18n } = useTranslation();
  const { label: weightLabel, toDisplay, toKg, stepShown } = useWeightUnit();
  const fixed = oneRm?.kind === 'fixed';
  const k = (key, o) => t(`exerciseEditor.oneRm.${key}`, o);
  const pick = (kind) => {
    if (kind === 'est') onChange({ kind: 'est' });
    else if (!fixed) onChange({ kind: 'fixed', kg: start > 0 ? start : 100, setAt: new Date().toISOString(), upOnSuccess: 0 });
  };
  const up = oneRm?.upOnSuccess ?? 0;
  const num  = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const from = est?.from;
  return (
    <AnimatedHeight>
      <View style={styles.body}>
        <Bold text={k('say')} style={styles.say0} boldStyle={styles.sayBold} />
        <View style={styles.pair}>
        <View style={styles.tiles}>
          {['est', 'fixed'].map((id) => {
            const on = (id === 'fixed') === fixed;
            return (
              <FillButton
                key={id} on={on} onPress={() => pick(id)} style={styles.tile} bg={th.colors.surface}
                faceStyle={styles.oneTileFace} a11yLabel={k(id)}
                face={(lit) => <Text style={[styles.oneTileText, lit && styles.tileTextOn]}>{k(id)}</Text>}
              />
            );
          })}
        </View>
        {fixed ? <Bold text={k('sayFixed')} style={styles.say0} boldStyle={styles.sayBold} /> : null}
        </View>
        {fixed ? null : (
          <View style={styles.next}>
            {est ? <Text style={styles.rmBig}>{est.text}</Text> : null}
            <Bold
              text={from ? k(from.rpe > 0 ? 'fromRpe' : 'from', {
                kg: `${num(toDisplay(from.weight))} ${weightLabel}`, reps: from.reps, rpe: num(from.rpe ?? 0),
                date: new Date(from.timestamp).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric' }).replace(',', ''),
              }) : k('noLogs')}
              style={styles.say0} boldStyle={styles.sayBold}
            />
            {est ? <Text style={[styles.say0, styles.nextRule]}>{k('sayEst')}</Text> : null}
          </View>
        )}
        {fixed && (
          <View style={styles.group}>
            <View style={styles.oneRow}>
              <StepField
                boxed label={k('rowKg')} unit={weightLabel} sub={est ? k('appSays', { kg: est.text }) : undefined}
                value={toDisplay(oneRm.kg)} min={toDisplay(10)} max={toDisplay(600)} step={stepShown(step)} decimal
                onChange={(v) => onChange({ ...oneRm, kg: toKg(v), setAt: new Date().toISOString() })}
              />
            </View>
          </View>
        )}
        {fixed && (
          <View>
            <Text style={[styles.caps, styles.capsGap]}>{k('upSection').toUpperCase()}</Text>
            <View style={styles.group}>
              <View style={[styles.oneRow, styles.oneRowStack]}>
                <View style={styles.oneHead}>
                  <Text style={styles.timesLabel}>{k('upTitle')}</Text>
                  <Text style={styles.oneSub}>{k('upHint')}</Text>
                </View>
                <SegmentedControl
                  options={[0, 2.5, 5].map((v) => ({ id: v, label: v ? k('upBy', { kg: num(stepShown(v)), unit: weightLabel }) : k('upNone') }))}
                  value={up}
                  onChange={(v) => onChange({ ...oneRm, upOnSuccess: v })}
                />
              </View>
              {/* P24-16 (§19.2): cada cuánto y qué pasa si no cumple, solo si sube. */}
              {up > 0 && (<>
                <View style={styles.oneRow}>
                  <StepField
                    boxed label={k('every')} unit={k('weeks', { count: oneRm.upEvery ?? 1 })}
                    value={oneRm.upEvery ?? 1} min={1} max={8}
                    onChange={(v) => onChange({ ...oneRm, upEvery: v })}
                  />
                </View>
                <View style={[styles.oneRow, styles.oneRowStack]}>
                  <View style={styles.oneHead}>
                    <Text style={styles.timesLabel}>{k('onFail')}</Text>
                    <Text style={styles.oneSub}>{k({ undo: 'sayUndo', drop: 'sayDrop' }[oneRm.onFail] ?? 'sayNone')}</Text>
                  </View>
                  <SegmentedControl
                    options={[['none', 'failNone'], ['undo', 'failUndo'], ['drop', 'failDrop']].map(([id, key]) => ({ id, label: k(key) }))}
                    value={oneRm.onFail ?? 'none'}
                    onChange={(v) => onChange({ ...oneRm, onFail: v === 'none' ? undefined : v })}
                  />
                </View>
              </>)}
            </View>
          </View>
        )}
      </View>
    </AnimatedHeight>
  );
}

const makeStyles = (th) => StyleSheet.create({
  body: { gap: spacing.xl, paddingBottom: spacing.sm },
  // 1RM de referencia: texto de la hoja, casillas a su alto y las dos filas de Fijo.
  say0: { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  rmBig: { ...textStyles.title, color: th.colors.text, fontVariant: ['tabular-nums'] },
  // Lo que explica algo va pegado a ello (`sm2` / `xs`); entre bloques, `xl`.
  pair: { gap: spacing.sm2 },
  oneHead: { gap: spacing.xs },
  oneSub: { ...textStyles.label, color: th.colors.mutedLight, lineHeight: lh(textStyles.label.fontSize, LINE.row) },
  oneTileText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  oneTileFace: { alignItems: 'center', justifyContent: 'center', height: 44 },
  oneRow: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, minHeight: 58,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.lg, justifyContent: 'center',
  },
  oneRowStack: { gap: spacing.sm, paddingVertical: spacing.md },
  // Misma tipografía que las etiquetas de sección del editor (`secLabel`).
  caps: { ...textStyles.caps, color: th.colors.mutedLight },
  capsGap: { marginBottom: spacing.sm2 },
  hint: { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.sm, lineHeight: lh(textStyles.label.fontSize, LINE.row) },

  // Tarjeta `surface`, de la segunda línea en adelante bajo una raya (hoja del 1RM).
  next: { backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg, gap: spacing.sm2 },
  nextRule: { borderTopWidth: 1, borderTopColor: th.colors.border, paddingTop: spacing.sm2 },

  // Tarjetas de carácter sobre la hoja (`surface`; nada va en `bg` dentro de una
  // hoja, DragSheet): la elegida se rellena de lima con el texto en negro.
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tile: { flex: 1, borderRadius: th.radius.md, overflow: 'hidden' },
  tileTextOn: { color: th.colors.onAccent },
  sayBold: { fontFamily: textStyles.labelStrong.fontFamily, color: th.colors.text },

  // Cuándo sube: el segmentado, su frase y Sesiones seguidas.
  whenBody: { gap: spacing.xxl },
  timesGap: { marginBottom: spacing.sm2 },
  timesLabel: { ...textStyles.bodyStrong, color: th.colors.text },

  // Radio md fuera, xs entre filas; el contenedor recorta.
  group: { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48,
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.lg,
  },
  // Abierta, la fila y su cuerpo se leen como una pieza: menos aire por debajo.
  rowOpen: { paddingBottom: spacing.xs2 },
  rowPressed: { opacity: 0.7 },
  rowTitle:   { ...textStyles.body, color: th.colors.mutedLight, flexShrink: 0 },
  rowTitleOn: { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.text },
  rowValue:   { ...textStyles.bodyStrong, color: th.colors.text, flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
  rowBody: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs,
    paddingTop: spacing.xs2, paddingHorizontal: spacing.lg, paddingBottom: spacing.xl, gap: spacing.xl,
  },
});
