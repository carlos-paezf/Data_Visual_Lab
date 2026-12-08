# Cobertura académica y secuencia de cinco sesiones · Arquitectura Medallion

## Aviso: los «cinco módulos de la cátedra» no constan en el repositorio

La documentación del repositorio solo nombra la asignatura (*Adquisición, Gestión y Gobernanza de Datos*, Especialización en Ciencia de Datos; ver el [README](../../README.md)) y pide que cada
simulador indique su relación con adquisición, gestión o gobernanza de datos. **No hay ninguna lista de cinco módulos**, ni en `docs/guia-docente.md` ni en los demás documentos, ni un programa de la asignatura.
Este documento **no inventa ese programa**. Lo que sí existe son **cinco simuladores** (Batch vs. Stream, ETL vs. ELT, Data Quality & Integrity, Integración vs. Federación y Medallion). La matriz y la secuencia de abajo
usan esos cinco como unidades de trabajo y su correspondencia con adquisición, gestión y gobernanza es una **inferencia a partir de los títulos de sus capítulos**, rotulada como tal. Si la cátedra tiene otros cinco módulos, basta
sustituir las filas de la matriz: los capítulos de Medallion de la segunda tabla no cambian.

## Los cinco simuladores y su énfasis (inferido)

| Simulador | Capítulos | Énfasis inferido de los títulos | Eje de la asignatura (inferido) |
|---|---|---|---|
| Batch vs. Stream Processing | 13 | Lotes frente a flujo, ventanas, latencia y rendimiento, tiempo del evento, tolerancia a fallos | Adquisición |
| ETL vs. ELT | 16 | Fuentes heterogéneas, extracción, staging, validación, limpieza, carga e idempotencia, linaje y cuarentena, seguridad | Adquisición y gestión |
| Data Quality & Integrity | 16 | Perfilado y dimensiones de calidad, motor de reglas, causa raíz, remediación, calidad para ML, gobernanza | Gestión y gobernanza |
| Integración vs. Federación | 16 | Integración materializada frente a virtualización, plan de ejecución, vigencia, seguridad, gobernanza y linaje | Gestión y gobernanza |
| Medallion | 16 | Capas Bronze/Silver/Gold, contratos, gates, cuarentena, versionado, reproceso, linaje, gobernanza, observabilidad | Gestión y gobernanza (con adquisición en Bronze) |

## Qué aporta Medallion y qué toma de los otros (prerrequisitos)

Medallion no vuelve a enseñar la limpieza (Data Quality) ni dónde se transforma (ETL vs. ELT): los usa como prerrequisitos (ver la [especificación](especificacion.md)). Supone conocidos: ETL/ELT y zona Raw,
reglas, cuarentena y deduplicación, y linaje y vigencia. Lo nuevo es el refinamiento progresivo por responsabilidades, los contratos entre capas, la promoción controlada, el versionado, el reprocesamiento desde Bronze, el linaje entre capas
y la publicación de productos de datos.

## Matriz de cobertura de Medallion por capítulo

Eje de la asignatura (inferido) y simulador previo donde el tema se trabaja antes (● principal en Medallion, ○ solo apoyo).

| Cap. | Título | Adquisición | Gestión | Gobernanza | Se apoya en |
|---|---|---|---|---|---|
| 1 | Fundamentos | ○ | ● | ○ | ETL vs. ELT (cap. 1, 4) |
| 2 | Fuentes e ingestión | ● | ○ | | ETL vs. ELT (cap. 2, 3); Batch vs. Stream (cap. 2–4) |
| 3 | Bronze | ● | ● | ○ | ETL vs. ELT (cap. 4, staging) |
| 4 | Silver | ○ | ● | ● | Data Quality (cap. 3–9); ETL vs. ELT (cap. 5–8) |
| 5 | Gold | | ● | ○ | ETL vs. ELT (cap. 9) |
| 6 | Contratos de datos | | ● | ● | Data Quality (cap. 10, motor de reglas) |
| 7 | Quality Gates | | ● | ● | Data Quality (cap. 10–11) |
| 8 | Cuarentena y remediación | | ● | ● | Data Quality (cap. 12–13); ETL vs. ELT (cap. 12) |
| 9 | Ingestión incremental e idempotencia | ● | ● | | ETL vs. ELT (cap. 3, 10); Batch vs. Stream |
| 10 | Evolución de esquemas | ● | ● | ○ | ETL vs. ELT (cap. 5) |
| 11 | Versionado y Time Travel | | ● | ● | Integración vs. Federación (cap. 9, vigencia) |
| 12 | Reprocesamiento y Backfill | ○ | ● | | ETL vs. ELT (cap. 15) |
| 13 | Linaje entre capas | | ● | ● | ETL vs. ELT (cap. 12); Integración vs. Federación (cap. 14) |
| 14 | Gobernanza y seguridad | | ○ | ● | ETL vs. ELT (cap. 14); Integración vs. Federación (cap. 13, 14); Data Quality (cap. 15) |
| 15 | Observabilidad y resiliencia | ○ | ● | ● | Batch vs. Stream (cap. 11); ETL vs. ELT (cap. 15) |
| 16 | Laboratorio experimental | ○ | ● | ● | Los laboratorios de los otros cuatro simuladores |

