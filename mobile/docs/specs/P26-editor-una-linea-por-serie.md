# Spec — Editor y Preparar: una línea por serie          (archivo: P26-editor-una-linea-por-serie.md)

> Tema: programas
> En corto: Al entrar en un ejercicio se ven todas sus series, una por línea, y se cambian tocando el número. Cómo se programa, el 1RM y el descanso quedan arriba en poco sitio; las series parecidas se cambian de una vez, y una estructura completa (5 × 5, tope y bajadas…) se pone de un toque en uno o en varios ejercicios. Preparar usa la misma tabla.
> Inicio: 2026-12-23
> Fin: 2026-12-23
> Fase P26-01 · terminado · Datos: separar y juntar series · §4
> Fase P26-02 · hecho · La tabla y la hoja de una serie · §5
> Fase P26-03 · hecho · El resto del editor · §6
> Fase P26-04 · hecho · Preparar con la misma tabla · §7
> Fase P26-05 · hecho · Estructuras y cambiar varios ejercicios · §8
>
> Estado: **implementada el 23-dic-2026, por probar en móvil.** Sale de probar P25 en el
> móvil y de cuatro rondas de maqueta (v14 a v17, aprobada; la v18 corrige la tarjeta de
> Preparar). Rama
> `claude/p24-master-3dafb3`. Sustituye las secciones 9.0, 9.2–9.4, 9.6, 10.1–10.3,
> 11 y 12.1–12.3 de [P25](P25-editor-y-preparar.md); el motor, el 1RM, el peso de
> partida y el enlace % / RPE ↔ peso de P25 **no cambian**. Maqueta, que se abre
> en el navegador y funciona:
> [`editor-ejercicio-cliente-18.html`](../mockups/editor-ejercicio-cliente-18.html).
> **La maqueta manda en estructura, orden y textos; las medidas, radios y papeles
> de texto son los del tema** (§3).

---

## 1. Por qué

- Antes de llegar a las series había una pantalla entera de opciones.
- Las series iguales iban agrupadas en una fila («4 × 5»): para tocar solo la
  tercera había que partir la fila a mano.
- La hoja de progresión abría otras hojas encima.
- Repetir la misma programación en seis ejercicios era hacerla seis veces.

## 2. Principios

1. Al entrar se ven todas las series sin desplazar la pantalla (hasta 5 series,
   en un móvil de 812 de alto).
2. Cada serie es una línea. Se toca lo que se quiere cambiar.
3. Una hoja nunca abre otra hoja: lo que hay dentro se despliega en el sitio.
4. Solo un aviso, y al lado de lo que lo causa.
5. **No cambia nada del motor.** La línea por serie es cómo se ve; lo guardado
   sigue siendo `rows` (§4).

## 3. Reglas de UI

- Radios: `th.radius.md` en tarjetas, botones y la tabla; `th.radius.sm` en lo
  que va dentro de otra pieza; `th.radius.lg` arriba en las hojas. Espaciados de
  `spacing`; texto, solo con papeles de `textStyles`.
- Lo que se toca mide al menos 40 de alto, o llega con `hitSlop`.
- Se reutilizan `SegmentedControl`, `StepField`, `DragSheet`, `SheetRow`,
  `NavRow`, `ToggleRow`, `AnimatedHeight` y `showToast` con acción. Lo único nuevo
  de verdad es la tabla, la hoja de una serie y los apartados que se despliegan.

---

## 4. P26-01 — Datos: separar y juntar series

La forma guardada no cambia: `rows: [{ sets, target, … }]`. El editor y Preparar
**separan** al leer (una fila de 4 series → cuatro de 1) y **juntan** al escribir.

Juntar no es solo por ahorrar: el motor lee «la fila» como unidad. «Ajustar entre
series» (`betweenSetsKg`) solo cambia las series **de la misma fila**, y el entreno
pinta un objetivo por fila. Con una fila por serie, lo primero dejaría de funcionar
y lo segundo repetiría el mismo objetivo cuatro veces.

Dos funciones puras en `utils/editorRows.js`:

