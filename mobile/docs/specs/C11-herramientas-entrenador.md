# Spec — Lo que el entrenador hacía en Excel

> Tema: conexión
> En corto: Lo que los entrenadores hacen hoy en hojas de cálculo con macros, dentro de la app: dar de alta a un cliente en un solo formulario, apuntar medidas y tests, pedir una revisión periódica que el cliente rellena desde su móvil, calcular pesos por % del 1RM (y progresar así) y sacar el programa o un informe de progreso en PDF.
> Inicio: 2026-12-14
> Fase C11-01 · hecho · Alta en un solo formulario · §3
> Fase C11-02 · hecho · Medidas y tests · §4
> Fase C11-03 · pendiente · Revisión: el entrenador la pide · §5
> Fase C11-04 · pendiente · Revisión: el cliente la rellena y la envía · §6
> Fase C11-05 · pendiente · Revisión: le llega al entrenador · §7
> Fase C11-06 · hecho · La ficha del cliente, repensada · §8
> Fase C11-07 · pendiente · Calculadora de % del 1RM · §9
> Fase C11-08 · pendiente · Progresión por % del 1RM · §10
> Fase C11-09 · pendiente · El programa en PDF · §11
> Fase C11-10 · pendiente · Informe de progreso en PDF · §12
> Fase C11-11 · hecho · Pestañas de la ficha como páginas · §14
>
> Estado: **escrita, sin implementar** (23-nov-2026). Sale del análisis de qué
> hacen los entrenadores personales en Excel (plantillas de Etsy, macros VBA)
> cruzado con lo que ya tiene la app, revisado con el usuario el mismo día. Los
> pagos y la facturación quedan fuera: van en su propia spec. C11-06 y C11-08
> esperan diseño (maqueta y decisiones de §10.4); el resto se puede implementar
> con lo que hay aquí. C11-09 y C11-10 añaden un módulo nativo (`expo-print`):
> **no van por actualización OTA**, exigen binario nuevo.

---

## 1. Problema

Un entrenador con 15-30 clientes suele llevar, aparte de la app de turno, un
Excel con:

- una **ficha de alta** con todos los datos de golpe (contacto, objetivo, nivel,
  lesiones, peso y medidas de partida);
- una hoja de **seguimiento**: peso semanal, perímetros, tests, gráficas;
- un **check-in** periódico que el cliente rellena (Google Form o WhatsApp) con
  sueño, estrés, energía, agujetas y peso;
- una **tabla de % del 1RM** para sacar los pesos de cada semana;
- la **rutina en PDF** para imprimir o mandar, y un **informe de progreso** al
  mes.

En la app, hoy:

| Qué | Cómo está | Problema |
|---|---|---|
| Alta | `DragSheet` con nombre + con/sin app (`ClientsScreen.jsx` ~3713) | Para el resto hay que entrar en la ficha → Info → buscar cada casilla |
| Peso | `client.bodyWeight[]` a mano en Info, y `entry.bodyWeight` del recap del cliente | Dos sitios, nadie los junta |
| Medidas, tests | No existen | — |
| Check-in | No existe; solo el RPE de sesión del recap | — |
| % 1RM | `oneRm.js` calcula e1RM; la progresión «Por esfuerzo» (P10) ya convierte e1RM + RPE en peso | No hay tabla visible ni forma de prescribir «75 %» |
| PDF | `ProgramDetailScreen` (`setPrintingProgram`) enseña el programa en pantalla; C05-04 comparte una sesión como texto | No sale de la app como documento |
| Notas por ejercicio | `exConfig.trainerNote` en el editor | Ya está. Fuera de esta spec |
| Ejercicios propios | `CustomExerciseScreen` | Ya está (sin imágenes). Fuera |

**Fuera de alcance** (decidido con el usuario, 23-nov):

- Pagos, bonos, facturación, agenda y asistencia: spec propia; agenda y
  asistencia, después de las imágenes de ejercicios.
- PAR-Q, anamnesis o consentimiento formal: si el entrenador lo necesita, lo
  escribe en Notas.
- Fotos de progreso y ayuda de discos: llegan con las imágenes.
- Nutrición: nunca.
- La cola «Revisar» con respuesta por sesión y la plantilla que se adapta a la
  ficha (maqueta `docs/mockups/entrenador-revision-ficha.html`, 1A–1C y 2B):
  spec propia. Esta spec **captura** los datos que 2B usará (§3.7), pero no
  adapta nada.
- Medidas y tests para quien entrena solo: v1 es solo del lado entrenador.

## 2. Decisiones cerradas

1. **El entrenador decide** a qué clientes pide la revisión y cada cuánto. Por
   omisión, a nadie.
2. **La revisión viaja como una sesión**: sube con el historial, cuenta como
   «sin revisar» y sale en el Historial del cliente en la ficha. Sin chat.
3. **Solo clientes con app** la reciben en su móvil. A uno sin app el
   entrenador se la puede apuntar él (§7.3), igual que apunta sus entrenos (C05).
4. **Medidas y tests son un mismo modelo**: una métrica con nombre y unidad, y
   valores con fecha (§4.1). Un test de 1RM es una métrica más, ligada a un
   ejercicio, y alimenta el % del 1RM (§9, §10).
5. **Los datos se quedan donde se capturan** (peso en la ficha, peso del recap,
   peso de la revisión) y las vistas los **juntan por fecha** (§4.3). No se
   migra nada.
6. **«Objetivo»** usa las mismas preguntas y opciones que el onboarding
   (`answers`: `goal`, `level`, `daysPerWeek`, `sessionMinutes`, `equipment`,
   `limitations`), con la misma forma que ya usa `generateProgramForClient`.
   Única excepción: el **objetivo** admite además los propios del entrenador
   (§3.5). Todo opcional. `daysPerWeek` es **disponibilidad del cliente**, un dato de
   la ficha; **nunca** se copia como campo del programa ni de la etapa (las
   sesiones de una etapa ya son los entrenos por semana).
7. **PDF con `expo-print`** (HTML → PDF) y `expo-sharing`, que ya está. Sin
   servidor.
8. Todo texto nuevo en `es.json` y `en.json`, añadiendo claves línea a línea
   (nunca reescribiendo el JSON). Tono: amigable, no coloquial; las acciones del
   usuario en primera persona.

---

## 3. Fase C11-01 — Alta en un solo formulario

Maqueta: [`docs/mockups/alta-cliente-4.html`](../mockups/alta-cliente-4.html),
pantalla «1 · Alta» (v1–v3 son pasos anteriores; la v4 iguala las tarjetas a
las de Info en la ficha, §8). La idea, tomada de
reclutar una tropa en un juego de estrategia: **la ficha se construye mientras
escribes** y **crear el cliente es reclutarlo**. Tiene que ser fácil de recorrer
y dar gusto rellenarlo, sin volverse un juego: cada recompensa dice algo útil.

### 3.1 La pantalla

El `DragSheet` de alta pasa a ser una **pantalla apilada** «Nuevo cliente · nº
17» (el número es el que tendrá: todos los clientes + 1, la misma cuenta que el
plan gratis y que el contador de §3.6), con cabecera estándar
(atrás · título) y botón **Crear cliente** fijo abajo. Solo el nombre es
obligatorio y una ficha creada solo con nombre funciona como hoy.

De arriba abajo:

1. **Carta del cliente** (pegada arriba al hacer scroll, §3.2).
2. **Atajo «Como otro cliente»** (§3.4).
3. **Seis secciones numeradas**, con **las mismas tarjetas que Info en la
   ficha** (§8): sueltas, radio `radius.md`, separación `spacing.sm`. Lo que se
   aprende aquí se encuentra igual al abrir su ficha. Solo la primera abierta.
   Cada sección:
   - Cabecera como `InfoSection`: título en mayúsculas a la izquierda, a la
     derecha un **resumen de lo puesto** (gris tenue y corto si está vacía:
     «Nombre y app», «Las de hoy», «Opcional»…) y galón de 12 que gira al
     abrir. Delante del título, lo único propio del alta: un círculo pequeño
     (20) con el número, que al completarse se rellena de lima con check.
   - Al abrir, una línea fina separa la cabecera del contenido, como en la ficha.
   - Abrir una cierra la que estuviera abierta y hace scroll para dejarla
     debajo de la carta.
   - Al final, la **línea de lo que da** (§3.3) y el botón **«Listo · {siguiente
     sección}»**: gris con «Saltar · …» mientras la sección está vacía, lima con
     check cuando está hecha. Al tocarlo, el círculo da un golpe de sello (escala
     1 → 1,45 → 1), la sección se cierra y se abre la siguiente. El de la última
     dice «Listo · Crear cliente», cierra la sección y el botón de abajo da un
     pequeño salto.

| # | Sección | Campos | Hecha cuando |
|---|---|---|---|
| 1 | **Cliente** | Nombre o alias* · ¿Usará la app? Con app (PRO) / Sin app · **Cliente desde** (fecha, hoy por omisión) | hay nombre |
| 2 | **Contacto** | Nombre completo · Teléfono · Correo | algún campo |
| 3 | **Objetivo** | Objetivo · Nivel · Días por semana · Minutos · Material · Limitaciones | objetivo, nivel y días |
| 4 | **Medidas** | Peso · Cintura · «Añadir medida» (cadera, pecho, brazo, muslo… §4) | peso o alguna medida |
| 5 | **Cuestionario de seguimiento** | Enviárselo: Nunca · Semanal · Cada 2 semanas · Mensual · Qué día le llega (L…D) | «Nunca», o frecuencia y día |
| 6 | **Notas y etiquetas** | Notas · Etiquetas (las existentes + «+ Nueva») | nota o etiqueta |

