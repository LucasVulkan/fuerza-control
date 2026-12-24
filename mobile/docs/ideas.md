# Ideas

Lo escribes tú; Claude lo lee y no lo toca salvo para quitar lo que ya es spec.
Sale en `estado.html` (bloque «Ideas») al hacer `npm run estado`.

Cada `## ` es una idea. El código es opcional y va delante, separado por `·`:

- `## P17 · Título` → reserva la spec P17 (la letra es el tema: E M O P T C U A I).
- `## P16-06 · Título` → una tarea nueva de una spec que ya existe.
- `## Título` → sin código todavía.

Debajo, texto libre: notas, listas, dudas, enlaces. Cuando digas «vamos con P17»,
Claude la convierte en spec y la borra de aquí (si no, `npm run estado` avisa
de que el código está repetido).

Lo que va antes del primer `## ` (esto) no sale en la página.

## Ejemplo de idea sin código

Bórrala cuando apuntes la primera de verdad.

## U16 · Textos

Revisar todos los textos

## T10 · Copiar sesiones ya hechas como texto

En el historial de sesiones, poder copiar una sesión como texto, con el mismo formato que ya tenemos. Para poder pasarla por whatsapp o lo que sea.

## P17 · Etapas con objetivos de rendimiento

explorar si es posible que una etapa dure hasta que consigas X objetivos de rendimeinto. % de mejora, de reps, de un ejercicio o del global, volumen, carga determinada.

24-dic: también al permanecer en un rango de fatiga o de estancamiento. Siempre con un mínimo y un máximo de semanas. Es un sistema de reglas que **recomienda** pasar a la siguiente etapa. Tipos de regla ya anotados en P24 §14 (tiempo, adherencia, fuerza, rendimiento, esfuerzo, carga, estancamiento).

## Backup en la Landing

Hablar del backup con drive y del backup y sistema de archivos en la landing.

## P20 · Plantillas de progresión

Elegir una plantilla arriba de la hoja de Progresión y guardar la propia («Guardar como plantilla»). La plantilla incluye también **qué sube** (Peso, Reps…), no solo cuánto y cuándo: al elegirla cambian las tarjetas y los ajustes. Unas vienen con la app (Lineal, Hipertrofia, Peso corporal) y otras las guarda el usuario. Si lo que tienes no coincide con ninguna: «Personalizada». Está como idea en la maqueta `mockups/progresion-hoja-3.html` (versión 1) y sale de P19.

## P21 · Peso objetivo: hasta dónde llega

«Quiero llegar a 60 kg»: con la progresión elegida, cuántas subidas y cuántas semanas harían falta (un rango entre «si todo sale a la primera» y «con calma», 2-3 sesiones por subida), en una gráfica en escalones. Y poder guardarlo como objetivo. Avisar de que es el mejor caso: cuanto más pesado, más cuesta. Encaja con las marcas de la progresión por intención (meta visible con tendencia real, sin dictar el peso de cada sesión). Está en la maqueta `mockups/progresion-hoja-2.html` (versión 2, camino C).

## U18 · Bienvenida y novedades desde Supabase

Mensaje al abrir la app por primera vez o después de una actualización: bienvenida, novedades, etc. El texto vive en Supabase; la app lo busca al arrancar.

- Si ya lo ha enseñado, no lo vuelve a enseñar.
- Si ya lo enseñó pero el texto ha cambiado y es de una actualización que coincide con la versión de la app, lo enseña otra vez.

## P27 · Etapas relativas y congeladas

Una etapa relativa sigue a la etapa de la que parte: si cambias la base, cambia ella (con su regla y tus retoques encima). Congelada = como hoy, valores fijos. Los pesos se adaptan: si al pasar de etapa cambian las repeticiones, cambia el peso que toca. Maqueta `mockups/etapas-vivas-1.html` (19-dic). Va con P15 (cómo se crean las etapas) y P17 (cuándo se pasa).

## C15 · Hoy: los entrenos de tus clientes

La ventana donde el entrenador ve los entrenos que han hecho sus clientes y actúa sobre ellos (Responder, Ajustar, Visto), con «Te espera» debajo. Maqueta `mockups/entrenador-hoy-3.html`. Va después de U19.

## U19 · Barra del entrenador y ficha en pantalla propia

Barra del entrenador (Mi entreno · Plantillas · Hoy · Clientes · Agenda), barra del atleta sin Clientes, y la ficha del cliente fuera de `ClientsScreen`, en su propia pantalla. Es la base de Hoy (C15), la agenda (C12) y la ficha (C14). Maqueta `mockups/estructura-app-2.html`.

## T14 · Progreso: que se entienda y sirva para decidir

Revisar cómo se muestra el progreso de los ejercicios, las sesiones hechas, las gráficas y sobre todo Carga. Más visual, que se entienda y que al entrenador le sirva para tomar decisiones. Puede que no haya que cambiar tanto: primero revisar.