```js
splitRows(rows)  // cada fila de n series → n filas de 1 (lo demás, igual)
packRows(rows)   // junta las SEGUIDAS idénticas (también `kg`) sumando `sets`
```

| Caso | Regla |
|---|---|
| Normal, AMRAP, pausa | se juntan si todo coincide |
| **Sobre la anterior** | se juntan: tres seguidas a −10 % son las tres al 90 % **de la serie de antes del grupo**, no una cascada |
| **Drop** | **no se juntan**: cada una baja desde la de justo encima (100 → 80 → 65) |

La tabla tiene que enseñar esos mismos pesos: los calcula sobre `packRows(...)`
con `derivedKgs` y los reparte por serie (`rowOfSet`). Ningún cálculo se hace sobre
las filas separadas. *Ojo: la maqueta baja en cascada también en «sobre la
anterior»; manda esta tabla.*

- El editor guarda en su estado las filas **separadas**; `buildUpdates` y todo lo
  que va al motor (`exNow`, `rowsLine`, `summaryRows`) usa las juntadas.
- Abrir y salir sin tocar no escribe nada (ya lo garantiza `dirtyRef`).
- Lo «cambiado» y el parche de Preparar (`patchRows`) comparan filas juntadas con
  filas juntadas: `base` también pasa por `packRows(splitRows(base))`.
- Quitar la primera serie si la siguiente deriva de ella: `removeRow`, como hoy.
- Máximo 10 series. Un ejercicio que ya tenga más se ve entero; solo no deja añadir.

**Tests** (`editorRows.test.js`): separar y juntar devuelve lo mismo; cambiar la 3ª
de cuatro da tres filas y volver a dejarla igual da una; tres «sobre la anterior»
se juntan y pesan lo mismo; dos drops no se juntan y bajan en cascada; con `kg`
distinto no se juntan; `patchRows` sin cambios sigue devolviendo `null` aunque el
programa tuviera dos filas seguidas iguales.

---

## 5. P26-02 — La tabla y la hoja de una serie

Componentes en `components/editor/`: **`SeriesTable.jsx`** y **`SeriesDock.jsx`**.
Los usan el editor y Preparar. Al acabar P26-04 se borran `RowsEditor.jsx` (menos
lo que se siga usando, como `Chevron`) y `RowSheet.jsx`.

### 5.1 Encima de la tabla

«SERIES» y, pegado, `−  4  +`. A la derecha, el tipo de reps: «Reps fijas ▾»,
«Rango ▾» o «Tiempo ▾», que abre una hoja con los tres (`selectSeries`, como hoy).
`+` copia la última serie; `−` quita la última y nunca baja de una.

### 5.2 La tabla

| Modo | Columnas (tras la serie) |
|---|---|
| Progresión | Reps · Kg · ≈ RPE |
| % 1RM | Reps · % 1RM · Kg · ≈ RPE |
| RPE | Reps · RPE · Kg |

- **Cabecera** de 34 de alto, en blanco. **S1, S2…** en lima (`labelStrong`).
- **Calentamiento**: primera línea, «C · Calentamiento × 2 ›», en gris.
- **Lo que se puede tocar para cambiar**, en grande y blanco. **Lo calculado**
  (el peso en el editor y el RPE estimado), más pequeño y gris; se toca y explica
  de dónde sale.
- **Tipos de serie.** En «sobre la anterior», una flecha pequeña en el margen y
  la S movida 6. En AMRAP, Drop y Pausa, el nombre debajo de la S. En las
  derivadas, bajo el peso, «−10 %» o «tras 15 s».
- El **+** de «5+» cuelga a la derecha: el 5 queda alineado con los demás.
- Sin peso calculable, «—». Con Tiempo o sin peso, se van Kg y ≈ RPE.

### 5.3 Tocar un número: la hoja de la serie

Se abre abajo, **sin oscurecer la pantalla y sin tapar la tabla**; se puede tocar
otro número con ella abierta y cambia de contenido. El scroll deja hueco debajo
para que la serie tocada siempre se vea; el pie de la pantalla se oculta mientras.

De arriba abajo:

