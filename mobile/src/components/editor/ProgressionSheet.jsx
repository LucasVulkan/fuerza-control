/**
 * ProgressionSheet — el cuerpo de la hoja de Progresión, por niveles
 * (P18-motor-progresion.md §7, maqueta `docs/mockups/progresion-hoja.html`):
 * qué sube en tarjetas de carácter con su frase, cuándo y cuánto sube, y lo
 * avanzado plegado. Lo usan el editor de ejercicio y el alta de ejercicio
 * propio: la misma hoja en los dos sitios.
 *
 * Solo pinta. Lo de «dejar el estado coherente» tras un cambio (encender RPE,
 * pasar a un solo valor de inicio…) toca el Volumen de cada pantalla y se queda
 * en quien la usa: aquí solo sale `onPatch(patch)`.
 *
 * `prog` es el formulario de `utils/progressionForm`; `ctx` = { def, sets,
 * metric, range }; el resto son los valores de Volumen que se recuerdan bajo el
 * nombre (series y reps no se tocan aquí: siguen en Volumen).
 */
import { useState, useEffect, startTransition } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, {
  useSharedValue, useAnimatedStyle, withTiming, Easing, interpolate, FadeIn, LinearTransition,
} from 'react-native-reanimated';
import Svg, { Path, Circle, Rect } from 'react-native-svg';
import { Text } from '../ui/Text';
import { useTranslation } from 'react-i18next';
import { BIG_FAIL } from '../../utils/progression';
import { startKg } from '../../utils/oneRm';
import { upOptions, libraryStep } from '../../utils/progressionForm';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, lh, LINE } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import SegmentedControl from '../ui/SegmentedControl';
import StepField from '../ui/StepField';
import NumberChips from '../ui/NumberChips';
import AnimatedHeight from '../ui/AnimatedHeight';

