# Guía docente general · Arquitectura Medallion

Material de uso del simulador «Arquitectura Medallion» de Data Visual Lab que **no está en el código**: modos de uso, candado de Evaluación, atajos, ruta de clase, errores frecuentes y solución de problemas.
Este documento **no se genera**: lo edita una persona. Para que no se desincronice, **no repite cifras del simulador** (conteos de registros, totales, número de preguntas, claves, términos o vistas): esas cifras salen del dominio y cambian con el escenario (véase [dominio.md](dominio.md)).

Lo que sí está en el código se genera con `UPDATE_MED_DOCS=1 npx vitest run medallion-docs` y no debe editarse a mano:

- [guia-docente.md](guia-docente.md): guía por capítulo (objetivo, pregunta guía, vistas, variantes, guion, conclusión, limitaciones y preguntas).
- [capitulos.md](capitulos.md): capítulos con prerrequisito, variantes y escenarios por id, conclusión y limitaciones.
- [preguntas.md](preguntas.md): banco de preguntas con su política de evidencia y revelación.
- [escenarios.md](escenarios.md): inventario de escenarios registrados, obtenido ejecutando el motor.

Las guías de los demás simuladores están enlazadas desde la [guía general](../guia-docente.md). Fuente de verdad: el código y las pruebas (ver [pruebas.md](pruebas.md)); la especificación original está en [especificacion.md](especificacion.md).

## Antes de la clase

1. `npm run dev` y abrir http://localhost:5173 (o servir `dist/` tras `npm run build`). En la biblioteca, abra «Arquitectura Medallion».
2. Pantalla completa con `F`. Por debajo de 1900×1000 la maquetación es compacta: el diagrama ocupa el escenario y el código, las métricas y el panel del docente se abren de uno en uno, bajo demanda, como superposiciones (se cierran con `Esc`);
   a partir de 1920×1080 se muestran acoplados. El objetivo del capítulo ocupa como máximo dos líneas en la cabecera (el texto completo está en su atributo `title`) y se oculta en la maquetación compacta.
3. Elija el modo de uso (abajo). El botón **Glosario** de la cabecera explica cada término en español con su nombre técnico en inglés.
4. Prepare el caso: ocho ventas ficticias; qué registros se rechazan, cuál es duplicado y cuánto publica Gold lo fijan el dominio y la conclusión del capítulo 1 (ver [dominio.md](dominio.md) y [guia-docente.md](guia-docente.md)). El total de Gold es un resumen derivado de las ciudades, no una ciudad más.

## Modos de uso

El modo se elige en la barra inferior. Cambiar de modo **conserva** el capítulo, la posición y los resultados.

| Modo | Para qué | Qué permite | Qué oculta o bloquea |
|---|---|---|---|
| **Presentación** | Proyectar | Reproducción, pasos, variantes; métricas esenciales | Panel lateral cerrado por defecto (`P`); sin panel del docente |
| **Exploración** (por defecto) | Explicar y preguntar | Todo lo anterior y el panel del docente (`D`) con Preguntas, Notas y Laboratorio | Edición de la política de la variante |
| **Laboratorio** | Experimentar | Cambiar la variante de política en la pestaña Laboratorio del panel del docente | — |
| **Evaluación** | Evaluación formativa | Reproducción, diagrama, código opcional, métricas y preguntas sin respuesta | Respuestas y explicaciones, pestaña Explicación, objetivo, guía, cierre del capítulo, motivos de las métricas (enmascarados) y nombres de variante (neutros) |

Notas: el **capítulo 16** (Laboratorio experimental) tiene su propio formulario de experimento, que **no depende del modo**; el formulario se congela al registrar la hipótesis. Sus resultados son visibles aunque la evaluación esté bloqueada: las predicciones no se evalúan con el candado (decisión R4-12).
Las instrucciones «cambie… la política» de las notas requieren el modo Laboratorio.

## El candado de Evaluación

En Evaluación, cada pregunta (`QuestionContent`) declara dos listas de claves de elementos de la interfaz: `evidence` (lo que el estudiante necesita ver para responder) y `reveals` (lo que contiene la respuesta y se oculta mientras no se autoricen las respuestas).
El constructor `q()` añade siempre `chapter:conclusion` y `chapter:limitations` a `reveals`; si una clave es evidencia de otra pregunta del mismo capítulo, la evidencia gana. Las claves de elemento están en `ELEMENT_KEYS` y la lista de cada pregunta está en el [banco de preguntas](preguntas.md).
Bajo el candado además: se quita la pestaña Explicación, se enmascaran los motivos de las métricas, las variantes se muestran con rótulos neutros (no distinguen aprobado de bloqueado o fallido) y la vista `inc-flow` no adelanta el resultado.

