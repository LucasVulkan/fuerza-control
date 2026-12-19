/**
 * exerciseStatus — misma regla que dispara el auto-colapso de ExerciseCard:
 * todas las series de trabajo hechas. Compartida entre ExerciseCard (por-card) y
 * WorkoutScreen (agregada por grupo de superserie) para no duplicar la lógica.
 */

export function isExerciseDone(setsState) {
  return setsState.length > 0 && setsState.every((s) => s.done);
}
