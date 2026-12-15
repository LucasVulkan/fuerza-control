/**
 * Resumen de la ficha, arriba de Info (C11-06 §8.3; maqueta ficha-cliente-2.html):
 * limitaciones, Objetivo · Nivel · Programa, y Llamar / WhatsApp. Las piezas se
 * separan con huecos de 2 que dejan ver el fondo, no con rayas (como la maqueta).
 */
import { View, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';

import { Text } from './ui/Text';
import { useGoalLabel } from './clientFormShared';
import { telUrl, whatsappUrl, regionOf } from '../utils/phone';
import { spacing, textStyles, withOpacity } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

const deviceLocale = () => { try { return Intl.DateTimeFormat().resolvedOptions().locale; } catch { return ''; } };

function Act({ icon, label, url, onMissing }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const color  = url ? th.colors.text : th.colors.muted;
  return (
    <TouchableOpacity style={styles.act} activeOpacity={0.75}
      onPress={() => (url ? Linking.openURL(url).catch(() => {}) : onMissing())}>
      <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
        <Path d={icon} />
      </Svg>
      <Text style={[styles.actText, { color }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function ClientSummaryCard({ client, programLabel, onNoProgram, onNoPhone }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const goalLabel = useGoalLabel();
  const p = client.profile ?? {};
  const limits = (p.limitations ?? []).filter((l) => l !== 'none');
  const stats = [
    [p.goal ? goalLabel(p.goal) : null, t('clients.infoCard.goal')],
    [p.level ? t(`clients.new.levels.${p.level}`) : null, t('clients.infoCard.level')],
    [programLabel, t('clients.infoCard.program'), t('clients.infoCard.noProgram')],
  ];
  // Sin región conocida no hay prefijo que poner: WhatsApp apagado; Llamar sigue.
  const wa = whatsappUrl(client.phone, regionOf(deviceLocale()));
  return (
    <View style={styles.card}>
      {limits.length > 0 && (
        <View style={styles.top}>
          <Text style={styles.warn} numberOfLines={1}>
            {t('clients.new.card.watch', { what: limits.map((l) => t(`clients.new.limits.${l}`).toLowerCase()).join(', ') })}
          </Text>
        </View>
      )}
      <View style={styles.row}>
        {stats.map(([v, label, empty]) => {
          // Sin programa: tocar lleva a su pestaña Programa para asignarle uno.
          const go = !v && empty ? onNoProgram : null;
          return (
            <TouchableOpacity key={label} style={styles.stat} disabled={!go} onPress={go} activeOpacity={0.75}>
              <Text style={[styles.statV, !v && { color: go ? th.colors.accent : th.colors.muted }]} numberOfLines={1}>{v ?? empty ?? '—'}</Text>
              <Text style={styles.statL}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.row}>
        <Act icon="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"
          label={t('clients.infoCard.call')} url={telUrl(client.phone)} onMissing={onNoPhone} />
        <Act icon="M4 20l1.3-4A8 8 0 1 1 8 18.7z" label="WhatsApp" url={wa} onMissing={onNoPhone} />
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  // El fondo de la tarjeta es `bg`: los huecos entre piezas lo dejan ver.
  card:  { backgroundColor: th.colors.bg, borderRadius: th.radius.md, overflow: 'hidden', gap: spacing.xs },
  top:   { backgroundColor: th.colors.surface, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, alignItems: 'flex-start' },
  warn:  { ...textStyles.labelStrong, color: th.colors.orange, backgroundColor: withOpacity(th.colors.orange, 0.18),
           borderRadius: th.radius.xs, overflow: 'hidden', paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm2 },
  row:   { flexDirection: 'row', gap: spacing.xs },
  stat:  { flex: 1, minWidth: 0, backgroundColor: th.colors.surface, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  statV: { ...textStyles.itemTitleQuiet, color: th.colors.text },
  statL: { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.xs2 },
  act:   { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm,
           paddingVertical: spacing.md, backgroundColor: th.colors.surface },
  actText: { ...textStyles.labelStrong },
});