- **Código del docente (opcional)**: al activar la evaluación se puede fijar un código que se pide para desbloquear las respuestas.
- La marca vive en `sessionStorage` con la clave `dvl:medallion:eval`: recargar la página dentro de la misma pestaña conserva el candado; otra pestaña no.
- **Es un control pedagógico, no de seguridad**: no impide que alguien con conocimientos de navegador lo salte. No lo use para exámenes con consecuencias sin supervisión.
- Cómo recuperar las respuestas: al salir de Evaluación (o al desbloquear) el diálogo pide el código del docente si se fijó uno, o una confirmación si no; al salir vuelven a estar disponibles las respuestas, las explicaciones y la lectura del resultado.

## Durante la clase

Atajos: `Espacio` reproduce o pausa; `←` y `→` avanzan operación por operación (cada paso resalta la línea de código y actualiza la explicación); `R` reinicia el capítulo; `F` pantalla completa;
`C` oculta o muestra el código; `M` muestra o recoge las métricas; `D` abre el panel del docente; `P` alterna Presentación y Exploración; `Esc` cierra una superposición.
Un clic sobre un registro abre su **inspector**; con teclado, `Tab` hasta una ficha del diagrama, flechas para recorrerlas e `Intro` para abrirla.

Las vistas por capítulo (diagrama, esquema, linaje, gobernanza, observabilidad, contrato, gate, cuarentena, comparador de versiones, Backfill, explorador de producto y laboratorio, entre otras) se
asignan por capítulo: cada capítulo declara cuál abre primero (`stage`) y cuáles ofrece (`stages`).

## Cómo usar las preguntas

1. Pida una **predicción** antes de reproducir («¿cuántos registros llegarán a Gold?»).
2. Reproduzca y detenga en el primer registro retenido: ¿en qué capa y por qué regla?
3. Compare con la **variante** (política estricta, reproceso, retención) y pida qué cambió y por qué.
4. Cierre con la conclusión del capítulo y su limitación, que es parte de la lección: el simulador declara lo que no modela.

En Evaluación, deje las respuestas ocultas hasta que el grupo haya respondido; después salga del modo y discuta con la explicación de cada pregunta.

## Ruta de dos horas

Para una sola sesión (ver la secuencia completa de cinco sesiones en [cobertura-academica.md](cobertura-academica.md)):

| Minutos | Capítulos | Modo | Objetivo |
|---|---|---|---|
| 0–10 | 1 | Presentación | Predecir cuántos de los ocho registros llegan a Gold |
| 10–30 | 4, 6 | Exploración | Qué decide Silver y qué promete cada contrato |
| 30–55 | 7, 8 | Exploración | Por qué R05, R06 y R07 no pasan; remediar con corrección y catálogo |
| 55–80 | 11, 12 | Exploración y Laboratorio | Time Travel sobre las versiones publicadas; restauración frente a rollback; reproceso |
| 80–95 | 13, 14 | Exploración | Rastrear el total de una ciudad hasta los registros que lo componen; roles y atributos restringidos |
| 95–115 | Preguntas de 7, 8, 11 y 14 | Evaluación | Respuesta individual sin respuestas visibles |
| 115–120 | 16 | Exploración | Dejar una hipótesis para el laboratorio como tarea |

## Errores frecuentes de los estudiantes

- Creer que **Bronze se corrige** al remediar: Bronze es append-only; la remediación agrega evidencia (corrección, catálogo, concesión) y reprocesa. La fila original no cambia.
- Confundir **consulta histórica, restauración, rollback y reproceso** (capítulo 11): la consulta no cambia nada, la restauración crea una versión, el rollback mueve el puntero y el reproceso recalcula con evidencia nueva.
- Pensar que el **total de Gold es una ciudad más**: es un resumen derivado de las tres.
- Creer que una **métrica en «no disponible» vale cero**: significa que no hay resultado; un 0 sería «no hubo ventas».
- Creer que la **idempotencia es una sola protección**: la ingestión por `eventId`, la deduplicación de negocio y el contenido idéntico protegen en capas; quitar solo una no basta para duplicar (capítulo 9).
- Creer que **APPEND es siempre igual a recalcular**: es equivalente salvo el duplicado de negocio entre lotes, que el motor advierte.
- Creer que la **seudonimización es anonimización**: el token se puede reidentificar; Silver conserva `customerId`.
- Creer que una **excepción autorizada borra el fallo**: el registro avanza rotulado como excepción y el `fail` original se conserva.
- Creer que una **publicación incompleta se oculta**: se rotula, no se oculta.
- Creer que el **candado de Evaluación es seguro**: es pedagógico.

## Solución de problemas

- **No veo el panel del docente**: está en Exploración o Laboratorio (`D`); en Presentación y Evaluación no existe.
- **No puedo cambiar la política**: requiere el modo Laboratorio (excepto el capítulo 16, que tiene su formulario propio).
- **Quedó una evaluación bloqueada**: cierre la pestaña o borre la clave `dvl:medallion:eval` de `sessionStorage`.
- **El laboratorio tarda con muchos registros**: el motor y el oráculo recalculan todo en el navegador; vea [benchmarks.md](benchmarks.md).

