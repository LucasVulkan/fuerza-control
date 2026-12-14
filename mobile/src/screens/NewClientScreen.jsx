/**
 * Alta de cliente en un solo formulario (docs/specs/C11-herramientas-entrenador.md §3, C11-01).
 * Maqueta: docs/mockups/alta-cliente-4.html, pantalla «1 · Alta».
 *
 * La ficha se construye mientras se escribe: arriba, pegada, la carta del cliente
 * (inicial con su color, anillo y barra de secciones hechas, tres datos); debajo,
 * seis secciones con las mismas tarjetas que Info en la ficha. Solo el nombre es
 * obligatorio. Todo el formulario vive aquí: si el plan gratis para el alta, al
 * volver del paywall sigue relleno. Crear manda todo a `createClient` en un paso.
 */
import { useState, useMemo, useEffect, useRef } from 'react';
import { View, ScrollView, TouchableOpacity, Pressable, StyleSheet, KeyboardAvoidingView, Platform, Share } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Svg, { Path, Circle } from 'react-native-svg';
import Reanimated, {
  useSharedValue, useAnimatedStyle, useAnimatedProps, withTiming, withSequence, withSpring, withDelay, FadeIn, FadeInDown, Easing,
} from 'react-native-reanimated';
import * as Haptics from 'expo-haptics';

import { useStore } from '../../store/useStore';
import { Text, TextInput } from '../components/ui/Text';
import ScreenHeader from '../components/ui/ScreenHeader';
import DragSheet from '../components/DragSheet';
import ProBadge from '../components/ui/ProBadge';
import TrainerSyncModal from '../components/TrainerSyncModal';
import { ChevronDown } from '../components/ui/EditorIcons';
import { BillDateSheet } from './ClientsScreen';
import { CHECKIN_ICON, CHECKIN_ITEMS } from '../components/checkInIcons';
import { useFreeGates, usePlanClients } from '../useFreeGates';
import { useWeightUnit } from '../hooks/useWeightUnit';
import { IDENTITY_OPTIONS, LEVEL_IDS, EQUIP_IDS, LIMIT_IDS, toggleExclusive } from '../components/onboarding/proposalData';
import { EQUIP_PRESETS, EQUIP_PRESET_IDS, presetOf } from '../utils/equipmentPresets';
import { TIMES } from './onboarding/screens/selfProgram';
import { rankArchetypes } from '../data/archetypes';
import { METRIC_DEFAULTS, metricName, displayUnit, parseMetricValue } from '../utils/metrics';
import { parseBodyWeight } from '../utils/bodyWeight';
import { nextCheckInDate } from '../utils/checkInDue';
import { nextIdentityColor, initialsOf } from '../utils/identityColor';
import { filterBySearch } from '../utils/searchText';
import { FREE } from '../utils/freePlan';
import { inviteUrl } from '../config/web';
import { spacing, textStyles, borders, withOpacity, IDENTITY_COLORS } from '../theme';
import { useTheme, useThemedStyles } from '../useTheme';

const DAYS     = [2, 3, 4, 5, 6];
const EVERY    = [0, 1, 2, 4];              // 0 = nunca; si no, semanas
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];     // getDay(), de lunes a domingo
const EXTRA_METRICS = METRIC_DEFAULTS.filter((m) => m.id !== 'waist');
const NO_GOALS = [];

const isoOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayIso = () => isoOf(new Date());

const emptyForm = () => ({
  name: '', mode: null, since: todayIso(),
  fullName: '', phone: '', email: '',
  goal: null, level: null, days: null, minutes: null, equipment: null, limitations: [],
  weight: '', measures: { waist: '' },
  every: null, weekday: null,
  notes: '', tags: [],
});

/** «**negrita**» → trozos en lima dentro del texto. */
function Rich({ text, style, strong }) {
  const parts = String(text).split('**');
  return <Text style={style}>{parts.map((p, i) => (i % 2 ? <Text key={i} style={strong}>{p}</Text> : p))}</Text>;
}

// ── La carta ──────────────────────────────────────────────────────────────────

const AnimatedCircle = Reanimated.createAnimatedComponent(Circle);
const RING = 56;
const RING_R = (RING - 4) / 2;
const RING_C = 2 * Math.PI * RING_R;
const springy = (to) => withSequence(withTiming(to, { duration: 180, easing: Easing.out(Easing.cubic) }), withSpring(1, { damping: 8, stiffness: 220 }));

function Ring({ progress }) {
  const th = useTheme();
  const p  = useSharedValue(progress);
  useEffect(() => { p.set(withTiming(progress, { duration: 500 })); }, [progress, p]);
  const props = useAnimatedProps(() => ({ strokeDashoffset: RING_C * (1 - p.get()) }));
  return (
    <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
      <Circle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={th.colors.surface3} strokeWidth={3} fill="none" />
      <AnimatedCircle cx={RING / 2} cy={RING / 2} r={RING_R} stroke={th.colors.accent} strokeWidth={3} fill="none"
        strokeDasharray={RING_C} animatedProps={props} strokeLinecap="round" rotation={-90} origin={`${RING / 2}, ${RING / 2}`} />
    </Svg>
  );
}

/** Tramo de la barra: se enciende con un estirón vertical la primera vez. */
function Seg({ on, pulse }) {
  const th = useTheme();
  const sy = useSharedValue(1);
  useEffect(() => { if (pulse) sy.set(springy(2.4)); }, [pulse, sy]);
  const st = useAnimatedStyle(() => ({ transform: [{ scaleY: sy.get() }] }));
  return <Reanimated.View style={[{ flex: 1, height: 6, borderRadius: 1.5, backgroundColor: on ? th.colors.accent : th.colors.surface3 }, st]} />;
}

/** «+ Contacto» que sube desde su tramo y se desvanece (1,1 s). */
function Gain({ x, label, onDone }) {
  const styles = useThemedStyles(makeStyles);
  const y = useSharedValue(6);
  const o = useSharedValue(0);
  useEffect(() => {
    y.set(withTiming(-26, { duration: 1100, easing: Easing.out(Easing.cubic) }));
    o.set(withSequence(withTiming(1, { duration: 220 }), withTiming(0, { duration: 880 })));
    const tm = setTimeout(onDone, 1150);
    return () => clearTimeout(tm);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const st = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ translateX: -40 }, { translateY: y.get() }] }));
  return (
    <Reanimated.View pointerEvents="none" style={[styles.gain, { left: x }, st]}>
      <Text style={styles.gainText} numberOfLines={1}>{label}</Text>
    </Reanimated.View>
  );
}

