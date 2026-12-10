# Benchmarks de rendimiento

Mediciones reproducibles de la Fase 2. Los datos crudos están en `bench-results/*.json`.

## Entorno y alcance

- Equipo de desarrollo del autor (Windows 11, Node 22.15, Chromium de Playwright). **Los valores absolutos dependen del equipo**: lo comparable son las proporciones antes/después y el orden de magnitud.
- Solo se midió en **Chromium**. Firefox y WebKit no están instalados en este entorno: su rendimiento **no está medido**.
- Carga: 50 eventos/s, 5 % de eventos inválidos, semilla 42. Perfil *equilibrado*: Streaming con 8 consumidores y 8 particiones, 100 ms por evento. Perfil *saturado* (solo motor): la carga supera la capacidad.
- El heap es orientativo. En Node depende de cuándo actúa el recolector (una medición llegó a ser negativa y no debe leerse como dato); en el navegador se usa `performance.memory`, que solo existe en Chromium.

## Cómo repetirlos

Motor (sin navegador):

```powershell
$env:BENCH_LABEL = 'motor'; npm run bench
```

Interfaz, sobre el servidor de desarrollo activo (`npm run dev`):

```powershell
node scripts/bench-ui.mjs ui-desarrollo
```

Interfaz, sobre una compilación de producción con el gancho de medición habilitado:

```powershell
$env:VITE_DVL_BENCH = '1'; npx vite build --outDir dist-bench
```

```powershell
npx vite preview --outDir dist-bench --port 4174 --strictPort
```

```powershell
$env:BENCH_URL = 'http://localhost:4174/'; node scripts/bench-ui.mjs ui-produccion
```

`scripts/perfil-ui.mjs` obtiene un perfil de CPU del hilo principal con el mismo escenario.

## Causa raíz del bloqueo del laboratorio

El perfil de CPU con 10 000 eventos (6,1 s de hilo principal para cargar, saltar e inyectar un incidente) repartía el tiempo así:

| Coste | Tiempo | Origen |
|---|---|---|
| Copias profundas (`structuredClone`) | ≈ 2,0 s | `History` guardaba 48 checkpoints del estado completo, cada uno O(eventos) |
| Comparación de props de React (solo en desarrollo) | ≈ 1,45 s | `sim` y `trace` se pasaban como props a `Lane`, `Source`, `Editor` y `Chart`; React 19 en desarrollo recorre las props que cambian para su registro de rendimiento |
| Recolector de basura | ≈ 0,9 s | Consecuencia de las dos anteriores |
| Reaplicar operaciones (`History.seek`) | ≈ 0,6 s | Lineal en operaciones; inevitable al saltar hacia delante |
| Formato de números (`toLocaleString`) | ≈ 0,5 s | El motor redacta una nota por operación y cada llamada creaba un formateador nuevo |

No era un problema de volumen de nodos: el diagrama ya usa representación agregada por encima de 150 eventos y el DOM se mantiene en torno a 1 500 nodos con cualquier volumen. Bajar el tope de eventos solo ocultaba estos costes.

## Cambios aplicados

1. **Formateadores reutilizados** en el motor (`Intl.NumberFormat` creado una vez). La simulación de 10 000 eventos pasa de 679 ms a 219 ms.
2. **Checkpoints proporcionales al tamaño**: 48 hasta 12 000 operaciones y menos a partir de ahí (mínimo 12). Reproducir toda la traza de 10 000 eventos pasa de 3 225 ms a 880 ms; retroceder sigue costando < 70 ms.
3. **`sim` y `trace` se leen del almacén**, no por props. Inyectar un incidente con 10 000 eventos en desarrollo pasa de 4 517 ms a 266 ms.
4. Ya existían desde la Fase 1 y se conservan: recálculo diferido 180 ms al soltar un deslizador y render agregado por encima de 150 eventos.

No se introdujo un Web Worker: tras los cambios, el recálculo con el tope del laboratorio queda por debajo de ~120 ms, y la medición no lo justifica.

## Motor (`npm run bench`), perfil equilibrado

| Eventos | Operaciones | Simular antes → después (ms) | Reproducir todo antes → después (ms) | Retroceder (ms) | Métricas (ms) |
|---:|---:|---:|---:|---:|---:|
| 100 | 1 814 | 10,7 → 6,3 | 22,7 → 34,0 | 1,2 | 0,10 |
| 500 | 7 501 | 45,6 → 17,2 | 153,1 → 139,2 | 3,0 | 0,35 |
| 1 500 | 21 305 | 116,3 → 63,0 | 402,8 → 253,3 | 8,2 | 0,45 |
| 3 000 | 42 035 | 211,6 → 72,0 | 859,1 → 234,3 | 18,3 | 0,82 |
| 10 000 | 138 599 | 678,6 → 219,4 | 3 225,0 → 880,3 | 69,1 | 3,28 |

