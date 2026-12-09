# Capítulos y escenarios · Arquitectura Medallion

Generado desde `src/simulations/medallion/content/chapters/*.ts` y `state/scenarios.ts`. No lo edite a mano:
regénerelo con `UPDATE_MED_DOCS=1 npx vitest run medallion-docs`. Cada variante nombra un escenario del registro (`scenarioId`) y las opciones que ese escenario acepta; el [inventario de escenarios](escenarios.md) muestra el resultado de cada uno al ejecutar el motor.

Capítulos: 16 (16 disponibles).


## Capítulo 1 · Fundamentos

- **Estado:** disponible
- **Objetivo:** Describir la responsabilidad de cada capa de la Arquitectura Medallion (Medallion Architecture) y comprobar qué registros avanzan y cuáles no.
- **Prerrequisito:** —
- **Nodo:** — · **Tramo:** —
- **Vistas:** `diagram` (abre en `diagram`)
- **Introducción:** Una empresa ficticia de comercio electrónico (cifras en COP, datos sintéticos) recibe ocho ventas de dos fuentes. La Arquitectura Medallion refina los datos por capas: Bronze conserva el origen, Silver valida y estandariza, Gold agrega y publica un producto de datos (Data Product). Recorra la ejecución operación por operación.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |
| `strict` | Política estricta (block-all) | `strict` | — | Una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada. |

**Escenarios propios del capítulo:** —

**Conclusión:** Cada capa tiene una responsabilidad distinta: Bronze conserva el origen, Silver valida y estandariza, y Gold agrega o detalla para un consumo concreto. Con la política por registro llegan cuatro de los ocho registros (R01, R02, R04 y R08) y los demás quedan apartados con su motivo; con block-all no se publica nada y los indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Principio general frente a este escenario: Medallion es un patrón de organización lógico. Bronze, Silver y Gold pueden ser esquemas, tablas o zonas de un mismo almacenamiento (por ejemplo, en la nube) y no sistemas físicos separados; el simulador representa solo las capas lógicas y no modela infraestructura, nube ni costos.
- Decisión del escenario: el duplicado R03 se aparta antes de validar y la regla referencial de cliente (la de R07) es la única bloqueante. Otro escenario podría decidir distinto.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q1-1`, `q1-2`

## Capítulo 2 · Fuentes e ingestión

- **Estado:** disponible
- **Objetivo:** Distinguir ingerir de validar: identificar el evento de ingestión (Ingestion Event) de cada registro y comprobar que la ingestión no rechaza datos sucios.
- **Prerrequisito:** —
- **Nodo:** `ingest` · **Tramo:** `ingest`
- **Vistas:** `diagram` (abre en `diagram`)
- **Introducción:** Cinco fuentes heterogéneas entregan lotes mediante eventos de ingestión con identificador (EV-…). La ingestión no interpreta ni corrige el contenido: el contrato ingest→bronze exige únicamente la estructura técnica, es decir, que la carga útil traiga los campos del esquema. Las recepciones, también las repetidas, quedan en el registro de recepciones (Receipt Log).

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |

**Escenarios propios del capítulo:** —

**Conclusión:** Ingerir no es validar: la ingestión recibe y persiste lo que llega con su procedencia (fuente, lote y evento) y solo exige la estructura técnica del esquema. R05 (importe «-5.000») y R06 (fecha «31/11/2026») se ingieren sin objeción y se rechazan después, en Silver. El eventId identifica cada entrega y es la clave de idempotencia.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: una entrega rechazada en la frontera (rechazo técnico o campo obligatorio ausente) no conserva su contenido. El registro de recepciones guarda el evento, los identificadores de registro y el motivo, pero no el payload rechazado; la fuente debe reenviarlo. En producción suele existir una zona de rechazo o cola de errores que lo conserva para reprocesarlo.
- Principio general frente a este escenario: la ingestión no interpreta ni corrige el contenido; exige únicamente la estructura técnica (los campos del esquema). Que un campo venga vacío o con un valor absurdo se decide en Silver.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q2-1`, `q2-2`

## Capítulo 3 · Bronze

- **Estado:** disponible
- **Objetivo:** Comprobar que la capa Bronze conserva el texto de origen y solo agrega: comparar el valor original de un registro con lo que se calculará después.
- **Prerrequisito:** Zona Raw y estrategias de carga: simulador «ETL frente a ELT».
- **Nodo:** `bronze` · **Tramo:** `ingest`
- **Vistas:** `diagram` (abre en `diagram`)
- **Introducción:** Bronze es el archivo fiel del origen: la fila se guarda tal como llegó, con su fuente, lote, evento y fecha de ingestión. Es solo de agregación (append-only): el procesamiento posterior no modifica ni elimina sus filas, lo que permite reconstruir los productos con nuevas reglas. Bronze no interpreta ni corrige; exige únicamente la estructura técnica del esquema. La retención es una decisión de gobernanza registrada, distinta del procesamiento (capítulo 14).

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |

**Escenarios propios del capítulo:** —

**Conclusión:** Bronze conserva el texto de origen tal como llegó, con su procedencia, y no interpreta ni corrige: R06 sigue siendo «31/11/2026» y R03 sigue guardado aunque Silver los aparte. Esa conservación permite auditar y reprocesar con reglas o evidencia nuevas sin volver a pedir los datos.

**Limitaciones y decisiones del escenario**

