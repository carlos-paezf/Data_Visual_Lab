# Arquitectura

Data Visual Lab es una plataforma de simulaciones educativas que se ejecuta por completo en el navegador: sin backend,
sin red y sin servicios de IA. Desde la Fase 2 el código está organizado en tres capas; desde la Fase 2.2 la experiencia
común de un simulador (armazón, reproducción, modos, evaluación, inspectores, visor de código) está en `shared`
([nucleo-compartido.md](nucleo-compartido.md)).

```
src/
  platform/      Application Shell: arranque, ruteo, catálogo, biblioteca, contratos
  shared/        Núcleo compartido: armazón de simulador, reproducción, modos, evaluación, inspectores, interfaz, glosario
  simulations/   Un directorio autocontenido por simulador
  styles/        Hoja de estilos (ver «Deuda conocida»)
```

## Regla de dependencias

| Capa | Puede importar de | No puede importar de |
|---|---|---|
| `platform` | `shared` y el `index.ts` de cada módulo (solo en `catalog.ts`) | El interior de los módulos |
| `shared` | Nada del proyecto | `platform`, `simulations` |
| `simulations/<id>` | `shared` y **tipos** de `platform/contracts.ts` | Otros módulos, resto de `platform` |

Verificado por pruebas (`tests/extensibility.test.ts`, `tests/shared-core.test.ts`): grafo de importaciones sin
violaciones y sin dependencias circulares.

## Application Shell (`src/platform`)

| Archivo | Responsabilidad |
|---|---|
| `main.tsx` | Arranque de React y carga de estilos |
| `Shell.tsx` | Decide qué se muestra: biblioteca o un módulo. Fija `document.title` |
| `router.ts` | Ruteo por fragmento: `#/` (biblioteca) y `#/sim/<id>`, con los parámetros opcionales `chapter`, `variant` y `mode` (contrato de URL y `catalog.json` en [github-pages.md](github-pages.md)). El id se valida con `/^[a-z0-9-]+$/` |
| `catalog.ts` | Lista de simulaciones: 8 disponibles (Batch vs. Stream, ETL vs. ELT, Data Quality, Integración vs. Federación, Arquitectura Medallion, Carga completa/incremental y CDC, Data Warehouse vs. Data Lake vs. Lakehouse, Fase 8, y Data Lineage, Fase 9) y 3 planificadas, sin código ni enlace (`data-governance`, `mdm`, `dataops`); suman 125 capítulos publicados. `data-governance` (Fase 10) ya tiene su entrada `available` en el código (16 capítulos, tres modos), pero aún no se ha publicado en Pages: su arquitectura, en [data-governance/arquitectura.md](data-governance/arquitectura.md) |
| `contracts.ts` | Contratos de extensión |
| `Library.tsx` | Pantalla principal. Las planificadas se rotulan «Planificada · no disponible» |

### Contratos de extensión

```ts
interface SimulationMeta   { id; title; term; summary; topics }
interface SimulationProps  { libraryHref; meta }
interface SimulationModule { meta: SimulationMeta; load: () => Promise<{ default: ComponentType<SimulationProps> }> }
type CatalogEntry = { status: 'available'; module: SimulationModule } | { status: 'planned'; meta: SimulationMeta }
```

- El contrato no impone ningún modelo de ejecución: un módulo puede usar eventos discretos, pasos, una máquina de
  estados o cálculo directo.
- La unión discriminada impide abrir una entrada `planned`: no tiene `load`.
- `load` es una importación dinámica: el código de un módulo no se descarga hasta abrirlo.

**Añadir un simulador** = carpeta en `src/simulations/<id>/` con un `index.ts` que exporte su `SimulationModule` +
cambiar su entrada en `catalog.ts` de `planned` a `available` + registrar sus términos en el glosario. El proceso y los
criterios están en [simulation-development-standard.md](simulation-development-standard.md); los contratos del
armazón y la guía paso a paso, en [nucleo-compartido.md](nucleo-compartido.md).

## Infraestructura compartida (`src/shared`)

