/**
 * ClientSessions — la ficha de un cliente: sus sesiones y sus sesiones libres.
 *
 * `ClientSessions` es la de un cliente SIN app: sus sesiones como las vería él
 * en su Inicio, con EMPEZAR, y la puerta para apuntar lo que ya hizo
 * (docs/specs/C05-trainer-logging.md §3.1-3.2). El entrenador hace de su app, así
 * que las piezas son las de Inicio (`SessionList`), leídas contra el historial
 * del cliente. La ficha de un cliente conectado no la usa: allí entrena él.
 *
 * `ClientFreeSessions` son sus sesiones libres, con y sin app
 * (docs/specs/C06-group-classes.md §4.1 y §4.6).
 */
import { useState, useMemo } from 'react';
import { View, TouchableOpacity, StyleSheet, Share } from 'react-native';
import { Text } from './ui/Text';
import Svg, { Path } from 'react-native-svg';
import Reanimated, { LinearTransition } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';

import { useStore } from '../../store/useStore';
import DragSheet from './DragSheet';
import SheetRow from './ui/SheetRow';
import { ROW_ICON } from './ui/rowIcons';
import ProBadge from './ui/ProBadge';
import { useFreeGates } from '../useFreeGates';
import { ExerciseLines, SessionRow, TodayCard, SectionHeader } from './SessionList';
import { FOLD_MS } from './ui/collapseOut';
import { startCta, relativeTime } from '../utils/sessionRowText';
import { sessionPlan } from '../utils/sessionPlan';
import { sessionStats } from '../utils/sessionStats';
import { sessionToText } from '../utils/sessionText';
import { recentExerciseRefs } from '../utils/exerciseLinks';
import { useWeightUnit } from '../hooks/useWeightUnit';
import { useLastDays } from '../hooks/useLastDays';
import { spacing, textStyles } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

import { confirmDiscardActive } from './ui/confirmDiscard';
function PencilGlyph({ color }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
    </Svg>
  );
}

function lastOfIn(log, templateId) {
  for (let i = log.length - 1; i >= 0; i--) if (log[i].sessionTemplateId === templateId) return log[i];
  return null;
}

/**
 * Empezar o apuntar un entreno de este cliente. Descartar uno a medias se
 * confirma, sea mío o de otro cliente; el suyo a medias se retoma.
 */
function useClientStart(client) {
  const { t }         = useTranslation();
  const navigation    = useNavigation();
  const activeSession = useStore((s) => s.activeSession);
  const startSession  = useStore((s) => s.startSession);

  const guard = (fn) => {
    if (!activeSession.templateId) { fn(); return; }
    confirmDiscardActive(t, fn);
  };
  const mine = activeSession.forClient === client.id;
  return {
    activeId: mine ? activeSession.templateId : null,
    start: (templateId) => {
      if (mine && activeSession.templateId === templateId) { navigation.navigate('Workout'); return; }
      guard(() => startSession(templateId, { forClient: client.id }));
    },
    logAt: (templateId, ts) => guard(() => startSession(templateId, { forClient: client.id, loggedAt: ts, logOnly: true })),
  };
}

/**
 * COMPARTIR (C05-trainer-logging.md §5): la sesión como texto, con los pesos de
 * hoy sacados de SU historial, a la hoja de compartir del sistema — que ya
 * trae WhatsApp y «Copiar».
 */
function useShareSession(program, log, allExercises, clientName) {
  const { t, i18n } = useTranslation();
  const { fmt }     = useWeightUnit();
  const getEffectiveTemplate = useStore((s) => s.getEffectiveTemplate);
  return (templateId) => {
    const template = getEffectiveTemplate(templateId);
    if (!template) return;
    const message = sessionToText(template, allExercises, t, {
      language: i18n.language,
      fmtWeight: fmt,
      clientName,
      logs: log,
      at: Date.now(),
      recentExercises: (exConfig) => recentExerciseRefs({
        workoutLog: log, program, templateId, exConfig, getTemplate: getEffectiveTemplate,
      }, 3).map((r) => r.exercise),
    });
    Share.share({ message }).catch(() => {});
  };
}

