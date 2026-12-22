# Editor de ejercicio: capacidades (estado a 21-dic-2026)

Documento para dárselo a otro modelo. Describe **qué se puede configurar** en el
editor de un ejercicio dentro de una sesión de un programa, y **qué hace la app**
con esa configuración. No describe la interfaz (pantallas, botones, orden visual).

## 1. Qué es y para qué sirve

La app es un cuaderno de entrenamiento de fuerza para atletas y entrenadores. Un
**programa** tiene **sesiones** y cada sesión tiene **ejercicios**. El editor de
ejercicio define la **prescripción** de un ejercicio en una sesión concreta:

- cuántas series y repeticiones (o segundos) se piden;
- **de qué depende el peso** de cada serie;
- **cómo progresa** de una sesión a la siguiente;
- opciones de ejecución (RPE, tempo, calentamiento, notas, superserie…).

El objetivo es que, cuando el atleta abre la sesión para entrenar, la app le diga
qué peso y qué reps tocan hoy en cada serie, y por qué. Después de entrenar, el
motor de progresión mira lo apuntado y decide la recomendación de la próxima vez.

Lo usan dos perfiles:
- **Atleta**: edita sus propios programas.
- **Entrenador**: edita los programas de sus clientes. En ese caso el editor
  también enseña una vista previa de la próxima sesión del cliente (§10).

Los cambios se guardan solos, sin botón de guardar. Se deja una copia de cómo estaba
el ejercicio al entrar, para poder deshacer o comparar. Lo cambiado frente a esa
copia se señala como «cambiado».

## 2. Conceptos base

- **Fila**: un grupo de series iguales. Ejemplo: «3 × 8 a 75 %». Un ejercicio tiene
  una o varias filas: «1 × 5 a 85 % + 3 × 8 a 70 %». Cada fila tiene su número de
  series, su objetivo de reps o segundos y, según el modo, su % del 1RM y su RPE.
- **Medida**: el ejercicio se mide en **repeticiones** o en **tiempo** (segundos).
- **1RM**: el peso máximo para una repetición. Puede ser **estimado** por la app a
  partir de lo apuntado, o **fijo**, puesto por el entrenador.
- **RPE**: esfuerzo percibido de 6 a 10. Su equivalencia: 10 − RPE = reps que
  quedaban en recámara.
- **Escalón de peso**: el salto más pequeño que permite el material. Todo peso
  calculado se redondea a él.
- **Asistidos**: ejercicios donde el número es la **ayuda** (por ejemplo, dominadas
  con máquina). En ellos «progresar» significa quitar ayuda, y todo se invierte.

## 3. Volumen: series, reps y tiempo

Cada ejercicio elige una de estas formas para sus filas:

- **Rango de reps**: mínimo y máximo, por ejemplo 8–12.
- **Reps fijas**: por ejemplo 5.
- **Tiempo**: segundos fijos o un rango, por ejemplo 30–45 s.

Límites:

| Campo | Valores |
| --- | --- |
| Series por fila | 1–10 |
| Reps | 1–50 |
| Tiempo | 5–300 s |

Otras reglas:
- Al pasar de reps a tiempo y volver, se recuperan las filas que había en cada medida.
- El **descanso** entre series es uno para todo el ejercicio: 30–300 s.

### 3.1 Varias filas y tipos de fila

Se pueden añadir y quitar filas. Si el ejercicio se mide en reps y lleva peso, cada
fila tiene un **tipo**:

| Tipo | Qué es | Campos propios |
| --- | --- | --- |
| **Normal** | Su propio peso y sus reps. | — |
| **Sobre la fila anterior** | El peso sale del que se **levantó** en la fila anterior, ± un %. Si la anterior aún no se ha hecho, sale de lo previsto para ella. | % sobre la anterior (−50…+50, de 5 en 5) |
| **Las que salgan** (AMRAP) | Hasta el fallo, con un mínimo de reps (se escribe «8+»). Sirve para estimar el 1RM: cuenta como serie a RPE 10 si no se apunta RPE. Con el 1RM fijo no lo cambia. | Reps mínimas |
| **Drop set** | Menos peso, sin descanso, las que salgan. | % de bajada (−5…−50) |
| **Descanso-pausa** | El mismo peso tras un descanso corto, las que salgan. | Descanso antes (5–60 s) |

