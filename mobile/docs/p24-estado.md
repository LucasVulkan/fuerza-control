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
- **Tests**: `npx vitest run` desde la raíz: 2791 en verde y 1 «error» suelto de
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
| P24-14 | El motor decide con `mode` y `up`; `resolveRx` sin agregados; Programa, editor de sesión y cabecera del Workout enseñan todas las filas | hecho, por probar |

## 3. Decidido y sin pasar a ninguna fase

- **1RM fijo, cada cuánto sube** (hoy una vez cada 7 días; el usuario quiere
  elegirlo, spec §17.6).
- La frase del motor en la vista previa está en segunda persona (es la del
  Workout). Si molesta, versión en tercera persona.

## 4. Fallos conocidos sin arreglar

De `revision-p24-fable.md` §1 (el número es el de allí):

- **1.10** menores: RPE sin RPE en la última sesión no calcula; el gris del
  Workout va por posición y no por fila (P24-09); el 1RM de los pesos mezcla
  variantes.

De la simulación (`p24-simulacion.md`, test `store/p24Simulation.test.js`): los
seis fallos A1–A6 están arreglados (8ce60886, 19-dic, por probar). Quedan dos
decisiones de producto, propuestas al usuario y sin decidir:

- **P2** % con 1RM estimado: cumpliendo a porcentajes normales la referencia no
  sube nunca (un RPE < 5 cuenta como 5). Propuesta: +1 escalón si cumple todo
  con RPE ≤ 7.
- **P1** 1RM fijo con «+X al cumplir»: sube y nunca baja. Propuesta: deshacer la
  última subida tras dos sesiones seguidas sin cumplir.
- Un `pctThreshold` guardado (formato viejo) sigue contándose con las series de
  hoy; lo preparado que llega a mitad de sesión no cambia las casillas.

## 5. Lo que sigue, en orden

1. **Probar en el móvil** las casillas de P24-01 a P24-15 y fusionar en
   `entrenador`.
2. **P24-09, el Workout por filas**: ninguna maqueta convence al usuario
   todavía (18-dic; `workout-filas-*`, `workout-apuntar-*`): otra ronda, completar §13 e implementar: gris
   por fila, RPE pedido por serie, peso por fila del motor, `formatDone` en
   todos los sitios.
3. Después, por valor: pesos de la nueva etapa, peso de partida en el
   programa, pedido frente a hecho, cada cuánto sube el 1RM fijo, serie AMRAP
   (spec §17.6 y revisión §3).

## 6. Cómo se trabaja

- Una fase cada vez cuando tocan los mismos archivos. Spec autocontenida →
  subagente (Sonnet; Opus para el motor) → revisar el diff → `npx vitest run`
  entero → commit con el código de la fase → marcar la fase en la spec y
  `npm run estado`.
- Reglas del proyecto: `mobile/AGENTS.md`. Textos en `es.json` y `en.json`,
  añadiendo líneas sin reformatear el JSON.
- Las maquetas se hacen sobre los componentes reales de la pantalla.
