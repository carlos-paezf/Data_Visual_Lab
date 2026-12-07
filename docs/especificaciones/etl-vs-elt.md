# Especificación de simulador: «ETL frente a ELT»

Sigue la [plantilla](../plantilla-especificacion-simulador.md) y el
[estándar](../simulation-development-standard.md). La numeración coincide con ambos.

| Campo | Valor |
|---|---|
| Identificador (`id` del catálogo) | `etl-vs-elt` |
| Título en español | ETL frente a ELT |
| Término técnico en inglés | ETL vs. ELT |
| Autor / responsable | Equipo de Data Visual Lab (Fase 3) |
| Revisores independientes | Ingeniería de datos · Frontend y pedagogía · Arquitectura y rendimiento · QA adversarial |
| Estado | implementada (ver [registro de hallazgos](../etl-vs-elt/registro-hallazgos-fase-3.md)) |
| Fecha | 2026-12-06 |

## 1. Objetivo pedagógico

- Objetivos generales:
  1. **Comparar** dónde y cuándo se transforman los datos en ETL y en ELT siguiendo los mismos ocho registros por
     las dos tuberías.
  2. **Explicar** por qué un registro se publica, se aparta en cuarentena o se identifica como duplicado, citando la
     regla, el campo y la operación.
  3. **Justificar** una decisión de arquitectura (ETL, ELT o híbrida) con evidencias del escenario: datos
     transferidos, datos conservados, costo de reprocesar y exposición de datos sensibles.
- Decisión profesional: elegir dónde transformar, qué conservar, cómo cargar y cómo tratar los datos defectuosos en
  un pipeline de integración.
- Relación con la gobernanza: trazabilidad de los indicadores, cuarentena auditable, retención de datos crudos,
  minimización de datos personales y reproducibilidad.

| Capítulo | Objetivo observable | Evidencia en la simulación |
|---|---|---|
| 1 Introducción | Señalar en qué paso carga cada estrategia | La carga es el paso 2 en ELT y el 13 en ETL |
| 2 Fuentes heterogéneas | Enumerar tres diferencias de estructura entre fuentes | Vista de fuentes: nombres, anidamiento, formatos |
| 3 Extracción | Predecir qué cambios pierde una extracción incremental | Desviaciones entre destino y fuente por estrategia |
| 4 Staging y datos crudos | Localizar los datos originales en cada variante | Vista de zonas: filas retenidas y persistencia |
| 5 Esquemas y tipos | Comparar rechazar, adaptar y aceptar un cambio de esquema | Registros publicados y motivo de cuarentena |
| 6 Limpieza | Distinguir cambio de formato, de tipo y de contenido | Comparador de registros |
| 7 Nulos y duplicados | Explicar por qué imputar cambia el promedio | Promedio con cada política |
| 8 Integración | Predecir las filas de cada tipo de JOIN | Visualizador de joins y suma del indicador |
| 9 Agregaciones | Rastrear un total hasta sus registros | Contribuyentes de cada ciudad |
| 10 Carga | Predecir el efecto de una segunda ejecución | Filas en destino con cada estrategia |
| 11 Dentro del destino | Describir las capas Raw, intermedia y analítica | Vista de capas y SQL |
| 12 Linaje | Reconstruir la procedencia de un indicador | Grafo de linaje |
| 13 Costos | Identificar qué parámetro invierte la comparación | Modelo de costos con unidades configurables |
| 14 Gobernanza | Decidir qué control evita exponer un dato personal | Estado del correo en cada zona |
| 15 Fallos | Explicar qué queda escrito tras un fallo de carga | Tabla de destino antes y después |
| 16 Laboratorio | Formular una hipótesis y contrastarla | Escenario generado y sus indicadores |

## 2. Prerrequisitos conceptuales

- Conocimientos previos: tablas, tipos de datos, clave primaria y foránea, SQL básico (SELECT, JOIN, GROUP BY).
- Simuladores previos recomendados: ninguno. Batch vs. Stream Processing es independiente.

Términos nuevos (todos registrados en `src/shared/glossary/glossary.ts` con el módulo `etl-vs-elt`): ETL, ELT,
extracción, transformación, carga, área de staging, zona Raw, destino analítico, clave de negocio, cuarentena,
duplicado exacto, duplicado contradictorio, integridad referencial, cardinalidad, idempotencia, carga completa, carga
incremental, punto de control, Change Data Capture, MERGE/UPSERT, linaje de datos, enmascaramiento, seudonimización,
minimización, atomicidad, completitud, validez, unicidad, consistencia.

## 3. Guion narrativo

