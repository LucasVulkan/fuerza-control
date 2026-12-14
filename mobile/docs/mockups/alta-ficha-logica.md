# Del alta a la ficha: dónde va cada dato y cómo encaja en Info

Análisis del 8-dic-2026, para preparar la maqueta de C11-06 (ficha repensada).
Parte del alta de C11-01 (`alta-cliente-3.html`, pantalla 1) y del código real:
la pestaña Info de `ClientsScreen.jsx` (líneas ~2703–3050), `InfoSection`,
`updateClientInfo`, `buildClientCard` / `applyClientCard` (`clientSave.js`) y
`backupPayload.js`.

## 1. Cómo es Info hoy

Pestañas de la ficha: Programa · Historial · Progreso · **Info**. La cabecera
de la ficha es solo `‹ · nombre · última actividad`.

Info son secciones plegables (`InfoSection`: título, resumen de una línea con
color, chevron), todas cerradas al entrar:

| # | Sección hoy | Contenido | Resumen cerrada |
|---|---|---|---|
| 1 | **Estado** | Activo · En pausa · Baja + **etiquetas** (+ nueva) | «Activo · 2 etiquetas» |
| 2 | **Datos personales** | Alias · Nombre completo · Teléfono · Correo (filas clave/valor) + **Notas** | el primero que haya de nombre/tel/correo |
| 3 | **Peso corporal** | fecha + kg + «+», lista con ✕ | «72,4 kg · hace 3 días» |
| 4 | **Facturación** | tres cifras, «+ Cobro», lista | «40,00 € pendiente» |
| 5 | **Conexión** | sin app: «Pasar a la app»; con app: código | «Sin app» / «Esperando» / «Conectado» |
| — | Eliminar cliente | enlace rojo al final | |

Cada campo se guarda al soltarlo (`onEndEditing` → `updateClientInfo`, que es
un `patchClient` directo).

## 2. Cada dato del alta: dónde vive, dónde se ve, cómo se cambia

| Dato del alta | Dónde se guarda | ¿Existe hoy? | Dónde se ve en la ficha | Cómo se cambia | Viaja en… |
|---|---|---|---|---|---|
| Nombre o alias | `client.name` | sí | cabecera de la ficha, Datos personales | Info → Datos personales | copia de la ficha ✓ |
| Con app / Sin app | `slotId` / `link` (`createClient`) | sí | Info → Conexión, icono en la fila de Clientes | «Pasar a la app» (`MoveToAppSheet`); de con app a sin app no hay vuelta | ✓ |
| **Cliente desde** | `client.createdAt` | **sí, pero no se ve en ningún sitio** (lo pone `createClient`) | **hueco nuevo** (§4) | **hueco nuevo** | copia de la ficha ✓ (`createdAt` ya va) |
| Nombre completo · teléfono · correo | `fullName`, `phone`, `email` | sí | Datos personales | igual que hoy | ✓ |
| **Para programar** (objetivo, nivel, días, minutos, material, limitaciones) | `client.profile` | **no** | **sección nueva** (§4) | la misma sección del alta | ✗ **hay que añadirlo** (§3) |
| Objetivos propios | `state.goalRegistry` | **no** | chips de Para programar | «+ Nuevo» como en etiquetas | ✗ (§3) |
| Peso de partida | `client.bodyWeight[]` | sí | Peso corporal | igual que hoy | ✓ |
| Medidas de partida | `client.metricIds`, `client.measures[]` (C11-02) | **no** | Peso corporal pasa a ser **Cuerpo** (§4) | «Apuntar» (C11-02 §4.2) | ✗ (§3) |
| Cuestionario de seguimiento | `client.checkIn` (C11-03) | **no** | **sección nueva** (§4) | la misma sección del alta | al móvil del cliente por `checkin_json` (C11-03) ✓ · copia de la ficha ✗ (§3) |
| Notas | `client.notes` | sí | Datos personales | igual | ✓ |
| Etiquetas | `client.tags` + `tagRegistry` | sí | Estado | igual | ✓ (con nombre) |
| Color (carta del alta) | `client.color` | sí | avatar en Clientes | no se cambia | ✓ |

