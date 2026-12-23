/**
 * Filas y controles compartidos por los editores de ejercicio (config en
 * sesión y alta en librería): extraídos de `ExerciseEditorInline.jsx` para que
 * el alta de un ejercicio nuevo (`CustomExerciseScreen`) use exactamente los
 * mismos elementos de UI en vez de reimplementarlos.
 */
import { useEffect } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Text, TextInput } from './Text';
import Animated, {
  useSharedValue, useAnimatedStyle, withTiming, interpolate, interpolateColor, Easing,
} from 'react-native-reanimated';
import { spacing, textStyles, lh, LINE, withOpacity } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { ArrowIcon } from './EditorIcons';

// Chevron de fila navegable: la caja de Figma mide 14 pero el glifo real son
// 6.46×10.77 (regla 4 de UI-MIGRATION: caja de icono ≠ icono visible).
const ROW_CHEVRON = 10.77;
// Gris suelto del chevron de "Tempo" en Figma — el mismo literal que ya usa el
// chevron de sesión futura en HomeView.
export const CHEVRON_GREY = '#d9d9d9';

// ─── Switch (Icons / Switch, `176:1907`) ──────────────────────────────────────
// Figma da 26×14.18 / pulgar 11.82; en QA se pidió más grande dos veces, así
// que se escala el conjunto manteniendo las proporciones del mock. Figma solo
// dibuja el estado ON (carril accent, pulgar negro); el OFF es decisión
// nuestra: surface2 + pulgar mutedLight, para que se lea apagado sin
// introducir un color nuevo.
const SW_SCALE = 1.7;
const TRACK_W  = 26 * SW_SCALE;
const TRACK_H  = 14.182 * SW_SCALE;
const THUMB    = 11.818 * SW_SCALE;
const SW_INSET = 1.18 * SW_SCALE;
const THUMB_X  = [SW_INSET, TRACK_W - THUMB - SW_INSET];
// Alto mínimo de las filas de opciones: el mismo para todas (QA: la fila de
// Tempo se veía más fina que las demás). Es un número FIJO y ya no se deriva de
// `TRACK_W`: la última ronda de QA pidió el switch más grande "sin hacer más
// grande la caja en la que está", y atado al carril la fila crecía con él.
export const OPT_ROW_H = 46;
// Alto mínimo de una fila de un grupo de fichas (`NavRow grouped`); el Volumen
// del editor lo comparte para que las dos secciones se vean iguales.
export const GROUPED_ROW_H = 58;

export function Switch({ value }) {
  const th = useTheme();
  const p  = useSharedValue(value ? 1 : 0);

  // Los worklets solo pueden capturar valores serializables — `th` lleva
  // funciones dentro, así que se extraen los colores a strings sueltos.
  const trackColors = [th.colors.surface2,   th.colors.accent];
  const thumbColors = [th.colors.mutedLight, th.colors.onAccent];

  useEffect(() => {
    p.value = withTiming(value ? 1 : 0, { duration: 180, easing: Easing.inOut(Easing.ease) });
  }, [value, p]);

  const trackStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(p.value, [0, 1], trackColors),
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(p.value, [0, 1], thumbColors),
    transform:       [{ translateX: interpolate(p.value, [0, 1], THUMB_X) }],
  }));

  return (
    <View style={swStyles.box}>
      <Animated.View style={[swStyles.track, trackStyle]}>
        <Animated.View style={[swStyles.thumb, thumbStyle]} />
      </Animated.View>
    </View>
  );
}

const swStyles = StyleSheet.create({
  // La caja mide lo que el carril, no un cuadrado de `TRACK_W`: con el switch ya
  // grande, un cuadrado empujaba la fila por debajo de `OPT_ROW_H`. No se pierde
  // área de toque — el pulsable es la fila entera, no el switch.
  box:   { width: TRACK_W, height: TRACK_H, alignItems: 'center', justifyContent: 'center' },
  track: { width: TRACK_W, height: TRACK_H, borderRadius: TRACK_H / 2, justifyContent: 'center' },
  thumb: { width: THUMB, height: THUMB, borderRadius: THUMB / 2, position: 'absolute' },
});

// ─── Filas de la lista agrupada (Option blocks / Opciones basicas) ────────────

// `warn`: la pista es un aviso (naranja, el de «fuera de rango»). `dimmed`: la
// fila no se puede tocar y el control de la derecha va apagado.
export function OptionRow({ label, hint, onPress, right, warn = false, dimmed = false }) {
  const styles = useThemedStyles(makeStyles);
  const Wrap   = onPress ? TouchableOpacity : View;
  const press  = onPress ? { onPress, activeOpacity: 0.7 } : null;
  return (
    <Wrap style={styles.optRow} {...press}>
      <View style={styles.optRowMeta}>
        <Text style={styles.optRowLabel}>{label}</Text>
        {!!hint && <Text style={[styles.optRowHint, warn && styles.optRowWarn]}>{hint}</Text>}
      </View>
      {dimmed ? <View style={styles.dimmed}>{right}</View> : right}
    </Wrap>
  );
}

// La pista sale solo encendida, salvo `alwaysHint` (los interruptores que
// explican qué harán antes de tocarlos). `disabled` no deja moverlo.
export function ToggleRow({ label, hint, value, onChange, alwaysHint = false, disabled = false, warn = false }) {
  return (
    <OptionRow
      label={label}
      hint={value || alwaysHint ? hint : undefined}
      onPress={disabled ? undefined : () => onChange(!value)}
      right={<Switch value={value} />}
      warn={warn}
      dimmed={disabled}
    />
  );
}

