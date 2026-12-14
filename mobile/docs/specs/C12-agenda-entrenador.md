# Spec — Agenda del entrenador          (archivo: C12-agenda-entrenador.md)

> Tema: conexión
> En corto: Un calendario dentro de Clientes para poner a cada cliente en su hora (una vez o cada semana), apuntar tareas y bloquear huecos; mover o cancelar una cita en dos toques, mandarle el recordatorio por WhatsApp, empezar su sesión desde la cita y contar las citas que ha hecho.
> Fase C12-01 · pendiente · Entradas y series: el modelo y su lógica · §3
> Fase C12-02 · pendiente · Clientes: selector de vista, + flotante y tarjeta «Hoy» · §4
> Fase C12-03 · pendiente · La vista Agenda · §5
> Fase C12-04 · pendiente · Añadir a la agenda · §6
> Fase C12-05 · pendiente · La hoja de la cita: mover, cancelar, no vino, nota · §7
> Fase C12-06 · pendiente · Recordar por WhatsApp y empezar su sesión · §8
> Fase C12-07 · pendiente · Citas hechas y programadas en la ficha · §9
>
> Estado: **escrita, sin implementar** (10-dic-2026). Sale de tres rondas de
> maqueta con el usuario; la de referencia es
> [`docs/mockups/agenda-3.html`](../mockups/agenda-3.html), que se abre en el
> navegador y funciona (los botones «Ahora es» de arriba cambian la hora). Todo
> lo que esta spec no diga se mira ahí. La facturación, los bonos y la
> recuperación de sesiones quedan fuera (§10); C12-07 deja los números de los
> que saldrán. C12-07 espera a la ficha nueva (C11-06), que se está maquetando
> aparte.

---

## 1. Problema

Un entrenador personal lleva su semana en Google Calendar, en una libreta o en
la cabeza: Marta los lunes y jueves a las 7:30, Sergio el miércoles a las 10:30,
«preparar el programa de Javier» antes del jueves, y la comida de 14:00 a 15:30
para que nadie le coloque nada. Nada de eso está en la app, así que la app no
sabe a quién ve hoy, no le puede abrir la sesión que toca cuando llega el
cliente, ni contar cuántas citas ha hecho cada uno.

## 2. Decisiones (ya tomadas con el usuario)

1. **La agenda vive en la pestaña Clientes**, como segunda forma de ver la
   misma sección. No es una pestaña nueva.
2. **Todo es una entrada**: una cita con un cliente, una tarea o un bloqueo.
   Las tres comparten modelo, hoja y acciones; lo que cambia es el tipo. Así
   escala: una clase de grupo será una cita con un cliente-grupo (C06-01, aparcada).
3. **Se guarda la serie, no cada día.** «Marta lunes y jueves a las 7:30» es
   una entrada; los días salen de expandirla. Lo que cambia en un día concreto
   (movida, cancelada, no vino, nota) se guarda como excepción de ese día. Es
   como lo hacen iCal y Google Calendar.
4. **Cancelada solo informa.** Se ve tachada y no cuenta. No cobra, no
   descuenta, no avisa al cliente.
5. **La asistencia es automática.** Una cita que ya pasó cuenta como hecha
   (✓ lima) salvo que el entrenador diga «No vino». Las tareas se marcan a mano.
6. **«Empezar su sesión» no asume que el entreno sea presencial**: abre el
   registro del entrenador (C05) de la sesión que le toca, que sirve igual en
   persona que por videollamada. Si el cliente entrena solo y lo apunta en su
   app, el entrenador no lo pulsa y la cita cuenta igual (decisión 5).
7. **Las cifras de citas van a la ficha del cliente**, no al calendario ni a la
   lista: no son algo que haya que ver siempre (§9).

---

## 3. C12-01 — Entradas y series: el modelo y su lógica

### 3.1 Datos

Una porción nueva del store, `agenda`, dentro del `partialize` de
`store/useStore.js` y del `buildBackupPayload` de
`src/utils/backupPayload.js` (la copia de Drive la lleva; si falta en una copia
vieja, `[]`).

```js
agenda: [
  {
    id: 'ag_…',                 // para siempre
    kind: 'client' | 'task' | 'block',
    clientId: 'client_…',       // solo kind 'client'
    title: 'Comida',            // solo task / block
    start: '07:30' | null,      // null = tarea sin hora (solo task)
    dur: 60,                    // minutos; ignorado si start es null
    // una vez:
    date: '2026-12-09',
    // o en serie (sin date):
    from: '2026-12-01', days: [1, 4], until: '2027-03-31' | null,   // 1 = lunes … 7 = domingo
    note: 'Rodilla: nada de saltos' | null,   // la de toda la serie
    changes: {                  // excepciones, por el día ORIGINAL de la serie
      '2026-12-10': { date?, start?, status?: 'cancelled' | 'noshow', done?: true, note?, removed?: true },
    },
    createdAt: ISO,
  },
]
```

