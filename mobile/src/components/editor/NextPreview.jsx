/**
 * NextPreview — la tarjeta «Próxima sesión» del editor (P26 §6.2): por qué sale
 * ese peso, qué hizo la última vez y el paso a Preparar. Con reps que no salen, en
 * su sitio va el aviso y el botón que lo arregla. Solo pinta: los textos vienen del
 * editor. `tone`: 'warn' (el aviso) · 'blue' (preparado) · 'accent' (sube) · null.
 */
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from '../ui/Text';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';

export default function NextPreview({ tone, title, sub, go, onPress }) {
  const styles = useThemedStyles(makeStyles);
  const warn = tone === 'warn';
  const body = (
    <View style={styles.meta}>
      <Text style={[styles.title, tone === 'accent' && styles.accent, tone === 'blue' && styles.blue, warn && styles.orange]}>{title}</Text>
      <Text style={styles.sub}>{sub}</Text>
    </View>
  );
  // El aviso cambia el programa: solo su botón. Lo demás lleva a Preparar tocando donde sea.
  return warn ? (
    <View style={[styles.card, styles.cardWarn]}>
      {body}
      <Pressable style={styles.fix} onPress={onPress} accessibilityRole="button"><Text style={styles.fixText}>{go}</Text></Pressable>
    </View>
  ) : (
    <Pressable style={styles.card} onPress={onPress} accessibilityRole="button">
      {body}
      <Text style={styles.go}>{go}</Text>
    </Pressable>
  );
}

const makeStyles = (th) => StyleSheet.create({
  card: {
    minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: th.radius.md,
    paddingVertical: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: withOpacity(th.colors.blue, 0.12),
  },
  cardWarn: { backgroundColor: withOpacity(th.colors.orange, 0.15) },
  meta:   { flex: 1, minWidth: 0, gap: spacing.xs },
  title:  { ...textStyles.bodyStrong, color: th.colors.text },
  sub:    { ...textStyles.label, color: th.colors.mutedLight },
  accent: { color: th.colors.accent },
  orange: { color: th.colors.orange },
  blue:   { color: th.colors.blue },
  go:     { ...textStyles.button, color: th.colors.blue },
  fix:    { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: th.radius.md, backgroundColor: withOpacity(th.colors.accent, 0.14) },
  fixText: { ...textStyles.button, color: th.colors.accent },
});
