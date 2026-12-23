# Spec — RPE o RIR, el que use cada uno          (archivo: T13-rpe-o-rir.md)

> Tema: entrenamiento
> En corto: El esfuerzo de cada serie se puede ver y apuntar en RPE (del 1 al 10) o en RIR (repeticiones que te quedaban). Se elige en Preferencias, como kilos y libras, y cada persona lo ve en la suya. Por dentro se guarda siempre igual.
> Fase T13-01 · pendiente · La preferencia, y apuntar en el entreno · §3
> Fase T13-02 · pendiente · Editor, Preparar y progresión · §4
> Fase T13-03 · pendiente · Historial, Carga, textos y lo que sale de la app · §5
>
> Estado: **escrita el 23-dic-2026, sin implementar.** Va después de
> [P26](P26-editor-una-linea-por-serie.md), que rehace las hojas que esta traduce.
> Las tres fases salen juntas: a medias, una pantalla diría RPE y la siguiente RIR.
> Queda **una decisión del usuario** (§2.1).

---

## 1. La regla

**RIR = 10 − RPE.** Se guarda siempre RPE (`set.rpe`, `rows[].rpe`, `maxRpe`,
`startRpe`): no hay migración, y ni el motor, ni el 1RM, ni Supabase cambian. Solo
se convierte **al pintar y al escribir**, como kilos y libras.

| RPE | 10 | 9 | 8 | 7,5 | ≤ 5 |
|---|---|---|---|---|---|
| RIR | 0 | 1 | 2 | 2,5 | 5+ |

## 2. Decidido (usuario, 23-dic)

- Se elige para **toda la app**, no por ejercicio.
- **Cada uno lo ve en su formato**: entrenador y cliente pueden tener distinto. No se
  envía nada: el dato que viaja es el mismo.
- **Por defecto, RIR.**

### 2.1 Por decidir

**1. La forma de programar «RPE»: ¿se adapta o se queda en RPE?** Propuesta:
**se adapta**. Si no, un cliente en RIR leería «haz 5 reps a RPE 8» y al lado
tendría una casilla que le pide el RIR: tendría que hacer la cuenta en cada serie, y
apuntar un 8 donde iba un 2 estropea su 1RM. Un entrenador que piensa en RPE lo pone
en RPE y ve todo en RPE, también esa forma de programar.
*La spec está escrita con «se adapta».* Si se queda en RPE, en §4 no cambian el
nombre del modo ni los valores de sus series, ni el objetivo de esas filas en el
Workout; ahí haría falta la equivalencia al lado («RPE 8 · RIR 2»).

**2. Quien ya apunta RPE en la app.** Propuesta: al actualizar **se queda en RPE**
si ya tiene alguna serie con RPE apuntado; RIR es el valor de partida de todos los
demás. Si se le cambia sin avisar, seguirá escribiendo «8» por costumbre y se
guardaría como 8 repeticiones en reserva.

### 2.2 Lo que no cambia

- **El esfuerzo de la sesión entera** (la pregunta del final, de 1 a 10, y toda la
  Carga que sale de ella). Mide otra cosa: «cómo de dura fue», no cuántas
  repeticiones quedaban.
- Lo que alguien escribe a mano en una nota.

---

## 3. T13-01 — La preferencia, y apuntar en el entreno

**Dato**: `profile.effortUnit: 'rir' | 'rpe'`; sin valor = `'rir'`. Al rehidratar,
si no hay valor y el historial propio tiene alguna serie con `rpe`, se pone `'rpe'`
(§2.1-2). Una vez y guardado.

**Una pieza para todo**: `utils/effort.js`, puro, y `hooks/useEffortUnit.js` a imagen
de `useWeightUnit`:

```js
toEffort(rpe, unit)    // 8 → 2 en RIR; '' o null → ''
fromEffort(val, unit)  // 2 → 8; '' → '' (vacío nunca es 0)
```

**Textos.** Hay unos 60 con «RPE {{rpe}}». En vez de cambiar cada llamada:

- un formato de i18next, `{{rpe, effort}}`, que pinta «RPE 8» o «RIR 2»;
- `{{scale}}` como variable por defecto (`interpolation.defaultVariables`) para el
  nombre suelto;
- al cambiar la preferencia se emite un evento propio incluido en
  `react.bindI18n`, para que se repinte lo que ya está montado.

Comprobar las tres cosas con la versión instalada (i18next 26, react-i18next 17)
antes de tocar textos. Los que cambian de sentido llevan su propia versión (§4).

**Preferencias**: fila «Esfuerzo» con RIR | RPE, debajo de Unidades
(`AppHeader.jsx`), y debajo una línea: «RIR: las repeticiones que te quedaban. RPE:
el esfuerzo, del 1 al 10.» El mismo selector va en la hoja del esfuerzo estimado de
P26 §5.3.

**Apuntar** (`SetRow`, `ExerciseCard`, `ScrubRuler`, `scrubScale`):

- La casilla, el gris de la última vez, «Última vez» y la columna van en la escala
  elegida.
