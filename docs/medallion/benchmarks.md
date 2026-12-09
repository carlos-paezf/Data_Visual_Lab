# Benchmarks · Arquitectura Medallion

Mediciones locales en un único equipo (Windows 11 Home, Node v22.15.0, commit `079e93a`). Son indicativas: sirven para
detectar regresiones y para estimar la capacidad del laboratorio, no como garantía de rendimiento en otros equipos.

## Unidades: qué significa «N registros»

**N** es el valor del parámetro `records` del laboratorio (capítulo 16, «Registros de ventas» que entregan las fuentes),
cuyo rango en la interfaz es de 1 a 10.000. Los benchmarks lo recorren con 100, 500, 2.000, 5.000 y 10.000. Las cifras
son tiempos de cómputo de `labExecute`, la función que ejecuta el laboratorio.

## Método

- **Función medida:** `labExecute` (`src/simulations/medallion/domain/lab.ts`) con `LAB_DEFAULTS` y solo el tamaño y el
  perfil variados. Según la descripción del propio benchmark, la ejecución incluye la referencia independiente que
  comprueba el resultado, así que la cifra es conservadora para el motor.
- **Perfiles:** «por defecto» (1 lote, modo merge) y «multilote» (4 lotes, modo append).
- **Repeticiones:** 1 calentamiento y 5 ejecuciones medidas por tamaño y perfil. Con 5 muestras, el p95 por rango más
  próximo coincide con el máximo, así que el p95 es una estimación gruesa.
- **Dos fuentes:**
  1. `npm run bench -- bench/medallion.bench.ts` (`bench/medallion.bench.ts`): registra la mediana. La salida se redirigió
     al scratchpad (`MEDALLION_BENCH_OUT`) para no escribir en `bench-results/` del repositorio.
  2. Script temporal fuera del repositorio (scratchpad, `p95/medallion-p95.test.mjs`): misma función, mismas 5 ejecuciones,
     calcula mediana, p95, mínimo y máximo. Se ejecutó con Vitest 5.1.2 y una configuración temporal que apunta al `lab.ts`
     del proyecto sin modificarlo.
- **Entorno de ejecución:** Node v22.15.0 dentro de Vitest, entorno `node`. **No es el navegador**: no incluye el pintado
  del DOM ni la interacción.

## Hardware y entorno

| Elemento | Valor |
|---|---|
| CPU | Intel Core i5-12450HX (12.ª generación), 8 núcleos y 12 hilos, 2,4 GHz (según Windows) |
| Memoria | 23,7 GB |
| Sistema operativo | Windows 11 Home Single Language, build 26300 |
| Node.js / npm | v22.15.0 / 10.9.2 |
| Vitest | 5.1.2 |

## Tabla de resultados

Tiempos en milisegundos. La columna «Mediana (bench)» es la que registra `npm run bench` en la misma sesión; la
«Mediana» y el «p95» son las del script temporal.

| Registros | Perfil | Mediana | p95 | Mín–máx | Mediana (bench) |
|---:|---|---:|---:|---:|---:|
| 100 | por defecto | 7 | 12 | 6–12 | 6 |
| 500 | por defecto | 19 | 21 | 18–21 | 21 |
| 2.000 | por defecto | 77 | 88 | 70–88 | 69 |
| 5.000 | por defecto | 162 | 184 | 156–184 | 181 |
| 10.000 | por defecto | 360 | 412 | 337–412 | 350 |
| 100 | multilote (4 lotes, append) | 8 | 9 | 7–9 | 10 |
| 500 | multilote (4 lotes, append) | 40 | 55 | 33–55 | 36 |
| 2.000 | multilote (4 lotes, append) | 127 | 146 | 120–146 | 152 |
| 5.000 | multilote (4 lotes, append) | 354 | 397 | 318–397 | 321 |
| 10.000 | multilote (4 lotes, append) | 735 | 788 | 631–788 | 734 |

En los diez casos, la referencia independiente coincidió con el motor (`equivalente a la referencia: true`).

## Conclusión sobre capacidad

- **Capacidad oficial propuesta, 5.000 registros: sostenida.** Mediana y p95 de 162 ms y 184 ms en el perfil por defecto,
  y de 354 ms y 397 ms en el multilote. Ambos quedan por debajo de 0,4 s en este equipo.
- **Capacidad experimental, 10.000 registros: sostenida en el motor.** Mediana y p95 de 360 ms y 412 ms en el perfil por
  defecto, y de 735 ms y 788 ms en el multilote, que es el caso más pesado. Ambos quedan por debajo de 0,8 s.
