# Banco de preguntas · Arquitectura Medallion

Generado desde `src/simulations/medallion/content/chapters/ch01.ts` … `ch16.ts` (agregadas por `content/questions.ts`). Las respuestas se escriben en cada capítulo y sus cifras las verifica `tests/medallion-content.test.ts` contra el motor. No hay todavía una prueba que compare este documento con el código (a diferencia de la guía de Integración vs. Federación): si cambia una pregunta, regenere este archivo.

Política del candado (estándar §16): `evidence` son los elementos de la interfaz que la pregunta necesita visibles; `reveals`, los que contienen su conclusión y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del mismo capítulo, la evidencia gana (`concealedKeys`). El constructor `q()` añade siempre `chapter:conclusion` y `chapter:limitations` a `reveals`. Las claves comunes y las de cada capítulo (85 en total) se describen en `ELEMENT_KEYS`.

Total: 63 preguntas en 16 capítulos. Cada pregunta declara `objective`, `context`, `demo`, `evidence` y `reveals`.

## Capítulo 1 · Fundamentos

### ¿Cuántos de los ocho registros llegan a Gold y dónde queda cada uno de los demás?

- **Id:** `q1-1`
- **Objetivo:** Predecir el destino de cada registro de la ejecución y verificarlo en el diagrama.
- **Contexto:** La empresa recibe ocho ventas de dos fuentes. Antes de reproducir, estime cuántas llegarán al consumo.
- **Respuesta:** Llegan cuatro (R01, R02, R04 y R08). R03 queda en la cuarentena de Silver como duplicado excedente de R02; R05, R06 y R07 se rechazan en Silver por importe negativo, fecha inexistente y cliente C99 ausente del catálogo. Bronze conserva los ocho.
- **Por qué:** Cada capa tiene una responsabilidad: Bronze conserva, Silver valida y estandariza, Gold agrega para el consumo. Un registro que incumple no avanza, pero tampoco se pierde: queda en cuarentena con su motivo.
- **Concepciones erróneas:** Creer que los registros rechazados se borran: permanecen en Bronze y en la cuarentena. · Creer que Bronze valida: solo conserva el origen.
- **Comprobación en el simulador:** Reproduzca la ejecución completa y observe en qué capa se detiene cada ficha.
- **Evidencia visible:** `diagram:fichas`, `metrics:counts` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Si el contrato exigiera «todo o nada» (política block-all), ¿qué se publicaría?

- **Id:** `q1-2`
- **Objetivo:** Comparar la política por registro con la política estricta y explicar qué publica cada una.
- **Contexto:** Una regla de calidad es bloqueante: su incumplimiento puede detener el conjunto completo, según la política del Quality Gate.
- **Respuesta:** No se publica nada. R07 incumple la regla referencial (bloqueante) y el gate bronze→silver bloquea el conjunto: ninguna fila se promueve a Silver, Gold no se calcula y sus indicadores quedan «no disponibles» (nunca en cero). La versión publicada anteriormente, si existiera, permanecería intacta.
- **Por qué:** La política decide el alcance del bloqueo: reject-affected excluye solo lo afectado; block-all detiene todo. Un resultado no calculado se representa como no disponible, porque un cero se leería como «no hubo ventas».
- **Concepciones erróneas:** Creer que un bloqueo equivale a Gold vacío con total cero. · Creer que la política estricta borra los datos: Bronze y la cuarentena los conservan.
- **Comprobación en el simulador:** Elija la variante «Política estricta (block-all)», reproduzca hasta el final y compare las métricas de Gold.
- **Evidencia visible:** `diagram:fichas`, `metrics:gold` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 2 · Fuentes e ingestión

### ¿Qué diferencia existe entre ingerir y validar?

- **Id:** `q2-1`
- **Objetivo:** Distinguir la ingestión (recibir y persistir con procedencia) de la validación (comprobar reglas) con ejemplos de la ejecución.
- **Contexto:** R05 llega con importe «-5.000» y R06 con fecha «31/11/2026». Observe qué hace la ingestión con ellos.
- **Respuesta:** Ingerir es recibir lo que llega y persistirlo tal cual con su procedencia (fuente, lote, evento); no interpreta los valores. Validar es comprobar reglas de calidad y contratos de negocio, y ocurre después, en Silver. Por eso R05 y R06 se ingieren sin objeción y se rechazan más tarde.
- **Por qué:** Separar las dos responsabilidades evita perder evidencia: si la ingestión rechazara datos «sucios», no habría nada que auditar ni reprocesar cuando cambien las reglas.
- **Concepciones erróneas:** Creer que la ingestión limpia los datos. · Creer que un dato defectuoso no debe entrar al lago.
- **Comprobación en el simulador:** Avance por los eventos EV-0001 a EV-0005 y abra el registro R05 en el inspector.
- **Evidencia visible:** `diagram:fichas`, `narrative:input`, `narrative:values`, `record:original` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Qué identifica a un evento de ingestión y para qué sirve ese identificador?

- **Id:** `q2-2`
- **Objetivo:** Identificar la clave de un evento (EV-…) y relacionarla con la procedencia y con la idempotencia.
- **Contexto:** La ejecución recibe seis eventos: cinco de ventas y uno con el catálogo de clientes.
- **Respuesta:** Lo identifica su eventId (EV-0001, EV-0002…). Sirve como clave de procedencia (de qué entrega viene cada fila de Bronze) y como clave de idempotencia: un evento ya persistido que se reentrega no se vuelve a escribir y solo queda anotado en el registro de recepciones.
- **Por qué:** El identificador de evento es la unidad con la que el sistema distingue «una entrega nueva» de «la misma entrega otra vez».
- **Concepciones erróneas:** Creer que el identificador del registro (R01) es el del evento. · Creer que reentregar un evento duplica los datos en Bronze.
- **Comprobación en el simulador:** Avance evento por evento y lea el identificador, la fuente, el lote y los registros de cada entrada.
- **Evidencia visible:** `narrative:input`, `diagram:fichas`, `narrative:values` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 3 · Bronze

### ¿Por qué Bronze conserva los datos originales?

- **Id:** `q3-1`
- **Objetivo:** Justificar la conservación del texto de origen comparando el valor original de un registro con su valor transformado.
- **Contexto:** Seleccione R06: su fecha de origen es «31/11/2026», una fecha que no existe, y Silver la rechazará.
- **Respuesta:** Porque Bronze es la evidencia fiel del origen: permite auditar qué llegó, reprocesar con reglas nuevas o con nueva evidencia sin volver a pedir los datos, y demostrar que una cifra proviene de ellos. Bronze no interpreta ni corrige: el procesamiento solo agrega filas, sin modificar las existentes, y la interpretación («100.000» → 100000) ocurre aguas abajo. Solo una retención de gobernanza, registrada, puede eliminar atributos restringidos.
- **Por qué:** Si Bronze transformara, una regla mal escrita destruiría información que no se podría recuperar. Conservar el origen convierte cualquier error posterior en recalculable.
- **Concepciones erróneas:** Creer que Bronze debe guardar números y fechas ya tipados. · Creer que corregir un dato significa editar su fila de Bronze.
- **Comprobación en el simulador:** Abra el inspector de R06 y compare el valor original con lo que Silver calcula para los registros aceptados (por ejemplo R01).
- **Evidencia visible:** `record:original`, `narrative:values`, `diagram:fichas` · **Oculta con candado:** `record:transformed`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Por qué Bronze guarda el duplicado R03 y el importe «-5.000» si son datos defectuosos?

- **Id:** `q3-2`
- **Objetivo:** Explicar por qué un dato defectuoso o redundante igualmente se conserva en Bronze.
- **Contexto:** R03 repite la transacción T002 que ya envió ecommerce, y R05 trae un importe negativo.
- **Respuesta:** Porque Bronze registra lo que ocurrió en el origen, no lo que debería haber ocurrido. Decidir que R03 es un duplicado excedente o que R05 incumple una regla es trabajo de Silver, con regla y versión. Si esas reglas cambian, Bronze permite volver a evaluar.
- **Por qué:** Bronze separa «lo que llegó» de «lo que se acepta». Esa separación es la que hace reproducible y auditable el resto del pipeline.
- **Concepciones erróneas:** Creer que un duplicado no debería haberse guardado. · Creer que guardar un dato defectuoso lo hace parte de Gold.
- **Comprobación en el simulador:** Observe en el diagrama que ambos registros quedan como fichas conservadas en Bronze aunque Silver los bloquee.
- **Evidencia visible:** `record:original`, `diagram:fichas` · **Oculta con candado:** `record:transformed`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 4 · Silver

### ¿Qué garantías introduce Silver?

- **Id:** `q4-1`
- **Objetivo:** Explicar qué garantías ofrece Silver y comprobar la conservación de la entrada: originales = aceptados + rechazados + duplicados.
- **Contexto:** Silver recibe los ocho registros de Bronze y entrega una tabla validada y una cuarentena.
- **Respuesta:** Silver garantiza valores tipados y estandarizados (importe numérico, fecha ISO, ciudad normalizada), una fila por clave de negocio, referencias válidas al catálogo y trazabilidad de cada exclusión en cuarentena con su regla y versión. La entrada se conserva: 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.
- **Por qué:** La garantía no es «datos perfectos» sino «datos que cumplen un contrato explícito y versionado, y cuyo descarte queda explicado».
- **Concepciones erróneas:** Creer que Silver corrige los datos rechazados. · Creer que los excluidos desaparecen: quedan en cuarentena.
- **Comprobación en el simulador:** Reproduzca el capítulo completo y compare los contadores con los ocho registros de entrada.
- **Evidencia visible:** `diagram:fichas`, `metrics:counts`, `narrative:values` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Por qué R03 no llega a Gold si repite una venta que sí llega?

- **Id:** `q4-2`
- **Objetivo:** Identificar un duplicado excedente y la regla de precedencia que decide cuál fila se conserva.
- **Contexto:** R02 (ecommerce) y R03 (stores) comparten la transacción T002, el mismo cliente y el mismo importe.
- **Respuesta:** Porque es un duplicado excedente de R02: ambas filas tienen la misma clave de negocio (T002) y solo una puede contar. Gana la fuente ecommerce sobre stores y, a igualdad, el menor identificador de registro. La deduplicación ocurre antes de validar (decisión del escenario), así que R03 no se evalúa con las reglas de validez: pasa a cuarentena como excedente y su importe no se suma dos veces.
- **Por qué:** Deduplicar protege los totales: sin esta regla, Gold sumaría 50.000 dos veces.
- **Concepciones erróneas:** Creer que R03 se rechaza por tener datos incorrectos o que ya se comprobó que sus datos son válidos. · Creer que se elige al azar cuál duplicado se conserva.
- **Comprobación en el simulador:** Avance hasta la operación «Deduplicar por clave de negocio» y abra el registro R03.
- **Evidencia visible:** `diagram:fichas`, `narrative:values`, `narrative:input` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Qué regla rechaza a R07 y por qué no se corrige editando Bronze?

