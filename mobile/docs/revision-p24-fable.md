# Revisión crítica de P24 «programar por filas» (18-dic-2026)

Solo lectura sobre `claude/p24-programar-por-filas-485590` (base `69334034` + lo no commiteado del 18-dic). Los casos marcados **[test]** se ejecutaron con tests temporales fuera del repo, ya borrados; los marcados **[leído]** salen de leer el código y no se ejecutaron.

## Resumen

1. **La forma de los datos es buena y hay que quedársela**: filas, `mode`, `rx` en el log y parche con la misma forma cubren lo que hace un entrenador. No propongo otra forma, sino tres recortes (§2).
2. **Fallo principal**: tras cambiar reps (editor, etapa o un preparado suelto) el motor suma +2,5 a un peso que era de otras reps. De 3×5 con 100 kg a 3×8–12 propone 102,5, que la propia app marca como «no salen, −4 reps» **[test]**.
3. **Programar por % con 1RM estimado decae solo**: sin RPE, el 80 % pasa de 97,5 a 70 kg en 16 semanas cumpliendo todo; con RPE 8, de 97,5 a 92,5 **[test]**.
4. **El log solo guarda el peso pedido de la fila 0**; la spec pide el de cada fila **[test]**.
5. **Las píldoras del historial juzgan todas las series contra la fila 0**: en 2×8 + 2×5, las series de 5 salen como «a medias» **[test]**.
6. **El editor y Preparar leen el parche de dos maneras** y recomiendan pesos distintos **[leído]**. Se arregla solo si el editor pasa a vista previa (maqueta `proxima-sesion-6`).
7. **1RM fijo**: sin historial el Workout da peso y el editor y Preparar no **[test + leído]**; y sube por cada entreno del ejercicio (125 → 135 en dos semanas con dos sesiones) **[test]**.
8. **El motor sigue hablando el idioma viejo por dentro** (`type: double/effort`) con cuatro traductores de ida y vuelta. Es la deuda que más estorbará a lo siguiente.
9. **Decisión pendiente**: ni +2,5 ni traducir en silencio. Mantener el peso y avisar cuando lo cambia el entrenador a mano; traducir por el 1RM, a la vista, cuando lo cambia una etapa (§4).

---

## 1. Qué está mal

Ordenado por gravedad. Rutas relativas a `mobile/`.

### 1.1 Cambiar reps: +2,5 sobre un peso de otras reps (alto) [test]

`src/utils/progression.js:494-510` (`decideDouble`): juzga la última vez contra su `rx` (bien) y, si cumplió, suma el incremento a `cur.w` sin mirar si el objetivo de hoy es el mismo.

| Caso | Propone | Lo que dice `nextCheck` de ese peso |
|---|---|---|
| 3×5 con 100 kg cumplido → hoy 3×8–12 | 102,5 (`up`) | 88 % del 1RM, **−4 reps**, «bajar a 90» |
| 3×12 con 60 kg cumplido → hoy 4×5 | 62,5 (`up`) | 74 % del 1RM, 5 en recámara, RPE 5 |
| Programa 3×8–12 en 90 kg; el entrenador prepara un día suelto 3×5 con 110 y se cumple | 112,5 para 8–12 | — |

El tercero es el peor porque no lo provoca un cambio de programa, sino usar Preparar como está pensado. Y no se corrige solo: tras fallar con 112,5 (4, 3, 3 reps) el motor propone **110**, no 100, porque `progression.js:517` aplica «nunca por debajo de lo recién completado» (T12 §3.4) y 110 se completó… a 5 reps. Son varias sesiones fallidas hasta volver a un peso razonable.

La spec lo recoge como decidido (§8.3: «propone 82,5, cumplió → +2,5»). Es coherente con la spec y malo para el cliente. Ver §4.

### 1.2 % con 1RM estimado: la referencia se hunde (alto) [test]

`src/utils/oneRm.js:113-119` + `progression.js:599`. El 1RM es el mejor Epley de las últimas 4 semanas. En modo % el cliente hace series submáximas a propósito, así que cuando el test inicial sale de la ventana, el «mejor» es una serie al 80 %, que da un 1RM menor. Y se repite cada 4 semanas.