1. «**S2** Normal ▾» (el tipo) y, a la derecha, **Listo**.
2. `−  valor  +`, juntos. Tocar el valor abre el teclado, como en `StepField`. En
   rango, dos: mínimo y máximo.
3. Valores habituales: reps 3 · 5 · 6 · 8 · 10 · 12; rango 5–8 · 6–10 · 8–12 ·
   10–15 · 12–20; % de 65 a 90; RPE de 6 a 10.
4. **A qué series**: «Las 4 series / Solo S2». Solo si hay varias seguidas con ese
   mismo valor. Empieza en todas y la tabla marca las que van a cambiar. Si solo es
   un tramo, «De S2 a S4 / Solo S2».

El **botón atrás** de Android cierra la hoja, no el editor.

**El tipo** se elige en la misma hoja, sustituyendo su contenido: Normal · Sobre la
anterior · **AMRAP** (antes «Las que salgan») · Drop set · Descanso-pausa, cada uno
con su frase y ejemplo. Los que no valen, en gris con el motivo de hoy (la primera
serie; «sobre la anterior» en %). Se aplica solo a esa serie.

**Peso calculado** (editor): sin controles ni selector de series; marca solo esa
celda y dice de dónde sale, con los textos de P25 §10.3. En las derivadas sí se
cambia: el % o los segundos de pausa.

**RPE estimado**: «S1 · RPE estimado», «**RPE 9 = RIR 1**» y «Le quedaría 1
repetición más. Con su 1RM (≈ 123 kg), con 102,5 kg salen unas 6 reps y le pides
5.» Sale de `rowOutcome`; si no salen las reps, lo dice en naranja. El selector
RPE / RIR que enseña la maqueta aquí lo pone [T13](T13-rpe-o-rir.md).

**Calentamiento**: No · 1 · 2 · 3 · 4 y «A mano»; debajo, las series que salen.
«A mano» despliega en la misma hoja los pasos de hoy (`WarmupStepRow`).

**Descanso** (se abre desde su cápsula, §6): `− 120 s +` y 60 · 90 · 120 · 150 · 180.

**Tests**: función pura `sameBlock(rows, i, campo)` → `[desde, hasta]` (el tramo que
comparte ese valor), con serie suelta, tramo en medio, rango y derivadas.

**Probar P26-02**

- [ ] Con 5 series se ven todas al entrar, sin desplazar la pantalla.
- [ ] Tocar las reps de S2 con cuatro iguales: marca las cuatro; `+` cambia todas.
- [ ] «Solo S2» y `+`: cambia solo esa; al salir y volver sigue así.
- [ ] Con la hoja abierta, tocar otro número: cambia la hoja sin cerrarse, y la
  serie tocada se ve siempre.
- [ ] Poner S4 en AMRAP: sale «5+» con el 5 en línea con los demás.
- [ ] S1 y tres «sobre la anterior» a −10 %: las tres con el mismo peso. Dos drop
  sets seguidos: el segundo pesa menos que el primero.
- [ ] Tocar el peso calculado: explica de dónde sale y no deja cambiarlo.
- [ ] En el entreno, cuatro series iguales salen como una sola fila de 4, y
  «Ajustar entre series» cambia las que faltan.

---

## 6. P26-03 — El resto del editor

De arriba abajo:

1. **Tarjeta de identidad**: «02 · Sesión A · Laura», nombre y el botón de lista.
   Se van la línea de volumen y la de la regla (ya están justo debajo). La de
   vinculación se queda: avisa de que el cambio va a dos sesiones.
2. **Dos botones**: «**Progresión** / +2,5 kg · todas llegan ›» (Programar por) y
   «**≈ 123 kg** / 1RM ›» (la hoja del 1RM de P25, sin cambios).
3. **Cápsulas**: ★ Principal · Apunta RPE · Descanso **2 min**. «Apunta RPE» sigue
   las reglas de P25 §9.2 (en % y RPE va encendida y fija; si el freno la pide, no
   se apaga).
4. **Series** (§5).
5. **Próxima sesión**, solo en el programa de un cliente.
6. Separado por una línea y sin tarjeta, **Más ajustes**, plegado: Variante ·
   Escalón de peso · En superserie con el siguiente · Tempo · Vinculado con · Nota
   para el cliente · Sustituir · Eliminar.
