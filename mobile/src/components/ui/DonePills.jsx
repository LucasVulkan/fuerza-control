/**
 * DonePills — lo hecho en un ejercicio como pastillas (P24 §13.2): una por grupo
 * de series seguidas iguales, de `formatDone`. `surface2`, radio `sm`, `label` con
 * el `N×` en `labelStrong`. `dimRow`: las de las demás filas, atenuadas.
 * Lo usan el editor y, en P24-08/09, Preparar, el resumen y el Workout.
 */
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from './Text';
import { spacing, textStyles } from '../../theme';
import { useThemedStyles } from '../../useTheme';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { formatDone } from '../../utils/sessionText';

export default function DonePills({ sets, rx, unit, dimRow = null }) {
  const styles = useThemedStyles(makeStyles);
  const { i18n } = useTranslation();
  const { label, toDisplay } = useWeightUnit();
  return (
    <>
      {formatDone(sets, rx, { unit: unit ?? label, toDisplay, decimal: i18n.language?.startsWith('es') ? ',' : '.' }).map((p, i) => (
        <View key={i} style={[styles.pill, dimRow != null && p.row !== dimRow && styles.dim]}>
          <Text style={styles.text}>
            {p.n > 1 ? <Text style={styles.strong}>{`${p.n}× `}</Text> : null}
            {p.label}
          </Text>
        </View>
      ))}
    </>
  );
}

const makeStyles = (th) => StyleSheet.create({
  pill: {
    backgroundColor: th.colors.surface2, borderRadius: th.radius.sm,
    paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm,
  },
  dim:    { opacity: 0.45 },
  text:   { ...textStyles.label, color: th.colors.mutedLight },
  strong: { ...textStyles.labelStrong, color: th.colors.text },
});
