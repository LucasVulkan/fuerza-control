# Spec — Sesiones y Programa del cliente          (archivo: C14-sesiones-y-programa-del-cliente.md)

> Tema: conexión
> En corto: La pestaña Historial de la ficha de un cliente pasa a llamarse Sesiones y enseña lo que viene, empezando por la siguiente, y debajo todo lo hecho. Se filtra por sesión, se aísla un ejercicio en todas las tarjetas, y desde cada sesión se prepara, se envía hasta ahí o se empieza. La pestaña Programa queda con el programa, sus etapas y dos acciones: Preparar y Apuntar sesión.
> Fase C14-01 · pendiente · La cola: qué viene y en qué orden · §4
> Fase C14-02 · pendiente · La pestaña Sesiones · §5
> Fase C14-03 · pendiente · Enviar hasta aquí y el estado de cada sesión · §6
> Fase C14-04 · pendiente · La pestaña Programa · §7
> Fase C14-05 · pendiente · Preparar con «‹ siguiente ›» · §8
>
> Estado: **escrita, sin implementar** (17-dic-2026). Sale de tres rondas de
> maqueta con el usuario el 17-dic; la de referencia es
> [`docs/mockups/lo-que-viene-3.html`](../mockups/lo-que-viene-3.html). Se abre en
> el navegador y funciona: las pestañas Programa y Sesiones del teléfono se tocan,
> y los botones de arriba cambian el caso. **La maqueta se sigue al pie de la
> letra**; lo que no cuadra con la app está en §3 y se decide antes de C14-02.
> Se apoya en [P24](P24-programar-por-filas.md) (la cola de lo preparado, P24-06;
> el formato de lo hecho, P24-09; Preparar, P24-08) y en C13-04 (el texto de
> WhatsApp). **Sustituye a C13-05** (la pestaña Programa de C13) y cambia C13
> §5.1 (el segmentado de Preparar) y §6.2 (el estado de cada sesión).

---

## 1. Por qué

Hoy la ficha de un cliente tiene, en la pestaña Programa, la tarjeta del
programa y debajo una de dos cosas:

- **Sin app**: sus sesiones como las vería en su Inicio (`ClientSessions`), con
  EMPEZAR y «Apuntar sesión pasada».
- **Con app**: un bloque «Siguiente» con Preparar.

El historial va en otra pestaña. No se ve de un vistazo **lo que viene**: qué
toca, qué está preparado, qué se envió. Tampoco se puede preparar más de una
sesión, ni ver cómo va un ejercicio sin abrir sesión por sesión.

## 2. Decisiones cerradas

Con el usuario, 17-dic-2026:

1. **Dos pestañas, cada una con su papel.** Programa = el programa y sus etapas,
   más Preparar y Apuntar. Sesiones = lo que viene y lo hecho. Las pestañas
   quedan **Programa · Sesiones · Progreso · Perfil**: Sesiones ocupa el sitio y
   el contenido de Historial.
2. **Lo que viene, arriba; lo hecho, debajo.** Cada sección se lee desde «ahora»:
   lo que viene en orden de llegada, con la **siguiente** arriba del todo; lo
   hecho, lo más reciente arriba, como el historial de siempre. Así no hay que
   bajar meses para llegar a lo de ahora.
3. **Lo que viene empieza con una vuelta** (una de cada sesión) y crece con
   «+ Otra vuelta» (o «+ Otra semana»). Tiene que haber un corte.
4. **Toca la que más tiempo lleva sin hacerse**: la regla que ya tiene la app
   (`sessionPlan`). Si la siguiente es la C y el cliente hace la D, la D baja a
   Hecho y la C sigue la primera. El resto no se mueve. **No sale ningún aviso.**
5. **El filtro por sesión es para ver**: «A» enseña todas las A que vienen y
   todas las hechas. Se preparan **una a una**.
6. **Modo «solo» de un ejercicio**: cada tarjeta enseña solo ese ejercicio, sin
   abrirla, en lo que viene y en lo hecho.
7. **Enviar hasta aquí**: esa sesión y todas las de antes que no estén enviadas.
   Lo ya enviado **no se reenvía**, salvo que se haya cambiado después.
8. **Empezar** está en cada sesión de lo que viene: el entrenador entrena al
   cliente como si fuera su entreno. Por eso desaparece la lista de sesiones de
   Programa.
