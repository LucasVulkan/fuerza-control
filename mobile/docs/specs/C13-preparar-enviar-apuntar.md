# Spec — Preparar, enviar y apuntar          (archivo: C13-preparar-enviar-apuntar.md)

> Tema: conexión
> En corto: La pestaña Programa de un cliente sin app pasa a girar en torno a tres acciones, preparar la próxima sesión, enviarla por WhatsApp y apuntar lo que hizo, y cada sesión dice si está preparada, enviada o hecha. Preparar se rehace para todos los clientes: series, reps, peso, RPE, sustituir y nota con − / +, la última vez y la progresión recomendada.
> Fase C13-01 · aparcado · Lo preparado: datos, consumo y progresión (sustituida por P24-06) · §3
> Fase C13-02 · pendiente · El Workout con lo preparado · §4
> Fase C13-03 · pendiente · La pantalla Preparar · §5
> Fase C13-04 · pendiente · Envíos, texto de WhatsApp y estado de cada sesión · §6
> Fase C13-05 · aparcado · La pestaña Programa (sustituida por C14) · §7
> Fase C13-06 · pendiente · Pegar la respuesta · §8
>
> Estado: **escrita, sin implementar** (16-dic-2026). **17-dic**: C13-01 lo
> sustituye [P24-06](P24-programar-por-filas.md) y C13-05 lo sustituye
> [C14](C14-sesiones-y-programa-del-cliente.md), que también cambia §5.1 (el
> segmentado de Preparar pasa a «‹ siguiente ›») y §6.2 (el estado sale de la cola
> de lo preparado). Sale de catorce rondas
> de maqueta con el usuario (8 a 16-dic); la de referencia es
> [`docs/mockups/clientes-sin-app-14.html`](../mockups/clientes-sin-app-14.html),
> que se abre en el navegador y funciona (los botones «Estado» de arriba cambian
> el caso). Lo que esta spec no diga de aspecto se mira ahí, **con los
> componentes y tokens de la app** (no los números de la maqueta). El análisis
> previo de casos raros está en
> [`docs/mockups/clientes-sin-app-logica.md`](../mockups/clientes-sin-app-logica.md).
> Todo va en la misma build, también para los clientes con app (§2, decisión 8).
> Se apoya en la ficha de C11-06 y en las pestañas de C11-11: la cabecera del
> cliente y las pestañas no se tocan aquí.

---

## 1. Problema

Un entrenador con clientes sin app los lleva por WhatsApp: les manda la sesión,
el cliente entrena, contesta con lo que hizo y el entrenador lo apunta. Hoy en
la ficha de un cliente sin app:

- **Las acciones están desperdigadas**: EMPEZAR en cada sesión, compartir en
  cada sesión, y «Apuntar sesión pasada» abajo del todo. No se ve qué toca hacer.
- **No se puede preparar** la sesión de un cliente sin app (C05 §3.1: «Preparar
  no aplica»), así que lo que el entrenador quiere cambiar para la próxima vez
  no tiene sitio.
- **No se sabe qué se envió** ni cuándo: no se guarda.
- **El texto de WhatsApp** es de una sola sesión y no lleva ajustes.
- **Al pegar una respuesta con dos sesiones**, el lector junta todos los
  ejercicios en la primera (`parseSessionText` solo reconoce la cabecera de
  antes del primer ejercicio).
- **Preparar** (la de los clientes con app) solo cambia peso, reps, tiempo, RPE
  y nota, con casillas de texto, y no dice qué haría la progresión.

## 2. Decisiones cerradas

Tomadas con el usuario entre el 8 y el 16-dic-2026:

1. **Tres acciones, en el orden de trabajo**: Preparar · Enviar · Apuntar. Se
   rellena de color la que toca (lima enviar, azul apuntar). Mejor tres claras
   que dos mal explicadas.
2. **Cada sesión abre una hoja** con su entreno y Empezar · Preparar · Enviar.
   La tarjeta grande de «Le toca» desaparece: la que toca es una fila más,
   marcada.
3. **Preparar es una pantalla propia** (la `NextSessionScreen` de hoy,
   rehecha), compartida por clientes con y sin app.
