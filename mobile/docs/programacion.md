# Programación — revisión de cimientos (16-dic-2026)

Cómo se guardan hoy un ejercicio, sus pesos, su progresión y su historial; qué
se repite o se contradice; y una base única sobre la que caben las ideas
pendientes: filas libres de series, cargas por %1RM, pesos al cambiar de etapa,
1RM visible, ondulación y Preparar. Es la hermana de [nucleo.md](nucleo.md)
(conexión y pagos) para la parte de entrenar.

**Por qué ahora:** la app no tiene clientes. Hoy se puede cambiar la forma de
los datos con una migración de una vez. En cuanto haya entrenadores con
programas y meses de historial, cada cambio de forma necesitará compatibilidad
con versiones viejas, migraciones sobre datos reales y pruebas en dos móviles.

---

## 1. Cómo está montado hoy

### 1.1 El ejercicio de una sesión (`exConfig`)

Vive en `sessionTemplates[tid].exercises[]`. Es **plano y uniforme**:

```js
{ exerciseId, sets: 4, minReps: 8, maxReps: 12, minTime, maxTime, inputType,
  restSec, tempo, trainerNote, trackRpe, variant, isKey, linkGroup,
  progression: { type, evaluation, increment, down, targetRpe, hold },
  weightStep }
```

- Todo da por hecho **N series iguales**. No caben 2×10 + 2×5 + 2×3, ni una
  serie top con series de bajada.
- **El peso no está.** Sale siempre del historial (el gris es la última vez) o
  de lo preparado.
- Lo que falta se rellena con `exConfig.x ?? def.x ?? DEFAULT_TARGET.x`. Esa
  cadena está copiada en 9 archivos (editor, Workout, programa, onboarding,
  sesiones libres, `prescription.js`, `progression.js`…), y `inputType` se
  deduce de 6 maneras.

### 1.2 Las capas que cambian lo prescrito

| Capa | Dónde | Forma | Cómo se aplica |
|---|---|---|---|
| Programa → etapa | `stageRx.js` (`applyRx`) | delta: ±series, ±reps, ±descanso, descarga | se **materializa**: copia de plantillas con `derivedFrom` |
| Vínculo | `exerciseLinks.js` (`linkGroup`) | lista de campos que viajan juntos | editar uno edita todos y comparten historial |
| Preparado | `sessionOverride.js` (`nextOverrides`) | `{ weight, reps, time, rpe, note }` por ejercicio; C13 suma `sets` y `replaceWith` | parche de un uso; `planSet` lo pone en azul |
| Sesión libre | `freeSessions.js` | copia de `config` | se guarda entera en el log |

Son cuatro formas distintas de decir «este ejercicio, hoy, así». Preparar no
puede expresar lo mismo que el editor (ni series distintas ni filas), y el
editor no puede expresar un peso.

### 1.3 Lo que guarda un entreno

`saveSession` (`store/useStore.js` ~2942) guarda por ejercicio:

```js
{ exerciseId, sets: [{ weight, reps, time, rpe, done }], totalSets, minReps, maxReps,
  restSec, note?, goal?, variant?, deload? }
```

Y C13 añadirá `prepared`, `noProgression` y `replaces`. **No se guarda qué se
pidió entero**: ni la medida, ni el tipo de progresión, ni el peso pedido, ni
la forma de las series. Cada caso nuevo añade una bandera (`deload`, `goal`,
`adapted`, `prepared`, `noProgression`…).

### 1.4 El historial de un ejercicio: dos alcances

- **Motor y gris:** la cadena de plantillas (`templateChainIds` por
  `derivedFrom`) o el grupo vinculado (`recentExerciseRefs`). Un press de banca
  en la sesión A y otro en la sesión B no se ven.
- **Progreso, Carga y 1RM:** todo el historial por `exerciseId`
  (`improvement.js`, el índice de `trainingLoad.js`, `ExerciseDetail`).

El 1RM se calcula en 4 sitios con la misma fórmula (`oneRm.js`, bien
centralizada) pero con 4 selecciones de series distintas: `sessionE1rm` del
motor, el índice de `trainingLoad`, `metricValue` de `improvement` y
`sessionRecap`. El 1RM que ve el entrenador en Progreso **no es** el que usa el
motor.

### 1.5 El motor (`progression.js`)