- Fechas como `AAAA-MM-DD` en **hora local** del móvil y horas como `HH:MM`. Nada
  de `Date` con zona en el modelo: una cita a las 7:30 es a las 7:30 aunque el
  entrenador viaje.
- «Cada día» es `days: [1..7]`. No hay más tipos de repetición en esta versión
  (ni cada dos semanas, ni mensual): el usuario no los pidió y se añaden luego
  sin tocar el modelo.
- **Borrar un cliente** quita sus entradas (y entra en el deshacer de C10-07). Un
  `clientId` que ya no existe no se pinta.

### 3.2 Funciones puras — `src/utils/agenda.js`

Todo lo que tiene lógica va aquí, con su `agenda.test.js`. Las pantallas solo
pintan.

| Función | Qué hace |
|---|---|
| `occurrences(agenda, from, to)` | Expande series y sueltas a citas `{ entry, orig, date, start, dur, status, done, note, moved }` entre dos fechas, aplicando `changes`. Una cita movida a otro día cae en su día nuevo. Ordenadas: sin hora primero, luego por hora. |
| `isPast(occ, now)` / `isLive(occ, now)` | Ya acabó / está en curso. `now` se pasa (testeable). |
| `splitSeries(entry, fromDate)` | «Esta y las siguientes»: cierra la serie el día antes (`until`) y devuelve la entrada nueva que empieza ese día, sin `changes`. |
| `applyScope(agenda, { id, orig, action, scope, date?, start? })` | Mover / cancelar / quitar con alcance `one · next · all`. Devuelve la agenda nueva (inmutable). Ver §7.2. |
| `freeSlots(occs, day, now)` | Huecos libres ≥ 45 min entre 7:00 y 21:00 de un día. Hoy se recortan para empezar en `now`. Las canceladas y las tareas no ocupan; las tareas con hora sí. |
| `dayLoad(occs, day)` | Minutos ocupados de 7:00 a 21:00 (para la barra de ocupación, §5.1). |
| `clientCounts(agenda, clientId, from, to, now)` | `{ scheduled, done, noshow, cancelled }` (§9). |
| `repeatText(entry, t)` | «Los lunes y jueves», «De lunes a viernes», «Cada día». |

Las acciones del store (`addAgendaEntry`, `updateAgenda(next)`,
`removeClientAgenda(clientId)`) son finas: reciben el resultado de estas
funciones y lo guardan.

**Probar C12-01**

- [ ] Hacer una copia en Drive con una cita en la agenda y restaurarla en otro móvil: la cita sigue ahí.

---

## 4. C12-02 — Clientes: selector de vista, + flotante y tarjeta «Hoy»

Con la agenda dentro, la cabecera de Clientes se reordena para no gastar alto.
Maqueta: la vista Lista de `agenda-3.html`.

### 4.1 Cabecera

- **`AppHeader` no cambia** (logo · hora · ? · menú).
- Fila del título: `CLIENTES · 6` (o `6/2` sin PRO, como hoy) a la izquierda; a
  la derecha la **nube** (la misma `hdrIconBox` con su punto de estado) y el
  **selector de vista**: dos iconos (lista · calendario) en una pastilla
  `surface2`, con el fondo lima que se desliza al activo (como el `TabBar`, con
  Reanimated). En Agenda el título pasa a `AGENDA`.
- Desaparecen de esta fila «+ Cliente» y «Pegar un entreno»: van al + (§4.3).
- La vista elegida se recuerda entre aperturas (`ui`, persistido en `profile`).

### 4.2 Vista Lista, de arriba abajo

1. **Tarjeta «Hoy · miércoles 9»** (solo si la agenda tiene algo alguna vez;
   un entrenador que no la usa no la ve):
   - las **2 próximas citas** de hoy que no han pasado ni están canceladas: hora,
     avatar, nombre y, a la derecha, «Ahora» (pastilla lima) o «en 1 h 20» en la
     primera;
   - debajo, **una fila resumen** que lleva a la Agenda: «2 clientes más · 2 tareas
     sin hacer ›». Cada parte sale solo si hay algo. Sin citas por delante, la
     tarjeta es solo esa fila: «Sin clientes · 2 tareas sin hacer» o «Sin
     clientes · sin tareas».
   - Tocar una cita abre su hoja (§7).