- Se escribe de 0 a 9 en RIR (RPE 1 a 10). **El 0 es un valor** (al fallo), no vacío:
  revisar cada `rpe > 0` y `|| ''` que se cruce con el número ya convertido.
- Se convierte al salir a `onRpeChange`. Mientras se teclea, la casilla conserva lo
  tecleado: «2,» no puede perder la coma por ir y volver.
- La regla al deslizar va de 0 a 9 con el 0 a la izquierda, y la burbuja dice «2
  RIR». El valor de partida y la diferencia se calculan en la escala que se ve.
- El objetivo de la fila, los porqués y «S1 salió a RPE 9, pedías 8» salen por el
  formato de texto.

**Tests**: ida y vuelta de 1 a 10 con medios; vacío ≠ 0; la regla en RIR en los dos
extremos; el arranque de la preferencia con y sin historial.

**Probar T13-01**

- [ ] App recién instalada: el esfuerzo sale en RIR.
- [ ] Con RPE ya apuntado de antes: al actualizar sigue en RPE.
- [ ] En RIR, apuntar 2 y cambiar a RPE: la serie dice 8. Al volver, 2.
- [ ] Apuntar 0: queda 0, no se borra, y cuenta como al fallo.
- [ ] Escribir «2,5» con el teclado y deslizar con la regla: los dos funcionan.
- [ ] Cambiar la preferencia con el entreno abierto: cambia todo sin salir.

---

## 4. T13-02 — Editor, Preparar y progresión

Con la escala elegida: columnas, «Apunta RIR», valores habituales (en RIR 0 · 1 · 2
· 3 · 4), la hoja del esfuerzo, el nombre de la forma de programar, resúmenes de fila
(`rowsLine`, `summaryRows`, `effortText`), Estructuras, la hoja del 1RM y el alta de
un ejercicio propio.

**Más esfuerzo es más RPE pero menos RIR.** Tres cosas se dan la vuelta:

| Dónde | RPE | RIR |
|---|---|---|
| Freno | Máximo RPE 9 | Mínimo RIR 1 |
| Explicación | …si alguna serie pasa de RPE 9 | …si alguna serie baja de RIR 1 |
| Estimado fácil / imposible | ≤5 / 10+ | 5+ / −2 |

`+` siempre sube el número que se ve. En RIR eso baja el RPE guardado y, con él, el
peso: dejar más repeticiones en reserva es ir más ligero.

Los textos que se invierten usan el `context` de i18next (`brakeMax` y
`brakeMax_rir`). El resto, el formato de §3.

**Tests**: freno `maxRpe: 9` se lee «Mínimo RIR 1» y poner 2 guarda 8; `+` en el RIR
de una serie baja el RPE y el peso; ningún texto de `es` y `en` lleva «RPE» fijo
salvo una lista corta de permitidos (sesión entera y explicaciones de la escala).

**Probar T13-02**

- [ ] Entrenador en RPE y cliente en RIR: el entrenador pide RPE 8 y el cliente lee
  RIR 2. El cliente apunta 1 y el entrenador ve 9.
- [ ] Freno en «Mínimo RIR 1»: una serie a RIR 0 frena la subida; a RIR 1, no.
- [ ] En RIR, subir el RIR de una serie baja el peso.

---

## 5. T13-03 — Historial, Carga, textos y lo que sale de la app

- **Pastillas** («5@8»): en la escala de quien mira, «5@2». Todas pasan por
  `buildSetLabel` y `LastCapsules`.
- **RPE por ejercicio** en Carga: título, cifras y medias en la escala elegida. El
  resaltado sigue marcando el más duro, que en RIR es el número más bajo. La carga de
  la sesión, su gráfica y «RPE de sesión», igual que ahora.
- **Explicaciones** de fórmulas y ayudas del programa: que se entiendan en las dos.
- **Copiar y pegar un entreno como texto**: fuera de la app no se sabe en qué escala
  está. «@8» sigue siendo RPE; en RIR se copia «RIR 2». Al pegar se entienden «@8»,
  «RPE 8», «RIR 2» y «2 RIR». Los ficheros exportados e importados llevan RPE, como
  hoy.

**Tests** (`sessionText.test.js`): copiar en RIR y pegar da el mismo RPE; las cuatro
formas de escribirlo; «@100kg» sigue siendo un peso.

**Probar T13-03**

- [ ] Historial, detalle de ejercicio y ficha del cliente: todo en la escala elegida.
- [ ] En Carga cambia «por ejercicio» y no cambia el esfuerzo de la sesión.
- [ ] Copiar un entreno en RIR y pegarlo: salen los mismos números.

---

## 6. Fases

| Fase | Depende de | Tamaño |
|---|---|---|
| T13-01 Preferencia y Workout | P26 | M |
| T13-02 Editor, Preparar y progresión | 01 | M |
| T13-03 Historial, Carga y textos | 01 | M |

Tras cada una, `npx vitest run`, `npx eslint` de lo tocado sin errores nuevos, commit
con su código y `npm run estado`.
