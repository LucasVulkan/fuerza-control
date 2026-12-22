/**
 * RowSheet — la hoja de una fila de series (P25-06, §10.3). La usan el editor de
 * ejercicio y Preparar: cambian los campos (`children`, un `RowFields`) y lo de
 * debajo.
 *
 * Props:
 *   index        la fila abierta, o null (cerrada) · title · onClose()
 *   out          «Saldrá» (solo el editor): `{ load, goal, effort, src, warn }` —
 *                el peso y las reps ya en texto, `rowOutcome`, de dónde sale el
 *                peso y, en su sitio, el aviso
 *   action       `{ label, onPress }` | null: el botón del hueco de debajo, que
 *                está siempre reservado para que la hoja no cambie de alto
 *   onRemove     quitar la fila (se va cuando la hoja ya se ha cerrado)
 */
import { useContext, useRef } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import DragSheet from '../DragSheet';
import { SheetContext } from '../ui/sheetContext';
import { effortText } from '../../utils/editorRows';
import { spacing, textStyles, withOpacity } from '../../theme';
import { useThemedStyles } from '../../useTheme';

export const EFFORT_W = 44;   // RPE y REC.: columnas fijas y estrechas

/** El botón del aviso: tinte de acento, como el resto de acciones del editor. */
export function FixButton({ label, onPress }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable style={styles.fix} onPress={onPress} accessibilityRole="button">
      <Text style={styles.fixText}>{label}</Text>
    </Pressable>
  );
}

/** Los rótulos «RPE · REC.» y, con `o`, sus dos cifras; el aviso va en rojo. */
export function EffortCols({ o, head = false }) {
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const e = effortText(o);
  const s = head ? styles.cap : [styles.val, !o && styles.dim, o?.bad && styles.red];
  return (
    <>
      <Text style={[s, styles.col]} numberOfLines={1}>{head ? t('exerciseEditor.next.colRpe') : e.rpe}</Text>
      <Text style={[s, styles.col]} numberOfLines={1}>{head ? t('exerciseEditor.next.colRec').toUpperCase() : e.rir}</Text>
    </>
  );
}

function RemoveRow({ onArm }) {
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const sheet  = useContext(SheetContext);
  return (
    <Pressable style={styles.remove} onPress={() => { onArm(); sheet.dismiss(); }} accessibilityRole="button">
      <Text style={styles.removeText}>{t('exerciseEditor.rows.remove')}</Text>
    </Pressable>
  );
}

export default function RowSheet({ index, title, out, action, onRemove, onClose, children }) {
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const removing = useRef(false);
  const close = () => {
    onClose();
    if (removing.current) { removing.current = false; onRemove(); }
  };
  return (
    <DragSheet visible={index != null} onClose={close} title={title ?? t('exerciseEditor.rowSheet.title', { n: (index ?? 0) + 1 })} doneLabel={t('common.accept')}>
      <View style={styles.body}>
        {out && <Text style={styles.cap}>{t('exerciseEditor.rowSheet.asks').toUpperCase()}</Text>}
        <View style={styles.group}>{children}</View>
        {out && (
          <>
            <Text style={[styles.cap, styles.capGap]}>{t('exerciseEditor.next.willBe').toUpperCase()}</Text>
            <View style={styles.card}>
              <View style={styles.line}>
                <View style={styles.flex} />
                <EffortCols head />
              </View>
              <View style={styles.line}>
                <Text style={styles.flex} numberOfLines={1}>
                  <Text style={styles.big}>{out.load}</Text>
                  <Text style={styles.small}>{out.goal}</Text>
                </Text>
                <EffortCols o={out.effort} />
              </View>
              <Text style={[styles.src, out.warn && styles.warn]}>{out.warn ? `⚠ ${out.warn}` : out.src}</Text>
            </View>
          </>
        )}
        <View style={styles.slot}>{action ? <FixButton {...action} /> : null}</View>
        {onRemove && <RemoveRow onArm={() => { removing.current = true; }} />}
      </View>
    </DragSheet>
  );
}

const makeStyles = (th) => StyleSheet.create({
  body:  { gap: spacing.md, paddingBottom: spacing.sm },
  group: { borderRadius: th.radius.md, overflow: 'hidden', backgroundColor: th.colors.surface },
  cap:   { ...textStyles.caps, color: th.colors.mutedLight },
  capGap: { paddingTop: spacing.sm },
  card:  { backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg, gap: spacing.xs },
  line:  { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  flex:  { flex: 1, minWidth: 0 },
  col:   { width: EFFORT_W, textAlign: 'right' },
  big:   { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  small: { ...textStyles.label, color: th.colors.mutedLight },
  val:   { ...textStyles.heading, color: th.colors.text, fontVariant: ['tabular-nums'] },
  dim:   { color: th.colors.muted },
  red:   { color: th.colors.redText },
  src:   {
    ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.sm, paddingTop: spacing.sm2,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: th.colors.border,
  },
  warn:  { color: th.colors.orange },
  slot:  { height: 44 },
  fix:   { height: 44, borderRadius: th.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: withOpacity(th.colors.accent, 0.14), paddingHorizontal: spacing.lg },
  fixText: { ...textStyles.bodyStrong, color: th.colors.accent },
  remove: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  removeText: { ...textStyles.bodyStrong, color: th.tint.red50 },
});
