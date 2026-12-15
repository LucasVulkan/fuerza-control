/**
 * Los campos de la ficha del cliente, los mismos en el alta (`NewClientScreen`)
 * y en Info de la ficha (C11-06 §8.2). Controlados: reciben `value` y avisan con
 * `onChange(patch)`. Con `lazy`, los textos guardan al salir del campo (Info, que
 * escribe en el store); sin él, a cada tecla (el alta, que tiene su formulario).
 *
 * Los nombres son los del formulario del alta (`days`, `minutes`); Info los
 * traduce a `profile.daysPerWeek` / `profile.sessionMinutes`.
 */
import { useState } from 'react';
import { View, TouchableOpacity } from 'react-native';
import { useTranslation } from 'react-i18next';
import Svg, { Path } from 'react-native-svg';

import { useStore } from '../../store/useStore';
import { Text, TextInput } from './ui/Text';
import DragSheet from './DragSheet';
import { showDialog } from './ui/dialog';
import { CHECKIN_ICON, CHECKIN_ITEMS } from './checkInIcons';
import { IDENTITY_OPTIONS, LEVEL_IDS, EQUIP_IDS, LIMIT_IDS, toggleExclusive } from './onboarding/proposalData';
import { EQUIP_PRESETS, EQUIP_PRESET_IDS, presetOf } from '../utils/equipmentPresets';
import { TIMES } from '../screens/onboarding/screens/selfProgram';
import { spacing } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';
import { makeFormStyles, useGoalLabel } from './clientFormShared';

const DAYS     = [2, 3, 4, 5, 6];
const EVERY    = [0, 1, 2, 4];              // 0 = nunca; si no, semanas
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];     // getDay(), de lunes a domingo
const NO_GOALS = [];

export function Field({ label, row, children }) {
  const styles = useThemedStyles(makeFormStyles);
  return (
    <View style={row ? { flex: 1, minWidth: 0 } : null}>
      <Text style={styles.lab} numberOfLines={1}>{label}</Text>
      {children}
    </View>
  );
}

/** Con `onCommit`, sin controlar: guarda al salir del campo. */
export function Input({ onCommit, style, ...props }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeFormStyles);
  const commit = onCommit ? { onEndEditing: (e) => onCommit(e.nativeEvent.text.trim()) } : null;
  return <TextInput style={[styles.f, style]} placeholderTextColor={th.colors.muted} {...props} {...commit} />;
}

/** Chip suelta (`chips`) o dentro de un segmentado (`seg`). */
export function Chip({ label, sub, on, onPress, onLongPress, seg, children }) {
  const styles = useThemedStyles(makeFormStyles);
  return (
    <TouchableOpacity onPress={onPress} onLongPress={onLongPress} activeOpacity={0.75} accessibilityState={{ selected: !!on }}
      style={[seg ? styles.segChip : styles.chip, on && styles.chipOn]}>
      <View style={styles.chipRow}>
        <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
        {children}
      </View>
      {sub ? <Text style={[styles.chipSub, on && styles.chipTextOn]} numberOfLines={1}>{sub}</Text> : null}
    </TouchableOpacity>
  );
}

/** «+ Nuevo» que se convierte en un campo en línea: el check guarda, vacío cancela. */
export function AddChip({ label, placeholder, onAdd }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeFormStyles);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  if (!editing) {
    return (
      <TouchableOpacity style={[styles.chip, styles.chipAdd]} onPress={() => setEditing(true)} activeOpacity={0.75}>
        <Text style={[styles.chipText, { color: th.colors.mutedLight }]}>{label}</Text>
      </TouchableOpacity>
    );
  }
  // Solo al perder el foco: el check del teclado lo quita, y escuchar también
  // `onSubmitEditing` creaba la etiqueta dos veces.
  const finish = () => { const v = text.trim(); setText(''); setEditing(false); if (v) onAdd(v); };
  return (
    <TextInput style={styles.chipIn} value={text} onChangeText={setText} autoFocus placeholder={placeholder}
      placeholderTextColor={th.colors.muted} returnKeyType="done" submitBehavior="blurAndSubmit" onBlur={finish} />
  );
}

// ── Contacto ──────────────────────────────────────────────────────────────────