9. **Apuntar sesión** sigue en Programa, para lo pasado y lo que llega por
   WhatsApp: se elige la sesión y el día.
10. **Etapas en Programa** como en la pantalla Programa del atleta: la en curso
    en ficha y la siguiente en fila. Se ven todas al desplegar. La ficha de la
    etapa en curso se rediseña cuando haya objetivos de cambio de etapa (P24
    §14); aquí es la de hoy.
11. **Pausado**: meter sesiones libres en la cola.

## 3. Lo que no cuadra con la app — DECIDIR antes de C14-02

| # | Maqueta | App hoy | Propuesta |
|---|---|---|---|
| E1 | Las tarjetas de Hecho son filas nuevas: fecha a la izquierda, letra en Barlow, nombre y «4 ejercicios · 48 min»; al abrirlas, pastillas por ejercicio | El historial usa `SessionCard` (con borrar, el delta de volumen y el sRPE) | **Abierto (17-dic)**: el usuario no tiene claro si fila plegada o tarjeta. En cualquier caso la fila cerrada lleva también **el sRPE y el delta de volumen**. Hacen falta las dos versiones en maqueta |
| E2 | Sin calendario ni filtros de programa y periodo | Historial tiene `LoadCalendar` arriba y dos segmentados: «Programa activo · Todos» y el periodo | **Decidido (17-dic)**: el calendario pasa a Progreso; los dos filtros se van y Hecho enseña **todos** los entrenos, de todos los programas: va por orden cronológico, lo viejo queda abajo |
| E3 | Filtro «Todas · A · B · C · D» en un segmentado compacto (letras en Barlow) y «Ejercicio» al lado | `SegmentedControl` con texto | **Sí (17-dic)**: `SegmentedControl` de la app, sin el redondeo completo (P24 D3), con las letras en Barlow |
| E4 | Botones de la tarjeta (Preparar · Enviar · Empezar): 42 de alto, icono + texto, `surface2`, el principal en lima | En la ficha hay `ProgramActions` (texto en versales, sin icono) y `apBtn` (el Preparar del bloque «Siguiente»: 44 de alto, radio `md`, `surface2`, icono + texto) | **Decidido (17-dic)**: los de `apBtn`, a 44 |

## 4. C14-01 — La cola: qué viene y en qué orden

Sin pantallas. Función pura nueva en `src/utils/sessionPlan.js`, con tests:

```js
sessionQueue({ days, log, order, rounds = 1, now }) → [
  { templateId, occurrence, week? },    // occurrence: 0 = la próxima de esa sesión, 1 = la siguiente…
]
```

- **`rotation`**: una vuelta = las sesiones de la etapa ordenadas por la última
  vez que se hicieron, la más antigua primero. Las nunca hechas van primero y,
  a igualdad, en el orden del programa. La primera es la que ya da
  `sessionPlan` como `heroTemplateId`. Las vueltas siguientes repiten ese orden.
- **`weekly`**: lo que falta de esta semana, en el orden del programa (`week:
  0`). Luego semanas enteras (`week: 1, 2…`). El programa no tiene días, así que
  no se inventan fechas.
- **`free`**: una vuelta en el orden del programa, sin siguiente.
- **Solo la etapa actual**: la cola no salta de etapa. Pasar de etapa sigue
  siendo el aviso de fin de etapa; al pasar, la cola sale de la nueva.
- `occurrence` es el índice en la cola de lo preparado de esa sesión
  (`nextOverrides[templateId].queue[occurrence]`, P24-06). La 2.ª A que viene es
  `queue[1]` de la A.
- **Lo que se espera de cada sesión futura** (para las pastillas): función pura
  `projectRx(rx, logs, occurrence)`:
  - `occurrence` 0: la `rx` que resuelve el motor (lo recomendado).
  - Las siguientes, en Progresión por peso: + la subida de la regla por cada vez
    de antes, como si cumpliera («si cumple»). Por reps: +1 rep por vez. En % y
    RPE: lo mismo que la 0 (depende del 1RM de ese día).
  - Lo preparado de esa vez manda sobre todo lo anterior («fijado»).
  - **No se guarda nada**: se recalcula con cada entreno.

**Tests**: rotación normal (A B C D hechas en orden → la siguiente es la A); hace
la D cuando tocaba la C → C A B D; nunca hechas primero; semanal a mitad de
semana; `free` sin siguiente; ocurrencias bien numeradas con dos vueltas;
`projectRx` con 0, 1 y 2 vueltas y con algo preparado en medio.

