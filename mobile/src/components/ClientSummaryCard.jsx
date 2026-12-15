/**
 * Resumen de la ficha, arriba de Info (C11-06 §8.3; maqueta ficha-cliente-2.html):
 * cliente desde y limitaciones, Objetivo · Nivel · Programa, y Llamar / WhatsApp.
 */
import { View, TouchableOpacity, StyleSheet, Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';

import { Text } from './ui/Text';
import { useGoalLabel } from './clientFormShared';
import { telUrl, whatsappUrl, regionOf } from '../utils/phone';
import { spacing, textStyles, borders } from '../theme';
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

export default function ClientSummaryCard({ client, programLabel, lang, onNoPhone }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const goalLabel = useGoalLabel();
  const p = client.profile ?? {};
  const limits = (p.limitations ?? []).filter((l) => l !== 'none');
  const since = client.createdAt
    ? new Date(`${String(client.createdAt).slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES', { month: 'short', year: 'numeric' })
    : null;
  const stats = [
    [p.goal ? goalLabel(p.goal) : null, t('clients.infoCard.goal')],
    [p.level ? t(`clients.new.levels.${p.level}`) : null, t('clients.infoCard.level')],
    [programLabel, t('clients.infoCard.program'), t('clients.infoCard.noProgram')],
  ];
  // Sin región conocida no hay prefijo que poner: WhatsApp apagado; Llamar sigue.
  const wa = whatsappUrl(client.phone, regionOf(deviceLocale()));
  return (
    <View style={styles.card}>
      {(since || limits.length > 0) && (
        <View style={styles.top}>
          {since && <Text style={styles.since}>{t('clients.infoCard.since')} <Text style={{ color: th.colors.text }}>{since}</Text></Text>}
          {limits.length > 0 && (
            <Text style={styles.warn} numberOfLines={1}>
              {t('clients.new.card.watch', { what: limits.map((l) => t(`clients.new.limits.${l}`).toLowerCase()).join(', ') })}
            </Text>
          )}
        </View>
      )}
      <View style={styles.stats}>
        {stats.map(([v, label, empty], i) => (
          <View key={label} style={[styles.stat, i > 0 && styles.statSep]}>
            <Text style={[styles.statV, !v && { color: th.colors.muted }]} numberOfLines={1}>{v ?? empty ?? '—'}</Text>
            <Text style={styles.statL}>{label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.acts}>
        <Act icon="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"
          label={t('clients.infoCard.call')} url={telUrl(client.phone)} onMissing={onNoPhone} />
        <Act icon="M4 20l1.3-4A8 8 0 1 1 8 18.7z" label="WhatsApp" url={wa} onMissing={onNoPhone} />
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  card:  { backgroundColor: th.colors.surface, borderRadius: th.radius.md, paddingTop: spacing.md, overflow: 'hidden' },
  top:   { flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
  since: { ...textStyles.label, color: th.colors.mutedLight },
  warn:  { ...textStyles.label, color: th.colors.orange, flexShrink: 1 },
  stats: { flexDirection: 'row', paddingHorizontal: spacing.sm, paddingBottom: spacing.md },
  stat:  { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm },
  statSep: { borderLeftWidth: borders.thin, borderLeftColor: th.colors.border },
  statV: { ...textStyles.itemTitleQuiet, color: th.colors.text },
  statL: { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.xs2 },
  acts:  { flexDirection: 'row', borderTopWidth: borders.thin, borderTopColor: th.colors.border },
  act:   { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  actText: { ...textStyles.labelStrong },
});
