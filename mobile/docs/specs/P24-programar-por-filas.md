# Spec — Programar por filas: datos, motor, editor y Preparar          (archivo: P24-programar-por-filas.md)

> Tema: programas
> En corto: Rehace cómo se guarda y se calcula lo que pide cada ejercicio. Pasa a guardarse por filas de series (2×10 + 2×5 + 2×3), y se programa por progresión, por % del 1RM o por RPE. El 1RM se calcula de una sola manera, el entreno guarda lo que se pidió ese día, y lo que prepara el entrenador tiene la misma forma que el programa. Incluye el editor de ejercicio y Preparar nuevos.
> Inicio: 2026-12-17
> Fin: 2026-12-21
> Fase P24-01 · hecho · Tres fallos de hoy · §5
> Fase P24-02 · hecho · Un solo 1RM · §6
> Fase P24-03 · hecho · La forma nueva: filas, modo y resolveRx · §7
> Fase P24-04 · hecho · El entreno guarda lo pedido; el motor juzga contra eso · §8
> Fase P24-05 · hecho · El motor por filas, por % y por RPE · §9
> Fase P24-06 · hecho · Lo preparado como parche, en cola · §10
> Fase P24-07 · hecho · El editor de ejercicio · §11
> Fase P24-08 · hecho · Preparar · §12
> Fase P24-09 · hecho · El Workout y el formato de lo hecho · §13
> Fase P24-10 · hecho · El motor solo mira las sesiones con el objetivo de hoy · §17.1
> Fase P24-11 · hecho · El entreno guarda el peso de cada fila y el 1RM usado · §17.2
> Fase P24-12 · hecho · % 1RM: la referencia no decae; 1RM fijo · §17.3
> Fase P24-13 · hecho · Lo preparado guarda filas enteras · §17.4
> Fase P24-14 · hecho · El motor lee la forma nueva · §17.5
> Fase P24-15 · hecho · «Próxima sesión» del editor es una vista previa · §18
> Fase P24-16 · hecho · 1RM fijo: cuánto sube, cada cuánto y qué pasa si no cumple · §19
> Fase P24-17 · hecho · Tipos de fila: sobre la anterior, las que salgan, drop set, descanso-pausa · §20
> Fase P24-18 · hecho · Quitar el dropset antiguo · §20.8
>
> Estado: **en implementación** (17-dic-2026), rama `claude/p24-programar-por-filas-485590` sobre `entrenador`. Hecho: P24-01 a P24-08 y P24-10 a P24-18. P24-09 hecha el 21-dic sobre la maqueta `workout-filas-20.html` (§13), por probar. Sale del análisis de
> [`docs/programacion.md`](../programacion.md) (16-dic) y de dos rondas de
> maqueta con el usuario (16 y 17-dic). Maquetas de referencia, que se abren en
> el navegador y funcionan:
> [`editor-ejercicio-cliente-5.html`](../mockups/editor-ejercicio-cliente-5.html)
> (editor) y [`planificador-pesos-8.html`](../mockups/planificador-pesos-8.html)
> (Preparar). El mapa de todos los casos está en
> [`refactor-flujo-1.html`](../mockups/refactor-flujo-1.html). **La maqueta se
> sigue al pie de la letra** (orden, textos, botones, tamaños). Lo que no cuadraba
> con la app está decidido en §3 (17-dic).
> Sustituye a C13 §3 (C13-01) y al contenido por ejercicio de C13 §5.2–5.3:
> C13 se implementa **después** de P24-06 y P24-08.

---

## 1. Por qué

La app no tiene clientes todavía. Hoy se puede cambiar la forma de los datos con
una migración de una vez. Con entrenadores y meses de historial, cada cambio
costaría compatibilidad entre versiones y migraciones sobre datos reales.

Lo que falla hoy (detalle en `programacion.md` §1–2):

1. **Lo que pide un ejercicio se dice de cuatro maneras**: editor, etapa,
   preparado y sesión libre. Cada idea nueva hay que hacerla cuatro veces. La
   cadena `exConfig.x ?? def.x ?? DEFAULT` está copiada en ~20 archivos.
2. **Las series son iguales por construcción.** No caben 2×10 + 2×5 + 2×3.
3. **El entreno no guarda lo que se pidió**, así que el motor juzga la última
   vez contra lo que pide el programa **hoy**. Pasar de 8–12 a 5 reps da un
   «cumplido» falso, y de 5 a 8–12 un «fallo grande» falso (−10 %).
4. **El 1RM se calcula en cinco sitios** con reglas distintas (uno depende de
   `Date.now()`). El entrenador y el cliente pueden ver cifras distintas.
5. **Lo preparado tiene su propia forma** (`{weight, reps, time, rpe, note}`) y
   no puede expresar filas, ni % ni RPE.

## 2. Decisiones cerradas

Con el usuario, 16 y 17-dic-2026:

1. **Programar por: Progresión · % 1RM · RPE**, uno por ejercicio, arriba del
   editor. Lo que se elige cambia en el momento las columnas de las filas. Es lo
   primero que decide un entrenador: de qué depende el peso.
   - **Progresión**: filas de series · reps (+ RPE si se activa). El peso sube
     cuando se cumple la regla. Es la doble progresión de hoy.
   - **% 1RM**: series · reps · %. El peso es el % del 1RM de ese día.
   - **RPE**: series · reps · RPE. El peso recomendado se ajusta al RPE
     objetivo. Es el «Por esfuerzo» de hoy, que sale de la hoja de Progresión.
2. **Filas libres** en los tres modos. En Progresión, todas las filas suben a la
   vez cuando se cumple la regla, cada una desde su propio peso.
3. **Cambiar reps no cambia el peso**, ni en el editor ni en Preparar. **El
   motor nunca baja solo**, tampoco si las reps nuevas no salen: lo enseña («RPE
   +10», «−2 reps») y ofrece un botón para bajar. **Tampoco sube** (18-dic,
   §17.1): cumplir con unas reps no da +2,5 para otras.
4. **Sin RPE objetivo no se recomienda subir ni bajar**, salvo que no salgan.
   Con RPE objetivo, si lo que sale se aleja más de 1 punto.
5. **RPE por ejercicio, opcional**: Opciones «RPE: No · Apunta · Objetivo». Un
   crunch no lo lleva. **En % 1RM siempre se apunta** (Apunta · Objetivo); con
   Objetivo hay % y RPE a la vez. En modo RPE va en las filas.
6. **% 1RM: 1RM de referencia** Estimado (sube con lo que apunta) o Fijo (lo
   pone el entrenador; opcionalmente +2,5 / +5 kg cada vez que cumple todas las
   series, como un training max).
7. **Ajustar entre series**: interruptor, siempre que haya RPE objetivo. Si una
   serie sale por encima o por debajo del RPE, la siguiente cambia de peso.
8. **Escalón de peso**: fila propia en Programación (hoy está dentro de la hoja
   de Progresión). Lo usan el − / +, el % y el RPE, el −10 % y la subida.
9. **El editor enseña la próxima sesión del cliente** (programa de un cliente
   con historial): Última vez, lo recomendado y de dónde sale, Próximo peso y
   las cajas 1RM · Saldrá. **Cambiar Próximo peso = prepararlo** (el mismo dato
   que Preparar). No hay un «peso base» guardado aparte.
10. **Formato de lo hecho, en toda la app**: una pastilla por grupo de series
    seguidas iguales en reps y peso, con el RPE de cada serie:
    `3× 5 · 100 kg @7,5/8/8,5`. Si una serie cambia de reps o de peso, va en
    otra pastilla. Con filas, lo mismo dentro de cada fila.
11. **El motor sigue sin estado guardado.** Todo se recalcula desde los
    entrenos. Lo único nuevo que se guarda es lo pedido en cada entreno.
12. **Migración de una vez, sin compatibilidad hacia atrás** (no hay clientes).
    Desde el lanzamiento, cada cambio de forma pide compatibilidad, como en
    `nucleo.md`.
13. **Preparar varias sesiones, aparcado.** La forma (cola por sesión, §10) lo
    admite.
14. **Comprobado en el código (17-dic)**: un ejercicio no puede ir dos veces en
    una sesión (`addExercise`, `useStore.js` ~1981, y `replaceExercise` ~1681),
    y los ids de las sesiones son los mismos en los dos móviles (`_send` →
    `_buildProgramJson` ~3496 los copia tal cual; `importData` los mezcla sin
    cambiar). Por eso todo se puede seguir indexando por
    `templateId` + `exerciseId`.

## 3. Lo que no cuadra con la app — decidido el 17-dic

La maqueta se sigue al pie de la letra, salvo en estos puntos, donde chocaba con
componentes o reglas que ya existen. Decididos con el usuario el 17-dic-2026.

| # | Maqueta | App hoy | Decisión |
|---|---|---|---|
| D1 | − / + en **caja `surface2`** de 34 visibles con 44 de área; número suelto, 18, Black | `StepField` (`components/ui/StepField.jsx`): − / + **sin caja**, glifo lima, aro al pulsar; el número va en una **celda `bg`** de 76 de ancho y radio 8; texto `itemTitle` (16) | **Gana la maqueta.** Variante nueva de `StepField` (`boxed`): − / + en caja `surface2` de 34 (radio `sm`) con 44 de área táctil, sin celda detrás del número. **El número sigue siendo pulsable** y abre el teclado, como hoy (`TextInput`). La usan el editor y Preparar; el resto de la app sigue con la de hoy hasta que se decida extenderla |
| D2 | Cifras de 18 Black; rótulos de las cajas a 11 en versales con tracking 1; pastillas a 12 semibold | La escala de `textStyles` (U06) no tiene 18 Black, 11 en versales ni 12 semibold, y `theme.test.js` falla si se añade un tamaño | **Los roles cercanos**: cifras → `heading` (18, ExtraBold); rótulos de caja → `caps` (12, tracking 1,6); pastillas → `label` (12, Medium) con el `N×` en `labelStrong`. Si en el móvil algo se ve lejos de la maqueta, se revisa con el usuario, sin inventar tamaños |
| D3 | Dos segmentados distintos: «Programar por» con la opción en lima y «Rango · Reps fijas · Tiempo» con la opción en `surface2`; los dos con radio 10 (fuera) y 8 (opción) | `SegmentedControl` solo tiene una variante: opción en lima, y **redondeo completo** (`radius.full`) en el fondo y en el resalte | **El `SegmentedControl` de la app** para los dos. Y se le **quita el redondeo completo, en toda la app**: fondo `radius.md` (10) y resalte `radius.sm` (6 = 10 − el padding de 4, concéntrico). Es parte de P24-07 |
| D4 | Selectores pequeños en pastilla («No · Apunta · Objetivo», «Todas · Mayoría», «1 · 2 · 3») | Hay `SegmentedControl` (ancho completo) y `NumberChips` (números) | (Sin respuesta; se queda la propuesta salvo que el usuario diga otra cosa.) RPE y los de la hoja → `SegmentedControl` en su propia fila bajo el título (como «Si fallas» hoy en `ProgressionSheet`); sesiones seguidas → `NumberChips` |
| D5 | Filas de 52 de alto en grupos con 2 de separación | `OPT_ROW_H` 46 y `GROUPED_ROW_H` 58 (`EditorRows.jsx`) | **Los altos de la app** (diferencia de ±6): las filas con − / + son `StepField boxed` (su alto); las de navegación, `NavRow grouped` (58); los interruptores, `ToggleRow` |
| D6 | **Preparar v8** pone «recom. 102,5 kg» bajo el nombre del campo cambiado; el **editor v5** usa una fila propia «Progresión · 102,5 kg +2,5» sobre Próximo peso, que pasa a naranja con delta y «↺ Usar» | — | **Como el editor**: Preparar usa la misma fila de lo recomendado y el mismo bloque Próximo peso + cajas |
| D7 | Preparar v8 escribe la última vez como «Última vez · lun 8 · @8 · 4×6 · 50 kg» | Decisión 10 (pastillas) | **Pastillas también en Preparar** |

## 4. El modelo

### 4.1 Lo que pide un ejercicio (`exConfig`, en la plantilla)

Sigue en `sessionTemplates[tid].exercises[]`. Campos que **cambian** (lo demás
—`exerciseId`, `variant`, `isKey`, `linkGroup`, `restSec`, `tempo`,
`trainerNote`, calentamiento, superserie, dropset— se queda como está):

```js
{
  measure: 'reps' | 'time',                 // hoy se deduce de 6 maneras: aquí se guarda
  mode: 'prog' | 'pct' | 'rpe',             // Programar por
  rows: [                                   // al menos 1
    { sets: 3, target: 5 },                 // reps fijas (o segundos con measure 'time')
    { sets: 2, target: [8, 12] },           // rango
    { sets: 2, target: 5, pct: 80 },        // mode 'pct': % del 1RM
    { sets: 1, target: 3, rpe: 8.5 },       // RPE objetivo (mode 'rpe', o rpe === 'target')
  ],
  rpe: 'off' | 'log' | 'target',            // 'pct' nunca 'off'; 'rpe' siempre 'target'
  progression: {                            // solo mode 'prog'
    up: 'weight' | 'reps' | 'time' | 'none',
    evaluation: { mode, need, maxRpe, times },   // los de hoy (P18, P22)
    increment, down,                              // los de hoy
  },
  oneRm: { kind: 'est' }                    // solo mode 'pct'
       | { kind: 'fixed', kg, setAt, upOnSuccess: 0 | 2.5 | 5 },
  betweenSets: false,                       // «Ajustar entre series»; solo con RPE objetivo
  weightStep: null,                         // null = el de la librería
}
```

- **Se van**: `sets`, `minReps`, `maxReps`, `minTime`, `maxTime`, `inputType`,
  `trackRpe` y `progression.type` / `targetRpe` / `hold` (pasan a `rows`,
  `measure`, `rpe` y `mode`).
- **Rango o fijo** es de todo el ejercicio (el segmentado «Rango · Reps fijas ·
  Tiempo»): con Rango todas las filas llevan `[min, max]`.
- **Modo RPE exige Reps fijas** (como hoy Por esfuerzo, P23-02). **% y RPE
  exigen measure 'reps'**: con Tiempo, el segmentado los enseña desactivados.

### 4.2 `resolveRx` — una sola función para leerlo

`src/utils/rx.js` (nuevo):

```js
resolveRx(exConfig, def, { stageDelta, patch }) → rx   // completo, sin huecos
```

- Rellena lo que falta con la librería (`def`) y los valores por defecto de hoy
  (`DEFAULT_TARGET`, `progression.js:74`).
- Aplica el delta de la etapa (`stageRx.js`) y lo preparado (§10), en ese orden.
- **Todas** las pantallas y el motor leen por aquí. Las ~20 cadenas `?? def ??`
  desaparecen (lista en §7).

### 4.3 El estado del atleta (`exerciseState`)

`src/utils/oneRm.js`:

```js
exerciseState(logs, exerciseId, { variant, at }) → { e1rm, last, best }
```

§6.

### 4.4 Lo que guarda un entreno

En la entrada del entreno (`workoutLog[]`), además de lo de hoy:

- `stageId`: el id de la etapa en la que se hizo. Hoy se deduce por la sesión,
  pero si las etapas se reordenan o comparten sesiones, un entreno antiguo dejaría
  de saber a qué etapa pertenece. Lo necesitan los objetivos de cambio de etapa
  (§14) y lo que cuente «en esta etapa». Si la etapa no tiene `id`, se le da uno
  en la migración de P24-03.

Por ejercicio, en `workoutLog[].exercises[]`:

```js
{
  exerciseId, variant,
  rx,                                   // resuelta ese día, con el peso pedido por fila (rows[i].kg)
  source: 'program' | 'prepared' | 'free',
  replaces?,                            // exerciseId original si fue un sustituto
  sets: [{ weight, reps, time, rpe, done, row }],   // row = índice en rx.rows
  note?,
}
```