Detalle por sección:

- **Cliente.** Con cuenta de entrenador, la sección está hecha con nombre **y**
  con/sin app elegido (ninguno viene marcado, como en el sheet de hoy, así que
  sin elegir no se puede crear). «Con app / Sin app» tal cual el sheet de hoy, con su candado PRO
  (`gates.newConnectedClient`). **Sin cuenta de entrenador también se pregunta**
  (revisado 14-dic): «Con app» abre crear la cuenta (`TrainerSyncModal`) y,
  creada, queda elegido; sin cuenta, no elegir es «sin app» y el cuestionario
  no sale. **Cliente desde** guarda `client.createdAt`, que
  ya existe (`'YYYY-MM-DD'`, hoy lo pone `createClient`); se deja cambiar para
  quien ya entrenaba con él antes. Debajo, gris: «Si ya entrenaba contigo antes,
  pon cuándo empezó.» No se admite fecha futura.
- **Contacto.** Los campos que ya están en Info (`fullName`, `phone`, `email`).
- **Objetivo.** §3.5. Chips de selección única salvo Limitaciones
  (múltiple, con «Ninguna» exclusiva, `toggleExclusive`).
- **Medidas.** Peso en la unidad de la preferencia. Cintura va
  siempre; «Añadir medida» muestra las demás de `METRIC_DEFAULTS` y cada una
  tocada añade su campo. Lo que se rellene queda en `client.metricIds` y en
  `client.measures` con la fecha de hoy (C11-02); el peso, en `client.bodyWeight`.
- **Cuestionario de seguimiento.** Solo con app; con «Sin app» la sección
  desaparece y el resto se renumera. Arriba, gris: «Un cuestionario corto que
  le llega al móvil y rellena en un minuto. Sus respuestas aparecen en su
  ficha, en Progreso.» Debajo, lo que pregunta, con un icono por cosa: sueño ·
  energía · estrés · agujetas · ánimo · peso (§5.1). Con «Nunca» la vista
  previa se apaga y el día se oculta. Guarda `client.checkIn` con `every`,
  `weekday` y `ask` por omisión (§5.2). La fecha del primero sale de
`checkInDue.js` (se crea aquí y la reutiliza C11-04). Hasta C11-03 se guarda y
no se envía: C11-03 envía también a los clientes que ya lo tengan activado.
Es la «revisión» de §5–§7: en pantalla
  siempre se llama **cuestionario de seguimiento**, nunca «revisión».
- **Notas y etiquetas.** Notas con el placeholder de hoy («Objetivos, lesiones,
  preferencias, observaciones…»). Etiquetas como en Info; «+ Nueva» se
  convierte en un campo en línea (Intro guarda y la deja marcada, Esc o vacío
  cancela) y la añade a `tagRegistry`.

### 3.2 La carta del cliente

Una tarjeta `surface` pegada arriba (sticky) que se rellena sola:

- **Inicial** en círculo con el **color de identidad** que le tocará
  (`nextIdentityColor`, el mismo que asigna `createClient`): fondo del color al
  18 % y letra del color, como en la lista de Clientes. Sin nombre, «?» gris.
- **Icono del móvil** abajo a la derecha de la inicial, el mismo de la lista de
  Clientes: aparece con un pequeño salto al elegir «Con app» (y haber nombre) y
  se va con «Sin app».
- **Anillo** alrededor de la inicial que se llena con las secciones hechas
  (hechas / visibles).
- Nombre en Barlow; debajo, gris: «Alta hoy» o «Cliente desde **12 mar 2025**»
  · teléfono · «Ojo: rodilla» si hay limitaciones.
- A la derecha, **«4/6 · Ficha»**; con todas, «6/6 · Completa» en lima y la
  carta se enmarca en lima.
- **Barra de 6 tramos** (5 sin app), uno por sección en su orden. Al completarse
  una, su tramo se enciende con un estirón vertical y sube **«+ Contacto»** en
  lima desde él (1,1 s, se desvanece). Solo la primera vez que se completa cada
  una en esta pantalla.
- **Tres datos** bajo la barra, separados como en Clientes: Objetivo · Nivel ·
  Semana («3d × 60′»). Vacíos, «—» gris; al ponerse, salto corto.

### 3.3 Lo que da cada sección

Una línea en hueco oscuro al final de cada sección, apagada (45 %) hasta que la
sección tiene lo suyo. **La app hace las cosas: nunca «te digo», «te doy»,
«te cuento».**

| Sección | Apagada | Encendida |
|---|---|---|
| Cliente (con app) | — | «Al crearla, su **código** para conectar el móvil queda listo.» |
| Cliente (sin app) | — | «Sus entrenos se apuntan **desde tu móvil**.» |
| Contacto | — | «Llamada y WhatsApp a **un toque** desde su ficha.» |
| Objetivo | «Con objetivo, nivel y días, las plantillas que encajan salen primero.» | «Encajan **N plantillas** para {objetivo}, {días} días. Salen las primeras al asignar programa.» |
| Medidas | — | «Primer punto de su gráfica, con fecha de **hoy**. Desde aquí se mide todo.» |
| Cuestionario | «Elige cada cuánto y qué día: aquí sale la fecha del primero.» | «El primero le llega el **lunes 30 nov**.» / con Nunca: «No se le envía. Se puede activar cuando quieras desde su ficha.» |

Hasta que asignar programa ordene por la ficha (spec aparcada), la línea
encendida dice solo «Encajan **N plantillas** de Budi para {objetivo}, {días}
días», sin prometer que salgan primero.

«N plantillas» = las de Budi que da `rankArchetypes` con esas respuestas y
puntuación ≥ la de la tercera (las que el onboarding enseña de entrada). Con un
objetivo propio (§3.5) no hay N: sale la línea apagada. Las plantillas del
entrenador entrarán cuando tengan objetivo y nivel (spec de asignar plantilla,
aparcada; maqueta `alta-cliente-3.html` pantallas 2 y 3).

Bajo el botón de abajo, gris: sin nombre «Solo el nombre es obligatorio · lo
demás, cuando quieras»; con nombre «Se puede crear ya y completar el resto desde
su ficha»; completa, «**Ficha completa.** Lista para programar.» El botón dice
**«Crear cliente · ficha 4/6»** en cuanto hay nombre.

### 3.4 Atajo «Como otro cliente»

Botón bajo la carta. Abre la lista de clientes (la del selector de hoy, con
búsqueda) y copia del elegido **Objetivo** y **etiquetas**, solo en lo que
esté vacío; nunca nombre, contacto, medidas ni cuestionario. Después abre
«Objetivo» para revisarlo.

«Desde contactos» (rellenar con la agenda del móvil) **no entra**: necesita
`expo-contacts`, que es nativo (binario nuevo) y, según cómo se use, el permiso
de contactos. Queda como idea aparte.

### 3.5 Objetivo: opciones

Mismas opciones que el onboarding salvo el objetivo, reutilizando sus listas,
no copiándolas:

- **Objetivo**: los de Budi (`IDENTITY_OPTIONS`: músculo, fuerza, glúteo y
  pierna, calistenia) **más los propios del entrenador**, como las etiquetas:
  registro `goalRegistry: [{ id, name }]` en el estado del entrenador, «+ Nuevo»
  igual que en etiquetas; renombrar y borrar con pulsación larga (§8.6).
- **Nivel**: **Principiante · Intermedio · Avanzado**, cada chip con su línea
  debajo: «hasta 6 meses» · «6 meses a 2 años» · «más de 2 años». Ids de
  siempre (`beginner`, `intermediate`, `advanced`); textos nuevos para el lado
  entrenador (el onboarding sigue con los suyos, que hablan en primera persona).
  **La carta, la ficha y cualquier lista usan la misma palabra.**
- **Días por semana** 2–6 · **Minutos** `TIMES` (30, 45, 60, 90).
- **Material**: los presets de `EQUIP_PRESETS` como en `AdjustSheet`
  (gimnasio · casa · peso corporal · otro → chips de `EQUIP_IDS`).
- **Limitaciones**: `LIMIT_IDS` (ninguna · hombro · lumbar · rodilla).

### 3.6 Crear: el reclutamiento

Al tocar «Crear cliente»:

1. El botón se rellena desde el dedo (el de U13, 450 ms).
2. `createClient(name, { withApp, fields })`: el resto de campos (incluido
   `createdAt` si se cambió) entra en el **mismo `set`** que crea la ficha, para
   que la subida a la cuenta (`uploadLocalClients` / la invitación) ya los lleve.
   `createClient` devuelve el resultado del paywall o el id: si el plan gratis
   lo para, **no se pierde nada** (todo el formulario vive en el estado de la
   pantalla) y al volver del paywall sigue relleno.
