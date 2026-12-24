/**
 * SeriesTable — las series de un ejercicio, una por línea (P26-02, §5). La usan el
 * editor y Preparar. Solo pinta: tocar un número llama a `onCell(i, campo, evento)`
 * y quien la usa abre la hoja de abajo (`SeriesDock`).
 *
 * Campos: `target` (reps o segundos), `pct`, `rpe`, `kg`, `est` (RPE estimado) y
 * `type` (la S). `rows` va separada, una fila por serie (`splitRows`).
 *
 *   sel      `{ i, c, b: [desde, hasta], all }` | null: lo que se está cambiando;
 *            con `type`, su tipo (`rest`: también el de las de después)
 *   kg       por serie, el peso ya en texto o null («—»)
 *   effort   por serie, `rowOutcome`
 *   editKg   el peso se cambia (Preparar); `chg(i, campo)`: sale en azul
 *   El naranja es solo para avisos (`effort.bad`, `warn`).
 *   goal     por serie, el % o el RPE que sale de un peso puesto a mano, o null
 *   warn     por serie, el aviso de debajo o null
 *   kgNote   por serie, «≈ RPE 8» bajo el peso si el escalón no llega al pedido, o null
 *   warm     `{ text, on, onPress }`: la línea de calentamiento
 *   held     por serie, `{ reps, kg, rpe }` | null: lo que hizo la última vez
 *   bare     sin fondo propio (dentro de la tarjeta de Preparar)
 */