- **Sin estado guardado:** se recalcula con las 3 últimas veces. Esto está bien
  y hay que conservarlo: no hay nada que sincronizar ni que se pueda corromper.
- Juzga la última sesión **contra lo que pide el programa HOY**, no contra lo
  que se pidió ese día. Objetivos escalares (`floor`, `goal`, `totalSets`) y
  un único peso sugerido.

**Consecuencia, comprobada en el código:** pasas de una etapa 3×8–12 a 4×5. La
última vez fue 60 kg × 12. El motor juzga esas 12 reps contra la meta nueva
(5): «cumplido, sube a 62,5 kg» para 5 reps. Es lo mismo que pasa al cambiar
reps en el editor o con un día pesado y otro ligero vinculados.

---

## 2. El diagnóstico en cinco frases

1. **Una prescripción con cuatro formas** (editor, etapa, preparado, libre):
   cada idea nueva hay que hacerla cuatro veces.
2. **La prescripción no sabe de peso.** Todo lo que gira en torno a kilos
   (etapas, %1RM, comunicar pesos) no tiene dónde vivir.
3. **El log no guarda qué se pidió**, así que el motor compara con lo de hoy y
   se equivoca en cuanto la prescripción cambia.
4. **El estado del atleta en un ejercicio** (1RM, última vez, mejor serie) se
   calcula en varios sitios y con alcances distintos.
5. **Las series son iguales por construcción.** Filas, top + bajada y pirámides
   no son un añadido: chocan con la forma del dato.

---

## 3. La base propuesta

Tres piezas. Todo lo demás (editor, Workout, Preparar, etapas, planificador,
WhatsApp, Progreso) las usa sin inventar las suyas.

### 3.1 Una prescripción (`Rx`) con filas

```js
rx = {
  exerciseId, variant, isKey, linkGroup, restSec, tempo, note, trackRpe,
  measure: 'reps' | 'time',
  rows: [
    { sets: 2, target: [8, 10],  load: { pct: 70 } },   // rango
    { sets: 2, target: 5,        load: { pct: 80 } },   // fijo
    { sets: 2, target: 3,        load: { pct: 87.5 } },
  ],
  progression: { type, evaluation, increment, down, ... },   // la de hoy
  weightStep,
}
```

- **Lo de hoy es una fila**: `4 × 8–12` = `rows: [{ sets: 4, target: [8, 12] }]`.
- **`load` es opcional**, y es una de cuatro cosas:
  - nada → el gris es la última vez (como hoy) y el motor propone;
  - `{ kg }` → peso fijo;
  - `{ pct }` → % del 1RM estimado;
  - `{ rpe }` → esfuerzo (lo que hoy es Por esfuerzo, por fila).
- **Una sola función la normaliza**: `resolveRx(exConfig, def)` rellena lo que
  falta con la librería y los defaults, deduce `measure` y convierte lo antiguo
  a filas. Sustituye las 9 cadenas `??` y las 6 deducciones de `inputType`.
- **Lo preparado es un parche con la misma forma** (`Partial<Rx>`): puede
  cambiar filas, cargas, series, sustituir o añadir un ejercicio. Preparar y el
  editor hablan el mismo idioma.

### 3.2 El estado del atleta en un ejercicio

```js
exerciseState(log, exerciseId, { variant }) → {
  e1rm,        // 1RM estimado (mejor de las últimas N, con RPE si lo hay)
  last,        // { date, rx, sets } la última vez, sea de la sesión que sea
  best,        // mejor serie / PR
  trend,       // para la flecha y la gráfica
}
```

- **Alcance: el ejercicio entero** (con su variante, que ya separa identidad en
  `exerciseIdentity.js`), no la cadena de plantillas.
- Lo usan el motor, el editor (fila «Última: 80×5 @8 · 1RM est. 95»), Preparar,
  Progreso, Carga y el resumen del entreno. Una sola selección de series para el
  1RM.
- **El gris por serie sigue con la cadena de la sesión**: «lo que hiciste en
  esta serie de esta sesión». Son dos preguntas distintas y quedan separadas a
  propósito.

### 3.3 El log guarda la prescripción del día

```js
{ exerciseId, rx /* resuelta: programa + etapa + preparado */, source: 'program'|'prepared'|'free',
  sets: [{ weight, reps, time, rpe, done }], note }
```

