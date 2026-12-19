/**
 * NextSessionBlock — «PRÓXIMA SESIÓN DE {NOMBRE}» del editor de ejercicio
 * (P24-07, §11.1.5): lo que hizo la última vez, lo que recomienda el programa,
 * el Próximo peso (lo preparado) y las cajas 1RM · Saldrá. Solo pinta; las
 * cuentas vienen de `utils/editorRows` (`nextCheck`) y del motor.
 * Desde P24-15 solo lo usa Preparar (P24-08); el editor tiene `NextPreview`.
 *
 * Props (pesos en kg; aquí se muestran en la unidad del usuario):
 *   clientName · history (bool) · last { date, sets, rx } · row (la fila abierta) · multi
 *   src (de dónde sale lo recomendado) · rec (kg) · delta (kg, en Progresión)
 *   cur (Próximo peso, kg) · pinned (≠ lo recomendado) · check (`nextCheck`) · step (kg)
 *   onKg(kg) · onUse() · dimRow para las pastillas de las otras filas.
 */
import { View, Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import StepField from '../ui/StepField';
import DonePills from '../ui/DonePills';
import { GROUPED_ROW_H } from '../ui/EditorRows';
import { MAX_RELIABLE_REPS } from '../../utils/oneRm';
import { useWeightUnit } from '../../hooks/useWeightUnit';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';

const LEFT_W = 92;   // la caja del 1RM, estrecha
const pos = (x) => `${((Math.max(5, Math.min(10, x)) - 5) / 5) * 100}%`;

export default function NextSessionBlock({
  clientName, history, last, row, multi, src, rec, delta, cur, pinned, check, step, onKg, onUse, onFix,
}) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const { label: unit, toDisplay, toKg } = useWeightUnit();
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  const kg  = (n) => `${num(toDisplay(n))} ${unit}`;
  const k   = (key, o) => t(`exerciseEditor.next.${key}`, o);

  const title = (
    <Text style={styles.sec}>
      {`${k('title').toUpperCase()} `}
      <Text style={styles.client}>{String(clientName ?? '').toUpperCase()}</Text>
    </Text>
  );

  if (!history) {
    return (
      <View style={styles.block}>
        {title}
        <View style={styles.group}>
          <View style={styles.empty}><Text style={styles.emptyText}>{k('empty', { name: clientName })}</Text></View>
          <View style={[styles.stepRow, styles.dashRow]}>
            <Text style={styles.dashLabel}>{k('weight')}</Text>
            <Text style={styles.dash}>—</Text>
          </View>
        </View>
      </View>
    );
  }

  const w = check && !check.na ? (check.bad || check.miss) : false;
  return (
    <View style={styles.block}>
      {title}
      <View style={styles.group}>
        {/* Última vez: pastillas; con filas, las de la abierta normales y las demás atenuadas */}
        <View style={[styles.panel, styles.lastRow]}>
          <Text style={styles.lastText}>{`${k('last')} · `}<Text style={styles.lastDate}>{last.date}</Text></Text>
          <DonePills sets={last.sets} rx={last.rx} unit={unit} dimRow={multi ? row : null} />
        </View>

        {/* Lo recomendado: de dónde sale y el peso; al salirte, la misma fila en naranja con «↺ Usar» */}
        {rec != null && (
          <View style={[styles.panel, styles.recRow]}>
            <Text style={[styles.recLeft, pinned && styles.warnText]}>
              {src}
              {pinned ? <Text style={styles.recGhost}>{` ${kg(rec)}`}</Text> : null}
            </Text>
            {pinned ? (
              <>
                <Text style={styles.recDeltaOff}>{`${cur > rec ? '+' : '−'}${kg(Math.abs(cur - rec))}`}</Text>
                <Pressable style={styles.useHit} onPress={onUse} hitSlop={4} accessibilityRole="button">
                  <View style={styles.useBtn}><Text style={styles.useText}>{k('use')}</Text></View>
                </Pressable>
              </>
            ) : (
              <Text style={styles.recVal}>
                {kg(rec)}
                {delta != null ? <Text style={styles.recDelta}>{`  ${delta ? `+${num(toDisplay(delta))}` : k('repeat')}`}</Text> : null}
              </Text>
            )}
          </View>
        )}

        {/* Próximo peso: − / + al escalón; naranja si difiere de lo recomendado */}
        {cur != null ? (
          <View style={styles.stepRow}>
            <StepField
              boxed unit={unit} label={multi ? k('weightRow', { n: row + 1 }) : k('weight')}
              value={toDisplay(cur)} min={toDisplay(step)} max={toDisplay(600)} step={toDisplay(step)} decimal
              changed={pinned} onChange={(v) => onKg(toKg(v))}
            />
          </View>
        ) : (
          <View style={[styles.stepRow, styles.dashRow]}>
            <Text style={styles.dashLabel}>{k('weight')}</Text>
            <Text style={styles.dash}>—</Text>
          </View>
        )}

        {/* Cajas: 1RM y % RM del próximo peso · lo que saldrá */}
        {check && (
          <View style={[styles.panel, styles.read]}>
            <View style={styles.left}>
              <Text style={styles.cap}>{k('rm', { kg: num(Math.round(toDisplay(check.e1rm))) })}</Text>
              <Text style={styles.big}>{check.pct}<Text style={styles.unit}>%</Text></Text>
              <View style={styles.track}><View style={[styles.fill, { width: `${Math.min(100, check.pct)}%` }]} /></View>
            </View>
            <View style={styles.rule} />
            <View style={styles.right}>
              {check.na || check.unknown ? (
                <>
                  <Text style={styles.cap}>{k('willBe').toUpperCase()}</Text>
                  <Text style={styles.noCalc}>{check.unknown ? k('noRpeLoggedShort') : k('noCalc', { max: MAX_RELIABLE_REPS })}</Text>
                </>
              ) : (
                <>
                  <View style={styles.capRow}>
                    <Text style={styles.cap}>{k('willBe').toUpperCase()}</Text>
                    {check.want != null && <Text style={[styles.cap, check.miss && styles.redText]}>{k('ask', { rpe: num(check.want) }).toUpperCase()}</Text>}
                  </View>
                  <View style={styles.valRow}>
                    <Text style={[styles.big, w && styles.redText]}>
                      {check.bad ? k('rpeMax') : check.atLeast ? k('rpeAtMost', { rpe: 10 - check.rir }) : k('rpeEst', { rpe: num(check.est) })}
                    </Text>
                    <Text style={[styles.rir, w && styles.redText]}>
                      {check.bad ? k('short', { count: check.short }) : check.atLeast ? k('reserveAtLeast', { n: check.rir }) : k('reserve', { n: check.rir })}
                    </Text>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.dot, check.ok && styles.dotOk, w && styles.dotBad, { left: check.bad ? '100%' : pos(check.est) }]} />
                    {check.want != null && <View style={[styles.tick, { left: pos(check.want) }]} />}
                  </View>
                </>
              )}
            </View>
          </View>
        )}

        {/* El botón ancho: solo si no cuadra */}
        {check?.fix != null && (
          <View style={[styles.panel, styles.fixWrap]}>
            <Pressable style={styles.fixBtn} onPress={() => onFix(check.fix)} accessibilityRole="button">
              <Text style={styles.fixText}>
                {check.want == null ? k('fixDown', { kg: kg(check.fix) })
                  : k(check.up ? 'fixUpRpe' : 'fixDownRpe', { kg: kg(check.fix), rpe: num(check.want) })}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  block: { gap: spacing.md },
  sec:    { ...textStyles.caps, color: th.colors.mutedLight, paddingTop: spacing.md },
  client: { color: th.colors.blue },
  group:  { borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  panel:  { backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, paddingHorizontal: spacing.lg },
  stepRow: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, minHeight: GROUPED_ROW_H,
    paddingHorizontal: spacing.lg, justifyContent: 'center',
  },
  empty:     { backgroundColor: th.colors.surface, borderRadius: th.radius.xxs, padding: spacing.lg },
  emptyText: { ...textStyles.body, color: th.colors.mutedLight },
  dashRow:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dashLabel: { ...textStyles.bodyStrong, color: th.colors.text },
  dash:      { ...textStyles.heading, color: th.colors.muted },

  lastRow:  { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs2, paddingVertical: spacing.md },
  lastText: { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  lastDate: { color: th.colors.text },

  recRow:      { flexDirection: 'row', alignItems: 'center', gap: spacing.sm2, minHeight: 48 },
  recLeft:     { ...textStyles.body, color: th.colors.mutedLight, flex: 1, minWidth: 0 },
  recGhost:    { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  recVal:      { ...textStyles.bodyStrong, color: th.colors.text },
  recDelta:    { ...textStyles.labelStrong, color: th.colors.accent },
  recDeltaOff: { ...textStyles.labelStrong, color: th.colors.orange },
  warnText:    { color: th.colors.orange },
  // «↺ Usar»: 34 de caja dentro de 44 de área táctil, como los − / +.
  useHit: { height: 44, justifyContent: 'center' },
  useBtn: {
    height: 34, paddingHorizontal: spacing.md, borderRadius: th.radius.sm, justifyContent: 'center',
    backgroundColor: withOpacity(th.colors.orange, 0.15),
  },
  useText: { ...textStyles.labelStrong, color: th.colors.orange },

  read:  { flexDirection: 'row' },
  left:  { width: LEFT_W, paddingVertical: spacing.md, paddingRight: spacing.md },
  right: { flex: 1, paddingVertical: spacing.md, paddingLeft: spacing.md },
  rule:  { width: 1, backgroundColor: th.colors.surface3, marginVertical: spacing.md },
  cap:    { ...textStyles.caps, color: th.colors.muted },
  capRow: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.sm },
  big:    { ...textStyles.heading, color: th.colors.text, marginTop: spacing.xs, fontVariant: ['tabular-nums'] },
  unit:   { ...textStyles.label, color: th.colors.mutedLight },
  valRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.xs2 },
  rir:    { ...textStyles.label, color: th.colors.mutedLight },
  redText: { color: th.colors.redText },
  noCalc: { ...textStyles.body, color: th.colors.mutedLight, marginTop: spacing.xs2 },
  track:  { height: 6, borderRadius: 3, backgroundColor: th.colors.surface3, marginTop: spacing.sm2, justifyContent: 'center' },
  fill:   { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 3, backgroundColor: th.colors.accent },
  dot:    { position: 'absolute', width: 10, height: 10, borderRadius: 5, marginLeft: -5, backgroundColor: th.colors.mutedLight },
  dotOk:  { backgroundColor: th.colors.accent },
  dotBad: { backgroundColor: th.colors.redText },
  tick:   { position: 'absolute', top: -3, bottom: -3, width: 2, marginLeft: -1, borderRadius: 1, backgroundColor: th.colors.text },

  fixWrap: { paddingBottom: spacing.lg },
  fixBtn:  { height: 44, borderRadius: th.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: withOpacity(th.colors.accent, 0.14) },
  fixText: { ...textStyles.bodyStrong, color: th.colors.accent },
});
