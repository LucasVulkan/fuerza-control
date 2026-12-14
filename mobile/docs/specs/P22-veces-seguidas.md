# Spec — Subir tras cumplir N veces seguidas

> Tema: programas
> En corto: Una opción más en «Cuándo sube»: cuántas sesiones seguidas hay que cumplir la regla de subir (1, 2 o 3) antes de que la app recomiende subir. Fallar, o usar menos peso del recomendado, pone la cuenta a cero.
> Fase P22-01 · hecho · El motor cuenta las veces · §3
> Fase P22-02 · hecho · La hoja y los textos · §4
> Fase P22-03 · hecho · «En la próxima sesión» por líneas · §4.3
> Inicio: 2026-12-14
> Fin: 2026-12-14
>
> Estado: **implementada el 14-dic-2026, por probar en el móvil**, en la rama
> `feat/p22-veces-seguidas`. Reglas dadas por el usuario el mismo día. Se apoya en
> el motor de [P18](P18-motor-progresion.md) y en la hoja de
> [P19](P19-hoja-progresion-v2.md); no cambia nada de lo que ya hacen con 1 vez.

---

## 1. Qué es

Hoy, con «Peso · por reglas», basta cumplir la regla de subir **una** sesión para
que la siguiente recomiende más peso. Algunos entrenadores quieren que se
consolide antes: «8-12 con 30 kg, 2 veces» = hay que hacer 30 kg × 12 en las
series que pida la regla **dos sesiones seguidas**, y solo entonces la siguiente
recomienda subir.

**Lo único que hace es pedir N veces lo que ya pide la regla de subir.** No
cambia qué es cumplir:

- «Todas»: todas las series arriba. «La mayoría» (p. ej. 2 de 3, sin bajar del
  mínimo): cumplirla cuenta como éxito y hay que repetirla.
- Con freno de RPE: una sesión que llega arriba pero pasa del RPE máximo **no
  cuenta** (no sube, igual que hoy).
- Cuánto sube, cuándo baja, el escalón y la descarga: igual que hoy.

## 2. Reglas

| # | Regla |
|---|---|
| R1 | `progression.evaluation.times`: 1, 2 o 3. Ausente = 1 (lo de hoy). Solo en **Peso · por reglas** (incluye ayuda y medida Tiempo con peso). Reps, Tiempo por total y Esfuerzo no la tienen. |
| R2 | La cuenta = la última sesión más las anteriores **seguidas** que cumplieron la regla **con el mismo peso**. Si la cuenta llega a N → sube. Si no → mantener el peso y decir cuántas lleva. |
| R3 | Fallar (no cumplir por reps o por RPE) pone la cuenta a cero. Si además falta para el mínimo, se aplican las reglas de bajar de P18 igual que hoy (fallo leve → mantener; grande o segundo seguido → −10 %; «Nunca baja» se respeta). |
| R4 | **Menos peso del recomendado = fallo** (solo con N ≥ 2). El recomendado de la última sesión es lo que el motor proponía con las sesiones de antes. La cuenta vuelve a cero y cuenta como un fallo leve: la próxima recomienda **el peso recomendado** (no el usado). Si la sesión anterior también fue fallo, es el segundo seguido → bajar −10 % desde el recomendado, al escalón. Si el motor había recomendado bajar y se usa ese peso, no es fallo. |
| R5 | Las sesiones de descarga no cuentan ni rompen la cuenta (ya se quitan de `earlier`). |
| R6 | N máximo = 3: los que llaman ya pasan las 3 últimas sesiones (`recentExerciseRefs(..., 3)`). |

Ejemplo, 3×8-12, +2,5 kg, Todas, 2 veces:

| Sesión | Hizo | Cuenta | Próxima |
|---|---|---|---|
| 1 | 30 × 12/12/12 | 1 de 2 | 30 kg, «otra vez» |
| 2 | 30 × 12/12/11 | 0 | 30 kg (fallo leve) |
| 3 | 30 × 12/12/12 | 1 de 2 | 30 kg, «otra vez» |
| 4 | 30 × 12/12/12 | 2 de 2 | **32,5 kg** |
| 5 | 30 × 12/12/12 (recomendado 32,5) | 0, fallo por peso | 32,5 kg |

## 3. P22-01 — El motor cuenta las veces

En `src/utils/progression.js`:

