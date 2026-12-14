/**
 * ClientsScreen — PRO feature. Port of web ClientsView.jsx.
 *
 * Views (managed with useState, no nested navigator):
 *   'list'    → client list + search + status filter
 *   'detail'  → single client (4 tabs: programs, history, progress, info)
 */

import { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { View, ScrollView, FlatList, TouchableOpacity, Pressable, StyleSheet, KeyboardAvoidingView, Platform, RefreshControl, Share, BackHandler } from 'react-native';
import { Text, TextInput, MAX_FONT_SCALE } from '../components/ui/Text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';

import * as Clipboard from 'expo-clipboard';
import Svg, { Path, Circle, Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import Reanimated, {
  LinearTransition, FadeOutUp, useAnimatedRef, useSharedValue, withTiming, withSequence, withDelay, Easing, useAnimatedProps, useAnimatedStyle, interpolateColor,
} from 'react-native-reanimated';
import { useStore } from '../../store/useStore';
import { useWeightUnit } from '../hooks/useWeightUnit';
import AppHeader from '../components/AppHeader';
import { useScreenTour } from '../components/tour/useScreenTour';
import ClientStatesExample from '../components/tour/ClientStatesExample';
import OfflineBanner from '../components/OfflineBanner';
import { sendFailure, isNetworkError } from '../utils/networkError';
import ClientAvatar from '../components/ClientAvatar';
import ClientRow, { CtaIcon } from '../components/ClientRow';
import { makeRowStyles } from '../components/clientRowStyles';
import TrainerRelogin from '../components/TrainerRelogin';
import TrainerSyncModal from '../components/TrainerSyncModal';
import DragSheet from '../components/DragSheet';
import SheetRow from '../components/ui/SheetRow';
import { Section, MenuRow, ChoiceRow, RowIcon } from '../components/ui/MenuList';
import EmptyState from '../components/ui/EmptyState';
import { useSlidePages } from '../components/ui/useSlidePages';
import ArchivedProgramsSheet from '../components/ArchivedProgramsSheet';
import AnimatedHeight from '../components/ui/AnimatedHeight';
import { ROW_ICON } from '../components/ui/rowIcons';
import { ToggleRow, Switch } from '../components/ui/EditorRows';
import SegmentedControl from '../components/ui/SegmentedControl';
import ClientSessions, { ClientFreeSessions } from '../components/ClientSessions';
import { clientLink, linkOf, isReadOnly } from '../utils/clientLink';
import { computeOverallImprovement } from '../utils/improvement';
import { lastSeenLabel } from '../utils/lastSeen';
import { orderClients, DEFAULT_CLIENTS_ORDER } from '../utils/orderClients';
import Sortable from 'react-native-sortables';
import { SORTABLE_PROPS } from '../components/ui/sortable';
import StepField from '../components/ui/StepField';
import NameField from '../components/ui/NameField';
import NumberChips from '../components/ui/NumberChips';
import TabBar from '../components/ui/TabBar';
import NavScrim from '../components/ui/NavScrim';
import RoundCheck from '../components/ui/RoundCheck';
import ProgressPanel from '../components/stats/ProgressPanel';
import LoadCalendar from '../components/stats/LoadCalendar';
import SessionCard from '../components/SessionCard';
import { spacing, textStyles, borders, withOpacity, sheetRowBase, getCardRadii, lh } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';
import { summarizeSets } from '../utils/progression';
import { volumeDeltas } from '../utils/sessionRecap';
import { computeAdherence, adherencePct, STATUS } from '../utils/adherence';
import {
  athleteProgress, stageStatus, weeklySessions, stageDaysAt, allProgramDays,
} from '../utils/stageProgress';
import { sessionPlan } from '../utils/sessionPlan';
import { loadSummary } from '../utils/trainingLoad';
import { sessionStats } from '../utils/sessionStats';
import { pickImportFile } from '../utils/pickImportFile';
import { programsOf, templatesOf, copySources } from '../utils/programOwnership';
import { filterBySearch } from '../utils/searchText';
import { FREE, activeClientIds, canChooseMore } from '../utils/freePlan';
import { metricCatalog, metricName, displayUnit, toDisplayValue, parseMetricValue, METRIC_UNITS } from '../utils/metrics';
import { parseBodyWeight } from '../utils/bodyWeight';
import FreeClientsSheet from '../components/FreeClientsSheet';
import ProBadge from '../components/ui/ProBadge';
import { useFreeGates, usePlanClients } from '../useFreeGates';
import { LockIcon, CheckIcon, ChevronDown, CloseIcon, DragIcon, PasteWorkoutIcon, CloudIcon, SortIcon } from '../components/ui/EditorIcons';
import { useSteadyFold } from '../components/ui/useSteadyFold';
import { ProgramActions } from '../components/ui/ProgramCard';
import HomeProgramCard from '../components/HomeProgramCard';
import { Rise } from '../components/ui/Rise';
import { useEnterClock, EnterClock, ENTER_FAST } from '../hooks/useEnterClock';
import ProgramCardDetail from '../components/ProgramCardDetail';
import InfoSection from '../components/ui/InfoSection';
import { programTemplateOf } from '../utils/freeSessions';
import { entriesForProgram } from '../utils/clientLogs';

import { showDialog } from '../components/ui/dialog';
import { confirmDiscardActive } from '../components/ui/confirmDiscard';
import { inviteUrl } from '../config/web';
// Sesiones por semana — el mismo rango que el alta manual del onboarding.
const SESSION_CHOICES = [1, 2, 3, 4, 5, 6, 7];

// ── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Entrenos que se esperan por semana: las sesiones de la etapa en la que está EL
 * CLIENTE (P08-weeks-model.md §0.4). No la de la copia del entrenador, que es la que
 * él activó y no se mueve — el fallo de stage-locks §9 que seguía vivo aquí.
 */
function weeklyTarget(program, client) {
  if (!program) return 0;
  return weeklySessions(program.stages?.[athleteProgress(program, client).currentStageIndex]);
}

// ── Shared small components ────────────────────────────────────────────────────

// ── Inline SVG icon helper ─────────────────────────────────────────────────────

function HeaderIcon({ d, size = 14, active = false }) {
  const th = useTheme();
  const stroke = active ? th.colors.accent : th.colors.muted;
  return (
    <Svg viewBox="0 0 24 24" width={size} height={size} fill="none"
      stroke={stroke} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={d} />
    </Svg>
  );
}

// ── Filter chip ────────────────────────────────────────────────────────────────

function FilterChip({ label, active, onPress, count }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <Text style={[styles.chipText, active && styles.chipTextActive, { flex: 1, textAlign: 'center' }]}>
        {label}
      </Text>
      {count != null && (
        <View style={[styles.chipCountBadge, active && styles.chipCountBadgeActive]}>
          <Text style={[styles.chipCountText, active && styles.chipCountTextActive]}>{count}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ── Status dot ─────────────────────────────────────────────────────────────────

/**
 * Fila de la lista agrupada de Info (`getCardRadii`): el patrón denso que ya
 * usan Progreso y el menú principal. Sustituye a los campos con borde propio —
 * la etiqueta ocupa un ancho fijo a la izquierda y el valor escribe al lado,
 * sin caja dentro de la caja.
 */
function InfoRow({ isFirst, isLast, children }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return <View style={[styles.infoRow, getCardRadii(th, isFirst, isLast)]}>{children}</View>;
}

// ── Exercise mini-card (progress tab) ─────────────────────────────────────────

function ExerciseMiniCard({ exerciseId, logs }) {
  const styles = useThemedStyles(makeStyles);
  const { i18n } = useTranslation();
  const { fmt: fmtW, toDisplay: wDisplay } = useWeightUnit();

  const exerciseLibrary = useStore((s) => s.exerciseLibrary);
  const customExercises = useStore((s) => s.customExercises);
  const allExercises = { ...exerciseLibrary, ...customExercises };
  const def = allExercises[exerciseId];

  const name = def
    ? (i18n.language === 'en' ? (def.nameEn ?? def.name) : def.name)
    : exerciseId;

  // Compute best set summary for each log
  const entries = useMemo(() => {
    return [...logs].reverse().map(({ timestamp, exercise }) => {
      const done = exercise?.sets?.filter((s) => s.done || s.weight || s.reps || s.time) ?? [];
      const summary = summarizeSets(def, done, fmtW);
      const date = new Date(timestamp).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
      return { date, summary };
    });
  }, [logs, def, fmtW]);

  const [open, setOpen] = useState(false);

  return (
    <View style={styles.exMiniCard}>
      <TouchableOpacity style={styles.exMiniHeader} onPress={() => setOpen((v) => !v)} activeOpacity={0.75}>
        <View style={{ flex: 1 }}>
          <Text style={styles.exMiniName}>{name}</Text>
          {entries[0]?.summary ? <Text style={styles.exMiniLast}>{entries[0].summary}</Text> : null}
        </View>
        <Text style={styles.exMiniArrow}>{open ? '▴' : '▾'}</Text>
      </TouchableOpacity>
      {open && (
        <View style={styles.exMiniBody}>
          {entries.map((e, i) => (
            <View key={i} style={styles.exMiniRow}>
              <Text style={styles.exMiniDate}>{e.date}</Text>
              <Text style={styles.exMiniVal}>{e.summary ?? '—'}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

// Flecha de "enviar" de los CTA de la tarjeta de cliente. Va con el trazo del
// texto que acompaña (card-type es ExtraBold): la "↑" tipográfica se veía
// canija al lado de la etiqueta.
function UploadIcon({ size = 12, color }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20V5M5 12l7-7 7 7" stroke={color} strokeWidth={3.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// ── Tarjeta de programa asignado (tab de Programa) ──────────────────────────────
// Pinta el bloque entero del tab: los avisos que te paran, la tarjeta de dos
// colores (nombre + semana · barra de etapa · adherencia/ritmo/carga), la fila de
// acciones con el "⋯" que guarda todo lo demás, y la sección de próxima sesión.

function AssignedProgramCard({
  program, getEffectiveTemplate, allExercises, adherence, adherence4w, loadPct,
  dirty, client, link, log, archivedCount,
  onView, onEdit, onUpload, onPrescribe, onShare, onExport, onImportHistory, onSaveTemplate, onAssign,
  onDeassign, onDelete, onUnlock, onPlanStages, onShowArchived, fold,
  locked = false, templateLocked = false, readOnly = false,
  programRef, nextRef,   // los del recorrido de la ficha (U17-04)
}) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const offline = useStore((s) => s.ui.online === false);
  const [menuOpen, setMenuOpen] = useState(false);

  // ── Dónde va el cliente ──
  // Espejado de su última subida, nunca recalculado aquí: la copia del programa
  // en este móvil es la del entrenador y no se mueve (P08-weeks-model.md §3.7).
  // `stageStatus` es la misma cuenta que ve el cliente en su Home.
  const stages       = program.stages ?? [];
  const progress     = athleteProgress(program, client);
  const status       = stageStatus(program, progress);
  const stageIdx     = status.stageIdx;
  const currentStage = status.stage;
  const currentDays  = stageDaysAt(program, stageIdx);

  // ── La sesión que le toca ── la misma regla que la Home del cliente y
  // "Preparar sesión": `sessionPlan()` sobre SU historial (qa-sep-conexion §6).
  const nextId      = sessionPlan({
    days: currentDays.map((d) => ({ templateId: d.sessionTemplateId, label: d.label })),
    log,
    t,
    order: program.sessionOrder,
  }).heroTemplateId;
  const nextDayIdx  = currentDays.findIndex((d) => d.sessionTemplateId === nextId);
  const nextDay     = currentDays[nextDayIdx >= 0 ? nextDayIdx : 0];
  const nextTpl     = nextDay ? getEffectiveTemplate(nextDay.sessionTemplateId) : null;
  const nextLabel   = nextTpl?.label ?? String.fromCharCode(65 + Math.max(0, nextDayIdx));
  const nextName    = nextTpl?.name ?? '';
  const nextStats   = nextTpl ? sessionStats(nextTpl, allExercises) : null;

  // ── Did they finish the stage, and can they move on? ──
  // `isStageLocked` is no use here: it answers for the device it runs on, and
  // the trainer has no slot. The question is about the client, so it's the raw
  // flag on the stage that follows theirs.
  const nextStage    = stages[stageIdx + 1] ?? null;
  const stageEnded   = status.ended;
  const stageDone    = stageEnded && !!nextStage;
  const nextLocked   = stageDone && !!nextStage.locked;
  // Terminó la ÚLTIMA etapa: repetirá el bloque para siempre y en silencio, que
  // es lo que hace falta para dejar de planificar todo por adelantado
  // (`C02-client-triage.md` §2). Mismo aviso que la etapa bloqueada — también está
  // parado esperándote, solo que aquí el trabajo pendiente es montar el bloque.
  const blockDone    = stageEnded && !nextStage;

  // ── Real pace ──
  const paceRaw     = adherence?.recentPerWeek ?? 0;
  const paceHasData = adherence != null && adherence.status !== STATUS.NO_DATA && paceRaw > 0;
  return (
    <>
      {/* ── Avisos ── van ENCIMA de la tarjeta: son lo que te para al abrir la
          ficha, y la tarjeta de programa se queda siempre con la misma forma
          (cabecera · barra · 3 datos) tenga o no aviso. */}
      {dirty && onUpload && (
        <View style={styles.lockBox}>
          <View style={styles.lockHeader}>
            <UploadIcon size={13} color={th.colors.orange} />
            <Text style={styles.lockTag}>{t(client.sendPending ? 'clients.changesQueuedTag' : offline ? 'clients.changesPendingOffline' : 'clients.changesPendingTag')}</Text>
          </View>
          <Text style={styles.lockText}>{t('clients.changesPendingText')}</Text>
          <TouchableOpacity style={[styles.lockBtn, locked && styles.lockBtnPro]} onPress={onUpload} activeOpacity={0.85}>
            <Text style={[styles.lockBtnText, locked && styles.lockBtnTextPro]}>{t('clients.menuUpload')}</Text>
            {locked && <ProBadge />}
          </TouchableOpacity>
        </View>
      )}

      {/* Etapa bloqueada: el cliente está parado esperándote. */}
      {nextLocked && !readOnly && (
        <View style={styles.lockBox}>
          <View style={styles.lockHeader}>
            <LockIcon size={13} color={th.colors.orange} />
            <Text style={styles.lockTag}>{t('clients.stageLockedTag')}</Text>
          </View>
          <Text style={styles.lockText}>
            {t('clients.stageLockedText', {
              current: currentStage?.name ?? '',
              next:    nextStage.name,
            })}
          </Text>
          <TouchableOpacity style={[styles.lockBtn, locked && styles.lockBtnPro]} onPress={() => onUnlock(stageIdx + 1)} activeOpacity={0.85}>
            <Text style={[styles.lockBtnText, locked && styles.lockBtnTextPro]}>{t('clients.stageUnlockBtn')}</Text>
            {locked && <ProBadge />}
          </TouchableOpacity>
        </View>
      )}

      {/* Bloque terminado y sin siguiente: avisar sin dar el siguiente paso
          deja el trabajo a medias, así que el botón va al planificador. */}
      {blockDone && !readOnly && (
        <View style={styles.lockBox}>
          <View style={styles.lockHeader}>
            <CheckIcon size={13} color={th.colors.orange} />
            <Text style={styles.lockTag}>{t('clients.blockDoneTag')}</Text>
          </View>
          <Text style={styles.lockText}>
            {t('clients.blockDoneText', { current: currentStage?.name ?? '' })}
          </Text>
          <TouchableOpacity style={[styles.lockBtn, locked && styles.lockBtnPro]} onPress={onPlanStages} activeOpacity={0.85}>
            <Text style={[styles.lockBtnText, locked && styles.lockBtnTextPro]}>{t('clients.blockDoneBtn')}</Text>
            {locked && <ProBadge />}
          </TouchableOpacity>
        </View>
      )}

      {/* ── Tarjeta de programa ── la misma que ve el cliente en su tab Programa
          (U14 §4): la de Inicio con lo desplegado debajo, quieta. Sin línea de
          autoría: aquí el entrenador ES el autor. Las acciones van debajo. */}
      <View ref={programRef} collapsable={false}>
      <HomeProgramCard program={program} progress={progress} eyebrow={t('programCard.eyebrowClient')}>
        <ProgramCardDetail
          program={program}
          status={status}
          adherence={adherence4w}
          pace={paceHasData ? paceRaw : null}
          loadPct={loadPct}
          // Terminó la etapa y no ha avanzado. Puede ser decisión suya o tuya
          // ("una semana más"), así que se informa sin alarmar — el naranja se
          // reserva para cuando NO puede avanzar.
          note={stageDone && !nextLocked
            ? t('clients.stageFinishedStaying', { current: currentStage?.name ?? '' })
            : null}
        />
      </HomeProgramCard>
      <ProgramActions onEdit={onEdit} onView={onView} onMore={() => setMenuOpen(true)} editLocked={locked} />
      </View>

      {/* ── Sin app: sus sesiones con EMPEZAR, como su Inicio. El entrenador
          hace de su app (C05-trainer-logging.md §3.1). Preparar no aplica: manda
          ajustes a un móvil que aquí no hay. ── */}
      {/* De otra cuenta (N-19): ni se empieza ni se prepara nada desde aquí. */}
      {readOnly ? null : link === 'none' ? (
        <View ref={nextRef} collapsable={false}>
          <ClientSessions client={client} program={program} days={currentDays} log={log} fold={fold} />
        </View>
      ) : (<>
      {/* ── Próxima sesión — sección propia ── */}
      <View ref={nextRef} collapsable={false}>
      <Text style={styles.apSectionLabel}>{t('clients.nextSectionLabel').toUpperCase()}</Text>
      <View style={styles.apNext}>
        <Text style={styles.apNextLetter}>{nextLabel}</Text>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.apNextName} numberOfLines={1}>{nextName || nextLabel}</Text>
          {nextStats && (
            <Text style={styles.apNextMeta}>
              {t('clients.sessionMeta', { count: nextStats.exercises, minutes: nextStats.minutes })}
            </Text>
          )}
        </View>
        <TouchableOpacity style={[styles.apBtn, !locked && styles.apBtnAccent]} onPress={onPrescribe} activeOpacity={0.85}>
          <TargetIcon size={16} color={locked ? th.colors.text : th.colors.accent} />
          <Text style={[styles.apBtnText, { color: locked ? th.colors.text : th.colors.accent }]}>{t('clients.prepare')}</Text>
          {locked && <ProBadge />}
        </TouchableOpacity>
      </View>
      </View>
      {/* Con app: explica por qué aquí no se apunta (lo que se lee cuando un
          cliente sin app se conecta y su EMPEZAR desaparece, §4.3). */}
      <Text style={styles.apNextHint}>{t('clients.nextSessionHintLinked')}</Text>
      </>)}

      {/* ── ⋯ todo lo demás ── */}
      <DragSheet visible={menuOpen} onClose={() => setMenuOpen(false)} title={t('clients.programMenuTitle')}>
        <Section style={styles.sheetSection}>
          {!readOnly && <SheetRow icon={ROW_ICON.new}    label={t('clients.assignProgram')} onPress={onAssign} labelColor={locked ? th.colors.mutedLight : undefined} badge={locked ? 'PRO' : undefined} />}
          {onUpload && <SheetRow icon={ROW_ICON.send} label={t('clients.menuUpload')} onPress={onUpload} labelColor={locked ? th.colors.mutedLight : undefined} badge={locked ? 'PRO' : undefined} />}
          <SheetRow icon={ROW_ICON.share}  label={t('clients.menuShare')}  onPress={onShare} />
          <SheetRow icon={ROW_ICON.export} label={t('clients.menuExport')} onPress={onExport} />
          {!readOnly && <SheetRow icon={ROW_ICON.import} label={t('clients.menuImportHistory')} onPress={onImportHistory} labelColor={locked ? th.colors.mutedLight : undefined} badge={locked ? 'PRO' : undefined} />}
          <SheetRow icon={ROW_ICON.preset} label={t('clients.menuSaveTemplate')} onPress={onSaveTemplate} labelColor={templateLocked ? th.colors.mutedLight : undefined} badge={templateLocked ? 'PRO' : undefined} />
          {archivedCount > 0 && (
            <SheetRow
              icon={ROW_ICON.history}
              label={t('clients.menuArchived')}
              value={String(archivedCount)}
              onPress={onShowArchived}
            />
          )}
          {onDeassign && <SheetRow icon={ROW_ICON.archived} label={t('clients.menuDeassign')} onPress={onDeassign} />}
          {!readOnly && <SheetRow icon={ROW_ICON.trash} label={t('clients.menuDelete')} onPress={onDelete} danger />}
        </Section>
      </DragSheet>
    </>
  );
}

// Fila de hoja — mismo patrón que los dos editores: surface2, radius/sm,
// padding space/md, texto card-type y la flecha a la derecha.
/**
 * ClientCodeBlock — el código de un cliente con código (C05-trainer-logging.md
 * §4.0.5-4.0.6, C28). Un cliente sin app no tiene: su Info ofrece «Pasar a la
 * app», que es lo que lo genera.
 *
 *   · Tarjeta (Programa, solo invitado): «Esperando a…», el código, Copiar y
 *     Compartir. Sin programa, Compartir espera: el servidor no deja canjear
 *     un código sin programa subido.
 *   · `flat` (Info › Conexión): invitado → código, Compartir, código nuevo y
 *     Cancelar invitación; con app → una línea y código nuevo.
 */
function ClientCodeBlock({ client, link, hasProgram, showToast, flat }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const reissueClientCode      = useStore((s) => s.reissueClientCode);
  const cancelClientInvitation = useStore((s) => s.cancelClientInvitation);
  const [copied, setCopied]       = useState(false);
  const [reissuing, setReissuing] = useState(false);

  /**
   * Código nuevo + asiento liberado. Es la única salida de tres situaciones que
   * hasta ahora no tenían ninguna: el cliente reinstaló siendo anónimo y su
   * identidad se perdió, perdió el código, o el código se filtró.
   * Ver `docs/specs/C01-client-connection.md` §4.4.
   */
  function handleReissue() {
    showDialog(
      t('clients.codeCard.reissueConfirmTitle'),
      t('clients.codeCard.reissueConfirmBody', { name: client.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('clients.codeCard.reissueConfirmCta'),
          style: 'destructive',
          onPress: async () => {
            setReissuing(true);
            try {
              await reissueClientCode(client.id);
              showToast(t('clients.codeCard.reissueDone'), 2200, 'success');
            } catch (err) {
              console.warn('[reissueClientCode]', err);
              showDialog(t('clients.codeCard.reissueError'), t('errors.retryHint'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('common.retry'), onPress: handleReissue }]);
            } finally {
              setReissuing(false);
            }
          },
        },
      ],
    );
  }

  function handleCancel() {
    showDialog(
      t('clients.codeCard.cancelConfirmTitle'),
      t('clients.codeCard.cancelConfirmBody', { name: client.name }),
      [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('clients.codeCard.cancelConfirmCta'),
          style: 'destructive',
          onPress: async () => {
            try {
              await cancelClientInvitation(client.id);
              showToast(t('clients.codeCard.cancelDone'), 2200, 'neutral');
            } catch (err) {
              console.warn('[cancelClientInvitation]', err);
              showDialog(t('common.error'), t('clients.codeCard.cancelError'));
            }
          },
        },
      ],
    );
  }

  const { gates, gate } = useFreeGates();
  const reissueLock = gates.client(client.id);

  async function handleCopy() {
    await Clipboard.setStringAsync(client.code);
    setCopied(true);
    showToast(t('clients.keyTab.copied'), 2200, 'neutral');
    setTimeout(() => setCopied(false), 1800);
  }

  // Invitación (M01-04): el enlace abre la app con el código puesto (página
  // /join de la web); el código va también escrito para quien instala desde
  // cero, porque el enlace no sobrevive a la instalación (M01 §9).
  function handleShare() {
    const message = t('clients.codeCard.shareText', { code: client.code, url: inviteUrl(client.code) });
    Share.share({ message }).catch(() => {});
  }

  const reissueRow = (
    <TouchableOpacity
      style={[styles.codeTertiary, reissueLock && { flexDirection: 'row', gap: spacing.sm }]}
      onPress={gate(reissueLock, handleReissue)}
      disabled={reissuing}
      activeOpacity={0.6}
    >
      <Text style={styles.codeTertiaryText}>
        {reissuing ? t('clients.keyTab.connecting') : t('clients.codeCard.reissue')}
      </Text>
      {!!reissueLock && <ProBadge />}
    </TouchableOpacity>
  );

  // Con app: el código ya se usó. Solo queda la salida de siempre.
  if (link === 'linked') {
    return (
      <View style={styles.codeFlat}>
        <Text style={styles.codeExplain}>{t('clients.codeCard.linkedLine')}</Text>
        {reissueRow}
      </View>
    );
  }

  if (!client.code) {
    return (
      <View style={flat ? styles.codeFlat : styles.codeCard}>
        <Text style={styles.codeExplain}>{t('clients.keyTab.connectedNoCode')}</Text>
      </View>
    );
  }

  const codeRow = (
    <View style={styles.codeRow}>
      <View style={styles.codeBox}>
        <Text style={styles.codeText}>{client.code}</Text>
      </View>
      <TouchableOpacity style={styles.codeCopyBtn} activeOpacity={0.75} onPress={handleCopy} accessibilityRole="button">
        <Svg viewBox="0 0 24 24" width={18} height={18} fill="none"
          stroke={copied ? th.colors.green : th.colors.accent}
          strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
          {copied
            ? <Path d="M20 6L9 17l-5-5" />
            : <Path d="M8 4v12a2 2 0 002 2h8a2 2 0 002-2V7.242a2 2 0 00-.602-1.43L16.083 2.57A2 2 0 0014.685 2H10a2 2 0 00-2 2zm0 0H6a2 2 0 00-2 2v12" />
          }
        </Svg>
      </TouchableOpacity>
    </View>
  );
  const shareBtn = (
    <TouchableOpacity
      style={[styles.codeShare, !hasProgram && styles.codeShareOff]}
      onPress={handleShare}
      disabled={!hasProgram}
      activeOpacity={0.85}
      accessibilityRole="button"
    >
      <Svg viewBox="0 0 24 24" width={16} height={16} fill="none"
        stroke={hasProgram ? th.colors.onAccent : th.colors.muted}
        strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M12 15V3M7 8l5-5 5 5M5 14v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5" />
      </Svg>
      <Text style={[styles.codeShareText, !hasProgram && styles.codeShareTextOff]}>{t('clients.codeCard.share')}</Text>
    </TouchableOpacity>
  );

  if (flat) {
    return (
      <View style={styles.codeFlat}>
        {codeRow}
        {shareBtn}
        {reissueRow}
        <TouchableOpacity style={styles.codeTertiary} onPress={handleCancel} activeOpacity={0.6}>
          <Text style={[styles.codeTertiaryText, { color: th.colors.redText }]}>{t('clients.codeCard.cancel')}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.codeCard}>
      {/* Se fue él (se desconectó): el mismo código le sirve para volver. */}
      <Text style={styles.codeTitle}>{t(client.leftAt ? 'clients.codeCard.leftTitle' : 'clients.codeCard.waiting', { name: client.name }).toUpperCase()}</Text>
      <Text style={styles.codeExplain}>
        {t(client.leftAt ? 'clients.codeCard.leftLine' : hasProgram ? 'clients.codeCard.waitLine' : 'clients.codeCard.needProgram')}
      </Text>
      {codeRow}
      {shareBtn}
    </View>
  );
}

/**
 * «Pasar a la app» (C28 §4.0.5): la hoja dice lo que va a pasar antes de que
 * pase. Generar el código es la decisión: desde ahí no se le apunta nada.
 */
function MoveToAppSheet({ client, loggedCount, onClose }) {
  const { t }  = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const moveClientToApp = useStore((s) => s.moveClientToApp);
  const showToast       = useStore((s) => s.showToast);
  const [busy, setBusy] = useState(false);

  const steps = [
    [t('clients.moveToApp.step1'), t('clients.moveToApp.step1Sub')],
    [loggedCount > 0 ? t('clients.moveToApp.step2', { count: loggedCount }) : t('clients.moveToApp.step2NoLog'),
      loggedCount > 0 ? t('clients.moveToApp.step2Sub') : null],
    [t('clients.moveToApp.step3'), t('clients.moveToApp.step3Sub')],
  ];

  async function handleGo() {
    setBusy(true);
    try {
      const moved = await moveClientToApp(client.id);
      onClose();
      if (moved) showToast(t('clients.moveToApp.done'), 2200, 'success');
    } catch (err) {
      console.warn('[moveClientToApp]', err);
      // Una ficha de otra cuenta no se invita (N-19): su mensaje, y sin «Reintentar», que no cambiaría nada.
      if (err?.code === 'OTHER_ACCOUNT') showDialog(t('common.error'), err.message);
      else showDialog(t('common.error'), t('clients.keyTab.connectError'), [{ text: t('common.cancel'), style: 'cancel' }, { text: t('common.retry'), onPress: handleGo }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DragSheet visible onClose={onClose} title={t('clients.moveToApp.title', { name: client.name })}
      action={{ label: t('common.cancel'), onPress: onClose }}>
      <View style={styles.formSheetBody}>
        <View style={styles.moveSteps}>
          {steps.map(([main, sub], i) => (
            <View key={i} style={styles.moveStep}>
              <Text style={styles.moveStepNum}>{i + 1}</Text>
              <Text style={styles.moveStepText}>
                {main}{sub ? <Text style={styles.moveStepSub}>{` ${sub}`}</Text> : null}
              </Text>
            </View>
          ))}
        </View>
        <TouchableOpacity style={[styles.sheetCta, busy && { opacity: 0.6 }]} onPress={handleGo} disabled={busy} activeOpacity={0.85}>
          <Text style={styles.sheetCtaText}>{busy ? t('clients.keyTab.connecting') : t('clients.moveToApp.btn')}</Text>
        </TouchableOpacity>
      </View>
    </DragSheet>
  );
}

// ── Asignar programa ───────────────────────────────────────────────────────────

/** «N sesiones · N etapas», el subtítulo de las listas de origen. */
function programMeta(p, t) {
  return `${t('common.session', { count: allProgramDays(p).length })} · ${t('history.stagesCount', { count: p.stages?.length || 1 })}`;
}

/**
 * La única puerta para darle un programa a un cliente (C07-asignar-programas.md §4).
 * Una `DragSheet` con dos páginas —no dos hojas seguidas: en Android un `Modal`
 * que se abre mientras otro se cierra no se presenta—: el origen (en blanco,
 * plantilla, de otro cliente, desde archivo) y, tras elegirlo, la elección y el
 * botón «Asignar». «‹» vuelve al origen.
 *
 * La etiqueta de las sesiones dice "Sesiones por semana": el número crea las
 * sesiones distintas de la etapa (A, B, C…), y esas SON los entrenos que se
 * esperan cada semana (P08-weeks-model.md §0.4).
 *
 * `sources`: `copySources(...)`. `onPickFile` devuelve `{ fileName, data }` o
 * null (y ya ha avisado del error). Cada `onAssign*` cierra la hoja.
 */
function AssignProgramSheet({
  activeName, templatePrograms, sources, onPickFile,
  onAssignBlank, onAssignCopy, onAssignFile, onClose,
}) {
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();

  // 'origin' | 'blank' | 'template' | 'client' | 'file'
  const [step,          setStep]          = useState('origin');
  const [name,          setName]          = useState('');
  const [numSessions,   setNumSessions]   = useState(3);
  // null = sin límite de semanas (la etapa dura hasta que se añada la siguiente)
  const [durationWeeks, setDurationWeeks] = useState(4);
  const [pickedId,      setPickedId]      = useState('');
  const [file,          setFile]          = useState(null); // { fileName, data }
  const [withHistory,   setWithHistory]   = useState(false);
  const [clientView,    setClientView]    = useState('active'); // 'active' | 'archived'

  // +1 = la página nueva entra por la derecha (avanzar), -1 por la izquierda.
  const { slide, pageEntering, pageExiting } = useSlidePages();

  function go(next) {
    slide(next === 'origin' ? -1 : 1);
    if (next !== 'origin') { setName(''); setPickedId(''); }
    setStep(next);
  }

  async function pickFile() {
    const picked = await onPickFile();
    if (!picked) return;
    setFile(picked);
    setWithHistory(false);
    go('file');
  }

  // Sin opción segura evidente, las listas nacen sin elegir (ver `ChoiceRow`).
  function pick(p) { setPickedId(p.id); setName(p.name); }

  // «De otro cliente»: cada grupo se parte en Activos / Archivados y los grupos
  // que se quedan vacíos en la vista no salen. Si una de las dos vistas no tiene
  // nada, no hay segmentado y se enseña la otra.
  const groupsOf = (active) => sources
    .map((g) => ({ ...g, items: g.items.filter((i) => Boolean(i.isActive) === active) }))
    .filter((g) => g.items.length > 0);
  const activeGroups   = groupsOf(true);
  const archivedGroups = groupsOf(false);
  const hasBothViews   = activeGroups.length > 0 && archivedGroups.length > 0;
  const shownView      = hasBothViews ? clientView : (activeGroups.length > 0 ? 'active' : 'archived');
  const clientGroups   = shownView === 'active' ? activeGroups : archivedGroups;

  function changeClientView(next) { setClientView(next); setPickedId(''); setName(''); }

  const canAssign = step === 'blank' ? name.trim().length > 0 : step === 'file' || Boolean(pickedId);

  function submit() {
    if (!canAssign) return;
    if (step === 'blank')     onAssignBlank(name, numSessions, durationWeeks);
    else if (step === 'file') onAssignFile(file.data, withHistory);
    else                      onAssignCopy(pickedId, name);
  }

  const originIcon   = (icon) => <RowIcon>{icon}</RowIcon>;
  const historyCount = file?.data.workoutLog?.length ?? 0;

  const nameField = (
    <View>
      <Text style={styles.sheetLabel}>{t('clients.newProgramModal.nameLabel')}</Text>
      <NameField
        style={styles.sheetInput}
        placeholder={t('clients.newProgramModal.namePlaceholder')}
        value={name}
        onChangeText={setName}
      />
    </View>
  );

  return (
    <DragSheet
      visible
      onClose={onClose}
      title={t('clients.assign.title')}
      onBack={step === 'origin' ? undefined : () => go('origin')}
      footer={step === 'origin' ? undefined : (
        <TouchableOpacity
          style={[styles.sheetCta, styles.assignCta, !canAssign && { opacity: 0.4 }]}
          disabled={!canAssign}
          onPress={submit}
          activeOpacity={0.85}
        >
          <Text style={styles.sheetCtaText}>
            {step === 'blank' ? t('clients.newProgramModal.createBtn') : t('clients.assign.assignBtn')}
          </Text>
        </TouchableOpacity>
      )}
    >
      {/* El aviso de reemplazo se lee ANTES de asignar, como en Plantillas. */}
      {!!activeName && (
        <Text style={styles.assignReplaces}>{t('clients.assign.replaces', { name: activeName })}</Text>
      )}
      <AnimatedHeight>
        <Reanimated.View key={step} style={styles.formSheetBody} entering={pageEntering} exiting={pageExiting}>

          {step === 'origin' && (
            <Section style={styles.assignSection}>
              <MenuRow icon={originIcon(ROW_ICON.new)} label={t('clients.assign.fromBlank')} onPress={() => go('blank')} />
              {templatePrograms.length > 0 && (
                <MenuRow icon={originIcon(ROW_ICON.preset)} label={t('clients.assign.fromTemplate')} onPress={() => go('template')} />
              )}
              {sources.length > 0 && (
                <MenuRow icon={originIcon(ROW_ICON.user)} label={t('clients.assign.fromClient')} onPress={() => go('client')} />
              )}
              <MenuRow icon={originIcon(ROW_ICON.import)} label={t('clients.assign.fromFile')} onPress={pickFile} />
            </Section>
          )}

          {step === 'blank' && (
            <>
              {nameField}

              <View>
                <Text style={styles.sheetLabel}>{t('onboarding.sessionsPerWeek')}</Text>
                {/* Los mismos chips y el mismo rango que el alta manual del
                    onboarding: el rango es corto, así que se ve entero y se
                    acierta de un toque. */}
                <NumberChips values={SESSION_CHOICES} value={numSessions} onChange={setNumSessions} />
              </View>

              <View>
                <Text style={styles.sheetLabel}>{t('editor.weeksQuestion')}</Text>
                {/* "Sin límite" (`durationWeeks: null`) es un booleano, así que
                    va en la fila de conmutador de la app (`ToggleRow`). Va
                    SIEMPRE arriba y el contador aparece debajo: si se
                    intercambiaran, el conmutador saltaría de sitio al activarlo. */}
                <View style={styles.weeksGroup}>
                  <ToggleRow
                    label={t('editor.weeksOpen')}
                    hint={t('editor.weeksNoLimit')}
                    value={durationWeeks == null}
                    onChange={(on) => setDurationWeeks(on ? null : 4)}
                  />
                  {durationWeeks != null && (
                    <StepField
                      horizontal
                      label={t('editor.stageWeeksUnit')}
                      value={durationWeeks}
                      onChange={setDurationWeeks}
                      min={1}
                      max={52}
                    />
                  )}
                </View>
              </View>
            </>
          )}

          {step === 'template' && (
            <>
              <Section style={styles.assignSection}>
                {templatePrograms.map((p) => (
                  <ChoiceRow
                    key={p.id}
                    label={p.name}
                    sub={programMeta(p, t)}
                    selected={pickedId === p.id}
                    onPress={() => pick(p)}
                  />
                ))}
              </Section>
              {nameField}
            </>
          )}

          {step === 'client' && (
            <>
              {hasBothViews && (
                <SegmentedControl
                  options={[
                    { id: 'active',   label: t('clients.assign.viewActive') },
                    { id: 'archived', label: t('clients.assign.viewArchived') },
                  ]}
                  value={clientView}
                  onChange={changeClientView}
                />
              )}
              {clientGroups.map((g) => (
                <Section key={g.owner} title={g.name ?? t('clients.assign.mine')} style={styles.assignSection}>
                  {g.items.map(({ program: p }) => (
                    <ChoiceRow
                      key={p.id}
                      label={p.name}
                      sub={programMeta(p, t)}
                      selected={pickedId === p.id}
                      onPress={() => pick(p)}
                    />
                  ))}
                </Section>
              ))}
              {nameField}
            </>
          )}

          {step === 'file' && file && (
            <>
              {/* Se importa con el nombre que trae: no hay campo de nombre. */}
              <Section style={styles.assignSection}>
                <MenuRow icon={originIcon(ROW_ICON.import)} label={file.data.program.name} sub={file.fileName} />
              </Section>
              {historyCount > 0 && (
                <ToggleRow
                  label={t('clients.assign.withHistory', { count: historyCount })}
                  value={withHistory}
                  onChange={setWithHistory}
                />
              )}
            </>
          )}

        </Reanimated.View>
      </AnimatedHeight>
    </DragSheet>
  );
}

// ── Global billing ─────────────────────────────────────────────────────────────

const billLocale = (lang) => (lang === 'en' ? 'en-US' : 'es-ES');

/** Date → 'AAAA-MM-DD' en hora LOCAL (`toISOString()` es UTC y adelanta el día). */
function toIsoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Días completos desde una fecha `AAAA-MM-DD`. Vive fuera del componente a
 * propósito: mirar el reloj dentro de un render —aunque sea dentro de un
 * `useMemo`— es justo lo que prohíbe la regla de pureza de react-hooks.
 */
function daysSinceIso(iso) {
  const [y, m, d] = (iso ?? '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return Math.max(0, Math.round((Date.now() - new Date(y, m - 1, d)) / 86400000));
}

/** '2026-07-14' → '14 jul' (con año si `withYear` o si no es el año en curso). */
function formatBillDate(iso, lang, withYear = false) {
  const [y, m, d] = (iso ?? '').split('-').map(Number);
  if (!y || !m || !d) return iso ?? '';
  return new Date(y, m - 1, d).toLocaleDateString(billLocale(lang), {
    day: 'numeric', month: 'short',
    ...((withYear || y !== new Date().getFullYear()) && { year: 'numeric' }),
  });
}

/**
 * Calendario de mes para elegir la fecha del cobro. Es propio, no el picker
 * nativo (`@react-native-community/datetimepicker`): en Android ese abre un
 * diálogo Material que no se puede estilar, justo lo que §9 de
 * `docs/UI-MIGRATION.md` prohíbe — y además es módulo nativo, o sea rebuild del
 * dev client. Aquí basta una rejilla y los tokens del tema.
 * Semana Lun→Dom, la misma convención que el selector semanal de Home.
 */
function BillDateSheet({ value, lang, onPick, onClose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();

  const [y0, m0] = (value ?? '').split('-').map(Number);
  const [cursor, setCursor] = useState(() => new Date(y0 || new Date().getFullYear(), (m0 || 1) - 1, 1));

  const year   = cursor.getFullYear();
  const month  = cursor.getMonth();
  // getDay(): 0 = domingo. Rotamos para que el lunes sea la primera columna.
  const lead   = (new Date(year, month, 1).getDay() + 6) % 7;
  const days   = new Date(year, month + 1, 0).getDate();
  const today  = toIsoDate(new Date());

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) =>
    // 2024-01-01 fue lunes: sirve de semana de referencia para sacar las
    // iniciales en el idioma activo sin tabla hardcodeada.
    new Date(2024, 0, 1 + i).toLocaleDateString(billLocale(lang), { weekday: 'narrow' })
  ), [lang]);

  const monthLabel = cursor.toLocaleDateString(billLocale(lang), { month: 'long', year: 'numeric' });

  return (
    <DragSheet visible onClose={onClose} title={t('clients.billSheet.date')}>
      <View style={styles.calBody}>
        <View style={styles.calNav}>
          <TouchableOpacity style={styles.calNavBtn} onPress={() => setCursor(new Date(year, month - 1, 1))} activeOpacity={0.7}>
            <Svg viewBox="0 0 24 24" width={16} height={16} fill="none"
              stroke={th.colors.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M15 18 9 12l6-6" />
            </Svg>
          </TouchableOpacity>
          <Text style={styles.calMonth}>{monthLabel.charAt(0).toUpperCase() + monthLabel.slice(1)}</Text>
          <TouchableOpacity style={styles.calNavBtn} onPress={() => setCursor(new Date(year, month + 1, 1))} activeOpacity={0.7}>
            <Svg viewBox="0 0 24 24" width={16} height={16} fill="none"
              stroke={th.colors.text} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="m9 18 6-6-6-6" />
            </Svg>
          </TouchableOpacity>
        </View>

        <View style={styles.calGrid}>
          {weekDays.map((w, i) => (
            <View key={`w${i}`} style={styles.calCell}>
              <Text style={styles.calWeekDay}>{w.toUpperCase()}</Text>
            </View>
          ))}
          {Array.from({ length: lead }, (_, i) => <View key={`b${i}`} style={styles.calCell} />)}
          {Array.from({ length: days }, (_, i) => i + 1).map((d) => {
            const iso     = toIsoDate(new Date(year, month, d));
            const sel     = iso === value;
            const isToday = iso === today;
            return (
              <TouchableOpacity key={d} style={styles.calCell} onPress={() => onPick(iso)} activeOpacity={0.7}>
                <View style={[styles.calDay, sel && styles.calDaySel, !sel && isToday && styles.calDayToday]}>
                  <Text style={[styles.calDayText, sel && styles.calDayTextSel]}>{d}</Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </DragSheet>
  );
}

/**
 * Hoja de alta de cobro. Antes era un `<Modal>` propio; pasa a `DragSheet`, que es
 * el único bottom-sheet de la app (§9 de docs/UI-MIGRATION.md). La salida vive en
 * el hueco derecho de la cabecera y abajo queda un solo botón, el que avanza.
 *
 * Con `lockedClientId` es la misma hoja sin el selector de cliente: así la
 * pestaña Info del cliente da de alta un cobro con esta hoja en vez de con el
 * formulario propio que tenía —dos campos de fecha tecleados a mano y ningún
 * calendario—, que era la misma pantalla peor hecha.
 */
function GlobalAddBillingSheet({ clients, lang, lockedClientId, onClose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const addClientBilling = useStore((s) => s.addClientBilling);
  const showToast        = useStore((s) => s.showToast);

  const clientList = useMemo(
    () => Object.values(clients ?? {}).sort((a, b) => a.name.localeCompare(b.name)),
    [clients]
  );

  const [clientId,  setClientId]  = useState(lockedClientId ?? '');
  const [date,      setDate]      = useState(() => toIsoDate(new Date()));
  const [concept,   setConcept]   = useState('');
  const [amount,    setAmount]    = useState('');
  const [status,    setStatus]    = useState('pending');
  const [dropOpen,     setDropOpen]     = useState(false);
  const [clientSearch, setClientSearch] = useState('');
  const [showCal,      setShowCal]      = useState(false);

  const selectedClient = clientList.find((c) => c.id === clientId);
  const matches = filterBySearch(clientList, clientSearch, (c) => c.name);

  const canAdd = clientId && concept.trim() && amount && date;

  function handleAdd() {
    if (!canAdd) return;
    addClientBilling(clientId, {
      date, concept: concept.trim(), amount: parseFloat(amount), status,
    });
    showToast(t('clients.billSheet.added'), 2200, 'success');
    onClose();
  }

  return (
    <>
    <DragSheet
      visible
      onClose={onClose}
      title={t('clients.billSheet.title')}
      action={{ label: t('common.cancel'), onPress: onClose }}
    >
      <View style={styles.formSheetBody}>

        {/* Cliente — dropdown con buscador, mismo patrón que el desplegable de
            ejercicios de Progress: ancla relativa + menú `position:absolute`
            colgando de `top:'100%'`, que FLOTA sobre los campos de abajo.
            Abierta desde la ficha de un cliente no hay nada que elegir. */}
        <View style={[styles.billDropField, !!lockedClientId && { display: 'none' }]}>
          <Text style={styles.billSecLabel}>{t('clients.billSheet.client')}</Text>
          {clientList.length === 0 ? (
            <Text style={styles.billEmpty}>{t('clients.billSheet.noClients')}</Text>
          ) : (
            <View style={styles.billDropAnchor}>
              <TouchableOpacity
                style={[styles.billSelect, dropOpen && styles.billSelectOpen]}
                onPress={() => setDropOpen((o) => !o)}
                activeOpacity={0.8}
              >
                <Text
                  style={[styles.billSelectText, !selectedClient && { color: th.colors.mutedLight }]}
                  numberOfLines={1}
                >
                  {selectedClient?.name ?? t('clients.billSheet.clientPlaceholder')}
                </Text>
                <ChevronDown size={12} color={th.colors.mutedLight} />
              </TouchableOpacity>

              {dropOpen && (
                <View style={styles.billDropList}>
                  <View style={styles.billDropSearch}>
                    <Svg viewBox="0 0 24 24" width={15} height={15} fill="none"
                      stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                      <Path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35" />
                    </Svg>
                    <TextInput
                      style={styles.billDropSearchInput}
                      placeholder={t('clients.billSheet.searchClient')}
                      placeholderTextColor={th.colors.mutedLight}
                      value={clientSearch}
                      onChangeText={setClientSearch}
                      returnKeyType="search"
                    />
                  </View>
                  <ScrollView
                    style={{ maxHeight: 200 }}
                    nestedScrollEnabled
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                  >
                    {matches.length === 0 ? (
                      <Text style={styles.billDropEmpty}>{t('clients.billSheet.noMatches')}</Text>
                    ) : matches.map((c) => {
                      const sel = c.id === clientId;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          style={[styles.billDropItem, sel && styles.billDropItemSel]}
                          onPress={() => { setClientId(c.id); setDropOpen(false); setClientSearch(''); }}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.billDropItemText, sel && { color: th.colors.text }]} numberOfLines={1}>
                            {c.name}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              )}
            </View>
          )}
        </View>

        <View style={styles.billFieldRow}>
          {/* Fecha — fila + hoja, el mismo patrón que Progresión/Tempo en el
              editor de ejercicio. Abre el calendario, no un teclado. */}
          <View style={{ flex: 1 }}>
            <Text style={styles.billSecLabel}>{t('clients.billSheet.date')}</Text>
            <TouchableOpacity style={styles.billSelect} onPress={() => setShowCal(true)} activeOpacity={0.8}>
              <Text style={styles.billSelectText} numberOfLines={1}>{formatBillDate(date, lang, true)}</Text>
              <Svg viewBox="0 0 24 24" width={15} height={15} fill="none"
                stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
              </Svg>
            </TouchableOpacity>
          </View>
          <View style={{ width: 120 }}>
            <Text style={styles.billSecLabel}>{t('clients.billSheet.amount')}</Text>
            <TextInput
              style={styles.billInput}
              placeholder="0,00 €"
              placeholderTextColor={th.colors.mutedLight}
              keyboardType="decimal-pad"
              value={amount}
              onChangeText={setAmount}
              returnKeyType="next"
            />
          </View>
        </View>

        <View>
          <Text style={styles.billSecLabel}>{t('clients.billSheet.concept')}</Text>
          <TextInput
            style={styles.billInput}
            placeholder={t('clients.billConceptPlaceholder')}
            placeholderTextColor={th.colors.mutedLight}
            value={concept}
            onChangeText={setConcept}
            returnKeyType="done"
            onSubmitEditing={handleAdd}
          />
        </View>

        <View>
          <Text style={styles.billSecLabel}>{t('clients.billSheet.status')}</Text>
          <SegmentedControl
            options={[
              { id: 'pending', label: t('clients.billPending') },
              { id: 'paid',    label: t('clients.statusPaid')  },
            ]}
            value={status}
            onChange={setStatus}
          />
        </View>

        <TouchableOpacity
          style={[styles.billCta, !canAdd && { opacity: 0.4 }]}
          disabled={!canAdd}
          onPress={handleAdd}
          activeOpacity={0.85}
        >
          <Text style={styles.billCtaText}>{t('clients.billSheet.add')}</Text>
        </TouchableOpacity>

      </View>
    </DragSheet>

    {/* Hermana de la hoja, no hija: un `Modal` dentro del ScrollView de otro se
        monta igual, pero así el árbol dice lo que pasa en pantalla. */}
    {showCal && (
      <BillDateSheet
        value={date}
        lang={lang}
        onPick={(iso) => { setDate(iso); setShowCal(false); }}
        onClose={() => setShowCal(false)}
      />
    )}
    </>
  );
}

// ── Medidas (C11-02) ───────────────────────────────────────────────────────────

/**
 * Hoja «Apuntar»: una fecha (hoy por omisión), el peso y un campo por cada
 * métrica que se le sigue. Lo escrito va en la unidad de la preferencia y se
 * guarda en métrico. Un día que ya tenía valores los conserva salvo los que se
 * reescriben.
 */
function LogMeasuresSheet({ client, catalog, lang, onClose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const { isLb, toKg, unit: wUnit } = useWeightUnit();
  const addClientBodyWeight = useStore((s) => s.addClientBodyWeight);
  const addClientMeasures   = useStore((s) => s.addClientMeasures);
  const showToast           = useStore((s) => s.showToast);

  const ids = (client.metricIds ?? []).filter((id) => catalog[id]);
  const [date,    setDate]    = useState(() => toIsoDate(new Date()));
  const [weight,  setWeight]  = useState('');
  const [texts,   setTexts]   = useState({});
  const [showCal, setShowCal] = useState(false);

  const kg = parseBodyWeight(weight, toKg);
  const values = Object.fromEntries(ids
    .map((id) => [id, parseMetricValue(texts[id], catalog[id].unit, isLb)])
    .filter(([, v]) => v != null));
  const canSave = kg != null || Object.keys(values).length > 0;

  function handleSave() {
    if (!canSave) return;
    if (kg != null) addClientBodyWeight(client.id, date, kg);
    addClientMeasures(client.id, date, values);
    showToast(t('clients.measures.saved'), 2200, 'success');
    onClose();
  }

  const field = (key, label, value, onChange) => (
    <View key={key} style={{ width: '47%' }}>
      <Text style={styles.billSecLabel} numberOfLines={1}>{label}</Text>
      <TextInput
        style={styles.billInput}
        placeholder="—"
        placeholderTextColor={th.colors.mutedLight}
        keyboardType="decimal-pad"
        value={value}
        onChangeText={onChange}
      />
    </View>
  );

  return (
    <>
    <DragSheet visible onClose={onClose} title={t('clients.measures.logTitle')}
      action={{ label: t('common.cancel'), onPress: onClose }}>
      <View style={styles.formSheetBody}>
        <View>
          <Text style={styles.billSecLabel}>{t('clients.billSheet.date')}</Text>
          <TouchableOpacity style={styles.billSelect} onPress={() => setShowCal(true)} activeOpacity={0.8}>
            <Text style={styles.billSelectText} numberOfLines={1}>{formatBillDate(date, lang, true)}</Text>
            <Svg viewBox="0 0 24 24" width={15} height={15} fill="none"
              stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
            </Svg>
          </TouchableOpacity>
        </View>

        <View style={[styles.billFieldRow, { flexWrap: 'wrap', rowGap: spacing.lg }]}>
          {field('bodyWeight', `${t('clients.measures.weight')} (${wUnit})`, weight, setWeight)}
          {ids.map((id) => field(id,
            `${metricName(catalog[id], t)} (${displayUnit(catalog[id].unit, isLb)})`,
            texts[id] ?? '', (v) => setTexts((m) => ({ ...m, [id]: v }))))}
        </View>
        {ids.length === 0 && <Text style={styles.infoHint}>{t('clients.measures.onlyWeightHint')}</Text>}

        <TouchableOpacity style={[styles.billCta, !canSave && { opacity: 0.4 }]} disabled={!canSave}
          onPress={handleSave} activeOpacity={0.85}>
          <Text style={styles.billCtaText}>{t('clients.measures.save')}</Text>
        </TouchableOpacity>
      </View>
    </DragSheet>
    {showCal && (
      <BillDateSheet
        value={date}
        lang={lang}
        onPick={(iso) => { if (iso <= toIsoDate(new Date())) { setDate(iso); setShowCal(false); } }}
        onClose={() => setShowCal(false)}
      />
    )}
    </>
  );
}

/**
 * Hoja «Elegir qué sigo»: qué métricas se le siguen (orden de pantalla = orden
 * en que se marcan) y crear una propia (nombre, unidad y qué es mejor).
 */
function TrackMetricsSheet({ client, catalog, onClose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const setClientMetricIds = useStore((s) => s.setClientMetricIds);
  const createMetric       = useStore((s) => s.createMetric);

  const tracked = client.metricIds ?? [];
  const [name,   setName]   = useState('');
  const [unit,   setUnit]   = useState('cm');
  const [better, setBetter] = useState('up');

  const all = Object.values(catalog);
  const canCreate = !!name.trim() && !all.some((m) => metricName(m, t).toLowerCase() === name.trim().toLowerCase());

  function toggle(id) {
    setClientMetricIds(client.id, tracked.includes(id) ? tracked.filter((x) => x !== id) : [...tracked, id]);
  }

  function handleCreate() {
    if (!canCreate) return;
    const id = createMetric({ name, unit, better: better === 'none' ? null : better });
    setClientMetricIds(client.id, [...tracked, id]);
    setName('');
  }

  return (
    <DragSheet visible onClose={onClose} title={t('clients.measures.chooseTitle')}>
      <View style={styles.formSheetBody}>
        <View style={styles.infoBlock}>
          <View style={styles.tagRow}>
            {all.map((m) => {
              const on = tracked.includes(m.id);
              return (
                <TouchableOpacity key={m.id} style={[styles.tagPill, on && styles.tagPillOn]} onPress={() => toggle(m.id)} activeOpacity={0.75}>
                  <Text style={[styles.tagPillText, on && styles.tagPillTextOn]}>{metricName(m, t)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={styles.infoHint}>{t('clients.measures.chooseHint')}</Text>
        </View>

        <View style={styles.infoBlock}>
          <Text style={styles.infoLabel}>{t('clients.measures.newMetric')}</Text>
          <TextInput
            style={styles.billInput}
            placeholder={t('clients.measures.newName')}
            placeholderTextColor={th.colors.mutedLight}
            value={name}
            onChangeText={setName}
            returnKeyType="done"
            onSubmitEditing={handleCreate}
          />
          <Text style={styles.billSecLabel}>{t('clients.measures.unit')}</Text>
          <SegmentedControl options={METRIC_UNITS.map((u) => ({ id: u, label: u }))} value={unit} onChange={setUnit} />
          <Text style={styles.billSecLabel}>{t('clients.measures.better')}</Text>
          <SegmentedControl
            options={[
              { id: 'up',   label: t('clients.measures.betterUp') },
              { id: 'down', label: t('clients.measures.betterDown') },
              { id: 'none', label: t('clients.measures.betterNone') },
            ]}
            value={better}
            onChange={setBetter}
          />
          <TouchableOpacity style={[styles.billCta, !canCreate && { opacity: 0.4 }]} disabled={!canCreate}
            onPress={handleCreate} activeOpacity={0.85}>
            <Text style={styles.billCtaText}>{t('clients.measures.create')}</Text>
          </TouchableOpacity>
        </View>
      </View>
    </DragSheet>
  );
}

// ── Client info sheet (⋯ modal) ────────────────────────────────────────────────

function ClientInfoSheet({ client, onClose, onConnectCloud }) {
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const showToast = useStore((s) => s.showToast);
  const [copied,  setCopied]  = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleCopy() {
    if (!client.code) return;
    await Clipboard.setStringAsync(client.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
    showToast(t('clients.keyTab.copied'), 2200, 'neutral');
  }

  async function handleConnect() {
    setLoading(true);
    try {
      const connected = await onConnectCloud();
      onClose();
      if (connected) showToast(t('clients.clientConnected'), 2200, 'success');
    } catch (err) {
      console.warn('[connectCloud]', err);
      showDialog(t('common.error'), t('clients.keyTab.connectError'));
    } finally {
      setLoading(false);
    }
  }

  // Hoja estándar (U34): antes era un Modal propio con su velo y su asa.
  return (
    <DragSheet visible onClose={onClose} title={client.name}>
      <View style={styles.infoSheetBody}>

        {client.slotId ? (
          client.code ? (
            <View style={styles.infoCodeRow}>
              <View style={styles.infoCodeBox}>
                <Text style={styles.infoCodeLabel}>{t('clients.infoCodeLabel')}</Text>
                <Text style={styles.infoCodeText}>{client.code}</Text>
              </View>
              <TouchableOpacity style={styles.infoCopyBtn} onPress={handleCopy} activeOpacity={0.7}>
                {copied
                  ? <CheckIcon size={18} color={th.colors.accent} />
                  : <RowIcon>{ROW_ICON.duplicate}</RowIcon>}
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.infoCodeBox}>
              <Text style={styles.infoCodeLabel}>{t('clients.infoCloudLabel')}</Text>
              <Text style={styles.infoCodeSub}>{t('clients.infoCloudNoCode')}</Text>
            </View>
          )
        ) : (
          <TouchableOpacity
            style={[styles.infoSheetBtnAccent, loading && { opacity: 0.6 }]}
            onPress={handleConnect}
            disabled={loading}
            activeOpacity={0.85}
          >
            <Text style={styles.infoSheetBtnTextAccent}>
              {loading ? t('clients.connecting') : t('clients.connectCloud')}
            </Text>
          </TouchableOpacity>
        )}
      </View>
    </DragSheet>
  );
}

// ── Iconos de la tarjeta de cliente ──────────────────────────────────────────────────────────

function TargetIcon({ size = 20, color }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={color} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="5" stroke={color} strokeWidth={1.8} />
      <Circle cx="12" cy="12" r="1.6" fill={color} />
    </Svg>
  );
}
// ── ClientActionsSheet ──────────────────────────────────────────────────────────
// The "···" menu on a client card (pulsación larga): keeps the frequent action
// one tap on the card and tucks the rest (next session, edit program, info)
// behind this sheet. Era un `Modal` propio con filas `›` de texto; desde
// U09-pulido-ui.md §3 es un `DragSheet` con las filas de opción de la app.

function ClientActionsSheet({ client, newSessionsCount = 0, startLabel, onStart, onClose, onProgress, onNextSession, onEditProgram, onInfo, locked = false }) {
  const th = useTheme();
  const { t } = useTranslation();
  // Cierre al instante, como antes: varias acciones abren otro Modal (el
  // editor de programa) y en iOS no se presenta uno mientras otro se va.
  const run = (fn) => () => { onClose(); fn(); };
  return (
    <DragSheet visible onClose={onClose} title={client.name}>
      <Section style={{ marginBottom: spacing.lg }}>
        {/* Sin app: entrenar con él es lo primero (C05-trainer-logging.md §3.1). */}
        {onStart && (
          <SheetRow
            icon={ROW_ICON.start}
            iconColor={locked ? undefined : th.colors.accent}
            labelColor={locked ? th.colors.mutedLight : th.colors.accent}
            badge={locked ? 'PRO' : undefined}
            label={startLabel}
            onPress={run(onStart)}
          />
        )}
        <SheetRow
          icon={ROW_ICON.progress}
          label={t('clients.actProgress')}
          badge={newSessionsCount > 0 ? (newSessionsCount > 99 ? '99+' : String(newSessionsCount)) : null}
          onPress={run(onProgress)}
        />
        {/* Preparar manda ajustes a su móvil: sin app no hay a quién. Azul:
            es lo que el entrenador le prescribe. */}
        {onNextSession && (
          <SheetRow
            icon={ROW_ICON.target}
            iconColor={locked ? undefined : th.colors.blue}
            labelColor={locked ? th.colors.mutedLight : th.colors.blue}
            badge={locked ? 'PRO' : undefined}
            label={t('clients.actNextSession')}
            onPress={run(onNextSession)}
          />
        )}
        {onEditProgram && (
          <SheetRow
            icon={ROW_ICON.edit}
            label={t('clients.actEditProgram')}
            labelColor={locked ? th.colors.mutedLight : undefined}
            badge={locked ? 'PRO' : undefined}
            onPress={run(onEditProgram)}
          />
        )}
        <SheetRow icon={ROW_ICON.user} label={t('clients.actInfo')}        onPress={run(onInfo)} />
      </Section>
    </DragSheet>
  );
}

// ── Client list card ───────────────────────────────────────────────────────────

/**
 * Pills de adherencia → el estado procedural que cada una filtra. Las dos se
 * comportan igual (mismo contador, mismo filtro, mismo orden "el más parado
 * primero"), así que son datos y no dos ramas copiadas.
 */
/**
 * Los avisos de un cliente, por prioridad (C08-clientes-dashboard.md §4.2). Los
 * usan la fila (el primero manda su 2.ª línea y su botón) y la tarjeta
 * «Necesitan algo» (cuenta a quien tenga alguno), así que dicen lo mismo.
 * Con un entreno a medias no hay aviso de adherencia: ese entreno es justo lo
 * que lo resuelve, solo que aún no está guardado.
 */
function clientAvisos({ client, program, linked, inProgress, adherence, readOnly = false }) {
  if (readOnly) return [];   // de otra cuenta (N-19): no hay nada que hacer desde aquí
  const status = program ? stageStatus(program, athleteProgress(program, client)) : null;
  const next   = program?.stages?.[(status?.stageIdx ?? 0) + 1];
  const ended  = !!status?.ended;
  const dirty  = linked && !!client.programDirty;
  return [
    inProgress && 'inprog',
    !program && 'noprog',
    dirty && 'dirty',
    ended && !!next?.locked && 'stageStuck',
    ended && !next && 'blockStuck',
    linked && !dirty && !!client.overridesDirty && 'overrides',
    !inProgress && adherence?.status === STATUS.AT_RISK && 'risk',
    !inProgress && adherence?.status === STATUS.SLIPPING && 'slip',
  ].filter(Boolean);
}

// Prioridad de los avisos para «Lo pendiente, arriba» (C08 §6.2): la misma de
// `clientAvisos`, que ya los devuelve en este orden.
const AVISO_RANK = ['inprog', 'noprog', 'dirty', 'stageStuck', 'blockStuck', 'overrides', 'risk', 'slip'];


/**
 * Fila del modo «Reordenar» (C08 §6.3): la misma forma que la de la lista, sin
 * nada a la derecha salvo el asa. Se arrastra solo por el asa.
 */
function ReorderRow({ client, meta, radii }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const row    = useThemedStyles(makeRowStyles);
  return (
    <View style={[row.cCard, styles.reorderRow, radii]}>
      <ClientAvatar client={client} />
      <View style={row.cContent}>
        <Text style={row.cName} numberOfLines={1}>{client.name}</Text>
        <Text style={row.cMeta} numberOfLines={1}>{meta}</Text>
      </View>
      <Sortable.Handle style={styles.reorderHandle}>
        <DragIcon color={th.colors.mutedLight} />
      </Sortable.Handle>
    </View>
  );
}

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const TILE_FILL_MS = 450;   // como el relleno de Inicio por pestañas (U13-02) y el paywall
const TILE_MIN_MS  = 120;

/**
 * Una de las tres tarjetas de arriba (C08 §5), con la forma de las tarjetas de
 * progresión: cifra, nombre en versales y una línea de qué mide. Elegida, el
 * lima entra siempre desde la esquina de arriba a la izquierda y la cubre; al
 * soltarla se recoge hacia ella. Lleva su propio avance, así que ir y volver
 * deprisa sigue desde donde iba. El texto pasa a negro al mismo paso. Sin
 * `selectable` solo hace el gesto de pulsación.
 */
function SummaryTile({ value, label, sub, selected = false, selectable = true, valueColor, onPress }) {
  const th     = useTheme();
  const C      = th.colors;
  const styles = useThemedStyles(makeStyles);
  const [size, setSize] = useState(null);
  const p = useSharedValue(selected ? 1 : 0);

  useEffect(() => {
    const to = selected ? 1 : 0;
    p.set(withTiming(to, {
      duration: Math.max(TILE_MIN_MS, TILE_FILL_MS * Math.abs(to - p.get())),
      easing:   Easing.out(Easing.cubic),
    }));
  }, [selected, p]);

  const R = size ? Math.hypot(size.w, size.h) : 0;
  const circleProps = useAnimatedProps(() => ({ r: p.get() * R }), [R]);
  const base     = valueColor ?? C.text;
  const valueInk = useAnimatedStyle(() => ({ color: interpolateColor(p.get(), [0, 1], [base, C.onAccent]) }), [base, C.onAccent]);
  const labelInk = useAnimatedStyle(() => ({ color: interpolateColor(p.get(), [0, 1], [C.text, C.onAccent]) }), [C.text, C.onAccent]);
  const subInk   = useAnimatedStyle(() => ({ color: interpolateColor(p.get(), [0, 1], [C.mutedLight, C.onAccent]) }), [C.mutedLight, C.onAccent]);

  return (
    <Pressable
      onPress={onPress}
      onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={({ pressed }) => [styles.kpi, pressed && styles.kpiPressed]}
      accessibilityRole="button"
      accessibilityState={selectable ? { selected } : undefined}
      accessibilityLabel={[value, label, sub].filter(Boolean).join(' ')}
    >
      {selectable && size && (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <AnimatedCircle cx={0} cy={0} fill={C.accent} animatedProps={circleProps} />
        </Svg>
      )}
      <View style={styles.kpiValueBlock}>
        <Reanimated.Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.kpiValue, valueInk]} numberOfLines={1}>{value}</Reanimated.Text>
        <Reanimated.Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.kpiLabel, labelInk]} numberOfLines={1}>{label}</Reanimated.Text>
      </View>
      {!!sub && <Reanimated.Text maxFontSizeMultiplier={MAX_FONT_SCALE} style={[styles.kpiSub, subInk]} numberOfLines={1}>{sub}</Reanimated.Text>}
    </Pressable>
  );
}

/**
 * Una fila de la lista de Clientes (C08-clientes-dashboard.md §4). Dice UNA
 * cosa en su segunda línea: dónde va (programa · etapa · semana) o, si lo hay,
 * el aviso que más pesa, con su botón a la derecha. Sin aviso con botón, a la
 * derecha los cuadraditos de la semana y la última vez.
 *
 * `radii` las pone la lista (bloque agrupado: solo las esquinas de fuera
 * redondeadas); la muesca de «sin revisar» copia la de abajo a la derecha para
 * parecer recortada en la fila.
 */
function ClientListCard({
  client, activeProgram, log, lastActivityTs, isConnected,
  adherence, onPress, onOpenEditor, onUploadProgram, onViewUnreviewed, onOpenActions,
  onSendOverrides, onUnlockStage, onPlanStages, newSessionsCount = 0,
  inProgress = false, onContinue, invited = false, linked = false, frozen = false,
  dimmed = false, radii, lens = null, improvement = null, flash = 0, readOnly = false,
}) {
  const { t, i18n } = useTranslation();
  const th     = useTheme();
  // Posición espejada del último envío del cliente, leída con la misma cuenta
  // que su Home (`stageStatus`, P08-weeks-model.md §3.7).
  const status       = activeProgram ? stageStatus(activeProgram, athleteProgress(activeProgram, client)) : null;
  const stageIdx     = status?.stageIdx ?? 0;
  const currentStage = status?.stage ?? null;
  const currentDays  = stageDaysAt(activeProgram, stageIdx);
  const weekTotal    = currentDays.length;
  const { weekDone, weekExtra } = sessionPlan({
    days: currentDays.map((d) => ({ templateId: d.sessionTemplateId, label: d.label })),
    log,
    t,
  });
  // Avisos por prioridad (§4.2): el primero manda la 2.ª línea y el botón; el
  // resto es un «+N». El color dice de quién es la pelota. Congelado (M01 §4.5)
  // y plegados (pausa / esperando código): sin avisos, se leen fuera de juego.
  const C = th.colors;
  const AVISO = {
    // Azul: el entreno lo está apuntando el entrenador, la pelota es suya.
    inprog:     { text: t('clients.workoutInProgress'), color: C.blue,
                  cta: { label: t('clients.btnContinue'), icon: 'play', onPress: onContinue } },
    noprog:     { text: t('clients.noActiveProgram'), color: C.text,
                  cta: { label: t('clients.btnProgram'), icon: 'add', onPress: onOpenEditor } },
    dirty:      { text: t(client.sendPending ? 'clients.queuedTitle' : 'clients.pendingTitle'), color: C.blue,
                  cta: { label: t('clients.btnSendOverride'), icon: 'send', onPress: onUploadProgram } },
    stageStuck: { text: t('clients.stageLockedShort'), color: C.orange,
                  cta: { label: t('clients.stageUnlockShort'), icon: 'unlock', onPress: () => onUnlockStage(stageIdx + 1) } },
    blockStuck: { text: t('clients.blockDoneShort'), color: C.orange,
                  cta: { label: t('clients.blockPlanShort'), icon: 'plan', onPress: onPlanStages } },
    overrides:  { text: t(client.sendPending ? 'clients.queuedTitle' : 'clients.pendingTitle'), color: C.blue,
                  cta: { label: t('clients.btnSendOverride'), icon: 'send', onPress: onSendOverrides } },
    risk:       { text: t('clients.notTraining'), color: C.redText ?? C.red },
    slip:       { text: t('clients.slowingDown'), color: C.orange },
  };
  const avisos = frozen || dimmed ? []
    : clientAvisos({ client, program: activeProgram, linked: isConnected, inProgress, adherence, readOnly }).map((k) => AVISO[k]);
  const aviso = avisos[0];

  // Al pulsar «Pendientes» (§5.2) los que tienen algo se iluminan de lima un
  // momento. Solo cuando `flash` cambia: una fila que entra en pantalla después
  // no se enciende.
  const glow     = useSharedValue(0);
  const seenRef  = useRef(flash);
  const pending  = avisos.length > 0;
  useEffect(() => {
    if (flash === seenRef.current) return;
    seenRef.current = flash;
    if (pending) glow.set(withSequence(withTiming(1, { duration: 180 }), withDelay(450, withTiming(0, { duration: 650 }))));
  }, [flash, pending, glow]);
  const glowStyle = useAnimatedStyle(() => ({ opacity: glow.get() }));

  // Con una lente puesta (§5.2) la derecha es de la cifra: sin botón ni muesca.
  const cta   = lens ? null : aviso?.cta;

  // 2.ª línea sin aviso: programa · etapa · semana de la etapa (en su última,
  // «última semana» en blanco: aviso previo sin alarma).
  const manualStatus = client.status ?? 'active';
  const outLabel = frozen                      ? t('freePlan.frozenLabel')
                 : readOnly                    ? t('clients.info.link_orphan')
                 : manualStatus === 'paused'   ? t('clients.statusPaused')
                 : manualStatus === 'inactive' ? t('clients.statusInactive')
                 : invited                     ? t('clients.statusInvited')
                 : null;
  let weekBit = null, weekBitStrong = false;
  if (status?.started && status.lengthWeeks != null) {
    weekBitStrong = status.weekInStage >= status.lengthWeeks;
    weekBit = weekBitStrong
      ? t('clients.lastWeek')
      : t('clients.stageNWeeks', { n: status.weekInStage, total: status.lengthWeeks });
  }

  const showWeek  = !lens && !cta && !!activeProgram && !frozen && !dimmed && weekTotal > 0;
  const unread    = linked ? newSessionsCount : 0;
  const last      = lastSeenLabel(lastActivityTs, { t, lang: i18n.language });

  const meta = aviso
    ? { text: aviso.text, color: aviso.color, more: avisos.length - 1 }
    : {
        text: outLabel ?? [activeProgram?.name, currentStage?.name].filter(Boolean).join(' · '),
        tail: outLabel ? null : weekBit, tailStrong: weekBitStrong, more: avisos.length - 1,
      };

  // Lente (§5.2): la cifra de este cliente en lo que se está comparando.
  const lensValue = lens === 'adh'
    ? (activeProgram && adherence?.status !== STATUS.MUTED ? adherence?.pct ?? null : null)
    : lens ? (activeProgram ? improvement : null) : null;

  return (
    <ClientRow
      client={client}
      link={linked ? 'linked' : invited ? 'invited' : 'none'}
      badgeLabel={linked ? t('clients.info.link_linked') : t('clients.statusInvited')}
      radii={radii}
      frozen={frozen}
      dimmed={dimmed}
      meta={meta}
      week={showWeek ? { total: weekTotal, done: weekDone, extra: weekExtra, last } : null}
      cta={cta ? { label: cta.label, icon: cta.icon, color: aviso.color, onPress: cta.onPress } : null}
      unread={unread}
      lens={lens}
      lensValue={lensValue}
      glowStyle={glowStyle}
      onPress={onPress}
      onLongPress={onOpenActions}
      onViewUnreviewed={onViewUnreviewed}
    />
  );
}

// ── Main Screen ────────────────────────────────────────────────────────────────

export default function ClientsScreen() {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const rowStyles = useThemedStyles(makeRowStyles);
  const { t, i18n } = useTranslation();
  const billLang = i18n.language?.startsWith('en') ? 'en' : 'es';
  const insets     = useSafeAreaInsets();
  const navigation = useNavigation();
  // Las sesiones de la ficha: un solo acordeón entre las del programa y las
  // libres, y sin saltos al plegar cerca del final (como Inicio).
  const fold       = useSteadyFold();
  // Entrada por partes al llegar a la pestaña, como Programa (U14 §4.3). Solo
  // la lista: la ficha de un cliente se abre dentro de la pestaña y no la repite.
  const enterClock = useEnterClock({ speed: ENTER_FAST });

  // ── Store ──────────────────────────────────────────────────────────────────
  const clients                = useStore((s) => s.clients);
  const programs               = useStore((s) => s.programs);
  const clientLogs             = useStore((s) => s.clientLogs);
  const exerciseLibrary        = useStore((s) => s.exerciseLibrary);
  const customExercises        = useStore((s) => s.customExercises);
  const profile                = useStore((s) => s.profile);

  const createClient           = useStore((s) => s.createClient);
  const deleteClient           = useStore((s) => s.deleteClient);
  const updateClientInfo       = useStore((s) => s.updateClientInfo);
  const createProgramForClient = useStore((s) => s.createProgramForClient);
  const cloneProgramFromTemplate = useStore((s) => s.cloneProgramFromTemplate);
  const deleteProgram          = useStore((s) => s.deleteProgram);
  const setEditingProgram      = useStore((s) => s.setEditingProgram);
  const setPrintingProgram     = useStore((s) => s.setPrintingProgram);
  const getEffectiveTemplate   = useStore((s) => s.getEffectiveTemplate);
  const exportSpecificProgram  = useStore((s) => s.exportSpecificProgram);
  const shareSpecificProgram   = useStore((s) => s.shareSpecificProgram);
  const setClientActiveProgram = useStore((s) => s.setClientActiveProgram);
  const updateClientBillingStatus = useStore((s) => s.updateClientBillingStatus);
  const removeClientBilling    = useStore((s) => s.removeClientBilling);
  const removeClientMeasure    = useStore((s) => s.removeClientMeasure);
  const customMetrics          = useStore((s) => s.metrics);
  const metricDefs             = useMemo(() => metricCatalog(customMetrics), [customMetrics]);
  const { isLb: wIsLb }        = useWeightUnit();
  const removeClientBodyWeight = useStore((s) => s.removeClientBodyWeight);
  const importForClient          = useStore((s) => s.importForClient);
  const deleteClientLogEntry     = useStore((s) => s.deleteClientLogEntry);
  const showToast                = useStore((s) => s.showToast);
  const uploadProgramToClient    = useStore((s) => s.uploadProgramToClient);
  const sendAll                  = useStore((s) => s.sendAll);
  const updateStage              = useStore((s) => s.updateStage);
  const sendOverrides            = useStore((s) => s.sendOverrides);
  const downloadClientHistory    = useStore((s) => s.downloadClientHistory);
  const connectClientToCloud     = useStore((s) => s.connectClientToCloud);
  const markHistoryViewed        = useStore((s) => s.markHistoryViewed);
  const refreshTrainerSlots      = useStore((s) => s.refreshTrainerSlots);

  // Tag registry
  const tagRegistry  = useStore((s) => s.tagRegistry ?? []);
  const createTag    = useStore((s) => s.createTag);
  const renameTag    = useStore((s) => s.renameTag);
  const deleteTag    = useStore((s) => s.deleteTag);

  const trainerSync  = useStore((s) => s.trainerSync);
  // Google/Apple perdió la sesión (C09 §3.6): se avisa aquí, que es donde se
  // nota, y no solo al pulsar «Enviar». Lo pone el refresco de la lista.
  const loginNeeded  = useStore((s) => s.trainerLoginNeeded) && (trainerSync.mode === 'google' || trainerSync.mode === 'apple');
  const cloudOn      = !!trainerSync.mode && trainerSync.mode !== 'offline' && !loginNeeded;
  // Con app o sin app, en un solo sitio (C28): lista, aviso, ficha y hojas.
  const linkFor = useCallback((c) => clientLink(c, trainerSync), [trainerSync]);
  // «De otra cuenta» (N-19): se ve y se borra, no se edita, no se envía y no se pasa a la app.
  const readOnlyOf = useCallback((c) => isReadOnly(linkOf(c, trainerSync.userId)), [trainerSync.userId]);

  // Memoizado porque ahora alimenta los memos de carga: un objeto nuevo en cada
  // render recalculaba `sessionLoads` sobre todo el historial del cliente.
  // Suscrito SOLO para que la ficha se repinte al editar una sesion del
  // programa: se leen con `getEffectiveTemplate`, que es estable.
  // eslint-disable-next-line no-unused-vars
  const sessionTemplates       = useStore((s) => s.sessionTemplates);

  const allExercises = useMemo(
    () => ({ ...exerciseLibrary, ...customExercises }),
    [exerciseLibrary, customExercises],
  );

  const templatePrograms = useMemo(() => templatesOf(programs), [programs]);

  // Plan gratis (M01 §4.5-4.6): los que siguen activos sin Pro. null = todos.
  const isPro = profile.isPro ?? false;
  const planClients = usePlanClients();
  const freeActive = useMemo(
    () => (isPro ? null : activeClientIds(planClients, profile.freeClientIds)),
    [isPro, planClients, profile.freeClientIds],
  );
  const isFrozen    = useCallback((id) => freeActive !== null && !freeActive.has(id), [freeActive]);
  const frozenCount = freeActive === null ? 0 : Object.keys(clients ?? {}).length - freeActive.size;
  const needsChoice = freeActive !== null && freeActive.size === 0;
  // Elegido ya, el aviso desaparece: solo vuelve si queda un hueco que ocupar.
  const freeRoom    = !needsChoice && freeActive !== null && canChooseMore(planClients, profile.freeClientIds);
  const [showFreeChoice, setShowFreeChoice] = useState(false);
  // Lo mismo, acción a acción, para marcar con PRO lo que no se puede (§4.11).
  const { gates, gate } = useFreeGates();
  // Tras caducar sin elegir, la hoja sale sola: mientras no elija, todo congelado.
  useEffect(() => { if (needsChoice) setShowFreeChoice(true); }, [needsChoice]); // eslint-disable-line react-hooks/set-state-in-effect

  const clientCounts = useMemo(() => {
    const all      = Object.values(clients ?? {});
    const active   = all.filter((c) => (c.status ?? 'active') !== 'inactive').length;
    const inactive = all.filter((c) => (c.status ?? 'active') === 'inactive').length;
    return { active, inactive, total: all.length };
  }, [clients]);

  // ── UI State ───────────────────────────────────────────────────────────────
  const [view,             setView]             = useState('list'); // 'list' | 'detail'
  const [selectedClientId, setSelectedClientId] = useState(null);
  const [activeTab,        setActiveTab]        = useState('programs');

  // List
  const [search,           setSearch]           = useState('');
  const [statusFilter,     setStatusFilter]     = useState('active'); // 'active'|'inactive'|'all'
  const [tagFilter,        setTagFilter]        = useState([]);    // active tag IDs (used in filter)
  const [showFilterSheet,  setShowFilterSheet]  = useState(false);

  function toggleTagFilter(id) {
    setTagFilter((p) => p.includes(id) ? p.filter((t) => t !== id) : [...p, id]);
  }
  function clearFilters() {
    setStatusFilter('active');
    setTagFilter([]);
  }
  // Filters that diverge from the default view — drives the badge + applied row.
  const activeFilterCount = tagFilter.length + (statusFilter !== 'active' ? 1 : 0);
  const [showNewClient,    setShowNewClient]     = useState(false);
  const [newClientName,    setNewClientName]     = useState('');
  // Alta: 'app' | 'self' | null. Sin elegir, CREAR espera (C28 §4.0.3).
  const [newClientMode,    setNewClientMode]     = useState(null);
  const [moveToApp,        setMoveToApp]         = useState(false);

  // Detail - tags input
  const [newTag,           setNewTag]           = useState('');

  // Tag management (inline in the filter sheet)
  const [tagRenameId,      setTagRenameId]      = useState(null);
  const [tagRenameText,    setTagRenameText]    = useState('');
  const [tagSearchText,    setTagSearchText]    = useState('');

  // Detail - programs tab
  const [showAssign,       setShowAssign]       = useState(false);
  const [showPrevious,     setShowPrevious]     = useState(false);

  // Detail - history / progress filters
  const [scopeFilter,   setScopeFilter]   = useState('active');
  const [periodFilter,  setPeriodFilter]  = useState('all');
  const [refreshingHistory, setRefreshingHistory] = useState(false);

  // List pull-to-refresh
  const [refreshingList, setRefreshingList] = useState(false);

  // Detail - secciones plegables de Info. Todas cerradas al entrar: con el
  // resumen en cada cabecera, la pantalla ya se lee sin abrir ninguna.
  const [openSections,  setOpenSections]  = useState({ status: false, personal: false, weight: false, billing: false, connection: false });
  // El campo de etiqueta nueva solo aparece al pedirlo, para que la fila de
  // pills no lleve siempre un input detrás sin usar.
  const [addingTag,     setAddingTag]     = useState(false);

  // Detail - body weight
  const [measureSel,       setMeasureSel]       = useState('bodyWeight');   // C11-02: pastilla elegida en Medidas
  const [showLogMeasures,  setShowLogMeasures]  = useState(false);
  const [showTrackMetrics, setShowTrackMetrics] = useState(false);

  // Detail - alta de cobro (la hoja de la facturación global, con el cliente puesto)
  const [addingBill,  setAddingBill]  = useState(false);

  // Detail - key tab

  // Hoja de entrada a la cuenta — primera visita (mode === null) o al conectar un cliente sin cuenta
  const [showSyncModal, setShowSyncModal] = useState(false);
  const isFirstTimeSync = trainerSync.mode === null;
  // La hoja se abrió para conectar un cliente: al crear la cuenta se sigue con ello.
  const [connectAfterSync, setConnectAfterSync] = useState(false);

  // Client info sheet (⋯ button on card)
  const [infoSheetClientId, setInfoSheetClientId] = useState(null);
  const [actionsClientId,   setActionsClientId]   = useState(null);

  // ── Derived data ───────────────────────────────────────────────────────────

  // Adherence (procedural) per client — drives the card colour + the pills.
  const adherenceByClient = useMemo(() => {
    const out = {};
    Object.values(clients ?? {}).forEach((c) => {
      // Solo su programa activo y sus sesiones libres (T06-free-sessions.md §8).
      // Las libres no necesitan fecha: el cliente solo sube las de después de
      // conectarse (`scopeFilterForUpload`).
      const sessions = entriesForProgram(clientLogs[c.id], programs[c.activeProgramId]);
      const target   = weeklyTarget(programs[c.activeProgramId], c);
      // `pct` viaja pegado al estado porque la tarjeta ya recibe este objeto:
      // añadirlo aquí sale gratis y evita un segundo prop por cliente.
      out[c.id] = {
        ...computeAdherence({ sessions, perWeek: target, manualStatus: c.status ?? 'active' }),
        pct: adherencePct({ sessions, perWeek: target }),
      };
    });
    return out;
  }, [clients, programs, clientLogs]);

  // Mejora global de cada cliente en sus últimas 8 semanas (C08 §5.1): la misma
  // cuenta que su pestaña de progreso, recortada antes de llamarla porque es una
  // regresión por ejercicio. Solo entradas con ejercicios (las de bloques
  // sueltos no tienen de qué tirar).
  // ponytail: el reloj se fija al montar; la ventana de 8 semanas no necesita más precisión.
  const [mountedAt] = useState(() => Date.now());
  const improvementByClient = useMemo(() => {
    const since = mountedAt - 56 * 86_400_000;
    const out = {};
    Object.values(clients ?? {}).forEach((c) => {
      const log = (clientLogs[c.id] ?? []).filter((e) => e.timestamp >= since && Array.isArray(e.exercises));
      out[c.id] = log.length >= 2 ? computeOverallImprovement(log, allExercises) : null;
    });
    return out;
  }, [clients, clientLogs, allExercises, mountedAt]);

  // Lente de las tarjetas de arriba (§5.2): null · 'adh' · 'imp'. No se guarda.
  const [lens, setLens] = useState(null);
  const [flash, setFlash] = useState(0);

  // Orden elegido (C08 §6): se guarda en el perfil, así que sobrevive a salir
  // de la pantalla y a cerrar la app.
  const setProfile  = useStore((s) => s.setProfile);
  const order       = useMemo(() => ({ ...DEFAULT_CLIENTS_ORDER, ...(profile.clientsOrder ?? {}) }), [profile.clientsOrder]);
  const setOrder    = (patch) => setProfile({ clientsOrder: { ...order, ...patch } });
  const [showSortSheet, setShowSortSheet] = useState(false);
  // Modo «Reordenar»: `draft` es el orden que se ve mientras se arrastra; «Listo»
  // lo guarda.
  const [editing, setEditing] = useState(false);
  const [draft, setDraft]     = useState([]);
  const reorderScrollRef      = useAnimatedRef();
  const lastTsByClient = useMemo(() => {
    const out = {};
    Object.entries(clientLogs ?? {}).forEach(([id, log]) => {
      out[id] = log?.length ? Math.max(...log.map((e) => e.timestamp ?? 0)) : 0;
    });
    return out;
  }, [clientLogs]);

  // ── Entreno de un cliente sin app (C05-trainer-logging.md §3.7) ──
  const activeForClient  = useStore((s) => s.activeSession.forClient);
  const activeTemplateId = useStore((s) => s.activeSession.templateId);
  const startSession     = useStore((s) => s.startSession);

  // «Empezar sesión B» de la pulsación larga: la que toca, contra SU historial.
  const actionsStart = (() => {
    const c       = actionsClientId ? clients[actionsClientId] : null;
    const program = c && linkFor(c) === 'none' && !readOnlyOf(c) ? programs[c.activeProgramId] : null;
    if (!program) return null;
    const days   = stageDaysAt(program, stageStatus(program, athleteProgress(program, c)).stageIdx);
    const heroId = sessionPlan({
      days: days.map((d) => ({ templateId: d.sessionTemplateId, label: d.label })),
      log:  clientLogs[c.id] ?? [],
      t,
      order: program.sessionOrder,
    }).heroTemplateId;
    if (!heroId) return null;
    const go = () => startSession(heroId, { forClient: c.id });
    return {
      label:   t('clients.actStartSession', { label: getEffectiveTemplate(heroId)?.label ?? '' }),
      onPress: () => {
        if (activeForClient === c.id && activeTemplateId === heroId) { navigation.navigate('Workout'); return; }
        if (!activeTemplateId) { go(); return; }
        confirmDiscardActive(t, go);
      },
    };
  })();

  // Unreviewed sessions per client (remote count minus what the trainer last saw).
  const unreviewedByClient = useMemo(() => {
    const out = {};
    Object.values(clients ?? {}).forEach((c) => {
      out[c.id] = Math.max(0, (c.remoteSessionsCount ?? 0) - (trainerSync.lastSeenSessionsCount?.[c.id] ?? 0));
    });
    return out;
  }, [clients, trainerSync.lastSeenSessionsCount]);

  // Clients with unsent uploads (program changes and/or next-session prescriptions).
  // Solo los que tienen app: al invitado se le sube solo y al que no tiene no
  // se le manda nada.
  const pendingClients = useMemo(
    () => Object.values(clients ?? {}).filter((c) => linkFor(c) === 'linked' && (c.programDirty || c.overridesDirty) && !isFrozen(c.id)),
    [clients, linkFor, isFrozen],
  );
  const [sendingAll, setSendingAll] = useState(false);

  async function sendAllPending() {
    if (sendingAll || !pendingClients.length) return;
    setSendingAll(true);
    const offline = useStore.getState().ui.online === false;
    const { ok, fail } = await sendAll();
    setSendingAll(false);
    if (offline) return showToast(t('sync.offlineQueued'), 2400, 'neutral');
    showToast(
      fail === 0 ? t('clients.sendAllDone') : t('clients.sendAllPartial', { ok, fail }),
      2400, fail === 0 ? 'success' : 'error',
    );
  }

  const clientList = useMemo(() => {
    let list = filterBySearch(Object.values(clients ?? {}), search, (c) => c.name);

    return list
      .filter((c) => {
        const s = c.status ?? 'active';
        if (statusFilter === 'active')   return s !== 'inactive';
        if (statusFilter === 'inactive') return s === 'inactive';
        return true;
      })
      .filter((c) => tagFilter.length === 0 || tagFilter.some((t) => (c.tags ?? []).includes(t)));
  }, [clients, search, statusFilter, tagFilter]);

  // Los congelados, al final y bajo su propio título (M01 §4.5): no se mezclan
  // con los que llevas. Mismo orden dentro de cada grupo.
  // La lista va en bloques agrupados (C08 §4.1): los que llevas (también los que
  // esperan código: si no, el recién creado no se ve, §4.6); una fila que pliega
  // a los que están en pausa o inactivos; y los congelados al final y bajo su
  // propio título (M01 §4.5). Mismo orden dentro de cada uno.
  const [foldOpen, setFoldOpen] = useState(false);
  const parts = useMemo(() => {
    const main = [], folded = [], cold = [];
    clientList.forEach((c) => {
      if (isFrozen(c.id)) cold.push(c);
      else if ((c.status ?? 'active') !== 'active') folded.push(c);
      else main.push(c);
    });
    return { main, folded, cold };
  }, [clientList, isFrozen]);

  // Las tres tarjetas cuentan a los de la lista principal (§5.1): ni plegados
  // ni congelados.
  const summary = useMemo(() => {
    const avg = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
    const withProgram = parts.main.filter((c) => programs[c.activeProgramId]);
    return {
      needs: parts.main.filter((c) => clientAvisos({
        client: c, program: programs[c.activeProgramId], linked: linkFor(c) === 'linked',
        inProgress: activeForClient === c.id, adherence: adherenceByClient[c.id], readOnly: readOnlyOf(c),
      }).length > 0).length,
      adh: avg(withProgram
        .filter((c) => adherenceByClient[c.id]?.status !== STATUS.MUTED && adherenceByClient[c.id]?.pct != null)
        .map((c) => adherenceByClient[c.id].pct)),
      imp: avg(withProgram.map((c) => improvementByClient[c.id]).filter((v) => v != null)),
    };
  }, [parts, programs, linkFor, readOnlyOf, activeForClient, adherenceByClient, improvementByClient]);

  const listData = useMemo(() => {
    // Orden (§6.2): la lista principal con la lente y «Lo pendiente, arriba»; los
    // plegados y los congelados, solo por el criterio.
    const lastTsOf = (c) => lastTsByClient[c.id];
    const metricOf = lens === 'adh' ? (c) => (programs[c.activeProgramId] ? adherenceByClient[c.id]?.pct ?? null : null)
                   : lens === 'imp' ? (c) => (programs[c.activeProgramId] ? improvementByClient[c.id] ?? null : null)
                   : undefined;
    const rankOf = (c) => {
      const linked = linkFor(c) === 'linked';
      const first  = clientAvisos({
        client: c, program: programs[c.activeProgramId], linked,
        inProgress: activeForClient === c.id, adherence: adherenceByClient[c.id], readOnly: readOnlyOf(c),
      })[0];
      if (first) return AVISO_RANK.indexOf(first);
      return linked && (unreviewedByClient[c.id] ?? 0) > 0 ? 50 : 99;
    };
    const plain  = { by: order.by, manual: order.manual, needsFirst: false, lastTsOf };
    const main   = orderClients(parts.main, { ...plain, needsFirst: order.needsFirst, lens, metricOf, rankOf });
    const folded = orderClients(parts.folded, plain);
    const cold   = orderClients(parts.cold, plain);
    const items = main.map((c) => ({ key: c.id, kind: 'client', client: c, block: 'main' }));
    if (folded.length) {
      items.push({ key: '__fold', kind: 'fold', block: 'fold', names: folded.map((c) => c.name.split(' ')[0]) });
      if (foldOpen) folded.forEach((c) => items.push({ key: c.id, kind: 'client', client: c, block: 'fold', dimmed: true }));
    }
    if (cold.length) {
      items.push({ key: '__frozen', kind: 'section', count: cold.length });
      cold.forEach((c) => items.push({ key: c.id, kind: 'client', client: c, block: 'cold' }));
    }
    return items;
  }, [parts, foldOpen, lens, order, programs, adherenceByClient, improvementByClient, lastTsByClient,
      linkFor, readOnlyOf, activeForClient, unreviewedByClient]);

  // Reordenar a mano: se parte del orden a mano puro de la lista principal.
  function startReorder() {
    setShowSortSheet(false);
    setLens(null);
    setDraft(orderClients(parts.main, { by: 'manual', manual: order.manual, needsFirst: false }).map((c) => c.id));
    setEditing(true);
  }
  function finishReorder() {
    // Los que no se ven ahora (filtrados, plegados) conservan su sitio detrás.
    setOrder({ manual: [...draft, ...order.manual.filter((id) => !draft.includes(id))] });
    setEditing(false);
  }

  // tagRegistry is the source of truth — no useMemo needed
  const allTags = tagRegistry;

  const selectedClient = selectedClientId ? clients?.[selectedClientId] : null;
  // El cliente abierto, congelado (M01 §4.5): sus acciones llevan PRO.
  const detailLock = selectedClientId ? gates.client(selectedClientId) : null;
  const connectLock = selectedClientId ? gates.connect(selectedClientId) : null;

  // Derivada, no guardada: no puede contener ids muertos porque no contiene
  // ids. De ahí que se fuera el `filter(Boolean)` que había aquí.
  const clientPrograms = useMemo(
    () => (selectedClientId ? programsOf(programs, selectedClientId) : []),
    [selectedClientId, programs],
  );

  const allClientTemplateIds = useMemo(() => {
    return new Set(clientPrograms.flatMap((p) => allProgramDays(p).map((d) => d.sessionTemplateId)));
  }, [clientPrograms]);

  const activeClientTemplateIds = useMemo(() => {
    if (!selectedClient?.activeProgramId) return new Set();
    const activeProg = programs[selectedClient.activeProgramId];
    if (!activeProg) return new Set();
    return new Set(allProgramDays(activeProg).map((d) => d.sessionTemplateId));
  }, [selectedClient, programs]);

  // All sessions for this client (no scope/period filter) — for ProgressTab.
  // Comes straight from the client's separated log, so it also includes
  // free sessions that template filtering used to hide.
  const clientBaseLog = useMemo(() => {
    return selectedClientId ? (clientLogs[selectedClientId] ?? []) : [];
  }, [clientLogs, selectedClientId]);

  // ── Los 3 datos de la tarjeta de programa ──────────────────────────────────
  // Adherencia: sesiones hechas vs esperadas en las últimas 4 semanas. Ya viene
  // calculada con el resto del estado (`adherenceByClient`), que es la misma
  // cuenta sobre el mismo log — antes se hacía dos veces.
  const clientAdherencePct = adherenceByClient[selectedClientId]?.pct ?? null;

  // Peso del cliente para las dos cifras de carga y para la pestaña Progresión:
  // el último de su historial de peso (ordenado por fecha), en kg.
  const clientBodyWeight = useMemo(() => {
    const w = Number(selectedClient?.bodyWeight?.at(-1)?.weight);
    return Number.isFinite(w) && w > 0 ? w : null;
  }, [selectedClient]);

  // Carga media: la MISMA cifra que la tarjeta CARGA de Progresión › Carga
  // (`loadSummary`: interna si hay sRPE, externa si no, con peso corporal y
  // acabando ayer si hoy no ha entrenado). Con menos de dos semanas de
  // historial no hay contra qué comparar.
  const clientLoadPct = useMemo(() => {
    if (!selectedClientId || clientBaseLog.length < 2) return null;
    const { days, vs28 } = loadSummary(clientBaseLog, allExercises, { fallbackBodyWeight: clientBodyWeight });
    return days.length < 14 ? null : vs28;
  }, [clientBaseLog, allExercises, selectedClientId, clientBodyWeight]);

  // ── Resúmenes de las cabeceras de Info ─────────────────────────────────────
  // Se entra a Info con todo cerrado, así que cada cabecera tiene que contar su
  // sección de un vistazo. Todo sale de datos ya guardados; va en un memo
  // porque el del peso mira el reloj, y eso no puede pasar en cada render.
  const infoSummaries = useMemo(() => {
    if (!selectedClient) return {};
    const status  = selectedClient.status ?? 'active';
    const tagged  = (selectedClient.tags ?? []).length;
    const weights = selectedClient.bodyWeight ?? [];       // ordenado por fecha
    const lastW   = weights[weights.length - 1];
    const bills   = selectedClient.billing ?? [];
    const pending = bills.reduce((a, b) => a + (b.status === 'paid' ? 0 : (b.amount ?? 0)), 0);

    // Medidas (C11-02): el último peso y la última de la primera medida que se sigue, y cuándo.
    let weight = null;
    const firstId  = (selectedClient.metricIds ?? []).find((id) => metricDefs[id]);
    const lastM    = firstId ? [...(selectedClient.measures ?? [])].reverse().find((r) => r.values?.[firstId] != null) : null;
    const lastDate = [lastW?.date, lastM?.date].filter(Boolean).sort().at(-1);
    if (lastDate) {
      const days = daysSinceIso(lastDate);
      const when = days == null ? null
        : days === 0 ? t('dayCard.today')
        : days === 1 ? t('dayCard.yesterday')
        : t('dayCard.daysAgo', { count: days });
      const unitOf = (u) => displayUnit(u, wIsLb);
      weight = [
        lastW && `${toDisplayValue(lastW.weight, 'kg', wIsLb)} ${unitOf('kg')}`,
        lastM && `${metricName(metricDefs[firstId], t).toLowerCase()} ${toDisplayValue(lastM.values[firstId], metricDefs[firstId].unit, wIsLb)} ${unitOf(metricDefs[firstId].unit)}`,
        when,
      ].filter(Boolean).join(' · ');
    }

    const full = linkOf(selectedClient, trainerSync.userId);
    return {
      status: [
        t(`clients.status${status === 'paused' ? 'Paused' : status === 'inactive' ? 'Inactive' : 'Active'}`),
        tagged ? t('clients.filterTagsCount', { count: tagged }) : null,
      ].filter(Boolean).join(' · '),
      statusTone: status === 'active' ? 'green' : status === 'paused' ? 'orange' : null,
      personal:   selectedClient.fullName || selectedClient.phone || selectedClient.email || null,
      weight,
      billing:     bills.length === 0 ? null
        : pending > 0 ? `${pending.toFixed(2)}€ ${t('clients.pendingLabel').toLowerCase()}`
        : t('clients.info.upToDate'),
      billingTone: pending > 0 ? 'orange' : null,
      // «De otra cuenta» y «se fue» se dicen: parecían «sin app» y «esperando» (C09 §3.4).
      connection:     t(`clients.info.link_${full === 'otherAccount' ? 'orphan' : full === 'left' ? 'left' : linkFor(selectedClient)}`),
      connectionTone: full === 'otherAccount' || full === 'left' ? 'orange' : { none: null, invited: 'orange', linked: 'green' }[linkFor(selectedClient)],
    };
  }, [selectedClient, t, linkFor, trainerSync.userId, metricDefs, wIsLb]);

  const filteredLog = useMemo(() => {
    // «Programa actual»: sus sesiones y las libres que sustituyen a una
    // (T06-free-sessions.md §8). Antes entraban TODAS las libres (bug 14); desde
    // que existe «Cuenta como», las demás se ven en «Todo», no aquí.
    let log = scopeFilter === 'active'
      ? clientBaseLog.filter((e) => activeClientTemplateIds.has(programTemplateOf(e)))
      : clientBaseLog;
    if (periodFilter !== 'all') {
      const days = periodFilter === '7d' ? 7 : 30;
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      log = log.filter((e) => e.timestamp >= cutoff);
    }
    return [...log].sort((a, b) => b.timestamp - a.timestamp);
  }, [clientBaseLog, scopeFilter, periodFilter, activeClientTemplateIds]);

  // Delta de tonelaje por sesión — sobre el log completo del cliente, no sobre
  // `filteredLog`: el filtro de periodo no debe cambiar contra qué se compara.
  const clientDeltas = useMemo(() => volumeDeltas(clientBaseLog, { allExercises, fallbackBodyWeight: clientBodyWeight }), [clientBaseLog, allExercises, clientBodyWeight]);

  const exercisesWithLogs = useMemo(() => {
    return [...new Set(
      filteredLog.flatMap((log) =>
        log.exercises
          .filter((e) => e.sets.some((s) => s.done || s.weight || s.reps || s.time))
          .map((e) => e.exerciseId)
      )
    )];
  }, [filteredLog]);

  // ── Tab press → reset to list ──────────────────────────────────────────────

  useEffect(() => {
    const unsub = navigation.addListener('tabPress', () => {
      setView('list');
      setSelectedClientId(null);
    });
    return unsub;
  }, [navigation]);

  // La ficha es un estado de esta pantalla, no una pantalla apilada: sin esto,
  // el «atrás» de Android salta al historial de pestañas y acaba en Inicio.
  useFocusEffect(useCallback(() => {
    if (view !== 'detail') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setView('list');
      return true;
    });
    return () => sub.remove();
  }, [view]));

  // ── Primera visita sin cuenta: un aviso, no la hoja entera ────────────────
  // Quien lleva clientes sin app (o acaba el onboarding con «le apuntas tú») no
  // necesita la cuenta: se le cuenta para qué sirve y la crea si quiere.
  // «Ahora no» es elegir «sin cuenta» y no vuelve a salir solo; cerrarlo sin
  // contestar, sí.

  useEffect(() => {
    if (trainerSync.mode !== null) return;
    showDialog(t('sync.createTitle'), t('sync.firstLead'), [
      { text: t('sync.notNow'), style: 'cancel', onPress: () => useStore.getState().leaveTrainerAccount() },
      { text: t('sync.firstCreate'), onPress: () => setShowSyncModal(true) },
    ]);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Auto-fetch slot session counts on mount ─────────────────────────────────

  useEffect(() => {
    if (trainerSync.mode && trainerSync.mode !== 'offline' && trainerSync.userId) {
      refreshTrainerSlots().catch(() => {});
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Y al volver a la pestaña: sin esto, quien canjeaba el código con la app
  // abierta no se veía hasta reiniciarla. `refreshTrainerSlots` ya tiene su
  // propio cerrojo, así que un foco seguido de otro no duplica nada.
  useFocusEffect(useCallback(() => {
    if (trainerSync.mode && trainerSync.mode !== 'offline' && trainerSync.userId) {
      refreshTrainerSlots().catch(() => {});
    }
  }, [trainerSync.mode, trainerSync.userId, refreshTrainerSlots]));

  // ── Badge count helper ──────────────────────────────────────────────────────

  function getNewSessionsCount(clientId) {
    const remote   = clients[clientId]?.remoteSessionsCount ?? 0;
    const lastSeen = trainerSync.lastSeenSessionsCount?.[clientId] ?? 0;
    return Math.max(0, remote - lastSeen);
  }

  // ── Handlers ───────────────────────────────────────────────────────────────

  function handleSelectClient(clientId) {
    // ¿Ha canjeado ya el código? Se mira al abrir su ficha (C28 §4.0.4).
    if (linkFor(clients[clientId]) === 'invited') refreshTrainerSlots().catch(() => {});
    setSelectedClientId(clientId);
    setActiveTab('programs');
    setScopeFilter('active');
    setPeriodFilter('all');
    setOpenSections({ status: false, personal: true, weight: false, billing: false });
    setView('detail');
  }

  function handleSelectClientInfo(clientId) {
    setSelectedClientId(clientId);
    setActiveTab('info');
    setScopeFilter('active');
    setPeriodFilter('all');
    setOpenSections({ status: false, personal: true, weight: false, billing: false });
    setView('detail');
  }

  /** Abre el detalle de un cliente en la pestaña que lee su historial. */
  function openClientHistoryTab(clientId, tab) {
    setSelectedClientId(clientId);
    setActiveTab(tab);
    setScopeFilter('active');
    setPeriodFilter('all');
    setOpenSections({ status: false, personal: true, weight: false, billing: false });
    setView('detail');
  }

  // Abrir la ficha —por la tarjeta, por un atajo o cambiando de pestaña— baja
  // el historial del cliente, y el hero de Programas enseña así su etapa real.
  // Las sesiones "sin revisar" viven en el slot, no en `clientLogs`: se marcan
  // como vistas solo al mirar Historial o Progreso y DESPUÉS de bajarlas — si la
  // descarga falla, el aviso tiene que seguir ahí (C04-qa-sep-conexion.md §4).
  // ponytail: una descarga por cambio de pestaña; cachear por cliente si se nota.
  const detailSyncSlot = view === 'detail' && trainerSync.mode && trainerSync.mode !== 'offline'
    ? clients[selectedClientId]?.slotId : null;
  useEffect(() => {
    if (!detailSyncSlot) return;
    let cancelled = false;
    downloadClientHistory(selectedClientId)
      .then(() => {
        if (!cancelled && (activeTab === 'history' || activeTab === 'progress')) {
          markHistoryViewed(selectedClientId);
        }
      })
      .catch(() => {}); // silencioso: lo ya cargado sigue valiendo y el aviso se queda
    return () => { cancelled = true; };
  }, [detailSyncSlot, selectedClientId, activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSelectClientProgress(clientId) {
    openClientHistoryTab(clientId, 'progress');
  }

  /**
   * Abre la etapa `stageIdx` del programa activo del cliente y se la envía.
   * La usan la tarjeta de la lista y el hero del detalle — vive aquí para que
   * las dos compartan el rollback de abajo.
   */
  async function unlockClientStage(clientId, stageIdx) {
    const programId = clients[clientId]?.activeProgramId;
    const stage     = programId ? programs[programId]?.stages?.[stageIdx] : null;
    if (!stage) return;
    updateStage(programId, stageIdx, { locked: false });
    try {
      await uploadProgramToClient(clientId, programId);
      showToast(t('clients.toastStageUnlocked', { name: stage.name }), 2600, 'success');
    } catch (err) {
      // Sin conexión queda abierta y en cola: sale sola al volver (U15-01).
      // Cualquier otro fallo la vuelve a cerrar: el cliente sigue viéndola
      // bloqueada, y dejarla abierta aquí borraría el aviso que recuerda que ese
      // cliente está parado.
      if (!isNetworkError(err)) updateStage(programId, stageIdx, { locked: true });
      const f = sendFailure(err, t, 'clients.programUploadError');
      showToast(f.msg, 3000, f.type);
    }
  }

  async function handleRefreshList() {
    setRefreshingList(true);
    try {
      await refreshTrainerSlots();
    } catch {
      // silent — badge state is best-effort
    } finally {
      setRefreshingList(false);
    }
  }

  function handleSelectClientHistory(clientId) {
    openClientHistoryTab(clientId, 'history');
  }

  // Sin nube no se pregunta: todos son «sin app» (C28 §4.0.2, decisión 6).
  const askClientMode = !!trainerSync.mode && trainerSync.mode !== 'offline';
  const canCreateClient = !!newClientName.trim() && (!askClientMode || newClientMode != null);

  async function handleCreateClient() {
    if (!canCreateClient) return;
    const name = newClientName.trim();
    const withApp = askClientMode && newClientMode === 'app';
    setShowNewClient(false);
    // Si el plan gratis lo para, el nombre se queda escrito para la próxima.
    if (!(await createClient(name, { withApp }))) return;
    setNewClientName('');
    setNewClientMode(null);
  }

  function handleDeleteClient(clientId) {
    showDialog(
      t('clients.deleteClientTitle'),
      t('clients.deleteClientConfirm'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('common.delete'), style: 'destructive', onPress: () => {
          deleteClient(clientId, { undo: true });
          if (selectedClientId === clientId) { setSelectedClientId(null); setView('list'); }
        }},
      ]
    );
  }

  // The model keeps exactly one active program per client: assigning a new one
  // replaces and archives the current. The sheet says so before anything is
  // chosen (`clients.assign.replaces`), so none of these asks again.
  function handleAssignBlank(programName, numSessions, durationWeeks) {
    if (!selectedClientId) return;
    setShowAssign(false);
    const newId = createProgramForClient(selectedClientId, numSessions, programName, durationWeeks);
    if (newId) setClientActiveProgram(selectedClientId, newId);
  }

  // Plantilla o programa de otro cliente: la misma copia.
  function handleAssignCopy(sourceId, customName) {
    if (!selectedClientId) return;
    setShowAssign(false);
    const srcName = programs[sourceId]?.name ?? t('clients.programFallback');
    const newId = cloneProgramFromTemplate(sourceId, {
      owner: selectedClientId,
      name: customName.trim() || srcName,
    });
    if (newId) setClientActiveProgram(selectedClientId, newId);
  }

  // Copia suelta como plantilla: con `kind: 'template'` no abre el editor ni toca ningún programa activo.
  function saveAsTemplate(program) {
    if (cloneProgramFromTemplate(program.id, { kind: 'template', name: program.name })) {
      showToast(t('clients.toastSavedTemplate'));
    }
  }

  function handleAssignFile(data, withHistory) {
    if (!selectedClientId) return;
    setShowAssign(false);
    importForClient(selectedClientId, data, withHistory ? 'replace_log' : 'replace');
  }

  // «Desde archivo» de la hoja de asignar: sin programa dentro no hay nada que asignar.
  // Diálogo y no toast: el toast se pinta debajo del `Modal` de la hoja abierta.
  async function pickAssignFile() {
    const picked = await pickImportFile(t);
    if (picked && !picked.data.program) {
      showDialog(t('errors.invalidFile'), t('clients.assign.noProgramInFile'));
      return null;
    }
    return picked;
  }

  // ··· → «Importar historial»: solo añade entrenos, no toca el programa.
  async function handleImportHistory() {
    const picked = await pickImportFile(t);
    if (picked) importForClient(selectedClientId, picked.data, 'merge_log');
  }

  async function handleRefreshHistory() {
    if (!selectedClientId || refreshingHistory) return;
    setRefreshingHistory(true);
    try {
      const { merged } = await downloadClientHistory(selectedClientId);
      markHistoryViewed(selectedClientId);
      showToast(merged > 0 ? t('clients.historyNew', { count: merged }) : t('clients.historyUpToDate'), 2200, 'success');
    } catch (err) {
      console.warn('[downloadClientHistory]', err);
      showToast(t('clients.errorUpdateHistory'), 2200, 'error');
    } finally {
      setRefreshingHistory(false);
    }
  }

  function getExerciseLogs(exerciseId) {
    return filteredLog
      .filter((log) => log.exercises.some((e) =>
        e.exerciseId === exerciseId && e.sets.some((s) => s.done || s.weight || s.reps || s.time)
      ))
      .slice(-12)
      .map((log) => ({ timestamp: log.timestamp, exercise: log.exercises.find((e) => e.exerciseId === exerciseId) }));
  }

  // Crear etiqueta y asignarla de una vez: se crea desde la ficha del cliente
  // al que se le va a poner, así que quedarse sin asignar nunca es lo que se
  // quería. Estaba duplicada en el `onSubmitEditing` y en el botón.
  function handleCreateTag() {
    const name = newTag.trim();
    setNewTag('');
    setAddingTag(false);
    if (!name || allTags.some((tag) => tag.name.toLowerCase() === name.toLowerCase())) return;
    const newId = createTag(name);
    updateClientInfo(selectedClientId, { tags: [...(selectedClient?.tags ?? []), newId] });
  }

  // ── Recorridos de la primera vez (U17-04 §6) ──
  // La lista (cabecera, primera tarjeta, ejemplo de estados) y la ficha del cliente
  // (pestañas, programa, próxima sesión) viven en esta pantalla, cada una con su
  // id. Con una hoja abierta no salen (regla 7). Sin clientes, no hay tarjeta que
  // señalar y el segundo paso se omite.
  const hdrRef        = useRef(null);
  const firstCardRef  = useRef(null);
  const tabsRef       = useRef(null);
  const programRef    = useRef(null);
  const nextRef       = useRef(null);
  const detailScroll  = useRef(null);
  const firstKey      = listData.find((i) => i.kind === 'client')?.key;
  const tourText      = (key) => t(`tour.${key}`, { returnObjects: true });
  const listCovered   = showNewClient || showFilterSheet || showSortSheet || !!actionsClientId
    || showFreeChoice || editing || !!infoSheetClientId || showSyncModal || moveToApp;
  const listSteps = view !== 'list' || listCovered ? [] : [
    { ref: hdrRef, ...tourText('clients.header') },
    ...(clientList.length > 0 ? [{ ref: firstCardRef, ...tourText('clients.cards') }] : []),
    { figure: <ClientStatesExample />, ...tourText('clients.states') },
  ];
  const openListTour = useScreenTour('tour.clients', listSteps);
  const detailProgram = selectedClient ? programs[selectedClient.activeProgramId] : null;
  const detailLink    = selectedClient ? linkFor(selectedClient) : null;
  const detailCovered = showAssign || showPrevious || addingBill || showLogMeasures || showTrackMetrics || showSyncModal || moveToApp || showFreeChoice;
  const detailSteps = view !== 'detail' || !selectedClient || detailCovered ? [] : [
    { ref: tabsRef, ...tourText('client.tabs') },
    ...(activeTab === 'programs' && detailProgram && !readOnlyOf(selectedClient) ? [
      { ref: programRef, scrollRef: detailScroll, ...tourText('client.program') },
      { ref: nextRef, scrollRef: detailScroll, ...tourText(detailLink === 'none' ? 'client.sessions' : 'client.next') },
    ] : []),
  ];
  const openDetailTour = useScreenTour('tour.client', detailSteps);

  // ── PRO gate ───────────────────────────────────────────────────────────────

  // ── Client detail ──────────────────────────────────────────────────────────

  if (view === 'detail' && selectedClient) {
    const TABS = [
      { id: 'programs', label: t('clients.tabs.programs') },
      { id: 'history',  label: t('clients.tabs.history')  },
      { id: 'progress', label: t('clients.tabs.progress') },
      { id: 'info',     label: t('clients.tabs.info')     },
    ];
    // Línea de estado bajo el nombre: la semana en curso + cuándo entrenó por
    // última vez. Sin puntos — los de la etapa viven en la tarjeta de programa y
    // miden otra cosa (sus semanas, no los entrenos de esta).
    // `daysSince` ya lo calcula `computeAdherence` dentro de su memo, así que
    // aquí no hace falta volver a mirar el reloj durante el render.
    const d = adherenceByClient[selectedClientId]?.daysSince;
    const detailLastStr = d == null ? null
      : d === 0 ? t('dayCard.today')
      : d === 1 ? t('dayCard.yesterday')
      : t('dayCard.daysAgo', { count: d });
    // De otra cuenta (N-19): lo editable se ve pero no responde (y el store tampoco lo guarda).
    const readOnly = readOnlyOf(selectedClient);
    const lockIf   = { pointerEvents: readOnly ? 'none' : 'auto', style: readOnly ? styles.readOnlyDim : null };
    const PERIOD_OPTIONS = [
      { id: '7d',  label: t('clients.period.7d') },
      { id: '30d', label: t('clients.period.30d') },
      { id: 'all', label: t('clients.period.all') },
    ];

    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <AppHeader onHelp={detailSteps.length ? openDetailTour : undefined} />
        <OfflineBanner />

        {/* Sin banda: cabecera, pestañas y contenido van los tres sobre `bg`.
            Lo que distingue estas pestañas de los controles segmentados que
            filtran dentro de cada tab ya no es el fondo sobre el que flotan sino
            el color del highlight — la píldora lima es siempre el filtro
            (docs/specs/U02-home-sessions.md §4.6). */}
        {/* ‹ · nombre · última actividad, todo en una línea */}
        <View style={styles.detailHeader}>
          <TouchableOpacity onPress={() => setView('list')} hitSlop={12} style={styles.backBtn}>
            <Text style={styles.backIcon}>‹</Text>
          </TouchableOpacity>
          <Text style={styles.detailName} numberOfLines={1}>{selectedClient.name}</Text>
          {detailLastStr && <Text style={styles.detailLast}>{detailLastStr}</Text>}
        </View>
        {readOnly && <Text style={[styles.codeExplain, styles.readOnlyNote]}>{t('clients.otherAccountNote')}</Text>}

        <View ref={tabsRef} collapsable={false} style={styles.detailTabs}>
          <TabBar options={TABS} value={activeTab} onChange={setActiveTab} />
        </View>
        {/* Velo bajo las pestañas: al desplazar, las tarjetas se funden en vez
            de tocar el control. Es una caja de alto 0 justo DESPUÉS de las
            pestañas y el velo cuelga de ella hacia abajo, sobre el contenido
            (con `top: '100%'` dentro de las pestañas acababa encima de ellas).
            Mide el margen de arriba del contenido de cada pestaña, así que en
            reposo no tapa nada. */}
        <View pointerEvents="none" style={styles.detailTabsScrim}>
          <NavScrim edge="top" fade={spacing.lg} />
        </View>

        {/* ── Tab: Programas ── */}
        {activeTab === 'programs' && (() => {
          const activeProgram    = clientPrograms.find((p) => p.id === selectedClient.activeProgramId) ?? null;
          const previousPrograms = clientPrograms.filter((p) => p.id !== selectedClient.activeProgramId);
          const syncEnabled      = trainerSync.mode !== 'offline' && trainerSync.mode !== null && selectedClient.slotId;

          const uploadProgram = async (programId) => {
            try {
              await uploadProgramToClient(selectedClientId, programId);
              showToast(t('clients.programSent'), 2200, 'success');
            } catch (err) {
              const f = sendFailure(err, t, 'clients.programUploadError');
              showToast(f.msg, 3000, f.type);
            }
          };
          // Abrir la etapa y enviarla en un solo toque: un desbloqueo que se
          // queda sin enviar no desbloquea nada. Arrastra las ediciones que
          // hubiera pendientes en ese programa, igual que "Enviar programa".
          const unlockStage = (stageIdx) => unlockClientStage(selectedClientId, stageIdx);
          const confirmDelete = (program) => showDialog(
            t('clients.deleteProgramTitle'),
            t('clients.deleteProgramConfirm', { name: program.name }),
            [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('clients.menuDelete'), style: 'destructive', onPress: () => deleteProgram(program.id, false) },
            ],
          );
          // Reactivating an archived program replaces the active one (the model
          // keeps exactly one active) — confirm before the swap.
          const reactivate = (program) => showDialog(
            t('clients.reactivateTitle'),
            t('clients.reactivateConfirm', { name: program.name }),
            [
              { text: t('common.cancel'), style: 'cancel' },
              { text: t('clients.menuReactivate'), onPress: async () => {
                  setClientActiveProgram(selectedClientId, program.id);
                  if (syncEnabled) await uploadProgram(program.id);
                } },
            ],
          );

          return (
            <ScrollView ref={detailScroll} {...fold.scrollProps} contentContainerStyle={[styles.programTabContent, { paddingBottom: insets.bottom + spacing.xxl }]}>
              {/* Invitado: lo primero es que canjee el código. Se retira sola
                  cuando lo hace, y el código queda en Info (C28 §4.0.6). */}
              {linkFor(selectedClient) === 'invited' && (
                <View style={{ marginBottom: spacing.md }}>
                  <ClientCodeBlock
                    client={selectedClient}
                    link="invited"
                    hasProgram={!!activeProgram}
                    showToast={showToast}
                  />
                </View>
              )}

              {activeProgram ? (
                <AssignedProgramCard
                  locked={!!detailLock}
                  templateLocked={!!gates.newProgramTemplate}
                  program={activeProgram}
                  getEffectiveTemplate={getEffectiveTemplate}
                  allExercises={allExercises}
                  adherence={adherenceByClient[selectedClientId]}
                  adherence4w={clientAdherencePct}
                  loadPct={clientLoadPct}
                  dirty={selectedClient.programDirty ?? false}
                  client={selectedClient}
                  link={linkFor(selectedClient)}
                  log={clientBaseLog}
                  archivedCount={previousPrograms.length}
                  readOnly={readOnly}
                  onView={() => setPrintingProgram(activeProgram.id)}
                  onEdit={readOnly ? undefined : gate(detailLock, () => setEditingProgram(activeProgram.id))}
                  // Solo con app: al invitado se le sube solo, y durante esa
                  // subida el aviso naranja asomaba (C28 §4.0.4).
                  onUpload={syncEnabled && linkFor(selectedClient) === 'linked' ? gate(detailLock, () => uploadProgram(activeProgram.id)) : undefined}
                  onPrescribe={gate(detailLock, () => navigation.navigate('NextSession', { clientId: selectedClientId }))}
                  onShare={() => shareSpecificProgram(activeProgram.id, true)}
                  onExport={() => exportSpecificProgram(activeProgram.id, true)}
                  // Como `onShowArchived`: el segundo `Modal` espera a que se cierre el menú.
                  onImportHistory={readOnly ? undefined : gate(detailLock, () => setTimeout(handleImportHistory, 250))}
                  onSaveTemplate={gate(gates.newProgramTemplate, () => saveAsTemplate(activeProgram))}
                  onAssign={readOnly ? undefined : gate(detailLock, () => setTimeout(() => setShowAssign(true), 250))}
                  // Archivar deja al cliente sin programa: se avisa antes, como al reactivar.
                  onDeassign={readOnly ? undefined : () => showDialog(
                    t('clients.archiveTitle'),
                    t('clients.archiveConfirm', { name: activeProgram.name }),
                    [
                      { text: t('common.cancel'), style: 'cancel' },
                      { text: t('clients.menuDeassign'), onPress: () => setClientActiveProgram(selectedClientId, null) },
                    ],
                  )}
                  onDelete={() => confirmDelete(activeProgram)}
                  onUnlock={readOnly ? undefined : gate(detailLock, unlockStage)}
                  onPlanStages={readOnly ? undefined : gate(detailLock, () => navigation.navigate('StagePlanner', { programId: activeProgram.id }))}
                  // Dos `Modal` de RN no se relevan bien en el mismo tick: el
                  // segundo se monta mientras el primero aún se está cerrando y
                  // en Android se queda sin presentar. Se abre al terminar.
                  onShowArchived={() => setTimeout(() => setShowPrevious(true), 250)}
                  fold={fold}
                  programRef={programRef}
                  nextRef={nextRef}
                />
              ) : (
                // Un título y la acción principal, en acento. La pista de debajo
                // repetía lo mismo que el título y que el botón.
                <View style={styles.noActiveBox}>
                  <Text style={styles.noActiveTitle}>{t('clients.noActiveProgram')}</Text>
                  {!readOnly && (
                    <TouchableOpacity style={[styles.noActiveBtn, detailLock && styles.noActiveBtnPro]} onPress={gate(detailLock, () => setShowAssign(true))} activeOpacity={0.85}>
                      <Text style={[styles.noActiveBtnText, detailLock && { color: th.colors.text }]}>{t('clients.assignProgram')}</Text>
                      {!!detailLock && <ProBadge />}
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {/* Sus sesiones libres, con y sin programa: una rutina suelta no
                  necesita uno (C06-group-classes.md §4.1, C24). */}
              <ClientFreeSessions client={selectedClient} canStart={linkFor(selectedClient) === 'none' && !readOnly} readOnly={readOnly} log={clientBaseLog} fold={fold} />

              {/* Programas archivados — fuera de la vista, en su propia hoja:
                  se consultan de higos a brevas y aquí solo estorbaban. */}
              <ArchivedProgramsSheet
                visible={showPrevious}
                onClose={() => setShowPrevious(false)}
                programs={previousPrograms}
                log={clientBaseLog}
                emptyText={t('clients.noArchivedPrograms')}
                reactivateLocked={!!detailLock}
                saveTemplateLocked={!!gates.newProgramTemplate}
                onReactivate={readOnly ? undefined : gate(detailLock, reactivate)}
                onView={(p) => setPrintingProgram(p.id)}
                onExport={(p) => exportSpecificProgram(p.id, true)}
                onSaveTemplate={gate(gates.newProgramTemplate, saveAsTemplate)}
                onDelete={readOnly ? undefined : confirmDelete}
              />
              <View style={{ height: fold.pad }} />
            </ScrollView>
          );
        })()}

        {/* ── Tab: Historial ── */}
        {activeTab === 'history' && (
          <ScrollView
            contentContainerStyle={[styles.tabContent, { paddingBottom: insets.bottom + spacing.xxl }]}
            refreshControl={selectedClient?.slotId ? (
              <RefreshControl
                refreshing={refreshingHistory}
                onRefresh={handleRefreshHistory}
                tintColor={th.colors.accent}
                colors={[th.colors.accent]}
              />
            ) : undefined}
          >
            {/* Calendario del cliente: su log entero, no el filtrado de la lista (T11-08). */}
            <LoadCalendar log={clientBaseLog} allExercises={allExercises} fallbackBodyWeight={clientBodyWeight} />

            {/* Filtros — mismo control que el historial propio. Apilados y no en
                una fila: "Todos los programas" y "30 días" no caben a media
                anchura sin truncarse. */}
            <View style={styles.histFilterRow}>
              <SegmentedControl
                options={[
                  { id: 'active', label: t('clients.scope.active') },
                  { id: 'all',    label: t('clients.scope.all')    },
                ]}
                value={scopeFilter}
                onChange={setScopeFilter}
              />
              <SegmentedControl options={PERIOD_OPTIONS} value={periodFilter} onChange={setPeriodFilter} />
            </View>

            {filteredLog.length === 0 ? (
              <Text style={styles.emptyText}>{t('clients.noSessionsFilter')}</Text>
            ) : filteredLog.map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                onDelete={(id) => deleteClientLogEntry(selectedClientId, id)}
                volumeDelta={clientDeltas.get(session.id) ?? null}
              />
            ))}
          </ScrollView>
        )}

        {/* ── Tab: Progresión ── */}
        {activeTab === 'progress' && (
          <ProgressPanel
            baseLog={clientBaseLog}
            programTemplateIds={activeClientTemplateIds}
            allExercises={allExercises}
            fallbackBodyWeight={clientBodyWeight}
            program={programs[selectedClient?.activeProgramId] ?? null}
            client={selectedClient}
            subjectName={selectedClient?.name}
            onRefresh={selectedClient?.slotId ? handleRefreshHistory : undefined}
            refreshing={refreshingHistory}
          />
        )}

        {/* ── Tab: Info ── */}
        {/* Cinco categorías plegables, cada una con su resumen en la cabecera.
            El código de conexión pasa a ser una más: aquí es consulta, no
            trámite — el trámite lo lleva el tab de Programa mientras el cliente
            no ha canjeado el código. */}
        {activeTab === 'info' && (
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <ScrollView
              contentContainerStyle={[styles.infoTabContent, { paddingBottom: insets.bottom + spacing.xxl }]}
              keyboardShouldPersistTaps="handled"
            >
              {/* ── Estado ── */}
              <InfoSection
                title={t('clients.statusLabel')}
                summary={infoSummaries.status}
                tone={infoSummaries.statusTone}
                open={openSections.status}
                onToggle={() => setOpenSections((s) => ({ ...s, status: !s.status }))}
              >
                <View {...lockIf}>
                <View style={styles.stRow}>
                  {[
                    // El activo se tiñe con el 10% de su propio color, no con un
                    // borde. Verde y no acento: es el mismo verde con el que
                    // `adherenceColor` pinta "al día" en la tarjeta de cliente.
                    { id: 'active',   label: t('clients.statusActive'),   color: th.colors.green,  tint: withOpacity(th.colors.green, 0.1) },
                    { id: 'paused',   label: t('clients.statusPaused'),   color: th.colors.orange, tint: withOpacity(th.colors.orange, 0.1) },
                    { id: 'inactive', label: t('clients.statusInactive'), color: th.colors.red,    tint: withOpacity(th.colors.red, 0.1) },
                  ].map(({ id, label, color, tint }) => {
                    const isSel = (selectedClient.status ?? 'active') === id;
                    return (
                      <TouchableOpacity
                        key={id}
                        style={[styles.stBtn, isSel && { backgroundColor: tint }]}
                        onPress={() => updateClientInfo(selectedClientId, { status: id })}
                        activeOpacity={0.75}
                      >
                        {isSel && <View style={[styles.stDot, { backgroundColor: color }]} />}
                        <Text style={[styles.stBtnText, isSel && { color }]} numberOfLines={1}>{label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <View style={styles.infoBlock}>
                  <Text style={styles.infoLabel}>{t('clients.filterTags')}</Text>
                  <View style={styles.tagRow}>
                    {allTags.map(({ id, name }) => {
                      const active = (selectedClient.tags ?? []).includes(id);
                      return (
                        <TouchableOpacity
                          key={id}
                          style={[styles.tagPill, active && styles.tagPillOn]}
                          onPress={() => {
                            const current = selectedClient.tags ?? [];
                            updateClientInfo(selectedClientId, {
                              tags: active ? current.filter((tid) => tid !== id) : [...current, id],
                            });
                          }}
                          activeOpacity={0.75}
                        >
                          <Text style={[styles.tagPillText, active && styles.tagPillTextOn]}>{name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                    {!addingTag && (
                      <TouchableOpacity style={styles.tagPill} onPress={() => setAddingTag(true)} activeOpacity={0.75}>
                        <Text style={[styles.tagPillText, styles.tagPillTextOn]}>＋ {t('clients.info.newTag')}</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  {addingTag && (
                    <View style={styles.addRow}>
                      <TextInput
                        style={[styles.fld, { flex: 1 }]}
                        placeholder={t('clients.info.newTagPlaceholder')}
                        placeholderTextColor={th.colors.muted}
                        value={newTag}
                        onChangeText={setNewTag}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={handleCreateTag}
                      />
                      <TouchableOpacity
                        style={[styles.plusBtn, !newTag.trim() && { opacity: 0.4 }]}
                        onPress={newTag.trim() ? handleCreateTag : undefined}
                        activeOpacity={0.85}
                      >
                        <Text style={styles.plusBtnText}>＋</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                  <Text style={styles.infoHint}>{t('clients.info.tagsHint')}</Text>
                </View>
                </View>
              </InfoSection>

              {/* ── Datos personales ── */}
              <InfoSection
                title={t('clients.personalData')}
                summary={infoSummaries.personal}
                open={openSections.personal}
                onToggle={() => setOpenSections((s) => ({ ...s, personal: !s.personal }))}
              >
                <View {...lockIf}>
                <View style={styles.group}>
                  {[
                    { key: 'name',     label: t('clients.fieldNameAlias'), placeholder: 'Lucas' },
                    { key: 'fullName', label: t('clients.fieldFullName'),  placeholder: 'Lucas García Martínez' },
                    { key: 'phone',    label: t('clients.fieldPhone'),     placeholder: '+34 600 000 000' },
                    { key: 'email',    label: t('clients.fieldEmail'),     placeholder: 'lucas@email.com' },
                  ].map(({ key, label, placeholder }, i, arr) => (
                    <InfoRow key={key} isFirst={i === 0} isLast={i === arr.length - 1}>
                      <Text style={styles.infoRowKey} numberOfLines={1}>{label}</Text>
                      <TextInput
                        style={styles.infoRowInput}
                        placeholder={placeholder}
                        placeholderTextColor={th.colors.muted}
                        defaultValue={selectedClient[key] ?? ''}
                        onEndEditing={(e) => updateClientInfo(selectedClientId, { [key]: e.nativeEvent.text })}
                        returnKeyType="done"
                      />
                    </InfoRow>
                  ))}
                </View>

                <View style={styles.infoBlock}>
                  <Text style={styles.infoLabel}>{t('clients.fieldNotes')}</Text>
                  <TextInput
                    style={styles.notesBox}
                    placeholder={t('clients.notesPlaceholder')}
                    placeholderTextColor={th.colors.muted}
                    multiline
                    defaultValue={selectedClient.notes ?? ''}
                    onEndEditing={(e) => updateClientInfo(selectedClientId, { notes: e.nativeEvent.text })}
                  />
                  <Text style={styles.infoHint}>{t('clients.notesSavedHint')}</Text>
                </View>
                </View>
              </InfoSection>

              {/* ── Medidas (C11-02): peso, medidas y tests en una sección ── */}
              <InfoSection
                title={t('clients.measures.title')}
                summary={infoSummaries.weight}
                open={openSections.weight}
                onToggle={() => setOpenSections((s) => ({ ...s, weight: !s.weight }))}
              >
                <View {...lockIf}>
                {(() => {
                  const ids  = (selectedClient.metricIds ?? []).filter((id) => metricDefs[id]);
                  const sel  = measureSel === 'bodyWeight' || ids.includes(measureSel) ? measureSel : 'bodyWeight';
                  const unit = sel === 'bodyWeight' ? 'kg' : metricDefs[sel].unit;
                  const rows = sel === 'bodyWeight'
                    ? (selectedClient.bodyWeight ?? []).map((e) => ({ date: e.date, value: e.weight }))
                    : (selectedClient.measures ?? []).filter((r) => r.values?.[sel] != null).map((r) => ({ date: r.date, value: r.values[sel] }));
                  const remove = (date) => (sel === 'bodyWeight'
                    ? removeClientBodyWeight(selectedClientId, date)
                    : removeClientMeasure(selectedClientId, date, sel));
                  return (
                    <View style={styles.infoBlock}>
                      {ids.length > 0 && (
                        <View style={styles.tagRow}>
                          {[['bodyWeight', t('clients.measures.weight')], ...ids.map((id) => [id, metricName(metricDefs[id], t)])].map(([id, label]) => (
                            <TouchableOpacity key={id} style={[styles.tagPill, sel === id && styles.tagPillOn]} onPress={() => setMeasureSel(id)} activeOpacity={0.75}>
                              <Text style={[styles.tagPillText, sel === id && styles.tagPillTextOn]}>{label}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      )}
                      {rows.length === 0 ? (
                        <Text style={styles.infoEmpty}>{t('clients.measures.empty')}</Text>
                      ) : (
                        <View style={styles.group}>
                          {[...rows].reverse().map((r, i, arr) => (
                            <InfoRow key={r.date} isFirst={i === 0} isLast={i === arr.length - 1}>
                              <Text style={styles.rowDate}>{formatBillDate(r.date, billLang, true)}</Text>
                              <Text style={styles.rowValue}>{toDisplayValue(r.value, unit, wIsLb)} {displayUnit(unit, wIsLb)}</Text>
                              <TouchableOpacity onPress={() => remove(r.date)} hitSlop={8}>
                                <CloseIcon size={14} color={th.colors.muted} />
                              </TouchableOpacity>
                            </InfoRow>
                          ))}
                        </View>
                      )}
                      <View style={styles.billFieldRow}>
                        <TouchableOpacity style={[styles.apBtn, { flex: 1 }]} onPress={() => setShowLogMeasures(true)} activeOpacity={0.85}>
                          <Text style={styles.apBtnGlyph}>+</Text>
                          <Text style={styles.apBtnText}>{t('clients.measures.log')}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity style={[styles.apBtn, { flex: 1 }]} onPress={() => setShowTrackMetrics(true)} activeOpacity={0.85}>
                          <Text style={styles.apBtnText}>{t('clients.measures.choose')}</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })()}
                </View>
              </InfoSection>

              {/* ── Facturación ── */}
              <InfoSection
                title={t('clients.billing')}
                summary={infoSummaries.billing}
                tone={infoSummaries.billingTone}
                open={openSections.billing}
                onToggle={() => setOpenSections((s) => ({ ...s, billing: !s.billing }))}
              >
                <View {...lockIf}>
                {(selectedClient.billing ?? []).length > 0 && (() => {
                  const bills = selectedClient.billing ?? [];
                  const total = bills.reduce((a, b) => a + (b.amount ?? 0), 0);
                  const paid  = bills.filter((b) => b.status === 'paid').reduce((a, b) => a + (b.amount ?? 0), 0);
                  return (
                    // Las mismas tres tarjetas que la facturación global, en
                    // `bg`: aquí el contenedor ya es `surface` y en `surface`
                    // no se verían.
                    <View style={styles.billTilesRow}>
                      {[
                        { label: t('clients.billedLabel'),   value: total,        color: th.colors.text },
                        { label: t('clients.receivedLabel'), value: paid,         color: th.colors.green },
                        { label: t('clients.pendingLabel'),  value: total - paid, color: (total - paid) > 0 ? th.colors.orange : th.colors.mutedLight },
                      ].map(({ label, value, color }) => (
                        <View key={label} style={[styles.billTile, { backgroundColor: th.colors.bg }]}>
                          <Text style={styles.billTileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                            {label}
                          </Text>
                          <Text style={[styles.billTileValue, { color }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                            {value.toFixed(2)}€
                          </Text>
                        </View>
                      ))}
                    </View>
                  );
                })()}

                {/* El alta es la MISMA hoja que la facturación global, con el
                    cliente ya puesto: allí ya hay calendario, importe, concepto
                    y estado. El formulario que había aquí era esa hoja peor
                    hecha, con las dos fechas tecleadas a mano. */}
                <TouchableOpacity style={styles.apBtn} onPress={() => setAddingBill(true)} activeOpacity={0.85}>
                  <Text style={styles.apBtnGlyph}>+</Text>
                  <Text style={styles.apBtnText}>{t('clients.billSheet.title')}</Text>
                </TouchableOpacity>

                {(selectedClient.billing ?? []).length === 0 ? (
                  <Text style={styles.infoEmpty}>{t('clients.noBillingData')}</Text>
                ) : (
                  <>
                    <View style={styles.group}>
                      {(selectedClient.billing ?? []).map((entry, i, arr) => {
                        const paid = entry.status === 'paid';
                        // Mismo verde y mismas etiquetas que la pill de la
                        // facturación global: es el mismo dato en dos sitios.
                        const c = paid ? th.colors.green : th.colors.orange;
                        return (
                          <InfoRow key={entry.id} isFirst={i === 0} isLast={i === arr.length - 1}>
                            {/* Borrar es pulsación larga sobre la fila: con la
                                pill de estado ya puesta, un ✕ al lado dejaba dos
                                dianas pegadas de 20px y la mitad de las veces se
                                pulsaba la que no era. */}
                            <TouchableOpacity
                              style={styles.billMain}
                              activeOpacity={1}
                              onLongPress={() => showDialog(
                                t('clients.menuDelete'),
                                t('clients.billDeleteConfirm'),
                                [
                                  { text: t('common.cancel'), style: 'cancel' },
                                  { text: t('clients.menuDelete'), style: 'destructive', onPress: () => removeClientBilling(selectedClientId, entry.id) },
                                ],
                              )}
                            >
                              <Text style={styles.rowValue} numberOfLines={1}>{entry.concept}</Text>
                              <Text style={styles.billMainDate}>{formatBillDate(entry.date, billLang)}</Text>
                            </TouchableOpacity>
                            <Text style={styles.billAmount}>{entry.amount?.toFixed(2)}€</Text>
                            <TouchableOpacity
                              style={[styles.billPill, { backgroundColor: withOpacity(c, 0.12) }]}
                              onPress={() => updateClientBillingStatus(selectedClientId, entry.id, paid ? 'pending' : 'paid')}
                              activeOpacity={0.75}
                              hitSlop={8}
                            >
                              <Text style={[styles.billPillText, { color: c }]}>
                                {paid ? t('clients.statusPaid') : t('clients.billPending')}
                              </Text>
                            </TouchableOpacity>
                          </InfoRow>
                        );
                      })}
                    </View>
                    <Text style={styles.infoHint}>{t('clients.info.billHint')}</Text>
                  </>
                )}
                </View>
              </InfoSection>

              {/* ── Conexión ── */}
              <InfoSection
                title={t('clients.info.connection')}
                summary={infoSummaries.connection}
                tone={infoSummaries.connectionTone}
                open={openSections.connection}
                onToggle={() => setOpenSections((s) => ({ ...s, connection: !s.connection }))}
              >
                {readOnly ? (
                  <Text style={styles.codeExplain}>{t('clients.otherAccountNote')}</Text>
                ) : linkFor(selectedClient) === 'none' ? (
                  <>
                    <Text style={styles.codeExplain}>{t('clients.info.noAppLine')}</Text>
                    <TouchableOpacity
                      style={[styles.sheetCta, connectLock && styles.noActiveBtnPro]}
                      onPress={gate(connectLock, () => {
                        // Sin nube no hay código que generar: primero la conexión.
                        if (!trainerSync.mode || trainerSync.mode === 'offline') { setConnectAfterSync(true); setShowSyncModal(true); }
                        else setMoveToApp(true);
                      })}
                      activeOpacity={0.85}
                    >
                      <Text style={[styles.sheetCtaText, connectLock && { color: th.colors.text }]}>{t('clients.moveToApp.open')}</Text>
                      {!!connectLock && <ProBadge />}
                    </TouchableOpacity>
                  </>
                ) : (
                  <ClientCodeBlock
                    client={selectedClient}
                    link={linkFor(selectedClient)}
                    hasProgram={!!selectedClient.activeProgramId}
                    showToast={showToast}
                    flat
                  />
                )}
              </InfoSection>

              {moveToApp && (
                <MoveToAppSheet
                  client={selectedClient}
                  loggedCount={clientBaseLog.length}
                  onClose={() => setMoveToApp(false)}
                />
              )}

              {/* Eliminar cliente: terciario, como el resto de salidas que no se
                  pulsan a diario. La caja roja de antes pesaba más en la
                  pantalla que cualquiera de las secciones que tiene encima. */}
              <TouchableOpacity
                style={styles.infoDanger}
                onPress={() => handleDeleteClient(selectedClientId)}
                activeOpacity={0.6}
              >
                <Text style={styles.infoDangerText}>{t('clients.deleteClientTitle')}</Text>
              </TouchableOpacity>
            </ScrollView>
          </KeyboardAvoidingView>
        )}

        {/* Asignar programa */}
        {showAssign && (
          <AssignProgramSheet
            activeName={programs[selectedClient?.activeProgramId]?.name}
            templatePrograms={templatePrograms}
            sources={copySources(programs, clients, selectedClientId, profile.activeProgramId)}
            onPickFile={pickAssignFile}
            onAssignBlank={handleAssignBlank}
            onAssignCopy={handleAssignCopy}
            onAssignFile={handleAssignFile}
            onClose={() => setShowAssign(false)}
          />
        )}

        {/* Hojas de Medidas (C11-02) y alta de cobro, que la pestaña Info
            comparte con la facturación global. */}
        {showLogMeasures && selectedClient && (
          <LogMeasuresSheet client={selectedClient} catalog={metricDefs} lang={billLang} onClose={() => setShowLogMeasures(false)} />
        )}
        {showTrackMetrics && selectedClient && (
          <TrackMetricsSheet client={selectedClient} catalog={metricDefs} onClose={() => setShowTrackMetrics(false)} />
        )}
        {addingBill && (
          <GlobalAddBillingSheet
            clients={clients}
            lang={billLang}
            lockedClientId={selectedClientId}
            onClose={() => setAddingBill(false)}
          />
        )}

      </View>
    );
  }

  // ── Client list ────────────────────────────────────────────────────────────

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <AppHeader onHelp={listSteps.length ? openListTour : undefined} />
      <OfflineBanner />

      <EnterClock.Provider value={enterClock}>
      {/* ── List header ── */}
      <View style={styles.listHeader}>

        {/* Row 1: Title "CLIENTES N" · trainer tools (pegar entreno · cloud sync) · + Cliente */}
        <Rise index={0}>
        <View style={styles.listTitleRow}>
          <Text style={styles.listTitle} numberOfLines={1}>
            CLIENTES <Text style={styles.listTitleDot}>·</Text> <Text style={styles.listTitleCount}>{isPro ? clientCounts.total : `${clientCounts.total}/${FREE.clients}`}</Text>
          </Text>
          <View ref={hdrRef} collapsable={false} style={styles.hdrRightCluster}>
            <View style={styles.hdrIconGroup}>
              {/* Pegar un entreno (C05-trainer-logging.md §6.4): el texto dice de
                  quién es. Ocupa el hueco de la facturación global, retirada
                  el 28-sep. Mismo tamaño y trazo que la nube. */}
              <TouchableOpacity
                style={styles.hdrIconBox}
                onPress={() => navigation.navigate('PasteWorkout')}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('paste.title')}
              >
                <PasteWorkoutIcon color={th.colors.text} />
              </TouchableOpacity>
              {/* Conexión de la cuenta de entrenador. Nube = conectada (punto
                  verde); nube tachada = sin conexión: desconectada a propósito
                  (punto gris), sin cuenta aún o sesión perdida (punto naranja). */}
              <TouchableOpacity style={styles.hdrIconBox} onPress={() => navigation.navigate('Account')} activeOpacity={0.7}>
                <CloudIcon color={th.colors.text} off={!cloudOn} />
                <View style={[
                  styles.syncStatusDot,
                  { backgroundColor: cloudOn ? th.colors.green : trainerSync.mode === 'offline' ? th.colors.muted2 : th.colors.orange },
                ]} />
              </TouchableOpacity>
            </View>
            {/* New client */}
            {/* Al tope abre el paywall; sin PRO dentro: no cabe en la cabecera. */}
            <TouchableOpacity style={styles.hdrNewBtn} onPress={gate(gates.newClient, () => setShowNewClient(true))} activeOpacity={0.85}>
              <Text style={styles.hdrNewBtnText}>{t('clients.newBtn')}</Text>
            </TouchableOpacity>
          </View>
        </View>
        </Rise>

        {loginNeeded && (
          <View style={styles.reloginCard}>
            <TrainerRelogin title />
          </View>
        )}

        {/* Row 2: Search + Filters */}
        <Rise index={1}>
        <View style={styles.searchRow}>
          <View style={styles.searchInputWrap}>
            <Svg viewBox="0 0 24 24" width={17} height={17} fill="none"
              stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35" />
            </Svg>
            <TextInput
              style={styles.searchInput}
              placeholder={t('clients.searchPlaceholder')}
              placeholderTextColor={th.colors.mutedLight}
              value={search}
              onChangeText={setSearch}
              returnKeyType="search"
            />
            {search.length > 0 && (
              <TouchableOpacity onPress={() => setSearch('')} hitSlop={8} style={styles.searchClearBtn}>
                <CloseIcon size={16} color={th.colors.mutedLight} />
              </TouchableOpacity>
            )}
          </View>

          {/* Filter sheet button — badge shows how many filters are applied */}
          <TouchableOpacity
            style={[styles.hdrIconBox, activeFilterCount > 0 && styles.searchSideBtnActive]}
            onPress={() => setShowFilterSheet(true)}
            activeOpacity={0.7}
          >
            <Svg viewBox="0 0 24 24" width={20} height={20} fill="none"
              stroke={activeFilterCount > 0 ? th.colors.accent : th.colors.text}
              strokeWidth={2} strokeLinecap="round">
              <Path d="M3 6h18M6 12h12M9 18h6" />
            </Svg>
            {activeFilterCount > 0 && (
              <View style={styles.filterBadge}>
                <Text style={styles.filterBadgeText}>{activeFilterCount}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
        </Rise>

        {/* Las tres tarjetas (C08 §5): «Necesitan algo» no se rellena, solo
            vuelve a la vista normal; Adherencia y Mejora son lentes. */}
        <Rise index={2}>
        <View style={styles.kpis}>
          <SummaryTile
            value={summary.needs}
            label={t('clients.summary.needs')}
            selectable={false}
            onPress={() => { if (editing) return; setLens(null); setFlash((f) => f + 1); }}
          />
          <SummaryTile
            value={summary.adh == null ? '—' : `${summary.adh}%`}
            label={t('clients.summary.adherence')}
            sub={t('clients.summary.adherenceSub')}
            selected={lens === 'adh'}
            onPress={() => { if (!editing) setLens((l) => (l === 'adh' ? null : 'adh')); }}
          />
          <SummaryTile
            value={summary.imp == null ? '—' : `${summary.imp > 0 ? '+' : ''}${summary.imp}%`}
            valueColor={summary.imp == null ? null : summary.imp >= 0 ? th.colors.accent : th.colors.orange}
            label={t('clients.summary.improvement')}
            sub={t('clients.summary.improvementSub')}
            selected={lens === 'imp'}
            onPress={() => { if (!editing) setLens((l) => (l === 'imp' ? null : 'imp')); }}
          />
        </View>
        </Rise>

        {/* Rótulo de la lista (§7.1): «Clientes», o las etiquetas activas con scroll
            horizontal (§7.2); el orden, fijo a la derecha. Con una lente, el botón
            dice por qué está ordenada; en «Reordenar», «Listo». */}
        <Rise index={3}>
        <View style={styles.listLabelRow}>
          {tagFilter.length > 0 && !editing ? (
            <View style={styles.tagsWrap}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.tagsRow} keyboardShouldPersistTaps="handled">
                {tagFilter.map((id) => {
                  const tagName = allTags.find((tg) => tg.id === id)?.name;
                  if (!tagName) return null;
                  return (
                    <TouchableOpacity key={id} style={styles.tagRowPill} onPress={() => toggleTagFilter(id)} activeOpacity={0.7}>
                      <Text style={styles.tagRowPillText}>{tagName.toUpperCase()}</Text>
                      <CloseIcon size={12} color={th.colors.onAccent} />
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {/* Degradado de salida: avisa de que hay más a la derecha. */}
              <Svg width={20} height="100%" style={styles.tagsFade} pointerEvents="none">
                <Defs>
                  <LinearGradient id="tagsFade" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor={th.colors.bg} stopOpacity={0} />
                    <Stop offset="1" stopColor={th.colors.bg} stopOpacity={1} />
                  </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill="url(#tagsFade)" />
              </Svg>
            </View>
          ) : (
            <Text style={styles.listLabel}>{t('clients.listHeader').toUpperCase()}</Text>
          )}
          {editing ? (
            <TouchableOpacity onPress={finishReorder} hitSlop={8}>
              <Text style={styles.sortDone}>{t('clients.sort.done')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.sortBtn} onPress={() => setShowSortSheet(true)} hitSlop={8}>
              <SortIcon color={th.colors.mutedLight} />
              {/* Con etiquetas, solo el icono: el sitio es de las etiquetas. */}
              {!tagFilter.length && (
                <Text style={styles.sortBtnText}>
                  {lens && order.by !== 'manual'
                    ? t(lens === 'adh' ? 'clients.sort.lensAdherence' : 'clients.sort.lensImprovement')
                    : t(`clients.sort.${order.by}`)}
                </Text>
              )}
            </TouchableOpacity>
          )}
        </View>
        </Rise>
      </View>

      {/* Enviar todo (C08 §7.4): solo con 2 o más clientes con cambios sin
          enviar; con uno basta su botón en la fila. Al enviarlo todo se desmonta
          hacia arriba y el `layout` de la lista la sube deslizando. */}
      {pendingClients.length >= 2 && !editing && (
        <Reanimated.View style={styles.sendAllRow} exiting={FadeOutUp.duration(220)}>
          <Text style={styles.sendAllText} numberOfLines={1}>
            {t('clients.sendAllRow', { count: pendingClients.length })}
          </Text>
          <TouchableOpacity
            style={[rowStyles.cCta, sendingAll && { opacity: 0.6 }]}
            onPress={sendAllPending}
            disabled={sendingAll}
            activeOpacity={0.85}
          >
            <CtaIcon name="send" color={th.colors.blue} bg={th.colors.surface3 ?? th.colors.surface2} />
            <Text style={rowStyles.cCtaText}>{sendingAll ? t('clients.sending') : t('clients.sendAll')}</Text>
          </TouchableOpacity>
        </Reanimated.View>
      )}

      {/* Congelados por el plan gratis (M01 §4.5): cuántos y con quién sigues. */}
      {frozenCount > 0 && (needsChoice || freeRoom) && (
        <View style={[styles.pendingBanner, styles.frozenBanner]}>
          <LockIcon size={19} color={th.colors.orange} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.pendingTitle} numberOfLines={1}>
              {needsChoice ? t('freePlan.bannerTitle', { count: frozenCount }) : t('freePlan.roomTitle')}
            </Text>
            <Text style={styles.pendingSub} numberOfLines={2}>
              {needsChoice ? t('freePlan.bannerSub', { max: FREE.clients, maxApp: FREE.connected }) : t('freePlan.roomSub')}
            </Text>
          </View>
          <TouchableOpacity style={[styles.pendingBtn, styles.frozenBtn]} onPress={() => setShowFreeChoice(true)} activeOpacity={0.85}>
            <Text style={styles.pendingBtnText}>{t('freePlan.bannerBtn')}</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Client list */}
      <Reanimated.View style={{ flex: 1 }} layout={LinearTransition.duration(240)}>
      {editing ? (
        <Reanimated.ScrollView
          ref={reorderScrollRef}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm2, paddingBottom: spacing.xxl + insets.bottom }}
        >
          <Sortable.Grid
            {...SORTABLE_PROPS}
            data={draft}
            keyExtractor={(id) => id}
            rowGap={spacing.xs}
            scrollableRef={reorderScrollRef}
            onDragEnd={({ data }) => setDraft(data)}
            renderItem={({ item: id, index }) => {
              const c = clients[id];
              if (!c) return null;
              const prog = programs[c.activeProgramId];
              return (
                <ReorderRow
                  client={c}
                  meta={prog?.name ?? t('clients.noActiveProgram')}
                  radii={getCardRadii(th, index === 0, index === draft.length - 1)}
                />
              );
            }}
          />
        </Reanimated.ScrollView>
      ) : clientList.length === 0 ? (
        search ? (
          <EmptyState style={styles.emptyState} icon={ROW_ICON.user} text={t('clients.noResults')} />
        ) : (
          <EmptyState
            style={styles.emptyState}
            ghost="cards"
            title={t('empty.clientsTitle')}
            text={t('empty.clientsText')}
            action={{ label: t('empty.clientsCta'), onPress: gate(gates.newClient, () => setShowNewClient(true)) }}
          />
        )
      ) : (
        <FlatList
          data={listData}
          keyExtractor={(item) => item.key}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm2, gap: spacing.xs, paddingBottom: spacing.xxl + insets.bottom }}
          refreshControl={
            <RefreshControl
              refreshing={refreshingList}
              onRefresh={handleRefreshList}
              tintColor={th.colors.accent}
              colors={[th.colors.accent]}
            />
          }
          // Cada fila entra en su turno, detrás de la cabecera.
          renderItem={({ item, index }) => <Rise index={4 + index}>{(() => {
            if (item.kind === 'section') {
              return (
                <Text style={[styles.apSectionLabel, { marginTop: spacing.lg, marginBottom: spacing.xs2 }]}>
                  {t('freePlan.frozenSection').toUpperCase()} · {item.count}
                </Text>
              );
            }
            // Bloque agrupado: 2 px entre filas, solo las esquinas de fuera
            // redondeadas, y aire entre un bloque y el siguiente.
            const prev = listData[index - 1], next = listData[index + 1];
            const isFirst = prev?.block !== item.block;
            const radii = getCardRadii(th, isFirst, next?.block !== item.block);
            const gapTop = isFirst && index > 0 && prev?.kind !== 'section' ? { marginTop: spacing.sm2 } : null;
            if (item.kind === 'fold') {
              return (
                <TouchableOpacity style={[styles.cFold, radii, gapTop]} onPress={() => setFoldOpen((o) => !o)} activeOpacity={0.75}>
                  <Text style={styles.cFoldText} numberOfLines={1}>
                    {t('clients.folded')} · {item.names.join(', ')}
                  </Text>
                  <View style={{ transform: [{ rotate: foldOpen ? '180deg' : '0deg' }] }}>
                    <ChevronDown size={12} color={th.colors.mutedLight} />
                  </View>
                </TouchableOpacity>
              );
            }
            const client = item.client;
            const activeProgram   = programs[client.activeProgramId];
            // Solo con app hay avisos de envío; al invitado se le sube solo (C28).
            const link            = linkFor(client);
            const isConnected     = link === 'linked';
            // Last activity across the client's separated history
            const clientSessions  = clientLogs[client.id] ?? [];
            const lastActivityTs  = clientSessions.length ? Math.max(...clientSessions.map((e) => e.timestamp)) : null;

            return (
              <>
                <View ref={item.key === firstKey ? firstCardRef : undefined} collapsable={false} style={gapTop}>
                <ClientListCard
                  client={client}
                  radii={radii}
                  lens={lens}
                  flash={flash}
                  improvement={improvementByClient[client.id]}
                  dimmed={!!item.dimmed || (client.status ?? 'active') === 'inactive'}
                  activeProgram={activeProgram}
                  log={clientSessions}
                  lastActivityTs={lastActivityTs}
                  isConnected={isConnected}
                  invited={link === 'invited'}
                  linked={link === 'linked'}
                  readOnly={readOnlyOf(client)}
                  frozen={isFrozen(client.id)}
                  adherence={adherenceByClient[client.id]}
                  newSessionsCount={getNewSessionsCount(client.id)}
                  onPress={() => handleSelectClient(client.id)}
                  onOpenEditor={() => {
                    if (client.activeProgramId) setEditingProgram(client.activeProgramId);
                    else handleSelectClient(client.id);
                  }}
                  onViewUnreviewed={() => handleSelectClientHistory(client.id)}
                  onUploadProgram={async () => {
                    if (!client.activeProgramId) return;
                    try {
                      await uploadProgramToClient(client.id, client.activeProgramId);
                      showToast(t('clients.programSent'), 2200, 'success');
                    } catch (err) {
                      const f = sendFailure(err, t, 'clients.programUploadError');
                      showToast(f.msg, 3000, f.type);
                    }
                  }}
                  onOpenActions={() => setActionsClientId(client.id)}
                  onSendOverrides={async () => {
                    try {
                      await sendOverrides(client.id);
                      showToast(t('clients.overrideSent'), 2200, 'success');
                    } catch (err) {
                      const f = sendFailure(err, t, 'clients.overrideSendFailed');
                      showToast(f.msg, 3000, f.type);
                    }
                  }}
                  onUnlockStage={(stageIdx) => unlockClientStage(client.id, stageIdx)}
                  onPlanStages={() => navigation.navigate('StagePlanner', { programId: client.activeProgramId })}
                  inProgress={activeForClient === client.id}
                  onContinue={() => navigation.navigate('Workout')}
                />
                </View>
                {infoSheetClientId === client.id && (
                  <ClientInfoSheet
                    client={client}
                    onClose={() => setInfoSheetClientId(null)}
                    onConnectCloud={() => connectClientToCloud(client.id)}
                  />
                )}
              </>
            );
          })()}</Rise>}
        />
      )}
      </Reanimated.View>
      </EnterClock.Provider>

      {/* Client actions sheet (pulsación larga sobre la tarjeta) */}
      {actionsClientId && clients[actionsClientId] && (
        <ClientActionsSheet
          client={clients[actionsClientId]}
          newSessionsCount={getNewSessionsCount(actionsClientId)}
          startLabel={actionsStart?.label}
          locked={!!gates.client(actionsClientId)}
          onStart={actionsStart && gate(gates.client(actionsClientId), actionsStart.onPress)}
          onClose={() => setActionsClientId(null)}
          onProgress={() => handleSelectClientProgress(actionsClientId)}
          onNextSession={linkFor(clients[actionsClientId]) !== 'none'
            ? gate(gates.client(actionsClientId), () => navigation.navigate('NextSession', { clientId: actionsClientId }))
            : undefined}
          onEditProgram={readOnlyOf(clients[actionsClientId]) ? undefined : () => {
            const c = clients[actionsClientId];
            if (c?.activeProgramId && gates.client(actionsClientId)) gate('frozen')();
            else if (c?.activeProgramId) setEditingProgram(c.activeProgramId);
            else handleSelectClient(actionsClientId);
          }}
          onInfo={() => handleSelectClientInfo(actionsClientId)}
        />
      )}

      {showFreeChoice && <FreeClientsSheet onClose={() => setShowFreeChoice(false)} />}

      {/* Trainer sync mode modal */}
      <TrainerSyncModal
        visible={showSyncModal}
        onClose={() => {
          setShowSyncModal(false);
          // Cerrar sin crear cuenta es elegir «sin cuenta» (M03-03 §7.2): no vuelve
          // a salir sola. Estado fresco: al crearla, `mode` ya no es null.
          const sync = useStore.getState().trainerSync;
          if (sync.mode === null) useStore.getState().leaveTrainerAccount();
          if (connectAfterSync && sync.userId) setMoveToApp(true);
          setConnectAfterSync(false);
        }}
        isFirstTime={isFirstTimeSync}
      />

      {/* Ordenar (C08 §6.1): criterio, reordenar a mano y «Lo pendiente, arriba». */}
      <DragSheet visible={showSortSheet} onClose={() => setShowSortSheet(false)} title={t('clients.sort.title')}>
        <Section>
          <ChoiceRow label={t('clients.sort.activity')} sub={t('clients.sort.activitySub')}
            selected={order.by === 'activity'} onPress={() => setOrder({ by: 'activity' })} />
          <ChoiceRow label={t('clients.sort.name')} sub={t('clients.sort.nameSub')}
            selected={order.by === 'name'} onPress={() => setOrder({ by: 'name' })} />
          <ChoiceRow label={t('clients.sort.manual')} sub={t('clients.sort.manualSub')}
            selected={order.by === 'manual'} onPress={() => setOrder({ by: 'manual' })} />
        </Section>
        {order.by === 'manual' && (
          <Section>
            <MenuRow label={t('clients.sort.reorder')} onPress={startReorder} />
          </Section>
        )}
        <Section style={{ marginBottom: 0 }}>
          <MenuRow
            label={t('clients.sort.needsFirst')}
            sub={t('clients.sort.needsFirstSub')}
            onPress={() => setOrder({ needsFirst: !order.needsFirst })}
            control={<Switch value={order.needsFirst} />}
            accessibilityRole="switch"
            accessibilityState={{ checked: order.needsFirst }}
          />
        </Section>
      </DragSheet>

      {/* Unified filter sheet: status + tags (el orden tiene su hoja) */}
      <DragSheet
        visible={showFilterSheet}
        onClose={() => { setShowFilterSheet(false); setTagSearchText(''); }}
        title={t('clients.filterSheet.title')}
      >
        <View style={styles.filterSheetBody}>

          {/* Estado — segmented control (mismo componente que el resto de la app) */}
          <View>
            <Text style={styles.filterSecTitle}>{t('clients.filterSheet.status')}</Text>
            <SegmentedControl
              options={[
                { id: 'all',      label: t('clients.filterSheet.statusAll') },
                { id: 'active',   label: t('clients.filterSheet.statusActive') },
                { id: 'inactive', label: t('clients.filterSheet.statusInactive') },
              ]}
              value={statusFilter}
              onChange={setStatusFilter}
            />
          </View>

          {/* Etiquetas — selección + gestión inline (crear, renombrar, borrar) */}
          <View>
            <Text style={styles.filterSecTitle}>{t('clients.filterSheet.tags')}</Text>

            {/* Buscador + botón "+" (mismo estilo que el buscador de la pantalla) */}
            <View style={styles.tagSearchRow}>
              <View style={styles.searchInputWrap}>
                <Svg viewBox="0 0 24 24" width={17} height={17} fill="none"
                  stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                  <Path d="M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zm10 2-4.35-4.35" />
                </Svg>
                <TextInput
                  style={styles.searchInput}
                  placeholder={t('clients.searchTagPlaceholder')}
                  placeholderTextColor={th.colors.mutedLight}
                  value={tagSearchText}
                  onChangeText={setTagSearchText}
                  returnKeyType="search"
                />
              </View>
              {(() => {
                const addDisabled =
                  !tagSearchText.trim() ||
                  allTags.some((tg) => tg.name.toLowerCase() === tagSearchText.trim().toLowerCase());
                return (
                  <TouchableOpacity
                    style={[styles.tagAddBtn, addDisabled && { opacity: 0.4 }]}
                    disabled={addDisabled}
                    activeOpacity={0.85}
                    onPress={() => {
                      const name = tagSearchText.trim();
                      if (!name) return;
                      const newId = createTag(name);
                      setTagFilter((prev) => [...prev, newId]);
                      setTagSearchText('');
                    }}
                  >
                    <Text style={styles.tagAddBtnText}>+</Text>
                  </TouchableOpacity>
                );
              })()}
            </View>

            {/* Lista de etiquetas — mismo estilo de listed-items que el dropdown
                de "filtrar ejercicios" de Progress (sin ser un dropdown) */}
            {(() => {
              const filtered = filterBySearch(allTags, tagSearchText, (tg) => tg.name);
              if (filtered.length === 0) {
                return (
                  <Text style={styles.tagEmptyText}>
                    {tagSearchText.trim()
                      ? 'Sin resultados — crea la etiqueta con +'
                      : 'Sin etiquetas. Escribe un nombre y pulsa +'}
                  </Text>
                );
              }
              return (
                <View style={styles.tagListBox}>
                  {filtered.map(({ id, name }) => {
                    const selected   = tagFilter.includes(id);
                    const isRenaming = tagRenameId === id;
                    const usedBy = Object.values(clients ?? {}).filter((c) => (c.tags ?? []).includes(id)).length;

                    if (isRenaming) {
                      const commitRename = () => {
                        const trimmed = tagRenameText.trim();
                        if (trimmed) renameTag(id, trimmed);
                        setTagRenameId(null);
                      };
                      return (
                        <View key={id} style={styles.dropItem}>
                          <TextInput
                            style={[styles.input, { flex: 1 }]}
                            value={tagRenameText}
                            onChangeText={setTagRenameText}
                            autoFocus
                            returnKeyType="done"
                            onSubmitEditing={commitRename}
                          />
                          <TouchableOpacity style={styles.tagActionBtn} onPress={commitRename} hitSlop={8}>
                            <Text style={[styles.tagActionText, { color: th.colors.accent }]}>✓</Text>
                          </TouchableOpacity>
                          <TouchableOpacity style={styles.tagActionBtn} onPress={() => setTagRenameId(null)} hitSlop={8}>
                            <CloseIcon size={16} color={th.colors.mutedLight} />
                          </TouchableOpacity>
                        </View>
                      );
                    }

                    return (
                      <View key={id} style={[styles.dropItem, selected && styles.dropItemSel]}>
                        <TouchableOpacity
                          style={styles.tagSelectArea}
                          onPress={() => toggleTagFilter(id)}
                          activeOpacity={0.7}
                        >
                          <RoundCheck on={selected} size={20} />
                          <Text style={[styles.dropItemText, selected && styles.dropItemTextSel]} numberOfLines={1}>{name}</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.tagActionBtn}
                          onPress={() => { setTagRenameId(id); setTagRenameText(name); }}
                          hitSlop={8}
                        >
                          <Text style={styles.tagActionText}>✎</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.tagActionBtn}
                          onPress={() => {
                            if (usedBy === 0) { deleteTag(id); return; }
                            showDialog(
                              t('clients.deleteTagTitle'),
                              t('clients.deleteTagConfirm', { name, count: usedBy }),
                              [
                                { text: t('common.cancel'), style: 'cancel' },
                                { text: t('common.delete'), style: 'destructive', onPress: () => deleteTag(id) },
                              ]
                            );
                          }}
                          hitSlop={8}
                        >
                          <CloseIcon size={16} color={th.colors.red} />
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
              );
            })()}
          </View>

          {/* Limpiar — siempre presente (altura constante); deshabilitado cuando
              no hay nada que limpiar, para que el modal no cambie de tamaño */}
          {(() => {
            const canClear = activeFilterCount > 0;
            return (
              <TouchableOpacity
                style={[styles.filterClearBtn, !canClear && { opacity: 0.4 }]}
                disabled={!canClear}
                onPress={clearFilters}
                activeOpacity={0.7}
              >
                <Text style={styles.filterClearBtnText}>{t('clients.filterSheet.clear')}</Text>
              </TouchableOpacity>
            );
          })()}

        </View>
      </DragSheet>

      {/* Alta de cliente. Era un `<Modal>` centrado con sus propios botones;
          pasa a `DragSheet` como el resto de la app — la salida vive en el
          hueco derecho de la cabecera y abajo queda un solo botón, el que
          avanza. */}
      <DragSheet
        visible={showNewClient}
        onClose={() => { setShowNewClient(false); setNewClientMode(null); }}
        title={t('clients.newClientModal.title')}
        action={{ label: t('common.cancel'), onPress: () => { setShowNewClient(false); setNewClientMode(null); } }}
      >
        <View style={styles.formSheetBody}>
          <View>
            <Text style={styles.sheetLabel}>{t('clients.newClientModal.nameLabel')}</Text>
            <TextInput
              style={styles.sheetInput}
              placeholder={t('clients.newClientModal.namePlaceholder')}
              placeholderTextColor={th.colors.mutedLight}
              value={newClientName}
              onChangeText={setNewClientName}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={handleCreateClient}
            />
          </View>

          {/* Con app o sin app (C28 §4.0.3). Ninguna marcada: es la decisión que
              luego explica la ficha entera, así que se toma a conciencia. */}
          {askClientMode && (
            <View>
              <Text style={styles.sheetLabel}>{t('clients.newClientModal.modeLabel')}</Text>
              <View style={styles.templateList}>
                {[
                  { id: 'app',  icon: 'M8.5 2.5h7a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19V5a2.5 2.5 0 0 1 2.5-2.5zM11 18h2' },
                  { id: 'self', icon: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z' },
                ].map(({ id, icon }) => {
                  const on = newClientMode === id;
                  // Ya tiene su cliente con app: la opción lleva PRO y no se elige.
                  const proLock = id === 'app' ? gates.newConnectedClient : null;
                  return (
                    <TouchableOpacity
                      key={id}
                      style={[styles.templateRow, styles.modeRow, on && styles.templateRowOn]}
                      onPress={proLock ? () => { setShowNewClient(false); gate(proLock)(); } : () => setNewClientMode(id)}
                      activeOpacity={0.75}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Svg viewBox="0 0 24 24" width={22} height={22} fill="none"
                        stroke={on ? th.colors.accent : th.colors.mutedLight}
                        strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                        <Path d={icon} />
                      </Svg>
                      <View style={{ flex: 1, minWidth: 0, gap: spacing.xs2 }}>
                        <Text style={[styles.modeTitle, on && styles.templateRowNameOn]}>{t(`clients.newClientModal.mode_${id}`)}</Text>
                        <Text style={styles.modeSub}>{t(`clients.newClientModal.mode_${id}Sub`)}</Text>
                      </View>
                      {/* Hueco fijo: aparecer el ✓ no puede empujar el texto. */}
                      {proLock
                        ? <ProBadge />
                        : <Text style={[styles.clientCheck, styles.modeCheck, !on && { opacity: 0 }]}>✓</Text>}
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={styles.modeHint}>{t('clients.newClientModal.modeHint')}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.sheetCta, !canCreateClient && { opacity: 0.4 }]}
            disabled={!canCreateClient}
            onPress={handleCreateClient}
            activeOpacity={0.85}
          >
            <Text style={styles.sheetCtaText}>{t('clients.newClientModal.createBtn')}</Text>
          </TouchableOpacity>
        </View>
      </DragSheet>
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────

const makeStyles = (th) => StyleSheet.create({
  container: {
    flex:            1,
    backgroundColor: th.colors.bg,
  },

  // ── List header ──
  // Figma: sin divisoria, gap space/sm entre las dos filas
  listHeader: {
    paddingTop: spacing.lg,
    gap:        spacing.sm,
  },

  // Aviso de sesión de entrenador perdida, sobre la búsqueda (C09 §3.6).
  reloginCard: {
    backgroundColor:  th.colors.surface,
    borderRadius:     th.radius.md,
    padding:          spacing.lg,
    marginHorizontal: spacing.lg,
    marginTop:        spacing.xs2,
  },

  // Row 1: "CLIENTES N" + cluster de acciones (justify-between)
  listTitleRow: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: spacing.lg,
  },
  // "CLIENTES" en color texto, el contador en accent (mismo tamaño hero)
  listTitle: {
    ...textStyles.title,
    color:      th.colors.text,
    flexShrink: 1,
  },
  listTitleDot: {
    color: th.colors.mutedLight,
  },
  listTitleCount: {
    color: th.colors.accent,
  },
  // Cluster derecho: [€ · cloud] (gap 6) --10-- [+ Cliente]
  hdrRightCluster: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.md,
  },
  hdrIconGroup: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm,
  },
  // Caja de icono cuadrada: surface2, radius/sm, sin borde. 42×42 (a juego
  // con la altura de la caja de búsqueda, por petición del usuario — Figma
  // usaba 35, ampliado deliberadamente para uniformar todos los controles)
  hdrIconBox: {
    width:           42,
    height:          42,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface2,
    alignItems:      'center',
    justifyContent:  'center',
    flexShrink:      0,
  },
  hdrNewBtn: {
    backgroundColor:   th.colors.accent,
    borderRadius:      th.radius.md,
    paddingHorizontal: spacing.md,
    height:            42,
    alignItems:        'center',
    justifyContent:    'center',
  },
  hdrNewBtnText: { ...textStyles.button, color: th.colors.onAccent },
  // Connectivity status dot (on the cloud icon button)
  syncStatusDot: {
    position:     'absolute',
    top:          5,
    right:        5,
    width:        7,
    height:       7,
    borderRadius: 4,
    borderWidth:  1.5,
    borderColor:  th.colors.surface2,
  },
  // Filter button badge (nº of applied filters)
  // El globo era de 14 con el texto en `caps`: 12 px con +1.6 de tracking no
  // cabía y el número salía descentrado (el tracking deja aire a la derecha y la
  // caja de línea pasaba del alto del círculo). Ahora como el globo de «sin
  // revisar»: `labelStrong` sin tracking, caja de línea igual al círculo.
  filterBadge: {
    position:        'absolute',
    top:             2,
    right:           2,
    minWidth:        16,
    height:          16,
    borderRadius:    8,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
    paddingHorizontal: spacing.xs,
  },
  filterBadgeText: {
    ...textStyles.labelStrong,
    lineHeight:         16,
    includeFontPadding: false,
    textAlignVertical:  'center',
    textAlign:          'center',
    color:              th.colors.onAccent,
  },
  // Unified filter sheet
  filterSheetBody: {
    gap:           spacing.lg,
    paddingBottom: spacing.sm,
  },
  filterSecTitle: {
    ...textStyles.caps,
    color:         th.colors.mutedLight,
    textTransform: 'uppercase',
    marginBottom:  spacing.sm,
  },
  tagSearchRow: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm,
  },
  // Botón "+" cuadrado a juego con la barra de búsqueda (42×42, accent)
  tagAddBtn: {
    width:           42,
    height:          42,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
    flexShrink:      0,
  },
  tagAddBtnText: { ...textStyles.title, lineHeight: 26, color: th.colors.onAccent },
  // Lista de etiquetas — mismo listed-item que el dropdown de Progress, pero
  // sin fondo (más legible sobre la superficie del sheet)
  tagListBox: {
    marginTop:    spacing.sm,
    borderRadius: th.radius.sm,
    overflow:     'hidden',
  },
  dropItem: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingVertical:   spacing.md,
    paddingHorizontal: spacing.lg,
    gap:               spacing.sm,
  },
  dropItemSel: { backgroundColor: withOpacity(th.colors.accent, 0.10) },
  dropItemText:    { flex: 1, ...textStyles.body, color: th.colors.text },
  dropItemTextSel: { color: th.colors.text },
  tagEmptyText: {
    ...textStyles.body,
    color:     th.colors.mutedLight,
    marginTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  tagActionBtn: {
    padding: spacing.xs,
  },
  tagActionText: { ...textStyles.body, color: th.colors.mutedLight },
  tagSelectArea: {
    flex:          1,
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm,
  },
  filterClearBtn: {
    paddingVertical: spacing.sm + 2,
    borderRadius:    th.radius.md,
    borderWidth:     borders.thin,
    borderColor:     th.colors.border,
    alignItems:      'center',
  },
  filterClearBtnText: { ...textStyles.label, color: th.colors.mutedLight },
  // Row 2: Search + Filter (gap space/sm)
  searchRow: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.sm,
    paddingHorizontal: spacing.lg,
    marginTop:         spacing.xs2, // ligero aire extra respecto a la fila de título (gap base = listHeader.gap)
  },
  // Estado activo del botón de filtro (funcionalidad app, no en Figma):
  // tinte accent sobre la caja surface2 base
  searchSideBtnActive: {
    backgroundColor: withOpacity(th.colors.accent, 0.10),
  },
  // Search bar (Figma "Bars/Search"): surface2, radius/sm, px lg, sin borde.
  // Altura fija 42 = misma que las cajas de icono, para que todos los
  // controles del header queden a la misma altura.
  searchInputWrap: {
    flex:              1,
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.sm,
    backgroundColor:   th.colors.surface2,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.lg,
    height:            42,
  },
  searchInput: {
    flex:    1,
    padding: 0,
    ...textStyles.body,
    color:   th.colors.text,
  },
  // Botón "✕" para limpiar el texto del buscador (aparece al escribir)
  searchClearBtn: {
    paddingLeft: spacing.xs2,
  },

  // Row 3: Filter pills row. Sin marginTop negativo: el gap con el buscador
  // lo da el `gap` del listHeader (space/sm=6), igual que el que hay entre el
  // buscador y los botones de arriba.
  tagRowPill: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.sm,
    borderRadius:      th.radius.sm,
    backgroundColor:   th.colors.accent,
    flexShrink:        0,
  },
  tagRowPillText: {
    ...textStyles.labelStrong,
    color: th.colors.onAccent,
  },

  // Legacy — keep chip styles for compatibility with other views
  chip: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.xs,
    borderRadius:      th.radius.full,
    borderWidth:       borders.thin,
    borderColor:       th.colors.border,
    backgroundColor:   th.colors.surface2,
  },
  chipActive: {
    borderColor:     withOpacity(th.colors.accent, 0.4),
    backgroundColor: withOpacity(th.colors.accent, 0.08),
  },
  chipText: { ...textStyles.label, color: th.colors.muted },
  chipTextActive: { color: th.colors.accent },
  chipCountBadge: {
    marginLeft:      4,
    backgroundColor: th.colors.surface,
    borderRadius:    th.radius.full,
    paddingHorizontal: 5,
    paddingVertical:   1,
  },
  chipCountText: { ...textStyles.label, color: th.colors.muted },
  chipCountBadgeActive: { backgroundColor: withOpacity(th.colors.accent, 0.15) },
  chipCountTextActive: { color: th.colors.accent },

  // ── Tag filter bottom sheet ──
  // ── Tag manager ──

  // (old client card styles removed — replaced by cCard* styles above)

  // ── Empty ──
  // Arriba, no centrado en el hueco: centrado quedaba muy abajo, lejos de la cabecera.
  emptyState: { flex: 1, justifyContent: 'flex-start', paddingTop: spacing.xxl },
  emptyText: {
    ...textStyles.label,
    color:           th.colors.mutedLight,
    textAlign:       'center',
    paddingVertical: spacing.xl,
  },

  // ── Client info sheet ──
  infoSheetBody: { gap: spacing.sm, paddingBottom: spacing.sm },
  infoCodeRow: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm,
  },
  infoCodeBox: {
    flex:              1,
    backgroundColor:   withOpacity(th.colors.accent, 0.06),
    borderWidth:       borders.thin,
    borderColor:       withOpacity(th.colors.accent, 0.2),
    borderRadius:      th.radius.md,
    padding:           spacing.md,
    gap:               3,
  },
  infoCodeLabel: { ...textStyles.caps, color: th.colors.accent },
  // Un codigo de emparejamiento: se lee caracter a caracter, asi que el aire es
  // funcional. A 16 y no a los 22 de `code` porque comparte fila con el boton
  // de copiar.
  infoCodeText: { ...textStyles.code, fontSize: 16, color: th.colors.text },
  infoCodeSub:  { ...textStyles.label, color: th.colors.muted },
  infoCopyBtn: {
    width:           44,
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: withOpacity(th.colors.accent, 0.08),
    borderWidth:     borders.thin,
    borderColor:     withOpacity(th.colors.accent, 0.2),
    alignItems:      'center',
    justifyContent:  'center',
  },
  infoSheetBtnAccent: {
    backgroundColor:   withOpacity(th.colors.accent, 0.08),
    borderWidth:       borders.thin,
    borderColor:       withOpacity(th.colors.accent, 0.25),
    borderRadius:      th.radius.md,
    alignItems:        'center',
    paddingVertical:   spacing.md,
    paddingHorizontal: spacing.md,
  },
  infoSheetBtnTextAccent: { ...textStyles.body, color: th.colors.accent },

  // ── Key tab ───────────────────────────────────────────────────────────────────

  // Etiquetas activas en el rótulo (§7.2): scroll horizontal con degradado.
  tagsWrap:  { flex: 1, minWidth: 0, marginRight: spacing.md },
  tagsRow:   { gap: spacing.sm, paddingRight: spacing.lg },
  tagsFade:  { position: 'absolute', right: 0, top: 0, bottom: 0 },
  // «Enviar todo» (§7.4): una fila del ancho de la lista, encima de ella.
  sendAllRow: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.md,
    marginHorizontal:  spacing.lg,
    marginTop:         spacing.sm2,
    paddingLeft:       spacing.lg,
    paddingRight:      spacing.md,
    paddingVertical:   spacing.md,
    borderRadius:      th.radius.md,
    backgroundColor:   th.colors.surface,
  },
  sendAllText: { ...textStyles.labelStrong, color: th.colors.blue, flex: 1, minWidth: 0 },
  // Rótulo de la lista y botón de orden (§6.1, §7.1).
  listLabelRow: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    paddingHorizontal: spacing.lg,
    paddingLeft:       spacing.lg + spacing.xs2,
    // Como el rótulo de sección de Inicio (`SectionHeader`): space/lg encima y,
    // hasta la primera fila, el space/sm2 del `paddingTop` de la lista.
    marginTop:         spacing.lg,
  },
  listLabel:   { ...textStyles.caps, color: th.colors.text },
  sortBtn:     { flexDirection: 'row', alignItems: 'center', gap: spacing.xs2 },
  sortBtnText: { ...textStyles.labelStrong, color: th.colors.mutedLight },
  sortDone:    { ...textStyles.caps, color: th.colors.accent },
  // Dentro de `Sortable.Grid` el alto fijo de la fila no basta para centrar
  // (el texto salía pegado arriba): el aire va en relleno, como antes del alto fijo.
  reorderRow:    { height: undefined, minHeight: 70, paddingVertical: spacing.lg },
  reorderHandle: { paddingLeft: spacing.sm, alignSelf: 'stretch', justifyContent: 'center' },
  // Las tres tarjetas de arriba (§5.1).
  kpis: {
    flexDirection:     'row',
    gap:               spacing.sm,
    paddingHorizontal: spacing.lg,
    marginTop:         spacing.sm2,
  },
  // Misma forma que las tarjetas de progresión (`statTile`, ProgressTab).
  kpi: {
    flex:              1,
    overflow:          'hidden',
    alignItems:        'center',
    // Arriba y no centrado: la que no lleva línea de abajo (Pendientes) tiene
    // que dejar la cifra y el nombre a la misma altura que las otras.
    justifyContent:    'flex-start',
    gap:               spacing.sm2,
    borderRadius:      th.radius.md,
    backgroundColor:   th.colors.surface,
    paddingHorizontal: spacing.sm2,
    paddingVertical:   spacing.lg,
  },
  kpiPressed:    { transform: [{ scale: 0.96 }] },
  kpiValueBlock: { alignItems: 'center', gap: spacing.xs },
  kpiValue:      { ...textStyles.title, textAlign: 'center' },
  kpiLabel:      { ...textStyles.caps, textTransform: 'uppercase', textAlign: 'center' },
  kpiSub:        { ...textStyles.label, textAlign: 'center' },
  // Plegados: pausa y esperando código, en una fila al final (§4.6).
  cFold: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.lg,
    backgroundColor:   th.colors.surface,
  },
  cFoldText: { ...textStyles.label, color: th.colors.mutedLight, flex: 1, minWidth: 0 },
  // Aviso global de envíos pendientes. Mismo ancho que el resto de la pantalla
  // (`space/lg`, no `space/xl`) y sin borde: en este tema el relleno tintado ya
  // marca la tarjeta (§4.6). Azul porque va de clientes/entrenador (§4.8).
  pendingBanner: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.md,
    marginHorizontal:  spacing.lg,
    marginTop:         spacing.lg,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.md,
    borderRadius:      th.radius.md,
    backgroundColor:   withOpacity(th.colors.blue, 0.12),
  },
  pendingTitle: { ...textStyles.labelStrong, color: th.colors.text },
  pendingSub:   { ...textStyles.body, color: th.colors.mutedLight, marginTop: spacing.xs },
  // Misma geometría que los CTA de la tarjeta de cliente
  pendingBtn: {
    backgroundColor: th.colors.blue,
    borderRadius:    th.radius.md,
    padding:         spacing.md,
    flexShrink:      0,
  },
  pendingBtnText: { ...textStyles.button, color: th.colors.onAccent },
  // El de congelados: naranja, el color de «parado» en la lista.
  frozenBanner: { backgroundColor: withOpacity(th.colors.orange, 0.12) },
  frozenBtn:    { backgroundColor: th.colors.orange },

  // Legacy action button stubs

  // ── Detail header ──
  detailHeader: {
    flexDirection:     'row',
    alignItems:        'center',
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.md,
    gap:               spacing.md,
  },
  backBtn: {
    width:           34,
    height:          34,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface2,
    alignItems:      'center',
    justifyContent:  'center',
  },
  backIcon: {
    ...textStyles.title,
    color:      th.colors.mutedLight,
    lineHeight: 22,
    marginTop:  -2,
  },
  detailName: {
    flex: 1,
    ...textStyles.title,
    color: th.colors.text,
  },
  detailLast: {
    ...textStyles.body,
    color:      th.colors.muted,
    flexShrink: 0,
  },
  detailTabs: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.md,
  },
  detailTabsScrim: { height: 0, zIndex: 1 },

  // ── Tab content ──
  histFilterRow: {
    gap:          spacing.sm,
    marginBottom: spacing.sm,
  },

  tabContent: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.lg,
    // Mismo aire entre tarjetas que la lista del historial principal.
    gap:               spacing.md,
  },

  // ── Program card ──

  // Sin `gap`: dentro de este tab cada pieza pone su propio aire (la fila de
  // botones va pegada a la tarjeta, la sección de próxima sesión bien separada).
  programTabContent: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.lg,
  },

  // Botones Secondary (variante real de Figma: surface2 sólido, sin borde).
  apBtn: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'center',
    gap:               spacing.sm2,
    height:            44,
    borderRadius:      th.radius.md,
    backgroundColor:   th.colors.surface2,
    paddingHorizontal: spacing.lg,
  },
  apBtnText:  { ...textStyles.button, color: th.colors.text },
  apBtnGlyph: { ...textStyles.button, color: th.colors.accent },
  // "Preparar" va dentro de una tarjeta `surface`, y sobre ella el `surface2`
  // del Secondary apenas se separa del fondo. Relleno accent al 10%, que es el
  // lenguaje que ya usa la app para "esto lleva a algo editable".
  apBtnAccent: { backgroundColor: th.tint.accent10 },

  // ── Próxima sesión ──
  apSectionLabel: {
    ...textStyles.caps,
    color:        th.colors.mutedLight,
    marginTop:    spacing.xl,
    marginBottom: spacing.sm2,
    marginLeft:   spacing.xs2,
  },
  apNext: {
    flexDirection:   'row',
    alignItems:      'center',
    gap:             spacing.md,
    backgroundColor: th.colors.surface,
    borderRadius:    th.radius.lg,
    padding:         16,
  },
  apNextLetter: {
    ...textStyles.itemTitle,
    color: th.colors.accent,
  },
  apNextName: {
    ...textStyles.itemTitle,
    color: th.colors.text,
  },
  apNextMeta: {
    ...textStyles.body,
    color:     th.colors.mutedLight,
    marginTop: 2,
  },
  apNextHint: {
    ...textStyles.label,
    color:      th.colors.mutedLight,
    lineHeight: 15,
    marginLeft: spacing.xs2,
    marginTop:  spacing.sm2,
  },

  // ── Hoja de acciones ──
  sheetBody: {
    gap:           spacing.sm,
    paddingBottom: spacing.lg,
  },
  sheetSection: { marginBottom: spacing.lg },

  // ── Código de conexión ──
  codeCard: {
    backgroundColor: th.colors.surface,
    borderRadius:    th.radius.lg,
    padding:         16,
    gap:             spacing.sm2,
  },
  codeTitle: {
    ...textStyles.caps,
    color: th.colors.accent,
  },
  // Dentro de la sección Conexión de Info ya hay una `surface`: solo el hueco
  // entre piezas, que lo demás lo pone la sección.
  codeFlat: { gap: spacing.sm2 },
  // De otra cuenta (N-19): la línea bajo la cabecera y lo editable, apagado.
  readOnlyNote: { paddingHorizontal: spacing.lg, paddingTop: spacing.md },
  readOnlyDim:  { opacity: 0.6 },
  codeExplain: {
    ...textStyles.body,
    color:      th.colors.mutedLight,
    lineHeight: 17,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.sm2,
    marginTop:     spacing.xs2,
  },
  codeBox: {
    flex:            1,
    backgroundColor: th.colors.bg,
    borderRadius:    th.radius.md,
    paddingVertical: spacing.md,
    alignItems:      'center',
  },
  codeText: { ...textStyles.code, color: th.colors.text },
  codeCopyBtn: {
    width:           44,
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.surface2,
    alignItems:      'center',
    justifyContent:  'center',
  },
  // Compartir: el primario de la tarjeta. Sin programa, apagado (el código
  // aún no se puede canjear).
  codeShare: {
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    gap:             spacing.sm2,
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.accent,
  },
  codeShareOff:     { backgroundColor: th.colors.surface2 },
  codeShareText:    { ...textStyles.button, color: th.colors.onAccent },
  codeShareTextOff: { color: th.colors.muted },
  // Terciario: solo texto, sin caja (código nuevo, cancelar invitación).
  codeTertiary: {
    height:         36,
    alignItems:     'center',
    justifyContent: 'center',
  },
  codeTertiaryText: {
    ...textStyles.labelStrong,
    color: th.colors.mutedLight,
  },

  // ── Pasar a la app (C28) ──
  moveSteps:    { gap: spacing.md },
  moveStep:     { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  moveStepNum:  { ...textStyles.itemTitle, width: 14, color: th.colors.accent },
  moveStepText: { ...textStyles.body, flex: 1, lineHeight: 21, color: th.colors.text },
  moveStepSub:  { color: th.colors.mutedLight },

  // ── Active program hero ──

  // Aviso de etapa bloqueada. Naranja como el resto de "requiere acción tuya"
  // del panel (programDirty, ritmo por debajo), no rojo: no hay nada roto.
  lockBox: {
    marginBottom:    spacing.sm2,
    backgroundColor: withOpacity(th.colors.orange, 0.08),
    borderWidth:     borders.thin,
    borderColor:     withOpacity(th.colors.orange, 0.35),
    borderRadius:    th.radius.sm,
    padding:         spacing.md,
    gap:             spacing.sm,
  },
  lockHeader: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           spacing.xs,
  },
  lockTag: {
    ...textStyles.caps,
    color: th.colors.orange,
  },
  lockText: {
    ...textStyles.body,
    color:      th.colors.text,
    lineHeight: lh(textStyles.body.fontSize),
  },
  lockBtn: {
    backgroundColor:   th.colors.orange,
    borderRadius:      th.radius.sm,
    paddingVertical:   spacing.sm2,
    paddingHorizontal: spacing.md,
    alignItems:        'center',
  },
  lockBtnText: {
    ...textStyles.caps,
    color: th.colors.bg,
  },

  // ── No active program ──
  // Sin borde (§4.6 del rediseño) y a la izquierda, como la tarjeta de
  // programa que ocupa su sitio. El texto en `muted` no se leía (2.3:1).
  noActiveBox: {
    padding:         16,
    borderRadius:    th.radius.lg,
    backgroundColor: th.colors.surface,
    alignItems:      'center',
    gap:             spacing.md,
  },
  noActiveTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  noActiveBtn: {
    alignSelf:       'stretch',
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
  },
  noActiveBtnText: { ...textStyles.button, color: th.colors.onAccent },
  // Bloqueados por el plan gratis (M01 §4.11): sin color de acción, con PRO.
  noActiveBtnPro:  { backgroundColor: th.colors.surface2, flexDirection: 'row', gap: spacing.sm },
  lockBtnPro:      { backgroundColor: th.colors.surface2, flexDirection: 'row', justifyContent: 'center', gap: spacing.sm },
  lockBtnTextPro:  { color: th.colors.text },

  // ── Exercise mini card ──
  exMiniCard: {
    backgroundColor: th.colors.surface,
    borderWidth:     borders.thin,
    borderColor:     th.colors.borderCard,
    borderRadius:    th.radius.md,
    overflow:        'hidden',
    marginBottom:    spacing.xs,
  },
  exMiniHeader: {
    flexDirection:  'row',
    alignItems:     'center',
    padding:        spacing.md,
  },
  exMiniName:  { ...textStyles.label, color: th.colors.text },
  exMiniLast:  { ...textStyles.label, color: th.colors.muted, marginTop: 2 },
  exMiniArrow: { ...textStyles.label, color: th.colors.mutedLight },
  exMiniBody: {
    paddingHorizontal: spacing.md,
    paddingBottom:     spacing.md,
    gap:               2,
    borderTopWidth:    borders.thin,
    borderTopColor:    th.colors.border,
  },
  exMiniRow: {
    flexDirection:  'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
    borderBottomWidth: borders.thin,
    borderBottomColor: th.colors.border,
  },
  exMiniDate: { ...textStyles.label, color: th.colors.muted },
  exMiniVal:  { ...textStyles.label, color: th.colors.text },

  // El único `input` que queda del estilo antiguo: el renombrado de etiqueta
  // del filtro de la lista, que no es parte de esta migración.
  input: {
    backgroundColor:   th.colors.surface2,
    borderWidth:       borders.thin,
    borderColor:       th.colors.borderCard,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.sm,
    ...textStyles.body,
    color:             th.colors.text,
  },

  // ══ Info — categorías plegables ═════════════════════════════════════════════
  // Cinco tarjetas `surface` con resumen en la cabecera. Dentro no hay ni un
  // borde: los campos son la lista agrupada, las etiquetas y los estados son
  // pills tintadas y las cifras van en cajas `bg`.

  infoTabContent: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.lg,
    gap:               spacing.md,
  },
  infoBlock: { gap: spacing.sm },
  infoLabel: {
    ...textStyles.caps,
    textTransform: 'uppercase',
    color:         th.colors.mutedLight,
  },
  infoHint:  { ...textStyles.label, color: th.colors.mutedLight, lineHeight: 14 },
  infoEmpty: { ...textStyles.body, color: th.colors.mutedLight },

  // ── Estado: tres botones sin borde, el activo tintado con su propio color ──
  stRow: { flexDirection: 'row', gap: spacing.sm },
  stBtn: {
    flex:            1,
    height:          38,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface2,
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    gap:             spacing.sm,
  },
  stDot:     { width: 6, height: 6, borderRadius: 3 },
  stBtnText: { ...textStyles.labelStrong, textTransform: 'uppercase', color: th.colors.mutedLight },

  // ── Etiquetas ──
  tagRow:  { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  tagPill: {
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.sm2,
    borderRadius:      th.radius.full,
    backgroundColor:   th.colors.surface2,
  },
  tagPillOn:     { backgroundColor: th.tint.accent10 },
  // Mismo cuerpo y mismo peso encendida o apagada: si cambiara, la pill
  // cambiaría de ancho al asignarla y la fila entera daría un salto.
  tagPillText:   { ...textStyles.labelStrong, color: th.colors.mutedLight },
  tagPillTextOn: { color: th.colors.accent },

  // ── Lista agrupada (campos, pesos, facturas) ──
  group:   { gap: spacing.xs },
  infoRow: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.md,
    minHeight:         44,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.sm,
    backgroundColor:   th.colors.surface2,
  },
  infoRowKey: {
    ...textStyles.caps,
    textTransform: 'uppercase',
    color:         th.colors.mutedLight,
    width:         74,
  },
  // El campo ES la fila: sin caja propia, sin padding y sin altura mínima
  // propia, que la pone la fila.
  infoRowInput: {
    ...textStyles.labelStrong,
    flex:    1,
    color:   th.colors.text,
    padding: 0,
  },
  rowDate:   { ...textStyles.label, color: th.colors.mutedLight, flex: 1 },
  rowValue:  { ...textStyles.labelStrong, color: th.colors.text },

  // ── Fila de alta (peso, etiqueta nueva) ──
  addRow:   { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  fld: {
    ...textStyles.labelStrong,
    height:            44,
    backgroundColor:   th.colors.surface2,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.md,
    color:             th.colors.text,
  },
  // Mismo campo, pero abre una hoja en vez de un teclado (la fecha del peso).
  // Repite la caja de `fld` en vez de componerse con ella: `fld` lleva estilos
  // de texto y esto es una `View`, que no los admite.
  fldBtn: {
    height:            44,
    backgroundColor:   th.colors.surface2,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.md,
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    gap:               spacing.sm,
  },
  fldBtnText: { ...textStyles.labelStrong, color: th.colors.text, flex: 1 },
  plusBtn: {
    width:           44,
    height:          44,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
  },
  plusBtnText: { ...textStyles.itemTitle, color: th.colors.onAccent },

  notesBox: {
    ...textStyles.body,
    backgroundColor:   th.colors.surface2,
    borderRadius:      th.radius.md,
    padding:           spacing.md,
    minHeight:         88,
    textAlignVertical: 'top',
    color:             th.colors.text,
    lineHeight:        18,
  },

  // Las cifras de facturación reutilizan `billTilesRow`/`billTile*` de la
  // facturación global, solo repintadas en `bg`.

  billMain:     { flex: 1, minWidth: 0 },
  billMainDate: { ...textStyles.label, color: th.colors.muted, marginTop: spacing.xs },
  billAmount:   { ...textStyles.labelStrong, color: th.colors.text },
  // La pill de estado es la de la facturación global (`billPill`, más abajo).

  infoDanger: {
    height:         44,
    alignItems:     'center',
    justifyContent: 'center',
    marginTop:      spacing.sm,
  },
  infoDangerText: { ...textStyles.labelStrong, color: th.colors.red },

  // ══ Facturación global — pantalla migrada ═══════════════════════════════════

  // Cabecera: ‹ + título hero + ＋, misma geometría que el header de la lista.
  billHeader: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.lg,
    paddingBottom:     spacing.sm,
  },
  billHeaderTitle: {
    ...textStyles.title,
    color:      th.colors.text,
    flex:       1,
  },
  billBody: {
    paddingHorizontal: spacing.lg,
    paddingTop:        spacing.md,
    paddingBottom:     spacing.xxl,
    gap:               spacing.lg,
  },

  // Tarjetas resumen — `statTile` de Progress con el valor a `card-title`
  // (`itemTitle`, Black 16) en vez de `title` (Black 22): son importes, no contadores de 1-3
  // dígitos. `adjustsFontSizeToFit` cubre los que aun así no entren.
  billTilesRow: { flexDirection: 'row', gap: spacing.md },
  billTile: {
    flex:              1,
    height:            86,
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.lg,
    paddingHorizontal: spacing.sm2,
    alignItems:        'center',
    justifyContent:    'center',
    gap:               spacing.sm,
    overflow:          'hidden',
  },
  billTileValue: {
    ...textStyles.itemTitle,
    textAlign:   'center',
    fontVariant: ['tabular-nums'],
  },
  // La etiqueta va ARRIBA de la cifra y en `mutedLight`: aquí nombra el dato,
  // no lo remata (al revés que en las cards de Progress).
  billTileLabel: {
    ...textStyles.caps,
    textTransform: 'uppercase',
    color:         th.colors.mutedLight,
    textAlign:     'center',
  },

  billFilters: { gap: spacing.sm },

  // ── Entradas ──
  billList: { gap: spacing.sm },
  billCard: {
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical:   spacing.md,
    gap:               spacing.sm2,
  },
  billCardLine: {
    flexDirection:  'row',
    alignItems:     'center',
    justifyContent: 'space-between',
    gap:            spacing.md,
  },
  billCardName: {
    ...textStyles.itemTitle,
    color:      th.colors.text,
    flexShrink: 1,
  },
  // Importe a `card-type` (12) y no a `card-title` (16): es el mismo peso que el
  // número de "Semana NN" en la tarjeta de cliente, y deja el nombre de titular.
  billCardAmount: {
    ...textStyles.labelStrong,
    color:       th.colors.text,
    flexShrink:  0,
    fontVariant: ['tabular-nums'],
  },
  billCardMeta: {
    ...textStyles.body,
    color:      th.colors.mutedLight,
    flexShrink: 1,
  },
  // Pill de estado: geometría de la antigua pill de atención un escalón por debajo (radius/xs,
  // padding sm/xs2, `spacing-tag` en vez de `card-type`).
  billPill: {
    paddingHorizontal: spacing.sm,
    paddingVertical:   spacing.xs2,
    borderRadius:      th.radius.xs,
    flexShrink:        0,
  },
  billPillText: { ...textStyles.caps, textTransform: 'uppercase' },
  billEmpty: {
    ...textStyles.body,
    color:           th.colors.mutedLight,
    textAlign:       'center',
    paddingVertical: spacing.xl,
  },

  // ── Piezas comunes de hoja (alta de cliente / nuevo programa) ──
  // Mismos nombres y valores que las hojas del editor de programa: cuerpo con
  // gap `space/lg`, etiqueta `spacing-tag` mutedLight en mayúsculas, y campos
  // sobre `surface` porque el fondo de la hoja YA es `bg`.
  formSheetBody: { gap: spacing.lg, paddingBottom: spacing.sm },
  sheetLabel: {
    ...textStyles.caps,
    color:         th.colors.mutedLight,
    textTransform: 'uppercase',
    marginBottom:  spacing.sm,
  },
  sheetHint: {
    ...textStyles.body,
    color:        th.colors.mutedLight,
    lineHeight:   17,
    marginBottom: spacing.sm,
  },
  sheetInput: {
    ...textStyles.labelStrong,
    color:             th.colors.text,
    backgroundColor:   th.colors.surface,
    borderRadius:      th.radius.sm,
    paddingHorizontal: spacing.md,
    paddingVertical:   spacing.md,
  },
  // Botón que avanza, al final del cuerpo — mismo que el de la hoja de cobro.
  sheetCta: {
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
    marginTop:       spacing.sm,
  },
  sheetCtaText: { ...textStyles.button, color: th.colors.onAccent },
  weeksGroup: { gap: spacing.sm },
  // Hoja «Asignar programa»: el aviso de reemplazo (el naranja de `clientReplaces`
  // de Plantillas) y las listas sin el aire de entre secciones — ya lo pone el
  // `gap` de `formSheetBody`.
  assignReplaces: { ...textStyles.body, color: th.colors.orange, marginBottom: spacing.md },
  assignSection:  { marginBottom: 0 },
  // En el pie de la hoja: el margen de arriba ya lo pone el propio pie.
  assignCta:      { marginTop: 0 },
  // Lista de plantillas: filas de hoja (`sheetRowBase`) con el tinte accent de
  // seleccionado que ya usan las tarjetas del onboarding y las filas activas
  // del planificador.
  templateList: { gap: spacing.sm },
  templateRow:  { ...sheetRowBase(th), backgroundColor: th.colors.surface },
  templateRowOn: {
    backgroundColor: th.tint.accent10,
    borderWidth:     borders.thin,
    borderColor:     th.tint.accent50,
  },
  // Las dos opciones del alta (C28): la fila de plantilla con icono y una
  // línea que explica la opción.
  // Borde transparente siempre: la elegida lo tiene en acento y, si solo
  // ella lo llevara, el contenido saltaría 1 px al marcarla.
  modeRow:   { alignItems: 'center', gap: spacing.md, justifyContent: 'flex-start', borderWidth: borders.thin, borderColor: 'transparent' },
  modeCheck: { width: 14, textAlign: 'center' },
  modeTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  modeSub:   { ...textStyles.body, lineHeight: 19, color: th.colors.mutedLight },
  modeHint:  { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.sm, marginLeft: spacing.xs2 },
  clientCheck: { ...textStyles.labelStrong, color: th.colors.accent },
  templateRowNameOn: { color: th.colors.accent },

  // ── Hoja de alta de cobro ──
  billSecLabel: {
    ...textStyles.caps,
    textTransform: 'uppercase',
    color:         th.colors.mutedLight,
    marginBottom:  spacing.sm,
  },
  // Selector de cliente (barra) + menú desplegable con buscador.
  billSelect: {
    flexDirection:     'row',
    alignItems:        'center',
    justifyContent:    'space-between',
    gap:               spacing.sm,
    height:            42,
    paddingHorizontal: spacing.md,
    borderRadius:      th.radius.sm,
    backgroundColor:   th.colors.surface2,
  },
  // Abierta: esquinas inferiores rectas para fundirse con el menú de debajo
  // (mismo recurso que el desplegable de ejercicios de Progress).
  billSelectOpen: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  billSelectText: { ...textStyles.itemTitle, color: th.colors.text, flexShrink: 1 },
  // El grupo entero se eleva sobre los campos siguientes (hermanos dentro de
  // `billSheetBody`); el ancla da el contexto de posición al menú absoluto.
  billDropField:  { zIndex: 100 },
  billDropAnchor: { zIndex: 100 },
  billDropList: {
    position:                'absolute',
    top:                     '100%',
    left:                    0,
    right:                   0,
    zIndex:                  100,
    elevation:               12,   // en Android es esto, no zIndex, lo que lo pone encima
    backgroundColor:         th.colors.bg,
    borderBottomLeftRadius:  th.radius.sm,
    borderBottomRightRadius: th.radius.sm,
    overflow:                'hidden',
    shadowColor:   '#000',
    shadowOffset:  { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius:  10,
  },
  billDropSearch: {
    flexDirection:     'row',
    alignItems:        'center',
    gap:               spacing.sm,
    height:            42,
    paddingHorizontal: spacing.md,
  },
  // `padding: 0` obligatorio: si no, Android le añade el suyo y el campo deja
  // de casar con el alto de la fila (§8 de docs/UI-MIGRATION.md).
  billDropSearchInput: {
    flex:    1,
    padding: 0,
    ...textStyles.body,
    color:   th.colors.text,
  },
  billDropItem: {
    paddingVertical:   spacing.md,
    paddingHorizontal: spacing.md,
  },
  billDropItemSel:  { backgroundColor: th.tint.accent10 },
  billDropItemText: { ...textStyles.body, color: th.colors.mutedLight },
  billDropEmpty: {
    ...textStyles.body,
    color:           th.colors.mutedLight,
    textAlign:       'center',
    paddingVertical: spacing.lg,
  },

  billFieldRow: { flexDirection: 'row', gap: spacing.sm },
  // Alto fijo + `padding: 0`: con `paddingVertical` Android suma el suyo y los
  // dos campos de la fila (fecha / importe) salen con alturas distintas.
  billInput: {
    height:            42,
    paddingVertical:   0,
    paddingHorizontal: spacing.md,
    borderRadius:      th.radius.sm,
    backgroundColor:   th.colors.surface2,
    ...textStyles.itemTitle,
    color:             th.colors.text,
  },
  billCta: {
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.accent,
    alignItems:      'center',
    justifyContent:  'center',
    marginTop:       spacing.sm,
  },
  billCtaText: { ...textStyles.button, color: th.colors.onAccent },

  // ── Calendario (hoja de fecha) ──
  calBody: { paddingBottom: spacing.sm, gap: spacing.md },
  calNav:  { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calMonth: { ...textStyles.itemTitle, color: th.colors.text },
  calNavBtn: {
    width:           34,
    height:          34,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface2,
    alignItems:      'center',
    justifyContent:  'center',
  },
  calGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calCell: {
    width:          `${100 / 7}%`,
    aspectRatio:    1,
    alignItems:     'center',
    justifyContent: 'center',
  },
  calWeekDay: { ...textStyles.caps, color: th.colors.mutedLight },
  calDay: {
    width:          34,
    height:         34,
    borderRadius:   th.radius.full,
    alignItems:     'center',
    justifyContent: 'center',
  },
  calDaySel:     { backgroundColor: th.colors.accent },
  calDayToday:   { borderWidth: borders.thin, borderColor: th.tint.accent50 },
  calDayText:    { ...textStyles.labelStrong, color: th.colors.text },
  calDayTextSel: { color: th.colors.onAccent },

});