4. **Un mensaje, todas**: varias sesiones van en un solo mensaje de WhatsApp.
5. **No hay «sin respuesta»**: una sesión enviada sigue «Enviada» hasta que se
   apunta. Un cliente que no entrena ya sale en el aviso de «Sin entrenar» de
   Clientes.
6. **Lo preparado y la progresión**:
   - Un ejercicio preparado (en cualquier parámetro **salvo la nota sola**) no
     muestra la recomendación de la progresión esa sesión.
   - La siguiente sesión, lo que es del programa (series, reps, tiempo) vuelve
     al programa, y lo que decide la progresión (peso, reps o esfuerzo, según
     cómo progrese el ejercicio) sigue desde lo que se hizo. Ej.: hacía 100 kg,
     el entrenador prepara 80, los cumple → la siguiente recomienda 85.
   - **Regla del rango**: si lo preparado saca las reps (o el tiempo) del rango
     del programa, esa sesión **no cuenta** para la progresión y la siguiente
     sigue desde el último entreno comparable. Cambiar solo las series no
     afecta. Sin botón: Preparar lo avisa en la fila.
7. **Sustituir**: el sustituto sale en el historial con su propio ejercicio y
   sin progresión esa sesión; la siguiente vuelve al original donde lo dejó.
8. **Misma build para todos**: series y sustituir se preparan también para
   clientes con app, y su app los muestra.
9. **Tarjeta del programa compacta**, con los botones de la app debajo:
   Editar · Ver programa · ⋯ (Asignar programa va en el ⋯).

## 3. Fase C13-01 — Lo preparado: datos, consumo y progresión

> **17-dic-2026: la forma, el consumo y la progresión de lo preparado los fija [P24-06](P24-programar-por-filas.md) (parche con filas, en cola; sin regla del rango). Este apartado y el contenido por ejercicio de §5.2–5.3 se reescriben con P24 antes de implementar C13.**

Sin pantallas: el modelo y su lógica, con tests.

### 3.1 La forma de lo preparado

`client.nextOverrides[templateId]` (`src/utils/sessionOverride.js`) gana:

```js
override = {
  templateId,
  createdAt,          // ya existe
  updatedAt,          // NUEVO: cada cambio (setOverrideTarget / clearOverride)
  exercises: {
    [exerciseId]: {
      weight?, reps?, time?, rpe?, note?,   // ya existen
      sets?,                                 // NUEVO: nº de series de trabajo
      replaceWith?,                          // NUEVO: exerciseId del sustituto (hueco ya previsto)
    },
  },
}
```

- `isEmptyOverride` cuenta `sets` y `replaceWith`.
- Una función nueva `isPrepared(overrideEx)`: true si hay algo que no sea solo
  la nota. Es la que decide «sin recomendación» (§4) y «Personalizado» (§5).
- Una función nueva `outOfRange(overrideEx, exConfig, def)`: true si `reps`
  (o `time`) preparados caen fuera del rango del objetivo del programa (el
  mismo rango que lee el motor: `resolveProgressionConfig` / `minReps`…).
  `sets` no cuenta.

### 3.2 Consumo

Lo preparado de una sesión se gasta con **el primer entreno de esa sesión
fechado en o después de su base**. La base es el último envío que la incluye
(§6.1) si lo hay, y si no `createdAt`. Un entreno del lunes apuntado el
miércoles no gasta lo preparado el martes.

- **Al guardar un entreno del entrenador para un cliente** (`forClient` en
  `saveSession`, `store/useStore.js` ~3150): hoy solo se gasta lo del móvil del
  cliente (`!forClient`, ~3159). Se añade el caso `forClient`: si el entreno
  cumple la regla, `consumeOverride(client.nextOverrides, templateId)` y
  `overridesDirty` como hace `clearOverride`.
- **Clientes con app**: al recibir sus entrenos, lo preparado que
  `overrideStatus` da por `consumed` se borra también del lado del entrenador.
  Hoy se queda para siempre (la función existe, solo la usa el móvil del
  cliente al bajar).
- Borrar ese entreno no resucita lo preparado (ya se gastó); la sesión vuelve a
  «Enviada» por el registro de envíos (§6.2).

### 3.3 Lo que guarda el entreno

Cada ejercicio de un entreno hecho con algo preparado guarda en el log:

- `prepared: { …lo preparado de ese ejercicio, sin la nota }` — lo que se le
  pidió;