export function ContactFields({ value, onChange, lazy }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeFormStyles);
  const txt = (k) => (lazy ? { defaultValue: value[k] ?? '', onCommit: (v) => onChange({ [k]: v }) } : { value: value[k], onChangeText: (v) => onChange({ [k]: v }) });
  return (
    <>
      <Field label={t('clients.new.fullName')}>
        <Input placeholder={t('clients.new.fullNamePlaceholder')} {...txt('fullName')} />
      </Field>
      <View style={styles.row2}>
        <Field row label={t('clients.fieldPhone')}>
          <Input placeholder="600 000 000" keyboardType="phone-pad" {...txt('phone')} />
        </Field>
        <Field row label={t('clients.new.email')}>
          <Input placeholder={t('clients.new.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none" {...txt('email')} />
        </Field>
      </View>
    </>
  );
}

// ── Objetivo ──────────────────────────────────────────────────────────────────

/** Renombrar o borrar un objetivo propio (§8.6). */
function GoalSheet({ goal, onClose }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeFormStyles);
  const renameGoal = useStore((s) => s.renameGoal);
  const deleteGoal = useStore((s) => s.deleteGoal);
  const usedBy = useStore((s) => Object.values(s.clients).filter((c) => c.profile?.goal === goal.id).length);
  const [name, setName] = useState(goal.name);
  function remove() {
    const go = () => { deleteGoal(goal.id); onClose(); };
    if (!usedBy) { go(); return; }
    showDialog(t('clients.goalSheet.deleteTitle'), t('clients.goalSheet.deleteUsed', { name: goal.name, count: usedBy }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: go },
    ]);
  }
  return (
    <DragSheet visible onClose={onClose} title={t('clients.goalSheet.title')}
      action={name.trim() && name.trim() !== goal.name ? { label: t('common.save'), onPress: () => { renameGoal(goal.id, name); onClose(); } } : undefined}>
      <View style={{ gap: spacing.lg, paddingBottom: spacing.sm }}>
        <Field label={t('clients.goalSheet.name')}>
          <Input value={name} onChangeText={setName} autoFocus returnKeyType="done" />
        </Field>
        <TouchableOpacity onPress={remove} activeOpacity={0.6} style={{ alignSelf: 'flex-start' }}>
          <Text style={styles.danger}>{t('clients.goalSheet.delete')}</Text>
        </TouchableOpacity>
      </View>
    </DragSheet>
  );
}

/** value: { goal, level, days, minutes, equipment, limitations } */
export function ProfileFields({ value, onChange }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeFormStyles);
  const goalRegistry = useStore((s) => s.goalRegistry) ?? NO_GOALS;
  const createGoal   = useStore((s) => s.createGoal);
  const goalLabel    = useGoalLabel();
  const [customEquip, setCustomEquip] = useState(false);
  const [editingGoal, setEditingGoal] = useState(null);
  const limitations = value.limitations ?? [];
  const equipPreset = value.equipment ? presetOf(value.equipment) : null;
  const equipValue  = customEquip || equipPreset === 'custom' ? 'custom' : equipPreset;
  const toggle = (k, v) => onChange({ [k]: value[k] === v ? null : v });
  return (
    <>
      <Field label={t('clients.new.goalLabel')}>
        <View style={styles.chips}>
          {IDENTITY_OPTIONS.map(({ id }) => <Chip key={id} label={goalLabel(id)} on={value.goal === id} onPress={() => toggle('goal', id)} />)}
          {goalRegistry.map((g) => (
            <Chip key={g.id} label={g.name} on={value.goal === g.id} onPress={() => toggle('goal', g.id)} onLongPress={() => setEditingGoal(g)} />
          ))}
          <AddChip label={t('clients.new.newGoal')} placeholder={t('clients.new.newGoalPlaceholder')}
            onAdd={(name) => {
              const found = goalRegistry.find((g) => g.name.toLowerCase() === name.toLowerCase());
              onChange({ goal: found ? found.id : createGoal(name) });
            }} />
        </View>
        {goalRegistry.length > 0 && <Text style={[styles.help, { marginTop: spacing.sm }]}>{t('clients.goalSheet.hint')}</Text>}
      </Field>
      <Field label={t('clients.new.levelLabel')}>
        <View style={styles.seg}>
          {LEVEL_IDS.map((id) => (
            <Chip seg key={id} label={t(`clients.new.levels.${id}`)} sub={t(`clients.new.levelsSub.${id}`)}
              on={value.level === id} onPress={() => toggle('level', id)} />
          ))}
        </View>
      </Field>
      <Field label={t('clients.new.daysLabel')}>
        <View style={styles.seg}>
          {DAYS.map((d) => <Chip seg key={d} label={String(d)} on={value.days === d} onPress={() => toggle('days', d)} />)}
        </View>
      </Field>
      <Field label={t('clients.new.minutesLabel')}>
        <View style={styles.seg}>
          {TIMES.map((m) => <Chip seg key={m} label={String(m)} on={value.minutes === m} onPress={() => toggle('minutes', m)} />)}
        </View>
      </Field>
      <Field label={t('clients.new.equipLabel')}>
        <View style={styles.seg}>
          {[...EQUIP_PRESET_IDS, 'custom'].map((id) => (
            <Chip seg key={id} label={t(`onboarding.adjustSheet.material.${id}`)} on={equipValue === id}
              onPress={() => {
                if (id === 'custom') { setCustomEquip(true); if (!value.equipment) onChange({ equipment: [] }); return; }
                setCustomEquip(false);
                onChange({ equipment: equipValue === id ? null : EQUIP_PRESETS[id] });
              }} />
          ))}
        </View>
        {equipValue === 'custom' && (
          <View style={[styles.chips, { marginTop: spacing.sm }]}>
            {EQUIP_IDS.map((id) => {
              const on = (value.equipment ?? []).includes(id);
              return <Chip key={id} label={t(`onboarding.equipment.${id}.label`)} on={on}
                onPress={() => onChange({ equipment: on ? value.equipment.filter((x) => x !== id) : [...(value.equipment ?? []), id] })} />;
            })}
          </View>
        )}
      </Field>
      <Field label={t('clients.new.limitsLabel')}>
        <View style={styles.chips}>
          {LIMIT_IDS.map((id) => (
            <Chip key={id} label={t(`clients.new.limits.${id}`)} on={limitations.includes(id)}
              onPress={() => onChange({ limitations: toggleExclusive(limitations, id, 'none') })} />
          ))}
        </View>
      </Field>
      {editingGoal && <GoalSheet goal={editingGoal} onClose={() => setEditingGoal(null)} />}
    </>
  );
}