- `rx` sustituye a `totalSets`, `minReps`, `maxReps`, `goal`, `deload` y, de
  C13, a `prepared` y `noProgression`.
- **Regla del motor:** juzga la última vez contra **su** `rx`, no contra la de
  hoy. Si la `rx` de hoy pide otras reps, el peso de partida se **traduce por el
  1RM** (60×12 → 1RM ≈ 84 → 5 reps dejando 1–2 en recámara ≈ 70 kg, redondeado
  al escalón). Esto arregla de una vez el cambio de etapa, el cambio de reps en
  el editor, la ondulación y lo preparado fuera de rango.

### 3.4 La progresión sobre filas

- **Sin carga en las filas (doble progresión):** cada serie se juzga contra el
  objetivo de **su** fila. Si se cumplen las de todas las filas (o «la
  mayoría», como hoy), **suben todas a la vez** un escalón. Cada fila conserva
  su propio peso de la última vez; el escalón es el mismo para todas. Es lo que
  proponías; la imprecisión (2,5 kg en todas) es aceptable.
- **Con `pct`:** no hace falta motor. El peso sale de `e1rm × pct`, y el 1RM
  sube cuando el atleta mejora. El chip dice «70 % de 95 = 67,5 kg».
- **Con `rpe`:** el Por esfuerzo de hoy, aplicado a cada fila.
- **`none`** sigue existiendo para quien no quiere sugerencias.

El motor ya trabaja serie a serie (`countQualifyingSets`, `splitTotal`). El
cambio es pasar de objetivos escalares a un objetivo por serie y de un peso
sugerido a uno por fila. Coste medio, no alto.

### 3.5 La escalera de cargas (planificador de pesos)

Idea del usuario (16-dic): en vez de que el motor calcule cada sesión, el
entrenador **planifica los pesos de las próximas veces** de un ejercicio, el
cliente ve lo planificado y, si falla, la planificación se desplaza.

**Modelo (afinado con la maqueta `mockups/planificador-pesos-1.html`):** no se
guarda la escalera entera, solo **los fijados**, sueltos, por vez:

```js
{ sets: 3, target: 5, plan: { 3: [85] }, onFail: 'hold' }   // la vez 3 pesa 85; [ ] = uno por fila
```

- La regla rellena todo lo que no está fijado, y **las siguientes a un fijado
  siguen la regla desde él**. Quitar un fijado = vuelve a la regla.
- **No es un modo del ejercicio:** un ejercicio sin fijados es exactamente el de
  hoy. Nada encasilla: cambiar la regla, series o descanso no toca los fijados;
  cambiar reps o filas (o pasar de etapa) los traduce por el 1RM y avisa.
- **Una escalera, tres puertas**, que escriben lo mismo:
  - Preparar · Próxima (un día) = la columna 1 de cada ejercicio (el C13);
  - Preparar · Próximas N (un periodo) = una fila por ejercicio, solo las
    veces de esa sesión;
  - el ejercicio (editor o tocando un peso) = todas sus veces con historial,
    1RM, % y RPE estimado, fin de etapa y vinculados.
- **Vinculados:** una sola escalera; sus veces se intercalan por sesión (A, C,
  A…). Sin vincular, la otra sesión sale solo como contexto.
- **Lo que necesita ver el entrenador al fijar:** lo hecho las 3 últimas veces
  (planificado tachado si no coincidió), % del 1RM y RPE estimado de cada
  casilla, aviso si supera lo que permite su 1RM de hoy, sesión y fecha
  estimada, raya de fin de etapa.

- **La progresión automática ES una escalera generada:** «+2,5 kg cada vez» =
  `[80, 82.5, 85, …]`. El entrenador la ve rellenada y cambia los peldaños que
  quiera. Automático y planificado son lo mismo; solo cambia quién escribió los
  números.
- **El motor ya no calcula pesos, solo decide el paso:** avanzar un peldaño,
  quedarse (`hold`, la planificación se desplaza una vez) o bajar uno (fallo
  grande, las reglas de P18). `onFail: 'continue'` sigue la escalera pase lo que
  pase (sirve para olas por semana y descargas).
- **Sin estado nuevo:** el log guarda la `rx` del día, con el peldaño que tocó.
  El siguiente peldaño se deduce del último log (cumplió → +1, falló → igual o
  −1). El motor sigue sin estado guardado.