/** Un dato de la carta: salta un poco al ponerse. */
function Stat({ value, label }) {
  const styles = useThemedStyles(makeStyles);
  const s = useSharedValue(1);
  useEffect(() => { if (value) s.set(springy(1.18)); }, [value, s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <View style={styles.stat}>
      <Reanimated.View style={[{ alignSelf: 'flex-start' }, st]}>
        <Text style={[styles.statVal, !value && styles.statEmpty]} numberOfLines={1}>{value || '—'}</Text>
      </Reanimated.View>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

function Card({ form, color, withApp, sections, doneKeys, pulses, gains, onGainDone, stats, sub }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const [barW, setBarW] = useState(0);
  const total = sections.length;
  const done  = sections.filter((k) => doneKeys.has(k)).length;
  const full  = done === total;
  const badge = useSharedValue(withApp && form.name ? 1 : 0);
  useEffect(() => { badge.set(withSpring(withApp && form.name.trim() ? 1 : 0, { damping: 9, stiffness: 200 })); }, [withApp, form.name, badge]);
  const badgeSt = useAnimatedStyle(() => ({ transform: [{ scale: badge.get() }] }));
  const named = !!form.name.trim();
  return (
    <View style={[styles.card, full && { borderColor: th.colors.accent }]}>
      <View style={styles.who}>
        <View style={styles.ringBox}>
          <Ring progress={total ? done / total : 0} />
          <View style={[styles.av, named && { backgroundColor: withOpacity(color, 0.18) }]}>
            <Text style={[styles.avText, named && { color }]}>{named ? initialsOf(form.name) : '?'}</Text>
          </View>
          <Reanimated.View style={[styles.appBadge, badgeSt]}>
            <Svg viewBox="0 0 24 24" width={13} height={13} fill="none" stroke={th.colors.text} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M8.5 2.5h7a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19V5a2.5 2.5 0 0 1 2.5-2.5zM11 18h2" />
            </Svg>
          </Reanimated.View>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.name, !named && { color: th.colors.muted }]} numberOfLines={1}>{named ? form.name.trim() : t('clients.new.card.noName')}</Text>
          <Rich text={sub} style={styles.sub} strong={{ color: th.colors.text }} />
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={styles.lvl}>{done}<Text style={styles.lvlOf}>/{total}</Text></Text>
          <Text style={[styles.lvlLabel, full && { color: th.colors.accent }]}>{t(full ? 'clients.new.card.complete' : 'clients.new.card.file')}</Text>
        </View>
      </View>
      <View style={styles.bar} onLayout={(e) => setBarW(e.nativeEvent.layout.width)}>
        {sections.map((k) => <Seg key={k} on={doneKeys.has(k)} pulse={pulses[k]} />)}
        {gains.map((g) => (
          <Gain key={g.id} x={(sections.indexOf(g.key) + 0.5) * (barW / total)} label={`+ ${t(`clients.new.sec.${g.key}`)}`} onDone={() => onGainDone(g.id)} />
        ))}
      </View>
      <View style={styles.stats}>
        <Stat value={stats.goal} label={t('clients.new.card.goal')} />
        <View style={styles.statSep} />
        <Stat value={stats.level} label={t('clients.new.card.level')} />
        <View style={styles.statSep} />
        <Stat value={stats.week} label={t('clients.new.card.week')} />
      </View>
    </View>
  );
}

// ── Secciones ─────────────────────────────────────────────────────────────────

/** El círculo con el número, que pasa a check lima y da un golpe de sello al tocar «Listo». */
function Check({ n, done, stamp }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const s = useSharedValue(1);
  useEffect(() => { if (stamp) s.set(springy(1.45)); }, [stamp, s]);
  const st = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  return (
    <Reanimated.View style={[styles.chk, done && styles.chkDone, st]}>
      {done
        ? <Svg viewBox="0 0 24 24" width={11} height={11} fill="none" stroke={th.colors.onAccent} strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>
        : <Text style={styles.chkNum}>{n}</Text>}
    </Reanimated.View>
  );
}

function Section({ n, title, summary, done, open, stamp, onToggle, onLayout, children }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.sec} onLayout={onLayout}>
      <TouchableOpacity style={styles.secHead} onPress={onToggle} activeOpacity={0.75}
        accessibilityRole="button" accessibilityState={{ expanded: open }}>
        <Check n={n} done={done} stamp={stamp} />
        <Text style={styles.secTitle}>{title}</Text>
        <Text style={[styles.secSum, done && { color: th.colors.mutedLight }]} numberOfLines={1}>{summary}</Text>
        <View style={open ? { transform: [{ rotate: '180deg' }] } : null}>
          <ChevronDown size={12} color={open ? th.colors.accent : th.colors.muted} />
        </View>
      </TouchableOpacity>
      {open && (
        <Reanimated.View entering={FadeIn.duration(180)} style={styles.secBody}>
          <View style={styles.secRule} />
          {children}
        </Reanimated.View>
      )}
    </View>
  );
}

function Field({ label, row, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={row ? { flex: 1, minWidth: 0 } : null}>
      <Text style={styles.lab} numberOfLines={1}>{label}</Text>
      {children}
    </View>
  );
}

function Input(props) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return <TextInput style={styles.f} placeholderTextColor={th.colors.muted} {...props} />;
}

/** Chip suelta (`chips`) o dentro de un segmentado (`seg`). */
function Chip({ label, sub, on, onPress, seg, children }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.75} accessibilityState={{ selected: !!on }}
      style={[seg ? styles.segChip : styles.chip, on && styles.chipOn]}>
      <View style={styles.chipRow}>
        <Text style={[styles.chipText, on && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
        {children}
      </View>
      {sub ? <Text style={[styles.chipSub, on && styles.chipTextOn]} numberOfLines={1}>{sub}</Text> : null}
    </TouchableOpacity>
  );
}

/** «+ Nuevo» que se convierte en un campo en línea: Intro guarda, vacío cancela. */
function AddChip({ label, placeholder, onAdd }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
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

function Reward({ on, text }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.reward, !on && { opacity: 0.45 }]}>
      <Svg viewBox="0 0 24 24" width={18} height={18} fill="none" stroke={on ? th.colors.accent : th.colors.mutedLight} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        <Path d="M12 3l2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z" />
      </Svg>
      <Rich text={text} style={[styles.rewardText, on && { color: th.colors.text }]} strong={{ color: th.colors.accent }} />
    </View>
  );
}

function NextButton({ done, label, onPress }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <TouchableOpacity style={[styles.nx, done && { backgroundColor: th.colors.accent }]} onPress={onPress} activeOpacity={0.85}>
      {done && <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={th.colors.onAccent} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><Path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>}
      <Text style={[styles.nxText, done && { color: th.colors.onAccent }]}>{label}</Text>
    </TouchableOpacity>
  );
}

/** «Crear cliente»: se rellena desde el dedo (450 ms, como U13) y entonces crea. */
function CreateButton({ label, disabled, nudge, onCreate }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [at, setAt] = useState({ x: 0, y: 0 });
  const p = useSharedValue(0);
  const s = useSharedValue(1);
  const busy = useRef(false);
  useEffect(() => { if (nudge) s.set(springy(1.04)); }, [nudge, s]);
  const R = Math.hypot(Math.max(at.x, size.w - at.x), Math.max(at.y, size.h - at.y));
  const fill = useAnimatedStyle(() => ({ transform: [{ scale: Math.max(p.get(), 0.001) }] }));
  const box  = useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
  function press() {
    if (disabled || busy.current) return;
    busy.current = true;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    p.set(withTiming(1, { duration: 450, easing: Easing.out(Easing.cubic) }));
    setTimeout(async () => {
      await onCreate();
      busy.current = false;
      p.set(0);
    }, 450);
  }
  return (
    <Reanimated.View style={box}>
      <Pressable onPress={press} disabled={disabled}
        onPressIn={(e) => setAt({ x: e.nativeEvent.locationX, y: e.nativeEvent.locationY })}
        onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
        accessibilityRole="button" accessibilityState={{ disabled }}
        style={[styles.cta, disabled && { backgroundColor: th.colors.surface2 }]}>
        <Reanimated.View pointerEvents="none" style={[{
          position: 'absolute', left: at.x - R, top: at.y - R, width: 2 * R, height: 2 * R, borderRadius: R,
          backgroundColor: withOpacity(th.colors.text, 0.35),
        }, fill]} />
        <Text style={[styles.ctaText, disabled && { color: th.colors.muted }]}>{label}</Text>
      </Pressable>
    </Reanimated.View>
  );
}