Caso: test 100×5 @8 (1RM 123,3), programa 3×5 al 80 %, una sesión por semana, cumpliendo siempre:

| RPE que apunta | Peso propuesto, semanas 1 → 16 |
|---|---|
| ninguno | 97,5 · 97,5 · 97,5 · 90 · 90 · 90 · 85 · … · **70** |
| 8 | 97,5 → 95 → **92,5** (se estabiliza) |
| 9 | 97,5 → 92,5 → 90 → 87,5 → 85 → **82,5** |

Solo sube si apunta RPE por debajo de ~7,5. La spec dice «en % el RPE siempre se apunta», pero nada obliga a rellenarlo, y con un RPE 8 honesto también baja.

Arreglo corto: en `chipPct` con `est`, la referencia no baja por antigüedad. Si el log guarda la referencia usada (§2.2), es `max(1RM de la ventana, referencia del último entreno en % que se cumplió)`; solo baja cuando falla. Sin tocar Progreso, que sigue enseñando el 1RM de 4 semanas.

### 1.3 El log solo guarda el peso pedido de la fila 0 (medio) [test]

`src/utils/rx.js:261` (`logRx`) y `store/useStore.js:3092` (`kg = rx.prepared?.[0]?.kg || chip?.suggestedWeight`). El motor calcula un peso por fila (`chip.rows`), pero al guardar solo viaja el primero:

```
chip.rows  → [{ kg: 82.5 }, { kg: 102.5 }]
rx del log → [{ sets: 2, target: 8, kg: 82.5 }, { sets: 2, target: 5 }]
```

La spec §4.4 y §8.1 piden `rows[i].kg`. Sin eso no hay «pedido frente a hecho» por fila (el feed Hoy del entrenador), y en % no queda rastro de qué peso salió ese día.

### 1.4 Píldoras del historial contra la fila 0 (medio) [test]

`src/utils/setDisplay.js:66` (`getPillVariant`) lee `exConfig.rows[0].target` para todas las series, aunque cada serie trae su `row`. En un entreno 2×8 + 2×5 cumplido, las dos series de 5 salen `partial`. Lo usan `SessionCard.jsx:181` y `ExerciseDetail.jsx:455`. Arreglo de una línea: `rows[s.row ?? 0]`.

### 1.5 Editor y Preparar: el mismo parche, leído dos veces (medio) [leído]

- `src/components/editor/ExerciseEditorInline.jsx:406`: `prepared = prepRows?.length === rows.length ? prepRows : null`. Es una copia de la regla de `resolveRx` (`rx.js:213`) que **ignora `programRows`**. Si Preparar añadió una fila, el editor da lo preparado por descartado y Preparar no.
- `ExerciseEditorInline.jsx:411-415` (`pinKg`): en ese caso escribe `rows.map(() => ({}))` encima y borra la fila que añadió Preparar, sin avisar.
- Lo recomendado: el editor lo calcula con el borrador del programa (`:401`), Preparar con las filas ya parcheadas (`src/components/PrepareExerciseCard.jsx:60`). Si lo preparado cambia el % de una fila (80 → 85), cada pantalla enseña un «recomendado» distinto, y «peso igual a lo recomendado = sin fijar» guarda cosas distintas según dónde se toque. Incumple la casilla de P24-08 «lo cambiado aquí sale igual en el editor, y al revés».

Con la decisión del 18-dic (el editor solo enseña «Saldrá…» y lo de una sesión va a Preparar) el editor deja de escribir el parche y esto desaparece. Es un argumento más a favor de esa decisión: que la vista previa lea `resolveRx(…, { patch })` y nada más.

### 1.6 1RM fijo sin historial: el Workout da peso, el editor y Preparar no (medio) [test + leído]

`getProgression` con `oneRm: { kind: 'fixed', kg: 125 }` y sin entrenos devuelve 100 kg (80 %) **[test]**. Pero el editor (`ExerciseEditorInline.jsx:402`) y Preparar (`PrepareExerciseCard.jsx:61`) solo llaman al motor si `refs.length`, así que al cliente nuevo le enseñan «Aún no ha hecho este ejercicio» y Próximo peso «—». Es justo el caso para el que existe el 1RM fijo: cliente nuevo con un test hecho.