| Ruta | Contenido | Estado |
|---|---|---|
| `playback/` | Contrato de reproducción independiente del motor (`PlaybackController`), `createStepPlayback`, `usePlaybackSnapshot`, `usePlaybackLoop` | Estable. Dos consumidores (adaptador de Batch vs. Stream y fixture por pasos) |
| `modes/modes.ts` | Modos docentes, candado de evaluación y marca por módulo; `createModeSession` | Estable |
| `simulation-shell/` | `SimulationShell` (maquetación, bucle, atajos, política de paneles), `ShellHeader`, `ShellControls`, `shell-panels.css` | Estable. Todo llega por propiedades y ranuras |
| `controls/` | Transporte, línea de tiempo, velocidad, selector de modo, conmutadores, preferencias | Estable. Solo se dibuja lo que el módulo soporta |
| `evaluation/` | Diálogo del candado, tarjeta de pregunta, menú de preguntas, contrato `QuestionContent` | Estable. Las preguntas son del módulo |
| `inspectors/` | Contenedor de inspector, lista de propiedades, historial de operaciones | Estable. El contenido es del módulo |
| `code-viewer/` | `CodeListing` (numeración, instrucción activa, anotación, variables) y `tokenize` | Estable |
| `simulation/kernel.ts` | Cola de eventos discretos (heap; orden por tiempo, prioridad y FIFO) | Opcional. Un único consumidor: API no estable |
| `simulation/history.ts` | `ReplayHistory<S, O>`: puntos de control y búsqueda por cursor | Opcional. No mutar ni retener el estado devuelto por `seek` |
| `ui/Tabs.tsx` | Pestañas WAI-ARIA con foco itinerante | Estable |
| `ui/Splitter.tsx` | Divisor redimensionable con teclado | Estable |
| `ui/GlossaryDialog.tsx` | Botón y diálogo del glosario | Estable |
| `ui/Icons.tsx` | Iconos SVG | Estable |
| `glossary/glossary.ts` | Fuente única de terminología; genera `docs/glosario.md` | Estable |

## Módulo `batch-vs-streaming`

```
index.ts            SimulationModule (carga diferida de app/App)
app/App.tsx         Maquetación, bucle de reproducción, atajos
styles/             diagram.css y panels.css (todo bajo .bvs)
engine/             Motor puro (sin React ni DOM)
  types.ts          SimConfig, SimEvent, Op, SimState, Trace
  events/           Generación de eventos (explícitos o por semilla)
  processors/       batch.ts (lote y microlote), stream.ts, rules.ts
  windows/          Ventanas, watermark por partición, tardíos, retractación
  incidents/        Catálogo de incidentes inyectables
  state.ts          createState, applyOp (única función que muta), transiciones válidas
  simulate.ts       runSimulation y series temporales
  history/          History = ReplayHistory<SimState, Op>
  metrics/          Métricas derivadas del estado
scenarios/          Configuraciones declarativas
stores/player.ts    Reproductor: cursor, capítulo, modos, evaluación, preferencias
chapters.ts         13 capítulos, variantes, preguntas, casos
explain.ts          Explicación por operación
narrative.ts        Antes/después, condición evaluada, condición pendiente, consecuencias
outcome.ts          Lectura del resultado (derivada de métricas)
code.ts, params.ts  Seudocódigo sincronizado; parámetros y límites del laboratorio
components/         controls, diagrams, code-editor, pedagogy, event-inspector, charts, teacher
```

### Principio rector

La interfaz no anima nada por su cuenta. El motor produce una **traza** y el estado visible es el resultado de aplicarla
hasta un cursor. Reproducir, pausar, avanzar y retroceder son movimientos del cursor: la velocidad no puede alterar el
resultado.

```
SimConfig ──► runSimulation ──► Trace { events, ops, series, endTime }
                                   │
                    History.seek(cursor) ──► SimState ──► componentes React
                                   │
                         applyOp(state, op)  ← única función que muta estado
```

### Estado y ciclo de vida

- El almacén (`usePlayer`, Zustand) es un singleton del módulo. Por eso el estado sobrevive al volver a la biblioteca.
- Al desmontar el módulo la reproducción se pausa.
- `history` es una caché mutable del almacén a nivel de módulo ES; se reconstruye junto con la traza.
- Persistencia: preferencias de presentación en `localStorage` (`dvl:batch-vs-streaming:settings:v1`), validadas y acotadas al cargar.
  Una marca de «evaluación en curso» en `sessionStorage` (`dvl:batch-vs-streaming:eval`) con la huella del código del
  docente; el código nunca se guarda.
- `window.__dvl` (inspección para pruebas) solo existe en desarrollo o con `VITE_DVL_BENCH=1`; no está en la
  compilación de distribución (verificado sobre el paquete).