- `noProgression: true` si `outOfRange` (§3.1);
- `replaces: <exerciseId original>` si fue un sustituto; su `exerciseId` es el
  del sustituto.

El `adapted: true` de la sesión (hoy solo `!forClient`, ~3089 y ~3116) se pone
también en los del entrenador.

### 3.4 Progresión

- `recentLinkedExercises` / `recentExerciseRefs` (`src/utils/exerciseLinks.js`)
  **saltan** los ejercicios con `noProgression`: la siguiente sesión sigue desde
  el último comparable. Los pesos de referencia del Workout (los fantasmas)
  salen de la misma función, así que tampoco proponen el peso del 3×5.
- Dentro del rango no hay nada que cambiar: el motor parte del último entreno
  (80 kg cumplidos → 85).
- El sustituto ya no toca al original: el historial se busca por `exerciseId`.
  `replaces` solo sirve para que Historial diga «en lugar de …».

### 3.5 Tests

`sessionOverride.test.js` y `exerciseLinks.test.js`:

- `isPrepared`: nota sola → false; `sets` → true; `replaceWith` → true.
- `outOfRange`: 5 reps en un 8–12 → true; 10 → false; solo `sets` → false.
- Consumo: entreno con fecha anterior a la base no gasta; igual o posterior sí.
- `recentExerciseRefs` salta `noProgression` y devuelve el anterior.
- El ejemplo del usuario: 100 kg → preparado 80 cumplido → el chip sugiere
  80 + paso.

## 4. Fase C13-02 — El Workout con lo preparado

- **De dónde sale lo preparado**: `WorkoutScreen.jsx` (~314) lee hoy solo
  `clientSync.pendingOverrides` (el móvil del cliente). Si
  `activeSession.forClient`, lee `clients[forClient].nextOverrides`. El resto
  del Workout no cambia: le llega el mismo `overrideEx`.
- **Sin recomendación**: en `ExerciseCard`, `hasCoachTarget` pasa a ser
  `isPrepared(overrideEx)` (suma `sets` y `replaceWith`). La nota sola sigue
  mostrando la progresión, con su nota del entrenador como hoy.
- **Series**: con `sets`, la tarjeta arranca con ese número de series de
  trabajo (las de calentamiento no cambian). Se puede añadir o quitar como
  siempre.
- **Sustituir**: la tarjeta es la del sustituto (nombre, unidad, pesos de su
  propio historial como referencia), con la línea «En lugar de {original}» y
  sin progresión. Se guarda como §3.3. Si el sustituto ya está en la misma
  sesión, se trata como un ejercicio más con su propio slot (no se fusiona).
- **Clientes con app**: es el mismo código; al llegarles `sets` y
  `replaceWith` en `pendingOverrides`, su Workout los aplica. Una app antigua
  los ignora y aplica peso y reps (aceptado: misma build, decisión 8).

**Probar C13-02**

- [ ] Cliente sin app con la C preparada a 80 kg en Sentadilla → Empezar: la tarjeta sale con 80 kg y «◎ Objetivo del entrenador», sin la recomendación.
- [ ] Solo una nota en un ejercicio → la tarjeta enseña la nota y la recomendación de siempre.
- [ ] Series preparadas a 3 en un 4×10 → la tarjeta arranca con 3 series de trabajo.
- [ ] Curl femoral sustituido por Nórdico → sale el Nórdico con «En lugar de Curl femoral», sin progresión; en Historial sale el Nórdico.
- [ ] La sesión siguiente de esa C (sin preparar): Curl femoral vuelve con su progresión desde su último Curl femoral.
- [ ] Sentadilla preparada a 80 kg en rango y cumplida → la siguiente recomienda 80 + su paso.
- [ ] Sentadilla preparada a 3×5 en un 4×10 con 120 kg → la siguiente recomienda desde el último 4×10, no desde 120.
- [ ] Cliente con app con series y sustituir preparados y enviados → en su móvil salen igual.
- [ ] Apuntar un entreno de la C (sin app) con fecha posterior al envío → lo preparado de la C desaparece; con fecha anterior, se queda.

## 5. Fase C13-03 — La pantalla Preparar

`NextSessionScreen` rehecha. Maqueta: pantalla «Preparar sesiones» de
`clientes-sin-app-14.html`. Para clientes con y sin app.

