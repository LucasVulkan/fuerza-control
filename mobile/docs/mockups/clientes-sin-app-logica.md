# Clientes sin app · lógica de envíos y registro (análisis, 8-dic-2026)

Acompaña a la maqueta [`clientes-sin-app-7.html`](clientes-sin-app-7.html).
Antes de la spec: qué hace hoy el código, qué casos se quedan sin cubrir y qué
reglas propongo para que no quede ninguno raro.

## 1. Qué hace hoy el código

| Pieza | Dónde | Qué hace |
|---|---|---|
| Texto de WhatsApp | `sessionText.js` `sessionToText` | Una sesión por mensaje. Los pesos salen de la progresión (`todayWeight`). **No lleva los ajustes de `nextOverrides`.** |
| Pegar | `PasteWorkoutScreen.jsx` | **Solo para clientes sin app** (filtra `clientLink === 'none'`). Elige el cliente (o lo lee de la cabecera), la sesión (cabecera → la que más ejercicios comparte → la que toca) y el día (**hoy por defecto**). Abre el Workout en modo registro (`logOnly`, `loggedAt`) y guarda con `saveSession`. |
| Lector | `parseSessionText` | La cabecera son las líneas **antes del primer ejercicio**. Una segunda «Sesión D · …» a mitad de texto se ignora, y sus ejercicios **se suman a la primera sesión**. |
| Duplicados | `mergeClientLog` | Quita repetidos solo **por id**. Pegar dos veces el mismo texto crea **dos entrenos**. |
| Ajustes de un solo uso | `sessionOverride.js` | `overrideStatus` da por gastado un ajuste cuando hay un entreno de esa plantilla con `timestamp ≥ createdAt`. `replaceWith` (sustituir) está previsto pero no existe. |
| Envío al cliente con app | `sendOverrides` → hueco → `pendingOverrides` | El cliente descarga los ajustes, y al guardar esa sesión se gastan (`consumeOverride`). |
| Cuándo se envió | — | **No se guarda en ninguna parte.** |
| Registro para clientes con app | — | **No existe.** C05 §2.1 y §7: «los conectados apuntan ellos». N-02: el historial solo viaja cliente → entrenador. |

## 2. Casos que hoy quedan mal

1. **Varias sesiones en un mensaje.** El lector las junta todas en la primera.
2. **Pegar una sesión de otro día.** La fecha por defecto es hoy. Si el cliente
   entrenó el jueves y pegas el sábado, el entreno sale el sábado (y descuadra la
   semana y el ritmo), salvo que cambies el día a mano.
3. **Pegar dos veces** (o pegar y además darle a Empezar): entreno duplicado,
   y la progresión cuenta dos veces.
4. **Respuesta incompleta.** Las líneas sin contestar no se apuntan, y no queda
   claro si «no la hizo» o «no lo escribió».
5. **Hizo otra sesión de la enviada** (le mandaste la C y hizo la D). Se apunta
   bien, por la cabecera o los ejercicios, pero la C sigue como «enviada».
6. **«Sin respuesta» por tiempo.** Enviada el domingo y entrenada el jueves es lo
   normal. Un aviso a los N días marcaría como parado a quien no lo está.
7. **Preparar otra vez una sesión ya enviada y sin apuntar.** Hoy pisa el ajuste:
   lo que hizo y lo que se le pidió dejan de coincidir.
8. **Cambio de etapa o de programa con sesiones enviadas.** La plantilla enviada
   puede no estar en la etapa nueva.
9. **Cliente con app que entrena sin el móvil** y te lo manda por WhatsApp, o
   que entrena contigo delante. Hoy no hay forma de apuntárselo.
10. **Los dos apuntan la misma sesión** (cliente con app): él en su móvil y tú
    con el texto.

## 3. Reglas propuestas

**R1 · El estado de cada sesión se calcula, no se guarda.** Solo se guarda un
dato nuevo, el **registro de envíos**: `sends[clientId] = [{ id, templateIds,
sentAt, via: 'whatsapp' | 'app', overrideAt }]`. Con él, los ajustes y el
historial:

- **Hecha**: tiene un entreno de esa plantilla en el ciclo actual (desde que le
  tocó).
- **Enviada**: hay un envío posterior a su último entreno y nada apuntado
  después.
- **Preparada**: tiene un ajuste sin gastar que es posterior a su último envío.
- **Sin enviar**: lo demás.

Borrar un entreno la devuelve sola a «Enviada». No hay estados que se queden
colgados.

**R2 · Nada de «sin respuesta» propio.** La fila dice «Enviada · dom 18:02» y
nada más. El aviso de inactividad que ya existe en Clientes («Sin entrenar»)
añade «tiene la C enviada desde el dom» si es el caso. Así, el tiempo que pasa
solo preocupa cuando de verdad no entrena.

