/**
 * Info → Medidas (C11-06 §8.4, revisado 15-dic): una fila por lo que se sigue
 * (Peso + medidas) con el valor actual y el cambio desde el inicio. Tocar una
 * fila abre sus entradas para quitar la que esté mal. Debajo, Apuntar medidas y
 * Añadir nueva métrica. Los datos salen de `bodySeries` (C11-02 §4.3).
 * ponytail: sin gráfica por ahora; ProgressChart ya acepta estos puntos si vuelve.
 */
import { useState } from 'react';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useStore } from '../../store/useStore';
import { Text } from './ui/Text';
import { bodySeries } from '../utils/bodySeries';
import { metricName, toDisplayValue, displayUnit } from '../utils/metrics';
import { spacing, textStyles, borders } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

const WEIGHT = { unit: 'kg', better: null };

export default function ClientMeasures({ client, clientLog, catalog, isLb, lang, onLog, onChoose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const removeClientBodyWeight = useStore((s) => s.removeClientBodyWeight);
  const removeClientMeasure    = useStore((s) => s.removeClientMeasure);
  const [open, setOpen] = useState(null);

  const ids = ['bodyWeight', ...(client.metricIds ?? []).filter((id) => catalog[id])];
  const fmtDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString(lang === 'en' ? 'en-GB' : 'es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  const num = (v) => String(v).replace('.', lang === 'en' ? '.' : ',');

  return (
    <View style={styles.wrap}>
      <View style={styles.list}>
        {ids.map((id) => {
          const def    = id === 'bodyWeight' ? WEIGHT : catalog[id];
          const name   = id === 'bodyWeight' ? t('clients.measures.weight') : metricName(def, t);
          const unit   = displayUnit(def.unit, isLb);
          const shown  = (v) => Number(toDisplayValue(v, def.unit, isLb));
          const series = bodySeries(client, clientLog, [], id);
          const first = series[0], last = series[series.length - 1];
          const delta = series.length > 1 ? Math.round((shown(last.value) - shown(first.value)) * 10) / 10 : null;
          const deltaColor = !delta || !def.better ? th.colors.mutedLight
            : (delta < 0) === (def.better === 'down') ? th.colors.accent : th.colors.orange;
          const isOpen = open === id && series.length > 0;
          return (
            <View key={id} style={styles.item}>
              <TouchableOpacity style={styles.row} activeOpacity={0.75} disabled={!series.length}
                onPress={() => setOpen(isOpen ? null : id)}>
                <Text style={styles.name} numberOfLines={1}>{name}</Text>
                <View style={styles.right}>
                  <Text style={[styles.val, !last && { color: th.colors.muted }]}>
                    {last ? `${num(shown(last.value))} ${unit}` : '—'}
                  </Text>
                  {delta != null && (
                    <Text style={[styles.delta, { color: deltaColor }]}>
                      {t('clients.measures.sinceStart', { delta: `${delta > 0 ? '+' : ''}${num(delta)}` })}
                    </Text>
                  )}
                </View>
              </TouchableOpacity>
              {isOpen && [...series].reverse().map((p) => (
                <View key={p.date} style={styles.entry}>
                  <Text style={styles.entryText}>{fmtDate(p.date)} · {num(shown(p.value))} {unit}</Text>
                  {/* Lo del resumen de sesión se cambia allí, no aquí. */}
                  {p.source === 'card' && (
                    <TouchableOpacity hitSlop={8} onPress={() => (id === 'bodyWeight'
                      ? removeClientBodyWeight(client.id, p.date)
                      : removeClientMeasure(client.id, p.date, id))}>
                      <Text style={styles.remove}>{t('clients.measures.remove')}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          );
        })}
      </View>

      <View style={styles.acts}>
        <TouchableOpacity style={[styles.btn, styles.btnMain]} onPress={onLog} activeOpacity={0.85}>
          <Text style={[styles.btnText, { color: th.colors.onAccent }]}>+ {t('clients.measures.log')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.btn} onPress={onChoose} activeOpacity={0.85}>
          <Text style={styles.btnText}>{t('clients.measures.choose')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  wrap:  { gap: spacing.md },
  list:  { gap: spacing.xs },
  item:  { backgroundColor: th.colors.bg, borderRadius: th.radius.sm, overflow: 'hidden' },
  row:   { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  name:  { ...textStyles.bodyStrong, color: th.colors.text, flex: 1, minWidth: 0 },
  right: { alignItems: 'flex-end' },
  val:   { ...textStyles.bodyStrong, color: th.colors.text },
  delta: { ...textStyles.label, marginTop: spacing.xs },
  entry: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md,
           paddingHorizontal: spacing.md, paddingVertical: spacing.sm2, borderTopWidth: borders.thin, borderTopColor: th.colors.border },
  entryText: { ...textStyles.label, color: th.colors.mutedLight },
  remove: { ...textStyles.labelStrong, color: th.colors.red },
  acts:  { flexDirection: 'row', gap: spacing.sm },
  btn:   { flex: 1, height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.surface3,
           alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.sm },
  btnMain: { backgroundColor: th.colors.accent },
  btnText: { ...textStyles.labelStrong, color: th.colors.text },
});
