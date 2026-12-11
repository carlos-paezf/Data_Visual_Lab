# Limitaciones y evolución

Actualizado al cierre de la Fase 2. Los identificadores entre paréntesis remiten a
[registro-hallazgos-fase-2.md](registro-hallazgos-fase-2.md).

## Limitaciones del modelo

- **Es una simulación educativa, no un sistema real.** Los tiempos de proceso son parámetros; no miden ningún motor
  (Spark, Flink, Kafka) ni reproducen sus protocolos. Los valores absolutos son ilustrativos.
- **Costos por arquitectura distintos y declarados**: Batch y Microbatch 0,15 s por registro (mismo costo desde la
  Fase 2.1, DE-04); Streaming 0,5 s por evento. Batch y Microbatch difieren en el intervalo y en el costo fijo por
  ejecución (0,35 s y 0,10 s). Son parámetros del escenario, no mediciones de ningún motor.
- **Descomposición de la latencia en lotes**: el «proceso» de un registro es la ejecución completa de su lote; no se
  separa la espera dentro del lote del servicio propio del registro (DE-06). «Proc. prom.» va de la lectura del lote a su publicación y el arranque del job cuenta como espera.
  Es una simplificación aceptada y declarada en la interfaz (nota bajo la tabla de métricas y descripciones emergentes).
- **Throughput de los lotes**: se mide en una ventana de 2 s; al publicar un lote sube en ráfaga por encima de la
  capacidad nominal y entre publicaciones vale 0 (declarado en la misma nota).
- **«Garantía de entrega» solo afecta a Streaming**: Batch y Microbatch escriben de forma atómica y siempre reintentan.
- **Watermark**: mínimo entre las particiones que ya entregaron datos. Una partición que aún no entregó nada no retiene
  el watermark, y no hay detección de fuentes inactivas.
- **Ventanas de sesión**: un evento a distancia igual al gap extiende la sesión (límite inclusivo). Es una convención
  de esta plataforma; cada motor define la suya (DE-10).
- **Rebalanceo**: modelo educativo simplificado (reasignación tras un retardo fijo). No hay coordinador, generaciones
  ni asignación incremental.
- **Exactly-once**: escritura en preparación confirmada junto con el offset. No se representan el protocolo de dos
  fases ni los coordinadores de transacciones. Vale para el destino y para las ventanas; no para efectos externos.
- **At-most-once**: asocia confirmación temprana del offset con ausencia de reintentos de escritura; en sistemas reales
  son ajustes independientes.
- **Contrapresión**: frena al productor a nivel de buffer; no se modela su propagación entre varias etapas. La fuente
  es de lazo abierto: la tasa de generación no cambia, la espera se traslada aguas arriba.
- **Buffer acotado tras un fallo**: la reentrega de un evento puede dejar el buffer momentáneamente por encima de su
  límite (hasta +3 observado en pruebas aleatorias) (DS-05).
- **Incidentes de un solo disparo**: dos «Pérdida de un evento» o «Reintento de publicación» inyectados antes del
  siguiente evento producen un solo efecto.
- **Saturación**: se detecta comparando la tasa de llegada de los últimos 4 s con la capacidad nominal y exigiendo
  trabajo sin atender; es un indicador, no una prueba formal de estabilidad.

## Limitaciones de la interfaz

- **Maquetación compacta** (ventanas por debajo de 1900 × 1000): el diagrama ocupa el escenario y los paneles (código,
  métricas, docente) son superposiciones que se abren de una en una y tapan parte del diagrama mientras están
  abiertas. Entre 1900 y 2300 px de ancho el panel del docente también se superpone.
- **Menos información antes que menos tamaño**: en compacto las particiones se resumen, las fichas se abrevian y lo
  que no cabe se declara con «+N más». El detalle completo está en el inspector, el historial y el detalle de cada
  componente.
- **Desplazamiento del lienzo**: con la tipografía ampliada o varios paneles acoplados el diagrama puede no caber y se
  desplaza dentro de su región (nunca el documento). Es deliberado: una unidad del lienzo no mide menos de 1 px.