Restricciones:
- La **primera** fila solo puede ser Normal o Las que salgan. Si al borrar queda
  primera una fila derivada, pasa a Normal.
- En modo % 1RM no existe «Sobre la fila anterior»: se convierte en una fila normal
  con el % equivalente.
- Las filas derivadas (sobre la anterior, drop) y el descanso-pausa no llevan RPE.
- El descanso-pausa no lleva % porque usa el peso de la fila anterior.
- Si la medida es tiempo, o el ejercicio no lleva peso, todas las filas son Normal.

## 4. «Programar por»: de qué depende el peso

Es la decisión central del ejercicio. Hay tres modos. Con medida tiempo solo vale
**Progresión**.

### 4.1 Progresión (por defecto)

El peso lo decide una **regla de progresión** a partir de lo que se hizo las últimas
veces (§5). Es la clásica doble progresión y sus variantes.

### 4.2 % 1RM

Cada fila lleva un **% del 1RM** (30–100 %, de 2,5 en 2,5). El peso de cada fila es
ese % del 1RM de referencia, redondeado al escalón.

- Al cambiar a este modo, las reps pasan a **fijas**: un rango se queda en su
  mínimo. Después se puede volver a poner rango.
- Si el ejercicio ya tiene peso y 1RM, el % inicial de cada fila se calcula para
  que el peso no cambie. Si no, se pone 75 %.
- En % el **RPE siempre se apunta**, porque mueve el 1RM estimado.
- **Aviso de reps imposibles**: con la fórmula de Epley, la app sabe cuántas reps
  caben hasta el fallo a cada % del 1RM. Por ejemplo, a 85 % unas 5 y a 90 % unas
  3. Si una fila pide más reps de las que caben, el editor lo avisa. No hace falta
  historial ni 1RM, así que vale también para plantillas.

**1RM de referencia** (configurable):
- **Estimado**: lo calcula la app con las series de las últimas 4 semanas,
  tomando el mejor Epley con el RPE apuntado. Si en esas 4 semanas no hay nada,
  usa las 4 semanas que acaban en su último entreno.
  - Sin RPE apuntado, el 1RM es «como mínimo».
  - En % solo baja si el último entreno en % falló, no por antigüedad.
- **Fijo**: lo pone el entrenador (un test o un *training max*). Opcionalmente:
  - **Subida al cumplir**: +X kg cuando cumple todas las series, como mucho una
    vez cada N semanas (1, 2, 3…).
  - **Si no cumple dos veces seguidas**: nada, deshacer la última subida o bajar
    un 10 %.
  - Con el 1RM fijo, las series «Las que salgan» no lo cambian.
- El 1RM fijo se copia a las demás sesiones del programa que tengan ese ejercicio.

### 4.3 RPE

Cada fila lleva un **RPE objetivo** (entero, 6–10). Las reps tienen que ser fijas.

- El peso de cada fila es el que, según el 1RM estimado, da ese RPE con esas reps.
  Se redondea siempre hacia abajo al escalón.
- Sin RPE apuntado en la última sesión no hay cálculo: se mantiene el peso y se
  pide apuntar el RPE.
- Con muchas reps (más de 12 contando las de recámara) el cálculo deja de ser
  fiable y se avisa.

### 4.4 Ajustar entre series (con RPE objetivo)

Si hay RPE objetivo (en el modo RPE, o en otro modo con «RPE: Objetivo»), se puede
activar **ajustar entre series**. Durante el entreno, si una serie sale por encima
o por debajo del RPE pedido, la app propone cambiar el peso de las siguientes
series de esa fila. El atleta puede aceptarlo o deshacerlo.

