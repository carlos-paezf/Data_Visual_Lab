# Núcleo compartido y guía para incorporar un simulador

Desde la Fase 2.2 la experiencia común de un simulador (cabecera, escenario, paneles, barra de controles,
reproducción, modos docentes, evaluación, inspectores y visor de código) vive en `src/shared`. Un simulador nuevo
se construye **componiendo** esas piezas con su propio dominio; no se copia de Batch vs. Stream Processing.

El núcleo no es un motor de simulación. No impone eventos discretos, un reloj en segundos, capítulos ni un almacén
concreto. Cada módulo decide cómo calcula su estado y lo conecta al armazón mediante contratos pequeños.

## Mapa de `src/shared`

| Carpeta | Contenido | Depende del dominio |
|---|---|---|
| `playback/` | Contrato de reproducción (`PlaybackController`, `PlaybackSnapshot`, `PlaybackCapabilities`), `createStepPlayback`, `usePlaybackSnapshot`, `usePlaybackLoop` | No |
| `modes/` | Modos docentes, candado de evaluación, marca por módulo en `sessionStorage`, `createModeSession` | No |
| `simulation-shell/` | `SimulationShell` (maquetación, bucle, atajos, política de paneles), `ShellHeader`, `ShellControls`, `shell-panels.css` | No |
| `controls/` | `Transport`, `Timeline`, `SpeedSelect`, `ModeSelect`, `Toggle`, `DisplayControls`, pantalla completa | No |
| `evaluation/` | `EvalDialog`, `QuestionCard`, `QuestionMenu`, `UnlockAnswersButton`, contrato `QuestionContent` | No (las preguntas son del módulo) |
| `inspectors/` | `InspectorPanel`, `PropertyList`, `OperationLog`, `OperationHistory` | No (el contenido es del módulo) |
| `code-viewer/` | `CodeListing` (numeración, instrucción activa, anotación, variables), `tokenize` | No |
| `teacher/` | `TeacherPanel` (secciones, cierre, aviso de edición) y `QuestionList` | No (el contenido es del módulo) |
| `ui/` | `FitSvg`, `Splitter`, `Tabs`, glosario, iconos, `hooks`, `sim-shell.css`, `ui.css` | No |
| `glossary/` | Fuente única de terminología de toda la biblioteca. Es la excepción declarada: contiene términos de cada simulador, etiquetados con su identificador | Sí (datos, no lógica) |
| `random/` | `mulberry32`, `createRng` (random, int, pick, shuffle, normal) y `deriveSeed`: PRNG determinista con semilla, lógica pura. Extraído en la Fase 6 de las cuatro copias de ETL, DQ, IvF y Batch vs. Stream (valores dorados en `tests/shared-random.test.ts`) | No |
| `simulation/` | `Kernel` (eventos discretos) y `ReplayHistory`. **Opcionales**: solo para dominios que los necesiten | No |

