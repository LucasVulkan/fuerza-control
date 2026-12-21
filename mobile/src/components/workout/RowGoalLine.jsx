/**
 * RowGoalLine — la línea de objetivo de una fila del programa (P24 §13.3):
 * «3 × 5 reps · 102,5 kg · RPE 8», un botón a todo lo ancho que abre la hoja de
 * esa fila. El número que cambia frente a la última vez va en lima (sube) o
 * naranja (baja) con un triángulo delante; lo que el entrenador cambió, en azul
 * y sin triángulo. Los trozos no se parten por dentro y nunca se recorta con «…».
 */
import { View, Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { numText } from '../../utils/formatters';
import { isPlus, loOf, hiOf } from '../../utils/editorRows';
import { GRID } from './grid';

const TRI = 8;

function Triangle({ dir, color }) {
  return (
    <Svg width={TRI} height={TRI} viewBox="0 0 8 8" style={triStyle}>
      <Path d={dir === 'up' ? 'M4 1 L7.5 7 H0.5 Z' : 'M0.5 1 H7.5 L4 7 Z'} fill={color} />
    </Svg>
  );
}
const triStyle = { marginRight: spacing.xs };

/**
 * @param {object} p
 * @param {object} p.row       `rx.rows[ri]`
 * @param {object} [p.prepared]  `rx.prepared?.[ri]`: lo que el entrenador cambió
 * @param {number} [p.kg]      el peso de hoy de la fila (`todayKgs[ri]`)
 * @param {boolean} p.timed
 * @param {object} p.delta     `rowDelta(…)`
 * @param {string} [p.rule]    la regla de la derecha (`rowRule`)
 * @param {boolean} p.done     la fila está terminada: se apaga
 * @param {boolean} p.showRpe
 */
export default function RowGoalLine({ row, prepared, kg, timed, delta, rule, done, showRpe, onPress }) {
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t, i18n } = useTranslation();
  const { label: weightLabel, toDisplay } = useWeightUnit();

  // El color de una cifra: azul si es del entrenador; si cambia frente a la
  // última vez, lima (progreso) o naranja; si no, el texto. Apagada, todo `muted`.
  const tone = (field, own) => {
    if (done) return th.colors.muted;
    if (prepared?.[own] != null) return th.colors.blue;
    if (delta.field === field && (delta.dir === 'up' || delta.dir === 'down')) return delta.good ? th.colors.accent : th.colors.orange;
    return th.colors.text;
  };
  const arrow = (field, own) => !done && prepared?.[own] == null && delta.field === field && (delta.dir === 'up' || delta.dir === 'down');
  const unitColor = done ? th.colors.muted : th.colors.mutedLight;

  const reps = Array.isArray(row.target) ? `${loOf(row.target)}–${hiOf(row.target)}` : `${row.target}${isPlus(row) && !timed ? '+' : ''}`;
  const num = (field, own, text) => (
    <>
      {arrow(field, own) ? <Triangle dir={delta.dir} color={tone(field, own)} /> : null}
      <Text style={[styles.text, { color: tone(field, own) }]}>{text}</Text>
    </>
  );

  const chunks = [
    <View key="reps" style={styles.chunk}>
      <Text style={[styles.text, { color: tone('', 'sets') }]}>{row.sets}</Text>
      <Text style={[styles.text, styles.times, { color: done ? th.colors.muted : th.colors.text }]}>×</Text>
      {num('reps', 'target', reps)}
      <Text style={[styles.text, styles.unit, { color: unitColor }]}>{timed ? t('workout.row.sec') : t('workout.row.reps')}</Text>
    </View>,
  ];
  if (kg > 0) {
    chunks.push(
      <View key="kg" style={styles.chunk}>
        {num('kg', 'kg', numText(toDisplay(kg), i18n.language))}
        <Text style={[styles.text, styles.unit, { color: unitColor }]}>{weightLabel}</Text>
      </View>,
    );
  }
  if (showRpe && row.rpe > 0) {
    chunks.push(
      <View key="rpe" style={styles.chunk}>
        <Text style={[styles.text, { color: unitColor }]}>{t('workout.row.rpe')}</Text>
        <Text style={[styles.text, styles.rpeNum, { color: tone('', 'rpe') }]}>{numText(row.rpe, i18n.language)}</Text>
      </View>,
    );
  }

  return (
    <Pressable
      onPress={onPress}
      style={[styles.line, done && styles.lineDone]}
      accessibilityRole="button"
    >
      <View style={styles.values}>
        {/* El punto va pegado al final del trozo: al partir la línea, nunca empieza con uno. */}
        {chunks.map((c, i) => (i === chunks.length - 1 ? c : (
          <View key={c.key} style={styles.chunk}>
            {c}
            <View style={styles.dot} />
          </View>
        )))}
      </View>
      {rule ? <Text style={[styles.rule, done && { color: th.colors.muted }]} numberOfLines={1}>{rule}</Text> : null}
    </Pressable>
  );
}

const makeStyles = (th) => StyleSheet.create({
  line: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             spacing.md,
    minHeight:       38,
    borderRadius:    GRID.RADIUS,
    backgroundColor: th.colors.surface2,
    paddingVertical: spacing.sm,
    paddingRight:    spacing.sm2,
    paddingLeft:     12,
  },
  lineDone: { backgroundColor: th.colors.surface },
  values:   { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: spacing.xs },
  chunk:    { flexDirection: 'row', alignItems: 'center' },
  text:     { ...textStyles.bodyStrong, lineHeight: 20, fontVariant: ['tabular-nums'] },
  times:    { marginHorizontal: spacing.xs2 },
  unit:     { marginLeft: 3 },
  rpeNum:   { marginLeft: spacing.xs },
  // El punto entre trozos: un círculo de 4, centrado con el texto.
  dot:      { width: 4, height: 4, borderRadius: 2, backgroundColor: th.colors.muted, marginHorizontal: spacing.sm },
  rule:     { ...textStyles.label, color: th.colors.mutedLight, marginLeft: 'auto', paddingLeft: spacing.md },
});
