# Spec — Editor de ejercicio y Preparar: el peso siempre se calcula          (archivo: P25-editor-y-preparar.md)

> Tema: programas
> En corto: Rehace el editor de ejercicio y la pantalla Preparar para que se entienda de dónde sale cada peso. En el editor el peso siempre lo calcula la app (por progresión, por % del 1RM o por RPE) y solo queda un aviso; el 1RM es un dato del ejercicio con su propia hoja; la progresión tiene un RPE de partida. Para pedir un peso concreto está Preparar, donde el peso es un campo más. También arregla la lentitud y los toques perdidos del editor.
> Inicio: 2026-12-22
> Fin: 2026-12-22
> Fase P25-01 · hecho · RPE objetivo solo en el modo RPE · §5
> Fase P25-02 · hecho · Un 1RM por ejercicio, estimado o fijo, en los tres modos · §6
> Fase P25-03 · hecho · Progresión: peso de partida con su RPE · §7
> Fase P25-04 · hecho · Editor: rendimiento y fallos · §8
> Fase P25-05 · hecho · Editor: la estructura nueva · §9
> Fase P25-06 · hecho · Editor: filas en hoja y el único aviso · §10
> Fase P25-07 · hecho · Editor: Próxima sesión plegada · §11
> Fase P25-08 · hecho · Preparar: tarjetas plegadas y el peso como un campo más · §12
> Fase P25-09 · hecho · Tarjetas del editor de sesión en tres líneas · §13
>
> Estado: **implementada el 22-dic-2026, por probar en móvil.** Sale de una revisión
> del editor con el usuario (21 y 22-dic) y de trece rondas de maqueta. Va
> **encima de P24** (rama `claude/p24-master-3dafb3`, P24-01 a P24-18 hechas, por
> probar) y cambia tres decisiones suyas (§3). Maquetas, que se abren en el
> navegador y funcionan:
> [`editor-ejercicio-cliente-13.html`](../mockups/editor-ejercicio-cliente-13.html)
> (editor, sus hojas y las tarjetas de la sesión) y
> [`preparar-4.html`](../mockups/preparar-4.html) (Preparar). **La maqueta manda
> en estructura, orden y textos; las medidas, radios y papeles de texto son los
> de los componentes reales** que cada sección nombra (regla del proyecto: no se
> copian números sueltos de una maqueta).

---

## 1. Por qué

El editor de ejercicio de P24 es potente pero cuesta usarlo:

- **Va lento y a veces un toque no hace nada.** Cada toque recalcula el editor
  entero y a los 400 ms escribe en el store (§8).
- **No se entiende la relación entre lo que pides y el peso.** Había tres
  variables que podían contradecirse (reps, % o peso de la última vez, RPE
  objetivo) y la pantalla lo resolvía con avisos: «no salen las reps», «pides
  RPE 8 y sale 9», un botón para arreglarlo… En Progresión, cambiar las reps no
  movía el peso; en % y en RPE sí.
- **Lo que se toca en casi todos los ejercicios** (principal, RPE,
  calentamiento) estaba al final de un scroll largo.
- **Preparar** tenía el peso en un bloque aparte de la tabla, solo para la fila
  seleccionada, y piezas sueltas («Programado por», «↺ Usar», etiquetas).

## 2. Los principios

Todo lo demás sale de estos cinco. Si una decisión de implementación no está
escrita, se resuelve con ellos.

1. **El programa es la estructura; el peso la sigue.** En el editor nunca se
   escribe un peso: se piden series, reps y, según el modo, un % o un RPE. El
   peso lo calcula la app.
2. **Cada modo tiene una sola fuente para el peso**, y se dice con la misma
   frase en los tres:

   | Programar por | Tú pones | El peso sale de |
   |---|---|---|
   | Progresión | reps y la regla | la última sesión con esas reps + la regla; si no hay, del 1RM y el **RPE de partida** |
   | % 1RM | reps y % | ese % del 1RM |
   | RPE | reps y RPE | el 1RM, para llegar a ese RPE |

3. **Un solo conflicto posible en el editor**: en % 1RM, pedir más reps de las
   que salen a ese %. Es el único aviso. Todo lo demás es información (el RPE y
   la recámara que saldrán), nunca un error.
4. **El 1RM es un dato del ejercicio**, no del modo: uno por ejercicio en el
   programa, estimado o fijo, visible siempre y con su propia hoja.
5. **Para pedir algo que la app no calcularía, Preparar.** Vale para una sola
   sesión, no cambia el programa y ahí el peso es un campo más. Lo que el
   cliente haga en una sesión preparada entra en su historial como cualquier
   otra: afina el 1RM y, si tenía las reps del programa, es de donde sigue la
   progresión.

## 3. Lo que cambia respecto a P24

| P24 | P25 | Dónde |
|---|---|---|
| `rpe: 'target'` (RPE objetivo por fila) en cualquier modo | Solo en modo RPE. En Progresión y % el RPE se apunta o no | §5 |
| «Ajustar entre series» con cualquier RPE objetivo | Solo en modo RPE | §5 |
| 1RM fijo solo en modo %, copiado entre sesiones que ya estaban en % con fijo (§19.4) | Uno por ejercicio en el programa, en los tres modos, siempre sincronizado | §6 |
| El modo RPE usa siempre el 1RM estimado | Usa el de referencia (fijo si lo hay) | §6 |
| Progresión con las reps cambiadas: «repite el peso» (P24-10) | Peso de partida: 1RM + RPE de partida de la regla | §7 |
| Progresión sin historial: sin peso | Con 1RM fijo, peso de partida | §7 |
| `nextCheck` con `want`, `miss`, `ok`, `fix` (comparar con el RPE pedido) | Fuera: solo estima RPE y recámara | §10 |
| Fila abierta en el sitio dentro de la tabla (§20.6.3) | Con varias filas, cada fila abre una hoja | §10 |
| «Próxima sesión» siempre desplegada, con cápsula de 1RM y fila «Ajustar solo la próxima sesión» (§18) | Plegada en una línea; sin cápsula; Preparar como última fila | §11 |
| Preparar: tarjeta con tabla + `NextSessionBlock` para el peso de una fila (§12) | Campos del modo + Peso, enlazados; `NextSessionBlock` se borra | §12 |

P24-10 sigue valiendo en lo demás: el motor solo juzga con las sesiones que
tenían el objetivo de hoy, y añadir o quitar una fila no cuenta como cambio.

### 3.1 Revisión del 22-dic contra el código (manda sobre lo demás)

Decidido con el usuario antes de implementar:

- **1RM fijo = manda en los tres modos.** La app no lo corrige: enseña al lado lo
  que estima y el entrenador decide.
- **Una sesión preparada con las reps del programa es de donde sigue la
  progresión, también si era más ligera** (80 en vez de 100 → la siguiente pide
  82,5). Preparar una vez cambia la dirección; para volver, se prepara otra.
- **Peso de partida sin el tope de 12 reps** (§7.1).
- **Lastre**: sin caso especial, se calcula con el lastre apuntado.
- **Sustituir** un ejercicio suelta el 1RM fijo del anterior; si el nuevo tiene
  uno en otra sesión del programa, lo coge.
- **La hoja de una fila del Workout** dice también «Peso de partida» (§7.6).
- Sin compatibilidad con datos de P24 (no ha salido de la rama): ni la tolerancia
  de `rpe` en lo preparado ni `programOneRm` al leer.
- El `ref` del historial sigue solo en % y RPE: en Progresión nadie lo lee.
- Rendimiento: ni caché en el borrador (va fuera del store) ni una hoja por
  componente, salvo que siga lento.

Ajustado al implementar 06–08, viéndolo pintado:

- A un peso que no pasa del 1RM siempre sale **una** rep: «1 rep al 100 %» no
  avisa (la fórmula daba 0). En Preparar, un peso por encima del 1RM dice «⚠ Pasa
  de su 1RM (≈ 123 kg)» en vez de «salen unas 0 reps».