import { View, Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import { ArrowIcon } from '../ui/EditorIcons';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';
import { isDerived, isPlus, rangeText, fromText, effortText, MAX_SETS } from '../../utils/editorRows';

export const ROW_H = 44;
const HEAD_H = 34;
const IX_W   = 54;

/** «SERIES − 4 +» y, a la derecha, lo que ponga quien la usa. `title` sustituye a los dos. */
export function SeriesHead({ n, title, onLess, onMore, children, bare }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const btn = (plus, onPress, off) => (
    <Pressable
      style={styles.cntBtn} hitSlop={spacing.xs} onPress={onPress} disabled={off} accessibilityRole="button"
      accessibilityLabel={t(`exerciseEditor.series.${plus ? 'more' : 'less'}`)}
    >
      <View style={[styles.cntFace, bare && styles.raised, off && styles.off]}>
        <View style={styles.bar} />
        {plus && <View style={[styles.bar, styles.barV]} />}
      </View>
    </Pressable>
  );
  return (
    <View style={styles.headRow}>
      <Text style={[styles.sec, title && styles.secNow]}>{(title ?? t('exerciseEditor.sectionSeries')).toUpperCase()}</Text>
      {title ? null : (
        <View style={styles.cnt}>
          {btn(false, onLess, n <= 1)}
          <Text style={styles.cntNum}>{n}</Text>
          {btn(true, onMore, n >= MAX_SETS)}
        </View>
      )}
      <View style={styles.headEnd}>{children}</View>
    </View>
  );
}

export default function SeriesTable({
  rows, mode, timed, weighted, unit, sel, onCell, kg, effort, editKg, chg, goal, warn, kgNote, warm, held, bare,
}) {
  const { t, i18n } = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const num = (n) => String(Math.round(n * 100) / 100).replace('.', i18n.language?.startsWith('es') ? ',' : '.');
  // Con Tiempo no hay % ni RPE; los kilos, solo donde se ponen (Preparar).
  const cols = ['target', ...(mode === 'prog' || timed || !weighted ? [] : [mode]),
    ...(weighted && (!timed || editKg) ? ['kg'] : []), ...(mode === 'rpe' || timed || !weighted ? [] : ['est'])];
  const R = 'exerciseEditor.rows.';
  const colName = {
    target: t(`${R}${timed ? 'colTime' : 'colReps'}`), pct: t(`${R}colPct`), rpe: t(`${R}colRpe`), kg: unit,
    est: `${held ? '' : '≈ '}${t(`${R}colRpe`)}`,
  };

  // El valor de una celda: `text`, y si es calculado (`quiet`), con su nota debajo.
  const valueOf = (r, i, c) => {
    const der = isDerived(r, mode);
    if (c === 'target') return { text: Array.isArray(r.target) ? rangeText(r.target) : String(r.target), plus: isPlus(r), warn: effort?.[i]?.bad };
    if (c === 'est') return { text: effortText(effort?.[i]).rpe, quiet: true, warn: effort?.[i]?.bad };
    if (c === 'kg') {
      const own = der && !(r.kg > 0);
      return { text: kg[i] ?? '—', quiet: !editKg, note: !own ? kgNote?.[i] : r.type === 'rp' ? t(`${R}afterRest`, { sec: r.rest ?? 15 }) : fromText(r) };
    }
    if (goal?.[i]) return { text: goal[i], quiet: true, unit: c === 'pct' ? ' %' : null };
    if (der) return { text: '·', quiet: true, to: 'kg' };   // su peso sale de la serie de arriba
    return c === 'pct' ? { text: num(r.pct ?? 75), unit: ' %' } : { text: num(r.rpe ?? 8) };
  };
  const heldOf = (h, c) => ({ text: (h && { target: h.reps, kg: h.kg, est: h.rpe, rpe: h.rpe }[c]) ?? '—' });
  const typeKey = { prev: 'tPrev', amrap: 'tAmrap', drop: 'tDrop', rp: 'tRp' };
  const tag = { amrap: 'tAmrap', drop: 'tDrop', rp: 'tagRp' };

  return (
    <View style={!bare && styles.table}>
      <View style={[styles.tr, styles.head]}>
        <View style={styles.ix} />
        {cols.map((c) => <Text key={c} style={styles.headText} numberOfLines={1}>{colName[c].toUpperCase()}</Text>)}
      </View>
      {warm && (
        <Pressable style={[styles.tr, styles.line, warm.on && styles.warmOn]} onPress={warm.onPress} accessibilityRole="button">
          <View style={styles.ix}><Text style={[styles.s, styles.dim]}>C</Text></View>
          <Text style={[styles.warmText, warm.on && styles.litTone]} numberOfLines={1}>{warm.text}</Text>
          <View style={styles.warmGo}><ArrowIcon size={10} color={th.colors.mutedLight} /></View>
        </Pressable>
      )}
      {rows.map((r, i) => (
        <View key={i} style={styles.line}>
          <View style={styles.tr}>
            <Pressable
              style={styles.ix} disabled={!!held} onPress={(e) => onCell(i, 'type', e)}
              accessibilityRole="button" accessibilityLabel={`S${i + 1}, ${t(`${R}${typeKey[r.type] ?? 'tNormal'}`)}`}
              accessibilityState={{ expanded: !!sel?.type && sel.i === i }}
            >
              {r.type === 'prev' && (
                <Svg style={styles.prev} width={10} height={12} viewBox="0 0 13 15" fill="none" stroke={th.colors.accent} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M2 1v7a3 3 0 0 0 3 3h6M8 8l3 3-3 3" />
                </Svg>
              )}
              <Text style={[styles.s, r.type === 'prev' && styles.sPrev]}>{`S${i + 1}`}</Text>
              {tag[r.type] ? <Text style={styles.tag} numberOfLines={1}>{t(`${R}${tag[r.type]}`)}</Text> : null}
            </Pressable>
            {cols.map((c) => {
              const v  = held ? heldOf(held[i], c) : valueOf(r, i, c);
              const on = !held && sel?.c === c;
              // En la celda marcada el gris y el azul no llegan a 4,5:1: ahí va en claro.
              const inIt = on && (sel.type ? !!sel.rest && i >= sel.i : sel.all && i >= sel.b[0] && i <= sel.b[1]);
              const lit  = inIt || (on && sel.i === i);
              const tone = v.warn ? styles.warnTone : lit ? styles.litTone : !held && chg?.(i, c) ? styles.chgTone : null;
              const text = (
                <Text style={[v.quiet ? styles.calc : styles.val, tone]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                  {v.text}{v.unit ? <Text style={[styles.unit, lit && styles.litTone]}>{v.unit}</Text> : null}
                </Text>
              );
              return (
                <Pressable
                  key={c} style={styles.cell} disabled={!!held} accessibilityRole="button"
                  accessibilityLabel={[`S${i + 1} ${colName[c]} ${v.text}`, c === 'kg' && kgNote?.[i], v.quiet && t('exerciseEditor.dock.a11yCalc')].filter(Boolean).join(', ')}
                  accessibilityState={{ selected: !!lit }} onPress={(e) => onCell(i, v.to ?? c, e)}
                >
                  <View style={[styles.face, inIt && styles.faceIn, on && sel.i === i && styles.faceOn]}>
                    {/* El «+» en su caja, y otra igual vacía delante: el número queda en línea con los demás. */}
                    {v.plus ? (
                      <View style={styles.plusRow}><View style={styles.plus} />{text}<Text style={[styles.val, styles.plus]}>+</Text></View>
                    ) : text}
                    {v.note ? <Text style={[styles.note, lit && styles.litTone]} numberOfLines={1}>{v.note}</Text> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
          {!held && warn?.[i] ? <Text style={styles.warn}>{`⚠ ${warn[i]}`}</Text> : null}
        </View>
      ))}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  // ── «SERIES − 4 +» ──
  headRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 40 },
  headEnd: { flex: 1, alignItems: 'flex-end' },
  sec:     { ...textStyles.caps, color: th.colors.mutedLight },
  secNow:  { color: th.colors.text },
  cnt:     { flexDirection: 'row', alignItems: 'center' },
  cntBtn:  { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  cntFace: { width: 32, height: 32, borderRadius: th.radius.sm, backgroundColor: th.colors.surface, alignItems: 'center', justifyContent: 'center' },
  raised:  { backgroundColor: th.colors.surface2 },
  off:     { opacity: 0.35 },
  cntNum:  { ...textStyles.heading, color: th.colors.text, minWidth: 26, textAlign: 'center', fontVariant: ['tabular-nums'] },
  bar:     { position: 'absolute', width: 12, height: 2, borderRadius: 1, backgroundColor: th.colors.accent },
  barV:    { transform: [{ rotate: '90deg' }] },

  // ── La tabla ──
  table:    { backgroundColor: th.colors.surface, borderRadius: th.radius.md, overflow: 'hidden' },
  tr:       { flexDirection: 'row', alignItems: 'center', height: ROW_H, paddingLeft: spacing.lg, paddingRight: spacing.md },
  head:     { height: HEAD_H },
  headText: { ...textStyles.caps, color: th.colors.text, flex: 1, textAlign: 'center' },
  line:     { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border },
  ix:       { width: IX_W, height: '100%', justifyContent: 'center' },
  s:        { ...textStyles.bodyStrong, color: th.colors.accent },
  sPrev:    { paddingLeft: spacing.sm },
  prev:     { position: 'absolute', left: -7, top: 14 },
  tag:      { ...textStyles.label, color: th.colors.mutedLight },
  dim:      { color: th.colors.mutedLight },

  cell:    { flex: 1, height: '100%', justifyContent: 'center', paddingHorizontal: spacing.xs },
  face:    { height: 38, borderRadius: th.radius.sm, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: 'transparent' },
  faceIn:  { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  faceOn:  { backgroundColor: withOpacity(th.colors.accent, 0.14), borderColor: th.colors.accent },
  val:     { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  calc:    { ...textStyles.bodyStrong, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  unit:    { ...textStyles.label, color: th.colors.mutedLight },
  note:    { ...textStyles.label, color: th.colors.mutedLight, fontVariant: ['tabular-nums'] },
  plusRow: { flexDirection: 'row', alignItems: 'center' },
  plus:    { width: 14 },
  warnTone: { color: th.colors.orange },
  chgTone:  { color: th.colors.blue },
  litTone:  { color: th.colors.text },
  warn:    { ...textStyles.label, color: th.colors.orange, paddingLeft: spacing.lg + IX_W, paddingRight: spacing.lg, paddingBottom: spacing.sm2, marginTop: -spacing.xs2 },

  warmOn:   { backgroundColor: withOpacity(th.colors.accent, 0.14) },
  warmText: { ...textStyles.bodyStrong, color: th.colors.mutedLight, flex: 1 },
  warmGo:   { paddingHorizontal: spacing.sm },
});
