# P24 «programar por filas» — estado y plan (18-dic-2026)

Punto de partida de la sesión única de P24. Reúne lo decidido y hecho en seis
sesiones. La spec manda: [`specs/P24-programar-por-filas.md`](specs/P24-programar-por-filas.md).
Este documento solo dice dónde está cada cosa y qué va después; cuando algo se
cierre, se apunta en la spec y se quita de aquí.

## 1. Dónde está todo

- **Rama**: `worktree-p24-revision-fable` = la rama de P24
  (`claude/p24-programar-por-filas-485590`, P24-01 a 08 + cambios del 18-dic)
  + la revisión (P24-10 a 12) + las maquetas del Workout. Base: `entrenador`
  (`69334034`). Nada fusionado en `entrenador` ni subido.
- **Documentos**:
  - `docs/programacion.md` — el análisis de partida (16-dic).
  - `docs/specs/P24-programar-por-filas.md` — la spec; §17 = correcciones del 18-dic.
  - `docs/revision-p24-fable.md` — la revisión crítica: fallos con archivo y
    línea, propuesta de formato, features y la decisión de «cambiar reps».
- **Maquetas** (`docs/mockups/`):
  - editor: `editor-ejercicio-cliente-5.html`; bloque Próxima sesión:
    `proxima-sesion-1..6.html` (**vale la v6**);
  - Preparar: `planificador-pesos-8.html`;
  - Workout por filas: `workout-filas-1..7.html` y `workout-apuntar-1..3.html`
    (**sin elegir**);
  - mapa de casos: `refactor-flujo-1.html`.
- **Tests**: `npx vitest run` desde la raíz: 2767 en verde y 1 «error» suelto de
  `builderProgram.test.js` que ya estaba.

## 2. Hecho

| Fase | Qué | Estado |
|---|---|---|
| P24-01 a 08 | Forma nueva (filas, modo, `resolveRx`), 1RM único, `rx` en el log, motor por filas / % / RPE, lo preparado como parche, editor y Preparar | hecho, **sin probar en el móvil** |
| 18-dic | Fila de cada serie al guardar (`rowOfSet`), `workingE1rm` tras un parón, log filtrado por ejercicio | hecho |
| P24-10 | El motor solo mira las sesiones con el objetivo de hoy; si no hay, mantiene el peso («Ha cambiado el objetivo»). Añadir o quitar una fila no cuenta | hecho, por probar |
| P24-11 | El log guarda el peso pedido de cada fila y el 1RM usado (`rx.ref`); píldoras del historial por fila | hecho, por probar |
| P24-12 | En % la referencia no decae; 1RM fijo: una subida cada 7 días; descarga en % | hecho, por probar |

## 3. Decidido y aún sin pasar a la spec ni al código

Del 17 y 18-dic, con las maquetas `proxima-sesion-*`:

1. **El bloque «Próxima sesión» del editor es solo una vista previa** (v6): una
   tarjeta que no se toca, «Saldrá peso × reps», columnas fijas RPE y Recámara,
   el 1RM en una cápsula, y debajo de dónde sale el peso. Se quitan Próximo
   peso editable, la fila de «recomendado», «↺ Usar» y las dos cajas.
2. **Lo de una sola sesión va a Preparar**: fila «Ajustar solo la próxima
   sesión · Preparar ›». Cambiar la regla quita lo preparado.
3. **RPE objetivo en enteros** (6–10): el cliente solo apunta enteros.
4. En %, el botón de ajuste baja el %, no fija kilos.
5. Al cambiar reps en Progresión la tarjeta solo avisa («No salen las N
   reps»), sin botón. Más de 12 reps: «—» y «Sin cálculo». Muy fácil: «RPE ≤5 · 5+».
6. **1RM fijo, cada cuánto sube**: hoy una vez cada 7 días; el usuario quiere
   poder elegirlo en los ajustes (spec §17.6).

## 4. Fallos conocidos sin arreglar

De `revision-p24-fable.md` §1 (el número es el de allí):

- **1.5** El editor lee el parche con su propia regla (ignora `programRows`) y
  recomienda distinto que Preparar. Desaparece con el punto 1 de §3.
- **1.6** Cliente nuevo con 1RM fijo: el Workout da peso; Preparar y el editor
  enseñan «—» (`NextSessionBlock`). Entra en el rediseño.
- **1.8 / 1.9** El motor decide con el idioma viejo (`type`) y varios lectores
  leen solo la fila 0 («4 × 8» por 2×8 + 2×5). Es P24-14.
- **1.10** menores: RPE sin RPE en la última sesión no calcula; el gris del
  Workout va por posición y no por fila (P24-09); una cabeza de la cola editada
  después de que el cliente entrenara se borra al bajar su historial (sin
  reproducir); el 1RM de los pesos mezcla variantes.

## 5. Lo que sigue, en orden

1. **Spec del rediseño de Próxima sesión** (§3, puntos 1–5) como fase nueva de
   P24, y **P24-13** (lo preparado con filas enteras, §17.4) en la misma tanda:
   tocan los mismos archivos (`ExerciseEditorInline`, `NextSessionBlock`,
   `PrepareExerciseCard`, `prepare.js`, `rx.js`).
2. **P24-09, el Workout por filas**: elegir maqueta con el usuario
   (`workout-filas-*`, `workout-apuntar-*`), completar §13 e implementar: gris
   por fila, RPE pedido por serie, peso por fila del motor, `formatDone` en
   todos los sitios.
3. **P24-14**, el motor lee la forma nueva (§17.5). Sin migración de datos.
4. **Probar en el móvil** las casillas de P24-01 a 12 (y las nuevas) y fusionar
   en `entrenador`.
5. Después, por valor: pesos de la nueva etapa, peso de partida en el
   programa, pedido frente a hecho, cada cuánto sube el 1RM fijo, serie AMRAP
   (spec §17.6 y revisión §3).

## 6. Cómo se trabaja

- Una fase cada vez cuando tocan los mismos archivos. Spec autocontenida →
  subagente (Sonnet; Opus para el motor) → revisar el diff → `npx vitest run`
  entero → commit con el código de la fase → marcar la fase en la spec y
  `npm run estado`.
- Reglas del proyecto: `mobile/AGENTS.md`. Textos en `es.json` y `en.json`,
  añadiendo líneas sin reformatear el JSON.
- Las maquetas se hacen sobre los componentes reales de la pantalla.
