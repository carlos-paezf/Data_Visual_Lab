# Métricas y costos

## Tres clases de cifras

| Clase | Ejemplos | Origen |
|---|---|---|
| Observadas | Filas leídas y transferidas, bytes (carga y consulta), operadores ejecutados, fuentes leídas, versiones, reintentos, aciertos de caché | Las cuenta el motor al ejecutar |
| Estimadas | Latencia (camino crítico del DAG), latencia de carga, suma del trabajo | Modelo de latencia declarado |
| Supuestas | Latencias por fila, ancho de banda, tamaño de fila, precios unitarios | Parámetros configurables (`DEFAULT_COST`, `DEFAULT_PRICES`) |

- La latencia nunca suma ramas paralelas.
- En la integración se separan el tiempo de carga (`loadLatencyMs`) y el de consulta (`latencyMs`, medido desde que la
  copia existe).

## Costos (`costs.ts`)

Unidades ilustrativas y configurables, **no tarifas reales**. Los volúmenes salen de una ejecución del motor.

- **Integración**:
  - actualización (solicitudes y procesamiento de la carga, por sincronización);
  - transferencia de la carga;
  - almacenamiento (MB × horas);
  - procesamiento de las consultas en el DWH.
- **Federación**:
  - solicitudes a las fuentes;
  - transferencia;
  - procesamiento por consulta no servida desde caché;
  - almacenamiento de la caché.

Se comparan **horizontes**: con 1 consulta y 24 sincronizaciones, federar cuesta menos; con 10.000 consultas, integrar
cuesta menos. Una tasa de aciertos de caché del 90 % reduce el costo de la federación.

Supuestos explícitos:
- 100 B por fila almacenada;
- cada sincronización extrae todo (sin carga incremental).