- **Lo planificado frente a lo hecho** es directo: cada log trae el peldaño y el
  peso pedido. En la ficha del ejercicio, una línea con lo planificado y otra
  con lo hecho, y los desplazamientos marcados.
- **Al acabarse la escalera:** sigue con la regla automática (prolongándola) y
  el feed «Hoy» avisa: «A Ana se le acaba lo planificado en sentadilla».
- **Con `pct` o `rpe`:** la misma escalera, de porcentajes o de RPE.
- **Preparar** cambia una vez concreta. Si lo preparado sale de la escalera, esa
  vez no avanza (lo que C13 llamaba `noProgression`).
- **Al cambiar de etapa:** la etapa nueva puede traer su escalera (las reglas
  del planificador la generan desde el 1RM) o heredar el punto donde iba.

La pantalla: al abrir un ejercicio, columnas con las próximas 3–6 veces (fecha
estimada según qué sesión toca y las sesiones por semana) y el peso de cada fila
en cada vez, rellenado por la regla. Tocas una casilla y la cambias; lo que
cambias se marca como tuyo.

Esto sustituye a los «valores por semana» de §5.2: una ola es una escalera con
`onFail: 'continue'`.

### 3.6 Preparar varias veces: las reglas (16-dic, maqueta `planificador-pesos-2.html`)

**Lo preparado y la escalera son lo mismo.** `plan` del ejercicio = lo
preparado para cada vez (`{ [paso]: Partial<Rx> }`: series, reps, carga por
fila, sustituto, nota). Preparar la próxima vez = el paso siguiente. No hay
`nextOverrides` aparte: C13 §3.1 se reescribe sobre esto.

1. **Pasos por ejercicio, no fechas.** Cada ejercicio (o grupo vinculado)
   cuenta sus veces. La fecha que enseña Preparar es una estimación.
2. **La regla de progresión decide si se avanza de paso** con sus condiciones
   de siempre (todas, la mayoría, RPE máx., veces seguidas). No avanza → el paso
   se repite **entero** y lo de después se corre una vez. Fallo grande → repite
   con −10 % («Baja»). Los demás ejercicios de la sesión siguen a lo suyo.
3. **La regla rellena lo no preparado** desde el último paso (hecho o
   preparado). Un valor igual al de la regla no se guarda como preparado.
4. **Se juzga contra lo que se pidió ese día** (la `rx` del log). Por eso
   desaparece la regla de C13 «fuera de rango no cuenta»: un 3×5 preparado se
   cumple o no contra 3×5.
5. **Sustituido:** el paso se gasta; el peso del original sigue desde la última
   vez que lo hizo.
6. **Una sola app decide:** la que guarda el entreno (la del cliente, o la del
   entrenador si lo apunta él) escribe en el log, por ejercicio, `step`, la `rx`
   pedida y `advance: true | false | 'down'`. La otra app lee, no recalcula. Así
   no pueden discrepar aunque tengan versiones distintas del motor.
7. **Lo hecho no se edita.** Preparar enseña solo las veces que faltan; lo hecho
   sale en «Última vez» (pedido frente a hecho). Lo que falta se cambia hasta
   que se haga; si estaba enviado, se reenvía (C13 §6.2).
8. **kg o % del 1RM, uno por ejercicio** (`Carga en kg · % 1RM`). Se toca y se
   guarda el elegido; el otro se enseña calculado justo debajo. En %, los kilos
   los calcula la app que entrena, el día que entrena, con el 1RM de ese día.
9. **Se avisa al cliente** en la tarjeta del Workout cuando repite: «Repite 100
   kg · la última vez no llegaste a 5 en todas. Lo que te preparó {entrenador}
   se retrasa una sesión». Al entrenador, en Preparar (aviso arriba) y en Hoy.

**La UI:** la pantalla Preparar de C13 con una fila de **veces** bajo el
segmentado de sesiones (Próxima · 22 dic · 29 dic · +). Cada tarjeta cerrada
lleva su **tira** (lo último ✓/✗ › los pesos de las veces, la que miras
marcada, lo preparado en naranja). Abierta: Última vez, las filas como frase con
cifras que se tocan ([3] × [5] · [100 kg]), el contador de la cifra elegida con
su traducción (% o kg) y RPE estimado, «Carga en», Sustituir y Nota. Sustituye a
la rejilla de `planificador-pesos-1.html`.

