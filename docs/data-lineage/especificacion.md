# Especificación · Data Lineage — Linaje y trazabilidad de datos

| Campo | Valor |
|---|---|
| Identificador | `data-lineage` |
| Título | Linaje y trazabilidad de datos |
| Término técnico | Data Lineage |
| Responsable | Opus (dirección técnica); coplanificación Sonnet |
| Revisores independientes | R1 Ingeniería de datos y corrección del linaje · R2 Arquitectura, algoritmos de grafos y rendimiento · R3 Gobernanza, pedagogía y accesibilidad · R4 QA adversarial |
| Estado | borrador (Incremento A) |
| Fecha | 2026-12-10 |

Estructura según `docs/plantilla-especificacion-simulador.md` y el estándar `docs/simulation-development-standard.md`. Las secciones marcadas «(Sonnet)» se completan en la coplanificación y Opus las resuelve en el Apéndice A.

## 0. Tesis del simulador

El linaje **no se dibuja: se deriva de lo que el motor ejecutó**. Cada operación del pipeline sintético emite su procedencia: qué entradas, qué columnas y qué registros usó, con qué papel, en qué ejecución y en qué versión. El grafo, las contribuciones, el impacto y la causa raíz son consultas sobre esa evidencia.

La interfaz enseña a distinguir:
1. **Dependencia frente a contribución.** Un filtro o una regla *controla* qué filas llegan, pero no aporta su valor.
2. **Linaje confirmado, declarado, inferido y desconocido.**
3. **Impacto potencial**, que es alcanzable en el grafo, frente a **impacto efectivo**, que se comprueba reejecutando.

## 1. Objetivo pedagógico

Objetivo general: que el estudiante pueda **responder con evidencia** «¿de dónde sale este número?», «¿qué se rompe si cambio esto?» y «¿por qué este indicador está mal?». Además, debe poder juzgar cuánto puede confiar en la respuesta según la calidad del linaje.

Decisión profesional: elegir el nivel de linaje (tabla, columna o registro) y el grado de confirmación que exige un caso de uso, sea operación, auditoría o regulación, y el costo de obtenerlo.

| Cap. | Título | Objetivo observable | Evidencia en la interfaz |
|---|---|---|---|
| 1 | Fundamentos de Data Lineage | Distinguir linaje ascendente y descendente y nombrar sus usos | Recorrido desde «Total ventas» hasta las fuentes, y desde CRM hasta los consumidores |
| 2 | Metadatos y procedencia | Separar metadatos técnicos, de negocio y operativos, y procedencia (*provenance*) | Inspector de un nodo con las tres familias de metadatos y la ejecución que lo produjo |
| 3 | Linaje de tablas | Construir el linaje de tablas a partir de ejecuciones | El grafo de tablas se arma paso a paso con cada operación |
| 4 | Linaje de columnas | Clasificar la relación columna→columna (copia, renombre, cálculo, clave, filtro, agregado) | Explorador de columnas con el tipo de transformación |
| 5 | Linaje de registros y celdas | Reconstruir una celda de Gold desde sus registros de origen | `Bogotá = 175 000` ← T001 + T003, con rechazados y duplicados como evidencia aparte |
| 6 | Transformaciones y dependencias | Distinguir las dependencias de valor, control, filtrado, integración, ejecución e informativa | Mismo nodo con aristas de varios tipos y leyenda; la regla de validación no aporta valor |
| 7 | Joins y cardinalidad | Detectar la duplicación por join y su efecto en el linaje | Incidente de cliente duplicado: T001 aparece dos veces entre los contribuyentes |
| 8 | Agregaciones e indicadores | Explicar un indicador como suma de contribuciones | Visualizador de contribuciones; la suma reconstruye el valor (I1) |
| 9 | Linaje de procesos y ejecuciones | Relacionar ejecución, proceso, versión de entrada y versión de salida | Línea de ejecuciones con entradas y salidas versionadas |
| 10 | Versionado y linaje temporal | Responder una consulta histórica con las versiones correctas | Comparador de versiones: v1 280 000 frente a v2 295 000 |
| 11 | Análisis de impacto | Diferenciar impacto potencial e impacto efectivo | Cambio de ciudad de C02: el impacto potencial alcanza Total, pero el total efectivo no cambia |
| 12 | Causa raíz y propagación de errores | Rastrear un indicador erróneo hasta el campo de origen | Cali 550 000 → T007.importe; propagación a consumidores |
| 13 | Linaje incompleto e incertidumbre | Reconocer cuándo una dependencia no puede confirmarse | Pérdida de metadatos de ejecución: la arista pasa a declarada o desconocida y se muestra el motivo |
| 14 | Gobernanza, privacidad y auditoría | Usar el linaje para auditar sin exponer datos restringidos | El grafo y las trazas redactan los atributos restringidos según el rol |
| 15 | Linaje automatizado y estándares | Relacionar el modelo con OpenLineage y con los catálogos de metadatos, solo como concepto | Evento de ejecución del motor mostrado como JSON ilustrativo «estilo OpenLineage» |
| 16 | Laboratorio experimental | Formular una hipótesis de impacto y contrastarla con el motor y el oráculo | Laboratorio con parámetros solicitados, aceptados y efectivos, e incidentes |

