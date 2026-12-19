# P24 «programar por filas» — estado y plan (18-dic-2026)

Punto de partida de la sesión única de P24. Reúne lo decidido y hecho en seis
sesiones. La spec manda: [`specs/P24-programar-por-filas.md`](specs/P24-programar-por-filas.md).
Este documento solo dice dónde está cada cosa y qué va después; cuando algo se
cierre, se apunta en la spec y se quita de aquí.

## 1. Dónde está todo

- **Rama**: `worktree-p24-revision-fable` = la rama de P24
  (`claude/p24-programar-por-filas-485590`, P24-01 a 08 + cambios del 18-dic)
  + la revisión (P24-10 a 12) + las maquetas del Workout. Base: `entrenador`
  (`69334034`). Nada fusionado en `entrenador` ni subido.
- **Documentos**:
  - `docs/programacion.md` — el análisis de partida (16-dic).
  - `docs/specs/P24-programar-por-filas.md` — la spec; §17 = correcciones del 18-dic.
  - `docs/revision-p24-fable.md` — la revisión crítica: fallos con archivo y
    línea, propuesta de formato, features y la decisión de «cambiar reps».
- **Maquetas** (`docs/mockups/`):
  - editor: `editor-ejercicio-cliente-5.html`; bloque Próxima sesión:
    `proxima-sesion-1..7.html` (**vale la v7**);
  - Preparar: `planificador-pesos-8.html`;
  - Workout por filas: `workout-filas-1..7.html` y `workout-apuntar-1..3.html`
    (**sin elegir**);
  - mapa de casos: `refactor-flujo-1.html`.
- **Tests**: `npx vitest run` desde la raíz: 2799 en verde y 1 «error» suelto de
  `builderProgram.test.js` que ya estaba.

## 2. Hecho

| Fase | Qué | Estado |
|---|---|---|
| P24-01 a 08 | Forma nueva (filas, modo, `resolveRx`), 1RM único, `rx` en el log, motor por filas / % / RPE, lo preparado como parche, editor y Preparar | hecho, **sin probar en el móvil** |
| 18-dic | Fila de cada serie al guardar (`rowOfSet`), `workingE1rm` tras un parón, log filtrado por ejercicio | hecho |
| P24-10 | El motor solo mira las sesiones con el objetivo de hoy; si no hay, mantiene el peso («Ha cambiado el objetivo»). Añadir o quitar una fila no cuenta | hecho, por probar |
| P24-11 | El log guarda el peso pedido de cada fila y el 1RM usado (`rx.ref`); píldoras del historial por fila | hecho, por probar |
| P24-12 | En % la referencia no decae; 1RM fijo: una subida cada 7 días; descarga en % | hecho, por probar |
| P24-13 | Lo preparado guarda filas enteras + `base`; se descarta con aviso si las filas del programa cambian | hecho, por probar |
| P24-15 | «Próxima sesión» del editor es una vista previa (maqueta v7); 1RM «como mínimo» sin RPE apuntado, también en Preparar; RPE objetivo en enteros | hecho, por probar |
| P24-16 | 1RM fijo: cuánto sube, cada cuántas semanas y qué pasa tras dos fallos; el fijo se copia entre sesiones; 1RM en la cabecera del editor | hecho, por probar |
| P24-14 | El motor decide con `mode` y `up`; `resolveRx` sin agregados; Programa, editor de sesión y cabecera del Workout enseñan todas las filas | hecho, por probar |

## 3. Decidido y sin pasar a ninguna fase

- **El 1RM del cliente en un solo sitio**: el número del 1RM fijo pasará a la
  ficha del cliente cuando haya pantalla para editarlo (spec §17.6).
- **Presets de método** y semanas distintas dentro de una etapa
  (`docs/metodos-programacion.md`). Necesitan diseño y maqueta. Idea para las
  semanas: un «ciclo» = etapas de una semana agrupadas y vistas como una tabla.
- **Tipos de fila al pulsar «+ fila»** (idea del usuario, 19-dic): normal,
  derivada de la fila anterior (serie de bajada) y «las que salgan». Propuesta:
  dos atributos de la fila (peso propio o % de la anterior; reps objetivo o las
  que salgan) más «sin descanso»; el drop set y el descanso-pausa salen de
  combinarlos. Sin spec; vale la maqueta `mockups/tipos-fila-3.html` (tipos
  cerrados, el tipo en una línea sobre la fila abierta, todas las filas se
  pueden cerrar, en % el tipo que no vale sale en gris con su porqué).
  Decidido por el usuario (19-dic): la fila derivada toma el peso **levantado**
  ese entreno en la fila anterior; una fila cuenta como cumplida si llega a las
  reps y, con RPE objetivo, el RPE apuntado no lo pasa. Al pasar el drop set a
  las filas se quita el interruptor «Dropset en la última serie» del editor
  (`exConfig.dropset`) y su «Añadir drop» del Workout, sin migrar: no hay
  usuarios reales.
- **Ciclos** (etapas de una semana unidas): aceptado como idea; va dentro del
  rediseño de etapas (cómo se crean, progresan y se cambia de una a otra con
  objetivos), que necesita diseño propio.
- La frase del motor en la vista previa está en segunda persona (es la del
  Workout). Si molesta, versión en tercera persona.

## 4. Fallos conocidos sin arreglar

De `revision-p24-fable.md` §1 (el número es el de allí):

- **1.10** menores: el gris del
  Workout va por posición y no por fila (P24-09); el 1RM de los pesos mezcla
  variantes.

De la simulación (`p24-simulacion.md`, test `store/p24Simulation.test.js`): los
seis fallos A1–A6 están arreglados (8ce60886, 19-dic, por probar). Las dos
decisiones de producto (P1 y P2) están decididas el 19-dic y escritas como
**P24-16** (spec §19, hecha el 19-dic, por probar): por defecto el 1RM no cambia; con 1RM fijo el
entrenador elige cuánto sube, cada cuántas semanas y qué pasa tras dos fallos;
el estimado no se toca. El número del 1RM pasará al cliente (spec §17.6).

- Un `pctThreshold` guardado (formato viejo) sigue contándose con las series de
  hoy.
- **No se hace** (decidido el 19-dic): lo preparado que llega con el entreno ya
  empezado no cambia las casillas; vale para la siguiente.
- Modo RPE sin RPE apuntado la última vez: mantiene el último peso de cada
  fila y lo dice. Es lo querido, no un fallo.

## 5. Lo que sigue, en orden

1. **Probar en el móvil** las casillas de P24-01 a P24-16 y fusionar en
   `entrenador`.
2. **P24-09, el Workout por filas**: ninguna maqueta convence al usuario
   todavía (18-dic; `workout-filas-*`, `workout-apuntar-*`): otra ronda, completar §13 e implementar: gris
   por fila, RPE pedido por serie, peso por fila del motor, `formatDone` en
   todos los sitios.
3. Después, por valor: pesos de la nueva etapa, peso de partida en el
   programa, pedido frente a hecho, serie AMRAP
   (spec §17.6 y revisión §3).

## 6. Cómo se trabaja

- Una fase cada vez cuando tocan los mismos archivos. Spec autocontenida →
  subagente (Sonnet; Opus para el motor) → revisar el diff → `npx vitest run`
  entero → commit con el código de la fase → marcar la fase en la spec y
  `npm run estado`.
- Reglas del proyecto: `mobile/AGENTS.md`. Textos en `es.json` y `en.json`,
  añadiendo líneas sin reformatear el JSON.
- Las maquetas se hacen sobre los componentes reales de la pantalla.
