# Banco de preguntas · Carga completa, carga incremental y CDC

Generado desde `content/chapters/*.ts`. No lo edite a mano: regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`.

Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas.

Total: 58 preguntas (66 claves de elemento).

## q1-1 · capítulo 1

**Objetivo:** Predecir el estado de los tres destinos y cuantificar la divergencia respecto del origen confirmado.

**Contexto:** Las tres estrategias copian la misma tabla de ventas, con inserciones, actualizaciones y una eliminación. Antes de reproducir, estime el total de cada destino.

**Pregunta:** Al mismo corte, ¿cuál de las tres estrategias deja un destino distinto del origen y por cuántos COP?

**Respuesta:** La incremental por marca temporal: deja 6 filas y 365.000 COP frente a 5 filas y 290.000 COP del origen, una divergencia de +75.000 COP (clave T003, categoría «sobra en destino»). La carga completa (5 filas, 290.000 COP) y CDC (5 filas, 290.000 COP) coinciden con el origen.

**Por qué:** La divergencia se mide contra un estado esperado independiente del motor. La carga completa y CDC reflejan la eliminación; la consulta incremental no, y el destino conserva una fila que el origen ya no tiene.

**Cómo comprobarlo:** Lleve la reproducción al final y compare las tres tablas del Comparador de estrategias.

**Evidencia:** `compare:tables`, `metrics:volume`

**Oculta bajo el candado:** `compare:divergence`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q1-2 · capítulo 1

**Objetivo:** Explicar por qué una consulta por cursor no ve una eliminación física y qué fuente sí la registra.

**Contexto:** La consulta incremental lee las filas cuya marca temporal supera al último valor leído. Una de las filas del origen se eliminó con un DELETE.

**Pregunta:** ¿Por qué la carga incremental no retira T003 del destino aunque su consulta se ejecute sin errores?

**Respuesta:** Un DELETE físico quita la fila: no queda ninguna fila con marca temporal que una consulta por cursor simple pueda devolver, así que ese mecanismo no se entera. El log sí conserva el borrado (posición 8, con la imagen anterior de la fila), y el mecanismo que aquí se modela lo lee y retira la clave del destino.

**Por qué:** La consulta por cursor observa el estado actual de la tabla, no los cambios. Una eliminación solo se propaga si hay una fuente que registre el cambio (el log, un trigger o una tabla de borrados).

**Cómo comprobarlo:** Avance hasta la operación del DELETE y observe qué lee la consulta siguiente; luego mire el log.

**Evidencia:** `compare:tables`, `diagram:log`

**Oculta bajo el candado:** `narrative:why`, `compare:divergence`, `recon:verdict`, `log:outcome`, `chapter:conclusion`, `chapter:limitations`

## q1-3 · capítulo 1

**Objetivo:** Comparar el volumen transferido por cada estrategia y relacionarlo con su mecanismo.

**Contexto:** El costo de una extracción depende de lo que lee. Compare el volumen de cada estrategia al terminar.

**Pregunta:** ¿Cuántas filas lee cada estrategia de la tabla de origen y qué lee CDC en su lugar?

**Respuesta:** La carga completa lee 5 filas (una vez, el estado completo al corte), la incremental 8 (la carga inicial y las filas que superaron cada watermark) y CDC 4: lee la tabla una sola vez (el snapshot inicial) y después solo el log, que entrega 9 eventos de cambio.

**Por qué:** El volumen no es lo único que importa: la incremental lee menos que la carga completa en cada ciclo, pero a cambio no ve las eliminaciones; tras el snapshot inicial, CDC solo lee el log y ve los cambios confirmados que este registra.

**Cómo comprobarlo:** Lleve la reproducción al final y lea las filas leídas de cada estrategia en el panel de métricas.

**Evidencia:** `metrics:volume`, `metrics:events`

**Oculta bajo el candado:** `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q2-1 · capítulo 2

**Objetivo:** Predecir cuándo cambia el estado confirmado del origen ante una transacción de dos sentencias.

**Contexto:** La transacción C104 ejecuta un UPDATE y un INSERT con un segundo de diferencia. Antes de avanzar, decida cuándo cambia la tabla confirmada.

**Pregunta:** C104 actualiza T001 e inserta T009 en una sola transacción. ¿En qué momento pasan a ser visibles esos dos cambios en el estado confirmado?

**Respuesta:** Ambos cambios se hacen visibles a la vez, al terminar la transacción (posición 13 del log): hasta entonces las dos sentencias están en el log, pero la tabla confirmada no cambia. Al terminar, el total confirmado pasa de 240.000 a 290.000 COP (+50.000).

**Por qué:** La unidad de visibilidad es la transacción, no la sentencia: nadie puede ver el UPDATE sin el INSERT.

**Cómo comprobarlo:** Avance una operación a la vez durante C104 y observe la tabla de origen y el log.

**Evidencia:** `source:table`, `source:statements`, `diagram:log`

**Oculta bajo el candado:** `op:outcome`, `log:outcome`, `narrative:why`, `narrative:next`, `transactions:outcome`, `transactions:effect`, `chapter:conclusion`, `chapter:limitations`

## q2-2 · capítulo 2

**Objetivo:** Distinguir lo escrito en el log de lo confirmado ante una transacción abortada.

**Contexto:** La variante con A201 intercala una transacción entre C102 y C103. Observe qué le ocurre al estado confirmado.

**Pregunta:** A201 cambia T007 de 55.000 a 99.000 y termina mal. ¿Qué valor tiene T007 en el estado confirmado y qué consta de A201 en el log?

**Respuesta:** T007 conserva 55.000: A201 se descarta con ROLLBACK (posición 9) y el total confirmado no cambia (0). Sus sentencias sí constan en el log, seguidas del registro de ROLLBACK: un lector del log debe esperar el desenlace antes de actuar.

**Por qué:** El log registra lo que se intentó; el estado confirmado, lo que se consolidó. Un conector que emita sentencias sin esperar el COMMIT propagaría un cambio que nunca existió.

**Cómo comprobarlo:** Elija la variante «Con A201», avance hasta el final de A201 y compare la tabla de origen con el log.

**Evidencia:** `source:table`, `source:statements`

**Oculta bajo el candado:** `op:outcome`, `log:outcome`, `narrative:why`, `transactions:outcome`, `transactions:effect`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q2-3 · capítulo 2

**Objetivo:** Reconocer que una eliminación desaparece de la tabla pero permanece en el log con su imagen anterior.

**Contexto:** La transacción C103 elimina una fila del origen. Observe las dos fuentes de verdad: la tabla y el registro de transacciones.

**Pregunta:** ¿Qué queda del DELETE de T003 una vez confirmado: en la tabla y en el log?

**Respuesta:** La fila ya no está en la tabla confirmada, pero el log conserva el registro DELETE (posición 8) con la imagen anterior (75.000 COP). Esa huella es lo único que permite a CDC propagar la eliminación.

**Por qué:** La tabla describe el estado; el log describe los cambios. Una eliminación solo es observable en el segundo.

**Cómo comprobarlo:** Avance hasta el COMMIT de C103 y compare la tabla de origen con el registro DELETE del log.

**Evidencia:** `source:table`, `diagram:log`

**Oculta bajo el candado:** `narrative:why`, `op:outcome`, `log:outcome`, `transactions:outcome`, `transactions:effect`, `chapter:conclusion`, `chapter:limitations`

## q3-1 · capítulo 3

**Objetivo:** Predecir el destino de una carga con append que no reemplaza lo anterior.

**Contexto:** Se hacen dos cargas completas, a los 500 ms y al corte, y la segunda se añade a la tabla ya cargada. Antes de reproducir, estime las filas y las claves repetidas.

**Pregunta:** Con la carga que añade el snapshot (append), ¿cuántas filas tiene el destino tras la segunda carga y qué claves están repetidas?

**Respuesta:** El destino queda con 10 filas y 600.000 COP, frente a 6 filas y 320.000 COP del origen (+280.000 COP). Las claves T001, T002, T007 aparecen dos veces y T003 sigue presente aunque se eliminó en el origen.

**Por qué:** Append no reemplaza lo anterior: la segunda carga se suma a la primera. Cada clave que ya existía se repite y la que desapareció del origen no se retira.

**Cómo comprobarlo:** Elija la variante de append y lleve la reproducción hasta el final; cuente las filas de la tabla publicada.

**Evidencia:** `fullload:tables`, `compare:tables`, `metrics:volume`

**Oculta bajo el candado:** `fullload:status`, `narrative:what`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q3-2 · capítulo 3

**Objetivo:** Observar qué ve un lector durante una carga no atómica y explicar por qué la publicación debe ser un solo paso.

**Contexto:** La segunda carga vacía la tabla publicada y luego inserta las filas una a una, cada una con su propio commit. Observe la tabla publicada operación a operación.

