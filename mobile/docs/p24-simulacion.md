# P24 · Simulador de clientes: informe (19-dic-2026)

Simulador: `mobile/store/p24Simulation.test.js`, en la rama `claude/p24-master-3dafb3`, sin commit.
Suite entera (`npx vitest run`): **2780 en verde + 7 «expected fail»** (los casos mínimos de abajo), 102 archivos, y el mismo «Unhandled error» de `builderProgram.test.js` que ya salía. El simulador tarda unos 6 s, es determinista (dos pasadas dan lo mismo) y no tiene errores de ESLint.
`P24_SIM_REPORT=<archivo>` escribe las distribuciones; `P24_WORST=N` (y `P24_PROF=perfil`) añade las N peores series sesión a sesión; `P24_DUMP=<archivo>` vuelca, para cada invariante que falla, el primer caso con su `exConfig`, lo preparado y las últimas veces.

No se ha tocado nada de `mobile/src` ni de `useStore.js`.

## 1. Qué se ha simulado

- **3 semillas × 10 clientes = 30 clientes**, cada uno con 16 a 30 semanas y un programa de 2 o 3 sesiones, de 8 a 10 ejercicios. En total: **1294 entrenos, 5372 ejercicios entrenados y 17 279 series**.
- **Perfiles**: honesto (×2 por semilla), nunca apunta RPE, lo apunta a veces, conservador (para 2 reps antes y apunta un RPE 1 punto más bajo), se pasa (35 % de las veces pone un escalón más), irregular (se salta un 20 % de las sesiones y un 15 % de las series, tiene un parón de 5-6 semanas y a veces solo marca ✓), nuevo (empieza entre 4 y 7 semanas tarde) y sin app (×2: apunta el entrenador). Todos empiezan sin historial.
- **Con app frente a sin app**: en los clientes con app (la mitad de los que no son «sin app»), su móvil se emula en el mismo store. Su `workoutLog` y su `clientSync.pendingOverrides` reciben lo enviado con `stampForSend` y se filtran con `dropConsumed(…, { requireSent: false })`, como hace `checkAndPullProgramUpdates`. El entrenador baja el historial con `dropConsumed`, como `downloadClientHistory`. Los clientes sin app van por `startSession(tid, { forClient })`.
- **Camino real del store**: `createClient`, `createProgramForClient`, `addExercise`, `updateExerciseParams` (que vincula y propaga), `setOverrideTarget` con `patchRows(next, base)` (lo mismo que escribe `PrepareExerciseCard`), `startSession`, `updateSetField` y `saveSession`. El reloj es falso (`vi.setSystemTime`).
- **Las tres pantallas se replican sin React**:
  - Workout: `ExerciseCard` ~146-171 (`resolveRx` con el parche, `progressionChip` con las filas del parche, `planSet`).
  - Editor: `ExerciseEditorInline` ~399-407 (`progressionChip` sin parche y `nextKgs`).
  - Preparar: `PrepareExerciseCard` ~46-68 (`cleanRows`, `nextKgs` y los pins).
- **Atleta**:
  - Un 1RM verdadero por ejercicio, que sube un 0,6 %/sesión (cada vez menos) y baja un 1,5 % por semana de parón a partir de la semana y media.
  - Las reps salen de Epley inverso, con un 2,5 % de fatiga por serie y un ±3 % de ruido por día y por serie. El RPE real es `10 − (reps posibles − hechas)`.
  - Modelos aparte para peso corporal (reps), tiempo, tiempo con peso y asistido (la carga es 80 kg menos la ayuda).
  - Sigue el peso de cada fila del motor (`chip.rows[i].kg`), o lo preparado. Si no hay nada, el gris de la última vez. Sin ninguno de los dos, estima él.
- **18 escenarios de ejercicio**, sin etapas:
  - Progresión por peso: reps fijas «Todas»; rango «La mayoría»; 2 sesiones seguidas; 3 seguidas con «No baja»; freno por RPE 8; 2×8 + 2×5 + 1×3; incremento del 5 % con escalón 1,25; escalón 5.
  - RPE objetivo en Progresión.
  - Por reps (peso corporal), por tiempo, tiempo con peso y asistido.
  - % 1RM: estimado, y fijo con subida de 0, +2,5 y +5 (uno de ellos con dos filas).
  - Modo RPE.
  - El mismo press banca en dos sesiones: sin vincular, con otra programación (3×8–12 y 4×5), o vinculado.