| Cap. | Pregunta inicial | Qué se muestra | Qué debe notar el estudiante | Conceptos nuevos | Min |
|---|---|---|---|---|---|
| 1 | ¿Qué cambia si cargo antes de transformar? | Tres registros por ambas tuberías | Mismas reglas y mismo resultado; cambia el lugar | ETL, ELT | 12 |
| 2 | ¿Por qué no basta con «unir los archivos»? | JSON anidado, CSV, tabla SQL, API | Nombres, tipos y formatos distintos | Esquema canónico | 12 |
| 3 | ¿Qué deja de ver una carga incremental? | Fuente que cambia entre dos extracciones | No ve borrados ni confirmaciones tardías | Punto de control, CDC | 15 |
| 4 | ¿Dónde están ahora los datos originales? | Zonas y retención en cada variante | ETL también puede conservar datos crudos | Staging, Raw | 12 |
| 5 | ¿Qué pasa si la fuente cambia una columna? | Renombrado y cambio de tipo, tres políticas | Aceptar traslada el problema aguas abajo | Contrato de esquema | 15 |
| 6 | ¿Limpiar es cambiar el dato? | Conversión de importe, fecha y ciudad | El original se conserva; formato ≠ contenido | Normalización | 12 |
| 7 | ¿Un nulo es un error? ¿Un duplicado se borra? | Nulo, duplicado exacto y contradictorio | Imputar es una decisión de negocio | Duplicado contradictorio | 15 |
| 8 | ¿Qué filas produce cada JOIN? | Correspondencias, sin pareja, catálogo duplicado | INNER oculta; una clave repetida multiplica | Cardinalidad | 20 |
| 9 | ¿De qué registros sale este total? | Filtrado, agrupación y suma | Sin controles el indicador se infla | Agregado | 12 |
| 10 | ¿Y si el pipeline corre dos veces? | Segunda ejecución con cuatro estrategias | Idempotencia depende de la estrategia y la clave | Idempotencia, MERGE | 15 |
| 11 | ¿Qué significa transformar «dentro»? | Capas Raw, intermedia y analítica; SQL | El destino es también el motor | Materialización | 12 |
| 12 | ¿Puedo defender este número ante una auditoría? | Linaje de registro, columna, regla e indicador | Cada valor remite a fuentes, reglas y versiones | Linaje | 15 |
| 13 | ¿Cuál es más barata? | Modelo con unidades de costo configurables | Depende de los parámetros; no hay ganadora universal | Costo de reprocesar | 15 |
| 14 | ¿Qué riesgo tiene cargar primero? | Correo ficticio en cada zona, tres controles | El control en la ingestión decide, no la sigla | Enmascaramiento, minimización | 15 |
| 15 | ¿Qué queda escrito si falla la carga? | Fallos de extracción, transformación y carga | Atomicidad e idempotencia hacen seguro el reintento | Atomicidad | 15 |
| 16 | ¿Qué ocurrirá si…? | Escenario generado por semilla y parámetros | Contrastar una hipótesis con el resultado | — | libre |

## 4. Escenarios

| Escenario | Entrada | Parámetros que difieren entre ETL y ELT | Resultado esperado | Cuándo es preferible cada una |
|---|---|---|---|---|
| Base | 8 registros (R01–R08), catálogo C01–C03 | Ninguno: mismas reglas y opciones. Solo cambia dónde se ejecuta | 4 publicados, 3 rechazados, 1 duplicado; $280.000; promedio $70.000 | — |
| Introducción | 3 registros | Ninguno | 2 publicados, 1 rechazado; $150.000 | — |
| Fallo de transformación | Base + fallo en la conversión de fecha | Punto de reinicio: Raw (ELT), staging o fuentes (ETL) | Mismo resultado; ETL sin staging transfiere el doble | ELT (o ETL con staging) |
| Costos «cómputo del destino caro» | Base | Solo los parámetros de costo, visibles | ETL cuesta menos | ETL |
| Costos «reglas cambiantes» | Base | Solo los parámetros de costo, visibles | ELT cuesta menos | ELT |
| Dato sensible sin control | Base, `piiControl = none` | Zona donde queda el correo | Correo en claro en Raw (ELT) o en staging persistente (ETL) | ETL sin staging |
| Laboratorio | 4–2.000 registros por semilla | Ninguno | Conservación y equivalencia | Según parámetros |

- Escenario en el que ambas fallan: carga no atómica con `APPEND` y reintento (seis filas, $430.000 en ambas), e
  `INNER JOIN` sin validación con la validación de salida desactivada (C99 se pierde en ambas).