/** Qué sesión: su letra y su nombre. `wrap` para cuando entran también las libres. */
export function SessionChips({ sessions, selected, onSelect, wrap = false }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.chips, wrap && styles.chipsWrap]}>
      {sessions.map((s) => {
        const on = s.templateId === selected;
        return (
          <TouchableOpacity
            key={s.templateId}
            style={[styles.chip, styles.chipTall, wrap && styles.chipWrap, on && styles.chipOn]}
            onPress={() => onSelect(s.templateId)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            {s.label ? (
              <>
                <Text style={[styles.chipNum, on && styles.chipTextOn]}>{s.label}</Text>
                <Text style={[styles.chipSub, on && styles.chipSubOn]} numberOfLines={1}>{s.name}</Text>
              </>
            ) : (
              // Sin letra (una sesión libre, un cliente) el nombre es lo que se lee.
              <Text style={[styles.chipName, on && styles.chipTextOn]} numberOfLines={2}>{s.name}</Text>
            )}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/** Cuándo: los 7 días de `useLastDays`. */
export function DayChips({ days, selected, onSelect }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.chips}>
      {days.map((d, i) => {
        const on = i === selected;
        return (
          <TouchableOpacity
            key={d.ts}
            style={[styles.chip, on && styles.chipOn]}
            onPress={() => onSelect(i)}
            activeOpacity={0.75}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.chipTop, on && styles.chipTopOn]} numberOfLines={1}>{d.top.toUpperCase()}</Text>
            <Text style={[styles.chipNum, on && styles.chipTextOn]}>{d.num}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

/**
 * Hoja «Apuntar sesión pasada» (§3.2): qué sesión y qué día, y se abre el
 * Workout en modo registro. Hoy también vale: lo que decide el modo es la
 * entrada, no la fecha. La otra salida es pegar el texto que te devolvió (§6.4).
 */
function LogPastSheet({ visible, sessions, heroId, onClose, onLog, onPaste }) {
  const { t } = useTranslation();
  const styles = useThemedStyles(makeStyles);
  const [tplId, setTplId] = useState(heroId);
  const [dayIdx, setDayIdx] = useState(0);
  // La hoja se monta al abrirse: «hoy» es el de ese momento.
  const days = useLastDays();
  const selected = tplId ?? heroId;

  return (
    <DragSheet visible={visible} onClose={onClose} title={t('clients.logPast.title')}>
      <View style={styles.sheetBody}>
        <Text style={styles.sheetLabel}>{t('clients.logPast.which').toUpperCase()}</Text>
        <SessionChips sessions={sessions} selected={selected} onSelect={setTplId} />

        <Text style={styles.sheetLabel}>{t('clients.logPast.when').toUpperCase()}</Text>
        <DayChips days={days} selected={dayIdx} onSelect={setDayIdx} />

        <Text style={styles.sheetHint}>{t('clients.logPast.hint')}</Text>

        <TouchableOpacity
          style={styles.cta}
          onPress={() => onLog(selected, days[dayIdx].ts)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.ctaText}>{t('clients.logPast.btn')}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.pasteBtn} onPress={onPaste} activeOpacity={0.75} accessibilityRole="button">
          <Text style={styles.pasteBtnText}>{t('paste.fromSheet')}</Text>
        </TouchableOpacity>
      </View>
    </DragSheet>
  );
}

export default function ClientSessions({ client, program, days, log, fold }) {
  const { t }  = useTranslation();
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);

  const navigation = useNavigation();
  const [logPast, setLogPast] = useState(false);

  const { activeId, start, logAt } = useClientStart(client);
  // Congelado (M01 §4.5): EMPEZAR y APUNTAR llevan PRO y abren el paywall ya,
  // sin pasar por la hoja de días.
  const { gates, gate } = useFreeGates();
  const lock = gates.client(client.id);
  const getEffectiveTemplate = useStore((s) => s.getEffectiveTemplate);
  const exerciseLibrary      = useStore((s) => s.exerciseLibrary);
  const customExercises      = useStore((s) => s.customExercises);
  const allExercises = useMemo(
    () => ({ ...exerciseLibrary, ...customExercises }),
    [exerciseLibrary, customExercises],
  );

  const sessions = days
    .map((d) => ({ templateId: d.sessionTemplateId, template: getEffectiveTemplate(d.sessionTemplateId) }))
    .filter((d) => d.template)
    .map((d) => ({ ...d, label: d.template.label ?? '', name: d.template.name ?? '' }));
  const byId = new Map(sessions.map((d) => [d.templateId, d]));
  const share = useShareSession(program, log, allExercises, client.name);

  const plan = sessionPlan({
    days: sessions.map((d) => ({ templateId: d.templateId, label: d.label })),
    log,
    t,
    order: program.sessionOrder,
  });

  const heroMeta = (d) => {
    const stats = sessionStats(d.template, allExercises);
    const rel   = relativeTime(lastOfIn(log, d.templateId)?.timestamp, t);
    return [
      t('home.sessionMeta', { count: stats.exercises, minutes: stats.minutes }),
      rel ? t('home.heroMetaLast', { rel: rel.toLowerCase() }) : t('home.firstTime').toLowerCase(),
    ].join(' · ');
  };

  if (!program || sessions.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <SectionHeader label={t('clients.sessionsTitle').toUpperCase()} count={plan.subtitle} />
      <View style={styles.group}>
        {plan.rows.map((row) => {
          const d = byId.get(row.templateId);
          if (!d) return null;
          const active = activeId === row.templateId;
          const cta    = startCta(t, d.label, { active, done: row.isDone });
          const a11y   = `${t('workout.sessionLabel', { label: row.marker })}, ${d.name}`;
          const lines  = <ExerciseLines template={d.template} allExercises={allExercises} />;

          if (row.isHero) {
            return (
              <TodayCard
                key={row.templateId}
                marker={row.marker}
                // «Le toca», no «Mi entreno de hoy»: el entreno es suyo.
                flag={t('clients.sessionFlag')}
                name={d.name}
                meta={heroMeta(d)}
                {...fold.row(row.templateId)}
                cta={cta}
                locked={!!lock}
                onStart={gate(lock, () => start(row.templateId))}
                onShare={() => share(row.templateId)}
                a11yLabel={`${plan.heroLabel}, ${a11y}`}
              >
                {lines}
              </TodayCard>
            );
          }
          const rel = relativeTime(lastOfIn(log, row.templateId)?.timestamp, t);
          return (
            <SessionRow
              key={row.templateId}
              marker={row.marker}
              name={d.name}
              meta={row.isDone && rel
                ? rel.toLowerCase()
                : t('home.rowMinutes', { minutes: sessionStats(d.template, allExercises).minutes })}
              done={row.isDone}
              {...fold.row(row.templateId)}
              cta={cta}
              locked={!!lock}
              onStart={gate(lock, () => start(row.templateId))}
              onShare={() => share(row.templateId)}
              a11yLabel={a11y}
            >
              {lines}
            </SessionRow>
          );
        })}
      </View>

      {/* Con `layout`, como todo lo que queda debajo de una sesión: sin él
          salta a su sitio mientras la tarjeta sigue plegándose. */}
      <Reanimated.View layout={LinearTransition.duration(FOLD_MS)}>
        <TouchableOpacity
          style={styles.logPastBtn}
          onPress={gate(lock, () => setLogPast(true))}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <PencilGlyph color={th.colors.text} />
          <Text style={styles.logPastText}>{t('clients.logPast.open')}</Text>
          {!!lock && <ProBadge />}
        </TouchableOpacity>
      </Reanimated.View>

      {/* Montada solo mientras está abierta: así arranca siempre en la que
          toca y en Hoy. */}
      {logPast && (
        <LogPastSheet
          visible
          sessions={sessions}
          heroId={plan.heroTemplateId}
          onClose={() => setLogPast(false)}
          onLog={(templateId, ts) => { setLogPast(false); logAt(templateId, ts); }}
          onPaste={() => { setLogPast(false); navigation.navigate('PasteWorkout', { clientId: client.id }); }}
        />
      )}
    </View>
  );
}

/**
 * Las sesiones libres de un cliente (C06-group-classes.md §4.1, C24): las que le
 * creaste o le asignaste desde Plantillas. Sin app, se entrenan desde aquí;
 * con app le llegan con su programa y aquí solo se consultan y se editan.
 */
export function ClientFreeSessions({ client, canStart, readOnly = false, log, fold }) {
  const { t }      = useTranslation();
  const th         = useTheme();
  const styles     = useThemedStyles(makeStyles);
  const navigation = useNavigation();
  // null · 'menu' · 'templates': las dos hojas de «+ Sesión libre», como en Inicio.
  const [sheet,  setSheet]  = useState(null);

  const sessionTemplates   = useStore((s) => s.sessionTemplates);
  const createFreeTemplate = useStore((s) => s.createFreeTemplate);
  const copyFreeTemplate   = useStore((s) => s.copyFreeTemplate);
  const showToast          = useStore((s) => s.showToast);
  const exerciseLibrary    = useStore((s) => s.exerciseLibrary);
  const customExercises    = useStore((s) => s.customExercises);
  const allExercises = useMemo(
    () => ({ ...exerciseLibrary, ...customExercises }),
    [exerciseLibrary, customExercises],
  );
  const { activeId, start } = useClientStart(client);
  const share = useShareSession(null, log, allExercises, client.name);
  const { gates, gate } = useFreeGates();
  const lock       = gates.client(client.id);

  const all     = Object.values(sessionTemplates).filter((tpl) => !tpl.programId);
  const his     = all.filter((tpl) => tpl.owner === client.id);
  // Mis plantillas de sesión (§4.6).
  const library = all.filter((tpl) => tpl.kind === 'template')
    .sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const nameOf  = (tpl) => tpl.name || t('freeSession.templateUnnamed');
  const edit    = (templateId) => navigation.navigate('SessionEditor', { templateId, editorBase: true });
  const metaOf  = (tpl) => [
    t('freeSession.templateExercises', { count: tpl.exercises?.length ?? 0 }),
    (tpl.blocks?.length ?? 0) > 0 ? t('freeSession.templateBlocks', { count: tpl.blocks.length }) : null,
  ].filter(Boolean).join(' · ');

  return (
    <Reanimated.View layout={LinearTransition.duration(FOLD_MS)} style={styles.freeWrap}>
      {his.length > 0 && (
        <>
          <SectionHeader label={t('freeSession.sectionTitle').toUpperCase()} />
          <View style={styles.group}>
            {his.map((tpl, i) => {
              const rel  = relativeTime(lastOfIn(log, tpl.id)?.timestamp, t);
              return (
                <SessionRow
                  key={tpl.id}
                  marker={String(i + 1).padStart(2, '0')}
                  // Número en el gris de las hechas, como en Inicio (U31).
                  markerMuted
                  name={nameOf(tpl)}
                  meta={rel
                    ? rel.toLowerCase()
                    : t('home.rowMinutes', { minutes: sessionStats(tpl, allExercises).minutes })}
                  done={false}
                  {...fold.row(tpl.id)}
                  cta={startCta(t, '', { active: activeId === tpl.id, done: false })}
                  // Solo sin app se empieza desde aquí: con código, la
                  // entrena él (C05-trainer-logging.md §4.0.2).
                  onStart={canStart ? gate(lock, () => start(tpl.id)) : undefined}
                  onEdit={readOnly ? undefined : gate(lock, () => edit(tpl.id))}
                  locked={!!lock}
                  onShare={() => share(tpl.id)}
                  a11yLabel={`${t('freeSession.badge')}, ${nameOf(tpl)}`}
                >
                  <ExerciseLines template={tpl} allExercises={allExercises} />
                </SessionRow>
              );
            })}
          </View>
        </>
      )}

      {/* De otra cuenta (N-19): se consultan, no se crean ni se editan. */}
      {!readOnly && <Reanimated.View layout={LinearTransition.duration(FOLD_MS)}>
        {lock ? (
          // Bloqueado pierde el contorno lima de «crear» (M01 §4.11).
          <TouchableOpacity style={[styles.freeBtn, styles.freeBtnLocked]} onPress={gate(lock)} activeOpacity={0.75} accessibilityRole="button">
            <Text style={[styles.freeBtnText, { color: th.colors.text }]}>{t('freeSession.btn')}</Text>
            <ProBadge />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={styles.freeBtn} onPress={() => setSheet('menu')} activeOpacity={0.75} accessibilityRole="button">
            <Text style={styles.freeBtnText}>{t('freeSession.btn')}</Text>
          </TouchableOpacity>
        )}
      </Reanimated.View>}

      {sheet === 'menu' && (
        <DragSheet visible onClose={() => setSheet(null)} title={t('clients.freeSheet.title', { name: client.name })}>
          {/* Con app, la sesión viaja con su programa: sin programa no le llega. */}
          {!canStart && !client.activeProgramId && (
            <Text style={[styles.sheetHint, styles.sheetHintTop]}>{t('templates.assignSession.noProgram')}</Text>
          )}
          <View style={styles.sheetGroup}>
            <SheetRow
              isFirst
              isLast={library.length === 0}
              icon={ROW_ICON.new}
              label={t('clients.freeSheet.blank')}
              sub={t('clients.freeSheet.blankDesc')}
              subLines={0}
              minHeight={62}
              onPress={() => { setSheet(null); const id = createFreeTemplate(null, client.id); if (id) edit(id); }}
            />
            {/* Como en Inicio: las plantillas detrás de una fila con su número,
                y no todas de golpe en esta hoja — con veinte no se encontraba
                nada. El cambio de hoja es inmediato (iOS no presenta un Modal
                mientras otro se va). */}
            {library.length > 0 && (
              <SheetRow
                isLast
                icon={ROW_ICON.preset}
                label={t('freeSession.fromTemplates')}
                value={String(library.length)}
                sub={t('freeSession.fromTemplatesDesc')}
                subLines={0}
                minHeight={62}
                onPress={() => setSheet('templates')}
              />
            )}
          </View>
        </DragSheet>
      )}

      {sheet === 'templates' && (
        <DragSheet visible onClose={() => setSheet(null)} title={t('freeSession.templatesTitle')}>
          <View style={styles.sheetGroup}>
            {library.map((tpl, i) => (
              <SheetRow
                key={tpl.id}
                icon={ROW_ICON.preset}
                isFirst={i === 0}
                isLast={i === library.length - 1}
                label={nameOf(tpl)}
                sub={metaOf(tpl)}
                minHeight={62}
                onPress={() => {
                  setSheet(null);
                  if (copyFreeTemplate(tpl.id, { owner: client.id })) {
                    showToast(t('clients.freeSheet.assigned', { name: client.name }), 2200, 'success');
                  }
                }}
              />
            ))}
          </View>
        </DragSheet>
      )}
    </Reanimated.View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  wrap:     { marginTop: spacing.sm },
  freeWrap: { marginTop: spacing.lg },
  group:    { gap: spacing.xs2 },

  // Secundario sólido, el mismo que «Editar programa» (`apBtn`): no es un
  // «＋» de crear algo, es la otra forma de apuntar.
  logPastBtn: {
    flexDirection:   'row',
    alignItems:      'center',
    justifyContent:  'center',
    gap:             spacing.sm2,
    height:          44,
    borderRadius:    th.radius.md,
    backgroundColor: th.colors.surface2,
    marginTop:       spacing.md,
  },
  logPastText: { ...textStyles.button, color: th.colors.text },

  // El «＋ Sesión libre» de Inicio: contorno lima, es crear algo.
  freeBtn: {
    paddingVertical:   spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius:      th.radius.md,
    borderWidth:       0.5,
    borderColor:       th.tint.accent50,
    alignItems:        'center',
    marginTop:         spacing.md,
  },
  freeBtnText: { ...textStyles.button, color: th.colors.accent },
  freeBtnLocked: { flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, borderColor: th.colors.border },

  // ── Hojas ──
  sheetGroup: { gap: spacing.xs, paddingBottom: spacing.sm },
  sheetBody:  { gap: spacing.sm, paddingBottom: spacing.sm },
  sheetLabel: { ...textStyles.caps, color: th.colors.mutedLight, marginTop: spacing.sm, marginBottom: spacing.xs2 },
  sheetHint:  { ...textStyles.body, color: th.colors.mutedLight, marginTop: spacing.sm },
  sheetHintTop: { marginTop: 0, marginBottom: spacing.sm },
  // Chips de `NumberChips`: mismo ancho, `surface`, activo en acento.
  chips: { flexDirection: 'row', gap: spacing.sm },
  chip: {
    flex:            1,
    minWidth:        0,
    alignItems:      'center',
    paddingVertical: spacing.sm,
    borderRadius:    th.radius.sm,
    backgroundColor: th.colors.surface,
  },
  chipTall:   { paddingVertical: spacing.sm2, paddingHorizontal: spacing.xs2 },
  chipsWrap:  { flexWrap: 'wrap' },
  chipName:   { ...textStyles.labelStrong, color: th.colors.mutedLight, textAlign: 'center' },
  chipWrap:   { flex: 0, flexBasis: '22%', flexGrow: 1 },
  chipOn:     { backgroundColor: th.colors.accent },
  chipTop:    { ...textStyles.label, color: th.colors.mutedLight },
  chipTopOn:  { color: th.colors.onAccent },
  chipNum:    { ...textStyles.itemTitle, color: th.colors.mutedLight },
  chipTextOn: { color: th.colors.onAccent },
  chipSub:    { ...textStyles.label, color: th.colors.mutedLight },
  chipSubOn:  { color: th.colors.onAccent },
  cta: {
    backgroundColor: th.colors.accent,
    borderRadius:    th.radius.md,
    padding:         14,
    alignItems:      'center',
    marginTop:       spacing.md,
  },
  ctaText: { ...textStyles.button, color: th.colors.onAccent },
  // La otra salida de la hoja: secundaria, sin caja.
  pasteBtn:     { alignItems: 'center', paddingVertical: spacing.md },
  pasteBtnText: { ...textStyles.button, color: th.colors.accent },
});
