/**
 * La hoja «Estructuras» (P26-05, §8): las que ya se usan en el programa, las
 * habituales y, en el editor, copiar la de este ejercicio a otros.
 *
 *   hint              qué hace, bajo el título
 *   onPick(s, name)   poner una (cierra la hoja)
 *   sessions          las plantillas de donde salen las de «En este programa»
 *   skip              la clave de la actual, que no se ofrece
 *   children          lo de debajo (`CopyTo`)
 *
 * `CopyTo` es la lista de ejercicios para marcar, desplegable en el sitio; la usa
 * también la hoja «Programar por».
 */
import { useContext, useMemo, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Text } from '../ui/Text';
import DragSheet from '../DragSheet';
import SheetRow from '../ui/SheetRow';
import RoundCheck from '../ui/RoundCheck';
import { MenuRow, Section } from '../ui/MenuList';
import { SheetContext } from '../ui/sheetContext';
import { Chevron } from './Chevron';
import { PRESETS, restText, structuresIn } from '../../utils/structures';
import { rowsLine } from '../../utils/editorRows';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';

const MAX_USED = 6;

export default function StructureSheet({ visible, onClose, title, ...body }) {
  const { t } = useTranslation();
  return (
    <DragSheet visible={visible} onClose={onClose} title={title} doneLabel={t('exerciseEditor.dock.done')}>
      <Body {...body} />
    </DragSheet>
  );
}

function Body({ hint, sessions, lib, skip, onPick, children }) {
  const { t, i18n } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const used = useMemo(() => structuresIn(sessions, lib, skip).slice(0, MAX_USED), [sessions, lib, skip]);
  const series = (s) => {
    const line = rowsLine(s.rows, { mode: s.mode, rpeOn: s.mode === 'rpe', timed: s.measure === 'time' });
    return i18n.language?.startsWith('es') ? line.replace(/(\d)\.(\d)/g, '$1,$2') : line;
  };
  const how = (s) => `${t(`exerciseEditor.programByOpt.${s.mode}`)} · ${restText(s.restSec)}`;
  return (
    <View style={styles.body}>
      <Text style={styles.hint}>{hint}</Text>
      {used.length > 0 && (
        <Section title={t('structures.inProgram')} style={styles.section}>
          {used.map(({ s, n }, i) => (
            <SheetRow
              key={i} label={series(s)} sub={`${how(s)} · ${t('structures.used', { count: n })}`} subLines={2}
              onPress={() => onPick(s, series(s))}
            />
          ))}
        </Section>
      )}
      <Section title={t('structures.usual')} style={styles.section}>
        {PRESETS.map((s) => (
          <SheetRow
            key={s.id} label={t(`structures.preset.${s.id}`)} sub={`${series(s)} · ${how(s)}`} subLines={2}
            onPress={() => onPick(s, t(`structures.preset.${s.id}`))}
          />
        ))}
      </Section>
      {children}
    </View>
  );
}

export function CopyTo({ title, sub, items, onCopy }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const sheet  = useContext(SheetContext);
  const [open, setOpen] = useState(false);
  const [ids, setIds]   = useState([]);
  if (!items.length) return null;
  return (
    <View style={styles.copy}>
      <Section style={styles.section}>
        <MenuRow
          label={title} sub={sub} subLines={2} onPress={() => setOpen(!open)}
          accessibilityRole="button" accessibilityState={{ expanded: open }}
          control={<Chevron open={open} color={open ? th.colors.accent : th.colors.mutedLight} />}
        />
        {open && items.map(({ id, name }) => (
          <MenuRow
            key={id} label={name} control={<RoundCheck on={ids.includes(id)} />}
            accessibilityRole="checkbox" accessibilityState={{ checked: ids.includes(id) }}
            onPress={() => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id])}
          />
        ))}
      </Section>
      {open && (
        <Pressable
          style={[styles.go, !ids.length && styles.off]} disabled={!ids.length} accessibilityRole="button"
          onPress={() => { sheet?.dismiss(); onCopy(ids); }}
        >
          <Text style={styles.goText}>{t('structures.copy', { count: ids.length })}</Text>
        </Pressable>
      )}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  body:    { gap: spacing.xl, paddingBottom: spacing.sm },
  section: { marginBottom: 0 },
  hint:    { ...textStyles.body, color: th.colors.mutedLight },
  copy:    { gap: spacing.sm },
  go:      { height: 44, borderRadius: th.radius.md, backgroundColor: th.colors.accent, alignItems: 'center', justifyContent: 'center' },
  goText:  { ...textStyles.button, color: th.colors.onAccent },
  off:     { opacity: 0.35 },
});