7. **Pie fijo**: «Estructuras» (P26-05) y «Remo con barra ›»
   (`sw.go(1)`; en el último ejercicio no sale). `SiblingNav` se va de esta
   pantalla; deslizar y la lista siguen.

### 6.1 La hoja «Programar por»

Progresión · % 1RM · RPE. En % y RPE, una frase con lo que hace (las de hoy) y, en
RPE, «Ajustar entre series». En Progresión, una lista de apartados; tocar uno lo
**despliega en el sitio** y cierra el que hubiera:

| Apartado | Resumen a la derecha |
|---|---|
| Qué sube | Peso |
| Cuánto sube | +2,5 kg |
| Cuándo sube | 5 reps en las 4 series · 2 sesiones |
| Si falla por mucho | Baja un 10 % |
| Freno por esfuerzo | No / Máximo RPE 9 |
| Peso de partida | El de RPE 8 |

Mismos campos, límites y condiciones que `ProgressionSheet` (`patchProgForm`,
incluidos asistidas, Reps y Tiempo). Es otra forma de presentarlos: ni una regla
nueva. «Copiar a otros ejercicios» llega con P26-05.

### 6.2 Próxima sesión

Una tarjeta que solo dice lo que la tabla no dice:

- arriba, **por qué** ese peso: «Próxima sesión: sube 2,5 kg» · «mismo peso» ·
  «baja un 10 %» · «peso de partida» · «según su 1RM» · «primera vez»;
- debajo, «Última: lun 15 · 3 × 5 · 100 kg a RPE 8»;
- a la derecha, **Preparar ›**. Si ya hay algo preparado, «Preparado: 3 × 5 ·
  107,5 kg» en naranja.

En %, si no salen las reps, su sitio lo ocupa el aviso: «⚠ A 82,5 % salen unas 6
reps · Serie 2: pides 8» y el botón **Bajar a 77,5 %**, que cambia a la vez las
series seguidas que piden lo mismo.

`NextPreview.jsx` se queda en esa tarjeta: fuera plegar, líneas y columnas.

**Probar P26-03**

- [ ] «Programar por»: abrir «Cuándo sube» y luego «Freno»: se despliegan en el
  sitio, uno cada vez, y ninguna hoja se abre encima de otra.
- [ ] Cambiar cada apartado, salir y volver: se guarda, y el botón de arriba lo dice.
- [ ] Pasar de rango a % 1RM: sale «Rangos pasados a reps fijas» y Deshacer
  devuelve las reps.
- [ ] En % con reps de más: «Bajar a X %» quita el aviso en todas las series iguales.
- [ ] «Siguiente» pasa al siguiente ejercicio y lo cambiado antes queda guardado.
- [ ] Más ajustes: todo lo que había sigue ahí y funciona, también Eliminar con
  Deshacer.
- [ ] En un programa propio no salen Próxima sesión ni Preparar.

---

## 7. P26-04 — Preparar con la misma tabla

**La tarjeta.** El ejercicio abierto es **la misma tarjeta, que crece**: mismo fondo,
mismo radio y la cabecera en el mismo sitio. Nunca queda suelto sobre el fondo.

- Toda la cabecera abre y cierra. El chevron gira 90° y pasa a lima al abrir.
- Cerrada, la segunda línea dice lo que le saldrá («3 × 5 · 102,5 kg / 1 × 5 · 90 kg»,
  lo cambiado en naranja); abierta, «Última: lun 15 · 3 × 5 · 100 kg · 1RM ≈ 123 kg».
  «Preparado» sale en los dos casos.
- Abierta, tras una línea fina: Series y «Última vez», la tabla, y Sustituir y Añadir
  nota. La tabla va **a sangre y sin fondo propio** (no es otra tarjeta dentro); los
  botones de dentro usan `surface2` para que se distingan.
- Una abierta cada vez, como hoy (`NextSessionScreen`, `openSt`); al entrar, la
  primera. Se anima el alto, como hoy. Cerrarla cierra también la hoja de la serie.

