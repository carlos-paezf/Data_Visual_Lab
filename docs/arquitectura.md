# Arquitectura

Data Visual Lab es una plataforma de simulaciones educativas que se ejecuta por completo en el navegador: sin backend,
sin red y sin servicios de IA. Desde la Fase 2 el código está organizado en tres capas.

```
src/
  platform/      Application Shell: arranque, ruteo, catálogo, biblioteca, contratos
  shared/        Infraestructura reutilizable y opcional: simulación, interfaz, glosario
  simulations/   Un directorio autocontenido por simulador
  styles/        Hoja de estilos (ver «Deuda conocida»)
```

## Regla de dependencias

| Capa | Puede importar de | No puede importar de |
|---|---|---|
| `platform` | `shared` y el `index.ts` de cada módulo (solo en `catalog.ts`) | El interior de los módulos |
| `shared` | Nada del proyecto | `platform`, `simulations` |
| `simulations/<id>` | `shared` y **tipos** de `platform/contracts.ts` | Otros módulos, resto de `platform` |

Verificado por revisión independiente (búsqueda de rutas de importación): sin violaciones.

## Application Shell (`src/platform`)

| Archivo | Responsabilidad |
|---|---|
| `main.tsx` | Arranque de React y carga de estilos |
| `Shell.tsx` | Decide qué se muestra: biblioteca o un módulo. Fija `document.title` |
| `router.ts` | Ruteo por fragmento: `#/` (biblioteca) y `#/sim/<id>`. El id se valida con `/^[a-z0-9-]+$/` |
| `catalog.ts` | Lista de simulaciones: 1 disponible y 10 planificadas (sin código ni enlace) |
| `contracts.ts` | Contratos de extensión |
| `Library.tsx` | Pantalla principal. Las planificadas se rotulan «Planificada · no disponible» |

### Contratos de extensión

```ts
interface SimulationMeta   { id; title; term; summary; topics }
interface SimulationProps  { libraryHref }
interface SimulationModule { meta: SimulationMeta; load: () => Promise<{ default: ComponentType<SimulationProps> }> }
type CatalogEntry = { status: 'available'; module: SimulationModule } | { status: 'planned'; meta: SimulationMeta }
```

- El contrato no impone ningún modelo de ejecución: un módulo puede usar eventos discretos, pasos, una máquina de
  estados o cálculo directo.
- La unión discriminada impide abrir una entrada `planned`: no tiene `load`.
- `load` es una importación dinámica: el código de un módulo no se descarga hasta abrirlo.

**Añadir un simulador** = carpeta en `src/simulations/<id>/` con un `index.ts` que exporte su `SimulationModule` +
cambiar su entrada en `catalog.ts` de `planned` a `available` + registrar sus términos en el glosario. El proceso y los
criterios están en [simulation-development-standard.md](simulation-development-standard.md).

## Infraestructura compartida (`src/shared`)

| Ruta | Contenido | Estado |
|---|---|---|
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
| `src/shared/ui/sim-shell.css` | Compartida | Armazón de un simulador: `.app`, cabecera, `.stage`, `.side-col`, `.drawer`, `.metrics`, `.caption`, `.controls`, línea de tiempo, maquetación compacta | El módulo (se descarga con su fragmento diferido) |
| `simulations/batch-vs-streaming/styles/diagram.css`, `panels.css` | Módulo | Todo bajo `.bvs { … }` (anidamiento nativo); `@keyframes` con prefijo `bvs-` | El módulo |

Reglas: una hoja de módulo no escribe fuera de su clase raíz; las hojas compartidas no nombran clases de un módulo
(`tests/extensibility.test.ts` lo comprueba). Las clases de `sim-shell.css` son un contrato: cambiarlas afecta a todos
los simuladores. Los componentes que las usan (cabecera, controles, panel docente) viven todavía dentro del módulo
(ver ARQ2-01).

## Lienzo adaptable y maquetación compacta (Fase 2.1)

