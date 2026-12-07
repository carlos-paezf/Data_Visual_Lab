# ETL vs. ELT: arquitectura del módulo

Módulo `etl-vs-elt` de Data Visual Lab. Código en `src/simulations/etl-vs-elt/`. No tiene backend: todo se
calcula en el navegador a partir de un escenario en memoria.

Documentos relacionados: [dominio](dominio.md) · [contratos](contratos.md) · [motor](motor.md) ·
[escenarios](escenarios.md) · [reglas](reglas.md) · [linaje](linaje.md) · [métricas](metricas.md) ·
[guía docente](guia-docente.md) · [preguntas](preguntas.md).

## Carpetas

| Ruta | Contenido | Depende de React |
|---|---|---|
| `index.ts` | `etlVsElt: SimulationModule` (metadatos y carga diferida de `app/App`) | no |
| `domain/types.ts` | Tipos del dominio y `CANONICAL` | no |
| `domain/engine.ts` | `planOf`, `runPipeline`, `compare`, `stateAt`, `opAt`, `clampStep`, `tally`, `applyLoad`, `aggregate` | no |
| `domain/scenario.ts` | Escenarios, incidentes, validación de configuración y generador del laboratorio | no |
| `domain/rules.ts` | Catálogo `RULES` y funciones puras de conversión | no |
| `domain/metrics.ts` | `metricsOf`, `metricById` | no |
| `domain/lineage.ts` | `lineageOf`, `contributorsOf`, `COLUMN_LINEAGE` | no |
| `domain/tables.ts` | `tablesOf`, `tableOf` (explorador tabular) | no |
| `domain/joins.ts` | `join`, `joinInputs` (visualizador de JOIN) | no |
| `domain/cost.ts` | `costOf`, `sanitizeCost` (modelo de costos en unidades configurables) | no |
| `domain/extraction.ts` | Modelo aparte del capítulo 3: `extractSecondRun` | no |
| `content/` | `chapters.ts`, `questions.ts`, `incidents.ts`, `notes.ts`, `code.ts`, `explain.ts`, `types.ts` | no |
| `state/store.ts` | Almacén Zustand `useEtl`, `playback`, `modes`, `scenarioOf`, `stepsOf`, `stepOfKind`, `segmentOf` | no (Zustand) |
| `state/view.ts` | Hooks `useView` y `useMode` | sí |
| `components/` | `Header`, `Lanes`, `LensArea`, `Controls`, `SidePanel`, `MetricsPanel`, `TeacherDrawer`, `NumberField`, `format.ts` | sí |
| `components/lenses/` | Vistas: `FlowLens`, `DataLenses`, `IntegrationLenses`, `GovernanceLenses` | sí |
| `app/App.tsx` | Composición sobre `SimulationShell` y atajos propios | sí |
| `styles/etl.css` | Estilos del módulo, todos bajo la clase raíz `.etl` | — |

## Flujo de datos

```
Config (chapterId, variantId, lab, overrides, incidents, corrections, decisions)
  └─ scenarioOf(config) ──► Scenario            state/store.ts (función pura)
       └─ checkScenario ──► errores (si hay, se conserva el escenario vigente)
       └─ compare(scenario) ──► Comparison { etl: Trace, elt: Trace, positions }
            └─ useView() + posición de `playback` ──► { etl: LaneView, elt: LaneView, step, … }
                 └─ componentes (Lanes, vistas, panel lateral, métricas)
```

- `scenarioOf` parte del escenario del capítulo (o de `generateScenario` si el capítulo es de laboratorio),
  mezcla las opciones en este orden: escenario → variante → `overrides`, las pasa por `sanitizeOptions` y aplica
  los incidentes de la variante y los inyectados con `withIncidents`. Una variante puede fijar además parámetros
  del modelo de costos (`Variant.cost`); esos no entran en el escenario, sino en `useEtl.cost`.
- `rebuild` (interno del almacén) valida con `checkScenario`, ejecuta `compare`, ajusta el número de pasos con
  `playback.setSteps` y, si procede, sitúa la reproducción en el inicio del capítulo.
- `useView` lee `comparison` del almacén y la posición de `playback`, y devuelve para cada tubería
  `{ strategy, trace, state, op, applied }` usando `stateAt` y `opAt`. Los componentes no calculan nada del
  procesamiento: leen estados ya calculados.
- Las vistas derivadas llaman a funciones puras del dominio sobre ese estado: `metricsOf` (`MetricsPanel`),
  `lineageOf` (vista Linaje), `tableOf`/`tablesOf` (vista Tablas), `join`/`joinInputs` (vista JOIN),
  `costOf` (vista Costos), `extractSecondRun` (vista Extracción).

## Qué usa de `src/shared` y de `src/platform`

Imports reales del módulo (comprobados con una búsqueda de `shared/` y `platform/` en la carpeta):