Dentro lleva `SeriesTable`, con estos cambios respecto al editor:

- Aquí **el peso se cambia**: en grande y blanco; lo cambiado, en naranja. Sigue
  mandando lo último que se toca entre peso y % o RPE (`linkField`).
- `−  +` mueve un escalón. «↺ Volver a lo calculado» quita el peso puesto.
- **Última vez**: botón con el reloj del Workout, a la derecha de Series. Mientras
  se mantiene pulsado, la tabla enseña lo que hizo ese día (reps, kg y el RPE
  apuntado), con «Lun 15 dic» en vez de «Series» y «—» en las series que no hizo.
  Salen de las series hechas, por orden, no de la fila. Sin historial no sale.
- **Aviso debajo de cada serie que no sale**, en naranja: «⚠ A 82,5 % salen unas 6
  reps», o «Con 110 kg salen unas 3 reps» si el peso se puso a mano. Es `warnOf`,
  que ya existe. No bloquea ni cambia nada.
- La línea de calentamiento no sale aquí. Sustituir y Añadir nota, como hoy.

**Probar P26-04**

- [ ] Tocar la cabecera de un ejercicio lo abre dentro de su tarjeta y cierra el
  anterior; volver a tocarla lo cierra. Cerrado, dice lo que le saldrá.
- [ ] Cambiar el peso solo de S4: sale en naranja y al cliente le llega así.
- [ ] Bajar el % de una serie después de ponerle peso: el peso se recalcula.
- [ ] Mantener «Última vez»: enseña lo de ese día; al soltar, vuelve lo preparado.
- [ ] Un peso con el que no salen las reps: el aviso sale bajo esa serie y deja enviar.
- [ ] «Volver a lo calculado» en todo: la tarjeta deja de decir «Preparado».

---

## 8. P26-05 — Estructuras y cambiar varios ejercicios

Una **estructura** es: series con sus reps y tipos, forma de programar, descanso y
calentamiento. Nunca cambia el ejercicio, los pesos, el 1RM, la nota ni la regla de
progresión.

`utils/structures.js`, puro: `structureOf(exConfig, def)`, `applyStructure(exConfig,
def, structure)` → cambios para `updateExerciseParams`, y `PRESETS`:

| Nombre | Qué pone |
|---|---|
| Fuerza 5 × 5 | 5 × 5 · Progresión · 180 s |
| Hipertrofia | 3 × 8–12 · Progresión · 90 s |
| Serie tope y bajadas | 1 × 3 a RPE 8 y 3 × 5 a −10 % · RPE · 180 s |
| Pirámide en % | 8 al 70 · 6 al 75 · 4 al 80 · 2 al 87,5 · % · 150 s |
| Accesorio con drop set | 2 × 10–15 y drop de 8+ a −20 % · Progresión · 60 s |

En un ejercicio sin peso o de tiempo no caben %, RPE ni tipos de serie: se ponen
las series y el descanso, las reps solo si se cuentan reps, y se queda en Progresión.
Los presets no traen calentamiento y dejan el que hubiera; al copiar de otro
ejercicio, sí se copia.

**En el editor**, el botón «Estructuras» abre una hoja: **En este programa** (las
que ya se usan, con «En 6 ejercicios»; sin repetir y sin la actual), **Habituales**
(la tabla) y **Copiar esta a otros**, que se despliega con los ejercicios de la
sesión para marcar. Al ponerla se cierra y sale «Estructura puesta: 5 × 5» con
**Deshacer**.

**En la sesión** (`SessionEditorScreen`): «Editar varios» → marcar → «Estructura
para 4» o «Superserie» (§11). Mientras se elige no se arrastra ni se abre un ejercicio; el
botón atrás sale de elegir. Los bloques no se pueden marcar. Un aviso con **Deshacer**
para todos a la vez.

Desde la hoja «Programar por», **Copiar a otros ejercicios** copia solo la forma de
programar y su regla, con la misma lista.

Los ejercicios vinculados cambian juntos, como con cualquier edición; si dos de los
marcados están vinculados, se escribe una vez.