- Toda opción del pipeline es común a las dos estrategias y se muestra en el panel del docente. Las únicas
  diferencias (zona de aterrizaje y lugar de ejecución) se rotulan en el diagrama.

## 5. Modelo de dominio

- Entidades: lote de origen, registro de origen (`rid`), fila de catálogo, operación, regla (con versión), cambio de
  celda, incidencia de calidad, fila de destino (`targetId`), agregado, traza por estrategia, comparación.
- Estados de un registro: `active` → `published` | `quarantined` | `duplicate` | `dropped`. Terminales: los cuatro
  últimos. `dropped` es la pérdida silenciosa de un `INNER JOIN` sin validación: el motor la contabiliza para poder
  enseñarla.
- Tipos de incidencia en cuarentena: inválido, incompleto, ambiguo, pendiente de revisión. El duplicado se aparta en
  su propia lista.
- Simplificaciones declaradas (también en la guía docente): las operaciones son por conjunto y secuenciales; no hay
  paralelismo ni tiempos de proceso; el «destino analítico» y el «motor externo» son abstractos (ningún producto);
  la segunda ejecución repite los mismos lotes; el fallo de carga escribe la mitad de las filas; el modelo de costos
  es lineal.

## 6. Contratos de datos

- Configuración: `Scenario` (`batches`, `catalog`, `segments`, `options`, `corrections`, `decisions`, `incidents`) y
  `Options` (`domain/types.ts`).
- Entrada: `SourceBatch`, `SourceRecord`, `CatalogRow`, `SegmentRow`.
- Operación: `OpResult` (tipo, fase, lugar, regla, estado, entradas, salidas, cambios, incidencias, hechos).
- Resultado: `Trace` (`ops`, `states`) y `Comparison` (`etl`, `elt`, `positions`).
- Validación: `sanitizeOptions`, `sanitizeLab`, `sanitizeCost` y `checkScenario` (`domain/scenario.ts`, `cost.ts`).
  Los valores escritos en el laboratorio son texto de hasta 40 caracteres y nunca se evalúan como código.

| Parámetro | Tipo | Mínimo | Máximo | Por defecto | Efecto |
|---|---|---|---|---|---|
| `records` | entero | 4 | 2.000 | 24 | Registros generados |
| `sources` | 2, 3, 4 | — | — | 3 | Fuentes que intervienen |
| `pNull`, `pDuplicate`, `pBadAmount`, `pBadDate`, `pOrphan` | proporción | 0 | 0,5 | 0,05–0,1 | Defectos generados |
| `seed` | entero | 1 | 9.999 | 7 | Semilla |
| `staging` | `none`, `transient`, `persistent` | — | — | `transient` | Zona de staging de ETL |
| `keepRaw` | booleano | — | — | sí | Retención de la zona Raw |
| `schemaPolicy` | `reject`, `adapt`, `accept` | — | — | `reject` | Cambios de esquema |
| `nullPolicy` | `quarantine`, `impute-zero`, `exclude` | — | — | `quarantine` | Valores nulos |
| `conflictPolicy` | `quarantine`, `latest` | — | — | `quarantine` | Duplicados contradictorios |
| `joinMode` | `validated`, `inner`, `left` | — | — | `validated` | Integración con el catálogo |
| `loadStrategy` | `insert`, `append`, `overwrite`, `merge` | — | — | `merge` | Carga |
| `runs` | 1, 2 | — | — | 1 | Reejecución |
| `failure` | etapa, atómica, reintento | — | — | ninguna | Fallo inyectado |
| `piiControl` | `none`, `mask`, `drop` | — | — | `mask` | Control del dato sensible |
| `ruleVersion` | 1, 2 | — | — | 1 | Regla de ciudades |

## 7. Modelo de ejecución

- Modelo: **secuencia determinística de operaciones tabulares por conjunto**, con cálculo directo. No hay tiempo
  simulado ni eventos discretos: el dominio no los tiene, así que no usa `shared/simulation/kernel.ts`.
- `runPipeline(scenario, strategy)` calcula todas las operaciones y el estado tras cada una (`states[k]`). Saltar,
  retroceder y reproducir leen el mismo `states[k]`: son equivalentes por construcción.
- Dos tuberías, un controlador: la reproducción recorre una secuencia global; `Comparison.positions[k]` traduce el
  paso global a la posición de cada tubería. Las dos posiciones viven en el dominio y el contrato
  `PlaybackController` no cambia. El plan depende solo de las opciones, de modo que hoy ambas tienen el mismo número
  de pasos; el número de pasos no es una medida de rendimiento.