/** «Como otro cliente»: la lista de clientes con búsqueda. */
function PickClientSheet({ clients, onPick, onClose }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const [q, setQ] = useState('');
  const list = filterBySearch(Object.values(clients).sort((a, b) => a.name.localeCompare(b.name)), q, (c) => c.name);
  return (
    <DragSheet visible onClose={onClose} title={t('clients.new.likeOther')}>
      <View style={{ gap: spacing.sm, paddingBottom: spacing.sm }}>
        <Input placeholder={t('clients.billSheet.searchClient')} value={q} onChangeText={setQ} />
        {list.map((c) => (
          <TouchableOpacity key={c.id} style={styles.pickRow} onPress={() => onPick(c)} activeOpacity={0.75}>
            <Text style={styles.pickName} numberOfLines={1}>{c.name}</Text>
          </TouchableOpacity>
        ))}
        {list.length === 0 && <Text style={styles.help}>{t('clients.billSheet.noMatches')}</Text>}
        <Text style={[styles.help, { color: th.colors.muted }]}>{t('clients.new.likeOtherHint')}</Text>
      </View>
    </DragSheet>
  );
}

// ── «Nuevo en tu equipo» (§3.6) ───────────────────────────────────────────────

const SPARKS = Array.from({ length: 18 }, (_, i) => {
  const a = (i / 18) * 2 * Math.PI + (i % 2) * 0.2;
  const d = 80 + (i % 3) * 22;
  return { dx: Math.cos(a) * d, dy: Math.sin(a) * d, r: (i % 2 ? 1 : -1) * (90 + i * 12) };
});

function Spark({ dx, dy, r }) {
  const th = useTheme();
  const p = useSharedValue(0);
  useEffect(() => { p.set(withDelay(420, withTiming(1, { duration: 900, easing: Easing.bezier(0.2, 0.8, 0.3, 1) }))); }, [p]);
  const st = useAnimatedStyle(() => ({
    opacity: p.get() === 0 ? 0 : 1 - p.get(),
    transform: [{ translateX: dx * p.get() }, { translateY: dy * p.get() }, { rotate: `${r * p.get()}deg` }],
  }));
  return <Reanimated.View style={[{ position: 'absolute', width: 7, height: 7, borderRadius: 2, backgroundColor: th.colors.accent }, st]} />;
}

function Wave({ delay }) {
  const th = useTheme();
  const p = useSharedValue(0);
  useEffect(() => { p.set(withDelay(delay, withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic) }))); }, [p, delay]);
  const st = useAnimatedStyle(() => ({ opacity: p.get() === 0 ? 0 : 0.9 * (1 - p.get()), transform: [{ scale: 0.6 + 2 * p.get() }] }));
  return <Reanimated.View style={[{ position: 'absolute', width: 120, height: 120, left: -60, top: -60, borderRadius: 60, borderWidth: 2, borderColor: th.colors.accent }, st]} />;
}

function Welcome({ snap, onAssign, onOpen, onAgain }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t }  = useTranslation();
  const s = useSharedValue(0.3);
  const r = useSharedValue(-8);
  const o = useSharedValue(0);
  const [counted, setCounted] = useState(false);
  useEffect(() => {
    s.set(withDelay(100, withSequence(withTiming(1.08, { duration: 330, easing: Easing.out(Easing.cubic) }), withSpring(1, { damping: 9, stiffness: 180 }))));
    r.set(withDelay(100, withSequence(withTiming(1.5, { duration: 330 }), withTiming(0, { duration: 220 }))));
    o.set(withDelay(100, withTiming(1, { duration: 200 })));
    const t1 = setTimeout(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}), 430);
    const t2 = setTimeout(() => setCounted(true), 1050);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [s, r, o]);
  const stamp = useAnimatedStyle(() => ({ opacity: o.get(), transform: [{ scale: s.get() }, { rotate: `${r.get()}deg` }] }));
  const full = snap.done === snap.total;
  const left = Math.max(0, FREE.clients - snap.count);
  return (
    <View style={styles.win}>
      <View style={styles.burst} pointerEvents="none">
        <Wave delay={380} />
        <Wave delay={550} />
        {SPARKS.map((sp, i) => <Spark key={i} {...sp} />)}
      </View>
      <Reanimated.View entering={FadeInDown.delay(750).duration(400)}>
        <Text style={styles.kick}>{t('clients.new.win.kick')}</Text>
      </Reanimated.View>
      <Reanimated.View style={[styles.big, stamp]}>
        <View style={[styles.av, styles.bigAv, { backgroundColor: withOpacity(snap.color, 0.18) }]}>
          <Text style={[styles.bigIni, { color: snap.color }]}>{initialsOf(snap.name)}</Text>
          {snap.withApp && (
            <View style={[styles.appBadge, styles.bigBadge]}>
              <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={th.colors.text} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M8.5 2.5h7a2.5 2.5 0 0 1 2.5 2.5v14a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 19V5a2.5 2.5 0 0 1 2.5-2.5zM11 18h2" />
              </Svg>
            </View>
          )}
        </View>
        <Text style={styles.bigName} numberOfLines={1}>{snap.name}</Text>
        <Text style={styles.sub}>{snap.sub}</Text>
        <View style={styles.badges}>
          {snap.badges.map((b) => <Text key={b} style={styles.badge}>{b}</Text>)}
          <Text style={[styles.badge, full && styles.badgeOn]}>
            {full ? t('clients.new.win.complete') : t('clients.new.win.file', { done: snap.done, total: snap.total })}
          </Text>
        </View>
      </Reanimated.View>

      <Reanimated.View entering={FadeInDown.delay(950).duration(400)} style={styles.roster}>
        <View style={styles.rosterRow}>
          <Text style={[styles.rosterV, { color: th.colors.muted }]}>{snap.count - 1}</Text>
          {counted && <Reanimated.View entering={FadeInDown.duration(300)}><Text style={styles.rosterV}>{snap.count}</Text></Reanimated.View>}
        </View>
        <Text style={styles.rosterL}>
          {snap.isPro ? t('clients.new.win.clients', { count: snap.count }) : t('clients.new.win.clientsFree', { count: snap.count, left })}
        </Text>
        {!snap.isPro && (
          <View style={[styles.bar, { width: FREE.clients * 14, alignSelf: 'center' }]}>
            {Array.from({ length: FREE.clients }, (_, i) => (
              <Seg key={i} on={i < snap.count - 1 || (counted && i === snap.count - 1)} pulse={counted && i === snap.count - 1 ? 1 : 0} />
            ))}
          </View>
        )}
      </Reanimated.View>

      <Reanimated.View entering={FadeInDown.delay(1150).duration(400)} style={styles.acts}>
        <TouchableOpacity style={[styles.act, styles.actFirst, styles.actMain]} onPress={onAssign} activeOpacity={0.85}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={[styles.actTitle, { color: th.colors.onAccent }]}>{t('clients.new.win.assign')}</Text>
            <Text style={[styles.actSub, { color: withOpacity(th.colors.onAccent, 0.6) }]} numberOfLines={1}>{snap.best ?? t('clients.new.win.assignSub')}</Text>
          </View>
          <View style={styles.actArrow}><ChevronDown size={14} color={th.colors.onAccent} /></View>
        </TouchableOpacity>
        {/* Con app: su código, el mismo compartir que la ficha. El código funciona en
            cuanto tenga programa (codeCard.needProgram), y se dice. */}
        {!!snap.code && (
          <TouchableOpacity style={styles.act} activeOpacity={0.85}
            onPress={() => Share.share({ message: t('clients.codeCard.shareText', { code: snap.code, url: inviteUrl(snap.code) }) }).catch(() => {})}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.actTitle}>{t('clients.new.win.code')}</Text>
              <Text style={styles.actSub}>{t('clients.new.win.codeSub')}</Text>
            </View>
            <Text style={styles.actCode}>{snap.code}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity style={[styles.act, styles.actLast]} onPress={onOpen} activeOpacity={0.85}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={styles.actTitle}>{t('clients.new.win.open')}</Text>
            <Text style={styles.actSub}>{full ? t('clients.new.win.allSet') : t('clients.new.win.missing', { count: snap.total - snap.done })}</Text>
          </View>
          <View style={styles.actArrow}><ChevronDown size={14} color={th.colors.mutedLight} /></View>
        </TouchableOpacity>
        <TouchableOpacity onPress={onAgain} style={styles.again} activeOpacity={0.75}>
          <Text style={styles.againText}>{t('clients.new.win.again')}</Text>
        </TouchableOpacity>
      </Reanimated.View>
    </View>
  );
}