**v3 (`planificador-pesos-3.html`), tras «difícil de leer»:**
- Una fila de series = un Preparar pequeño. Con una fila, el ejercicio abierto
  es el de C13 (Series · Reps · Peso con − / +). Con varias, una tabla con
  cabecera (Series · Reps · kg · % 1RM) y lo de la última vez en pequeño bajo
  cada cifra; tocar una fila la despliega en esos mismos − / +.
- Cerrada: «3 × 5 · 100 kg», o una pastilla por fila («2×10 82,5»).
- Fuera la tira de varias veces: cada tarjeta enseña solo la vez elegida.
- Bajo los − / +, dos cajas en vez de texto: **% (con el 1RM en su rótulo y
  una barra)** y **Recámara** (una casilla por rep: blancas las pedidas, huecas
  las que sobran, naranjas las que no salen). Cambian al tocar reps o peso. En %
  1RM la primera caja enseña los kg.

**v4 (`planificador-pesos-4.html`), la que vale de momento:**
- **Preparar varias veces, aparcado** (16-dic). Solo la próxima sesión. El
  modelo (`plan` por pasos, §3.5) lo sigue admitiendo para más adelante.
- Primera caja: «1RM 124 kg» arriba, «81 % RM» en grande. En % del 1RM, en
  grande los kg: al cliente le llega siempre peso.
- Segunda caja: **Recámara (est.)**, una predicción, no lo que se pide:
  «≈ 2 reps» y una escala RPE 5–10 con un punto donde caería. Con más de 12
  reps: «No se calcula». Lo que pide el entrenador va en el RPE.
- **RPE** como cuarta cifra (− / +). Por defecto «—, lo apunta el cliente». Con
  RPE puesto, una raya en la escala; si el punto se aleja más de 1, naranja y
  «Ajustar kg al RPE».
- Filas con la misma forma que una fila: pastillas «2×10 · 82,5 kg», tabla
  sin nada bajo las cifras (Series · Reps · kg · RPE · % RM), última vez al pie
  en pastillas. «+ Añadir fila» también con una fila; «Quitar fila» dentro de
  cada fila abierta.
- Píldora de la regla (↑ +2,5 kg · = Repite · Personalizado) sin frase de aviso
  tras un fallo.
- Por decidir: si «Carga en kg · % 1RM» va en Preparar o en el editor.

**v5 (`planificador-pesos-5.html`), tras la v4 y una revisión de diseño UI:**
- «Carga en kg · % 1RM» en los dos sitios (editor y Preparar): son
  intercambiables. Al cliente siempre le llega peso.
- Un solo nivel de color dentro de la tarjeta: sin fondo en tabla, fila
  abierta ni cajas; líneas `surface2` y botones − / + `surface2` de 44.
- Con RPE marcado, píldora bajo «Peso»: «↓ 50 kg · RPE 7» (un toque la aplica).
  Peso = Epley al revés: `1RM / (1 + (reps + 10 − RPE) / 30)`, a 2,5 kg.
- Caja «Saldrá»: RPE ≈ 8 + «2 en recámara» + escala. Cajas de alto fijo.
- Rojo = no salen; naranja = cambiado por el entrenador.
- Pendiente de decidir (propuesta del diseñador): con RPE marcado, que el peso
  recomendado lo dé el RPE en vez de la regla de progresión.

**v6 (`planificador-pesos-6.html`):**
- Decidido: el RPE **no** impone el peso (obligaría a un kg concreto). La regla
  recomienda; si lo pedido y lo que sale no cuadran (más de 1 punto), «Saldrá»
  se pone en rojo con «Pides 9,5» en el rótulo, y bajo las cajas sale un botón
  ancho «↑ Subir a 105 kg para RPE 9,5» que el entrenador pulsa si quiere.
- Cifras a 18; botones − / + de 34 visibles con 44 de área.
- «↺ Volver a la progresión recomendada».

**Cambiar reps (17-dic, `planificador-pesos-7.html` y `editor-ejercicio-cliente-1.html`):**
- **Cambiar reps no cambia el peso**, ni en Preparar ni en el editor, y el motor
  **nunca baja solo**, tampoco si no salen. Se enseña el efecto (% RM, Saldrá) y
  un botón opcional con la traducción de referencia: «↑ Subir a 105 kg · mismo
  esfuerzo (RPE 8)». Si no salen, Saldrá en rojo y el botón ofrece bajar.
  Sustituye a «traduce solo» de §3.3: el motor juzga contra la `rx` del log, pero
  el peso de partida es el de la regla.