- `resolveProgressionConfig`: `evaluation.times` = `ev.times` si es 2 o 3; si no, 1.
- `chipDouble`: hoy juzga `prev` y `prev2`. Con `times > 1`:
  - Si `cur.up`: cuenta hacia atrás en `earlier` mientras `judge(...).up` y el
    peso sea `cur.w`. Si la cuenta < N → `type: 'hold'`, `reason: 'streak'`,
    `streak: { count, of: N }`, `suggestedWeight: cur.w`, con el texto de §4.2.
  - Peso recomendado de la última sesión (R4): el `suggestedWeight` de
    `chipDouble` sobre `earlier[0]` con `earlier.slice(1)`. Si `cur.w` es menor
    (al revés en asistidas: más ayuda) → `reason: 'lowerWeight'`, y se aplica R3/R4
    tomando el recomendado como peso de referencia.
- Nada más cambia: con `times` 1 el resultado es idéntico al de hoy (los tests de
  P18 siguen pasando sin tocarlos).
- `progressionRule` (texto corto de la regla, también en la cabecera de la ficha del ejercicio) añade « · 2 sesiones seguidas».

Tests nuevos en `progression.p22.test.js`: la tabla de §2 fila a fila; La mayoría
2 de 3 cuenta; freno de RPE rompe la cuenta; asistida (menos ayuda = mejor, más
ayuda que la recomendada = fallo); descarga en medio no rompe; `times` ausente =
lo de hoy.

**Probar P22-01**

- [ ] Press 3×8-12 a 30 kg, «2 veces»: 12/12/12 un día → el siguiente propone 30 kg y dice «1 de 2».
- [ ] Repetir 12/12/12 → el siguiente propone 32,5 kg.
- [ ] Con un día 12/12/11 entre medias, la cuenta vuelve a empezar.
- [ ] Usar 27,5 kg cuando tocaban 30 → el siguiente propone 30 kg y la cuenta está a cero.
- [ ] Freno RPE 8: llegar a 12 con una serie a RPE 9 no cuenta.
- [ ] Con «1 vez» todo funciona como antes.

## 4. P22-02 — La hoja y los textos

### 4.1 La hoja de Progresión

En la fila **Cuándo sube** de «Cómo progresa» (P19-03), bajo las tarjetas
Todas / La mayoría, un `SegmentedControl` «Cuántas sesiones seguidas» con **1 · 2 · 3** y
un pie en `label` `mutedLight`: «Cuántas sesiones seguidas tienes que cumplir los
objetivos de la progresión para que se recomiende la siguiente subida de peso.». Con 2 o 3, el valor de la fila pasa a «Todas · 2
sesiones» / «La mayoría · 3 sesiones» (cambiado el 14-dic: «Veces seguidas» sonaba a
media frase).

La tarjeta «En la próxima sesión» (P19-02) añade al «al completar…» las veces:
«al completar **12 reps en todas las series 2 sesiones seguidas**.» y el pie suma
«Si usas menos peso del recomendado, vuelve a contar.».

Solo para Peso (y Ayuda). Reps, Tiempo, Esfuerzo y Nada: la fila no cambia.

### 4.2 El chip del Workout (y el texto de WhatsApp, que sale del mismo)

Claves nuevas bajo `progression.next` (es / en, línea a línea):

- `streak`: «Llevas {{count}} de {{of}}: {{next}}» → «Llevas 1 de 2: llega a 12
  en las 3 series otra vez para subir».
- `toUpRepeat`: «otra vez para subir» (sustituye a `toUp` en esa frase).
- `lowerWeight`: «Usaste menos peso del recomendado ({{weight}}): vuelve a contar».

**Probar P22-02**

- [ ] Cuándo sube muestra «Cuántas sesiones seguidas 1 · 2 · 3» con su explicación debajo; al elegir 2, la fila dice «Todas · 2 sesiones» y la tarjeta de arriba añade «2 sesiones seguidas».
- [ ] Se guarda y vuelve igual al reabrir; un ejercicio propio también.
- [ ] Reps, Tiempo y Esfuerzo no enseñan la opción.
- [ ] En el Workout, tras el primer día cumplido, el chip dice «Llevas 1 de 2…».
- [ ] El texto de WhatsApp de un cliente sin app dice lo mismo que el chip.
- [ ] En inglés, todo traducido.

### 4.3 P22-03 — «En la próxima sesión» por líneas