- Principio general frente a este escenario: el procesamiento no modifica ni borra filas de Bronze y las correcciones son registros nuevos. Sí puede cambiar Bronze una decisión de gobernanza registrada: la retención elimina de forma controlada atributos restringidos (capítulo 14) y conserva la identidad y el hash de la fila. «Solo agregar» describe el procesamiento, no una inmutabilidad absoluta.
- Bronze exige estructura técnica (los campos del esquema) y no valida el contenido. Una entrega a la que le faltan campos obligatorios se rechaza en la ingestión y no llega a Bronze (capítulo 2).
- En una plataforma real, Bronze suele vivir en almacenamiento de objetos en la nube bajo tablas transaccionales. El simulador representa solo la capa lógica.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q3-1`, `q3-2`

## Capítulo 4 · Silver

- **Estado:** disponible
- **Objetivo:** Explicar qué garantías introduce Silver: aplicar reglas, estandarizar, deduplicar y enviar a cuarentena (Quarantine), y reconciliar 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.
- **Prerrequisito:** Reglas, cuarentena y deduplicación: simulador «Calidad e integridad de datos».
- **Nodo:** `silver` · **Tramo:** `silver`
- **Vistas:** `diagram` (abre en `diagram`)
- **Introducción:** Silver aplica el contrato bronze→silver: normaliza importes, fechas y ciudades, deduplica por clave de negocio (gana ecommerce sobre stores), valida la referencia al catálogo y envía a cuarentena lo que incumple. Cada registro conserva su regla, su versión y su linaje hasta Bronze.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |

**Escenarios propios del capítulo:** —

**Conclusión:** Silver ofrece valores tipados y estandarizados, una fila por clave de negocio, referencias válidas al catálogo y cada exclusión explicada en la cuarentena con su regla y su versión. La entrada se conserva: 8 originales = 4 aceptados + 3 rechazados + 1 duplicado excedente.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la deduplicación por clave de negocio se aplica antes de validar. R03 se aparta como duplicado excedente de R02 sin evaluarse con las reglas de validez, de modo que no puede llamarse «válido»: solo repite una clave ya aceptada. Otro diseño podría validar primero y deduplicar después.
- Decisión del escenario: gana la fuente ecommerce sobre stores y, a igualdad, el menor identificador de registro. Es una precedencia declarada, no un principio general.
- Decisión del escenario: el importe negativo se trata como incumplimiento porque las devoluciones quedan fuera del caso.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q4-1`, `q4-2`, `q4-3`

## Capítulo 5 · Gold

- **Estado:** disponible
- **Objetivo:** Rastrear un indicador de Gold hasta sus registros originales y reconciliar el total (280.000) con la suma de los importes aceptados.
- **Prerrequisito:** Linaje y vigencia de datos: simulador «Integración frente a federación».
- **Nodo:** `gold` · **Tramo:** `gold`, `publish`
- **Vistas:** `diagram` (abre en `diagram`)
- **Introducción:** Gold agrega solo las filas aceptadas de Silver en un producto de datos: ventas_por_ciudad (agregado) y ventas_detalle (restringido). El resultado se calcula como candidato y se publica de forma atómica solo si el gate gold→consumo lo autoriza; cada fila lista los registros que contribuyen.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |
| `strict` | Política estricta (block-all) | `strict` | — | Una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada. |

**Escenarios propios del capítulo:** —

**Conclusión:** Gold se define por su consumo con contrato y no por su nivel de agregación: ventas_por_ciudad agrega y ventas_detalle detalla, ambos solo con filas aceptadas. El total de 280.000 se reconcilia con los importes (445.000 recibidos menos 165.000 que no avanzaron) y se rastrea hasta Bronze. Si el gate bloquea, los indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: solo hay dos productos de Gold. ventas_detalle se restringe a un consumidor autorizado y expone únicamente el token seudonimizado del cliente.
- Cada ejecución calcula un candidato y lo publica por reemplazo atómico de la versión vigente; no se modelan particiones, vistas materializadas ni actualización incremental de los agregados.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q5-1`, `q5-2`, `q5-3`, `q5-4`

## Capítulo 6 · Contratos de datos

- **Estado:** disponible
- **Objetivo:** Leer y comparar los contratos de datos (Data Contract) de los cuatro tramos, distinguir el tipo y la severidad de sus condiciones y localizar la regla o condición que incumple un conjunto.
- **Prerrequisito:** —
- **Nodo:** `silver` · **Tramo:** `ingest`, `silver`, `gold`, `publish`
- **Vistas:** `contract` (abre en `contract`)
- **Introducción:** Un contrato de datos fija, para un tramo del pipeline, quién produce y quién consume los datos, qué esquema y qué reglas deben cumplir, con qué umbrales y bajo qué condiciones se promueven o se publican. Aquí se inspeccionan los cuatro contratos del escenario (ingestión → Bronze, Bronze → Silver, Silver → Gold y Gold → consumo), se comparan sus versiones 1.0 y 2.0 y se localiza qué regla o condición incumple el conjunto de ocho ventas a medida que avanzan las operaciones.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Contratos 1.0 (rules-v1) | `v1` | policy=reject-affected | Configuración: ocho ventas del escenario base evaluadas con los contratos 1.0 y el conjunto de reglas rules-v1. |
| `v2` | Contratos 2.0 (rules-v2) | `ch06-contratos-v2` | — | Configuración: las mismas ocho ventas evaluadas con los contratos 2.0 y el conjunto de reglas rules-v2. |

**Escenarios propios del capítulo:** `ch06-contratos-v2`

- `ch06-contratos-v2` · v1 con rules-v2 y contratos 2.0: las ocho ventas bajo la versión nueva

**Conclusión:** Un contrato de datos es un dato versionado entre un productor y un consumidor: el tipo de cada condición dice qué se promete y su severidad dice qué ocurre al incumplirla. Entre las versiones 1.0 y 2.0 del tramo Bronze → Silver cambian la regla de importe mínimo y el esquema, el mismo conjunto recibe otro veredicto sin tocar Bronze y el total de Gold sigue en 280.000.

**Limitaciones y decisiones del escenario**

- Declarado pero no ejecutado: el contrato muestra la vigencia (desde y hasta), la frecuencia, el productor, el consumidor y el responsable, pero el motor no los hace cumplir (no valida fechas de vigencia ni la periodicidad). La compatibilidad solo interviene al evaluar un cambio de esquema (capítulo 10).
- Declarado pero no producido: el tipo de condición «regla de negocio» existe en el modelo y ninguna condición de conjunto de este escenario lo usa; la regla de importe mínimo de rules-v2 es una regla por registro, y las reglas por registro no llevan tipo.
- Decisión del escenario: los contratos 2.0 se aplican a toda la ejecución de la variante; no se modela la convivencia de versiones ni la migración de los consumidores.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q6-1`, `q6-2`, `q6-3`, `q6-4`