3. Pantalla de **«Nuevo en tu equipo»** (commit aparte, después del formulario) sobre la misma ruta (no apila otra):
   - La carta cae **como un sello** (de escala 0,3 y −8° a 1,08 y +1,5° a 1,
     550 ms, rebote) con la inicial grande, el icono del móvil si es con app,
     nombre, «Con app · desde hoy» y chips: objetivo · nivel · días y «Ficha
     completa» en lima o «Ficha 4/6».
   - Onda lima doble y chispas desde la carta (18, 0,9 s).
   - **Contador del equipo**: «16» gris → «17» con salto, «clientes · quedan 3
     en tu plan» y una barra de cuadraditos del plan gratis donde se enciende
     uno más. Con PRO, solo el contador.
   - Debajo, lo siguiente que haría, en un grupo:
     **Asignar programa** (lima; debajo, la mejor plantilla de §3.3 o «Elige
     plantilla o empieza de cero») → ficha en la pestaña Programa con «Asignar
     programa» abierto · **Enviarle su código** (solo con app; el código a la
     derecha en lima; debajo, «Funciona en cuanto le asignes un programa», porque
     el código no conecta sin programa) → el mismo compartir de hoy · **Abrir su ficha** («Faltan
     2 secciones, sin prisa» o «Todo listo») → ficha en Info.
   - «Dar de alta a otro» en azul: vacía el formulario y vuelve arriba.
   - Atrás desde aquí vuelve a Clientes, no al formulario.

Movimiento con Reanimated (anillo, tramos, sello, chispas, contador), nunca
`Animated` de RN. Con «reducir movimiento» del sistema, todo aparece sin
animar. Vibración (`expo-haptics`, ya instalado): ligera al completar una
sección, media en el sello.

### 3.7 Modelo

```js
client.profile = {            // «Objetivo»; null o ausente = sin rellenar
  goal,                       // id de IDENTITY_OPTIONS o de goalRegistry
  level, daysPerWeek, sessionMinutes, equipment, limitations,
}
state.goalRegistry = [{ id, name }]   // objetivos propios, como tagRegistry
```

`goal` guarda el **id de identidad** (`'glutes_legs'`), no el par
`discipline`/`goal` del motor; al generar o puntuar se traduce con
`IDENTITY_OPTIONS` y un objetivo propio pasa como sin objetivo. El resto, forma
idéntica a `answers` del onboarding. Se edita igual en Info (§8). Viaja en la
copia de la cuenta (C10-05) porque va dentro de la ficha; `goalRegistry` hay que
añadirlo a `backupPayload.js` junto a `tagRegistry`. La copia en la nube de la
ficha (`buildClientCard` en `clientSave.js`) **copia campo a campo**: hay que
añadir `profile` (y `checkIn`, y las medidas de C11-02), y llevar los objetivos
propios con su nombre como ya van las etiquetas (`{ id, name }`), sumándolos a
`goalRegistry` en `applyClientCard`. Detalle en `docs/mockups/alta-ficha-logica.md` §3.

Textos: todos nuevos en `es.json` y `en.json` bajo `clients.new.*`, línea a
línea.

### 3.8 Probar en dispositivo

**Probar C11-01**

- [ ] Clientes → «+»: pantalla «Nuevo cliente · nº N», solo «Cliente» abierta, carta con «?» y «Crear cliente» apagado hasta escribir el nombre.
- [ ] Escribir el nombre: la inicial sale con su color, el anillo y el primer tramo se encienden y sube «+ Cliente»; el botón pasa a «Crear cliente · ficha 1/6».
- [ ] «Con app» enseña el icono del móvil en la inicial; «Sin app» lo quita, oculta el cuestionario y la carta pasa a 5 tramos.
- [ ] Cambiar «Cliente desde» a una fecha pasada: la carta dice «Cliente desde …»; tras crear, la ficha guarda esa fecha. Una fecha futura no se puede elegir.
- [ ] Los círculos numerados tienen el número centrado; al completar una sección pasan a check.
- [ ] «Saltar · …» con la sección vacía y «Listo · …» en lima con ella hecha; al tocarlo, golpe de sello, se cierra y se abre la siguiente; el último lleva al botón de crear.
- [ ] Objetivo: niveles Principiante / Intermedio / Avanzado con su línea; la carta usa la misma palabra. Con objetivo, nivel y días sale «Encajan N plantillas».
- [ ] «+ Nuevo» en objetivo: escribir uno, queda elegido y aparece en el siguiente alta.
- [ ] Cuestionario: Semanal y lunes → «El primero le llega el lunes …»; «Nunca» apaga la vista previa y oculta el día.
- [ ] «Como otro cliente»: copia para programar y etiquetas sin tocar el nombre ni lo ya puesto.
- [ ] Crear solo con nombre: sello, contador +1 y la ficha queda igual que con el alta de antes.
- [ ] Crear rellenando todo: «Ficha completa» en el sello; en Info sale todo, el peso en su lista y las medidas con fecha de hoy, y el cuestionario activado.
- [ ] Desde «Nuevo en tu equipo»: Asignar programa abre la ficha en Programa con el asignar abierto; Enviarle su código abre el compartir; Abrir su ficha va a Info; atrás vuelve a Clientes.
- [ ] Con el plan gratis lleno, intentar crear: sale el paywall y, al volver, el formulario sigue relleno.
- [ ] Sin cuenta de entrenador: se pregunta con/sin app; «Con app» abre crear la cuenta y, creada, queda elegido y sale el cuestionario. Cerrándola sin crearla, sigue sin elegir.
- [ ] «+ Nueva» etiqueta (y «+ Nuevo» objetivo) con el check del teclado: se crea una sola.
- [ ] Con «reducir movimiento» activado en el sistema: todo funciona sin animaciones.

---

## 4. Fase C11-02 — Medidas y tests

### 4.1 Modelo

Catálogo de métricas: las de serie viven **solo en el código**
(`METRIC_DEFAULTS`, nombre por clave de traducción) y en el estado del
entrenador van **solo las propias** (revisado 14-dic: así no hay migración y la
copia solo lleva lo propio, como `tagRegistry`):

```js
metrics: {                         // solo las propias del entrenador
  [id]: { id, name, unit, kind: 'test', better: 'up' | 'down' | null,
          exerciseId?: string }     // 1RM ligado a un ejercicio: llega con C11-07
}
```

`METRIC_DEFAULTS` (en `src/utils/metrics.js`, nombre traducible por clave):
cintura, cadera, pecho, brazo, muslo, gemelo (cm, `better: null`), % de grasa
(`down`). Tests: ninguno por defecto; el entrenador crea los suyos con nombre y
unidad libre (kg, cm, s, reps, m) y si «más es mejor». El **test de 1RM** ligado
a un ejercicio (nombre «1RM · {ejercicio}», unidad la de peso) **se mueve a
C11-07**, que es quien lo usa.

Valores, en la ficha:

```js
client.metricIds = ['waist', 'hip', ...]   // qué se le sigue a este cliente (orden de pantalla)
client.measures  = [{ date: 'YYYY-MM-DD', values: { [metricId]: number } }]  // una fila por día
```

Unidades: en el sistema de la preferencia de peso (kg → cm, lb → in), como hace
ya el peso (O04-05). Se guarda siempre en métrico y se convierte al pintar.
Solo convierten `cm` (→ in) y `kg` (→ lb); el resto (s, reps, m, %) se pinta
tal cual. El peso de la ficha deja de pintarse en «kg» fijo.

Copia en la nube (`buildClientCard`): `metricIds`, `measures` y `metrics` con
las definiciones propias que usa el cliente (`{ id, name, unit, kind, better }`);
`applyClientCard` suma al registro las que falten, como las etiquetas. Copia
local: `metrics` junto a `tagRegistry` en `backupPayload`.

### 4.2 Dónde se apunta

- En el alta (§3, «Medidas»).
- En Info de la ficha, sección **Medidas**, que **sustituye a «Peso corporal»**
  y ya es la de C11-06 (§7.2b) salvo la gráfica, que llega con C11-06:
  selector en pastillas Peso · cada métrica de `client.metricIds`; debajo, la
  lista de la elegida (fecha + valor + quitar, que quita solo ese valor).
  «+ Apuntar» abre una hoja con fecha (hoy por defecto), peso y un campo por
  cada métrica de `client.metricIds`. «Elegir qué sigo» edita
  `client.metricIds` y deja crear métricas nuevas.
- En la revisión del cliente (§6), las que el entrenador marque.

### 4.3 Juntar por fecha

`src/utils/bodySeries.js`, puro y con tests:

```js
bodySeries(client, clientLog, checkIns, metricId) // → [{ date, value, source }]
// metricId 'bodyWeight' junta: client.bodyWeight, entry.bodyWeight del log y checkIn.bodyWeight.
// Mismo día y varias fuentes: gana la revisión, luego la ficha, luego el recap.
```

La usan la ficha (§8), el informe (§12) y el % del 1RM (`exerciseId` → último
test).

### 4.4 Probar en dispositivo

**Probar C11-02**

- [ ] Info → Medidas y tests → «Elegir qué sigo»: marcar cintura y cadera; «Apuntar» pide solo esas dos.
- [ ] Crear un test «Salto vertical · cm · más es mejor» y apuntarlo dos días distintos: salen las dos filas.
- [ ] El peso se apunta en la misma hoja que las medidas y sale en la pastilla Peso, en la unidad de la preferencia.
- [ ] Con preferencia en lb, las medidas salen en pulgadas y al volver a kg vuelven a los mismos cm.
- [ ] Restaurar una copia de la cuenta en otro móvil: las métricas propias y los valores siguen ahí.
- [ ] Quitar un valor de una medida en un día con varias: solo se va ese valor.