**Preparar para Laura** en el pie de la sesión, junto a «Añadir ejercicio», solo en
el programa de un cliente: para cuando se han cambiado varios. Abre Preparar en esa
sesión. Con cambios sin guardar, hace lo mismo que hoy el «Preparar ›» del editor.

**Tests**: `applyStructure` con normal, tiempo y sin peso; aplicar la propia no
cambia nada; deshacer deja las configuraciones idénticas.

**Probar P26-05**

- [ ] Poner «Serie tope y bajadas»: cambian series y forma de programar, no el
  ejercicio ni su 1RM. Deshacer lo devuelve.
- [ ] «Copiar esta a otros» con tres ejercicios: los tres quedan igual.
- [ ] En la sesión, elegir cuatro y poner 3 × 8–12: cambian los cuatro; Deshacer
  los devuelve a la vez.
- [ ] Ponerla en una plancha (tiempo): cambian series y descanso, y sigue siendo tiempo.
- [ ] «Preparar para Laura» abre Preparar en esa sesión; en un programa propio no sale.

---

## 9. Fuera de esta spec

- RPE o RIR: [T13](T13-rpe-o-rir.md), después de esta.
- Guardar estructuras propias con nombre. «En este programa» cubre casi todo.
- El Workout: sigue enseñando filas.

## 10. Fases

| Fase | Depende de | Tamaño |
|---|---|---|
| P26-01 Datos | — | S |
| P26-02 Tabla y hoja | 01 | L |
| P26-03 Resto del editor | 02 | M–L |
| P26-04 Preparar | 02 | M |
| P26-05 Estructuras | 03 | M |

En ese orden: 02 y 03 tocan los mismos archivos. Tras cada una, `npx vitest run`,
`npx eslint` de lo tocado sin errores nuevos, textos en es y en, borrar los que ya
no se usan, commit con su código y `npm run estado`.

## 11. Correcciones tras probar (23-dic-2026)

**Tabla y hoja de una serie (P26-02)**

- El «+» de AMRAP y drop va en su caja, y otra igual vacía delante: el número no se mueve.
- La S abre siempre su hoja: antes, con Tiempo o sin peso, no hacía nada. Ahí no
  hay tipos, solo duplicar y quitar la serie.
- El rango lleva aire: «8 – 12» (`rangeText`).
- El contador es más grande cuando solo se cambia un número (`big`); en el rango,
  que son dos, se queda como estaba.
- Tres distancias: la nota, pegada a su valor; entre apartados, más aire; y más
  antes del borde de abajo.
- El peso calculado sale en grande con «es el peso sugerido por la app para la
  próxima sesión», y debajo de dónde sale.
- AMRAP dice «Actualiza el 1RM estimado», también con el 1RM fijo.

**Resto del editor (P26-03)**

- Lo que abre una hoja lleva la flecha a la derecha. La que gira hacia abajo es
  solo para lo que se despliega en el sitio.
- En «Programar por», cada explicación va pegada a lo que explica.
- El pie dice solo el nombre del ejercicio siguiente.

**Sesión (P26-05)**

- «Editar varios», con fondo e icono. Marcando, toda la fila marca.
- «Superserie» sustituye a «Descanso»: junta los marcados en el sitio del primero.
  Si uno estaba en otra superserie, sale de ella. Si lo marcado ya es una, dice
  «Separar». Con Deshacer.

**Probar P26-05**

- [ ] Tocar el número o el círculo marca el ejercicio.
- [ ] Marcar 01 y 03 y «Superserie»: quedan juntos arriba (01A, 01B); Deshacer los
  devuelve a su sitio.
- [ ] Marcar esa superserie entera: el botón dice «Separar».

### Segunda vuelta (23-dic-2026)

- **Hoja de una serie**: filas de ajuste como en el resto de la app, con el nombre a
  la izquierda y − 8 + a la derecha; debajo, los valores habituales, y al final
  «Aplicar a». El rango son dos filas, Mínimo y Máximo. Nada centrado.
- **− / +**: la cifra cambia al momento. La pantalla se repinta 250 ms después del
  último toque (`COMMIT_MS`, `StepField`).
