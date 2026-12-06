# Guía del docente

## Antes de la clase

1. `npm run dev` y abrir http://localhost:5173 (o servir la carpeta `dist/` tras `npm run build`).
2. Pantalla completa con `F`. La interfaz está diseñada para 1920×1080.
3. Elegir el nivel de profundidad (`1`–`4`):
   - **1 Conceptual**: solo flujo y resultado.
   - **2 Operativo**: etapas, colas y métricas básicas.
   - **3 Técnico**: offsets, commits, watermarks, garantías.
   - **4 Experto**: todos los detalles y contadores internos.
4. Activar el modo guiado (`G`) si se quiere que la reproducción se detenga en cada pregunta.

## Durante la clase

- `Espacio` reproduce o pausa; `←` `→` avanzan operación por operación. Cada paso resalta la línea de código y actualiza la explicación.
- Clic en un paquete abre el **inspector**: campos del registro, estado en cada arquitectura y su recorrido con tiempos.
- Clic en un componente (planificador, cola, procesador, destino) abre su detalle.
- `M` muestra métricas y gráficas; `C` oculta el código cuando sobra.
- `D` abre el **panel del docente**: notas del capítulo, incidentes inyectables y parámetros. `P` (modo presentación) lo oculta.
- Las preguntas muestran la respuesta de referencia solo al pulsar *Revelar*.
- `R` reinicia el capítulo y retira los incidentes inyectados.

## Capítulos

| # | Capítulo | Idea central | Pregunta formativa |
|---|---|---|---|
| 1 | Introducción conceptual | Misma fuente y misma lógica; cambia *cuándo* se procesa | ¿En qué se diferencian realmente? |
| 2 | Llegada de eventos | Batch almacena; Streaming procesa de inmediato | ¿Por qué el dashboard de Batch sigue en cero? |
| 3 | Acumulación de registros | Los datos existen pero aún no son información | ¿Qué ocurrirá en t = 5 s? |
| 4 | Ejecución del primer lote | Disparo, lectura, proceso y publicación atómica | ¿Cuándo quedó disponible el resultado y cuál fue la latencia de E01? |
| 5 | Segundo ciclo | Ambos convergen en $400.000 por caminos distintos | ¿Qué mostrará Batch al terminar B2? |
| 6 | Latencia y throughput | Son métricas distintas; mejorar una no implica la otra | ¿Qué arquitectura presenta mayor latencia? |
| 7 | Microbatch | Lotes pequeños y frecuentes: un punto intermedio | ¿Un intervalo de 100 ms lo convierte en streaming? |
| 8 | Arquitecturas bajo presión | Backlog, consumer lag y backpressure | ¿Qué ocurre si la llegada supera la capacidad? |
| 9 | Ventanas temporales | Tumbling, sliding y session sobre un flujo no acotado | ¿En cuántas ventanas sliding cae cada venta? |
| 10 | Event Time vs. Processing Time | Watermark, fuera de orden, tardíos y allowed lateness | ¿Qué hacer con E08, cuya ventana ya publicó? ¿Cuál cifra es la oficial ante un auditor? |
| 11 | Tolerancia a fallos | At-most / at-least / exactly-once e idempotencia | ¿Cómo evitar contar E03 dos veces? ¿Basta el broker para exactly-once? |
| 12 | Aplicaciones empresariales | Ocho casos para decidir arquitectura con criterios | El gerente pide ver la liquidación diaria "en tiempo real": ¿qué proponer? |
| 13 | Laboratorio experimental | Todos los parámetros editables | ¿Qué cambio único devuelve la latencia por debajo de 1 s? |

Los capítulos 1–5 forman una sola secuencia continua (0–12 s): al terminar un capítulo la reproducción entra en el siguiente.

### Variantes

Varios capítulos tienen un selector de variante en el encabezado (por ejemplo: carga sostenida en el 6, tipo de ventana en el 9, política de tardíos en el 10, garantía de entrega en el 11). Cambiar de variante recalcula la simulación con esa configuración.

## Secuencia sugerida (sesión de 90 minutos)

| Tiempo | Actividad |
|---|---|
| 0–10 | Capítulo 1 en nivel 1: plantear el problema de negocio |
| 10–35 | Capítulos 2–5 en modo guiado; pedir predicciones antes de revelar |
| 35–45 | Capítulo 6: leer latencia y throughput en las gráficas |
| 45–55 | Capítulos 7 y 8: Microbatch y presión; inyectar *Reducción de capacidad* |
| 55–70 | Capítulos 9 y 10 en nivel 3: ventanas, watermark y tardíos |
| 70–80 | Capítulo 11: comparar las tres garantías con y sin destino idempotente |
| 80–90 | Capítulo 12: discusión de casos; cierre con criterios de decisión |

El capítulo 13 sirve para taller: que los estudiantes propongan una configuración y predigan el resultado antes de ejecutarla.

## Incidentes inyectables

Se aplican en el instante actual y solo afectan lo que ocurre después. Cada uno muestra causa, componente afectado, impacto, mitigación y lectura de gobernanza.

| Incidente | Qué demuestra |
|---|---|
| Evento duplicado | Deduplicación por clave e idempotencia |
| Estructura inválida / Valor fuera de dominio | Validación, cuarentena y calidad de datos |
| Evento tardío / fuera de orden | Event time, watermark y política de tardíos |
| Interrupción del procesador | Recuperación y garantías de entrega |
| Saturación de la cola | Buffer acotado: backpressure o descarte |
| Reducción de capacidad | Crecimiento de latencia y lag |
| Fallo del destino | Reintentos sin pérdida |
| Reintento de publicación | Por qué el destino debe ser idempotente |
| Pérdida de un evento | Costo de at-most-once |
| Reinicio de un consumidor | Reanudación desde el offset confirmado |

## Conexión con gobernanza de datos

- **Calidad**: reglas de validación con causa explícita de rechazo.
- **Linaje y trazabilidad**: el inspector muestra el recorrido completo de cada registro.
- **Acuerdos de nivel de servicio**: la latencia y la frescura del dato dependen de la arquitectura elegida.
- **Auditoría y reproceso**: Batch reprocesa lotes completos; Streaming depende de offsets, retención e idempotencia.
- **Completitud**: los tardíos obligan a decidir entre publicar pronto o publicar completo.

## Mensajes que conviene dejar claros

- Los tiempos de proceso son parámetros del escenario, no propiedades del paradigma (Batch está configurado con menor costo por registro).
- Streaming no es "mejor": cambia latencia por complejidad operativa y de garantías.
- Baja latencia no implica alto throughput, ni al revés.
- Microbatch no es streaming evento a evento, aunque el intervalo sea pequeño.
- Exactly-once es una propiedad de extremo a extremo: requiere cooperación del destino.
- El watermark es una estimación de completitud, no una garantía.