**El cliente no ve nada de esto en su móvil** salvo el cuestionario (C11-03).
Su ficha es privada del entrenador.

## 3. Lo que se rompería sin tocar el código

1. **La copia en la nube de la ficha es una lista blanca.** `buildClientCard`
   copia campo a campo (nombre, contacto, notas, cobros, peso, estado, color,
   `createdAt`, etiquetas…). `profile`, `metricIds`, `measures` y `checkIn` **no
   viajarían**: quien cambie de móvil o recupere la cuenta los perdería. Hay
   que añadirlos a `buildClientCard` y, por ser parte de la tarjeta, `saveSig`
   ya detecta el cambio y vuelve a guardar. C11-01 §3.7 decía «comprobar que no
   filtra por lista blanca»: **filtra**, así que no es comprobar, es añadir.
2. **Los nombres de lo propio.** Las etiquetas viajan como `{ id, name }` y
   `applyClientCard` las suma al registro al recuperar. Lo mismo hace falta para
   **objetivos propios** (`profile.goal` con id de `goalRegistry`) y **métricas
   propias** (C11-02). Si no, al recuperar sale un id sin nombre.
3. **La copia local** (`backupPayload.js`) guarda cada cliente entero
   (`cardWithoutState`), así que `profile`, medidas y cuestionario ya entran;
   solo hay que añadir los registros `goalRegistry` y `metrics` junto a
   `tagRegistry`.
4. **Peso en kg fijo.** Info pinta «72,4 kg» y el campo dice «kg» aunque la
   preferencia sea lb. C11-02 lo pide para medidas; el peso tiene el mismo
   fallo y conviene arreglarlo a la vez.
5. **«Cliente desde» editable** no afecta a nada hoy (`createdAt` no se usa en
   ningún cálculo ni pantalla). Si en el futuro se usa para «antigüedad» o
   para el informe PDF (C11-10), que lea este campo.

## 4. Cómo encajar alta e Info: una sola definición de secciones

La regla que propongo: **el alta es la ficha en modo «crear»**. Mismas
secciones, mismo orden, mismos componentes de campo. Lo que cambia es el
envoltorio:

| | Alta (crear) | Info (ficha) |
|---|---|---|
| Sección | numerada, con check y «Listo · siguiente» | `InfoSection` de hoy (título + resumen + chevron) |
| Guardar | todo junto al tocar «Crear cliente» | cada campo al soltarlo, como hoy |
| Extras | carta que se construye, lo que da cada sección, sello | resumen arriba (§5), Estado, Facturación, Conexión, Eliminar |

Así, un campo nuevo se añade una vez y aparece en los dos sitios, y lo que el
entrenador aprendió en el alta lo encuentra igual en la ficha.

**Orden propuesto para Info** (en negrita lo nuevo o lo que cambia):

| # | Info nueva | Viene de | Resumen cerrada |
|---|---|---|---|
| — | **Resumen arriba** (§5) | nuevo | — |
| 1 | **Para programar** | nuevo (alta 3) | «Glúteo · Intermedio · 3 días × 60′» · naranja si hay limitaciones |
| 2 | **Cuerpo** (peso + medidas + tests) | Peso corporal + C11-02 (alta 4) | «72,4 kg · cintura 74 · hace 3 días» |
| 3 | **Cuestionario de seguimiento** | nuevo (alta 5) · solo con app | «Semanal, los lunes» · «No se le envía» |
| 4 | **Contacto y notas** | Datos personales (alta 1-2 y 6) | el primero que haya |
| 5 | **Estado y etiquetas** | Estado (alta 6) | «Activo · 2 etiquetas» |
| 6 | Facturación | igual | igual |
| 7 | Conexión | igual (alta 1) | igual |
| — | Eliminar cliente | igual | |

Diferencias entre el alta y la Info de hoy que hay que decidir:

- **Etiquetas**: hoy van con el Estado; en el alta, con las notas. Propuesta:
  en Info se quedan con el Estado (es donde se filtra la lista) y en el alta
  van con las notas, que es donde se piensa en ellas. Es la única sección que
  no se corresponde una a una.
- **Nombre o alias**: en el alta va en «Cliente»; en Info, en Contacto. Se
  queda así: en Info el nombre ya está en la cabecera.