## Capítulo 7 · Quality Gates

- **Estado:** disponible
- **Objetivo:** Distinguir el resultado de cada validación de la decisión agregada de un Quality Gate según la política de promoción, y demostrar que una condición bloqueante sin evidencia no equivale a una cumplida.
- **Prerrequisito:** —
- **Nodo:** `silver` · **Tramo:** `silver`, `gold`, `publish`
- **Vistas:** `gate` (abre en `gate`)
- **Introducción:** Un Quality Gate evalúa las validaciones de un tramo y decide qué avanza. Cada validación tiene su resultado (cumplido, incumplido, no aplicable, sin evidencia suficiente, error técnico o pendiente); la decisión agregada (autorizada, parcial, bloqueada o revisión requerida) depende de la severidad de lo que falla y de la política de promoción. Un producto de Gold pasa por tres estados distintos: calculado, candidato y publicado. Cambie de variante para comparar políticas, una excepción autorizada y la falta de evidencia.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Por registro (reject-affected) | `v1` | policy=reject-affected | Configuración: política reject-affected sobre el escenario base. |
| `strict` | Estricta (block-all) | `strict` | — | Configuración: política block-all sobre el escenario base. |
| `review` | Con revisión (require-review) | `v1` | policy=require-review | Configuración: política require-review sobre el escenario base. |
| `warnings` | Con avisos permitidos (allow-warnings) | `v1` | policy=allow-warnings | Configuración: política allow-warnings sobre el escenario base. |
| `exception` | Con excepción autorizada (GR-001) | `exception` | — | Configuración: política authorized-exception con la concesión GR-001 del Data Steward sobre un registro. |
| `sin-evidencia` | Catálogo ausente | `ch07-sin-evidencia` | — | Configuración: la entrega del catálogo de clientes no llega a Bronze; política reject-affected. |

**Escenarios propios del capítulo:** `ch07-sin-evidencia`

- `ch07-sin-evidencia` · v1 sin la entrega del catálogo: la condición bloqueante de catálogo queda sin evidencia

**Conclusión:** El resultado de cada validación y la decisión del gate son cosas distintas: la decisión combina la severidad, el nivel (registro o conjunto) y la política de promoción. La ausencia de evidencia nunca equivale a cumplimiento, y una excepción autorizada deja avanzar al registro conservando su incumplimiento. Calculado, candidato y publicado son tres estados distintos de un producto.

**Limitaciones y decisiones del escenario**

- Declarado pero no producido: el modelo define los resultados «error técnico» y «pendiente», pero el motor no los genera en ninguna validación. Un error técnico detiene la ejecución y se registra como fallo de la ejecución, no como resultado de una regla. Tampoco se usa el tipo de condición «regla de negocio». Se mantienen en el vocabulario para que ninguno cuente como cumplido.
- Decisión del escenario: ningún registro tiene solo avisos, porque el duplicado se aparta antes de validar. Por eso allow-warnings coincide aquí con la política por registro; con datos que tuvieran solo avisos la diferencia sería visible.
- El contrafactual de «sin evidencia como cumplida» se calcula en memoria con la función de decisión del motor; no es una ejecución real.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q7-1`, `q7-2`, `q7-3`, `q7-4`

## Capítulo 8 · Cuarentena y remediación

- **Estado:** disponible
- **Objetivo:** Inspeccionar los registros en cuarentena (qué incumplen, por qué y quién responde), distinguir un rechazo de un duplicado excedente y comparar las remediaciones posibles sin modificar Bronze.
- **Prerrequisito:** Cuarentena y deduplicación: simulador «Calidad e integridad de datos».
- **Nodo:** `silver` · **Tramo:** `silver`, `gold`, `publish`
- **Vistas:** `quarantine` (abre en `quarantine`)
- **Introducción:** La cuarentena es una zona separada donde queda cada registro que no avanzó, con su registro original, la regla, el campo, el valor observado y el esperado, la severidad, el estado, el responsable y el historial. Un rechazo (el dato incumple una regla) no es lo mismo que un duplicado excedente (repite la clave de un registro ya aceptado y se aparta antes de validar). Las remediaciones agregan evidencia versionada y reprocesan: Bronze no cambia. Compare la corrección, el catálogo, ambas y la excepción autorizada.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Cuarentena de la carga inicial (v1) | `v1` | — | Configuración: carga inicial v1 con contratos y reglas 1.0; cuatro registros quedan en cuarentena. |
| `correccion` | Con la corrección COR-001 | `ch08-correccion` | — | Configuración: reproceso sobre v1 con la corrección COR-001 vinculada a un registro; el catálogo sigue igual. |
| `catalogo` | Con el catálogo actualizado | `ch08-catalogo` | — | Configuración: reproceso sobre v1 con una nueva versión del catálogo de clientes; la corrección no se aplica. |
| `v2` | Corrección y catálogo (v2) | `v2` | — | Configuración: reproceso con la corrección y el catálogo nuevo (resultado v2 del escenario). |
| `excepcion` | Con excepción autorizada (GR-001) | `exception` | — | Configuración: carga inicial con la concesión GR-001 del Data Steward para un registro. |

**Escenarios propios del capítulo:** `ch08-correccion`, `ch08-catalogo`

- `ch08-correccion` · v1 y reproceso con la corrección COR-001 (sin el catálogo nuevo)
- `ch08-catalogo` · v1 y reproceso con la nueva versión del catálogo (sin la corrección)

**Conclusión:** La cuarentena es una zona con dueño, motivo, estado e historial y no una papelera: un rechazo (el dato incumple una regla) no es lo mismo que un duplicado excedente (repite una clave ya aceptada). Las remediaciones agregan evidencia versionada y reprocesan sin modificar Bronze: la corrección y la excepción dejan Gold en 320.000 pero con distinta garantía, y la corrección más el catálogo llegan a 400.000.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la cuarentena no tiene una política propia, se deriva de la política de promoción. Entra el registro que incumple una regla y el duplicado excedente; el registro válido que el gate retiene (por ejemplo, con block-all) queda «retenido» y no en cuarentena.
- Decisión del escenario: el duplicado excedente R03 se aparta antes de validar y no se evalúa con las reglas de validez, de modo que no puede llamarse «válido»: solo repite la clave del registro ganador.
- «Solicitar a la fuente» y «excluir de la publicación» son registros de flujo de trabajo de la vista: no ejecutan nada ni cambian las cifras. No hay un flujo de aprobación completo.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q8-1`, `q8-2`, `q8-3`, `q8-4`

