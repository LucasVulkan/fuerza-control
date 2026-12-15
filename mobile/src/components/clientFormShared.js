/**
 * Lo que comparten el alta y la ficha sin ser componentes (clientForm.jsx).
 */
import { StyleSheet } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useStore } from '../../store/useStore';
import { IDENTITY_OPTIONS } from './onboarding/proposalData';
import { spacing, textStyles } from '../theme';

const NO_GOALS = [];

/** Lo que falta de Objetivo: objetivo, nivel y días; lo demás es opcional (C11-06 §8.2). */
export const profileMissing = (p) => [p?.goal, p?.level, p?.days].filter((x) => x == null).length;

/** Nombre de un objetivo, de Budi o propio. */
export function useGoalLabel() {
  const { t } = useTranslation();
  const goalRegistry = useStore((s) => s.goalRegistry) ?? NO_GOALS;
  return (id) => (IDENTITY_OPTIONS.some((o) => o.id === id) ? t(`clients.new.goals.${id}`) : goalRegistry.find((g) => g.id === id)?.name ?? null);
}

export const makeFormStyles = (th) => StyleSheet.create({
  lab:  { ...textStyles.labelStrong, color: th.colors.mutedLight, marginBottom: spacing.sm },
  f: {
    ...textStyles.bodyStrong, height: 42, paddingHorizontal: spacing.md, borderRadius: th.radius.sm,
    backgroundColor: th.colors.bg, color: th.colors.text,
  },
  fArea: { height: 76, paddingTop: spacing.md, textAlignVertical: 'top' },
  fBtn: {
    height: 42, paddingHorizontal: spacing.md, borderRadius: th.radius.sm, backgroundColor: th.colors.bg,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
  },
  fText: { ...textStyles.bodyStrong, color: th.colors.text },
  row2:  { flexDirection: 'row', gap: spacing.sm },
  half:  { width: '48.5%' },
  help:  { ...textStyles.label, color: th.colors.mutedLight, lineHeight: 18 },
  danger: { ...textStyles.button, color: th.colors.red },

  chips:   { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip:    { paddingVertical: spacing.sm2, paddingHorizontal: spacing.md, borderRadius: th.radius.sm, backgroundColor: th.colors.surface3 },
  chipAdd: { backgroundColor: 'transparent', borderWidth: 1.5, borderColor: th.colors.surface3 },
  chipIn: {
    ...textStyles.labelStrong, minWidth: 120, paddingVertical: spacing.sm2, paddingHorizontal: spacing.md,
    borderRadius: th.radius.sm, backgroundColor: th.colors.bg, borderWidth: 1.5, borderColor: th.colors.accent, color: th.colors.text,
  },
  seg:     { flexDirection: 'row', gap: spacing.xs, backgroundColor: th.colors.bg, borderRadius: th.radius.sm, padding: spacing.xs },
  segChip: { flex: 1, paddingVertical: spacing.sm2, paddingHorizontal: spacing.xs2, borderRadius: th.radius.xs, alignItems: 'center' },
  chipOn:  { backgroundColor: th.colors.accent },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs2 },
  chipText:   { ...textStyles.labelStrong, color: th.colors.text },
  chipTextOn: { color: th.colors.onAccent },
  chipSub:    { ...textStyles.micro, color: th.colors.mutedLight, marginTop: spacing.xs },

  qs:     { flexDirection: 'row', backgroundColor: th.colors.bg, borderRadius: th.radius.sm, paddingVertical: spacing.sm2, paddingHorizontal: spacing.xs2 },
  qsItem: { flex: 1, alignItems: 'center', gap: spacing.xs2 },
  qsText: { ...textStyles.micro, color: th.colors.mutedLight },
});