- **Ventanas por debajo de 760 × 540** (o zoom alto): el documento se desplaza y el escenario conserva 320 px de
  alto. No se verificó con el zoom real del navegador.
- **Capítulo 12 en presentación a 720p**: los ocho casos no caben y el escenario se desplaza verticalmente.
- **Botones solo con icono** en compacto y en presentación; el nombre está en la descripción emergente y en el árbol
  de accesibilidad (UX-10).
- **Niveles de profundidad** (PED-06): filtran qué filas se muestran, no reescriben el texto.
- **Estructura para lectores de pantalla** (UX-12): las pestañas no enlazan su panel con `aria-labelledby` y no hay
  enlace de salto. Sin verificación con un lector real.
- **Capacidad por consumidor** (QA-04): se convierte a milisegundos enteros por evento; algunos valores se ajustan al
  más cercano representable.
- **Tabla y gráfica a mitad de un instante** (QA-09): la serie guarda el valor final de cada instante simulado; un
  incidente inyectado a mitad de instante se aplica al siguiente.

## Modo evaluación: alcance y modelo de amenazas

Es un **control pedagógico de aula, no una medida de seguridad**. No hay backend: todo lo que la aplicación sabe está
en el navegador del estudiante.

| Qué impide | Qué no impide |
|---|---|
| Ver respuestas, explicaciones, lectura del resultado y casos resueltos desde la interfaz, con ratón, teclado o atajos | Leer las respuestas en el paquete JavaScript (texto plano) o con las herramientas de desarrollo |
| Salir del modo o desbloquear sin el código del docente, también tras recargar | Abrir la aplicación en **otra pestaña**, que empieza fuera del modo evaluación (QA2-05) |
| Cambiar de capítulo, variante o parámetros hacia contenido que revele la respuesta | Consultar el glosario desde la **biblioteca**, que no conoce el modo de un módulo (QA2-10) |
| | Un código en blanco: si el docente no define código, salir solo pide confirmación (QA2-11) |

- El código no viaja ni se guarda en claro: se conserva una huella no criptográfica en `sessionStorage`.
- **No registra respuestas** de estudiantes (PED-04): la evidencia de aprendizaje se recoge fuera de la aplicación.
- El historial de operaciones y las anotaciones del código siguen visibles: son evidencia observable.
- Uso previsto: proyección o equipo controlado por el docente. Para evaluación con consecuencias hace falta un
  servidor que no entregue las respuestas al cliente.

## Limitaciones de rendimiento

- **Tope oficial: 3 000 eventos.** 10 000 se midieron como experimento y no se ofrecen. Por encima no hay medición.
- Las cifras son de **Chromium** sobre la compilación de producción; en desarrollo varían con la carga del equipo.
- **Arrastrar la línea de tiempo hacia atrás** con 3 000 eventos pierde 9 de 120 fotogramas (peor 43 ms) (FP-02).
- **Cambiar un parámetro** con 3 000 eventos es una tarea síncrona de ≈ 60 ms.
- Ver [benchmarks.md](benchmarks.md).

## Entornos no verificados

- **Firefox**: bloqueado. Playwright lo instaló pero no arranca en el equipo de desarrollo; no hay resultados.
- **Safari**: se probó el motor WebKit de Playwright, no Safari en macOS o iOS.
- **Lectores de pantalla**, zoom real al 200 % y 400 %, alto contraste de Windows, daltonismo, uso táctil, control por
  voz, pantalla 4K física, proyector de aula y equipos de gama baja: sin comprobación (lista en
  [pruebas.md](pruebas.md)).
- **WCAG 2.2 AA** es el objetivo de diseño; axe-core no detecta infracciones, pero no se afirma conformidad.

## Deuda de arquitectura