### 5.1 Entrada y salida

- Se llega desde: la acción Preparar de la ficha (abre en la sesión que toca),
  el botón Preparar de la hoja de una sesión (abre en esa) y «Ajustar» en la
  hoja Enviar (§7.4).
- Ya no exige `slotId`: sin app no hay nada que subir.
- Cabecera `ScreenHeader`: eyebrow con el nombre del cliente, título
  «Preparar sesiones».
- Debajo, el `SegmentedControl` de sesiones de hoy (todas las de la etapa del
  cliente), fijo arriba al hacer scroll. Un punto naranja en las que tienen
  algo preparado.
- Se sigue guardando cada cambio al momento (`setOverrideTarget`), como hoy.
- Pie fijo con dos botones:
  - **Guardar**: vuelve. Aviso «{sesiones} preparada(s)».
  - **Enviar**:
    - sin app: vuelve a la ficha y abre la hoja Enviar con las sesiones
      preparadas marcadas;
    - con app: `sendOverrides`, como el «Enviar» de hoy.
  - Si se entró desde «Ajustar» de la hoja Enviar: un solo botón «Listo, volver
    a enviar», que vuelve a esa hoja con lo que había marcado.
- «Borrar» de la cabecera (el `clear` de hoy) se queda.

### 5.2 Cada ejercicio

Una fila plegable por ejercicio (abierta la primera):

- **Cerrada**: nombre (tachado + nombre nuevo si está sustituido) y una línea
  con lo que hará: «4×10 · 142,5 kg · RPE 8», «→ Nórdico · 3×12», «· ✎ nota».
  A la derecha, la etiqueta:
  - lima «↑ {+2,5 kg}» o «= Repite» si sigue la recomendación;
  - naranja «Personalizado» si está preparado.
- **Abierta**:
  - **Última vez** en un hueco oscuro: «Última vez · jue 4 — 4×9 · 80 kg ·
    RPE 8». Sin historial: «Primera vez». (Es el `lastSummary` de hoy.)
  - Línea de estado: «↑ Progresión · {por qué}» (lima) o «Personalizado» +
    «Volver a lo recomendado» (quita todo menos sustituir y nota).
  - Filas `StepField` horizontales, una por parámetro: **Series · Reps (o
    Tiempo) · Peso · RPE** (RPE solo si el ejercicio lo lleva, `trackRpe`).
    Los que el tipo de entrada no usa no salen (`fieldsFor` de hoy). Pasos:
    series y reps 1, peso el paso de la progresión del ejercicio (2,5 si no
    tiene), RPE 0,5, tiempo 5 s.
  - Un valor cambiado va en naranja con «recom. {valor}» debajo de su nombre.
  - **Fuera de rango** (§3.1): bajo la fila de reps, en naranja pequeño, «Fuera
    del rango del programa: esta sesión no cuenta para la progresión».
  - **Sustituir**: pastillas con el original («{nombre} (programa)») y las
    alternativas, y «Otro ejercicio…» que abre el selector de ejercicios de
    siempre. Alternativas: las del mismo patrón de movimiento del catálogo
    (lo que ya use el selector para sugerir), máximo 4.
  - **Añadir nota**: un campo de texto en hueco oscuro, guardado al salir.

### 5.3 De dónde sale lo recomendado

Los valores arrancan en lo que haría el Workout sin nada preparado:

- **Peso**: `todayWeight` (`src/utils/sessionText.js`), que ya usa
  `progressionChip` y si no el último.
- **Tiempo**: `suggestedTime` del chip si lo hay.
- **Reps, series, RPE**: los del programa (el motor no recomienda reps; el
  programa sí las fija).
- **Por qué**: `chip.why` / `chip.reason` («+2,5 kg», «Repite: hizo 9 de 10»).

Solo se guarda en `nextOverrides` lo que el entrenador cambia: un ejercicio sin
tocar no lleva override y sigue la progresión.

**Probar C13-03**