- La hoja de una fila en Preparar se titula «Fila 2 · Press banca» (con el nombre
  delante, uno largo tapaba el número).
- En Progresión, el origen del peso que sube es «100 kg de la última vez +
  2,5 kg: cumplió el objetivo» (vale para todas las reglas, no solo «todas»).
- En ejercicios por **tiempo** no hay fila de 1RM ni se habla de reps.

## 4. Vocabulario

- **1RM de referencia**: el número con el que se calculan los pesos. `est` = el
  estimado (`workingRm`, mejor Epley de las últimas 4 semanas); `fixed` = el que
  pone el entrenador, con su regla de subida.
- **RPE de partida** (`progression.startRpe`): el RPE con el que la Progresión
  calcula un peso cuando no tiene uno anterior para las reps de hoy. No se le
  pide al cliente y no es un techo: después manda la regla.
- **Freno**: lo que ya existe en el motor como `evaluation.mode: 'rpe'` con
  `maxRpe`: «no sube si alguna serie pasó de RPE X». Es el techo de esfuerzo.
- **Preparado / puesto a mano**: un valor que el entrenador ha escrito en
  Preparar. Un peso puesto a mano (`row.kg` del parche) no se recalcula.

---

## 5. P25-01 — RPE objetivo solo en el modo RPE

### 5.1 La regla

- `mode: 'rpe'` → `rpe: 'target'`, cada fila con su `rpe` (como hoy).
- `mode: 'prog'` o `'pct'` → `rpe` es `'off'` o `'log'`; las filas **no** llevan
  `rpe`. En `'pct'` siempre `'log'` (afina el 1RM; ya era así).
- `betweenSets` solo vale con `mode: 'rpe'`.

Por qué: en % el esfuerzo ya lo fija «reps a un %»; en Progresión el peso viene
del historial. Un RPE objetivo encima era pedir lo mismo dos veces y de ahí
salían los avisos de «pides 8, sale 9». Quien quiera que el peso siga al RPE
tiene el modo RPE; quien quiera un techo de esfuerzo en Progresión, el freno.

### 5.2 Datos: se normaliza al leer

No hay migración de versión del store. `resolveRx` (`src/utils/rx.js`) es la
única puerta de lectura, así que normaliza ahí, de forma idempotente:

```js
const mode = ex.mode ?? 'prog';
const rpe  = mode === 'rpe' ? 'target' : ex.rpe === 'target' ? 'log' : ex.rpe ?? 'off';
// filas: fuera de modo RPE se quita `rpe` de cada fila
// betweenSets: !!ex.betweenSets && mode === 'rpe'
```

- **El historial no se reescribe.** Un entreno viejo guarda en su `rx` el
  `rpe: 'target'` de aquel día y se sigue juzgando con eso (`rowsOfRx`,
  `progression.js:334`). Lo que desaparece es el `rpeT` de **hoy** en Progresión
  (`progression.js:743`): quitar esa rama.
- El editor deja de escribir `rpe: 'target'` fuera de modo RPE (`buildUpdates`
  ya fuerza `'target'` en modo RPE; `cleanRows` ya quita el `rpe` de fila si no
  toca: `keepRpe` pasa a ser solo `mode === 'rpe'`).

### 5.3 Lecturas a revisar

Todas leen ya por `resolveRx`, así que con §5.2 quedan bien; solo se simplifican:

| Archivo | Hoy | Queda |
|---|---|---|
| `SessionEditorScreen.jsx:76`, `ProgramDetailScreen.jsx:51` | `rpeOn: rx.rpe === 'target'` | igual (ahora equivale a modo RPE) |
| `PrepareExerciseCard.jsx:51` | `mode === 'rpe' \|\| rx.rpe === 'target'` | se rehace en §12 |
| `ExerciseEditorInline.jsx` (`rpeOn`, `selectRpe`, el segmentado No·Apunta·Objetivo) | tres estados | dos: se rehace en §9.3 |
| `editorRows.js` `withRpe`, `switchMode`, `cleanRows` | `rpe === 'target'` | solo modo RPE |
| `workout/ExerciseCard.jsx:440` (`betweenSetsKg`) | `rx.betweenSets` | igual (ya viene normalizado) |
| `exerciseLinks.js` `pickLinkedConfig` | copia `rpe`, `betweenSets` | igual |

### 5.4 Tests

`rx.test.js`: una plantilla en `prog` con `rpe: 'target'`, filas con `rpe` y
`betweenSets: true` se lee como `rpe: 'log'`, filas sin `rpe`,
`betweenSets: false`; en `rpe` no cambia nada. `progression.test.js`: en Progresión ya no
hay «llegó a las reps pero se pasó del RPE de la fila» con las filas de hoy; con
un entreno viejo que lo guardó, sí.

**Probar P25-01**

- [ ] Un ejercicio que estaba en Progresión con RPE «Objetivo»: al abrir el
  editor sale «Apuntar RPE» encendido y la tabla sin columna de RPE.
- [ ] Ese mismo ejercicio en el Workout del cliente: pide apuntar el RPE, sin
  RPE objetivo en la línea de la fila.
- [ ] Un ejercicio en modo RPE sigue igual: columna de RPE y «Ajustar entre
  series».

---

## 6. P25-02 — Un 1RM por ejercicio, estimado o fijo, en los tres modos

### 6.1 La idea

El 1RM de referencia es del **ejercicio en el programa** (y, como el programa es
de un cliente, de ese cliente). No depende de la sesión ni de cómo se programe.
Dos ejercicios distintos (uno «aparte», con otro id) tienen cada uno el suyo.

### 6.2 Datos

Se sigue guardando en `exConfig.oneRm` (`{ kind: 'est' }` o `{ kind: 'fixed',
kg, setAt, upOnSuccess, upEvery?, onFail? }`), pero **siempre igual en todas las
sesiones del programa que tengan ese `exerciseId`**:

- `updateExerciseParams` (`store/useStore.js:1592`): hoy copia solo si
  `updates.oneRm?.kind === 'fixed'` y solo a sesiones en `mode === 'pct'` con
  fijo. Pasa a copiar **siempre que `'oneRm' in updates`**, a todas las sesiones
  del programa con ese ejercicio, sea cual sea su modo, también al volver a
  `est`. Sigue sin crear objetos nuevos donde no cambia nada.
- `addExercise` (`store/useStore.js:2000`) y `replaceExercise`: el ejercicio
  nuevo coge el 1RM fijo que tenga en otra sesión del programa; al sustituir,
  además, se suelta el del anterior.
- Estimado se guarda como `oneRm` ausente (no `{ kind: 'est' }`), para que abrir
  el editor no cuente como un cambio.
- `buildUpdates` (`ExerciseEditorInline.jsx:181`): `oneRm: s.oneRm` siempre
  (hoy solo en modo %).

### 6.3 Motor: una función para el 1RM de referencia

Sacar de `chipPct` (`progression.js:567-606`) el cálculo de `ref` a una función
exportada:

```js
/** El 1RM con el que se calculan los pesos de hoy: { ref, exact, fixed }. */
export function referenceRm(rx, all, { exerciseId, at })
```

- `fixed`: lo de hoy (kg + subidas contadas desde `setAt`), con un cambio: las
  sesiones que cuentan para subir son las hechas en modo **% o RPE**
  (`logExRx(ex).mode !== 'prog'`), no solo %.
- `est`: lo de hoy (`workingE1rm` y, solo en %, la referencia retenida).
  `exact` = `workingRm(...).exact`.

La usan los tres modos:

- **%** (`chipPct`): igual que hoy.
- **RPE** (`chipEffort`, `progression.js:529`): hoy exige RPE apuntado en la
  última sesión y usa `workingE1rm`. Pasa a: si el 1RM es fijo, calcula siempre
  con él; si es estimado, como hoy. Además deja de devolver `null` la primera
  vez si hay fijo (`rawProgression`, línea 703).
- **Progresión**: el peso de partida de §7.

Todos los chips devuelven `oneRm: ref` (hoy solo el de %), para que el editor y
Preparar enseñen el mismo número que usó el motor.

