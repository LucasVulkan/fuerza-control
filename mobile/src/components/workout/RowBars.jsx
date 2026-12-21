/**
 * Las dos barras que aparecen dentro de la lista de series (P24 §13.4):
 *  · `RestBar` — antes de una serie de drop o de descanso-pausa, cuando es la que toca.
 *  · `AdjBar`  — «Ajustar entre series»: debajo de la serie que lo provoca.
 */
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Text } from '../ui/Text';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';
import { GRID } from './grid';

export function RestBar({ strong, rest }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.rest}>
      <Text style={styles.restText}>
        <Text style={styles.restStrong}>{strong}</Text>
        {rest}
      </Text>
    </View>
  );
}

/**
 * @param {string} p.why      «S1 salió a RPE 9»
 * @param {string} p.want     «, pedías 8»
 * @param {string} [p.tail]   «: el resto a » (solo aceptada)
 * @param {string} [p.kg]     el peso, en negrita al final (solo aceptada)
 * @param {string} p.button   «↓ Bajar a 97,5 kg» o «Deshacer»
 */
export function AdjBar({ why, want, tail, kg, button, applied, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.adj}>
      <Text style={styles.adjText}>
        <Text style={styles.adjStrong}>{why}</Text>
        {want}
        {applied ? <>{tail}<Text style={styles.adjStrong}>{kg}</Text></> : null}
      </Text>
      <TouchableOpacity style={[styles.adjBtn, !applied && styles.adjBtnOn]} onPress={onPress} activeOpacity={0.8} accessibilityRole="button">
        <Text style={[styles.adjBtnText, applied && styles.adjBtnTextOff]}>{button}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  rest: {
    minHeight:         30,
    borderRadius:      th.radius.md,
    backgroundColor:   th.colors.surface2,
    paddingHorizontal: 12,
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.sm2,
  },
  restText:   { ...textStyles.labelStrong, color: th.colors.mutedLight },
  restStrong: { color: th.colors.accent },

  adj: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             spacing.md,
    minHeight:       44,
    borderRadius:    GRID.RADIUS,
    backgroundColor: withOpacity(th.colors.orange, 0.15),
    paddingVertical: 0,
    paddingRight:    spacing.sm,
    paddingLeft:     12,
  },
  adjText:   { ...textStyles.label, lineHeight: 16, flex: 1, color: th.colors.text },
  adjStrong: { ...textStyles.labelStrong, color: th.colors.orange },
  adjBtn: {
    height:            34,
    paddingHorizontal: 12,
    borderRadius:      th.radius.sm,
    alignItems:        'center',
    justifyContent:    'center',
  },
  adjBtnOn:      { backgroundColor: th.colors.orange },
  adjBtnText:    { ...textStyles.button, color: th.colors.onAccent },
  adjBtnTextOff: { color: th.colors.mutedLight },
});
