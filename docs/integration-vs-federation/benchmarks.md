# Benchmarks · Integración vs. Federación

Mediciones locales en un único equipo (Windows 11, Node v22.15.0, Chromium de Playwright, 1920×1080). Son
indicativas: sirven para detectar regresiones, no como garantía de rendimiento en otros equipos.

## Dominio (`npm run bench`, `bench/ivf.bench.ts` → `bench-results/ivf-dominio.json`)

Ejecución completa del motor (plan + ejecución) con N registros por tabla de hechos.

| Registros | Federación sin delegar | Federación delegando | Integración | Linaje | Referencia independiente |
|---:|---:|---:|---:|---:|---:|
| 100 | 0,58 ms | 0,75 ms | 0,92 ms | 0,57 ms | 0,56 ms |
| 500 | 1,25 ms | 1,95 ms | 1,34 ms | 0,32 ms | 3,66 ms |
| 2.000 | 4,77 ms | 8,35 ms | 3,26 ms | 1,98 ms | 41,32 ms |
| 5.000 | 8,46 ms | 18,48 ms | 10,11 ms | 3,16 ms | 57,62 ms |
| 10.000 | 16,55 ms | 24,28 ms | 12,81 ms | 3,34 ms | 204,94 ms |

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

Nota de método: una primera pasada midió la fila de 100 registros antes de que el módulo diferido terminara de montar
(DOM de 16 nodos, sin resultado). Se corrigió el script para esperar a la vista montada y se repitió completo; la
tabla es la de la pasada corregida.

## Producción y seguridad

- `npm run build` (incluye `tsc --noEmit`): correcta.
- CSP en `dist/index.html`: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:;
  font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'`.
- En `dist/assets/*.js`: 0 apariciones de `__dvl` (ningún gancho de pruebas, incluido `__dvl_ivf`), 0 de `eval(` o
  `new Function(`, 0 del fixture de pruebas.
- `npm audit` y `npm audit --omit=dev`: 0 vulnerabilidades.