## Módulo `etl-vs-elt` (Fase 3)

Segundo simulador. Documentación propia en [etl-vs-elt/](etl-vs-elt/arquitectura.md).

```
src/simulations/etl-vs-elt/
  domain/      Tipos, reglas, escenario, motor por operaciones tabulares, JOIN, extracción, costos, tablas, métricas, linaje
  content/     Capítulos, listados de código (pandas y SQL), explicaciones, preguntas, incidentes, notas del docente
  state/       Almacén (Zustand), reproducción por pasos y sesión de modos del núcleo, vista derivada por paso
  components/  Carriles, vistas, panel lateral, métricas, panel del docente, cabecera y controles
  app/         Composición sobre `SimulationShell`
  styles/      `etl.css`, todo bajo la clase raíz `.etl`
```

- Motor distinto del de Batch vs. Stream: no hay eventos ni reloj; cada tubería es una lista de operaciones sobre
  tablas y el estado de cada paso se precalcula. No usa `shared/simulation`.
- La interfaz no calcula resultados: lee `Comparison` (`domain/engine.ts`) a través de `state/view.ts`.
- Una sola reproducción recorre una secuencia global de pasos común a ETL y ELT; `PlaybackController` no cambió.
- Sin persistencia propia: no escribe en `localStorage`. La marca de evaluación usa la clave del núcleo con su identificador.
- No importa nada de `batch-vs-streaming`, ni al revés.

## Módulo `data-quality` (Fase 4)

Tercer simulador. Documentación propia en [data-quality/](data-quality/arquitectura.md). Dominio puro: dataset con
verdad de referencia y generador con semilla, reglas declarativas evaluadas celda a celda, perfilamiento, integridad
(restricción frente a detección), índices de calidad, propagación, remediación con procedencia, ML y gobernanza.
No importa de otros simuladores.

## Módulo `integration-vs-federation` (Fase 5)

Cuarto simulador. Documentación propia en [integration-vs-federation/](integration-vs-federation/arquitectura.md).

```
src/simulations/integration-vs-federation/
  domain/      Catálogo de fuentes, operadores, planificador, ejecutor de DAG, referencia independiente, vigencia,
               caché, seguridad, linaje, incidentes, costos, joins distribuidos, laboratorio y código ilustrativo
  state/       Almacén, escenario, vista derivada y cálculos memorizados por capítulo
  content/     16 capítulos, 45 preguntas, conclusiones, guía docente
  components/  Vistas por capítulo, diagrama de plan, paneles
```

- Sin motor SQL: la consulta es un `Query` tipado; el SQL, pandas y EXPLAIN mostrados son ilustrativos y lo dicen.
- Bytes y filas los cuenta el motor; la latencia es una estimación del modelo y se rotula así.
- El dominio no importa React, Zustand ni el núcleo compartido.

## Módulo `medallion` (Fase 6)

Quinto simulador. Documentación propia en [medallion/](medallion/README.md) (arquitectura en [medallion/arquitectura.md](medallion/arquitectura.md)).