`rx` sustituye a `totalSets`, `minReps`, `maxReps`, `goal`, `deload` (que pasa
a `rx.deload`) y a los `prepared` / `noProgression` que proponía C13.

### 4.5 Lo preparado

§10.

## 5. P24-01 — Tres fallos de hoy

Antes que nada, porque no dependen de la forma nueva. Arreglo mínimo cada uno,
con su test.

1. **Lo preparado ya hecho vuelve.** `_send` (`useStore.js` ~4677-4682)
   re-sella `createdAt` en **todos** los `nextOverrides` del cliente, y el lado
   del entrenador nunca borra los gastados. Caso: preparas A y B, el cliente
   hace A, editas B y envías → al cliente le vuelve la A vieja como pendiente
   (su filtro `overrideStatus`, ~5374, compara con la fecha nueva).
   - Arreglo: re-sellar solo lo que ha cambiado desde el último envío
     (`updatedAt > sentAt`), y al bajar los entrenos del cliente
     (`downloadClientHistory`, ~4761) borrar del lado del entrenador lo que
     `overrideStatus` da por `consumed` (es C13 §3.2, que se adelanta aquí).
2. **Preparar en libras guarda libras como kilos.** `NextSessionScreen.jsx:45`
   tiene `kg` fijo y no usa `useWeightUnit`. Arreglo: mostrar en la unidad del
   usuario y guardar siempre en kg, como el Workout.
3. **El editor de sesión ignora la librería.** `SessionEditorScreen.jsx:75-77`
   lee `exConfig` sin `def`, así que enseña otros valores por defecto que el
   Workout (el `sets` por defecto es 0, 3 o `doneSets.length` según el sitio).
   Arreglo: los mismos valores que el Workout. P24-03 lo reemplaza por
   `resolveRx`; aquí solo se iguala.

**Probar P24-01**

- [ ] Preparas A y B a un cliente con app y envías. El cliente hace A. Cambias algo de B y envías otra vez: en el móvil del cliente A no vuelve a salir preparada.
- [ ] Con la app en libras, preparas 225 lb: el cliente ve 225 lb (o 102,1 kg si usa kilos), no 225 kg.
- [ ] Un ejercicio sin series puestas enseña las mismas series en el editor de la sesión y en el Workout.

## 6. P24-02 — Un solo 1RM

`exerciseState(logs, exerciseId, { variant, at })` en `oneRm.js`:

- **e1rm**: el mejor `epley1RM(weight, reps, rpe)` de las series hechas en las
  **4 semanas anteriores a `at`** (sin `Date.now()`). `at` por defecto = la fecha
  del último entreno del ejercicio. Sin RPE apuntado, la serie cuenta como si
  fuera al fallo (`epley1RM` sin rpe): es la cota baja. Más de 12 reps (o de 12
  equivalentes) no cuenta, como hoy.
- **Alcance**: el ejercicio entero con su variante (la identidad de
  `exerciseIdentity.js`), no la cadena de plantillas de la sesión.
- **last**: el último entreno del ejercicio, sea de la sesión que sea (`{ date,
  rx, sets }`).
- **best**: la mejor serie (para el PR).

La usan, en lugar de lo suyo: `ExerciseDetail.jsx` (`recentE1RM`),
`improvement.js`, `sessionRecap.js` (Epley sin RPE), `trainingLoad.js` (su
índice de 1RM; el peso efectivo de las asistidas se pasa igual que hoy) y las
pantallas nuevas.

- `progression.js` `sessionE1rm` (cota baja para Por esfuerzo) se queda hasta
  P24-05, que pasa el modo RPE a `exerciseState`.
- Funciones puras nuevas, en el mismo archivo y con tests, para las cajas del
  editor y de Preparar:
  - `repsInReserve(e1rm, kg, reps)` = `floor(30 · (e1rm / kg − 1) + 0,25) − reps`;
  - `estRpe` = `min(10, 10 − rir)`;
  - `kgForRpe(e1rm, reps, rpe, step)` = `weightForReps` redondeado **hacia
    abajo** al escalón (redondear al más cercano se come la recámara).

**Tests**: mismo 1RM en las cinco pantallas para el mismo historial; `at`
distinto da 1RM distinto sin mirar el reloj; RPE 8 sube el 1RM frente a sin RPE.

**Probar P24-02**

- [ ] El 1RM de un ejercicio sale igual en Progreso, en el detalle del ejercicio, en Carga y en el resumen del entreno.
- [ ] El entrenador y el cliente ven el mismo 1RM del mismo ejercicio.

## 7. P24-03 — La forma nueva: filas, modo y `resolveRx`

**Sin cambiar ningún comportamiento.** Es la fase grande de fontanería: al
acabar, la app hace exactamente lo mismo que antes, sobre la forma nueva.

1. `src/utils/rx.js`: `resolveRx` (§4.2) y `migrateExConfig(old, def)`:
   - `sets` + `minReps`/`maxReps` → `rows: [{ sets, target }]` (fijo si min =
     max);
   - `inputType` / tiempo → `measure`;
   - `progression.type === 'effort'` → `mode: 'rpe'`, `rpe: 'target'`, con
     `targetRpe` en la fila; si no, `mode: 'prog'`;
   - `trackRpe` → `rpe: 'log'` (si no, `'off'`).
2. **Migración de una vez** en la carga del store (el `migrate` de la
   persistencia, subiendo la versión): `sessionTemplates`, programas de
   clientes, plantillas de la librería de programas y sesiones libres.
3. **Lo que llega de fuera** (un programa del entrenador, un fichero de copia,
   una plantilla del onboarding) pasa por `migrateExConfig` en `importData`: no
   hay clientes, pero un móvil sin actualizar puede subir la forma vieja.
4. **Lectores**: cada `exConfig.x ?? def.x ?? DEFAULT` pasa a leer de
   `resolveRx`. Lista de hoy (comprobar con
   `grep -rn "?? def" src store`): `ExerciseEditorInline`, `useBuilderProgram`,
   `proposalData`, `SessionCard`, `LoadTab`, `ProgressTab`, `AdHocTargetSheet`,
   `ConditioningBlockCard`, `ExerciseCard`, `ClientsScreen`,
   `NextSessionScreen`, `builder.jsx`, `ProgramDetailScreen`,
   `SessionRecapScreen`, `WorkoutScreen`, `adaptationDiff`, `freeSessions`,
   `prescription`, `progression`, `trainingLoad`, `SessionEditorScreen`.
5. **Escritores**: el editor, `stageRx.applyRx` (las reglas de etapa —±series,
   ±reps, descarga— operan sobre `rows`: ±series a cada fila, ±reps a cada
   `target`), el onboarding (`archetypeAdapter`), el constructor y las sesiones
   libres escriben la forma nueva.
6. El motor recibe la `rx`. Con una fila y `mode: 'prog'` se comporta igual que
   hoy.

**Tests**: todos los de hoy en verde, sin tocar sus expectativas
(`progression*.test.js`, P18, P22, `stageRx`, `prescription`, `freeSessions`,
onboarding). Tests nuevos de `migrateExConfig` (cada forma vieja → la nueva) y
de `resolveRx` (librería, etapa, defaults).

Sin casillas de prueba en el móvil más allá de «todo sigue igual»:

**Probar P24-03**

- [ ] Abrir un programa existente: el editor, Programa y el Workout enseñan las mismas series, reps, descanso y progresión que antes de actualizar.
- [ ] Un ejercicio Por esfuerzo sigue proponiendo el mismo peso que antes.

## 8. P24-04 — El entreno guarda lo pedido; el motor juzga contra eso

1. `saveSession` (`useStore.js` ~2942) guarda por ejercicio la forma de §4.4: la
   `rx` resuelta de ese día **con el peso pedido por fila** (`rows[i].kg`, lo que
   proponía el Workout o lo preparado), `source`, y `row` en cada serie; y en la
   entrada, `stageId` (§4.4).
2. **Migración de los entrenos**: cada entrada vieja → `rx` con una fila
   (`{ sets: totalSets, target: [minReps, maxReps] }`, `deload`), `row: 0` en
   cada serie, `source: 'program'`; `stageId` = la etapa que hoy contiene su
   `sessionTemplateId` (null si ya no está en el programa). También al mezclar historiales que llegan
   (`mergeClientLog`, `clientLogs.js`).
3. **El motor juzga contra la `rx` del entreno**, no contra la de hoy:
   cumplir, fallar, fallo grande y «veces seguidas» se miden con los objetivos
   de **ese** entreno. **No se traduce por el 1RM** (decisión 3).
   - **Corregido el 18-dic (§17.1)**: un entreno con otro objetivo que el de
     hoy no cuenta para la regla. Ej.: 80 × 10 cumplido con objetivo 10; hoy el
     programa pide 5 → propone **80** (mantiene), no 82,5; y en el caso
     contrario (5 → 8–12) tampoco baja el −10 %.
4. **Lo que lee la `rx` del log** en vez del `exConfig` de hoy: la píldora del
   historial (`getPillVariant` lee hoy `exConfig.minReps`), el resumen del
   entreno, el texto de WhatsApp y el lector de lo pegado (C05).

**Tests**: el ejemplo de 5 → 8–12 ya no baja; el de 10 → 5 sube por cumplir; P18
y P22 en verde.

**Probar P24-04**

- [ ] Ejercicio en 3×5 con 100 kg cumplido. Cambias a 3×8–12 en el editor: el Workout propone 100 (mantiene), ni 102,5 ni 90.
- [ ] Un entreno de hace un mes sigue saliendo en Historial con su píldora de entonces, aunque hayas cambiado las reps del programa.

## 9. P24-05 — El motor por filas, por % y por RPE

### 9.1 Progresión (`mode: 'prog'`)

- **Cada serie se juzga contra el objetivo de su fila** (`sets[].row` del log,
  `rx.rows[row].target`). «Todas» / «La mayoría» / freno de RPE / veces
  seguidas se aplican al conjunto de series del ejercicio.
- **Si se cumple, suben todas las filas a la vez** un `increment`, cada una
  desde su propio peso (el mayor peso hecho en esa fila). Si no, se aplican las
  reglas de bajar de P18 a todas igual.
- **Fila sin historial** (nueva, o más filas que la última vez): el peso de la
  fila anterior más cercana que lo tenga. Sin ninguna, sin peso (lo apunta el
  cliente).
- `up: 'reps'`: +1 rep en cada serie (regla de P18), por fila.

### 9.2 % 1RM (`mode: 'pct'`)

- Peso de cada fila = `pct × 1RM de referencia`, redondeado **al más cercano**
  del escalón.
- 1RM de referencia:
  - `est`: `exerciseState(…, { at: hoy }).e1rm`;
  - `fixed`: `kg + upOnSuccess × (entrenos del ejercicio en modo % desde
    setAt con todas las series cumplidas)`. Sin estado: se cuenta en los logs.
- Sin 1RM (cliente nuevo, `est`): sin peso; lo apunta el cliente.

### 9.3 RPE (`mode: 'rpe'`)

- Peso de cada fila = `kgForRpe(e1rm, target, rpe, escalón)` con el
  `exerciseState`. Sustituye a `sessionE1rm` de Por esfuerzo.
- Desaparecen `effWhen` (beat / reach) y el redondeo exacto: el peso se
  recalcula para llegar al objetivo, siempre al escalón.

### 9.4 Ajustar entre series (`betweenSets`)

- Solo con RPE objetivo (cualquier modo). Al apuntar una serie con RPE, las
  series **siguientes de la misma fila** que no estén hechas pasan a
  `kgForRpe(epley1RM(esa serie), target, rpe objetivo, escalón)`.
- Es una sugerencia: el peso aparece puesto y el cliente lo cambia si quiere.
  Cómo se ve, en P24-09.

### 9.5 «¿Cumplió?», una función pura

`sessionMet(logEx) → { met, partial, failedBig, reason }` en `progression.js`,
exportada: juzga un ejercicio de un entreno contra **su** `rx` (todas / la
mayoría, freno de RPE, fallo grande de P18). Es la que usa el motor por dentro
(9.1, «veces seguidas» de P22) y la que usarán los objetivos de cambio de etapa
(§14) y cualquier otra pantalla que diga «cumplió». Nadie copia el juicio.

### 9.6 Escalón

`weightStep ?? def.step`. Lo usan los cálculos de 9.1–9.4, el −10 % y el − / +
de Preparar y de Próximo peso.

**Tests**: `sessionMet` con todas / mayoría / freno de RPE / fallo grande, y
contra la `rx` del log y no la de hoy; filas que suben juntas; fila nueva hereda; % con 1RM estimado y fijo
(con y sin subida); RPE con y sin entre series; escalón 1,25.

**Probar P24-05**

- [ ] Sentadilla 2×8 · 2×5 · 1×3 cumplida: la siguiente sube 2,5 kg cada fila desde su peso.
- [ ] Una fila de 3 que falla en 2 de 5 reps: no sube ninguna fila.
- [ ] En % 1RM con 1RM fijo de 125 y «+2,5 kg al cumplir»: tras cumplir todas, el 80 % pasa de 100 a 102,5 kg.
- [ ] En RPE 8 con «Ajustar entre series»: apuntas la primera serie a RPE 9 y la segunda aparece con menos peso.

## 10. P24-06 — Lo preparado como parche, en cola

Sustituye a C13 §3.1–3.4.

```js
client.nextOverrides[templateId] = {
  templateId,
  queue: [                         // la primera es la próxima; hoy la UI solo usa una (decisión 13)
    {
      id, createdAt, updatedAt, sentAt?,
      exercises: {
        [exerciseId]: {
          rows?: [{ sets?, target?, kg?, pct?, rpe? }],   // por fila; solo lo cambiado
          replaceWith?,                                    // exerciseId del sustituto
          note?,
        },
      },
    },
  ],
}
```

- **Misma forma que la `rx`**: `resolveRx` la aplica como el último parche
  (§4.2). Preparar y el editor escriben lo mismo.
- **`isPrepared`**: hay algo que no sea solo la nota.
- **Consumo**: el primer entreno de esa sesión con fecha igual o posterior a
  `sentAt` (o `createdAt`) gasta la cabeza de la cola, en los dos móviles (C13
  §3.2, ya adelantado en P24-01). En el log: `source: 'prepared'`.
- **Se juzga contra lo pedido** (P24-04). Por eso desaparece la regla del
  rango de C13 («fuera de rango no cuenta»): un 3×5 preparado se cumple o no
  contra 3×5.
- **Sustituido**: el sustituto se guarda con su `exerciseId` y `replaces`; el
  original sigue desde su última vez.
- **Migración**: los `nextOverrides` / `pendingOverrides` de hoy → una cola de
  uno, con `weight` → `rows[0].kg` (y lo mismo con reps, rpe).
- **Cambiar el programa con algo preparado**: el parche gana en lo que fija. Si
  el número de filas del programa cambia y el parche trae filas, el parche de
  ese ejercicio se descarta y Preparar lo avisa (P24-08).

**Probar P24-06**

- [ ] Preparas 85 kg en Sentadilla, el cliente entrena: hace 85 y la siguiente sesión vuelve a la progresión desde 85.
- [ ] Preparas 3×5 en un 3×8–12 y el cliente lo cumple: la siguiente no baja ni sube; sigue desde la última vez que hizo 3×8–12.
- [ ] Preparas algo, cambias las filas del programa de ese ejercicio: Preparar avisa de que lo preparado de ese ejercicio se ha quitado.

## 11. P24-07 — El editor de ejercicio

Con las decisiones de §3 (D1–D7). Maqueta:
[`editor-ejercicio-cliente-5.html`](../mockups/editor-ejercicio-cliente-5.html).
Componente: `ExerciseEditorInline.jsx` (y `ProgressionSheet.jsx`,
`progressionForm.js`). Textos en `es.json` y `en.json`.