## Capítulo 9 · Ingestión incremental e idempotencia

- **Estado:** disponible
- **Objetivo:** Demostrar que reentregar un evento no altera Silver ni Gold (idempotencia): comprobar que el total se mantiene en 420.000, qué protección actúa en cada configuración y por qué sin protecciones el total llega a 440.000.
- **Prerrequisito:** Estrategias de carga (APPEND y MERGE) e idempotencia: simulador «ETL frente a ELT».
- **Nodo:** `ingest` · **Tramo:** `ingest`, `bronze`, `silver`, `gold`, `publish`
- **Vistas:** `inc-flow`, `inc-protections`, `inc-identity`, `inc-code` (abre en `inc-flow`)
- **Introducción:** Decisión del escenario: partiendo de la versión v2 (400.000), entra la venta T008 del cliente C01 por 20.000 como evento EV-0009 y el total pasa a 420.000 con siete ventas válidas. Después la fuente reentrega EV-0009. Principio general: una ingestión incremental debe poder repetirse sin efectos. Dos protecciones independientes lo consiguen: la clave de idempotencia (eventId) en la ingestión y la escritura de Silver por clave de negocio (MERGE). El registro de recepciones, y no Bronze, conserva todas las recepciones, también las repetidas.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Evento nuevo EV-0009 (ingestión incremental) | `v3` | — | Desde v2 (400.000) entra la venta T008 como un evento nuevo: primera recepción. |
| `retry` | Reentrega de EV-0009 · ingestión idempotente y escritura MERGE | `v3-retry` | — | Configuración por defecto del motor: clave de idempotencia por eventId y Silver por clave de negocio. |
| `append` | Reentrega · ingestión idempotente y escritura APPEND | `only-append-unprotected` | — | Se retira la protección de Silver y se conserva la de la ingestión. |
| `no-key` | Reentrega · ingestión sin clave y escritura MERGE | `only-ingest-unprotected` | — | Se retira la protección de la ingestión y se conserva la de Silver. |
| `none` | Reentrega · ingestión sin clave y escritura APPEND | `non-idempotent` | — | Se retiran las dos protecciones. Variante pedagógica del escenario, no una recomendación. |

**Escenarios propios del capítulo:** —

**Conclusión:** Reentregar un evento ya procesado no altera Silver ni Gold: el total se mantiene en 420.000 gracias a la clave de idempotencia (eventId) en la ingestión o a la escritura MERGE por clave de negocio en Silver, y basta una de las dos. Solo sin ninguna de las dos el total sube a 440.000, y el motor lo señala con una advertencia, no con un fallo.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: hay un solo evento reentregado. En producción la clave de idempotencia debe elegirse y conservarse con cuidado (ventana de retención, orden de llegada, eventos fuera de orden), y aquí no se modelan.
- Decisión del escenario: el registro de recepciones, y no Bronze, conserva todas las recepciones, también las repetidas. Bronze solo guarda las filas de las entregas persistidas.
- La variante sin ninguna protección es pedagógica y no una recomendación.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q9-1`, `q9-2`, `q9-3`, `q9-4`

## Capítulo 10 · Evolución de esquemas

- **Estado:** disponible
- **Objetivo:** Evaluar un cambio de esquema (Schema Evolution) contra la versión anterior del contrato y los consumidores, y decidir si es compatible, exige una migración o es bloqueante.
- **Prerrequisito:** —
- **Nodo:** `ingest` · **Tramo:** `ingest`, `bronze`
- **Vistas:** `schema`, `diagram` (abre en `schema`)
- **Introducción:** Un esquema cambia aunque nadie lo planee: el productor añade, renombra o elimina columnas. Esta vista evalúa cada cambio contra la versión del contrato anterior al cambio (aquí, C-INGESTA-BRONZE sin la columna canal), su modo de compatibilidad, el formato de la fuente y las columnas que lee cada consumidor. El modo del contrato y el consumidor estricto son perillas: muévalas y observe cuándo la misma propuesta cambia de decisión.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `opcional` | Añadir la columna opcional canal | `ch10-canal` | — | El productor añade canal (texto, opcional). El motor ejecuta v1 con la columna presente en las ventas. |
| `obligatoria` | Añadir canal como columna obligatoria, sin valor por defecto | `v1` | — | Propuesta de contrato: canal obligatoria. Sin ejecución propia en el motor (base v1). |
| `renombre-sin-alias` | Renombrar cliente a client_id (un consumidor la lee sin alias) | `ch10-renombre` | — | Propuesta de contrato: cliente → client_id; el productor lo envía sin versionar y el motor lo recibe. |

**Escenarios propios del capítulo:** `ch10-canal`, `ch10-renombre`

- `ch10-canal` · v1 con la columna opcional canal añadida por el productor (I14)
- `ch10-renombre` · v1 con cliente renombrado a client_id por el productor, sin versionar el contrato (I09)

**Conclusión:** Un cambio de esquema se evalúa contra la versión anterior del contrato, su modo de compatibilidad, el formato de la fuente y los consumidores que lo leen: la misma propuesta puede ser compatible, exigir una migración o ser bloqueante. Añadir una columna opcional no es compatible por definición.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: la base contra la que se evalúa no incluye la columna canal, aunque C-INGESTA-BRONZE v1.0 la conserva como opcional por el incidente I14. Es una decisión de la dirección técnica para poder evaluar su alta.
- Solo el alta de canal y el renombramiento de cliente tienen una ejecución propia en el motor; los demás casos parten de la base v1 y se evalúan con la función de compatibilidad, sin ejecutar la migración. El código de migración es ilustrativo.
- Decisión del escenario: una entrega con el contrato incompatible (I09) se rechaza en la ingestión y su contenido no se conserva (capítulo 2). La recuperación exige un alias o una migración y la reentrega.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`, `q10-5`