**Pregunta:** Con vaciar e insertar, ¿qué contiene la tabla publicada justo después de la operación de vaciado y a mitad de la segunda carga?

**Respuesta:** Tras el vaciado la tabla publicada tiene cero filas y después va ganando una fila por inserción: durante toda la carga cualquier consulta ve un estado intermedio (vacío, luego parcial). Con reemplazo atómico la tabla publicada conserva la carga anterior hasta el intercambio.

**Por qué:** La visibilidad de cada paso es lo que distingue las formas de escribir: la que publica fila a fila expone estados que nunca existieron en el origen.

**Cómo comprobarlo:** En la variante de fallo siga la reproducción desde el final de la primera carga y mire la tabla publicada tras cada inserción.

**Evidencia:** `fullload:tables`

**Oculta bajo el candado:** `fullload:status`, `narrative:what`, `narrative:why`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `chapter:conclusion`, `chapter:limitations`

## q3-3 · capítulo 3

**Objetivo:** Predecir el destino tras un fallo a mitad de la carga con cada forma de escribir (incidente 20).

**Contexto:** La segunda carga falla tras leer 5 filas. Compare las dos tablas publicadas antes de reproducir.

**Pregunta:** La segunda carga falla tras leer 5 de 6 filas. ¿Qué queda publicado con vaciar e insertar y qué con reemplazo atómico?

**Respuesta:** Con vaciar e insertar quedan 5 filas y 290.000 COP: T010 no llegó a insertarse (−30.000 COP) y nadie lo avisó. Con reemplazo atómico se descarta la tabla temporal y el destino conserva la primera carga: 4 filas y 280.000 COP (−40.000 COP), coherente pero antigua.

**Por qué:** El reemplazo atómico no evita el fallo, evita publicarlo: el destino sigue siendo un estado que existió completo. Vaciar e insertar publica el estado parcial.

**Cómo comprobarlo:** Elija la variante del fallo y avance hasta la operación de fallo; compare la tabla publicada de las dos estrategias.

**Evidencia:** `fullload:tables`, `compare:tables`

**Oculta bajo el candado:** `fullload:status`, `narrative:what`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `diagram:divergence`, `chapter:conclusion`, `chapter:limitations`

## q4-1 · capítulo 4

**Objetivo:** Predecir qué filas lee una consulta con watermark y cómo avanza el watermark.

**Contexto:** La primera consulta (watermark nulo) carga toda la tabla. Después de que C101 confirma, se ejecuta la segunda consulta.

**Pregunta:** En la segunda consulta incremental, ¿cuántas filas lee, cuáles y cuál es el watermark después?

**Respuesta:** Lee 1 fila (T008) porque es la única con marca mayor que el watermark 7.000; el watermark pasa a 10.000, el mayor valor leído. La carga inicial leyó 4 filas.

**Por qué:** El watermark avanza al mayor cursor leído; la consulta siguiente solo ve lo que lo supere. Por eso lee pocas filas, pero todo depende de que ninguna fila nueva reciba una marca menor o igual.

**Cómo comprobarlo:** Elija la variante base, avance hasta la segunda consulta y lea el watermark antes y después.

**Evidencia:** `incremental:queries`, `incremental:strip`

**Oculta bajo el candado:** `incremental:verdict`, `narrative:why`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `chapter:conclusion`, `chapter:limitations`

## q4-2 · capítulo 4

**Objetivo:** Explicar por qué un empate con el watermark pierde una fila y comparar el costo de las dos soluciones.

**Contexto:** T008 y T010 se confirman con la misma marca (10.000 ms). La consulta estricta exige marca > watermark.

**Pregunta:** Dos confirmaciones reciben la misma marca temporal (marca truncada a 1.000 ms). ¿Qué fila no llega al destino con la comparación estricta y qué resuelve la comparación inclusiva o el cursor compuesto?

**Respuesta:** No llega T010: tras leer T008 el watermark es 10.000 y T010 tiene la misma marca, que no es mayor (−30.000 COP). La comparación inclusiva la relee (16 filas leídas contra 9) y el cursor compuesto la ordena después de T008 y la lee (10 filas).

**Por qué:** Con marca de baja resolución el orden entre filas empatadas es indeterminado para un cursor simple. Solapar (>=) lo arregla releyendo; ordenar por (marca, clave) lo arregla sin releer.

**Cómo comprobarlo:** Elija la variante de marcas iguales y compare la fila T010 en las tres tarjetas; después compare las filas leídas.

**Evidencia:** `incremental:queries`, `incremental:strip`

**Oculta bajo el candado:** `incremental:verdict`, `narrative:why`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `chapter:conclusion`, `chapter:limitations`

## q4-3 · capítulo 4

**Objetivo:** Predecir el efecto de una marca temporal no actualizada y de un cursor independiente de la aplicación (incidente 4).

**Contexto:** C102 cambia T002 de 50.000 a 65.000, pero la aplicación no actualiza updated_at en esa transacción.

**Pregunta:** La aplicación no actualiza updated_at en C102. ¿Qué pasa con la modificación de T002 con un cursor por marca temporal y con uno por secuencia?

**Respuesta:** Con el cursor temporal el destino conserva 50.000 en T002 (−15.000 COP): su marca no cambió, quedó por debajo del watermark y no se extrajo. Con el cursor por secuencia converge (0 COP) porque change_seq se asigna a cada sentencia.

**Por qué:** Un cursor temporal confía en que la aplicación escriba la marca; uno por secuencia la asigna el origen y no depende de ella.

**Cómo comprobarlo:** Elija la variante de la marca sin actualizar y compare T002 en las dos tarjetas.

**Evidencia:** `incremental:queries`, `incremental:strip`

**Oculta bajo el candado:** `incremental:verdict`, `narrative:why`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `chapter:conclusion`, `chapter:limitations`

## q4-4 · capítulo 4

**Objetivo:** Explicar por qué una transacción larga queda por debajo del watermark y qué la recupera.

**Contexto:** La marca la fija la sentencia, no el COMMIT: cuando L001 confirma, el watermark ya superó a su marca.

**Pregunta:** L001 modifica T007 a los 5.000 ms y confirma a los 45.000 ms. ¿Se extrae esa modificación con el watermark del mayor valor leído, con una ventana de 40.000 ms y con el cursor compuesto?

**Respuesta:** Con el mayor valor leído como watermark no se extrae (−3.000 COP). La ventana de 40.000 ms la recupera (0 COP) a costa de 31 filas leídas contra 9; el cursor compuesto no la recupera (−3.000 COP).

**Por qué:** La visibilidad de una fila empieza en el COMMIT, pero su cursor es anterior: ningún cursor de la tabla conoce esa diferencia. Releer hacia atrás (con costo) o capturar por el log la cierra; un trigger con tabla de cambios leída por secuencia tampoco la cierra, porque la secuencia se asigna al escribir y no al confirmar.

**Cómo comprobarlo:** Elija la variante de la transacción larga, avance hasta la confirmación de L001 y mire la fila T007 respecto de la línea del watermark.

**Evidencia:** `incremental:queries`, `incremental:strip`

**Oculta bajo el candado:** `incremental:verdict`, `narrative:why`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `chapter:conclusion`, `chapter:limitations`

## q5-1 · capítulo 5

**Objetivo:** Predecir qué mecanismos capturan una eliminación física y explicar por qué.

**Contexto:** Los tres mecanismos observan el mismo origen. C103 ejecuta un DELETE físico y confirma.

**Pregunta:** La transacción C103 elimina T003 con un DELETE confirmado. ¿Qué mecanismos lo propagan al destino y cuál no?

**Respuesta:** El polling no lo propaga: el destino conserva T003 (75.000 COP, +75.000 COP de diferencia) porque ninguna consulta devuelve una fila que ya no existe. Los triggers lo capturan (el trigger registra el DELETE en la tabla de cambios) y el log lo emite como evento de borrado; ambos retiran la clave.

**Por qué:** Para enterarse de una eliminación hace falta una fuente que registre el cambio, no el estado: una tabla de cambios o el log. Un cursor sobre la tabla solo ve filas que existen.

**Cómo comprobarlo:** Avance hasta después del DELETE y compare la fila de C103 en la matriz de captura y la tabla del destino de cada mecanismo.

**Evidencia:** `mechanisms:sources`, `compare:tables`

**Oculta bajo el candado:** `mechanisms:capture`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q5-2 · capítulo 5

**Objetivo:** Distinguir cómo cada mecanismo trata una transacción abortada y sus sentencias.

**Contexto:** La transacción abortada ejecutó una sentencia que quedó escrita en el log y disparó el trigger antes del ROLLBACK.

**Pregunta:** A201 cambia T007 y termina en ROLLBACK. ¿Qué huella deja en el polling, en los triggers y en el log?