---

## 5. Fase C11-03 — Cuestionario: el entrenador lo pide

### 5.1 Qué pide

```js
client.checkIn = null | {
  every: 1 | 2 | 4,          // semanas
  weekday: 0..6,             // 1 = lunes; el día en que «toca»
  since: 'YYYY-MM-DD',       // desde cuándo cuenta (al activarla, hoy)
  ask: { wellbeing: true, bodyWeight: true, metricIds: ['waist'], note: true },
  updatedAt: ISO,
}
```

**Bienestar** son cinco escalas de 1 a 5 fijas en v1: sueño, energía, estrés,
agujetas/dolor, ánimo. Escala con extremos rotulados («Muy mal» … «Muy bien»;
en estrés y dolor, invertida en el texto, no en el número: 5 siempre es lo
bueno, para que las medias se lean igual).

### 5.2 Dónde se configura

- En el alta (§3, «Cuestionario de seguimiento»), solo frecuencia y día; `ask` por omisión:
  bienestar + peso + nota + las medidas de `client.metricIds`.
- En Info, sección **Cuestionario de seguimiento**: «Enviárselo» (Nunca · Semanal · Cada 2 semanas · Mensual), día,
  y qué incluye (bienestar · peso · cada medida · nota).
- En sin app, la sección no ofrece pedirla: explica que la apunta él (§7.3).

### 5.3 Cómo viaja

Por un canal propio, como las prescripciones (`overrides`), para no tocar la
firma del programa:

- **Servidor** (`supabase/schema.sql`, el único): columna
  `trainer_clients.checkin_json jsonb` + `checkin_updated_at timestamptz`, y la
  función `trainer_upload_checkin(p_slot_id uuid, p_checkin jsonb)` calcada de
  `trainer_upload_overrides` (mismo `security definer`, mismo `SLOT_GONE`).
  `null` = ya no se pide. Al vaciar un hueco donde hoy se pone
  `overrides_json = null` (schema.sql ~605), también `checkin_json = null`.
- **Sync** (`supabaseSync.js`): `uploadCheckIn(slotId, checkIn)`; la lectura
  del cliente (`seatShape` / `downloadSlotProgram`) añade `checkIn: data.checkin_json ?? null`.
- **Store**: nuevo `kind: 'checkin'` en `_send` (rama junto a `overrides`),
  marca `checkInDirty` en el cliente y se limpia al subir sin cambios en vuelo
  (mismo patrón E55). `sendCheckIn(clientId)` se llama al guardar la sección
  Seguimiento; la cola de reintentos (`_setQueued`) ya lo cubre.
- **Los ya activados en el alta** (C11-01 guarda `checkIn` sin enviarlo): al
  llegar esta fase, todo cliente con hueco y `checkIn` sin subir se envía una vez.

**Después de desplegar: volver a ejecutar `schema.sql`** en Supabase. Un móvil
antiguo del cliente no lee la columna: simplemente no ve la revisión.

### 5.4 Probar en dispositivo

**Probar C11-03**

- [ ] Ficha de un cliente con app → Info → Seguimiento: «Enviárselo» semanal, el lunes; sin errores y sin aviso de pendiente tras guardar con red.
- [ ] Lo mismo sin red: queda en cola y se envía al volver la red.
- [ ] Desactivarla: en el móvil del cliente deja de pedirse (§6).
- [ ] Cliente sin app: la sección no deja pedirla y explica que se apunta desde Historial.

---

## 6. Fase C11-04 — Cuestionario: el cliente lo rellena y lo envía

### 6.1 Cuándo toca

`src/utils/checkInDue.js`, puro y con tests:

```js
checkInDue(request, checkIns, today) // → { due: 'YYYY-MM-DD' } | null
```

- La fecha que toca es el último `weekday` ≤ hoy que cae en el ciclo
  `every` contado desde `since`.
- Está pendiente si no hay ninguna revisión con `date >= due`.
- **No se acumulan**: si se saltó dos, solo se pide la última.
- Sin `request` o sin asiento: `null`.

El cliente guarda la petición recibida en `clientSync.checkInRequest` al bajar
el programa/overrides (`checkAndPullProgramUpdates`); `null` la borra.

### 6.2 El aviso

Maqueta: `docs/mockups/cuestionario-1.html` (pantallas 1 y 2).

En **Entreno**, encima de la sesión de hoy mientras esté pendiente, una
tarjeta con la anatomía de `StageEndCard` (ceja, título Barlow, texto, botón a
todo el ancho). La ceja va en el azul del entrenador, con su punto, como todo
lo que viene de él:

> DE {ENTRENADOR}
> **TU CUESTIONARIO**
> Un minuto: cómo estás esta semana. {Entrenador} lo usa para ajustar tus entrenos.
> 🌙 Sueño · ⚡ Energía · +3 · ⚖ Peso
> [RELLENAR]

La fila de debajo del texto enseña lo que se va a preguntar (iconos de 14 px y
nombre; a partir del tercero, «+N»), para que se vea que es poco.

Sin botón de cerrar: se va al enviarlo. Enviado, la tarjeta pasa a una sola
línea hasta el siguiente: ceja «Cuestionario enviado» en gris con punto lima y
«{Entrenador} ya lo tiene. El próximo, el *lunes 15 dic*.».

Además, **una notificación local** el día que toca a las 9:00
(`expo-notifications`, ya instalado), programada al recibir o cambiar la
petición y cancelada al enviarlo. Si el cliente tiene las notificaciones
denegadas, solo la tarjeta.

### 6.3 El formulario

Pantalla apilada «Tu cuestionario · {fecha}», en este orden y solo con lo que
pide `ask`:

1. **Bienestar**: cinco tarjetas (icono, nombre, y a la derecha «4 de 5» en
   lima al responder). Escala de cinco botones en un hueco oscuro; la elegida
   en lima. Debajo, los extremos en texto pequeño:

   | Pregunta | 1 | 5 |
   |---|---|---|
   | Sueño | Muy mal | Muy bien |
   | Energía | Sin energía | A tope |
   | Estrés | Mucho | Nada |
   | Agujetas o dolor | Mucho | Nada |
   | Ánimo | Muy bajo | Muy bueno |

2. **Peso de hoy**: parte del último peso conocido; «−» y «+» de 0,1 en su
   unidad. Sin tocarlo no cuenta como respondido («El último: 72,2 kg · toca ±
   para cambiarlo o déjalo»).
3. **Medidas pedidas**: un campo por medida (nombre y unidad los manda el
   entrenador dentro de la petición: `ask.metrics: [{ id, name, unit }]`, para
   que el cliente no necesite el catálogo).
4. **Nota**: «Algo que deba saber {Entrenador}», opcional.

Arriba, una barra de segmentos (uno por pregunta) que se llena al responder,
como la carta del alta (§3.2). Nada obligatorio salvo tocar al menos un dato:
el botón fijo abajo, «Enviar a {Entrenador} · 6/7», está apagado hasta entonces;
debajo, «Responde lo que quieras: nada es obligatorio».

**Enviado**: el relleno del botón sale del dedo y aparece un sello («Enviado a
{Entrenador}», semana del …) con una onda lima y vibración de éxito. Debajo,
**frente al anterior**: cada respuesta de escala con sus cuadraditos y
«mejor» (lima) · «peor» (naranja) · «igual» (gris). Es lo que gana el
cliente: ver que va a mejor. Abajo, la fecha del próximo y «Volver a Entreno».

### 6.4 Modelo y subida

```js
checkIns: [{ id, date, timestamp, due, wellbeing: { sleep, energy, stress, soreness, mood },
             bodyWeight, values: { [metricId]: number }, note }]
```

Array propio en el store, **nunca dentro de `workoutLog`** (así ninguna
estadística, racha, carga ni adherencia tiene que filtrarlo).

En `uploadHistoryToTrainer`, después de `uploadScope`:

```js
const sent = [...entries, ...checkIns.filter(afterLink).map((c) => ({ ...c, kind: 'checkin', exercises: [] }))];
```

y se sube `sent`. Así el servidor no cambia (`_merge_history` funde por `id`,
las lápidas de `deletedLogIds` valen igual y `sessions_count` las cuenta, que es
lo que las hace «sin revisar»). `afterLink` = posteriores a `clientSync.linkedAt`,
igual criterio que las sesiones libres.

El cliente ve sus revisiones enviadas en su Historial como una tarjeta
compacta (fecha, peso, medias de bienestar, nota). Puede borrar una: lápida en
`deletedLogIds`, como una sesión.

### 6.5 Probar en dispositivo

**Probar C11-04**

