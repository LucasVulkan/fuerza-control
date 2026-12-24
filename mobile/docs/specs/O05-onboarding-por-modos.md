# Spec — Onboarding nuevo: entrenador, con entrenador y por mi cuenta          (archivo: O05-onboarding-por-modos.md)

> Tema: onboarding
> En corto: El recorrido de entrada se acorta y se ordena: lo primero es cómo vas a usar la app, luego unidades y estilo, y después solo lo de tu camino. Al entrenador y a su cliente se les explica cómo funciona el trabajo entre los dos con unas pocas pantallas dibujadas, y el entrenador crea su primer cliente ya dentro de la app, con una lista de primeros pasos, en vez de hacerlo todo dentro del alta.
> Fase O05-01 · pendiente · La entrada: rol, unidades y estilo · §4
> Fase O05-02 · pendiente · Por mi cuenta y «Nuevo programa» · §5
> Fase O05-03 · pendiente · Cómo funciona: las láminas · §6
> Fase O05-04 · pendiente · Con un entrenador · §7
> Fase O05-05 · pendiente · Entrenador: su cuenta y entrar en la app · §8
> Fase O05-06 · pendiente · Primeros pasos y pasar a modo entrenador · §9
> Fase O05-07 · pendiente · Limpieza de lo que ya no se usa · §10
>
> Estado: **escrita, sin implementar** (22-dic-2026). El flujo está revisado por el
> usuario en maqueta: [`onboarding-flujo-2.html`](../mockups/onboarding-flujo-2.html)
> (todas las pantallas y caminos, se recorre tocando el móvil) y
> [`onboarding-como-funciona-4.html`](../mockups/onboarding-como-funciona-4.html)
> (las láminas con su dibujo y su animación). Cambia el recorrido de
> [O03](O03-onboarding-caminos.md) y [O04](O04-onboarding-eleccion-programa.md), y
> **sustituye a U17-06**.

---

## 1. Qué cambia y por qué

El recorrido de hoy pregunta cosas que no cambian nada (cuántos clientes, si das
clases), repite dentro del alta pantallas que ya existen en la app (crear el
cliente, su programa, asignarlo, invitarle) y no explica lo principal: qué hace el
entrenador, qué hace el cliente y qué se mandan entre ellos.

| Camino | Hoy | Nuevo | Orden |
|---|---|---|---|
| Por mi cuenta, con plantilla | 14 | 10 | Bienvenida · Rol · Unidades · Estilo · Plantilla o el mío · Nivel · Días · Objetivo · Duración · Plantillas |
| Por mi cuenta, creando el mío | 13 | 5 | Bienvenida · Rol · Unidades · Estilo · Plantilla o el mío → editor |
| Con un entrenador | 11 | 9 | Bienvenida · Rol · Unidades · Estilo · Código · Programa encontrado · 3 láminas |
| Con un entrenador, sin código | 11 | 9 | Bienvenida · Rol · Unidades · Estilo · Código · Aún no tengo código · 3 láminas |
| Con la invitación de su entrenador | 10 | 7 | Bienvenida · Unidades · Estilo · Programa encontrado · 3 láminas |
| Soy entrenador/a | 15 | 10 | Bienvenida · Rol · Unidades · Estilo · 5 láminas · Cuenta |
| Entrenador/a, con código personal | 16 | 11 | Igual, y Código personal |

**Lo que se quita y dónde queda**

| Pantalla de hoy | Id | Qué pasa |
|---|---|---|
| Cuántos clientes · Clases grupales | `t_clients`, `t_groups` | Se quitan |
| Primer cliente · programa · catálogo · asignar · invitar | `t_client`, `t_program`, `t_catalog`, `t_assign`, `t_invite` | Primeros pasos (§9), con las pantallas de la app |
| ¿Y tú también entrenas? | `t_self` | Se quita: sus pestañas de entreno están siempre |
| Constructor guiado | `b_*` | Se quita: «Crear el mío» abre el editor |
| Buscando tu programa | espera de `s_props` | Se quita: las plantillas salen directas |
| Conectado con tu entrenador | `c_linked` | Se quita: conectar lleva a Cómo funciona |
| Pedir el código · Cuando te llegue | `c_ask`, `c_wait` | Una sola: `c_nocode` |
| Lista o pestañas · Regla o deslizar | `a_home`, `a_input` | Preferencias, donde ya están. Se queda el valor de hoy: lista y regla |
| Tarjetas de Aprende | `a_cards` | Cómo funciona y los recorridos de U17 |
| Todo listo · Programa listo | `done`, `n_done` | Se quitan: se entra en la app |