- **Límites de esta medición:**
  - Mide `labExecute` en Node, no el pintado ni la interacción en el navegador. La capacidad de la interfaz (pintado y
    respuesta con 5.000 o 10.000 filas en el DOM) **no está medida** para Medallion en esta sección (Estado posterior, 2026-12-08: medida en la sección «Interfaz en navegador», F7-G01).
  - No mide `runPipeline`.
  - Con 5 repeticiones, el p95 es el máximo y tiene poca potencia estadística.
  - Es un solo equipo. Otro equipo, o el navegador con sus herramientas en segundo plano, puede cambiar las cifras.

Recomendación: la capacidad oficial de 5.000 registros y la experimental de 10.000 son coherentes con el motor. (Recomendación de la Fase 6, ya atendida en F7-G01.) Antes de
afirmar una capacidad de la interfaz, conviene medir en el navegador de producción, siguiendo el método de
`scripts/bench-ivf-ui.mjs` usado en la Fase 5 de Integración vs. Federación.

## Interfaz en navegador (Fase 7, F7-G01)

Las secciones anteriores miden el motor (`labExecute`) en Node. Esta mide la **interfaz** del laboratorio (capítulo 16) en
un navegador, sobre la compilación de producción. Los datos crudos están en `bench-results/med-ui-produccion.json`
(versión con la optimización de abajo) y `bench-results/med-ui-antes.json` (misma medición sin ella).

### Método

- **Script:** `scripts/bench-med-ui.mjs` (mismo estilo que `bench-ivf-ui.mjs`). Compilación y servidor:
  `VITE_DVL_BENCH=1 npx vite build --outDir dist-bench && npx vite preview --outDir dist-bench --port 4177`; después,
  `node scripts/bench-med-ui.mjs`. Los ganchos `window.__dvl_med` y `window.__dvl_lab` solo existen con `DEV` o
  `VITE_DVL_BENCH=1`; se usan para preparar el estado y registrar la hipótesis. Ejecutar, comparar, cambiar de pestaña
  lateral y «Nuevo experimento» se accionan con el clic del propio botón, y el cambio de semilla escribiendo en el campo.
- **Tamaños y perfiles:** 100, 500, 2.000, 5.000 y 10.000 (experimental) registros; (a) un lote con `merge` y (b) cuatro
  lotes con `append`; el resto de parámetros, en `LAB_DEFAULTS`.
- **Repeticiones:** 2 iteraciones de calentamiento descartadas por punto y, a continuación, 20 repeticiones (100 y 500),
  10 (2.000) o 7 (5.000 y 10.000). Cada punto usa una página nueva. Se informa mediana / p95 (rango más próximo). Con
  n < 20 el **p95 es indicativo, no robusto** (marcado con `*`); con n = 7 coincide casi con el máximo.
- **Qué se mide** (siempre `performance.now()` real; nunca el tiempo simulado del pipeline):
  - *Motor:* del clic en «Ejecutar» a que el resultado queda en el store (incluye el aplazamiento previo al cálculo).
  - *Resultado en pantalla:* del clic hasta que el estado «Experimento ejecutado» y el resultado están en el DOM, más dos
    `requestAnimationFrame`. *Render* = pantalla − motor.
  - *1.er pintado tras el clic:* instante del primer fotograma posterior al clic (feedback percibido).
  - *Interacción:* clic o cambio hasta el siguiente pintado (dos rAF; suelo ≈ 33 ms) de las pestañas del panel lateral
    (Código, Registro, Historial, Explicación), el cajón docente, el cambio de un parámetro por el DOM, el registro de la
    hipótesis y «Nuevo experimento». Se informa la peor mediana y el peor p95 entre ellas.
  - *Comparar estrategias:* del clic en «Comparar sobre los mismos datos» a que la tabla está pintada (ejecuta el motor dos veces).
  - *Tareas largas:* `PerformanceObserver('longtask')` (umbral del navegador, 50 ms), por fase.
  - *Desplazamiento:* se detecta la zona desplazable con más filas (`tr` y `li`; en el laboratorio, el cuerpo de la vista)
    y se recorre 12 pasos de ida y 12 de vuelta; se informa el peor tiempo hasta el siguiente fotograma.
  - *DOM:* `document.getElementsByTagName('*').length` con el resultado visible. *Memoria:* `performance.memory` con
    `--enable-precise-memory-info` y dos `gc()` (`--expose-gc`), diferencia respecto al laboratorio vacío de la misma página.
- **Versión:** commit `e0caf08de85a943af10b9b6ab3ac043e9f53e8f2` **con cambios locales** (12 entradas en `git status
  --short` al medir, listadas en el JSON; entre ellas los dos archivos de la optimización). La medición «antes» se
  compiló con las versiones de esos dos archivos del commit. Chromium 159.0.8154.6 (Playwright, headless, 1920×1080), Windows 11
  (build 26300), Intel Core i5-12450HX (12 hilos), 23,7 GB, Node v22.15.0. El mismo equipo de las secciones anteriores.

### Resultados (compilación de producción, con la optimización)