### 11.1 Orden, de arriba abajo

1. **Tarjeta de identidad** (`EditorIdentityCard`, sin cambios): la línea de
   volumen sale de las filas (`3 × 5 · 120 s`; con filas `2 × 8 / 2 × 5 / 1 × 3`;
   en % `· 80 %`; con RPE `@8`). La línea de la regla, según el modo:
   - Progresión: «Sube **2,5 kg** cuando todas las series lleguen a sus reps»;
   - %: «El peso es **un % del 1RM** de cada día»;
   - RPE: «El peso se ajusta para llegar al **RPE objetivo**» (+ «, también
     entre series»).
2. **PROGRAMAR POR**: segmentado «Progresión · % 1RM · RPE» y debajo una línea
   gris:
   - «Sube el peso cuando cumple las reps.»
   - «El peso sale del 1RM de cada día.»
   - «El peso recomendado se ajusta al RPE objetivo.»
   Al pasar a %: cada fila recibe el % de su peso actual / 1RM (redondeado a
   2,5 %), y RPE pasa a «Apunta» si estaba en «No». Al pasar a RPE: cada fila
   recibe RPE 8.
3. **SERIES**: segmentado «Rango · Reps fijas · Tiempo» (el de P23).
   - **Una fila**: filas − / + Series · Reps (o Reps mín / Reps máx) · % 1RM (en
     %) · RPE (con RPE objetivo o en modo RPE). Reps cambiadas en naranja con
     «antes 5» debajo del número.
   - **Varias filas**: una tabla con cabecera (`Series · Reps · % 1RM · RPE`,
     solo las columnas del modo) y el número de fila a la izquierda (índice en
     Barlow, lima en la abierta). Columnas repartidas a partes iguales y
     centradas; chevrón a la derecha que gira al abrir. La fila abierta enseña
     debajo sus − / +.
   - «**+ Añadir fila**» al pie, centrado (copia la última fila). En la fila
     abierta, «Quitar esta fila» (no en la maqueta del editor; sí en Preparar:
     mismo texto).
4. **Descanso** en un grupo aparte (vale para todas las filas).
5. **PRÓXIMA SESIÓN DE {NOMBRE}** (nombre en azul de cliente). Solo en el
   programa de un cliente; en una plantilla no sale.
   - Sin historial en el ejercicio: «Aún no ha hecho este ejercicio: el primer
     día apunta el peso ella/él.» y Próximo peso «—».
   - Con historial, de arriba abajo:
     1. «**Última · lun 15**» + pastillas (§13.2). Con filas, las de la fila
        abierta normales y las demás atenuadas.
     2. **Fila de lo recomendado**: a la izquierda de dónde sale («Progresión»,
        «80 % de 128», «Para RPE 8»), a la derecha el peso («102,5 kg») y, en
        Progresión, el delta en lima («+2,5» o «= repite»).
        Si Próximo peso es distinto: la misma fila en **naranja**, con el peso
        recomendado en gris, el delta («+5 kg») y un botón «**↺ Usar**».
     3. **Próximo peso** (− / + al escalón; con filas «· fila 2»). Naranja si
        difiere de lo recomendado. **Nada debajo del número.**
     4. **Cajas**: a la izquierda, estrecha (92), «1RM 123» y el % RM del
        próximo peso con su barra; a la derecha, «SALDRÁ» con «RPE ≈ 9» y «1 en
        recámara» en la misma línea, la escala RPE 5–10 con el punto (lo que
        sale) y la raya (lo pedido, si hay RPE objetivo); a la derecha del
        título, «Pides 8» (rojo si no cuadra).
        - No salen: «RPE +10» y «−2 reps» en rojo, punto al final.
        - Más de 12 reps: «Sin cálculo con más de 12 reps».
     5. **Botón ancho** (fondo lima al 14 %, texto lima), solo si no cuadra:
        «↓ Bajar a 97,5 kg para que salgan» o «↑ Subir a 105 kg para RPE 9,5».
   - Próximo peso escribe en lo preparado de la próxima sesión (P24-06), la
     misma entrada que Preparar. «↺ Usar» lo quita.
6. **PROGRAMACIÓN** (grupo de filas):
   - Progresión: «Regla de progresión» (`NavRow`, abre la hoja §11.2), con
     subtítulo «**+2,5 kg** · todas llegan · 2 sesiones».
   - %: «1RM de referencia», subtítulo «**Estimado** · sube con lo que apunta» o
     «**Fijo** · 125 kg · +2,5 kg al cumplir».
   - RPE: sin hoja.
   - «**Ajustar entre series**» (interruptor), solo con RPE objetivo. Subtítulo:
     apagado «El peso se recalcula solo de una sesión a la siguiente»; encendido
     «Si una serie sale por encima o por debajo del RPE, la siguiente cambia de
     peso».
   - «**Escalón de peso**» (− / +: 0,5 · 1 · 1,25 · 2 · 2,5 · 5 kg).
     Subtítulo «El de la librería»; cambiado, en naranja «Librería: 2,5 kg» y la
     cifra en naranja.
   - Calentamiento y Variante, como hoy.
7. **OPCIONES**: Ejercicio clave; **RPE** («No · Apunta · Objetivo»; en %
   «Apunta · Objetivo» y subtítulo «Siempre en % 1RM: mueve el 1RM»; en modo
   RPE, sin selector: «Va en las series: programas por RPE»); dropset,
   superserie, tempo y nota, como hoy. Sustituye al interruptor «Apuntar RPE».
8. Vinculación, Sustituir y Eliminar, como hoy.

### 11.2 Las hojas

- **Regla de progresión** (`ProgressionSheet`): la de hoy **sin la casilla
  Esfuerzo** y sin «Escalón» (pasan a Programar por y a Programación). Queda:
  Qué sube (Peso · Reps · Nada; Tiempo con measure 'time'), la frase de lo que
  hace, Cuánto sube, Cuándo sube (Todas · La mayoría), Sesiones seguidas, Si
  fallas (−10 % · No baja), Freno por esfuerzo (solo si se apunta el RPE).
- **1RM de referencia** (nueva, `DragSheet`):
  - «El peso de cada fila es **su % de este 1RM**. El peso sube cuando sube el
    1RM.»
  - Dos casillas Estimado · Fijo (las de «Qué sube»).
  - Estimado: «**Sube solo** con lo que apunta: las reps y el RPE de cada
    serie. Por eso en % el RPE siempre se apunta.»
  - Fijo: «**Lo pones tú**: un test o un training max. Solo cambia si lo
    cambias tú, o con la subida de abajo.» + fila 1RM (− / + al escalón) +
    «Cuando cumple todas las series — El 1RM sube para la próxima: No sube ·
    +2,5 kg · +5 kg». Cambiar el kg guarda `setAt` = hoy.

**Probar P24-07**

- [ ] Programar por % 1RM: las filas pasan a tener % (el de su peso actual) y RPE se pone en Apunta.
- [ ] Programar por RPE: las filas tienen RPE 8; Rango se desactiva; la regla desaparece de Programación.
- [ ] Con varias filas, la tabla enseña solo las columnas del modo, centradas, y la abierta despliega sus − / +.
- [ ] En el programa de un cliente con historial sale «Próxima sesión de {nombre}»; en una plantilla, no.
- [ ] Escalón a 1,25: la fila dice «Librería: 2,5 kg» y en Preparar Próximo peso sube de 1,25 en 1,25.
- [ ] RPE Objetivo en Progresión: sale la fila RPE en las series y «Ajustar entre series» en Programación.
- [ ] La hoja de la regla ya no tiene Esfuerzo ni Escalón; la de 1RM de referencia cambia entre Estimado y Fijo.

Las casillas de Próximo peso, «↺ Usar» y las cajas del editor se quitaron el
18-dic: ese bloque pasa a ser una vista previa (P24-15, §18) y se prueban allí.

## 12. P24-08 — Preparar

Maqueta: [`planificador-pesos-8.html`](../mockups/planificador-pesos-8.html),
con D6 y D7 aplicados (§3). Pantalla: `NextSessionScreen` (la que rehace C13
§5; aquí solo el contenido de cada ejercicio, C13 §5.1 sigue valiendo para
entrada, segmentado y pie).

Cada ejercicio, una tarjeta plegable (abierta la primera):

- **Cerrada**: nombre; debajo «3 × 5 · 100 kg · @9,5» o, con filas, una
  pastilla por fila («2×10 · 82,5 kg»); a la derecha la etiqueta lima «↑ +2,5
  kg» / gris «= Repite» / naranja «Personalizado»; chevrón que gira al abrir.
  Lo cambiado, en naranja.
- **Abierta**:
  1. «Última vez · lun 8» + pastillas (D7).
  2. Una fila: Series · Reps · Peso (o % 1RM en modo %) · RPE (solo si el
     ejercicio tiene RPE). Con filas, la tabla de la maqueta (Series · Reps ·
     kg · RPE · % RM; RPE solo si alguna fila lo tiene; % RM en rojo si no
     salen) y la abierta con sus − / +.
  3. Fila de lo recomendado y cajas, **como en el editor** (D6, §11.1 punto 5).
  4. El botón ancho solo si no cuadra (§11.1).
  5. «+ Añadir fila» y, en la abierta, «✕ Quitar esta fila».
  6. «↺ Volver a la progresión recomendada» si hay algo cambiado.
  7. «Programado por: progresión / % 1RM» (texto, sin interruptor).
  8. «⇄ Sustituir» y «✎ Añadir nota» (C13 §5.2).
- Si un preparado se descartó por cambiar las filas del programa (P24-06):
  aviso arriba de la tarjeta, «Cambiaste las filas del programa: lo preparado
  de este ejercicio se ha quitado».

**Probar P24-08**

- [ ] Bajar reps de 6 a 3 en press banca: el peso no cambia y no sale botón; Saldrá baja a RPE ≈ 7.
- [ ] Subir reps de 5 a 8 en sentadilla con 100 kg: Saldrá en rojo, «−N reps», y «↓ Bajar a … para que salgan»; pulsarlo pone ese peso.
- [ ] Un ejercicio sin RPE (crunch) no tiene fila RPE.
- [ ] Un ejercicio en % 1RM enseña el % como cifra y los kg en las cajas.
- [ ] Lo preparado aquí sale en el editor del ejercicio como «Preparado: …» (P24-15).

## 13. P24-09 — El Workout y el formato de lo hecho

Maqueta de referencia, elegida el 21-dic tras veinte versiones:
[`workout-filas-20.html`](../mockups/workout-filas-20.html). Se abre en el
navegador y funciona: tiene las 18 variantes (subir, mantener, bajar, objetivo
nuevo, descarga, tres filas con RPE, serie top + bajada, escalera, 5/3/1, drop
set, descanso-pausa, % 1RM, RPE con ajuste entre series, RPE sin apuntar,
preparado por el entrenador, primera vez, solo reps y tiempo). **Se sigue al pie
de la letra**: orden, textos, colores y tamaños. Lo que la maqueta pinta con
números sueltos va con los tokens que se dicen aquí (`spacing`, `radius`,
`textStyles`, AGENTS.md).

Lo que cambia, en una frase: la tarjeta deja de tener banda de progresión. Cada
fila del programa tiene una línea con lo que toca hoy; la casilla gris es ese
objetivo, no la última vez; la última vez sale al mantener pulsado el reloj de
la cabecera; y el porqué de cada fila está en una hoja que se abre al tocarla.

### 13.1 La cabecera de la sesión

La de hoy (`WorkoutScreen.jsx`): barra de 56, volver, ceja «SESIÓN A · 24:18»,
nombre y `HeaderRule`. Cambia **solo la acción de la derecha**:

- El icono de notas de la sesión sale y entra un **reloj** (icono de historial,
  32×32, `mutedLight`). Las notas pasan a ser **solo por ejercicio** (decisión del
  usuario): `NotesModal` de la sesión y su botón se quitan de la cabecera. Las
  notas de sesión ya guardadas en el historial se siguen viendo donde se ven hoy.
- **Mantener pulsado** el reloj (no tocar): mientras se mantiene, el reloj va
  sobre `text` con el icono en `onAccent`, la ceja dice «ÚLTIMA VEZ · HACE 6 DÍAS»
  en `text` (la fecha de la última vez de esta sesión, «hace N días» / «ayer» /
  «hoy») y **todas las casillas de todos los ejercicios** enseñan lo que se hizo
  en esa serie la última vez (§13.4). Al soltar (o si el gesto se cancela), todo
  vuelve. `Pressable` con `onPressIn` / `onPressOut`; el estado vive en
  `WorkoutScreen` y baja a cada `ExerciseCard` como prop (`showLast`).
- Sin ninguna última vez en la sesión (sesión nueva o libre sin historial), el
  reloj no sale.

### 13.2 La tarjeta del ejercicio

De arriba abajo:

1. **Cabecera** (sin banda de color): número «01» (pasa de `itemTitle` a
   `heading`, 18; color `accent`, `blue` si el ejercicio lleva algo preparado por el entrenador), el
   nombre a 6 de distancia (`heading`, como la maqueta) y el botón de nota a la derecha.
   La variante sigue detrás del nombre como hoy. **La línea de objetivo de debajo
   del nombre (`targetLabel`) se quita**: lo dicen las filas. «Principal» y el
   tempo, si los hay, van en una línea ENCIMA de «01 Nombre», alineados con el
   número (21-dic). El número va siempre con la primera línea del nombre;
   tarjeta a radio 16; el icono de nota es el de la maqueta (hoja con tres líneas).
2. **Notas**, antes de la primera fila (padding superior del cuerpo 10):
   - Las fijas (la del programa, `trainerNote`, y la tuya, `clientNote`): sin
     fondo, icono de nota de 18 en `mutedLight` y el texto en `body` / `text`.
     Ya no se recortan a una línea.
   - La del entrenador para hoy (`overrideEx.note`): caja `tint` azul al 12 %,
     radio `md`, padding 9/12; arriba «Solo hoy · Ana» (`labelStrong`, `blue`) y
     debajo el texto (`body`).
3. **El calentamiento**, como hoy, si lo hay.
4. **Un bloque por fila** del programa (`rx.rows`): su línea de objetivo (§13.3)
   y debajo sus series (`SetRow`, 8 de separación). Entre bloques, raya de 1 px
   `border` con 12 de aire arriba y abajo. La cabecera de columnas (KG · REPS ·
   RPE) sale **una vez**, encima de la primera serie del ejercicio.
5. **«+ Añadir serie»**, centrado. Se añade a la última fila.

Se quitan: la banda de progresión (`progHead`, también la de «Objetivo del
entrenador»), y con ella la ficha de la progresión de hoy (`progSheetOpen`), que
pasa a ser la hoja de la fila (§13.5).

Plegada (todas las series hechas) sigue igual, con las pastillas de
`DonePills` (§13.8) en vez de `SetPills`.

### 13.3 La línea de objetivo de una fila

Un botón a todo lo ancho: fondo `surface2`, radio `md`, alto mínimo 38, padding
6 / 8 / 6 / 12. Si el texto no cabe, parte en trozos enteros (nunca «3 ×» en una
línea y «8 reps» en otra) y nunca se corta con puntos suspensivos.

**Texto** (`bodyStrong`; las cifras en Inter 800, las unidades en `mutedLight`
600), separados por un punto en `muted`, algo más grande que el de la maqueta (círculo de 4, decisión del usuario del 21-dic):

`3 × 5 reps · 102,5 kg · RPE 8`

- Las reps: el objetivo de la fila (`8–12` si es un rango; `5+` si es de «las que
  salgan», drop o descanso-pausa). Con tiempo, `35 s`.
