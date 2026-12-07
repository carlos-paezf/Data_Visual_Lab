# Benchmarks · Integración vs. Federación

Mediciones locales en un único equipo (Windows 11, Node v22.15.0, Chromium de Playwright, 1920×1080). Son
indicativas: sirven para detectar regresiones, no como garantía de rendimiento en otros equipos.

## Unidades: qué significa «N registros»

| Medición | Unidad | Detalle |
|---|---|---|
| Dominio (`bench/ivf.bench.ts`) | **N transacciones en total** | Repartidas por mitades entre las dos tablas de hechos (tienda y ERP: N/2 cada una); N/10 clientes en el CRM; 5 % de claves sin cliente |
| Laboratorio (cap. 16) | **N registros generados** en la única tabla del laboratorio | Rango aceptado 100–10.000 (`LAB_SPECS.records`); se transfieren o filtran según la delegación |
| Escenario docente (cap. 1–15) | Catálogo fijo | 7 transacciones de hechos (6 + T007) y 4 clientes; no se escala |

**Capacidad oficial** del laboratorio: 10.000 registros generados (el máximo que acepta la interfaz). El dominio se midió
hasta 10.000 transacciones totales. Ninguna de las dos cifras es «registros por tabla».

**Rendimiento del simulador frente a latencias representadas.** Los milisegundos de esta página son tiempo de cómputo
del simulador en el navegador. Las latencias que muestra la interfaz (p. ej., 641,5 ms en el incidente 12) son
estimaciones del modelo de costos de las arquitecturas representadas, no mediciones.

## Dominio (`npm run bench`, `bench/ivf.bench.ts` → `bench-results/ivf-dominio.json`)

Ejecución completa del motor (plan + ejecución) con N transacciones en total (ver «Unidades»).

**Primera medición** (`99ddb88`):

| Registros | Federación sin delegar | Federación delegando | Integración | Linaje | Referencia independiente |
|---:|---:|---:|---:|---:|---:|
| 100 | 0,58 ms | 0,75 ms | 0,92 ms | 0,57 ms | 0,56 ms |
| 500 | 1,25 ms | 1,95 ms | 1,34 ms | 0,32 ms | 3,66 ms |
| 2.000 | 4,77 ms | 8,35 ms | 3,26 ms | 1,98 ms | 41,32 ms |
| 5.000 | 8,46 ms | 18,48 ms | 10,11 ms | 3,16 ms | 57,62 ms |
| 10.000 | 16,55 ms | 24,28 ms | 12,81 ms | 3,34 ms | 204,94 ms |

**Repetición al cierre** (`5cff12d`, tras los cambios del planificador y el linaje de `d0daf24`):

| Transacciones | Federación sin delegar | Federación delegando | Integración | Linaje | Referencia independiente |
|---:|---:|---:|---:|---:|---:|
| 100 | 0,26 ms | 0,42 ms | 0,71 ms | 0,31 ms | 0,29 ms |
| 500 | 0,59 ms | 1,04 ms | 0,78 ms | 0,17 ms | 2,33 ms |
| 2.000 | 2,00 ms | 3,45 ms | 1,97 ms | 0,79 ms | 15,77 ms |
| 5.000 | 4,96 ms | 8,22 ms | 4,20 ms | 1,56 ms | 25,37 ms |
| 10.000 | 9,76 ms | 13,30 ms | 6,89 ms | 1,81 ms | 94,31 ms |

Sin regresión: los cambios del cierre (una condición en el planificador, una comprobación en el linaje) no añaden
trabajo por fila. Las diferencias con la primera medición son variación del equipo, no una optimización.

- El linaje bajó de unos 265 ms a 3,3 ms a 10.000 registros tras indexar claves y memorizar el estado por instante.
- La referencia independiente es deliberadamente ingenua (bucles anidados) para no compartir código con el motor;
  solo se usa en pruebas y en el comparador, no en cada paso de la interfaz.

## Interfaz en producción (`scripts/bench-ivf-ui.mjs` → `bench-results/ivf-ui-produccion.json`)

