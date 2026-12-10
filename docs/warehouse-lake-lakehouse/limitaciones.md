# Limitaciones · Data Warehouse vs. Data Lake vs. Lakehouse

Límites conocidos y aceptados del séptimo simulador. Cada uno indica su origen (especificación, hallazgo de revisión o decisión de diseño) y por qué no se corrige. Los hallazgos citados (R2-08, N2…) están en [hallazgos.md](hallazgos.md).

Estados: **Limitación aceptada**, **Corregida** o **Corregida, con reserva**.

## Del modelo

- **Sin motor SQL real.** Las consultas son un lenguaje acotado (selección, filtro, agregación, `join`, orden) que el ejecutor valida contra la especificación. No se interpreta SQL arbitrario y los listados SQL son ilustrativos. **[Limitación aceptada]** Decisión de diseño del brief: no admitir SQL arbitrario.
- **Sin nube ni productos reales.** Parquet, el formato de tabla (inspirado en Delta Lake e Iceberg), el catálogo y el almacenamiento de objetos son modelos didácticos en memoria. No se reproduce el formato binario de Parquet ni el protocolo de ningún producto. **[Limitación aceptada]**
- **Costos ilustrativos.** El capítulo 14 expresa los costos en «milli-uc ilustrativas» de un modelo propio, no en precios de un proveedor. La métrica «costo de la opción ganadora» se refiere a la última carga con ganador (W-HYB). **[Limitación aceptada]**
- **Concurrencia optimista simplificada.** Las confirmaciones usan CAS sobre la versión vigente con tres políticas (abort, retry, fail-on-any). Con retry, el rebase automático solo se admite cuando las escrituras intercaladas no comparten partición con un overwrite. Si la comparten, la confirmación aborta y no se intenta una fusión semántica (N3). **[Limitación aceptada]** Evidencia: `tests/wll-r5-overwrite-delete.test.ts`. Con retry, un `delete`, `update` o `merge` sobre una clave que el escritor no vio en su base aborta si otra escritura la inserta (G01-D1; se aborta, no se fusiona). Evidencia: `tests/wll-g01-retry-unseen.test.ts`.
- **Datos sintéticos.** Clientes, transacciones e importes son inventados. Las latencias y los costos son del modelo, no tiempos reales. **[Limitación aceptada]**

## De la gobernanza

- **La clave del `join` no pasa por la autorización de columnas** (hallazgo de revisión declarado). **[Limitación aceptada]** Evidencia: [hallazgos.md](hallazgos.md), «Limitaciones residuales declaradas».
- **Ordenar por una columna enmascarada revela el orden real**, aunque no los valores. **[Limitación aceptada]**
- **k=2 no es k-anonimato.** El umbral de celda impide entregar grupos de una sola fila, pero un analista puede reconstruir filas individuales en dos casos (N2):
  - combinando `min`, `max` y `count` en celdas de dos filas;
  - restando totales de consultas que difieren en una fila.

  Desde R5, la traza ya no muestra los conteos de las celdas suprimidas. Declarado en el capítulo 15. **[Limitación aceptada]** Evidencia: `tests/wll-r5-governance-trace.test.ts`.
- **El seudónimo es reversible** (R2-08). Es un hash sin clave secreta, reversible por diccionario. Declarado en el capítulo 15. **[Limitación aceptada]**
- **Valores de partición en la traza** (N1). Si una tabla se particiona por una columna restringida, la traza que ve un rol restringido redacta sus valores (`cliente=***`). Ningún escenario actual particiona así. Desde G01-D2 la redacción alcanza también a los errores de ejecución (`detail`, `path`) y a la auditoría. Si un autorizador personalizado no entrega `isRestrictedColumn`, el ejecutor no redacta (el oficial siempre lo entrega). **[Corregida, con reserva]** Evidencia: `tests/wll-r5-governance-trace.test.ts`, `tests/wll-g01-redaction-errors.test.ts`.
- **Candado de evaluación pedagógico.** Oculta las respuestas en pantalla, pero no es un control de seguridad. Lo mismo ocurre en los demás simuladores; ver [../limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md). **[Limitación aceptada]**

## De la interfaz y el rendimiento

- **Laboratorio síncrono.** El cálculo se hace en el hilo principal, sin Web Workers, por decisión de fase. El estimador avisa por encima de 1 s y rechaza por encima de 3 s, y está calibrado en tiempo de CPU en este equipo. En equipos más lentos el límite efectivo es menor. Las cifras de capacidad oficial y experimental están en [benchmarks.md](benchmarks.md). **[Limitación aceptada]**
- **Alturas de ventana bajas (≤ 800 px).** Las métricas «no disponible» se muestran en una sola línea, con el motivo truncado y completo en el tooltip. Hasta R5 se ocultaban. **[Corregida, con reserva]** Evidencia: `e2e/wll-r3.spec.ts` (R3-05).
- **Un solo panel abierto por debajo de 1900×1000.** La interfaz abre a la vez el panel de métricas o el lateral, no ambos. Decisión de maquetación para respetar la altura mínima de la vista `clamp(220px, 34vh, 440px)`. **[Limitación aceptada]**
- **Navegadores.** La interfaz se verificó con Playwright en Chromium y WebKit. **Firefox no se ha verificado:** no arranca en este entorno (limitación aceptada desde la Fase 5; ver [../pruebas.md](../pruebas.md)). **[Limitación aceptada]**
- **Sin red ni servicios.** Todo se ejecuta en el navegador, sin backend, red ni IA. La hipótesis del laboratorio se compara solo con cifras. **[Limitación aceptada]**

## De las pruebas

- **Tiempos sensibles a la carga.** Con varias suites en paralelo se observaron timeouts aislados que pasan al repetirse:
  - Vitest: `wll-c-leaks`.
  - Playwright en WebKit: `wll-d` (axe) y `wll-e` (capítulo 11).

  No se cambiaron timeouts. Ver [regresion.md](regresion.md). **[Limitación aceptada]**