2. **Cifras**: las tres de hoy (Pendientes · Adherencia · Mejora) en una tira
   baja en vez de las tres tarjetas grandes; mismo filtro al tocarlas.
3. **Buscar · filtrar · ordenar** pegados a la lista: buscador (filtra mientras
   se escribe, «Buscar entre tus 6 clientes»), el botón de filtros de hoy y un
   botón de orden que abre la hoja de orden de hoy.
4. La lista de clientes, igual que ahora.

### 4.3 El + flotante

Botón lima de 56 abajo a la derecha, por encima de la barra de pestañas.

- En **Lista** abre una hoja con, por este orden: **Nuevo cliente** (icono en
  lima; el alta de hoy, o la de C11-01 cuando exista) · **Pegar un entreno** ·
  **A la agenda** (abre §6).
- En **Agenda** abre directamente «Añadir» (§6) en el día que se está viendo.
- El límite del plan gratis sigue igual: «Nuevo cliente» pasa por `gate()`.

**Probar C12-02**

- [ ] Cambiar entre lista y calendario con el selector: el título cambia y, al cerrar y abrir la app, vuelve la última vista.
- [ ] Con 4 citas por delante hoy, la tarjeta enseña 2 y «2 clientes más · …»; a última hora, sin citas, una sola fila «Sin clientes · …».
- [ ] El + en Lista enseña Nuevo cliente primero; en Agenda abre Añadir directamente.

---

## 5. C12-03 — La vista Agenda

Maqueta: la vista Agenda de `agenda-3.html`.

### 5.1 Semana

- Fila del mes: «DICIEMBRE 2026 ⌄» (toca para desplegar el mes), «Hoy» si no
  se está viendo hoy, y flechas ‹ › (una semana; con el mes abierto, un mes).
- Tira de 7 días (L M X J V S D + número); el elegido en lima, hoy marcado.
  Debajo de cada número, una **barra de ocupación** (`dayLoad`) en lima, o en
  el color del cliente si se filtra por uno. Escala con 1 cliente o con 12.
- El **mes** desplegado es una rejilla con la misma barra por día y solo sirve
  para saltar a un día: al tocarlo se cierra y se ve esa semana.
- Deslizar la tira a los lados cambia de semana.

### 5.2 Filtros

Chips: **Todo · Citas · Tareas · Bloqueos · Cliente ›**. «Cliente» abre una
hoja «Ver solo a…» con los clientes; elegido, el chip enseña su avatar y su
nombre con una ✕ para quitarlo.

### 5.3 El día

- Cabecera: «HOY · MIÉRCOLES 9» y a la derecha «5 citas · 2 tareas».
- **SIN HORA**: las tareas sin hora, cada una con su check redondo.
- **POR HORAS** («Con hora» si se filtra por tareas, «Bloqueos» si por
  bloqueos): todo lo que tiene hora, en una lista agrupada:
  - cita: hora y duración · avatar · nombre · debajo la nota o «Le toca B ·
    Fuerza 4 días» (icono de repetir si es serie) · a la derecha su estado:
    ✓ lima (ya pasó), «Ahora», «en 1 h 20» (solo la siguiente), «Cancelada»
    (tachada y apagada), «No vino» (naranja);
  - tarea con hora: igual pero con el check en lugar del avatar;
  - bloqueo: icono de bloqueo y su título.
- **Línea de ahora** en lima con la hora, entre la última que pasó y la siguiente.
- **Huecos libres** (`freeSlots`, solo sin filtro): fila discontinua «+ Libre ·
  15:30 – 18:00»; al tocarla abre Añadir con ese día y esa hora.
- Vacío: «Día libre · Toca + para poner algo»; con filtro: «Nada de esto el
  miércoles 9 · Prueba otro día o quita el filtro».

**Probar C12-03**

- [ ] Una semana con citas: la barra de cada día crece con lo ocupado; filtrando por un cliente, se pinta en su color.
- [ ] Hoy a media tarde: las pasadas con ✓, la línea de ahora en su sitio, la siguiente con «en …» y un hueco libre que empieza ahora.
- [ ] Una tarea sin hora sale arriba; una con hora, en su hora dentro del día.
- [ ] Abrir el mes, tocar otro día: se cierra y se ve esa semana.

---

## 6. C12-04 — Añadir a la agenda

Hoja «Añadir». Todo viene relleno con lo más probable, así que lo normal es
elegir el cliente y pulsar el botón.