### 1.7 1RM fijo: sube por entreno del ejercicio, en cualquier sesión (medio, a decidir) [test]

`progression.js:594-597` cuenta todos los entrenos en % del `exerciseId` desde `setAt`. Con sentadilla en dos sesiones (pesada y ligera), 125 pasa a **135 en dos semanas** con «+2,5 al cumplir». Un training max sube por ciclo, no por sesión. Además:

- quien llama sin `logs` no cuenta nada (da 125): hoy todos los llamadores pasan `logs`, pero es una trampa;
- borrar o corregir un entreno antiguo cambia el 1RM de hoy;
- cada sesión cuenta su propio `oneRm` desde su `setAt`: la pesada y la ligera pueden ir con 1RM distintos.

Lo mínimo: contar como mucho una subida por semana natural. Lo limpio: que el 1RM fijo viva en un sitio por ejercicio y cliente, no en cada `exConfig`.

### 1.8 El motor habla dos idiomas (medio, deuda) [leído]

La forma nueva guarda `mode` + `progression.up`. El motor sigue decidiendo con `type: 'double' | 'effort' | 'reps'…`:

- `rx.js:44-64` (`legacyProg`, `legacyView`) convierte lo nuevo a lo viejo en cada lectura;
- `progression.js:155-204` resuelve sobre lo viejo;
- `rx.js:252` (`UP_OF_TYPE`) vuelve a convertir `type` → `up` para guardarlo en el log;
- `newProg` hace el camino contrario al escribir.

Son cuatro traductores para un dato. Consecuencias que ya se ven:

- `mode: 'pct'` no existe en el idioma viejo, así que `getProgression` lo desvía antes que nada (`progression.js:685`), **antes de la descarga** (`:703`): en % una etapa de descarga no enseña el chip de descarga y el peso puede subir si subió el 1RM **[test: mismo peso, 105, con y sin descarga]**.
- El log guarda `evaluation` pero el motor juzga con la de hoy (`:448`); la spec §8.3 dice «se miden con los objetivos de ese entreno» y §16.10 lo matiza. Está decidido, pero entonces `evaluation` en el log solo sirve a `sessionMet` sin argumentos: dos respuestas posibles a «¿cumplió?» para el mismo entreno.

### 1.9 Lectores que pasan por `resolveRx` pero leen solo la fila 0 (medio) [leído]

`resolveRx` devuelve agregados «de hoy» (`sets`, `minReps`, `maxReps` = la primera fila, `rx.js:223-246`) para no tocar a los lectores. Con varias filas o con %, esos lectores mienten sin fallar:

- `src/screens/ProgramDetailScreen.jsx:48-60` y `src/screens/SessionEditorScreen.jsx:74-80`: 2×8 + 2×5 sale «4 × 8»; en % no sale el %.
- `progressionRule` (`progression.js:802`), `TemplateCarousel.jsx:139`, `prescription.js`.
- El descanso tiene tres valores por defecto: `null` (`ProgramDetailScreen:60`), `90` (`SessionEditorScreen:80`) y `resolveRx.restSec`. Los dos primeros se saltan `resolveRx` con su propia cadena `??`.

Ya existe `rowsLine` (`src/utils/editorRows.js:60`), que lo escribe bien. Falta que la usen todos y quitar los agregados de `resolveRx`, para que quien lea la fila 0 falle a la vista.

### 1.10 Menores