- **Acciones del entrenador**, la víspera y al azar:
  - Preparar: solo un peso 74, otras reps 39, una fila de más 36 y de menos 33, preparar y luego cambiar el programa 39, nota 33, sustituto 48.
  - Cambiar el programa: reps 41, series 9, una fila más 5 y una menos 12, modo 8, % o RPE 12, descarga de una sesión 6.
  - Se descartó lo preparado en 34 entrenos.
  - 178 ejercicios salieron con `source: 'prepared'` y 5194 con `'program'`.
- **Invariantes comprobadas**, con su número de comprobaciones:
  - I1, números sanos: 5512 (finitos, ≥ 0 y múltiplos del escalón; `perSet` enteros y que suman la meta).
  - I2/I3, progresión por peso: un oráculo propio sacado de la spec, distinto del motor:
    - qué sesiones tienen el objetivo de hoy (§17.1) y el «changed» (74 casos);
    - si sube cuando cumple, y exactamente el incremento por fila (1237);
    - que no suba sin cumplir (1787) y la racha de «N seguidas» (119);
    - que solo baje por las reglas, nunca más del −10 % y nunca con «No baja» (573).
  - I4, %: la referencia estimada como el mayor entre el 1RM de 4 semanas y el `ref` del último entreno sin fallo (244); que no decaiga sin fallar (207); el 1RM fijo con una subida por semana (790); peso el primer día con el fijo (1034).
  - I5, RPE: `kgForRpe(workingE1rm)` por fila (220); sin RPE, mantiene (81).
  - I6, lo guardado: `rx.rows[i].kg` igual a lo propuesto (6259); la `row` de cada serie (17 279); `source` (5372); `rx.ref` (1219); `rx.goal` (493); lo preparado gastado (292); lo descartado sin aplicar (34).
  - I7, coherencia entre pantallas: editor contra Workout (6050); Preparar contra Workout (5512); cada sesión sin vincular sigue su propia última vez (4753); los vinculados tienen la misma programación (702).
  - I8: `sessionMet` con la regla de hoy da lo mismo que decide el motor (2781); `sessionMet`, `getPillVariant` y `formatDone` no lanzan con ningún entreno.
  - I9: estadística de salud.

**Resultado**:

- Coherencia entre pantallas, lo guardado en el log, la cola de lo preparado y su consumo, el motor por % y por RPE, «changed», las bajadas por las reglas y los números sanos: **sin ningún fallo** en todas las comprobaciones.
- Lo que falla está en la lista de abajo.
- La simulación principal queda en verde con esas cuatro invariantes acotadas (`KNOWN`): las cuenta, pero no rompen la suite.

## 2. Lo que queda SIN cubrir, y por qué

- **Etapas**: `stageDelta`, `applyRx`, `derivedFrom` y los pesos de la nueva etapa (pedido: sin etapas). La descarga se activó a mano con `deload: true` en el ejercicio.
- **Sincronización real**: `_send`, `checkAndPullProgramUpdates`, `downloadClientHistory` y `mergeClientLog` necesitan red o Supabase. Se emulan con las mismas funciones puras que usan esas acciones (`stampForSend`, `migrateOverrides`, `dropConsumed`), pero no a través de las acciones del store. El programa no viaja: se comparte el mismo store.
- **El Workout por filas (P24-09, pendiente)**:
  - el atleta usa `chip.rows[i].kg` en cada fila, como si P24-09 estuviera hecho;
  - hoy la tarjeta solo enseña el chip de la primera fila, y el gris de cada serie es lo de la última vez (`planSet`).
  - No se han comprobado los textos (`t` es la identidad) ni `NextPreview` y las cajas `nextCheck`/`atLeast`, más allá de los kilos.
