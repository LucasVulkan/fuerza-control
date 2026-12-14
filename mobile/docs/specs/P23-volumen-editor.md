# Spec — Volumen del editor de ejercicio, en filas

> Tema: programas
> En corto: La sección Volumen del editor de ejercicio deja los dos controles segmentados seguidos y las cajas cuadradas: un solo segmentado «Rango · Reps fijas · Tiempo» y debajo un grupo de filas (Series, reps o tiempo, Descanso), cada una con su contador.
> Fase P23-01 · hecho · Un segmentado y filas · §2
> Inicio: 2026-12-14
> Fin: 2026-12-14
>
> Estado: **implementada el 14-dic-2026, por probar en el móvil**, rama `feat/p23-volumen`.
> Maqueta aprobada: versión **A · Filas** de
> [`editor-volumen-1.html`](../mockups/editor-volumen-1.html)
> (https://claude.ai/artifact/2mGy6wC5mJbmWGASMoozWh). La B (frase con cifras) se
> descartó.

---

## 1. Por qué

Hoy Volumen son dos `SegmentedControl` seguidos (REPS/TIEMPO y Rango/Reps fijas)
y una rejilla 2×2 de `StepField` en Caja: siete bloques para decir
«4 × 8–12 · 90 s», y las cajas cuadradas no encajan con el resto del editor, que
ya es de filas (Programación, justo debajo).

## 2. P23-01 — Un segmentado y filas

En `src/components/editor/ExerciseEditorInline.jsx`, bloque `VOLUMEN`:

1. **Un solo `SegmentedControl`** de tres opciones: **Rango · Reps fijas · Tiempo**
   (claves de hoy `exerciseEditor.repsMode.range`, `.fixed` y
   `exerciseEditor.metricTime`). El valor es `'time'` si `metric === 'time'`; si no,
   `repsMode`. Elegir:
   - **Tiempo** → lo de hoy al elegir TIEMPO (`changeVolume({ metric: 'time' }, …)`).
   - **Rango / Reps fijas** desde Tiempo → pasa a reps y al modo en **un solo**
     `changeVolume({ metric: 'reps', range: m === 'range' }, …)` que hace
     `setMetric('reps')` más lo que hoy hace `selectRepsMode`. Desde reps, lo de hoy
     (`selectRepsMode`).
   - Con progresión **Reps** (`startReps`), **Rango** sale con `disabled` (se ve,
     apagada, y no se elige), porque hoy ese caso ya oculta el rango.
2. **Las cajas pasan a un grupo de filas**: el `optGroup` de la sección
   Programación (radio `md` fuera, `spacing.xs` entre filas, `overflow: hidden`).
   Cada fila: fondo `surface`, radio `radius.xxs`, `paddingHorizontal: spacing.lg`,
   alto mínimo como `navRowGrouped`, con un `StepField horizontal flat` (rótulo a la
   izquierda, contador a la derecha). Orden:
   - **Series**
   - Según el modo: **Reps mín** y **Reps máx** (Rango) · **Reps** (Reps fijas) ·
     **Reps de inicio** (progresión Reps) · **Tiempo mín** y **Tiempo máx** (Tiempo) ·
     **Tiempo de inicio** (progresión Tiempo). Mismos rótulos, límites y `onChange`
     que hoy.
   - **Descanso**
   El aviso naranja de Por esfuerzo (`effortWarn`) sigue debajo del grupo.
3. Se borran los estilos que dejen de usarse (`grid`, `gridRow` si nadie más los
   usa) y las claves de locales que queden sin uso (`metricReps` del editor, si es
   el caso; comprobar con grep).

No cambia nada más: la tarjeta de arriba, la progresión ni lo que se guarda.

**Probar P23-01**

- [ ] Volumen muestra un solo segmentado «Rango · Reps fijas · Tiempo» y debajo un grupo de filas con Series, Reps mín, Reps máx y Descanso, cada una con su − / +.
- [ ] Reps fijas: las filas son Series, Reps y Descanso. Tiempo: Series, Tiempo mín, Tiempo máx y Descanso.
- [ ] De Tiempo a Rango (y a Reps fijas) de un toque: las filas y la línea de la tarjeta de arriba cambian al momento.
- [ ] Con progresión Reps, «Rango» sale apagado y la fila dice «Reps de inicio». Con progresión Tiempo, «Tiempo de inicio».
- [ ] Guardar y reabrir: series, reps/tiempo y descanso vuelven igual. La progresión no cambia sola.
- [ ] El aviso de Por esfuerzo (reps altas) sigue saliendo debajo.
- [ ] Las filas se ven como las de Programación: mismo ancho, radio y separación.

## 3. Fases

| Fase | Qué | Toca | Coste |
|---|---|---|---|
| P23-01 | Un segmentado y filas | `ExerciseEditorInline.jsx`, `EditorRows.jsx` | 🟢 ✅ b9c388e2 |