## 2. Prerrequisitos y glosario

Términos nuevos, con su primera aparición en la forma «Término en español (English Term)»: linaje ascendente (*Upstream Lineage*), linaje descendente (*Downstream Lineage*), procedencia (*Provenance*), linaje de columna (*Column-level Lineage*), linaje de registro (*Record-level Lineage*), dependencia de control (*Control Dependency*), análisis de impacto (*Impact Analysis*), causa raíz (*Root Cause*), linaje de ejecución (*Run Lineage*), producto de datos (*Data Product*), evento de linaje (*Lineage Event*), OpenLineage, catálogo de metadatos (*Metadata Catalog*).

Ya existen en el glosario: `data-lineage` (compartido por ETL, IvF y Medallion), metadatos y versión. Se reutilizan y se añade el módulo `data-lineage` a sus consumidores. Lista definitiva: (Sonnet).

## 3. Guion

Un capítulo por fila de §1, con un máximo de dos conceptos nuevos por capítulo y de 12 a 20 minutos cada uno. El guion detallado de cada capítulo (pregunta inicial, qué se muestra, qué notar) se escribe en `content/` y se resume en la guía docente generada.

## 4. Escenario canónico y escenarios

### 4.1 Datos sintéticos (fijos)

**CRM · `clientes`**

| cliente | nombre | ciudad | segmento | documento (restringido) |
|---|---|---|---|---|
| C01 | Cliente 01 | Bogotá | empresa | 900100001 |
| C02 | Cliente 02 | Medellín | pyme | 900100002 |
| C03 | Cliente 03 | Bogotá | pyme | 900100003 |
| C07 | Cliente 07 | Cali | empresa | 900100007 |

**Ventas · `transacciones`**

| txn | cliente | importe_cop | fecha | estado de la fila |
|---|---|---|---|---|
| T001 | C01 | 100000 | 2026-11-02 | válida |
| T002 | C02 | 50000 | 2026-11-02 | válida |
| T003 | C03 | 75000 | 2026-11-03 | válida |
| T004 | C03 | −20000 | 2026-11-03 | **rechazada** por la regla `importe_cop > 0` |
| T001 | C01 | 100000 | 2026-11-02 | **duplicada**: reenvío de T001, mismo `txn` y contenido |
| T006 | C99 | 30000 | 2026-11-04 | **rechazada** en la integración: cliente inexistente (huérfana) |
| T007 | C07 | 55000 | 2026-11-04 | válida |

### 4.2 Pipeline (procesos y operaciones)

```
CRM.clientes ──ingesta──► raw.clientes ─────────────────────────────┐
Ventas.transacciones ──ingesta──► raw.transacciones                  │
   raw.transacciones ──validación (regla importe_cop > 0)──► val.transacciones  [+ rechazos]
   val.transacciones ──deduplicación (clave txn)──► dedup.transacciones          [+ duplicados]
   dedup.transacciones ⋈ raw.clientes (clave cliente) ──integración──► silver.ventas  [+ huérfanas]
   silver.ventas ──agregación (GROUP BY ciudad, SUM importe_cop)──► gold.ventas_ciudad
   gold.ventas_ciudad ──indicadores──► ind.total_ventas, ind.ventas_por_ciudad
   indicadores ──consumo──► Tablero comercial, Reporte regulatorio
```