## Capítulo 11 · Versionado y Time Travel

- **Estado:** disponible
- **Objetivo:** Comparar versiones del producto (entradas, registros, indicadores y linaje), consultar @1 (280.000), @2 (400.000) y @3 (420.000) sin alterar nada y distinguir consulta histórica, retroceso pedagógico, restauración, reprocesamiento y rollback.
- **Prerrequisito:** —
- **Nodo:** `gold` · **Tramo:** `gold`, `publish`
- **Vistas:** `ver-compare`, `ver-actions`, `ver-times`, `ver-code` (abre en `ver-compare`)
- **Introducción:** Cada publicación tiene un manifiesto: las versiones de Bronze, catálogo, Silver, reglas y contratos que la produjeron, sus registros contribuyentes y cuatro tiempos (del dato, de ingestión, de procesamiento y de publicación). Principio general: una versión publicada es inmutable. Decisión del escenario: los candidatos fallidos o bloqueados consumen su número de versión y las versiones no se borran ni se renumeran; las versiones disponibles dependen de la retención simulada. Las operaciones se calculan sobre una copia del lago: el retroceso de la animación solo reconstruye lo que se mostraba y no toca el lago.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Tres versiones publicadas (@1, @2 y @3) | `v3` | — | El lago conserva el contenido de todas las versiones. |
| `retention-2` | Retención de las dos últimas versiones | `ch11-retention-2` | — | Con keepLast = 2 el contenido de @1 se purga; su manifiesto se conserva. |
| `retention-1` | Retención de la última versión | `ch11-retention-1` | — | Con keepLast = 1 solo la vigente conserva contenido. |
| `failed` | Candidato fallido entre dos versiones publicadas | `publish-recovery` | — | El reproceso falló al publicar (@2) y el reintento publicó después (@3). |

**Escenarios propios del capítulo:** `ch11-retention-2`, `ch11-retention-1`

- `ch11-retention-2` · v3 con retención simulada de las dos últimas versiones
- `ch11-retention-1` · v3 con retención simulada de la última versión