Tiempos en ms, «mediana / p95». `*` = p95 indicativo (n < 20). «Interacción ordinaria» = peor caso entre pestañas laterales,
cajón, parámetros, registro y «Nuevo experimento»; en todos los puntos, 0 tareas largas durante esas interacciones.

| Registros | Perfil | Motor | Resultado en pantalla | Render | 1.er pintado tras «Ejecutar» | Comparar estrategias | Tarea larga al ejecutar (máx.) | Interacción ordinaria | Scroll (peor fotograma) | DOM | Heap Δ (MB) |
|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | un lote, merge | 8 / 15 | 35 / 43 | 28 / 29 | 1 / 9 | 36 / 40 | ninguna | 20 / 25 | 34 | 608 | 0,3 |
| 100 | cuatro lotes, append | 19 / 25 | 35 / 42 | 16 / 25 | 1 / 9 | 35 / 38 | ninguna | 20 / 26 | 35 | 614 | 0,7 |
| 500 | un lote, merge | 24 / 35 | 37 / 68 | 16 / 33 | 1 / 2 | 68 / 69 | ninguna | 19 / 26 | 35 | 608 | 1,3 |
| 500 | cuatro lotes, append | 42 / 55 | 67 / 71 | 17 / 32 | 1 / 1 | 85 / 102 | 65 | 23 / 26 | 35 | 614 | 2,9 |
| 2.000 | un lote, merge | 73 / 94* | 86 / 108* | 12 / 18* | 1 / 9* | 106 / 152* | 87 | 19 / 27 | 35 | 608 | 4,8 |
| 2.000 | cuatro lotes, append | 104 / 151* | 119 / 168* | 13 / 17* | 1 / 5* | 167 / 217* | 150 | 21 / 27 | 35 | 614 | 11,1 |
| 5.000 | un lote, merge | 138 / 178* | 152 / 189* | 13 / 16* | 1 / 7* | 204 / 253* | 172 | 22 / 26 | 35 | 608 | 11,8 |
| 5.000 | cuatro lotes, append | 261 / 313* | 272 / 322* | 14 / 19* | 1 / 4* | 435 / 601* | 311 | 20 / 27 | 35 | 614 | 27,5 |
| 10.000 (exp.) | un lote, merge | 274 / 416* | 288 / 434* | 15 / 20* | 1 / 2* | 501 / 744* | 415 | 22 / 27 | 35 | 608 | 23,5 |
| 10.000 (exp.) | cuatro lotes, append | 485 / 565* | 502 / 578* | 13 / 19* | 2 / 8* | 817 / 922* | 564 | 18 / 26 | 35 | 614 | 55 |

El peor fotograma de desplazamiento (≈ 35 ms) es el suelo de dos rAF a 60 Hz: el desplazamiento nunca tuvo un fotograma
lento. Las cifras de «Motor» de esta sesión son menores que las de una primera pasada de la misma medición (p. ej. 5.000
con `append`: 458 ms frente a 261 ms; 10.000 con `append`: 733 ms frente a 485 ms) porque el equipo tenía otros procesos
en marcha: **la variación entre sesiones es de hasta ≈ ×1,7** y no debe leerse como una mejora del motor.

### Antes y después de la optimización

La optimización no cambia lo que calcula el motor, sino **cuándo se ve la respuesta**. Mediana / p95 del tiempo hasta el
primer fotograma tras el clic (ms), con 5.000 y 10.000 registros y el perfil de cuatro lotes con `append`:

| Acción | Registros | Antes | Después |
|---|---:|---:|---:|
| Ejecutar | 5.000 | 272 / 334* | 1,2 / 3,6* |
| Ejecutar | 10.000 | 1,1 / 589* (a veces el temporizador vencía tras el fotograma) | 1,6 / 8* |
| Comparar estrategias | 5.000 | 404 / 532* | 0,8 / 1* |
| Comparar estrategias | 10.000 | 861 / 1.008* | 0,8 / 4,7* |

Las duraciones del motor y de las tareas largas «antes» y «después» difieren entre ejecuciones solo por la variación de la
sesión (ver arriba); no se atribuye ninguna mejora de cálculo a este cambio. Con 100 registros el tiempo hasta el
resultado puede crecer hasta un fotograma (≈ 16 ms) por la espera previa al cálculo, sin efecto perceptible.

### Capacidades propuestas

Se separan tres cosas distintas; no se deben mezclar en la documentación ni en la presentación.

