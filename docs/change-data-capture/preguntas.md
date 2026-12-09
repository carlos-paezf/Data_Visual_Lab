# Banco de preguntas · Carga completa, carga incremental y CDC

Generado desde `content/chapters/*.ts`. No lo edite a mano: regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`.

Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas.

Total: 6 preguntas (24 claves de elemento).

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

**Respuesta:** Un DELETE físico quita la fila: no queda ninguna fila con marca temporal que la consulta pueda devolver, así que el destino nunca se entera. El log sí conserva el borrado (posición 8, con la imagen anterior de la fila), y CDC lo lee y retira la clave del destino.

**Por qué:** La consulta por cursor observa el estado actual de la tabla, no los cambios. Solo una fuente que registre el cambio (el log, un trigger o una tabla de borrados) puede propagar una eliminación.

**Cómo comprobarlo:** Avance hasta la operación del DELETE y observe qué lee la consulta siguiente; luego mire el log.

**Evidencia:** `compare:tables`, `diagram:log`

**Oculta bajo el candado:** `narrative:why`, `compare:divergence`, `recon:verdict`, `log:outcome`, `chapter:conclusion`, `chapter:limitations`

## q1-3 · capítulo 1

**Objetivo:** Comparar el volumen transferido por cada estrategia y relacionarlo con su mecanismo.

**Contexto:** El costo de una extracción depende de lo que lee. Compare el volumen de cada estrategia al terminar.

**Pregunta:** ¿Cuántas filas lee cada estrategia de la tabla de origen y qué lee CDC en su lugar?

**Respuesta:** La carga completa lee 5 filas (una vez, el estado completo al corte), la incremental 8 (la carga inicial y las filas que superaron cada watermark) y CDC 0: no consulta la tabla, lee el log y entrega 9 eventos de cambio.

**Por qué:** El volumen no es lo único que importa: la incremental lee menos que la carga completa en cada ciclo, pero a cambio no ve las eliminaciones; CDC no lee la tabla y sí ve todos los cambios confirmados.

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