### 6.4 De dónde sale el estimado

Para la hoja (§9.5), `exerciseState` (`oneRm.js:97`) devuelve además `from`: la
serie que dio el `e1rm` de la ventana, `{ weight, reps, rpe, timestamp }`. Hoy
solo devuelve `best`, que es el récord de siempre, no el de las 4 semanas.

### 6.5 Tests

`progression.p25.test.js`: 1RM fijo en modo RPE da peso sin historial y sin
RPE apuntado; la subida del fijo cuenta una sesión en modo RPE cumplida;
`referenceRm` da lo mismo que daba `chipPct` en los casos de
`progression.p24-12.test.js` (que tienen que seguir en verde). Store: cambiar el
1RM en la sesión A lo cambia en la C aunque esté en Progresión y sin vincular;
añadir el ejercicio a una sesión nueva lo hereda.

**Probar P25-02**

- [ ] Press de banca en las sesiones A (%) y C (Progresión), sin vincular: fijar
  el 1RM en A a 120 kg → abrir C: su fila de 1RM dice «120 kg · fijo».
- [ ] Un ejercicio en modo RPE con 1RM fijo y sin historial: Próxima sesión
  enseña un peso.
- [ ] Volver a «Estimado» en C → A también vuelve.

---

## 7. P25-03 — Progresión: peso de partida con su RPE

### 7.1 Las tres reglas

Para un ejercicio en Progresión que sube peso (`up: 'weight'`, no asistido, por
reps):

1. **Hay una sesión reciente con las reps de hoy** → la progresión sigue desde
   ella, como hoy (`chipDouble`). Si aquella sesión estaba preparada con otro
   peso, ese es el peso desde el que sigue.
2. **La última sesión tenía otras reps** (una preparada, normalmente) pero hay
   otra reciente con las de hoy → se salta la primera y sigue desde la segunda.
   Ya funciona así: `kept` filtra por `sameGoal` entre las últimas veces
   (`progression.js:774`). La sesión saltada solo cuenta para el 1RM.
3. **No hay ninguna con las reps de hoy** (se han cambiado las reps en el
   programa, o el ejercicio es nuevo y hay 1RM) → **peso de partida**:

   ```js
   kg = ref / (1 + (lo(fila.target) + 10 − startRpe) / 30)   // al escalón (desde P26, el más cercano), sin tope de reps
   ```

   con `ref` de `referenceRm` (§6.3). Con varias filas, la que pide lo mismo que
   la última vez sigue con su peso; solo parten las que han cambiado. Sin `ref`, lo de hoy: repite el peso de la última vez, y la primera vez
   no hay peso.

El RPE de partida **no es un objetivo que se mantenga**: se usa una vez. Después
la regla sube el peso y el esfuerzo crece hasta que el cliente falla; eso es lo
que hace una progresión. Para poner techo está el freno.

### 7.2 Datos

`exConfig.progression.startRpe` (entero 6–10; ausente = **8**).
`resolveProgressionConfig` lo devuelve siempre (`startRpe: p?.startRpe ?? 8`).
Viaja con la progresión (vinculación, plantillas, `applyRx`) sin más cambios.
`progressionForm.js`: `initProgForm` lo lee y `buildProgression` lo escribe solo
si no es 8.

### 7.3 Motor

- `chipProg` (`progression.js:776`), rama `!kept.length`: con `ref`, devuelve
  `{ type: 'hold', icon: '→', reason: 'start', why: t('progression.next.start', { rpe }), rows: [{ kg }…], oneRm: ref }`.
  Sin `ref`, la rama actual (`reason: 'changed'`).
- `rawProgression` (línea 703): hoy devuelve `null` sin series hechas salvo en
  %. Añadir: en Progresión con `up: 'weight'` y 1RM fijo, entra en la rama de
  partida.
- Las filas derivadas («sobre la anterior», drop, descanso-pausa) no cambian:
  `getProgression` las rellena con `derivedKgs` a partir de la fila de la que
  cuelgan.
- `chipProg` necesita `logs`, `exerciseId` y `at` para llamar a `referenceRm`:
  pasárselos desde `rawProgression` (ya los tiene).

### 7.4 En la vista previa, el RPE solo informa

En Progresión el RPE y la recámara estimados no van nunca en rojo ni dicen «no
salen»: si la regla ha decidido subir, sube. Con el 1RM fiable, un peso que la
estimación da por encima de 10 se enseña como «10»; con el 1RM «como mínimo»
(sin RPE apuntado), como hoy («≤ N»). Cuando el peso sale de un RPE (modo RPE, o
la partida), se enseña **ese** RPE, no el que da el redondeo del peso al
escalón.

### 7.5 La hoja de Progresión

`ProgressionSheet.jsx` no cambia de estructura (qué sube en tarjetas, «En la
próxima sesión», las filas de «Cómo progresa» que se abren **en el sitio**:
nada abre otra hoja). Dos añadidos, solo con `isWeight && !assist && !isTime`:

- **Fila nueva en «Cómo progresa»**, la última: icono propio (`ROW_ICON`),
  título «Peso de partida», subtítulo «Sin peso anterior para estas reps», valor
  «RPE 8». Cuerpo: `StepField horizontal flat` «RPE de partida» (6–10) y la
  pista:
  «Al empezar el ejercicio o al cambiar las reps, el peso sale de su 1RM para
  llegar a este RPE. Después manda la regla.» Con cliente y 1RM, añade
  «Hoy: 1RM ≈ 123 kg · 5 reps → **97,5 kg**» (la hoja recibe `oneRm` y `step`
  por props; sin ellos, no sale).
- **Una línea más en «En la próxima sesión»**: «**Sin peso anterior** para estas
  reps, parte de RPE 8.»

La fila **Freno** ya existe (`rows.push({ id: 'brake' … })`) y no cambia. Al
encenderla, el editor enciende «Apuntar RPE» (ya lo hace `needsRpe`).

### 7.6 La hoja de una fila del Workout

`rowWhy.js`: con `reason: 'start'`, la regla corta dice «peso de partida» y el
motivo «Peso de partida: calculado con tu 1RM (≈ 123 kg) para N reps a RPE 8.»,
también la primera vez. `rmInfo` enseña el número que usó el motor (el fijo con
sus subidas). Los demás casos ya tienen su texto: sube, repite, baja, %, RPE,
descarga, preparado y primera vez.

### 7.7 Tests

`progression.p25.test.js`: (a) reps cambiadas de 5 a 8 con historial a 100×5
RPE 8 → `kgForRpe(123,3; 8; 8)`; (b) `startRpe: 9` da más peso que 8; (c) última
sesión preparada a 8 reps y la anterior a 5 con el programa en 5 → sigue desde
la de 5, sin partida; (d) preparada con las mismas reps y otro peso → sigue
desde ese peso; (e) sin historial y 1RM fijo → peso; sin fijo → `null`; (f) de 8 a 12 reps →
baja el peso (sin tope); (g) ejercicio asistido o por tiempo → como
hoy. Los de `progression.p24-10.test.js` que esperaban «repite el peso» con 1RM
disponible se actualizan a la partida.

**Probar P25-03**

- [ ] Cliente con historial a 5 reps: cambiar el programa a 8 reps → Próxima
  sesión enseña un peso menor y «Peso de partida · RPE 8».
- [ ] Abrir la hoja de Progresión → «Peso de partida»: subir a RPE 9 cambia el
  «Hoy: … → X kg» y, al aceptar, el peso de Próxima sesión.
- [ ] Preparar una sesión con otras reps y hacerla; la siguiente sesión del
  programa sigue con el peso de antes de la preparada (más la subida si tocaba).
- [ ] Ejercicio nuevo con 1RM fijo: ya sale con peso el primer día.

---

## 8. P25-04 — Editor: rendimiento y fallos

Sin cambios de diseño. Va antes de §9 para medir la mejora sobre la pantalla
actual, pero toca los mismos archivos: no se hace en paralelo con §9–§11.

### 8.1 Por qué va lento