- Reproducción: `createStepPlayback`; posición lógica = pasos aplicados; sin tiempo simulado. Capacidades:
  reproducción automática, paso, retroceso, salto, reinicio y velocidades 0,5×, 1× y 2×.
- Modificar el escenario (variante, opción, incidente, corrección) **reconstruye** la traza completa y conserva la
  posición, acotada al nuevo final. No hay ramas de historial.
- Modos: presentación (diagrama, vista de operación y explicación breve), exploración (todas las vistas, código,
  inspector, linaje), laboratorio (además, opciones, incidentes, generador y acciones de cuarentena) y evaluación
  (explicaciones, objetivos y respuestas ocultos).
- Regiones del armazón: cabecera, escenario, explicación, panel lateral (código, explicación, historial o
  inspector), métricas y panel del docente. Atajos propios: C, M, D, P y Esc (el atajo V, «vista siguiente», previsto al inicio, no se implementó).

## 8. Invariantes

| Invariante | Enunciado | Prueba (`tests/etl-domain.test.ts`) |
|---|---|---|
| Conservación | En todo estado: adquiridos = activos + publicados + cuarentena + duplicados + descartados | «conservación en todo instante», «incidentes… combinados» |
| Punto final del escenario base | 8 = 4 + 3 + 1 | «conservación en el punto final» |
| Orden monótono | `ops[i].index === i`; un cambio remite a la operación que lo produjo | «no pierden trazabilidad» |
| Determinismo | Mismo escenario, misma traza | «determinismo» |
| Salto = reproducción | `stateAt(k)` es `states[positions[k]]` | «el estado en una posición…» |
| Inmutabilidad del origen | `native` nunca cambia | «los datos originales permanecen inmutables» |
| Equivalencia | ETL y ELT publican lo mismo | «12. ETL y ELT…», laboratorio |
| Sin `NaN` | Agregados y métricas finitos | «incidentes», «métricas» |

La igualdad «8 = 4 + 3 + 1» no se generaliza: con un JOIN que multiplica filas, la tabla de destino tiene más filas
que registros publicados, y la relación se expresa con el linaje (`TargetRow.rid`), no con un conteo.

## 9. Diseño visual

- Escenario en dos franjas: arriba, el **diagrama** con dos carriles (ETL y ELT) y los mismos siete nodos (fuentes,
  extracción, staging o Raw, transformación, validación, destino, consumo), con la frontera del destino analítico
  marcada; abajo, una **vista** intercambiable (operación, tablas, registro, JOIN, agregación, carga, linaje,
  cuarentena, zonas, capas, costos, fuentes, extracción).
- Paneles plegables: lateral (código, explicación, historial, inspector), métricas y panel del docente.
- En 1280×720 los paneles se superponen bajo demanda y las tablas se desplazan por dentro. En 3840×2160 la interfaz
  escala con el factor de pantalla del armazón.

## 10. Semántica de colores

| Color | Significado | Señal adicional |
|---|---|---|
| `--source` (cian) | Fuentes y datos originales | Rótulo «origen», icono de cilindro |
| `--batch` (ámbar) | Extracción y carga (movimiento de datos) | Letras E y L |
| `--transform` (violeta) | Transformación | Letra T |
| `--micro` (azul) | Persistencia y destino analítico | Borde doble, rótulo «destino» |
| `--done` (verde) | Válido o publicado | Marca ✓ |
| `--error` (rojo) | Rechazado, fallo o pérdida | Marca ✕, texto del motivo |
| `--pending` (gris) | Duplicado apartado, omitido | Marca ⧉, texto |
| `--stream` (verde claro) | Linaje seleccionado | Trazo grueso y discontinuo |

## 11. Animaciones

| Animación | Cambio de estado | Con movimiento reducido |
|---|---|---|
| Entrada de fichas en un nodo | Los registros llegan a esa etapa | Aparecen sin transición |
| Realce de celda modificada | Valor anterior → valor nuevo | Se muestran ambos valores sin transición |
| Salida a cuarentena | Registro rechazado, con su regla | Cambio de sección inmediato |
| Trazos del JOIN | Correspondencias entre claves | Trazos estáticos |

- Por encima de 24 registros el diagrama usa recuentos en lugar de fichas; las tablas se paginan de 10 en 10 y las listas de las demás vistas muestran como máximo 50 filas.

## 12. Sincronización con código

- Dos listados: Python con pandas (ETL) y SQL con sintaxis de PostgreSQL (ELT). Los conectores de extracción y de
  carga se escriben como seudocódigo y se rotulan así.