```
src/simulations/medallion/
  domain/      Ingestión, reglas, contratos, Silver, gates, Gold, versiones, ejecución (`runPipeline`), linaje, métricas,
               gobernanza, esquemas, incidentes, laboratorio, oráculos independientes (`reference.ts`, `labReference.ts`) y código ilustrativo
  state/       Almacén, registro de escenarios, ejecución memorizada por escenario, vista derivada y estado del laboratorio
  content/     16 capítulos (`chapters/chNN.ts`), 63 preguntas, narrativa, formato y listados de código
  components/  Armazón de la interfaz y 22 vistas del escenario registradas en `STAGE_VIEWS` (pestañas), definidas en 13 archivos de `components/views/`
  styles/      `med.css` y `styles/views/*.css` bajo la raíz `.med`
```

- Sin motor SQL ni Spark: `runPipeline(state, request)` es una función pura sobre un lago de datos en memoria; el SQL, pandas, PySpark y YAML mostrados son ilustrativos y lo dicen.
- El dominio solo importa de `shared` el generador con semilla (`shared/random`, en `lab.ts`); no importa React, Zustand ni otros simuladores.
- La reproducción es por posición lógica (`stateAt(run, position)`): no usa `Kernel` ni reloj de eventos discretos.
- Los tiempos son instantes simulados; las cifras salen del motor y un oráculo independiente las contrasta.
- Ganchos de prueba: registra dos, `window.__dvl_med` (`{ store, playback, modes }`, `state/store.ts`) y `window.__dvl_lab` (`{ store }`, `state/lab.ts`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`. No existe `window.__dvl_medallion`. Los E2E usan `__dvl_med`.

## Módulo `change-data-capture` (Fase 7)

Sexto simulador. Documentación propia en [change-data-capture/](change-data-capture/README.md) (arquitectura en [change-data-capture/arquitectura.md](change-data-capture/arquitectura.md)).

```
src/simulations/change-data-capture/
  domain/      Motor puro (`runScenario` → `Run` inmutable de operaciones con deltas y keyframes), guiones, configuración (`validateConfig`), estrategias (carga completa,
               incremental, triggers, CDC por log), métricas, reconciliación, incidentes, laboratorio, oráculo independiente (`reference.ts`) y código ilustrativo
  state/       Almacén (reproducción por operaciones), ejecución memorizada por variante (`scenario.ts`), vista derivada (`view.ts`) y estado del laboratorio
  content/     16 capítulos (`chapters/chNN.ts`), 58 preguntas, narrativa, enmascarado del candado (`mask.ts`) y guía docente
  components/  Armazón de la interfaz, diagrama principal y vistas del escenario (`components/views/`)
  styles/      `cdc.css` y `lN.css` bajo la raíz `.cdc`
```

- Sin motor SQL ni Kafka: el log, el conector, la cola y el consumidor son un modelo en memoria; los listados SQL y el JSON de eventos son ilustrativos y lo dicen.
- El dominio solo importa de `shared` el generador con semilla (`shared/random`, en `lab.ts`); no importa React, Zustand ni otros simuladores.
- La reproducción es por posición lógica (`stateAt(run, k)`): no usa `Kernel` ni reloj de eventos discretos; la ejecución es síncrona y completa antes de crear el controlador.
- Las cifras salen del motor y un oráculo independiente (`domain/reference.ts`) las contrasta; la guía docente, el banco de preguntas y la lista de capítulos se generan desde el código y `tests/cdc-docs.test.ts` exige que coincidan; la tabla resumen de `incidentes.md` también, con `tests/cdc-incidents-docs.test.ts`.
- Ganchos de prueba: registra dos, `window.__dvl_cdc` (`{ store, playback, modes }`, `state/store.ts`) y `window.__dvl_cdc_lab` (`{ store }`, `state/lab.ts`), **solo** con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; no existen en el build de producción normal. Los E2E los usan.
- La clase raíz `cdc` está registrada en la guarda ARQ-F3-06 de `tests/extensibility.test.ts`.

## Módulo `warehouse-lake-lakehouse` (Fase 8)

Séptimo simulador. Documentación propia en [warehouse-lake-lakehouse/](warehouse-lake-lakehouse/informe-final.md) (no tiene README; el informe final es el punto de entrada).

```
src/simulations/warehouse-lake-lakehouse/
  domain/      Escenario, reglas, contrato, clasificación, cómputo, costos y reproducción por pasos (`run.ts`, `steps.ts`, `replay.ts`);
               oráculo independiente (`reference.ts`)
    query/     Consultas acotadas: validación, planificador, perfiles de carga, métricas y vista de plan
    storage/   Almacenamiento de objetos, formatos de archivo y particionado
    table/     Formato de tabla: metadatos, snapshots, escrituras, compactación, retención, evolución de esquema y planificación
  integration/ Escenarios por capítulo (`scenarios-*.ts`) que ensamblan el dominio para cada vista
  state/       Almacén (reproducción por pasos), modelos derivados por vista (`models-*.ts`), ejecución memorizada (`runs.ts`),
               vista (`view.ts`) y estado del laboratorio (`lab.ts`)
  content/     16 capítulos (`chapters/chNN.ts`), preguntas, narrativa, formato y guía docente
  components/  Armazón (cabecera, controles, escenario, panel lateral, métricas, panel del docente)
    views/     12 vistas: StorageExplorer, FileFormatExplorer, ParquetInspector, MetadataExplorer, TransactionViewer, SnapshotExplorer,
               CompactionViewer, WorkloadCostComparator, GovernanceInspector, QueryPlanView, PruningView y ComparatorView
    lab/       Laboratorio del capítulo 16 (`LabWorkspace`)
  app/         Composición sobre `SimulationShell`
  styles/      `wll.css` y hojas `wll-d*.css`, `wll-e-*.css` bajo la raíz `.wll`
```

- Sin motor SQL, Spark ni nube: las consultas son un lenguaje acotado que el ejecutor valida; Parquet, el formato de tabla (inspirado en Delta Lake e Iceberg), el catálogo y el almacenamiento de objetos son modelos en memoria. Los listados SQL son ilustrativos y lo dicen. Los costos son «milli-uc ilustrativas», no precios de un proveedor.
- La reproducción es por pasos (`createStepPlayback` del núcleo); no usa `Kernel` ni reloj de eventos discretos.
- Las cifras salen del dominio y un oráculo independiente (`domain/reference.ts`) las contrasta. 16 capítulos, 12 vistas especializadas y al menos 18 incidentes.
- Laboratorio (capítulo 16) síncrono, sin Web Workers: un estimador avisa por encima de 1 s y rechaza por encima de 3 s. Capacidad oficial de 5.000 registros y experimental de 10.000 ([warehouse-lake-lakehouse/benchmarks.md](warehouse-lake-lakehouse/benchmarks.md)).
- Gancho de prueba: `window.__dvl_wll` (`{ store, playback, modes }`, `state/store.ts`), **solo** con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; no existe en el build de producción normal. El candado de evaluación es pedagógico.

## Seguridad

- CSP por `<meta>` inyectada en la compilación de producción (`vite.config.ts`). Sin scripts ni estilos en línea en
  `index.html`. `frame-ancestors` no es aplicable por `<meta>`: si se publica en un servidor, enviarlo por cabecera.
- Sin `fetch`, XHR, WebSocket ni recursos remotos; sin `dangerouslySetInnerHTML`, `eval` ni `new Function`.

## Estilos por capas (Fase 2.1)

| Hoja | Capa | Contenido | Quién la carga |
|---|---|---|---|
| `src/styles/tokens.css` | Global | Variables (colores, tipografía, espaciado, movimiento), reinicio mínimo | `platform/main.tsx` |
| `src/shared/ui/ui.css` | Compartida | Botones, controles segmentados, pestañas, divisores, diálogos, `FitSvg` | `platform/main.tsx` |
| `src/platform/platform.css` | Plataforma | Biblioteca y pantalla de carga | `platform/main.tsx` |
| `src/shared/ui/sim-shell.css` | Compartida | Armazón de un simulador: `.app`, cabecera, `.stage`, `.side-col`, `.drawer`, `.metrics`, `.caption`, `.controls`, línea de tiempo, maquetación compacta | `SimulationShell` (se descarga con el fragmento diferido del módulo) |
| `src/shared/simulation-shell/shell-panels.css` | Compartida | Bajo `.app`: pregunta proyectada, herramientas de evaluación, inspector, visor de código, historial | `SimulationShell` |
| `simulations/batch-vs-streaming/styles/diagram.css`, `panels.css` | Módulo | Todo bajo `.bvs { … }` (anidamiento nativo); `@keyframes` con prefijo `bvs-` | El módulo |

Reglas: una hoja de módulo no escribe fuera de su clase raíz; las hojas compartidas no nombran clases de un módulo
(`tests/extensibility.test.ts` lo comprueba). Las clases de `sim-shell.css` son un contrato: cambiarlas afecta a todos
los simuladores. Los componentes que las usan (armazón, cabecera, controles, evaluación, inspector, visor de código)
están en `shared` desde la Fase 2.2; el panel del docente sigue en el módulo.

## Lienzo adaptable y maquetación compacta (Fase 2.1)

- `shared/ui/FitSvg.tsx`: el diagrama se dibuja en unidades de usuario para el tamaño real de su contenedor
  (`useBox`), no en un `viewBox` fijo que se escala. Factor `k = max(min(W/minW, H/minH), suelo)`; el suelo es la
  escala tipográfica del usuario: una unidad nunca mide menos de 1 px en ninguna resolución. Si el contenido no cabe,
  el lienzo se desplaza dentro de su región (enfocable y desplazable con el teclado); el documento no.
- `shared/ui/hooks.ts`: `COMPACT_QUERY = (max-width: 1899px), (max-height: 999px)` y
  `DRAWER_OVER_QUERY = (max-width: 2299px)`. En compacto los paneles (código, métricas, docente) son superposiciones
  bajo demanda; bajo el diagrama queda una franja con la explicación de la operación (`Caption`). Por encima del
  umbral se conserva la maquetación acoplada con divisores; hasta 2300 px el panel del docente se superpone.
- Política de superposiciones (`shared/simulation-shell/useOverlayPolicy.ts`): al entrar en compacto se cierran y al salir se
  restablecen; se abre una a la vez; el detalle de un componente cierra métricas y docente; el foco pasa al panel
  abierto y vuelve a su conmutador al cerrarlo con Esc. Solo cambian indicadores de presentación, nunca el motor.
- El diagrama reduce información antes que tamaño: fichas compactas, resúmenes de particiones y textos abreviados
  según el ancho disponible (`fitParts`).

## Convenciones para un módulo nuevo

- Contrato: `SimulationModule` (`meta` + `load`) y `SimulationProps` (`libraryHref`, `meta`). El shell y la biblioteca
  reciben el catálogo (`Shell({ catalog })`, `findModule`), de modo que un módulo se puede montar en pruebas sin
  registrarlo. `tests/fixtures/minimal-module.ts` es el ejemplo mínimo del contrato de plataforma y
  `tests/fixtures/tabular/` el de un simulador completo sobre el armazón con un motor distinto (ninguno es visible
  para el usuario ni entra en el build).
- Armazón: el componente raíz compone `SimulationShell`; la reproducción se entrega como `PlaybackController`
  (`createStepPlayback` o un adaptador sobre el almacén del módulo). Ver [nucleo-compartido.md](nucleo-compartido.md).
- Almacenamiento: toda clave lleva el identificador del módulo (`dvl:<id>:settings:v1`, `dvl:<id>:eval`).
- Prioridades del núcleo de eventos: cada módulo define las suyas (`engine/prio.ts`); `Kernel.at` recibe un número.
- Gancho de inspección para pruebas: `window.__dvl` es el almacén de Batch vs. Stream; los demás usan
  `window.__dvl_etl`, `window.__dvl_dq` y `window.__dvl_ivf`; Medallion registra dos, `window.__dvl_med` y `window.__dvl_lab`; CDC, `window.__dvl_cdc` y `window.__dvl_cdc_lab`; WLL, `window.__dvl_wll`. Un módulo nuevo registra el suyo (`window.__dvl_<id>`)
  solo en desarrollo o con `VITE_DVL_BENCH=1`; la compilación normal no contiene ninguno.

## Deuda conocida

| Id | Deuda | Estado tras la Fase 2.1 |
|---|---|---|
| ARQ-02 / ARQ-07 | Hoja de estilos global y reglas dependientes del orden | **Corregido**: estilos por capas; reglas del módulo bajo `.bvs`. Residuo: `!important` en `diagram.css` para imponerse a los atributos de presentación del SVG |
| ARQ-03 | Clave de preferencias sin identificador del módulo | **Corregido**: `dvl:batch-vs-streaming:settings:v1` (se lee la clave anterior si no existe la nueva) |
| ARQ-04 | `Prio` en el núcleo compartido | **Corregido**: `engine/prio.ts` del módulo |
| ARQ-05 | El glosario compartido conoce los ids de los módulos | Aceptada: es la fuente única de terminología |
| ARQ-08 | `cop` duplicado en el módulo; trampa de foco duplicada en dos diálogos | Diferida: extraer un `Dialog` compartido al tercer uso |
| ARQ-09 | `noUncheckedIndexedAccess` desactivado; algunas aserciones `as` evitables | Diferida: mejora incremental |
| ARQ-10 | `stores/player.ts` reúne reproducción, modos, preferencias y persistencia | Parcial (Fase 2.2): las transiciones de modo y el candado son compartidos y la reproducción se expone por un adaptador. El almacén sigue siendo del módulo; no se copia: un simulador nuevo usa `createStepPlayback` y `createModeSession` o su propio almacén |
| ARQ-11 | `ReplayHistory`: contratos implícitos (orden por `t`, `apply` muta) | Parcial: documentado y ejercitado por el módulo de prueba |
| ARQ2-01 | No había armazón de simulador reutilizable | **Corregido en la Fase 2.2**: armazón, reproducción por contrato, modos, evaluación, inspectores y visor de código en `shared/`; Batch vs. Stream los compone y un fixture de otro dominio los usa sin importar nada del módulo. Ver [nucleo-compartido.md](nucleo-compartido.md) |