// Los iconos de las tarjetas de «Qué sube»: un solo trazo, sin rellenos, cada uno
// centrado en su caja de 24×24 (el dibujo ocupa lo mismo a cada lado del 12).
// Peso es la excepción (P19-04): lo dibujó el usuario, es de relleno y lleva su
// propia caja (`TILE_BOX`) recortada para que pese como los demás. (Esfuerzo se
// fue en P24-07: ahora es «Programar por: RPE».)
const SW = 2;
const line = (c, extra) => ({ stroke: c, strokeWidth: SW, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none', ...extra });
const TILE_BOX = {
  weight: { w: 32, vb: '0 7 54 40' },     // mockups/iconos/peso.svg
};
const DEFAULT_BOX = { w: 24, vb: '0 0 24 24' };
const TILE_ICON = {
  // Mancuerna: la barra, un disco y un tope por lado.
  weight: (c) => (<>
    <Path d="M17.5625 25.375H35.4375V28.625H17.5625V25.375Z" fill={c} />
    <Rect x={37.0625} y={14} width={6.5} height={26} rx={1.625} fill={c} />
    <Rect x={45.1875} y={20.5} width={4.875} height={13} rx={1.625} fill={c} />
    <Rect x={2.9375} y={20.5} width={4.875} height={13} rx={1.625} fill={c} />
    <Rect x={9.4375} y={14} width={6.5} height={26} rx={1.625} fill={c} />
  </>),
  // Ayuda: la barra de dominadas y la flecha que baja la ayuda.
  assist: (c) => <Path d="M4 5h16M12 8.5v11M7.5 15l4.5 4.5 4.5-4.5" {...line(c)} />,
  // Reps: dos flechas en círculo, las de la maqueta (dibujadas en 22, centradas en 24).
  reps: (c) => (
    <Path
      transform="translate(1 1)"
      d="M4.5 10a6.5 6.5 0 0 1 11.6-3.6M17.5 12a6.5 6.5 0 0 1-11.6 3.6M16.8 3.4v3.4h-3.4M5.2 18.6v-3.4h3.4"
      {...line(c)}
    />
  ),
  // Tiempo: cronómetro con su corona.
  time: (c) => (<>
    <Circle cx={12} cy={13.2} r={7.3} {...line(c)} />
    <Path d="M10 3h4M12 3v2.8M12 9.5v3.9l2.6 1.7" {...line(c)} />
  </>),
  // Nada: una raya.
  none: (c) => <Path d="M6 12h12" {...line(c, { strokeWidth: 2.4 })} />,
};
const TILE_ORDER = ['weight', 'reps', 'time', 'none'];
// Los iconos de las filas de «Cómo progresa» (24×24, trazo de 2, sin relleno).
const ROW_ICON = {
  plus:  'M12 5v14M5 12h14',
  when:  'M4 6h16M4 12h16M4 18h10',
  down:  'M12 5v14M6 13l6 6 6-6',
  gauge: 'M4 15.5a8 8 0 0 1 16 0M12 15.5l4.3-4.8',
  round: 'M4 18h16M7 18V9M12 18V5M17 18v-6',
  start: 'M6 21V4M6 5h11l-2.5 4 2.5 4H6',
};
const CHEVRON_MS = 200;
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

/**
 * Una fila de «Cómo progresa»: icono, título y subtítulo, el valor elegido y un
 * chevron que gira al abrirla. Su cuerpo (`children`) va debajo, pegado a ella.
 */
function SettingRow({ icon, title, sub, value, open, onToggle, children }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => {
    p.set(withTiming(open ? 1 : 0, { duration: CHEVRON_MS, easing: Easing.out(Easing.cubic) }));
  }, [open, p]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.get() * 90}deg` }] }));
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
        <View style={styles.rowIcon}>
          <Svg width={18} height={18} viewBox="0 0 24 24"><Path d={icon} {...line(th.colors.accent)} /></Svg>
        </View>
        <View style={styles.rowMeta}>
          <Text style={styles.rowTitle} numberOfLines={1}>{title}</Text>
          <Text style={styles.rowSub} numberOfLines={1}>{sub}</Text>
        </View>
        <Text style={styles.rowValue} numberOfLines={1}>{value}</Text>
        <Reanimated.View style={chevron}>
          <Svg width={16} height={16} viewBox="0 0 24 24"><Path d="M9 6l6 6-6 6" {...line(th.colors.muted)} /></Svg>
        </Reanimated.View>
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

/** El cuadro con la tendencia que va a la izquierda de la ficha del ejercicio. */
function TrendIcon() {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.trendIcon}>
      <Svg width={16} height={16} viewBox="0 0 24 24">
        <Path d="M3 17l6-6 4 4 8-8M15 7h6v6" {...line(th.colors.accent)} />
      </Svg>
    </View>
  );
}

// `withStep`: el alta de ejercicio propio no tiene otra fila de Escalón, así que
// la hoja se lo sigue enseñando; en el editor vive en Programación (P24-07).
// `oneRm` = { kg, prefix }: el 1RM de hoy, para el ejemplo del peso de partida.
export default function ProgressionSheet({ name, prog, ctx, minReps, maxReps, minTime, maxTime, onPatch, withStep = false, oneRm = null }) {
  const styles = useThemedStyles(makeStyles);
  const th     = useTheme();
  const { t }                  = useTranslation();
  const { label: weightLabel, toDisplay } = useWeightUnit();
  const [openRow, setOpenRow]     = useState(null);   // «Cómo progresa»: una fila abierta como mucho
  const { def, sets } = ctx;
  const isTime    = ctx.metric === 'time';
  const repsFixed = !ctx.range;
  const assist    = def?.progressionDirection === 'decrease';
  const isWeight  = prog.up === 'weight';
  const hasStart  = isWeight && !assist && !isTime;   // peso de partida (P25-03)
  const libStep   = libraryStep(def, false);

  // ── Qué sube.
  const offered = upOptions(ctx);
  const tiles = TILE_ORDER.filter((id) => offered.includes(id));
  const tile = prog.up;
  // La tarjeta tocada se rellena al momento: el cambio del formulario repinta
  // todo el editor y va en una transición, sin frenar el toque ni la animación.
  const [picked, setPicked] = useState(tile);
  const [seen, setSeen]     = useState(tile);
  if (seen !== tile) { setSeen(tile); setPicked(tile); setOpenRow(null); }
  const pickTile = (id) => {
    setOpenRow(null);
    setPicked(id);
    startTransition(() => onPatch({ up: id, how: 'rules' }));
  };
  const sayKey = tile === 'weight'
    ? (assist ? 'assist' : isTime ? 'weightTime' : repsFixed ? 'weightFixed' : 'weight')
    : tile;

  // Bajo el nombre, su volumen como meta (en gris; se cambia en Volumen). Siempre,
  // también en Nada: si la línea desapareciera, todo lo de debajo daría un salto.
  const meta = prog.up === 'reps' ? t('exerciseEditor.sheet.metaReps', { sets, reps: minReps })
    : prog.up === 'time' ? t('exerciseEditor.sheet.metaSecs', { sets, secs: minTime })
    : isTime ? t('exerciseEditor.sheet.metaTime', { sets, min: minTime, max: maxTime })
    : repsFixed ? t('exerciseEditor.sheet.metaFixed', { sets, reps: minReps })
    : t('exerciseEditor.sheet.metaRange', { sets, min: minReps, max: maxReps });

  // La meta de Peso: el máximo del rango o las reps fijas; con Tiempo, los segundos.
  const repsTxt = (n) => t('progression.next.reps', { count: n });
  const goalTxt  = isTime ? `${maxTime} s` : repsTxt(repsFixed ? minReps : maxReps);
  const floorTxt = isTime ? `${minTime} s` : repsTxt(minReps);
  const majority = Math.floor(sets / 2) + 1;
  const times = prog.times ?? 1;   // P22: veces seguidas

  const caps = (txt) => <Text style={[styles.caps, styles.capsGap]}>{txt.toUpperCase()}</Text>;
  const hint = (txt) => <Text style={styles.hint}>{txt}</Text>;
  // ── En la próxima sesión (§4): solo depende de lo elegido en la hoja, sin historial.
  const nx = (k, o) => t(`exerciseEditor.sheet.next.${k}`, o);
  // Una línea = trozos: texto suelto, ['k', palabra clave] o ['a', cifra en lima].
  // «**x**» dentro de un texto también es palabra clave (rich).
  const K = (s) => ['k', s];
  const A = (s) => ['a', s];
  const rich = (s) => s.split('**').map((p, i) => (i % 2 ? K(p) : p));
  const nextLines = [];
  if (tile === 'none') {
    nextLines.push([nx('none')]);
  } else if (tile === 'reps' || tile === 'time') {
    nextLines.push(
      [K(nx('raise')), ' ', A(tile === 'reps' ? nx('jumpReps', { count: prog.incValue }) : nx('jumpSecs', { value: prog.incValue }))],
      [K(nx('whenKw')), ' ', nx(tile === 'reps' ? 'goalReps' : 'goalSecs')],
      [K(nx('lessKw')), ' ', nx('lessText')],
    );
  } else {
    const jump = prog.incType === 'pct'
      ? nx(assist ? 'assistPct' : 'jumpPct', { value: prog.incPct })
      : nx(assist ? 'assistKg' : 'jumpKg', { value: prog.incValue, unit: weightLabel });
    const goal = prog.when === 'part'
      ? nx('goalPart', { goal: goalTxt, need: majority, n: sets }) + (repsFixed || isTime ? '' : nx('goalMin', { min: minReps }))
      : nx('goalAll', { goal: goalTxt, series: t('progression.next.seriesAll', { count: sets }) });
    const fail = prog.down === 'fail'
      ? [' ', nx(assist ? 'failRaise' : 'failDrop', { pct: Math.round(BIG_FAIL * 100), what: nx(isTime ? 'failWhatTime' : 'failWhatReps') })]
      : [nx(assist ? 'failKeepAssist' : 'failKeep')];
    nextLines.push(
      [K(nx(assist ? 'remove' : 'raise')), ' ', A(jump)],
      [K(nx('whenKw')), ' ', ...rich(goal + (prog.when === 'rpe' ? nx('goalBrake', { rpe: prog.maxRpe }) : '') + (times > 1 ? nx('goalTimes', { count: times }) : '') + '.')],
      [K(nx('failKw')), ...fail],
    );
    if (hasStart) nextLines.push([K(nx('startKw')), ' ', nx('startText', { rpe: prog.startRpe })]);
  }

  // ── Cómo progresa (§5): cada fila con su valor a la vista y su cuerpo plegado.
  // El escalón del ejercicio es el salto más pequeño que permite su material: a él
  // se redondea el peso cuando sube un % y cuando baja un 10 %.
  const step = prog.step ?? libStep;
  const rk = (k, o) => t(`exerciseEditor.sheet.rows.${k}`, o);
  const seg = (ids, label, value, onChange) => (
    <SegmentedControl options={ids.map((id) => ({ id, label: label(id) }))} value={value} onChange={onChange} />
  );
  const stepControl = (
    <StepField horizontal flat label={t('exerciseEditor.stepSizeLabel')} unit={weightLabel}
      value={step} onChange={(v) => onPatch({ step: v })} min={0.25} max={10} step={0.25} />
  );
  const rows = [];
  if (isWeight) {
    const pct = prog.incType === 'pct';
    rows.push({
      id: 'inc', icon: ROW_ICON.plus, title: rk(assist ? 'howMuchAssist' : 'howMuch'), sub: rk(pct ? 'incPct' : 'incFixed'),
      value: `${assist ? '' : '+'}${pct ? `${prog.incPct} %` : `${prog.incValue} ${weightLabel}`}`,
      body: (<>
        {seg(['fixed', 'pct'], (id) => (id === 'pct' ? rk('optPct') : rk(`opt_${weightLabel}`)), prog.incType, (id) => onPatch({ incType: id }))}
        {pct ? (
          <View>
            <StepField horizontal flat unit="%" label={rk('each')} value={prog.incPct} onChange={(v) => onPatch({ incPct: v })} min={1} max={50} />
            {hint(rk('roundTo', { step, unit: weightLabel }))}
          </View>
        ) : (
          <StepField horizontal flat decimal unit={weightLabel} label={rk('each')} value={prog.incValue}
            onChange={(v) => onPatch({ incValue: v })} min={step} max={20} step={step} />
        )}
      </>),
    });
    rows.push({
      id: 'when', icon: ROW_ICON.when, title: t('exerciseEditor.sheet.when'), sub: rk('whenSub'),
      value: (() => {
        const when = prog.when === 'part' ? t('exerciseEditor.sheet.partTitle') : rk('whenAll');
        return times > 1 ? rk('timesVal', { when, count: times }) : when;
      })(),
      body: (
        <View style={styles.whenBody}>
          {/* Todas · La mayoría (D4): el segmentado en su fila, y debajo lo que significa. */}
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
          <Text style={styles.timesLabel}>{rk('timesLabel')}</Text>
          <NumberChips values={[1, 2, 3]} value={times} onChange={(id) => onPatch({ times: id })} onSurface />
          {hint(rk('timesHint'))}
        </View>
      ),
    });
    rows.push({
      id: 'down', icon: ROW_ICON.down, title: rk('down'), sub: rk('downSub'),
      value: prog.down === 'never' ? rk('downNever') : rk(assist ? 'downFailValAssist' : 'downFailVal'),
      body: (
        <View>
          {seg(['fail', 'never'], (id) => t(`exerciseEditor.sheet.downOpt.${id === 'fail' && assist ? 'failAssist' : id}`), prog.down, (id) => onPatch({ down: id }))}
          {hint(t(prog.down === 'never' ? 'exerciseEditor.sheet.downNeverHint'
            : assist ? 'exerciseEditor.sheet.downFailHintAssist' : 'exerciseEditor.sheet.downFailHint'))}
        </View>
      ),
    });
    rows.push({
      id: 'brake', icon: ROW_ICON.gauge, title: rk('brake'), sub: rk('brakeSub'),
      value: prog.when === 'rpe' ? rk('rpeVal', { rpe: prog.maxRpe }) : t('exerciseEditor.sheet.brakeOpt.no'),
      body: (<>
        {seg(['no', 'rpe'], (id) => t(`exerciseEditor.sheet.brakeOpt.${id}`), prog.when === 'rpe' ? 'rpe' : 'no',
          (id) => onPatch({ when: id === 'rpe' ? 'rpe' : 'all_complete' }))}
        {prog.when === 'rpe' && (
          <StepField horizontal flat label={t('exerciseEditor.sheet.brakeMax')} value={prog.maxRpe}
            onChange={(v) => onPatch({ maxRpe: v })} min={6} max={10} />
        )}
        {hint(prog.when === 'rpe'
          ? t('exerciseEditor.sheet.brakeOnHint', { rpe: prog.maxRpe })
          : t('exerciseEditor.sheet.brakeOffHint'))}
      </>),
    });
    if (hasStart) {
      const kg = oneRm?.kg > 0 ? startKg(oneRm.kg, minReps, prog.startRpe, step) : 0;
      rows.push({
        id: 'start', icon: ROW_ICON.start, title: rk('start'), sub: rk('startSub'), value: rk('rpeVal', { rpe: prog.startRpe }),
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
        id: 'step', icon: ROW_ICON.round, title: rk('step'), sub: rk('stepSub'), value: `${step} ${weightLabel}`,
        body: (
          <View>
            {stepControl}
            {hint(t('exerciseEditor.sheet.stepHint', { step, unit: weightLabel }))}
          </View>
        ),
      });
    }
  } else if (prog.up === 'reps' || prog.up === 'time') {
    const reps = prog.up === 'reps';
    rows.push({
      id: 'inc', icon: ROW_ICON.plus, title: rk('howMuch'), sub: rk(reps ? 'repsSub' : 'secsSub'),
      value: reps ? `+${repsTxt(prog.incValue)}` : `+${prog.incValue} s`,
      body: (
        <StepField horizontal flat label={rk('each')} unit={reps ? rk('repsUnit') : 's'} value={prog.incValue}
          onChange={(v) => onPatch({ incValue: v })} min={reps ? 1 : 5} max={reps ? 5 : 30} step={reps ? 1 : 5} />
      ),
    });
  }

  return (
    // Lo que se elige abre y cierra bloques: la hoja sigue su alto.
    <AnimatedHeight>
      <View style={styles.body}>
        <View style={styles.exercise}>
          <TrendIcon />
          <View style={styles.exerciseMeta}>
            {name ? <Text style={styles.name}>{name}</Text> : null}
            {meta ? <Text style={styles.meta}>{meta}</Text> : null}
          </View>
        </View>

        <View>
          <View style={styles.tiles}>
            {tiles.map((id) => {
              const icon = id === 'weight' && assist ? 'assist' : id;
              return (
                <FillButton
                  key={id}
                  on={id === picked}
                  onPress={() => pickTile(id)}
                  style={styles.tile}
                  bg={th.colors.surface}
                  faceStyle={styles.tileFace}
                  a11yLabel={t(`exerciseEditor.sheet.tiles.${icon}`)}
                  face={(on) => (
                    <>
                      <Svg width={(TILE_BOX[icon] ?? DEFAULT_BOX).w} height={24} viewBox={(TILE_BOX[icon] ?? DEFAULT_BOX).vb}>
                        {TILE_ICON[icon](
                          on ? th.colors.onAccent : id === 'none' ? th.colors.mutedLight : th.colors.accent,
                        )}
                      </Svg>
                      <Text style={[styles.tileText, on && styles.tileTextOn]} numberOfLines={1}>
                        {t(`exerciseEditor.sheet.tiles.${icon}`)}
                      </Text>
                    </>
                  )}
                />
              );
            })}
          </View>
          <Bold text={t(`exerciseEditor.sheet.say.${sayKey}`)} style={styles.say} boldStyle={styles.sayBold} />
        </View>

        {/* ── En la próxima sesión: lo que se recomendará con lo elegido (P19-02) ── */}
        <View style={styles.next}>
          <Text style={styles.caps}>{nx('title').toUpperCase()}</Text>
          {nextLines.map((line, i) => (
            <Text key={i} style={[styles.nextBody, i > 0 && styles.nextRule]}>
              {line.map((p, j) => (typeof p === 'string' ? p : <Text key={j} style={p[0] === 'a' ? styles.nextAcc : styles.nextBold}>{p[1]}</Text>))}
            </Text>
          ))}
        </View>

        {/* Si la tarjeta de arriba cambia de alto (otro «Qué sube»), la lista se desliza. */}
        {rows.length > 0 && (
          <Reanimated.View layout={SLIDE}>
            {caps(t('exerciseEditor.sheet.progresses'))}
            <View style={styles.group}>
              {rows.map((r) => (
                <SettingRow
                  key={r.id}
                  icon={r.icon}
                  title={r.title}
                  sub={r.sub}
                  value={r.value}
                  open={openRow === r.id}
                  onToggle={() => setOpenRow(openRow === r.id ? null : r.id)}
                >
                  {r.body}
                </SettingRow>
              ))}
            </View>
          </Reanimated.View>
        )}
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
  const { label: weightLabel, toDisplay, toKg } = useWeightUnit();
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
                value={toDisplay(oneRm.kg)} min={toDisplay(10)} max={toDisplay(600)} step={toDisplay(step)} decimal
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
                  options={[0, 2.5, 5].map((v) => ({ id: v, label: v ? k('upBy', { kg: String(v).replace('.', ','), unit: weightLabel }) : k('upNone') }))}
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
  trendIcon: {
    width: 28, height: 28, borderRadius: th.radius.sm, backgroundColor: th.tint.accent10,
    alignItems: 'center', justifyContent: 'center',
  },
  // La ficha del ejercicio: tarjeta `surface` con el icono de tendencia y, a su
  // lado, el nombre y su volumen debajo.
  exercise: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: th.colors.surface, borderRadius: th.radius.md,
    paddingVertical: spacing.md, paddingHorizontal: spacing.lg,
  },
  exerciseMeta: { flex: 1, minWidth: 0, gap: spacing.xs2 },
  name: { ...textStyles.bodyStrong, color: th.colors.text },
  meta: { ...textStyles.label, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  // Misma tipografía que las etiquetas de sección del editor (`secLabel`).
  caps: { ...textStyles.caps, color: th.colors.mutedLight },
  capsGap: { marginBottom: spacing.sm2 },
  hint: { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.sm, lineHeight: lh(textStyles.label.fontSize, LINE.row) },

  // En la próxima sesión: tarjeta `surface`, líneas a `sm2`, de la segunda en adelante bajo una raya.
  next: { backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg, gap: spacing.sm2 },
  nextBody: { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.body) },
  nextBold: { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.text },
  nextAcc: { fontFamily: textStyles.bodyStrong.fontFamily, color: th.colors.accent, fontVariant: ['tabular-nums'] },
  nextRule: { borderTopWidth: 1, borderTopColor: th.colors.border, paddingTop: spacing.sm2 },

  // Tarjetas de carácter sobre la hoja (`surface`; nada va en `bg` dentro de una
  // hoja, DragSheet): la elegida se rellena de lima con el texto en negro.
  tiles: { flexDirection: 'row', gap: spacing.sm },
  tile: { flex: 1, borderRadius: th.radius.md, overflow: 'hidden' },
  tileFace: {
    alignItems: 'center', justifyContent: 'center', gap: spacing.xs2,
    paddingTop: spacing.md, paddingBottom: spacing.sm2, paddingHorizontal: spacing.xs,
  },
  tileText: { ...textStyles.labelStrong, color: th.colors.mutedLight },
  tileTextOn: { color: th.colors.onAccent },
  say: { ...textStyles.body, color: th.colors.mutedLight, marginTop: spacing.md, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  sayBold: { fontFamily: textStyles.labelStrong.fontFamily, color: th.colors.text },

  // Cuándo sube: el segmentado, su frase y Sesiones seguidas.
  whenBody: { gap: spacing.md },
  timesLabel: { ...textStyles.bodyStrong, color: th.colors.text },

  // Cómo progresa: la lista plegada de `optGroup` (radio md fuera, xs entre filas;
  // el contenedor recorta) con filas del alto de `navRowGrouped`.
  group: { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 58,
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.lg,
  },
  // Abierta, la fila y su cuerpo se leen como una pieza: menos aire por debajo.
  rowOpen: { paddingBottom: spacing.xs2 },
  rowPressed: { opacity: 0.7 },
  rowIcon: {
    width: 30, height: 30, borderRadius: th.radius.md, backgroundColor: th.colors.surface2,
    alignItems: 'center', justifyContent: 'center',
  },
  rowMeta: { flex: 1, minWidth: 0, gap: spacing.xs },
  rowTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  rowSub: { ...textStyles.label, color: th.colors.mutedLight },
  rowValue: { ...textStyles.labelStrong, color: th.colors.accent, fontVariant: ['tabular-nums'], flexShrink: 0 },
  rowBody: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs,
    paddingTop: spacing.xs2, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md,
  },
});