Cada operación es una función pura del motor. Emite filas de salida, **procedencia por fila** (qué filas de entrada y en qué papel), **linaje de columnas** según su semántica y un **registro de ejecución**: proceso, ejecución, versiones de entrada y salida, instante simulado y métricas.

### 4.3 Resultados (calculados por el motor y comprobados por el oráculo)

| Escenario | Bogotá | Medellín | Cali | Total | Contribuyentes al total |
|---|---|---|---|---|---|
| S0 inicial | 175 000 | 50 000 | 55 000 | 280 000 | T001, T002, T003, T007 |
| E1 T002 → 65 000 | 175 000 | 65 000 | 55 000 | 295 000 | igual que S0 |
| E2 C02 Medellín → Bogotá (sobre S0) | 225 000 | — (sin grupo) | 55 000 | 280 000 | igual que S0; T002 pasa al grupo Bogotá |
| E3 eliminación de T003 (sobre S0) | 100 000 | 50 000 | 55 000 | 205 000 | T001, T002, T007 |
| E4 regla `importe_cop ≥ 60 000` (sobre S0) | 175 000 | — | — | 175 000 | T001, T003; T002 y T007 pasan a rechazadas |
| E5 renombre `importe_cop` → `monto_cop` en Ventas v2 | ejecución fallida en la **validación** (A2); deduplicación, integración, agregación e indicadores quedan `skipped`; Gold e indicadores conservan v1 (280 000) marcados **desactualizados** | | | | consumidores afectados: Tablero y Reporte |
| E6 pérdida de metadatos de la ejecución de integración | valores de S0 | | | 280 000 | las aristas `raw.clientes → silver.ventas` pasan de confirmadas a **declaradas** (catálogo) y el nivel de registro de `ciudad` queda **desconocido** |
| E7 reprocesamiento tras E1 | v2: 175 000 / 65 000 / 55 000 | | | v2: 295 000; consulta *as of* v1: 280 000 | versiones de entrada correctas por ejecución |
| E8 error de captura: T007 = 550 000 | 175 000 | 50 000 | 550 000 | 775 000 | causa raíz: `Ventas.transacciones[T007].importe_cop`; propagación a Cali, Total, Tablero y Reporte |

Notas normativas:
- **Rechazados y duplicados.** T004, el duplicado de T001 y T006 aparecen como **evidencia relacionada** (aristas informativas `rejected-by`, `duplicate-of`, `orphan-of`). Nunca son contribuyentes.
- **E2** es el caso canónico del impacto potencial que no se vuelve efectivo en Total, aunque sí en Bogotá y Medellín.
- **E4:** la regla es una dependencia de **control**. Cambia qué filas contribuyen, no el valor de ninguna.
- **E5:** el motor no «adivina» el renombre. La validación de esquema falla con su motivo y el linaje de columnas muestra la ruptura.
- **E7:** cada ejecución registra las versiones que leyó.

### 4.4 Incidentes (≥ 8, reproducibles)

| # | Clave | Activación | Evidencia esperada | Recuperación |
|---|---|---|---|---|
| 1 | `missing-dependency` | Un proceso lee una tabla no declarada en el catálogo | Arista confirmada por la ejecución y **ausente** en el catálogo; aviso de discrepancia | Declarar la dependencia; el catálogo concuerda |
| 2 | `stale-lineage` | El catálogo conserva una dependencia que el proceso ya no usa | Arista declarada sin respaldo de ninguna ejecución reciente | Retirarla; se muestra la ejecución que lo demuestra |
| 3 | `wrong-version` | La consulta histórica lee Silver v2 para un Gold v1 | Contribuciones que no reconstruyen el valor histórico; I5 lo detecta | Resolver *as of* con la versión registrada en la ejecución |
| 4 | `join-duplication` | C01 duplicado en CRM | Bogotá 275 000, Total 380 000; T001 contribuye dos veces por dos caminos | Deduplicar la dimensión; vuelve a 280 000 |
| 5 | `propagated-error` | E8 | Causa raíz en T007, y propagación a indicadores y consumidores | Corregir y reprocesar |
| 6 | `evidence-loss` | E6 | Aristas que pasan de confirmadas a declaradas o desconocidas, con su motivo | Restaurar el registro de ejecución |
| 7 | `source-removed` | Se retira Ventas | La ejecución de ingesta falla; el impacto descendente lista todo lo que depende de Ventas | Restaurar la fuente o marcar los productos como desactualizados |
| 8 | `cyclic-dependency` | Metadatos declarados con un ciclo (`gold → silver`) | Los recorridos terminan; el ciclo se informa con su camino | Corregir la declaración |