## 5. Reglas de progresión (modo «Progresión»)

Primero se elige **qué sube**:
- Con reps: **Peso** (o **Ayuda** en asistidos), **Reps** o **Nada**.
- Con tiempo: **Tiempo**, **Peso** o **Nada**.

### 5.1 Peso (doble progresión)

La meta es llegar al **máximo del rango** (o a las reps fijas, o al tiempo máximo).
Mientras no se llega, se mantiene el peso. Al llegar, se recomienda subir.

| Opción | Valores |
| --- | --- |
| **Cuánto sube** | Kilos fijos (desde el escalón hasta 20) o un % del peso (1–50 %, redondeado al escalón). |
| **Cuándo sube** | Todas las series llegan arriba, o la mayoría (con rango, las demás tienen que llegar al mínimo). |
| **Sesiones seguidas** | 1, 2 o 3 sesiones cumpliendo seguidas antes de subir. Usar menos peso del recomendado pone la cuenta a cero. |
| **Freno por esfuerzo** | Opcional, con RPE máximo. Aunque se cumplan las reps, no sube si alguna serie pasa de ese RPE. Nunca baja por superarlo. Activarlo obliga a apuntar el RPE. |
| **Si fallas** | **Baja un 10 %** o **nunca baja**. Fallar es que alguna serie no llegue al mínimo. |

Con «Baja un 10 %»:
- Un fallo normal mantiene el peso.
- Baja un 10 % (redondeado al escalón) si faltan más del 15 % de las reps del
  mínimo, o si no se llega al mínimo dos sesiones seguidas.
- Nunca baja por debajo de lo último completado.
- En asistidos, en vez de bajar, sube la ayuda un 10 %.

Una serie saltada no cuenta como fallo.

### 5.2 Reps (o Tiempo como progresión)

Se programa con un **valor de inicio** en vez de un rango. La meta es el **total**
de reps (o segundos) de la última sesión más N por serie, y se mantiene hasta que
se consigue. Si dos sesiones seguidas se hace menos que en la anterior, la meta
pasa a ser el total de la última más N.

### 5.3 Nada

No se sugiere ningún cambio. El atleta ve lo que hizo la última vez y decide.

### 5.4 Escalón de peso

Por defecto viene de la librería de ejercicios. Se puede cambiar por ejercicio:
0,5 · 1 · 1,25 · 2 · 2,5 · 5. Afecta a todos los redondeos: subidas en %, bajada
del 10 %, pesos en % 1RM y RPE.

### 5.5 Qué se le dice al atleta

En el entreno, cada fila explica en una línea el motivo del peso. Por ejemplo,
«Estás dentro del rango de repeticiones», o «Te faltaron 2 reps para el mínimo».
Debajo pone el objetivo para subir, por ejemplo «Sube cuando todas las series
lleguen a 15 reps». También dice si el peso sube, baja o se mantiene respecto a
la última vez.

## 6. RPE como opción

Fuera del modo RPE, el registro de RPE tiene tres niveles:
- **No**: no se pide.
- **Apunta**: permite registrar el RPE. Ayuda a calcular el 1RM.
- **Objetivo**: asigna un RPE objetivo a cada serie. Habilita ajustar entre series.

En % 1RM el mínimo es «Apunta». Si la regla de progresión lo necesita (por
ejemplo, el freno por esfuerzo), se activa solo.

## 7. Calentamiento

El calentamiento se elige por ejercicio:
- **Ninguno**.
- **Auto**: rampa de 1 a 4 series en % del peso de trabajo. Por ejemplo, con 3
  series: 40 % × 10, 60 % × 6, 80 % × 3.
- **Personalizado**: hasta 6 pasos, cada uno con % del peso y reps.

En los dos casos se elige el descanso entre las series de calentamiento, o «sin
temporizador». Los pesos se calculan con el peso de trabajo de ese día y se
redondean a 2,5 kg (5 lb). En asistidos la rampa va de más ayuda a la de trabajo.

## 8. Identidad del ejercicio