| # | Qué | Dónde | Caso |
|---|---|---|---|
| a | Modo RPE: sin RPE en la **última** sesión no calcula, aunque haya 1RM de sesiones anteriores | `progression.js:559` | 100×5 @8 hace dos días, ayer 100×5 sin RPE → «apunta el RPE», mantiene 100 **[test]** |
| b | El gris del Workout va por posición, no por fila | `src/utils/setPlan.js:35` | la última vez fue 2×8 + 2×5 y hoy 3×8 + 2×5: la tercera serie de 8 sale en gris con el peso de la de 5. Entra en P24-09 **[leído]** |
| c | Una cabeza de la cola editada **después** de que el cliente entrenara se borra al bajar su historial (el consumo mira `sentAt`, no `updatedAt`) | `src/utils/sessionOverride.js:89-97, 128` | preparas y envías; el cliente entrena; sin bajar historial, cambias lo preparado pensando en la siguiente; al bajar, se borra **[leído, sin reproducir]** |
| d | Ya no hay «un solo 1RM»: `exerciseState` (Progreso), `workingE1rm` (pesos, con marcha atrás tras un parón) y 6 semanas en Carga | `oneRm.js:137`, `trainingLoad.js:199` | tras 5 semanas sin entrenar, Progreso no enseña 1RM y el editor sí. Aceptable, pero hay que decirlo en la spec §6 |
| e | El 1RM de los pesos mezcla variantes: ningún llamador pasa `variant` | `progression.js:560, 599` | la spec §6 dice «el ejercicio entero con su variante» |
| f | El chip que guarda `saveSession` y enseña el Workout se calcula sin el parche | `store/useStore.js:3083`, `ExerciseCard.jsx:168` | con algo preparado que cambie reps, la meta de Reps/Tiempo guardada (`goal`) es la del programa **[leído]** |
| g | `repsInReserve` no usa el caso especial de 1 rep de `epley1RM` | `oneRm.js:142` | a 1 rep con el 1RM exacto da «−1 rep». Solo afecta a las cajas |

---

## 2. ¿Hay una implementación mejor?

**La forma es la correcta.** Filas planas con `pct` / `rpe` en la fila y `mode` en el ejercicio es más simple que el `load: { kg | pct | rpe }` del análisis y coincide con lo que el entrenador ve («Programar por»). El motor sin estado, la `rx` en el log y la cola por sesión también aguantan. No propongo otra forma; propongo tres recortes y dos campos.

### 2.1 Terminar la migración del motor (quita código)

Que el motor lea `mode` y `up` directamente. Se borran `legacyProg`, `legacyView`, `UP_OF_TYPE`, la mitad de `resolveProgressionConfig` y los agregados de `resolveRx`. `getProgression` queda como un reparto limpio:

```js
if (rx.deload) return chipDeload(...)        // antes que nada, en los tres modos
switch (rx.mode) { case 'pct': ...; case 'rpe': ...; default: /* prog: up weight | reps | time | none */ }
```

Coste: M, sin migración de datos (lo guardado ya está en la forma nueva). Es el recorte que más allana lo que viene (olas, AMRAP, top set + bajada).

### 2.2 La `rx` del log: dos campos más, uno menos

```js
rx: {
  measure: 'reps', mode: 'pct', rpe: 'log',
  rows: [
    { sets: 1, target: 5, pct: 85, kg: 105 },     // kg = lo pedido, SIEMPRE y en todas las filas
    { sets: 3, target: 5, pct: 75, kg: 92.5 },
  ],
  ref: 123.5,                                     // nuevo: el 1RM con el que se calculó (solo % y RPE)
  up: 'weight', deload?, goal?, goalFloor?,
  // evaluation: fuera, si el motor juzga siempre con la de hoy (1.8)
}
```

- `rows[i].kg` en todas las filas arregla 1.3 y da «pedido frente a hecho».
- `ref` arregla 1.2 sin estado nuevo, deja escribir «85 % de 123,5» en el historial y permite que el 1RM fijo no se recuente (1.7).
- Coste: S. Los logs viejos no lo tienen y no pasa nada (se lee como ausente).

### 2.3 El parche de Preparar: filas enteras, no diferencias

Hoy el parche guarda por fila «solo lo cambiado» (`patchRows`), se fusiona por índice (`rx.js:215-221`) y necesita `programRows` para saber si sigue valiendo. Tres piezas para una idea, y un hueco: si el programa cambia las reps (5 → 8) y el parche solo fijaba 110 kg, los 110 se aplican a 8 reps sin aviso, porque solo se descarta al cambiar el **número** de filas.