(Sonnet) puede proponer incidentes adicionales con el mismo formato.

## 5. Dominio

Tipos en TypeScript estricto (`domain/types.ts`), sin `any`:

- **Activos:** `Dataset` (sistema, nombre, tipo `source | raw | staging | silver | gold | indicator | consumer`), `Column` (tipo, clasificación `public | internal | restricted`), `RecordRef` (dataset, clave, versión), `Indicator` y `DataProduct`.
- **Procesos:** `Process` y `Operation` (`ingest | validate | dedupe | join | project | compute | aggregate | publish | consume`), `Run` (id, proceso, entradas y salidas versionadas, instante simulado, estado `succeeded | failed | skipped`) y `Version`.
- **Linaje:** `LineageEdge { from, to, kind, level, status, evidence[] }`.
  - `kind`: `value | control | filter | integration | execution | informative`.
  - `level`: `table | column | record | run`.
  - `status`: `confirmed | declared | inferred | unknown`.
- **Evidencia:** `Evidence` (ejecución, operación, regla, filas de entrada y motivo).
- **Políticas:** clasificación por columna, roles y redacción.

**Semántica de los tipos de arista** (normativa):

| kind | Significado | Ejemplo | ¿Contribuye al valor? |
|---|---|---|---|
| `value` | El valor de salida se calcula a partir del de entrada | `silver.importe_cop ← val.importe_cop`; `gold.total ← silver.importe_cop` | sí |
| `control` | Una regla, parámetro o configuración decide qué filas o qué rama se ejecutan | regla `importe_cop > 0` → validación | no |
| `filter` | Una columna o predicado determina la pertenencia de la fila | `val.importe_cop` usada en el predicado | no (salvo que también sea `value`) |
| `integration` | Clave de join o de agrupación que asocia filas | `cliente` (join); `ciudad` (grupo) | no al valor, sí a la asignación de grupo |
| `execution` | La ejecución R produjo la versión V | `run#3 → gold v2` | no |
| `informative` | Relación documental o de evidencia (`rejected-by`, `duplicate-of`, `orphan-of`, `corrected-by`) | T004 rechazada por la regla | no; queda excluida por defecto de contribuciones e impacto |

**Estado de confirmación:**
- `confirmed`: lo emitió una ejecución con evidencia vigente.
- `declared`: solo aparece en el catálogo.
- `inferred`: se derivó por una heurística declarada, por ejemplo coincidencia de nombre y tipo, y nunca se presenta como confirmado.
- `unknown`: no hay ninguna evidencia.

## 6. Contratos

(Sonnet propone; Opus aprueba en el Apéndice A).
- `runPipeline(config, scenario) → PipelineRun`: tablas versionadas, ejecuciones, evidencia y linaje emitido.
- `queryLineage(run, query) → LineageResult` (consultas acotadas):
  - `upstream` y `downstream` desde un nodo, con `maxDepth`, `kinds`, `levels`, `statuses`, `asOf` e `includeInformative`;
  - `contributions(indicatorCell)`;
  - `impact(change, mode: 'potential' | 'effective')`;
  - `rootCause(cell, expected?)`;
  - `explainPath(a, b)`.
- `reference.ts`: un oráculo **sin importaciones del motor**. Recalcula los agregados y la procedencia por fila directamente desde los datos de origen y el escenario.
- Validación de entradas, laboratorio y `localStorage` con motivo de rechazo. Prefijo de las claves: `dvl:data-lineage:`.

## 7. Ejecución

- Modelo de **cálculo directo más reproducción por pasos**. `runPipeline` calcula todo de una vez y de forma determinista; la reproducción (`createStepPlayback`) recorre los eventos ya calculados: ejecución de cada operación, emisión de linaje y consultas.
- Saltar equivale a reproducir desde el inicio. Retroceder, reiniciar o cambiar la velocidad no altera el resultado lógico (I9).
- Tiempo simulado entero en ms, con `shared/random` para la semilla del laboratorio y `shared/numeric` para la aritmética comprobada de importes.

## 8. Invariantes (normativos; cada uno con prueba)

