/**
 * PageTabs — las partes de una página como pestañas subrayadas con icono
 * (docs/specs/C11-herramientas-entrenador.md §14, maqueta ficha-tabs-1.html A).
 *
 * Navegar = subrayado; filtrar = la píldora lima de `SegmentedControl`. La
 * raya de debajo, de lado a lado, separa «el cliente» (arriba) de «la página».
 * Colores del icono como `BottomTabBar`: en reposo todo `mutedLight`; la activa
 * con el gris en `text` y la parte `a`/`af` en lima. Cada opción lleva su
 * `icon` (`{ g, gf, a, af }`, la forma de `TwoTone`).
 */
import { useState, useRef, useEffect } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import Svg from 'react-native-svg';
import Reanimated, {
  useSharedValue, useAnimatedStyle, withTiming, withSequence, Easing,
} from 'react-native-reanimated';

import { Text } from './Text';
import { TwoTone } from './TwoTone';
import { spacing, textStyles } from '../../theme';
import { useTheme, useThemedStyles } from '../../useTheme';

const ICON = 20;
const STROKE = 1.9;
const BAR_H = 3;
const BAR_SHARE = 0.56;
const PAD = spacing.sm2;

function PageTab({ option, active, onPress }) {
  const th = useTheme();
  const styles = useThemedStyles(makeStyles);
  const { g, gf, a, af } = option.icon;
  const scale = useSharedValue(1);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));

  // Solo al tocar (también la activa): no cuando la pestaña cambia por código.
  const press = () => {
    scale.set(withSequence(withTiming(0.9, { duration: 90 }), withTiming(1, { duration: 140 })));
    onPress();
  };

  return (
    <Pressable
      style={styles.tab}
      onPress={press}
      hitSlop={{ top: 6, bottom: 6 }}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
    >
      <Reanimated.View style={iconStyle}>
        <Svg width={ICON} height={ICON} viewBox="0 0 24 24" fill="none" strokeLinecap="round" strokeLinejoin="round">
          <TwoTone
            g={g} gf={gf} a={a} af={af} sw={STROKE}
            gray={active ? th.colors.text : th.colors.mutedLight}
            accent={active ? th.colors.accent : th.colors.mutedLight}
          />
        </Svg>
      </Reanimated.View>
      <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1}>{option.label}</Text>
    </Pressable>
  );
}

export default function PageTabs({ options, value, onChange }) {
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);

  const n           = options.length;
  const tabWidth    = n > 0 ? (width - PAD * 2) / n : 0;
  const barWidth    = tabWidth * BAR_SHARE;
  const activeIndex = Math.max(0, options.findIndex((o) => o.id === value));

  const translateX = useSharedValue(0);
  const opacity    = useSharedValue(0);   // oculta hasta la primera medida
  const positioned = useRef(false);

  // Primera medida → colocar sin animar; cada cambio posterior → deslizar.
  useEffect(() => {
    if (width === 0) return;
    const target = PAD + activeIndex * tabWidth + (tabWidth - barWidth) / 2;
    if (!positioned.current) {
      positioned.current = true;
      translateX.set(target);
      opacity.set(1);
    } else {
      translateX.set(withTiming(target, { duration: 200, easing: Easing.inOut(Easing.ease) }));
    }
  }, [activeIndex, width, tabWidth, barWidth, translateX, opacity]);

  const barStyle = useAnimatedStyle(() => ({
    opacity:   opacity.get(),
    transform: [{ translateX: translateX.get() }],
  }));

  return (
    <View style={styles.row} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {options.map((o) => (
        <PageTab key={o.id} option={o} active={o.id === value} onPress={() => onChange(o.id)} />
      ))}
      {width > 0 && <Reanimated.View pointerEvents="none" style={[styles.bar, { width: barWidth }, barStyle]} />}
    </View>
  );
}

const makeStyles = (th) => StyleSheet.create({
  row: {
    flexDirection:     'row',
    paddingHorizontal: PAD,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: th.colors.border,
  },
  tab: {
    flex:          1,
    alignItems:    'center',
    gap:           spacing.xs2,
    paddingTop:    spacing.sm2,
    paddingBottom: spacing.md,
  },
  label:       { ...textStyles.labelStrong, color: th.colors.mutedLight },
  labelActive: { color: th.colors.text },
  // Pegada a la raya de abajo (la tapa), sin esquinas abajo.
  bar: {
    position:             'absolute',
    left:                 0,
    bottom:               -StyleSheet.hairlineWidth,
    height:               BAR_H,
    borderTopLeftRadius:  BAR_H,
    borderTopRightRadius: BAR_H,
    backgroundColor:      th.colors.accent,
  },
});
