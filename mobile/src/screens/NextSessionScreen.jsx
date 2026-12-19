/**
 * NextSessionScreen — trainer's one-off prescription for a client's NEXT
 * session. Not the program editor: targets here are single-use and consumed
 * when the client trains that session. Reached from the client card's "···".
 *
 * Per session (selector at top), each exercise is a foldable card
 * (`PrepareExerciseCard`, P24-08): rows, what the client did last time and the
 * one-off changes, written as a patch (`setOverrideTarget`, P24-06). "Enviar"
 * uploads the overrides to the client's slot.
 *
 * Sin nodo en Figma: cabecera, segmentado de sesiones y resumen del editor de
 * sesión (`SessionEditorScreen`); el contenido de cada ejercicio es el del
 * editor (`RowsEditor`, `NextSessionBlock`).
 */

import { useState, useMemo, useRef, useEffect } from 'react';
import { View, TouchableOpacity, ScrollView, StyleSheet, Keyboard } from 'react-native';
import { Text } from '../components/ui/Text';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useStore } from '../../store/useStore';
import { clientStageIndex, stageDaysAt } from '../utils/stageProgress';
import { sessionPlan } from '../utils/sessionPlan';
import { headOf } from '../utils/sessionOverride';
import { hasSendable } from '../utils/prepare';
import ScreenHeader from '../components/ui/ScreenHeader';
import SegmentedControl from '../components/ui/SegmentedControl';
import PrepareExerciseCard from '../components/PrepareExerciseCard';
import { spacing, textStyles, lh } from '../theme';
import { useThemedStyles } from '../useTheme';

import { showDialog } from '../components/ui/dialog';

const EMPTY_LOG = [];

