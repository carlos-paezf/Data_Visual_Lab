# Especificación de simulador: «Integración vs. Federación de Datos»

| Campo | Valor |
|---|---|
| Identificador (`id` del catálogo) | `integration-vs-federation` |
| Título en español | Integración vs. Federación de Datos |
| Término técnico en inglés | Data Integration vs. Data Federation (Data Virtualization) |
| Autor / responsable | Opus (dirección técnica, dominio); Sonnet (interfaz, contenido, pruebas de interfaz) |
| Revisores independientes | Cuatro revisiones de la Fase 5 (`docs/integration-vs-federation/hallazgos.md`) |
| Estado | en revisión → implementada al cierre de la Fase 5 |
| Fecha | 2026-12-07 |

## 1. Objetivo pedagógico

- Objetivos generales:
  1. **Comparar** la integración física (copia materializada) con la federación (consulta en origen) sobre los mismos datos, reglas e instantánea, y **demostrar** que su resultado lógico coincide.
  2. **Predecir** cómo cambian transferencia, latencia, vigencia, disponibilidad y seguridad según el plan, las capacidades de los conectores y la política elegida.
  3. **Justificar** una arquitectura (integrada, federada o híbrida) para un caso con requisitos de vigencia, costo, gobernanza y disponibilidad.
- Decisión profesional: cuándo copiar los datos a un almacén central y cuándo consultarlos donde viven.
- Relación con gobernanza: linaje distribuido, permisos que viajan con la consulta, versiones leídas, auditoría.

| Capítulo | Objetivo observable | Evidencia en la simulación |
|---|---|---|
| 1 Fundamentos | Distinguir integración física, lógica y federación | Mismo informe por dos rutas; tabla de conceptos |
| 2 Sistemas heterogéneos | Describir fuentes, esquemas y capacidades | Explorador de fuentes y conectores |
| 3 Integración materializada | Seguir extracción, carga y consulta en el DWH | Plan físico de integración y su resultado |
| 4 Federación y virtualización | Seguir la consulta federada operador por operador | Plan federado, ubicación de cada operador |
| 5 Plan de ejecución | Leer un plan lógico y su plan físico | Árbol de operadores con dependencias |
| 6 Predicate Pushdown | Calcular la transferencia con y sin filtro delegado | Bytes medidos por el motor |
| 7 Projection y Aggregation Pushdown | Explicar qué agregados se pueden combinar | AVG = SUM/COUNT; COUNT DISTINCT no suma |
| 8 Joins distribuidos | Comparar estrategias de join y sus cardinalidades | Visualizador de join; clave duplicada infla ventas |
| 9 Vigencia y consistencia | Explicar por qué dos rutas dan cifras distintas en un instante | T007: 6/400.000 frente a 7/460.000 |
| 10 Caché y materialización | Predecir aciertos, expiración y riesgo de datos viejos | Reloj simulado, TTL, clave de caché |
| 11 Rendimiento y costos | Separar lo observado, lo estimado y lo supuesto | Métricas del motor con etiquetas |
| 12 Disponibilidad | Elegir una política ante una fuente caída | 18 incidentes con política explícita |
| 13 Seguridad y privacidad | Mostrar que una optimización no salta permisos | RBAC, columnas, filas, enmascaramiento |
| 14 Gobernanza y linaje | Rastrear una cifra hasta sus registros y versiones | Bogotá 175.000 ← T001, T003, C01 |
| 15 Arquitecturas híbridas | Justificar una combinación | Comparador de instantáneas y políticas |
| 16 Laboratorio | Explorar parámetros y defender una predicción | Valores pedidos, aceptados y generados |

## 2. Prerrequisitos conceptuales

- SQL básico (SELECT, WHERE, JOIN, GROUP BY), modelo relacional, ETL/ELT (simulador 2), calidad de datos (simulador 3).

| Término nuevo (español) | English Term | Definición breve | ¿Glosario? |
|---|---|---|---|
| Integración física | Physical integration | Copiar y unificar los datos en un repositorio propio | Se añade |
| Integración lógica | Logical integration | Vista unificada sin copiar necesariamente los datos | Se añade |
| Federación | Data federation | Consulta que se descompone y se ejecuta en las fuentes | Se añade |
| Virtualización | Data virtualization | Capa que expone vistas sobre fuentes; puede usar federación, caché o réplicas | Se añade |
| Replicación | Replication | Copia mantenida de una fuente, con retraso (lag) | Se añade |
| Materialización | Materialization | Guardar el resultado de una consulta para reutilizarlo | Se añade |
| Caché | Cache | Copia temporal con vida útil (TTL) y clave | Se añade |
| Consulta distribuida | Distributed query | Una consulta cuyos operadores corren en varios sistemas | Se añade |
| Procesamiento distribuido | Distributed processing | Reparto de trabajo de cómputo; no implica federación | Se añade |
| Delegación | Pushdown | Ejecutar un operador en la fuente para mover menos datos | Se añade |
| Instantánea | Snapshot | Conjunto de versiones leídas en un instante | Se añade |
| Vigencia | Freshness | Antigüedad de los datos respecto de la fuente | Se añade |