- `shared/ui/FitSvg.tsx`: el diagrama se dibuja en unidades de usuario para el tamaño real de su contenedor
  (`useBox`), no en un `viewBox` fijo que se escala. Factor `k = max(min(W/minW, H/minH), suelo)`; el suelo es la
  escala tipográfica del usuario: una unidad nunca mide menos de 1 px en ninguna resolución. Si el contenido no cabe,
  el lienzo se desplaza dentro de su región (enfocable y desplazable con el teclado); el documento no.
- `shared/ui/hooks.ts`: `COMPACT_QUERY = (max-width: 1899px), (max-height: 999px)` y
  `DRAWER_OVER_QUERY = (max-width: 2299px)`. En compacto los paneles (código, métricas, docente) son superposiciones
  bajo demanda; bajo el diagrama queda una franja con la explicación de la operación (`Caption`). Por encima del
  umbral se conserva la maquetación acoplada con divisores; hasta 2300 px el panel del docente se superpone.
- Política de superposiciones (`useOverlayPolicy` en `app/App.tsx`): al entrar en compacto se cierran y al salir se
  restablecen; se abre una a la vez; el detalle de un componente cierra métricas y docente; el foco pasa al panel
  abierto y vuelve a su conmutador al cerrarlo con Esc. Solo cambian indicadores de presentación, nunca el motor.
- El diagrama reduce información antes que tamaño: fichas compactas, resúmenes de particiones y textos abreviados
  según el ancho disponible (`fitParts`).

## Convenciones para un módulo nuevo

- Contrato: `SimulationModule` (`meta` + `load`) y `SimulationProps` (`libraryHref`, `meta`). El shell y la biblioteca
  reciben el catálogo (`Shell({ catalog })`, `findModule`), de modo que un módulo se puede montar en pruebas sin
  registrarlo. `tests/fixtures/minimal-module.ts` es el ejemplo mínimo (no visible para el usuario).
- Almacenamiento: toda clave lleva el identificador del módulo (`dvl:<id>:settings:v1`, `dvl:<id>:eval`).
- Prioridades del núcleo de eventos: cada módulo define las suyas (`engine/prio.ts`); `Kernel.at` recibe un número.
- Gancho de inspección para pruebas: hoy `window.__dvl` es el almacén de Batch vs. Stream. Un módulo nuevo debe
  registrar el suyo con otro nombre (`window.__dvl_<id>`) y solo en desarrollo o con `VITE_DVL_BENCH=1`.

## Deuda conocida

| Id | Deuda | Estado tras la Fase 2.1 |
|---|---|---|
| ARQ-02 / ARQ-07 | Hoja de estilos global y reglas dependientes del orden | **Corregido**: estilos por capas; reglas del módulo bajo `.bvs`. Residuo: `!important` en `diagram.css` para imponerse a los atributos de presentación del SVG |
| ARQ-03 | Clave de preferencias sin identificador del módulo | **Corregido**: `dvl:batch-vs-streaming:settings:v1` (se lee la clave anterior si no existe la nueva) |
| ARQ-04 | `Prio` en el núcleo compartido | **Corregido**: `engine/prio.ts` del módulo |
| ARQ-05 | El glosario compartido conoce los ids de los módulos | Aceptada: es la fuente única de terminología |
| ARQ-08 | `cop` duplicado en el módulo; trampa de foco duplicada en dos diálogos | Diferida: extraer un `Dialog` compartido al tercer uso |
| ARQ-09 | `noUncheckedIndexedAccess` desactivado; algunas aserciones `as` evitables | Diferida: mejora incremental |
| ARQ-10 | `stores/player.ts` reúne reproducción, modos, preferencias y persistencia | Diferida: es la pieza que más se copiaría (ver ARQ2-01) |
| ARQ-11 | `ReplayHistory`: contratos implícitos (orden por `t`, `apply` muta) | Parcial: documentado y ejercitado por el módulo de prueba |
| ARQ2-01 | No hay armazón de simulador reutilizable como componentes: cabecera, controles, línea de tiempo, modos, panel docente, bucle de reproducción y atajos están en el módulo, atados a su almacén | **Decisión pendiente antes de ETL vs. ELT**: extraer a `shared/` lo mínimo (marco, transporte y línea de tiempo por props, `usePlayback`, `useShortcuts`) o copiar y extraer al cerrar el segundo módulo |