**Conclusión:** Una versión publicada es inmutable: consultar @1 (280.000), @2 (400.000) o @3 (420.000) es una lectura que no cambia nada, mientras que la restauración crea una versión nueva y el rollback mueve el puntero de publicación. La retención decide qué contenido se conserva y no qué versiones existen: una versión purgada conserva su manifiesto y sus indicadores quedan «no disponibles», nunca en cero.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: las versiones @n son manifiestos propios del simulador, y un candidato fallido o bloqueado consume su número, de modo que las versiones no se renumeran. En motores reales el número o la instantánea lo asigna el motor y la sintaxis de Time Travel cambia.
- Límite de los motores reales: la ventana consultable está acotada por la retención y por la limpieza de archivos antiguos; pasada esa ventana una versión ya no se puede consultar aunque su metadato exista. Time Travel no sustituye a una copia de respaldo.
- Los tiempos de ingestión, procesamiento y publicación son instantes simulados (minutos desde el inicio del escenario) y no relojes reales; el simulador publica en el mismo instante en que procesa. El tiempo del dato es el de la venta, y la fecha de R06 en @2 procede de una corrección, no del origen.
- La retención y las operaciones de consulta, restauración y rollback se calculan sobre una copia del lago: no modifican el lago que se muestra.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q11-1`, `q11-2`, `q11-3`, `q11-4`, `q11-5`

## Capítulo 12 · Reprocesamiento y Backfill

- **Estado:** disponible
- **Objetivo:** Reconstruir un producto desde Bronze con nueva evidencia (v1 → v2: 280.000 a 400.000), justificar qué cambió, con qué evidencia y versión de origen, y distinguir un Backfill acotado de una publicación completa gracias a la publicación atómica.
- **Prerrequisito:** —
- **Nodo:** `silver` · **Tramo:** `silver`, `gold`, `publish`
- **Vistas:** `bf-changes`, `bf-params`, `bf-lifecycle`, `prod-explorer`, `bf-code` (abre en `bf-changes`)
- **Introducción:** Reprocesar es reconstruir Silver y Gold desde Bronze con evidencia o reglas nuevas, sin tocar lo publicado. Decisión del escenario: v2 aplica la corrección COR-001 (R06 pasa al 2026-11-30) y el catálogo cat-v2 (C99 → Barranquilla): seis válidas, un rechazado (R05), un duplicado (R03) y 400.000, con Cali 95.000 y Barranquilla 80.000; la @1 conserva 280.000. Un Backfill reprocesa solo un intervalo (lotes o fechas de venta) y lo combina con el Silver vigente; el candidato declara su cobertura, se valida, se confirma y se publica de forma atómica: una ejecución parcial o fallida nunca reemplaza en silencio a una publicación completa. Los productos de Gold se explican en el explorador: Gold no es solo agregación.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Reprocesamiento v1 → v2 (COR-001 y cat-v2) | `v2` | — | Reprocesa desde Bronze con la corrección COR-001 y el catálogo cat-v2; @1 sigue intacta. |
| `batch` | Backfill del lote B-2026-12-02 con rules-v2 · replace-partition | `ch12-backfill-batch` | — | Reprocesa un lote con la regla de importe mínimo; la partición reprocesada sustituye a la anterior. |
| `merge` | Backfill del mismo lote con rules-v2 · merge | `ch12-backfill-merge` | — | Misma partición y reglas con política de escritura merge por clave de negocio. |
| `dates` | Backfill por fechas de venta (2026-12-03) con rules-v2 | `ch12-backfill-dates` | — | El intervalo se define por fecha de venta, no por lote. |
| `publish-failure` | Fallo de publicación del candidato v2 | `publish-failure` | — | La escritura de Gold falla; la versión vigente anterior sigue intacta. |
| `publish-recovery` | Recuperación tras el fallo (reintento desde el checkpoint) | `publish-recovery` | — | El reintento reanuda desde el último checkpoint válido y publica. |

**Escenarios propios del capítulo:** `ch12-backfill-batch`, `ch12-backfill-merge`, `ch12-backfill-dates`

- `ch12-backfill-batch` · v2 con Backfill del lote B-2026-12-02 y rules-v2 (replace-partition)
- `ch12-backfill-merge` · v2 con Backfill del lote B-2026-12-02 y rules-v2 (merge)
- `ch12-backfill-dates` · v2 con Backfill por fechas de venta (2026-12-03) y rules-v2

**Conclusión:** Reprocesar reconstruye Silver y Gold desde Bronze con evidencia o reglas nuevas sin tocar lo publicado: v1 → v2 pasa de 280.000 a 400.000 por la corrección COR-001 y el catálogo cat-v2, y la @1 sigue consultable. Un Backfill reprocesa solo un intervalo y se publica de forma atómica: una ejecución parcial o fallida nunca reemplaza en silencio a una publicación completa, y la política de escritura (replace-partition frente a merge) puede cambiar el resultado.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el Backfill reprocesa un único intervalo (lotes o fechas de venta) y lo combina con el Silver vigente; en producción también hay que coordinar particiones, costos y el orden de reprocesamiento.
- Decisión del escenario: la política de escritura por defecto es replace-partition y un Backfill cuyo resultado no cambia lo publicado no crea una versión de Gold.
- Los listados SQL y PySpark del Backfill son ilustrativos: usan una vista validada con las reglas indicadas, pero la aplicación no los ejecuta.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q12-1`, `q12-2`, `q12-3`, `q12-4`, `q12-5`

## Capítulo 13 · Linaje entre capas

- **Estado:** disponible
- **Objetivo:** Rastrear un indicador de Gold hasta los registros de Bronze que lo producen, las reglas y las versiones que intervinieron, y distinguir el linaje confirmado del inferido y del declarado.
- **Prerrequisito:** Linaje de datos: simulador «Integración frente a federación».
- **Nodo:** `gold` · **Tramo:** `silver`, `gold`, `publish`
- **Vistas:** `lineage`, `diagram` (abre en `lineage`)
- **Introducción:** El linaje responde dos preguntas opuestas: de dónde viene un dato (contribuyentes, hacia atrás) y qué se ve afectado si cambia (impacto, hacia adelante). Seleccione un registro Bronze, una fila Silver, una columna, una regla, una transformación, una fila Gold, un indicador o una versión y observe el recorrido. Cada vínculo declara si está confirmado por evidencia registrada, inferido de un manifiesto o solo declarado en el catálogo.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | v1 · escenario base (ocho ventas) | `v1` | — | Linaje de la versión ventas_por_ciudad@1 con su Silver@1. |
| `reproceso` | v2 · reproceso con la corrección COR-001 y cat-v2 | `v2` | — | Añade la corrección vinculada y una versión nueva de catálogo y de Silver. |
| `purgado` | v2 con Silver@1 y Gold@1 purgados por retención | `ch13-purgado` | — | La retención por capa purgó el contenido de las versiones anteriores; sus manifiestos se conservan. |

**Escenarios propios del capítulo:** `ch13-purgado`

- `ch13-purgado` · v2 con la retención por capa aplicada (Silver y Gold conservan la última versión)

