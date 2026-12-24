import { useMemo } from 'react';
import { useStore } from '../../store/useStore';
import { KG_TO_LB, LB_PER_STEP_KG } from '../utils/weightGrid';

export function useWeightUnit() {
  const unit = useStore((s) => s.profile.weightUnit ?? 'kg');

  // Memo por unidad: antes eran funciones nuevas en cada render, y todo
  // `useMemo`/efecto que dependiera de `fmt` o `toDisplay` se recalculaba
  // siempre — la gráfica del detalle de ejercicio relanzaba su animación en
  // cada render (docs/specs/U08-qa-sep-pantallas.md §5).
  return useMemo(() => {
    const isLb = unit === 'lb';

    function toDisplay(kgVal) {
      const n = parseFloat(kgVal);
      if (isNaN(n)) return '';
      if (n === 0) return 0;
      if (!isLb) return n;
      return Math.round(n * KG_TO_LB * 2) / 2;
    }

    function toKg(displayVal) {
      const n = parseFloat(displayVal);
      if (isNaN(n)) return '';
      if (n === 0) return 0;
      if (!isLb) return n;
      // A centésimas: a cuartos de kg, 225 lb se guardaba como 224,87.
      return Math.round((n / KG_TO_LB) * 100) / 100;
    }

    function fmt(kgVal) {
      const d = toDisplay(kgVal);
      if (d === '' || d === null || d === undefined) return '';
      return `${d}${unit}`;
    }

    // Un escalón o un salto guardado (en kg) y lo que se ve: 2,5 kg ↔ 5 lb (weightGrid).
    const stepShown = (n) => (isLb ? n * LB_PER_STEP_KG : n);
    const stepFrom  = (v) => (isLb ? v / LB_PER_STEP_KG : v);

    const scrollStep = isLb ? 1 : 0.5; // paso de swipe (igual que web original)

    return { unit, label: unit, isLb, toDisplay, toKg, fmt, stepShown, stepFrom, scrollStep };
  }, [unit]);
}