Se quedan igual: Bienvenida, Unidades, Estilo, Nivel, Días, Objetivo, Duración,
Código personal y todo Recuperar (`recover`, `r_*`).

## 2. Reglas

1. **No se hace nada dos veces.** El alta no lleva copias de pantallas de la app.
2. **Los textos son los de la maqueta**, tal cual. Las pantallas que no cambian
   conservan los suyos. «Tu entrenador» y «tu cliente», sin nombres inventados. Donde
   hoy la app conoce el nombre del entrenador (invitación, programa encontrado) lo
   sigue usando.
3. **Las piezas son las que hay**: `FlowBody`, `FlowTitle`, `FlowRow`, `FlowChoice`,
   `FlowOption`, `FlowTile`, `FlowImplies`, `FlowFooter`, `CodeField`. La maqueta
   dibuja la estructura; el aspecto de cada pantalla que ya existe es el de la app.
4. Cada cadena nueva va en `es.json` y `en.json`.
5. Tras cada fase el recorrido **se puede completar entero** por todos los caminos.

## 3. De qué depende

Nada impide empezar. Antes de **publicar**, las láminas tienen que decir la verdad:

| La lámina dice | Hace falta | Si no está |
|---|---|---|
| «Los cambios te llegarán solos» y «Si cambia el programa, te llegará solo y te avisaremos» | I04-09 | No se publica con ese texto |
| «Avanza de una etapa a otra al cumplirse los objetivos» | Función sin spec. Decisión del usuario (22-dic): se deja en el texto y se añade antes de publicar | Igual |
| «75 % de su 1RM», «RPE objetivo 8» | P24, hecha en `claude/p24-master-3dafb3` | Llega con esa rama |
| Cambiar un ejercicio solo ese día y dejar una nota | P25 y C13 | Igual |

**Rama:** sale de donde esté ya fusionado P24: las láminas copian el Workout de
P24-09 y `ProposalCard`, `TemplateCarousel` y `builder.jsx` cambian allí.

**La pestaña Hoy no existe aún** (maqueta [`estructura-app-2.html`](../mockups/estructura-app-2.html),
sin spec). Esta spec no la espera: el entrenador entra en **Clientes** y los
primeros pasos salen ahí. Cuando exista Hoy, se mueve la tarjeta y se cambia la
pestaña de entrada; nada más.

## 4. O05-01 · La entrada: rol, unidades y estilo

Orden nuevo: `welcome` → `role` → `units` → `theme` → el camino.

- **Rol** (`common.jsx`, `Role`): mismas tres filas; título «¿Cómo vas a *usar*
  Budi?», sub «Siempre puedes cambiarlo más adelante.». Elegir sigue guardando
  `profile.role` y `proTabsHidden`; al entrenador, además, `homeTab: 'Clients'`, y a los
  otros dos `homeTab: 'Home'` (por si cambia de opción). «Continuar» → `units`.
- **Unidades** → `theme`. **Estilo**: los seis temas con su prueba, como hoy →
  `afterSettings(a)`: invitación → §7.4; si no, `ROLE_START[role]`.
- **Invitación**: `welcome` va a `units`, sin rol. Lo que hoy pone `c_code` al montar
  (`role: 'coached'`, `proTabsHidden`) pasa a hacerse al salir de la bienvenida.
- **Barra de arriba** (`onboardingFlow.js`, `FlowHeader`): deja de ser cuatro tramos
  con «· 2 de 4». Ahora es el nombre del bloque y **una barrita por pantalla de ese
  bloque**, llenas hasta la actual:

