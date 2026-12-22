/**
 * NextPreview — «PRÓXIMA SESIÓN DE {NOMBRE}» del editor de ejercicio (P25-07,
 * §11): qué le pedirá esa sesión al cliente con lo que se está escribiendo.
 * Plegada es una línea con los pesos y un estado; abierta, la última vez, la
 * tarjeta y la fila que lleva a Preparar. Solo pinta: las cuentas vienen del
 * editor (`rowOutcome`, el motor).
 *
 * Props (textos ya formados por el editor):
 *   clientName · open · onToggle() · status { text, tone: 'red'|'orange'|'accent'|null }
 *   last { date, sets, rx, session } | null
 *   lines [{ load, goal, effort (`rowOutcome`) }] · why (una frase) · bad
 *   fix { label, onPress } | null · preparedText | null · first · onPrepare()
 */
import { View, Pressable, StyleSheet } from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import DonePills from '../ui/DonePills';
import AnimatedHeight from '../ui/AnimatedHeight';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { Chevron } from './RowsEditor';
import { EffortCols, FixButton } from './RowSheet';

export default function NextPreview({
  clientName, open, onToggle, status, last, lines, why, bad, fix, preparedText, first, onPrepare,
}) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { label: unit } = useWeightUnit();
  const k = (key, o) => t(`exerciseEditor.next.${key}`, o);

  return (
    <View style={styles.block}>
      <Text style={styles.sec}>
        {`${k('title').toUpperCase()} `}
        <Text style={styles.client}>{String(clientName ?? '').toUpperCase()}</Text>
      </Text>
      <AnimatedHeight>
        <View style={styles.group}>
          <Pressable style={[styles.panel, styles.fold]} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
            <Text style={styles.flex} numberOfLines={1}>
              {lines.map((l, i) => (
                <Text key={i} style={styles.small}>
                  {i > 0 ? ' / ' : ''}<Text style={styles.foldKg}>{l.load}</Text>{l.goal}
                </Text>
              ))}
            </Text>
            <Text style={[styles.status, status.tone && styles[status.tone]]} numberOfLines={1}>{status.text}</Text>
            <Chevron open={open} color={th.colors.muted} />
          </Pressable>

          {open && last && (
            <Reanimated.View entering={FadeIn.duration(180)} style={[styles.panel, styles.lastRow]}>
              <Text style={styles.lastText}>
                {`${k('last')} · `}<Text style={styles.lastDate}>{last.date}</Text>
                {last.session ? <Text style={styles.client}>{` · ${last.session}`}</Text> : null}
              </Text>
              <DonePills sets={last.sets} rx={last.rx} unit={unit} />
            </Reanimated.View>
          )}

          {open && (
            <Reanimated.View entering={FadeIn.duration(180)} style={[styles.panel, styles.card]}>
              <View style={styles.line}>
                <Text style={[styles.cap, styles.flex]}>{k(preparedText ? 'byProgram' : 'willBe').toUpperCase()}</Text>
                <EffortCols head />
              </View>
              {lines.map((l, i) => (
                <View key={i} style={styles.line}>
                  <Text style={styles.flex} numberOfLines={1}>
                    {lines.length > 1 ? <Text style={styles.ix}>{`${i + 1}  `}</Text> : null}
                    <Text style={styles.big}>{l.load}</Text>
                    <Text style={styles.small}>{l.goal}</Text>
                  </Text>
                  <EffortCols o={l.effort} />
                </View>
              ))}
              {(bad || why) && (
                <View style={styles.from}>
                  {bad ? <Text style={[styles.why, styles.red]}>{k('noReps')}</Text> : null}
                  {why ? <Text style={styles.why}>{why}</Text> : null}
                </View>
              )}
            </Reanimated.View>
          )}

          {/* También plegada: es lo único que pide hacer algo. */}
          {fix && <View style={[styles.panel, styles.fixWrap]}><FixButton {...fix} /></View>}

          {open && (
            <Pressable style={[styles.panel, styles.nav]} onPress={onPrepare} accessibilityRole="button">
              {preparedText ? (
                <Text style={[styles.navText, styles.orange]} numberOfLines={1}>{`${k('prepared')} ${preparedText}`}</Text>
              ) : (
                <Text style={styles.navText} numberOfLines={1}>{k(first ? 'forFirst' : 'forWeight')}</Text>
              )}
              <Text style={[styles.navGo, preparedText && styles.orange]}>{preparedText ? '›' : k('prepare')}</Text>
            </Pressable>
          )}
        </View>
      </AnimatedHeight>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  block:  { gap: spacing.md },
  sec:    { ...textStyles.caps, color: th.colors.mutedLight, paddingTop: spacing.md },
  client: { color: th.colors.blue },
  group:  { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  panel:  { backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, paddingHorizontal: spacing.lg },
  flex:   { flex: 1, minWidth: 0 },

  fold:   { height: 54, flexDirection: 'row', alignItems: 'center', gap: spacing.sm2 },
  foldKg: { ...textStyles.bodyStrong, color: th.colors.text, fontVariant: ['tabular-nums'] },
  status: { ...textStyles.labelStrong, color: th.colors.mutedLight, flexShrink: 0, maxWidth: '55%' },

  lastRow:  { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs2, paddingVertical: spacing.md },
  lastText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  lastDate: { color: th.colors.text },

  card:  { paddingVertical: spacing.md, gap: spacing.xs },
  line:  { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  cap:   { ...textStyles.caps, color: th.colors.mutedLight },
  ix:    { ...textStyles.labelStrong, color: th.colors.muted },
  big:   { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  small: { ...textStyles.label, color: th.colors.mutedLight },
  from:  { gap: spacing.xs, marginTop: spacing.sm, paddingTop: spacing.sm2, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border },
  why:   { ...textStyles.label, color: th.colors.mutedLight },
  red:    { color: th.colors.redText },
  orange: { color: th.colors.orange },
  accent: { color: th.colors.accent },

  fixWrap: { paddingVertical: spacing.lg },

  nav:     { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  navText: { ...textStyles.bodyStrong, color: th.colors.mutedLight, flex: 1 },
  navGo:   { ...textStyles.bodyStrong, color: th.colors.blue },
});