- El peso: el de hoy de esa fila (`todayKgs[ri]`, ya calculado en la tarjeta: lo
  preparado, el del motor o el derivado de lo levantado). Sin peso (primera vez,
  sin carga) no sale.
- El RPE: solo con RPE objetivo.

**Hacia dónde va, frente a la última vez**: el número que cambia va en `accent`
si sube y en `orange` si baja, con un triángulo pequeño delante (▲ / ▼, 8 px).
**Sin cifra**: la cifra está en la hoja. Se compara el peso (o las reps, en
ejercicios sin peso) con la primera serie de **esa misma fila** la última vez.
Igual, sin color ni flecha.

**Lo preparado por el entrenador**: cada cifra que lo preparado cambia respecto al
programa (`rx.prepared[ri]`: `sets`, `target`, `kg`, `rpe`) va en `blue`, sin
flecha. Nada más: ni etiqueta ni banda. El número del ejercicio también va en
azul (§13.2).

**La regla, a la derecha** (`label` 600, `mutedLight`, empujada al borde), solo
cuando la fila no sale de la progresión normal:

| Fila | Texto |
|---|---|
| % 1RM | `75 % 1RM` |
| Sobre la anterior | `−10 % de la fila 1` |
| Drop set | `drop −20 %` |
| Descanso-pausa | `pausa 15 s` |
| Primera fila en descarga | `descarga` |
| Primera fila con objetivo nuevo (`reason: 'changed'`) | `objetivo nuevo` |
| Sin última vez | `primera vez` |

**Fila terminada** (todas sus series hechas): fondo `surface` y todo el texto en
`muted`.

Tocar la línea abre la hoja de esa fila (§13.5). En los ejercicios añadidos sobre
la marcha (`onEditTarget`) abre su hoja de objetivo, como hoy.

### 13.4 Las casillas

`SetRow` no cambia de forma. Cambia **qué es el gris** (deshace P18 §5, «el gris
es la última vez»: la última vez se ve ahora con el reloj):

- **El gris es el objetivo de hoy de esa serie**: el peso de su fila
  (`todayKgs[ri]`), sus reps (con rango, las que hiciste en esa serie la última
  vez, y si no hay, el mínimo; con «las que salgan», el mínimo con `+`) y el RPE
  objetivo. Lo preparado por el entrenador, en `blue` (`source: 'coach'`, como
  hoy). ✓ en una serie vacía guarda lo que se ve, como hoy.
- **La serie que toca** (`isActive`) pinta su gris en `mutedLight`; las demás, en
  `muted`.
- **Con el reloj pulsado** (`showLast`), cada casilla enseña lo de esa serie la
  última vez: la serie con **la misma posición dentro de la misma fila** (arregla
  el fallo 1.10 de la revisión: hoy va por posición en el ejercicio). Fondo
  `surface3`, texto `text`, sin flechas de la casilla activa; «–» si no hay. Lo
  apuntado hoy también se tapa mientras se mantiene.

`planSet` (`utils/setPlan.js`) es la única fuente y se cambia ahí, con sus
tests: `weight` = `kgs[ri]` (coach si lo preparado lo trae), `reps` / `time` = el
objetivo de la fila según lo de arriba, `rpe` = el objetivo de la fila; y una
función hermana `lastOfSet({ lastSets, rows, index })` para el reloj, que
busca por fila y posición. `saveSession` usa la misma `planSet`: lo que se
guarda con ✓ sigue siendo lo que se ve.

**Antes de una serie de drop o de descanso-pausa**, cuando es la que toca, una
barra de 30 de alto (fondo `surface2`, radio `md`, `labelStrong`):
«**Sin descanso:** baja el peso y sigue» o «**Descanso 15 s** y sigue con el mismo
peso» (lo destacado en `accent`).

**Ajustar entre series** (§9.4, sustituye al chip pequeño que se había
decidido): cuando una serie hecha de una fila con RPE objetivo y
`rx.betweenSets` da otro peso para las que quedan de su fila (`betweenSetsKg`),
debajo de esa serie sale una barra de 44 de alto (fondo naranja al 15 %, radio
`md`):

- Propuesta: «**S1 salió a RPE 9**, pedías 8» y un botón naranja «↓ Bajar a
  97,5 kg» (o «↑ Subir a…»).
- Aceptada: «**S1 salió a RPE 9**, pedías 8: el resto a **97,5 kg**» y un botón
  sin fondo «Deshacer». Las casillas de peso vacías del resto de la fila enseñan
  97,5 en `orange`, y ✓ guarda eso.

Lo aceptado se guarda en la sesión en curso (`activeSession.betweenAdj[exerciseId][row]
= { from, kg }`, con una acción del store), para que no se pierda al salir y
volver. Si la serie que lo provocó se desmarca o cambia, la propuesta se rehace;
si ya no hay propuesta, el ajuste se quita.

### 13.5 La hoja de una fila

`DragSheet` con el nombre del ejercicio de título y, debajo (`body`,
`mutedLight`): «**Fila 2 de 3** · 3 × 5 reps · 90 kg · RPE 8» (sin «Fila…» si
solo hay una).

Si **esa fila** lleva algo preparado por el entrenador, primero una caja azul al
12 % (radio `md`): «**Ajustado por Ana para hoy**» (`bodyStrong`, `blue`) y
«En azul, lo que ha cambiado para esta sesión. El programa decía 72,5 kg · RPE 8.»

Después, una caja `surface` (radio `md`) con apartados separados por una raya
`surface2`, cada uno con su título en `caps` `mutedLight`, **siempre en este
orden**:

1. **Progresión** (antes «Frente a la última vez», 21-dic)
   - El cambio en grande (Inter 800 20): «▲ +2,5 kg» en `accent`, «▼ −5 kg» en
     `orange`, «= Igual» o «Primera vez». En ejercicios sin peso, en reps o
     segundos.
   - El motivo (`body`, `text`) y debajo la regla (`body`, `mutedLight`), **los de
     esa fila**:

   | Fila | Motivo | Regla |
   |---|---|---|
   | Normal (la primera o cualquiera que no sea derivada ni %) | `progression.why` | la de `progressionRule(…, { parts: true })` |
   | Sobre la anterior | «Sale de la fila de arriba: −10 % de 100 kg.» (+ «, lo que has levantado» si ya está apuntada) | «Si haces la de arriba con otro peso, esta cambia sola.» |
   | Drop set | «Sin descanso tras la última serie: baja un 20 %. Las que salgan, con 8 como mínimo.» | — |
   | Descanso-pausa | «Descansa 15 s y sigue con el mismo peso. Las que salgan, con 3 como mínimo.» | — |
   | % 1RM | «85 % de tu 1RM (100 kg) = 85 kg.» (+ «Las que salgan, con 5 como mínimo.» si lo es) | con 1RM fijo, cuánto y cada cuánto sube (P24-16); si no, «Tu 1RM sale de lo que apuntas.» |
   | Preparada por el entrenador | — (lo dice la caja azul) | — |
   | Primera vez | «Elige un peso con el que salgan 10 reps cómodas.» (lo de hoy de `firstTimeRx`) | — |

   **Solo el motivo del dato y el objetivo para subir** (la condición de la regla), sin
   cuánto sube, cuándo baja ni de dónde sale el 1RM (21-dic): en las filas derivadas,
   drop y descanso-pausa no hay segunda línea; en % solo si el 1RM fijo sube.
   El objetivo de la fila va pegado al nombre, como subtítulo de la hoja.
   **«= Igual» siempre lleva motivo**: si el motor no da uno, «Aún no toca
   subir.» y la condición de la regla.
2. **Última vez** — solo las series de esa fila, en cápsulas por peso (§13.8).
   Sin ninguna: «Aún no lo has hecho.»
3. **Tu 1RM** — solo con peso y si hay uno: «100 kg · fijo, del programa»,
   «125 kg · estimado con lo que apuntas» (RPE) o «≈ 112,5 kg · estimado con la
   última vez» (el de `exerciseState`, P24-02).

### 13.6 Textos

Todos en `es.json` y `en.json` (añadiendo líneas, sin reformatear). Los de la
tabla de §13.3, los de §13.4 y §13.5, la ceja «Última vez · hace N días» y el
`accessibilityLabel` del reloj («Mantén pulsado para ver la última vez»). Las
claves de la banda de progresión y de su ficha que dejen de usarse se borran.

### 13.7 Lo que no cambia

Superseries, bloques de acondicionamiento, el calentamiento, el temporizador de
descanso, la variante de hoy, el botón de terminar (es de T09) y cómo se guarda
la sesión (salvo `betweenAdj`, que no se guarda en el historial: lo que cuenta es
el peso apuntado).

### 13.8 El formato de lo hecho

Dos formatos, los dos ya escritos en parte:

- **Pastillas** — `formatDone(sets, rx)` (`sessionText.js`, con tests) +
  `DonePills`: se agrupan series **seguidas** con las mismas reps y el mismo peso,
  dentro de la misma fila: `3× 5 · 100 kg @7,5/8/8,5`; si cambian reps o peso,
  otra pastilla. En pantalla, `surface2` radio `sm`; en texto plano, separadas por
  ` + `. Va en la tarjeta plegada del Workout, el editor, Preparar, el resumen,
  el Historial y el texto de WhatsApp (hoy solo en el editor).
- **Cápsulas por peso** — solo en la «Última vez» de la hoja (§13.5): una cápsula
  por grupo de series seguidas con el mismo peso; a la izquierda el peso
  (`btnFill`, «100 kg» con «kg» en 600 `mutedLight`) y a la derecha las reps de
  cada serie en fila, con el RPE pequeño detrás («5@7,5  5@8  5@8,5»). Fondo
  `bg`, radio `sm`. Componente nuevo junto a `DonePills`.

### 13.9 Cambios en el código

1. `utils/setPlan.js`: `planSet` con el objetivo de hoy (§13.4) y `lastOfSet`.
   Tests en `setPlan.test.js`: fila fija, rango (reps de la última vez en esa
   serie), «las que salgan», derivada, preparado, ajuste entre series, y
   `lastOfSet` con dos filas de distinto número de series.
2. `utils/` (junto a `progression.js`): `rowWhy(rx, ri, ctx)` → `{ delta, why,
   rule }`, pura y con tests, para la hoja; la usa §13.5.
3. `store`: `activeSession.betweenAdj` y su acción; se vacía al terminar o
   descartar la sesión.
4. `ExerciseCard.jsx`: §13.2 a §13.5. Sale `progHead`, `progSheetOpen` y su
   ficha, `targetLabel` (salvo Principal y tempo) y `SetPills` en la plegada.
5. `WorkoutScreen.jsx`: el reloj y `showLast` (§13.1); fuera el botón de notas
   de la sesión.
6. Componente de las cápsulas por peso (§13.8) y `DonePills` donde falta.
7. `es.json` / `en.json`.

Al acabar: `npx vitest run` desde la raíz entero en verde y `npx eslint` de los
archivos tocados sin errores nuevos.

**Probar P24-09**

- [ ] Sentadilla 3 × 5 que sube: la línea dice «3 × 5 reps · ▲102,5 kg» con el peso en lima; las casillas grises enseñan 102,5 y 5; ✓ en una vacía apunta 102,5 × 5.
- [ ] Un ejercicio que baja pinta el peso en naranja con ▼; uno que se mantiene, sin color ni flecha.
- [ ] Peso muerto con tres filas: tres bloques separados por una raya, cada uno con su línea; KG · REPS · RPE sale una sola vez arriba; al terminar una fila, su línea se apaga.
- [ ] Mantener pulsado el reloj de la cabecera: la ceja dice «Última vez · hace N días» y todas las casillas enseñan lo de la última vez de esa serie, también en la segunda fila; al soltar vuelve todo, también lo ya apuntado hoy.
- [ ] Una sesión sin historial no tiene reloj; la cabecera ya no tiene el botón de notas de la sesión.
- [ ] Tocar la segunda fila de una serie top + bajada: la hoja dice «Fila 2 de 2», «Sale de la fila de arriba: −10 % de 100 kg», y solo la última vez de esa fila.
- [ ] Apuntar la primera fila con 105 kg: la segunda pasa a 95 en la línea y en las casillas, y la hoja dice «… de 105 kg, lo que has levantado».
- [ ] 5/3/1: la tercera fila dice «85 % 1RM» a la derecha y «5+ reps»; su hoja, «85 % de tu 1RM (100 kg) = 85 kg. Las que salgan, con 5 como mínimo.»
- [ ] Drop set y descanso-pausa: al llegar a esa serie sale la barra «Sin descanso…» o «Descanso 15 s…».
- [ ] Press militar por RPE con ajustar entre series: S1 a RPE 9 cuando se pedía 8 → sale «S1 salió a RPE 9, pedías 8» con «↓ Bajar a 97,5 kg»; al pulsarlo, las casillas que quedan se ponen en 97,5 naranja y sale «Deshacer»; salir de la sesión y volver lo mantiene.
- [ ] Sesión preparada por el entrenador: el número del ejercicio y las cifras cambiadas en azul, la nota de hoy en caja azul con «Solo hoy · Ana»; la hoja empieza por «Ajustado por Ana para hoy… El programa decía…».
- [ ] La nota del programa y la tuya salen arriba, sin fondo y enteras.
- [ ] Hoja de un ejercicio que se mantiene: «= Igual» siempre con un motivo debajo.
- [ ] Hoja de un ejercicio con peso: «Tu 1RM» con «fijo, del programa» o «estimado».
- [ ] Ejercicio sin peso (crunch) y con tiempo (plancha): la línea dice «3 × ▲16 reps» o «3 × ▲35 s», sin kg.
- [ ] Tres series de 5 con 100 kg a RPE 7,5, 8 y 8,5 salen como una pastilla «3× 5 · 100 kg @7,5/8/8,5» en la tarjeta plegada, el editor, Preparar, el resumen, el Historial y el texto de WhatsApp; si la tercera baja a 4 reps, sale en una pastilla aparte.
- [ ] En inglés no queda ningún texto en español.

## 14. Fuera de esta spec

- **Preparar varias sesiones** (la cola de §10 ya lo admite) y la escalera de
  cargas (`programacion.md` §3.5).
- **Objetivos de cambio de etapa** (17-dic, spec propia después de P24-05,
  desde [P15](P15-creador-etapas.md)): la etapa **recomienda** pasar a la
  siguiente cuando se cumplen sus objetivos; pasar sigue siendo una decisión, y
  con candado (C03) solo del entrenador. Se calculan sin estado, en los dos
  móviles con la misma función, a una fecha (`at`, nunca `Date.now()`).
  Tipos, todo lo que hoy sirve para decidir cambiar un programa:
  - **Tiempo**: semanas mínimas / máximas (lo de hoy).
  - **Adherencia**: % de las sesiones esperadas hechas.
  - **Fuerza**: 1RM de un ejercicio ≥ X kg o +X % desde el inicio de la etapa
    (`exerciseState`, P24-02).
  - **Rendimiento**: cumplió la regla N sesiones seguidas, o hizo una
    prescripción concreta (5×5 con 100 kg) (`sessionMet`, 9.5).
  - **Esfuerzo**: RPE ≤ X a un peso dado.
  - **Carga acumulada**: volumen o carga interna de la etapa llega a X, o la
    carga aguda / crónica, la monotonía o el strain pasan de un umbral
    (`trainingLoad.js`, T11; hoy `dailySeries` usa `Date.now()`: pasarlo a `at`).
  - **Estancamiento**: el 1RM no sube en N semanas, o N «repite» / fallos
    seguidos del motor en los ejercicios clave → recomienda pasar (o descargar).
  - Combinación: todos / cualquiera, con las semanas como suelo y techo.