1. Tipo: **Cliente · Tarea · Bloqueo** (segmentado; por defecto Cliente).
2. **Quién** (cliente): buscador primero y debajo una tira horizontal de avatares
   que se filtra al escribir. Tarea / bloqueo: un campo de texto («¿Qué hay que
   hacer?» / «Comida, descanso, formación…»).
3. **Cuándo**: los 7 días de la semana que se está viendo.
4. **Hora**: dos ruedas (horas 6–22 · minutos de 5 en 5) con `ScrollView` +
   `snapToInterval` de 40, la fila del centro resaltada, y botones −15 / +15 a
   los lados. Sin librerías nuevas. Por defecto, la próxima hora en punto (hoy)
   o las 9:00. En una tarea, un interruptor «A una hora» (apagado) enseña las
   ruedas.
5. **Dura**: 30′ · 45′ · 60′ · 90′ · **Otra** (abre un − / + de 5 en 5).
   Por defecto 60.
6. **Repetir**: No · Cada semana · Cada día. «Cada semana» enseña los 7 días
   para marcar (marcado el del día elegido).
7. **Nota** (opcional).
8. Resumen de una línea («**Marta Ruiz** · los lunes y jueves · 7:30 – 8:30») y
   el botón lima «Añadir a la agenda», apagado hasta que haya cliente o título.

Desde un hueco libre llega con el día, la hora y la duración del hueco (máximo 60).

**Probar C12-04**

- [ ] Escribir «ma» en Quién: solo quedan los clientes con «ma»; elegir uno y añadir sin tocar nada más.
- [ ] Girar las ruedas y usar +15: la hora del resumen cambia a la vez.
- [ ] Una duración «Otra» de 75 min y repetir lunes y jueves: salen las dos citas cada semana, de 75 min.

---

## 7. C12-05 — La hoja de la cita: mover, cancelar, no vino, nota

### 7.1 La hoja

Al tocar cualquier entrada: avatar (o icono) y nombre; «Miércoles 9 · **18:00 –
19:00** · Dada/Cancelada/No vino»; la repetición («Los miércoles», «· esta,
movida»); la nota si hay. Debajo, botones grandes en fila según el caso:

| Caso | Botones |
|---|---|
| Cita por venir | Mover · **Cancelar** (naranja) · Recordar (§8) · Nota |
| Cita en curso o pasada | Mover · **No vino** / «Sí vino» (naranja) · Nota |
| Cita cancelada | un solo botón lima «Recuperar la cita» |
| Tarea | **Hecha** / «Sin hacer» (lima) · Mover · Quitar |
| Bloqueo | Mover · Nota · Quitar |

En las citas, debajo, la fila «Ficha de Marta · Le toca B · Fuerza 4 días ›»
que abre su ficha.

### 7.2 Alcance en una serie

Mover, cancelar y quitar en una entrada en serie preguntan antes, en una hoja
«¿Qué citas?»: **Solo esta** (por defecto) · **Esta y las siguientes** ·
**Todas**. Lo que hace cada uno (`applyScope`):

| | Solo esta | Esta y las siguientes | Todas |
|---|---|---|---|
| Mover | `changes[orig] = { date, start }` | `splitSeries` y la nueva con la hora y los días corridos | cambia `start` y corre `days` |
| Cancelar | `changes[orig].status = 'cancelled'` | `until = orig − 1` | se quita la serie |
| Quitar | `changes[orig].removed = true` | `until = orig − 1` | se quita la serie |

Una entrada suelta no pregunta. «Todas» en cancelar/quitar se queda con las
citas pasadas fuera del recuento (§9); si eso importa más adelante, se cambia
`until` en vez de borrar.

### 7.3 Mover

Hoja «Mover»: los 7 días de esa semana y las mismas ruedas de §6. El botón dice
lo que va a pasar («Mover al jueves 10 · 18:30») y está apagado mientras no
cambie nada.

### 7.4 Deshacer

Cada acción deja un aviso abajo («Cita cancelada · Deshacer») de 4 s que
devuelve la agenda de antes. Los avisos que no cambian nada (abrir la ficha,
recordar) no llevan Deshacer.

**Probar C12-05**

- [ ] Cancelar solo una cita de una serie: sale tachada ese día y las demás semanas siguen.
- [ ] Mover «esta y las siguientes» de los lunes a los martes 19:00: las pasadas siguen en lunes y las nuevas salen en martes.
- [ ] Marcar «No vino» en una cita pasada y deshacer con el aviso.
- [ ] Marcar una tarea como hecha con su check, sin abrir la hoja.

---

## 8. C12-06 — Recordar por WhatsApp y empezar su sesión