// Fila navegable "Progresion" (`163:1212`): icono opcional, título, subtítulo y
// chevron. Se reutiliza para Progresión y Calentamiento (editor) y Tags/
// Progresión (alta de ejercicio).
// `strong`: trozo en negrita delante del subtítulo, en la misma línea (P64: el
// valor de la ficha, «Doble progresión», y detrás la regla en gris). Con él el
// subtítulo se corta a una línea. `grouped`: fila dentro de un grupo de fichas
// (radio y alto de la maqueta) en vez de tarjeta suelta.
export function NavRow({ icon, title, subtitle, strong, grouped = false, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const th     = useTheme();
  return (
    <TouchableOpacity style={[styles.navRow, grouped && styles.navRowGrouped]} onPress={onPress} activeOpacity={0.7}>
      {icon}
      <View style={styles.navRowMeta}>
        <Text style={styles.navRowTitle}>{title}</Text>
        {strong ? (
          <Text style={styles.navRowSub} numberOfLines={1}>
            <Text style={styles.navRowStrong}>{strong}</Text>
            {subtitle ? ` · ${subtitle}` : ''}
          </Text>
        ) : (
          <Text style={styles.navRowSub}>{subtitle}</Text>
        )}
      </View>
      <ArrowIcon size={ROW_CHEVRON} color={th.colors.accent} />
    </TouchableOpacity>
  );
}

// Cápsula de ajuste rápido bajo la tarjeta del ejercicio (P25-05): interruptor
// (`on`) o, con `value`, lo elegido y un chevron a su hoja. `locked`: no se toca.
export function QuickChip({ label, value, on = false, locked = false, onPress }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const nav    = value != null;
  return (
    <TouchableOpacity
      style={[styles.quick, on && styles.quickOn, locked && styles.quickLocked]}
      onPress={onPress} disabled={locked} activeOpacity={0.7}
      accessibilityRole={nav ? 'button' : 'switch'}
      accessibilityState={nav ? undefined : { checked: on, disabled: locked }}
    >
      <Text style={[styles.quickText, on && styles.quickTextOn]} numberOfLines={1}>
        {label}{nav ? <Text style={styles.quickValue}>{` ${value}`}</Text> : null}
      </Text>
      {nav && <ArrowIcon size={10} color={th.colors.mutedLight} />}
    </TouchableOpacity>
  );
}

// Última fila de un grupo de opciones: label + textarea. Usada por la nota del
// entrenador (editor) y las notas de ejecución (alta de ejercicio).
export function NoteRow({ label, value, onChangeText, placeholder, hint, maxLength = 280 }) {
  const styles = useThemedStyles(makeStyles);
  const th     = useTheme();
  return (
    <View style={styles.noteRow}>
      <Text style={styles.optRowLabel}>{label}</Text>
      <TextInput
        style={styles.noteInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={th.colors.mutedLight}
        multiline
        maxLength={maxLength}
      />
      {!!hint && <Text style={styles.optRowHint}>{hint}</Text>}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  // ── Fila navegable (Progresion, 163:1212) ─────────────────────────────────
  navRow: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             spacing.md,
    backgroundColor: th.colors.surface,
    borderRadius:    th.radius.sm,
    padding:         spacing.md,
  },
  navRowMeta:  { flex: 1, minWidth: 0, gap: spacing.xs },
  navRowTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  navRowSub:   { ...textStyles.label,           color: th.colors.mutedLight },
  navRowStrong: { ...textStyles.labelStrong,    color: th.colors.mutedLight },
  navRowGrouped: {
    borderRadius:      th.radius.xxs ?? 2,
    minHeight:         GROUPED_ROW_H,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.sm,
  },

  // ── Ajustes rápidos (P25-05) ──────────────────────────────────────────────
  quick: {
    flexGrow: 1, flexShrink: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs2,
    paddingHorizontal: spacing.sm, borderRadius: th.radius.md, backgroundColor: th.colors.surface,
  },
  quickOn:     { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  quickLocked: { opacity: 0.75 },
  quickText:   { ...textStyles.bodyStrong, color: th.colors.mutedLight, flexShrink: 1 },
  quickTextOn: { color: th.colors.accent },
  quickValue:  { color: th.colors.text },

  // ── Lista agrupada de opciones (176:1902) ─────────────────────────────────
  optRow: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    gap:               spacing.md,
    minHeight:         OPT_ROW_H,
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.xxs ?? 2,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.sm,
  },
  optRowMeta:  { flex: 1, minWidth: 0, gap: spacing.xs },
  optRowLabel: { ...textStyles.bodyStrong, color: th.colors.text },
  optRowHint:  { ...textStyles.body, color: th.colors.mutedLight, lineHeight: lh(textStyles.body.fontSize, LINE.row) },
  optRowWarn:  { color: th.colors.orange },
  dimmed:      { opacity: 0.35 },

  // Última fila del grupo: la nota, con su textarea sobre `color/workout-card`.
  noteRow: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.xxs ?? 2,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.sm,
    gap:               spacing.xs,
  },
  noteInput: {
    height:            42,
    backgroundColor:   th.colors.bg,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical:   spacing.sm,
    ...textStyles.label,
    color:             th.colors.text,
    textAlignVertical: 'top',
  },
});
