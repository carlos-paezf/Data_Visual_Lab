# Benchmarks de la interfaz · Data Lineage

Fecha: 2026-12-10. Datos completos: [`bench-results/dl-ui-produccion.json`](../../bench-results/dl-ui-produccion.json). Script: [`scripts/bench-dl-ui.mjs`](../../scripts/bench-dl-ui.mjs).

Este documento cubre la **interfaz** (React en Chromium y WebKit sobre una compilación de producción). El dominio (motor, consultas, estimador del laboratorio, cotas de filas) se midió aparte en Node: ver la sección «Data Lineage» de [../benchmarks.md](../benchmarks.md#data-lineage-motor-y-consultas-cierre-e-10-de-diciembre-de-2026).

## Entorno y método

- **Compilación:** de producción con el gancho `VITE_DVL_BENCH=1`, en el directorio temporal `dist-bench-dl-tmp` (borrado al terminar), servida con `vite preview` en un puerto libre distinto de 5173. El gancho es `window.__dvl_dl = { store, playback, modes }` (`state/store.ts`).
- **Comando:** `node scripts/bench-dl-ui.mjs` (todo por defecto: `BENCH_REPS=3`). Duración total ≈ 5 min 50 s.
- **Commit:** `68fd498`. El JSON marca `arbol_con_cambios: true` porque el script y este documento aún no estaban versionados.
- **Equipo:** Intel Core i5-12450HX (12 hilos), 23,7 GB de RAM, Windows 11 (10.0.26300), Node 22.15.
- **Navegadores:** Chromium 159.0.8154.6 y WebKit 27.2 de Playwright, headless. Firefox no se probó.
- **Repeticiones:** 1 de calentamiento (descartada) y 3 medidas por caso. Con n = 3 el p95 coincide con el máximo y es solo indicativo; en el laboratorio las muestras son más (12 por cambio y 42 envíos de diagnóstico, ver abajo).
- **Tiempos:** `performance.now()` dentro de la página. «Pintado» incluye dos `requestAnimationFrame` seguidos tras la acción. El suelo teórico es ≈ 33 ms a 60 Hz; en Chromium headless algunas cifras salen por debajo (4–9 ms) porque los fotogramas no están ligados a un vsync fijo, así que en Chromium léase «pintado» como cota de la respuesta y no como medida de fotogramas por segundo. En WebKit el suelo se cumple (≈ 31–33 ms).
- **Qué se mide:**
  - **Capítulos** (1920×1080, los 16; 1280×720 en 1, 4, 9, 12 y 16): `setChapter` desde otro capítulo, cambio de variante (`setVariant`), `playback.seek` a la mitad y al final, y 30 pasos consecutivos con `playback.step(1)` (mediana, p95 y máximo por paso). El capítulo 16 tiene 14 variantes (casos A–N); los capítulos 10, 11 y 13 tienen 5 variantes, el 7, el 9 y el 12 tienen 3 y los demás 2.
  - **Modos** (capítulos 1, 9 y 16): presentación, evaluación (con clave) y exploración.
  - **Laboratorio del capítulo 16:** ver la sección siguiente. Una página nueva por repetición.
  - **Consola, tareas largas y paquete:** errores y advertencias de consola; `longtask` (solo Chromium); chunk(s) de JS que contienen el módulo.
- **WebKit:** no ofrece `performance.memory` ni `PerformanceObserver` de `longtask`. Esos campos quedan en `null` en el JSON: «no medido», no «sin tareas largas». El script no mide heap.

## Laboratorio (capítulo 16): qué expone realmente la interfaz

**La interfaz no permite elegir filas de origen ni versiones.** El laboratorio del capítulo 16 tiene dos partes (`components/views/LabWorkspace.tsx`):

1. **Diagnóstico:** marcar hasta dos de los 12 incidentes del catálogo y pulsar «Enviar diagnóstico» (14 casos; `evaluateDiagnosis`, sin cómputo del motor).
2. **Experimento de predicción:** 3 cambios predefinidos × 4 predicciones. «Comprobar» llama a `labExecute` con **`LAB_DEFAULTS`** (40 filas de origen, 1 versión) y contrasta con el oráculo. El resultado se memoriza por (cambio, predicción) en `state/lab.ts`.

Por eso no se puede reproducir por la interfaz el barrido por volumen que sí hace el Node ni se activa el estimador de costo (`LAB_WARN_MS` 1000, `LAB_REJECT_MS` 3000, `MAX_SOURCE_ROWS_EXPERIMENTAL` 10 000): con 40 filas nunca hay aviso ni rechazo. Todas las comprobaciones fueron evaluables (`rechazado = 0`), la respuesta del motor coincidió con el oráculo en el 100 % y no hubo errores de consola.

Se midió el clic hasta el resultado pintado, en frío (primera vez de cada combinación en la página: cómputo real) y memorizado (misma combinación otra vez), 12 muestras por cambio (3 páginas × 4 predicciones), y el envío del diagnóstico en los 14 casos × 3 páginas = 42 muestras.

### Chromium 159 (1920×1080)

Mediana / p95 en ms.

| Acción | Total hasta pintado | Resultado en el DOM (sin pintado) | Tarea larga máx. |
|---|---|---|---|
| Comprobar, «borrar», en frío | 28,4 / 30,3 | 9,4 / 13,2 | 0 |
| Comprobar, «ciudad-total», en frío | 29,0 / 46,3 | 9,6 / 14,0 | 0 |
| Comprobar, «ciudad-bogota», en frío | 27,7 / 30,8 | 8,6 / 11,6 | 0 |
| Comprobar, memorizado (3 cambios) | 29,0–29,3 / 29,8–31,4 | 2,8–3,0 / 3,6–7,3 | 0 |
| Enviar diagnóstico (42 envíos) | 28,9 / 29,9 | 2,9 / 6,4 | 0 |

### WebKit 27.2 (1920×1080)

| Acción | Total hasta pintado | Resultado en el DOM (sin pintado) |
|---|---|---|
| Comprobar, «borrar», en frío | 76,0 / 100 | 31 / 46 |
| Comprobar, «ciudad-total», en frío | 74,5 / 106 | 31,5 / 47 |
| Comprobar, «ciudad-bogota», en frío | 74,0 / 77 | 31 / 39 |
| Comprobar, memorizado (3 cambios) | 59–62 / 66–77 | 16 / 17–20 |
| Enviar diagnóstico (42 envíos) | 65,5 / 88 | 19 / 23 |

**Lectura.**
- El cómputo en frío es pequeño: pasar de memorizado a frío añade ≈ 6 ms en Chromium (DOM 3 → 9 ms) y ≈ 15 ms en WebKit (DOM 16 → 31 ms). El resto es renderizado de React y pintado.
- La combinación por defecto («borrar» con «cambia») sale barata incluso en frío (DOM 2,9 ms en Chromium y 15–16 ms en WebKit en las 3 páginas medidas). Los datos sugieren que ya está calculada al abrir el capítulo; no se verificó en el código.
- El envío de un diagnóstico cuesta lo mismo que cualquier otro cambio de estado de la interfaz (≈ 29 ms en Chromium, ≈ 66 ms en WebKit, incluido el pintado). El peor envío fue de 30,6 ms en Chromium y 100 ms en WebKit.
- Ninguna acción del laboratorio produjo tareas largas en Chromium.

## Navegación por capítulos (1920×1080)

Mediana por capítulo, en ms, con pintado incluido. Rango = mínimo–máximo entre los 16 capítulos de la mediana de cada capítulo; p95 máx. = mayor p95 (n = 3, indicativo).

| Acción | Chromium: rango de medianas | Chromium: p95 máx. | WebKit: rango de medianas | WebKit: p95 máx. |
|---|---|---|---|---|
| Cambiar de capítulo | 4,2–33,3 | 34,8 | 32–47 | 49 |
| Cambiar de variante | 7,2–33,2 | 34,2 | 29–32 | 46 |
| Saltar a la mitad (`seek`) | 32,7–34,1 | 34,9 | 30–60 | 62 |
| Saltar al final (`seek`) | 11,1–31,7 | 33,8 | 30–39 | 46 |
| Paso a paso, mediana de 30 pasos | 33,2–33,4 | — | 31–47 | — |
| Paso a paso, p95 de 30 pasos | 34,1–34,6 | 34,6 | 47–62 | 62 |
| Paso a paso, máximo | 35,3 | — | 63 | — |

Ninguna acción tardó más de 35 ms en Chromium ni más de 63 ms en WebKit. La parte síncrona (`_sync_ms`: lo que bloquea el hilo hasta que `setChapter` vuelve) fue ≤ 0,3 ms en Chromium y ≤ 1 ms en WebKit: el render ocurre después, dentro del fotograma. Chromium no registró ninguna tarea larga.

### Por capítulo (mediana / p95 en ms; pasos = pasos de reproducción del capítulo)

| Cap. | Pasos | Cambiar Chromium | Cambiar WebKit | Variante C / W | Al final C / W | Paso p95 C / W |
|---|---|---|---|---|---|---|
| 1 | 35 | 5,5 / 6,4 | 47 / 48 | 27,2 / 31 | 26,0 / 32 | 34,5 / 61 |
| 2 | 35 | 6,8 / 19,5 | 32 / 49 | 20,6 / 32 | 25,7 / 31 | 34,4 / 61 |
| 3 | 35 | 7,2 / 21,1 | 33 / 33 | 8,7 / 31 | 25,7 / 32 | 34,2 / 61 |
| 4 | 35 | 6,3 / 7,2 | 33 / 35 | 33,2 / 31 | 26,1 / 31 | 34,1 / 60 |
| 5 | 35 | 4,6 / 34,0 | 33 / 48 | 13,1 / 31 | 23,5 / 31 | 34,4 / 47 |
| 6 | 35 | 4,7 / 10,0 | 33 / 34 | 32,3 / 30 | 18,6 / 32 | 34,2 / 61 |
| 7 | 35 | 8,7 / 18,4 | 33 / 33 | 20,1 / 31 | 23,7 / 31 | 34,1 / 61 |
| 8 | 35 | 4,9 / 5,1 | 32 / 33 | 16,6 / 32 | 21,9 / 31 | 34,6 / 59 |
| 9 | 35 | 9,2 / 34,8 | 34 / 34 | 15,2 / 31 | 11,1 / 31 | 34,3 / 61 |
| 10 | 69 | 6,0 / 6,8 | 34 / 47 | 27,6 / 32 | 20,6 / 32 | 34,4 / 60 |
| 11 | 35 | 4,2 / 12,5 | 33 / 48 | 7,2 / 31 | 24,0 / 31 | 34,6 / 60 |
| 12 | 69 | 33,3 / 34,4 | 33 / 34 | 20,5 / 31 | 20,2 / 32 | 34,5 / 61 |
| 13 | 35 | 7,7 / 19,0 | 34 / 49 | 20,0 / 29 | 31,7 / 33 | 34,4 / 62 |
| 14 | 35 | 4,3 / 6,2 | 34 / 46 | 26,3 / 31 | 25,2 / 31 | 34,4 / 61 |
| 15 | 35 | 7,9 / 32,8 | 33 / 33 | 7,2 / 32 | 16,1 / 39 | 34,3 / 61 |
| 16 | 35 | 4,9 / 5,3 | 32 / 49 | 20,3 / 31 | 26,2 / 30 | 34,3 / 61 |

(C = Chromium, W = WebKit. El «paso a paso» usa los primeros 30 pasos.) Las diferencias entre capítulos en Chromium (4–9 ms frente a 33 ms) están dentro del ruido del vsync de Chromium headless descrito arriba; no indican capítulos más costosos. Los DOM al abrir un capítulo van de 235 a 479 elementos y, al final de la reproducción, de 235 a 532.

### Viewport 1280×720 (capítulos 1, 4, 9, 12 y 16)

| Acción | Chromium: rango de medianas | Chromium: p95 máx. | WebKit: rango de medianas | WebKit: p95 máx. |
|---|---|---|---|---|
| Cambiar de capítulo | 4,7–11,2 | 15,0 | 32–65 | 79 |
| Cambiar de variante | 17,6–33,6 | 34,1 | 29–56 | 82 |
| Saltar a la mitad | 32,7–33,9 | 34,2 | 45–54 | 77 |
| Saltar al final | 23,4–32,5 | 33,5 | 32–48 | 57 |
| Paso a paso, p95 | 34,2–34,6 | 34,6 | 60–84 | 84 |
| Paso a paso, máximo | 35,6 | — | 115 | — |

El peor caso de toda la prueba es WebKit a 1280×720 en los capítulos 9, 12 y 16 (pasos de hasta 115 ms y cambios de capítulo de hasta 79 ms de p95). Sigue por debajo de 120 ms.

## Cambio de modo (1920×1080)

Mediana / p95 en ms hasta el pintado (n = 3). Todas las llamadas `setMode` fueron aceptadas; la parte síncrona fue ≤ 0,3 ms en Chromium y ≤ 1 ms en WebKit.

| Capítulo | Presentación C | Evaluación C | Exploración C | Presentación W | Evaluación W | Exploración W |
|---|---|---|---|---|---|---|
| 1 | 6,7 / 31,4 | 19,9 / 24,9 | 25,7 / 26,6 | 32 / 62 | 32 / 47 | 32 / 32 |
| 9 | 17,2 / 32,8 | 22,5 / 26,2 | 25,1 / 25,7 | 32 / 35 | 32 / 33 | 31 / 36 |
| 16 | 31,0 / 32,7 | 18,6 / 20,6 | 24,9 / 25,0 | 31 / 31 | 32 / 35 | 31 / 31 |

## Consola, tareas largas y paquete

- **Consola:** 0 errores y 0 advertencias en las dos corridas (Chromium y WebKit).
- **Tareas largas (Chromium):** ninguna en capítulos, variantes, saltos, pasos, modos ni laboratorio. En WebKit no se mide.
- **Paquete:** el chunk que contiene el módulo es `App-CMBqi2b9.js`: 464.192 B, **134.393 B en gzip** (gzip nivel por defecto de Node; Vite lo informa como 135,61 kB). Es el único chunk con las cadenas distintivas del laboratorio (`lab-experiment`, `lab-diagnosis`). En total la compilación tiene 17 chunks JS con 3.879.869 B (1.129.508 B en gzip).

## Capacidad del laboratorio que se desprende de las cifras

- **Capacidad medida por la interfaz: 40 filas de origen, 1 versión** (`LAB_DEFAULTS`), que es la única configuración que la interfaz puede ejecutar. En ella el experimento tarda, de clic a resultado pintado, ≤ 46 ms en Chromium (en frío, p95) y ≤ 106 ms en WebKit, sin tareas largas ni aviso del estimador.
- **Capacidad oficial y experimental por volumen: no hay medición de interfaz.** Las cotas `MAX_SOURCE_ROWS_OFFICIAL = 1 000` (marcador) y `MAX_SOURCE_ROWS_EXPERIMENTAL = 10 000` solo tienen respaldo medido en Node (≈ 0,36 s de `runPipeline` y ≈ 0,7–1 s de impacto efectivo a 10 000 filas; `labExecute` con hipótesis ≈ 0,16 s a 1 000 × 1 y ≈ 2,9 s a 10 000 × 1; el estimador rechaza lo que pasa de 3 s). Esas cifras no incluyen React ni el pintado y no deben citarse como capacidad de la interfaz.
- **Costo fijo de la interfaz:** por encima del cómputo, la interfaz añade ≈ 3 ms (Chromium) o ≈ 16 ms (WebKit) de render de React hasta el DOM y otros ≈ 26 ms (Chromium) o ≈ 44 ms (WebKit) hasta el pintado (dos fotogramas), según las comprobaciones memorizadas. Si en el futuro el formulario ofrece filas o versiones, habrá que repetir este benchmark con esos controles y ampliar `bench-dl-ui.mjs` antes de declarar una capacidad de interfaz.
- El cálculo del laboratorio es síncrono en el hilo principal (sin Web Workers), así que los tiempos dependen del equipo. Ver [limitaciones.md](limitaciones.md).

## Límites de esta medición

- Una sola máquina; Firefox no se probó.
- n = 3 por capítulo y por modo: el p95 es indicativo.
- WebKit no mide tareas largas ni memoria.
- El script no mide el heap ni el renderizado de gráficos con volúmenes grandes, porque la interfaz no los ofrece.