- **Cliente desde**: en Info no tiene sitio. Propuesta: en el resumen de
  arriba («Cliente desde mar 2025»), y se cambia tocándolo (abre el mismo
  calendario que el peso, `BillDateSheet`).

## 5. La cabecera de la ficha y el resumen de Info

Dos sitios donde puede vivir lo que el alta enseña en su carta:

- **Cabecera de la ficha** (todas las pestañas): hoy `‹ · nombre · última
  actividad`. Propuesta: añadir la inicial con su color y el icono del móvil,
  como en la fila de Clientes y en la carta del alta. Nada más: la cabecera
  no debe repetir la tarjeta del programa (C11-06 §8.4).
- **Resumen arriba de Info**: la carta del alta, ya creada:
  - Objetivo · Nivel · Semana (los tres datos de la carta).
  - «Ojo: rodilla» si hay limitaciones.
  - Cliente desde.
  - **Llamar** y **WhatsApp** con el teléfono (C11-06 §8.1). Sin teléfono, no
    salen.
  - **Ficha 4/6**: si falta algo, la barra de tramos y «Completar» lleva a la
    primera sección vacía. Con todo, no sale. Es la continuación natural del
    alta: lo que se saltó al crear se ve aquí y se termina con un toque.

## 6. Otras implicaciones

- **Fila de Clientes.** Podría mostrar el objetivo o filtrar por él (como por
  etiquetas). No hace falta para C11-01; queda como idea.
- **Asignar programa** usa `profile` para ordenar plantillas (C11-01 §3.3 y la
  maqueta de asignar, aparcada). Si `profile` cambia en Info, la próxima vez
  que se asigne ya ordena con lo nuevo; no toca el programa asignado.
- **Cliente con app que ya rellenó su onboarding.** Su móvil tiene sus propias
  respuestas (`profile.onboardingAnswers`) y no viajan al entrenador. Hoy no
  hay conflicto porque no se cruzan. **Por decidir**: ¿al conectar, proponer
  «Lucía dijo en su app: 4 días, gimnasio» para rellenar Para programar?
- **Cliente «Como otro cliente»** (C11-01 §3.4) copia `profile` y etiquetas:
  con objetivos propios, el id ya está en el registro, no hay que crear nada.
- **Clientes que ya existen** no tienen `profile` ni medidas: Info los enseña
  vacíos con «Ficha 2/6 · Completar». No hace falta migrar nada.
- **Solo lectura (otra cuenta, N-19)**: las secciones nuevas siguen la regla
  de hoy (`lockIf`): se ven y no responden.
- **Plan gratis congelado**: Info sigue editable como hoy (lo congelado es lo de
  entreno, `_isFrozenOwned`); `profile` y medidas no son entreno.

## 7. Decisiones que necesito

1. ¿Info se reordena como en §4 (Para programar primero) o se mantiene el orden
   de hoy y se añaden las secciones nuevas al final?
2. ¿Peso y medidas juntos en una sección **Cuerpo**, o el peso aparte como hoy?
3. ¿Etiquetas con el Estado en Info y con las notas en el alta (§4), o igual en
   los dos?
4. ¿Resumen arriba con «Ficha 4/6 · Completar»?
5. ¿Proponer las respuestas del onboarding del cliente con app (§6)?

Con eso se hace la maqueta `ficha-cliente-1.html` sobre la Info real y se
completa C11-06.

## 8. Decidido (9-dic)

1. **Info con el mismo orden y las mismas secciones que el alta.** Por tanto,
   etiquetas con las notas también en Info (la pregunta 3 se resuelve sola).
   Estado, Facturación y Conexión, que el alta no tiene, van después.
2. **Peso y medidas en una sola sección** (Cuerpo, incluidos los tests).
3. — (resuelta por la 1).
4. **Sin «Ficha 4/6» en el resumen de Info**: cada sección vacía lo dice ella
   misma.
5. **No se envían las respuestas del onboarding del cliente al entrenador.**
   Principio: limitar lo que viaja entre entrenador y cliente a lo necesario
   (programa, entrenos y cuestionario).

Siguiente: diseñar el cuestionario de seguimiento de punta a punta (maqueta
`cuestionario-1.html`).