// ── Cuestionario ──────────────────────────────────────────────────────────────

/** value: { every, weekday }. `weekdayLabel(d)` = inicial del día en el idioma. */
export function CheckInFields({ value, onChange, weekdayLabel }) {
  const th     = useTheme();
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeFormStyles);
  return (
    <>
      <Text style={styles.help}>{t('clients.new.checkin.help')}</Text>
      <View style={[styles.qs, value.every === 0 && { opacity: 0.35 }]}>
        {CHECKIN_ITEMS.map((k) => (
          <View key={k} style={styles.qsItem}>
            <Svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke={th.colors.text} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
              <Path d={CHECKIN_ICON[k]} />
            </Svg>
            <Text style={styles.qsText} numberOfLines={1}>{t(`clients.new.checkin.items.${k}`)}</Text>
          </View>
        ))}
      </View>
      <Field label={t('clients.new.checkin.sendLabel')}>
        <View style={styles.seg}>
          {EVERY.map((e) => <Chip seg key={e} label={t(`clients.new.checkin.opt${e}`)} on={value.every === e} onPress={() => onChange({ every: e })} />)}
        </View>
      </Field>
      {value.every !== 0 && (
        <Field label={t('clients.new.checkin.dayLabel')}>
          <View style={styles.seg}>
            {WEEKDAYS.map((d) => <Chip seg key={d} label={weekdayLabel(d)} on={value.weekday === d} onPress={() => onChange({ weekday: d })} />)}
          </View>
        </Field>
      )}
    </>
  );
}

// ── Notas y etiquetas ─────────────────────────────────────────────────────────

/** value: { notes, tags } */
export function NotesTagsFields({ value, onChange, lazy }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeFormStyles);
  const tagRegistry = useStore((s) => s.tagRegistry);
  const createTag   = useStore((s) => s.createTag);
  const tags = value.tags ?? [];
  const notes = lazy
    ? { defaultValue: value.notes ?? '', onCommit: (v) => onChange({ notes: v }) }
    : { value: value.notes, onChangeText: (v) => onChange({ notes: v }) };
  return (
    <>
      <Field label={t('clients.fieldNotes')}>
        <Input placeholder={t('clients.notesPlaceholder')} multiline style={styles.fArea} {...notes} />
      </Field>
      <Field label={t('clients.filterTags')}>
        <View style={styles.chips}>
          {tagRegistry.map(({ id, name }) => {
            const on = tags.includes(id);
            return <Chip key={id} label={name} on={on} onPress={() => onChange({ tags: on ? tags.filter((x) => x !== id) : [...tags, id] })} />;
          })}
          <AddChip label={t('clients.new.newTag')} placeholder={t('clients.info.newTagPlaceholder')}
            onAdd={(name) => {
              const found = tagRegistry.find((tg) => tg.name.toLowerCase() === name.toLowerCase());
              const id = found ? found.id : createTag(name);
              if (!tags.includes(id)) onChange({ tags: [...tags, id] });
            }} />
        </View>
      </Field>
    </>
  );
}
