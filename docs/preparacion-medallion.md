# Preparación para la Arquitectura Medallion

Evaluación breve al cierre de la Fase 5. No implementa el quinto simulador: no hay motor, interfaz ni capítulos. Se basa
en lo que existe en `src/simulations/*/domain` y `src/shared` a `7089c3b`.

## Regla de partida

Un simulador no importa de otro. Lo prueban `tests/extensibility.test.ts` y `tests/shared-core.test.ts`. Todo lo
reutilizable entre simuladores pasa por `src/shared`, y `shared` no contiene lógica de dominio.

En consecuencia, «reutilizable» significa una de dos cosas:

- **Patrón a reimplementar**: Medallion copia el diseño y, cuando hace falta, el código, adaptado a su dominio.
- **Candidato a extraer**: el mismo código ya está repetido y Medallion lo repetiría una vez más. Se extrae solo
  entonces, en la fase de Medallion, y no antes.

## Qué existe para cada concepto

| Concepto Medallion | Implementación existente | Uso en Medallion |
|---|---|---|
| Fuentes heterogéneas | IvF: `catalog.ts`, cinco fuentes con capacidades, latencias, intercalación y eventos de cambio. ETL: `extraction.ts`. | Patrón: catálogo de fuentes con capacidades declaradas. |
| Ingestión | ETL: extracción, zona Raw y staging (`StagingMode`, `keepRaw`). IvF: integración (carga al DWH). | Patrón: la zona Raw de ELT equivale a Bronze. |
| Bronze | ETL: Raw conserva lo extraído sin transformar. | Patrón. |
| Silver | ETL: limpieza, `dedupe`, `NullPolicy` y `ConflictPolicy` con cuarentena. DQ: reglas declarativas y evaluación celda a celda. | Patrón. Las reglas de DQ (`RuleDef`, `validateRule`, `evaluate`) son la base más general. |
| Gold | ETL: agregación y publicación. IvF: agregaciones con referencia independiente (`reference.ts`). | Patrón. La referencia independiente debe repetirse: cada capa necesita su propio oráculo. |
| Validación | DQ: `rules.ts`, `evaluate.ts`, `integrity.ts` (restricción frente a detección). ETL: `rules.ts` con `ruleVersion`. | Patrón (DQ). |
| Transformación | ETL: `engine.ts`, operaciones tabulares paso a paso. | Patrón. |
| Cuarentena | ETL: estado `quarantined`. DQ: estrategia `quarantine` con aprobación de excepciones. | Patrón. |
| Deduplicación | ETL: `dedupe`. DQ: estrategia `deduplicate`. | Patrón. |
| Integración | IvF: integración frente a federación, planificador y ejecutor de DAG. | Fuera del alcance de Medallion, salvo como lectura de Gold. |
| Linaje | ETL: grafo de contribuyentes y aristas (`lineage.ts`). IvF: procedencia, operadores y versiones por celda. | Patrón. Medallion necesita linaje entre capas (Bronze → Silver → Gold), más cercano al grafo de ETL. |
| Versionado | IvF: `stateAt` reconstruye el estado de cada tabla en un instante a partir de eventos versionados. ETL: `ruleVersion`. | Patrón: `stateAt` cubre viaje en el tiempo y reprocesamiento. |
| Reprocesamiento | ETL: idempotencia de la carga. IvF: política «reprocesar» de los incidentes 4, 7, 9, 11, 14 y 18. | Patrón. |
| Contratos de datos | Parcial. DQ valida reglas sobre un esquema. Los incidentes 4–6 de IvF modelan cambio de esquema, columna ausente y tipo incompatible, y `freshness.ts` modela antigüedad máxima. | **Concepto nuevo**: esquema, reglas y vigencia en un solo contrato versionado. No existe como tal. |
| Gobernanza | DQ: roles, capacidades y ciclo de vida del tratamiento. IvF: RBAC, clasificación, enmascaramiento y auditoría. | Patrón. |

## Necesidades reales que Medallion podría traer a `shared`

1. **Generador pseudoaleatorio con semilla.** `mulberry32` estaba copiado cuatro veces: Batch vs. Stream en `generator.ts`, ETL en `scenario.ts`, DQ en
   `rng.ts` e IvF en `pushdownLab.ts`. **Extraído en la Fase 6** a `src/shared/random/rng.ts` (`mulberry32`, `createRng`,
   `deriveSeed`, a partir de la API de DQ), con valores dorados que prueban que las secuencias no cambian. Medallion debe
   importarlo de `shared` en lugar de crear otra copia.
2. **Diagrama de DAG.** `PlanDiagram` de IvF dibuja el plan con ubicación por nodo. Un diagrama de capas
   Bronze/Silver/Gold con operadores podría reutilizarlo. Se extrae solo si Medallion lo usa sin cambios de contrato.
3. **Vista de linaje.** ETL e IvF tienen modelos de linaje distintos y vistas propias. No hay todavía un contrato común.
   Medallion debe definir el suyo y, si coincide con uno existente, proponer la extracción con dos consumidores reales.

Lo que **no** conviene extraer:

- **Reglas, cuarentena y deduplicación.** Su semántica depende del dominio: DQ trata celdas, ETL trata registros con
  estado.
- **Catálogos.** Cada simulador fija sus fuentes.

## Riesgos y recomendaciones para la fase de Medallion

- **Solapamiento conceptual.** Bronze/Silver/Gold se solapa con ETL vs. ELT (zona Raw) y con Data Quality (reglas y
  cuarentena). La especificación debe delimitar qué enseña Medallion que no enseñen ya esos simuladores: capas como
  contratos de calidad progresiva, reprocesamiento desde Bronze y linaje entre capas.
- **Contratos de datos.** Es el único concepto sin base implementada y requiere diseño propio en el dominio.
- **Viaje en el tiempo y reprocesamiento.** El patrón `stateAt` de IvF con eventos versionados es el punto de partida.
- **Límites del núcleo.** Mantener la regla actual: el dominio de Medallion no importa de otros simuladores, y las
  extracciones a `shared` se deciden con dos o más consumidores y con las pruebas de independencia en verde.

Esta evaluación no autoriza ni inicia la Fase 6.