- **Mismo esfuerzo** = el RPE apuntado la última vez; sin apuntar, RPE 8 (2 en
  recámara). Con RPE objetivo, se traduce a ese RPE. Redondeo al escalón más cercano.
- **RPE por ejercicio, opcional**: en Opciones, «RPE: No · Apunta · Objetivo»
  (sustituye a «Apuntar RPE»). Con Objetivo hay fila RPE en Volumen y en
  Preparar; sin él, ni fila ni columna (un crunch no lo lleva). Es un campo de la
  fila, independiente del tipo de progresión.
- **Editor con el cliente**: bajo Volumen, «Próxima sesión de {cliente}» (solo
  en el programa de un cliente con historial): Última · 1RM est. · % RM, y el
  peso de la próxima con − / + y las cajas. Ese peso es el mismo dato que
  Preparar: cambiarlo = prepararlo. Sin «peso base» aparte.
- «Carga en kg · % 1RM» en Volumen. En %, el % es del programa y el peso de la
  próxima sale calculado.

**v8 / editor v2 (17-dic, `planificador-pesos-8.html`, `editor-ejercicio-cliente-2.html`):**
- Sin RPE objetivo **no se recomienda subir ni bajar**, salvo que no salgan
  («↓ Bajar a X kg para que salgan»). Se quita la referencia «mismo esfuerzo».
- Saldrá siempre en RPE; pasado, «RPE +10» y «−2 reps» en rojo. Recámara en la
  misma línea; cajas de 84. 1RM y % en columna estrecha (92).
- **Programar por: Progresión · % 1RM · RPE**, arriba del editor, por
  ejercicio. Cambia en el momento las columnas de las filas (series · reps · % o
  RPE). Sustituye a «Carga en kg · % 1RM» y saca el «cómo» de la hoja de
  Progresión, que queda solo con la regla (en %, sin regla). Preparar sigue el
  modo del ejercicio, sin interruptor propio. RPE objetivo como extra en
  Progresión y %.
- Próxima sesión del cliente: «Última · lun 15 (3×5 · 100 kg)» y «Próximo
  peso» con el delta fijo bajo el número.

**Editor v3 (17-dic, `editor-ejercicio-cliente-3.html`):**
- «Programar por» aprobado. RPE: «El peso recomendado se ajusta al RPE
  objetivo».
- Próxima sesión: fila de **lo recomendado y de dónde sale** («Progresión ·
  102,5 kg +2,5», «80 % de 128», «Para RPE 8») sobre «Próximo peso», sin nada
  bajo el número. Si te sales: naranja, y la fila pasa a «Recomendado 102,5 kg ·
  +5 kg · ↺ Usar».
- La regla en cada modo: **Progresión** = la hoja de hoy sin la casilla
  Esfuerzo (qué sube Peso · Reps · Nada, cuánto, cuándo, sesiones seguidas, si
  falla, freno de RPE solo si se apunta). **% 1RM** = «1RM de referencia:
  Estimado · Fijo» (+ opcional «+2,5 % al cumplir todas»): el estimado necesita
  el RPE apuntado, porque cumplir justo las reps pedidas no dice cuánto sobró.
  **RPE** = cuándo sube (por debajo · al llegar) y redondeo (escalón · exacto).

**Editor v4 (17-dic, `editor-ejercicio-cliente-4.html`):**
- La fila de lo recomendado **conserva su origen** al salirte («Para RPE 8 ·
  100 kg» en naranja + delta + «↺ Usar»), no pasa a «Recomendado».
- **Formato de lo hecho, para toda la app** (Preparar, Workout, resumen,
  WhatsApp): una pastilla por grupo de series seguidas iguales en reps y peso,
  con el RPE de cada serie: `3× 5 · 100 kg @7,5/8/8,5`. Si cambian reps o peso,
  pastilla aparte (`2× 5 · 100 kg @8/9` + `4 · 100 kg @10`); como máximo una
  por serie. Con filas, lo mismo por fila.