| Id | Invariante |
|---|---|
| I1 | Con evidencia completa, la suma de las contribuciones de valor a una celda agregada es igual a su valor. Con evidencia incompleta, la reconstrucción se declara `not-evaluable` y no se fuerza. |
| I2 | Las filas rechazadas, duplicadas y huérfanas nunca son contribuyentes ni inflan agregados (incluso a través de joins). |
| I3 | Cada arista de linaje de columna `confirmed` corresponde a una operación efectivamente ejecutada en esa ejecución, y cada operación ejecutada emite las aristas de columna que su semántica implica. |
| I4 | Una dependencia `unknown`, `declared` o `inferred` nunca se presenta ni se cuenta como `confirmed`. Cada estado lleva su motivo. |
| I5 | Una consulta *as of* v usa exactamente las versiones de entrada registradas por las ejecuciones que produjeron v. |
| I6 | Las aristas `control`, `filter` e `integration` se distinguen de `value`: `contributions` solo sigue `value`; el impacto puede seguir todas, indicando el tipo de cada camino. |
| I7 | El impacto potencial es un superconjunto del efectivo. El efectivo se obtiene reejecutando y comparando las salidas. «Potencial» nunca se presenta como «cambió». |
| I8 | Todo recorrido termina en entradas con ciclos y respeta `maxDepth`. Los ciclos se informan con su camino. |
| I9 | Retroceder, reiniciar, saltar o cambiar la velocidad no altera los resultados lógicos, y saltar equivale a reproducir. |
| I10 | El oráculo es independiente del motor (prueba de importaciones) y coincide con él en agregados y contribuyentes en todos los escenarios. |
| I11 | Determinismo: la misma configuración y la misma semilla producen la misma salida, byte a byte, en la serialización canónica. |
| I12 | Conservación de filas por operación: entradas = salidas + rechazadas + duplicadas + huérfanas (con la multiplicidad del join declarada). |
| I13 | Redacción: un rol sin autorización no ve valores de columnas `restricted` en el grafo, las trazas, las evidencias ni los errores. |
| I14 | Sin `NaN`, `Infinity` ni enteros no seguros; «no disponible» va con su motivo y nunca vale 0. |
| I15 | Plan igual a evidencia: lo que la interfaz muestra como linaje confirmado es exactamente lo que emitió el motor. |

(Sonnet) puede proponer invariantes adicionales o ajustar la redacción. Opus resuelve en el Apéndice A.

## 9–17. Diseño visual, color, animaciones, código, explicaciones, métricas, incidentes, preguntas y accesibilidad

Según el estándar, con estas decisiones específicas:
- **Grafo legible:**
  - expansión progresiva desde el nodo seleccionado (profundidad 1–3);
  - agrupación por sistema y capa;
  - filtros por `kind`, `level` y `status`;
  - umbral de agregación con contador visible: nunca ocultar sin contar;
  - el nodo seleccionado resalta **solo** los caminos de la consulta.
- **Estado de confirmación:** doble codificación, con trazo y leyenda (confirmado, continuo; declarado, discontinuo largo; inferido, punteado; desconocido, gris con «?»). Nunca solo por color.
- **Vistas mínimas:**
  - grafo de linaje;
  - explorador de tablas y columnas;
  - inspector de registros y evidencias;
  - contribuciones a indicadores;
  - comparador de versiones;
  - impacto ascendente y descendente;
  - causa raíz;
  - laboratorio.
- **Alternativa textual del grafo:** lista de caminos, sincronizada.
- **Código ilustrativo** (SQL o Python de cada operación, y JSON «estilo OpenLineage» en el cap. 15), con la línea activa sincronizada.
- **Candado de evaluación** con `evidence`/`reveals` y prueba de fugas por capítulo.

## 18. Rendimiento

Capacidad oficial y experimental (filas de origen y nodos del grafo) fijadas con benchmarks del motor y de la interfaz de producción, sin medir aciertos de caché: semilla o configuración distinta por repetición. Estimador con aviso y rechazo, como en WLL.

## 19–20. Pruebas y aceptación

Según el estándar y la regresión por niveles (`docs/metodologia-agentes.md`): pruebas diferenciales contra el oráculo, de propiedades (I1, I2, I8, I11, I12), adversariales (ciclos, grafos grandes, metadatos hostiles) y de **mutación focalizada**. Esta última usa ganchos que rompen una garantía y comprueban que la prueba la detecta.