| Pieza | Origen | Dónde se usa |
|---|---|---|
| `SimulationModule`, `SimulationProps` | `platform/contracts` | `index.ts`, `app/App.tsx` |
| `SimulationShell`, `ShellShortcuts` | `shared/simulation-shell/` | `app/App.tsx` |
| `ShellHeader` | `shared/simulation-shell/ShellHeader` | `components/Header.tsx` |
| `ShellControls` | `shared/simulation-shell/ShellControls` | `components/Controls.tsx` |
| `createStepPlayback` | `shared/playback/stepPlayback` | `state/store.ts` |
| `usePlaybackSnapshot` | `shared/playback/usePlayback` | `state/view.ts`, `app/App.tsx`, `Header.tsx` |
| `createModeSession`, `answersLocked`, `ModeState` | `shared/modes/modes` | `state/store.ts`, `state/view.ts`, `Controls.tsx` |
| `QuestionCard` | `shared/evaluation/QuestionCard` | `app/App.tsx` |
| `QuestionContent` | `shared/evaluation/contracts` | `content/types.ts` (`EtlQuestion` lo extiende) |
| `TeacherPanel`, `QuestionList`, `TeacherSection` | `shared/teacher/TeacherPanel` | `components/TeacherDrawer.tsx` |
| `CodeListing` | `shared/code-viewer/CodeListing` | `components/SidePanel.tsx` |
| `InspectorPanel`, `PropertyList` | `shared/inspectors/InspectorPanel` | `components/SidePanel.tsx` |
| `OperationLog`, `OperationHistory` | `shared/inspectors/OperationLog` | `components/SidePanel.tsx` |
| `Tabs` | `shared/ui/Tabs` | `LensArea.tsx`, `MetricsPanel.tsx`, `SidePanel.tsx` |
| `Icon` | `shared/ui/Icons` | `TeacherDrawer.tsx` |
| `COMPACT_QUERY`, `useMedia` | `shared/ui/hooks` | `app/App.tsx` |
| `ToggleSpec` | `shared/controls/Toggle` | `Controls.tsx` |

El glosario del módulo son las entradas de `src/shared/glossary/glossary.ts` marcadas con el módulo
`etl-vs-elt`; `ShellHeader` las filtra con `glossaryModuleId`.

El módulo **no** importa `shared/simulation/` (`kernel.ts`, `history.ts`): su dominio no tiene tiempo simulado ni
cola de eventos.

## Qué es específico del módulo

- Todo `domain/`: motor por operaciones tabulares, reglas, métricas, linaje, tablas, joins, costos y extracción.
- Todo `content/`: 16 capítulos, banco de preguntas, fichas de incidentes, notas docentes, listados de código
  (Python con pandas para ETL, SQL para ELT) y explicaciones generadas a partir de `OpResult`.
- El almacén `useEtl` y los hooks `useView`/`useMode`.
- El diagrama de dos carriles (`Lanes.tsx`, siete nodos por tubería definidos en `components/format.ts`) y las
  13 vistas de `LENSES` (`content/chapters.ts`).
- Los atajos C, M, D, P y la política de Esc (`app/App.tsx`); los comunes los resuelve el armazón.
- `NumberField`: campo numérico que aplica el valor al salir del campo o con Intro, para no reejecutar las
  tuberías en cada pulsación.
- En maquetación compacta (`COMPACT_QUERY`), si la vista abierta no es Operación, `Lanes` resume cada carril en
  su línea de cabecera (`mini`).
- Límites de dibujo: fichas por nodo hasta `MAX_CHIPS` (24) registros y recuento por encima; listas de las
  vistas hasta `MAX_ROWS` (50) filas, con aviso de recorte; desplegables de registros hasta 200 opciones; la
  vista Tablas pagina de 10 en 10 (`PAGE_SIZE`).

## Registro en el catálogo

`src/platform/catalog.ts` importa `etlVsElt` desde `../simulations/etl-vs-elt` y lo declara como
`{ status: 'available', module: etlVsElt }`, después de `batch-vs-streaming`. El shell solo conoce el módulo por
`index.ts`: `meta` (`id: 'etl-vs-elt'`, `term: 'ETL vs. ELT'`) y `load()`, que importa `app/App` de forma diferida.

## Aislamiento respecto de `batch-vs-streaming`

- Ningún archivo de `src/simulations/etl-vs-elt/` importa de `src/simulations/batch-vs-streaming/`.
- `playback` y `modes` son instancias propias (`createStepPlayback`, `createModeSession('etl-vs-elt')`); la marca
  de evaluación en `sessionStorage` lleva el identificador del módulo (`dvl:etl-vs-elt:eval`).
- `tests/extensibility.test.ts` comprueba los límites entre capas: `shared/` no importa de `platform/` ni de
  `simulations/`, y `platform/` solo conoce los módulos a través de `catalog.ts`. También comprueba que todas
  las reglas CSS de cada simulador están bajo su clase raíz (`.etl` aquí, `.bvs` en el otro) y que los estilos
  compartidos no contienen selectores de ninguno de los dos.
- `tests/etl-module.test.ts` comprueba que `MODULE_ID` y `modes.moduleId` valen `etl-vs-elt`.
- En desarrollo, `state/store.ts` expone `window.__dvl_etl` (`store`, `playback`, `modes`) para las pruebas E2E; la
  compilación de producción no lo incluye salvo con `VITE_DVL_BENCH=1`.