## 5. C14-02 — La pestaña Sesiones

Sustituye a la pestaña Historial de la ficha (`ClientsScreen.jsx`, bloque
`activeTab === 'history'`). Se llama **Sesiones** (`clients.tabs.history` →
«Sesiones» / «Sessions»; el id interno puede quedarse). Para clientes con y sin
app. Maqueta: pestaña Sesiones de `lo-que-viene-3.html`.

### 5.1 Arriba, fijo al hacer scroll

- Segmentado **Todas · A · B · C · D** (las sesiones de la etapa actual) y a su
  lado el botón **Ejercicio** (icono de lista).
- Con un ejercicio aislado, debajo, una franja lima tenue «◎ Solo Sentadilla» y
  una ✕ que lo quita.

### 5.2 Lo que viene

- Título «LO QUE VIENE» con el número de sesiones y un chevrón: se pliega.
- Una tarjeta por elemento de `sessionQueue`, filtrada por el segmentado:
  - Cerrada: letra en Barlow, nombre, «4 ejercicios · como el programa» o, en
    naranja, «2 cambios · 4 ejercicios». A la derecha, el estado (§6) y el
    chevrón.
  - **La siguiente**: filo lima a la izquierda, letra en lima y «SIGUIENTE»
    encima del nombre. Abierta al entrar.
  - En semanal, separadores entre semanas: «Lo que falta de esta semana»,
    «Semana que viene · 22 dic».
  - Abierta: un ejercicio por fila con su nombre, las pastillas de lo que se
    espera (`projectRx`, formato de P24-09) y debajo, si toca, «Si cumple lo
    anterior» (gris; pastilla con borde) o «Fijado por ti» (naranja; pastilla
    naranja). Sin historial: «Primera vez: apunta el peso». A la derecha, el ◎.
  - Al pie de la abierta: **Preparar · Enviar · Empezar**.
    - Preparar abre Preparar en esa sesión (§8).
    - Enviar abre «Enviar hasta aquí» (§6).
    - Empezar arranca el Workout de esa sesión para el cliente, como el
      EMPEZAR de hoy (`ClientSessions`); en lima en la siguiente.
    - Con app: sin Empezar (entrena él). Enviar sube.
- Al final, **+ Otra vuelta** (rotación y libre) o **+ Otra semana** (semanal):
  `rounds + 1`. No se guarda: al salir vuelve a una.

### 5.3 Hecho

- Título «HECHO» con el total y su chevrón.
- El historial entero del cliente (`clientBaseLog`), **de todos sus programas**,
  lo más reciente arriba, filtrado por el segmentado. Cada tarjeta como decida E1.
- Sin entrenos: «Aún no ha entrenado. Lo que haga saldrá aquí.».

### 5.4 Modo «solo»

- Se activa con el ◎ de cualquier fila de ejercicio o desde la hoja
  **Ejercicio**: «Ver un ejercicio», «Sale solo ese ejercicio en cada sesión,
  hecha o por venir.» y la lista de ejercicios de la etapa con «En B y D».
- Con él puesto:
  - cada tarjeta, sin abrirse, enseña debajo del nombre solo ese ejercicio:
    pastillas de lo que se espera (lo que viene) o de lo hecho (Hecho);
  - se ocultan las sesiones que no lo tienen;
  - las tarjetas no se abren;
  - sin ninguna en lo que viene: «Ninguna sesión de lo que viene tiene
    {ejercicio}.».
- Se combina con el filtro por sesión.

**Probar C14-02**

- [ ] La ficha tiene las pestañas Programa · Sesiones · Progreso · Perfil.
- [ ] Sesiones enseña arriba la siguiente abierta, con su filo lima, y debajo una vuelta; «+ Otra vuelta» añade otra.
- [ ] Hecho enseña todo el historial, lo más reciente arriba.
- [ ] El filtro «B» deja solo las B, en lo que viene y en lo hecho.
- [ ] El ◎ de Sentadilla enseña la sentadilla de cada tarjeta sin abrirlas y oculta las sesiones sin sentadilla; la ✕ lo quita.
- [ ] La segunda B de lo que viene enseña «Si cumple lo anterior» con 2,5 kg más que la primera.
- [ ] Empezar en un cliente sin app abre su Workout; en un cliente con app no sale.
- [ ] Un cliente que hace la D cuando tocaba la C: la C sigue la primera y la D baja a Hecho, sin aviso.