`ExerciseEditorInline.jsx` repinta entero en cada toque y en cada repintado:

- arma la configuración tres veces (`buildUpdates`, líneas 400 y 506, más el
  guardado) y resuelve las filas cuatro (`resolveRx`, 408, 447, 450);
- llama al motor (`progressionChip`, 401) y saca la frase de la regla dos veces
  (`progressionRule`, 508 y 511);
- recorre el programa para la vinculación (`exerciseLinkGroups`,
  `exerciseInstanceCount`, 319–320) y el historial (`recentExerciseRefs`, 398);
- llama dos veces a `identityCheck` (573–574), y cada una fusiona la librería
  entera (`getEffectiveLibrary`), aunque la hoja Variante esté cerrada;
- está suscrito a los mapas enteros `programs`, `sessionTemplates`,
  `workoutLog` y `clientLogs` (219–227).

A los 400 ms de cada toque escribe en el store, y entonces `ScreenHeader`
(`ScreenHeader.jsx:117`) ejecuta `selectEditorDirty`, que compara el programa
entero con su copia, **en cada cabecera apilada y en cada cambio del store**.

### 8.2 Qué hacer

1. **Una sola configuración por repintado**: `const exNow = useMemo(() => ({
   ...exConfig, ...buildUpdates(cur, def) }), [dependencias de cur])`, y de ahí
   `rx`, `chip`, la regla y lo preparado, cada uno en su `useMemo`.
2. **Lo que no depende del borrador, fuera del camino del toque**: vinculación,
   `refs` y `decompose`/`compose` en `useMemo` con sus dependencias reales.
3. **`identityCheck` solo con la hoja Variante abierta**: mover ese bloque a un
   componente `VariantSheetBody` que se monta al abrirla.
4. **Suscripciones estrechas**: el programa dueño y la plantilla, no los mapas
   (`useStore((s) => s.programs[programId])`); el log, ya filtrado por ejercicio
   con un selector memorizado.
5. Las hojas se quedan donde están; se separan solo si medido sigue lento.
6. **`selectEditorDirty`**: que la cabecera no compare en cada cambio. Una caché
   de un hueco en `editorDraft.js` (fuera del store) con el último borrador,
   programa y `sessionTemplates`: mismas referencias = mismo resultado.
7. **El guardado no cambia** (400 ms tras el último toque, y al salir).

Medir antes y después con el *profiler* de React en un programa de cliente con
historial: tiempo de repintado al pulsar «+» en Series. Objetivo: por debajo de
16 ms en un Android medio; apuntar las dos cifras en el commit.

### 8.3 Toques que no hacen nada

No se reprodujeron en dispositivo; la causa más probable es la latencia de §8.1
más dos cosas concretas, que se arreglan igualmente:

- **`DragSheet.jsx:208`**: el fondo de la hoja ya cierra al tocarlo mientras la
  tarjeta aún está entrando (empieza en `translateY: 900`). Un segundo toque de
  impaciencia la cierra antes de verla. El fondo no debe cerrar hasta que acabe
  la entrada: 350 ms desde que se abre (el final del `spring` tarda más de lo que
  se ve, y dejaría el fondo sin responder).
- **Interruptores**: con el hilo ocupado, dos toques seguidos se anulan. Se va
  solo con §8.2.

Si tras §8.2 sigue pasando, añadir a la casilla de prueba el caso exacto.

### 8.4 Fallos

- **`RowsEditor.jsx:184` `key={i}`** con animaciones de entrada y salida: al
  quitar una fila del medio, la que se anima es la última. Con §10 desaparecen
  la apertura en el sitio y sus animaciones (`SUB_IN`, `SUB_OUT`, `ROW_MOVE`):
  se quitan. Queda solo el giro del chevron donde lo haya.
- **`commitRows` pisa el RPE** (`ExerciseEditorInline.jsx:384`): `changeMode`
  hace `setRpe('target')` y, acto seguido, `commitRows` lee el `rpe` anterior y
  hace `setRpe('log')`. Pasar el `rpe` nuevo como argumento en vez de leer el
  estado.
- **La ceja de la tarjeta** no reserva el hueco del botón de lista (§9.1).

### 8.5 Tests

`editorDraft.test.js`: `selectEditorDirty` con las mismas referencias no vuelve
a comparar (espiar `deepEqual`) y con otras sí. Lo demás, en dispositivo.

**Probar P25-04**

- [ ] En un programa de cliente con historial, pulsar «+» y «−» de Series diez
  veces seguidas: cada toque cuenta y el número sigue al dedo.
- [ ] Tocar dos veces rápido la fila de Progresión: la hoja se abre y se queda
  abierta.
- [ ] Encender y apagar «Principal» varias veces seguidas: acaba como el último
  toque.
- [ ] Programa nuevo, recién añadido un ejercicio: lo mismo que las tres
  anteriores.

---

## 9. P25-05 — Editor: la estructura nueva

Maqueta: `editor-ejercicio-cliente-13.html`. Archivo: `ExerciseEditorInline.jsx`
(+ `EditorIdentityCard.jsx`, `ProgressionSheet.jsx`, locales).

### 9.0 El orden, de arriba abajo

1. Tarjeta de identidad (§9.1)
2. Ajustes rápidos (§9.2)
3. **Programar por** (§9.3) — con la fila del modo, la del 1RM y la explicación
4. **Series** (§9.4 y §10)
5. **Próxima sesión de {cliente}** (§11) — solo en el programa de un cliente
6. **Más ajustes** (§9.6)
7. Vinculación (si el ejercicio está en más sesiones), como hoy
8. Sustituir · Eliminar, como hoy

Desaparecen como secciones «Programación» y «Opciones»: su contenido se reparte
entre 2, 3 y 6.

### 9.1 La tarjeta de identidad

`EditorIdentityCard`, sin cambios de estructura. Se conserva **lo de después
del corte, como hoy**: la línea de la regla (`ruleRow`: icono + lo que pasa en
lima + el cuándo) y, si está vinculado, la de vinculación (`linkedRow`).

Dos cambios:

- **Ceja corta**: «04 · Sesión A» y, si es de un cliente, « · Laura» en azul.
  La clave `editor.idExercise` pasa de «Ejercicio {{n}} · {{where}}» a
  «{{n}} · {{where}}» (`slotNumber` ya da «04»).
- **La ceja reserva el hueco de la esquina**: `EditorIdentityCard.jsx:66`, el
  `Text` de la ceja lleva el mismo `marginRight` que el nombre (`CORNER_ROOM` o
  `PENCIL_ROOM`). Hoy solo lo lleva el nombre y la ceja acaba debajo del botón.

La línea de volumen (`volumeLine`) sigue igual, con el 1RM al final («1RM ≈ 123
kg», sin «≈» si es fijo).

### 9.2 Ajustes rápidos

Una fila de tres cápsulas bajo la tarjeta, con `gap: spacing.sm`, todas del alto
de un botón (44), radio `th.radius.md`, fondo `surface`, texto `bodyStrong`:

| Cápsula | Qué es | Apagada | Encendida |
|---|---|---|---|
| **★ Principal** | interruptor de `isKey` | texto `mutedLight` | fondo acento al 14 % (`withOpacity(th.colors.accent, 0.14)`), texto acento |
| **Apuntar RPE** | interruptor de `rpe` `'off'` ↔ `'log'` | igual | igual |
| **Calent. {valor} ›** | abre la hoja de Calentamiento que ya existe | — | valor en `text`: «No», «Auto ×2», «A mano» |

- «Apuntar RPE»: en modo **%** está encendida y no se toca (opacidad 0,75), con
  el texto «Apunta RPE». En modo **RPE** dice «RPE por fila» y tampoco se toca.
  Si la regla lo exige (`needsRpe`: el freno), no se puede apagar.
- Calentamiento no es un interruptor: activar, editar y quitar se hacen en su
  hoja (Ninguno · Auto · A mano), que no cambia.
- **Superserie no va aquí**: baja a «Más ajustes» (§9.6). A futuro las
  superseries se montan desde el editor de sesiones.

