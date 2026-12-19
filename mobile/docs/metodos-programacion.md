# Métodos clásicos de programación frente a lo que ofrece la app

19-dic-2026. Revisión hecha de memoria sobre los métodos, y contra el código
solo en lo que se cita (modos, filas, etapas, 1RM). Sirve para dos cosas: ver
qué falta y decidir qué «presets» tendría sentido ofrecer. No es una spec.

Lo que hay hoy para programar un ejercicio (P24):

- **Filas**: `series × objetivo` (reps fijas, rango o tiempo), cada una con su
  % o su RPE.
- **Progresión**: sube peso, reps o tiempo; «Todas» o «La mayoría»; 1–3
  sesiones seguidas; si falla −10 % o no baja; freno por RPE.
- **% 1RM**: estimado (compartido por todas las sesiones del ejercicio) o fijo
  (con P24-16: sube +X cada N semanas, y qué pasa tras dos fallos).
- **RPE**: el peso sale del 1RM estimado y del RPE de cada fila.
- **Etapas**: cada etapa cambia series, reps, descanso o es descarga, y se
  edita a mano; dentro de una etapa todas las semanas son iguales.
- **Mismo ejercicio en dos sesiones**: en % y RPE comparten 1RM; en Progresión
  cada sesión lleva su peso salvo que se vinculen.

## Fuerza

| Método | Cómo es | ¿Sale hoy? | Qué falta |
|---|---|---|---|
| Progresión lineal (Starting Strength, StrongLifts 5×5) | 3×5 o 5×5, +2,5 kg cada sesión; al fallar varias veces, −10 % | Sí: Progresión · Peso · reps fijas · Todas · si falla −10 % | Nada. El «fallar 3 veces» de StrongLifts aquí son 2 |
| Día pesado / ligero (Texas, ondulante diaria) | El mismo ejercicio varios días con distinta carga: 5×5 al 80 %, 2×5 al 70 %, 1×5 al 90 % | Sí: el ejercicio en cada sesión con su %; comparten 1RM | Nada |
| Bloque por % (lineal clásico, Sheiko) | 1RM fijo para el bloque; el % sube y las reps bajan semana a semana; se vuelve a medir al final | A medias: % por fila y 1RM fijo sí; el cambio semanal exige una etapa por semana | **Semanas distintas dentro de una etapa** |
| 5/3/1 | 1RM de entrenamiento = 90 % del real. Semanas 65/75/85 ×5, 70/80/90 ×3, 75/85/95 ×5/3/1+; la última serie es «las que salgan»; cada ciclo +2,5 / +5 kg | A medias: las filas con % y la subida por ciclo (P24-16, cada 4 semanas) sí | **Semanas distintas** y **serie «las que salgan»** |
| Serie top + series de bajada | Una serie pesada (p. ej. 1×5 a RPE 8) y luego 3×5 con un 10 % menos | A medias: dos filas, la segunda con un RPE o un % más bajo | **Bajada como % de la serie top** (hoy se aproxima) |
| Autorregulado por RPE (RTS) | Reps y RPE objetivo; el peso lo decide el día | Sí: modo RPE | «Ajustar entre series» no tiene pantalla todavía |
| Cambio de esquema al fallar (GZCL) | 5×3; al fallar pasa a 6×2, luego a 10×1, y reinicia más pesado | No | **Regla «al fallar, cambia las series y reps»**. Poco frecuente fuera de ese método |

## Hipertrofia

| Método | Cómo es | ¿Sale hoy? | Qué falta |
|---|---|---|---|
| Doble progresión | 3×8–12; cuando todas llegan a 12, sube el peso | Sí: es el modo por defecto | Nada |
| Doble progresión por serie | Cada serie sube cuando ella llega arriba | No: la regla mira todas las series (o la mayoría) | Menor; «La mayoría» lo cubre casi siempre |
| Serie top + volumen | 1×6–8 pesada y 2×10–12 más ligeras | Sí: dos filas, cada una con su peso | Nada |
| Pirámide / series en ola | 12 / 10 / 8 subiendo el peso | Sí: tres filas | Nada |
| Mesociclo por recámara (RP) | 4–6 semanas: empieza a 3 en recámara y acaba a 0, sumando una serie por semana; luego descarga | A medias: RPE objetivo por fila y descarga sí; el cambio semanal exige una etapa por semana | **Semanas distintas dentro de una etapa** |
| Periodización de reps por bloques | 4 semanas a 12–15, 4 a 8–12, 4 a 5–8 | Sí: una etapa por bloque | Nada |
| Volumen alemán (10×10) | 10×10 con el 60 %, descanso corto | Sí: una fila; en % o en Progresión | Nada |
| Superseries | Dos ejercicios seguidos | Sí: bloque de superserie | Nada |
| Técnicas de intensidad (series descendentes, descanso-pausa, myo-reps) | Alargar una serie más allá del fallo | No como estructura; hoy van en la nota | Baja prioridad: se apuntan mal en cualquier app |

## Lo que falta, por orden de valor

1. **Semanas distintas dentro de una etapa.** Es lo único que bloquea tres
   métodos muy usados (bloque por %, 5/3/1, mesociclo por recámara). Hoy se
   resuelve con una etapa por semana, que funciona pero es incómodo.
2. **Serie «las que salgan» (5+).** Necesaria para 5/3/1 y para recalcular el
   1RM con una serie de prueba. Ya está apuntada sin fase (P24 §17.6).
3. **Series de bajada como % de la serie top.** También apuntada.
4. Cambio de esquema al fallar y técnicas de intensidad: no los haría ahora.

## Presets

Dos niveles, porque los métodos son de dos tipos.

**De ejercicio** (colocan filas, modo y regla; después se edita todo como
siempre). Entrarían en el editor del ejercicio, como una fila «Empezar desde
un método». Todos salen con lo que ya hay:

- Lineal 5×5 · Doble progresión 3×8–12 · Serie top + volumen · Pirámide
  12/10/8 · Por RPE (3×5 a RPE 8) · Serie top + bajada · Volumen alemán.

**De bloque** (colocan varias semanas o etapas). Entrarían en el planificador
de etapas, que ya tiene «escaleras» (lineal, intensificación, volumen):

- Bloque por % · 5/3/1 · Mesociclo por recámara. Dependen del punto 1 (y
  5/3/1, además, del 2).

Relacionado: la idea P20 (plantillas de progresión) de `docs/ideas.md`.