- **Ajustar entre series** (`betweenSetsKg`): no tiene UI, no se simula.
- **Sustituto**: el Workout aún no sustituye (§16.11). Solo se comprueba que no se aplica ni marca `prepared`.
- **Sin cubrir**: sesiones libres y ad hoc, calentamiento, superseries, dropset, variantes, bloques, libras, cambiar el escalón a mitad, `up: 'none'`, `goalFloor` y la migración de logs viejos.
- **Apuntar tarde** (`loggedAt` en el pasado): solo en un caso mínimo (A4), no en la simulación.
- Los ids (`generateId`) usan `Math.random` de la app. No cambian ningún resultado: dos pasadas dan las mismas cifras.

## 3. Anomalías, por gravedad

Cada una tiene su caso mínimo en el mismo archivo (`describe('P24 · casos mínimos del simulador')`) como `it.fails`. Se ha comprobado que cada uno falla en la aserción indicada y no antes.

### A1 · Preparar «+ Añadir fila» (o más series): el Workout no enseña esas series. Fallo seguro, grave

- **Qué pasa**: Preparar escribe filas enteras con `sets` (P24-08/13), pero `startSession` (`useStore.js:2562`) y `syncSessionSets` (`:2622`) crean las casillas con `exSets(ex)` **de la plantilla**. El parche cuenta para juzgar y se guarda en `rx` (`saveSession` ~3069-3096), pero el cliente no ve las series nuevas.
- **Consecuencias**:
  - la sesión se guarda con 2 filas y solo las series de la 1.ª;
  - el motor la juzga como «no cumplió» (faltan series), así que el peso no sube aunque el cliente hiciera todo lo que se le enseñó;
  - en Reps y Tiempo, `perSet` trae más series que casillas.
  - Con «una fila de menos» pasa al revés: salen casillas de más, que se guardan en la última fila.
- **En la simulación**: 36 veces.
- **Caso mínimo**: sentadilla 3×5. `setOverrideTarget(cid, tid, 'squat_barbell', patchRows([{sets:3,target:5},{sets:2,target:3}], base))`, y luego `startSession(tid, { forClient })`: `setsState.squat_barbell` tiene 3 casillas; debería tener 5.
- **Spec**: §10 («el parche gana en lo que fija») y §12 («+ Añadir fila»). La nota §16.11 ya decía que el Workout no lo enseñaba «porque ninguna UI lo escribe», pero desde P24-08 Preparar sí lo escribe.
- **Dónde**: `useStore.js:2562` y `:2622`. Deberían usar las filas de `resolveRx(ex, def, { patch })` de la cabeza de la cola que vale.

### A2 · «La mayoría» se cuenta con las series de HOY y se aplica a la sesión anterior. Probable fallo

- **Qué pasa**: `resolveProgressionConfig` calcula `need = floor(series/2)+1` con las series del ejercicio actual (`progression.js:148-154`). `judgeSets` aplica ese `need` a la última sesión, que puede tener otras series (`:292`). `sessionMet` del mismo entreno usa el `need` que guardó el log, así que **`sessionMet` y el motor dicen cosas distintas** (§9.5: «nadie copia el juicio»).
- **Caso mínimo**: 3×8 con «La mayoría» y escalón 5. Última vez 135×8, 135×8, 135×7, que según `sessionMet` cumplió (2 de 3). El programa pasa a 4×8 (cambiar las series no cambia el objetivo, §17.1). Hoy da `reason: 'fail'` y se queda en 135; debería subir a 140. Al revés: de 6 series a 3, sube con 2 de 6 cumplidas.
- **En la simulación**: 4 veces, todas tras una fila preparada o un cambio de series.
- **Spec**: §2.4 y P18 §3.1 («2 de 3, 3 de 4»). §16.10 dice que se juzga «con la regla de HOY», pero la regla es «La mayoría», no un número. Es dudoso solo si la intención era esa.
- **Dónde**: `progression.js:152` y `judgeSets` (:292). El `need` debería salir de las filas del log (`rowsOfRx`) cuando no hay uno guardado a mano.