Compilación con `VITE_DVL_BENCH=1` servida con `vite preview`. «Pintado» incluye dos fotogramas de espera, así que
su suelo es ≈ 33 ms; un valor en ese suelo significa que el trabajo cupo dentro de los fotogramas.

**Laboratorio (cap. 16)** con N registros generados. Cada fila comprueba que la ejecución ocurrió
(`ejecutado = true`) y que el resultado está en pantalla.

| Registros | Parámetros | Registrar predicción | Ejecutar | Tareas largas | Nodos DOM | Heap |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 32,7 ms | 33,6 ms | 33,0 ms | 0 | 540 | ≈ 13 MB |
| 500 | 34,1 ms | 35,2 ms | 31,8 ms | 0 | 540 | ≈ 13 MB |
| 2.000 | 33,5 ms | 34,3 ms | 33,2 ms | 0 | 540 | ≈ 14 MB |
| 5.000 | 33,4 ms | 33,3 ms | 33,4 ms | 0 | 540 | ≈ 14 MB |
| 10.000 | 33,7 ms | 33,1 ms | 32,9 ms | 0 | 540 | ≈ 14 MB |

El DOM no crece con N: el laboratorio muestra resúmenes y cifras, no filas individuales.

**Capítulos 1–16** (exploración): cambiar de capítulo, un paso, ir al final y volver al inicio. Máximos sobre los
16 capítulos: cambiar 35,1 ms; paso 33,9 ms; ir al final 34,7 ms; retroceder 34,4 ms. Todos en el suelo de dos
fotogramas. El capítulo con más nodos es el 5 (plan lógico y físico, ≈ 970 nodos). 0 errores de consola.

**Repetición al cierre** (`5cff12d`; las vistas cambiaron en `7089c3b` y el CSS de métricas en `f1dd8a6`):
laboratorio 100–10.000 registros: parámetros ≤ 34,4 ms, registrar ≤ 34,1 ms, ejecutar ≤ 34,1 ms, 0 tareas largas,
531 nodos DOM constantes, ≈ 14–15 MB; capítulos 1–16: máximos cambiar 34,4 ms, paso 34,6 ms, ir al final 34,3 ms,
retroceder 34,5 ms; capítulo con más nodos el 5 (966); 0 errores de consola. Todo en el suelo de dos fotogramas: sin
regresión. Resultado en `bench-results/ivf-ui-produccion.json`.

Nota de método: una primera pasada midió la fila de 100 registros antes de que el módulo diferido terminara de montar
(DOM de 16 nodos, sin resultado). Se corrigió el script para esperar a la vista montada y se repitió completo; la
tabla es la de la pasada corregida.

## Producción y seguridad

**Cierre de la Fase 5** (`5cff12d`, compilación normal sin `VITE_DVL_BENCH`, servida con `vite preview` y recorrida en
Chromium y WebKit): 4 simuladores disponibles y 7 planificados; en cada simulador, paso, reproducción, preferencias de
movimiento y entrada a evaluación sin respuestas visibles; 0 ganchos `__dvl*` en `window`; 0 peticiones a otros
orígenes; un script en línea inyectado no se ejecuta y el código pasado como texto a `setTimeout` se bloquea con la
violación `script-src: eval`; el único error de consola es el de esa prueba deliberada. En `dist/`: 0 `__dvl`, 0
`eval(` / `new Function(`, 0 fixture; las únicas URL externas son el espacio de nombres SVG y el enlace de errores de
React (texto, no peticiones).

**Medición anterior** (`d719594`):


- `npm run build` (incluye `tsc --noEmit`): correcta.
- CSP en `dist/index.html`: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
  font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'`.
- En `dist/assets/*.js`: 0 apariciones de `__dvl` (ningún gancho de pruebas, incluido `__dvl_ivf`), 0 de `eval(` o
  `new Function(`, 0 del fixture de pruebas.
- `npm audit` y `npm audit --omit=dev`: 0 vulnerabilidades.