- [ ] Preparar desde la ficha abre en la sesión que toca; el segmentado cambia de sesión sin salir y marca con un punto las que tienen cambios.
- [ ] Cada ejercicio abierto enseña la última vez y su recomendación («↑ +2,5 kg» o «Repite»).
- [ ] Subir el peso pone la fila en naranja con «recom. …» y el ejercicio pasa a «Personalizado»; «Volver a lo recomendado» lo deshace.
- [ ] Bajar las reps de un 8–12 a 6 enseña el aviso de fuera de rango; dejar solo las series cambiadas, no.
- [ ] Sustituir enseña el original y las alternativas; «Otro ejercicio…» abre el selector.
- [ ] RPE solo sale en los ejercicios que lo llevan.
- [ ] Guardar vuelve a la ficha y la sesión sale «Preparada».
- [ ] Enviar (sin app) vuelve a la ficha con la hoja Enviar abierta y las preparadas marcadas.
- [ ] Enviar (con app) sube lo preparado, como hoy.
- [ ] Desde «Ajustar» en Enviar, «Listo, volver a enviar» vuelve con lo marcado y el mensaje actualizado.

## 6. Fase C13-04 — Envíos, texto de WhatsApp y estado de cada sesión

### 6.1 El registro de envíos

`client.sends = [{ id, templateIds: [...], sentAt, via: 'whatsapp' }]`, el más
reciente al final, guardando los últimos 30.

- Se añade al pulsar «Abrir WhatsApp» en la hoja Enviar (§7.4), antes de abrir
  la hoja de compartir: no se puede saber si de verdad se mandó. El aviso
  «{C y D} enviadas» lleva **Deshacer** (`showToast` ya admite una acción), que
  quita ese envío.
- Va en la ficha que se guarda en la cuenta: `buildClientCard`
  (`src/utils/clientSave.js`) añade `sends`. `applyClientCard` ya lo recupera
  (copia todos los campos). Es jsonb: **sin SQL**. Actualizar C10 §2.3.
- Los envíos a la app de un cliente con app siguen siendo `overridesSentAt`;
  no van aquí.

### 6.2 El estado de cada sesión

Función pura nueva `sessionStatus(templateId, { sends, override, log,
weekStart })` en `src/utils/sessionStatus.js`, con tests. Devuelve, por este
orden:

1. **`done`** — hay un entreno de la sesión esta semana (`sessionPlan` ya lo
   calcula: `isDone`). Con su día.
2. **`prep`** — hay algo preparado sin gastar y es posterior al último envío
   que la incluye (`override.updatedAt > sentAt`): cambiado y sin mandar.
3. **`sent`** — el último envío que la incluye es posterior a su último
   entreno. Con su fecha.
4. **`none`** — nada de lo anterior.

Nada de esto se guarda: si se borra el entreno, vuelve sola a «Enviada».

### 6.3 El texto de WhatsApp

`sessionToText` (`src/utils/sessionText.js`) acepta varias sesiones y lo
preparado:

- Varias sesiones: un bloque por sesión con su cabecera («Sesión C · Pierna
  volumen»), separados por una línea en blanco; el «cómo contestar» una sola
  vez al final. La cabecera con el nombre del cliente, solo una vez arriba.
- Por ejercicio, con lo preparado: el nombre del sustituto si lo hay, la receta
  con las series y reps preparadas, el peso preparado (si no, `todayWeight`
  como hoy) y el RPE.
- La nota va en su propia línea, debajo, empezando por `↳ ` y **sin dos
  puntos**. El lector (§8) ignora las líneas que empiezan por `↳`.
- Con una sola sesión el texto es el de hoy más lo preparado.

**Probar C13-04**

- [ ] Enviar C y D juntas: un solo mensaje con las dos sesiones, cada una con su cabecera.
- [ ] Lo preparado sale en el mensaje: el peso, las series, el nombre del sustituto y la nota en su línea.
- [ ] Al volver de compartir, las dos salen «Enviada · {día}» y el aviso tiene Deshacer; Deshacer las devuelve a como estaban.
- [ ] Cambiar algo de una sesión enviada la pasa a «Preparada» (hay que reenviarla).
- [ ] Borrar el entreno de una sesión hecha la devuelve a «Enviada».
- [ ] Recuperar la cuenta en otro móvil conserva qué se envió y cuándo.

## 7. Fase C13-05 — La pestaña Programa

Lo de la pestaña Programa de la ficha (`ClientsScreen.jsx` ~340-380 y
`src/components/ClientSessions.jsx`). La cabecera y las pestañas son las de
C11-11. Maqueta: `clientes-sin-app-14.html`, contraste «sin anidar» (las
secciones sin fondo propio; solo llevan fondo las filas y los botones, como el
resto de la app).

