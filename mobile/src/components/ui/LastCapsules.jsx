/**
 * LastCapsules — las series de una fila de la última vez, una cápsula por peso
 * (P24 §13.8): a la izquierda el peso sobre `btnFill`, a la derecha las reps de
 * cada serie con el RPE pequeño detrás («5@7,5  5@8»). Agrupa las series SEGUIDAS
 * con el mismo peso. Solo la usa la hoja de una fila del Workout; la hermana de
 * `DonePills`, que es la pastilla de lo hecho.
 *
 * `sets`: las series de esa fila, `{ weight, reps, time, rpe }`; `timed`: segundos.
 */
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from './Text';
import { spacing, textStyles } from '../../theme';
import { useThemedStyles } from '../../useTheme';
import { useWeightUnit } from '../../hooks/useWeightUnit';

export default function LastCapsules({ sets, timed = false }) {
  const styles = useThemedStyles(makeStyles);
  const { i18n } = useTranslation();
  const { label, toDisplay } = useWeightUnit();
  const dec = i18n.language?.startsWith('es') ? ',' : '.';
  const num = (v) => String(Math.round(v * 100) / 100).replace('.', dec);

  const groups = [];
  for (const s of sets ?? []) {
    const kg = parseFloat(s.weight) || 0;
    const g = groups[groups.length - 1];
    if (g && g.kg === kg) g.sets.push(s); else groups.push({ kg, sets: [s] });
  }

  return (
    <View style={styles.wrap}>
      {groups.map((g, i) => (
        <View key={i} style={styles.cap}>
          {g.kg > 0 ? (
            <View style={styles.kg}>
              <Text style={styles.kgText}>
                {num(toDisplay(g.kg))}
                <Text style={styles.unit}>{` ${label}`}</Text>
              </Text>
            </View>
          ) : null}
          <View style={styles.reps}>
            {g.sets.map((s, j) => {
              const v = parseFloat(timed ? s.time : s.reps) || 0;
              const rpe = parseFloat(s.rpe) > 0 ? parseFloat(s.rpe) : null;
              return (
                <Text key={j} style={styles.repText}>
                  {v > 0 ? `${num(v)}${timed ? ' s' : ''}` : '–'}
                  {rpe != null ? <Text style={styles.rpe}>{`@${num(rpe)}`}</Text> : null}
                </Text>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  wrap:   { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs2 },
  cap:    { flexDirection: 'row', backgroundColor: th.colors.bg, borderRadius: th.radius.sm, overflow: 'hidden' },
  kg:     { backgroundColor: th.colors.btnFill, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  kgText: { ...textStyles.labelStrong, lineHeight: 20, color: th.colors.text },
  unit:   { ...textStyles.label, color: th.colors.mutedLight },
  reps:   { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs, paddingHorizontal: 7 },
  repText: { ...textStyles.labelStrong, lineHeight: 20, color: th.colors.text },
  rpe:    { ...textStyles.micro, color: th.colors.mutedLight },
});