1. **Capacidad oficial del motor (Node, ya medida):** 5.000 registros sostenidos; 10.000 experimental (secciones anteriores).
2. **Capacidad oficial de la interfaz: 5.000 registros.** Resultado en pantalla en 152–272 ms de mediana (p95 indicativo
   ≤ 322 ms), por debajo de 1 s; interacciones ordinarias en ≤ 23 ms de mediana (≤ 27 ms de p95), sin tareas largas;
   ≈ 610 nodos del DOM y 12–28 MB de montón adicional. «Ejecutar» y «Comparar» sí bloquean el hilo principal mientras
   calculan (una tarea de 172–311 ms al ejecutar; 204–435 ms de mediana, hasta ≈ 600 ms de p95, al comparar), pero es una
   sola tarea por clic, no una secuencia repetida, y desde esta fase el botón responde de inmediato («Ejecutando…» /
   «Comparando…»). El criterio orientativo (resultado < 1 s, interacción < 200 ms) se cumple.
3. **Capacidad experimental de la interfaz: 10.000 registros.** Resultado en 288–502 ms de mediana (p95 indicativo ≤ 578 ms),
   pero la pantalla queda congelada hasta ≈ 0,56 s al ejecutar y hasta ≈ 0,8–0,9 s al comparar, con 55 MB de montón
   adicional. Es utilizable con aviso previo (la propia vista ya lo indica con ≥ 2.000 registros); en un equipo de aula más
   lento los bloqueos pueden pasar de 1 s. Por eso se mantiene como experimental.

### Causa raíz y optimización aplicada

- **El DOM no escala con el tamaño:** con 100 o con 10.000 registros el laboratorio tiene ≈ 610 nodos, porque las tablas
  muestran agregados (capas, ciudades, parámetros) y no una fila por registro. Por eso no hay nada que virtualizar ni
  limitar con «mostrar más», y el renderizado (12–28 ms) y el desplazamiento no dependen del tamaño.
- **El coste es el cálculo síncrono del motor en el hilo principal** (sin Web Workers, por decisión del proyecto): una
  tarea larga igual al tiempo del motor. Eso es inherente y no se optimiza aquí.
- **Defecto encontrado:** el comentario de `execute` decía que se cedía el hilo para pintar «Ejecutando…», pero un
  `setTimeout(0)` suele vencer antes del siguiente fotograma. El navegador no pintaba hasta terminar el cálculo: tras
  pulsar «Ejecutar» con 5.000 registros y `append` no había ninguna respuesta visible durante ≈ 0,27–0,5 s, y «Comparar
  estrategias» (sin estado intermedio) no respondía durante 0,4–0,9 s con 5.000–10.000.
- **Cambio acotado:** `afterPaint` en `src/simulations/medallion/state/lab.ts` (espera un `requestAnimationFrame` antes del
  cálculo, con guarda de 100 ms por si la pestaña está oculta y alternativa a `setTimeout` donde no existe rAF), usado por
  `execute` y por el botón de comparar, que ahora muestra «Comparando…» (`LabView.tsx`, con `role="status"`). La API del
  store no cambia (`compare` sigue siendo síncrona).

### Tamaño del paquete de Medallion (producción, `dist-bench/assets`)

| Archivo | Bytes | gzip (bytes) |
|---|---:|---:|
| `App-0aD0K0lh.js` (módulo Medallion) | 628.443 | 178.334 |
| `App-E5qKDgkA.css` (estilos de Medallion) | 49.655 | 7.874 |

El módulo se carga de forma diferida; además usa los fragmentos compartidos de la aplicación (`index-*.js`, 280.448 B,
88.467 B gzip; `index-*.css`, 8.961 B, 2.653 B gzip) y, de forma diferida, `TeacherPanel` (34.455 B, 11.716 B gzip) e
`InspectorPanel`/`stepPlayback` (≈ 2 kB). Es solo una medición: no se ha intentado reducir el paquete. El detalle de todos
los archivos está en el JSON (`paquete`).

### Limitaciones de la medición

- Un solo equipo, un solo navegador (Chromium headless de Playwright), 1920×1080, sin GPU real ni otras pestañas; Firefox y
  WebKit no se midieron. Otro equipo (p. ej. un portátil de aula) puede ser varias veces más lento.
- La variación entre sesiones fue de hasta ≈ ×1,7 por procesos concurrentes del equipo; no se aisló la máquina.
- Con n = 7 a 10 el p95 es indicativo (coincide casi con el máximo); solo 100 y 500 registros llegan a n = 20.
- Los clics se lanzan desde la página (`element.click()`), así que no incluyen el retraso de entrada del sistema operativo.
  Las interacciones se miden hasta dos rAF (suelo ≈ 33 ms), no con el *Event Timing API*.
- `longtask` solo registra tareas de más de 50 ms.
- No se mide la primera carga (descarga, análisis y primera ejecución en frío): el calentamiento se descarta y se
  conserva solo en el JSON.
- «Motor» incluye el aplazamiento previo al cálculo (hasta un fotograma desde esta fase), por lo que no es comparable
  milisegundo a milisegundo con la tabla de Node.
- El montón se mide con el laboratorio de Medallion cargado, en una página nueva por punto; no incluye otros módulos.