Más simple: lo preparado guarda **las filas enteras de ese día** y las del programa cuando se preparó.

```js
exercises: {
  sentadilla: {
    rows: [{ sets: 3, target: 5, kg: 110 }],        // lo que hará ese día, completo
    base: [{ sets: 3, target: [8, 12] }],            // las filas del programa al prepararlo
    note?, replaceWith?,
  },
}
```

- `resolveRx`: si hay parche, `rows = patch.rows`. Sin fusión por índice.
- «El programa cambió desde que lo preparaste» = `base` distinto de las filas de hoy, sea cual sea el cambio. Preparar avisa y deja elegir (mantener o quitar).
- «¿Qué es del entrenador?» (naranja) = comparar `rows` con `base`.
- Se borran `patchRows`, `programRows`, `patchDropped` por conteo y la copia del editor (1.5).
- Contrapartida: un cambio del programa posterior no entra en una sesión ya preparada. Es lo que el entrenador espera («ese día lo dejé así») y, si no, tiene el aviso.
- Coste: S–M. Migración trivial (cola de uno, no hay clientes); tocan `rx.js`, `prepare.js`, `sessionOverride.js` (`isPrepared`) y sus tests.

### 2.4 Lo que sobra y lo que falta

**Sobra o está duplicado:**

- `rpe: 'target'` y `mode: 'rpe'` dicen lo mismo en modo RPE (invariante «siempre target»), y hoy lo mantienen a mano el editor (`changeMode`), `cleanRows` y `migrateExConfig`. Un solo `normalizeEx(ex)` al escribir (editor, Preparar, importar) que imponga los invariantes de §4.1: RPE ⇒ reps fijas y `rpe: 'target'`; % ⇒ `rpe ≠ 'off'`; `pct` solo en modo %; tiempo ⇒ `prog`.
- `progression.goalFloor`: resto del `type: 'weight'` antiguo. Sin clientes, se puede migrar a reps fijas (`target = min`) y borrar la bandera del motor, del log y de `stageRx`.
- `measure` + `weighted: false` + `inputType` derivado: tres nombres. Aceptable; no lo tocaría.
- `queue` con una sola entrada en uso: es YAGNI, pero barato y fija la forma antes de tener clientes. Se queda.

**Falta:**

- **Peso de partida en el programa** (`rows[i].kg` en la plantilla). Hoy el peso solo existe en el parche. El cliente nuevo «apunta él el peso» el primer día, y el cliente sin app no tiene de dónde sacarlo. `resolveRx` ya propaga `kg`; bastaría con que el motor lo use cuando no hay historial. Coste S. Cubre «peso fijo» sin un cuarto modo.
- **1RM fijo por ejercicio y cliente**, no por `exConfig` (1.7). Sitio natural: `client.oneRm[exerciseId] = { kg, setAt, upOnSuccess }`, o en el programa. Coste S–M.

---

## 3. Features, por valor para el entrenador y coste

| # | Feature | Valor | Coste | Nota |
|---|---|---|---|---|
| 1 | **Pesos de la nueva etapa**: al activar una etapa, lista de ejercicios cuyo objetivo cambia, con el peso traducido por el 1RM, editable; se guarda como preparado de la primera sesión | Muy alto: es el fallo por el que nació el refactor (§1.1) | M | `kgForRpe` y la cola ya existen |
| 2 | **Pedido frente a hecho** en Preparar («Última vez») y en el feed Hoy: series que no llegaron, peso distinto al pedido, RPE por encima | Alto | S | necesita §2.2 |
| 3 | **Referencia del % que no decae** | Alto (sin esto el modo % no se puede usar) | S | §1.2 |
| 4 | **Peso de partida** en el programa para el primer día | Alto con clientes nuevos y sin app | S | §2.4 |
| 5 | **Workout por filas** (P24-09): gris por fila, RPE pedido por serie, peso por fila del motor | Necesario | M | hoy el motor calcula por fila y el Workout no lo enseña |
| 6 | **«Partir de la última vez»** en Preparar: copia lo hecho como filas | Alto para quien lo cambia todo cada semana | S | con §2.3 es copiar `last.sets` agrupado |
| 7 | **Serie AMRAP** (`{ sets: 1, target: 5, amrap: true }`, «5+»): la última serie al máximo; alimenta el 1RM estimado | Alto para entrenadores de fuerza; es además la forma honrada de que el 1RM estimado suba | S–M | un campo en la fila; el motor la juzga contra el mínimo |
| 8 | **Series de bajada sobre la serie top** (`{ sets: 3, target: 5, ofTop: 90 }`): el peso es un % de lo hecho en la fila anterior, calculado en el Workout | Medio–alto | M | `betweenSetsKg` es casi esto |
| 9 | **Programar por, por defecto del programa** | Medio | S | ya está en §14 de la spec |
| 10 | **Training max por ciclo** (sube cada N semanas, no por sesión) | Medio | S | sustituye a 1.7 |
| 11 | **Olas dentro de una etapa** (varias entradas en la cola, o `plan` por vez) | Medio | L | aparcado; la cola lo admite |