- [ ] Con la petición cada semana en lunes, abrir el móvil del cliente un lunes (o con la fecha simulada en el panel de desarrollo): sale la tarjeta «Tu cuestionario» en Entreno, con lo que se pide debajo del texto.
- [ ] A las 9:00 de ese día llega la notificación; tocarla abre «Tu cuestionario».
- [ ] El formulario solo enseña lo pedido; con una medida pedida, sale con el nombre que puso el entrenador.
- [ ] La barra de arriba avanza con cada respuesta y el botón cuenta «n/total»; sin responder nada está apagado.
- [ ] Enviar: sello, comparación «mejor / peor / igual» con el anterior y fecha del próximo; en Entreno la tarjeta pasa a «Cuestionario enviado».
- [ ] El cuestionario sale en el Historial del cliente y no cambia ni la racha ni la carga ni la adherencia.
- [ ] Saltarse dos semanas: al abrir solo se pide una.
- [ ] Enviar sin red: se sube al volver la red, como un entreno.

---

## 7. Fase C11-05 — Cuestionario: le llega al entrenador

### 7.1 Bajada

En `downloadClientHistory`, antes de `mergeClientLog`, se separan:

```js
const isCheckIn = (e) => e.kind === 'checkin';
clientLogs[clientId]     ← solo las que NO son revisión (como hoy)
clientCheckIns[clientId] ← las revisiones, fundidas por id con la misma regla
```

`remoteSessionsCount` sigue siendo el total del servidor, con los
cuestionarios dentro. La muesca «sin revisar» es **solo de entrenos**: se
calcula con `remoteSessionsCount − clientCheckIns[id].length` y
`lastSeenSessionsCount` se guarda con esa misma resta. El cuestionario tiene
su propio aviso (§7.2) y su propio leído:

```js
clientCheckIns[clientId] = [{ ...checkIn, readAt: ISO | null }]  // readAt: solo en el móvil del entrenador
```

`clientCheckIns` entra en la copia de la cuenta y en `backupPayload`.

**Compatibilidad**: un móvil del entrenador con la versión anterior pondría la
revisión en el log como un entreno vacío. Por eso `mergeClientLog` y el pintado
del Historial **descartan `kind: 'checkin'`** también en código que no sea el de
bajada (defensa barata), y la versión que pide revisiones es la misma que sabe
recibirlas.

### 7.2 Dónde se ve

Maqueta: `docs/mockups/cuestionario-1.html` (pantallas 3 a 5).

- **Clientes**: con un cuestionario sin leer, la 2.ª línea de `ClientRow` es
  el aviso «Cuestionario nuevo · {cuándo}» en lima (`meta.color = accent`) y
  la fila lleva botón **Leer** (`cta`, icono nuevo `read` en `CTA_ICON`: hoja
  lima con dos renglones recortados). Leer abre la hoja de lectura sin entrar a
  la ficha. Leído, la fila vuelve a lo de antes. Va por encima de los avisos de
  C08 salvo los de conexión.
- Un cuestionario **pendiente y vencido hace más de 3 días** es otro aviso de
  la fila (C08), «Cuestionario sin enviar · N días», en naranja y sin botón,
  al nivel de «Bajando el ritmo».
- **Ficha**: con uno sin leer, un mensaje **encima de las pestañas** (se ve en
  todas): fondo `surface`, filo izquierdo lima de 3 px, «Cuestionario nuevo» y
  «{Nombre} lo ha enviado {cuándo} · semana del …», botón lima **Leer**. Se va
  al leerlo.
- **Hoja de lectura** (`DragSheet`): título «Cuestionario · {fecha}», debajo
  «Enviado …· media 3,6 · la anterior 3,4». Lista agrupada con una fila por
  pregunta: nombre (y el extremo si es 1 o 5), cinco cuadraditos (naranja si
  es 1–2, lima si no), el número y el cambio frente al anterior (+1 lima, −2
  naranja, = gris). Peso con su diferencia, medidas igual. La nota del cliente
  en un bloque oscuro «Nota de {Nombre}». Botones: «Ver la evolución» (Info →
  Cuestionario) y **Leído** (lima). Abrirla pone `readAt`.
- **Historial** sigue siendo solo de entrenos: el cuestionario no va ahí.

### 7.2b Info → Medidas y Cuestionario

Las dos secciones de Info usan **la misma gráfica**, la anatomía de T11
(`carga-t11-3.html`): título en versales grises, selector en pastillas,
cifra con su chip de cambio, línea en el tiempo con eje a la derecha, y la
lectura en chips.

- **Cuestionario** (resumen cerrado: «Semanal · media 3,6», o «1 nuevo» en lima):
  1. Configuración (§5.2) en una fila: «Semanal, los lunes», «Próximo: lunes
     15 dic · lo que pide», y «Cambiar».
  2. **Evolución**: selector Media · Sueño · Energía · Estrés · Agujetas ·
     Ánimo. Cifra = media de las últimas 4; chip «+0,8 frente a las 4
     anteriores» (lima si sube, naranja si baja). Eje 1–5. Pie: «5 es siempre
     lo bueno: en estrés y agujetas, 5 = nada».
  3. **Pregunta a pregunta**: tabla 4 anteriores · últimas 4 · cambio.
  4. **Enviados**: los 5 últimos (fecha, media, peso, «con nota»; «Nuevo» si
     no está leído). Tocar uno abre la hoja de lectura. «Ver todos» si hay más.
- **Medidas** (peso y medidas en una sola sección, C11-02): selector Peso ·
  cada medida que se sigue; cifra = el último con chip «desde el inicio»;
  «+ Apuntar» arriba a la derecha. En peso, los puntos que vienen del
  cuestionario van huecos y los apuntados por el entrenador rellenos, con su
  leyenda en chips (`bodySeries` da el `source`).

`checkInSeries(checkIns, key)` y `checkInCompare(checkIns, n = 4)` en
`src/utils/checkInStats.js`, puras y con tests: la media por cuestionario
ignora lo no respondido; sin 8 cuestionarios, la comparación usa la mitad de
los que haya y sin 2 no sale.

### 7.3 Apuntarla el entrenador

En la ficha de un cliente sin app (y también con app, por si se la dicta por
teléfono): en Historial, el menú «Apuntar» que ya ofrece entreno ofrece
también **Cuestionario**, que abre el mismo formulario (§6.3) con todo visible. Se
guarda en `clientCheckIns` con `byTrainer: true`. Si el cliente pasa a la app,
viaja con lo apuntado (C05-03 sube `entries`; incluir ahí las revisiones con
el mismo `kind`).

### 7.4 Probar en dispositivo

**Probar C11-05**

- [ ] El cliente envía un cuestionario: en el móvil del entrenador la fila dice «Cuestionario nuevo · hoy» en lima con botón Leer, y la muesca «sin revisar» no cambia.
- [ ] Leer desde la fila abre la hoja con todo lo enviado y el cambio frente al anterior; al cerrarla la fila vuelve a lo de antes.
- [ ] Con uno sin leer, abrir la ficha: el mensaje sale encima de las pestañas en cualquiera de ellas; Leer → Leído y el mensaje se va.
- [ ] Info → Cuestionario: la gráfica cambia al elegir cada pregunta, la tabla compara las últimas 4 con las 4 anteriores y tocar un enviado abre su hoja.
- [ ] Info → Medidas → Peso: el peso del cuestionario sale como punto hueco junto a los apuntados.
- [ ] Historial de la ficha no enseña cuestionarios.
- [ ] El cliente borra su cuestionario: tras sincronizar desaparece también del entrenador.
- [ ] Un cliente con cuestionario semanal que no lo envía en 4 días: la fila dice «Cuestionario sin enviar · 4 días» en naranja.
- [ ] Entrenador → cliente sin app → Historial → Apuntar → Cuestionario: se guarda leído y sale en Info.
- [ ] Ese cliente pasa a la app: en su móvil aparece el cuestionario apuntado.

---

## 8. Fase C11-06 — La ficha del cliente, repensada

Maqueta aprobada: `docs/mockups/ficha-cliente-2.html` (10-dic). Detalle
escrito el 15-dic tras revisar el código; se hace **antes** de C11-03…05, así
que el Cuestionario de Info empieza solo con su configuración (§8.5).

### 8.1 Qué cambia

Info deja de ser un cajón y es **la hoja del alta en modo ver**: las mismas
secciones, en el mismo orden y con los mismos campos que `NewClientScreen`.
Lo rellenado al crear se ve; lo saltado lo dice cada sección.

Orden:

1. Tarjeta de **resumen** (§8.3).
2. Las del alta: **Cliente · Conexión · Contacto · Objetivo · Medidas ·
   Cuestionario · Notas y etiquetas**. Conexión va justo detrás de Cliente:
   responde al «¿Usará la app?» del alta y es lo primero que se mira.
3. Separadas con `spacing.xl`: **Estado** (Facturación oculta por ahora, 15-dic).
4. «Eliminar cliente», como hoy.

De dónde sale cada una:

| Hoy | Pasa a |
|---|---|
| Datos personales: alias | Cliente (con «Cliente desde») |
| Datos personales: nombre completo, teléfono, correo | Contacto |
| Datos personales: notas | Notas y etiquetas |
| Estado: etiquetas | Notas y etiquetas |
| Estado | Estado, solo el estado |
| Medidas (C11-02) | Medidas, con gráfica (§8.4) |
| Conexión | Conexión, segunda; mismo contenido |
| Facturación | sin cambios |
| — | Objetivo y Cuestionario, nuevas en Info |

### 8.2 Las secciones