Las columnas son una lectura **inferida**; la columna «Se apoya en» cita capítulos por título y no es un prerrequisito formal del repositorio. Los resultados de aprendizaje de cada capítulo están en
[guia-docente.md](guia-docente.md) y las preguntas, en [preguntas.md](preguntas.md).

## Secuencia propuesta: cinco sesiones de 2 horas

Una sesión por simulador, en el orden que lleva de la adquisición a la gobernanza y termina con Medallion como integrador. Es una **propuesta** para la cátedra, no un programa del repositorio; cada sesión
usa los modos del núcleo común (Presentación para explicar, Exploración para preguntar, Laboratorio para experimentar y Evaluación para el cierre formativo). Estructura común: 10 min de apertura (objetivo y pregunta guía),
tres bloques de 25–30 min, 15 min de Evaluación formativa y 10 min de cierre (decisión profesional y puente a la sesión siguiente).

| Sesión | Simulador | Foco (capítulos sugeridos) | Modos | Producto del estudiante |
|---|---|---|---|---|
| 1 | Batch vs. Stream Processing | Lotes frente a flujo, latencia y rendimiento, ventanas, tolerancia a fallos (1, 3–7, 9–11); laboratorio (13) | Presentación, Exploración, Laboratorio | Criterio justificado para elegir lote, microlote o flujo en un caso |
| 2 | ETL vs. ELT | Extracción, staging, validación, idempotencia, linaje y cuarentena (2–4, 5, 10, 12, 14) | Exploración, Laboratorio | Diseño de una carga idempotente con zona de cuarentena |
| 3 | Data Quality & Integrity | Dimensiones, motor de reglas, índices, causa raíz y remediación (3–7, 10–13, 15) | Exploración, Laboratorio, Evaluación | Conjunto de reglas con umbrales y plan de remediación |
| 4 | Integración vs. Federación | Plan de ejecución, vigencia, seguridad, gobernanza y linaje (5, 9, 13, 14, 15) | Exploración, Laboratorio, Evaluación | Decisión argumentada entre integrar y federar |
| 5 | Medallion | Promoción controlada entre capas, versionado, reproceso, linaje, gobernanza (ver la sesión detallada) | Los cuatro modos | Pronóstico y defensa de una publicación frente al motor |

### Sesión 5 en detalle (Medallion, 120 min)

| Minutos | Actividad | Capítulos y modo | Qué se hace |
|---|---|---|---|
| 0–10 | Apertura | 1 · Presentación | Predecir cuántos de los ocho registros llegan a Gold; fijar el caso (280.000) |
| 10–35 | Capas y contratos | 3, 4, 6 · Exploración | Qué conserva Bronze, qué decide Silver, qué promete cada contrato; comparar `reject-affected` con `block-all` |
| 35–60 | Gates y cuarentena | 7, 8 · Exploración | Por qué R05, R06 y R07 no pasan; remediar con corrección y catálogo (400.000); la excepción autorizada (320.000) |
| 60–85 | Versionado y reproceso | 11, 12, 9 · Exploración y Laboratorio | Time Travel `@1`/`@2`/`@3`; restauración frente a rollback; incremental e idempotencia (420.000 frente a 440.000) |
| 85–100 | Linaje y gobernanza | 13, 14 · Exploración | Rastrear 175.000 de Bogotá hasta R01 y R04; roles y atributos restringidos |
| 100–115 | Evaluación formativa | Preguntas de los capítulos 7, 8, 11 y 14 · Evaluación | Sin respuestas ni explicaciones; el docente sale del modo al terminar |
| 115–120 | Cierre | 16 | Hipótesis para el laboratorio como tarea; puente al trabajo final |

Alternativas: con menos tiempo, omitir los capítulos 2, 3 y 5 y recorrer solo 1, 4, 6–8, 11 y 13; con más tiempo, dedicar una segunda sesión al capítulo 15 (incidentes) y al 16 (laboratorio),
con hipótesis previa registrada antes de cada ejecución.

## Criterios de evaluación sugeridos (inferidos)

- Predice la cifra de un reproceso o de un incremental antes de ejecutarlo y la justifica con la regla, el catálogo o la corrección que la cambia.
- Distingue consulta histórica, restauración, rollback y reproceso; sabe qué crea una versión y qué mueve el puntero.
- Explica por qué una publicación incompleta se rotula y no se oculta, y por qué una métrica no disponible no vale 0.
- Reconoce los límites del simulador (datos sintéticos, seudonimización simulada, candado pedagógico) y no extrapola.

## Referencias

[especificacion.md](especificacion.md) (resultados de aprendizaje y diferenciación), [guia-docente.md](guia-docente.md), [../guia-docente.md](../guia-docente.md) (guía general y modos), [limitaciones.md](limitaciones.md).