- **Id:** `q4-3`
- **Objetivo:** Relacionar un rechazo con su regla y explicar por qué la corrección se hace con nueva evidencia y no editando Bronze.
- **Contexto:** R07 pertenece al cliente C99, que no figura en el catálogo de clientes de esta ejecución.
- **Respuesta:** La regla referencial (R-REFERENCIAL-CLIENTE, versión 1, bloqueante): el cliente C99 no existe en el catálogo cat-v1. No se edita Bronze porque conserva el origen; el registro solo podría avanzar si llegara nueva evidencia (un catálogo posterior con C99) y se reprocesara desde Bronze.
- **Por qué:** Corregir en el origen de verdad (nueva evidencia versionada) mantiene la auditoría: se puede explicar por qué la cifra cambió.
- **Concepciones erróneas:** Creer que basta cambiar el cliente en Bronze. · Creer que una regla bloqueante solo afecta al registro que la incumple.
- **Comprobación en el simulador:** Avance hasta la validación de R07 y lea la regla, su versión y el valor observado.
- **Evidencia visible:** `diagram:fichas`, `narrative:values`, `narrative:input` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 5 · Gold

### ¿Puede Gold contener datos detallados?

- **Id:** `q5-1`
- **Objetivo:** Distinguir un producto agregado de un producto de detalle y justificar cuándo Gold puede ser detallado.
- **Contexto:** Gold publica dos productos: ventas_por_ciudad y ventas_detalle.
- **Respuesta:** Sí. Gold no significa «siempre agregado» sino «preparado para un consumo concreto». ventas_detalle contiene una fila por transacción aceptada (cuatro) y se restringe a un consumidor autorizado, mientras que ventas_por_ciudad agrega a tres filas para la dirección comercial. Ambos usan solo filas aceptadas de Silver.
- **Por qué:** La capa se define por su responsabilidad (consumo con contrato), no por el nivel de agregación. El detalle exige control de acceso y minimización.
- **Concepciones erróneas:** Creer que Gold siempre es una tabla resumen. · Creer que Gold puede incluir registros en cuarentena.
- **Comprobación en el simulador:** Avance hasta la operación «Construir detalle» y compare el número de filas con el de ventas_por_ciudad.
- **Evidencia visible:** `diagram:fichas`, `metrics:gold`, `narrative:values` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Cómo se rastrea un indicador hasta sus registros originales?

- **Id:** `q5-2`
- **Objetivo:** Rastrear un indicador de Gold hasta los registros de Bronze que lo producen, pasando por Silver.
- **Contexto:** El total publicado es 280.000. Alguien pregunta de dónde sale esa cifra.
- **Respuesta:** Del indicador al total de las filas de ciudad de Gold (Bogotá 175.000 = R01 + R04, Medellín 50.000 = R02, Cali 55.000 = R08), de cada fila de ciudad a las filas de Silver que contribuyen y de cada fila de Silver a su fila de Bronze, con su fuente, lote y evento. El manifiesto de la versión lista los registros contribuyentes.
- **Por qué:** El linaje es una cadena verificable de contribuciones: cada paso tiene regla y versión, por eso la cifra se puede defender y recalcular.
- **Concepciones erróneas:** Creer que el indicador se calcula directamente sobre Bronze. · Creer que basta conocer la ciudad para saber qué registros lo componen.
- **Comprobación en el simulador:** Seleccione cada registro aceptado y lea su linaje; compare con la fila de ciudad que lo contiene.
- **Evidencia visible:** `record:lineage`, `metrics:gold`, `diagram:fichas` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Por qué Gold publica 280.000 si la suma de todos los importes recibidos es 445.000?

- **Id:** `q5-3`
- **Objetivo:** Reconciliar el total de Gold con los importes recibidos explicando cada diferencia.
- **Contexto:** Bronze recibió ocho ventas con importes de 100.000, 50.000, 50.000, 75.000, -5.000, 40.000, 80.000 y 55.000.
- **Respuesta:** Gold solo suma las filas aceptadas de Silver: 100.000 + 50.000 + 75.000 + 55.000 = 280.000. La diferencia de 165.000 corresponde a lo que no avanzó: el duplicado R03 (50.000), el importe negativo de R05 (-5.000), la fecha inexistente de R06 (40.000) y el cliente desconocido de R07 (80.000).
- **Por qué:** El total de un producto de datos es la suma de lo que cumple su contrato, no de lo que llegó; cada diferencia tiene un motivo trazable.
- **Concepciones erróneas:** Creer que Gold debería coincidir con la suma de Bronze. · Creer que el importe negativo se resta del total de Gold.
- **Comprobación en el simulador:** Reproduzca hasta el final y reste de 445.000 los importes de los registros que no avanzaron.
- **Evidencia visible:** `metrics:gold`, `diagram:fichas`, `narrative:values`, `metrics:counts` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Cuando el gate estricto bloquea la ejecución, ¿qué valor muestran los indicadores de Gold?