- **Variante** (solo informa, no cambia el historial): agarre (prono, supino,
  neutro) y anchura (ancho, medio, estrecho), según el ejercicio.
- **Unilateral**: lo convierte en **otro ejercicio**, con su propio historial y
  progresión. La anchura no aplica.
- **Ejercicio único**: separa la variante elegida como ejercicio propio, con su
  propia progresión. Así se puede tener, por ejemplo, un press banca normal y otro
  con agarre estrecho en la misma sesión.
- Estos cambios se bloquean si chocan con un ejercicio igual que ya está en la
  sesión o en una sesión vinculada.
- **Sustituir**: cambia el ejercicio por otro de la librería.
- **Eliminar**: quita el ejercicio de la sesión, con opción de deshacer.

## 9. Otras opciones

- **Ejercicio principal**: lo marca como el básico del día. Las reglas de etapa
  del programa pueden tratarlo distinto de los accesorios.
- **Superserie con el siguiente**: se alterna con el siguiente ejercicio sin
  descanso entre ambos, y no se usa el descanso de este.
- **Tempo**: cuatro cifras, excéntrica · pausa · concéntrica · pausa, por ejemplo
  3010 (X = explosivo). Se muestra en el entreno.
- **Nota para el cliente**: hasta 280 caracteres. Se ve en el ejercicio durante la
  sesión.
- **Vinculación entre sesiones**: si el mismo ejercicio está en varias sesiones del
  programa, se pueden agrupar. Las del grupo comparten configuración e historial,
  así que editar una edita todas. Hay tres opciones: ninguna, un grupo existente o
  un grupo nuevo. Al unirse a un grupo se adopta su configuración.

## 10. Vista previa de la próxima sesión (solo programas de cliente)

Cuando el entrenador edita el programa de un cliente, el editor enseña qué le
pedirá la próxima sesión con la configuración que se está editando. No se edita
ahí:

- **La última vez**: cuándo fue, lo que hizo y, si viene de otra sesión, cuál.
- **Próximo peso y reps de cada fila**, con su origen: la progresión, «X % de su
  1RM» o «para RPE X».
- **El 1RM** usado: exacto si es fijo, «≈» si es estimado y «≥» si es una cota
  baja porque no apuntó RPE.
- **Comprobación de esfuerzo de cada fila**: RPE estimado y reps en recámara.
  - Si no salen las reps, propone bajar el peso o el %.
  - Si hay RPE objetivo y no cuadra, propone el peso para ese RPE.
- Lo **preparado** para la próxima sesión, si lo hay, y acceso a **Preparar**.
  Preparar ajusta solo la próxima sesión del cliente sin tocar el programa:
  series, reps, peso, RPE o sustituir el ejercicio. Si después cambia el programa,
  lo preparado se descarta.
- Si el cliente nunca ha hecho el ejercicio, se dice que el primer día apunta el
  peso él. La excepción es el % con 1RM fijo, donde el peso ya se puede calcular.

## 11. Cómo se combinan (resumen de reglas cruzadas)

- Medida tiempo → solo modo Progresión. Qué sube: Tiempo, Peso o Nada.
- Modo RPE → reps fijas, RPE en las filas y sin selector de RPE aparte.
- Modo % 1RM → reps fijas por defecto, RPE al menos «Apunta», % por fila y 1RM de
  referencia estimado o fijo. No hay filas «sobre la anterior».
- Progresión Reps o Tiempo → un solo valor de inicio, sin rango.
- Freno por esfuerzo → el RPE se apunta obligatoriamente.
- Ajustar entre series → solo con RPE objetivo.
- Asistidos → «quitar ayuda» en lugar de «subir peso», y las bajadas se invierten.
- Todo peso calculado se redondea al escalón del ejercicio. En RPE, siempre hacia
  abajo.
- El motor juzga cada sesión pasada contra lo que **esa** sesión pedía. Si el
  entrenador cambia el objetivo, se repite el peso y la progresión cuenta desde ahí.
