/** El chevron de lo que se abre en el sitio: gira 90° al abrir. */
import { useEffect } from 'react';
import Reanimated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';
import { ArrowIcon } from '../ui/EditorIcons';

export function Chevron({ open, color }) {
  const p = useSharedValue(open ? 1 : 0);
  useEffect(() => { p.set(withTiming(open ? 1 : 0, { duration: 200, easing: Easing.out(Easing.cubic) })); }, [open, p]);
  const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${p.get() * 90}deg` }] }));
  return <Reanimated.View style={style}><ArrowIcon size={11} color={color} /></Reanimated.View>;
}
