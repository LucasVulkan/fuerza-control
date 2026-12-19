/**
 * NextPreview — «PRÓXIMA SESIÓN DE {NOMBRE}» del editor de ejercicio (P24-15,
 * §18): una tarjeta que NO se toca y enseña lo que le pedirá esa sesión al
 * cliente con la regla que se está escribiendo. Solo pinta; las cuentas vienen
 * del editor (`nextCheck`, el motor). Lo de una sola sesión se hace en Preparar.
 *
 * Props (pesos en kg; aquí se muestran en la unidad del usuario):
 *   clientName · last { date, sets, rx, session } | null · weighted
 *   lines [{ kg | null, target (texto), check (`nextCheck`), want }] · oneRm (kg) · atLeast
 *   why (la frase del motor) · empty (texto de «sin historial», en vez de la tarjeta)
 *   fix { row, pct } | null · onFix() · preparedText | null · onPrepare()
 */
import { View, Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import DonePills from '../ui/DonePills';
import { MAX_RELIABLE_REPS } from '../../utils/oneRm';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';

const RPE_W = 64;
const RES_W = 78;

export default function NextPreview({
  clientName, last, weighted, lines, oneRm, atLeast, why, empty, fix, onFix, preparedText, onPrepare,
}) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const { label: unit, toDisplay } = useWeightUnit();
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const k = (key, o) => t(`exerciseEditor.next.${key}`, o);
  const multi = lines.length > 1;

  // RPE y Recámara de una línea (§18.2): texto, sufijo y estilo.
  const stat = (c) => {
    if (!c || c.na || c.unknown) return { rpe: '—', res: '—', dim: true };
    if (c.bad) return { rpe: k('overRpe'), res: `−${-c.rir}`, suf: k('reps', { count: -c.rir }), red: true };
    if (c.rir >= 5) return { rpe: k('easyRpe'), res: k('easyReserve'), suf: k('reps', { count: 5 }) };
    if (c.atLeast) return { rpe: `≤${10 - c.rir}`, res: String(c.rir), suf: k('orMore') };
    return { rpe: String(c.est), res: String(c.rir), suf: k('reps', { count: c.rir }) };
  };

  const bad = lines.some((l) => l.check?.bad);
  const na = lines.some((l) => l.check?.na && l.kg != null);
  const unknown = lines.some((l) => l.check?.unknown);

  return (
    <View style={styles.block}>
      <Text style={styles.sec}>
        {`${k('title').toUpperCase()} `}
        <Text style={styles.client}>{String(clientName ?? '').toUpperCase()}</Text>
      </Text>
      <View style={styles.group}>
        {empty ? (
          <View style={styles.panel}><Text style={styles.emptyText}>{empty}</Text></View>
        ) : (
          <>
            {last && (
              <View style={[styles.panel, styles.lastRow]}>
                <Text style={styles.lastText}>
                  {`${k('last')} · `}<Text style={styles.lastDate}>{last.date}</Text>
                  {last.session ? <Text style={styles.session}>{` · ${last.session}`}</Text> : null}
                </Text>
                <DonePills sets={last.sets} rx={last.rx} unit={unit} />
              </View>
            )}

            <View style={[styles.panel, styles.card]}>
              <View style={styles.line}>
                <Text style={[styles.cap, styles.flex]}>{k(preparedText ? 'byProgram' : 'willBe').toUpperCase()}</Text>
                <Text style={[styles.cap, styles.right, { width: RPE_W }]}>{k('colRpe').toUpperCase()}</Text>
                <Text style={[styles.cap, styles.right, { width: RES_W }]}>{k('colReserve').toUpperCase()}</Text>
              </View>
              {lines.map((l, i) => {
                const s = stat(l.check);
                const off = !!l.check?.miss && !l.check.bad && l.want != null;
                const tone = s.dim ? styles.dim : s.red ? styles.red : null;
                return (
                  <View key={i}>
                    <View style={styles.line}>
                      <Text style={styles.flex} numberOfLines={1}>
                        {multi ? <Text style={styles.ix}>{`${i + 1}  `}</Text> : null}
                        {weighted ? (
                          <>
                            <Text style={styles.big}>{l.kg == null ? '—' : num(toDisplay(l.kg))}</Text>
                            <Text style={styles.small}>{` ${l.kg == null ? '' : `${unit} `}× ${l.target}`}</Text>
                          </>
                        ) : <Text style={styles.big}>{l.target}</Text>}
                      </Text>
                      <Text style={[styles.val, styles.right, { width: RPE_W }, off ? styles.orange : tone]}>{s.rpe}</Text>
                      <Text style={[styles.val, styles.right, { width: RES_W }, tone]}>
                        {s.res}
                        {s.suf ? <Text style={[styles.small, s.red && styles.red]}>{` ${s.suf}`}</Text> : null}
                      </Text>
                    </View>
                    {off ? <Text style={styles.ask}>{k('asks', { rpe: num(l.want) })}</Text> : null}
                  </View>
                );
              })}

              <View style={styles.from}>
                {weighted && oneRm > 0 && (
                  <View style={styles.rm}>
                    <Text style={styles.rmText}>
                      {k('rmChip')}
                      <Text style={styles.rmVal}>{` ${atLeast ? '≥ ' : ''}${num(Math.round(toDisplay(oneRm)))} ${unit}`}</Text>
                    </Text>
                  </View>
                )}
                <Text style={styles.why}>
                  {bad ? <Text style={styles.red}>{`${k('noReps')} · `}</Text> : null}
                  {na ? `${k('noCalc', { max: MAX_RELIABLE_REPS })} · ` : ''}
                  {unknown ? `${k('noRpeLogged')} · ` : ''}
                  {why}
                </Text>
              </View>
            </View>

            {fix && (
              <View style={[styles.panel, styles.fixWrap]}>
                <Pressable style={styles.fixBtn} onPress={onFix} accessibilityRole="button">
                  <Text style={styles.fixText}>
                    {multi ? k('fixPctRow', { n: fix.row + 1, pct: num(fix.pct) }) : k('fixPct', { pct: num(fix.pct) })}
                  </Text>
                </Pressable>
              </View>
            )}
          </>
        )}

        {/* Preparar: solo un enlace (lo preparado no cambia la tarjeta) */}
        <Pressable style={[styles.panel, styles.nav]} onPress={onPrepare} accessibilityRole="button">
          {preparedText ? (
            <>
              <Text style={[styles.navText, styles.orange]}>
                {`${k('prepared')} ${preparedText}`}
              </Text>
              <Text style={styles.chev}>›</Text>
            </>
          ) : (
            <>
              <Text style={styles.navLabel}>{k('adjust')}</Text>
              <Text style={styles.chev}>{k('prepare')}</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  block:  { gap: spacing.md },
  sec:    { ...textStyles.caps, color: th.colors.mutedLight, paddingTop: spacing.md },
  client: { color: th.colors.blue },
  group:  { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  panel:  { backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, paddingHorizontal: spacing.lg },
  emptyText: { ...textStyles.body, color: th.colors.mutedLight, paddingVertical: spacing.lg },

  lastRow:  { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs2, paddingVertical: spacing.md },
  lastText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  lastDate: { color: th.colors.text },
  session:  { color: th.colors.blue },

  card:  { paddingVertical: spacing.md },
  line:  { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm2 },
  flex:  { flex: 1, minWidth: 0 },
  right: { textAlign: 'right' },
  cap:   { ...textStyles.caps, color: th.colors.muted },
  ix:    { ...textStyles.labelStrong, color: th.colors.muted },
  big:   { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  small: { ...textStyles.label, color: th.colors.mutedLight },
  val:   { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  red:    { color: th.colors.redText },
  dim:    { color: th.colors.muted },
  orange: { color: th.colors.orange },
  ask:    { ...textStyles.label, color: th.colors.orange, textAlign: 'right' },

  from: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm2, marginTop: spacing.sm,
    paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: th.colors.surface2,
  },
  rm:     { backgroundColor: th.colors.surface2, borderRadius: th.radius.sm, paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  rmText: { ...textStyles.label, color: th.colors.mutedLight },
  rmVal:  { ...textStyles.labelStrong, color: th.colors.text },
  why:    { ...textStyles.label, color: th.colors.mutedLight, flex: 1, minWidth: 0 },

  fixWrap: { paddingBottom: spacing.lg },
  fixBtn:  { height: 44, borderRadius: th.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: withOpacity(th.colors.accent, 0.14) },
  fixText: { ...textStyles.bodyStrong, color: th.colors.accent },

  nav:       { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  navLabel:  { ...textStyles.bodyStrong, color: th.colors.mutedLight, flex: 1 },
  navText:   { ...textStyles.bodyStrong, flex: 1 },
  chev:      { ...textStyles.bodyStrong, color: th.colors.muted },
});