**Respuesta:** Ninguna llega al destino. En el polling la tabla confirmada no cambió: no hay nada que leer. En los triggers la fila de la tabla de cambios pertenece a la transacción y el ROLLBACK la descarta. En el log la sentencia consta y el conector la retiene hasta leer el ROLLBACK, momento en que la descarta (1 cambio descartado).

**Por qué:** Que ningún destino reciba el cambio no significa que el mecanismo trabaje igual: el log lee lo que se intentó y decide por el desenlace; el trigger y el cursor nunca ven lo no confirmado. Aun así, un trigger leído por secuencia puede perder una transacción larga que confirma tarde, porque la secuencia se asigna al escribir y no al confirmar.

**Cómo comprobarlo:** Avance hasta el ROLLBACK y mire la fila de la transacción abortada en la matriz de captura de cada mecanismo.

**Evidencia:** `mechanisms:sources`, `source:statements`, `diagram:log`

**Oculta bajo el candado:** `mechanisms:capture`, `narrative:what`, `op:outcome`, `log:outcome`, `compare:divergence`, `recon:verdict`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q5-3 · capítulo 5

**Objetivo:** Comparar el costo en el origen y el volumen de lectura de cada mecanismo.

**Contexto:** La captura no es gratis: cada mecanismo desplaza trabajo a un lugar distinto.

**Pregunta:** ¿Qué mecanismo agrega escrituras al origen y cuántas, y cuántas filas lee cada uno de la tabla de origen?

**Respuesta:** Los triggers agregan 6 escrituras en el origen (una por sentencia, también la de A201). El polling lee 8 filas de la tabla (incluida la carga inicial), los triggers 9 (de la tabla de cambios, más la carga inicial) y el log 4 (el snapshot inicial de la tabla; después lee el log, no la tabla).

**Por qué:** El polling paga lecturas sobre la tabla de negocio; los triggers pagan escrituras en cada transacción; el log paga acceso y retención del registro que el motor ya escribe.

**Cómo comprobarlo:** Lleve la reproducción al final y compare las métricas de las tres tarjetas del capítulo.

**Evidencia:** `mechanisms:sources`, `metrics:volume`, `metrics:events`

**Oculta bajo el candado:** `mechanisms:capture`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q6-1 · capítulo 6

**Objetivo:** Distinguir una operación escrita en el log de una transacción confirmada y predecir cuándo el conector emite.

**Contexto:** A201 intenta cambiar T007 de 55.000 a 99.000. Sus registros están en el log entre los de C102 y C103.

**Pregunta:** En la variante «Con A201», la operación UPDATE de A201 está en la posición 8 del log y la transacción termina mal. ¿Cuántos eventos emite el conector por A201 y qué hace al leer la posición 9?

**Respuesta:** Ninguno (0 eventos): el conector lee el UPDATE de la posición 8 y lo retiene sin emitirlo; al leer el ROLLBACK de la posición 9 descarta lo retenido. Solo emite al leer el COMMIT de una transacción. El log de esta variante tiene 6 operaciones de datos pero el conector emitió 5 eventos.

**Por qué:** Estar en el log no hace confirmado un cambio: el log guarda operaciones; la transacción termina con COMMIT o ROLLBACK, y solo las confirmadas producen eventos.

**Cómo comprobarlo:** Elija la variante «Con A201», avance hasta la posición del ROLLBACK de A201 y observe qué hizo el conector con su UPDATE.

**Evidencia:** `log:records`

**Oculta bajo el candado:** `log:outcome`, `log:disposition`, `log:counts`, `op:outcome`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q6-2 · capítulo 6

**Objetivo:** Contar eventos a partir de las operaciones de datos de una transacción confirmada, sin restar posiciones.

**Contexto:** C104 actualiza T001 e inserta T009 en una sola transacción. Ocupa 4 posiciones consecutivas del log.

**Pregunta:** La transacción C104 ocupa las posiciones 10 a 13 del log. ¿Cuántos eventos emite el conector por C104 y por qué no es 13 − 10?

**Respuesta:** 2 eventos: uno por cada operación de datos (UPDATE T001 y INSERT T009). Las posiciones 10 a 13 son 4 registros, pero BEGIN y COMMIT son de control y no producen evento; además, por convención las posiciones del simulador son consecutivas y en un motor real son opacas.

**Por qué:** Los eventos se cuentan a partir de las operaciones confirmadas, no restando posiciones: la resta mezclaría registros de control, de otras transacciones y huecos de numeración.

**Cómo comprobarlo:** Avance hasta que el conector lea el COMMIT de C104 y cuente los registros de datos de la transacción y los eventos emitidos.

**Evidencia:** `log:records`

**Oculta bajo el candado:** `log:counts`, `log:disposition`, `log:outcome`, `op:outcome`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q6-3 · capítulo 6

**Objetivo:** Diferenciar la posición del log, el offset de la cola y el checkpoint como contadores distintos.

**Contexto:** El DELETE de T003 es el único registro de datos de C103. La cola y el consumidor llevan su propia numeración.

**Pregunta:** Tras confirmar C103 (DELETE de T003) y emitir su evento, ¿coinciden la posición del DELETE en el log, el offset de su evento y el checkpoint del consumidor?

**Respuesta:** No coinciden: el DELETE está en la posición 8 del log, su evento tiene el offset 7 y el checkpoint guarda (offset 7, commitLsn 9) con restartLsn 10.

**Por qué:** La posición numera registros del log (incluidos BEGIN y COMMIT); el offset numera eventos de la cola; el checkpoint guarda los dos para reanudar sin perder ni repetir.

**Cómo comprobarlo:** Avance hasta persistir el checkpoint del evento del DELETE y compare los tres valores en el Log Explorer.

**Evidencia:** `log:records`, `log:positions`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q6-4 · capítulo 6

**Objetivo:** Explicar por qué emitir una operación antes de conocer el desenlace de su transacción propaga un cambio que nunca existió.

**Contexto:** En esta variante el conector emite cada operación en cuanto la lee, sin esperar el COMMIT. A201 termina mal.

**Pregunta:** En la variante «Con A201, emitiendo sin esperar el COMMIT», ¿qué ocurre con el evento de A201 cuando el conector lee el ROLLBACK, y cómo termina T007 en el destino?

**Respuesta:** El evento ev-7 de A201 ya se emitió cuando llega el ROLLBACK (posición 9) y no se retira: el destino aplica el valor de la operación abortada. Al corte tiene 5 filas y 334.000 COP frente a 5 filas y 290.000 COP del origen (+44.000 COP).

**Por qué:** El desenlace de una transacción solo se conoce al final: quien emite antes de leer el COMMIT puede propagar cambios que el origen descartó, y el ROLLBACK posterior no deshace lo ya emitido.

**Cómo comprobarlo:** Elija la variante as-read, avance hasta el ROLLBACK de A201 y abra el Diagrama para ver el destino.

**Evidencia:** `log:records`, `diagram:tables`

**Oculta bajo el candado:** `log:disposition`, `log:counts`, `log:outcome`, `op:outcome`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q7-1 · capítulo 7

**Objetivo:** Determinar si una transición snapshot → log deja un hueco a partir del corte, del instante de lectura y del arranque del streaming.

**Contexto:** La lectura dura varios segundos y el origen confirma C102, C103 y C104 mientras tanto. El streaming arranca al terminar la lectura.

**Pregunta:** En la variante «Lectura fuzzy, streaming desde el final», T001 se lee a los 27.000 ms con 100.000 y C104 la actualiza y confirma en la posición 13, antes de que termine la lectura. ¿Llega ese cambio al destino? ¿Y la inserción de T009?

**Respuesta:** No llegan: hay un hueco. El streaming arranca en la posición 14, después de C104 (commit en la posición 13), así que el log no vuelve a entregarlo, y la fila de T001 se había leído antes del cambio. T009 no estaba cuando se eligieron las filas a leer. El destino queda con 4 filas y 240.000 COP frente a 5 filas y 290.000 COP del origen (−50.000 COP; falta en destino: T009; valor distinto: T001).

**Por qué:** Un cambio solo llega si está dentro de la fila leída o si el log lo entrega después del corte. Si el streaming arranca después del cambio y la fila ya estaba leída, no hay camino.

**Cómo comprobarlo:** Elija esa variante, avance hasta terminar la lectura y compare cada fila leída con las transacciones concurrentes.

**Evidencia:** `snapshot:cut`, `snapshot:rows`, `snapshot:concurrent`

**Oculta bajo el candado:** `snapshot:verdict`, `snapshot:mode`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q7-2 · capítulo 7

**Objetivo:** Distinguir un solapamiento absorbido por la versión de uno efectivo.