| Bloque | Pantallas |
|---|---|
| Ajustes | Rol, Unidades, Estilo (3; con invitación, 2) |
| Tu programa | Plantilla: 6. El mío: 1 |
| Tu entrenador | 2 (con invitación, 1) |
| Cómo funciona | 5 el entrenador, 3 el cliente |
| Tu cuenta | 1 (con código personal, 2) |

  Una función pura `barOf(id, answers) → { block, n, total } | null` sustituye a
  `sectionOf`, `sectionProgress`, `sectionTotal` y `barFills`. `n` es fijo por pantalla,
  no se cuenta del historial. Desde «Nuevo programa», sin barra, como hoy.
- **Saltar**: fuera de la entrada (son tres toques y el rol es obligatorio).
- Un recorrido a medias guardado con una pantalla que ya no existe se reinicia solo
  (`OnboardingFlowScreen`, ya está).

Los caminos siguen siendo los de hoy hasta su fase: mientras tanto sus pantallas
antiguas usan el bloque que les toque en `barOf`.

**Tests** (`onboardingFlow.test.js`): `barOf` en cada pantalla y camino; `afterSettings`.

**Probar O05-01**

- [ ] Bienvenida → rol → unidades → estilo, y cada rol sigue por su camino
- [ ] Tocar un estilo cambia los colores al momento y se conservan al seguir
- [ ] Abrir con invitación: bienvenida → unidades → estilo → su código, sin preguntar el rol; la barra es de dos
- [ ] Volver atrás y cambiar de rol lleva al camino nuevo
- [ ] Cerrar la app a mitad vuelve a la misma pantalla

## 5. O05-02 · Por mi cuenta y «Nuevo programa»

### 5.1 Plantilla o el mío (`s_choice`)

Las dos tarjetas de hoy. Título «Elige tu *programa*», sub «Todos los programas se
pueden editar, ya sean plantillas o creados desde cero.».

- **Elegir plantilla** → Nivel → Días → Objetivo → Duración → Plantillas.
- **Crear el mío** → termina el recorrido y abre el **editor de programa** (§5.3).
- «Tengo una copia de seguridad» sale de aquí: ya está en «Ya tengo cuenta» de la
  bienvenida (`recover`) y en «Nuevo programa».

### 5.2 Plantillas (`s_props`)

- Sin «Buscando tu programa»: fuera `ticked`, `ready`, `PrepRow` y los `PREP_*`.
  `useProgramModel` se calcula al montar.
- «Empezar con esta» genera el programa, termina el recorrido y entra en Entreno.
- «Saltar» en las cuatro preguntas sigue llevando a las plantillas. En Plantillas no
  hay «Saltar»: salir sin elegir es ir atrás.

### 5.3 Crear el mío

`createEmptyProgram(1, 'Mi programa')`, `finishOnboardingFlow()` y
`setEditingProgram(id)`, en ese orden, para que debajo del editor quede la app y no
el recorrido. El editor abre con la Sesión A vacía y «Añadir sesión».

- **Cancelar sin haber añadido nada** borra ese programa: si no, «Nuevo programa» →
  «Crear desde cero» → atrás dejaría un programa vacío como activo en lugar del que
  tenías. Al crearlo se guarda en `ui` `{ createdId, previousActiveId }`; cuando el editor
  sale sin guardar (`useEditorBase`: sin cambios o al descartar) y el programa es ese,
  se borra y vuelve a ser activo el anterior (o ninguno). El check lo da por bueno y
  limpia la marca, aunque esté vacío.
- En el alta, cancelar deja en Entreno sin programa, con el botón de siempre
  («Nuevo programa»). No se vuelve al recorrido.

### 5.4 «Nuevo programa» desde la app

`n_source` y `n_templates` se quedan. Cambian las salidas: «Crear desde cero» abre el
editor (§5.3); plantilla, copia propia, archivo y código **terminan y entran en
Entreno**, sin `n_done`. Sale un aviso corto (`showToast`): «“{{name}}” ya es tu programa
activo.»; con archivo, «El archivo se ha importado.».