- **«Lo que viene»** (17-dic, en maqueta: [`lo-que-viene-1.html`](../mockups/lo-que-viene-1.html)):
  la pestaña Programa del cliente como cola (lo que viene arriba, lo hecho
  debajo), filtro por sesión, modo «solo» de un ejercicio, Preparar con
  «‹ siguiente ›» y «Enviar hasta aquí». Se apoya en la cola de §10. Sustituiría
  a C13 §7.3 y al segmentado de Preparar. Sesiones libres en la cola: pausado.
- **Programar por por defecto en todo el programa** (que cada ejercicio herede
  el modo del programa). Idea del 17-dic, sin decidir.
- **«Libre» como cuarto modo** (hoy «Qué sube: Nada» dentro de Progresión).
- Las reglas del planificador de etapas (P15) sobre filas y %: «+5 % de carga»,
  «quita una fila». P24-03 solo hace que las de hoy funcionen sobre filas.
- Bloques de acondicionamiento: no cambian.

## 15. Fases

| Fase | Qué | Depende de | Tamaño | Registro |
|---|---|---|---|---|
| P24-01 | Tres fallos de hoy | — | S | |
| P24-02 | Un solo 1RM | — | S | |
| P24-03 | Forma nueva y `resolveRx`, sin cambiar comportamiento | P24-01 | M–L | |
| P24-04 | El entreno guarda lo pedido | P24-03 | M | |
| P24-05 | Motor por filas, % y RPE | P24-02, P24-04 | M | |
| P24-06 | Lo preparado como parche | P24-04 | M | |
| P24-07 | Editor de ejercicio (+ `StepField boxed` y radio del segmentado) | P24-05, P24-06 | M–L | |
| P24-08 | Preparar | P24-07 | M | |
| P24-09 | Workout y formato de lo hecho | P24-05, P24-17 | M–L | ✅ 9011f582 — el gris es el objetivo de hoy también al guardar; Historial y tarjeta plegada con `DonePills` (y en libras); el resumen y el texto de WhatsApp no pintan lo hecho |
| P24-10 | El motor solo mira las sesiones con el objetivo de hoy | P24-05 | S | |
| P24-11 | El entreno guarda el peso de cada fila y el 1RM usado | P24-05 | S | |
| P24-12 | % 1RM: la referencia no decae; 1RM fijo | P24-11 | S | |
| P24-13 | Lo preparado guarda filas enteras | — (va antes que P24-15) | S–M | ✅ 7107a802 — `prepared` se deriva en `resolveRx`: el Workout no se tocó |
| P24-14 | El motor lee la forma nueva | P24-12 | M | ✅ 5c69c13b — 68 líneas menos; ningún resultado del motor cambia |
| P24-15 | «Próxima sesión» del editor es una vista previa | P24-13 | M | ✅ 61a52173 — con 1RM «como mínimo» la recámara es «N o más» y el RPE «≤ 10 − N» |
| P24-16 | 1RM fijo: cuánto sube, cada cuánto y qué pasa si no cumple | P24-12 | S | ✅ b03315f6 — además, el 1RM sale en la cabecera del editor |
| P24-17 | Tipos de fila: sobre la anterior, las que salgan, drop set, descanso-pausa | P24-14 | M | ✅ e2882b43 — la hoja de tipos vive en `RowsEditor`; flecos en §20.7 |
| P24-18 | Quitar el dropset antiguo | P24-17 | S | ✅ 32666bf6 |

**Antes de la publicidad a entrenadores**: P24-01 a P24-06 (cambian lo que se
guarda). P24-07 a P24-09 pueden ir después, pero la forma de los datos no.

**Cómo se implementa**: una rama corta por fase (`feat/p24-0N`) desde
`develop`, cada una con un subagente Sonnet con esta spec y la fase concreta. Al
acabar cada fase: `npx vitest run` desde la raíz entero en verde y `npx eslint`
de los archivos tocados sin errores nuevos.

## 16. Notas de la revisión contra el código (17-dic)

Desvíos pequeños, hechos al implementar sin preguntar:

1. **Migración**: la persistencia no usa `version` / `migrate` de zustand; todas
   las migraciones son idempotentes en `onRehydrateStorage`. P24 sigue esa
   costumbre.
2. **`inputType` dice dos cosas** (reps o tiempo, y si se apunta peso:
   `time` vs `weight_time`; las plantillas de semilla guardan `time` y `reps`
   sin peso). Se guarda `measure` y, solo cuando no se apunta peso,
   `weighted: false`. `resolveRx` devuelve además `inputType` derivado
   (`weighted === false ? measure : 'weight_' + measure`; sin `measure`
   guardado, la cadena de hoy: `def.inputType` → `time` con
   `progressionModel: 'time_progression'` → `weight_reps`). El Workout se
   saltaba `def.inputType` (solo lo tienen los ejercicios propios): pasa a
   leerlo como el editor y Preparar.
3. **`migrateExConfig` cubre todas las formas viejas**: `progression.type`
   `double|weight|reps|time|none|effort` → `up` / `mode`, `progressionModel`
   suelto, `hold: 'deload'` (→ `deload`), `weightStep: 'exact'`, `effortWhen`
   (estos dos viven hasta P24-05) y la `progression` guardada en el `def` de
   los ejercicios propios (P65), que también se migra.
4. **`goal`** del log (meta total de P18 en Reps/Tiempo) pasa a `rx.goal`.
5. **Lectores**: son ~30 archivos, no los 21 de §7.4 (faltaban
   `StagePlannerScreen`, `SetRow`, `setDisplay`, `sessionStats`, `stageStats`,
   `programDiff`, `exerciseLinks`, `ExerciseDetail`, `CustomExerciseScreen`…).
6. Todas las fases en una sola rama sobre `entrenador` (lo pidió el usuario), no
   una por fase desde `develop`.
7. **P24-02**: `best` (el récord) se mide sin RPE, como decidió T12 §4.3 (lo
   mismo más fácil no es récord); `e1rm` sí usa el RPE. Carga sigue con su
   ventana de 6 semanas (`REF_WEEKS`, T11) sobre `exerciseState({ weeks: 6 })`:
   es la referencia de intensidad de cada sesión, no el 1RM que se enseña.
8. **P24-03**: el `type: 'weight'` antiguo (la meta es el mínimo del rango)
   se guarda como `progression.goalFloor: true`. Una progresión
   `double_progression` suelta no se guarda, para que siga valiendo «lo típico
   del ejercicio» (los de peso corporal suben reps). Los ejercicios Por esfuerzo
   pasan a `rpe: 'target'`, así que el Workout pide siempre su RPE (antes
   dependía de `trackRpe`). Los datos de semilla siguen en la forma vieja y se
   migran al entrar (`migratePersistedExConfigs`, también en `importData`). El
   editor guarda la forma nueva pero no cambia hasta P24-07. `rx.js` y
   `progression.js` se importan entre sí: solo se usan en tiempo de ejecución.
9. **P24-04**: la `rx` del log es compacta (`logRx`: `measure, mode, rpe,
   rows[{sets, target, kg?, pct?, rpe?}], evaluation, up, deload?, goal?,
   goalFloor?`), porque el historial se sube a Supabase. El WhatsApp y el lector
   de lo pegado no cambian: describen la sesión que viene (la plantilla), no
   un entreno hecho.
10. **P24-05**: el motor juzga con la regla de evaluación de HOY (todas /
    mayoría / freno) y con los objetivos y filas del log; `sessionMet` sin
    regla usa la guardada en el log. En RPE se mantiene el tope de 2,5 al
    escalón de la librería (QA P48, P54.3; el del ejercicio se respeta), y en
    `epley1RM` un RPE por debajo de 5 cuenta como 5 (muy fácil no baja el 1RM).
    Por §9.3, RPE es más conservador que antes: el mejor 1RM de 4 semanas (no
    la media de 3 sesiones) y `kgForRpe` redondea hacia abajo (80 × 5 @7 se
    queda en 80, antes subía a 82,5); desaparecen «Al llegar», «Exacto» y
    «casi sube / casi baja». Los textos con varias filas usan la primera (se
    afinan en P24-09). `betweenSetsKg` está hecha y con tests, sin UI (P24-09).
11. **P24-06**: `resolveRx(…, { patch })` devuelve además `prepared` (las
    filas aplicadas) y `patchDropped` (filas distintas al programa: Preparar
    avisa en P24-08). Lo preparado se gasta solo con un entreno de fecha ≥
    `sentAt` (o `createdAt`); antes `saveSession` lo gastaba siempre. Cuando el
    entrenador entrena él al cliente, ahora también se lee y se gasta su
    preparado (antes no). `replaceWith` es solo el dato: el Workout aún no
    sustituye ni escribe `replaces` (P24-08 / C13). Un parche con `sets` cambia
    lo que se juzga, pero no cuántas series enseña el Workout (ninguna UI de
    hoy lo escribe; P24-08).
12. **P24-07**: piezas reutilizables para Preparar: `RowsEditor`,
    `NextSessionBlock`, `DonePills`, `editorRows.js` (`switchMode`, `nextCheck`
    —no salen / botón ancho—) y `formatDone` en `sessionText.js` (adelantada de
    §13.2). Sin historial: «el primer día {nombre} apunta el peso» (no
    «ella/él»). Las filas con − / + miden 58 (D5). La hoja 1RM de referencia
    usa `StepField boxed` y `SegmentedControl` (D4). El alta de ejercicio
    propio conserva la fila Escalón en su hoja (no tiene otro sitio). Al pasar
    a Tiempo desde % o RPE vuelve a Progresión. El botón ancho sale si el peso
    cambia al menos un escalón. Las cajas usan el mínimo del objetivo, como el
    motor.
13. **P24-08**: para poder añadir y quitar filas en Preparar, el parche
    guarda `programRows` (cuántas filas tenía el programa al prepararlo); se
    descarta solo si el programa cambia ese número, no por traer otro número de
    filas. «+ Añadir fila» y «Quitar esta fila» van dentro de las filas, antes
    del bloque de próxima sesión (en la maqueta, después). Con una fila el peso
    es Próximo peso (D6), no una columna. Sustituir escribe `replaceWith` con el
    selector de ejercicios de los bloques; el Workout aún no sustituye.
    «Enviar» cuenta solo lo que le llegaría al cliente (`hasSendable`): con
    solo un parche descartado se desactiva; «Borrar» sigue para quitarlo.

## 17. Revisión del 18-dic: correcciones

Salen de la revisión crítica del 18-dic (fallos comprobados con tests). Cada
fase es corta y va con sus tests. P24-10 a P24-12 cambian lo que se calcula o
se guarda: antes de la publicidad a entrenadores.

### 17.1 P24-10 — El motor solo mira las sesiones con el objetivo de hoy

**Fallo**: tras cambiar reps (editor, etapa o un preparado suelto) el motor
sumaba +2,5 a un peso de otras reps. 3×5 con 100 kg cumplido → 3×8–12 proponía
102,5 (no salen: −4 reps). Un preparado suelto 3×5 con 110 en un 3×8–12 que iba
por 90 proponía 112,5 y, tras fallar, 110.

**Regla** (solo «Peso · por reglas», `mode: 'prog'` con `up: 'weight'`):

- Un entreno tiene **el objetivo de hoy** si las filas que comparte con hoy
  (por posición) tienen el mismo objetivo cada una (mínimo y meta). El número
  de series no cuenta, y **añadir o quitar una fila tampoco** (decidido el
  18-dic): la fila nueva hereda el peso de la anterior, como en §9.1. Un entreno sin objetivo guardado (anterior a P24-04) cuenta como
  igual.
- El motor decide **solo con los entrenos que tienen el objetivo de hoy**, en
  su orden. Los demás se saltan (un preparado suelto no mueve la progresión).
- Si **ninguno** de los recientes lo tiene (acabas de cambiar las reps o de
  etapa): **mantiene** el peso de la última vez, por fila, con `reason:
  'changed'` y el texto «Ha cambiado el objetivo: repite el peso. La progresión
  cuenta desde hoy.» La regla empieza a contar en el siguiente entreno.
- Preparar solo un peso (mismas reps) sigue contando: la progresión continúa
  desde ese peso (casilla 1 de P24-06).

Reps, Tiempo, % y RPE no cambian. El peso al cambiar de etapa se resolverá
con la lista «Pesos de la nueva etapa» (fuera, §14).

**Probar P24-10**

- [ ] 3×5 con 100 kg cumplido; cambias a 3×8–12: el Workout propone 100 y dice que ha cambiado el objetivo. Tras hacer 3×8–12, la siguiente ya sigue la regla.
- [ ] Programa 3×8–12 por 90 kg; preparas un día 3×5 con 110 y se cumple: la siguiente propone lo que tocaba desde los 90, no 112,5.
- [ ] Preparas solo 95 kg (mismas reps) y se cumple: la siguiente sube desde 95.

### 17.2 P24-11 — El entreno guarda el peso de cada fila y el 1RM usado

- `rx.rows[i].kg` del log: el peso pedido de **cada** fila (lo preparado o lo
  que proponía el motor para esa fila). Antes solo la primera (§4.4 lo pedía
  en todas).
- `rx.ref`: el 1RM con el que se calcularon los pesos, solo en % y RPE.
- El chip que se guarda (y el del Workout) se calcula con las filas de ese
  día, incluido lo preparado.
- Las píldoras del historial (`getPillVariant`) juzgan cada serie contra **su**
  fila (`s.row`), no contra la primera.

Sin casillas en el móvil salvo:

**Probar P24-11**

- [ ] Un entreno 2×8 + 2×5 cumplido sale en Historial con todas las píldoras como hechas (antes las de 5 salían a medias).

### 17.3 P24-12 — % 1RM: la referencia no decae; 1RM fijo

- **Estimado**: el 1RM de referencia es el mayor entre el de las últimas 4
  semanas y el `rx.ref` del último entreno del ejercicio en modo % **si ese
  entreno no falló** (ninguna serie por debajo de sus reps; saltarse una serie
  no es fallar). Solo baja cuando falla. (Antes, con 3×5
  al 80 % cumplido cada semana, el peso bajaba de 97,5 a 70 kg en 16 semanas
  sin RPE.) Progreso sigue enseñando el 1RM de 4 semanas.
- **Fijo, subida**: como mucho **una subida cada 7 días** desde `setAt`, haya
  una o varias sesiones con el ejercicio (antes, con dos sesiones por semana,
  125 → 135 en dos semanas).
- **Fijo, cliente nuevo**: Preparar calcula el peso aunque no haya historial
  (el Workout ya lo hacía), pero el bloque de próxima sesión
  (`NextSessionBlock`) sigue diciendo «Aún no ha hecho este ejercicio» y
  Próximo peso «—»: enseñarlo ahí, y en el editor, queda para el rediseño de
  ese bloque.
- **Descarga en %**: el chip dice que es descarga (`reason: 'deload'`), con el
  peso de su %.

**Probar P24-12**

- [ ] En % con 1RM estimado, cumpliendo todas las series varias semanas sin apuntar RPE: el peso no baja.
- [ ] En % con 1RM fijo de 125 y «+2,5 kg al cumplir», con el ejercicio en dos sesiones por semana: tras una semana cumplida el 1RM es 127,5, no 130.
- [ ] Cliente nuevo con 1RM fijo: el Workout propone el peso del primer día.

### 17.4 P24-13 — Lo preparado guarda filas enteras

Va **antes** que P24-15 (§18): tocan los mismos archivos y la vista previa lee
lo preparado por aquí. Solo cambia el dato y quién lo lee; **Preparar se ve
igual** que hoy.

**Fallo de hoy**: lo preparado guarda por fila «solo lo cambiado» y solo se
descarta cuando el programa cambia el **número** de filas. Si preparas 110 kg
para 3×5 y luego el programa pasa a 3×8, los 110 se aplican a 8 reps sin avisar.

**La forma** (la entrada de un ejercicio en la cabeza de la cola, §10):