// ── Pantalla ──────────────────────────────────────────────────────────────────

export default function NewClientScreen({ navigation }) {
  const th     = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('en') ? 'en-GB' : 'es-ES';

  const clients      = useStore((s) => s.clients);
  const trainerSync  = useStore((s) => s.trainerSync);
  const tagRegistry  = useStore((s) => s.tagRegistry);
  const goalRegistry = useStore((s) => s.goalRegistry) ?? NO_GOALS;
  const createClient = useStore((s) => s.createClient);
  const createGoal   = useStore((s) => s.createGoal);
  const createTag    = useStore((s) => s.createTag);
  const planClients  = usePlanClients();
  const { gates, gate } = useFreeGates();
  const { isLb, toKg, unit: wUnit } = useWeightUnit();

  // Con app hace falta la cuenta de entrenador. Sin ella se pregunta igual: elegir
  // «Con app» abre crear la cuenta y, creada, queda elegido.
  const askClientMode = !!trainerSync.mode && trainerSync.mode !== 'offline';
  const [showSync, setShowSync] = useState(false);
  const [form, setForm]   = useState(emptyForm);
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const [open, setOpen]   = useState('client');
  const [stamps, setStamps] = useState({});
  const [nudge, setNudge] = useState(0);
  const [showCal, setShowCal] = useState(false);
  const [picking, setPicking] = useState(false);
  const [customEquip, setCustomEquip] = useState(false);
  const [created, setCreated] = useState(null);   // la foto de «Nuevo en tu equipo»
  const isPro = useStore((s) => !!s.profile?.isPro);

  const withApp  = askClientMode && form.mode === 'app';
  const showCheckIn = askClientMode && form.mode !== 'self';
  const sections = ['client', 'contact', 'profile', 'body', ...(showCheckIn ? ['checkin'] : []), 'notes'];
  const number   = Object.keys(planClients).length + 1;
  const color    = IDENTITY_COLORS[th.scheme === 'light' ? 'light' : 'dark'][nextIdentityColor(Object.values(clients))];
  const today    = todayIso();
  const fmtDate  = (iso, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString(locale, opts);
  };

  // ── Lo puesto ──
  const goalLabel = (id) => (IDENTITY_OPTIONS.some((o) => o.id === id) ? t(`clients.new.goals.${id}`) : goalRegistry.find((g) => g.id === id)?.name ?? null);
  const kg = parseBodyWeight(form.weight, toKg);
  const shownMetrics = Object.keys(form.measures);
  const metricValues = Object.fromEntries(shownMetrics
    .map((id) => [id, parseMetricValue(form.measures[id], METRIC_DEFAULTS.find((m) => m.id === id).unit, isLb)])
    .filter(([, v]) => v != null));
  const limits = form.limitations.filter((l) => l !== 'none');

  const doneKeys = new Set([
    form.name.trim() && (!askClientMode || form.mode) && 'client',
    (form.fullName.trim() || form.phone.trim() || form.email.trim()) && 'contact',
    form.goal && form.level && form.days && 'profile',
    (kg != null || Object.keys(metricValues).length > 0) && 'body',
    (form.every === 0 || (form.every && form.weekday != null)) && 'checkin',
    (form.notes.trim() || form.tags.length) && 'notes',
  ].filter(Boolean));
  const doneCount = sections.filter((k) => doneKeys.has(k)).length;
  const complete  = doneCount === sections.length;

  // Cada sección que se completa por primera vez: su tramo se estira, sube «+ Sección» y vibra.
  const seen = useRef(new Set());
  const [pulses, setPulses] = useState({});
  const [gains, setGains]   = useState([]);
  const doneSig = sections.filter((k) => doneKeys.has(k)).join(',');
  useEffect(() => {
    const fresh = doneSig.split(',').filter((k) => k && !seen.current.has(k));
    if (!fresh.length) return;
    fresh.forEach((k) => seen.current.add(k));
    setPulses((p) => ({ ...p, ...Object.fromEntries(fresh.map((k) => [k, (p[k] ?? 0) + 1])) }));
    setGains((g) => [...g, ...fresh.map((k) => ({ id: `${k}-${Date.now()}`, key: k }))]);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [doneSig]);

  // ── Planificar: «Encajan N plantillas» ──
  const identity = IDENTITY_OPTIONS.find((o) => o.id === form.goal);
  const fits = useMemo(() => {
    if (!identity || !form.level || !form.days) return null;
    const ranked = rankArchetypes({ level: form.level, discipline: identity.discipline, goal: identity.goal, daysPerWeek: form.days });
    const third = ranked[2]?.score ?? -Infinity;
    return ranked.filter((r) => r.score >= third).length;
  }, [identity, form.level, form.days]);

  const firstCheckIn = form.every && form.weekday != null
    ? nextCheckInDate({ every: form.every, weekday: form.weekday, since: today }, today) : null;

  // ── Resúmenes de cabecera ──
  const join = (...xs) => xs.filter(Boolean).join(' · ');
  const summaries = {
    client:  form.name.trim()
      ? join(form.name.trim(), form.mode && t(`clients.new.mode.${form.mode}`).toLowerCase(), t('clients.new.sinceShort', { date: fmtDate(form.since) }))
      : t('clients.new.empty.client'),
    contact: join(form.phone.trim(), form.email.trim()) || form.fullName.trim() || t('clients.new.empty.contact'),
    profile: join(form.goal && goalLabel(form.goal), form.level && t(`clients.new.levels.${form.level}`),
      form.days && t('clients.new.daysN', { count: form.days }), form.minutes && `${form.minutes} min`) || t('clients.new.empty.profile'),
    body:    join(kg != null && `${form.weight.trim()} ${wUnit}`,
      ...shownMetrics.filter((id) => metricValues[id] != null).map((id) => `${metricName({ id }, t).toLowerCase()} ${form.measures[id].trim()}`)) || t('clients.new.empty.body'),
    checkin: form.every === 0 ? t('clients.new.checkin.never')
      : form.every ? join(t(`clients.new.checkin.every${form.every}`), form.weekday != null && fmtDate(isoOf(new Date(2024, 0, 7 + form.weekday)), { weekday: 'long' }))
      : t('clients.new.empty.checkin'),
    notes:   join(form.tags.map((id) => tagRegistry.find((tg) => tg.id === id)?.name).filter(Boolean).join(', '), form.notes.trim() && t('clients.new.oneNote')) || t('clients.new.empty.notes'),
  };

  // ── Carta ──
  const sub = !form.name.trim() ? t('clients.new.card.start') : join(
    form.since === today ? t('clients.new.card.today') : t('clients.new.card.since', { date: fmtDate(form.since) }),
    form.phone.trim(),
    limits.length && t('clients.new.card.watch', { what: limits.map((l) => t(`clients.new.limits.${l}`).toLowerCase()).join(', ') }),
  );
  const stats = {
    goal:  form.goal ? goalLabel(form.goal) : null,
    level: form.level ? t(`clients.new.levels.${form.level}`) : null,
    week:  form.days ? (form.minutes ? `${form.days}d × ${form.minutes}′` : `${form.days}d`) : null,
  };

  // ── Abrir, cerrar y pasar a la siguiente ──
  const scrollRef = useRef(null);
  const cardH = useRef(0);
  const groupY = useRef(0);   // las secciones miden su y dentro del grupo
  const pendingScroll = useRef(null);
  function openSection(k) {
    setOpen((cur) => (cur === k ? null : k));
    pendingScroll.current = k;
  }
  function onSecLayout(k, e) {
    if (pendingScroll.current === k) {
      pendingScroll.current = null;
      // Debajo de la carta, que va pegada arriba.
      scrollRef.current?.scrollTo({ y: Math.max(0, groupY.current + e.nativeEvent.layout.y - cardH.current - spacing.sm), animated: true });
    }
  }
  function next(k) {
    setStamps((s) => ({ ...s, [k]: (s[k] ?? 0) + 1 }));
    const i = sections.indexOf(k);
    const nk = sections[i + 1];
    if (nk) { setOpen(nk); pendingScroll.current = nk; } else { setOpen(null); setNudge((n) => n + 1); }
  }
  const nextLabel = (k) => {
    const nk = sections[sections.indexOf(k) + 1];
    const what = nk ? t(`clients.new.sec.${nk}`) : t('clients.new.create');
    return `${t(doneKeys.has(k) ? 'clients.new.done' : 'clients.new.skip')} · ${what}`;
  };
  const sectionProps = (k) => ({
    n: sections.indexOf(k) + 1, title: t(`clients.new.sec.${k}`), summary: summaries[k], done: doneKeys.has(k),
    open: open === k, stamp: stamps[k], onToggle: () => openSection(k), onLayout: (e) => onSecLayout(k, e),
  });

  // ── Como otro cliente: objetivo y etiquetas, solo en lo vacío ──
  function copyFrom(c) {
    const p = c.profile ?? {};
    setForm((f) => ({
      ...f,
      goal: f.goal ?? p.goal ?? null, level: f.level ?? p.level ?? null, days: f.days ?? p.daysPerWeek ?? null,
      minutes: f.minutes ?? p.sessionMinutes ?? null, equipment: f.equipment ?? p.equipment ?? null,
      limitations: f.limitations.length ? f.limitations : (p.limitations ?? []),
      tags: f.tags.length ? f.tags : (c.tags ?? []),
    }));
    setPicking(false);
    setOpen('profile');
    pendingScroll.current = 'profile';
  }

  // ── Crear ──
  async function handleCreate() {
    const name = form.name.trim();
    const hasProfile = form.goal || form.level || form.days || form.minutes || form.equipment || form.limitations.length;
    const metricIds = Object.keys(metricValues);
    const fields = {
      createdAt: form.since,
      fullName: form.fullName.trim(), phone: form.phone.trim(), email: form.email.trim(), notes: form.notes.trim(),
      tags: form.tags,
      ...(hasProfile && { profile: {
        goal: form.goal, level: form.level, daysPerWeek: form.days, sessionMinutes: form.minutes,
        equipment: form.equipment, limitations: form.limitations.length ? form.limitations : null,
      } }),
      ...(kg != null && { bodyWeight: [{ date: today, weight: kg }] }),
      ...(metricIds.length && { metricIds, measures: [{ date: today, values: metricValues }] }),
      ...(withApp && form.every > 0 && form.weekday != null && { checkIn: {
        every: form.every, weekday: form.weekday, since: today,
        ask: { wellbeing: true, bodyWeight: true, metricIds, note: true },
        updatedAt: new Date().toISOString(),
      } }),
    };
    const count = number;   // antes de crear: el que tendrá
    const id = await createClient(name, { withApp, fields });
    if (!id) return;   // el plan gratis lo paró: el formulario sigue aquí
    const best = fits != null
      ? rankArchetypes({ level: form.level, discipline: identity.discipline, goal: identity.goal, daysPerWeek: form.days })[0]?.archetype.name
      : null;
    setCreated({
      code: useStore.getState().clients[id]?.code ?? null,   // con app: el que acaba de darle la invitación
      id, name, color, withApp, count, isPro, best, done: doneCount, total: sections.length,
      sub: [t(withApp ? 'clients.new.mode.app' : 'clients.new.mode.self'),
        form.since === today ? t('clients.new.win.sinceToday') : t('clients.new.sinceShort', { date: fmtDate(form.since) })].filter(Boolean).join(' · '),
      badges: [stats.goal, stats.level, form.days && t('clients.new.daysN', { count: form.days })].filter(Boolean),
    });
  }
  const toClient = (params) => navigation.popTo('Main', { screen: 'Clients', params: { openClient: created.id, ...params } });
  function again() {
    setForm(emptyForm());
    setCreated(null);
    setOpen('client');
    setStamps({});
    setCustomEquip(false);
    seen.current = new Set();
    setPulses({});
    setGains([]);
  }

  const canCreate = !!form.name.trim() && (!askClientMode || !!form.mode);
  const hint = !form.name.trim() ? t('clients.new.hint.empty')
    : askClientMode && !form.mode ? t('clients.new.hint.mode')
    : complete ? t('clients.new.hint.complete') : t('clients.new.hint.named');
  const appLock = gates.newConnectedClient;

  const equipPreset = form.equipment ? presetOf(form.equipment) : null;
  const equipValue  = customEquip || equipPreset === 'custom' ? 'custom' : equipPreset;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={styles.container}>
      <ScreenHeader onBack={() => navigation.goBack()} eyebrow={t('clients.new.eyebrow')}
        title={created ? created.name : t('clients.new.title', { n: number })} />
      {created ? (
        <Welcome snap={created} onAssign={() => toClient({ tab: 'programs', assign: true })}
          onOpen={() => toClient({ tab: 'info' })} onAgain={again} />
      ) : (
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} stickyHeaderIndices={[0]} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
          <View style={styles.cardWrap} onLayout={(e) => { cardH.current = e.nativeEvent.layout.height; }}>
            <Card form={form} color={color} withApp={withApp} sections={sections} doneKeys={doneKeys}
              pulses={pulses} gains={gains} onGainDone={(id) => setGains((g) => g.filter((x) => x.id !== id))} stats={stats} sub={sub} />
          </View>

          {Object.keys(clients).length > 0 && (
            <TouchableOpacity style={styles.quick} onPress={() => setPicking(true)} activeOpacity={0.8}>
              <Svg viewBox="0 0 24 24" width={16} height={16} fill="none" stroke={th.colors.accent} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M8 8h11v11H8zM5 16V5h11" />
              </Svg>
              <Text style={styles.quickText}>{t('clients.new.likeOther')}</Text>
            </TouchableOpacity>
          )}

          <View style={styles.group} onLayout={(e) => { groupY.current = e.nativeEvent.layout.y; }}>
            {/* 1 · Cliente */}
            <Section {...sectionProps('client')}>
              <Field label={t('clients.new.nameLabel')}>
                <Input placeholder={t('clients.new.namePlaceholder')} value={form.name} onChangeText={(v) => set({ name: v })} autoFocus returnKeyType="done" />
              </Field>
              <Field label={t('clients.new.modeLabel')}>
                <View style={styles.seg}>
                  <Chip seg label={t('clients.new.mode.app')} on={form.mode === 'app'}
                    onPress={appLock ? gate(appLock) : askClientMode ? () => set({ mode: 'app' }) : () => setShowSync(true)}>
                    {!!appLock && <ProBadge />}
                  </Chip>
                  <Chip seg label={t('clients.new.mode.self')} on={form.mode === 'self'} onPress={() => set({ mode: 'self' })} />
                </View>
                {!askClientMode && <Text style={[styles.help, { marginTop: spacing.sm }]}>{t('clients.new.modeNoAccount')}</Text>}
              </Field>
              <Field label={t('clients.new.sinceLabel')}>
                <TouchableOpacity style={styles.fBtn} onPress={() => setShowCal(true)} activeOpacity={0.8}>
                  <Text style={styles.fText}>{fmtDate(form.since)}</Text>
                  <Svg viewBox="0 0 24 24" width={15} height={15} fill="none" stroke={th.colors.mutedLight} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                    <Path d="M7 3v3M17 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" />
                  </Svg>
                </TouchableOpacity>
              </Field>
              <Text style={styles.help}>{t('clients.new.sinceHelp')}</Text>
              {form.name.trim() !== '' && (!askClientMode || form.mode) && (
                <Reward on text={t(withApp ? 'clients.new.reward.clientApp' : 'clients.new.reward.clientSelf')} />
              )}
              <NextButton done={doneKeys.has('client')} label={nextLabel('client')} onPress={() => next('client')} />
            </Section>

            {/* 2 · Contacto */}
            <Section {...sectionProps('contact')}>
              <Field label={t('clients.new.fullName')}>
                <Input placeholder={t('clients.new.fullNamePlaceholder')} value={form.fullName} onChangeText={(v) => set({ fullName: v })} />
              </Field>
              <View style={styles.row2}>
                <Field row label={t('clients.fieldPhone')}>
                  <Input placeholder="600 000 000" keyboardType="phone-pad" value={form.phone} onChangeText={(v) => set({ phone: v })} />
                </Field>
                <Field row label={t('clients.new.email')}>
                  <Input placeholder={t('clients.new.emailPlaceholder')} keyboardType="email-address" autoCapitalize="none" value={form.email} onChangeText={(v) => set({ email: v })} />
                </Field>
              </View>
              <Reward on={doneKeys.has('contact')} text={t('clients.new.reward.contact')} />
              <NextButton done={doneKeys.has('contact')} label={nextLabel('contact')} onPress={() => next('contact')} />
            </Section>

            {/* 3 · Objetivo */}
            <Section {...sectionProps('profile')}>
              <Field label={t('clients.new.goalLabel')}>
                <View style={styles.chips}>
                  {[...IDENTITY_OPTIONS.map((o) => o.id), ...goalRegistry.map((g) => g.id)].map((id) => (
                    <Chip key={id} label={goalLabel(id)} on={form.goal === id} onPress={() => set({ goal: form.goal === id ? null : id })} />
                  ))}
                  <AddChip label={t('clients.new.newGoal')} placeholder={t('clients.new.newGoalPlaceholder')}
                    onAdd={(name) => {
                      const found = goalRegistry.find((g) => g.name.toLowerCase() === name.toLowerCase());
                      set({ goal: found ? found.id : createGoal(name) });
                    }} />
                </View>
              </Field>
              <Field label={t('clients.new.levelLabel')}>
                <View style={styles.seg}>
                  {LEVEL_IDS.map((id) => (
                    <Chip seg key={id} label={t(`clients.new.levels.${id}`)} sub={t(`clients.new.levelsSub.${id}`)}
                      on={form.level === id} onPress={() => set({ level: form.level === id ? null : id })} />
                  ))}
                </View>
              </Field>
              <Field label={t('clients.new.daysLabel')}>
                <View style={styles.seg}>
                  {DAYS.map((d) => <Chip seg key={d} label={String(d)} on={form.days === d} onPress={() => set({ days: form.days === d ? null : d })} />)}
                </View>
              </Field>
              <Field label={t('clients.new.minutesLabel')}>
                <View style={styles.seg}>
                  {TIMES.map((m) => <Chip seg key={m} label={String(m)} on={form.minutes === m} onPress={() => set({ minutes: form.minutes === m ? null : m })} />)}
                </View>
              </Field>
              <Field label={t('clients.new.equipLabel')}>
                <View style={styles.seg}>
                  {[...EQUIP_PRESET_IDS, 'custom'].map((id) => (
                    <Chip seg key={id} label={t(`onboarding.adjustSheet.material.${id}`)} on={equipValue === id}
                      onPress={() => {
                        if (id === 'custom') { setCustomEquip(true); if (!form.equipment) set({ equipment: [] }); return; }
                        setCustomEquip(false);
                        set({ equipment: equipValue === id ? null : EQUIP_PRESETS[id] });
                      }} />
                  ))}
                </View>
                {equipValue === 'custom' && (
                  <View style={[styles.chips, { marginTop: spacing.sm }]}>
                    {EQUIP_IDS.map((id) => {
                      const on = (form.equipment ?? []).includes(id);
                      return <Chip key={id} label={t(`onboarding.equipment.${id}.label`)} on={on}
                        onPress={() => set({ equipment: on ? form.equipment.filter((x) => x !== id) : [...(form.equipment ?? []), id] })} />;
                    })}
                  </View>
                )}
              </Field>
              <Field label={t('clients.new.limitsLabel')}>
                <View style={styles.chips}>
                  {LIMIT_IDS.map((id) => (
                    <Chip key={id} label={t(`clients.new.limits.${id}`)} on={form.limitations.includes(id)}
                      onPress={() => set({ limitations: toggleExclusive(form.limitations, id, 'none') })} />
                  ))}
                </View>
              </Field>
              <Reward on={fits != null}
                text={fits != null
                  ? t('clients.new.reward.profileOn', { count: fits, goal: goalLabel(form.goal).toLowerCase(), days: form.days })
                  : t('clients.new.reward.profileOff')} />
              <NextButton done={doneKeys.has('profile')} label={nextLabel('profile')} onPress={() => next('profile')} />
            </Section>

            {/* 4 · Medidas */}
            <Section {...sectionProps('body')}>
              <View style={[styles.row2, { flexWrap: 'wrap', rowGap: spacing.md }]}>
                <View style={styles.half}>
                  <Field label={`${t('clients.measures.weight')} (${wUnit})`}>
                    <Input placeholder="—" keyboardType="decimal-pad" value={form.weight} onChangeText={(v) => set({ weight: v })} />
                  </Field>
                </View>
                {shownMetrics.map((id) => {
                  const def = METRIC_DEFAULTS.find((m) => m.id === id);
                  return (
                    <View key={id} style={styles.half}>
                      <Field label={`${metricName(def, t)} (${displayUnit(def.unit, isLb)})`}>
                        <Input placeholder="—" keyboardType="decimal-pad" value={form.measures[id]}
                          onChangeText={(v) => set({ measures: { ...form.measures, [id]: v } })} />
                      </Field>
                    </View>
                  );
                })}
              </View>
              {EXTRA_METRICS.some((m) => !(m.id in form.measures)) && (
                <Field label={t('clients.new.addMeasure')}>
                  <View style={styles.chips}>
                    {EXTRA_METRICS.filter((m) => !(m.id in form.measures)).map((m) => (
                      <Chip key={m.id} label={`+ ${metricName(m, t)}`} onPress={() => set({ measures: { ...form.measures, [m.id]: '' } })} />
                    ))}
                  </View>
                </Field>
              )}
              <Reward on={doneKeys.has('body')} text={t('clients.new.reward.body')} />
              <NextButton done={doneKeys.has('body')} label={nextLabel('body')} onPress={() => next('body')} />
            </Section>

            {/* 5 · Cuestionario de seguimiento (solo con app) */}
            {showCheckIn && (
              <Section {...sectionProps('checkin')}>
                <Text style={styles.help}>{t('clients.new.checkin.help')}</Text>
                <View style={[styles.qs, form.every === 0 && { opacity: 0.35 }]}>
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
                    {EVERY.map((e) => <Chip seg key={e} label={t(`clients.new.checkin.opt${e}`)} on={form.every === e} onPress={() => set({ every: e })} />)}
                  </View>
                </Field>
                {form.every !== 0 && (
                  <Field label={t('clients.new.checkin.dayLabel')}>
                    <View style={styles.seg}>
                      {WEEKDAYS.map((d) => (
                        <Chip seg key={d} label={fmtDate(isoOf(new Date(2024, 0, 7 + d)), { weekday: 'narrow' }).toUpperCase()}
                          on={form.weekday === d} onPress={() => set({ weekday: d })} />
                      ))}
                    </View>
                  </Field>
                )}
                <Reward on={doneKeys.has('checkin')}
                  text={form.every === 0 ? t('clients.new.reward.checkinNever')
                    : firstCheckIn ? t('clients.new.reward.checkinOn', { date: fmtDate(firstCheckIn, { weekday: 'long', day: 'numeric', month: 'short' }) })
                    : t('clients.new.reward.checkinOff')} />
                <NextButton done={doneKeys.has('checkin')} label={nextLabel('checkin')} onPress={() => next('checkin')} />
              </Section>
            )}

            {/* 6 · Notas y etiquetas */}
            <Section {...sectionProps('notes')}>
              <Field label={t('clients.fieldNotes')}>
                <Input placeholder={t('clients.notesPlaceholder')} value={form.notes} onChangeText={(v) => set({ notes: v })}
                  multiline style={[styles.f, styles.fArea]} />
              </Field>
              <Field label={t('clients.filterTags')}>
                <View style={styles.chips}>
                  {tagRegistry.map(({ id, name }) => {
                    const on = form.tags.includes(id);
                    return <Chip key={id} label={name} on={on} onPress={() => set({ tags: on ? form.tags.filter((x) => x !== id) : [...form.tags, id] })} />;
                  })}
                  <AddChip label={t('clients.new.newTag')} placeholder={t('clients.info.newTagPlaceholder')}
                    onAdd={(name) => {
                      const found = tagRegistry.find((tg) => tg.name.toLowerCase() === name.toLowerCase());
                      const id = found ? found.id : createTag(name);
                      setForm((f) => ({ ...f, tags: f.tags.includes(id) ? f.tags : [...f.tags, id] }));
                    }} />
                </View>
              </Field>
              <NextButton done={doneKeys.has('notes')} label={nextLabel('notes')} onPress={() => next('notes')} />
            </Section>
          </View>
        </ScrollView>

        <View style={styles.foot}>
          <CreateButton
            label={form.name.trim() ? t('clients.new.createN', { done: doneCount, total: sections.length }) : t('clients.new.create')}
            disabled={!canCreate} nudge={nudge} onCreate={handleCreate} />
          <Rich text={hint} style={styles.hint} strong={{ color: th.colors.text }} />
        </View>
      </KeyboardAvoidingView>
      )}

      {showCal && (
        <BillDateSheet value={form.since} lang={locale.slice(0, 2)} max={today}
          onPick={(iso) => { set({ since: iso }); setShowCal(false); }} onClose={() => setShowCal(false)} />
      )}
      {/* «Con app» sin cuenta: crearla aquí. Cerrar sin crearla es elegir «sin cuenta»,
          como en Clientes (M03-03 §7.2). */}
      <TrainerSyncModal visible={showSync} isFirstTime={false}
        onClose={() => {
          setShowSync(false);
          const sync = useStore.getState().trainerSync;
          if (sync.mode === null) useStore.getState().leaveTrainerAccount();
          if (sync.userId) set({ mode: 'app' });
        }} />
      {picking && <PickClientSheet clients={clients} onPick={copyFrom} onClose={() => setPicking(false)} />}
    </SafeAreaView>
  );
}