**Contexto:** El streaming arranca en la posición registrada al iniciar la lectura, así que repite cambios que algunas filas ya incluyen. El consumidor aplica con versión.

**Pregunta:** En la variante «Lectura fuzzy, streaming desde el inicio», T002 se lee a los 35.000 ms con 65.000 (ya incluye el UPDATE de C102, confirmado en la posición 6) y el log vuelve a entregar ese UPDATE. ¿Altera el destino ese solapamiento?

**Respuesta:** No: el solapamiento se absorbe. El evento repetido lleva la versión [6, 1], la misma que la fila ya aplicada, y el consumidor lo descarta (Descarta ev-5 (offset 5): versión (6,1) ya aplicada). Hay 2 solapamientos y todos se absorben; el destino coincide con el origen.

**Por qué:** El solapamiento es un duplicado potencial; solo es efectivo si el consumidor aplica el cambio dos veces. La versión por clave lo vuelve inocuo.

**Cómo comprobarlo:** Avance hasta que el consumidor reciba el evento repetido de T002 y lea su resultado en el inspector y en el historial.

**Evidencia:** `snapshot:cut`, `snapshot:rows`, `snapshot:concurrent`

**Oculta bajo el candado:** `snapshot:verdict`, `snapshot:mode`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q7-3 · capítulo 7

**Objetivo:** Reconocer que un solapamiento se vuelve duplicado efectivo cuando el consumidor no es idempotente.

**Contexto:** Mismo corte y mismas filas leídas que en la variante anterior; cambia solo la forma de aplicar los eventos.

**Pregunta:** Con la misma lectura fuzzy desde el inicio, pero aplicando con append (sin comparar versiones), ¿cuántas filas de T002 quedan en el destino y cuánto diverge el total?

**Respuesta:** T002 queda con 2 filas (la leída y la del evento repetido) y T001 con 2. El destino suma 455.000 COP frente a 290.000 del origen (+165.000 COP; duplicada: T001, T002).

**Por qué:** El mismo solapamiento es inocuo o dañino según el consumidor: la corrección de la transición depende del corte y de la idempotencia de la aplicación.

**Cómo comprobarlo:** Elija la variante «aplicada con append», avance hasta el final y mire el destino en el Diagrama.

**Evidencia:** `snapshot:cut`, `snapshot:rows`, `snapshot:concurrent`, `diagram:tables`

**Oculta bajo el candado:** `snapshot:verdict`, `snapshot:mode`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q7-4 · capítulo 7

**Objetivo:** Explicar por qué reanudar una lectura sin registrar un corte nuevo mezcla filas de instantes distintos.

**Contexto:** El snapshot se interrumpe tras leer dos filas; mientras tanto el origen confirma transacciones.

**Pregunta:** Tras interrumpirse el snapshot, ¿en qué difiere reiniciar con un corte nuevo de reanudar sin registrarlo, y qué filas divergen en el segundo caso?

**Respuesta:** Al reiniciar se registra un corte nuevo (posición 9) y se vuelve a leer todo: el destino coincide con el origen (5 filas, 290.000 COP). Al reanudar sin corte, las filas posteriores a la pausa se leen en otro instante que las anteriores y el streaming arranca en la posición 10: el destino tiene 4 filas y 255.000 COP frente a 5 filas y 290.000 COP del origen (−35.000 COP; falta en destino: T008; valor distinto: T002).

**Por qué:** Un snapshot solo es consistente si todas sus filas se ven en el mismo corte. Una interrupción rompe esa condición; reanudar sin registrar el corte nuevo oculta la rotura.

**Cómo comprobarlo:** Compare las dos variantes de interrupción: el corte vigente, el instante de las filas leídas tras la pausa y la reconciliación final.

**Evidencia:** `snapshot:cut`, `snapshot:rows`, `snapshot:concurrent`

**Oculta bajo el candado:** `snapshot:verdict`, `snapshot:mode`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q7-5 · capítulo 7

**Objetivo:** Reconocer que el log solo entrega cambios posteriores y que, sin snapshot, las filas preexistentes sin cambios no llegan al destino.

**Contexto:** El conector empieza a leer el log en la posición inicial y no copia la tabla. Algunas filas del origen ya existían y ningún cambio posterior las toca.

**Pregunta:** Si el conector se configura sin snapshot inicial (solo lee el log desde el principio), ¿el destino coincide con el origen? ¿Qué filas faltan y por qué?

**Respuesta:** No coincide: el destino tiene 4 filas y 235.000 COP frente a 5 filas y 290.000 COP del origen (−55.000 COP; falta en destino: T007). El log contiene cambios, no el estado inicial: una fila que ya existía y no se modifica no produce ningún evento, así que sin snapshot no llega.

**Por qué:** Para sembrar el destino hace falta un snapshot, salvo que el log conserve toda la historia de la tabla, algo poco habitual en la práctica.

**Cómo comprobarlo:** Elija la variante «Solo log, sin snapshot» y compare el destino con el origen en la reconciliación.

**Evidencia:** `snapshot:cut`, `snapshot:rows`, `snapshot:concurrent`

**Oculta bajo el candado:** `snapshot:verdict`, `snapshot:mode`, `recon:verdict`, `diagram:divergence`, `metrics:reconcile`, `narrative:what`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q8-1 · capítulo 8

**Objetivo:** Leer before y after de un evento y reconocer qué información falta cuando la imagen anterior solo trae la clave.

**Contexto:** C104 cambia el importe de T001. Con la identidad de réplica por defecto, el log solo identifica la fila anterior por su clave.

**Pregunta:** En la variante «Imagen anterior solo con la clave», el UPDATE de T001 (C104) llega como un evento. ¿Qué trae before y qué no se puede reconstruir a partir de él?

**Respuesta:** before trae solo txn; after trae txn, cliente, importe, row_version. El importe anterior (100.000 COP) no consta en el evento: se sabe que la fila T001 cambió y cuál es su valor nuevo (110.000 COP), pero no cuánto cambió ni desde qué valor.

**Por qué:** La imagen anterior es una capacidad del origen y del conector, no del evento: sin ella el destino puede aplicar el cambio, pero una auditoría o una métrica de diferencia no puede calcularse del evento.

**Cómo comprobarlo:** Elija esa variante, avance hasta el COMMIT de C104 y seleccione el evento del UPDATE de T001 en el Inspector.

**Evidencia:** `event:json`, `event:identities`, `event:times`

**Oculta bajo el candado:** `event:absent`, `event:capability`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q8-2 · capítulo 8

**Objetivo:** Distinguir la identidad de la emisión, del cambio, de la transacción y de la fila.

**Contexto:** El evento sale del registro de la posición 11 del log, dentro de la transacción C104.

**Pregunta:** El evento ev-8 (UPDATE de T001) lleva cuatro identificadores distintos. ¿Qué identifica cada uno y cuál cambiaría si el conector volviera a leer el mismo registro del log?

**Respuesta:** eventId (ev-8) identifica la emisión; (posición 11, secuencia 1) identifica el cambio; C104 identifica la transacción y T001 la fila. Al releer el mismo registro cambiaría el eventId; la posición, la secuencia, la transacción y la clave seguirían iguales.

**Por qué:** Deduplicar por eventId no detecta una re-captura (otro eventId para el mismo cambio); la identidad lógica del cambio es la posición del log con su secuencia, y la versión ordena su aplicación.

**Cómo comprobarlo:** Seleccione el evento en el Inspector y lea el recuadro «Identidades».

**Evidencia:** `event:json`, `event:identities`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q8-3 · capítulo 8

**Objetivo:** Diferenciar los cuatro tiempos de un evento y relacionar cada intervalo con una etapa del flujo.

**Contexto:** La sentencia se ejecuta, la transacción se confirma, el conector captura el evento y el consumidor lo aplica: cuatro instantes distintos.

**Pregunta:** Ordene modifiedAt, commitTime, capturedAt y appliedAt del evento ev-8 (UPDATE de T001) y explique qué mide cada intervalo.

**Respuesta:** Orden: modifiedAt 40.000 ms → commitTime 42.000 ms → capturedAt 42.100 ms → appliedAt 42.110 ms. La transacción estuvo abierta 2.000 ms entre la sentencia y el COMMIT; el conector tardó 100 ms en capturarlo y el destino 10 ms en aplicarlo.

**Por qué:** El retraso de la réplica se mide desde el COMMIT (cuando el cambio es visible en el origen) hasta la aplicación, no desde la sentencia; y appliedAt no viaja en el evento: lo conoce el destino.

**Cómo comprobarlo:** Seleccione el evento, avance hasta que se aplique en el destino y lea el recuadro «Cuatro tiempos distintos».

**Evidencia:** `event:json`, `event:times`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q8-4 · capítulo 8

**Objetivo:** Reconocer la operación d y qué campos no aplican a una eliminación.

