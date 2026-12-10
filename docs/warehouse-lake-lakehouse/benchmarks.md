# Benchmarks · Data Warehouse vs. Data Lake vs. Lakehouse

Fecha: 2026-12-10. Datos completos: [`bench-results/wll-ui-produccion.json`](../../bench-results/wll-ui-produccion.json). Script: [`scripts/bench-wll-ui.mjs`](../../scripts/bench-wll-ui.mjs).

## Entorno y método

- **Compilación:** de producción con el gancho `VITE_DVL_BENCH=1`, en un directorio temporal, servida con `vite preview`. La CSP y el resto de la compilación no cambian.
- **Commit:** `69468a2`. El JSON marca `arbol_con_cambios: true` solo porque el propio archivo de resultados aún no estaba versionado.
- **Equipo:** Intel i5-12450HX, 12 hilos, 23,7 GB, Windows 11, Node 22.15.
- **Navegadores:** Chromium y WebKit de Playwright, headless. Firefox no arranca en este entorno.
- **Repeticiones:** 1 de calentamiento y 3 medidas por caso; se dan la mediana y el máximo. Con n = 3 el p95 es solo indicativo.
- **Semilla:** cada iteración usa una semilla distinta (7 + i). El campo `metodo.parametro_de_volumen` del JSON dice «semilla 7», pero es un texto desfasado.
- **Suelo de pintado:** las cifras que incluyen pintado esperan dos `requestAnimationFrame`, así que su mínimo es ≈ 33 ms a 60 Hz.
- **WebKit:** no ofrece `performance.memory` ni `longtask`. En el JSON el laboratorio deja esos campos en `null`. La tabla de capítulos imprime «lt max 0» para WebKit; eso significa «no medido», no «sin tareas largas».

### Corrección de método (registrada)

La primera pasada medía aciertos de caché. `state/lab.ts` cachea las ejecuciones del laboratorio por parámetros, y con la misma semilla las repeticiones 2 y 3 reutilizaban el resultado de la 1. Daban ≈ 40 ms con cualquier volumen.

Se detectó al ver tiempos planos frente a estimaciones crecientes. El script pasó a usar una semilla por iteración (commit `69468a2`) y la medición se repitió. Las cifras de abajo son las de la segunda pasada. Fue una excepción de Opus, registrada en la bitácora.

## Laboratorio (capítulo 16, 1920×1080)

Tiempo total del clic al resultado pintado, como mediana/máximo en ms. Entre paréntesis, la estimación del dominio en ms.

| Registros | Perfil | Chromium | WebKit | Aviso |
|---|---|---|---|---|
| 100 | lakehouse por defecto (12) | 50 / 57 | 78 / 80 | no |
| 500 | lakehouse por defecto (21) | 39 / 49 | 95 / 113 | no |
| 2.000 | lakehouse por defecto (55) | 54 / 59 | 126 / 128 | no |
| 5.000 | lakehouse por defecto (124) | 75 / 86 | 158 / 172 | no |
| 10.000 | lakehouse por defecto (238) | 123 / 140 | 232 / 233 | no |
| 2.000 | CoW, 12 rondas, 4 escritores (577) | 170 / 173 | 361 / 392 | no |
| 5.000 | CoW, 12 rondas, 4 escritores (1.322) | 357 / 454 | 733 / 751 | sí |
| 10.000 | CoW, 12 rondas, 4 escritores (2.564) | 608 / 677 | 1.451 / 1.452 | sí |
| 2.000 | CoW, 20 rondas, 4 escritores (932) | 236 / 250 | 507 / 522 | no |
| 5.000 | CoW, 20 rondas, 4 escritores (2.138) | 503 / 541 | 1.217 / 1.380 | sí |
| 10.000 | CoW, 20 rondas, 4 escritores (4.148) | rechazado | rechazado | — |

**En todas las ejecuciones:**
- El estado «Ejecutando» se ve en el primer fotograma tras el clic.
- El resultado coincide con el oráculo.
- No hubo errores de consola.

**Tareas largas (Chromium):** la mayor fue de 660 ms, con 10.000 registros, CoW, 12 rondas y 4 escritores. Con el perfil por defecto no pasan de 119 ms a 10.000 registros.

**Estimador:** se compara con la fase de cálculo, que va del primer fotograma al resultado en el almacén.
- En los perfiles pesados (≥ 500 ms estimados) sobreestima ≈ ×4–4,5 en Chromium y ≈ ×1,9–2 en WebKit. Así ningún caso que el estimador acepta pasa de 1,5 s en el navegador más lento.
- En los casos pequeños domina el costo fijo de la interfaz y el estimador puede quedarse corto. Por ejemplo, en WebKit con 100 registros estima 12 ms y el cálculo tarda 19 ms. No tiene efecto práctico, porque son decenas de milisegundos. El rechazo (> 3 s estimados) corta el perfil más pesado a partir de ≈ 7.100 registros.

### Capacidad

- **Oficial: 5.000 registros** (`LAB_CAPACITY.official`). Con el perfil por defecto, ≤ 86 ms en Chromium y ≤ 172 ms en WebKit. En el peor perfil aceptado, ≤ 541 ms y ≤ 1,38 s respectivamente, con aviso previo.
- **Experimental: 10.000 registros** (`LAB_CAPACITY.experimental`, que también es el tope del formulario). Con el perfil por defecto, ≤ 140 ms y ≤ 233 ms. Con perfiles pesados, hasta 1,45 s de bloqueo en WebKit con aviso, y el estimador rechaza el resto.
- El cálculo es síncrono, sin Web Workers (decisión de fase), así que los tiempos dependen del equipo. Ver [limitaciones.md](limitaciones.md).

## Navegación por capítulos

Mediana en ms con pintado incluido (suelo ≈ 33 ms). Rangos sobre los capítulos 1, 4, 9, 11, 12, 14, 15 y 16.

| Acción | Chromium 1920×1080 | Chromium 1280×720 | WebKit 1920×1080 | WebKit 1280×720 |
|---|---|---|---|---|
| Cambiar de capítulo | 6–19 | 6–20 | 31–34 | 31–34 |
| Cambiar de variante | 4–25 | 10–34 | 31–35 | 31–34 |
| Saltar al final | 33–34 | 33–34 | 45–56 | 45–47 |
| Paso a paso, p95 (40 pasos) | 34–35 | 34–35 | 47–61 | 47–48 |
| Paso a paso, máximo | 45 | 35 | 65 | 62 |

Chromium no registró tareas largas al navegar. Las medidas de navegación hechas de forma síncrona (`_sync_ms`) están en el JSON.

## Paquete

El chunk que contiene el módulo es `App-*.js`: 790.877 B, 222.384 B en gzip. Es el chunk compartido de la aplicación, no solo de WLL. En total hay 13 chunks JS con 3.398.304 B. Vite avisa de chunks > 500 kB, igual que en fases anteriores. No se aplicó división de código, porque queda fuera del alcance de la fase.