const makeStyles = (th) => StyleSheet.create({
  container: { flex: 1, backgroundColor: th.colors.bg },
  body:      { paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl },
  cardWrap:  { backgroundColor: th.colors.bg, paddingTop: spacing.sm, paddingBottom: spacing.lg },

  // Carta
  card: {
    backgroundColor: th.colors.surface, borderRadius: th.radius.md, padding: spacing.lg,
    borderWidth: borders.thin, borderColor: th.colors.surface,
  },
  who:     { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  ringBox: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  av:      { width: 46, height: 46, borderRadius: 23, backgroundColor: th.colors.surface2, alignItems: 'center', justifyContent: 'center' },
  avText:  { ...textStyles.bodyStrong, color: th.colors.mutedLight },
  appBadge: {
    position: 'absolute', right: -3, bottom: -3, width: 22, height: 22, borderRadius: 11,
    backgroundColor: th.colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  name:     { ...textStyles.heroName, color: th.colors.text },
  sub:      { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.xs },
  lvl:      { ...textStyles.indexGlyph, color: th.colors.text },
  lvlOf:    { ...textStyles.statGlyph, color: th.colors.mutedLight },
  lvlLabel: { ...textStyles.caps, textTransform: 'uppercase', color: th.colors.mutedLight },
  bar:      { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.md },
  gain:     { position: 'absolute', top: -6, width: 80, alignItems: 'center' },
  gainText: { ...textStyles.labelStrong, color: th.colors.accent },
  stats: {
    flexDirection: 'row', marginTop: spacing.md, marginHorizontal: -spacing.lg, marginBottom: -spacing.lg,
    borderTopWidth: borders.medium, borderTopColor: th.colors.bg,
  },
  stat:      { flex: 1, minWidth: 0, paddingHorizontal: spacing.md, paddingVertical: spacing.sm2 },
  statSep:   { width: borders.medium, backgroundColor: th.colors.bg },
  statVal:   { ...textStyles.indexGlyphSm, color: th.colors.text },
  statEmpty: { color: th.colors.muted },
  statLabel: { ...textStyles.micro, color: th.colors.mutedLight },

  quick: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm2,
    paddingVertical: spacing.md, borderRadius: th.radius.md, backgroundColor: th.colors.surface, marginBottom: spacing.lg,
  },
  quickText: { ...textStyles.labelStrong, color: th.colors.text },

  // Secciones: las tarjetas de Info en la ficha (InfoSection) con radio md y el círculo del alta.
  group:   { gap: spacing.sm },
  sec:     { backgroundColor: th.colors.surface, borderRadius: th.radius.md, overflow: 'hidden' },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg },
  secTitle: { ...textStyles.labelStrong, textTransform: 'uppercase', color: th.colors.text },
  secSum:  { ...textStyles.body, flex: 1, textAlign: 'right', color: th.colors.muted },
  secBody: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg, gap: spacing.md },
  secRule: { height: borders.thin, backgroundColor: th.colors.border, marginHorizontal: -spacing.lg, marginBottom: spacing.xs2 },
  chk: {
    width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: th.colors.surface3,
    alignItems: 'center', justifyContent: 'center',
  },
  chkDone: { backgroundColor: th.colors.accent, borderColor: th.colors.accent },
  chkNum:  { ...textStyles.micro, color: th.colors.mutedLight, includeFontPadding: false, textAlignVertical: 'center' },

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

  reward: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.md, paddingHorizontal: spacing.md,
    borderRadius: th.radius.sm, backgroundColor: th.colors.bg,
  },
  rewardText: { ...textStyles.label, flex: 1, color: th.colors.mutedLight, lineHeight: 17 },

  nx: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm2, height: 44,
    borderRadius: th.radius.sm, backgroundColor: th.colors.surface3,
  },
  nxText: { ...textStyles.caps, textTransform: 'uppercase', color: th.colors.mutedLight },

  foot:    { paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.sm, backgroundColor: th.colors.bg },
  cta: {
    height: 52, borderRadius: th.radius.md, backgroundColor: th.colors.accent, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  ctaText: { ...textStyles.button, textTransform: 'uppercase', color: th.colors.onAccent },
  hint:    { ...textStyles.micro, textAlign: 'center', color: th.colors.mutedLight, marginTop: spacing.sm2 },

  // «Nuevo en tu equipo»
  win:     { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.lg },
  burst:   { position: 'absolute', left: '50%', top: 150, width: 0, height: 0, alignItems: 'center', justifyContent: 'center' },
  kick:    { ...textStyles.caps, textTransform: 'uppercase', color: th.colors.accent, textAlign: 'center' },
  big: {
    alignSelf: 'center', width: 260, marginTop: spacing.lg, alignItems: 'center', backgroundColor: th.colors.surface,
    borderRadius: th.radius.md, paddingTop: spacing.xl, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg,
    borderWidth: 1.5, borderColor: th.colors.accent,
  },
  bigAv:    { width: 72, height: 72, borderRadius: 36 },
  bigIni:   { ...textStyles.title },
  bigBadge: { width: 28, height: 28, borderRadius: 14 },
  bigName:  { ...textStyles.heroName, color: th.colors.text, marginTop: spacing.md },
  badges:   { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.xs2, marginTop: spacing.md },
  badge: {
    ...textStyles.micro, textTransform: 'uppercase', color: th.colors.text, backgroundColor: th.colors.surface3,
    paddingVertical: spacing.xs2, paddingHorizontal: spacing.sm, borderRadius: th.radius.xs, overflow: 'hidden',
  },
  badgeOn:  { backgroundColor: th.colors.accent, color: th.colors.onAccent },
  roster:    { marginTop: spacing.xl, alignItems: 'center' },
  rosterRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  rosterV:   { ...textStyles.heroGlyph, color: th.colors.text },
  rosterL:   { ...textStyles.labelStrong, color: th.colors.mutedLight, marginTop: spacing.xs2 },
  acts:      { marginTop: 'auto', gap: spacing.xs },
  act: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md,
    backgroundColor: th.colors.surface, borderRadius: spacing.xs,
  },
  actFirst: { borderTopLeftRadius: th.radius.md, borderTopRightRadius: th.radius.md },
  actLast:  { borderBottomLeftRadius: th.radius.md, borderBottomRightRadius: th.radius.md },
  actMain:  { backgroundColor: th.colors.accent },
  actArrow: { transform: [{ rotate: '-90deg' }] },
  actCode:  { ...textStyles.bodyStrong, color: th.colors.accent, letterSpacing: 1 },
  actTitle: { ...textStyles.bodyStrong, color: th.colors.text },
  actSub:   { ...textStyles.label, color: th.colors.mutedLight, marginTop: spacing.xs },
  again:     { alignSelf: 'center', paddingVertical: spacing.md, marginTop: spacing.sm },
  againText: { ...textStyles.button, color: th.colors.blue },

  pickRow:  { paddingVertical: spacing.md, paddingHorizontal: spacing.md, borderRadius: th.radius.sm, backgroundColor: th.colors.surface2 },
  pickName: { ...textStyles.bodyStrong, color: th.colors.text },
});
