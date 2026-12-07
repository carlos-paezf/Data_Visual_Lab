# ETL vs. ELT: benchmarks y capacidad oficial

Mediciones del 6 de diciembre de 2026. Los tiempos son del **simulador en el navegador**, no de un motor de
datos real: sirven para fijar hasta qué tamaño de lote la clase sigue siendo fluida, no para comparar ETL con ELT.
La cantidad de pasos visuales tampoco mide rendimiento: ambas tuberías recorren la misma secuencia de 14 pasos.

## Cómo repetirlos

```bash
npx vitest run --config vitest.bench.config.ts bench/etl.bench.ts   # motor → bench-results/etl-motor.json
node scripts/bench-etl-ui.mjs etl-ui-desarrollo                     # interfaz, con `npm run dev` activo
```

Interfaz sobre la compilación de producción (el gancho `window.__dvl_etl` solo existe con `VITE_DVL_BENCH=1`;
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
cada paso; el resto es lo que se recalcula al moverse por la reproducción. Tres perfiles:

- **limpio**: sin defectos; todo se publica.
- **sucio**: 20–30 % de nulos, duplicados, importes y fechas inválidos y huérfanos.
- **peor caso**: lote limpio, fallo de carga con reintento y segunda ejecución con APPEND (18 pasos, tres cargas).

| Perfil | Registros | Pasos | generar (ms) | comparar (ms) | métricas (ms) | tablas (ms) | linaje del total (ms) |
|---|---:|---:|---:|---:|---:|---:|---:|
| limpio | 100 | 14 | 0,26 | 2,7 | 0,15 | 0,15 | 0,66 |
| limpio | 500 | 14 | 1,30 | 8,5 | 0,42 | 0,54 | 3,2 |
| limpio | 1.000 | 14 | 2,14 | 13,4 | 0,81 | 0,88 | 4,3 |
| limpio | 2.000 | 14 | 2,71 | 27,9 | 1,53 | 1,89 | 11,5 |
| sucio | 2.000 | 14 | 2,85 | 19,9 | 1,37 | 1,26 | 3,5 |
| peor caso | 500 | 18 | 1,00 | 9,4 | 0,41 | 0,80 | 3,6 |
| peor caso | 1.000 | 18 | 1,42 | 14,9 | 1,22 | 1,59 | 8,1 |
| peor caso | 2.000 | 18 | 2,76 | 31,8 | 1,46 | 3,27 | 17,3 |

El benchmark del motor **no mide memoria**: la primera versión publicaba una columna `heap_mb` que oscilaba con el
recolector (valores negativos) y se retiró. El revisor de arquitectura midió con `--expose-gc` que una comparación
de 2.000 registros retiene entre 12 y 15 MB (unos 30 MB durante la reconstrucción); el dato del navegador está en la
tabla de interfaz.

### Hallazgos de rendimiento corregidos

| Hallazgo | Antes | Después | Cómo |
|---|---:|---:|---|
| Linaje cuadrático (indicador total, 2.000 registros) | 424 ms | 11,5 ms | Índices por registro en `lineageOf` |
| Carga cuadrática: `comparar` con 2.000 registros | 78,7 ms | 27,9 ms | `Map` de claves en MERGE, `Set` en INSERT y un índice de filas por registro al publicar |
| Recorrido del grafo al resaltar un nodo | O(nodos × aristas) | O(nodos + aristas) | Índice de adyacencia |

Pruebas: `tests/etl-module.test.ts` (linaje con el lote máximo) y `tests/etl-domain.test.ts` (estrategias de carga).

## Interfaz, compilación de producción (`bench-results/etl-ui-produccion.json`)

«pintado» incluye dos fotogramas de espera: su suelo es ≈ 33 ms, así que no detecta regresiones por debajo de ese
umbral. Paneles lateral y de métricas abiertos. Segunda medición, tras las correcciones de las revisiones.

| Registros | cambiar parámetro, síncrono (ms) | cambiar parámetro, pintado (ms) | paso medio / peor (ms) | fps a 2x | tareas largas (máx.) | heap (MB) |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 3,0 | 34 | 33,3 / 34,1 | 60 | 0 | 5 |
| 500 | 10,4 | 19 | 33,3 / 34,1 | 60 | 0 | 7 |
| 1.000 | 11,4 | 26 | 33,2 / 34,1 | 60 | 0 | 8 |
| 2.000 | 39,3 | 63 | 33,4 / 34,7 | 60 | 0 | 11 |

- La fila de 24 registros se omite: es la primera acción tras cargar la página y su «pintado» (1,4 s) incluye el
  arranque del módulo, no el cambio de parámetro (1,5 ms síncronos).
- Cambio de vista con 2.000 registros: todas entre 32 y 34 ms. Inyectar un incidente: 49 ms pintado.
- El recuento de nodos del DOM (1.346) se toma con la vista Operación y no crece con el lote; no mide las vistas
  con desplegables, que por eso se acotaron (véase abajo).

### Hallazgos de interfaz corregidos

- **Listas sin límite.** En desarrollo, con 2.000 registros, abrir JOIN, Linaje y Cuarentena costaba 185, 201 y
  284 ms. Ahora listan como máximo 50 filas (`MAX_ROWS` en `components/format.ts`) con el aviso «Se muestran 50 de N…».
- **Desplegables de 2.000 opciones** en Registro y Linaje: ofrecen los 200 primeros registros y el seleccionado.
- **Contribuyentes del linaje**: se muestran 12 y «y N más», no una cadena de 14.000 caracteres.
- **Campos numéricos**: cada pulsación volvía a ejecutar las dos tuberías; ahora se aplican al salir del campo o con Intro.
- **Bitácora de auditoría**: conserva las últimas 200 entradas.
- El diagrama de carriles sustituye las fichas por un recuento a partir de 24 registros por nodo (`MAX_CHIPS`).

## Capacidad oficial

**2.000 registros por ejecución** (`MAX_RECORDS` en `domain/scenario.ts`; el generador y `checkScenario` lo imponen).

- No se reutiliza la cifra de Batch vs. Streaming (3.000 eventos): son motores distintos con costes distintos.
- Con 2.000 registros el único coste perceptible es recalcular al cambiar un parámetro: ≈ 40 ms síncronos en
  producción (≈ 32 ms el motor en el peor caso), sin tareas largas. Avanzar, retroceder y saltar son lecturas de
  estados precalculados.
- Rango recomendado para proyectar: 8–100 registros, donde cada registro es una ficha visible. Por encima de
  24 por nodo el diagrama muestra recuentos; el detalle se consulta en Tablas.
- No se ha medido por encima de 2.000 porque el laboratorio no lo permite; no se declara nada más allá.

## Lo que no se midió

- CPU limitada (*throttling*): en un equipo cuatro veces más lento, el cambio de parámetro con 2.000 registros
  rondaría 150–250 ms. Es una estimación, no una medición.
- Duración del render por componente (solo el tiempo hasta el segundo fotograma).

- WebKit y Firefox (el heap y las tareas largas solo los expone Chromium).
- Equipos de aula de gama baja ni proyectores a resoluciones distintas de 1920×1080.
- Sesiones largas (fugas de memoria tras muchos cambios de capítulo).