- **Id:** `q5-4`
- **Objetivo:** Explicar por qué un resultado no calculado se representa como «no disponible» y no como cero.
- **Contexto:** En la variante estricta, la ejecución termina sin calcular Gold.
- **Respuesta:** Muestran «no disponible» con su motivo, nunca cero. Un cero se leería como «no hubo ventas», cuando en realidad no hubo resultado: la ejecución quedó bloqueada y no publicó nada.
- **Por qué:** Distinguir «cero» de «sin resultado» evita decisiones basadas en una cifra que nadie calculó.
- **Concepciones erróneas:** Creer que un total en cero es una forma segura de representar la ausencia. · Creer que el bloqueo produce un Gold vacío publicado.
- **Comprobación en el simulador:** Elija la variante estricta, avance hasta el final y lea el panel de métricas.
- **Evidencia visible:** `metrics:gold`, `diagram:fichas` · **Oculta con candado:** `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 6 · Contratos de datos

### En el contrato Gold → consumo, ¿de qué tipo es la condición de cobertura de fuentes y qué efecto tiene si se incumple?

- **Id:** `q6-1`
- **Objetivo:** Distinguir el tipo de una condición del contrato de su severidad y explicar cómo cambia su efecto con la política de promoción.
- **Contexto:** El contrato Gold → consumo declara cinco condiciones de publicación. Una exige que todas las fuentes esperadas hayan entregado datos.
- **Respuesta:** Es un SLA (un compromiso sobre la entrega de las fuentes) de severidad error, no bloqueante. Con la política por registro, una fuente faltante rotula la publicación como incompleta; con block-all o require-review esa condición se escala y detiene la publicación. La cobertura mínima de aceptados es otro SLA, pero de severidad aviso: solo deja registro.
- **Por qué:** El tipo dice qué se promete y a quién; la severidad dice qué ocurre al incumplirlo. Son dos ejes distintos: dos condiciones del mismo tipo pueden reaccionar de forma distinta.
- **Concepciones erróneas:** Creer que toda condición incumplida detiene la publicación. · Confundir el tipo de condición con su severidad.
- **Comprobación en el simulador:** Abra la vista Contratos, elija el tramo Gold → consumo y compare la condición de cobertura de fuentes con la de cobertura mínima.
- **Evidencia visible:** `contract:detail`, `contract:conditions` · **Oculta con candado:** `contract:types`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Qué regla del contrato Bronze → Silver incumple cada uno de estos registros y cuál es la única bloqueante?

- **Id:** `q6-2`
- **Objetivo:** Localizar la regla y la severidad que incumple cada registro de un conjunto a partir del contrato.
- **Contexto:** El conjunto trae R05 (importe −5.000), R06 (fecha 31/11/2026) y R07 (cliente C99, que no está en el catálogo cat-v1).
- **Respuesta:** R05 incumple la regla de importe no negativo, R06 la de fecha estricta (ambas de severidad error) y R07 la regla referencial de cliente, que es la única bloqueante. Con una política estricta esa regla detiene todo el conjunto; con la política por registro solo excluye a R07.
- **Por qué:** El contrato permite localizar la causa: cada incumplimiento apunta a una regla con id, versión y severidad, y la reacción (excluir, bloquear, revisar) depende de la severidad y no de la intuición.
- **Concepciones erróneas:** Creer que los tres registros incumplen la misma regla. · Creer que todos los incumplimientos tienen la misma severidad.
- **Comprobación en el simulador:** Con el contrato Bronze → Silver abierto, avance hasta que se evalúen R05, R06 y R07 y abra la pestaña «Conjunto evaluado».
- **Evidencia visible:** `contract:detail`, `contract:conditions`, `record:original` · **Oculta con candado:** `contract:violations`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Qué cambia entre las versiones 1.0 y 2.0 del contrato Bronze → Silver y qué consecuencia tiene para R06 (40.000)?

- **Id:** `q6-3`
- **Objetivo:** Comparar dos versiones de un contrato e inferir su efecto sobre un registro del mismo conjunto.
- **Contexto:** La versión 2.0 de los contratos entra en vigor el 2026-12-05 y el mismo conjunto de ocho ventas se vuelve a evaluar.
- **Respuesta:** La 2.0 añade la regla de negocio de importe mínimo (50.000, de rules-v2), vuelve obligatorio el token de cliente en el esquema de Silver y añade la columna opcional canal. El contrato Silver → Gold repite ese cambio de esquema; los contratos de ingestión y de Gold → consumo solo suben de versión. R06 ya incumplía la fecha estricta y ahora incumple además el mínimo (40.000 < 50.000): dos reglas en lugar de una. El total de Gold sigue en 280.000.
- **Por qué:** Una versión nueva del contrato cambia lo que se considera válido sin tocar Bronze; la diferencia entre versiones permite explicar por qué el mismo dato recibe otro veredicto.
- **Concepciones erróneas:** Creer que una versión nueva del contrato modifica los datos ya almacenados. · Creer que añadir una regla siempre cambia el total publicado.
- **Comprobación en el simulador:** En la vista Contratos compare las versiones 1.0 y 2.0 del tramo Bronze → Silver y cambie entre las dos variantes del capítulo.
- **Evidencia visible:** `contract:detail`, `contract:conditions` · **Oculta con candado:** `contract:diff`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿En qué contrato y condición se comprueba que el total de Gold coincide con la suma de Silver, y es de promoción o de publicación?

- **Id:** `q6-4`
- **Objetivo:** Ubicar una condición en el tramo y la fase (promoción o publicación) que le corresponden.
- **Contexto:** Un revisor quiere saber en qué momento se comprueba que el total publicado coincide con los importes que lo componen.
- **Respuesta:** En el contrato Gold → consumo, condición de reconciliación: es una condición de publicación, de tipo contrato técnico y severidad bloqueante. La promoción Silver → Gold comprueba otra cosa: filas mínimas, conservación de la entrada (originales = aceptados + rechazados + duplicados + retenidos) y tasa de rechazo.
- **Por qué:** Cada tramo comprueba lo que le toca: la promoción decide si la capa siguiente puede construirse y la publicación decide si el producto llega a los consumidores.
- **Concepciones erróneas:** Creer que la reconciliación se hace al promover Silver a Gold. · Creer que promoción y publicación son la misma comprobación.
- **Comprobación en el simulador:** Recorra los tramos Silver → Gold y Gold → consumo y compare sus condiciones de promoción y de publicación.
- **Evidencia visible:** `contract:detail`, `contract:conditions` · **Oculta con candado:** `contract:types`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 7 · Quality Gates

### Con la política por registro hay tres validaciones incumplidas. ¿Qué decide el gate y qué ocurre con R01?

- **Id:** `q7-1`
- **Objetivo:** Distinguir el resultado de cada validación de la decisión agregada y explicar qué avanza con la política por registro.
- **Contexto:** Bronze → Silver evalúa ocho ventas: R05 incumple el importe no negativo, R06 la fecha estricta y R07 la referencia al catálogo (bloqueante a nivel de registro).
- **Respuesta:** La decisión es parcial: el gate promueve los cuatro registros sin problemas (R01, R02, R04 y R08) y retiene R05, R06 y R07. Hay validaciones incumplidas pero ninguna condición bloqueante de conjunto, así que el gate no bloquea todo; R01 avanza porque sus validaciones se cumplen, no por estar «cerca» de las que fallan.
- **Por qué:** La decisión no es la suma de los resultados: depende de la severidad, del nivel (registro o conjunto) y de la política. Con esta política cada registro responde por sí mismo.
- **Concepciones erróneas:** Creer que una sola validación incumplida bloquea siempre todo el conjunto. · Creer que la decisión del gate es la misma cosa que el resultado de una validación.
- **Comprobación en el simulador:** Elija la variante «Por registro (reject-affected)», avance hasta la decisión del gate y compare la matriz de validaciones con la pestaña «Decisión del gate».
- **Evidencia visible:** `gate:checks` · **Oculta con candado:** `gate:results`, `gate:decision`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Con la política block-all, ¿qué decide el gate y qué se calcula, qué queda como candidato y qué se publica?

- **Id:** `q7-2`
- **Objetivo:** Predecir la decisión de una política estricta y distinguir calculado, candidato y publicado.
- **Contexto:** Es el mismo conjunto de ocho ventas con una política que bloquea ante cualquier condición bloqueante, sea de registro o de conjunto.
- **Respuesta:** El gate Bronze → Silver queda bloqueado porque la regla referencial de R07 es bloqueante: ningún registro avanza (los siete candidatos quedan retenidos; los tres que incumplen entran además a la cuarentena), los gates siguientes no llegan a evaluarse, Gold no se calcula, no hay candidato ni versión publicada, y los indicadores quedan «no disponibles» (no en cero).
- **Por qué:** Calculado, candidato y publicado son tres estados distintos: un producto bloqueado en el primer gate no llega a calcularse, y una cifra que no se calculó no es cero.
- **Concepciones erróneas:** Creer que con block-all se publica un Gold vacío con indicadores en cero. · Creer que Gold se calcula y solo se oculta a los consumidores.
- **Comprobación en el simulador:** Elija la variante «Estricta (block-all)», avance hasta el final y revise las pestañas «Decisión del gate» y «Calculado · candidato · publicado».
- **Evidencia visible:** `gate:checks` · **Oculta con candado:** `gate:decision`, `gate:publication`, `metrics:gold`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El catálogo de clientes no llegó. ¿Puede el gate Bronze → Silver tratar esa condición como cumplida?

- **Id:** `q7-3`
- **Objetivo:** Demostrar que una condición bloqueante sin evidencia suficiente no equivale a una cumplida.
- **Contexto:** La condición bloqueante de catálogo exige que exista evidencia del catálogo de clientes. La entrega del catálogo no llegó a Bronze y la política es la de excluir solo a los afectados.
- **Respuesta:** No. La condición queda en «sin evidencia suficiente», que no es un cumplimiento, y como es bloqueante de conjunto el gate decide bloqueada aunque la política sea por registro: ningún registro avanza. Si la ausencia de evidencia se contara como cumplida, el gate promovería cinco registros, incluido R07, cuyo cliente C99 ni siquiera se puede verificar sin catálogo.
- **Por qué:** «No hay evidencia de que falle» no es «hay evidencia de que cumple». Tratar la ausencia como éxito dejaría pasar datos que nadie validó.
- **Concepciones erróneas:** Creer que lo que no se pudo comprobar se da por cumplido. · Creer que la política por registro evita siempre el bloqueo del conjunto.
- **Comprobación en el simulador:** Elija la variante «Catálogo ausente», avance hasta la decisión del gate y compare, en la pestaña «Sin evidencia ≠ cumplido», la decisión real con el contrafactual.
- **Evidencia visible:** `gate:checks` · **Oculta con candado:** `gate:results`, `gate:decision`, `gate:contrast`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El Data Steward autoriza la excepción GR-001 para R06. ¿Cómo se rotula R06 y qué cifra publica Gold?

- **Id:** `q7-4`
- **Objetivo:** Explicar qué conserva y qué cambia una excepción autorizada frente a una validación cumplida.
- **Contexto:** La concesión GR-001 exceptúa la fecha estricta de R06 (31/11/2026) en Bronze → Silver; R05 y R07 no tienen concesión.
- **Respuesta:** R06 avanza, pero conserva su incumplimiento original y se rotula «por excepción» (referencia GR-001): no se vuelve «cumplido». R05 (no exceptuable) y R07 siguen retenidos, la decisión es parcial y Gold publica 320.000 con calidad «con excepciones», no «sin observaciones».
- **Por qué:** Una excepción autoriza a avanzar, no borra el hallazgo: el incumplimiento queda visible y el producto lo declara, de modo que el consumidor sabe que parte de su cifra salió de una excepción.
- **Concepciones erróneas:** Creer que la excepción corrige el dato o marca la validación como cumplida. · Creer que una concesión permite exceptuar cualquier regla o registro.
- **Comprobación en el simulador:** Elija la variante «Con excepción autorizada (GR-001)», avance hasta el final y mire el resultado de R06 en la matriz, la decisión del gate y el producto publicado.
- **Evidencia visible:** `gate:checks` · **Oculta con candado:** `gate:results`, `gate:decision`, `gate:publication`, `metrics:gold`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 8 · Cuarentena y remediación

### R03 y R05 están en la cuarentena. ¿Son la misma clase de problema?

- **Id:** `q8-1`
- **Objetivo:** Distinguir un registro rechazado de un duplicado excedente y explicar por qué se resuelven distinto.
- **Contexto:** La cuarentena de la carga inicial contiene cuatro entradas: R03, R05, R06 y R07. Cada una tiene regla, campo, valor observado y esperado.
- **Respuesta:** No. R05, R06 y R07 son rechazos: su dato incumple una regla de validez (importe negativo, fecha inexistente, cliente fuera del catálogo). R03 es un duplicado excedente: se aparta antes de validar porque repite la transacción de otro registro que ya avanzó, y no se evalúa con las reglas de validez. Por eso un rechazo se corrige, se exceptúa o se reclama a la fuente, y el duplicado no se corrige: ya hay un registro ganador.
- **Por qué:** El motivo determina la remediación: validez (se repara el dato o la evidencia) frente a unicidad (se elige un ganador y el sobrante se aparta).
- **Concepciones erróneas:** Creer que todo registro en cuarentena es un dato inválido. · Creer que recuperar un duplicado excedente aumentaría el total de Gold.
- **Comprobación en el simulador:** Elija la variante «Cuarentena de la carga inicial (v1)», avance hasta que se apliquen las operaciones de cuarentena y compare en la tabla el campo observado y esperado de R03 con el de R05.
- **Evidencia visible:** `quarantine:data` · **Oculta con candado:** `quarantine:reason`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Se ingiere la corrección COR-001 para R06. ¿Qué pasa con Bronze, con R06 y con el total de Gold?

- **Id:** `q8-2`
- **Objetivo:** Predecir el efecto de una corrección versionada y justificar que Bronze no se modifica.
- **Contexto:** COR-001 es una información complementaria vinculada a R06, cuya fecha de venta no existe en el calendario.
- **Respuesta:** Bronze no cambia: la fila original de R06 se conserva y la corrección entra como un registro nuevo vinculado. El reproceso revalida R06 con la fecha corregida, la entrada pasa a resuelta con su historial y R06 avanza a Silver; Gold pasa de 280.000 a 320.000. R05 y R07 siguen en cuarentena y la calidad no lleva excepciones, porque el dato quedó corregido.
- **Por qué:** Una corrección repara con evidencia nueva y deja huella; no reescribe el original. Por eso el resultado se puede reproducir y auditar.
- **Concepciones erróneas:** Creer que la corrección edita la fila de Bronze. · Creer que corregir un registro corrige también a los demás en cuarentena.
- **Comprobación en el simulador:** Elija la variante «Con la corrección COR-001», avance hasta el final y revise la entrada de R06, el historial y la pestaña de remediación.
- **Evidencia visible:** `quarantine:data` · **Oculta con candado:** `quarantine:status`, `quarantine:remediation`, `metrics:gold`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Llega una nueva versión del catálogo. ¿Qué registro recupera y qué cifra publica Gold con el catálogo solo y con ambas remediaciones?

- **Id:** `q8-3`
- **Objetivo:** Comparar remediaciones independientes y conectar con el resultado v2 sin repetir el reproceso.
- **Contexto:** R07 apunta a un cliente que no estaba en el catálogo vigente. La nueva versión del catálogo incorpora ese cliente con su ciudad.
- **Respuesta:** Con el catálogo solo se recupera R07 (la regla referencial se cumple con la nueva evidencia) y Gold publica 360.000. Con la corrección y el catálogo juntos se recuperan R06 y R07 y Gold publica 400.000, que es el resultado v2. R05 sigue en cuarentena en ambos casos, porque ninguna de las dos evidencias lo afecta.
- **Por qué:** Cada remediación resuelve su propia causa y los efectos se suman; lo que ninguna evidencia toca permanece abierto.
- **Concepciones erróneas:** Creer que actualizar el catálogo también corrige la fecha de R06. · Creer que una remediación resuelve todas las entradas de la cuarentena.
- **Comprobación en el simulador:** Compare las variantes «Con el catálogo actualizado» y «Corrección y catálogo (v2)» en la pestaña de remediación.
- **Evidencia visible:** `quarantine:data` · **Oculta con candado:** `quarantine:remediation`, `metrics:gold`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### La excepción GR-001 y la corrección COR-001 dejan Gold en 320.000. ¿Son equivalentes?

- **Id:** `q8-4`
- **Objetivo:** Diferenciar corregir el dato de autorizar que avance con el incumplimiento visible.
- **Contexto:** Las dos variantes recuperan a R06 y publican la misma cifra, pero R05 y R07 siguen en cuarentena en ambas.
- **Respuesta:** No. La corrección repara el dato: la entrada de R06 queda resuelta y el producto se publica sin observaciones. La excepción no repara nada: R06 avanza con su fecha inválida, rotulado con la referencia GR-001 (nunca entra a la cuarentena), y el producto se publica con calidad «con excepciones». Igual cifra, distinta garantía para el consumidor.
- **Por qué:** Autorizar no es corregir: la excepción desplaza la responsabilidad a quien la concede y deja el incumplimiento declarado.
- **Concepciones erróneas:** Creer que dos remediaciones con la misma cifra son equivalentes. · Creer que la excepción elimina el incumplimiento.
- **Comprobación en el simulador:** Compare «Con la corrección COR-001» con «Con excepción autorizada (GR-001)»: qué ocurre con R06 en la cuarentena, la calidad del producto y la sección de promovidos por excepción.
- **Evidencia visible:** `quarantine:data` · **Oculta con candado:** `quarantine:status`, `quarantine:remediation`, `metrics:gold`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 9 · Ingestión incremental e idempotencia

### ¿Qué mecanismo evitó que el total pasara de 420.000 a 440.000 y qué prueba hay de que actuó?

- **Id:** `q9-1`
- **Objetivo:** Demostrar con el registro de recepciones y las filas de cada capa que la reentrega no alteró Silver ni Gold.
- **Contexto:** Tras publicar la versión @3 (420.000), la fuente reenvía el evento EV-0009 treinta minutos después y el total vigente sigue en 420.000.
- **Respuesta:** La idempotencia de la ingestión: el eventId EV-0009 ya constaba como persistido, así que la segunda recepción se registra como entrega duplicada y no se escribe en Bronze. Prueba: dos recepciones (intentos 1 y 2), una sola fila del evento en Bronze, una sola fila de Silver con la clave T008 y ninguna versión nueva (sigue la @3).
- **Por qué:** La clave de idempotencia permite reintentar sin efectos: el reintento queda como evidencia en el registro de recepciones, pero no modifica Silver ni Gold.
- **Concepciones erróneas:** Creer que un reintento no deja rastro. · Creer que Silver evitó el duplicado cuando fue la recepción quien lo descartó.
- **Comprobación en el simulador:** Abra la variante «Reentrega · ingestión idempotente y escritura MERGE», avance hasta la primera operación y lea el recorrido y el registro de recepciones.
- **Evidencia visible:** `inc:flow`, `inc:receipts`, `metrics:gold` · **Oculta con candado:** `inc:verdict`, `history:results`, `metrics:gates`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Si se retira una sola protección, ¿cambia el total publicado y cuál de las dos protecciones actúa en cada caso?

- **Id:** `q9-2`
- **Objetivo:** Comparar configuraciones de protección y atribuir cada resultado a la protección que lo produce.
- **Contexto:** Una persona desactiva la clave de idempotencia de la ingestión pero deja la escritura de Silver como MERGE por clave de negocio; otra prueba lo contrario: ingestión idempotente y escritura APPEND.
- **Respuesta:** En ninguno de los dos casos cambia: el total sigue en 420.000. Con la ingestión sin clave y MERGE, la reentrega se escribe otra vez en Bronze (dos filas del evento) pero MERGE deja una sola fila con la clave T008 en Silver: actúa la escritura. Con la ingestión idempotente y APPEND, la reentrega ni siquiera llega a Bronze: actúa la ingestión. Solo sin ninguna de las dos el total sube a 440.000.
- **Por qué:** Las protecciones son capas independientes de defensa: basta una para conservar el resultado, y por eso conviene mantener las dos.
- **Concepciones erróneas:** Creer que la idempotencia de la ingestión es la única protección posible. · Creer que MERGE evita que la reentrega llegue a Bronze.
- **Comprobación en el simulador:** En la vista Protecciones compare las configuraciones C2 y C3 y abra las dos variantes para ver las filas del evento en Bronze y en Silver.
- **Evidencia visible:** `inc:matrix`, `inc:receipts`, `inc:identity` · **Oculta con candado:** `inc:verdict`, `history:results`, `metrics:gates`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Es un fallo que la ejecución sin protecciones termine con 440.000 y un incidente registrado? ¿Cómo se detecta el duplicado sin comparar totales?

- **Id:** `q9-3`
- **Objetivo:** Distinguir una advertencia (warning) de un fallo de ejecución y localizar el duplicado de negocio entre lotes con la evidencia del motor.
- **Contexto:** La ejecución sin ninguna protección termina publicada con 440.000 y el motor registra un incidente de severidad warning sobre la clave T008.
- **Respuesta:** No es un fallo: es una advertencia. La ejecución publicó y la decisión del gate no cambió. El incidente de duplicado de negocio entre lotes documenta que la regla de deduplicación no se aplicó entre lotes en APPEND y señala el par de filas con la misma clave T008 (su evento, su lote y la fila de la base). El indicador de duplicados entre lotes vale 1. Un fallo habría dejado los indicadores «no disponibles» y la publicación vigente intacta.
- **Por qué:** Una advertencia es evidencia que no cambia el resultado: por eso hay que leerla además del total; un total plausible puede esconder un duplicado.
- **Concepciones erróneas:** Creer que toda ejecución con incidentes ha fallado. · Creer que, si el total es plausible, no hay nada que revisar.
- **Comprobación en el simulador:** Abra la variante sin clave y con APPEND, avance hasta el final y lea el incidente y su par de filas en la vista Protecciones.
- **Evidencia visible:** `inc:incident`, `inc:matrix`, `inc:identity` · **Oculta con candado:** `inc:verdict`, `history:results`, `metrics:gates`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Cuál de los dos pares de filas es un duplicado de entrega y cuál un duplicado de negocio, y qué identificador sirve de clave de idempotencia?

- **Id:** `q9-4`
- **Objetivo:** Clasificar duplicados y asignar a cada uno su identificador: eventId para la entrega, clave de negocio para la venta.
- **Contexto:** En Bronze hay dos filas con el mismo recordId R09 y el mismo eventId EV-0009, y dos filas con la clave de negocio T002 (R02 de ecommerce y R03 de stores).
- **Respuesta:** Las dos filas de R09 son un duplicado de entrega (mismo evento recibido dos veces); lo previene la clave de idempotencia, el eventId. R02 y R03 comparten la clave de negocio T002 pero son registros técnicos distintos de fuentes distintas: es un duplicado de negocio, que Silver resuelve con la regla de deduplicación y la precedencia entre fuentes (gana ecommerce). recordId y rowId son identificadores técnicos y no sirven para deduplicar ventas.
- **Por qué:** Cada tipo de duplicado se previene en un punto distinto: la entrega en la recepción, el negocio en la integración de Silver.
- **Concepciones erróneas:** Creer que dos filas con el mismo recordId siempre son un duplicado de negocio. · Creer que el identificador técnico sirve como clave de negocio.
- **Comprobación en el simulador:** Abra la variante sin clave y con APPEND y lea la tabla de identificadores y los tipos de duplicado.
- **Evidencia visible:** `inc:identity`, `inc:receipts` · **Oculta con candado:** `inc:verdict`, `history:results`, `metrics:gates`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 10 · Evolución de esquemas

### El productor añade la columna opcional canal. ¿Basta con que sea opcional para decir que el cambio es compatible?

- **Id:** `q10-1`
- **Objetivo:** Justificar la decisión sobre una columna nueva a partir del modo del contrato y de los consumidores, sin darla por compatible por defecto.
- **Contexto:** El contrato C-INGESTA-BRONZE declara compatibilidad backward y hay dos consumidores. Un tercero, el tablero, valida el esquema columna por columna.
- **Respuesta:** No siempre. Una columna opcional nueva es compatible con el histórico y con los consumidores tolerantes cuando el contrato garantiza compatibilidad (backward). Si el contrato no declara garantías (none) o algún consumidor valida el esquema de forma estricta, la misma columna exige migración y coordinar el despliegue. La decisión depende del contrato, del consumidor y del formato, no de la forma del cambio.
- **Por qué:** Evaluar contra la versión anterior del contrato y los consumidores reales evita enseñar la regla falsa «añadir columnas siempre es seguro»: el consumidor estricto es el que la contradice.
- **Concepciones erróneas:** Creer que añadir una columna es compatible siempre. · Evaluar el cambio contra la versión nueva del contrato en vez de la anterior.
- **Comprobación en el simulador:** Abra «Añadir la columna opcional canal». Compare la decisión sin y con el consumidor estricto, y cambie el modo del contrato a «none».
- **Evidencia visible:** `schema:versions`, `schema:consumers` · **Oculta con candado:** `schema:decision`, `schema:matrix`, `schema:migration`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Se propone que canal sea obligatoria, sin valor por defecto. ¿Qué hay que hacer antes de publicarla?

- **Id:** `q10-2`
- **Objetivo:** Describir la secuencia de migración que evita romper el histórico cuando una columna nueva es obligatoria.
- **Contexto:** Las filas ya almacenadas en Bronze no traen canal; los consumidores existentes no la esperan.
- **Respuesta:** Migrar en pasos: añadir canal como opcional, rellenar el histórico (backfill) con un valor acordado y solo entonces marcarla obligatoria. Hacerla obligatoria de inmediato dejaría el histórico fuera del contrato y rompería a los consumidores que no la envían.
- **Por qué:** Obligatoria significa que toda fila debe traerla; el histórico no la trae. La migración convierte el cambio en una secuencia de cambios compatibles.
- **Concepciones erróneas:** Creer que bastaría con editar el contrato. · Rellenar el histórico después de marcarla obligatoria.
- **Comprobación en el simulador:** Abra «Añadir canal como columna obligatoria» y lea las transformaciones necesarias y el código de migración.
- **Evidencia visible:** `schema:versions`, `schema:consumers` · **Oculta con candado:** `schema:decision`, `schema:migration`, `schema:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### importe pasa de texto a decimal. ¿Qué decisión corresponde y qué transformación exige?