```js
exercises: {
  [exerciseId]: {
    rows: [{ sets: 3, target: 5, kg: 110 }],     // lo que hará ese día, COMPLETO
    base: [{ sets: 3, target: [8, 12] }],         // las filas del programa al prepararlo
    note?, replaceWith?,
  },
}
```

- `rows`: todas las filas de ese día, cada una con `sets`, `target` y, si los
  tiene, `pct`, `rpe` y `kg` (peso fijado).
- `base`: las filas del programa **en el momento de preparar**, sin lo
  preparado: por fila `sets`, `target`, `pct`, `rpe` (nunca `kg`). Son las que
  da `resolveRx(exConfig, def)` sin `patch` (con la regla de etapa ya aplicada
  si el llamador la pasa).
- Sin nada cambiado (filas iguales a `base` y ningún `kg`) no se guardan ni
  `rows` ni `base`.

**Qué es «cambiar el programa»** (decidido el 18-dic: se descarta con aviso).
Lo preparado de un ejercicio se descarta cuando sus filas de hoy ya no son
`base`. Las filas de hoy son las que salen del programa para ese ejercicio en
esa sesión, así que cuenta:

| Cuenta (se descarta) | No cuenta (lo preparado sigue) |
|---|---|
| Añadir o quitar una fila | Descanso, tempo, nota, calentamiento |
| Cambiar las series de una fila | La regla de progresión (cuánto sube, cuándo, si baja) |
| Cambiar las reps o el tiempo (también Rango ↔ Reps fijas ↔ Tiempo) | El escalón de peso |
| Cambiar el % o el RPE objetivo de una fila | El 1RM de referencia (Estimado · Fijo, sus kg) |
| Cambiar «Programar por» (las filas ganan o pierden % o RPE) | Ajustar entre series, ejercicio clave, superserie, dropset |
| RPE «Objetivo» ↔ «No / Apunta» (las filas ganan o pierden RPE) | Reordenar los ejercicios de la sesión |
| Una etapa nueva que cambia series o reps del ejercicio | Cambios en otros ejercicios |

Quitar el ejercicio de la sesión o sustituirlo en el programa deja lo preparado
sin dueño: no se aplica (como hoy).

Lo descartado **no se borra**: se queda guardado sin aplicarse, Preparar lo
avisa en su tarjeta y «Borrar» lo quita (como hoy). Si el programa vuelve a ser
`base`, vuelve a valer.

**Cambios en el código**

1. `src/utils/rx.js`, `resolveRx(exConfig, def, { stageDelta, patch })`:
   - `patchDropped = !!patch?.rows?.length && !sameRows(patch.base, rows)`,
     donde `rows` son las filas antes del parche y `sameRows` compara número de
     filas y, por fila, `sets`, `target`, `pct ?? null` y `rpe ?? null`. Un
     parche con `rows` y sin `base` (los de antes de esta fase) cuenta como
     descartado: no hay clientes, no se migra.
   - Si vale: `rows = patch.rows` tal cual. **Se quita** la fusión por índice
     (`{ ...(base[i] ?? base[last]), ...o }`) y `programRows`.
   - `prepared` (lo que es «del entrenador», lo leen el Workout y `setPlan`)
     pasa a **derivarse**: por fila, solo los campos de `patch.rows[i]` que
     difieren de `patch.base[i]` (todos si la fila no existe en `base`), más
     `kg` si lo hay. Así `ExerciseCard`, `setPlan.js`, `warmup.js` y
     `saveSession` no cambian: siguen leyendo `rx.prepared?.[i]?.kg` y pintando
     en azul solo lo cambiado. `null` si no hay parche o se descartó.
2. `src/utils/prepare.js`: `patchRows(rows, base)` devuelve
   `{ rows, base }` con las filas enteras (`sets, target, pct, rpe, kg`, sin
   claves vacías) y `base` limpia; o `{ rows: null, base: null }` si no hay nada
   cambiado. Se quita `programRows`. `summaryRows` y `prepTag` no cambian;
   `hasSendable` tampoco (sigue leyendo `patchDropped`).
3. `src/components/PrepareExerciseCard.jsx`: `write` y `reset` escriben
   `base` en vez de `programRows` (`reset`: `{ rows: null, base: null,
   replaceWith: null }`). Nada más: la tarjeta se ve igual.
4. `src/utils/sessionOverride.js`: solo el comentario de la forma.
   `setOverrideTarget` (`store/useStore.js` ~4744) ya deja pasar `base` y borra
   las claves a `null`: comprobarlo con un test, sin cambiar la acción.
5. Texto del aviso (`nextSession.dropped`, `es.json` y `en.json`): «El programa
   ha cambiado en este ejercicio: lo preparado se ha quitado».
6. `ExerciseEditorInline.jsx`: **no se toca en esta fase** (su copia de la
   regla y `pinKg` se van en P24-15). Mientras tanto, su `pinKg` debe escribir
   también `base` para no dejar parches sin ella: `{ rows: <filas enteras con
   el kg>, base: <filas del programa> }` con `patchRows`.

**Tests** (`rx.test.js`, `prepare.test.js`, `sessionOverride.test.js`):

- preparado 3×5 con 110 sobre 3×8–12: `rows` = lo preparado, `prepared[0]` =
  `{ target: 5, kg: 110 }` (sin `sets`, que no cambió);
- el programa pasa a 3×10: `patchDropped`, `rows` = las del programa,
  `prepared` null;
- solo `kg` preparado y el programa cambia reps (5 → 8): descartado (el fallo
  de hoy);
- cambia el descanso o la regla de progresión: sigue valiendo;
- fila añadida en Preparar (2 filas sobre 1 de `base`): vale, y `prepared[1]`
  trae todos sus campos;
- parche sin `base`: descartado;
- `patchRows` con filas iguales a `base` y sin `kg` → `{ rows: null, base:
  null }`.

**Probar P24-13**

- [ ] Preparas 110 kg en un 3×5 y luego cambias el programa a 3×8: en Preparar sale el aviso de que lo preparado se ha quitado y el Workout propone el peso del programa, no 110.
- [ ] Preparas algo y cambias solo el descanso o la regla de progresión del ejercicio: lo preparado sigue.
- [ ] Preparas algo, cambias las reps del programa y las vuelves a dejar como estaban: lo preparado vuelve a salir.
- [ ] En Preparar añades una fila y cambias un peso: el Workout del cliente enseña en azul solo lo cambiado.

### 17.5 P24-14 — El motor lee la forma nueva

Deuda: el motor sigue decidiendo con `type: 'double' | 'effort'…` y hay cuatro
traductores entre lo guardado (`mode`, `up`) y eso (`legacyProg`, `legacyView`,
`UP_OF_TYPE`, `newProg`). Que lea `mode` y `up`, con la descarga antes que
nada en los tres modos, y que `resolveRx` deje de devolver los agregados de la
primera fila (`sets`, `minReps`, `maxReps`): los lectores que los usan
(Programa, editor de sesión, regla en una frase) pasan a `rowsLine`. Sin
migración de datos.

Hecho el 19-dic. `resolveProgressionConfig` devuelve `mode`, `up` y `deload`
(ya no `type` ni `hold`); se borraron `legacyProg`, `legacyView`, `UP_OF_TYPE`,
`LEGACY_TYPE_MAP` y `PROGRESSION_TYPES`. Lo que se ve distinto:

- Programa, editor de sesión y la cabecera del Workout enseñan todas las filas
  («2 × 8 / 2 × 5», en % con su «· 80 %»). En Programa el RPE objetivo sale
  «@8» y un tiempo fijo «30 s» (antes «@RPE 8» y «30–30 s»).
- Programa enseña siempre el descanso (90 s si ni la sesión ni la librería lo
  dicen); antes no salía en ese caso.
- La frase de la regla y la fila «Primera vez» del Workout siguen leyendo la
  primera fila (se afinan en P24-09).

**Probar P24-14**

- [ ] Un ejercicio con 2×8 + 2×5 sale «2 × 8 / 2 × 5» en Programa, en el editor de la sesión y en la cabecera del Workout.
- [ ] Un programa de antes: Programa, el editor y el Workout proponen los mismos pesos y enseñan las mismas series y reps que antes de actualizar.
- [ ] Un ejercicio por RPE y uno en % siguen proponiendo el mismo peso que antes.
- [ ] En Programa, un ejercicio sin descanso puesto enseña «90 s».

### 17.6 Fuera, apuntado

- **Pesos de la nueva etapa**: al activar una etapa, lista con el peso
  traducido por el 1RM de los ejercicios cuyo objetivo cambia, editable; se
  guarda como preparado de la primera sesión.
- **Peso de partida** en el programa (`rows[i].kg` en la plantilla) para el
  primer día de un cliente.
- **Pedido frente a hecho** en Preparar y en Hoy (ya con P24-11).
- Serie AMRAP («5+») y series de bajada sobre la serie top: ya es P24-17 (§20).
- **El 1RM del cliente en un solo sitio** (decidido el 19-dic, sin fase): el
  número del 1RM fijo (`oneRm.kg`, `setAt`) es del cliente y del ejercicio, no
  del programa. Hoy vive en el ejercicio de cada sesión, así que la sentadilla
  en dos sesiones puede tener dos. Cuando haya una pantalla para editarlo (la
  ficha del cliente), el número pasa a `oneRms[exerciseId]` del cliente y el
  programa se queda solo con la regla (`upOnSuccess`, `upEvery`, `onFail`,
  §19). El único lector es `chipPct`: el cambio es local.

## 18. P24-15 — «Próxima sesión» del editor es una vista previa

Decidido el 17, 18 y 19-dic con las maquetas `proxima-sesion-1..7`. **Vale la
v7**: [`proxima-sesion-7.html`](../mockups/proxima-sesion-7.html) (la v6 más
la revisión del 19-dic), que se sigue al pie de la letra en orden, textos y
colores, con los roles de texto y radios de la app (como D2 y D5). Depende de
P24-13.

### 18.1 La idea

El editor de ejercicio escribe **la regla** (el programa). El bloque «Próxima
sesión de {nombre}» deja de ser un sitio donde se fija un peso: es una tarjeta
que **no se toca** y que enseña lo que le pedirá **esa sesión** al cliente con
la regla que estás escribiendo, en vivo. Lo de una sola sesión se hace en
**Preparar**; el editor **no escribe** lo preparado.

Arregla de paso dos fallos de la revisión: 1.5 (el editor leía lo preparado con
su propia regla) y 1.6 (cliente nuevo con 1RM fijo: el editor enseñaba «—»).

**Es la misma sesión que el Workout** (comprobado el 19-dic): el editor y el
Workout sacan las últimas veces con `recentExerciseRefs` y el mismo
`templateId`. Una sentadilla sin vincular en dos días sigue cada día su propia
última vez; vinculada, comparten historial. El 1RM sí es del ejercicio entero.

**Preparar se ve igual** (§12): sigue con Próximo peso, «↺ Usar», las cajas y
el botón ancho, salvo el 1RM «como mínimo» de §18.4. `NextSessionBlock.jsx` se
queda solo para Preparar.

### 18.2 El bloque, de arriba abajo

Sale donde hoy (entre Descanso y Programación), solo en el programa de un
cliente. Componente nuevo `src/components/editor/NextPreview.jsx` (solo pinta),
con los estilos de grupo de `NextSessionBlock` (`block`, `group`, `panel`,
`sec`, `client`, `lastRow`, `lastText`, `lastDate`).

1. **Título**: «PRÓXIMA SESIÓN DE {NOMBRE}» (igual que hoy).
2. **Última vez**: «Última · lun 15» + pastillas (`DonePills`, sin atenuar
   ninguna fila). Si esa última vez **no es de esta sesión** (ejercicio
   vinculado, o sin historial propio y el motor coge el de otra sesión del
   programa), detrás de la fecha « · Sesión B» en azul de cliente
   (`th.colors.blue`), con el nombre de aquella sesión. Sin historial no sale.
3. **La tarjeta** (no se pulsa):
   - Cabecera de tres columnas, rótulos en `caps` y color `muted`: «SALDRÁ»
     (ancho libre) · «RPE» (64, a la derecha) · «RECÁMARA» (78, a la derecha).
     Con algo preparado que vale (punto 5), el primer rótulo es «SEGÚN EL
     PROGRAMA».
   - **Una línea por fila** del ejercicio, todas a la vez. Con varias filas,
     delante el número de fila (`labelStrong`, `muted`).
     - Peso × objetivo: «**102,5** kg × 5» (peso en `heading`; «kg × 5» en
       `label`, `mutedLight`). El objetivo es el de la fila: «× 5», con rango
       «× 8–12», con Tiempo «× 30 s»; si el motor da las reps o el tiempo de
       esa fila (`chip.rows[i].reps` / `.time`, progresión por reps o tiempo),
       esas. Sin peso que proponer, «—» en lugar del peso. Ejercicio sin peso
       (`rx.weighted === false`): solo «12 reps» o «30 s».
     - RPE y Recámara (`heading`, a la derecha, cifras tabulares):

       | Caso | RPE | Recámara | Color |
       |---|---|---|---|
       | Normal | `8` | `2 reps` (`1 rep`) | texto |
       | Muy fácil (5 o más en recámara) | `≤5` | `5+ reps` | texto |
       | No salen | `10+` | `−2 reps` | rojo (`redText`) |
       | 1RM «como mínimo» y salen (§18.4) | `≤9` | `1 o más` | texto |
       | 1RM «como mínimo» y la cuenta no llega | `—` | `—` | `muted` |
       | Más de 12 reps, Tiempo, sin peso, asistido, sin 1RM | `—` | `—` | `muted` |

     - Con RPE objetivo en la fila (modo RPE, o RPE «Objetivo»), si lo que sale
       se aleja más de 1 punto (`check.miss`) y no es «no salen»: el RPE en
       **naranja** y debajo de la línea, a la derecha, «pides RPE 8» (`label`,
       naranja).
   - **Última línea**, separada por una raya (`surface2`): a la izquierda la
     cápsula «1RM **123 kg**» (fondo `surface2`, radio `sm`; «1RM **≥ 117 kg**»
     si es «como mínimo»; no sale sin 1RM o en ejercicios sin peso) y a su
     derecha, en `label` y `mutedLight`:
     - los avisos que toquen, cada uno seguido de « · »: «**No salen las
       reps**» (rojo) · «Sin cálculo con más de 12 reps» (`text`) · «Sin RPE
       apuntado no se puede estimar el esfuerzo» (`text`);
     - y **la frase del motor**: `chip.why`, la misma que lee el cliente en el
       chip del Workout («Ha cambiado el objetivo: repite el peso…», «Llevas 1
       de 2…», descarga, fallo). No se escribe otra.
4. **Botón ancho**, solo en % 1RM cuando una fila no sale (`check.bad`): «↓
   Bajar a 72,5 % para que salgan» (con varias filas, «↓ Bajar la fila 2 a
   72,5 % para que salgan»; la primera fila que no sale). El estilo del botón
   ancho de hoy (lima al 14 %). Al pulsarlo **cambia el % de esa fila** en el
   editor. En Progresión y en RPE no hay botón.
5. **Fila de Preparar** (48 de alto, dentro del grupo), **solo un enlace**:
   abre Preparar de ese cliente en esa sesión
   (`navigation.navigate('NextSession', { clientId, templateId })`).
   - sin nada preparado que valga en este ejercicio: «Ajustar solo la próxima
     sesión» (`bodyStrong`, `mutedLight`) y a la derecha «Preparar ›» (`muted`);
   - con algo preparado que vale: en naranja «Preparado para la próxima: **3 ×
     5 · 110 kg**» (con `summaryRows` de `prepare.js`; las filas unidas con
     « + »; si solo hay sustituto, «Preparado para la próxima: **sustituido por
     {ejercicio}**») y a la derecha «›».
   - Lo preparado **no cambia la tarjeta** (enseña siempre la regla); por eso
     cambia el rótulo a «Según el programa».
   - Al cambiar las filas en el editor, lo preparado deja de valer (P24-13) y
     la fila vuelve a «Ajustar solo la próxima sesión». El editor no borra ni
     escribe nada.