**Tests**: `skipTarget`; crear desde cero y cancelar sin cambios, descartar y guardar, con y
sin programa anterior.

**Probar O05-02**

- [ ] Plantilla: las cuatro preguntas, el carrusel sale sin espera y «Empezar con esta» deja en Entreno con el programa
- [ ] Crear el mío → se abre el editor con la Sesión A; guardar deja en la app con ese programa
- [ ] Crear el mío → cancelar sin tocar nada → Entreno sin programa
- [ ] Con un programa activo: Nuevo programa → desde cero → cancelar → sigue activo el de antes
- [ ] Lo mismo añadiendo un ejercicio y descartando → sigue el de antes
- [ ] Nuevo programa → plantilla, copia propia y archivo → Entreno con el aviso

## 6. O05-03 · Cómo funciona: las láminas

Un componente `HowItWorks` con las láminas de un rol; pantallas `t_how1`…`t_how5` y
`c_how1`…`c_how3`. Cada una: título, texto y un dibujo **enmarcado**, para que se vea
como ilustración y no como algo que se toca. «Siguiente», y «Entendido» en la última.
«Saltar» en todas lleva a lo que venga después del bloque.

**Entrenador**

1. **Crea un *programa*** — Te permite crear la estructura del entrenamiento sobre la que tu cliente va a trabajar. Podrás establecer reglas y objetivos que te ayudarán con su progresión, recomendando el peso en cada sesión. Siempre podrás ajustarlas de forma individual.
   *Dibujo:* «Fuerza 3 días» con la sesión A abierta (Sentadilla 75 % de su 1RM, Press de banca Sube 2,5 kg al cumplir, Prensa RPE objetivo 8) y B y C cerradas.
2. **Divídelo en *etapas*** — Podrás dividir el programa en etapas con objetivos propios, que modificarán su estructura sin necesidad de crear uno nuevo. Tu cliente avanza de una etapa a otra al cumplirse los objetivos o cuando tú lo consideres.
   *Dibujo:* las etapas y el gráfico de intensidad; se marcan una tras otra.
3. **Prepara sus *sesiones*** — Puedes adaptar las próximas sesiones de tu cliente para cambiar ejercicios de forma puntual o ajustar los pesos, repeticiones u objetivos de ese día, sin afectar al programa. Es donde llevarás la programación del día a día, ajustando solo lo que haga falta.
   *Dibujo:* la fila de un ejercicio que se abre, suben las repeticiones, baja el peso, se escribe la nota y otro ejercicio se cambia.
4. **Envía y *recibe*** — Tu cliente recibirá los cambios de programa y las sesiones que prepares, y a ti te llegarán sus entrenos.
   *Dibujo:* el círculo Preparas la sesión → Se la envías a tu cliente → Tu cliente la hace → Te llega a su historial.
5. **Con la app o *sin ella*** — Tus clientes no necesitan tener la app. También podrás enviarles las sesiones por mensaje o apuntar tú sus entrenamientos, y llevar su programa y su progreso igual que con los demás.
   *Dibujo:* tres filas con icono. **Con la app**: Recibe sus sesiones y te llegan sus entrenos. **Por mensajes**: Le envías la sesión y apuntas lo que te responda. **Lo apuntas tú**: Registras lo que hace, por ejemplo si entrena contigo.

**Cliente**

1. **Recibe tu *programa*** — Es el plan de entrenamiento que crea tu entrenador para ti, dividido en sesiones que irás haciendo cada semana.
   *Dibujo:* el mismo programa, sin las reglas.
2. **Completa las *sesiones*** — Pulsa Empezar en la sesión que te toque y cumple con los objetivos marcados o apunta lo que hagas. Una vez terminada, le llegará a tu entrenador.
   *Dibujo:* la tarjeta de la sesión, se pulsa Empezar y se marcan tres series.
3. **Tu entrenador *ajusta* tus sesiones** — Tu entrenador puede preparar cada una de tus sesiones, ajustándola a tus necesidades de ese día. Los cambios te llegarán solos.
   *Dibujo:* la tarjeta del ejercicio en el Workout con lo ajustado y la nota **en azul**.

