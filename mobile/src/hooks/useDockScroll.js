/**
 * useDockScroll — que lo que se acaba de tocar siga a la vista cuando se abre la
 * hoja de la serie (P26-02). La hoja va DEBAJO del ScrollView, no encima: al
 * abrirse (o al salir el teclado) el ScrollView encoge, y si lo tocado queda
 * fuera se desplaza lo justo.
 *
 *   <View {...box}><ScrollView ref={scrollRef} onScroll={onScroll} …/></View>
 *   onPress={(e) => { onTap(e, extra); … }}   extra: lo que también cambia por debajo, en dp
 */
import { useCallback, useRef } from 'react';

const ROOM = 48;   // del dedo al borde de abajo: su fila y algo de aire

export function useDockScroll() {
  const boxRef    = useRef(null);
  const scrollRef = useRef(null);
  const y   = useRef(0);
  const tap = useRef(null);   // dónde está lo tocado, en la pantalla
  const more = useRef(0);
  const keep = useCallback(() => requestAnimationFrame(() => boxRef.current?.measureInWindow((_x, top, _w, h) => {
    const over = tap.current == null ? 0
      : Math.min(tap.current + ROOM + more.current - (top + h), tap.current - ROOM - top);   // sin esconder lo tocado por arriba
    if (over > 0) scrollRef.current?.scrollTo({ y: y.current + over, animated: true });
  })), []);
  const onScroll = useCallback((e) => {
    const next = e.nativeEvent.contentOffset.y;
    if (tap.current != null) tap.current -= next - y.current;
    y.current = next;
  }, []);
  const onTap = useCallback((e, extra = 0) => { tap.current = e?.nativeEvent?.pageY ?? null; more.current = extra; keep(); }, [keep]);
  return { scrollRef, onScroll, onTap, box: { ref: boxRef, collapsable: false, style: { flex: 1 }, onLayout: keep } };
}