**Sin historial**: el texto de hoy («Aún no ha hecho este ejercicio: el primer
día {nombre} apunta el peso.») en lugar de la tarjeta, y debajo la fila de
Preparar. Excepción: en % con 1RM **fijo** el motor ya da peso, así que la
tarjeta sale (sin «Última»).

### 18.3 De dónde sale cada dato

- **Las filas**: las del borrador del editor (`rows` del estado).
- **El peso**: el del motor para el borrador, **sin lo preparado**:
  `progressionChip(exNow, def, refs…, t, { logs, at })` → `chip.rows[i].kg`;
  si no lo da, el de la última vez en esa fila (`nextKgs`). El chip se pide
  con `refs.length || mode === 'pct'` (como Preparar).
- **El 1RM** de la cápsula y de RPE y Recámara: en % el de referencia que usó
  el motor (`chip.oneRm`); en los demás, el de hoy (`workingRm`, §18.4).
- **RPE y Recámara**: `nextCheck` por fila con las reps mínimas del objetivo;
  no se calcula con Tiempo, sin peso, en asistidos (`chip.assist`), ni sin
  1RM.
- **Lo preparado**: `resolveRx(exNow, def, { patch })` con la entrada de la
  cabeza de la cola; vale si `!patchDropped` e `isPrepared(entry)`.

### 18.4 El 1RM «como mínimo»

**Fallo**: sin RPE apuntado, cada serie cuenta como al fallo (§6): el 1RM es
una cota baja. Con ella, el caso más normal salía en rojo: 3×5 con 100 kg
cumplido, sube a 102,5 → «RPE +10, −1 rep, no salen». Pasaba ya en las cajas
de Preparar.

- `exerciseState` (`oneRm.js`) devuelve además `exact`: si la serie que da el
  `e1rm` tenía RPE apuntado. `workingRm(logs, exerciseId, at)` → `{ e1rm,
  exact }` con la misma marcha atrás que `workingE1rm`, que pasa a ser
  `workingRm(…).e1rm`.
- `nextCheck({ …, atLeast })` (`editorRows.js`): con `atLeast` (1RM no exacto)
  - si la cuenta dice que no salen (`rir < 0`): devuelve `{ e1rm, kg, pct,
    unknown: true }`, sin `bad`, sin `fix`;
  - si salen: lo de siempre con `atLeast: true`, y `miss` y `fix` apagados (no
    se puede decir que se aleja del RPE objetivo).
- En % con 1RM fijo el 1RM es exacto (lo pone el entrenador).
- **Preparar** (`PrepareExerciseCard`, `NextSessionBlock`): pasa `atLeast`;
  con `unknown`, la caja «Saldrá» dice «Sin RPE apuntado no se puede estimar»
  (como hoy «Sin cálculo con más de 12 reps»); con `atLeast`, «RPE ≤ 9» y «1 o
  más en recámara». La columna % RM de la tabla ya no sale en rojo en esos
  casos.

### 18.5 RPE objetivo en enteros

El cliente apunta el RPE en enteros, así que se pide en enteros.
`RowsEditor.jsx`: el − / + del RPE pasa de 0,5 a **1** (6–10) y el valor se
enseña redondeado (`Math.round`). Vale para el editor y para Preparar. Los
valores con medio punto guardados se redondean al tocarlos; sin migración.

### 18.6 Cambios en el código

1. `src/utils/oneRm.js`: `exact` y `workingRm` (§18.4).
2. `src/utils/editorRows.js`: `atLeast` en `nextCheck` (§18.4) y
   `pctForReps({ e1rm, reps, step, from })`: el mayor %, de 2,5 en 2,5 hacia
   abajo desde `from`, cuyo peso (`e1rm × %` redondeado al más cercano del
   escalón, como el motor) deja salir las reps (`repsInReserve ≥ 0`); mínimo
   30.
3. `src/utils/exerciseLinks.js`: `recentLinkedExercises` devuelve además
   `templateId` (el `sessionTemplateId` del entreno) en cada referencia.
4. `src/components/editor/NextPreview.jsx` (nuevo, sin lógica): props
   `clientName`, `last` (`{ date, sets, rx, session }` o null), `lines`
   (`[{ kg, target, check, want }]`; `target` ya es el texto «5», «8–12»,
   «30 s»; `kg` null = sin peso que proponer), `weighted`, `oneRm`, `atLeast`,
   `why`, `empty` (el texto de sin historial en vez de la tarjeta), `fix`
   (`{ row, pct }` o null), `onFix`, `preparedText` (o null), `onPrepare`.
5. `src/components/editor/ExerciseEditorInline.jsx`:
   - se quitan `prepEntry`/`prepared`/`pin`/`curKg`/`pinKg`, `nextSrc`, `check`,
     `setOverrideTarget`, el import de `patchRows` y el uso de
     `NextSessionBlock`;
   - `chip` con `refs.length || mode === 'pct'`; `workingRm` en vez de
     `workingE1rm` (el `e1rm` que usa `changeMode` sigue saliendo de ahí);
   - el botón del % llama a `commitRows` con el `pct` nuevo en esa fila;
   - la sesión de la última vez: su nombre (`label ?? name` de la plantilla)
     cuando `refs[0].templateId` no está en `templateChainIds(templateId, …)`.
6. `src/screens/NextSessionScreen.jsx`: si llega `route.params.templateId`,
   esa es la sesión seleccionada al abrir (el valor inicial de `selRaw`).
7. `src/components/PrepareExerciseCard.jsx` y `NextSessionBlock.jsx`: §18.4.
8. `src/components/editor/RowsEditor.jsx`: §18.5.
9. Textos nuevos en `exerciseEditor.next` (`es.json` y `en.json`, añadiendo
   líneas): `byProgram` («Según el programa»), `colRpe` («RPE»), `colReserve`
   («Recámara»), `reps_one` / `reps_other` («rep» / «reps»), `easyRpe` («≤5»),
   `easyReserve` («5+»), `overRpe` («10+»), `orMore` («o más»), `rmChip`
   («1RM»), `asks` («pides RPE {{rpe}}»), `noReps` («No salen las reps»),
   `noRpeLogged` («Sin RPE apuntado no se puede estimar el esfuerzo»),
   `noRpeLoggedShort` («Sin RPE apuntado no se puede estimar»), `rpeAtMost`
   («RPE ≤ {{rpe}}»), `reserveAtLeast` («{{n}} o más en recámara»), `fixPct`
   («↓ Bajar a {{pct}} % para que salgan»), `fixPctRow` («↓ Bajar la fila
   {{n}} a {{pct}} % para que salgan»), `adjust` («Ajustar solo la próxima
   sesión»), `prepare` («Preparar ›»), `prepared` («Preparado para la
   próxima:»), `preparedSub` («sustituido por {{name}}»), `onlyReps`
   («{{count}} reps», con `_one`), `secs` («{{n}} s»). Las claves que solo
   usaba el bloque viejo se quedan: las usa Preparar.

**Tests**: `exerciseState().exact` (con y sin RPE en la serie del 1RM) y
`workingRm`; `nextCheck` con `atLeast` (no salen → `unknown`; salen →
`atLeast`, sin `miss` ni `fix`; sin `atLeast`, como hoy); `pctForReps` (baja
hasta que salen; no baja de 30; ya salen → el mismo %);
`recentLinkedExercises` trae `templateId`. Los de hoy, en verde.

**Probar P24-15**

- [ ] En el editor de un ejercicio de un cliente con historial, «Próxima sesión» es una tarjeta que no se puede tocar: peso × reps, RPE, Recámara, la cápsula del 1RM y la misma frase que sale en el chip del Workout.
- [ ] Sentadilla sin vincular en dos sesiones: en cada una, «Última» y el peso son los de esa sesión, y coinciden con lo que propone el Workout al empezarla.
- [ ] Ejercicio vinculado, o que nunca se ha hecho en esta sesión: «Última · fecha · {otra sesión}».
- [ ] Cliente que no apunta RPE, 3×5 cumplido: la tarjeta sube el peso y no sale nada en rojo; el 1RM lleva «≥».
- [ ] Cliente que apunta RPE: cambias las reps de 5 a 8, el peso se queda, la frase dice que ha cambiado el objetivo y sale «No salen las reps» en rojo, sin botón.
- [ ] Con dos filas, la tarjeta enseña las dos a la vez.
- [ ] En % 1RM, subes el % hasta que no salen: sale «↓ Bajar a … % para que salgan» y al pulsarlo baja el % de la fila.
- [ ] Más de 12 reps: «—» y «Sin cálculo con más de 12 reps».
- [ ] Con RPE objetivo 8 y un peso que sale a RPE 10: el RPE en naranja y «pides RPE 8».
- [ ] Cliente nuevo con % y 1RM fijo: la tarjeta enseña el peso del primer día.
- [ ] «Ajustar solo la próxima sesión · Preparar ›» abre Preparar en esa sesión.
- [ ] Preparas 110 kg en Preparar y vuelves al editor: la fila dice «Preparado para la próxima: …» en naranja y la tarjeta dice «Según el programa». Cambias las reps en el editor: la fila vuelve a «Ajustar solo la próxima sesión».
- [ ] En Preparar, con un cliente que no apunta RPE, la caja «Saldrá» ya no sale en rojo tras una subida normal.
- [ ] El RPE objetivo de una fila sube y baja de 1 en 1, en el editor y en Preparar.

## 19. P24-16 — 1RM fijo: cuánto sube, cada cuánto y qué pasa si no cumple

Sale de la simulación del 19-dic (`docs/p24-simulacion.md`, P1 y P2) y de lo
que decidió el usuario: son opciones del entrenador, y por defecto el 1RM **no
cambia**, que es lo clásico (el 1RM vale para el bloque y lo que se mueve es el
%).

### 19.1 La idea

Programar por % tiene dos referencias, y siguen siendo dos:

- **Estimado** (no hay número puesto): la app lo saca de las series. Solo sube
  cuando una serie demuestra más; con series fáciles (75 % × 5) no se mueve, y
  es correcto: una serie con 5 en recámara no dice nada del 1RM. No se toca el
  cálculo (§17.3); solo el texto, que lo diga.
- **Fijo** (el entrenador pone el número): no cambia salvo que él lo cambie o
  elija una regla. Aquí van las opciones nuevas.

Quien quiera «que suba al cumplir» elige Fijo, que arranca en el estimado de
hoy (ya lo hace la hoja, `start`).

### 19.2 La hoja «1RM de referencia», con Fijo

De arriba abajo, bajo el número:

1. **Sube al cumplir** (ya existe): 0 · +2,5 · +5 kg. Por defecto 0 =
   «No cambia».
2. **Como mucho cada** (nuevo, solo si sube): 1 a 8 semanas, por defecto 1.
   `StepField` de enteros.
3. **Si no cumple dos veces seguidas** (nuevo, solo si sube): `Segmented` de
   tres, por defecto el primero.
   - «Nada»: se queda donde está.
   - «Deshace la subida»: resta una subida; nunca baja del número que puso el
     entrenador.
   - «Baja un 10 %»: al escalón más cercano; puede quedar por debajo del
     número puesto.

Con Estimado, el subtítulo pasa a decir que solo sube con series exigentes.

### 19.3 Datos y motor

`oneRm: { kind: 'fixed', kg, setAt, upOnSuccess, upEvery?, onFail? }`.
`upEvery` en semanas (ausente = 1); `onFail`: `'undo' | 'drop'` (ausente =
nada). Sin migración: lo guardado hoy se lee igual que antes.

`chipPct` (`progression.js`), rama `fixed`: sigue sin estado, contando en los
logs. Recorre por fecha los entrenos del ejercicio en modo % desde `setAt`
(hasta `at`) con `ref = kg`:

- cumplido (`sessionMet` con todas las series) → si no hubo subida en el
  periodo de `upEvery × 7` días en curso (contado desde `setAt`), `ref +=
  upOnSuccess`; la racha de fallos vuelve a 0.
- no cumplido (una serie saltada no cuenta, como en §17.3) → racha + 1; al
  llegar a 2: `'undo'` → `ref = max(kg, ref − upOnSuccess)`; `'drop'` → `ref
  × 0,9` al escalón; racha a 0.

Con `upOnSuccess` 0 no se recorre nada: `ref = kg`.

### 19.4 El 1RM fijo, el mismo en todas las sesiones

Comprobado el 19-dic: el 1RM **estimado** ya es uno por ejercicio (sale de
todo el historial del ejercicio, esté en la sesión que esté y sin vincular):
un día ligero y uno pesado en % o en RPE progresan juntos. El **fijo** no: el
número se guarda en el ejercicio de cada sesión.

Arreglo mínimo, sin mover los datos: al guardar el ejercicio en el editor con
1RM fijo, se copia `oneRm` entero (número, `setAt` y regla) a ese mismo
ejercicio en las demás sesiones del programa que estén en % con 1RM fijo. No
toca las que están en estimado ni en otro modo. El traslado al cliente (§17.6)
sigue sin fase.

### 19.5 Cambios

1. `progression.js`: el recorrido de §19.3 en `chipPct` (sustituye a la cuenta
   de semanas con subida).
1b. `store/useStore.js`, donde se guarda el ejercicio (`updateExerciseParams`):
   la copia de §19.4.
2. `ProgressionSheet.jsx` (`OneRmSheet`): los dos controles nuevos, con los
   componentes que ya usa la hoja.
3. `ExerciseEditorInline.jsx`: el subtítulo de la fila del 1RM dice la regla
   entera («125 kg · +2,5 kg cada 3 semanas»).
4. Textos en `es.json` y `en.json` (`exerciseEditor.oneRm`): `every` («Como
   mucho cada»), `weeks_one` / `weeks_other` («{{count}} semana(s)»), `onFail`
   («Si no cumple dos veces seguidas»), `failNone` («Nada»), `failUndo`
   («Deshace la subida»), `failDrop` («Baja un 10 %»), `subFixedEvery`
   («{{kg}} {{unit}} · +{{up}} cada {{count}} semanas»), y `subEst` pasa a «La
   app lo estima de sus series · solo sube con series exigentes».

Hecho el 19-dic. Como quedó: una sesión que ni cumple ni falla (dentro del
rango, o cumplida pasando el freno de RPE) corta la racha de fallos; un periodo
en el que se deshizo la subida no vuelve a subir; el 1RM de la cabecera va al
final de la línea de volumen («3 × 5 · 90 s · 1RM 125 kg»). La cantidad que
sube se sigue pintando en kg aunque el usuario use libras (ya pasaba).

**Tests**: en `progression.test.js`, +2,5 cada 3 semanas (tres semanas
cumplidas → una subida); dos fallos seguidos con `'undo'` (resta una, no baja
del número puesto) y con `'drop'`; un fallo suelto no baja; lo guardado sin
`upEvery` ni `onFail` da lo mismo que hoy. En el simulador
(`store/p24Simulation.test.js`): el caso `P2` deja de ser `it.fails` y pasa a
comprobar lo decidido (estimado con series fáciles no sube; fijo con subida
sí), y la racha de fallos con `'undo'` queda acotada.

**Probar P24-16**