**Contexto:** C103 elimina T003. El evento nace al leer el COMMIT de C103.

**Pregunta:** ¿Qué operación tiene el evento de la eliminación de T003 y qué trae en before y en after, con la imagen anterior completa y con solo la clave?

**Respuesta:** Operación d. after es null (un DELETE no tiene imagen posterior). before trae txn, cliente, importe, row_version con la imagen completa y solo txn con la clave; en ambos casos la clave basta para retirar la fila del destino.

**Por qué:** El DELETE solo existe como evento: la tabla ya no tiene la fila. Su imagen anterior es la única huella del valor eliminado, y depende de la configuración.

**Cómo comprobarlo:** Seleccione el evento d en cada variante y compare before y after.

**Evidencia:** `event:json`, `event:identities`

**Oculta bajo el candado:** `event:absent`, `event:capability`, `narrative:why`, `narrative:next`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## q9-1 · capítulo 9

**Objetivo:** Predecir el destino de un polling sin tratamiento de eliminaciones (incidente 5).

**Contexto:** La consulta lee las filas con marca temporal mayor que el watermark. Una fila eliminada ya no está en la tabla.

**Pregunta:** C103 elimina T003 con un DELETE físico y la consulta por cursor no tiene tratamiento de borrados. ¿Qué queda de T003 en el destino y por cuánto se desvía?

**Respuesta:** El destino conserva T003 (75.000 COP): 6 filas y 365.000 COP frente a 5 y 290.000 del origen, una divergencia de +75.000 COP, categoría «sobra en destino». Ninguna consulta la devuelve y el error no se anuncia.

**Por qué:** La consulta observa el estado actual de la tabla; una fila que ya no existe no puede aparecer en ningún resultado. La eliminación necesita una huella.

**Cómo comprobarlo:** Elija la variante sin tratamiento, avance hasta después de la consulta posterior a C103 y compare el destino con el origen.

**Evidencia:** `deletes:artifact`, `compare:tables`

**Oculta bajo el candado:** `deletes:result`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q9-2 · capítulo 9

**Objetivo:** Explicar la condición de la que depende el borrado lógico.

**Contexto:** El borrado lógico convierte el DELETE en un UPDATE que marca deleted = true. La consulta sigue buscando marcas mayores que el watermark.

**Pregunta:** Con borrado lógico, ¿qué debe hacer la aplicación al eliminar T003 para que la consulta la detecte y qué pasa si C103 no actualiza updated_at?

**Respuesta:** Debe marcar la fila (deleted = true) y actualizar updated_at para que supere al watermark: así la consulta la devuelve y el destino retira la clave (5 filas, 0 COP). Si la aplicación no actualiza updated_at, la fila marcada queda por debajo del watermark y el destino la conserva (6 filas, +75.000 COP).

**Por qué:** El borrado lógico no es una propiedad de la base: es una convención de la aplicación. Si falla en un solo camino de código, la eliminación se pierde sin avisar.

**Cómo comprobarlo:** Elija la variante del borrado lógico y compare las tarjetas con y sin actualización de updated_at.

**Evidencia:** `deletes:artifact`, `compare:tables`

**Oculta bajo el candado:** `deletes:result`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `diagram:divergence`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q9-3 · capítulo 9

**Objetivo:** Comparar la lectura que detecta la eliminación y el volumen de cada tratamiento.

**Contexto:** Los cuatro tratamientos corrigen (o no) la divergencia con costos distintos.

**Pregunta:** ¿Qué lectura detecta la eliminación con la tabla de eliminados y con el log, y cuántas filas lee cada uno de la tabla de ventas?

**Respuesta:** Con la tabla de eliminados la consulta por cursor devuelve la fila de ventas_deleted (9 filas leídas en total). Con el log, el conector emite un evento de borrado con la imagen anterior (4 filas leídas: las del snapshot inicial; después lee el log). El borrado lógico lee 9 y el DELETE sin tratamiento 8 filas.

**Por qué:** La tabla de eliminados es otra fuente que se consulta con el mismo cursor; el log no necesita ninguna marca en las tablas de negocio.

**Cómo comprobarlo:** Lleve la reproducción al final y compare las filas leídas y la lectura que detecta la clave en cada tarjeta.

**Evidencia:** `deletes:artifact`, `metrics:volume`

**Oculta bajo el candado:** `deletes:result`, `compare:divergence`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q10-1 · capítulo 10

**Objetivo:** Predecir el destino de dos políticas de aplicación ante el mismo desorden.

**Contexto:** T002 se actualiza en C102 y de nuevo en C102b. La cola entrega primero el evento más reciente y después el anterior.

**Pregunta:** Dos actualizaciones de T002 llegan en orden inverso. ¿Qué importe queda en el destino con la aplicación ciega y cuál con la versionada?

**Respuesta:** Con la aplicación ciega T002 queda en 65.000 COP, valor ya reemplazado (−7.000 COP frente al origen); con la versionada queda en 72.000 COP, igual que el origen, porque descarta el evento cuya versión [6, 1] no supera a la ya aplicada.

**Por qué:** El consumidor ciego aplica lo último que llega; el versionado aplica lo último que ocurrió. Solo la versión distingue las dos cosas.

**Cómo comprobarlo:** Elija la variante de desorden, avance hasta el final y compare la llegada de T002 con su versión.

**Evidencia:** `order:arrival`, `narrative:what`

**Oculta bajo el candado:** `order:result`, `order:logical`, `order:decisions`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q10-2 · capítulo 10

**Objetivo:** Distinguir una entrega duplicada de un efecto duplicado según la política de aplicación.

**Contexto:** El evento de T008 llega repetido. Tres consumidores lo reciben: uno anexa, uno reescribe sin comparar y uno compara versiones.

**Pregunta:** La cola entrega dos veces el offset 5 (T008). ¿Cuántas filas de T008 quedan con append, con la aplicación ciega y con la versionada?

**Respuesta:** Con append T008 queda con 2 filas (el efecto se duplicó); con la ciega queda con 1 fila: la reescritura deja el mismo valor, aunque escribió 1 vez de más; con la versionada queda con 1 fila y descarta la repetición (1 descartada).

**Por qué:** Entrega duplicada y efecto duplicado no son lo mismo: lo segundo depende de si aplicar el evento es idempotente.

**Cómo comprobarlo:** Elija la variante de entrega duplicada y compare la fila de T008 en las tres columnas al final.

**Evidencia:** `order:arrival`, `narrative:what`

**Oculta bajo el candado:** `order:decisions`, `order:result`, `order:logical`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q10-3 · capítulo 10

**Objetivo:** Explicar cómo el marcador de borrado evita que un evento antiguo resucite una clave.

**Contexto:** T003 pasa por una actualización y un borrado confirmados. La cola entrega el borrado antes que la actualización.

**Pregunta:** C100 actualiza T003, C103 la elimina y el evento de la actualización llega después del borrado. ¿Qué pasa con T003 en cada política?

**Respuesta:** Con la aplicación ciega T003 reaparece con 80.000 COP (la reconciliación la marca como clave que sobra, +80.000 COP); con la versionada queda eliminada, porque el marcador de borrado conserva la versión del DELETE y el evento más antiguo no la supera.

**Por qué:** Un borrado también es un cambio con versión. Si el destino no recuerda la versión del borrado, no puede distinguir un evento antiguo de uno nuevo.

**Cómo comprobarlo:** Elija la variante de borrado y reinserción y avance hasta el final comparando el destino con el origen confirmado.

**Evidencia:** `order:arrival`, `narrative:what`

**Oculta bajo el candado:** `order:result`, `order:decisions`, `order:logical`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q10-4 · capítulo 10

**Objetivo:** Explicar por qué una marca de tiempo empatada no ordena y qué orden necesita realmente el destino.

**Contexto:** Dos transacciones distintas escriben claves distintas con la misma marca updated_at (truncada a 1000 ms) y llegan en orden inverso.

**Pregunta:** C101 y C101b dejan el mismo updated_at y sus eventos llegan invertidos. ¿Permite esa marca decidir cuál ocurrió primero y cambia el estado final?

**Respuesta:** No: la marca empatada (10.000 ms) no distingue una transacción de otra; la versión sí ([3, 1] frente a [6, 1]). El estado final no cambia (6 filas, 320.000 COP con ambas políticas) porque son claves distintas: el orden que importa es el de cada clave.

**Por qué:** La marca de tiempo es un dato del origen con resolución limitada; la versión es la identidad del cambio. El orden global entre claves no hace falta para el estado de esta tabla.

**Cómo comprobarlo:** Elija la variante de marcas iguales y observe las columnas updated_at y versión de los dos eventos.

**Evidencia:** `order:arrival`, `narrative:what`

**Oculta bajo el candado:** `order:logical`, `order:result`, `order:decisions`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q11-1 · capítulo 11