## Limitaciones conocidas y decisiones abiertas

- **OpenLineage, catálogos y herramientas de linaje:** solo como referencia conceptual, sin integración ni red.
- **Linaje por fila:** se calcula por *why-provenance*, es decir, el conjunto de filas de entrada que justifican la de salida. No se modela *how-provenance* algebraica.
- **Decisiones abiertas:** las resuelve Opus tras la coplanificación (Apéndice A).

## Apéndice A — Resoluciones de la coplanificación

Este apéndice **prevalece sobre el cuerpo** cuando difieren. Fuente: informe de coplanificación de Sonnet (solicitado), con verificación manual de todas las cifras y las observaciones O1–O20. El detalle técnico de cada observación, incluidos los contratos propuestos, se transcribe a `docs/data-lineage/arquitectura.md` en el Incremento B.

**A1. Invariantes.** Se aprueban las reformulaciones y los invariantes nuevos:
- **I1:** para medidas aditivas (SUM y COUNT), Σ aportes = valor de la celda en el **nivel de reconstrucción más profundo cuya cadena completa esté `confirmed`**. Si ninguna cadena está completa, el resultado es `not-evaluable`, con el primer eslabón roto.
- **I2:** las filas rechazadas, duplicadas o huérfanas nunca contribuyen. El único caso en que una fila de origen aporta más de una vez es la multiplicidad **declarada** de un join (fan-out), visible como `multiplicity > 1`. El incidente 4 es ese caso.
- **I7:** el impacto potencial se calcula con ensanchamiento (A5). El efectivo es el diff de una reejecución completa. `falseNegatives ≠ ∅` indica linaje incompleto.
- **I8:** los recorridos terminan y respetan `maxDepth`. Los ciclos se detectan con Tarjan iterativo y se informan con un camino testigo, hasta `MAX_CYCLE_REPORTS`. No se promete enumerarlos todos.
- **I12:** conservación por tipo de operación, con el fan-out declarado.
- **I14:** el estado de una celda es `value | absent | unavailable`. «Ausente» nunca vale 0.
- **Nuevos I16–I23:** monotonía de versiones y tiempo, identificadores, cotas de consulta (`shown + hidden = total`), pureza, conservación de aristas bajo degradación, neutralidad, coherencia vertical y **sensibilidad**.
- **Verificación parcial declarada:** I3 se verifica por sensibilidad (I23), de forma independiente de la tabla semántica. I13 se prueba con una matriz de serializaciones, lo que no es una prueba de ausencia total. I15 se prueba sobre el modelo de vista.

**A2. Cifras y semántica de los escenarios:**
- **E4:** T006 pasa a «rechazada por la regla» y quedan 0 huérfanas (7 = 2 + 4 + 1 + 0).
- **E5:** falla en la **validación**. El resto de operaciones queda `skipped` con motivo `upstream-failed`, y Gold y los indicadores conservan v1, marcados `stale`.
- **E3:** es una fila ausente en Ventas v2, sin propagación de borrados, con la relación informativa `removed-in`.
- **Medellín en E2 y E4:** queda **ausente**, nunca 0.
- **E6:** perder la evidencia de la ejecución R degrada **toda** arista cuya única evidencia era R.
- **Disposición única:** cada fila excluida tiene exactamente un destino terminal, el de la primera operación que la excluye. La deduplicación elige entre filas válidas con `keep-first`.

**A3. Identidad.** `RecordRef = { dataset, version, ordinal }`, con `key` como dato informativo. Id determinista `rec:<dataset>@<v>#<ordinal>`. Para personas y pruebas se usa `RowSel = { key, occurrence }`.

**A4. Aristas.** Cada arista lleva un `role` de una enumeración cerrada:
- `value`: `copy | rename | compute | aggregate`;
- `integration`: `join-key | group-key`;
- `filter`: `predicate`;
- `control`: `rule | parameter`;
- `execution`: `consumed | produced`.

Las informativas usan el mismo campo `role` con los valores de relación (`rejected-by | duplicate-of | orphan-of | corrected-by | removed-in`); no hay un campo `relation` aparte. `ROLES_BY_KIND` fija qué roles admite cada kind. Todas las aristas llevan una `cardinality` informativa. Las filas excluidas emiten `filter` hacia un nodo de decisión. El impacto potencial usa por defecto las relaciones de pertenencia (`rejected-by`, `duplicate-of`, `orphan-of`); las contribuciones nunca las usan.