### 7.1 Programa (con y sin app)

- Título de sección «PROGRAMA».
- Tarjeta compacta: nombre del programa, «Etapa N · {nombre} · semana X de Y» y
  la barra de semanas (la de `HomeProgramCard`). La nota de etapa terminada de
  hoy (`stageFinishedStaying`) se queda, en una línea debajo. Se van de aquí la
  adherencia, el ritmo y la carga de `ProgramCardDetail`.
- Debajo, separado, `ProgramActions`: **Editar · Ver programa · ⋯**.
- El ⋯: el menú de hoy, con **Asignar programa** primero.

### 7.2 Acciones (sin app)

Título «ACCIONES» y tres filas grandes, en este orden. Icono en su tile,
título, subtítulo que cambia con el estado y galón:

| Acción | Subtítulo | Color |
|---|---|---|
| **Preparar sesión** | «C · 2 cambios · D · 1 cambio» en naranja; si nada, «Series, reps, peso, sustituir o notas» | nunca relleno |
| **Enviar sesión** | «C · D sin enviar»; con todo enviado, «✓ C y D enviadas · dom 18:02» en lima | lima si la que toca no está enviada |
| **Apuntar sesión** | «Esperando C y D · pega su respuesta»; si nada enviado, «Pega su respuesta o apunta a mano» | azul si la que toca está enviada |

- Preparar abre la pantalla (§5) en la que toca.
- Enviar y Apuntar abren sus hojas (§7.4).
- Congelado (M01 §4.5): las tres con PRO y al paywall, como el EMPEZAR de hoy.
- De otra cuenta (N-19): no salen.

Clientes con app: no llevan esta sección; mantienen su «Próxima sesión» de hoy,
que abre la Preparar nueva.

### 7.3 Sesiones (sin app)

- Título «SESIONES» con el número.
- Una fila por sesión de la etapa, sin la tarjeta grande:
  - letra, nombre;
  - debajo, en naranja lo preparado («Prensa 150 kg · Curl femoral → Nórdico ✎»),
    o si no «N ejercicios · última hace 8 días»;
  - a la derecha, la píldora del estado (§6.2): «Sin enviar» gris, «Preparada»
    naranja, «Enviada · dom» azul, «✓ lun» lima sin fondo.
- La que toca (`sessionPlan`, como hoy) lleva el filo lima a la izquierda, la
  letra en lima y «· toca».
- Las hechas esta semana bajan a «HECHAS ESTA SEMANA», sin fondo.
- Desaparecen la `TodayCard`, los EMPEZAR por fila, el compartir por fila y el
  botón «Apuntar sesión pasada».
- Las sesiones libres (`ClientFreeSessions`) siguen debajo como hoy.

### 7.4 Las hojas (`DragSheet`)

- **Sesión** (al tocar una fila):
  - letra y nombre, píldora de estado y «N cambios preparados»;
  - los ejercicios con lo que hará (lo preparado en naranja y lo de antes
    tachado; la nota debajo);
  - abajo, **Empezar** (lima) · **Preparar** · **Enviar** (o «Reenviar»);
  - si está hecha: «Ver en Historial».
- **Enviar**:
  - una fila por sesión pendiente con su estado o lo preparado, un círculo para
    marcarla y «Ajustar» (o «Cambiar» si ya tiene algo), que abre Preparar en
    esa sesión;
  - marcada de entrada: la que toca si no está enviada, o la que se pidió;
  - debajo, el mensaje tal como saldrá (§6.3);
  - **Abrir WhatsApp** → registra el envío (§6.1) y abre `Share.share`.
- **Apuntar**:
  - arriba, pastillas con las sesiones pendientes («C · enviada»), elegida la
    primera enviada;
  - tres filas:
    - **Pegar su respuesta** → `PasteWorkout` con esa sesión;
    - **Apuntar a mano** → los días de la hoja de hoy (`DayChips`) y el Workout
      en modo registro;
    - **Empezar ahora** → el Workout en vivo.

**Probar C13-05**