### 8.1 Recordar

En una cita por venir, el botón **Recordar** abre WhatsApp con el mensaje
escrito, para que el entrenador solo pulse enviar:

- Texto: «Hola Marta, mañana a las 7:30 te espero 💪» («hoy» / «mañana» / «el
  jueves 10»), en `es` y `en`.
- Con teléfono en la ficha: `Linking.openURL('https://wa.me/<teléfono en dígitos>?text=…')`.
- Sin teléfono, o si no se puede abrir: `Share.share({ message })` (la hoja de
  compartir del sistema), como ya hace `ClientSessions`.
- No se apunta nada: la app no sabe si se envió.

### 8.2 Empezar su sesión

En una cita **de hoy que aún no ha acabado**, un botón lima grande encima de los
demás: **«Empezar su sesión · B»**, con la sesión que le toca.

- Hace lo mismo que «Empezar sesión B» de la pulsación larga de la lista
  (`actionsStart` en `ClientsScreen.jsx`): `startSession(heroId, { forClient })`,
  con su aviso si hay otra sesión en curso, y si es esa misma, abre el Workout.
  Conviene sacar ese cálculo a una función compartida en vez de copiarlo.
- Solo sale cuando esa función da una sesión: cliente **sin app** con programa.
  A un cliente con app no se le enseña (entrena y apunta él).

**Probar C12-06**

- [ ] Recordar en una cita de mañana de un cliente con teléfono: abre su chat de WhatsApp con «mañana a las …» escrito.
- [ ] Recordar a un cliente sin teléfono: sale la hoja de compartir con el mismo texto.
- [ ] En una cita de hoy de un cliente sin app, «Empezar su sesión · B» abre el Workout con sus pesos; en uno con app, no sale.

---

## 9. C12-07 — Citas hechas y programadas en la ficha

Lo que luego sostendrá los bonos, la facturación y la recuperación de sesiones
(§10). Por ahora solo se cuenta.

- `clientCounts(agenda, clientId, from, to, now)`:
  - **programadas**: las citas del periodo no canceladas;
  - **hechas**: las programadas que ya pasaron sin «No vino»;
  - además `noshow` y `cancelled`.
- Se enseña **solo en la ficha del cliente**, en una línea: «Este mes: 7 de 8
  hechas · 1 no vino · 1 cancelada», con ‹ › para cambiar de mes. Sin citas en
  la agenda, la línea no sale.
- El sitio exacto dentro de la ficha lo fija la maqueta de C11-06 (la ficha
  nueva). Si C11-06 tarda, va como una fila más en la sección de estado de la
  ficha actual.

**Probar C12-07**

- [ ] Un cliente con 8 citas este mes, una «No vino» y una cancelada: la ficha dice «7 de 8 hechas · 1 no vino · 1 cancelada».

---

## 10. Fuera de esta spec

- **Bonos, cobros, recuperar sesiones canceladas**: saldrán de las cifras de
  C12-07 en su propia spec, junto con la facturación.
- **Resumen de la semana** (hechas, no vino, cancelaciones por cliente): buena
  idea, pero necesita un sitio donde volver a ver los pasados, tipo panel de
  «negocio». Queda como idea.
- **Avisos al entrenador** (notificación antes de una cita), **sincronizar con
  Google Calendar**, **reservas por enlace**, **repeticiones cada dos semanas o
  mensuales**, **clases de grupo** (C06-01).
- **Guardar la agenda en la cuenta** (C10): en esta versión va en el móvil y en
  la copia de Drive. Meterla en la cuenta es un cambio de servidor que se decide
  aparte.

## 11. Fases

| Fase | Qué | Depende de | Coste |
|---|---|---|---|
| C12-01 | `agenda.js` + tests, porción del store, copia de Drive, borrar cliente | — | 🟢 |
| C12-02 | Cabecera de Clientes, selector, +, tarjeta «Hoy», cifras en tira | 01 | 🟡 |
| C12-03 | Vista Agenda: semana, mes, filtros, día, ahora, huecos | 01, 02 | 🟡 |
| C12-04 | Hoja Añadir con ruedas | 01 | 🟡 |
| C12-05 | Hoja de la cita, alcance, mover, deshacer | 01, 03 | 🟡 |
| C12-06 | Recordar y Empezar su sesión | 05 | 🟢 |
| C12-07 | Cifras en la ficha | 01, C11-06 | 🟢 |

Textos: todos en `src/locales/es.json` y `en.json` (una clave por línea, sin
reformatear el archivo). Estilos: tokens del tema y `textStyles`, nada de
números sueltos de la maqueta.