- [ ] En % con 1RM fijo, «Sube al cumplir» en 0: no salen más opciones y el peso no cambia aunque cumpla.
- [ ] Con +2,5 kg «como mucho cada 3 semanas»: tras tres semanas cumpliendo, el 1RM ha subido 2,5, no 7,5.
- [ ] Con «Deshace la subida»: tras dos sesiones seguidas sin cumplir, el 1RM baja una subida y no pasa por debajo del número puesto.
- [ ] Con «Baja un 10 %»: tras dos sesiones seguidas sin cumplir, el peso del día baja alrededor de un 10 %.
- [ ] Un ejercicio en % guardado antes de actualizar propone el mismo peso que antes.
- [ ] Sentadilla en % con 1RM fijo en dos sesiones: cambias el número en una y la otra propone ya con el nuevo.
- [ ] En la cabecera del editor de un ejercicio con peso sale el 1RM tras las series: «1RM 125 kg» si es fijo, «1RM ≈ …» estimado, «1RM ≥ …» si el cliente no apunta RPE.

## 20. P24-17 — Tipos de fila

Maqueta: `docs/mockups/tipos-fila-3.html` (manda en lo visual). Decidido con el
usuario el 19-dic. Al pulsar «+ Añadir fila» se elige qué tipo de fila se
crea; los tipos son **cerrados** (no se combinan sus piezas): menos flexible,
más claro. Por qué filas y no series: dos series top y tres de bajada es una
fila de 2 y otra de 3; una serie top es una fila de una serie.

### 20.1 Los tipos

| Tipo (`type`) | Qué es | Campos de la fila |
|---|---|---|
| ausente = normal | Su propio peso y sus reps, como hasta ahora | series, reps (y % o RPE según el modo) |
| `'prev'` Sobre la fila anterior | El peso sale del que se levantó en la fila anterior, ± un % | series, reps, `from` |
| `'amrap'` Las que salgan | Hasta el fallo, con un mínimo de reps. Su propio peso | series, reps mínimas (y % o RPE) |
| `'drop'` Drop set | Menos peso que la anterior, sin descanso, las que salgan | series, reps mínimas, `from` |
| `'rp'` Descanso-pausa | El mismo peso que la anterior tras un descanso corto, las que salgan | series, reps mínimas, `rest` |

- `from`: % sobre el peso de la fila anterior. `'prev'`: de −50 a +50 de 5 en 5
  (subir vale: escalera ascendente), al crearla −10. `'drop'`: de −50 a −5, al
  crearla −20. `'rp'` no lo guarda: es el mismo peso.
- `rest`: segundos de descanso **antes** de cada serie de la fila. Solo `'rp'`:
  de 5 a 60 de 5 en 5, al crearla 15. `'drop'` es siempre sin descanso.
- En `'amrap'`, `'drop'` y `'rp'` el objetivo es un número (las reps mínimas),
  nunca un rango; se escribe «8+».
- Al crearla: `'prev'` 3 series y las reps de la anterior; `'amrap'` 1 serie y
  las reps de la anterior; `'drop'` 1 × 8+; `'rp'` 2 × 3+.
- La **primera fila** solo puede ser normal o `'amrap'` (las otras tres
  necesitan una fila antes). Si al quitar o reordenar queda primera una fila
  derivada, pasa a normal.
- Solo con medida reps y ejercicios con peso (`weighted`). En tiempo o sin
  peso, la fila «Tipo de fila» no sale.

Sin migración: una fila sin `type` es normal.

### 20.2 Según el modo

- **Progresión**: los cinco. Las filas normales y `'amrap'` llevan su peso con
  la regla, fila a fila, como hoy; las derivadas no tienen regla.
- **RPE**: los cinco. La fila `'amrap'` conserva su RPE: el peso es el de sus
  reps mínimas a ese RPE. Las derivadas no llevan RPE objetivo.
- **% 1RM**: `'prev'` no se ofrece: en la hoja sale **en gris**, sin ejemplo y
  con el motivo en su segunda línea («En % 1RM cada fila ya lleva su %: pon un
  % más bajo o más alto»). `'amrap'` y `'drop'` llevan su propio % (el `from`
  del drop no se usa ni se enseña); `'rp'` usa el peso de la anterior. Al pasar
  un ejercicio a %, sus filas `'prev'` pasan a normales con el % equivalente:
  `pct` de la fila anterior × (1 + `from` / 100), al 2,5 más cercano y acotado
  a 30–100 (80 % y −10 % → 72,5 %).

### 20.3 El peso de una fila derivada

`peso = peso de la fila anterior × (1 + from / 100)`, al escalón más cercano
(`'rp'`: el mismo). «Peso de la fila anterior»:

- **En el Workout**, el mayor peso apuntado en las series hechas de la fila
  anterior en ese entreno; mientras no haya ninguna hecha, el peso propuesto
  de esa fila. Se recalcula al apuntar: es el gris de las casillas de la fila
  derivada, y lo que guarda un ✓ sin escribir.
- **En las vistas previas** (editor, Preparar) y en `chip.rows`, el peso
  propuesto de la fila anterior.

Encadenan: una derivada puede colgar de otra derivada. Sin peso en la
anterior, no hay peso (el cliente lo apunta).

Una función pura, `derivedKgs(rows, kgs, { sets, step })` en `editorRows.js`:
recibe los kg por fila (los del motor) y devuelve los mismos con las filas
derivadas rellenas; con `sets` (las series del entreno en curso, con su `row`)
usa lo levantado. La usan el motor (al final de `getProgression`, sin `sets`)
y el Workout (con `sets`). Lo preparado manda: si la fila derivada tiene un
`kg` preparado, es ese.

### 20.4 Cuándo cuenta como cumplida

En `judgeSets` (`progression.js`), para **todas** las filas:

- `'amrap'`, `'drop'`, `'rp'`: suelo y meta son las reps mínimas.
- Todas las filas cuentan para «¿cumplió?», también las derivadas: si una serie
  de bajada no llega, la fila top no sube.
- **RPE objetivo** (`rx.rpe === 'target'` y la fila con `rpe`): si la serie
  llega a las reps pero el RPE apuntado pasa del objetivo de su fila, la sesión
  es «cumplida pero dura»: no sube y **no cuenta como fallo** (el mismo camino
  que el freno por RPE, `rpeOver`). Sin RPE apuntado se juzga solo por las
  reps.

### 20.5 El 1RM

Una serie de una fila `'amrap'` es al fallo: en `exerciseState` (`oneRm.js`)
cuenta como RPE 10 aunque no se apunte RPE, y su 1RM es **exacto** (`exact`).
Las series de `'drop'` y `'rp'` no entran en el 1RM (van fatigadas). Para eso
el entreno guarda el tipo: `logRx` añade `type`, `from` y `rest` a cada fila.

### 20.6 El editor (`RowsEditor.jsx`, lo usa también Preparar)

Como la maqueta v3:

1. **«+ Añadir fila»** abre una hoja (la que ya usa el editor para sus hojas)
   con los cinco tipos: nombre, una frase y un ejemplo en lima a la derecha. Lo
   que no vale (en %: `'prev'`) sale en gris con su porqué y no se pulsa.
2. **La fila abierta** empieza con una línea «Tipo de fila» a la izquierda y el
   tipo con «›» a la derecha (como una fila de ajustes); pulsarla abre la misma
   hoja con el tipo actual marcado. Debajo, solo los campos del tipo (§20.1).
   Cambiar de tipo conserva las series y pone los valores de creación del resto.
3. **La fila abierta es un bloque**: más aire por encima y por debajo
   (`spacing` del tema) y sus propias esquinas; dentro, el hueco fino de
   siempre entre líneas. Sin rayas.
4. **Todas se pueden cerrar**: pulsar la abierta la cierra (`sel` = −1).
5. **Tabla**: la fila derivada lleva «↳» en lugar del número; las reps se
   escriben «8+» cuando son las que salgan; si alguna fila deriva, columna
   **PESO** con «−10 %», «+5 %», «=» y, detrás, «sin desc.» o «15 s».
6. Con **una sola fila** el editor sigue sin tabla; la línea «Tipo de fila»
   sale arriba de sus campos.

`rowsLine` (`editorRows.js`) escribe las filas así: «2 × 5 / 3 × 5 −10 % / 1 ×
8+ −20 %» (con `'rp'`, «2 × 3+ =»). Es lo que enseñan Programa, el editor de
sesión y la cabecera del Workout.

### 20.7 Cambios en el código

1. `src/utils/rx.js`: `type`, `from` y `rest` viajan con la fila
   (`migrateExConfig`, `resolveRx`, `PATCH_KEYS` para que lo preparado los
   compare, `logRx`).
2. `src/utils/editorRows.js`: `derivedKgs` (§20.3); `rowsLine` y el texto del
   objetivo («8+»).
3. `src/utils/progression.js`: `getProgression` pasa sus `rows` por
   `derivedKgs`; `judgeSets` (§20.4); las filas derivadas no cuentan en
   `chipProg` como filas con regla; en RPE la `'amrap'` calcula como una normal.
4. `src/utils/oneRm.js`: §20.5.
5. `src/utils/setPlan.js` (`planSet`): recibe los kg de hoy por fila; en una
   fila derivada el peso en gris es ese (fuente `'derived'`, pintada como el
   gris de siempre). Lo preparado sigue ganando.
6. `src/components/workout/ExerciseCard.jsx`: calcula `derivedKgs` con las
   series del entreno en curso y se lo pasa a `planSet`. Nada más del Workout:
   rotular las filas es de P24-09.
7. El descanso: donde el Workout arranca el descanso al marcar una serie, si la
   **siguiente** serie es de una fila `'drop'` no arranca; si es `'rp'`, dura
   su `rest`.
8. `src/components/editor/RowsEditor.jsx`: §20.6. `ExerciseEditorInline.jsx` y
   `PrepareExerciseCard.jsx`: lo justo para pasarle el modo y abrir la hoja.
9. Al cambiar el modo a % en el editor: la conversión de §20.2.
10. Textos en `es.json` y `en.json` (`exerciseEditor.rows`): `type` («Tipo de
    fila»), `addTitle` («Añadir fila»), y por tipo nombre, frase y ejemplo:
    `tNormal` / `dNormal` («Su propio peso y sus reps.»), `tPrev` («Sobre la
    fila anterior») / `dPrev` («El peso sale del que se levantó en la fila
    anterior, más o menos un %.»), `tAmrap` («Las que salgan») / `dAmrap`
    («Hasta el fallo, con un mínimo. Actualiza el 1RM.»), `tDrop` («Drop set»)
    / `dDrop` («Menos peso, sin descanso, las que salgan.»), `tRp`
    («Descanso-pausa») / `dRp` («El mismo peso tras un descanso corto, las que
    salgan.»), `offPct` («En % 1RM cada fila ya lleva su %: pon un % más bajo o
    más alto.»), `offFirst` («Necesita una fila antes.»), `fieldFrom` («Peso
    sobre la anterior»), `same` («el mismo»), `fieldMin` («Reps mínimas»),
    `fieldRestBefore` («Descanso antes»), `colWeight` («Peso»), `noRest` («sin
    desc.»).

**Tests**: `derivedKgs` (−10 %, +5 %, el mismo, encadenada, sin peso en la
anterior, con `sets` usa lo levantado, lo preparado gana); `judgeSets` con
«8+» (mínimo), una bajada que no llega impide subir, RPE por encima del
objetivo = no sube y no es fallo, sin RPE apuntado se juzga por reps;
`exerciseState` con una serie `'amrap'` sin RPE es exacta y las de `'drop'` y
`'rp'` no cuentan; `rowsLine`; `planSet` en fila derivada; `resolveRx` y
`logRx` conservan `type`, `from`, `rest`; lo preparado se descarta si cambia
el tipo de una fila del programa; la conversión al pasar a %. En el simulador
(`store/p24Simulation.test.js`): un ejercicio con top + bajada y otro con
«las que salgan», con sus invariantes (el peso de la derivada sale del
levantado; el 1RM con AMRAP sube sin RPE apuntado).

Hecho el 19-dic, sin probar en dispositivo. Como quedó y lo que falta:

- La hoja de tipos vive dentro de `RowsEditor` (prop `typed`), así Preparar la
  tiene igual. En la primera fila los tipos derivados salen en gris con
  «Necesita una fila antes».
- «Peso sobre la anterior» con 0 se ve «0 %» en el − / + (no «el mismo»); la
  tabla y `rowsLine` escriben «=».
- **Flecos**: el descanso mira las filas del programa, no las de lo preparado;
  una serie de fila derivada con las reps escritas, sin peso y sin ✓ guarda el
  peso de la última vez (`saveSession` rellena sin los kg derivados); el peso
  pedido que guarda el entreno para una fila derivada es el propuesto, no el
  que sale de lo levantado; en modo RPE hace falta alguna serie con RPE
  apuntado para calcular, aunque «las que salgan» ya actualice el 1RM; la
  cabecera del Workout no enseña «8+» ni «−10 %» (P24-09).

**Probar P24-17**

- [ ] «+ Añadir fila» abre la hoja con los cinco tipos; elegir uno crea la fila ya configurada.
- [ ] La fila abierta empieza con «Tipo de fila · … ›»; al pulsarla se cambia el tipo y solo salen los campos de ese tipo.
- [ ] La fila abierta se ve como un bloque separado de las demás; al pulsarla se cierra y pueden quedar todas cerradas.
- [ ] En % 1RM, «Sobre la fila anterior» sale en gris con su explicación y no se puede elegir.
- [ ] 2 × 5 y debajo 3 × 5 «sobre la anterior» −10 %: en el Workout haces la primera fila con 100 kg y las casillas de la segunda proponen 90; si la haces con 105, proponen 95 (o el escalón más cercano).
- [ ] Con +5 % (escalera ascendente) la segunda fila propone más peso que la primera.
- [ ] Una fila «las que salgan» 1 × 5+: con 5 o más reps cuenta como cumplida, y el 1RM de la cabecera del editor deja de llevar «≥» aunque no se apunte RPE.
- [ ] Drop set: al marcar la serie anterior no arranca el descanso. Descanso-pausa: el descanso dura lo que diga la fila.
- [ ] Con RPE objetivo 8, llegas a las reps pero apuntas RPE 9: la próxima vez no sube y tampoco baja.
- [ ] Programa y el editor de sesión enseñan «2 × 5 / 3 × 5 −10 % / 1 × 8+ −20 %».
- [ ] En Preparar se puede cambiar el tipo de una fila igual que en el editor.

### 20.8 P24-18 — Quitar el dropset antiguo

El drop set pasa a ser una fila (§20.1), así que se quita el interruptor
«Dropset en la última serie» y lo que cuelga de él. Sin migrar a filas: no hay
usuarios reales (decidido el 19-dic).

- Fuera: `exConfig.dropset` (editor: estado, interruptor y su resumen;
  `ProgramDetailScreen`: la línea del dropset), el bloque de drops y «Añadir
  drop» de `ExerciseCard.jsx`, `addDropToLastSet` y las demás acciones de
  drops de `useStore.js`, y la condición de drops de `isExerciseDone`
  (`exerciseStatus.js`, `activeSession.js`). Sus textos se quedan en los
  locales si los usa `DocsScreen`; el término del glosario se reescribe para
  decir que es un tipo de fila.
- Se queda: **leer** los `drops` de entrenos ya guardados (`sessionRecap.js`,
  `trainingLoad.js`, historial), para que un entreno viejo se siga viendo.
- Ojo con la carga: un drop set por filas cuenta como series normales en
  `trainingLoad` (antes, un dropset contaba como una sola serie). Es lo
  querido: son series hechas.

Hecho el 19-dic, sin probar en dispositivo. Un `dropset` ya guardado en una
sesión queda como dato muerto: nadie lo lee ni lo escribe.

**Probar P24-18**

- [ ] En el editor de ejercicio ya no sale «Dropset en la última serie».
- [ ] En el Workout, al acabar la última serie ya no sale el bloque de drops ni «Añadir drop».
- [ ] Un entreno antiguo con drops se sigue viendo bien en el historial y en el resumen.