Generar los eventos cuesta menos de 6 ms en todos los casos. Un paso adelante cuesta menos de 0,4 ms. Con 100 eventos la diferencia de «reproducir todo» está dentro del ruido de la medición.

Perfil saturado (después): simular 2,6 / 8,9 / 23,0 / 61,6 / 136,7 ms y reproducir todo 23 / 119 / 347 / 361 / 618 ms para 100 / 500 / 1 500 / 3 000 / 10 000 eventos.

## Interfaz, compilación de producción (después)

| Eventos | Recalcular y pintar (ms) | Ir al final y pintar (ms) | Retroceder y pintar (ms) | Inyectar incidente y pintar (ms) | FPS a 4× | Peor frame (ms) | Tareas largas | Nodos DOM | Heap (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 16 | 75 | 34 | 34 | 60 | 18,5 | 0 | 1 663 | 9 |
| 500 | 27 | 84 | 33 | 86 | 60 | 18,4 | 0 | 1 489 | 23 |
| 1 500 | 46 | 133 | 33 | 71 | 60 | 22,6 | 0 | 1 489 | 50 |
| 3 000 | 54 | 144 | 29 | 116 | 60 | 30,8 | 0 | 1 492 | 43 |
| 10 000 | 180 | 465 | 66 | 258 | 61 | 19,4 | 0 | 1 506 | 172 |

«Y pintar» incluye dos fotogramas de espera (≈ 33 ms), que es el suelo de la medición; por eso «paso y pintar» vale ≈ 33 ms en todos los tamaños y no se tabula. Las tareas largas (> 50 ms) se contaron durante 3 s de reproducción a 4×.

## Interfaz, servidor de desarrollo (antes → después)

| Eventos | Recalcular y pintar (ms) | Ir al final y pintar (ms) | Inyectar incidente y pintar (ms) | FPS a 4× |
|---:|---:|---:|---:|---:|
| 100 | 74 → 330* | 73 → 74 | 100 → 34 | 57 → 57 |
| 500 | 83 → 70 | 109 → 153 | 167 → 83 | 58 → 57 |
| 1 500 | 151 → 43 | 258 → 146 | 499 → 83 | 56 → 56 |
| 3 000 | 534 → 61 | 555 → 154 | 1 087 → 117 | 57 → 56 |
| 10 000 | 1 314 → 174 | 1 654 → 439 | 4 517 → 266 | 44 → 46 |

\* Primera carga de la serie: incluye el calentamiento del servidor de desarrollo, no es representativa.

## Conclusiones y límites declarados

- **Tope del laboratorio: 3 000 eventos** (antes 1 500). Hasta ahí, recalcular cuesta ≈ 55–120 ms y la reproducción se mantiene en 56–60 fps en Chromium.
- **10 000 eventos se midieron pero no se ofrecen en la interfaz**: funcionan (180–470 ms por acción, 60 fps en producción), pero el heap sube a ≈ 170 MB y saltar al final se acerca al medio segundo. No se declaran soportados.
- Por encima de 10 000 eventos **no hay medición**.
- No se midió en Firefox ni WebKit, ni en equipos de gama baja.
- Volumen lógico y visual están separados: el motor procesa todos los eventos; el diagrama dibuja paquetes individuales hasta 150 eventos y contadores agregados por etapa a partir de ahí.

## Verificación independiente (revisor de rendimiento)

Un revisor distinto del implementador repitió las mediciones (crudos en `bench-results/rev-*.json`).

| Medición (3 000 eventos, 4x) | Desarrollo | Producción |
|---|---|---|
| FPS con 10 gráficas + Lectura del resultado | 58,5–60,3 (repetición: 40–55) | 59,5–60,3 |
| Peor fotograma / tareas largas | 23–47 ms / 0 (repetición: hasta 77 ms / 14) | 20–51 ms / 0 |
| Perfil saturado, 6 gráficas × 2 pestañas | — | 58–60 fps, 0 tareas largas |
| 10 000 eventos (no ofrecido) | 33 fps | 54–60 fps, ≤ 1 tarea larga |
| Clic en pausa hasta pintar | 9–21 ms | 7–10 ms |
| Heap tras GC, 0 → 30 recálculos | 36,5 → 59,7 MB (estable) | 32,9 → 40,4 MB (estable) |
| `setParam` síncrono | 38–71 ms | 51–105 ms |

Precisiones que corrigen este documento:

- La cifra «56–60 fps» de la reproducción **vale para la compilación de producción**. En desarrollo el revisor obtuvo
  43–53 fps con `scripts/bench-ui.mjs` (y 33 fps con 10 000 eventos); depende de la carga del equipo.
- `scripts/bench-ui.mjs` solo mide la gráfica de backlog con la pestaña Código durante 3 s. La cobertura del resto de
  gráficas y de la Lectura del resultado procede de la medición del revisor, no de ese script.
- La causa raíz y el orden de magnitud del motor se reprodujeron (3 000 eventos: simular 80,6 ms frente a 72).
- Sin fugas de memoria en 30 recálculos.
- Pendiente: arrastrar la línea de tiempo hacia atrás pierde fotogramas (45 de 481 por encima de 33 ms; máximo 68 ms).

Estas mediciones son anteriores a las correcciones de la revisión (lectura del resultado, desplazamiento del editor);
no se repitió el benchmark de interfaz después de ellas.

## Fase 2.1 (6 de diciembre de 2026)

Compilación de producción con el gancho de medición (`VITE_DVL_BENCH=1`), Chromium, mismo equipo. Crudos:
`bench-results/f21-ui-produccion.json` y `bench-results/f21-motor.json`. El revisor de rendimiento corrigió el método:
la reproducción, el DOM y el heap se miden **antes** de cambiar un parámetro (cambiarlo reconstruye la carga con el
tope del laboratorio), el heap se lee tras forzar la recolección y el parámetro modificado usa un valor válido.

### Interfaz, producción: Fase 2 → Fase 2.1

| Eventos | Cargar y pintar (ms) | Ir al final y pintar (ms) | Inyectar incidente y pintar (ms) | FPS a 4× | Tareas largas | Heap tras GC (MB) |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 16 → 22 | 75 → 33 | 34 → 32 | 60 → 60 | 0 → 0 | 9 → 7 |
| 500 | 27 → 31 | 84 → 82 | 86 → 33 | 60 → 61 | 0 → 0 | 23 → 19 |
| 1 500 | 46 → 40 | 133 → 141 | 71 → 49 | 60 → 60 | 0 → 0 | 50 → 23 |
| 3 000 | 54 → 48 | 144 → 149 | 116 → 65 | 60 → 60 | 0 → 0 | 43 → 19 |
| 10 000 (experimental) | 180 → 156 | 465 → 442 | 258 → 168 | 61 → 60 | 0 → 1 | 172 → 36 |

El heap de la Fase 2 se midió sin forzar la recolección: la diferencia de memoria es sobre todo de método, no una
mejora. «Y pintar» incluye dos fotogramas de espera (≈ 33 ms), que es el suelo de la medición.

### Mediciones nuevas

| Eventos | Arrastre hacia atrás: fotogramas > 33 ms (de 120) | Peor fotograma del arrastre (ms) | Cambiar un parámetro y pintar (ms) |
|---:|---:|---:|---:|
| 100 | 0 | 20 | 21 |
| 500 | 0 | 23 | 31 |
| 1 500 | 0 | 26 | 44 |
| 3 000 | 9 | 43 | 62 |
| 10 000 (experimental) | 94 | 113 | 61 (la traza recalculada baja a 2 300 eventos por el tope) |

### Motor, perfil equilibrado

| Eventos | Simular (ms) | Reproducir todo (ms) | Retroceder (ms) | Métricas (ms) |
|---:|---:|---:|---:|---:|
| 100 | 5,9 | 24 | 0,8 | 0,09 |
| 500 | 19,0 | 139 | 3,2 | 0,41 |
| 1 500 | 53,6 | 237 | 8,5 | 0,50 |
| 3 000 | 65,5 | 223 | 17,2 | 0,94 |
| 10 000 | 213,3 | 864 | 61,1 | 2,47 |

Sin cambios respecto de la Fase 2 más allá del ruido: el motor no se modificó por rendimiento.

### Hallazgos de rendimiento

- **FP-02** (arrastre hacia atrás): fluido hasta 1 500 eventos; con 3 000 pierde 9 de 120 fotogramas (peor 43 ms).
  La causa es el `structuredClone` del punto de control al retroceder, no React. Aceptado dentro del tope.
- **FP-03**: las métricas se calculan una vez por cursor (caché verificada por el revisor).
- **FP-05**: sin efecto medible; aceptado.
- **FP-07**: el máximo de las series se calcula con un bucle; ya no expande argumentos.
- Corrección derivada de la medición: las líneas del panel de código se memorizan (antes se volvían a resaltar en
  cada fotograma).
- No se introdujeron Web Workers ni virtualización: ninguna medición bajo el tope los justifica.
- **El tope oficial sigue en 3 000 eventos.** 10 000 es experimental y no se ofrece en la interfaz.
- No medido: Firefox, WebKit, equipos de gama baja.

## Fase 2.2: extracción del núcleo compartido (6 de diciembre de 2026)

Misma compilación de producción con el gancho de medición, mismo equipo y mismo script. Objetivo: comprobar que mover
el armazón a `shared` (bucle de reproducción, cabecera, controles, visor de código, inspector) no añade trabajo por
fotograma. Crudos: `bench-results/f22-ui-produccion.json` y `bench-results/f22-ui-produccion-b.json` (dos pasadas).
Formato de cada celda: Fase 2.1 → Fase 2.2 pasada 1 / pasada 2.

| Medida | 1 500 eventos | 3 000 eventos |
|---|---:|---:|
| Cargar y pintar (ms) | 39,7 → 33,6 / 30,4 | 47,8 → 46,6 / 47,3 |
| Ir al final y pintar (ms) | 141,3 → 128,9 / 133,6 | 148,7 → 133,5 / 135,6 |
| Retroceder y pintar (ms) | 34,1 → 33,2 / 32,6 | 33,7 → 48,7 / 47,8 |
| Paso y pintar (ms) | 33,3 → 33,4 / 33,4 | 33,3 → 33,3 / 33,3 |
| Cambiar parámetro y pintar (ms) | 44,1 → 40,5 / 39 | 61,5 → 53,3 / 66,8 |
| Arrastre atrás, peor fotograma (ms) | 26,4 → 29,8 / 25 | 42,8 → 46,9 / 42,4 |
| Arrastre atrás, fotogramas > 33 ms (de 120) | 0 → 0 / 0 | 9 → 2 / 2 |
| FPS a 4× | 60 → 61 / 60 | 60 → 61 / 60 |
| Peor fotograma a 4× (ms) | 26,8 → 18,5 / 20,6 | 21,6 → 19,7 / 18,5 |
| Tareas largas | 0 → 0 / 0 | 0 → 0 / 0 |
| Nodos del DOM | 1569 → 1569 / 1569 | 1572 → 1594 / 1572 |
| Heap tras GC (MB) | 23 → 24 / 23 | 19 → 19 / 19 |

Lectura:

- Reproducción a 4×: 60 fps, sin tareas largas y con el mismo número de nodos del DOM. No hay trabajo adicional por
  fotograma atribuible al armazón.
- Las medidas «y pintar» incluyen dos fotogramas de espera y están cuantizadas a ≈ 16,7 ms: «retroceder y pintar» con
  3 000 eventos pasó de dos fotogramas (33,7 ms) a tres (≈ 48 ms) en las dos pasadas. **No es una regresión**: el
  revisor de rendimiento compiló también `114cff8` y repitió la secuencia seis veces por versión, alternadas. Antes:
  46,7 · 45,3 · 45,6 · 33,1 · 33,9 · 32,9 ms; después: 48,8 · 32,9 · 45,8 · 31,7 · 30,0 · 46,6 ms. El trabajo síncrono
  (mediana de 48 repeticiones: 17,2 ms antes, 16,8 ms después) cae sobre el presupuesto de un fotograma, de modo
  que una muestra única vale dos o tres fotogramas en ambas versiones. Detalle en
  [registro-hallazgos-fase-2-2.md](registro-hallazgos-fase-2-2.md).
- El resto de medidas está igual o mejor dentro del ruido entre pasadas (compárese «cambiar parámetro»: 53,3 y
  66,8 ms).
- El arrastre hacia atrás con 3 000 eventos sigue superando un fotograma en algunos pasos (2 de 120; eran 9), como
  ya se documentó en la Fase 2.1.
- El límite oficial sigue siendo 3 000 eventos. Con 10 000 (fuera del límite) los resultados son equivalentes a los
  de la Fase 2.1 y están en los crudos.
- No se repitió el benchmark del motor: la fase no modificó `engine/`.

## Fases 4 y 5: Data Quality e Integración vs. Federación (7 de diciembre de 2026)

Cada simulador documenta sus mediciones:

- [data-quality/benchmarks.md](data-quality/benchmarks.md).
- [integration-vs-federation/benchmarks.md](integration-vs-federation/benchmarks.md).

En el cierre de la Fase 5 (`5cff12d`) se repitieron solo los benchmarks de IvF cuyos caminos cambiaron: el motor y la
interfaz en producción. No hubo regresión: la interfaz se mantiene en el suelo de dos fotogramas, con 0 tareas largas y
0 errores de consola.

En IvF, «registros» significa cosas distintas según la medición:

- en el benchmark del dominio, transacciones en total;
- en el laboratorio, registros generados en una sola tabla.

Las latencias que muestra la interfaz son estimaciones del modelo de las arquitecturas, no tiempo de cómputo del
simulador.

## Fase 6: Medallion

Las mediciones de la Fase 6 están en [medallion/benchmarks.md](medallion/benchmarks.md) (lo mantiene el agente de pruebas de esa fase). Resumen del método, sin repetir cifras:

- `bench/medallion.bench.ts` mide `labExecute` (motor Medallion y referencia independiente `labReference.ts`) con 100, 500, 2.000, 5.000 y 10.000 registros, mediana de 5 ejecuciones, en dos perfiles (un lote con `merge` y cuatro lotes con APPEND).
  Se ejecuta con `npm run bench -- bench/medallion.bench.ts` y comprueba en cada medición que el motor coincide con la referencia.
- Esta medición del motor es en Node y **no** cubre el pintado ni la interacción en el navegador; no mide `runPipeline` por separado. La capacidad oficial del laboratorio (5.000 registros) y la experimental (10.000) las fija ese documento.
- Estado posterior (2026-12-08, Fase 7, F7-G01): la interfaz también está medida, con el mismo método de la Fase 5 (compilación de producción y script de medición en el navegador, `scripts/bench-med-ui.mjs`; Chromium). Capacidad: motor (Node) 5.000 oficial / 10.000 experimental; interfaz (Chromium, build de producción) 5.000 oficial / 10.000 experimental. Condiciones y cifras en [medallion/benchmarks.md](medallion/benchmarks.md).

## Fase 7: Change Data Capture

Medido (2026-12-09): motor (Node, fases de `runLab`) y interfaz (compilación de producción con `VITE_DVL_BENCH=1`, `scripts/bench-cdc-ui.mjs`, Chromium). Capacidad: motor 5.000 oficial / 10.000 experimental; interfaz 5.000 oficial (total ≤ 0,29 s, long task máx 268 ms, «Ejecutando…» en el primer fotograma) / 10.000 experimental (0,8–1,0 s con long task de hasta 1,0 s). Cambio de capítulo y variante ≤ 26 ms, sin long tasks. Cifras y método en [change-data-capture/benchmarks.md](change-data-capture/benchmarks.md); resultados en `bench-results/cdc-ui-produccion.json` y `bench-results/cdc-motor.json`.

## Fase 8: Data Warehouse vs. Data Lake vs. Lakehouse

Medido (2026-12-10) solo en la interfaz: compilación de producción con `VITE_DVL_BENCH=1`, `scripts/bench-wll-ui.mjs`, Chromium y WebKit, 1 calentamiento y 3 repeticiones por caso (mediana y máximo; con n = 3 el p95 es indicativo). No hay benchmark del motor en Node. Cifras, método y entorno en [warehouse-lake-lakehouse/benchmarks.md](warehouse-lake-lakehouse/benchmarks.md); resultados en `bench-results/wll-ui-produccion.json`.

- **Capacidad del laboratorio (capítulo 16):** oficial 5.000 registros, experimental 10.000. Con el perfil por defecto, a 5.000 registros ≤ 86 ms en Chromium y ≤ 172 ms en WebKit; a 10.000, ≤ 140 ms y ≤ 233 ms. En el peor perfil aceptado a 5.000 registros, ≤ 541 ms y ≤ 1,38 s, con aviso previo. El estimador rechaza lo que supera 3 s estimados (el perfil más pesado a partir de ≈ 7.100 registros).
- **Navegación:** cambiar de capítulo o de variante, saltar al final y avanzar paso a paso quedan, en mediana (p95 en el paso a paso), en 4–35 ms en Chromium y 31–61 ms en WebKit (con pintado; suelo ≈ 33 ms), sin tareas largas en Chromium.
- **Corrección de método:** la primera pasada medía aciertos de caché, porque `state/lab.ts` cachea las ejecuciones por parámetros y con la misma semilla las repeticiones 2 y 3 reutilizaban el resultado de la 1 (≈ 40 ms con cualquier volumen). El script pasó a usar una semilla por iteración (`69468a2`) y se repitió la medición; las cifras vigentes son las de la segunda pasada. Las cifras de la primera pasada no deben usarse.
- **Límites de la medición:** WebKit no ofrece `performance.memory` ni `longtask` (campos `null`; «lt max 0» significa «no medido»); Firefox no arranca en el entorno; el cálculo es síncrono, así que los tiempos dependen del equipo.

## Fase 3: ETL vs. ELT (6 de diciembre de 2026)

El segundo simulador tiene motor, benchmark y capacidad oficial propios (2.000 registros por ejecución; no se
reutiliza el tope de 3 000 eventos de Batch vs. Stream): ver [etl-vs-elt/benchmarks.md](etl-vs-elt/benchmarks.md).
La fase no modificó `engine/` ni el benchmark de Batch vs. Stream, que no se repitió.

## Fase 9 · G03: división del bundle

Medido sobre el commit `2e4410e` (antes) y el árbol de trabajo (después), con `vite build` de producción en un
directorio temporal, `vite preview` y Playwright Chromium con caché vacía. Se cuentan las peticiones al servidor de
la aplicación; el gzip es el de cada archivo. «Después (crítico)» excluye la precarga en reposo del glosario
(2 archivos, 89 676 B, 29 145 B gzip); «después (total)» la incluye, una vez pasados 2,5 s de reposo.

### Causa

El chunk de entrada `index-*.js` incluía todo el glosario (`glossary.ts`, ~87 kB minificado, ~28 kB gzip) porque
`Library.tsx` y `ShellHeader.tsx` importan `GlossaryButton`, y el botón importaba el diálogo y `searchGlossary`.

### Resultado

| Ruta | Antes: pet. / bytes / gzip | Después (crítico) | Después (total, con precarga) |
|---|---|---|---|
| Biblioteca | 3 / 329 031 / 103 405 | 3 / 243 345 / 76 082 | 5 / 333 021 / 105 227 |
| Batch vs. Streaming | 9 / 595 517 / 189 155 | 9 / 509 821 / 161 828 | 11 / 599 497 / 190 973 |
| ETL vs. ELT | 9 / 623 336 / 191 685 | 9 / 537 645 / 164 359 | 11 / 627 321 / 193 504 |
| Data Quality | 9 / 696 668 / 213 621 | 9 / 610 977 / 186 294 | 11 / 700 653 / 215 439 |
| Integración vs. Federación | 8 / 755 442 / 221 936 | 8 / 669 746 / 194 609 | 10 / 759 422 / 223 754 |
| Change Data Capture | 10 / 959 142 / 278 688 | 10 / 873 482 / 251 381 | 12 / 963 158 / 280 526 |
| Medallion | 9 / 1 059 736 / 306 260 | 9 / 974 081 / 278 952 | 11 / 1 063 757 / 308 097 |
| Warehouse / Lake / Lakehouse | 9 / 1 197 135 / 347 089 | 9 / 1 112 270 / 320 058 | 11 / 1 201 946 / 349 203 |

- Entrada `index-*.js`: 320,07 kB (101,87 kB gzip) pasa a 234,13 kB (74,14 kB gzip).
- Chunks nuevos: `glossary-*.js` (87,41 kB, 28,46 kB gzip; datos y búsqueda) y `GlossaryPanel-*.js` (2,26 kB, 1,03 kB gzip; diálogo).
- **Corrección de Opus (verificada en el build):** los chunks de Change Data Capture, Medallion y WLL importan
  `glossary-*.js` de forma **estática**: sus `SidePanel` usan `termById` y `firstMention`. En esas tres rutas el
  glosario sigue en la ruta crítica, así que su columna «después (crítico)» subestima la descarga real. El valor
  correcto se acerca a la columna «total», menos el chunk del diálogo (≈ 2,3 kB, 1 kB gzip): queda prácticamente
  **igual que antes, con una petición más**.
- **Mejora real de la ruta crítica:** ≈ 85 kB (27 kB gzip, −26 % en la biblioteca) en la biblioteca, Batch vs.
  Streaming, ETL vs. ELT, Data Quality e Integración vs. Federación. En CDC, Medallion y WLL ≈ 0.
- **Precarga:** cuesta 2 peticiones y ≈ 4 kB más en total, y ocurre en reposo, sin bloquear el primer render.
- El aviso de Vite de chunks > 500 kB persiste: el chunk de WLL (~790 kB) es el propio simulador.

### Decisión

- **A (adoptada)**: `GlossaryButton` queda ligero y estático; el diálogo y los datos se cargan con `import()` al abrirlo
  y se precargan una vez en reposo (`requestIdleCallback`, con `setTimeout` de reserva). Si la carga falla, el diálogo
  muestra «No se pudo cargar el glosario. Comprueba la conexión y vuelve a intentarlo.» con botón «Reintentar».
- **Frontera de error de carga** (`src/platform/LoadBoundary.tsx`): si `load()` de un simulador falla se muestra un
  `h1`, el motivo, «Reintentar» y un enlace a la biblioteca, en lugar de una página sin contenido. Los errores de
  render que no son de carga se propagan como antes.
- **Rechazadas** (Opus):
  - **B, vistas de WLL diferidas:** −27 kB gzip (−7,8 %) solo en WLL, a cambio de hasta 13 peticiones más y de que una vista no visitada no cargue sin conexión.
  - **C, vendor de React separado:** 0 bytes menos en la descarga inicial; solo ayuda a la caché entre despliegues.
  - **D, glosario por simulador:** < 7 % en CDC, Medallion y WLL, con un refactor de datos.
  - **E, capítulos y escenarios de WLL diferidos:** invasivo, porque la API es síncrona.
  - El chunk de WLL es el propio simulador, no código compartido.

### Comportamiento sin conexión (Chromium y WebKit, `e2e/g03-bundle.spec.ts`)

| Caso | Resultado |
|---|---|
| (a) Biblioteca cargada y precarga hecha, glosario sin conexión | Abre y busca |
| (b) Glosario sin conexión antes de la precarga | Aviso accesible con «Reintentar»; la página sigue viva; al volver la red, «Reintentar» lo abre |
| (c) Simulador no visitado sin conexión | `h1` «No se pudo cargar la simulación», «Reintentar» y enlace |
| (d) Volver a la biblioteca sin conexión | Funciona |

CSP del `index.html` en producción: 0 errores de consola en la biblioteca y los 7 simuladores, y el spec pasa también
contra el build de producción. En el caso (c) React registra en consola el error capturado por la frontera; es esperado.

## Data Lineage: motor y consultas (cierre E, 10 de diciembre de 2026)

**Método.** `bench/dl-engine.bench.ts` (`npx vitest run --config vitest.bench.config.ts bench/dl-engine.bench.ts`; salida en `bench-results/dl-engine.txt`). Por cada tamaño N (filas de Ventas: 1 000, 5 000, 10 000) se hacen 5 repeticiones, cada una con una **semilla nueva** (configuración distinta, así las memorias por ejecución, `WeakMap`, parten vacías: no hay aciertos de caché) tras un calentamiento del JIT. Se informa la mediana (mín–máx entre paréntesis). Cada consulta debe devolver `ok`; si no, el banco falla. Las consultas corren con el rol custodio y con `rerun` inyectado.

**Máquina.** Intel Core i5-12450HX, 24 GB de RAM, Windows 11, Node 22.15, Vitest 5.1 (un solo proceso, sin otras cargas pesadas). Los valores absolutos dependen del equipo; lo comparable es el orden de magnitud y la escala con N.

| Operación | N = 1 000 | N = 5 000 | N = 10 000 |
|---|---|---|---|
| `runPipeline` | 34,6 ms | 181,7 ms | 358,6 ms |
| Capa completa (upstream de la tabla del indicador) | 2,1 ms | 3,2 ms | 5,9 ms |
| Upstream de un registro | 61,1 ms | 253,0 ms | 617,9 ms |
| Impacto potencial | 2,4 ms | 9,7 ms | 39,8 ms |
| Impacto efectivo (una reejecución + diff) | 76,8 ms | 391,6 ms | 967,1 ms |
| `rootCause` con línea base | 21,6 ms | 64,9 ms | 186,0 ms |
| `contributions` (celda de Gold) | 5,2 ms | 18,2 ms | 77,7 ms |

Antes del cierre E, `rootCause` con N = 10 000 tardaba ≈ 30 s y `contributions` era cuadrático (O(N²) por resolver claves de todas las candidatas); con las claves memorizadas por (ejecución, versión) y el recorte a `MAX_CANDIDATES` previo, ambos cumplen el objetivo (< 1 s y < 300 ms).

**Estimador del laboratorio (`estimateLabCost`).** Se midió `labExecute` completo (sin caché; hipótesis de cambio de ciudad de un cliente), mediana de 3 semillas:

| Filas × versiones | sin hipótesis | con hipótesis |
|---|---|---|
| 1 000 × 1 | 48 ms | 164 ms |
| 1 000 × 4 | 121 ms | 621 ms |
| 5 000 × 1 | 206 ms | 964 ms |
| 5 000 × 4 | 792 ms | 2 915 ms |
| 10 000 × 1 | 431 ms | 2 919 ms |
| 10 000 × 2 | 758 ms | 4 571 ms |
| 10 000 × 4 | 1 320 ms | 9 121 ms |

La evaluación de una hipótesis es el término dominante y es superlineal en las filas. El estimador se ajustó a estos valores (`≈ 3 + 0,030·N·crecimiento·épocas`, más `(0,09·N + 1,95·10⁻⁵·N²)·(1 + 0,7·(épocas − 1))` con hipótesis). Sobrestima entre ≈ 10 % y ≈ 40 % en el rango medido y subestima en 1 000 filas × 4 versiones con hipótesis (≈ 470 ms estimados frente a 620 reales). `LAB_REJECT_MS = 3 000` se aplica de verdad: el peor caso con hipótesis (10 000 filas × 4 versiones, ≈ 9 s reales) se rechaza con motivo; antes el estimador nunca superaba ≈ 2 000 ms.

**Cotas y su origen.**
- `MAX_DERIVED_ROWS = 200 000` (salida de un `join`): con N = 10 000 y un `fan-out` de 20 la salida es de 200 000 filas; la cota se comprueba con Σ coincidencias antes de materializar. Es la misma que `MAX_DATASET_ROWS_FOR_DIFF`.
- `MAX_SOURCE_ROWS_EXPERIMENTAL = 10 000`: `runPipeline` ≈ 0,36 s y el impacto efectivo ≈ 1 s a ese tamaño, dentro de `LAB_WARN_MS`/`LAB_REJECT_MS` sin hipótesis.
- `MAX_SOURCE_ROWS_OFFICIAL = 1 000` sigue siendo un marcador de validación: no se midió la interfaz de producción en este cierre.

**Alcance y límites.** Solo se midió el dominio en Node; no se midió la interfaz (React, Chromium) ni otros navegadores. Cinco repeticiones dan medianas estables, pero el máximo puede duplicar a la mediana por el recolector de basura (p. ej. upstream de un registro con N = 10 000: 551–1 162 ms). `tests/dl-b1-perf.test.ts` conserva una cota holgada (≈ 25 × la mediana) solo para detectar regresiones de orden de magnitud.


### Ronda 2 del cierre E: filas retiradas y calibración repetida

El caso anterior de `rootCause` era trivial (sin desvío). El banco incluye ahora una época con `set-rule` `min = 95 000` (miles de filas rechazadas, desvío distinto de 0 frente a la v1) y `contributions` sobre esa ejecución. Con N = 10 000 la consulta tardaba ≈ 14-17 s: cada candidata retirada reconstruía su `forwardMap` (que no se memorizaba con `valueOnly`) y `propagate` construía la capa completa de registros (≈ 1,1 × 10⁵ aristas). Ahora la disposición se resuelve solo para las candidatas ya recortadas, `forwardMap(valueOnly)` se memoriza y la propagación se calcula desde el índice de procedencia. Medianas de 5 repeticiones (semilla nueva), misma máquina, equipo en reposo:

| Operación | N = 1 000 | N = 5 000 | N = 10 000 |
|---|---|---|---|
| `rootCause` con filas retiradas (regla min = 95 000) | 20,3 ms | 63,4 ms | 176,8 ms |
| `rootCause` con línea base (sin retiradas) | 19,1 ms | 83,6 ms | 226,4 ms |
| `contributions` tras la época de regla | — | — | 42,6 ms |
| `runPipeline` | — | — | 376,1 ms |
| Impacto efectivo | — | — | 720,3 ms |
| Upstream de un registro | — | — | 658,6 ms |

El caso de filas retiradas crece de forma ≈ lineal (×3,1 de 1 000 a 5 000 filas y ×2,8 de 5 000 a 10 000). Con la máquina cargada por otros procesos las mismas consultas tardaron ≈ 2,7 veces más (528 ms para ese caso con N = 10 000), así que las cifras de la tabla son de una medición en reposo; la salida completa está en `bench-results/dl-engine.txt`.

**Suite completa.** `vite.config.ts` fija `maxWorkers: 4` y `testTimeout` y `hookTimeout` de 60 s. Dos ejecuciones completas seguidas: 158 archivos y 3 803 pruebas, sin fallos, en 432 s y 469 s (con 6 procesos y plazo de 15 s la suite tardaba ≈ 250 s pero fallaba bajo carga en Medallion y CDC; con 4 procesos tarda más y es estable).

### Interfaz (2026-12-10)

La interfaz se midió después, con `scripts/bench-dl-ui.mjs` (compilación de producción con `VITE_DVL_BENCH=1`, Chromium y WebKit, 1 calentamiento y 3 repeticiones; resultados en `bench-results/dl-ui-produccion.json`). La interfaz del laboratorio del capítulo 16 no expone filas ni versiones (usa `LAB_DEFAULTS`: 40 filas, 1 versión), así que el barrido por volumen de arriba sigue siendo solo de dominio. Con ese tamaño, «Comprobar» y el envío del diagnóstico tardan ≤ 46 ms en Chromium y ≤ 106 ms en WebKit hasta el pintado, y cambiar de capítulo, variante, modo o paso queda en ≤ 35 ms en Chromium y ≤ 63 ms en WebKit a 1920×1080 (hasta 115 ms a 1280×720 en WebKit), sin tareas largas en Chromium y sin errores de consola. Cifras y método en [data-lineage/benchmarks.md](data-lineage/benchmarks.md).