- **Pie del editor**: Estructuras con su icono; el siguiente, en gris y a la derecha.
- **RPE estimado al bajar un peso (Preparar)**: el calculado se redondea y
  se enseña con el RPE pedido, así que por debajo se cuenta desde él (`refBelow`): con
  45 kg a RPE 9, 42,5 es 7 y no 5. Por encima, con el 1RM. Si no llega, «10+».
- **Sustituir en Preparar**: las cuentas son las del ejercicio nuevo (historial, 1RM y
  material). Sin historial, sin peso. Las series y reps cambiadas siguen; los kilos no.
- **Pendiente**: el Workout aún no sustituye (P24 §16, nota 13), al cliente le sigue
  saliendo el ejercicio del programa. Mientras, `resolveRx` ignora las filas de un
  parche con `replaceWith`, para que no le lleguen los kilos del otro.

**Probar P26-04**

- [ ] Preparar un ejercicio en RPE y bajar el peso un escalón: el RPE baja unos 2 puntos.
- [ ] Sustituir por uno que nunca ha hecho: sale «—» en kg. Por uno que sí, su peso.
- [ ] En RPE, sin haber apuntado el RPE la última vez: cambiar mucho las reps o el RPE
  mueve el peso, y cambiar el peso mueve el RPE. También con 15 reps.

### Tercera vuelta (23-dic-2026)

- **Reps, peso y RPE no se enlazaban** si la última vez no se apuntó el RPE, o con más
  de 12 reps contando la recámara: el motor «mantenía» sin mirar lo que se pidiera. Ahora
  mantiene solo si la fila pide lo mismo; si no, mueve el peso desde lo que levantó,
  contando con que salió al RPE que se pedía (sin él, 8; si no llegó a las reps, 10).
  `chipEffort` → `fromLast`; vale para el editor, Preparar y el Workout.
- **Bajo el peso (Preparar)**: primero lo que sale del peso que se ve («RPE 7 · 71 % de
  su 1RM») y en otra línea «La app calcula 45 kg».
- **Redondeo** (decidido por el usuario): el peso que sale de un RPE y el de partida van
  al escalón **más cercano**, no hacia abajo (`kgForRpe`, `startKg`), en toda la app.
  Deja atrás lo de P24 §9.3 y P25 §7. 7 @8 a 45 kg → 7 @10 son 47,4: ahora 47,5.

### Cuarta vuelta: revisión de uso y contraste (24-dic-2026)

Sale del análisis de UX del editor (rama `claude/ux-editor-ejercicio-1e7d82`).

- **«Aplicar a», arriba del todo de la hoja.** A «Solo S2», las demás vuelven a como
  estaban; de vuelta a «Las 4 series», cogen lo cambiado (`rescope`).
- **Deshacer** al quitar una serie, cambiar el tipo o cambiar el modo. El − de Series
  solo avisa si la que se va es distinta de la anterior.
- **El tipo** también va a las series siguientes («De S2 a S4»). Empieza en «Solo S2».
- **«Peso: 95 kg (antes 105 kg)»** bajo lo que se cambia. Sale siempre, para que la hoja
  no crezca y el + no se mueva bajo el dedo.
- **Color:** el naranja es solo para avisos; lo cambiado a mano, en azul (Preparar, su
  etiqueta, el escalón y «Preparado»). En una celda marcada, todo en claro. Borrar, en
  rojo entero.
- **Programa propio:** también sale la tarjeta del aviso con su arreglo, y al tocar el
  peso dice cómo poner otro.
- **Textos:** «serie anterior» y no «fila de arriba»; «Si cuesta demasiado» y no «Freno
  por esfuerzo»; todas las hojas se cierran con «Listo».
- **Accesibilidad:** nombre en − y +, en su campo y en las S; opción elegida en el
  segmentado; más zona táctil. «Última vez» también con un toque.
- **La tabla se desplaza** hasta la última serie que cambia, sin esconder la tocada.

**Probar P26-02**