**Tarjetas sueltas** de `InfoSection` (título a la izquierda, resumen a la
derecha, galón), con radio `radius.md` y separación `spacing.sm`. El radio se
le pasa desde Info (prop `style`): el editor de programas y el resumen de
sesión, que también usan `InfoSection`, no cambian.

**Sin círculo de hecho.** Lo que falta va en el resumen:

- vacía → «Completar» en lima;
- a medias → «{resumen} · faltan N» con «faltan N» en lima;
- completa → solo el resumen.

Cuándo está completa (las mismas reglas que `doneKeys` del alta):

| Sección | Completa con | «faltan N» cuenta |
|---|---|---|
| Cliente | nombre | — |
| Conexión | siempre (dice el estado) | — |
| Contacto | nombre completo, teléfono o correo | — |
| Objetivo | objetivo, nivel y días | esos tres; minutos, material y limitaciones son opcionales |
| Medidas | un peso o una medida apuntados | — |
| Cuestionario | frecuencia elegida (también «Nunca»); sin app: «Solo con app», sin aviso | — |
| Notas y etiquetas | una nota o una etiqueta | — |

**Se edita en el sitio**, como hoy: pastillas al tocarlas, textos al salir del
campo (`updateClientInfo`). Sin botón Guardar.

**Mismas piezas que el alta, sin copiarlas.** Los cuerpos de Contacto,
Objetivo, Cuestionario y Notas y etiquetas salen de `NewClientScreen` a
`src/components/clientForm.jsx` como componentes controlados
(`value`, `onChange(patch)`). El alta les pasa su `form`; Info, los campos del
cliente (`profile.*`, `checkIn.*`, `tags`, `notes`…) y guarda cada cambio.
El `Chip`, `Field`, `Input` y `AddChip` del alta van con ellos.

- **Cliente**: nombre o alias y «Cliente desde» (`createdAt`) con
  `BillDateSheet` sin días futuros. Resumen «{nombre} · desde {fecha}».
- **Conexión**: lo de hoy (código, «Darle acceso», sin app…).
- **Contacto**: nombre completo, teléfono, correo. Resumen «teléfono · correo».
- **Objetivo**: los campos del alta (§3.5). Resumen «Objetivo · Nivel · N días ×
  M′ · Material» y las limitaciones en naranja.
- **Notas y etiquetas**: notas y las etiquetas en pastillas con «+ Nueva».
  Resumen «etiquetas · nota».
- **Estado**: las tres pastillas de hoy. Resumen = el estado en su color, sin
  el contador de etiquetas.

### 8.3 Resumen y cabecera

**Cabecera de la ficha** (encima de las pestañas, se ve en todas): ‹ · avatar
con su color y el icono de app si está conectado (el del alta) · nombre ·
última actividad. La tarjeta del programa no se repite aquí.

**Tarjeta de resumen** (solo en Info, `radius.md`; piezas en `surface`
separadas por huecos de 2 que dejan ver `bg`, no por rayas; `spacing.xl` de
aire hasta las secciones):

- Arriba, solo si hay limitaciones: «Ojo: {limitaciones}» en naranja. «Cliente
  desde» está solo en la sección Cliente.
- Tres datos: **Objetivo · Nivel · Programa** («Sem 3 de 8» o «Sin
  programa»), valor en `itemTitleQuiet` y etiqueta en `label` debajo; «—» en
  gris si falta. «Sin programa» va en lima y lleva a su pestaña Programa.
- **Llamar** y **WhatsApp**, dos botones a lo ancho, solo el icono en verde:
  - Llamar = `Linking.openURL('tel:<número>')`.
  - WhatsApp = `Linking.openURL('https://wa.me/<prefijo><número>')`, solo
    dígitos.
  - Sin permisos ni `canOpenURL` (obligaría a declarar esquemas en iOS y
    visibilidad de paquetes en Android 11+).
  - Prefijo: si el número empieza por `+` o `00`, el suyo. Si no, el del país
    del móvil (región de `Intl.DateTimeFormat().resolvedOptions().locale`) con
    una tabla corta en `src/utils/phone.js` (España, México, Argentina,
    Colombia, Chile, Perú, Uruguay, Venezuela, Ecuador, EE. UU., Reino Unido,
    Portugal, Francia, Italia, Alemania). País fuera de la tabla: WhatsApp
    apagado, Llamar sigue.
  - Sin teléfono: los dos apagados; tocarlos abre Contacto.

### 8.4 Medidas: la lista

Sin gráfica por ahora (15-dic). Con `bodySeries` (C11-02):

- Una fila de una línea por **Peso** y cada medida que se sigue: nombre, el
  último valor en la unidad preferida y el cambio desde el primer apunte (gris
  salvo `better`: lima si mejora y naranja si empeora). Sin datos: «—».
- **Tocar una fila** abre sus entradas (fecha · valor, la más nueva arriba) con
  «Quitar» en las apuntadas desde la ficha.
- Debajo, dos botones: **+ Apuntar medidas** (lima, la hoja de C11-02) y
  **Añadir nueva métrica** (la hoja de elegir qué se sigue).
- La hoja **Apuntar medidas**: fecha y una fila − valor + (`StepField`
  horizontal, como Preparar) por Peso y cada medida, arrancando en su último
  valor (sin datos, vacía: se toca la cifra y se escribe). Solo se guarda lo
  que se cambia. Pasos: 0,1 en peso y %, 0,5 en cm, 1 en lo demás.
- La lista de apuntes de C11-02 desaparece.
- Puntos huecos para los del cuestionario: llegan con C11-05 (§7.2b).

### 8.5 Cuestionario en Info (hasta C11-05)

- Con app: los campos del alta (cada cuánto, qué día, qué se pregunta). Al
  cambiarlos se guarda `checkIn` con `updatedAt`; se enviará con C11-03.
  Resumen «Semanal, los lunes».
- Con app y sin `checkIn` (dado de alta antes de C11-01): «Completar».
- Sin app: resumen «Solo con app» y dentro «Le llega al móvil: necesita la
  app».
- Evolución, «Enviados» y la hoja de lectura: C11-05 (§7.2b).

### 8.6 Objetivos propios: renombrar y borrar

Los objetivos creados con «+ Nuevo» (`goalRegistry`) se gestionan donde se
eligen, en la sección Objetivo, tanto en el alta como en Info:

- **Pulsación larga** sobre uno propio → hoja «Objetivo propio» con el nombre
  (Guardar arriba si cambia) y «Borrar objetivo». Los de Budi no responden a
  la pulsación larga. Con algún objetivo propio, debajo de las pastillas:
  «Mantén pulsado uno tuyo para renombrarlo o borrarlo».
- **Renombrar**: cambia en todos los clientes (guardan el id).
- **Borrar**: si no lo usa nadie, se borra. Si lo usan, «Lo tienen N clientes:
  se quedarán sin objetivo» y, al confirmar, se borra y se quita de
  `profile.goal` de esos clientes.
- Store: `renameGoal(id, name)` y `deleteGoal(id)`, como `renameTag` /
  `deleteTag`.

### 8.7 Fuera de C11-06

- Los tests ligados a un ejercicio (1RM) salen en Progreso con C11-07.
- La evolución del cuestionario: C11-05.

### 8.8 Probar en dispositivo

**Probar C11-06**

- [ ] Info enseña, en este orden: resumen, Cliente, Conexión, Contacto, Objetivo, Medidas, Cuestionario, Notas y etiquetas; después, con más aire, Estado (sin Facturación); al final, Eliminar.
- [ ] Un cliente recién dado de alta solo con nombre: las secciones vacías dicen «Completar» en lima.
- [ ] Objetivo con objetivo y nivel pero sin días: «… · faltan 1»; con los días, completa aunque falten minutos y material.
- [ ] Lo rellenado en el alta sale igual en Info, con las mismas pastillas.
- [ ] Cambiar nivel o días en Info: se guarda al tocar y el resumen cambia al momento; salir y volver lo conserva.
- [ ] «Cliente desde» se cambia con el calendario y no deja elegir un día futuro.
- [ ] Las etiquetas están en Notas y etiquetas, no en Estado.
- [ ] Llamar abre el marcador con el número. WhatsApp abre el chat del cliente con un número sin prefijo (pone el del país) y con uno «+44…».
- [ ] Sin teléfono, Llamar y WhatsApp salen apagados y llevan a Contacto.
- [ ] Medidas: cada cosa que se sigue sale en una fila con su valor y el cambio desde el inicio; tocarla enseña sus entradas y «Quitar» borra una.
- [ ] Objetivo cerrado solo dice el objetivo (y «faltan N» si falta nivel o días).
- [ ] Resumen: sin «Cliente desde», huecos en vez de rayas; «Sin programa» lleva a la pestaña Programa; Llamar y WhatsApp son solo iconos verdes.
- [ ] Apuntar medidas: cada fila arranca en su último valor; cambiar solo el peso guarda solo el peso.
- [ ] La flecha de volver de la ficha va sin caja.
- [ ] Cuestionario de un cliente con app: cambiar a «Cada 2 semanas» se guarda; en uno sin app dice «Solo con app».
- [ ] La cabecera de la ficha lleva el avatar con su color y el icono de app si está conectado.
- [ ] Pulsación larga en un objetivo propio → Renombrar: el nombre cambia en todos sus clientes.
- [ ] Borrar un objetivo que tienen 2 clientes: avisa, y tras confirmar esos clientes quedan sin objetivo.
- [ ] Pulsación larga en un objetivo de Budi no hace nada.
- [ ] El editor de programas y el resumen de sesión siguen con sus tarjetas de antes.

