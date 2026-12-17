/**
 * NumberChips — fila de números seleccionables, uno por chip, todos del mismo
 * ancho.
 *
 * Estaba escrita dos veces dentro del onboarding (la pregunta de días por
 * semana y el alta manual de programa) y hacía falta una tercera en la hoja de
 * nuevo programa del cliente. Es la respuesta de la app a "elige un número
 * pequeño de un rango corto": se ve el rango entero de un vistazo y se acierta
 * de un toque, a diferencia del `StepField`, que es para rangos largos donde
 * pintar todas las opciones no cabe.
 */

import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Text } from './Text';

import { spacing, textStyles } from '../../theme';
import { useThemedStyles } from '../../useTheme';

// `onSurface`: va sobre una fila `surface`, así que los chips son `surface2`.
export default function NumberChips({ values, value, onChange, onSurface = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.row}>
      {values.map((n) => (
        <TouchableOpacity
          key={n}
          style={[styles.chip, onSurface && styles.chipRaised, value === n && styles.chipOn]}
          onPress={() => onChange(n)}
          activeOpacity={0.75}
        >
          <Text style={[styles.chipText, value === n && styles.chipTextOn]}>{n}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    flex:            1,
    alignItems:      'center',
    paddingVertical: spacing.sm,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface,
  },
  chipRaised: { backgroundColor: th.colors.surface2 },
  chipOn:     { backgroundColor: th.colors.accent },
  chipText:   { ...textStyles.itemTitle, color: th.colors.mutedLight },
  chipTextOn: { color: th.colors.onAccent },
});
