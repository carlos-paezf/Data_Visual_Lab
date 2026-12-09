# Cobertura académica · Carga completa, carga incremental y CDC

## Aviso: la cobertura es inferida

El repositorio solo nombra la asignatura (*Adquisición, Gestión y Gobernanza de Datos*, Especialización en Ciencia de Datos; ver el [README](../../README.md)) y pide que cada simulador indique su relación con adquisición, gestión o gobernanza de datos.
**No existe en el repositorio un programa de la asignatura, ni una lista de módulos, ni una secuencia de sesiones.** Este documento no inventa ese programa: la correspondencia de abajo entre los capítulos del simulador y los temas de gobernanza e integración de datos es una **inferencia a partir de los títulos de los capítulos y de la
especificación**, y debe contrastarse con el programa real antes de usarla para planificar clases o evaluar. Si la cátedra tiene otros temas, basta sustituir la columna «Tema» de la tabla: los capítulos no cambian.

La especificación ([especificacion.md](especificacion.md), sección 1) declara la relación con la asignatura en tres ejes: **adquisición** (mecanismos de extracción), **gestión** (replicación, idempotencia, recuperación) y **gobernanza** (reconciliación, evidencia, responsabilidades, contratos de esquema).

## Capítulos y temas (inferido)

| Cap. | Título | Tema de gobernanza o integración de datos (inferido) | Eje (inferido) |
|---:|---|---|---|
| 1 | Fundamentos | Elegir un mecanismo de adquisición de cambios y medir qué destino difiere del origen | Adquisición |
| 2 | Cambios operacionales | Qué es un cambio confirmado en una fuente transaccional | Adquisición |
| 3 | Full Load | Carga completa y publicación atómica de una réplica | Adquisición y gestión |
| 4 | Incremental Load | Extracción incremental, marcas de agua y pérdida de datos por diseño del cursor | Adquisición |
| 5 | Mecanismos de CDC | Polling, triggers y lectura del log: costo, completitud y eliminaciones | Adquisición |
| 6 | Transaction Log | El log como fuente de verdad de los cambios y sus transacciones | Adquisición |
| 7 | Snapshot inicial | Carga inicial consistente y transición a captura continua | Adquisición y gestión |
| 8 | Eventos de cambio | Contrato del evento: identidades, versión, imagen anterior y posterior | Gestión (contratos de datos) |
| 9 | Eliminaciones | Borrado físico, lógico y tombstone: derecho a la supresión y réplicas coherentes | Gestión y gobernanza |
| 10 | Ordenamiento | Entrega duplicada, desorden y versiones: consistencia de la réplica | Gestión |
| 11 | Checkpoints e idempotencia | Semánticas de entrega y efecto efectivamente único | Gestión |
| 12 | Atomicidad | Integridad transaccional en el destino | Gestión |
| 13 | Evolución de esquemas | Contratos de esquema y compatibilidad entre productor y consumidor | Gobernanza |
| 14 | Retención y recuperación | Continuidad operativa, ventana de recuperación y recuperación desde un snapshot | Gestión y gobernanza |
| 15 | Reconciliación y gobernanza | Evidencia, responsabilidades y acciones ante divergencias; la reconciliación no sustituye la calidad de datos | Gobernanza |
| 16 | Laboratorio experimental | Formular una hipótesis y contrastarla con métricas y reconciliación | Transversal |

## Relación con los otros simuladores (prerrequisitos declarados)

La especificación cita como prerrequisitos Batch vs. Streaming (tiempo de evento y de procesamiento), ETL vs. ELT (extracción y carga; este caso usa otros importes) y Medallion (Bronze conserva el origen; idempotencia por lote y gobernanza), en los capítulos 1, 10, 11 y 15, sin repetir su contenido.
La correspondencia con esos módulos como unidades de una asignatura tampoco consta en el repositorio.

## Sesiones (ruta del panel docente, también inferida)

El panel docente de la aplicación (`content/teacherGuide.ts`) propone una ruta de cinco sesiones de dos horas, con un bloque de 25 a 30 minutos por sesión, y la rotula «cobertura INFERIDA: el repositorio no contiene el syllabus del curso; confírmela con el programa». Es una propuesta, no un programa:

| Sesión | Énfasis propuesto | Capítulos |
|---:|---|---|
| 1 | Adquisición | 1 a 3 |
| 2 | Adquisición e integración | 4, 5 y 9 |
| 3 | Integración | 6 a 8 |
| 4 | Calidad | 10 a 12 |
| 5 | Gobernanza | 13 a 16 |

Las guías generadas ([guia-docente.md](guia-docente.md), [preguntas.md](preguntas.md)) dan el guion sugerido y las preguntas por capítulo, con el candado de evaluación para ocultar respuestas. La bitácora menciona una «guía general» con esa ruta; no existe un `guia-general.md` en este directorio (a diferencia de Medallion), solo el panel docente.