**A5. Impacto.** Potencial en dos fases: primero un recorrido por columna y luego el estrechamiento a registros solo por caminos puramente `value`; si no, se ensancha a toda la columna y se marca `narrowing: 'column-wide'`. El efectivo se obtiene por reejecución **completa**. **No** se implementa un motor incremental: se informa `rowsToReprocess` como métrica. `queryLineage` no importa el motor y recibe `ctx.rerun` por inyección.

**A6. Gobernanza y escenario:**
- **Redacción:** roles `analista` (restricted → oculto), `auditor` (enmascarado) y `custodio` (visible). La clasificación se propaga por aristas `value`.
- **Un único punto de salida (`redactResult`):** el motor nunca concatena valores restringidos en mensajes. La redacción es pedagógica, no seguridad, y así se declara en las limitaciones.
- **`project` de Silver ampliado:** `cliente → cliente_id` (renombre), `mes = substr(fecha, 1, 7)` (cálculo), y `ciudad` y `documento` copiados desde la dimensión. `documento` llega a Silver y no a Gold.
- **Gold:** `total_cop` (SUM) y `n_ventas` (COUNT).
- **Consumidores:** el Tablero lee `total_ventas` y `ventas_por_ciudad`; el Reporte regulatorio lee solo `total_ventas`.

**A7. Versionado por contenido.** Un dataset cambia de versión solo si su ejecución escribe contenido distinto (hash) o si su fuente cambió. En E7, Clientes permanece en v1. Una consulta *as of* resuelve las versiones por cierre transitivo de las entradas registradas. El modo `naive-latest` existe solo para reproducir el incidente 3.

**A8. Incidentes y reparto de conceptos:**
- **Incidentes:** se añaden #9 `conflicting-duplicate`, #10 `restricted-propagation`, #11 `hidden-dependency` y #12 `schema-drift`, que da **12 incidentes** combinables.
- **Reparto de conceptos (máximo dos por capítulo):**
  - cap. 4: `value` y sus roles copiar, renombrar y calcular;
  - cap. 5: evidencia informativa (rechazadas y duplicadas);
  - cap. 6: `filter` frente a `control`;
  - cap. 7: `integration` y cardinalidad;
  - cap. 9: `execution`.

**A9. Glosario.**
- **No se declaran como nuevos** `column-lineage`, `record-lineage`, `impact-analysis`, `data-product` ni `link-status`. Se añade `data-lineage` a sus `modules`.
- **No se modifica `link-status`,** para evitar una regresión semántica en Medallion. Se crea el término nuevo `lineage-confidence` (estado de confirmación del linaje: confirmado, declarado, inferido o desconocido), con una referencia cruzada que explica la diferencia con el «inferido» de Medallion.
- La lista definitiva de términos nuevos y reutilizados es la del informe de coplanificación (§6); C5 la aplica.

**A10. Reproducción.** Los pasos son solo eventos del motor; las consultas son funciones puras de la selección y la posición. El estado en el paso k es el prefijo `seq ≤ k`. Se usa `createStepPlayback` sin keyframes.

**A11. Reutilización.** No se extrae nada a `shared` en esta fase: ningún componente existente tiene un contrato genérico con más de un consumidor. `domain/graph/` se escribe sin nombres de dominio para permitir una extracción futura, siempre que aparezca un segundo consumidor demostrado.

**A12. Límites y laboratorio.** Las constantes de `domain/limits.ts` son iniciales y se calibran con benchmarks. El laboratorio sigue el patrón de WLL: valores solicitados, aceptados y efectivos; `labExecute` nunca lanza; caché por selección normalizada. Los parámetros y cotas iniciales son los de O15. Capacidad oficial y umbrales del estimador: los fija el benchmark, sin medir aciertos de caché.

**A13. Limitaciones adicionales declaradas:**
- no se analiza SQL, y el linaje se emite por construcción;
- no se propagan borrados;
- no hay sistemas externos;
- el JSON «estilo OpenLineage» no se valida contra su esquema;
- no se modela *how-provenance*;
- el impacto potencial es una sobreaproximación declarada;
- no hay motor incremental.