- **Id:** `q10-3`
- **Objetivo:** Distinguir un cambio de tipo que se resuelve con una migración de uno bloqueante y nombrar la transformación necesaria.
- **Contexto:** Bronze conserva el importe como texto de origen («100.000»); Silver lo convierte con una regla de formato.
- **Respuesta:** Es una migración: se añade una columna nueva, se puebla con un CAST desde el texto, se revisan las filas no convertibles (cuarentena) y se sustituye la columna. Con un contrato en modo «full», que exige poder leer en ambos sentidos, el mismo cambio pasa a ser bloqueante para los consumidores que usan la columna.
- **Por qué:** Un cambio de tipo no se lee igual antes y después: hace falta convertir y validar. El modo del contrato decide si se tolera una transición o se bloquea.
- **Concepciones erróneas:** Creer que el cambio es compatible porque «un número se parece al texto». · Olvidar las filas que no se pueden convertir.
- **Comprobación en el simulador:** Abra «Cambiar el tipo de importe de texto a decimal», lea la transformación y vuelva a evaluar con el modo «full».
- **Evidencia visible:** `schema:versions`, `schema:consumers` · **Oculta con candado:** `schema:decision`, `schema:migration`, `schema:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El productor renombra cliente como client_id. ¿Qué decisión corresponde si un consumidor la lee con alias y cuál si otro la lee sin alias?

- **Id:** `q10-4`
- **Objetivo:** Decidir sobre un renombramiento a partir de las columnas que usa cada consumidor y de si las lee con alias.
- **Contexto:** ventas_detalle y ventas_por_ciudad leen cliente. En un caso ambos la leen a través de un alias; en el otro, la leen directamente.
- **Respuesta:** Con alias, es una migración: se mantiene el alias mientras los consumidores migran al nombre nuevo y luego se retira. Si algún consumidor la lee sin alias, el cambio es bloqueante hasta que migre: se rompería. Es el mismo renombramiento con dos decisiones distintas; lo que cambia es el consumidor, no el cambio.
- **Por qué:** La evaluación depende de quién usa la columna y cómo. El alias compra tiempo; no leerla con alias convierte el cambio en una ruptura.
- **Concepciones erróneas:** Creer que un renombramiento siempre es bloqueante o siempre migrable. · Revisar solo el contrato y no a los consumidores.
- **Comprobación en el simulador:** Compare las variantes «con alias» y «un consumidor la lee sin alias»; observe la lista de consumidores afectados.
- **Evidencia visible:** `schema:versions`, `schema:consumers` · **Oculta con candado:** `schema:decision`, `schema:migration`, `schema:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Se propone añadir un campo anidado, cliente.direccion. ¿Qué cambia si la fuente es CSV?