- **% 1RM**: la hoja solo dice de dónde sale el 1RM. Estimado = sube con lo
  que apunta. Fijo = lo pone el entrenador, y opcionalmente sube +2,5 / +5 kg
  cuando cumple todas las series (training max). **En % el RPE siempre se
  apunta** (Opciones: Apunta · Objetivo); con Objetivo, % y RPE a la vez.
- **RPE sin hoja**: fuera «cuándo sube» y el redondeo exacto. Queda
  «Ajustar entre series» (interruptor), siempre que haya RPE objetivo, en
  cualquier modo. En el Workout: la serie siguiente trae el peso recalculado y
  un chip «↓ RPE 9»; el cliente puede cambiarlo.

**Escalón (17-dic, `editor-ejercicio-cliente-5.html`):** sale de la hoja de
Progresión y pasa a fila propia en Programación, «Escalón de peso» (− / +:
0,5 · 1 · 1,25 · 2 · 2,5 · 5 kg; por defecto el de la librería, naranja si se
cambia). Lo usan el − / + de Próximo peso y de Preparar, el peso por % 1RM y por
RPE, el −10 % y la subida. «Cuánto sube» sigue aparte. Es el `weightStep` que ya
existe en `exConfig`.

**Aparcado — visión global:** fecha + objetivo, los entrenos intermedios como
base y si se va cumpliendo. Encaja como proyección en Progreso de cada
ejercicio (planificado + regla frente a lo hecho).

---

## 4. Lo que se simplifica

| Hoy | Con la base |
|---|---|
| 9 cadenas `?? def ?? DEFAULT` y 6 deducciones de `inputType` | `resolveRx` |
| 4 cálculos del 1RM con selecciones distintas | `exerciseState` |
| `goal`, `deload`, `totalSets`, `minReps`, `maxReps` en el log; `prepared`, `noProgression` en C13 | `rx` en el log |
| Override con campos sueltos que crecen uno a uno | parche con la forma de `Rx` |
| `getPillVariant` lee `exConfig.minReps` de hoy para pintar un entreno viejo | lee la `rx` del log |
| `linkGroup` para compartir historial entre días pesado y ligero | el 1RM es del ejercicio; el vínculo queda solo para «editar uno edita todos» |
| Por esfuerzo como tipo aparte con su propio cálculo de 1RM | `load: { rpe }` sobre `exerciseState` |

**No se toca:** el motor sin estado, la materialización de etapas
(`applyRx` sigue devolviendo plantillas normales), `derivedFrom`, el contador de
etapas (`stageProgress.js`), qué sesión toca (`sessionPlan.js`), los bloques de
acondicionamiento y la identidad de ejercicios.

---

## 5. Los flujos del entrenador sobre esa base

### 5.1 Macro: el programa como una sucesión de etapas

- Cada etapa es un mesociclo (acumulación, intensificación, descarga…). El
  planificador (P15) crea etapas con reglas; con filas y `pct` las reglas ganan
  lo que hoy falta: **«+5 % de carga»**, **«reps de 8–12 a 4–6»**, **«quita una
  fila»**.
- Al crear o editar una etapa, una lista **«Pesos de la nueva etapa»**: lo que
  sale del 1RM para las reps nuevas, editable. Sin `pct`, lo editado va como
  preparado de la primera sesión de cada plantilla; con `pct`, no hay nada que
  editar.

### 5.2 Meso: la ola dentro de una etapa

Hoy la única forma de variar semana a semana es una etapa por semana (lo que
quieres evitar). Con la escalera (§3.5), la carga de una fila lleva un valor por
cada vez:

```js
{ sets: 3, target: 5, load: { pct: 72.5 }, plan: { 2: [77.5], 3: [82.5], 4: [65] }, onFail: 'continue' }
```

Un 5/3/1 o una ola 3+1 caben en **una** etapa. Con `onFail: 'hold'` es una
progresión planificada que espera al atleta si falla.

### 5.3 Micro: días pesado y ligero

Dos sesiones con el mismo ejercicio y cargas distintas (85 % y 70 %). Las dos
leen el mismo 1RM, así que progresan juntas sin vincularlas. Sin `pct`, cada
sesión sigue su cadena como hoy y el cambio de reps se traduce por el 1RM
(§3.3).

### 5.4 Día a día: Preparar

- **«Partir de la última vez»:** rellena lo preparado con lo que hizo el
  cliente y ajustas encima.