- [ ] Tocar las reps de S2, + y luego «Solo S2»: solo S2 queda cambiada.
- [ ] Pasar de 5 a 6 reps: la hoja dice el peso nuevo y el de antes.
- [ ] Poner «Sobre la anterior» de S2 a S4 de una vez, y Deshacer.
- [ ] Quitar una serie con otro tipo o reps, y Deshacer.

**Probar P26-03**

- [ ] Cambiar de Progresión a % 1RM y Deshacer dentro de la hoja.
- [ ] En un programa propio en %, pedir más reps de las que salen: aviso y botón.

**Probar P26-04**

- [ ] Preparar: lo cambiado a mano sale en azul y los avisos en naranja.
- [ ] Tocar «Última vez» la deja puesta; tocar otra vez la quita. Mantener sigue igual.

**El peso al cambiar una sola serie** (24-dic, usuario: «Peso y aviso A»)

- En Progresión, cada serie de hoy se compara con la que pedía **lo mismo** la última
  vez, no con la de su posición. Con 4×5 a 105 kg, pasar solo S2 a 8 reps daba 105;
  ahora 95, igual que al cambiar las cuatro. Cambiar S1 ya no quita la subida a las demás.
- La regla no cambia: se juzga la sesión entera y todas suben, se mantienen o bajan
  juntas. La serie con reps nuevas sale del 1RM (peso de partida); sin 1RM, repite el peso.
- `chip.from` dice qué fila de la última vez es cada una: con él, «+5 kg de la última
  vez» también sale bien en el editor, Preparar y el Workout (`lastByRow`).

**El escalón no llega al RPE pedido** (maqueta `editor-ejercicio-cliente-19.html`, A)

- El RPE puesto no se toca. Si el peso redondeado se aparta 1 punto o más, avisa en la
  hoja del RPE y en la del peso, y en gris bajo el peso en la tabla («≈ RPE 8»). En el
  editor y en Preparar. Sustituye a la última frase de P25 §7.4 en modo RPE.
- Sin botón que proponga otras reps (usuario). Con el peso puesto a mano no sale.

**Probar P26-02**

- [ ] Progresión: solo S2 de 5 a 8 reps baja su peso; las demás siguen subiendo.
- [ ] Entrenar esa sesión: S2 lleva su peso y S3 dice lo que sube desde la última vez.
- [ ] Modo RPE con unos 40 kg y escalón de 2,5: de RPE 8 a 9 avisa y el 9 se queda.

**Probar P26-04**

- [ ] Preparar, modo RPE: el mismo aviso; al poner un peso a mano, desaparece.

**Sin RPE apuntado** (24-dic, usuario: «Los dos»)

- Al cambiar las reps en Progresión, el peso de partida contaba la última vez como al
  fallo: de 5 a 4 reps bajaba de 100 a 97,5 kg. Ahora la cuenta como RPE 8, igual que el
  modo RPE. Si no llegó a las reps que se pedían, sí cuenta como al fallo.
- El 1RM que se enseña no cambia («≥ 117 kg»); el del peso de partida dice el suyo.

**Libras**

- El editor decía «+2,5 lb» y el motor subía 2,5 kg (5,5 lb): salían pesos como 230,5 lb.
- El número guardado sigue en kg; en libras vale el doble, como los discos y el
  calentamiento: 2,5 kg ↔ 5 lb, 5 kg ↔ 10 lb. Lo mismo para el escalón, la subida, la
  bajada, el %, el RPE y lo que sube el 1RM fijo. Todo redondeo pasa por `weightGrid.js`.
- Lo escrito en libras se guarda a centésimas de kg (antes a cuartos); lo antiguo cuenta
  como lo que se escribió.
- Cada móvil calcula en SU unidad: con el entrenador en kg y el cliente en lb, pueden
  ver pesos algo distintos. Se queda así (usuario): es raro y no pasa nada.

**Probar P26-02**

- [ ] Sin RPE apuntado, de 5 a 4 reps el peso no baja.
- [ ] En libras: «Cuánto sube» dice 5 o 10 lb y la próxima sesión sube eso justo.
- [ ] En libras: entrenar 225 lb cumplidas; al repetir, la app pide 230 o 235.
