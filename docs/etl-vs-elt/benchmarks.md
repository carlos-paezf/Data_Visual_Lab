# ETL vs. ELT: benchmarks y capacidad oficial

Mediciones del 6 de diciembre de 2026. Los tiempos son del **simulador en el navegador**, no de un motor de
datos real: sirven para fijar hasta qué tamaño de lote la clase sigue siendo fluida, no para comparar ETL con ELT.
La cantidad de pasos visuales tampoco mide rendimiento: ambas tuberías recorren la misma secuencia de 14 pasos.

## Cómo repetirlos

```bash
npx vitest run --config vitest.bench.config.ts bench/etl.bench.ts   # motor → bench-results/etl-motor.json
node scripts/bench-etl-ui.mjs etl-ui-desarrollo                     # interfaz, con `npm run dev` activo
```

Interfaz sobre la compilación de producción (el gancho `window.__etl` solo existe con `VITE_DVL_BENCH=1`;
la compilación normal no lo incluye):

```bash
VITE_DVL_BENCH=1 npx vite build --outDir <dir-temporal>
npx vite preview --outDir <dir-temporal> --port 4174
BENCH_URL=http://localhost:4174/ node scripts/bench-etl-ui.mjs etl-ui-produccion
```

Entorno: Windows 11, Node, Chromium de Playwright a 1920×1080, un solo equipo. Son órdenes de magnitud, no
valores garantizados en otro hardware.

## Motor (`bench-results/etl-motor.json`)

`generar` crea el escenario del laboratorio; `comparar` ejecuta ETL y ELT completos y precalcula el estado de
cada paso; el resto es lo que se recalcula al moverse por la reproducción. Perfil «limpio»: sin defectos
(todo se publica, el caso más caro). Perfil «sucio»: 20–30 % de nulos, duplicados, importes y fechas inválidos y huérfanos.

| Perfil | Registros | generar (ms) | comparar (ms) | métricas (ms) | tablas (ms) | linaje del total (ms) |
|---|---:|---:|---:|---:|---:|---:|
| limpio | 8 | 0,07 | 0,60 | 0,07 | 0,06 | 0,17 |
| limpio | 100 | 0,19 | 2,17 | 0,17 | 0,12 | 0,64 |
| limpio | 500 | 0,57 | 12,0 | 0,43 | 0,52 | 3,1 |
| limpio | 1.000 | 0,92 | 26,5 | 0,80 | 0,92 | 5,1 |
| limpio | 2.000 | 1,49 | 78,7 | 1,51 | 1,94 | 10,7 |
| sucio | 661 | 0,53 | 6,4 | 0,51 | 0,41 | 1,6 |
| sucio | 2.000 | 1,45 | 24,0 | 1,60 | 1,24 | 3,3 |

La columna de memoria del archivo (`heap_mb`) oscila con el recolector y no se usa como evidencia.

### Hallazgo corregido: linaje cuadrático

La primera medición dio **424 ms** para el linaje del indicador total con 2.000 registros (88 ms con 1.000):
`lineageOf` buscaba con `includes`/`some`/`filter` dentro del bucle por registro. Se indexó por registro
(conjuntos y mapas) y bajó a **10,7 ms**. Cubierto por una prueba en `tests/etl-module.test.ts`
(contribuyentes completos y aristas sin duplicar con el lote máximo).

## Interfaz, compilación de producción (`bench-results/etl-ui-produccion.json`)

«pintado» incluye dos fotogramas de espera: su suelo es ≈ 33 ms.

| Registros | cambiar parámetro, síncrono (ms) | cambiar parámetro, pintado (ms) | paso medio / peor (ms) | fps a 2x | tareas largas (máx.) | nodos DOM | heap (MB) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 24 | 1,1 | 24 | 33,3 / 34,2 | 60 | 0 | 1.285 | 5 |
| 100 | 3,3 | 27 | 33,3 / 34,0 | 60 | 0 | 1.285 | 5 |
| 500 | 13,9 | 19 | 33,3 / 34,4 | 60 | 0 | 1.285 | 7 |
| 1.000 | 30,1 | 39 | 33,3 / 34,5 | 60 | 0 | 1.285 | 8 |
| 2.000 | 75,1 | 84 | 33,4 / 34,8 | 60 | 2 (79 ms) | 1.285 | 11 |

Cambio de vista con 2.000 registros: todas entre 30 y 35 ms, salvo Registro (52 ms, por el selector de
registros). Inyectar un incidente: 51 ms pintado.

### Hallazgo corregido: listas sin límite

En desarrollo, con 2.000 registros, abrir JOIN, Linaje y Cuarentena costaba 185, 201 y 284 ms porque listaban
todas las filas. Ahora listan como máximo 50 (`MAX_ROWS` en `components/format.ts`) y muestran un aviso
(«Se muestran 50 de N…») que remite a la vista Tablas, que filtra y pagina. Tras el cambio: 34, 50 y 33 ms en
desarrollo. El diagrama de carriles ya sustituía las fichas por un recuento a partir de 24 registros por nodo
(`MAX_CHIPS`), por eso el DOM no crece con el lote.

## Capacidad oficial

**2.000 registros por ejecución** (`MAX_RECORDS` en `domain/scenario.ts`; el generador y `checkScenario` lo imponen).

- No se reutiliza la cifra de Batch vs. Streaming (3.000 eventos): son motores distintos con costes distintos.
- Con 2.000 registros el único coste perceptible es recalcular al cambiar un parámetro: ≈ 75 ms síncronos
  (una tarea larga de ≈ 80 ms). Avanzar, retroceder y saltar son lecturas de estados precalculados.
- Rango recomendado para proyectar: 8–100 registros, donde cada registro es una ficha visible. Por encima de
  24 por nodo el diagrama muestra recuentos; el detalle se consulta en Tablas.
- No se ha medido por encima de 2.000 porque el laboratorio no lo permite; no se declara nada más allá.

## Lo que no se midió

- WebKit y Firefox (el heap y las tareas largas solo los expone Chromium).
- Equipos de aula de gama baja ni proyectores a resoluciones distintas de 1920×1080.
- Sesiones largas (fugas de memoria tras muchos cambios de capítulo).