export default function NextSessionScreen({ navigation, route }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const clientId = route.params?.clientId;

  const clients          = useStore((s) => s.clients);
  const programs         = useStore((s) => s.programs);
  const clientLogs       = useStore((s) => s.clientLogs);
  const exerciseLibrary  = useStore((s) => s.exerciseLibrary);
  const customExercises  = useStore((s) => s.customExercises);
  const getEffectiveTemplate = useStore((s) => s.getEffectiveTemplate);
  const setOverrideTarget    = useStore((s) => s.setOverrideTarget);
  const clearOverride        = useStore((s) => s.clearOverride);
  const sendOverrides        = useStore((s) => s.sendOverrides);
  const showToast            = useStore((s) => s.showToast);

  const client        = clients?.[clientId];
  const activeProgram = client ? programs[client.activeProgramId] : null;
  const allExercises  = { ...exerciseLibrary, ...customExercises };

  // Las sesiones que se pueden prescribir son las de la etapa en la que está el
  // cliente DE VERDAD (su progreso espejado), no la que tenga marcada la copia
  // local del entrenador — que no se mueve sola y dejaba preparar sesiones de
  // una etapa que el cliente ya había dejado atrás.
  const templateIds = useMemo(() => {
    if (!activeProgram) return [];
    // La etapa del CLIENTE, no la que el entrenador tenga activada.
    const days = stageDaysAt(activeProgram, clientStageIndex(client, activeProgram));
    return days.map((d) => d.sessionTemplateId);
  }, [activeProgram, client]);

  // La que le toca, por la misma regla que la Home del cliente y la tarjeta de
  // Clientes: `sessionPlan()` sobre SU historial — la que más tiempo lleva sin
  // hacer (C04-qa-sep-conexion.md §6, P08-weeks-model.md §3.5). Antes abría siempre la A.
  const nextId = useMemo(() => {
    if (!activeProgram) return null;
    const days = templateIds.map((tid) => ({ templateId: tid, label: getEffectiveTemplate(tid)?.label }));
    return sessionPlan({ days, log: clientLogs?.[clientId] ?? [], t, order: activeProgram.sessionOrder }).heroTemplateId;
  }, [activeProgram, templateIds, getEffectiveTemplate, clientLogs, clientId, t]);

  // Selected session — clamped during render so it stays valid without an effect.
  const [selRaw, setSelRaw] = useState(route.params?.templateId ?? null);   // el editor abre Preparar en su sesión
  const selectedId = (selRaw && templateIds.includes(selRaw)) ? selRaw : (nextId ?? templateIds[0] ?? null);

  const template = selectedId ? getEffectiveTemplate(selectedId) : null;
  const override = headOf(client?.nextOverrides?.[selectedId]);   // la cabeza de la cola (P24-06)

  // Qué tarjeta está abierta: la primera de cada sesión hasta que se toca otra.
  const [openSt, setOpenSt] = useState({ tid: null, id: null });
  const openId = openSt.tid === selectedId ? openSt.id : template?.exercises?.[0]?.exerciseId ?? null;
  const [now] = useState(() => Date.now());   // «hoy» de las cuentas del 1RM

  // Sustituir: el selector deja su elección en `ui._blockPickerResult` (como el de los bloques).
  const pickFor = useRef(null);
  const pickerResult = useStore((s) => s.ui._blockPickerResult);
  const setPickerResult = useStore((s) => s.setBlockPickerResult);
  useEffect(() => {
    if (!pickerResult || !pickFor.current) return;
    setOverrideTarget(clientId, pickFor.current.tid, pickFor.current.id, { replaceWith: pickerResult });
    pickFor.current = null;
    setPickerResult(null);
  }, [pickerResult, clientId, setOverrideTarget, setPickerResult]);

  if (!client) return null;

  function substitute(exerciseId) {
    pickFor.current = { tid: selectedId, id: exerciseId };
    navigation.navigate('ExerciseSelector', { blockPicker: true, currentExerciseId: exerciseId, templateId: selectedId, eyebrow: client.name });
  }

  // Solo lo que le llegaría: un parche descartado por cambiar las filas no cuenta (P24-08).
  const hasTargets = hasSendable(override, template, allExercises);
  // Borrar sí sale con un parche descartado: es como se quita.
  const hasAny = Object.values(override?.exercises ?? {}).length > 0;

  async function handleSend() {
    Keyboard.dismiss();
    if (!client.slotId) {
      showDialog(t('nextSession.notConnectedTitle'), t('nextSession.notConnectedBody'));
      return;
    }
    try {
      await sendOverrides(clientId);
      showToast(t('nextSession.sent', { name: client.name }), 2200, 'success');
      navigation.goBack();
    } catch (err) {
      showToast(err.message ?? t('nextSession.sendFailed'), 3000, 'error');
    }
  }

  function handleClear() {
    clearOverride(clientId, selectedId);
  }

  return (
    <SafeAreaView edges={['top']} style={styles.container}>
      <ScreenHeader
        onBack={() => navigation.goBack()}
        eyebrow={t('nextSession.title')}
        title={client.name}
        right={hasAny ? (ink) => (
          <TouchableOpacity onPress={handleClear} hitSlop={12} accessibilityRole="button">
            <Text style={[styles.clearText, { color: ink }]}>{t('nextSession.clear')}</Text>
          </TouchableOpacity>
        ) : undefined}
      />

      {!activeProgram ? (
        <View style={styles.empty}><Text style={styles.emptyText}>{t('nextSession.noProgram')}</Text></View>
      ) : (
        <>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={[styles.scrollContent, { paddingBottom: spacing.xxl }]}
            keyboardShouldPersistTaps="handled"
          >
            {/* Sesiones de la etapa — el mismo segmentado que el editor de sesión */}
            {templateIds.length > 1 && (
              <SegmentedControl
                options={templateIds.map((id) => ({ id, label: getEffectiveTemplate(id)?.label ?? '·' }))}
                value={selectedId}
                onChange={setSelRaw}
              />
            )}

            {/* Resumen — anatomía del resumen del editor de sesión */}
            {template && (
              <View style={styles.summaryCard}>
                <Text style={styles.summaryMain} numberOfLines={2}>
                  <Text style={styles.summaryLabel}>{template.label ?? ''}</Text>
                  {` · ${template.name ?? ''}`}
                </Text>
                <Text style={styles.summaryHint}>{t('nextSession.hint')}</Text>
              </View>
            )}

            {(template?.exercises ?? []).map((exConfig) => {
              const id = exConfig.exerciseId;
              const entry = override?.exercises?.[id];
              return (
                <PrepareExerciseCard
                  key={id}
                  exConfig={exConfig}
                  def={allExercises[id]}
                  replaceDef={entry?.replaceWith ? allExercises[entry.replaceWith] : null}
                  clientName={client.name}
                  log={clientLogs?.[clientId] ?? EMPTY_LOG}
                  program={activeProgram}
                  templateId={selectedId}
                  getTemplate={getEffectiveTemplate}
                  entry={entry}
                  now={now}
                  open={openId === id}
                  onToggle={() => setOpenSt({ tid: selectedId, id: openId === id ? null : id })}
                  onWrite={(patch) => setOverrideTarget(clientId, selectedId, id, patch)}
                  onSubstitute={() => substitute(id)}
                />
              );
            })}
          </ScrollView>

          {/* Enviar — geometría del botón de guardar del Workout, en el azul del
              CTA "enviar a clientes" de Clientes: es una acción del entrenador */}
          <View style={[styles.footer, { paddingBottom: insets.bottom + spacing.md }]}>
            <TouchableOpacity
              style={[styles.sendBtn, !hasTargets && styles.sendBtnDisabled]}
              onPress={handleSend}
              disabled={!hasTargets}
              activeOpacity={0.85}
            >
              <Text style={[styles.sendText, !hasTargets && styles.sendTextDisabled]}>
                {t('nextSession.send', { name: client.name }).toUpperCase()}
              </Text>
            </TouchableOpacity>
            <Text style={styles.footerNote}>{t('nextSession.onlyNext')}</Text>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const makeStyles = (th) => StyleSheet.create({
  container: { flex: 1, backgroundColor: th.colors.bg },
  clearText: { ...textStyles.labelStrong },

  // ── Contenido ── (el de `SessionEditorScreen`)
  scrollContent: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.md,
    gap:               spacing.md,
  },

  // ── Resumen ── (`SessionEditorScreen` summaryCard: tint/accent-10, sin borde)
  summaryCard: {
    backgroundColor:   th.tint.accent10,
    borderRadius:      th.radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.md,
    gap:               spacing.sm,
  },
  summaryMain:  { ...textStyles.heading, color: th.colors.text },
  summaryLabel: { color: th.colors.accent },
  summaryHint:  { ...textStyles.body, lineHeight: lh(textStyles.body.fontSize), color: th.colors.mutedLight },

  // ── Enviar ──
  footer: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.md,
    backgroundColor:   th.colors.bg,
  },
  sendBtn: {
    borderRadius:    th.radius.md,
    paddingVertical: spacing.md + 4,
    alignItems:      'center',
    backgroundColor: th.colors.blue,
  },
  sendBtnDisabled:  { backgroundColor: th.colors.surface2 },
  sendText:         { ...textStyles.button, color: th.colors.onAccent },
  sendTextDisabled: { color: th.colors.muted },
  footerNote: { ...textStyles.label, color: th.colors.mutedLight, textAlign: 'center', marginTop: spacing.sm },

  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  emptyText: { ...textStyles.body, color: th.colors.mutedLight, textAlign: 'center' },
});