Componente nuevo y pequeño en `ui/EditorRows.jsx`: `QuickChip({ label, value,
on, locked, onPress })`.

### 9.3 Programar por

- El segmentado Progresión · % 1RM · RPE, como hoy (`changeMode`).
- Debajo, **un grupo** (`optGroup`) con, en este orden:
  - la fila del modo: en **Progresión**, el `NavRow` «Progresión» con su formato
    de hoy («+2,5 kg · todas llegan») más «· parte de RPE 8» y, con freno,
    «· freno RPE 9»; abre la hoja de Progresión (§7.5). En **RPE**, el
    interruptor «Ajustar entre series» (el de hoy). En **%**, nada.
  - **siempre**, la fila «1RM de referencia» (§9.5).
- **Debajo del grupo** (no entre el segmentado y el grupo), una línea
  `textStyles.label` en `mutedLight` con lo que hace el modo. Sustituye a
  `programByHint` y a `modeHint`:

  | Modo | Texto (`exerciseEditor.programByHint.*`) |
  |---|---|
  | Progresión | Se recomendará subir de peso al cumplir los objetivos de la progresión. Al cambiar las reps, el peso se recalcula con el RPE de partida. |
  | % 1RM | Se recomendará el peso según el % del 1RM elegido. |
  | RPE | Se recomendará el peso, partiendo del 1RM, para llegar al RPE y las reps elegidos. |

- **Cambiar de modo avisa de lo que toca**: si `switchMode` cambia las filas
  (hoy: rangos a reps fijas), un aviso con acción, como el de borrar
  (`showToast(msg, 5000, 'neutral', { label, onPress })`):
  «Rangos pasados a reps fijas» · **Deshacer**. Deshacer devuelve modo, filas y
  `rpe` a como estaban (guardarlos en un `ref` al cambiar).

### 9.4 Series

- El segmentado Rango · Reps fijas · Tiempo, como hoy.
- Las filas (`RowsEditor`, §10).
- Un grupo con **Descanso** (`StepField boxed`), como hoy.
- El selector de RPE que había en «Opciones» desaparece: es la cápsula de §9.2.
- La fila «Escalón de peso» baja a «Más ajustes».

### 9.5 El 1RM: su fila y su hoja

**La fila** (`NavRow grouped`, siempre visible en los tres modos, también en un
programa propio): título «1RM de referencia» y, debajo:

| Caso | Texto |
|---|---|
| Estimado | **≈ 123 kg** · estimado · últimas 4 semanas |
| Estimado sin RPE apuntado («como mínimo») | **≥ 117 kg** · estimado · últimas 4 semanas |
| Estimado sin historial | **Sin datos todavía** · toca para fijarlo |
| Fijo | **120 kg** · fijo |
| Fijo con subida | **120 kg** · fijo · +2,5 kg cada semana si cumple |

El número es `chip.oneRm` (el que usó el motor) y, sin chip, `workingRm`.

**La hoja** (`OneRmSheet`, en `ProgressionSheet.jsx:481`; conserva su estructura
de hoy, las dos casillas Estimado / Fijo y el grupo de Fijo):

- **Estimado**: el número grande y de dónde sale: «Mejor serie de las últimas 4
  semanas: **100 kg × 5 a RPE 8** · lun 15» (el `from` de §6.4). Debajo: «Se
  recalcula solo con cada entreno, también con los preparados. Con el RPE
  apuntado es más preciso.» Sin historial: «Aún no hay entrenos de este
  ejercicio. Se estimará con el primero, o fíjalo tú.»
- **Fijo**: lo de hoy (1RM en kilos; subida; cada cuánto; qué pasa si no
  cumple), con el texto de la subida más claro:

  | Clave | Hoy | Queda |
  |---|---|---|
  | `oneRm.upTitle` | Cuando cumple todas las series | Cuando completa todas las series |
  | `oneRm.upHint` | El 1RM sube para la próxima | Con las reps pedidas, en % 1RM o RPE. El 1RM sube para la próxima. |
  | `oneRm.onFail` | Si no cumple dos veces seguidas | Si no las completa dos veces seguidas |
  | `oneRm.say` | El peso de cada fila es su % de este 1RM… | Es el número con el que se calculan los pesos de este ejercicio. |

  Bajo el campo de kilos, en pequeño, «la app estima ≈ 123 kg» si hay estimación.
- Al pie, en los dos casos: «Es uno por ejercicio: vale en todas sus sesiones y
  en cualquier forma de programar.»

La subida del fijo solo cuenta sesiones en % o RPE (§6.3); en Progresión el fijo
solo sirve para el peso de partida. No hace falta decirlo en la hoja más que con
el `upHint`.

### 9.6 Más ajustes

Un solo grupo (`optGroup`) con, en este orden: **Escalón de peso** (la fila de
hoy) · **Variante** (si hay) · **Superserie con el siguiente** (interruptor, con
su explicación siempre visible: «Se alterna con «{siguiente}» y el descanso va
tras los dos»; solo si hay siguiente) · **Tempo** · **Nota para el cliente**.

Título de sección: «Más ajustes» (`exerciseEditor.sectionMore`). Las claves
`sectionProgramming` y `sectionOptions` del editor dejan de usarse aquí.

### 9.7 Primera vez

Sin historial y sin 1RM fijo no hay peso que calcular:

- La fila del 1RM dice «Sin datos todavía · toca para fijarlo».
- Próxima sesión (§11) enseña «— kg × 5» y la frase del modo:

  | Modo | Texto |
  |---|---|
  | Progresión | Aún no ha hecho este ejercicio: el primer día {{name}} elige el peso. |
  | % 1RM | Aún no hay 1RM: el primer día {{name}} elige el peso. El RPE sale del % y las reps. |
  | RPE | Aún no hay 1RM: el primer día {{name}} elige un peso con el que llegue a ese RPE. |

- En **%**, el RPE y la recámara **sí salen** aunque no haya peso: dependen del
  % y de las reps (`repsInReserve(100, pct, reps)`).
- La fila de Preparar dice «Para darle un peso el primer día».

### 9.8 Tests

`editorRows.test.js` para lo que se mueva a funciones puras (el texto de la fila
del 1RM, el estado de «Apuntar RPE» por modo). El resto, en dispositivo.

**Probar P25-05**

- [ ] La ceja dice «04 · Sesión A · Laura» y no pasa por debajo del botón de
  lista, tampoco con un nombre de cliente largo.
- [ ] «Principal» y «Apuntar RPE» se encienden de un toque; «Calent.» abre su
  hoja y al volver enseña el valor.
- [ ] En los tres modos está la fila «1RM de referencia» en el mismo sitio.
- [ ] Bajo el grupo de «Programar por» sale la frase de cada modo.
- [ ] Con rango puesto, pasar a % 1RM: sale «Rangos pasados a reps fijas» y
  Deshacer lo devuelve todo.
- [ ] La hoja del 1RM en Estimado dice de qué serie sale; en Fijo deja poner los
  kilos y la subida.
- [ ] Superserie está en «Más ajustes» con su explicación.

---

## 10. P25-06 — Editor: filas en hoja y el único aviso

### 10.1 Una fila o varias

- **Una fila**: sus campos van en el sitio, como hoy (`fields(0)`): Tipo de
  fila, Series, Reps (o Reps mín/máx, o Mínimo), y % 1RM o RPE según el modo.
- **Varias filas**: la tabla de hoy (cabecera de columnas, número en lima,
  celdas), pero **tocar una fila abre una hoja**; ya no se despliega en el
  sitio. La tabla no cambia de formato al abrir.

Dentro de un grupo de campos (la fila única, la hoja), los campos se separan
con **una línea fina**, no con el hueco de 2 px: se leen como una pieza. La
línea es `StyleSheet.hairlineWidth` en `th.colors.border`, con sangría
`spacing.lg` a la izquierda. El grupo conserva su radio por fuera.

### 10.2 La tabla

Columnas: Series · Reps · **% 1RM** (modo %) · **RPE** (modo RPE). En modo %:

