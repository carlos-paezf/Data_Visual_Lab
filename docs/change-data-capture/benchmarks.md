# Benchmarks · Carga completa, carga incremental y CDC

Las mediciones son locales, en un único equipo, y sirven para detectar regresiones y estimar la capacidad del laboratorio, no como garantía de rendimiento en otros equipos.

## Unidades: qué significa «N operaciones»

**N** es el parámetro `operations` del laboratorio (capítulo 16, «Operaciones»: sentencias INSERT, UPDATE o DELETE que genera el origen), con `initialRecords` fijo. Los registros iniciales son un parámetro distinto. Un `Run` contiene muchas más operaciones observables que N (el motor emite unas 6 por registro del log
en `log-cdc` y 8 por fila de snapshot, según `estimateOperations`). El volumen ofrecido por la interfaz es 5.000 y el experimental, 10.000 (`domain/l5-lab.ts`).

## Método

- **Motor:** `bench/cdc.bench.ts` (`npm run bench -- bench/cdc.bench.ts`) y una medición por fases de `runLab` (`bench-results/cdc-motor.json`; test temporal, mediana de 3 tras calentamiento). Informativo, sin umbrales; no incluye pintado ni interacción.
- **Interfaz:** `node scripts/bench-cdc-ui.mjs [etiqueta]` compila con `VITE_DVL_BENCH=1` en un directorio temporal, sirve con `vite preview` en un puerto libre y mide con Playwright (Chromium) a través de `window.__dvl_cdc` y `window.__dvl_cdc_lab`. 1 repetición de calentamiento + 3 medidas (mediana/máximo). Registros iniciales = operaciones/25 (mínimo 20). Dos perfiles: log-CDC por defecto y con 10 % de duplicados y 10 % de desorden. «Pintado» incluye dos fotogramas (suelo ≈ 33 ms). Resultados: `bench-results/cdc-ui-produccion.json`. Variables: `BENCH_URL`, `BENCH_SIZES`, `BENCH_REPS`, `BENCH_CHAPTERS`, `BENCH_KEEP=1`.
- **Entorno:** equipo local declarado en fases anteriores (Intel Core i5-12450HX, 23,7 GB, Windows 11). Hubo carga de CPU ajena durante la medición del motor: sus valores absolutos son pesimistas.

## Motor (Node, fases de `runLab`)

Mediana de 3 (ms).

| Operaciones | Operaciones del `Run` | `labExecute` | `runLab` total (máx) | `runScenario` | `expectedState` (oráculo) |
|---:|---:|---:|---:|---:|---:|
| 2.000 | 16.698 | 58 | 88 (96) | 57 | 18 |
| 5.000 | 41.753 | 182 | 358 (362) | 214 | 119 |
| 10.000 | 82.961 | 569 | 1.106 (1.240) | 552 | 660 |
| 10.000, duplicados + desorden | 86.887 | 975 | 1.889 (2.203) | 751 | 1.047 |

Generación y validación del guion, reconciliación, métricas y comparación: &lt; 25 ms cada una incluso a 10.000. El oráculo crece de forma superlineal (18 → 119 → 660 ms) y es el siguiente candidato a optimizar.

## Interfaz (navegador, compilación de producción, Chromium)

Laboratorio (cap. 16), ms mediana/máximo:

| Operaciones | Perfil | Total | Cálculo | React | Pintado | Long task máx | Nodos DOM | Heap |
|---:|---|---:|---:|---:|---:|---:|---:|---:|
| 100 | defecto | 36/52 | 5 | 4,4 | 25 | 0 | 728 | 11 MB |
| 100 | dup+desorden | 36/52 | 11 | 3,1 | 24 | 0 | 728 | 11 MB |
| 500 | defecto | 52/52 | 24 | 3,2 | 20 | 0 | 728 | 12 MB |
| 500 | dup+desorden | 51/52 | 16 | 3,1 | 31 | 0 | 728 | 12 MB |
| 2.000 | defecto | 103/118 | 76 | 3,2 | 21 | 89 | 728 | 18 MB |
| 2.000 | dup+desorden | 102/119 | 72 | 3,6 | 25 | 100 | 728 | 18 MB |
| 5.000 | defecto | 219/268 | 195 | 3,2 | 31 | 235 | 728 | 31 MB |
| 5.000 | dup+desorden | 269/286 | 246 | 3,5 | 19 | 265 | 728 | 32 MB |
| 10.000 | defecto | 818/902 | 783 | 3,2 | 23 | 876 | 731 | 61 MB |
| 10.000 | dup+desorden | 968/1.034 | 943 | 3,0 | 20 | 1.007 | 731 | 63 MB |

«Ejecutando…» está en el DOM en el primer fotograma tras el clic en todas las repeticiones (1,1–2,1 ms). Resultado del experimento correcto y conciliación coincidente en todas. 0 errores de consola.

Capítulos (mediana, ms; paso p95 sobre hasta 40 pasos):

| Cap. | Cambiar capítulo | Cambiar variante | Saltar al final | Paso p95 (máx) | Long task máx |
|---:|---:|---:|---:|---:|---:|
| 1 | 10,8 | — | 16,8 | 34,5 (35,0) | 0 |
| 6 | 8,7 | 17,9 | 32,8 | 34,3 (35,1) | 0 |
| 7 | 9,5 | 8,0 | 33,0 | 34,3 (35,1) | 0 |
| 11 | 20,0 | 24,3 | 33,1 | 34,7 (35,6) | 0 |
| 14 | 20,4 | 25,7 | 32,9 | 34,2 (35,2) | 0 |
| 16 | 10,5 | — | 19,9 | 34,4 (35,1) | 0 |

Todo en el suelo de dos fotogramas, sin long tasks.

## Capacidad del laboratorio (decisión de Opus)

Criterio oficial: ejecución completa &lt; 1 s, ningún long task &gt; 300 ms y «Ejecutando…» visible antes del cálculo. Experimental: termina sin error y está rotulada.

| | Oficial | Experimental |
|---|---|---|
| Motor | 5.000 operaciones | 10.000 |
| Interfaz | 5.000 (long task máx 265–268 ms: margen ≈ 10 %) | 10.000 (total 0,82–1,03 s; long task 0,88–1,0 s) |

Coincide con `LAB_VOLUME_OFFERED` = 5.000 y `LAB_VOLUME_EXPERIMENTAL` = 10.000. El «bloqueo a 5.000» observado durante el desarrollo no se reproduce en producción: el 85–90 % del tiempo es el motor (`runScenario` ≈ 60 %, oráculo ≈ 33 %); React ≈ 3 ms; pintado 19–31 ms; DOM constante (728 nodos). En un equipo el doble de lento, 5.000 rebasaría el umbral de 300 ms: se mantiene el aviso «puede tardar varios segundos». Eliminar el bloqueo a 10.000 requiere un Web Worker (fuera de alcance, A10).

**R4-08 aclarado:** los 17–21 s observados por el revisor corresponden a un perfil extremo en Node (10.000 operaciones, 10.000 filas iniciales, 100 % de duplicados y desorden, capacidad de cola 1), no al perfil por defecto. Con el perfil por defecto o con 10 % de duplicados y desorden, 10.000 operaciones tardan 0,8–1,0 s en la interfaz de producción.

## Límites de la medición

Un único equipo y navegador (Chromium); WebKit no medido en rendimiento. Sin sub-fases dentro de `runScenario`. Modo desarrollo no medido (React añade costes de comparación de props, ver `docs/benchmarks.md`).
