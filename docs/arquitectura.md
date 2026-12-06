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
- Persistencia: preferencias de presentación en `localStorage` (`dvl:settings:v1`), validadas y acotadas al cargar.
  Una marca de «evaluación en curso» en `sessionStorage` (`dvl:batch-vs-streaming:eval`) con la huella del código del
  docente; el código nunca se guarda.
- `window.__dvl` (inspección para pruebas) solo existe en desarrollo o con `VITE_DVL_BENCH=1`; no está en la
  compilación de distribución (verificado sobre el paquete).

## Seguridad

- CSP por `<meta>` inyectada en la compilación de producción (`vite.config.ts`). Sin scripts ni estilos en línea en
  `index.html`. `frame-ancestors` no es aplicable por `<meta>`: si se publica en un servidor, enviarlo por cabecera.
- Sin `fetch`, XHR, WebSocket ni recursos remotos; sin `dangerouslySetInnerHTML`, `eval` ni `new Function`.

## Deuda conocida (documentada, no corregida en esta fase)

| Id | Deuda | Cuándo abordarla |
|---|---|---|
| ARQ-02 / ARQ-07 | `src/styles/app.css` es global, mezcla tokens, primitivas compartidas y clases del módulo, y tiene reglas que se sobrescriben por orden | Antes del segundo módulo: partir en `styles/base.css` y una hoja propia del módulo cargada con su fragmento diferido |
| ARQ-03 | Clave `dvl:settings:v1` sin identificador del módulo | Convención para módulos nuevos: `dvl:<id>:settings:v1`. No se renombra para no perder preferencias guardadas |
| ARQ-04 | `Prio` (prioridades del dominio) vive en `shared/simulation/kernel.ts` | Al llegar el segundo consumidor del kernel |
| ARQ-05 | El glosario compartido conoce los ids de los módulos | Aceptada: es la fuente única de terminología |
| ARQ-08 | `cop` duplicado en el módulo; trampa de foco duplicada en dos diálogos | Extraer un `Dialog` compartido al tercer uso |
| ARQ-09 | `noUncheckedIndexedAccess` desactivado; algunas aserciones `as` evitables | Mejora incremental |
| ARQ-10 | `stores/player.ts` reúne reproducción, modos, preferencias y persistencia | Si se vuelve a tocar: extraer `settings.ts` |