**Objetivo:** Predecir cuántas veces se aplica un cambio tras un fallo entre el commit del destino y el checkpoint.

**Contexto:** El efecto de C102 ya está en el destino, pero el checkpoint sigue en el offset 5. La cola reentrega desde allí.

**Pregunta:** El consumidor falla después de confirmar C102 en el destino y antes de guardar el checkpoint. ¿Cuántas veces se aplica el cambio de T002 con append, con la aplicación versionada y con el checkpoint en el mismo commit?

**Respuesta:** Con append se aplica 2 veces (1 repetida) y T002 queda con 3 filas; con la versionada una sola vez: la reentrega se descarta (1 descartada); con el checkpoint en el mismo commit una sola vez, porque no hay reentrega (0).

**Por qué:** La reentrega es consecuencia de que el checkpoint se guarda después del commit. Que repetir el evento duplique el efecto depende de la política de aplicación.

**Cómo comprobarlo:** Elija la variante de fallo tras persistir y compare las tres columnas del Checkpoint Explorer al final.

**Evidencia:** `ckpt:positions`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `ckpt:effect`, `recovery:outcome`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q11-2 · capítulo 11

**Objetivo:** Identificar un checkpoint prematuro con su evidencia y explicar la pérdida de un evento.

**Contexto:** El checkpoint avanza al offset 6 y luego el consumidor falla antes del commit del destino.

**Pregunta:** Con el checkpoint guardado antes del commit, el consumidor falla antes de confirmar C102. ¿Qué evento se pierde y por qué la reentrega no lo recupera?

**Respuesta:** Se pierde el offset 6 (T002 pasa a 65.000 COP): queda acreditado por el checkpoint pero sin efecto en el destino, que conserva 50.000 COP (−15.000 COP frente al origen). La reentrega parte del checkpoint, que ya dice que ese offset se procesó; con el checkpoint tras el commit se reentrega y el destino converge.

**Por qué:** El checkpoint solo es una promesa de que lo anterior ya tiene efecto. Si se escribe antes que el efecto, puede prometer algo que no ocurrió.

**Cómo comprobarlo:** Elija la variante de checkpoint antes del commit y mire qué offsets acredita el checkpoint y cuáles tienen efecto.

**Evidencia:** `ckpt:positions`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `ckpt:effect`, `recovery:outcome`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q11-3 · capítulo 11

**Objetivo:** Explicar por qué un fallo antes de persistir no pierde eventos con un checkpoint tardío.

**Contexto:** El fallo ocurre con el evento del offset 6 en memoria, antes de su commit en el destino.

**Pregunta:** El consumidor falla antes del commit del destino y el checkpoint se guarda después del commit. ¿Se pierde algún evento? ¿Cuántas veces se aplica el afectado?

**Respuesta:** No se pierde ninguno: el checkpoint seguía en el offset 5, la cola reentrega el offset 6 (1 reentrega) y se aplica una vez; el destino queda con 5 filas y 0 COP de diferencia. Con el checkpoint en el mismo commit el resultado es el mismo.

**Por qué:** Un checkpoint tardío convierte el fallo en una reentrega: entrega al menos una vez a cambio de no perder nada.

**Cómo comprobarlo:** Elija la variante de fallo antes de persistir y siga la línea de tiempo hasta la confirmación.

**Evidencia:** `ckpt:positions`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `recovery:outcome`, `ckpt:effect`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q11-4 · capítulo 11

**Objetivo:** Distinguir deduplicación por identidad de la emisión (eventId) y por identidad del cambio (posición o versión).

**Contexto:** La re-captura repite cambios de C103 y C104 con eventId distintos de los originales.

**Pregunta:** El conector se reinicia y re-captura cambios con eventId nuevos. ¿Qué deduplicación los reconoce y cuál no?

**Respuesta:** La deduplicación por eventId no los reconoce: aplica 3 efectos repetidos. La de posición descarta 3 y deja 0 repetidos. La aplicación versionada también los descarta (3) aunque su deduplicación sea por eventId, porque la versión identifica el cambio.

**Por qué:** El eventId identifica la emisión; la posición o la versión identifican el cambio. Una re-captura cambia la primera y conserva las segundas.

**Cómo comprobarlo:** Elija la variante de reinicio del conector y compare las tres columnas al final.

**Evidencia:** `ckpt:positions`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `ckpt:effect`, `recovery:outcome`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q12-1 · capítulo 12

**Objetivo:** Detectar el estado intermedio inconsistente de una transacción de varias operaciones.

**Contexto:** C104 actualiza T001 e inserta T009. El consumidor falla justo después de la primera operación.

**Pregunta:** El consumidor falla entre las dos operaciones de C104. Con un commit por evento, ¿qué ve quien consulta el destino mientras tanto, y qué ve con un commit por transacción?

**Respuesta:** Con un commit por evento el destino tiene T001 en 110.000 COP y T009 ausente (C104 1/2), un estado que el origen nunca tuvo, hasta la reentrega. Con un commit por transacción no se llega a ver ninguna de las dos operaciones hasta que se reentregan juntas (0 estados a medias).

**Por qué:** La visibilidad del destino la define su commit, no la transacción de origen. Dos commits dejan una ventana en la que la combinación es inconsistente.

**Cómo comprobarlo:** Elija la variante de fallo entre sentencias y avance hasta el commit de la primera operación y hasta el fallo.

**Evidencia:** `boundary:commits`, `narrative:what`

**Oculta bajo el candado:** `boundary:consistency`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q12-2 · capítulo 12

**Objetivo:** Distinguir un commit por transacción de un commit por evento aunque el estado final sea el mismo.

**Contexto:** C104 llega al destino completa en una variante y en dos commits en la otra, sin fallos.

**Pregunta:** Sin ningún fallo, ¿hay un momento en que el destino muestre T001 actualizada sin T009 con un commit por evento? ¿Y con un commit por transacción?

**Respuesta:** Con un commit por evento sí: tras el primer commit de C104 el destino tiene T001 actualizada y T009 ausente (C104 1/2), 1 estado a medias; con un commit por transacción no (0). Los dos terminan igual (5 filas, 0 COP).

**Por qué:** Una consulta que ocurra entre los dos commits ve una combinación inexistente en el origen aunque después todo converja.

**Cómo comprobarlo:** Elija la variante sin fallos y compare, tras cada commit, las dos columnas del Transaction Boundary Viewer.

**Evidencia:** `boundary:commits`, `narrative:what`

**Oculta bajo el candado:** `boundary:consistency`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q12-3 · capítulo 12

**Objetivo:** Relacionar el límite del commit del destino con la repetición tras un fallo.

**Contexto:** El efecto de C104 ya está en el destino. La diferencia está en dónde vive el checkpoint.

**Pregunta:** El destino confirma C104 completa y el consumidor falla antes de guardar el checkpoint. ¿Qué se reentrega con el checkpoint aparte y qué con el checkpoint en el mismo commit?

**Respuesta:** Con el checkpoint aparte se reentregan 2 eventos (toda C104) y la aplicación versionada descarta 2; con el checkpoint en el mismo commit no se reentrega nada (0), porque datos y checkpoint se confirmaron juntos. Ambos destinos coinciden con el origen.

**Por qué:** Si datos y checkpoint están en la misma transacción del destino, o ambos existen o ninguno: no hay ventana entre los dos.

**Cómo comprobarlo:** Elija la variante del checkpoint en el mismo commit y compare la línea de tiempo de recuperación de las dos columnas.

**Evidencia:** `boundary:commits`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `recovery:outcome`, `boundary:consistency`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q12-4 · capítulo 12

**Objetivo:** Distinguir una pérdida por checkpoint prematuro de una inconsistencia temporal.

**Contexto:** El checkpoint avanza hasta el offset 9 y el consumidor falla antes de aplicar C104.

**Pregunta:** El checkpoint acredita las dos operaciones de C104 y el consumidor falla antes del commit del destino. ¿Qué queda en el destino y por qué no se corrige solo?

**Respuesta:** El destino no recibe C104: T001 queda en 100.000 COP (en vez de 110.000 COP) y T009 falta (−50.000 COP; 1 falta y 1 distinta). No se reentrega porque el checkpoint ya acredita los offsets 8 y 9.

**Por qué:** Una inconsistencia temporal se corrige al aplicar el resto de la transacción; una pérdida no, porque nada vuelve a entregar lo acreditado.

**Cómo comprobarlo:** Elija la variante de checkpoint antes de persistir y compare el destino con el origen confirmado.

**Evidencia:** `boundary:commits`, `recovery:steps`, `narrative:what`