## 6. C14-03 — Enviar hasta aquí y el estado de cada sesión

Sustituye a C13 §6.2. El texto y el registro de envíos son los de C13-04
(§6.1 y §6.3).

### 6.1 El estado

Cada elemento de la cola tiene su entrada en `nextOverrides[tid].queue[occ]`
(P24-06). El estado sale de ahí, sin guardar nada más:

- **Preparada** (naranja): tiene cambios y `updatedAt > sentAt` (o sin
  `sentAt`).
- **Enviada** (azul): tiene `sentAt` y nada cambiado después.
- Sin etiqueta: ni una cosa ni otra.
- Hecha: no sale aquí; está en Hecho.

Enviar una sesión **sin cambios** crea su entrada en la cola, vacía, con
`sentAt`: así se sabe que se envió.

### 6.2 La hoja «Enviar hasta aquí»

- Título «Enviar 3 sesiones» (o «Enviar la sesión»). Debajo, «Esta y las de
  antes que no se habían enviado.» (o «Las de antes ya estaban enviadas.»).
- Una fila por sesión que va: letra, nombre, «Con tus cambios» / «Como el
  programa» y su estado.
- Sin app: la vista previa del mensaje (C13 §6.3), con lo cambiado en naranja,
  y el botón **Enviar por WhatsApp**.
- Con app: «Le llegan a su app; cada una se gasta cuando la entrena.» y
  **Enviar a su app** (`sendOverrides`).
- Al enviar: `sentAt` en cada una, aviso «3 sesiones enviadas» con Deshacer
  (C13-04).
- Si todas, hasta esa, ya están enviadas y sin cambios: no abre la hoja; aviso
  «Ya está enviada, y las de antes también».

**Probar C14-03**

- [ ] Enviar desde la tercera de lo que viene manda las tres en un mensaje; las tres salen «Enviada».
- [ ] Volver a enviar desde la cuarta manda solo la cuarta.
- [ ] Cambiar algo de una enviada la pasa a «Preparada», y el siguiente envío la incluye.
- [ ] Con app, Enviar sube lo preparado y la sesión sale «Enviada».
- [ ] Enviar una sesión sin tocar sale «Enviada» igual.

## 7. C14-04 — La pestaña Programa

Lo que hoy pinta `AssignedProgramCard` (`ClientsScreen.jsx` ~233-420). Maqueta:
pestaña Programa de `lo-que-viene-3.html`.

De arriba abajo:

1. **Los avisos de hoy**, sin cambios: cambios sin subir, etapa cerrada con
   «Abrir», bloque terminado.
2. **La tarjeta del programa** (`HomeProgramCard` + `ProgramCardDetail`) y
   Editar · Ver programa · ⋯ (`ProgramActions`), como hoy. La línea de debajo
   del nombre: «13 semanas · 4 etapas · en rotación».
3. **ETAPAS** con el número a la derecha, con las piezas de `ProgramStages`
   (U14):
   - la en curso, en ficha (`CurrentStage`): «EN CURSO · SEMANA 4 DE 6», número
     y nombre, semanas y sesiones por semana, los tramos y «13 de 24 sesiones»;
   - la siguiente, en fila (`StageRow`): número (azul si es descarga), nombre,
     semanas y sesiones por semana, el círculo. Cerrada: el candado y
     «Cerrada: la abres tú cuando toque»;
   - «Ver las 4 etapas» despliega todas (hechas con ✓) y cambia a «Ver solo la
     actual y la siguiente».
   - Qué hace tocar una fila: **se decide con la spec de etapas** (P24 §14).
     Mientras, lo de hoy.
   - Con una sola etapa no sale la sección.
4. **ACCIONES**, filas grandes con icono, título, subtítulo y chevrón:
   - **Preparar**: «La siguiente: C · Torso ligero»; con algo preparado, en
     naranja, «1 preparada · la siguiente, C». Abre Preparar en la siguiente
     (§8).
   - **Apuntar sesión**: «Una pasada o lo que te manda por WhatsApp». Solo sin
     app. Abre la hoja de §7.1.
5. **Sus sesiones libres** (`ClientFreeSessions`), como hoy.

Se van: la lista de sesiones de `ClientSessions` (sin app) y el bloque
«Siguiente» con Preparar (con app). Las sustituye la pestaña Sesiones.

### 7.1 La hoja «Apuntar sesión»