**Conclusión:** El linaje responde dos preguntas opuestas: de dónde viene una cifra (contribuyentes, hacia atrás) y qué se ve afectado si cambia (impacto, hacia adelante). Bogotá (175.000) sale de R01 y R04. Cada vínculo es confirmado (evidencia registrada), inferido (reconstruido de un manifiesto) o declarado (catálogo), y solo el primero es evidencia.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el linaje de tabla y de columna es declarado (catálogo y contratos del escenario) y el motor no lo mide. El de registro, ejecución y versión sale de las ejecuciones simuladas.
- El grafo se deriva de las operaciones del motor; no se modela la captura automática del linaje desde herramientas externas ni su intercambio con otros sistemas.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q13-1`, `q13-2`, `q13-3`, `q13-4`

## Capítulo 14 · Gobernanza y seguridad

- **Estado:** disponible
- **Objetivo:** Verificar qué rol puede leer qué capa y qué atributos, comprobar cómo Silver minimiza y Gold muestra solo lo necesario, y justificar por qué el acceso a Gold no concede acceso a Bronze.
- **Prerrequisito:** Enmascaramiento y seudonimización: simulador «ETL frente a ELT».
- **Nodo:** `gold` · **Tramo:** `bronze`, `silver`, `gold`
- **Vistas:** `governance` (abre en `governance`)
- **Introducción:** La gobernanza decide quién puede ver qué y por cuánto tiempo, y esa decisión sigue al atributo, no a la capa: copiar un dato no elimina su política. Esta vista simula la política por capa del escenario con ocho roles, la clasificación de cada atributo, el enmascaramiento, la minimización con seudonimización simulada, la retención como decisión de gobernanza y el bloqueo de un producto que expondría un atributo restringido. No se implementa seguridad real.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | v1 · políticas por capa del escenario | `v1` | — | Escenario base con las políticas de clasificación, acceso y minimización. |
| `retencion` | v2 con la retención aplicada a Bronze, Silver y Gold | `ch14-retencion` | — | Se aplica la eliminación controlada de atributos restringidos de Bronze y la retención por capa; ambas quedan registradas. |
| `i18` | ventas_detalle configurado con la columna email (I18) | `ch14-i18` | — | El reproceso v2 se ejecuta con ventas_detalle configurado para exponer email. |

**Escenarios propios del capítulo:** `ch14-retencion`, `ch14-i18`

- `ch14-retencion` · v2 con la eliminación controlada de atributos restringidos de Bronze y la retención por capa (Silver y Gold: última versión)
- `ch14-i18` · v1 vigente y reproceso v2 con ventas_detalle configurado para exponer email (I18)

**Conclusión:** La política de acceso sigue al atributo y a la capa, no a la plataforma: quien lee Gold no lee Bronze, el correo es restringido allí donde exista una copia, Silver minimiza, Gold expone solo lo necesario y la compuerta gold→consumo bloquea un producto que exponga un atributo restringido. La retención es una decisión de gobernanza registrada.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: cliente (C01) es interno porque es un código opaco ficticio, mientras que email y documento son restringidos. No es un principio general: la clasificación la decide el Data Owner y cambia con el contexto.
- Limitación declarada: la seudonimización solo protege en el producto de detalle de Gold. Dentro de Silver cada fila conserva el código de cliente junto a su token, de modo que el seudónimo no impide reidentificar en esa capa y la protección depende del control de acceso a Silver.
- La seudonimización es simulada (token determinista con una sal fija del escenario) y no es anonimización: quien conozca la sal puede reidentificar. No se implementa seguridad real (cifrado, autenticación ni auditoría de accesos).
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q14-1`, `q14-2`, `q14-3`, `q14-4`, `q14-5`, `q14-6`

## Capítulo 15 · Observabilidad y resiliencia

- **Estado:** disponible
- **Objetivo:** Inyectar un incidente (I01–I18), diagnosticarlo con las métricas, los incidentes registrados y los checkpoints, y comprobar que la publicación atómica deja intacta la versión vigente y que el reintento reanuda desde un checkpoint.
- **Prerrequisito:** —
- **Nodo:** `consumption` · **Tramo:** `silver`, `gold`, `publish`
- **Vistas:** `observability`, `diagram` (abre en `observability`)
- **Introducción:** Observar es poder responder qué pasó y qué quedó publicado. Esta vista deriva sus indicadores del motor (no de números escritos a mano), separa las medidas reales de las estimaciones pedagógicas y deja inyectar cada uno de los dieciocho incidentes del catálogo con su causa, capa, política, consecuencia, evidencia, recuperación e impacto en la publicación y el linaje. Una advertencia no es un fallo: registra evidencia sin cambiar el resultado. No es un simulador de DataOps completo.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `i12` | I12 · Fallo de publicación de Gold | `ch15-i12` | — | Se inyecta I12 (publish): La escritura atómica de Gold falla. |
| `i11` | I11 · Fallo de escritura de Silver | `ch15-i11` | — | Se inyecta I11 (silver): La escritura de la versión de Silver falla. |
| `i13` | I13 · Checkpoint perdido o inconsistente | `ch15-i13` | — | Se inyecta I13 (silver): El checkpoint de Silver desaparece o no concuerda con su contenido. |
| `sin-idempotencia` | v3 sin protecciones de idempotencia (registro de advertencias) | `non-idempotent` | — | Reentrega de EV-0009 sin idempotencia en la ingestión y con escritura append. |

**Escenarios propios del capítulo:** `ch15-i01`, `ch15-i01-recup`, `ch15-i02`, `ch15-i02-recup`, `ch15-i03`, `ch15-i03-recup`, `ch15-i04`, `ch15-i04-recup`, `ch15-i05`, `ch15-i05-recup`, `ch15-i06`, `ch15-i06-recup`, `ch15-i07`, `ch15-i07-recup`, `ch15-i08`, `ch15-i08-recup`, `ch15-i09`, `ch15-i09-recup`, `ch15-i10`, `ch15-i10-recup`, `ch15-i11`, `ch15-i11-recup`, `ch15-i12`, `ch15-i12-recup`, `ch15-i13`, `ch15-i14`, `ch15-i14-recup`, `ch15-i15`, `ch15-i15-recup`, `ch15-i16`, `ch15-i16-recup`, `ch15-i17`, `ch15-i17-recup`, `ch15-i18`, `ch15-i18-recup`