**Oculta bajo el candado:** `boundary:consistency`, `recovery:outcome`, `recon:verdict`, `metrics:reconcile`, `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q13-1 · capítulo 13

**Objetivo:** Predecir la decisión de un consumidor tolerante y de uno estricto ante un cambio de esquema compatible.

**Contexto:** Los eventos de C104 salen con schemaVersion 2 (columna nueva canal, opcional). Ambos consumidores conocen solo la versión 1.

**Pregunta:** A partir de la posición 10 el productor añade la columna opcional canal. ¿Qué hacen el consumidor tolerante y el estricto con ev-8 y ev-9?

**Respuesta:** El tolerante ignora la columna nueva y aplica los 9 eventos: 5 filas, 290.000 COP, sin divergencia. El estricto rechaza ev-8 («esquema v2 desconocido (el consumidor estricto conoce v1)»), bloquea la replicación y conserva 1 evento(s) más sin aplicar: solo 7 eventos aplicados, el checkpoint no avanza y la reconciliación queda no evaluable.

**Por qué:** Un cambio de esquema compatible no daña los datos, pero un consumidor estricto lo trata como una versión desconocida: detiene la replicación para no interpretar mal, y los eventos originales esperan intactos hasta que se despliegue el esquema nuevo.

**Cómo comprobarlo:** Elija la variante «Columna opcional», lleve la reproducción al final y compare la decisión de cada consumidor.

**Evidencia:** `schemas:events`

**Oculta bajo el candado:** `schemas:decision`, `schemas:detect`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q13-2 · capítulo 13

**Objetivo:** Predecir la interpretación errónea de un consumidor ingenuo por nombre y reconocer que la suma no basta para detectarla.

**Contexto:** Dos eventos llegan con customer_id en lugar de cliente. El consumidor por nombre sigue buscando cliente; el tolerante tiene una regla de renombramiento declarada.

**Pregunta:** El productor renombra cliente a customer_id. ¿Qué valor queda en cliente en el destino del consumidor que lee por el nombre antiguo y cómo se detecta si el total coincide?

**Respuesta:** El consumidor por nombre deja cliente nulo en T001 y T009: 2 claves distintas con una diferencia de 0 COP, porque el importe es correcto. Solo la reconciliación clave por clave lo detecta. El tolerante aplica la regla de renombramiento y no tiene divergencias (sin divergencia).

**Por qué:** El renombramiento es incompatible para quien lee por nombre: el dato no se pierde ni falla nada, simplemente no se encuentra. Una verificación de totales no lo ve; una comparación por clave sí.

**Cómo comprobarlo:** Elija la variante «Renombramiento», lleve la reproducción al final y compare las filas de cada consumidor con el esperado.

**Evidencia:** `schemas:events`

**Oculta bajo el candado:** `schemas:decision`, `schemas:detect`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q13-3 · capítulo 13

**Objetivo:** Predecir cómo desplaza los valores un consumidor por posición ante la eliminación de una columna y compararlo con el tolerante.

**Contexto:** Los eventos nuevos traen solo txn, importe y row_version. El consumidor por posición toma la segunda y la tercera columna como cliente e importe.

**Pregunta:** El productor elimina la columna cliente. ¿Qué valores recibe T001 en el destino del consumidor que lee por posición y cuánto se aleja del origen?

**Respuesta:** En T001 el consumidor por posición guarda cliente = 110000 (el importe) e importe = 2 (la versión de la fila): 2 claves distintas (T001 y T009) y una diferencia de −149.997 COP. El tolerante conserva el cliente previo de T001 pero no puede recuperar el de la fila nueva: 1 clave(s) distinta(s) (T009), diferencia 0 COP.

**Por qué:** Leer por posición supone que el orden de las columnas no cambia. Al eliminar una columna todas las siguientes se desplazan: no hay error, hay valores en el lugar equivocado. Ni siquiera el consumidor tolerante puede inventar el dato que el evento ya no trae.

**Cómo comprobarlo:** Elija la variante «Eliminación de columna», lleve la reproducción al final y abra el Reconciliador.

**Evidencia:** `schemas:events`

**Oculta bajo el candado:** `schemas:decision`, `schemas:detect`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q14-1 · capítulo 14

**Objetivo:** Medir el retraso en sus dos unidades y justificar la recuperabilidad comparando restartLsn con retainedFrom.

**Contexto:** Mientras el conector está desconectado el origen sigue confirmando transacciones. La ventana amplia retiene 100 posiciones.

**Pregunta:** El conector estuvo desconectado de 15.000 a 45.000 ms con la ventana amplia. ¿Cuántas posiciones llegó a tener pendientes, cuánto esperó el cambio más antiguo y por qué es recuperable?

**Respuesta:** Llegó a 10 posiciones pendientes (a los 42.000 ms) y el cambio confirmado más antiguo esperó hasta 24.510 ms (a los 45.010 ms): son medidas distintas y no se convierten entre sí. Es recuperable porque restartLsn (4) ≥ retainedFrom (1): la posición necesaria sigue retenida, el conector lee desde ella y el destino converge (5 de 5 claves coinciden, diferencia 0 COP).

**Por qué:** Lo que decide si hay recuperación no es cuánto dure la desconexión sino si la primera posición que el conector necesita sigue en el log. El retraso en ms mide tiempo; el retraso en posiciones mide trabajo pendiente.

**Cómo comprobarlo:** Elija la variante «Desconexión corta» y avance hasta justo antes de que el conector reconecte; luego lea la comprobación en la vista «Checkpoint y retención».

**Evidencia:** `retention:positions`, `retention:lag`

**Oculta bajo el candado:** `retention:verdict`, `retention:phases`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q14-2 · capítulo 14

**Objetivo:** Reconocer la pérdida de la ventana de recuperación y que el conector no continúa en silencio.

**Contexto:** La misma desconexión de 30.000 ms, pero el origen solo conserva las últimas 3 posiciones del log.

**Pregunta:** Con la ventana de solo 3 posiciones, ¿qué hace el conector al reconectar a los 45.000 ms y qué dice la reconciliación del destino?

**Respuesta:** El conector pasa a recovery-required y se detiene: la posición necesaria 4 ya no existe (la primera disponible es 11, 7 posiciones más tarde). No aplica los eventos posteriores: solo 5 eventos aplicados, la distancia en posiciones no está disponible porque el conector está detenido, y la reconciliación es no evaluable. Con la ventana amplia la misma desconexión converge (5 de 5 claves coinciden, diferencia 0 COP).

**Por qué:** Si la posición necesaria desapareció, continuar desde la primera disponible dejaría un hueco silencioso. El conector se detiene con evidencia (posición necesaria y primera disponible) y la reconciliación no emite un veredicto sobre un destino detenido.

**Cómo comprobarlo:** Elija la variante «Desconexión larga», lleve la reproducción al final y compare la ventana corta con la amplia en la vista «Checkpoint y retención».

**Evidencia:** `retention:positions`, `retention:lag`

**Oculta bajo el candado:** `retention:verdict`, `retention:phases`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q14-3 · capítulo 14

**Objetivo:** Ejecutar la recuperación con un nuevo snapshot consistente, reanudar desde su corte y confirmarla con la reconciliación.

**Contexto:** El conector está detenido y el destino se quedó en el estado anterior a la desconexión. Se compara quien se queda detenido con quien recupera.

**Pregunta:** Tras el recovery-required, ¿qué pasos devuelven un destino consistente y qué cifras lo demuestran?

**Respuesta:** Un nuevo snapshot consistente en la posición 13 lee 5 filas, reemplaza el destino y reinicia el checkpoint; el streaming continúa desde la posición 14. Resultado: 5 de 5 claves coinciden, diferencia 0 COP. Quien se queda detenido sigue con 5 eventos aplicados y su reconciliación es no evaluable.

**Por qué:** La recuperación reconstruye el estado completo desde un corte consistente, no reaplica lo perdido. Solo la reconciliación contra el oráculo demuestra que el destino volvió a coincidir con el origen.

**Cómo comprobarlo:** Elija la variante «Recuperación con nuevo snapshot» y avance desde la operación 53 hasta el final.

**Evidencia:** `retention:positions`, `retention:lag`

**Oculta bajo el candado:** `retention:verdict`, `retention:phases`, `recon:verdict`, `diagram:tables`, `diagram:divergence`, `metrics:events`, `metrics:volume`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q15-1 · capítulo 15

**Objetivo:** Clasificar una divergencia por clave, medir su diferencia monetaria y asignar quién decide.

**Contexto:** La carga incremental y CDC copian el mismo origen, en el que una fila fue eliminada. Antes de abrir la matriz, decida qué ve la reconciliación en cada destino.

**Pregunta:** ¿Qué categoría tiene la clave divergente de la carga incremental sin detección de borrados, cuántos COP difiere y quién decide la acción?

**Respuesta:** La clave T003 está en el destino y el origen ya no la tiene: categoría «sobra en destino», con una diferencia de +75.000 COP; CDC no diverge (0 excedentes). Decide Data steward (si la eliminación debe propagarse), con consulta al propietario del origen, y la plataforma corrige la captura de borrados.

**Por qué:** La categoría no es solo una etiqueta: determina quién tiene la autoridad (aquí, una regla de borrado) y qué evidencia debe adjuntarse (la eliminación en el origen y el mecanismo que no la capturó).

**Cómo comprobarlo:** Lleve la reproducción al final, abra la Matriz y mire la clave marcada en la estrategia incremental; luego abra Gobernanza.

**Evidencia:** `metrics:volume`

**Oculta bajo el candado:** `recon:verdict`, `governance:table`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q15-2 · capítulo 15

**Objetivo:** Distinguir una divergencia manual de un fallo del pipeline y asignar quién decide el valor correcto.

**Contexto:** A mitad de la ejecución una persona cambia el importe de una fila del destino fuera de la canalización. El origen no vuelve a tocar esa clave.

**Pregunta:** Alguien edita T002 directamente en el destino y el pipeline CDC sigue sano. ¿Qué categoría muestra la reconciliación, por qué el CDC no la corrige y quién decide el valor correcto?

**Respuesta:** La clave T002 aparece como «valor distinto»: el destino tiene un valor que el origen no confirmó, con una diferencia de −64.999 COP. El CDC no la repara porque no hay un cambio nuevo en el origen que genere un evento. Decide Propietario del origen (el origen es la fuente de verdad); la plataforma restaura con un snapshot consistente.

**Por qué:** Un pipeline correcto solo propaga cambios del origen: lo que alguien escribe por fuera queda divergente hasta que alguien lo detecte, y el mecanismo que aquí se modela para detectarlo es la reconciliación.

**Cómo comprobarlo:** Elija la variante «Edición manual», lleve la reproducción al final y compare el valor esperado con el del destino en la Matriz.

**Evidencia:** `metrics:volume`

**Oculta bajo el candado:** `recon:verdict`, `governance:table`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q15-3 · capítulo 15

**Objetivo:** Relacionar la categoría «duplicada» con la política de escritura del consumidor y con su efecto monetario.

**Contexto:** La cola entrega por duplicado un evento. Dos consumidores, uno que agrega filas y otro que aplica por versión, procesan la misma cola.

**Pregunta:** El mismo evento llega dos veces a un consumidor con escritura append y a otro con escritura versionada. ¿Qué categoría aparece en cada uno y cuánto suma la diferencia?

**Respuesta:** Con append quedan 3 claves duplicadas (T001, T002, T008) y la diferencia es +170.000 COP; con escritura versionada todas coinciden (0 COP). Decide Equipo de plataforma, porque la idempotencia es del consumidor, y el steward mide cuánto distorsionó los totales.

**Por qué:** La duplicación no es un defecto del dato sino del mecanismo de escritura: la misma entrega repetida es inocua con una escritura idempotente y se vuelve dinero de más con append.

**Cómo comprobarlo:** Elija «Append con evento duplicado», lleve la reproducción al final y compare las dos columnas de la Matriz.

**Evidencia:** `metrics:volume`, `metrics:events`

**Oculta bajo el candado:** `recon:verdict`, `governance:table`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q15-4 · capítulo 15

**Objetivo:** Interpretar «no evaluable» y no confundir la ausencia de veredicto con la ausencia de divergencias.

**Contexto:** El productor cambia el esquema a mitad del log. Dos consumidores lo leen: uno estricto y otro tolerante.

**Pregunta:** Un consumidor estricto bloquea ante un esquema nuevo. ¿Qué devuelve la reconciliación y por qué no equivale a «0 divergencias»?

**Respuesta:** El destino del consumidor estricto queda no evaluable: no hay veredicto, ni conteo por categoría, ni diferencia (las métricas de reconciliación muestran su motivo, no 0). El tolerante sí es evaluable: 0 claves divergentes y 0 COP. Decide Equipo de plataforma, que restablece las condiciones, con consulta al propietario del origen sobre el contrato de esquema.

**Por qué:** Sin comparación posible no hay evidencia a favor ni en contra: declarar «0 divergencias» certificaría un destino que nadie verificó.

**Cómo comprobarlo:** Elija «Bloqueo por esquema», lleve la reproducción al final y compare las dos columnas de la Matriz y de las métricas.

**Evidencia:** `metrics:events`

**Oculta bajo el candado:** `recon:verdict`, `governance:table`, `metrics:reconcile`, `narrative:why`, `chapter:conclusion`, `chapter:limitations`

## q16-1 · capítulo 16

**Objetivo:** Distinguir lo solicitado, lo aceptado y lo efectivo en parámetros que deben sumar 100 %.

**Contexto:** Las tres proporciones suman 90 %. Un colega sostiene que el laboratorio ejecutará exactamente lo que escribió.

**Pregunta:** Pide 50 % de inserciones, 30 % de actualizaciones y 10 % de eliminaciones. ¿Qué proporción se acepta, cuál es la efectiva y por qué no es la que escribió?

**Respuesta:** Se acepta 50/30/10 tal como se escribió, y como suman 90 se reescalan al hacerlos efectivos: 56/33/11. Además, lo medido en el guion generado puede diferir un poco, porque cada sentencia se sortea y una eliminación sin filas libres se convierte en inserción.

**Por qué:** Lo solicitado es una intención; lo efectivo es lo que el motor ejecuta, con su motivo; y lo medido es lo que de verdad ocurrió en los datos generados.

**Cómo comprobarlo:** Escriba los tres porcentajes, lea la tabla «Solicitado, aceptado, efectivo y medido» y el motivo del ajuste antes de registrar la hipótesis.

**Evidencia:** `lab:params`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q16-2 · capítulo 16

**Objetivo:** Formular y contrastar una hipótesis sobre el efecto de la política de escritura ante duplicados.

**Contexto:** La cola entrega duplicados con el mismo guion y la misma semilla; solo cambia la política de escritura del consumidor.

**Pregunta:** Con 30 % de eventos duplicados, ¿qué resultado espera para una escritura append y para una versionada, con la misma semilla?

**Respuesta:** Con append quedan 18 claves duplicadas y la diferencia es +1.863.500 COP; con escritura versionada, 0 claves divergentes y 0 COP. El oráculo y el motor coinciden en las categorías.

**Por qué:** La reconciliación convierte la hipótesis en algo comprobable: se compara la cifra predicha con la que sale del motor frente al oráculo.

**Cómo comprobarlo:** Elija el preset «Append con duplicados», registre una hipótesis con cifras, ejecute y repita con escritura versionada.

**Evidencia:** `lab:params`, `lab:result`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q16-3 · capítulo 16

**Objetivo:** Reconocer el límite de volumen ofrecido y su rótulo experimental.

**Contexto:** El motor admite hasta 10.000 operaciones, pero la interfaz ofrece menos mientras no haya un benchmark que lo respalde.

**Pregunta:** Pide 8.000 operaciones. ¿Qué cantidad se acepta con el volumen ofrecido y cuál con el volumen experimental activado?

**Respuesta:** Sin el volumen experimental se aceptan 5000 operaciones (motivo: volumen ofrecido acotado provisionalmente); con el volumen experimental se aceptan 8000, el experimento queda rotulado «experimental» y la ejecución puede tardar varios segundos.

**Por qué:** Un límite honesto se declara y se explica: la cota es de la interfaz, no del motor, y no se oculta cuando se amplía.

**Cómo comprobarlo:** Escriba 8.000 operaciones, lea el motivo en la tabla y active «Volumen experimental».

**Evidencia:** `lab:params`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`

## q16-4 · capítulo 16

**Objetivo:** Contrastar una hipótesis con una reconciliación no evaluable sin confundirla con 0 divergencias.

**Contexto:** El esquema cambia a mitad del log y el consumidor estricto no conoce la versión nueva.

**Pregunta:** Predice 0 claves divergentes con un cambio de esquema incompatible y un consumidor estricto. ¿Acierta su hipótesis?

**Respuesta:** No: la reconciliación no es evaluable (destino bloqueado por un evento con esquema incompatible: no se emite veredicto), así que no existe un conteo de divergencias ni una diferencia en COP: se muestran como no disponibles con su motivo, no como 0. La predicción correcta era «sin veredicto».

**Por qué:** Cero divergencias es una afirmación sobre un destino verificado; sin comparación posible no se puede afirmar nada.

**Cómo comprobarlo:** Elija el preset «Esquema incompatible, consumidor estricto», registre «0 divergencias», ejecute y lea el veredicto.

**Evidencia:** `lab:params`

**Oculta bajo el candado:** `narrative:why`, `narrative:next`, `chapter:conclusion`, `chapter:limitations`