Conceptos erróneos que el simulador **no** debe enseñar (y que las preguntas confrontan):
- «Federar siempre es más rápido» / «integrar siempre es más rápido».
- «La federación no copia datos»: transfiere datos en cada consulta.
- «La virtualización es lo mismo que la federación».
- «Delegar el filtro siempre reduce la latencia».
- «El promedio global es el promedio de promedios»; «COUNT DISTINCT global es la suma de los parciales».
- «Si la fuente no responde, cero filas».
- «Caché = datos actuales»; «materializar = integrar».
- «LEFT JOIN e INNER JOIN deberían coincidir; si no, hay un error».

## 3. Guion narrativo

Cada capítulo parte de una pregunta, muestra la ejecución paso a paso (un paso = un operador completado, en orden de
dependencias) y cierra con una pregunta formativa. Máximo dos conceptos nuevos por capítulo; 6–12 minutos cada uno.
El detalle por capítulo vive en `src/simulations/integration-vs-federation/content/chapters.ts` y en la guía docente.

## 4. Escenarios

| Escenario | Entrada | Diferencia entre alternativas | Resultado esperado |
|---|---|---|---|
| Base (§10 del encargo) | A: T001 C01 100.000; T002 C02 50.000; T003 C01 75.000 · B: T004 C03 40.000; T005 C99 80.000; T006 C04 55.000 · CRM: C01 Bogotá, C02 Medellín, C03 Cali, C04 Barranquilla | Integración (DWH) frente a federación | 6 transacciones, 400.000; 4 clientes; 5 con correspondencia (320.000), 1 sin ella (80.000). LEFT JOIN por ciudad: Bogotá 2/175.000, Medellín 1/50.000, Cali 1/40.000, Barranquilla 1/55.000, Sin correspondencia 1/80.000 (C99) |
| INNER JOIN | Igual | Tipo de join | 5 / 320.000; la diferencia es C99, no un error |
| Vigencia | + T007 C02 60.000 en A tras la carga | Momento de lectura | Instantánea vieja 6/400.000; federada 7/460.000; integrada tras sincronizar 7/460.000 |
| Clave duplicada | CRM con C01 dos veces | Estrategia de join | Bogotá infla a 4 filas / 350.000 si no se deduplica |
| Laboratorio de delegación | 10.000 registros × 500 B, selectividad 1–100 % | Con o sin delegación | A 10 %: 5.000.000 B frente a 500.000 B (−90 %) |
| Fuente caída | Incidentes 1–18 | Política | Falla, reintento, versión autorizada previa, parcial etiquetado, exclusión, cancelación, reproceso |

- Escenario en el que todas las alternativas fallan: fuente B caída con política «fallar» y sin copia autorizada.
- Equivalencia: con la misma instantánea, reglas y datos, ambos planes producen exactamente el mismo resultado; lo verifica una referencia independiente.

## 5. Modelo de dominio

- Entidades: `Source` (motor, tablas, capacidades, disponibilidad, versión), `Table` (columnas tipadas, filas, versión),
  `Query` (declarativa y tipada: fuentes, unión, join, filtro, agrupación, agregados, orden), `PlanNode` (operador,
  entradas, salida, ubicación), `Plan` (lógico y físico), `Trace` (pasos con relación intermedia, bytes, tiempos),
  `Snapshot` (versiones leídas), `CacheEntry`, `Incident`, `Policy`, `Principal` (rol y permisos), `LineageEdge`.
- Estados: operador pendiente → listo (entradas completas) → ejecutado | fallido | omitido por política.
  Terminales del plan: completo, parcial etiquetado, fallido, cancelado.
- Simplificaciones: conectores simulados en memoria; latencias de un modelo lineal declarado; SQL representativo
  generado desde la consulta tipada (no hay motor SQL general); sin concurrencia real.

## 6. Contratos de datos

- Configuración: `{ strategy: 'integration' | 'federation', join: 'left' | 'inner', pushdown: { predicate, projection, aggregation }, joinStrategy, clock, policy, principal }`.
- Entrada: catálogo de fuentes (tipado, validado) y consulta declarativa (`Query`).
- Paso: `TraceStep { node, location, input rows, output Relation, bytes, start, end, note }`.
- Resultado: `Relation` final + métricas + instantánea + linaje + estado (completo/parcial/fallido).