### A3 · Lo que el entrenador edita después de que el cliente entrenara se borra al bajar el historial. Fallo seguro (es el «sin reproducir» de p24-estado §4)

- **Qué pasa**: cabeza enviada (`sentAt` t1) → el cliente la gasta en t2 → el entrenador la edita en t3 para la siguiente (`updatedAt` t3 > `sentAt`) → baja el historial **antes de reenviar**. `dropConsumed` (`sessionOverride.js:129-136`, llamado en `useStore.js:4848`) solo mira `sentAt`, ve un entreno posterior y quita la cabeza con lo editado. `stampForSend` sí mira `updatedAt > sentAt`; `dropConsumed` no.
- **Caso mínimo**: el test A3. `headOf(left[tid])` es `undefined`; debería conservar el parche con `kg: 105`.
- **Dónde**: `dropConsumed` y `overrideStatus`. No debería gastar una cabeza con `updatedAt > sentAt`.

### A4 · Apuntar tarde: el Workout enseña lo preparado y `saveSession` lo ignora. Fallo seguro, poco frecuente

- **Qué pasa**:
  1. El entrenador prepara el día 5.
  2. Apunta una sesión del día 2 de un cliente sin app (`startSession(tid, { forClient, loggedAt: día 2 })`).
  3. El Workout coge la cabeza sin mirar la fecha (`WorkoutScreen.jsx:317-318`) y la pinta en azul.
  4. `saveSession` (`useStore.js:3045`) la descarta, porque `savedAt < createdAt`.

  Se guarda `source: 'program'`, `rx.rows[0].kg` sin el peso preparado (`undefined` en el caso) y la cabeza no se gasta: vuelve en la siguiente.
- **Caso mínimo**: el test A4.
- **Spec**: §10, consumo: «el primer entreno con fecha ≥ `sentAt`/`createdAt`».
- **Dónde**: `WorkoutScreen.jsx:318` debería aplicar el mismo filtro de fecha. El chip del Workout usa además `at` = la hora de abrir y no `loggedAt`.

### A5 · Descarga con varias filas: la fila 1 pide el peso de la fila más pesada. Fallo seguro

- **Qué pasa**: en `getProgression` (`progression.js:673-681`), `suggestedWeight` y `rows[0]` toman `maxW`, el mayor peso de **todas** las series. Con 2×8 a 80, 2×5 a 90 y 1×3 a 95, la descarga propone [95, 90, 95]; debería ser [80, 90, 95]: «mantener» cada fila. `saveSession` lo guarda así en `rx.rows[0].kg`.
- **En la simulación**: 1 vez (6 comprobaciones; hay pocas descargas).
- **Caso mínimo**: el test A5.
- **Spec**: §9.1 («cada fila desde su propio peso») y P24-12.
- **Dónde**: `progression.js:674-680`: la fila 1 debería usar `maxes[0]`.

### A6 · En % con varias filas, la flecha del chip compara la fila 1 con la más pesada. Fallo seguro, de presentación

- **Qué pasa**: `chipPct` (`progression.js:582-584`) calcula `type` con `lastW`, el mayor peso de todas las series, frente a la fila 1 de hoy. Con 3×5 al 80 % y 1×3 al 85 % (1RM fijo), la fila 1 sube de 95 a 97,5 y el chip dice `down` ⬇.
- **El mismo cálculo en la tarjeta**: `ExerciseCard.jsx:434-443` (`progDelta = siguiente − max(todas las series)`). En Progresión con filas el `type` es correcto, pero el delta saldría «−12,5» al subir 2,5 la fila 1 (no comprobado en pantalla).
- **En la simulación**: 203 de 541 comprobaciones.
- **Caso mínimo**: el test A6.
- **Spec**: P24-14 («la cabecera enseña todas las filas») y P24-09 (pendiente).
- **Dónde**: `progression.js:582` y `ExerciseCard.jsx:435`: deberían comparar la fila 1 con la fila 1 (`row === 0`).

### P2 · % 1RM estimado: con porcentajes normales, el 1RM no puede subir nunca. Decisión de producto, pero importante