- Cambiar filas, cargas, series; sustituir, añadir o quitar ejercicios: todo es
  el mismo parche.
- Cada fila de Preparar muestra el estado del atleta: «Última: 80×5 @8 · 1RM
  est. 95 · hoy 82,5».
- Para el entrenador que lo cambia todo cada semana: **el programa es el
  esqueleto y Preparar es donde trabaja**. No hace falta «generar» sesiones
  nuevas, que romperían historial y progresión.

### 5.5 Revisar

- El log guarda `rx` y `source`, así que «lo pedido frente a lo hecho» es una
  comparación directa: series que no llegaron, RPE por encima, PR de 1RM. Es lo
  que necesita el feed «Hoy» del entrenador.

### 5.6 Las cinco maneras de programar, en la misma base

| Entrenador | Cómo lo hace |
|---|---|
| Programa y deja correr | filas sin carga + doble progresión (lo de hoy) |
| Por porcentajes (fuerza) | filas con `pct` + ola por semana |
| Por esfuerzo | filas con `rpe` |
| Lo cambia todo cada semana | programa esqueleto + Preparar desde la última vez |
| Clientes sin app o en grupo | Preparar + apuntar (C05, C13) |

---

## 6. Fases y coste

> **17-dic-2026: sustituido por la spec [P24](specs/P24-programar-por-filas.md)** (fases P24-01…09, decisiones cerradas en su §2, choques con la app en su §3). Lo de abajo queda como historia.

| Fase | Qué | Se ve | Coste |
|---|---|---|---|
| **F0** | `resolveRx` (filas leídas de lo antiguo) + `exerciseState`; todos los lectores pasan por ellas. Tests de que nada cambia. | No | S–M |
| **F1** | El log guarda `rx`; el motor juzga contra la `rx` del log y traduce por el 1RM. Migración de una vez de los logs (no hay clientes). | Pesos bien al cambiar de etapa o de reps | M |
| **F2** | Filas en el editor, la tarjeta del Workout y el motor (doble progresión por filas). WhatsApp y resumen. | Filas libres | M–L |
| **F3** | `load` por fila (`kg`, `pct`, `rpe`); 1RM y peso calculado visibles en el editor. | Programar por %1RM | M |
| **F4** | C13 sobre el parche `Rx` + «partir de la última vez» + añadir y quitar ejercicios. | Preparar completo | M (sustituye parte de C13) |
| **F5** | Escalera de cargas (§3.5): el motor decide el paso; pantalla de planificar las próximas veces; planificado frente a hecho. | Planificador de pesos y ondulación sin etapas | M–L |
| **F6** | Reglas del planificador (P15) sobre filas y `pct`; lista «Pesos de la nueva etapa». | Etapas con cargas | M |

**Lo que no puede esperar a después del lanzamiento:** F0, F1 y la **forma**
de F2 (aunque su pantalla llegue después), porque cambian lo que se guarda.
**C13 no debería implementarse con la forma de su §3.1** (campos sueltos):
habría que migrarla después.

---

## 7. Decisiones para el usuario

> **17-dic-2026: cerradas en [P24 §2](specs/P24-programar-por-filas.md).**

1. **Alcance del 1RM:** del ejercicio entero (con su variante), no de la sesión.
   *Propuesta: sí.*
2. **Doble progresión con filas:** suben todas a la vez cuando se cumplen todas
   (o la mayoría). *Propuesta: sí; la alternativa (cada fila por su lado) es más
   precisa pero complica la tarjeta y el chip.*
3. **Escalera por vez, no por semana** (§3.5): la planificación avanza con lo
   entrenado y se desplaza al fallar. *Propuesta: sí; la forma (`plan` con fijados
   sueltos + `onFail`) se fija en F2 aunque la pantalla llegue en F5.*
4. **Sin compatibilidad con versiones viejas:** migración de una vez al abrir,
   ya que no hay clientes. *Propuesta: sí, y desde ahí reglas de compatibilidad
   como en nucleo.md.*
5. **Recámara al traducir pesos por el 1RM:** 1 o 2 reps. *Propuesta: 2 para
   accesorios y principiantes, 1 para principales con RPE.*
6. **Orden frente a la publicidad:** F0 + F1 + forma de F2 antes de anunciar a
   entrenadores; F3–F6 después, por demanda.