- Correspondencia: `content/code.ts` asocia cada tipo de operación con una línea de cada listado; una prueba
  comprueba que toda operación tiene línea en ambos.
- El pie de cada listado declara que es ilustrativo y qué diferencias hay entre Python y SQL (nulos, tipos, orden).

## 13. Explicaciones contextuales

Generadas en `content/explain.ts` a partir de `OpResult`: entrada (cuántos registros y de dónde), operación (regla y
lugar en cada estrategia), salida (cambios y rechazos con sus valores) y por qué. Con el candado de evaluación se
sustituyen por un aviso.

## 14. Métricas

Definidas en `domain/metrics.ts`, cada una con fórmula, alcance, numerador y denominador. Las de calidad valen
«sin evaluar» hasta que se ejecuta la operación que las mide.

| Métrica | Fórmula | Alcance |
|---|---|---|
| Completitud | Celdas obligatorias con valor ÷ celdas obligatorias esperadas | Registros adquiridos |
| Validez | Registros que cumplen formato de importe, importe ≥ 0 y fecha existente ÷ evaluados | Los que llegan a la conversión |
| Unicidad | Claves de negocio distintas ÷ registros evaluados | Los que llegan a la deduplicación |
| Consistencia | Claves sin versiones contradictorias ÷ claves distintas | Ídem |
| Integridad referencial | Registros con cliente en el catálogo ÷ evaluados | Los que llegan a la integración |
| Negocio | Total, transacciones, promedio, ventas por ciudad | Tabla publicada |

No se calcula exactitud (no hay referencia externa) ni un índice global de calidad.

## 15. Incidentes

Quince, declarativos y combinables (`domain/scenario.ts`, `content/incidents.ts`): campo ausente, valor nulo, fecha
inválida, importe inválido, duplicado exacto, duplicado contradictorio, cliente inexistente, clave duplicada en el
catálogo, cambio de nombre de columna, cambio de tipo, fallo de persistencia, reejecución, archivo incompleto,
cambio de regla y exposición de un atributo sensible ficticio. Se aplican en el orden del catálogo, no en el de
inyección. La prueba «incidentes» comprueba efecto real y conservación, uno a uno y todos a la vez.

## 16. Preguntas formativas

Banco en `content/questions.ts`: al menos una por capítulo, cada una con objetivo de aprendizaje, contexto,
respuesta, justificación, errores frecuentes y demostración asociada. Vistas revisadas para el candado: explicación,
franja inferior, objetivo, nombres de variantes, notas del docente, lectura de costos e inspector.

## 17. Accesibilidad

- Teclado: todo control es un botón, enlace, pestaña o campo nativo; las tablas son `<table>` con celdas
  seleccionables mediante botones; Esc cierra selección, pregunta y panel superpuesto.
- Alternativa textual: resumen del estado de cada tubería en una región `aria-live` que se actualiza al cambiar de
  paso, no en cada fotograma.
- Automáticas: axe en las vistas principales (WCAG 2.2 AA como objetivo), foco, roles y cinco resoluciones.
- Manuales no realizadas: lector de pantalla real, zoom del navegador al 200 % y modo de alto contraste.

## 18. Rendimiento

- Volumen ofrecido: 2.000 registros de origen (medido; ver [benchmarks](../benchmarks.md)).
- Se mide: generación, traza de ambas estrategias, linaje, métricas y cambio de paso en la interfaz.
- El volumen lógico se separa del dibujado: fichas hasta 24 registros y tablas paginadas.

## 19. Pruebas

| Tipo | Archivo | Casos principales |
|---|---|---|
| Unitarias e integración | `tests/etl-domain.test.ts` | Las 20 del encargo, incidentes, joins, carga, linaje, métricas, costos |
| Contrato y contenido | `tests/etl-module.test.ts` | Capítulos, código, preguntas, glosario, reproducción |
| End-to-end | `e2e/etl.spec.ts` | Recorrido, modos, evaluación, vistas, laboratorio, aislamiento |
| Resoluciones y accesibilidad | `e2e/etl-layout.spec.ts` | Cinco resoluciones, axe, teclado |
| Rendimiento | `bench/etl.bench.ts` | Motor por volumen |

Navegadores: Chromium y WebKit. Firefox no se ejecuta en este equipo (limitación aceptada).

## 20. Criterios de aceptación

Se evalúan en el cierre de la fase y constan en el [registro de hallazgos](../etl-vs-elt/registro-hallazgos-fase-3.md).

## Limitaciones conocidas y decisiones abiertas

Ver [limitaciones](../etl-vs-elt/limitaciones.md).