- **Id:** `q10-5`
- **Objetivo:** Explicar por qué el formato de la fuente condiciona un cambio de esquema anidado.
- **Contexto:** La fuente de comercio electrónico envía JSON y la de tiendas físicas envía CSV.
- **Respuesta:** CSV es plano: no admite campos anidados, así que el cambio es bloqueante en esa fuente. En JSON, un campo anidado opcional se ignora en los lectores antiguos y puede ser compatible; con un consumidor estricto o sin garantías de compatibilidad exige migración (aplanar la estructura).
- **Por qué:** El esquema no es independiente del formato: lo que un formato no puede representar no se arregla con un contrato.
- **Concepciones erróneas:** Creer que cualquier fuente admite estructuras anidadas. · Evaluar el cambio sin conocer el formato.
- **Comprobación en el simulador:** Abra «Añadir el campo anidado cliente.direccion» y alterne el formato de la fuente entre JSON y CSV.
- **Evidencia visible:** `schema:versions`, `schema:consumers` · **Oculta con candado:** `schema:decision`, `schema:migration`, `schema:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 11 · Versionado y Time Travel

### ¿Qué operación usa para dar la cifra «según @1», qué devuelve y qué cambia en el lago?

- **Id:** `q11-1`
- **Objetivo:** Distinguir una consulta histórica (solo lectura) de una operación que modifica el lago y comprobar que la versión vigente no cambia.
- **Contexto:** La versión @3 (420.000) es la vigente. Un auditor pide la cifra «según @1» para reconstruir un informe anterior.
- **Respuesta:** Una consulta histórica (Time Travel) de ventas_por_ciudad@1: devuelve 280.000 y no cambia nada. El número de versiones y el puntero vigente (@3) son los mismos antes y después. No es una restauración (que crearía una versión nueva) ni un rollback (que movería el puntero).
- **Por qué:** Consultar el pasado es una lectura: la versión publicada es inmutable, por eso se puede consultar sin riesgo para los consumidores.
- **Concepciones erróneas:** Creer que consultar @1 hace que los consumidores vean @1. · Creer que Time Travel es lo mismo que restaurar.
- **Comprobación en el simulador:** En «Consultar y restaurar» elija @1 como versión objetivo y lea la fila de consulta histórica; compare @1 y @3 en el comparador.
- **Evidencia visible:** `ver:compare`, `ver:actions`, `ver:retention` · **Oculta con candado:** `ver:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Compare rollback y restauración hacia @2: ¿cuántas versiones existen después, cuál es la vigente y qué deja registrado cada operación?

- **Id:** `q11-2`
- **Objetivo:** Contrastar rollback y restauración por su efecto sobre el número de versiones, el puntero de publicación y el registro de acciones.
- **Contexto:** La cifra de @3 resulta cuestionable y se decide que los consumidores vuelvan a ver el contenido de @2 mientras se investiga.
- **Respuesta:** Rollback: el puntero pasa a @2 y no se crea ninguna versión (siguen tres); queda una acción registrada con responsable y motivo y @3 queda sustituida, no borrada. Restauración: se crea la versión @4 con el contenido de @2, que pasa a ser la vigente (cuatro versiones); @2 no se toca y el manifiesto de @4 declara de qué versión se copió. Rollback sirve para volver rápido a lo ya publicado; restauración, para que la decisión quede como una versión nueva en el historial.
- **Por qué:** Las dos operaciones cambian lo que ven los consumidores, pero solo una cambia el historial de versiones; por eso ambas exigen responsable y motivo.
- **Concepciones erróneas:** Creer que el rollback borra la versión @3. · Creer que la restauración modifica @2.
- **Comprobación en el simulador:** En «Consultar y restaurar» elija @2 como versión objetivo y lea las filas Restauración y Rollback y las líneas de tiempo.
- **Evidencia visible:** `ver:actions` · **Oculta con candado:** `ver:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Con la retención de la última versión, un auditor pide el total de @1 y su linaje. ¿Qué puede responder el sistema y qué ya no?

- **Id:** `q11-3`
- **Objetivo:** Explicar qué conserva y qué pierde una versión purgada y por qué su indicador no se muestra como cero.
- **Contexto:** Se aplica una retención que conserva solo la última versión (keepLast = 1) y se pide el total y el linaje de @1.
- **Respuesta:** Puede responder con el manifiesto de @1 (entradas, reglas, contratos, registros contribuyentes y tiempos), pero su contenido está purgado: el total y los indicadores aparecen «no disponibles» con su motivo, nunca 0, y el linaje solo se reconstruye desde el manifiesto, sin camino confirmado hasta Bronze. La versión vigente nunca se purga, y una versión purgada no se puede restaurar ni servir en un rollback.
- **Por qué:** La retención decide qué contenido se conserva, no qué versiones existen: la identidad y el manifiesto permanecen para auditar.
- **Concepciones erróneas:** Creer que una versión purgada desaparece del catálogo. · Creer que un indicador sin contenido vale cero.
- **Comprobación en el simulador:** Abra la variante «Retención de la última versión», compare @1 con @3 en el comparador y lea la columna Contenido.
- **Evidencia visible:** `ver:retention`, `ver:compare` · **Oculta con candado:** `ver:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Para @2, ¿cuándo ocurrieron las ventas, desde cuándo las ven los consumidores y qué versión de contrato y de dataset se aplicó?

- **Id:** `q11-4`
- **Objetivo:** Leer en el manifiesto los cuatro tiempos y separar la versión de dataset de la versión de contrato.
- **Contexto:** Un consumidor pregunta por la procedencia de la versión @2 del producto.
- **Respuesta:** Las ventas ocurrieron en el rango del tiempo del dato (del 2026-11-30 al 2026-12-03, porque la corrección COR-001 mueve R06 al 30 de noviembre). Los consumidores la ven desde el tiempo de publicación, que en el simulador coincide con el de procesamiento y es posterior al de ingestión (son instantes simulados, no relojes reales). La versión de contrato es la 1.0, mientras que las versiones de dataset son Bronze@2, catálogo cat-v2 y Silver@2: son ejes distintos y pueden cambiar de forma independiente.
- **Por qué:** Los tiempos del sistema (ingestión, procesamiento y publicación) no dicen cuándo ocurrió la venta, y reprocesar datos no cambia el contrato.
- **Concepciones erróneas:** Creer que la fecha de publicación es la fecha de la venta. · Creer que una versión nueva de dataset implica un contrato nuevo.
- **Comprobación en el simulador:** En la vista «Tiempos y versiones» elija @2 y lea las dos tablas.
- **Evidencia visible:** `ver:times` · **Oculta con candado:** `ver:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Tras un fallo de publicación y un reintento exitoso, ¿qué número tiene la versión publicada y por qué no es la @2?

- **Id:** `q11-5`
- **Objetivo:** Explicar que un candidato fallido consume su número de versión y que las versiones no se renumeran.
- **Contexto:** El reproceso falló al publicar (candidato @2 fallido, vigente @1) y el reintento publicó después.
- **Respuesta:** La @3. El candidato fallido ya consumió el número @2 (queda como versión fallida, sin contenido y con indicadores no disponibles, nunca 0) y las versiones no se borran ni se renumeran. Mientras tanto los consumidores siguieron viendo la @1; el reintento reanudó desde el checkpoint y publicó la @3 con 400.000. Es una decisión normativa del simulador, no una ley de todos los motores.
- **Por qué:** Una numeración que nunca reutiliza números mantiene la trazabilidad: cada intento deja huella.
- **Concepciones erróneas:** Creer que un candidato fallido no deja versión. · Creer que la versión @2 vuelve a ocuparse en el reintento.
- **Comprobación en el simulador:** Abra la variante «Candidato fallido entre dos versiones publicadas» y lea el catálogo de versiones.
- **Evidencia visible:** `ver:compare`, `ver:actions` · **Oculta con candado:** `ver:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 12 · Reprocesamiento y Backfill

### ¿Qué evidencia permitió que Cali pasara de 55.000 a 95.000 y el total de 280.000 a 400.000, qué versiones se usaron y qué ocurre con la @1?

