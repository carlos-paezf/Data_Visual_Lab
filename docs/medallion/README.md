# Documentación del simulador Arquitectura Medallion (Fase 6)

Quinto simulador de Data Visual Lab: identificador `medallion`, clase raíz `.med`, código en `src/simulations/medallion/`. Enseña cómo se promueven los datos de forma controlada entre Bronze, Silver y Gold: contratos,
Quality Gates, cuarentena, versionado, reprocesamiento desde Bronze, linaje y publicación atómica, con un caso de ocho ventas ficticias (Gold `ventas_por_ciudad@1` = 280.000).
La fuente de verdad es el código y las pruebas; estos documentos lo describen y no lo sustituyen.

## Cómo empezar

| Si usted es… | Lea primero |
|---|---|
| Docente | [guia-general.md](guia-general.md), [guia-docente.md](guia-docente.md), [preguntas.md](preguntas.md), [cobertura-academica.md](cobertura-academica.md) |
| Quien mantiene el simulador | [arquitectura.md](arquitectura.md), [dominio.md](dominio.md), [pruebas.md](pruebas.md) |
| Quien revisa el diseño | [especificacion.md](especificacion.md), [bitacora.md](bitacora.md), [hallazgos.md](hallazgos.md), [limitaciones.md](limitaciones.md) |

## Índice

### Diseño y arquitectura

| Documento | Contenido |
|---|---|
| [especificacion.md](especificacion.md) | Especificación y diseño del dominio (la escribió la dirección técnica) |
| [arquitectura.md](arquitectura.md) | Capas del módulo, vistas, núcleo compartido, decisiones y reparto de trabajo |
| [dominio.md](dominio.md) | Caso transversal, cifras canónicas, identidad y tiempo, estructuras, procesamiento por capa, API e invariantes |

### Conceptos de datos

| Documento | Contenido |
|---|---|
| [contratos.md](contratos.md) | Los cuatro contratos, reglas, contratos 2.0, validación y evolución de esquemas |
| [gates.md](gates.md) | Quality Gates, resultados de comprobación, políticas de promoción y excepciones autorizadas |
| [cuarentena.md](cuarentena.md) | Libro de cuarentena, ciclo de vida de las entradas y remediaciones |
| [versionado.md](versionado.md) | Manifiesto, Time Travel, restauración, rollback y retención |
| [reprocesamiento.md](reprocesamiento.md) | Reproceso, Backfill, incremental, idempotencia, huella de configuración y checkpoints |
| [linaje.md](linaje.md) | Grafo de linaje, consultas, confirmado frente a inferido y declarado |
| [gobernanza.md](gobernanza.md) | Clasificación, minimización, seudonimización, roles, autoridad y retención |
| [observabilidad.md](observabilidad.md) | Métricas (no disponible = `null` con motivo), checkpoints y resiliencia |

### Escenarios y uso docente

| Documento | Contenido |
|---|---|
| [escenarios.md](escenarios.md) | Inventario de los escenarios registrados con su resultado medido (generado) |
| [capitulos.md](capitulos.md) | Capítulos con prerrequisito, variantes y escenarios por id, conclusión y limitaciones (generado) |
| [incidentes.md](incidentes.md) | Catálogo de incidentes I01–I18 con causa, consecuencia y recuperación |
| [guia-docente.md](guia-docente.md) | Guía por capítulo: objetivo, pregunta guía, vistas, variantes, guion, conclusión, limitaciones y preguntas (generada) |
| [guia-general.md](guia-general.md) | Modos, candado de Evaluación, atajos, errores frecuentes, ruta de dos horas y solución de problemas (a mano, sin cifras) |
| [preguntas.md](preguntas.md) | Banco de preguntas con evidencia y revelaciones (generado) |
| [cobertura-academica.md](cobertura-academica.md) | Matriz de cobertura y secuencia de cinco sesiones de dos horas (inferida) |

### Calidad y límites

| Documento | Contenido |
|---|---|
| [pruebas.md](pruebas.md) | Inventario de suites de Vitest y Playwright y qué cubren |
| [benchmarks.md](benchmarks.md) | Mediciones del laboratorio (motor en Node e interfaz en Chromium) y capacidad oficial |
| [regresion.md](regresion.md) | Regresión final de la Fase 6 |
| [informe-final.md](informe-final.md) | Informe final y veredicto de la Fase 6 |
| [limitaciones.md](limitaciones.md) | Limitaciones y decisiones del escenario |
| [bitacora.md](bitacora.md), [hallazgos.md](hallazgos.md) | Historia de la fase y registro de hallazgos de las revisiones independientes |

## Cifras de referencia

| Concepto | Valor |
|---|---|
| Registros del caso | 8 (4 válidos, 3 rechazados, 1 duplicado) |
| Gold v1 `ventas_por_ciudad@1` | Bogotá 175.000 (R01 y R04), Medellín 50.000, Cali 55.000; total 280.000 (derivado), promedio 70.000 |
| Reproceso v2 | 400.000 (corrección `COR-001` y catálogo `cat-v2`) |
| Incremental v3 (T008) | 420.000; el reintento idempotente deja 420.000; sin protecciones, 440.000 |
| Capítulos, preguntas, claves, vistas, escenarios, incidentes | 16, 63, 85, 22, 60, 18 |

## Documentos generales relacionados

[../arquitectura.md](../arquitectura.md), [../nucleo-compartido.md](../nucleo-compartido.md), [../simulation-development-standard.md](../simulation-development-standard.md), [../pruebas.md](../pruebas.md),
[../benchmarks.md](../benchmarks.md), [../guia-docente.md](../guia-docente.md), [../glosario.md](../glosario.md), [../limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md), [../preparacion-medallion.md](../preparacion-medallion.md).
