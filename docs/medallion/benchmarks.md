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
    respuesta con 5.000 o 10.000 filas en el DOM) **no está medida** para Medallion.
  - No mide `runPipeline`.
  - Con 5 repeticiones, el p95 es el máximo y tiene poca potencia estadística.
  - Es un solo equipo. Otro equipo, o el navegador con sus herramientas en segundo plano, puede cambiar las cifras.

Recomendación: la capacidad oficial de 5.000 registros y la experimental de 10.000 son coherentes con el motor. Antes de
afirmar una capacidad de la interfaz, conviene medir en el navegador de producción, siguiendo el método de
`scripts/bench-ivf-ui.mjs` usado en la Fase 5 de Integración vs. Federación.