- **Id:** `q12-1`
- **Objetivo:** Justificar el cambio de una cifra publicada con la evidencia nueva, las versiones de origen y los registros que contribuyen, sin alterar la versión anterior.
- **Contexto:** La dirección pregunta por qué cambió el producto sin que cambiara ningún dato de origen.
- **Respuesta:** Dos evidencias que Bronze ya contenía como eventos propios: la corrección COR-001 (R06 pasa al 2026-11-30) y el catálogo cat-v2 (C99 → Barranquilla). Con ellas R06 deja de rechazarse (Cali suma 40.000) y R07 entra a Silver (Barranquilla 80.000): seis válidas, un rechazado (R05), un duplicado (R03) y 400.000. Se usaron Bronze@2, cat-v2, rules-v1 y los contratos 1.0. La @1 no se toca: conserva 280.000 y sigue consultable.
- **Por qué:** La cifra cambia por evidencia y por versión de reglas, no por una edición de Bronze: por eso se puede explicar, auditar y reproducir.
- **Concepciones erróneas:** Creer que reprocesar reescribe la versión publicada anteriormente. · Creer que Bronze se modificó para corregir R06.
- **Comprobación en el simulador:** En la variante base abra «Qué cambió» y lea la tabla de registros con su evidencia y las versiones usadas.
- **Evidencia visible:** `bf:changes`, `metrics:gold` · **Oculta con candado:** `bf:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### En el Backfill del lote B-2026-12-02 con rules-v2, ¿qué total produce el candidato, qué registros reprocesa, qué conserva y cómo declara su cobertura?

- **Id:** `q12-2`
- **Objetivo:** Interpretar los parámetros de un Backfill por lote y la cobertura declarada del candidato.
- **Contexto:** Se reprocesa solo el lote B-2026-12-02 con rules-v2 (importe mínimo 50.000) mientras la @2 (400.000) sigue vigente.
- **Respuesta:** El candidato produce 360.000. Reprocesa los tres registros del lote (R04, R05 y R06): R04 sigue siendo válido, R05 sigue rechazado y R06 (40.000) queda excluido por la regla nueva. Los cuatro registros restantes del Silver vigente se conservan fuera del intervalo, así que el candidato es un Silver completo (cinco aceptados, dos rechazados y un duplicado). La cobertura se declara con alcance Backfill y completa: todas las fuentes entregaron y Silver cubre todo Bronze.
- **Por qué:** Un Backfill no recalcula todo: reprocesa una partición y la combina con lo vigente, y por eso debe declarar qué cubre.
- **Concepciones erróneas:** Creer que un Backfill sustituye todo el producto con el intervalo. · Creer que reprocesar un lote deja el resto del producto sin datos.
- **Comprobación en el simulador:** Abra la variante «Backfill del lote B-2026-12-02 con rules-v2 · replace-partition» y lea «Qué cambió» y «Backfill».
- **Evidencia visible:** `bf:params`, `bf:coverage`, `bf:changes` · **Oculta con candado:** `bf:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Si la publicación del candidato falla, ¿qué versión ven los consumidores, en qué estado queda el candidato y qué hace el reintento?

- **Id:** `q12-3`
- **Objetivo:** Explicar la publicación atómica a partir del ciclo y de la versión vigente ante un fallo y su recuperación.
- **Contexto:** Durante la publicación del candidato v2 la escritura de Gold falla.
- **Respuesta:** Los consumidores siguen viendo la @1 (280.000): la publicación es atómica y un fallo no reemplaza a la vigente. El candidato queda como versión fallida (@2), sin contenido de Gold y con indicadores «no disponibles», nunca 0, y consume su número de versión. El reintento reanuda desde el checkpoint válido de Silver sin recalcularlo y publica como @3 con 400.000.
- **Por qué:** La atomicidad garantiza que nadie ve un resultado a medias; el fallo deja evidencia y la recuperación no repite trabajo ya validado.
- **Concepciones erróneas:** Creer que un fallo deja publicado un resultado parcial. · Creer que el reintento reutiliza el número de versión fallido.
- **Comprobación en el simulador:** Abra «Fallo de publicación del candidato v2», avance hasta el final y lea «Publicación atómica»; después abra la variante de recuperación.
- **Evidencia visible:** `bf:lifecycle`, `bf:pointer` · **Oculta con candado:** `bf:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### Con las mismas reglas y el mismo lote, ¿por qué replace-partition llega a 360.000 y merge deja los 400.000?

- **Id:** `q12-4`
- **Objetivo:** Comparar políticas de escritura de un Backfill y explicar por qué una puede conservar filas obsoletas.
- **Contexto:** Dos ingenieros reprocesan el lote B-2026-12-02 con rules-v2: uno con replace-partition y el otro con merge.
- **Respuesta:** replace-partition sustituye la partición reprocesada: R06 ya no pasa la regla de importe mínimo y sale del candidato (360.000). merge combina por clave de negocio y conserva la fila de R06 aunque el reproceso ya no la produce (queda rotulada como obsoleta), así que el resultado es idéntico a lo publicado: no hay versión nueva y siguen los 400.000. La política de escritura es una decisión del escenario que cambia el resultado; no hay una elección válida para todos los casos.
- **Por qué:** Merge protege contra pérdidas pero puede arrastrar filas que una regla nueva debería excluir; replace aplica la regla nueva a toda la partición.
- **Concepciones erróneas:** Creer que merge y replace producen siempre el mismo Silver. · Creer que un Backfill siempre crea una versión nueva.
- **Comprobación en el simulador:** Compare las variantes del lote con replace-partition y con merge y lea las filas obsoletas conservadas en «Backfill».
- **Evidencia visible:** `bf:params`, `bf:coverage` · **Oculta con candado:** `bf:verdict`, `history:results`, `metrics:gates`, `chapter:conclusion`, `chapter:limitations`

### ¿Puede Gold ser detallado y qué distingue a los dos productos entre sí (consumidores, columnas, contrato y limitaciones)?

- **Id:** `q12-5`
- **Objetivo:** Comparar los productos de datos de Gold y justificar que Gold se define por su consumo con contrato, no por su nivel de agregación.
- **Contexto:** Un analista autorizado pide los datos por transacción y un directivo pide el resumen por ciudad; ambos viven en Gold.
- **Respuesta:** Sí. Gold significa «preparado para un consumo concreto». ventas_por_ciudad agrega solo filas aceptadas por ciudad para direccion-comercial y analitica, sin clientes. ventas_detalle publica una fila por transacción aceptada para un consumidor autorizado, con el token seudonimizado del cliente. Ambos salen del mismo Silver y del mismo contrato de consumo, pero cambian consumidores, columnas y limitaciones.
- **Por qué:** El contrato y el control de acceso, no la agregación, definen un producto de Gold; el detalle exige minimización.
- **Concepciones erróneas:** Creer que Gold siempre es una tabla resumen. · Creer que quien lee Gold puede leer también Bronze.
- **Comprobación en el simulador:** Abra «Productos de datos» y alterne entre los dos productos.
- **Evidencia visible:** `prod:card` · **Oculta con candado:** `prod:verdict`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 13 · Linaje entre capas

### ¿De qué registros de Bronze sale la cifra de Bogotá (175.000) y qué transacciones son?

- **Id:** `q13-1`
- **Objetivo:** Rastrear una fila de Gold hasta sus registros de origen y reconciliar su importe con la suma de los contribuyentes.
- **Contexto:** La dirección comercial duda de la cifra de Bogotá publicada en ventas_por_ciudad@1.
- **Respuesta:** Sale de R01 (T001, 100.000) y R04 (T003, 75.000): 100.000 + 75.000 = 175.000. Pasan por las filas Silver de T001 y T003, por la agregación por ciudad y por las reglas de validación, y la ejecución RUN-001 las produjo. Los demás registros de ecommerce y tiendas no contribuyen a Bogotá.
- **Por qué:** El linaje de registro permite reconciliar una cifra con sus orígenes: si la suma no coincidiera, habría un registro ausente o de más.
- **Concepciones erróneas:** Creer que el total de Gold sale «del archivo» completo. · Contar R03 (duplicado excedente) como contribuyente.
- **Comprobación en el simulador:** Elija «Fila Gold», Bogotá, y lea los contribuyentes y la reconciliación.
- **Evidencia visible:** `lineage:catalog`, `lineage:status` · **Oculta con candado:** `lineage:trace`, `lineage:reconcile`, `lineage:relations`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Si se descubre que R01 está mal registrado en la fuente, ¿qué productos e indicadores quedan en duda?

- **Id:** `q13-2`
- **Objetivo:** Realizar un análisis de impacto desde un registro de Bronze hacia las capas posteriores.
- **Contexto:** El equipo de la fuente avisa de un error en el importe de R01.
- **Respuesta:** R01 afecta a su fila Silver (T001), a la fila Gold de Bogotá, a los indicadores que dependen de esa fila (transacciones, total y promedio) y al detalle de ventas_detalle, además de las versiones que los contienen. Corregir R01 exige recalcular esa cadena (reprocesar desde Bronze) y publicar una versión nueva; no se edita la versión publicada.
- **Por qué:** El linaje hacia adelante convierte un hallazgo puntual en una lista acotada de lo que hay que revisar y recalcular.
- **Concepciones erróneas:** Creer que solo cambia la fila Bronze. · Corregir editando la versión ya publicada.
- **Comprobación en el simulador:** Elija «Registro Bronze», R01, y cambie al sentido «Impacto».
- **Evidencia visible:** `lineage:catalog`, `lineage:status` · **Oculta con candado:** `lineage:trace`, `lineage:relations`, `lineage:reconcile`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Para explicar por qué R03 no aparece en Gold, ¿basta el linaje de tabla o hace falta otro tipo de linaje?

- **Id:** `q13-3`
- **Objetivo:** Distinguir el linaje de tabla, de columna, de registro, de ejecución y de versión según la pregunta que responden.
- **Contexto:** Una analista pregunta por qué T002 aparece una sola vez en Gold si hay dos registros con esa transacción.
- **Respuesta:** Hace falta el linaje de registro: el de tabla solo dice que bronze.ventas_raw alimenta a silver.ventas. El de registro muestra que R03 es duplicado de R02 (relación duplicado de, N:1) y por eso no contribuye a Gold. Cada tipo responde una pregunta distinta: tabla (qué datasets), columna (qué columnas), registro (qué filas), ejecución (qué corrida) y versión (qué versión).
- **Por qué:** Elegir el tipo de linaje equivocado da una respuesta correcta pero inútil: la granularidad debe coincidir con la pregunta.
- **Concepciones erróneas:** Creer que un solo linaje sirve para todo. · Creer que el linaje de tabla explica por qué un registro concreto no está en Gold.
- **Comprobación en el simulador:** Observe la tabla de tipos de linaje y seleccione R03 en «Registro Bronze».
- **Evidencia visible:** `lineage:catalog`, `lineage:status` · **Oculta con candado:** `lineage:trace`, `lineage:relations`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Tras la retención, Silver@1 y Gold@1 ya no conservan su contenido. ¿El vínculo entre Bronze y Gold@1 sigue siendo confirmado?

- **Id:** `q13-4`
- **Objetivo:** Reconocer cuándo un vínculo de linaje es inferido y no confirmado, y no presentarlo como evidencia registrada.
- **Contexto:** La retención por capa purgó el contenido de las versiones anteriores; el manifiesto de cada versión se conserva.
- **Respuesta:** No: queda inferido. Sin el contenido de Silver@1 no hay evidencia de fila que una cada registro con la versión; el motor reconstruye el vínculo Bronze → Gold@1 a partir del manifiesto (registros contribuyentes) y lo marca como no confirmado. La interfaz debe decirlo: un vínculo inferido no se presenta como confirmado.
- **Por qué:** El manifiesto prueba qué registros contribuyeron, pero no por qué filas intermedias; esa diferencia es la que separa lo confirmado de lo inferido.
- **Concepciones erróneas:** Creer que la purga borra el linaje por completo. · Presentar un vínculo reconstruido como si fuese evidencia.
- **Comprobación en el simulador:** Abra la variante con versiones purgadas, elija «Versión», Gold@1, y alterne «solo vínculos confirmados».
- **Evidencia visible:** `lineage:catalog`, `lineage:status` · **Oculta con candado:** `lineage:trace`, `lineage:relations`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 14 · Gobernanza y seguridad

### Una analista está autorizada para leer ventas_por_ciudad en Gold. ¿Puede leer el correo de los clientes en Bronze?

- **Id:** `q14-1`
- **Objetivo:** Explicar por qué el acceso a una capa no concede acceso a las anteriores.
- **Contexto:** Una analista del rol Consumidor pide acceso al correo para «verificar» un cliente de ventas_detalle.
- **Respuesta:** No. El acceso a Gold no es acceso automático a Bronze: cada capa tiene su propia política y el Consumidor solo lee Gold. Además, el correo es un atributo restringido y la política sigue al atributo, también en las copias; en Bronze solo roles con autorización explícita lo ven completo y otros solo lo ven enmascarado.
- **Por qué:** La autorización se concede por capa y por atributo, no por «pertenecer» a la plataforma. Que un dato derive de otro no le hereda el permiso de leer el origen.
- **Concepciones erróneas:** Creer que quien lee Gold puede leer el origen porque «es el mismo dato». · Creer que el acceso se concede una vez para toda la plataforma.
- **Comprobación en el simulador:** Seleccione el rol Consumidor y lea su fila en la tabla de acceso; compare con el Data Engineer.
- **Evidencia visible:** `gov:catalog`, `gov:classification` · **Oculta con candado:** `gov:matrix`, `gov:roledetail`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Qué atributos del cliente llegan a Silver y a Gold, y en qué forma?

- **Id:** `q14-2`
- **Objetivo:** Describir la minimización y la seudonimización simulada entre capas.
- **Contexto:** El CRM entrega código de cliente, correo y documento; los productos de Gold se consumen fuera del equipo de datos.
- **Respuesta:** Silver minimiza: descarta los atributos restringidos (correo y documento) y conserva el código de cliente como clave interna más un seudónimo determinista. Gold detalle expone solo el seudónimo, la ciudad, el importe y la fecha, y Gold agregado no expone clientes. La seudonimización es simulada (hash con una sal fija): reduce la exposición pero no es anonimización. Dentro de Silver el seudónimo no oculta al cliente, porque la fila conserva también su código.
- **Por qué:** Cada capa recibe solo lo que necesita para su función: quitar el dato en el origen de la derivación elimina el riesgo de que se copie más adelante.
- **Concepciones erróneas:** Creer que seudonimizar equivale a anonimizar. · Creer que Gold debe conservar todo lo que tiene Bronze.
- **Comprobación en el simulador:** Abra la sección de tratamiento por capa y siga el flujo del cliente C01 de Bronze a Gold.
- **Evidencia visible:** `gov:classification`, `gov:product-columns` · **Oculta con candado:** `gov:layers`, `gov:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El Data Engineer necesita depurar Bronze: ¿ve el correo completo? ¿Y si lo copia a un conjunto de pruebas?