**Cómo se hacen los dibujos**

- Con los componentes de verdad cuando admitan datos fijos sin leer el store; si no, con
  `View`/`Text` y los mismos estilos y tokens de la pantalla que imitan. Datos fijos en un
  archivo aparte. Solo colores del tema: se tienen que ver bien en los seis.
- Animación con Reanimated, la de la maqueta (pasos y tiempos en `demo` de
  `FLOWS`), con el dedo de `Spot` (`components/onboarding/learn/`), una sola pasada. Con
  «reducir movimiento», se pinta el final directamente.
- Todo el dibujo con `pointerEvents="none"` y oculto al lector de pantalla: el texto ya lo
  cuenta.
- El texto manda: con letra grande o pantalla baja la lámina se desplaza y el pie
  se queda fijo (`FlowBody` ya lo hace).

En esta fase las láminas no están aún en ningún camino; se ven desde §7 y §8. Se
pueden revisar poniendo a mano `onboardingFlow.screen` en desarrollo.

**Probar O05-03** (con los caminos de O05-04 y O05-05 puestos)

- [ ] Las cinco del entrenador y las tres del cliente, como en la maqueta, con su animación
- [ ] Tocar un dibujo no hace nada
- [ ] En un tema claro y en uno oscuro se lee todo
- [ ] En un móvil pequeño y con letra grande no se corta nada y el botón se ve siempre
- [ ] Con «reducir movimiento» sale el final de cada dibujo, quieto
- [ ] En inglés caben títulos y textos

## 7. O05-04 · Con un entrenador

### 7.1 El código (`c_code`)

Título, casillas, «Continuar» y el enlace «¿Ya estabas conectado? Entra con tu
cuenta». Sub: «Introduce el código que te ha pasado para recibir su programa.». Abajo,
«Aún no tengo código» → `c_nocode`. Se van de aquí «Pídeselo», «Invítale a la app» y
«recrea tu entreno».

### 7.2 Aún no tengo código (`c_nocode`)

Título «¿Aún no tienes *código*?», sub «Tu entrenador lo genera en su app y te lo
manda. Podrás introducirlo más tarde desde Entreno.».

- **Pedírselo** · Envíale un mensaje ya escrito → compartir (texto de hoy,
  `coached.ask.message`). No avanza.
- **Invitarle a la app** · Si tu entrenador todavía no usa Budi → compartir
  (`coached.noapp.inviteMessage`). No avanza.
- **Crear yo el programa** · Añade sus sesiones y ejercicios para llevar el registro
  → el editor (§5.3).
- Pie: «Seguir sin código» → láminas del cliente → Entreno sin programa.

### 7.3 Programa encontrado (`c_confirm`)

Igual que hoy, con sus avisos (ya conectado, lo usa otro móvil), la elección de
historial, los errores y la política de privacidad. Cambia un punto: «Si cambia el
programa, te llegará solo y te avisaremos.» (con I04-09, §3). **Conectar** → suelta el
estado del código (`reset`, que hoy hace `c_linked`) → láminas → Entreno.

Quien entra con su cuenta de antes (`linkedByAccount`) va también a las láminas. Desde
«Nuevo programa» no hay láminas: conectar termina y entra en Entreno.

### 7.4 Con invitación

Al salir de Estilo se valida el código pendiente con el botón cargando. Si vale →
`c_confirm`. Si no (no existe, sin conexión, protegido por su cuenta) → `c_code` con el
código puesto y el error a la vista, como hoy; ahí el pie es «Lo introduzco más
tarde» → láminas. La invitación se descarta al salir del camino sin conectar.

### 7.5 Entreno sin código todavía

Con `role: 'coached'`, sin conectar y sin programa, `NoProgram` cambia de contenido en
Entreno y en Programa: «Conecta con tu entrenador», «Introduce el código que te pase para
recibir su programa.», botón **Introducir código** (abre `ClientCodeModal`) y debajo
«Elegir un programa mientras tanto» (`startNewProgram`). Conectado o con programa, no sale.

**Probar O05-04**