Pedido del usuario (14-dic): la tarjeta se leía como un párrafo. Sigue siendo
texto, con el mismo tamaño y **un solo rótulo** («En la próxima sesión»), pero
cada idea va en **su línea**, separadas por una raya fina, y cada línea empieza
por su palabra clave en blanco. Maqueta aprobada (v2):
[`progresion-proxima-2.html`](../mockups/progresion-proxima-2.html)
(https://claude.ai/artifact/CPxfjFLx5MCaEGdBycTUcW). La v1 por secciones
(`progresion-proxima-1.html`) se descartó por grande.

Estilo (sustituye a `next*` de P19-02): tarjeta `surface`, radio `md`, padding
`lg`, hueco `sm2`. Rótulo `caps` `mutedLight`. Cada línea `body` `mutedLight`;
de la segunda en adelante, `borderTopWidth: 1` `border` y `paddingTop: sm2`. La
palabra clave en `bodyStrong` `text`; la cifra en `bodyStrong` `accent` con cifras
tabulares. Se va la línea grande (`nextBig`) y el pie en `label`.

| Qué sube | Línea 1 | Línea 2 | Línea 3 |
|---|---|---|---|
| Peso | **Se recomendará subir** +2.5 kg (o +5 %) | **Al completar** 12 reps en las 4 series. Con La mayoría: «en 3 de 4 series, sin bajar de 8» (sin rango, sin lo de bajar). Con freno: «, sin pasar de RPE 8». Con 2-3: «, **2 sesiones seguidas**». Tiempo: «45 s en las 4 series» | **Si fallas** por mucho (te faltan más del 15 % de las reps del mínimo) o 2 sesiones seguidas, se recomendará bajar el peso un 10 %. Con Nunca baja: «**Si fallas**, se recomendará mantener el mismo peso.» |
| Ayuda | **Se recomendará quitar** 2.5 kg de ayuda | igual que Peso | … se recomendará subir la ayuda un 10 %. / … mantener la misma ayuda. |
| Reps | **Se recomendará subir** +1 rep por serie | **Al completar** el total de reps de la última vez. | **Si haces menos** 2 sesiones seguidas, se recomendará partir de lo que hiciste. |
| Tiempo | **Se recomendará subir** +10 s por serie | **Al completar** el total de segundos de la última vez. | **Si haces menos** 2 sesiones seguidas, se recomendará partir de lo que hiciste. |
| Esfuerzo | **Se recomendará** el peso con el que tus 8 reps cuesten RPE 8 (cifra en lima) | Se calcula con la media de tus tres últimas sesiones. | — |
| Nada | No se recomendará ningún cambio: verás lo que hiciste la última vez y tú decides. | — | — |

Se van «Si no llegas, se recomendará mantener…» y «Si usas menos peso del
recomendado, vuelve a contar» (decisión del usuario: no explicarlo todo).
Claves nuevas bajo `exerciseEditor.sheet.next`, en es y en, línea a línea; las
que dejen de usarse se borran.

**Probar P22-03**

- [ ] Press 4×8-12, +2.5 kg, Todas: tres líneas con raya fina entre ellas: «**Se recomendará subir** +2.5 kg», «**Al completar** 12 reps en las 4 series.» y «**Si fallas** por mucho (…) o 2 sesiones seguidas, se recomendará bajar el peso un 10 %.».
- [ ] La mayoría: «en 3 de 4 series, sin bajar de 8». Freno RPE 8: «, sin pasar de RPE 8». 2 sesiones seguidas: «, **2 sesiones seguidas**».
- [ ] Nunca baja: «**Si fallas**, se recomendará mantener el mismo peso.».
- [ ] Dominada asistida: «Se recomendará quitar 2.5 kg de ayuda» y «subir la ayuda un 10 %».
- [ ] Reps, Tiempo, Esfuerzo y Nada: sus líneas de la tabla.
- [ ] Un solo rótulo, el texto del mismo tamaño que antes; la cifra en lima.
- [ ] En inglés, todo traducido.

## 5. Fuera de esta spec

- Veces seguidas en Reps, Tiempo por total y Esfuerzo.
- Más de 3 veces (pediría leer más historial).
- Plantillas de progresión (P20).

## 6. Fases

| Fase | Qué | Toca | Coste |
|---|---|---|---|
| P22-01 | Motor y tests | `progression.js`, test nuevo, locales (chip) | 🟢 ✅ fdb136bb |
| P22-02 | Hoja y textos | `ProgressionSheet.jsx`, `progressionForm.js`, locales | 🟢 ✅ ceedf80a |
| P22-03 | Tarjeta por líneas | `ProgressionSheet.jsx`, locales | 🟢 ✅ b6218642 |

Van en orden: la 02 enseña lo que calcula la 01.