- **Id:** `q14-3`
- **Objetivo:** Aplicar la regla de que la política sigue al atributo y no al lugar donde se copia.
- **Contexto:** Un ingeniero propone copiar el catálogo de clientes a un dataset de pruebas «para trabajar más rápido».
- **Respuesta:** En Bronze el Data Engineer ve el correo enmascarado (no el valor completo), con el motivo que registra la política. Una copia no elimina la política: email sigue siendo restringido allí donde exista una copia, así que el conjunto de pruebas necesita la misma autorización y el mismo tratamiento. Copiar el dato no es un modo de saltarse el control.
- **Por qué:** La clasificación es una propiedad del atributo. Si dependiera del dataset, bastaría con copiar para dejar de proteger.
- **Concepciones erróneas:** Creer que un dataset de pruebas no necesita controles. · Creer que el rol técnico más alto lo ve todo sin enmascarar.
- **Comprobación en el simulador:** Elija el rol Data Engineer y lea la decisión y el motivo para las columnas email y documento de bronze.clientes_raw.
- **Evidencia visible:** `gov:catalog`, `gov:classification` · **Oculta con candado:** `gov:roledetail`, `gov:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Un producto se configura para exponer la columna email a sus consumidores. ¿Qué ocurre al publicarlo y qué ve el consumidor?

- **Id:** `q14-4`
- **Objetivo:** Predecir el efecto de la condición de clasificación en la compuerta gold→consumo y sobre la versión vigente.
- **Contexto:** Se reprocesa el producto ventas_detalle con la columna email añadida por error de configuración.
- **Respuesta:** La compuerta gold→consumo bloquea la publicación porque una columna restringida supera la clasificación autorizada para los consumidores. El candidato queda bloqueado, la versión vigente anterior sigue publicada y ningún consumidor recibe el atributo. Se recupera quitando email de las columnas del producto y reintentando.
- **Por qué:** La condición de clasificación es bloqueante: una exposición no se resuelve con una advertencia. La publicación atómica garantiza que el error no llegue a los consumidores.
- **Concepciones erróneas:** Creer que se publica con una advertencia. · Creer que el candidato bloqueado reemplaza igualmente a la versión vigente.
- **Comprobación en el simulador:** Abra la variante I18 y lea la decisión de la compuerta y el estado de las versiones de ventas_detalle.
- **Evidencia visible:** `gov:product-columns`, `gov:classification` · **Oculta con candado:** `gov:exposure`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### La retención de Bronze elimina los atributos restringidos tras N versiones. ¿Eso borra la evidencia de lo que llegó o cambia los totales?

- **Id:** `q14-5`
- **Objetivo:** Justificar que la retención es una decisión de gobernanza registrada y no un borrado silencioso ni una inmutabilidad indefinida.
- **Contexto:** Una auditoría pide demostrar qué datos personales existieron y cuándo se eliminaron, y que las cifras publicadas no cambian.
- **Respuesta:** No borra la evidencia: la eliminación es una operación registrada con responsable, motivo e instante; la fila de Bronze conserva su identidad y el hash del payload original, y se eliminan solo los atributos restringidos. Silver y Gold no cambian de cifra. Es una decisión de gobernanza (cuánto conservar), no una inmutabilidad indefinida de los datos personales.
- **Por qué:** Conservar para siempre los datos personales aumenta el riesgo; borrarlos sin registro destruye la trazabilidad. La eliminación controlada equilibra ambas cosas.
- **Concepciones erróneas:** Creer que Bronze debe conservar el payload completo para siempre. · Creer que eliminar atributos cambia las cifras ya publicadas.
- **Comprobación en el simulador:** Abra la variante con la retención aplicada y lea las acciones registradas y el total de Gold.
- **Evidencia visible:** `gov:catalog`, `gov:classification` · **Oculta con candado:** `gov:retention`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### ¿Por qué el código de cliente C01 es interno si el correo del mismo cliente es restringido?

- **Id:** `q14-6`
- **Objetivo:** Reconocer que la clasificación del escenario es una decisión de gobernanza y no un principio general.
- **Contexto:** Un revisor pregunta por qué el mismo cliente tiene un atributo interno y otro restringido.
- **Respuesta:** Es una decisión del escenario: el código C01 es un identificador opaco ficticio que no identifica a una persona por sí solo, mientras que el correo y el documento sí. No es un principio general: si el código fuese un número de documento real, el Data Owner lo clasificaría como restringido. La clasificación se decide por atributo y se revisa cuando cambia su contexto.
- **Por qué:** Clasificar es evaluar el riesgo de identificar a una persona; el mismo nombre de columna puede tener un riesgo distinto según su contenido.
- **Concepciones erróneas:** Creer que todo identificador es restringido por definición. · Creer que la clasificación del escenario aplica a cualquier organización.
- **Comprobación en el simulador:** Lea la tabla de clasificación y la nota del escenario sobre cliente.
- **Evidencia visible:** `gov:catalog`, `gov:product-columns` · **Oculta con candado:** `gov:layers`, `gov:matrix`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 15 · Observabilidad y resiliencia

### La escritura de Gold falla al publicar la versión nueva (I12). ¿Qué versión ven los consumidores y qué hace el reintento?

- **Id:** `q15-1`
- **Objetivo:** Predecir el efecto de un fallo de publicación sobre la versión vigente y describir cómo el reintento reanuda desde un checkpoint.
- **Contexto:** El reproceso v2 calcula el candidato de Gold sin errores, pero la escritura atómica falla justo al publicar.
- **Respuesta:** Los consumidores siguen viendo la versión vigente anterior (@1, 280.000): la publicación es atómica, así que el candidato fallido no reemplaza a nada. La ejecución queda «fallida» y el candidato, en estado fallido. El reintento no recalcula Silver: reanuda desde el checkpoint válido de Silver y publica el candidato como una versión nueva (@3, 400.000), porque el candidato fallido consumió el número @2.
- **Por qué:** La publicación atómica separa calcular de publicar: un fallo al escribir deja intacto lo que ya estaba publicado, y los checkpoints evitan rehacer lo que ya terminó bien.
- **Concepciones erróneas:** Creer que un fallo deja a medias la versión publicada. · Creer que el reintento reproceso todo desde cero. · Creer que el número de versión del candidato fallido se reutiliza.
- **Comprobación en el simulador:** Con I12 inyectado, lea el impacto en la publicación; luego observe la recuperación y los checkpoints.
- **Evidencia visible:** `obs:incident`, `obs:checkpoints`, `obs:metrics` · **Oculta con candado:** `obs:publication`, `obs:state`, `obs:recovery`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Falla la escritura de Silver (I11). ¿Se ve afectada la publicación vigente y desde dónde se reanuda?

- **Id:** `q15-2`
- **Objetivo:** Distinguir qué permanece intacto y desde qué checkpoint se reanuda cuando falla una capa intermedia.
- **Contexto:** El reproceso v2 limpia y valida los registros, pero la escritura de la versión de Silver falla.
- **Respuesta:** No: el Silver anterior y la publicación vigente no cambian, porque nada llegó a Gold ni se publicó. La ejecución queda fallida con el checkpoint de Bronze válido, y el reintento reanuda desde Bronze (la capa que sí terminó). En I12, en cambio, ya existe el checkpoint de Silver y el reintento reanuda desde él, sin recalcular Silver.
- **Por qué:** Cada capa deja un checkpoint al terminar; el reintento reanuda desde el último válido, así que dónde falla decide cuánto se rehace.
- **Concepciones erróneas:** Creer que el fallo de Silver deja Gold a medias. · Creer que siempre se reanuda desde la misma capa.
- **Comprobación en el simulador:** Inyecte I11 y compare con I12: lea la consecuencia y los checkpoints disponibles.
- **Evidencia visible:** `obs:incident`, `obs:checkpoints` · **Oculta con candado:** `obs:publication`, `obs:state`, `obs:recovery`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Se pierde o es inconsistente el checkpoint antes de un reintento (I13). ¿Qué hace el pipeline y qué cifra publica?

- **Id:** `q15-3`
- **Objetivo:** Explicar por qué descartar un checkpoint dudoso y reprocesar desde Bronze da el mismo resultado.
- **Contexto:** Antes del reintento tras el fallo de publicación, el registro del checkpoint desaparece.
- **Respuesta:** Descarta el checkpoint (operación «checkpoint descartado») y reprocesa desde Bronze, que es append-only y sigue íntegro. Como la ingesta es idempotente y las reglas son las mismas, el resultado es el mismo que habría dado el reintento con checkpoint: se publica la versión nueva con 400.000. Un checkpoint no es una fuente de verdad, solo un atajo.
- **Por qué:** Bronze es la única base de reproducción confiable; los checkpoints aceleran, no sustituyen. Que el reproceso dé la misma cifra es la prueba de la idempotencia.
- **Concepciones erróneas:** Creer que sin checkpoint no se puede recuperar. · Creer que reprocesar desde Bronze cambia la cifra.
- **Comprobación en el simulador:** Inyecte I13: lea la primera operación del reintento y la cifra publicada.
- **Evidencia visible:** `obs:incident`, `obs:checkpoints`, `obs:metrics` · **Oculta con candado:** `obs:state`, `obs:publication`, `obs:recovery`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El motor registra un duplicado de negocio entre lotes como advertencia y la ejecución se publica. ¿Por qué no es un fallo y por qué importa?

- **Id:** `q15-4`
- **Objetivo:** Diferenciar una advertencia (evidencia que no cambia el resultado) de un incidente que sí cambia la ejecución.
- **Contexto:** Con la escritura append y sin idempotencia, la reentrega de EV-0009 se cuenta dos veces.
- **Respuesta:** Es una advertencia (severity «warning»): deja evidencia de que un registro del lote nuevo repite la clave de negocio de la base, pero no cambia el resultado ni la decisión de la compuerta, así que la ejecución se publica. Importa porque la cifra publicada (440.000) es incorrecta y solo esa advertencia la delata: una advertencia ignorada puede ser un error sin detectar.
- **Por qué:** No toda señal detiene el pipeline: las advertencias informan y los incidentes cambian el resultado. Ambas deben registrarse y alguien debe revisar las advertencias.
- **Concepciones erróneas:** Creer que una advertencia es un incidente que detiene la ejecución. · Creer que una ejecución publicada es una ejecución correcta.
- **Comprobación en el simulador:** Abra la variante sin protecciones de idempotencia y lea cómo se clasifica cada registro de la ejecución.
- **Evidencia visible:** `obs:incident`, `obs:metrics` · **Oculta con candado:** `obs:severity`, `obs:state`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Una ejecución falla antes de producir resultado. ¿Por qué el panel muestra «no disponible» en aceptados y total en lugar de 0?

- **Id:** `q15-5`
- **Objetivo:** Justificar que una métrica de una ejecución fallida o bloqueada no se representa como cero.
- **Contexto:** Un operador ve el tablero de una ejecución que falló al escribir Silver y pregunta por qué no dice «0».
- **Respuesta:** Porque cero es un valor: diría «hubo cero ventas aceptadas». La ejecución no produjo resultado, así que el valor no existe y se muestra «no disponible» con su motivo. Las medidas reales del lago (recepciones, ejecuciones fallidas, checkpoints) sí se muestran porque ocurrieron.
- **Por qué:** Confundir «sin dato» con «cero» lleva a decisiones equivocadas; el motor lo representa como nulo con motivo y la interfaz respeta esa distinción.
- **Concepciones erróneas:** Creer que una ejecución fallida produce métricas en cero. · Creer que una estimación pedagógica es una medida real.
- **Comprobación en el simulador:** Inyecte I11 o I12 y compare los indicadores de la ejecución (recibidos, aceptados, total) con los del lago (recepciones, ejecuciones fallidas, checkpoints).
- **Evidencia visible:** `obs:incident`, `obs:checkpoints`, `obs:metrics` · **Oculta con candado:** `obs:state`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### El productor renombra cliente a client_id sin versionar el contrato (I09). ¿Qué ocurre con las entregas y con la publicación?

- **Id:** `q15-6`
- **Objetivo:** Predecir la consecuencia de un contrato incompatible en la ingestión sobre la cobertura y la rotulación de la publicación.
- **Contexto:** Las entregas del comercio electrónico llegan con un campo no declarado y sin cliente.
- **Respuesta:** El contrato ingest→bronze rechaza las entregas incompatibles (rechazo técnico) y registra la recepción; no se persiste nada de ellas. Es una decisión del escenario: el registro de recepciones guarda el evento y el motivo, pero no el contenido rechazado, que la fuente debe reenviar. Con lo que sí llegó se publica una versión rotulada INCOMPLETA, con la cobertura de fuentes a la vista. La recuperación es alias o migración del contrato y reentrega de los eventos rechazados.
- **Por qué:** Rechazar en la frontera protege a Bronze, pero lo que no llega deja un producto parcial: debe rotularse incompleto en vez de presentarse como completo.
- **Concepciones erróneas:** Creer que Bronze guarda lo incompatible «por si acaso». · Creer que una publicación parcial es indistinguible de una completa.
- **Comprobación en el simulador:** Inyecte I09 y lea la consecuencia, la evidencia y la cobertura.
- **Evidencia visible:** `obs:incident` · **Oculta con candado:** `obs:state`, `obs:publication`, `obs:recovery`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 16 · Laboratorio experimental

### Pidió 0,10 de registros inválidos con solo 8 registros. ¿Qué proporción de inválidos hubo en realidad y por qué no es 0,10?

- **Id:** `q16-1`
- **Objetivo:** Distinguir el valor solicitado, el aceptado y el efectivo de un parámetro de proporción sobre una población pequeña.
- **Contexto:** Un colega afirma que su experimento tuvo exactamente 10 % de inválidos porque así lo configuró.
- **Respuesta:** Hubo 1 registro inválido de 8, es decir 12,5 %. El valor solicitado y el aceptado son 0,10, pero el efectivo se mide sobre lo entregado: una proporción se redondea a un número entero de registros.
- **Por qué:** Lo configurado es una intención; lo que cuenta para interpretar un resultado es lo que de verdad se entregó, que se mide y se muestra aparte.
- **Concepciones erróneas:** Creer que lo configurado es lo que ocurrió. · Creer que el sistema alteró la proporción para favorecer un resultado.
- **Comprobación en el simulador:** Ponga registros = 8 y proporción de inválidos = 0,1, registre una hipótesis, ejecute y lea la tabla «Solicitado, aceptado y efectivo».
- **Evidencia visible:** `lab:params`, `lab:data` · **Oculta con candado:** `lab:result`, `lab:gate`, `lab:comparison`, `lab:strategies`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Con los mismos datos, la política reject-affected publica un total y block-all no publica ninguno. ¿Qué explica la diferencia y qué ocurre con las filas válidas?

- **Id:** `q16-2`
- **Objetivo:** Interpretar el efecto de una política de promoción sobre los mismos datos usando la comparación de estrategias.
- **Contexto:** Se debate si es mejor publicar lo que pasa o detener todo cuando un registro incumple una regla bloqueante.
- **Respuesta:** Con reject-affected se excluyen solo los registros afectados y las filas válidas avanzan y se publican. Con block-all una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada y el total no está disponible (no es 0).
- **Por qué:** La política decide la unidad de decisión (el registro o el conjunto): publicar menos con certeza o no publicar nada, según el costo de un dato incorrecto frente a uno ausente.
- **Concepciones erróneas:** Creer que block-all publica un total de 0. · Creer que reject-affected publica también los registros inválidos.
- **Comprobación en el simulador:** Cargue el preset «Escenario base v1», registre la hipótesis, ejecute y compare «Política de promoción» sobre los mismos datos.
- **Evidencia visible:** `lab:params`, `lab:data` · **Oculta con candado:** `lab:result`, `lab:gate`, `lab:comparison`, `lab:strategies`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### Su hipótesis predijo el total publicado, pero la referencia independiente y el motor coinciden entre sí y difieren de usted. ¿Qué conclusión es razonable?

- **Id:** `q16-3`
- **Objetivo:** Usar una referencia independiente para distinguir un error de la predicción de un error del motor.
- **Contexto:** Dos implementaciones distintas calculan la misma cifra; la persona que experimenta cree que ambas se equivocan.
- **Respuesta:** Que probablemente la predicción omitió una regla (duplicados, referencias o publicación incompleta): dos cálculos independientes que coinciden son evidencia fuerte de que la cifra es correcta para esos parámetros.
- **Por qué:** La coincidencia de dos implementaciones independientes reduce la probabilidad de un error común; la hipótesis es la que debe revisarse, rastreando qué paso (capa) quitó filas.
- **Concepciones erróneas:** Creer que si el resultado difiere de la hipótesis el motor tiene un error. · Creer que la referencia es una copia del motor.
- **Comprobación en el simulador:** Ejecute un experimento con defectos (preset «Datos con defectos»), compare la hipótesis y lea la línea de la referencia independiente.
- **Evidencia visible:** `lab:params`, `lab:data` · **Oculta con candado:** `lab:result`, `lab:gate`, `lab:comparison`, `lab:strategies`, `diagram:reasons`, `diagram:gates`, `narrative:result`, `narrative:rule`, `narrative:evidence`, `narrative:advance`, `record:rules`, `metrics:gates`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