---

## 9. Fase C11-07 — Calculadora de % del 1RM

### 9.1 Qué enseña

Una hoja «% del 1RM» por ejercicio:

- **1RM de referencia**, con su origen: el último test (`metrics` con ese
  `exerciseId`, §4; crearlo eligiendo el ejercicio entra en esta fase) si lo hay; si no, `recentE1RM` del log (estimado). Los dos
  se ven si existen, y se elige cuál usar. El número se puede editar para
  probar («¿y si fuera 110?») sin guardarse.
- **Tabla por %**: 50 → 100 % de 5 en 5, peso redondeado al escalón del
  ejercicio (`weightStep`/el de la librería, como la progresión).
- **Tabla por reps**: 1 → 12 reps, el peso para hacerlas al fallo
  (`weightForReps(e1rm, reps, 10)`) y su %.

Sin 1RM de referencia: campo vacío con «Escribe un 1RM o hazte un test».

### 9.2 Dónde se abre

- En el entreno, menú del ejercicio (`ExerciseCard`): «% del 1RM».
- En el detalle de ejercicio de Progreso (propio y de cliente).
- Solo ejercicios de peso (no tiempo, no peso corporal sin lastre).

Puro en `src/utils/oneRm.js`: `pctTable(oneRm, step)` y `repsTable(oneRm, step)`,
con tests. La hoja solo pinta.

### 9.3 Probar en dispositivo

**Probar C11-07**

- [ ] Entreno → sentadilla → menú → «% del 1RM»: sale el 1RM estimado y las dos tablas, redondeadas al escalón.
- [ ] Con un test de 1RM apuntado (§4): sale como referencia, y se puede cambiar a la estimada.
- [ ] Escribir otro 1RM: las tablas cambian y al cerrar y abrir vuelve el de verdad.
- [ ] En una plancha (tiempo) no aparece la opción.

---

## 10. Fase C11-08 — Progresión por % del 1RM

### 10.1 Idea

Un tercer «cómo» en la hoja de Progresión cuando sube el **Peso**: hoy
`how: 'rules' | 'effort'` (`progressionForm.js`); se añade `'pct'`. El peso de
cada serie = `% × 1RM de referencia`, redondeado al escalón. Es pariente de
«Por esfuerzo» (P10), que ya convierte e1RM en peso; reutilizar su camino en
`progression.js` en vez de abrir uno nuevo.

```js
progression: { type: 'pct1rm', pct: 75, ref: 'test' | 'estimate' }
```

### 10.2 Cómo progresa

- **Entre etapas**: cada etapa lleva su %. Subir de 70 → 75 → 80 % es crear
  etapas con la escalera que ya existe (`addStageLadder`), no un mecanismo nuevo.
- **Con el 1RM**: si la referencia es la estimada, el peso sube solo cuando
  mejora el e1RM; si es el test, cuando se apunta un test nuevo.

### 10.3 Sin referencia

Primera vez sin test ni e1RM: el entreno propone el último peso usado (o
vacío) y el chip lo dice: «Sin 1RM todavía: apunta un test o haz unas series».

### 10.4 Por decidir antes de implementar

1. ¿Un % por ejercicio para todas las series, o top set + back-off (−X %)? P18
   dejó top set + back-off fuera; si entra, es aquí.
2. ¿Oleaje semanal dentro de la etapa (+2,5 % por semana) o solo por etapas?
3. ¿Recalcular la estimada a mitad de etapa o congelarla al empezar la etapa?
   (congelada es lo que haría un Excel y es más predecible.)
4. Cómo se lee en el chip y en la hoja de Progresión (P18-05 y P19 mandan sobre
   el aspecto).

Pasar el motor por el **visor de progresión** (`scripts/visor-progresion/`)
con 2-3 casos antes de cerrar, como se hizo en P18. Se añaden casillas
**Probar C11-08** al cerrar estas decisiones.

---

## 11. Fase C11-09 — El programa en PDF

### 11.1 Dependencia

`npx expo install expo-print`. Módulo nativo: requiere binario nuevo.

### 11.2 Contenido

`src/utils/programPdf.js` → `programToHtml(program, ctx)`, puro, con test de
humo (que el HTML contiene cada sesión y cada ejercicio). Fondo blanco, para
imprimir; tipografía del sistema; A4.

- Cabecera: nombre del programa, cliente (si es de un cliente), entrenador
  (`trainerSync.trainerName`), fecha.
- Por etapa (o solo la actual, a elegir al exportar): nombre, semanas, y cada
  sesión con su tabla: ejercicio · series × reps · peso de hoy (la misma regla
  que `sessionText`: sugerencia del motor o el último) · descanso · nota del
  entrenador (`trainerNote`). Superseries agrupadas (A1/A2), bloques AMRAP/EMOM
  con su receta, calentamiento en una línea.
- Reutiliza `targetLabel`, `exerciseName`, `sessionSlots` y `variantParts`
  como `sessionText.js`; no se reescribe la receta.

### 11.3 Dónde

- `ProgramDetailScreen` (la vista que ya abre `setPrintingProgram`): botón
  «Exportar PDF» en la cabecera.
- Menú del programa en Programa y en la ficha del cliente.

`Print.printToFileAsync({ html })` → `Sharing.shareAsync(uri, { mimeType: 'application/pdf' })`.
El nombre del archivo: `{programa} - {cliente}.pdf`.

### 11.4 Probar en dispositivo

**Probar C11-09**

- [ ] Programa → menú → «Exportar PDF» → «Etapa actual»: se abre compartir con un PDF que se lee bien impreso en A4.
- [ ] Con superserie, AMRAP y calentamiento: salen agrupados y con su receta.
- [ ] Desde la ficha de un cliente: el PDF lleva su nombre y el del entrenador.
- [ ] Mandarlo por WhatsApp y abrirlo en otro móvil.

---

## 12. Fase C11-10 — Informe de progreso en PDF

### 12.1 Contenido

`src/utils/progressReport.js` → `buildReport(client, log, checkIns, range)`
(datos, puro, con tests) + `reportToHtml(report)`.

- Periodo: últimas 4 · 8 · 12 semanas (elegido al generar).
- Adherencia del periodo y sesiones hechas (las mismas cifras que la lente de
  Adherencia de C08, no otras).
- Récords del periodo y cambio de e1RM de los ejercicios clave (`isKey`).
- Peso y medidas: valor inicial, final y diferencia (`bodySeries`), con una
  gráfica de línea simple en SVG por métrica que tenga ≥ 2 valores.
- Bienestar: media por escala de las revisiones del periodo.
- **Comentario del entrenador**: un campo de texto antes de generar, que va
  arriba del informe.

### 12.2 Dónde

Ficha del cliente → menú → «Informe de progreso»: hoja con periodo +
comentario + «Generar PDF», que comparte como en §11.

### 12.3 Probar en dispositivo

**Probar C11-10**

- [ ] Con la semilla (`npm run seed`) en un cliente: generar el informe de 8 semanas; adherencia y récords coinciden con lo que enseña la app.
- [ ] Un cliente con peso y cintura apuntados en varias fechas: salen sus gráficas y las diferencias.
- [ ] El comentario escrito sale arriba.
- [ ] Sin revisiones ni medidas: esas secciones no salen (sin huecos vacíos).

---

## 13. Orden

1. **C11-07** (calculadora): independiente, pequeña, útil a todos.
2. **C11-09** (PDF del programa): independiente; trae `expo-print` para la 10.
3. **C11-01** y **C11-02**: alta y medidas; la 01 usa la 02 en «Punto de
   partida», así que la 02 va primero o se implementan juntas.
4. Maqueta de **C11-06**, mientras se hacen 03-05.
5. **C11-03 → 04 → 05**: en ese orden (servidor, cliente, entrenador).
6. **C11-06** implementación, **C11-10** (usa `bodySeries` y las revisiones).
7. **C11-08**, cuando estén cerradas sus decisiones.
8. **C11-11** (pestañas como páginas): independiente; solo toca la cabecera de la ficha en `ClientsScreen` y un componente nuevo.

07 y 09 pueden ir en paralelo con 01/02 (no tocan los mismos archivos salvo
locales). 03-05 tocan `useStore.js` y `supabaseSync.js`: de una en una.

---

## 14. Fase C11-11 — Pestañas de la ficha como páginas

Maqueta aprobada: `docs/mockups/ficha-tabs-1.html`, **variante A** (15-dic).

### 14.1 Problema

Las cuatro pestañas de la ficha (Programa · Historial · Progreso · Info) van en
el `TabBar` con la píldora lima, justo debajo del nombre, como un bloque más
de la pantalla. Dentro de Historial el filtro de periodo es **otra** píldora
lima (`SegmentedControl`). Resultado: las pestañas se leen como un control de
la pantalla abierta y no como **las partes del cliente**, y al cambiar el
contenido se sustituye en sitio, sin sensación de ir a otra página.

La solución: la cabecera es el cliente y las pestañas cuelgan de ella,
subrayadas y con icono; una raya de lado a lado separa «el cliente» (arriba) de
«la página» (abajo). La píldora lima queda **solo para filtros**.