- la celda del % lleva **su signo** («87,5 %»), con el «%» en `label`
  `mutedLight`;
- **debajo, en `label` `mutedLight`, los kilos que salen** («107,5 kg»; «— kg»
  si no hay 1RM). La fila sube de 50 a 58 de alto solo en este modo.

### 10.3 La hoja de una fila

`DragSheet` con título «Fila 2» y «Aceptar». Siempre las mismas dos partes:

**PIDES** — los campos de la fila, los mismos que con una sola fila.

**SALDRÁ** — una tarjeta `surface` con:

- a la izquierda, el peso y las reps: «**107,5** kg × 8+» (`heading` + `label`);
- a la derecha, dos columnas fijas con su rótulo en `caps`: **RPE** y **REC.**;
- debajo, tras una línea, **de dónde sale el peso**:

  | Caso | Texto |
  |---|---|
  | % | 87,5 % de su 1RM (≈ 123 kg) |
  | RPE | Calculado con su 1RM (≈ 123 kg) para RPE 8 |
  | Progresión, sigue | 100 kg de la última vez + 2,5 kg: llegó en todas |
  | Progresión, repite | El peso de la última vez |
  | Progresión, partida | Peso de partida: 8 reps a RPE 8 con su 1RM (≈ 123 kg) |
  | Sin cálculo (RPE, más de 12 reps contando la recámara) | Sin cálculo con tantas reps: repite el peso de la última vez |
  | Primera vez | la frase de §9.7 |

Debajo de la tarjeta hay **un hueco reservado de 44 de alto** para el botón del
aviso (§10.4): la hoja no cambia de alto cuando aparece o desaparece. Al final,
«Quitar fila» si hay más de una.

En un programa propio (sin cliente) «Saldrá» usa el historial propio.

### 10.4 El único aviso

Solo en modo **%**, cuando las reps pedidas pasan de las que salen a ese %
(`repsInReserve(100, pct, 0)`, sin historial ni 1RM; es el `tooMany` de hoy).
Se dice **una vez y con la misma frase en todas partes**:

> ⚠ A 87,5 % salen unas 4 reps

(clave `exerciseEditor.rows.tooMany`: «A {{pct}} % salen unas {{max}} reps»;
«salen», no «caben»; delante, el icono de aviso de la app en naranja). Dónde:

| Sitio | Cómo |
|---|---|
| La tabla (varias filas) | una línea en naranja bajo esa fila |
| La fila única | una línea en naranja bajo el campo % |
| La hoja de la fila | **en el sitio de la línea «de dónde sale el peso»** de Saldrá, en naranja; RPE «10+» y la recámara negativa, en rojo |
| Próxima sesión plegada | «⚠ No salen las reps» en rojo, a la derecha |

Y **un botón**, que dice qué cambia: «Bajar el % a 85 para que salgan 5»
(`pctForReps`, como hoy). En la hoja ocupa el hueco reservado; fuera de la hoja,
va dentro del grupo de Próxima sesión (§11).

No hay ningún otro aviso en el editor. Se van: «pides RPE X», el botón de
ajustar al RPE, la caja «No salen las reps» de Progresión y el texto suelto bajo
la tabla (`warnHint` con `rows.rowN`).

### 10.5 Cambios en el código

- **`RowsEditor.jsx`**: sin `sel`/`onSel` ni la apertura en el sitio ni sus
  animaciones. Exporta `RowFields({ row, orig, index, mode, timed, typed,
  startLabel, onChange, extra })`: los campos de una fila (lo que hoy es la
  función interna `fields(i)`), con las líneas finas. `RowsEditor` pinta
  `RowFields` con una fila, o la tabla con varias y `onOpenRow(i)`. La hoja de
  tipos de fila se queda donde está. La tabla admite `sub(i)` (la línea pequeña
  bajo una celda) y `warn(i)`.
- **`RowSheet.jsx`** (nuevo, en `components/editor/`): la hoja de §10.3.
  Recibe la fila, lo calculado (`{ kg, est, rir, bad, src }`) y `onFix`. La
  reutiliza Preparar (§12) pasándole además el campo Peso.
- **`editorRows.js`**: `nextCheck({ e1rm, kg, reps, atLeast })` devuelve solo
  `{ pct, rir, est, bad, na, unknown }`; fuera `want`, `miss`, `ok`, `fix`,
  `up`, `short`. Nueva función pura `rowOutcome({ mode, row, kg, ref, atLeast,
  startRpe, reason })` → `{ est, rir, bad, src }` con las reglas de §7.4 y
  §10.3–10.4 (`bad` solo en %; RPE de la fila o de partida cuando el peso sale
  de él). La usan la hoja, la tabla y Próxima sesión: los tres dicen lo mismo.
- **`ExerciseEditorInline.jsx`**: quita `sel`, `fix`, `tooMany` suelto y
  `warnHint`; añade el estado de la fila abierta en hoja.
- Locales (es y en): `rows.tooMany` nuevo texto; fuera `rows.rowN`,
  `next.asks`, `next.fixDownRpe`, `next.fixUpRpe`; nuevas `rowSheet.title`
  («Fila {{n}}»), `rowSheet.asks` («Pides»), `rowSheet.out` («Saldrá») y las de
  la tabla de §10.3.

### 10.6 Tests

`editorRows.test.js`: `rowOutcome` en los siete casos de la tabla de §10.3;
`bad` solo en %; en modo RPE `est` es el RPE de la fila aunque el redondeo dé
otro; `nextCheck` sin los campos quitados.

**Probar P25-06**

- [ ] Con una fila, los campos están en el sitio y separados por líneas finas.
- [ ] Añadir una segunda fila: sale la tabla; tocar una fila abre su hoja y la
  tabla de detrás no cambia.
- [ ] En %, la tabla enseña «80 %» y debajo los kilos.
- [ ] En %, 8 reps a 87,5 %: bajo la fila sale «⚠ A 87,5 % salen unas 4 reps»;
  en su hoja, la misma frase dentro de Saldrá y el botón «Bajar el % a 80 para
  que salgan 8». Al pulsarlo desaparecen la frase y el botón, y la hoja no da
  ningún salto.
- [ ] En modo RPE, cambiar el RPE de una fila cambia el peso y no sale ningún
  aviso.
- [ ] En Progresión, subir las reps: cambia el peso, sin rojo ni aviso.

---

## 11. P25-07 — Editor: Próxima sesión plegada

Solo en el programa de un cliente. Componente: `NextPreview.jsx` (se rehace).

### 11.1 Plegada (por defecto)

Una fila de 54 de alto, pulsable:

- a la izquierda, lo que saldrá, una fila tras otra separadas por « / »:
  «**102,5** kg × 5 / **85** kg × 5+» (se corta por el final con puntos);
- a la derecha, en `labelStrong`, **un estado**, el primero que toque:

  | Caso | Texto | Color |
  |---|---|---|
  | El aviso de % (§10.4) | ⚠ No salen las reps | rojo |
  | Hay algo preparado | Preparado | naranja |
  | La progresión sube | ↑ 2,5 kg | acento |
  | Peso de partida | Peso de partida · RPE 8 | `mutedLight` |
  | Primera vez | Primera vez (en %, « · RPE 8») | `mutedLight` |
  | Lo demás | RPE 8 (uno por fila: «RPE 8 / ≤5») | `mutedLight` |

- y el chevron, que gira al abrir.

### 11.2 Abierta

En este orden, dentro del mismo grupo:

1. **Última** · lun 15 · sus pastillas (`DonePills`), como hoy.
2. **La tarjeta**: cabecera «SALDRÁ» (o «SEGÚN EL PROGRAMA» si hay algo
   preparado) · «RPE» · «REC.»; una línea por fila: «102,5 kg × 5» · RPE ·
   recámara. **La recámara es solo el número** («2», «5+», «−3» en rojo): sin
   «reps» ni «o más», que partían la celda en dos líneas. Anchos de columna
   fijos y estrechos (44 cada una). Al pie, tras una línea, **un solo texto**: la
   frase del motor (`chip.why`); si hay aviso de %, delante y en su propia
   línea, «No salen las reps» en rojo. **Sin la cápsula del 1RM** (ya está en la
   tarjeta de arriba y en su fila).
