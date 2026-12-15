/**
 * Info → Medidas (C11-06 §8.4): selector Peso · medidas, el último valor con su
 * cambio desde el inicio y la gráfica de Progreso. Tocar un punto lo lee y deja
 * quitarlo. Los datos salen de `bodySeries` (C11-02 §4.3).
 */
import { useState, useMemo } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useStore } from '../../store/useStore';
import { Text } from './ui/Text';
import ProgressChart from './stats/ProgressChart';
import { bodySeries } from '../utils/bodySeries';
import { metricName, toDisplayValue, displayUnit } from '../utils/metrics';
import { spacing, textStyles, withOpacity } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

const msOf = (iso) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

export default function ClientMeasures({ client, clientLog, catalog, isLb, lang, onLog, onChoose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const removeClientBodyWeight = useStore((s) => s.removeClientBodyWeight);
  const removeClientMeasure    = useStore((s) => s.removeClientMeasure);
  const [picked, setPicked] = useState('bodyWeight');
  const [scrub, setScrub]   = useState(null);

  const ids  = (client.metricIds ?? []).filter((id) => catalog[id]);
  const sel  = picked === 'bodyWeight' || ids.includes(picked) ? picked : 'bodyWeight';
  const def  = sel === 'bodyWeight' ? { unit: 'kg', better: null } : catalog[sel];
  const unit = displayUnit(def.unit, isLb);
  const series = useMemo(() => bodySeries(client, clientLog, [], sel), [client, clientLog, sel]);
  const shown  = (v) => Number(toDisplayValue(v, def.unit, isLb));

  const fmtDate = (iso) => new Date(msOf(iso)).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  const num = (v) => String(v).replace('.', lang === 'en' ? '.' : ',');

  const pick = (id) => { setPicked(id); setScrub(null); };
  const read = series[scrub ?? series.length - 1] ?? null;
  const remove = (p) => {
    if (sel === 'bodyWeight') removeClientBodyWeight(client.id, p.date);
    else removeClientMeasure(client.id, p.date, sel);
    setScrub(null);
  };

  const first = series[0], last = series[series.length - 1];
  const delta = series.length > 1 ? Math.round((shown(last.value) - shown(first.value)) * 10) / 10 : null;
  const deltaColor = !delta || !def.better ? th.colors.mutedLight
    : (delta < 0) === (def.better === 'down') ? th.colors.accent : th.colors.orange;

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.ttl}>{t('clients.measures.evolution')}</Text>
        <TouchableOpacity onPress={onLog} hitSlop={8}><Text style={styles.link}>+ {t('clients.measures.log')}</Text></TouchableOpacity>
      </View>
      {ids.length > 0 && (
        <View style={styles.sel}>
          {[['bodyWeight', t('clients.measures.weight')], ...ids.map((id) => [id, metricName(catalog[id], t)])].map(([id, label]) => (
            <TouchableOpacity key={id} style={[styles.pill, sel === id && styles.pillOn]} onPress={() => pick(id)} activeOpacity={0.75}>
              <Text style={[styles.pillText, sel === id && { color: th.colors.onAccent }]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}

      {series.length === 0 ? (
        <Text style={styles.empty}>{t('clients.measures.empty')}</Text>
      ) : (
        <>
          <View style={styles.valRow}>
            <Text style={styles.val}>{num(shown(last.value))} <Text style={styles.valUnit}>{unit}</Text></Text>
            {delta != null && (
              <Text style={[styles.chip, { color: deltaColor, backgroundColor: withOpacity(deltaColor, 0.12) }]}>
                {t('clients.measures.sinceStart', { delta: `${delta > 0 ? '+' : ''}${num(delta)}` })}
              </Text>
            )}
          </View>
          {series.length > 1 && (
            <ProgressChart points={series.map((p) => ({ t: msOf(p.date), value: shown(p.value) }))}
              selected={scrub} onSelect={setScrub} emptyText="" />
          )}
          {read && (
            <View style={styles.readRow}>
              <Text style={styles.readText}>{fmtDate(read.date)} · {num(shown(read.value))} {unit}</Text>
              {/* Lo del resumen de sesión se cambia allí, no aquí. */}
              {read.source === 'card' && (
                <TouchableOpacity onPress={() => remove(read)} hitSlop={8}>
                  <Text style={styles.remove}>{t('clients.measures.remove')}</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </>
      )}

      <TouchableOpacity onPress={onChoose} hitSlop={8} style={{ alignSelf: 'flex-start' }}>
        <Text style={styles.link}>{t('clients.measures.choose')}</Text>
      </TouchableOpacity>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  wrap:  { gap: spacing.md },
  head:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  ttl:   { ...textStyles.caps, textTransform: 'uppercase', color: th.colors.mutedLight },
  link:  { ...textStyles.labelStrong, color: th.colors.accent },
  sel:   { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill:  { paddingVertical: spacing.xs2, paddingHorizontal: spacing.md, borderRadius: th.radius.sm, backgroundColor: th.colors.surface3 },
  pillOn: { backgroundColor: th.colors.accent },
  pillText: { ...textStyles.labelStrong, color: th.colors.text },
  empty: { ...textStyles.label, color: th.colors.mutedLight },
  valRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  val:   { ...textStyles.statGlyph, color: th.colors.text },
  valUnit: { ...textStyles.label, color: th.colors.mutedLight },
  chip:  { ...textStyles.labelStrong, paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm, borderRadius: th.radius.xs, overflow: 'hidden' },
  readRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  readText: { ...textStyles.label, color: th.colors.mutedLight },
  remove: { ...textStyles.labelStrong, color: th.colors.red },
});