| Parámetro (laboratorio) | Tipo | Mín. | Máx. | Defecto | Efecto |
|---|---|---|---|---|---|
| Registros | entero | 100 | 10.000 | 10.000 | Volumen de la fuente |
| Bytes por registro | entero | 50 | 5.000 | 500 | Transferencia |
| Selectividad | % entero | 1 | 100 | 10 | Filas que superan el filtro |
| Columnas proyectadas | entero | 1 | total | total | Bytes por fila transferida |
| Latencia de red | ms | 0 | 2.000 | 40 | Modelo de latencia |
| Ancho de banda | MB/s | 1 | 1.000 | 100 | Modelo de latencia |
| Semilla | entero | 0 | 2³¹−1 | 42 | Datos generados |

Se distinguen siempre el valor pedido, el aceptado (acotado) y el generado.

## 7. Modelo de ejecución

- Modelo: plan de operadores (DAG) ejecutado por dependencias; el tiempo de cada operador sale de un modelo de costos
  declarado. Inicio = máximo de los finales de sus entradas: el trabajo paralelo no se suma.
- Reproducción: `createStepPlayback`; posición lógica = número de operadores completados en orden topológico estable.
- Saltar = reproducir: la traza se calcula completa y pura; cada posición es un prefijo.
- Modos: presentación, exploración, laboratorio, evaluación (candado según la política de evidencia).
- Regiones: escenario (plan y flujos), explicación, panel lateral (código, explicación, historial), métricas, docente.

## 8. Invariantes

| Invariante | Enunciado | Prueba |
|---|---|---|
| Equivalencia | Misma instantánea → integración = federación = referencia | `tests/ivf-domain.test.ts` |
| Conservación | Filas de UNION ALL = suma de entradas; LEFT JOIN conserva todas las filas izquierdas (sin duplicados en la clave derecha) | `ivf-domain` |
| Determinismo | Misma configuración → misma traza | `ivf-domain` |
| Salto = reproducción | El paso n de la traza es el mismo con o sin recorrido previo | `ivf-module` |
| Delegación correcta | Con o sin delegación, mismo resultado | `ivf-pushdown` |
| Parcial ≠ completo | Un resultado parcial siempre lleva estado y fuentes ausentes | `ivf-incidents` |
| Seguridad | Ninguna optimización devuelve una columna o fila no autorizada | `ivf-security` |

## 9–11. Diseño visual, colores y animaciones

- Estética técnica oscura; diagrama de fuentes → operadores → resultado, con la ubicación de cada operador (fuente,
  motor federado, DWH) y los flujos de transferencia con su volumen.
- Color siempre acompañado de texto o glifo (ubicación, estado del operador, parcial/completo).
- Animaciones de flujo y aparición; con movimiento reducido se sustituyen por cambios de estado identificables
  (núcleo compartido: auto / sin / con animación). La velocidad no cambia los resultados.

## 12. Sincronización con código

SQL representativo (dialecto rotulado «SQL ilustrativo») con UNION ALL, LEFT JOIN y GROUP BY, generado desde la misma
consulta tipada que ejecuta el motor; Python (pandas) equivalente; plan tipo EXPLAIN rotulado «educativo». Nunca se
afirma que se ejecuta Trino, Spark o PostgreSQL.

## 13–15. Explicaciones, métricas e incidentes

- Cada operador muestra entrada, operador, ubicación, código, filas y columnas, resultado intermedio, métricas y explicación.
- Métricas: observadas (filas, bytes, operadores, fuentes leídas), estimadas por el modelo (latencia, costo) y supuestas
  (parámetros declarados). Costos en unidades ilustrativas configurables.
- 18 incidentes deterministas, cada uno con política explícita; ver `docs/integration-vs-federation/escenarios.md`.

## 16. Preguntas formativas

Cada pregunta declara objetivo, contexto, evidencia permitida, respuesta de referencia, justificación, errores
frecuentes y demostración asociada, y aplica la política de evidencia: la evidencia necesaria queda visible y la
conclusión queda oculta bajo candado.

## 17–19. Accesibilidad, rendimiento y pruebas

- Teclado completo, alternativa textual del plan, axe en 1280, 1366, 1920, 2560 y 3840. WCAG 2.2 AA es un objetivo.
- Benchmarks del motor a 100, 500, 2.000, 5.000 y 10.000 registros.
- Unitarias de dominio (30 obligatorias + bordes y propiedades), módulo, E2E en Chromium y WebKit.

## 20. Criterios de aceptación

Los del estándar, más la Definición de Terminado de la Fase 5.

## Limitaciones conocidas y decisiones abiertas

- Sin motor SQL general ni conexiones reales; el SQL mostrado es representativo.
- Broadcast y repartition se modelan solo si se pueden representar con rigor (ver `joins.md`).