- **Qué pasa**: `epley1RM` cuenta un RPE por debajo de 5 como 5 y tope de 12 reps (`oneRm.js:28-32`). Así, una serie al p % con r reps estima como mucho p·(1 + (r+5)/30) del 1RM de referencia:
  - con 3×5 al 75 % sale exactamente 1,00;
  - con 8 reps hasta el 70 %, o con 3 reps hasta el 79 %, ni eso.

  Como la referencia solo baja al fallar (§17.3), se queda congelada: el cliente que cumple, apunta su RPE y se hace más fuerte **repite el mismo peso para siempre**. La única salida es hacer más reps de las pedidas.
- **En la simulación**, sesiones seguidas con el mismo peso en %: mediana de 11 a 17 según el perfil (honesto 11, máximo 17; sin app, máximo 21). En Progresión, el honesto tiene una mediana de 3. Peso propuesto entre el máximo posible: % honesto p10 de 0,75 frente a 0,88 en Progresión.
- **Caso mínimo**: el test P2. Con 1RM 100 y 3×5 al 75 % apuntado a RPE 5 durante 12 semanas, el peso sale 75 las 12.
- **Spec**: §11.2, «Estimado: sube solo con lo que apunta» (no se cumple en submáximo). Decidir: AMRAP en la última serie, permitir RPE < 5 en el % o un paso fijo cuando se cumple.

### P1 · 1RM fijo con subida: si deja de cumplir, falla para siempre. Decisión de producto

- **Qué pasa**: con 1RM fijo y «+5 kg al cumplir» (press de empuje, 4×3 al 82,5 %), el 1RM sube cada semana más deprisa que la fuerza. El cliente honesto acaba fallando **10 sesiones seguidas** con el mismo peso: el fijo nunca baja, como dice la spec («Solo cambia si lo cambias tú»). El −10 % solo existe en Progresión.
- **Propuesta**: un aviso al entrenador tras N fallos («el training max se ha quedado alto»), o una bajada opcional.

### Observaciones (no son fallos del código)

- **RPE sin RPE apuntado**: mantiene para siempre (spec §9.3). El perfil «nunca apunta RPE» en modo RPE se queda en un peso de media al 77 % de su máximo, hasta 23 sesiones seguidas. Nada le empuja a apuntarlo, salvo el texto.
- **RPE objetivo = el de la serie más fácil**: el peso sale del mejor 1RM de 4 semanas, que suele ser la primera serie. Con fatiga, la 3.ª serie de un 3×6 @8 sale a RPE 10 y falla en un 20-50 % de las sesiones. Es lo que vendría a arreglar «Ajustar entre series», que no tiene UI. Depende del modelo de fatiga del simulador (2,5 %/serie).
- **El que solo marca ✓**: guarda el gris, que es lo de la última vez (P18 §5, decidido), así que no sube aunque el chip diga «sube».
- **La fila toma el peso de su serie más pesada** (§9.1): una serie de tanteo más pesada y fallada marca la referencia de la fila; el que se pasa sube y baja alrededor de ella.
- **Salud**:
  - el honesto en Progresión por peso sigue a su 1RM (peso propuesto entre el máximo para las reps mínimas: p10 0,88, p50 0,93, p90 0,98);
  - racha máxima de sesiones falladas: mediana 2, máximo 10 (la de 10 es el caso P1);
  - cambios de dirección en las últimas 12 sesiones: mediana 1 y p90 4. No hay oscilación indefinida.
  - El patrón de diente de sierra es el de la progresión lineal: sube hasta fallar y luego viene el −10 %.
  - El que se pasa falla en Progresión un 61 % de las sesiones, pero el motor lo frena (bigFail o −10 %); nunca encadena subidas.

## 4. Lo que no he podido comprobar

- Ninguna pantalla real: los cálculos se replican llamando a las mismas utilidades que los componentes, así que un fallo de cableado dentro de un componente (props, `useMemo` con dependencias equivocadas…) no se vería.
- La sincronización con Supabase (la emulación usa las funciones puras de las acciones).
- El delta de A6 en la tarjeta del Workout: se ha deducido leyendo `ExerciseCard.jsx:434-443`, sin renderizar.
