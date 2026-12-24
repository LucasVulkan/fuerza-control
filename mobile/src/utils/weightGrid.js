/**
 * weightGrid — los pesos que se pueden cargar en la unidad del usuario (P26, 24-dic).
 *
 * El peso se guarda siempre en kg, y el escalón con su número en kg (2,5). En libras
 * vale el doble en libras, como los discos: 2,5 kg ↔ 5 lb (el calentamiento ya lo
 * hacía, I01 §13.2). Todo redondeo a un escalón pasa por aquí.
 *
 * ponytail: la unidad es del aparato y vive en una variable del módulo (la pone el
 * store) para no pasarla por las ~60 llamadas al motor. Si algún día hay que calcular
 * en la unidad de OTRO (el cliente en lb y el entrenador en kg), pasarla por `ctx`.
 */
export const KG_TO_LB = 2.2046;
export const LB_PER_STEP_KG = 2;

let lb = false;
export const setGridUnit = (unit) => { lb = unit === 'lb'; };

const round2 = (x) => Math.round(x * 100) / 100;

/** Un escalón (o un salto) guardado, en kg de verdad: 2,5 → 2,5 kg, o 5 lb en kg. */
export const stepKg = (step) => (lb ? (step * LB_PER_STEP_KG) / KG_TO_LB : step);
/** En libras, el kg exacto del número que se ve (de media en media libra). */
export const snapKg = (kg) => (lb ? round2(Math.round(kg * KG_TO_LB * 2) / 2 / KG_TO_LB) : kg);
/** Al escalón más cercano. */
export const roundToStep = (kg, step) => round2(snapKg(Math.round(kg / stepKg(step)) * stepKg(step)));
/** `kg` más un salto guardado (negativo = menos). */
export const addStep = (kg, inc) => round2(snapKg(snapKg(kg) + stepKg(inc)));