Es la hoja de hoy de «Apuntar sesión pasada» (`ClientSessions`, «¿Cuál?» y
«¿Cuándo?»), ordenada así:

- Título «Apuntar sesión»; «Qué hizo y qué día. Se abre el registro de
  siempre.».
- El día: **Hoy · Ayer · Otro día…** (este abre el selector de fecha de hoy).
- SESIÓN: las de la etapa en el orden de la cola, con la siguiente arriba
  («SIGUIENTE» en lima) y marcada por defecto. Cada una con «Última · mar 15»
  (o «Aún no la ha hecho») y, si tiene algo preparado, «preparada» en naranja.
  Al final, «Sesión libre · Fuera del programa».
- Botón «Apuntar C». Abre el registro de siempre (C05) con esa sesión y ese
  día. Al guardar, gasta lo preparado de esa sesión si toca (P24-06) y la
  sesión baja a Hecho.

**Probar C14-04**

- [ ] Programa enseña la tarjeta del programa, la etapa en curso en ficha y la siguiente en fila; «Ver las 4 etapas» enseña todas.
- [ ] Con la siguiente etapa cerrada sale el candado y «Cerrada: la abres tú cuando toque».
- [ ] Preparar dice cuál es la siguiente y abre Preparar en ella.
- [ ] Apuntar sesión (sin app) ofrece la siguiente marcada, las demás en orden, «Sesión libre» y el día; «Apuntar C» abre el registro con la C y ese día.
- [ ] Ya no sale la lista de sesiones con EMPEZAR ni el bloque «Siguiente».
- [ ] En un cliente con app no sale Apuntar sesión.

## 8. C14-05 — Preparar con «‹ siguiente ›»

Cambia la cabecera de Preparar (C13 §5.1). Lo de dentro de cada ejercicio es
P24-08.

- En lugar del segmentado de sesiones, un navegador: ‹ a la izquierda, ›
  a la derecha y en medio la letra en lima, el nombre y debajo «La siguiente»,
  «3.ª en la cola» y, si hay filtro, «· solo las B».
- Debajo, un punto por sesión de la cola: el actual alargado en lima, los
  preparados en naranja.
- Recorre la cola de Sesiones **con su filtro**: entrando con «B» puesto, pasa
  solo por las B.
- Pie: **Guardar · Siguiente › · Enviar**. Siguiente pasa a la próxima de la
  cola; no sale en la última. Enviar abre «Enviar hasta aquí» de la sesión en
  pantalla.
- Se entra desde: Preparar de una tarjeta (en esa), Preparar de Programa (en la
  siguiente) y «Ajustar» en la hoja Enviar de C13.
- Lo que se cambia aquí escribe en `queue[occurrence]` de esa sesión (P24-06).

**Probar C14-05**

- [ ] Preparar desde la tercera tarjeta abre en ella; ‹ y › pasan a la anterior y a la siguiente de la cola.
- [ ] Con el filtro «B», › pasa de B en B.
- [ ] Cambiar el peso de una sesión pone su punto en naranja y, al volver, la tarjeta sale «Preparada».
- [ ] Siguiente no sale en la última de la cola.

## 9. Fuera de esta spec

- **El orden de las sesiones** (idea del 17-dic, sin spec hasta que toque):
  preguntarlo al crear un programa (hoy está escondido abajo en el editor) y
  poder **reordenar lo que viene** desde Sesiones. Hay que ver la lógica: quizá
  solo con orden libre, porque en rotación y semanal el orden lo da la regla.

- Sesiones libres metidas en la cola (pausado).
- Preparar sesiones de la etapa siguiente.
- La ficha de la etapa en curso con objetivos (spec de objetivos de etapa, P24
  §14).
- Saber si un cliente sin app entrena con el entrenador o por WhatsApp (para
  decidir qué botón va en lima). Hoy Empezar va en lima en la siguiente.

## 10. Fases

| Fase | Qué | Depende de | Tamaño | Registro |
|---|---|---|---|---|
| C14-01 | La cola y lo que se espera de cada sesión | P24-06 | S | |
| C14-02 | Pestaña Sesiones | C14-01, §3 decidido, P24-09 | M–L | |
| C14-03 | Enviar hasta aquí y estado | C14-02, C13-04 | M | |
| C14-04 | Pestaña Programa | C14-02 | M | |
| C14-05 | Preparar con «‹ siguiente ›» | C14-01, P24-08 | S | |