3. El **botón del aviso** de % (§10.4), si lo hay, centrado y con el mismo
   margen por los cuatro lados. También sale con el bloque plegado.
4. **Siempre la última**, una fila de una línea que lleva a Preparar:
   «Para pedir un peso concreto» · **Preparar ›** (en azul de cliente). La
   primera vez: «Para darle un peso el primer día». Si hay algo preparado, en su
   lugar la fila naranja de hoy: «Preparado: 3 × 5 · 107,5 kg ›».

Desaparece la fila «Ajustar solo la próxima sesión · Preparar ›».

### 11.3 Cambios en el código

- `NextPreview.jsx`: props nuevas `open`, `onToggle`, `lines` (cada una con
  `{ kg, target, est, rir, bad }` de `rowOutcome`), `status`, `why`, `fix`,
  `onFix`, `preparedText`, `onPrepare`, `first`. Fuera `oneRm`, `atLeast` como
  cápsula, `want`, `ask`.
- El estado abierto/cerrado vive en `ExerciseEditorInline` (cerrado al entrar).
- Locales: `next.forWeight` («Para pedir un peso concreto»), `next.forFirst`
  («Para darle un peso el primer día»), `next.statusStart` («Peso de partida ·
  RPE {{rpe}}»), `next.statusFirst` («Primera vez»); fuera `next.adjust`,
  `next.prepare`, `next.rmChip` aquí, `next.orMore`, `next.asks`.

**Probar P25-07**

- [ ] Al entrar, Próxima sesión es una línea con el peso y un estado.
- [ ] Al abrirla: última vez, la tarjeta y, la última, la fila de Preparar en
  una sola línea.
- [ ] Con el aviso de %: el botón de bajar el % está antes de la fila de
  Preparar, centrado, y se ve también con el bloque plegado.
- [ ] La columna de recámara no se parte en dos líneas con ningún valor.
- [ ] Con algo preparado: plegada dice «Preparado» y abierta enseña la fila
  naranja en vez de la de Preparar.

---

## 12. P25-08 — Preparar: tarjetas plegadas y el peso como un campo más

Maqueta: `preparar-4.html`. Archivos: `NextSessionScreen.jsx`,
`PrepareExerciseCard.jsx` (se rehace), `utils/prepare.js`. Se borra
`components/editor/NextSessionBlock.jsx` (solo lo usaba Preparar).

### 12.1 La pantalla

- Cabecera y segmentado de sesiones, como hoy.
- **Tarjeta de arriba** (la de `EditorIdentityCard`, sin lápiz ni esquina): ceja
  «Preparar · Laura», nombre «Sesión A · Pierna y empuje» y la línea:

  > Prepara su próxima sesión. El programa no cambia, pero puede actualizar los
  > futuros pesos recomendados.

  (`nextSession.hint`). **En esta pantalla no se dice «punto de partida»**:
  cambiar reps aquí no cambia el programa, y el peso de una preparada con otras
  reps no es de donde sigue la progresión (§7.1).
- Una tarjeta por ejercicio (§12.2), una abierta como mucho; al entrar, la
  primera.
- Pie: «ENVIAR A LAURA» (como hoy) y, debajo, «Sin cambios: le saldrá lo
  calculado» o «Le llegará al abrir la sesión». Arriba a la derecha, «Quitar lo
  preparado» si hay algo (`clearOverride`).

### 12.2 La tarjeta de un ejercicio

**Plegada**: el nombre (y la variante) y, debajo, **una línea por fila** con lo
que saldrá, en `label`:

> 3 × 5 · 112,5 kg · 80 %
> 1 × 5+ · 97,5 kg · 70 %

- Progresión: «3 × 5 · 102,5 kg». %: añade « · 80 %». RPE: añade « · RPE 8».
- Sin peso: «3 × 10 · — kg».
- Lo que se ha cambiado va en naranja y negrita (`labelStrong`).
- A la derecha, **solo si se ha tocado algo**, la etiqueta «Preparado» (la
  naranja de hoy, `tagCustom`) y el chevron. Se van las etiquetas «↑ +2,5» y
  «= Repite».

**Abierta**, de arriba abajo:

1. **La última vez, arriba**: «Última · **lun 15**» + sus pastillas
   (`DonePills`) + una pastilla «1RM ≈ **123** kg». Sin historial: «Aún no lo ha
   hecho: sin peso, lo elige {{name}} el primer día.»
2. **Una fila**: sus campos ahí mismo (§12.3), separados por líneas finas.
   **Varias filas**: la tabla (Series · Reps · Kg · RPE estimado en gris) y cada
   fila abre `RowSheet` con esos mismos campos.
3. «↺ Volver a lo calculado», solo si se ha tocado algo en ese ejercicio.
4. **Sustituir** y **Añadir nota**, dos botones al pie (los de hoy).

Si el programa cambió y el parche se descartó (`patchDropped`), el aviso naranja
de hoy sobre la tarjeta (`nextSession.dropped`).

### 12.3 Los campos de una fila

Los del modo del ejercicio, **más el Peso**:

| Programado por | Campos |
|---|---|
| Progresión | Series · Reps · **Peso** |
| % 1RM | Series · Reps · **% 1RM** · **Peso** |
| RPE | Series · Reps · **RPE** · **Peso** |

Cada campo es un `StepField boxed` con su línea pequeña debajo del título:

- **Cambiado**: el valor en naranja y, debajo, «en el programa: 5» (series,
  reps, %, RPE) o «calculado: 102,5 kg» (peso).
- **Peso sin tocar**: debajo, lo que sale: «RPE 9 · 83 % de su 1RM»
  (Progresión), «RPE 9» (%), «76 % de su 1RM» (RPE). El entrenador ajusta el
  peso mirando el esfuerzo en el mismo sitio.
- **Peso sin dato** (primera vez): «—» y «sin peso todavía». El primer toque en
  «+» arranca en el escalón del ejercicio × 4 (10 kg con escalón 2,5).

### 12.4 % y RPE enlazados con el peso

Son dos formas de pedir lo mismo, así que **nunca se contradicen**:

- Mover el **%** (o el **RPE**, o las **reps** en modo RPE) recalcula el peso.
- Mover el **Peso** lo deja puesto a mano. Entonces el % (o el RPE) pasa a
  enseñarse **derivado**: «≈ 82 %» o «≈ 9», en gris, con la línea «sale del
  peso».
- **Lo último que se toca manda**: tocar el % o el RPE después de haber puesto
  un peso a mano suelta el peso (vuelve a calcularse).
- **Un peso puesto a mano no se mueve solo** aunque después se cambien las
  series o las reps.
- En Progresión, cambiar las reps sin peso puesto recalcula el peso por la
  regla 3 de §7.1 (esa sesión no tiene las reps del programa).

**Un solo aviso, que no bloquea**: si con el 1RM no salen las reps pedidas, el
RPE estimado va en rojo y bajo los campos sale «⚠ Con su 1RM (≈ 123 kg) salen
unas 2 reps». Sin botón: aquí decide el entrenador.

### 12.5 Datos: el parche no cambia de forma

Sigue siendo `{ rows, base }` por ejercicio (P24-13), con las filas enteras:

- % o RPE cambiados → `row.pct` / `row.rpe` con el valor nuevo y **sin** `kg`:
  el peso se calcula el día de la sesión, con el 1RM de ese día.
- Peso puesto a mano → `row.kg`; `pct` y `rpe` se quedan como en el programa.
- `patchRows`, `hasSendable`, `isPrepared` y el envío no cambian.

`prepare.js`:

- `summaryRows` pasa a devolver, por fila, las piezas con su «cambiado»:
  `{ sets, target, kg, goal, changed: { sets, target, kg, goal } }` (`goal` = el
  % o el RPE, `null` en Progresión), para pintar la línea plegada.
