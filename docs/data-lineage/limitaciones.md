# Limitaciones · Data Lineage

Límites conocidos y aceptados del octavo simulador. Cada uno indica su origen (especificación, revisión o decisión de diseño) y por qué no se corrige. Las revisiones y rondas de corrección se resumen en [hallazgos.md](hallazgos.md).

Estados: **Limitación aceptada**, **Corregida** o **Corregida, con reserva**.

## Del modelo

- **Linaje observado por un motor propio, no por herramientas reales.** El motor (`domain/engine`) ejecuta un pipeline acotado (proyección, filtro por reglas, deduplicación, `join`, agregación) y emite su linaje. No se conecta a Spark, dbt, Airflow, Marquez ni a ningún catálogo. **[Limitación aceptada]** Decisión de diseño del brief: simulador local, sin red.
- **OpenLineage como concepto.** El capítulo 15 y la exportación JSON usan la forma de los eventos (START, COMPLETE, FAIL, facetas de entrada y salida), pero el esquema no se valida contra la especificación oficial ni se envía a ningún receptor. El evento START no lleva estado final. **[Limitación aceptada]**
- **Datos sintéticos y escala didáctica.** Clientes, ventas y CRM son inventados. El motor admite hasta `MAX_SOURCE_ROWS_EXPERIMENTAL = 10 000` filas de origen. Un `join` con más de `MAX_DERIVED_ROWS = 200 000` filas de salida falla con el motivo `fan-out-limit`, sin materializarse. **[Limitación aceptada]** Evidencia: `tests/dl-b2-limits.test.ts`, [../benchmarks.md](../benchmarks.md).
- **`hash53` no es criptográfico.** Los identificadores y el versionado por contenido usan un hash de 53 bits que no resiste colisiones adversarias. **[Limitación aceptada]** Origen: arquitectura §9.
- **Copias idénticas en el diff efectivo.** Con tres o más copias idénticas de una clave, el diff no sabe cuál «salió». Por eso el impacto potencial incluye el grupo de clave completo, y es deliberadamente más ancho que el efectivo. **[Corregida, con reserva]** El potencial nunca deja falsos negativos; puede dejar falsos positivos explicables. Evidencia: `tests/dl-b2-round2.test.ts` (fuzz de grupos de copias, keep-first y keep-last, en tres niveles).
- **`rootCause` recorta candidatas.** Las candidatas se ordenan y se recortan a `MAX_CANDIDATES = 20` antes de resolver su disposición. Primero van las que explican el desvío por sí solas y después las de mayor delta. La propagación aguas abajo solo se calcula para las primeras (`PROPAGATE_TOP`). Si el desvío se reparte entre muchas filas pequeñas, las que quedan fuera del recorte no se listan, y la respuesta no lo indica. Sin candidatas y con desvío, devuelve `not-evaluable` con motivo, nunca una causa inventada. **[Limitación aceptada]**
- **Renombres de esquema en `rootCause`.** Con esquemas distintos entre la línea base y la versión vigente, la alineación de filas cae a la identidad en lugar de posición y contenido. **[Limitación aceptada]** Origen: arquitectura §11, ronda 3.

## De la gobernanza

- **Redacción pedagógica.** `redactResult`/`resolveValue` es el único punto de redacción y las vistas no reciben valores restringidos. Pero los datos sintéticos viajan en el paquete de la aplicación: un usuario con las herramientas del navegador puede leerlos. **[Limitación aceptada]** Origen: arquitectura §9.
- **Candado de evaluación pedagógico.** Oculta respuestas, variantes e incidentes en pantalla, con rótulos neutros («Variante X»; «Caso X» en el capítulo 16). No es un control de seguridad: el estado vive en el navegador. Lo mismo ocurre en los demás simuladores; ver [../limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md). **[Limitación aceptada]** Evidencia de ausencia de fugas visibles: `tests/dl-c-closure.test.ts` (barrido de todas las vistas bajo candado, sin distinguir mayúsculas ni tildes).

## De la interfaz y el rendimiento

- **Laboratorio síncrono.** El cálculo corre en el hilo principal, sin Web Workers. En el dominio, el estimador avisa por encima de `LAB_WARN_MS` y rechaza con motivo por encima de `LAB_REJECT_MS = 3 000`, calibrado en este equipo. Subestima en 1 000 filas × 4 versiones con hipótesis (≈ 470 ms estimados frente a ≈ 620 ms reales). En equipos más lentos el límite efectivo es menor. **[Limitación aceptada]** Evidencia: [../benchmarks.md](../benchmarks.md).
- **Capacidad de la interfaz.** El laboratorio del capítulo 16 no expone filas ni versiones: trabaja con el escenario por defecto (40 filas, 1 versión), tres cambios predefinidos y cuatro predicciones. Por eso el aviso y el rechazo del estimador solo actúan en el dominio (`resolveLabParams`) y en sus pruebas, no en la interfaz. La interfaz de producción está medida con ese escenario en Chromium y WebKit ([benchmarks.md](benchmarks.md)). Las cotas de 1 000 filas (`MAX_SOURCE_ROWS_OFFICIAL`, marcador de validación) y 10 000 (experimental) solo están medidas en Node. **[Limitación aceptada]** Si el formulario añade esos controles, hay que ampliar `scripts/bench-dl-ui.mjs` y volver a medir.
- **Grafo didáctico.** La disposición del grafo es determinista por capas y pensada para decenas de nodos. No hay agrupación automática para grafos de cientos de nodos. A 1280×720 se ajusta el lienzo, sin reorganizarlo. **[Limitación aceptada]**
- **Navegadores.** La interfaz se verificó con Playwright en Chromium y WebKit. **Firefox no se ha verificado:** no arranca en este entorno (limitación aceptada desde la Fase 5; ver [../pruebas.md](../pruebas.md)). **[Limitación aceptada]**
- **Sin red ni servicios.** Todo se ejecuta en el navegador, sin backend, red ni IA. **[Limitación aceptada]**

## De las pruebas

- **Tiempos sensibles a la carga.** Con varias suites en paralelo aparecieron timeouts en Vitest (Data Lineage, CDC, Medallion). `vite.config.ts` fija `maxWorkers: 4` y plazos de 60 s, y se ampliaron los plazos de `cdc-keyframes` y del `beforeAll` de `medallion-module` sin tocar su lógica. Desde entonces, las ejecuciones completas pasan en una sola pasada. **[Corregida, con reserva]** Ver [regresion.md](regresion.md).
- **Oráculo independiente, no exhaustivo.** `domain/reference.ts` recalcula el pipeline sin importar código del motor (solo tipos). Cubre las variantes válidas × optimizaciones × formatos, configuraciones generadas y casos dirigidos (incluido el incidente 4), pero no contrasta cada incidente ni sus combinaciones. Esos se comprueban con la evidencia de activación y recuperación de [incidentes.md](incidentes.md). **[Limitación aceptada]**