- [ ] Programa: tarjeta compacta con nombre, etapa y semana, y debajo Editar · Ver programa · ⋯; el ⋯ empieza por Asignar programa.
- [ ] Cliente sin app sin nada enviado: Enviar en lima con «C · D sin enviar».
- [ ] Con la C enviada: Apuntar en azul con «Esperando C».
- [ ] Preparar con cambios: su subtítulo dice cuántos en naranja y la fila de la sesión los nombra.
- [ ] Las sesiones son filas; la que toca lleva el filo lima; las hechas bajan a «Hechas esta semana».
- [ ] Tocar una sesión abre su hoja con los ejercicios y Empezar · Preparar · Enviar.
- [ ] Apuntar → Pegar abre el pegado con la sesión elegida; A mano deja elegir el día.
- [ ] Cliente con app: tarjeta compacta y botones nuevos, sin la sección Acciones; su Preparar es la nueva.
- [ ] Cliente congelado: las tres acciones llevan PRO.

## 8. Fase C13-06 — Pegar la respuesta

`src/screens/PasteWorkoutScreen.jsx` y el lector de `sessionText.js`.

- **Varias sesiones**: `parseSessionText` parte el texto en bloques. Empieza
  bloque nuevo cada línea de cabecera que nombra una sesión («Sesión D», «D ·
  Torso volumen»). Devuelve `{ blocks: [{ header, templateId?, lines }] }`; con
  una sola sesión, un bloque (compatibilidad: quien lea `header`/`lines`
  recibe los del primero).
- La revisión enseña un bloque por sesión, cada uno con **su día** (`DayChips`).
  Por defecto: el día que diga el texto si lo dice; si no, hoy.
- Un bloque sin nada contestado no se apunta (sale tachado, como las líneas que
  no encajan).
- **Lo enviado cuenta como contestado**: «ok», «hecho» o «✓» detrás de los dos
  puntos = lo que se le mandó en esa línea (lo preparado si lo había).
- **Sustitutos**: la línea con el nombre del sustituto va al hueco del original
  con `replaces` (§3.3), sin crear un ejercicio suelto.
- Las líneas `↳` (notas) se ignoran.
- **Duplicado**: si ya hay un entreno de esa sesión ese día, el bloque avisa «Ya
  apuntaste la C el jueves» con dos salidas, **Reemplazar** o **Apuntar
  aparte**.
- Al guardar, cada bloque es un `startSession(..., { forClient, loggedAt,
  logOnly: true, prefill })` + guardado, uno detrás de otro (lo de hoy, en
  bucle), y gasta lo preparado según §3.2.

**Probar C13-06**

- [ ] Pegar una respuesta con C y D: salen dos bloques, cada uno con su día, y se apuntan dos entrenos.
- [ ] «ok» detrás de una línea apunta lo que se le mandó (lo preparado si lo había).
- [ ] La línea del sustituto se apunta como sustituto del original.
- [ ] Un bloque sin respuestas no se apunta.
- [ ] Pegar dos veces el mismo texto avisa del duplicado y deja reemplazar o apuntar aparte.
- [ ] La línea de la nota (↳) no sale como ejercicio.

## 9. Fuera de esta spec

- Que el entrenador apunte entrenos de un cliente **con** app (el registro
  mixto, `clientes-sin-app-logica.md` §4): aparcado.
- Avisos o recordatorios automáticos de sesiones enviadas sin respuesta.
- Mandar por otra vía que no sea la hoja de compartir del sistema.

## 10. Fases

| Fase | Estado | Commit | Depende de |
|---|---|---|---|
| C13-01 Lo preparado: datos, consumo y progresión | pendiente | — | — |
| C13-02 El Workout con lo preparado | pendiente | — | C13-01 |
| C13-03 La pantalla Preparar | pendiente | — | C13-01 |
| C13-04 Envíos, texto y estado | pendiente | — | C13-01 |
| C13-05 La pestaña Programa | pendiente | — | C13-03, C13-04 |
| C13-06 Pegar la respuesta | pendiente | — | C13-01, C13-04 |

Orden: 01 primero (es la base y lleva los tests); 02, 03 y 04 pueden ir en
paralelo (tocan archivos distintos: Workout, `NextSessionScreen`,
`sessionText`/`clientSave`/`sessionStatus`); luego 05 y 06.

Textos nuevos en `es.json` y `en.json`. Al terminar, C05 §3.1 («Preparar no
aplica» a los sin app) queda superado: anotarlo allí.
