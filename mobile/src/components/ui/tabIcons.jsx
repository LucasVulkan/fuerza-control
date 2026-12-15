import { Path, Circle, Rect, G } from 'react-native-svg';

/** Iconos de la barra de abajo en la forma de `TwoTone` (la ficha del cliente reutiliza dos). g/gf = gris; a/af = la parte lima, la que se anima (`anim`). */
export const TAB_ICONS = {
  Home: {
    g: <Path d="M6.5 12h11M2.5 10v4M21.5 10v4" />,
    a: <G><Rect x="4.5" y="6.5" width="3" height="11" rx="1" /><Rect x="16.5" y="6.5" width="3" height="11" rx="1" /></G>,
    anim: 'lift',
  },
  MyProgram: {
    g: <Path d="M3 12.5l9 5 9-5M3 17l9 5 9-5" />,
    a: <Path d="M12 2.5l9 5-9 5-9-5z" />,
    anim: 'drop',
  },
  Stats: {
    gf: <G><Rect x="3.5" y="13" width="3.5" height="8" rx="1.3" /><Rect x="10.25" y="9" width="3.5" height="12" rx="1.3" /></G>,
    af: <Rect x="17" y="3.5" width="3.5" height="17.5" rx="1.3" />,
    anim: 'grow',
  },
  Clients: {
    g: <G><Circle cx="9" cy="8" r="3.2" /><Path d="M2.5 19a6.5 6.5 0 0 1 13 0" /></G>,
    a: <Path d="M16 4.8a3.2 3.2 0 0 1 0 6.4M18 13.6a6.5 6.5 0 0 1 3.5 5.4" />,
    anim: 'join',
  },
  Program: {
    g: <Rect x="4" y="14" width="16" height="6" rx="2" />,
    a: <Rect x="4" y="4" width="16" height="6" rx="2" />,
    anim: 'deal',
  },
};