### 14.2 Cabecera del cliente

Sustituye a la fila de hoy (`detailHeader`: ‹ · avatar · nombre · última
actividad a la derecha). Misma fila, con el texto en dos líneas:

```
[‹]  (AL)  Ana López
           Con app · entrenó ayer
```

- `paddingHorizontal: spacing.lg`, `paddingTop: spacing.sm2`,
  `paddingBottom: spacing.md`, `gap: spacing.md`, `alignItems: 'center'`.
- ‹: el `backBtn` de hoy, sin cambios.
- Avatar: `ClientAvatar` con `link`, como hoy (C11-06 §8.3). Sin tocar su tamaño.
- Nombre: `textStyles.title`, `text`, una línea con elipsis (`detailName` de hoy).
- Línea de estado debajo: `textStyles.label`, `mutedLight`,
  `marginTop: spacing.xs`. Es `{vínculo} · {última actividad}`:
  - vínculo = `clients.info.link_<linkFor(cliente)>` (las claves ya existen:
    «Sin app», «Esperando código», «Con app», «Se desconectó», «En otra cuenta
    tuya»);
  - última actividad = claves nuevas `clients.trained.today|yesterday|daysAgo`
    («entrenó hoy», «entrenó ayer», «entrenó hace {{count}} días»), con el
    día (`hoy`, `ayer`, `hace N días`) en `labelStrong` y color `text`. Sale
    de `adherenceByClient[id].daysSince`, como `detailLastStr` hoy;
  - sin entrenos: solo el vínculo.
- `detailLast` (la actividad a la derecha) desaparece: ahora va en la línea.
- La nota de solo lectura (`otherAccountNote`) sigue entre la cabecera y las
  pestañas.

### 14.3 Las pestañas: `PageTabs`

Componente nuevo `src/components/ui/PageTabs.jsx`, mismas props que `TabBar`
(`options`, `value`, `onChange`) y cada opción con `icon` (`{ g, gf, a, af }`,
la forma que ya usa `TwoTone`).

- Fila a lo ancho de la pantalla (sin margen lateral), `paddingHorizontal:
  spacing.sm2`, raya inferior `borderBottomWidth: StyleSheet.hairlineWidth`
  en `colors.border`, de lado a lado. **Esa raya es la frontera** entre el
  cliente y la página.
- Cada pestaña: `flex: 1`, columna centrada, `gap: spacing.xs2`,
  `paddingTop: spacing.sm2`, `paddingBottom: spacing.md`; `hitSlop` como el
  `TabBar` (`{ top: 6, bottom: 6 }`); `accessibilityRole="tab"` y
  `accessibilityState={{ selected }}`.
- Icono: `TwoTone` a **20** con trazo **1.9** (un punto más grueso que el
  `strokeFor(20)` = 1.7 de siempre: pedido en la revisión de la maqueta).
  Colores **como `BottomTabBar`** (`TabIcon`): en reposo el icono entero en
  `mutedLight`, **sin lima**; la activa, la parte gris en `text` y la parte
  `a`/`af` en `accent`. El lima solo se ve en la seleccionada.
- **Al pulsar**, un toque de respuesta en el icono, más suave que el de la
  barra de abajo (allí 0.85 → 1.05 → 1 más la animación de cada pieza): solo
  escala, `withSequence(withTiming(0.9, { duration: 90 }), withTiming(1, {
  duration: 140 }))`, sin rebote por encima de 1 ni animación por piezas.
  Únicamente al tocar (como `burst` en `BottomTabBar`); no cuando la pestaña
  cambia por código. También al tocar la que ya está activa.
- Etiqueta: `textStyles.labelStrong`, `mutedLight`; la activa `text`.
- Indicador: raya `accent` de **3** de alto, esquinas de arriba redondeadas (3),
  pegada a la raya inferior (`bottom: -hairline`) y con el **56 %** del ancho
  de la pestaña, centrada. Se desliza al cambiar con la misma animación del
  `TabBar` (`withTiming` 200 ms, `Easing.inOut(Easing.ease)`); la primera medida
  la coloca sin animar.

Iconos (caja 24, en `ClientsScreen` junto a `TABS`):

| Pestaña | Icono | Geometría |
|---|---|---|
| Programa | la pesa del Entreno | `TAB_ICONS.Home` de `BottomTabBar` (se exporta) |
| Historial | calendario redondeado | g: `<Rect x=3.5 y=5 w=17 h=15.5 rx=4/>`, `<Path d="M8 3v3.5M16 3v3.5"/>`; a: `<Path d="M3.5 10.5h17"/>`; af: `<Circle cx=8.5 cy=15 r=1.3/>` |
| Progreso | las barras de Progreso | `TAB_ICONS.Stats` |
| Info | persona | g: `<Circle cx=12 cy=8 r=3.3/>`; a: `<Path d="M5.5 19.5a6.5 6.5 0 0 1 13 0"/>` |

El velo de debajo (`detailTabsScrim` + `NavScrim`) se queda: cuelga ahora de la
raya. `tabsRef` (recorrido U17, «Ficha del cliente») pasa al contenedor de
`PageTabs`; su texto sigue valiendo.

`TabBar.jsx` solo lo usa la ficha: **se borra** con su import. El comentario de
la cabecera de la ficha que habla de «la píldora lima es siempre el filtro» se
reescribe: navegar = subrayado, filtrar = píldora.

### 14.4 Cambiar de página

El contenido de cada pestaña entra deslizando, con `useSlidePages` (el de
Asignar programa y el editor de sesión): cada bloque `activeTab === …` va en un
`Reanimated.View` con `key={activeTab}`, `entering`/`exiting` del hook y
`style={{ flex: 1 }}`. Al tocar una pestaña: `slide(sign(nuevo − actual))` y
luego `setActiveTab`. Cuando la pestaña la elige el código (abrir la ficha
desde la lista, desde el alta o desde un aviso: `openClientHistoryTab`, el
`openClient` de la ruta), `slide(0)`: la página aparece sin deslizar.

### 14.5 Fuera

- Deslizar con el dedo entre páginas: no. Si se pide, va aparte.
- La variante B de la maqueta (barra propia del cliente abajo): descartada.
- Nada cambia dentro de las páginas: el segmentado de Historial y lo de
  Progreso siguen con su píldora lima.

### 14.6 Probar en dispositivo

**Probar C11-11**

- [ ] Abrir un cliente con app que entrenó ayer: debajo del nombre «Con app ·
  entrenó **ayer**»; uno sin app y sin entrenos: solo «Sin app». Con un
  nombre largo, la elipsis no empuja la línea de estado.
- [ ] Las cuatro pestañas van subrayadas, con icono (pesa, calendario,
  barras, persona) y una raya fina de lado a lado debajo. Las de reposo, todo
  gris; solo la activa lleva lima en el icono, y la raya lima debajo.
- [ ] Al tocar una pestaña el icono encoge un poco y vuelve, sin pasarse de
  tamaño; abrir la ficha en una pestaña desde fuera no lo hace.
- [ ] Tocar Info desde Programa: la raya se desliza y la página entra por la
  derecha; volver a Programa: entra por la izquierda. Sin parpadeos ni saltos
  del scroll.
- [ ] En Historial el filtro 7 días / 30 días / Todo sigue siendo la píldora
  lima y ya no se confunde con las pestañas.
- [ ] Abrir la ficha desde el alta (va a Info) o desde «Ver progreso» de la
  lista: la página sale directamente, sin deslizar.
- [ ] Al hacer scroll en cualquier página, las tarjetas se funden bajo la raya
  (el velo sigue ahí).
- [ ] Cliente de otra cuenta: la nota de solo lectura sale entre la cabecera y
  las pestañas, y las pestañas responden.
- [ ] Recorrido de la ficha (?): el paso «Ficha del cliente» señala las
  pestañas nuevas.
- [ ] Tema claro y los otros temas: la raya y los iconos se ven en todos.
- [ ] Al cambiar de página no queda un «fantasma» de la anterior: la vieja
  sale entera por un lado mientras entra la nueva, sin repartirse la altura.
  Al volver a la lista con ‹ tampoco se ve la página un instante.

---

## Fases

| Fase | Estado | Commit | Depende de |
|---|---|---|---|
| C11-01 Alta | hecho, por probar | 9d251317 | C11-02 (punto de partida) |
| C11-02 Medidas y tests | hecho, por probar | ee322031 | — |
| C11-03 Pedir el cuestionario | pendiente | — | schema.sql |
| C11-04 Rellenarlo | pendiente | — | C11-03 |
| C11-05 Recibirlo | pendiente | — | C11-04 |
| C11-06 Ficha | hecho, por probar | 5b848354 | C11-01, C11-02 (evolución del cuestionario: C11-05) |
| C11-07 Calculadora | pendiente | — | — (usa tests de C11-02 si existen) |
| C11-08 Progresión % | pendiente (decisiones §10.4) | — | C11-07 |
| C11-09 PDF programa | pendiente | — | binario nuevo |
| C11-10 Informe PDF | pendiente | — | C11-02, C11-05, C11-09 |
| C11-11 Pestañas como páginas | hecho, por probar | 14cae20a | C11-06 (cabecera con avatar) |