- `prepTag` se borra (y sus textos `tagUp`, `tagRepeat`).
- Nueva `linkField(row, field, value, calcKg)`: aplica las reglas de §12.4 y
  devuelve la fila nueva. Pura y con tests.

### 12.6 Tests

`prepare.test.js`: `linkField` — mover % quita `kg`; mover `kg` igual a lo
calculado no deja `kg`; mover reps con `kg` puesto lo conserva; `summaryRows`
marca cada pieza cambiada. `sessionOverride.test.js` sigue en verde sin tocar.

**Probar P25-08**

- [ ] Las tarjetas salen plegadas (menos la primera) con una línea por fila; en
  un ejercicio por % cada línea acaba en su %, y por RPE en su RPE.
- [ ] Abrir una: la última vez está arriba, con el 1RM.
- [ ] Ejercicio de una fila en Progresión: subir el Peso → va en naranja,
  «calculado: X kg» debajo, y la tarjeta dice «Preparado».
- [ ] Ejercicio por %: subir el % mueve el peso; subir el peso deja el % como
  «≈ N %».
- [ ] Ejercicio por RPE: subir el RPE mueve el peso; tocar el peso deja el RPE
  como «≈ N»; volver a tocar el RPE suelta el peso.
- [ ] Poner un peso muy alto: el RPE va en rojo, sale «⚠ Con su 1RM salen unas
  N reps» y se puede enviar igual.
- [ ] Ejercicio sin historial: el peso está en «—»; ponerle uno y enviar → el
  cliente lo ve en su sesión.
- [ ] «↺ Volver a lo calculado» deja el ejercicio como estaba y quita
  «Preparado».
- [ ] Enviar, hacer la sesión en el móvil del cliente y volver al editor: el 1RM
  y Próxima sesión reflejan lo hecho.

---

## 13. P25-09 — Tarjetas del editor de sesión en tres líneas

Maqueta: el segundo móvil de `editor-ejercicio-cliente-13.html` (botones
Propuesta / Ahora). Archivo: `SessionEditorScreen.jsx` (`rowMeta`, `EditorRow`).

Hoy la tarjeta es el nombre y **una** línea («Principal · 3 × 5 · 80 % / 1 × 5+
· 70 % · 180s») que se corta en cuanto hay dos filas. Pasa a tres líneas, con
los mismos papeles de texto (`rowName` = `bodyStrong`; lo demás `label`); solo
crece el alto:

1. **Nombre** · variante (como hoy, una línea).
2. **Las filas**, en `label` color `text`, hasta **dos líneas**: `rowsLine`
   (cada tipo con su marca: «5+», «↳ −10 %», «sin descanso»), separadas por
   « / » en `muted`.
3. **Cómo se programa**, en `label` `mutedLight`, una línea:
   - «**Principal** · » delante si lo es (en acento y `labelStrong`);
   - el modo: en Progresión, la regla corta (`progressionRule(…, { short: true
     })`: «+2,5 kg cuando todas llegan», «Sube reps»…); «% 1RM»; «RPE»;
   - « · Calent. ×2» si hay calentamiento;
   - « · 180 s».

`rowMeta` devuelve `{ rows, how, key }` en vez de una cadena. La marca
«editada» (`rowMetaEdited`, P16-05) pasa a teñir la línea 2. El número de la
izquierda se alinea con la primera línea (`alignSelf: 'flex-start'`).

`ProgramDetailScreen.jsx:51` usa la misma línea de filas: no cambia.

**Probar P25-09**

- [ ] Un ejercicio con dos filas enseña las dos enteras.
- [ ] La tercera línea dice cómo se programa y «Principal» en lima si lo es.
- [ ] Arrastrar y deslizar para borrar funcionan igual con la tarjeta más alta.

---

## 14. Textos

Todos van en `src/locales/es.json` y `en.json`, añadiendo líneas sin reformatear
el JSON. Tono: claro y sin coloquialismos. Los de cada fase están en su sección;
aquí, los que comparten varias:

| Clave | Texto |
|---|---|
| `exerciseEditor.rows.tooMany` | A {{pct}} % salen unas {{max}} reps |
| `exerciseEditor.next.noReps` | No salen las reps |
| `progression.next.start` | Peso de partida a RPE {{rpe}} |
| `exerciseEditor.out.pct` | {{pct}} % de su 1RM ({{rm}}) |
| `exerciseEditor.out.rpe` | Calculado con su 1RM ({{rm}}) para RPE {{rpe}} |
| `exerciseEditor.out.start` | Peso de partida: {{reps}} reps a RPE {{rpe}} con su 1RM ({{rm}}) |
| `nextSession.withRm` | Con su 1RM ({{rm}}) salen unas {{max}} reps |

En el programa propio (sin cliente), «su 1RM» es «tu 1RM»: claves con variante
(`_own`).

## 15. Fuera de esta spec

- **Rango o reps fijas por fila.** Hoy el rango es de todo el ejercicio y el
  motor cuenta con ello.
- **Superseries montadas desde el editor de sesiones.**
- **El 1RM en la ficha del cliente** (P24 §17.6): esta spec deja el 1RM como un
  dato por ejercicio con su hoja; llevar esa misma hoja a la ficha es el paso
  siguiente.
- **Editar el 1RM desde Preparar**: Preparar lo enseña, no lo cambia.
- **Elegir la ventana del estimado** (hoy 4 semanas).
- El alta de ejercicio propio (`CustomExerciseScreen`) usa `ProgressionSheet` y
  `RowsEditor`: hereda la fila «Peso de partida» y los campos con líneas, y nada
  más.

## 16. Fases

| Fase | Qué | Depende de | Tamaño | Quién |
|---|---|---|---|---|
| P25-01 | RPE objetivo solo en modo RPE | — | S | Sonnet |
| P25-02 | Un 1RM por ejercicio en los tres modos | P25-01 | M | Opus (motor) |
| P25-03 | Peso de partida con su RPE | P25-02 | M | Opus (motor) |
| P25-04 | Rendimiento y fallos del editor | — | M | Sonnet |
| P25-05 | La estructura nueva del editor | P25-01 a 04 | L | Sonnet |
| P25-06 | Filas en hoja y el único aviso | P25-05 | M | Sonnet |
| P25-07 | Próxima sesión plegada | P25-06 | S–M | Sonnet |
| P25-08 | Preparar | P25-03, P25-06 | M–L | Sonnet |
| P25-09 | Tarjetas de la sesión | — | S | Sonnet |

P25-01 a 03 son motor y datos y no tocan pantallas (más que lo imprescindible
para compilar): van primero y en ese orden. P25-04 y P25-09 no dependen de
nada. P25-05, 06 y 07 tocan los mismos archivos: una detrás de otra.

Tras cada fase: `npx vitest run` entero desde la raíz, `npx eslint` de los
archivos tocados (sin errores nuevos), commit con el código de la fase, marcar
la fase en la cabecera y `npm run estado`.

## 17. Tras probar en el móvil (23-dic)

**Corregido (P25-05 y P25-06):**

- Hoja del 1RM: «Estimado» y «Fijo» más grandes; cada explicación pegada a lo
  suyo; «La app estima…» bajo «1RM», en la misma fila; fuera la frase del pie;
  la subida va en su sección, «Subida automática», con «Como mucho cada N sem.»
  y, si falla dos sesiones seguidas, «Se queda», «Vuelve atrás» o «Baja 10 %»,
  con una línea que dice qué le pasa al 1RM.
- «Ajustar entre series» dice siempre lo que pasa si está activado.
- El aviso de reps que no salen va a la izquierda en los dos casos.
- La coma decimal ya no se pierde al escribir un peso.

**El editor vuelve a maqueta.** Ocupa demasiado antes de llegar a las series y
las filas agrupadas no dejan verlas seguidas. Maqueta aprobada:
[editor-ejercicio-cliente-18.html](../mockups/editor-ejercicio-cliente-18.html).
Se implementa en [P26](P26-editor-una-linea-por-serie.md); elegir RPE o RIR, en
[T13](T13-rpe-o-rir.md).