Ver la tabla «Deuda conocida» de [arquitectura.md](arquitectura.md). ARQ2-01 (armazón reutilizable) se resolvió en la
Fase 2.2: ver [nucleo-compartido.md](nucleo-compartido.md) y
[registro-hallazgos-fase-2-2.md](registro-hallazgos-fase-2-2.md).

Limitaciones propias de cada simulador: [ETL vs. ELT](etl-vs-elt/limitaciones.md),
[Data Quality & Integrity](data-quality/limitaciones.md) e
[Integración vs. Federación](integration-vs-federation/limitaciones.md), [Arquitectura Medallion](medallion/limitaciones.md), [Carga completa, incremental y CDC](change-data-capture/limitaciones.md) y [Data Warehouse vs. Data Lake vs. Lakehouse](warehouse-lake-lakehouse/limitaciones.md).

Límites del núcleo compartido tras la Fase 3:

- Tiene tres consumidores: Batch vs. Stream, ETL vs. ELT y un fixture de pruebas. El contrato se validó con un reloj simulado y con
  pasos discretos; un dominio con ramas o con varias reproducciones simultáneas puede necesitar ampliarlo.
- No se compartieron el panel del docente, la persistencia de preferencias, los niveles de profundidad ni la
  modalidad pedagógica. ETL vs. ELT tiene su propio panel del docente, con contenido distinto; no se generalizó
  porque las dos versiones no comparten estructura (decisiones ARQ3-02 y ARQ3-04 en
  [nucleo-compartido.md](nucleo-compartido.md)).
- El panel del docente se superpone al escenario en ambos simuladores (política del armazón; FE-05 de la Fase 3).
- Un armazón por página: `SimulationShell` usa selectores e identificadores fijos (`.side-col`, `#chapter-select`).
- El fixture tabular no está en el build; solo se sirve desde el servidor de desarrollo.

Estado del núcleo tras la Fase 5 (histórico; el estado vigente es el de la Fase 6, más abajo, con las precisiones de la Fase 7):

- Cuatro consumidores reales: Batch vs. Stream, ETL vs. ELT, Data Quality e Integración vs. Federación, más el fixture.
- La preferencia de movimiento (automática / sin animación / con animación) es del núcleo y la automática sigue
  `prefers-reduced-motion`.
- `QuestionCard` no registra la predicción del estudiante (R3-07 de la Fase 5; PED-04): sigue siendo una propuesta.
- El candado de evaluación es pedagógico (`sessionStorage`), no un control de seguridad.
- `mulberry32` estaba copiado en cuatro dominios; se extrajo en la Fase 6 a `shared/random`. `NumberField` sigue en dos
  simuladores: candidato a extraer cuando haya un consumidor más ([preparacion-medallion.md](preparacion-medallion.md)).

Estado del núcleo tras la Fase 6 (vigente; actualizado el 2026-12-08, Fase 7):