- [ ] Con un código válido: programa encontrado → conectar → tres láminas → Entreno con el programa
- [ ] Un código que no existe avisa y no avanza
- [ ] Con historial en la nube sale la elección y se respeta
- [ ] Sin código: los dos mensajes se comparten y vuelven a la misma pantalla
- [ ] Seguir sin código → láminas → Entreno con «Introducir código»; al conectar, desaparece
- [ ] Invitación válida: 7 pantallas y conectado. Invitación caducada: cae en el código con el error
- [ ] Ya estaba conectado con Google o Apple → entra y pasa a las láminas

## 8. O05-05 · Entrenador: su cuenta y entrar en la app

`theme` → cinco láminas → `t_account` → (`t_code`) → Clientes.

- **Cuenta** (`t_account`): el alta de hoy, para todos y sin cliente delante. Sub: «Para
  que tus clientes reciban sus programas y no los pierdas si cambias de móvil.».
  Nombre, Apple (solo iPhone), Google (Recomendado), código personal y «Ya tengo cuenta de
  entrenador». Se quita `connectClient`.
- **«Crearla más tarde»**: entra sin cuenta. No se pierde nada: con los clientes sin app
  no hace falta, y al crear uno con app la propia pantalla de cliente nuevo ya la
  pide (`NewClientScreen`, `TrainerSyncModal`). El nombre escrito se guarda igual.
- Si ya hay cuenta en el móvil (volvió atrás, o viene del menú, §9.2), esta pantalla se
  salta.
- **Código personal** (`t_code`): igual; «Ya lo he guardado» sigue sin activarse hasta
  copiarlo o enviárselo, y lleva a la app.
- Al terminar: `finishOnboardingFlow()` abre Clientes por `homeTab` (§4) y nacen los primeros
  pasos (§9).

**Probar O05-05**

- [ ] Alta con Google (y con Apple en iPhone): láminas → cuenta → Clientes
- [ ] Alta con código personal: no deja seguir sin guardarlo
- [ ] Cancelar la ventana de Google no enseña un error ni avanza
- [ ] «Crearla más tarde» → Clientes; crear un cliente con app pide la cuenta en ese momento
- [ ] «Ya tengo cuenta» trae los clientes y entra
- [ ] Sin conexión: el error se entiende y «Crearla más tarde» sigue funcionando

## 9. O05-06 · Primeros pasos y pasar a modo entrenador

### 9.1 La tarjeta

Arriba de Clientes (y en Hoy cuando exista), en lugar del vacío de «Crear mi primer
cliente». Cuatro filas numeradas; la hecha lleva el check y la siguiente es la única
destacada en lima.

| Paso | Texto | Lleva a | Se da por hecho |
|---|---|---|---|
| Añade tu primer cliente | Su nombre y si usará la app | `NewClient` | Hay algún cliente |
| Crea su programa | Desde cero o con una plantilla | Su ficha, con Asignar abierto (`openClient` + `assign`) | Algún cliente tiene programa activo |
| Prepara su próxima sesión | Ajusta solo lo que haga falta | Su ficha, donde hoy esté Preparar (con P25/C13, su pantalla) | Se guardó un ajuste de una próxima sesión |
| Envíasela | Por la app o por WhatsApp | Su ficha | Salió bien un envío a la app, o se compartió una sesión como texto |

- Las dos primeras **se deducen de los datos**. Las otras dos se apuntan en
  `profile.firstSteps = { prepared, sent }`, porque lo preparado se consume al entrenar:
  una acción del store `markFirstStep(key)` llamada desde `setOverrideTarget`, el final
  bueno de `_send` y los sitios que comparten la sesión de un cliente como texto.
- Los pasos 2, 3 y 4 se abren con el primer cliente al que le falte ese paso. Sin cliente,
  solo el 1 se puede tocar.
- Con los cuatro hechos, la tarjeta se despide una vez («Ya lo tienes todo en marcha.») y se
  va. Un «Ocultar» arriba a la derecha la quita en cualquier momento.
- **Solo existe si `profile.firstSteps` existe**, y lo crea el alta de entrenador. A quien ya
  usaba la app no le aparece, ni a quien recupera su cuenta.