Haría 3 → 2 → 4 → 1 antes de la maqueta del Workout: son cortos y cambian lo que se guarda.

---

## 4. La decisión pendiente: al cambiar reps en Progresión

Tres opciones y un caso para compararlas: 3×5 con 100 kg cumplido, pasa a 3×8–12 (1RM estimado 117).

| Opción | Propone | Qué pasa |
|---|---|---|
| **+2,5** (spec P24-04, lo implementado) | 102,5 | No salen (−4 reps). Fallo grande, −10 %, y varias sesiones para asentarse. Premia con más peso un cambio a más reps |
| **Mantener y avisar** (lo que pides el 18-dic) | 100 | Tampoco salen las 8, pero el entrenador lo ve en «Saldrá» en rojo, con el botón «↓ Bajar a 90» |
| **Traducir por el 1RM** (análisis §3.3) | 90 | Sale. Pero el peso cambia sin que nadie lo decida, y depende de un 1RM estimado que puede ser pobre (sin RPE es una cota baja) |

**Mi recomendación: mantener, no +2,5; y traducir solo cuando no hay nadie mirando.**

1. **+2,5 no.** Es la única de las tres que no defiende nadie con el caso delante. «Cumplió» responde a «¿sube en lo que estaba haciendo?», no a «¿sube en otra cosa?». Regla para el motor: si el objetivo de la fila de hoy es distinto del que juzgó la última vez, **no sube ni baja: mantiene** (`reason: 'changed'`), y la progresión empieza a contar desde la primera sesión con el objetivo nuevo. Coste S: una comparación en `decideDouble` antes de `cur.up`, y saltarse el suelo de `:517` cuando `prev` tenía otro objetivo. Para el preparado suelto de §1.1 hace falta un paso más: tras un 3×5 con 110 preparado, volver a 90, el último peso hecho con el objetivo de hoy (buscarlo en `earlier`, no quedarse con 110).
2. **Mantener y avisar cuando el cambio lo hace el entrenador a mano** (editor o Preparar). Está delante, ve «Saldrá» y tiene el botón. Cambiarle el peso solo sería quitarle la decisión. Es tu decisión del 18-dic y la comparto.
3. **Traducir por el 1RM cuando el cambio lo hace una etapa.** Ahí cambian diez ejercicios a la vez y nadie mira «Saldrá» de cada uno; mantener 100 kg para 8–12 en todos es una primera semana de fallos. Pero no en silencio: la lista «Pesos de la nueva etapa» (§3, feature 1) enseña lo traducido, el entrenador lo corrige y se guarda como preparado de la primera sesión. Con candado o sin entrenador, se aplica tal cual y el cliente lo ve en azul como cualquier preparado.

Así el motor nunca cambia el peso por su cuenta (se respeta «el motor nunca baja solo»), el entrenador decide en los dos casos, y lo traducido usa la pieza que ya existe (Preparar) en vez de una regla nueva dentro del motor.

Hay que corregir la spec en §8.3 (el ejemplo «propone 82,5») y en la casilla de P24-04 «el Workout propone 102,5, no 90» → «propone 100».
