/**
 * RowSheet — la hoja de UNA fila del Workout (P24 §13.5): el cambio frente a la
 * última vez con su motivo y su regla, lo que se hizo la última vez en esa fila
 * (cápsulas por peso) y el 1RM. Si la fila lleva algo preparado por el
 * entrenador, una caja azul arriba. Es pura presentación: el contenido lo
 * calcula `ExerciseCard` con `rowWhy`.
 */
import { View, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import LastCapsules from '../ui/LastCapsules';
import DragSheet from '../DragSheet';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { numText } from '../../utils/formatters';

/**
 * @param {string} p.title       el nombre del ejercicio
 * @param {string} p.summary     «3 × 5 reps · 90 kg · RPE 8»
 * @param {number} p.n           fila (1-based)
 * @param {number} p.total       filas del ejercicio
 * @param {object} p.delta       `rowWhy().delta`
 * @param {string} p.why, p.rule
 * @param {object[]} p.last      las series de esa fila la última vez
 * @param {object} [p.rm]        `rmInfo()`
 * @param {{ name?: string, was?: string }} [p.coach]  caja azul; null si la fila no lleva nada preparado
 * @param {boolean} p.timed
 */
export default function RowSheet({ visible, onClose, title, summary, n, total, delta, why, rule, last, rm, coach, timed }) {
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t, i18n } = useTranslation();
  const { label: weightLabel, toDisplay } = useWeightUnit();
  const fmtKg = (kg) => `${numText(toDisplay(kg), i18n.language)} ${weightLabel}`;

  const amount = delta.unit === 'kg' ? fmtKg(delta.amount)
    : `${numText(delta.amount, i18n.language)} ${delta.unit === 's' ? t('workout.row.sec') : t('workout.row.reps')}`;
  const big = delta.dir === 'first' ? { text: t('workout.row.firstBig'), color: th.colors.text }
    : delta.dir === 'same' ? { text: t('workout.row.same'), color: th.colors.text }
      : {
        text: `${delta.dir === 'up' ? '▲ +' : '▼ −'}${amount}`,
        color: delta.good ? th.colors.accent : th.colors.orange,
      };

  const section = (key, caption, body, first) => (
    <View key={key} style={[styles.section, !first && styles.sectionLine]}>
      <Text style={styles.caption}>{caption.toUpperCase()}</Text>
      {body}
    </View>
  );

  const sections = [
    ['vs', t('workout.row.vsLast'), (
      <>
        <Text style={[styles.big, { color: big.color }]}>{big.text}</Text>
        {why ? <Text style={styles.why}>{why}</Text> : null}
        {rule ? <Text style={styles.rule}>{rule}</Text> : null}
      </>
    )],
    ['last', t('workout.row.lastTime'), last.length
      ? <LastCapsules sets={last} timed={timed} />
      : <Text style={styles.rule}>{t('workout.row.noLast')}</Text>],
  ];
  if (rm) {
    const k = { fixed: 'rmFixed', noted: 'rmNoted', last: 'rmLast' }[rm.kind];
    sections.push(['rm', t('workout.row.rm'), <Text style={styles.why}>{t(`workout.row.${k}`, { kg: fmtKg(rm.kg) })}</Text>]);
  }

  return (
    <DragSheet
      visible={visible}
      onClose={onClose}
      title={title}
      subtitle={(
        // El objetivo de la fila, pegado al nombre (21-dic, usuario).
        <Text style={styles.summary}>
          {total > 1 ? <Text style={styles.summaryStrong}>{`${t('workout.row.sheetOf', { n, m: total })} · `}</Text> : null}
          {summary}
        </Text>
      )}
    >
      <View style={styles.body}>
        {coach ? (
          <View style={styles.coach}>
            <Text style={styles.coachTitle}>
              {coach.name ? t('workout.row.coachTitle', { name: coach.name }) : t('workout.row.coachTitleNoName')}
            </Text>
            <Text style={styles.coachBody}>
              {t('workout.row.coachBodyA')}
              <Text style={styles.coachBlue}>{t('workout.row.coachBlue')}</Text>
              {t('workout.row.coachBodyB')}
              {coach.was ? t('workout.row.coachWas', { was: coach.was }) : ''}
            </Text>
          </View>
        ) : null}
        <View style={styles.box}>
          {sections.map(([key, caption, body], i) => section(key, caption, body, i === 0))}
        </View>
      </View>
    </DragSheet>
  );
}

const makeStyles = (th) => StyleSheet.create({
  body:          { paddingBottom: spacing.sm },
  summary:       { ...textStyles.body, color: th.colors.mutedLight },
  summaryStrong: { ...textStyles.bodyStrong, color: th.colors.text },
  coach: {
    backgroundColor: withOpacity(th.colors.blue, 0.12),
    borderRadius:    th.radius.md,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom:    spacing.sm2,
  },
  coachTitle: { ...textStyles.bodyStrong, color: th.colors.blue },
  coachBody:  { ...textStyles.body, color: th.colors.text, marginTop: spacing.xs },
  coachBlue:  { color: th.colors.blue },
  box: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.md,
    paddingHorizontal: 14,
  },
  section:     { paddingVertical: 14, gap: spacing.sm2 },
  sectionLine: { borderTopWidth: 1, borderTopColor: th.colors.surface2 },
  caption:     { ...textStyles.caps, color: th.colors.mutedLight },
  big:         { ...textStyles.heading, fontVariant: ['tabular-nums'] },
  why:         { ...textStyles.body, color: th.colors.text },
  rule:        { ...textStyles.body, color: th.colors.mutedLight },
});
