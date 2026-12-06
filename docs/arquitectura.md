# Arquitectura

## Principio rector

La interfaz no anima nada por su cuenta. El motor produce una **traza** (lista ordenada de operaciones `Op`) y el estado visible es el resultado de aplicar esa traza hasta un cursor. Reproducir, pausar, avanzar y retroceder son movimientos del cursor; por eso la velocidad de reproducción no puede alterar el resultado.

```
SimConfig ──► runSimulation ──► Trace { events, ops, series, endTime }
                                   │
                    History.seek(cursor) ──► SimState ──► componentes React
                                   │
                         applyOp(state, op)  ← única función que muta estado
```

## Pila

| Elemento | Elección | Motivo |
|---|---|---|
| UI | React 19 + TypeScript estricto | Componentes declarativos sobre un estado inmutable por cursor |
| Estado | Zustand | Un único store, sin plantillas |
| Construcción | Vite | Sitio estático, `base: './'` |
| Diagramas y gráficas | SVG propio | Control total del dibujo; sin dependencias de terceros |
| Resaltado de código | Tokenizador propio | El pseudocódigo es pequeño y fijo |
| Pruebas | Vitest + Playwright | Motor sin DOM; flujo real en Chromium |

Dependencias de ejecución: `react`, `react-dom`, `zustand`.

## Estructura

```
src/
  engine/                 Motor puro (sin React ni DOM)
    types.ts              Contratos: SimConfig, SimEvent, Op, SimState, Trace
    clock/kernel.ts       Cola de eventos discretos (heap)
    events/generator.ts   Generación de eventos (explícitos o por semilla)
    processors/           batch.ts (batch y microbatch), stream.ts, rules.ts
    windows/windows.ts    Ventanas, watermark, tardíos
    incidents/catalog.ts  12 incidentes inyectables
    state.ts              createState, applyOp, transiciones válidas
    simulate.ts           runSimulation y series temporales
    history/history.ts    Checkpoints y búsqueda por cursor/tiempo
    metrics/metrics.ts    Métricas derivadas del estado
  scenarios/              Configuraciones predefinidas
  simulations/batch-vs-streaming/
    chapters.ts           13 capítulos, preguntas, casos
    code.ts               Pseudocódigo y mapeo operación → línea
    explain.ts            Explicación pedagógica por operación
    params.ts             Parámetros del laboratorio y sus límites
  stores/player.ts        Reproductor (cursor, capítulo, velocidad, incidentes)
  components/             controls, diagrams, code-editor, pedagogy,
                          event-inspector, charts, teacher
  app/                    App.tsx (layout, atajos), main.tsx
  styles/app.css          Sistema visual
tests/engine.test.ts      Pruebas unitarias
e2e/app.spec.ts           Pruebas de extremo a extremo
scripts/capturas.mjs      Generación de capturas
```

## Regiones de la pantalla

1. **Encabezado**: capítulo, variante, reloj simulado, estado, nivel de profundidad.
2. **Fuente compartida**: los mismos eventos alimentan a todas las arquitecturas.
3. **Comparador**: carriles Batch, (Microbatch) y Streaming sobre un mismo reloj; en los capítulos 9–10, vista de ventanas; en el 12, casos.
4. **Código sincronizado**: `batch.py` / `streaming.py` con la línea de la operación en curso, variables e historial.
5. **Explicación pedagógica**: qué ocurre, por qué, componente, dato, siguiente paso y contraste.
6. **Controles**: transporte, línea de tiempo, velocidad, modos.

Paneles adicionales: inspector de registros, métricas y gráficas, panel del docente (incidentes, parámetros, notas).

## Reproductor

- `tick(dt)` avanza el tiempo simulado con `requestAnimationFrame`; cuando varias operaciones comparten instante se espacian visualmente (260 ms / velocidad) sin modificar el tiempo simulado.
- Los capítulos 1–5 comparten una traza y cada uno es un segmento de tiempo; avanzar más allá del segmento cambia de capítulo.
- El modo guiado pausa en el instante definido por cada pregunta.
- Un incidente inyectado se registra en `floor(t) + 1` y se recalcula la traza: el prefijo anterior al incidente queda idéntico (verificado por prueba).

## Persistencia

Solo preferencias de presentación (velocidad, nivel, paneles visibles) en `localStorage` bajo `dvl:settings:v1`. No se guardan datos personales ni se envía nada a la red.

## Extensión

- **Nuevo escenario**: función en `src/scenarios/index.ts` que devuelva un `SimConfig`.
- **Nuevo capítulo**: entrada en `chapters.ts` (vista, escenario, notas, preguntas).
- **Nuevo incidente**: entrada en `incidents/catalog.ts` y su efecto en la estrategia correspondiente.
- **Nueva simulación** (otro tema): carpeta hermana en `src/simulations/` reutilizando `engine/clock`, `history` y los componentes de reproducción.