- Cinco consumidores reales: Batch vs. Stream, ETL vs. ELT, Data Quality, Integración vs. Federación y Medallion, más el fixture. Ver [nucleo-compartido.md](nucleo-compartido.md).
- `shared/random` (`mulberry32`, `createRng`, `deriveSeed`) es del núcleo; el objetivo de la cabecera ocupa como máximo dos líneas en todos los simuladores (`sim-shell.css`; el texto completo queda en `title`).
- Medallion registra dos ganchos de prueba, `window.__dvl_med` (`{ store, playback, modes }`) y `window.__dvl_lab` (`{ store }`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausentes del build normal. El nombre `__dvl_medallion` no existe. Los E2E de Medallion usan `__dvl_med`.
- El candado de evaluación de Medallion es pedagógico (`sessionStorage`, clave `dvl:medallion:eval`), igual que en los demás.
- No se extrajeron `PlanDiagram` (IvF) ni la vista de linaje de Medallion: no hay un segundo consumidor demostrado.
- Limitaciones propias de Medallion (datos sintéticos, seudonimización simulada, linaje de columna declarado, resultados `technical-error` y `pending` no producidos, sin flujo de aprobación para la revisión, capacidad del laboratorio: 5.000 registros oficial y 10.000 experimental, medidas en el motor y, desde la Fase 7, también en la interfaz):
  [medallion/limitaciones.md](medallion/limitaciones.md).
- Candidatos a evolución específicos de Medallion: un flujo de aprobación para `require-review`. Estado posterior (2026-12-08, Fase 7): una prueba (`tests/medallion-docs.test.ts`) ya mantiene al día la guía docente y el banco de preguntas con el código, y la capacidad de la interfaz del laboratorio con 5.000 y 10.000 filas ya está medida en el navegador ([medallion/benchmarks.md](medallion/benchmarks.md)); ambos candidatos originales quedan cerrados.

Estado de la Fase 7 (Change Data Capture; 2026-12-09):

- Sexto consumidor real del núcleo: Batch vs. Stream, ETL vs. ELT, Data Quality, Integración vs. Federación, Medallion y CDC, más el fixture. Detalle y límites propios en [change-data-capture/limitaciones.md](change-data-capture/limitaciones.md).
- CDC registra dos ganchos de prueba, `window.__dvl_cdc` y `window.__dvl_cdc_lab`, solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausentes del build normal. El candado de evaluación también es pedagógico.
- Limitaciones destacadas del modelo: una sola tabla y una sola partición, posiciones sintéticas consecutivas, sin protocolo de ningún producto, retención como ventana fija frente a los slots de PostgreSQL, listados SQL ilustrativos, capacidad del laboratorio (5.000 ofrecidos, 10.000 experimentales y síncronos: a 10.000 operaciones la interfaz de producción se bloquea 0,8–1,0 s con el perfil por defecto; los 17–21 s observados por la revisión R4 corresponden solo al perfil extremo en Node, 10.000 filas iniciales, 100 % de duplicados y desorden, capacidad de cola 1; en revisión F8-G04) y Firefox sin ejecutar.
- Cobertura académica **inferida**: no existe un programa de la asignatura en el repositorio ([change-data-capture/cobertura-academica.md](change-data-capture/cobertura-academica.md)).
- Regresión final de los seis simuladores y mediciones de rendimiento de CDC: **hechas** ([regresion.md](change-data-capture/regresion.md), [benchmarks.md](change-data-capture/benchmarks.md)). Vitest 59 archivos / 1.787 pruebas; Playwright 3.288 aprobadas, 3 omitidas y 5 fallidas en la ejecución original durante ediciones concurrentes, aprobadas al repetirlas aisladas; E2E de CDC 1.180.

Estado de la Fase 8 (Data Warehouse vs. Data Lake vs. Lakehouse; vigente, 2026-12-10):

- Séptimo consumidor real del núcleo: Batch vs. Stream, ETL vs. ELT, Data Quality, Integración vs. Federación, Medallion, CDC y WLL, más el fixture. Detalle y límites propios en [warehouse-lake-lakehouse/limitaciones.md](warehouse-lake-lakehouse/limitaciones.md). Data Lineage se construyó después, en la Fase 9.
- WLL registra un gancho de prueba, `window.__dvl_wll` (`{ store, playback, modes }`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausente del build normal. El candado de evaluación es pedagógico (`sessionStorage`), no un control de seguridad.
- Regresión de los siete simuladores y benchmarks: **hechos** ([regresion.md](warehouse-lake-lakehouse/regresion.md), [benchmarks.md](warehouse-lake-lakehouse/benchmarks.md)). Sobre `348e31a`: Vitest 121 archivos / 2.984 pruebas; Playwright 4.063 aprobadas, 3 omitidas y 2 fallidas por timeout en WebKit (entorno), aprobadas al repetirlas aisladas. Sobre el código final (`b53c1f9`, sin carga): Vitest 124 archivos / 3.069 con timeouts por defecto; Playwright de los cinco specs de WLL, 684/684.
- Limitaciones clave: laboratorio síncrono, sin Web Workers (aviso a 1 s estimado, rechazo a 3 s; capacidad oficial 5.000 y experimental 10.000 registros); el umbral de celda k=2 no es k-anonimato (se puede reconstruir filas con `min`/`max`/`count` o restando totales); el seudónimo es un hash sin clave, reversible por diccionario; sin motor SQL ni productos reales, costos ilustrativos; Firefox sin verificar.
- Los límites del núcleo descritos arriba (panel del docente y persistencia no compartidos, un armazón por página) siguen vigentes; los conteos de consumidores de fases anteriores son históricos.

Estado de la Fase 9 (Data Lineage; vigente, 2026-12-10):

- Octavo consumidor real del núcleo: los siete anteriores más Data Lineage. Detalle y límites propios en [data-lineage/limitaciones.md](data-lineage/limitaciones.md). Con él, la plataforma tiene 8 simuladores y 125 capítulos. La Fase 10 (Data Governance, noveno simulador) está en curso y no figura como disponible; MDM y DataOps siguen planificados.
- Data Lineage es el primer módulo con un subconjunto de modos (presentación, exploración y evaluación; sin «laboratorio», que es su capítulo 16). El campo `modes` del catálogo público es por simulador; un enlace a un modo no ofrecido se rechaza sin cambiar el estado ([github-pages.md](github-pages.md)).
- Publicación: GitHub Pages desplegado desde el workflow «Publicar en GitHub Pages» sobre `b66b6c0` con éxito. Tras integrarlo: `tsc` sin errores; Vitest 163 archivos / 3.978 pruebas; `npm run e2e:pages` 22/22 (Chromium + WebKit); regresión dirigida de `dl`, `app`, `shell` y `smoke` 271/271. Firefox no arranca en este equipo (`spawn UNKNOWN`): limitación aceptada. Detalle en [pruebas.md](pruebas.md) y [github-pages.md](github-pages.md).
- Data Lineage registra un gancho de prueba, `window.__dvl_dl` (`{ store, playback, modes }`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausente del build normal. El candado de evaluación es pedagógico, con rótulos neutros («Variante X», «Caso X»), y no es un control de seguridad.
- `ShellHeader` admite la prop retrocompatible `labelsAreNeutral` (por defecto `false`), que usa el capítulo 16 de Data Lineage.
- Regresión integral N5 de los ocho simuladores y benchmarks: **hechos** ([regresion.md](data-lineage/regresion.md), [benchmarks.md](data-lineage/benchmarks.md)). Es la última N5 integral y es anterior a Pages. Sobre `68fd498`: Vitest 158 archivos / 3.834 pruebas; Playwright 4.299 aprobadas, 3 omitidas y 2 fallidas en WebKit (entorno, ninguna de Data Lineage), aprobadas al repetirlas aisladas.
- Limitaciones clave: linaje observado por un motor propio, sin herramientas reales; OpenLineage solo como concepto; laboratorio síncrono: la interfaz usa el escenario por defecto (40 filas), y el estimador con rechazo a 3 s solo actúa en el dominio; impacto potencial deliberadamente más ancho que el efectivo con copias idénticas; `rootCause` lista como máximo 20 candidatas; Firefox sin verificar.

## Recomendaciones de evolución

1. ETL vs. ELT está construido (Fase 3). Antes del tercer simulador: revisar qué del panel del docente y de las
   vistas tabulares tiene ya dos usos reales, y repetir una revisión independiente de las últimas correcciones del
   candado de Evaluación (`ba77099`).
2. Ejecutar la suite en Firefox en otro equipo y repetir la segunda revisión sobre las correcciones posteriores a ella.
3. Verificación manual de accesibilidad (lector de pantalla, zoom, alto contraste).
4. Redacción específica por nivel de profundidad (PED-06) y uniformidad terminológica (PED-13).
5. Registro local de predicciones en el modo evaluación (PED-04).
6. Puntos de control más densos si se quiere subir el tope de 3 000 eventos (FP-02).
7. Vista de docente en segunda ventana (`BroadcastChannel`).
8. Exportar e importar escenarios del laboratorio y la traza.