**R3 · Cada sesión enviada vive por separado.** Un WhatsApp con C y D crea un
envío con dos plantillas. Apuntar la C pone la C en «Hecha» y deja la D en
«Enviada». La que toca la sigue decidiendo `sessionPlan` con el historial.

**R4 · Pegar separa por cabeceras.** `parseSessionText` devuelve **bloques**:
cada línea «Sesión X · …», o el nombre de una sesión del programa, abre un
bloque nuevo. La pantalla de pegar enseña un bloque por sesión, cada uno con su
**día**:
- Por defecto, el día del mensaje si el texto lo dice; si no, hoy.
- Los bloques **sin ninguna línea contestada no se apuntan** y su sesión se
  queda «Enviada».

Guardar los apunta de una vez, sin pasar por el Workout sesión a sesión, o
abriendo la primera y encadenando las demás (a decidir en la spec).

**R5 · Una sesión enviada no se apunta dos veces.** Antes de guardar, si ya hay
un entreno de esa plantilla **ese mismo día** (o desde el envío, pegando),
avisar: «Ya apuntaste la C el jueves. ¿Es otra?» y dar a elegir entre
**sustituir** o **apuntar aparte**. Además, el texto pegado guarda su huella, y
pegar el mismo texto otra vez lo dice.

**R6 · Lo enviado no se pisa.** Preparar una sesión que ya está «Enviada» avisa:
«La C que mandaste el dom aún no está apuntada». Las opciones son **cambiarla y
reenviar** (sustituye el envío) o **preparar la siguiente** (se guarda aparte y
espera a que se apunte la anterior).

**R7 · «Ok» es lo enviado, no lo de hoy.** Un «ok» en la respuesta se lee con
la receta y el peso **de la línea del mensaje**, que es lo que se le mandó.
Hoy ya es así (`readAnswer` con `rx` y `hint`), y debe seguir así aunque la
progresión haya cambiado entretanto.

**R8 · Cambiar de etapa no borra envíos.** Una sesión enviada que ya no está en
la etapa nueva sigue pudiéndose pegar (por nombre o ejercicios) y se apunta
como sesión de la etapa anterior. En la ficha deja de salir.

**R9 · «Enviada» = abrir WhatsApp.** No podemos saber si de verdad se mandó. Al
volver a la app sale un aviso con **Deshacer** («Enviada la C · Deshacer»), y en
la hoja de Enviar, «Marcar como no enviada».

## 4. Clientes con app: el registro mixto

Hoy el entrenador no puede apuntar nada a un cliente con app, porque su
historial es suyo (N-01, N-02). Para permitirlo sin romper eso:

**M1 · El cliente sigue siendo el dueño de su historial.** Lo que apunta el
entrenador (Empezar con él delante, o Pegar) no se escribe en su historial. Se
le **entrega**: un canal nuevo entrenador → cliente, como el de los ajustes
(`overrides` en el hueco), con `deliveredLogs: [{ id, entry, by: 'trainer' }]`.

**M2 · El móvil del cliente las adopta al sincronizar.** Al bajar las entregas:
- **Si no tiene ese id**, la añade a su historial con la marca «Apuntada por tu
  entrenador», recalcula la progresión (es la suya) y gasta el ajuste de esa
  plantilla.
- **Si ya apuntó él esa plantilla el mismo día**, gana lo suyo (es el dueño). La
  entrega se descarta y se avisa al entrenador: «Laura ya apuntó la C el jueves;
  se queda la suya».

Después sube su historial como siempre. El entrenador recibe el mismo id y
`mergeClientLog` no lo duplica.

**M3 · Mientras no llega, el entrenador la ve como pendiente.** En su ficha sale
como hecha y con «· esperando a su app». Si el cliente lleva días sin abrir la
app, la entrega espera, sin pisar nada.

**M4 · El orden no rompe la progresión.** La progresión se calcula en el móvil
del cliente con su historial ordenado por fecha. Si llega una entrega del jueves
después de que él apuntara el viernes, se reordena y se recalcula, el mismo
camino que restaurar o fusionar (`mergeProgressOnImport`).

**M5 · Al revés no hace falta nada.** Lo que apunta el cliente ya llega solo
(N-02), y la sesión pasa a «Hecha» en la ficha por R1.

Esto cambia N-02 («dos direcciones y nada más»): pasaría a haber una tercera,
acotada, **las entregas**. Hay que decidirlo antes de la spec. La otra opción es
dejar a los clientes con app fuera (como hoy) y que, si entrenan sin el móvil,
se lo apunten ellos después.

## 5. Para decidir

1. ¿Abrimos las entregas para clientes con app (§4) o se quedan fuera?
2. Pegar varias sesiones: ¿se guardan todas de una vez o se encadenan en el
   Workout (R4)?
3. Lo que se envía a un cliente sin app (los ajustes de C11 / «Preparar»):
   ¿también se guarda como ajuste de un solo uso, igual que con app?
   Propuesta: sí, el mismo `nextOverrides`, para que Empezar use lo preparado.