- El recorrido de Clientes de U17 espera a que la tarjeta no esté: dos explicaciones a
  la vez se estorban.

### 9.2 Pasar a modo entrenador

El interruptor «Pestañas de entrenador» del menú (`AppHeader`): al **encenderlo** por primera
vez, si `profile.firstSteps` no existe y no hay clientes, abre el recorrido con
`entry: 'becomeTrainer'` → cinco láminas → cuenta (si no hay) → Clientes con los primeros
pasos. La flecha de la primera lámina vuelve a la app sin cambiar nada: el interruptor
se queda apagado hasta terminar o saltar. Si ya tuvo clientes o ya lo vio, solo enciende las
pestañas. Apagarlo, como hoy.

`becomeTrainer` se comporta como `newProgram` en tres cosas: no toca `onboardingCompleted`,
no se conserva si se cierra la app a mitad y su primera pantalla cierra con la flecha.

**Tests**: qué pasos están hechos según clientes, programas y marcas; cuándo se enseña la
tarjeta.

**Probar O05-06**

- [ ] Entrenador nuevo → la tarjeta con el paso 1 destacado; al crear el cliente pasa al 2
- [ ] Cada paso abre su sitio, con el cliente que toca
- [ ] Los cuatro hechos con un cliente con app, y otra vez con uno sin app
- [ ] Preparar, que el cliente entrene, y el paso 3 sigue hecho
- [ ] «Ocultar» la quita y no vuelve al reabrir
- [ ] Una cuenta con clientes de antes no ve la tarjeta
- [ ] Atleta que enciende el modo entrenador: láminas → cuenta → Clientes; volver atrás en la primera lo deja como estaba

## 10. O05-07 · Limpieza de lo que ya no se usa

Va la última. Antes de borrar cada archivo, `grep`: lo que siga en uso se queda.

- Pantallas: `builder.jsx`, `learn.jsx`; de `trainer.jsx`, todo menos `t_account` y `t_code`; de
  `coached.jsx`, `Linked`, `Ask`, `Wait`; `Done` de `common.jsx` y de `newProgram.jsx`.
- `startBuilder.js`, `builderProgram.js` y su test; `components/onboarding/builder/`;
  `utils/onboardingPreview.js` y su test. De `utils/onboardingBuilder.js` se queda `splitHit`, que
  usa `ExerciseSelectorScreen`. De `components/onboarding/learn/` se quedan `Spot` y `pulse`
  (los usan U17 y las láminas).
- Store: `flowDone` y `onboardingFlow.done` (sin «Listo» no los lee nadie); en `newFlow`, las
  respuestas `clientsBand`, `groups`, `clientId`, `clientMode`, `sent`, `builderCtx`,
  `alsoTrains`, `coachApp`. `profile.coachUsesApp` y `alsoTrains` dejan de escribirse; lo ya
  guardado se ignora.
- `onboardingFlow.js`: `SECTIONS`, `afterProgram`, `builderExit`, `learnStart` y los casos que
  sobren.
- Locales: las claves de todo lo anterior, en los dos idiomas.
- Notas de «sustituido por O05» en O03 y O04.

Sin pruebas a mano propias: `eslint`, `vitest` y un repaso de los siete caminos de §1.

## Fases

| Fase | Depende de | Tamaño | Registro |
|---|---|---|---|
| O05-01 La entrada | — | M | |
| O05-02 Por mi cuenta | 01 | M | |
| O05-03 Láminas | P24 fusionado | L | |
| O05-04 Con entrenador | 01, 02 (el editor), 03 | M | |
| O05-05 Cuenta del entrenador | 01, 03 | S | |
| O05-06 Primeros pasos | 05 | M | |
| O05-07 Limpieza | todas | S | |

## Fuera de esta spec

- Las dos barras de pestañas, la pestaña Hoy, «Ver como cliente» y Plantillas para atletas
  (`estructura-app-2.html`): su propia spec.
- Avanzar de etapa al cumplirse los objetivos (§3).
- El onboarding de la web.