- `ch15-i01` · I01 · Entrega truncada
- `ch15-i01-recup` · I01 · recuperación
- `ch15-i02` · I02 · Fuente stores indisponible
- `ch15-i02-recup` · I02 · recuperación
- `ch15-i03` · I03 · Venta sin identificador de cliente
- `ch15-i03-recup` · I03 · recuperación
- `ch15-i04` · I04 · Importe no numérico
- `ch15-i04-recup` · I04 · recuperación
- `ch15-i05` · I05 · Reentrega de un evento
- `ch15-i05-recup` · I05 · recuperación
- `ch15-i06` · I06 · Misma transacción por dos fuentes
- `ch15-i06-recup` · I06 · recuperación
- `ch15-i07` · I07 · Cliente inexistente
- `ch15-i07-recup` · I07 · recuperación
- `ch15-i08` · I08 · Tasa de rechazo sobre el umbral
- `ch15-i08-recup` · I08 · recuperación
- `ch15-i09` · I09 · Contrato incompatible del productor
- `ch15-i09-recup` · I09 · recuperación
- `ch15-i10` · I10 · Error técnico en la normalización
- `ch15-i10-recup` · I10 · recuperación
- `ch15-i11` · I11 · Fallo de escritura de Silver
- `ch15-i11-recup` · I11 · recuperación
- `ch15-i12` · I12 · Fallo de publicación de Gold
- `ch15-i12-recup` · I12 · recuperación
- `ch15-i13` · I13 · Checkpoint perdido o inconsistente
- `ch15-i14` · I14 · Columna opcional nueva (canal)
- `ch15-i14-recup` · I14 · recuperación
- `ch15-i15` · I15 · Cambio de regla de negocio (rules-v2)
- `ch15-i15-recup` · I15 · recuperación
- `ch15-i16` · I16 · Catálogo desactualizado
- `ch15-i16-recup` · I16 · recuperación
- `ch15-i17` · I17 · Reproceso del lote B-2026-12-02
- `ch15-i17-recup` · I17 · recuperación
- `ch15-i18` · I18 · Exposición de un atributo restringido
- `ch15-i18-recup` · I18 · recuperación

**Conclusión:** Observar es poder responder qué pasó y qué quedó publicado: una ejecución fallida deja intacta la versión vigente, sus indicadores aparecen «no disponibles» (nunca en cero) y el reintento reanuda desde un punto de control válido o, si este es dudoso, reprocesa desde Bronze con el mismo resultado. Una advertencia deja evidencia sin cambiar el resultado, y un total plausible puede esconder un duplicado.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: ante un rechazo técnico en la ingestión (I09) el contenido rechazado no se conserva; solo queda la recepción con su motivo. Una zona de rechazo permitiría reprocesarlo sin pedir la reentrega a la fuente.
- Decisión del escenario: cada incidente se inyecta en un contexto fijo (I10, I11, I12 y de I15 a I18 sobre un reproceso v2; I13 sobre un reintento; el resto sobre la carga inicial). Otro contexto podría dar otra consecuencia.
- Es una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas ni paneles de infraestructura, y las estimaciones (antigüedad en minutos simulados) no son medidas reales.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q15-1`, `q15-2`, `q15-3`, `q15-4`, `q15-5`, `q15-6`

## Capítulo 16 · Laboratorio experimental

- **Estado:** disponible
- **Objetivo:** Diseñar un experimento con una semilla propia, predecir sus válidas, su total publicado y la decisión del gate, y compararlos con el motor y con una referencia independiente, distinguiendo lo solicitado, lo aceptado y lo efectivo.
- **Prerrequisito:** —
- **Nodo:** `consumption` · **Tramo:** `bronze`, `silver`, `gold`, `publish`
- **Vistas:** `lab` (abre en `lab`)
- **Introducción:** Aquí no hay un escenario escrito de antemano: usted lo construye. Elija los datos (semilla, registros, defectos), las reglas, los umbrales y la estrategia; registre una hipótesis y ejecútela. Lo solicitado puede ajustarse al aceptarlo (rango, coordinación entre parámetros) y lo efectivo se mide sobre lo que realmente se entregó: con 8 registros, 0,10 de inválidos es 1 registro, es decir 12,5 %. Una referencia independiente recalcula las cifras sin usar el código del motor. Límite honesto: los datos son sintéticos y el escenario base usa los ocho registros fijos de la especificación, porque un generador no puede reproducir esos importes con una semilla.

**Variantes**

| Id | Rótulo | Escenario | Opciones | Nota |
|---|---|---|---|---|
| `base` | Política por registro (reject-affected) | `v1` | policy=reject-affected | Los registros que incumplen se excluyen; los válidos avanzan. |

**Escenarios propios del capítulo:** —

**Conclusión:** Lo solicitado, lo aceptado y lo efectivo son tres valores distintos: con 8 registros, 0,10 de inválidos es 1 registro, es decir 12,5 %. Una hipótesis registrada antes de ejecutar se compara con el motor y con una referencia independiente; si estos dos coinciden y difieren de la predicción, lo razonable es revisar la predicción.

**Limitaciones y decisiones del escenario**

- Decisión del escenario: el laboratorio es un experimento activo. Solo ofrece los incidentes I02, I10, I11 e I12, y los resultados son visibles aunque la evaluación esté bloqueada: las predicciones no se evalúan con el candado.
- Decisión del escenario: la política de cuarentena no se configura por separado, la determina la política de promoción. La tasa de rechazo es una advertencia salvo que se marque como bloqueante.
- Decisión del escenario: el escenario base usa los ocho registros fijos de la especificación, porque un generador no puede reproducir esos importes con una semilla; los demás experimentos usan datos generados con la semilla elegida.
- Los datos son sintéticos (empresa ficticia, cifras en COP) y los listados de código son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, Python ni ningún motor de datos.

**Preguntas:** `q16-1`, `q16-2`, `q16-3`