Lo que **no** se compartió, y por qué, está en [Qué sigue siendo específico](#qué-sigue-siendo-específico-de-batch-vs-stream).

## Contratos de extensión

### 1. Módulo y catálogo (`platform/contracts.ts`)

```ts
interface SimulationModule { meta: SimulationMeta; load: () => Promise<{ default: ComponentType<SimulationProps> }> }
interface SimulationProps  { libraryHref: string; meta: SimulationMeta }
```

### 2. Reproducción (`shared/playback/contracts.ts`)

```ts
interface PlaybackCapabilities { autoplay; step; stepBack; seek; restart: boolean; speeds: readonly number[] }
interface PlaybackSnapshot {
  status: 'idle' | 'playing' | 'paused' | 'ended';
  position; min; max; seekStep: number;      // posición LÓGICA, en la unidad del dominio
  progress: number;                           // progreso VISUAL, 0 a 1
  positionLabel; rangeLabel: string;          // «4,60 s», «Paso 2 de 4»
  speed: number;
  elapsedMs: number;                          // tiempo REAL de reproducción
  simulatedMs?: number;                       // tiempo SIMULADO, solo si el dominio tiene reloj
  canPlay; canStepForward; canStepBack; canSeek; canRestart: boolean;
}
interface PlaybackController {
  capabilities; getSnapshot(); subscribe(listener);
  play(); pause(); toggle(); step(±1); seek(position); restart(); setSpeed(v); tick(dtMs, wallMs);
}
```

Reglas del contrato:

- `getSnapshot()` devuelve **el mismo objeto** mientras nada cambie (lo exige `useSyncExternalStore`).
- La unidad de `position` la elige el módulo: milisegundos simulados, índice de paso, fila, estado. El armazón nunca
  la interpreta; para mostrarla usa `positionLabel` y `rangeLabel`.
- Las posiciones son enteras (la línea de progreso las redondea). `idle` significa que no hay reproducción que
  retomar: aún no se empezó o la vista no tiene nada que reproducir; cada módulo lo rotula con `statusLabels`.
- Las capacidades son fijas por módulo; la disponibilidad instantánea va en `can…`. El armazón dibuja un control solo
  si la capacidad está en `true` y lo deshabilita según `can…`.
- `tick` solo lo llama el bucle del armazón mientras `status === 'playing'`. El armazón pausa al desmontarse.
- Qué significa «reiniciar» (inicio del rango, inicio del capítulo) lo decide el módulo.

Dos formas de cumplirlo:

- **`createStepPlayback({ steps, intervalMs, capabilities, unit })`**: para dominios por pasos. Sin React ni almacén.
- **Un adaptador propio** sobre el almacén del módulo, como `simulations/batch-vs-streaming/adapters/playback.ts`.
  El almacén sigue siendo la única fuente de verdad; el adaptador solo traduce y guarda en caché la instantánea.

### 3. Modos y evaluación (`shared/modes/modes.ts`, `shared/evaluation`)

- Funciones puras: `changeMode`, `unlockAnswers`, `answersLocked`, `codeMark`; persistencia por módulo con
  `initialModeState(moduleId)` y `persistModeState(moduleId, state)` (clave `dvl:<id>:eval`).
- `createModeSession(moduleId, { modes, initial })`: sesión lista para módulos sin almacén propio. Cada módulo ofrece
  solo los modos que tengan sentido para él.
- El armazón aporta la mecánica (diálogo del candado, menú de preguntas, tarjeta de pregunta). El módulo aporta las
  preguntas (`QuestionContent`) y decide qué oculta con el candado. No hay IA en ejecución.
- `QuestionCard` nunca muestra la respuesta con el candado puesto, aunque se hubiera revelado antes. Aun así, el
  módulo **debe** retirar la pregunta proyectada al cambiar de modo y ocultar por su cuenta explicaciones y objetivos.
- El modo evaluación es un control pedagógico de aula, no una medida de seguridad
  ([limitaciones](limitaciones-y-evolucion.md#modo-evaluación-alcance-y-modelo-de-amenazas)).

### 4. Armazón (`shared/simulation-shell`)

`SimulationShell` recibe todo por propiedades y ranuras:

| Propiedad | Para qué |
|---|---|
| `identity`, `rootClass`, `style` | Identidad del módulo, su clase raíz de estilos y sus variables CSS |
| `mode`, `display` | Modo actual y preferencias de tipografía y movimiento |
| `playback` | Controlador, o `null` si el módulo no reproduce nada |
| `shortcuts` | Atajos propios (`keys`), qué cierra Esc (`onEscape`) y regiones desplazables propias |
| `panels`, `onPanels` | Qué paneles están abiertos y cómo cambiarlos (política de superposición en compacto) |
| `sizes` | Tamaños de los divisores; sin `sizes` no hay divisores |
| `header`, `controls`, `stage`, `caption`, `metrics`, `side`, `drawer`, `announcer` | Regiones. Una región sin contenido no se dibuja |

`ShellHeader` y `ShellControls` son opcionales: resuelven la cabecera y la barra habituales. Capítulos, variantes,
objetivo, glosario, reloj, línea de tiempo, velocidades, modos, conmutadores y herramientas de evaluación solo
aparecen si el módulo los entrega. Un módulo puede pasar su propia cabecera o barra en la ranura correspondiente.

Atajos comunes que resuelve el armazón: Espacio, ← →, R y F. Esc llama a `onEscape`: cada módulo decide qué cierra
(selección, pregunta, panel superpuesto). El resto de teclas son del módulo (`keys`).

### 5. Inspectores y código

- `InspectorPanel` es un contenedor (rótulo, título, cierre, cuerpo desplazable). El contenido es libre: una tabla,
  un grafo, un antes y después. `PropertyList` y `OperationHistory` son ayudas, no obligaciones.
- `CodeListing` recibe las líneas y el índice de la instrucción activa. No sabe quién decide ese índice.

### 6. Estilos

- Las clases de `sim-shell.css` y `shell-panels.css` son un contrato compartido, todas bajo `.app`.
- Las hojas del módulo van bajo su clase raíz (`rootClass`) con anidamiento nativo, y sus `@keyframes` con prefijo.
- El color de realce del listado y del inspector es la variable `--lane` (por defecto `--source`).
- Si el módulo usa las ranuras `metrics` o `drawer`, su contenedor **debe** llevar la clase `.metrics` o `.drawer` y
  ser enfocable (`tabIndex={-1}`): la política de paneles le pasa el foco en la maquetación compacta. El panel
  lateral (`.side-col`) lo dibuja el armazón. Estas dos ranuras y los divisores (`sizes`) solo los ejercita hoy
  Batch vs. Stream.
- Textos por defecto todavía orientados a Batch vs. Stream: la descripción del modo Laboratorio («inyectar
  incidentes») y el menú «Preguntas del capítulo». El rótulo de estado se cambia con `statusLabels`.

## Guía: incorporar un simulador

1. **Especificación.** Completar [plantilla-especificacion-simulador.md](plantilla-especificacion-simulador.md)
   según [simulation-development-standard.md](simulation-development-standard.md).
2. **Dominio puro.** En `src/simulations/<id>/` escribir el modelo como funciones puras y determinísticas, con sus
   pruebas unitarias. Sin React. Elegir el motor que convenga: cálculo directo por posición, pasos, máquina de
   estados, o el `Kernel` de eventos discretos si de verdad hay tiempo simulado.
3. **Reproducción.** Elegir la unidad de la posición lógica y entregar un `PlaybackController`
   (`createStepPlayback` o un adaptador). Declarar solo las capacidades reales.
4. **Estado del módulo.** Paneles abiertos, selección, preferencias y modos en un almacén propio (o
   `createModeSession`). Toda clave de almacenamiento lleva el identificador del módulo.
5. **Componer el armazón.** Componente raíz con `SimulationShell`; cabecera y barra con `ShellHeader` y
   `ShellControls`; escenario, explicación, inspector, código y métricas como componentes del módulo en las ranuras.
6. **Estilos** bajo la clase raíz del módulo.
7. **Catálogo y glosario.** `index.ts` con el `SimulationModule` (carga diferida); cambiar la entrada de
   `platform/catalog.ts` de `planned` a `available`; registrar los términos en `shared/glossary/glossary.ts`.
8. **Pruebas.** Dominio (determinismo, invariantes, retroceso); contrato de reproducción; E2E en Chromium y WebKit
   (paso a paso, teclado, modos, evaluación, compacto) y axe. `tests/shared-core.test.ts` ya vigila para cualquier
   simulador las reglas de dependencias (solo `shared`, `platform/contracts` y el propio módulo) y la ausencia de
   ciclos.

Prohibido: importar de otro simulador; importar de `platform` algo distinto de los tipos de `contracts.ts`; añadir a
`shared` lógica o componentes que nombren un dominio (los términos del glosario son la única excepción); escribir
estilos fuera de la clase raíz.

Si falta algo en `shared`, se añade allí **solo** cuando el segundo simulador lo necesita de verdad y se puede
expresar sin nombrar ningún dominio. Si no, se queda en el módulo.

## Ejemplo mínimo con un motor diferente

Fixture real y probado: [`tests/fixtures/tabular/`](../tests/fixtures/tabular). Transforma una tabla fila a fila
(recibir, validar la estructura, normalizar un campo, publicar o rechazar). No usa reloj simulado, eventos discretos
ni `shared/simulation`. No está en el catálogo ni en el build; se sirve en desarrollo desde
`/tests/fixtures/harness.html#/sim/fixture-tabular`.

Motor: el estado es una función pura de la posición.

```ts
// model.ts
export function stateAt(rows, steps, position): TableState { /* aplica los primeros `position` pasos */ }
```

Reproducción, modos y estado de interfaz, sin almacén externo:

```ts
// store.ts
export const playback = createStepPlayback({ steps: STEPS.length, intervalMs: 500 });   // sin velocidades
export const modes = createModeSession('fixture-tabular', { modes: ['presentation', 'exploration', 'evaluation'] });
```

Composición:

```tsx
// TabularApp.tsx (resumen)
const snapshot = usePlaybackSnapshot(playback);
const mode = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
const state = stateAt(ROWS, STEPS, snapshot.position);

<SimulationShell identity={{ id, term: meta.term }} rootClass="fx-tab" mode={mode.mode} display={display}
  playback={playback} panels={panels} onPanels={setPanels} shortcuts={{ onEscape: closeInspector }}
  header={<ShellHeader libraryHref={libraryHref} term={meta.term} playback={snapshot} locked={answersLocked(mode)} />}
  stage={<RowsTable state={state} />}
  caption={<p>{explanation}</p>}
  side={selected ? <RowInspector row={selected} /> : <CodeListing lines={CODE} activeIndex={LINE_OF[step.kind]} … />}
  controls={<ShellControls playback={playback} modes={…} toggles={…} display={display} onDisplay={setDisplay} />} />
```

Qué demuestra (ver `tests/shared-core.test.ts` y `e2e/shell.spec.ts`): integración con el armazón, paso a paso y
retroceso, explicación contextual, inspector especializado, resaltado de código, modo evaluación con estado aislado,
controles según capacidades (no hay velocidad, capítulos ni panel docente) e independencia del motor de
Batch vs. Stream.

## ETL vs. ELT: segundo consumidor del núcleo (Fase 3)

`src/simulations/etl-vs-elt/` se construyó sobre `shared` sin importar nada de Batch vs. Stream (la guarda de
`tests/extensibility.test.ts` lo comprueba). Detalle del módulo en [etl-vs-elt/arquitectura.md](etl-vs-elt/arquitectura.md).

| Clasificación | Piezas |
|---|---|
| Reutilizado sin cambios | `SimulationShell`, `ShellHeader`, `ShellControls`, `createStepPlayback`, `usePlaybackSnapshot`, `createModeSession`, `answersLocked`, `QuestionCard` y el contrato `QuestionContent`, `InspectorPanel`, `PropertyList`, `OperationLog`, `OperationHistory`, `Tabs`, `Icon`, `COMPACT_QUERY`, `ToggleSpec`, atajos (`ShellShortcuts`), glosario |
| Adaptado | `tokenize` y `CodeListing`: marca de comentario configurable (`#` o `--`) para listados SQL. Color del comentario (`.tk-com`) con más contraste en la línea activa |
| Incorporado a `shared` | `shared/teacher/TeacherPanel.tsx` (`TeacherPanel`, `QuestionList`): contenedor del panel del docente con secciones, que ahora usan los dos simuladores. Sus estilos genéricos pasaron de `batch-vs-streaming/styles/panels.css` a `shared/simulation-shell/shell-panels.css` |
| Específico de ETL vs. ELT | Dominio (`domain/`), contenidos (`content/`), almacén y vista (`state/`), diagrama de carriles, las trece vistas, panel de métricas, contenido del panel docente, estilos bajo `.etl` |
| No usado | `shared/simulation` (`Kernel`, `ReplayHistory`): el dominio es tabular y por pasos, no de eventos discretos. `Splitter` y `FitSvg` |

Cada cambio en `shared` tiene pruebas para los dos simuladores: `tests/shared-core.test.ts` (marca de comentario)
y `tests/etl-module.test.ts` (panel del docente renderizado por ambos).

### Decisiones sobre hallazgos heredados

| Id | Decisión | Fundamento |
|---|---|---|
| ARQ3-02 (textos y colores de Batch vs. Stream en `shared`) | **Mantener y documentar** | Con el segundo consumidor los textos resultan válidos para ambos: ETL vs. ELT también tiene capítulos, incidentes y preguntas por capítulo. Los colores `--batch` y `--micro` se reutilizan como alias locales (`--etl`, `--elt`) en `etl.css`; renombrar las variables globales tocaría la interfaz verificada de Batch vs. Stream sin beneficio funcional. Se revisará si un tercer simulador no encaja |
| ARQ3-04 (contrato de reproducción más ancho que su uso) | **Mantener y documentar** | `setSteps` ya tiene consumidor real (ETL vs. ELT lo llama al cambiar de capítulo o de escenario). `elapsedMs`, `simulatedMs` y `progress` siguen sin lector fuera del núcleo; retirarlos es un cambio de contrato que dos pipelines no exigen. `PlaybackController` no se modificó en esta fase |

### Cómo se resolvió el riesgo de las dos tuberías

No hicieron falta dos posiciones lógicas: `compare` devuelve una secuencia global (`Comparison.positions`) que
asigna a cada paso la posición de ETL y la de ELT, y una sola reproducción por pasos la recorre.

### Riesgos vigentes

- `TeacherPanel` tiene dos consumidores con secciones parecidas; un tercero con otra estructura puede pedir ranuras nuevas.
- Un armazón por página y una sola reproducción por módulo.
- La persistencia de preferencias (`loadSettings`) sigue siendo de Batch vs. Stream; ETL vs. ELT no persiste preferencias propias.
- Los estilos genéricos del panel del docente viven en `shell-panels.css`: cambiarlos afecta a los dos simuladores.

## Tercer consumidor: Data Quality & Integrity (Fase 4)

`src/simulations/data-quality/` usa `shared` sin importar de los otros simuladores (guarda de
`tests/extensibility.test.ts`). Detalle en [data-quality/arquitectura.md](data-quality/arquitectura.md).

| Clasificación | Piezas |
|---|---|
| Reutilizado sin cambios | `SimulationShell`, `ShellHeader`, `ShellControls`, `createStepPlayback`, `createModeSession`, `answersLocked`, `QuestionCard`, `InspectorPanel`, `TeacherPanel`, `useMedia`, glosario. `PlaybackController` sin cambios (ARQ4-01) |
| Adaptado | `CodeListing`: el bloque de variables lleva `role="group"` (axe `aria-prohibited-attr`); regresión E2E completa de los tres simuladores |
| Glosario | 24 términos propios y 5 compartidos con ETL; `docs/glosario.md` regenerado |
| Específico | Dominio, contenidos, almacén y vista, matriz paginada, vistas por programa, estilos bajo `.dq` |

Riesgos añadidos: `NumberField` está duplicado en ETL y Data Quality (extraerlo exige regresión de ambos);
`prefers-reduced-motion` del sistema no inicializa el modo reducido del armazón (FE-15, propuesta; resuelto en la
Fase 5, ver abajo).

## Cuarto consumidor: Integración vs. Federación (Fase 5)

`src/simulations/integration-vs-federation/` usa `shared` sin importar de los otros simuladores. Su dominio no importa
ni siquiera el núcleo de eventos discretos (`shared/simulation`); sí usa `shared/random` para el PRNG desde la Fase 6. Detalle en [integration-vs-federation/arquitectura.md](integration-vs-federation/arquitectura.md).

| Clasificación | Piezas |
|---|---|
| Reutilizado sin cambios | `SimulationShell`, `ShellControls`, `createStepPlayback`, `createModeSession`, `CodeListing`, `OperationLog`, `TeacherPanel`, `Tabs`, `useMedia`, glosario |
| Cambios del núcleo durante la fase (retrocompatibles) | **Movimiento** (`motion.ts`, `DisplayControls`; `f8a4a70`): preferencia automática / sin animación / con animación; la automática sigue `prefers-reduced-motion` (resuelve FE-15). **`ShellHeader`**: bajo candado el `<select>` de variantes usa el índice como `value` y no el id, que podía revelar la respuesta. **`useShortcuts`** (`07202ad`): Espacio sobre una casilla, un botón de opción o un `switch` los activa y no reproduce. **`QuestionCard`** (`d0daf24`, R3-06): ya no enfoca «Revelar» al abrirse, así que Espacio no revela la respuesta por accidente |
| Glosario | 14 términos nuevos; `data-lineage` y `data-masking` pasan a compartirse con IvF |
| Específico | Dominio, contenidos, almacén y vista, `PlanDiagram` y vistas por capítulo, estilos bajo `.ivf` |

Los cuatro cambios del núcleo se cubren con pruebas propias (`tests/motion.test.ts`, `e2e/motion.spec.ts`,
`e2e/shell.spec.ts`) y con la regresión E2E de los cuatro simuladores. El candidato a extraer, si otro simulador lo
necesita, es `PlanDiagram`. Para Medallion, ver [preparacion-medallion.md](preparacion-medallion.md).

## Quinto consumidor: Medallion (Fase 6)

`src/simulations/medallion/` usa `shared` sin importar de los otros simuladores (lo comprueba `tests/extensibility.test.ts`). Su dominio solo importa `shared/random` (en `lab.ts`); no importa React, Zustand ni el
núcleo de eventos discretos. Detalle en [medallion/arquitectura.md](medallion/arquitectura.md).

| Clasificación | Piezas |
|---|---|
| Reutilizado sin cambios | `createStepPlayback` (los pasos son las operaciones de la ejecución), `createModeSession('medallion')` (marca `dvl:medallion:eval`), `QuestionCard`, `TeacherPanel`, `QuestionList`, `CodeListing`, `Tabs`, `Splitter`, `FitSvg`, glosario, movimiento (`useReducedMotion`, `sanitizeMotion`) |
| Cambios del núcleo durante la fase (retrocompatibles) | **`shared/random`** (`mulberry32`, `createRng`, `deriveSeed`): extraído de las cuatro copias de ETL vs. ELT, Data Quality, Integración vs. Federación y Batch vs. Stream, con valores dorados que fijan las secuencias previas (`tests/shared-random.test.ts`; `1055693`). **Objetivo en dos líneas** (R3-01): en `src/shared/ui/sim-shell.css`, `.objective` pasa a mostrar como máximo dos líneas (`-webkit-line-clamp: 2`, con `overflow-wrap: anywhere`) y el texto completo queda en `title`; en la maquetación compacta (`.app.compact .objective`) se oculta. Afecta a todos los simuladores que usan `ShellHeader` |
| Glosario | 62 términos con `medallion` en `modules`, varios compartidos con los demás simuladores |
| Específico | Dominio, contenidos, almacén y vista, `Diagram`, `NarrativeCard`, `MetricsPanel`, `RecordInspector`, `SidePanel`, `TeacherDrawer`, `ChapterClosing` y las 22 vistas registradas en `STAGE_VIEWS` (13 archivos en `components/views/`), estilos bajo `.med` |

No se extrajeron `PlanDiagram` de IvF ni la vista de linaje: no hay un segundo consumidor demostrado y los contratos son distintos. El cambio del objetivo se cubre con `e2e/medallion-u.spec.ts` (R3-01) y con la regresión E2E
de los cinco simuladores (ver [medallion/regresion.md](medallion/regresion.md)).

## Qué sigue siendo específico de Batch vs. Stream

| Pieza | Motivo |
|---|---|
| `engine/`, `chapters.ts`, `explain.ts`, `code.ts` (listados) | Dominio |
| `stores/player.ts` | Traza, capítulos, incidentes, parámetros y ritmo pedagógico. Usa las transiciones de modo compartidas |
| `adapters/playback.ts` | Adaptador de dominio: tiempo simulado en ms sobre la traza |
| `Stage`, `WindowsView`, `CasesView`, `NodeDetail`, métricas y gráficas | Visualización del dominio |
| Contenido de `Inspector`, `CodePanel`, `ExplainPanel`, `Reading`, `StatusAnnouncer` | Usan los contenedores compartidos; el contenido es del dominio |
| Contenido de `TeacherDrawer` (parámetros, incidentes, preguntas guiadas) | El contenedor es `shared/teacher/TeacherPanel`; el contenido es del dominio |
| Niveles de profundidad, modalidad temporal o pedagógica | Decisiones pedagógicas de este simulador |
| Persistencia de preferencias (`loadSettings`) | No conviene generalizar todavía: un solo consumidor |
