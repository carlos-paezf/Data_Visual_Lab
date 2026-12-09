# Guía docente · Carga completa, carga incremental y CDC

Generada desde `src/simulations/change-data-capture/content/chapters/*.ts`. No la edite a mano: regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`. Las cifras de la conclusión salen del motor.

Capítulos: 16 (disponibles: 16). Preguntas: 58.

## Guía por capítulo

### Capítulo 1 · Fundamentos

**Objetivo:** Comparar el destino de la carga completa (Full Load), la carga incremental y la captura de cambios (CDC) al mismo corte y explicar por qué una de las tres diverge del origen.

**Pregunta guía:** ¿Qué destino difiere del origen cuando se eliminó una fila, y por qué?

**Prerrequisito:** Simuladores Batch vs. Streaming (tiempo de evento y de procesamiento) y ETL vs. ELT (extracción y carga). Este caso usa otros importes que el de ETL vs. ELT.

**Vistas:** Comparador de estrategias · Diagrama · Matriz de reconciliación (abre en «Comparador de estrategias»)

**Variantes:**

- `base` · Base: las tres estrategias: Única variante: lo que se compara es la estrategia, no el guion. Las tres leen el mismo origen y se evalúan al mismo corte.

**Guion sugerido**

- Antes de reproducir, pida predecir cuántas filas y cuántos COP tendrá cada destino al final.
- Abra el Comparador de estrategias en la última operación: las tres tablas están al mismo corte y la divergencia se mide contra el oráculo.
- Retroceda hasta la operación del DELETE (C103) y siga qué hace cada estrategia con ella.
- Abra la Matriz de reconciliación: la categoría de cada clave se muestra con texto e icono, no solo con color.

**Conclusión del capítulo:** Al mismo corte (42.000 ms) el origen confirmado tiene 5 filas y 290.000 COP. La carga completa deja 5 filas y 290.000 COP y CDC deja 5 filas y 290.000 COP: ambas coinciden con el origen. La incremental por marca temporal deja 6 filas y 365.000 COP: la clave T003 se eliminó en el origen y el destino la conserva, una divergencia de 75.000 COP, porque un DELETE no deja una fila con marca temporal que la consulta pueda leer. Volumen leído de la tabla: 5 filas la carga completa, 8 la incremental y 4 CDC (el snapshot inicial; después lee el log) y aplica 9 eventos.

**Limitaciones**

- Principio general: las tres estrategias no son rivales absolutos. La carga completa es simple y correcta pero costosa; la incremental ahorra volumen y exige un cursor fiable; CDC captura también eliminaciones y exige acceso al log y más operación.
- Decisión del escenario: la incremental usa la configuración base (cursor por marca temporal, comparación estricta, sin detección de eliminaciones) para mostrar su límite más conocido; otras configuraciones corrigen esa divergencia a cambio de más mecanismo (capítulos 4 y 9).
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q1-1`, `q1-2`, `q1-3`

### Capítulo 2 · Cambios operacionales

**Objetivo:** Identificar en el origen el efecto confirmado de INSERT, UPDATE y DELETE, y de una transacción con dos sentencias, distinguiendo lo escrito en el log de lo confirmado.

**Pregunta guía:** ¿Cuándo cambia la tabla confirmada: al ejecutar la sentencia o al terminar la transacción?

**Vistas:** Diagrama · Transacciones (abre en «Diagrama»)

**Variantes:**

- `base` · Base: cuatro transacciones confirmadas: Muestra INSERT, UPDATE, DELETE y una transacción con dos sentencias (C104) cuyo efecto aparece de una sola vez.
- `aborted` · Con A201: una transacción abortada: Añade A201, que modifica T007 y termina en ROLLBACK: sus sentencias quedan en el log, pero el estado confirmado no cambia.

**Guion sugerido**

- Avance sentencia por sentencia: la tabla confirmada del origen no cambia hasta el COMMIT.
- Detenga la reproducción dentro de C104 (tras el UPDATE y antes del COMMIT) y pregunte cuál es hoy el valor confirmado de T001.
- Cambie a la variante con A201 y compare el log con la tabla: hay sentencias en el log que no cambiaron nada.
- En la vista Transacciones compare el efecto neto de cada transacción con el total confirmado.

**Conclusión del capítulo:** Las 4 transacciones confirmadas llevan el total confirmado de 280.000 a 290.000 COP (4 → 5 filas); el cambio de cada una es C101 +20.000, C102 +15.000, C103 −75.000, C104 +50.000. Una sentencia no es visible hasta el COMMIT: las dos sentencias de C104 se hacen visibles juntas, en el mismo paso.

**Limitaciones**

- Principio general: en un motor real el desenlace de una transacción se registra en el log con un registro propio y la visibilidad depende del nivel de aislamiento; aquí se modela solo lectura confirmada (read committed).
- Decisión del escenario: BEGIN se muestra como un registro del log por claridad; en PostgreSQL el WAL no tiene un registro BEGIN propio (lo emite el plugin de salida). Las sentencias de transacciones abortadas sí aparecen en el log, seguidas de ROLLBACK.
- La carga completa solo se usa aquí para leer el estado confirmado al final; el capítulo trata del origen, no de las estrategias.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q2-1`, `q2-2`, `q2-3`

### Capítulo 3 · Full Load

**Objetivo:** Predecir el estado del destino de una carga completa con reemplazo atómico, con append del snapshot y ante un fallo a mitad de la carga, y explicar qué ve quien consulta la tabla publicada.

**Pregunta guía:** ¿Qué contiene la tabla publicada mientras la carga está en curso y cuando la carga falla?

**Prerrequisito:** Capítulo 2 (Cambios operacionales): INSERT, UPDATE y DELETE sobre la tabla de origen.

**Vistas:** Full Load · Diagrama · Comparador de estrategias · Matriz de reconciliación (abre en «Full Load»)

**Variantes:**

- `atomic` · Reemplazo atómico: Línea base correcta: cada carga se escribe en una tabla temporal y se publica de una vez. Usa el guion con T010 (una fila más) para que la segunda carga tenga seis filas y el fallo ocurra a mitad de ella.
- `append` · Añadir el snapshot al destino: Cambia solo la forma de escribir: la segunda carga se añade a lo ya publicado. Enseña claves duplicadas y la eliminación que no se retira, que el reemplazo atómico evita.
- `fail` · Fallo a mitad de la segunda carga: Compara dos formas de escribir ante el mismo fallo (incidente 20): vaciar e insertar deja publicado un estado parcial y el reemplazo atómico descarta la tabla temporal. Sin esta variante no se vería por qué importa publicar en un solo paso.

**Guion sugerido**

- Antes de reproducir, pida predecir cuántas filas tendrá la tabla publicada tras la segunda carga con cada forma de escribir.
- Variante de reemplazo atómico: siga las operaciones de lectura; la tabla publicada no cambia hasta la operación de publicación.
- Variante de append: compare la tabla publicada con el origen clave por clave (claves repetidas y la eliminada que sigue).
- Variante de fallo: avance fila a fila y detenga la reproducción tras la tercera inserción; pregunte qué ve hoy quien consulte la tabla publicada en cada estrategia.
- En la matriz de reconciliación compare la categoría de cada clave; la categoría se muestra con texto e icono, no solo con color.

**Conclusión del capítulo:** Con reemplazo atómico cada carga se escribe en una tabla temporal y se publica de una vez: tras la segunda el destino tiene 6 filas y 320.000 COP, igual que el origen al corte (6 filas y 320.000 COP, diferencia 0 COP). Mientras se lee, la tabla publicada no cambia. El precio es leer la tabla completa en cada carga: 10 filas leídas en total (6 en la segunda).

**Limitaciones**

- Principio general: en PostgreSQL el intercambio de tablas se hace con RENAME dentro de una transacción (o con particiones o vistas); los lectores concurrentes se bloquean un instante. Aquí se modela la publicación como un solo paso, sin bloqueos.
- Decisión del escenario: la carga es una lectura consistente al corte (equivalente a REPEATABLE READ); no se simulan cargas concurrentes con escrituras del origen ni particiones.
- Decisión del escenario: el fallo se produce tras un número fijo de filas leídas (sin reintento); el estado publicado tras un fallo real depende de la herramienta de carga.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q3-1`, `q3-2`, `q3-3`

### Capítulo 4 · Incremental Load

**Objetivo:** Explicar qué filas lee una consulta incremental con watermark y por qué algunas se pierden o se repiten según la comparación, la resolución de la marca, la ventana y el cursor.

**Pregunta guía:** ¿Qué filas deja pasar el watermark y cuáles se quedan por debajo sin que nadie las lea?

**Prerrequisito:** Capítulo 3 (Full Load): la carga completa lee toda la tabla; aquí se lee solo lo que superó al watermark.

**Vistas:** Incremental · Diagrama · Comparador de estrategias · Matriz de reconciliación (abre en «Incremental»)

**Variantes:**

- `strict` · Marca temporal, comparación estricta (>): Línea base: muestra la mecánica del watermark (qué lee cada consulta y cómo avanza) sin ningún fallo, para tener con qué comparar las demás variantes.
- `ties` · Dos confirmaciones con la misma marca: Resolución gruesa (incidente 3, marca truncada a 1.000 ms): T008 y T010 reciben la misma marca. Reúne la comparación estricta, la inclusiva y el cursor compuesto sobre el mismo guion porque solo con empates las tres se distinguen: una pierde la fila, otra la relee y la tercera la ordena.
- `skip` · La aplicación no actualiza updated_at: Incidente 4: C102 modifica T002 sin tocar updated_at. Compara el cursor temporal con el cursor por secuencia, que no depende de que la aplicación escriba la marca.
- `long-tx` · Una transacción larga confirma tarde: L001 modifica T007 a los 5.000 ms y confirma a los 45.000: su marca queda por debajo del watermark. Muestra que la ventana hacia atrás lo recupera a cambio de releer filas y que el cursor compuesto no lo resuelve.

**Guion sugerido**

- Antes de reproducir, pida predecir qué lee la segunda consulta y cuál será el watermark después.
- Variante base: siga cada consulta; observe la línea del watermark en la tabla ordenada por cursor: lo que queda a su derecha se lee.
- Variante de marcas iguales: compare la fila T010 en las tres tarjetas; pregunte por qué la estricta no la lee y qué cuesta la inclusiva.
- Variante de la marca sin actualizar: la fila queda a la izquierda del watermark en el cursor temporal; con la secuencia sigue a su derecha.
- Variante de la transacción larga: deténgase en la confirmación de L001 y pregunte qué consulta la leerá; después active la ventana y compare las filas leídas.

**Conclusión del capítulo:** Con el cursor por marca temporal, comparación estricta y marcas de 1 ms, el destino converge: 5 filas y 290.000 COP, igual que el origen al corte (5 filas y 290.000 COP, diferencia 0 COP). Tras la carga inicial (que lee 4 filas) cada consulta lee solo lo que superó al watermark: 9 filas leídas en total en 5 consultas, frente a leer la tabla completa cada vez.

**Limitaciones**

- Principio general: el cursor compuesto (marca, clave) solo da un orden total y una paginación determinista entre empates; no cierra la pérdida de las filas que confirman tarde con una marca anterior al watermark (variante de la transacción larga).
- Principio general: ningún cursor de la tabla detecta las eliminaciones físicas. Aquí se usa borrado lógico para aislar el efecto del cursor; no se generaliza a sistemas incrementales que sí gestionan eliminaciones por otros medios (tabla de eliminados, triggers o log), que el capítulo 9 compara.
- Decisión del escenario: la ventana hacia atrás de 40.000 ms se eligió para cubrir la transacción larga del guion; en un sistema real el tamaño de la ventana es una apuesta sobre la duración máxima de las transacciones, y las filas que se relean deben absorberse con un upsert idempotente.
- Decisión del escenario: las extracciones se programan justo después de cada confirmación; con otra frecuencia cambiaría cuántas filas lee cada consulta, no los hallazgos.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q4-1`, `q4-2`, `q4-3`, `q4-4`

### Capítulo 5 · Mecanismos de CDC

**Objetivo:** Comparar el polling por cursor, los triggers con tabla de cambios y la lectura del log ante un DELETE y una transacción que termina en ROLLBACK, e identificar el costo que cada mecanismo agrega.

**Pregunta guía:** ¿Qué mecanismo se entera de un DELETE y cuál deja huella de una transacción abortada?

**Prerrequisito:** Capítulo 4 (Incremental Load): el polling es la consulta con watermark.

**Vistas:** Mecanismos · Diagrama · Comparador de estrategias · Matriz de reconciliación (abre en «Mecanismos»)

**Variantes:**

- `polling` · Seguir el polling: Los tres mecanismos se evalúan sobre el mismo guion (con la transacción abortada A201 y el DELETE de C103) y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir el polling muestra las consultas por cursor y por qué el DELETE no deja nada que leer.
- `triggers` · Seguir los triggers: Los tres mecanismos se evalúan sobre el mismo guion (con la transacción abortada A201 y el DELETE de C103) y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir los triggers muestra la escritura adicional en el origen (también en la transacción que aborta) y la lectura por change_seq.
- `log` · Seguir la lectura del log: Los tres mecanismos se evalúan sobre el mismo guion (con la transacción abortada A201 y el DELETE de C103) y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir el log muestra que el conector lee la sentencia de A201, la retiene y la descarta al leer el ROLLBACK.

**Guion sugerido**

- Antes de reproducir, pida predecir qué hará cada mecanismo con el DELETE y con la transacción abortada.
- Seguir el polling: observe en la matriz que ninguna consulta devuelve T003; el DELETE no deja una fila que leer.
- Seguir los triggers: compare las escrituras adicionales del origen con las sentencias del guion; incluyen la de la transacción abortada.
- Seguir el log: avance hasta el ROLLBACK de A201 y observe que el conector había leído la sentencia y ahora la descarta.
- En la matriz de captura pregunte qué dato ve cada mecanismo y cuál es el costo que paga por verlo.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. El polling deja 6 filas y 365.000 COP (+75.000 COP): T003 se eliminó en el origen y la consulta no la ve. Los triggers (5 filas, 0 COP) y el log (5 filas, 0 COP) retiran la clave. Ninguno propaga la transacción A201 abortada, pero por razones distintas: el trigger escribe en la misma transacción y el ROLLBACK descarta su fila, el log conserva la sentencia y el conector la descarta al leer el ROLLBACK (1 cambio descartado). Costo: el trigger agrega 6 escrituras al origen, también por la sentencia de A201, y el polling lee 8 filas de la tabla frente a 9 los triggers y 4 el log (el snapshot inicial; después solo el registro).

**Limitaciones**

- Principio general: en un motor real el trigger y la transacción comparten el mismo desenlace y el log lógico entrega solo transacciones confirmadas; el modo del conector que emite cada sentencia al leerla (as-read) se trata en el capítulo 6 como antipatrón.
- Principio general: un trigger cuya tabla de cambios se lee por secuencia también puede perder una transacción larga: la secuencia (change_seq) se asigna al escribir la fila de cambios, no al confirmar, de modo que una transacción que confirma tarde queda por debajo del watermark; el log, ordenado por posición de confirmación, no tiene ese problema. Los triggers también agregan escritura y contención en el origen.
- Decisión del escenario: el polling usa el cursor por marca temporal sin tratamiento de eliminaciones, para mostrar su límite; no se generaliza a sistemas incrementales que sí gestionan eliminaciones (capítulo 9).
- Decisión del escenario: los tres mecanismos entregan al mismo destino con aplicación idempotente; no se compara la latencia ni la contención de escritura que los triggers introducen en una carga real.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q5-1`, `q5-2`, `q5-3`

### Capítulo 6 · Transaction Log

**Objetivo:** Relacionar posiciones, operaciones y transacciones del log y distinguir una operación escrita de una transacción confirmada, separando la posición del log del offset de la cola y del checkpoint.

**Pregunta guía:** ¿Cuándo una operación del log se convierte en un evento: al escribirse o al confirmarse su transacción?

**Prerrequisito:** Capítulo 2 (Cambios operacionales): qué cambia el estado confirmado y qué solo queda escrito en el log.

**Vistas:** Log Explorer · Diagrama (abre en «Log Explorer»)

**Variantes:**

- `base` · Base: cuatro transacciones confirmadas: Muestra el log más simple: cada transacción es BEGIN, sus operaciones y COMMIT. Sirve para ver que una posición no es un evento y que el offset y el checkpoint son contadores aparte.
- `aborted` · Con A201: una transacción abortada: Añade A201, que termina en ROLLBACK: sus operaciones están en el log, pero el conector las retiene y las descarta. Distingue operación escrita de transacción confirmada.
- `as-read` · Con A201, emitiendo sin esperar el COMMIT (as-read): Incidente 8: el conector emite cada operación al leerla. El ROLLBACK de A201 llega tarde: el evento ya salió y el destino aplica un valor que el origen nunca confirmó.

**Guion sugerido**

- Antes de reproducir, pida predecir cuántos eventos saldrán del log completo del guion base, que tiene 13 registros.
- Detenga la reproducción entre el BEGIN y el COMMIT de una transacción: las operaciones ya están en el log (están escritas) pero el conector las muestra «retenidas». Pregunte si ese cambio ya es visible en el destino.
- En la variante con A201 avance hasta la posición del ROLLBACK y compare lo que hace el conector con A201 y con C102.
- Compare tres números tras C103: la posición de su DELETE, el offset de su evento y el checkpoint. Insista en que cuentan cosas distintas.
- Cambie a la variante as-read y repita A201: el evento ya salió cuando llega el ROLLBACK. Abra la pestaña Diagrama y observe la divergencia del destino.

**Conclusión del capítulo:** El log termina con 13 registros: 5 operaciones de datos y 8 de control (BEGIN, COMMIT, ROLLBACK), repartidos en 4 transacciones confirmadas y 0 abortadas. El conector emitió 5 eventos. Cada evento nació al leer un COMMIT, no al escribirse la operación: el destino coincide con el origen (5 filas, 290.000 COP). La última posición escrita es la 13, el último offset emitido el 9 y el checkpoint final es (offset 9, commitLsn 13): contadores distintos que no se restan para contar eventos.

**Limitaciones**

- Principio general: el log de un motor real es físico (en PostgreSQL, el WAL, cuyo LSN es un desplazamiento en bytes); un conector lee una decodificación lógica que entrega los cambios agrupados por transacción. Aquí solo se modela esa vista lógica.
- Decisión del escenario: BEGIN se muestra como un registro del log por claridad; en PostgreSQL el WAL no tiene un registro BEGIN propio (lo emite el plugin de salida de la decodificación lógica).
- Decisión del escenario: las posiciones son enteros sintéticos y consecutivos por convención declarada; en un motor real son opacas y no se pueden restar para contar registros ni eventos. Por eso la vista cuenta registros y eventos.
- La variante as-read es un caso didáctico (incidente 8): algunos motores pueden entregar cambios de transacciones todavía abiertas, pero el consumidor tendría que conocer su desenlace; aquí el consumidor no lo espera.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q6-1`, `q6-2`, `q6-3`, `q6-4`

### Capítulo 7 · Snapshot inicial

**Objetivo:** Determinar si la transición del snapshot al log deja huecos o duplicados efectivos, a partir del corte, de las filas leídas con su instante y de las transacciones concurrentes.

**Pregunta guía:** ¿Cada cambio confirmado mientras se lee la tabla llega al destino una sola vez?

**Prerrequisito:** Capítulo 6 (Transaction Log): posiciones del log, operaciones y transacciones confirmadas.

**Vistas:** Snapshot Inspector · Matriz de reconciliación · Diagrama (abre en «Snapshot Inspector»)

**Variantes:**

- `consistent-cut` · Corte consistente (consistent-cut): Referencia correcta: todas las filas se leen en el estado de una posición L y el streaming continúa desde L + 1. Los cambios concurrentes llegan por el log, sin hueco ni solapamiento.
- `fuzzy-from-start` · Lectura fuzzy, streaming desde el inicio: Cada fila se lee en su instante y el streaming arranca en la posición registrada al inicio: no hay hueco, pero hay solapamiento. Aquí el consumidor versionado lo absorbe.
- `fuzzy-append` · Lectura fuzzy desde el inicio, aplicada con append: Misma lectura que la anterior, pero el consumidor no compara versiones: el solapamiento se vuelve duplicado efectivo. Permite comparar un solapamiento efectivo con uno absorbido.
- `fuzzy-from-end` · Lectura fuzzy, streaming desde el final: Incidente 2: el streaming arranca al terminar la lectura. Un cambio confirmado sobre una fila ya leída y una inserción durante la lectura no llegan por ningún camino: hueco.
- `restart` · Interrumpido y reiniciado con corte nuevo: Incidente 1, recuperación: tras la interrupción el snapshot empieza de nuevo con un corte nuevo y converge sin huecos ni duplicados efectivos.
- `resume-without-cut` · Interrumpido y reanudado sin registrar corte: Incidente 1: la lectura continúa en otro instante sin registrar un corte nuevo. Mezcla filas de cortes distintos y el destino diverge.
- `log-only` · Solo log, sin snapshot (snapshot.mode none): Contraejemplo de «CDC reemplaza al snapshot»: el conector solo lee el log desde el inicio y no copia la tabla. Las filas que ya existían y no cambian (aquí T007) nunca llegan al destino.

**Guion sugerido**

- Antes de reproducir, pida predecir qué cambios concurrentes (C102, C103, C104) llegarán por el log y cuáles ya están dentro de las filas leídas.
- Detenga la reproducción en la primera fila leída: pregunte en qué instante la leyó y qué cambios ocurren después de ese instante.
- Compare «Corte consistente» y «Lectura fuzzy, streaming desde el inicio»: en la segunda aparece un solapamiento y el consumidor lo absorbe por versión. Active «aplicada con append» y observe cómo el mismo solapamiento duplica filas.
- Pase a «streaming desde el final»: no hay solapamiento, pero T001 y T009 no llegan. Pregunte qué evidencia del inspector lo anticipaba antes de mirar la reconciliación.
- Interrumpa y compare reiniciar con corte nuevo con reanudar sin corte: en el segundo, las filas leídas después de la pausa están en otro instante que las anteriores.

**Conclusión del capítulo:** El corte vigente quedó en la posición 3 y el streaming continúa desde la posición 4. De los 4 cambios confirmados desde que empezó la lectura: 0 hueco(s), 0 solapamiento(s) (0 efectivo(s), 0 absorbido(s) por la versión), 0 cubierto(s) por la fila leída y 4 que llega(n) solo por el log. Al corte (42.000 ms) el destino coincide con el origen (5 filas, 290.000 COP).

**Limitaciones**

- Principio general: no todos los conectores usan el mismo protocolo de snapshot (bloqueos de tabla, snapshot exportado por el slot de replicación, snapshot incremental por marcas de agua tipo DBLog); el simulador no reproduce ninguno y solo modela sus resultados lógicos.
- Decisión del escenario: la lectura es deliberadamente lenta (varios segundos entre filas) para que haya transacciones confirmadas durante ella; un snapshot real puede tardar minutos u horas, con más oportunidades de solapamiento y de hueco.
- Decisión del escenario: el solapamiento solo es inocuo con aplicación versionada; con append o sin versión se vuelve duplicado efectivo.
- El SQL del listado «Snapshot consistente» es ilustrativo en dialecto PostgreSQL declarado (slot de replicación y snapshot exportado); nunca es la configuración real de un conector.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q7-1`, `q7-2`, `q7-3`, `q7-4`, `q7-5`

### Capítulo 8 · Eventos de cambio

**Objetivo:** Leer en un evento de cambio la operación, las imágenes before y after, las cuatro identidades, la versión y los cuatro tiempos, y decir qué campos faltan según la imagen anterior configurada.

**Pregunta guía:** ¿Qué dice un evento de cambio sobre el valor anterior, quién lo originó y cuándo ocurrió cada paso?

**Prerrequisito:** Capítulo 6 (Transaction Log): posiciones del log y transacciones confirmadas.

**Vistas:** Change Event Inspector · Diagrama (abre en «Change Event Inspector»)

**Variantes:**

- `full` · Imagen anterior completa: Referencia: el evento de un UPDATE o un DELETE trae la fila anterior completa (equivale a REPLICA IDENTITY FULL). Permite leer qué valor cambió y cuánto.
- `key-only` · Imagen anterior solo con la clave: Modelo de la identidad de réplica por defecto de PostgreSQL: before solo identifica la fila. El evento sigue siendo válido para el destino, pero no dice qué valor había antes.

**Guion sugerido**

- Pida elegir en la lista el evento del UPDATE de T001 y leer en voz alta cuatro cosas: la operación, qué trae before, quién lo originó (transacción) y a qué fila se refiere.
- Cambie a «solo la clave» y repita: ¿qué dejó de poder responder el evento? Pregunte si eso cambia el estado final del destino.
- Pida ordenar los cuatro tiempos de un evento y explicar cada intervalo: modificación a COMMIT (la transacción estuvo abierta), COMMIT a captura (latencia del conector), captura a aplicación (cola y consumidor).
- Compare un evento r (snapshot) con uno c: qué campos no aplican a cada uno y por qué.
- Cierre con las cuatro identidades: eventId, (posición, secuencia), transacción y clave. Pregunte cuál cambiaría si el conector releyera el mismo registro del log.

**Conclusión del capítulo:** El guion produce 9 eventos: 4 lecturas de snapshot (r), 2 creaciones (c), 2 actualizaciones (u) y 1 eliminaciones (d). Con la imagen anterior completa, el before del UPDATE de T001 trae txn, cliente, importe, row_version, y el after trae txn, cliente, importe, row_version. En el UPDATE de T001 los cuatro tiempos son modifiedAt 40.000 ms, commitTime 42.000 ms, capturedAt 42.100 ms y appliedAt 42.110 ms (110 ms del COMMIT a la aplicación). El destino coincide con el origen (5 filas, 290.000 COP): la imagen anterior no cambia el estado final, cambia lo que el evento permite explicar.

**Limitaciones**

- Principio general: el formato real del evento depende del producto (Debezium, decodificación lógica de PostgreSQL, etc.). Este JSON es ilustrativo, inspirado en la idea de un sobre con before, after, operación y origen; no es el formato de ninguno.
- Decisión del escenario: la identidad de réplica por defecto de PostgreSQL solo entrega la clave de la fila anterior (y solo si la clave cambia); aquí se modela como «solo la clave» en cada UPDATE y DELETE. Con REPLICA IDENTITY FULL el log trae la fila completa.
- Decisión del escenario: appliedAt no viaja en el evento; se muestra junto a los otros tiempos porque el destino lo registra al aplicarlo. El «tiempo del evento» de negocio (la fecha de la venta) no se modela.
- eventId identifica la emisión: una re-captura del mismo registro del log produce otro eventId, pero la misma posición del log y la misma secuencia dentro de la transacción.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q8-1`, `q8-2`, `q8-3`, `q8-4`

### Capítulo 9 · Eliminaciones

**Objetivo:** Comparar el DELETE físico, el borrado lógico, la tabla de eliminados (tombstone) y la captura mediante el log, y explicar qué huella deja cada uno y cuál lectura la detecta.

**Pregunta guía:** ¿Qué deja un DELETE para que alguien pueda enterarse de que la fila ya no existe?

**Prerrequisito:** Capítulo 4 (Incremental Load) y capítulo 8 (Eventos de cambio): el cursor lee filas; un evento de cambio puede describir un borrado.

**Vistas:** Eliminaciones · Diagrama · Comparador de estrategias · Matriz de reconciliación (abre en «Eliminaciones»)

**Variantes:**

- `none` · Seguir el DELETE sin tratamiento: Los cuatro tratamientos del DELETE de C103 se evalúan sobre el mismo guion y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir el polling sin tratamiento (incidente 5) muestra que ninguna consulta devuelve la fila eliminada.
- `soft` · Seguir el borrado lógico: Los cuatro tratamientos del DELETE de C103 se evalúan sobre el mismo guion y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Añade una quinta tarjeta con el borrado lógico en el que la aplicación no actualiza updated_at, porque es la condición de la que depende esta técnica y sin ella falla igual que el DELETE físico.
- `tombstone` · Seguir la tabla de eliminados: Los cuatro tratamientos del DELETE de C103 se evalúan sobre el mismo guion y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir la tabla de eliminados muestra que la clave sale de la tabla de negocio pero queda registrada en otra, que se consulta con el mismo cursor.
- `cdc` · Seguir la captura mediante el log: Los cuatro tratamientos del DELETE de C103 se evalúan sobre el mismo guion y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción. Seguir el log muestra el evento de borrado con la imagen anterior: la eliminación no necesita una marca en la tabla.

**Guion sugerido**

- Antes de reproducir, pida predecir qué quedará del DELETE de C103 en cada destino.
- Seguir el DELETE sin tratamiento: observe que la consulta tras C103 no devuelve nada y el destino conserva la clave.
- Seguir el borrado lógico: el DELETE llega como una fila más con deleted = true; compare con la tarjeta en que la aplicación no actualiza updated_at.
- Seguir la tabla de eliminados y el log: compare qué lectura detecta la clave y cuánto cuesta cada una.
- En la matriz de reconciliación compare la categoría de la clave eliminada en los cuatro destinos.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. El DELETE físico sin tratamiento deja 6 filas y 365.000 COP (+75.000 COP): T003 sigue en el destino y la divergencia es silenciosa. El borrado lógico (5 filas, 0 COP), la tabla de eliminados (5 filas, 0 COP) y el log (5 filas, 0 COP) la retiran. Volumen leído: 8 filas la consulta sin tratamiento, 9 el borrado lógico, 9 la tabla de eliminados y 4 el log, que no consulta la tabla.

**Limitaciones**

- Principio general: no se generaliza a sistemas incrementales que sí gestionan eliminaciones por otros medios (por ejemplo, herramientas de integración que comparan claves o vigilan una columna de estado); aquí el cursor es una consulta simple por marca temporal.
- Principio general: la tabla de eliminados y el borrado lógico requieren cambios en la aplicación o en el origen y crecen con el tiempo; una política de purga debe garantizar que ya se propagaron antes de borrar la huella.
- Decisión del escenario: el mismo DELETE (C103) se evalúa con los cuatro tratamientos; no se simulan reinserciones de la clave eliminada ni eliminaciones en cascada. El cursor compuesto no cambia el resultado, porque el problema no es el orden sino la ausencia de la fila.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q9-1`, `q9-2`, `q9-3`

### Capítulo 10 · Ordenamiento

**Objetivo:** Predecir el estado del destino con reentrega, desorden y versiones en conflicto, y explicar por qué el tiempo de llegada de los eventos no basta para ordenarlos.

**Pregunta guía:** ¿Qué valor queda en el destino si el último evento en llegar no es el último que ocurrió?

**Prerrequisito:** Capítulo 8 (Eventos de cambio): identidades del evento y versión [commitLsn, seq].

**Vistas:** Ordenamiento · Recovery Timeline · Matriz de reconciliación (abre en «Ordenamiento»)

**Variantes:**

- `in-order` · En orden: la llegada coincide con el orden lógico: Línea base sin incidentes: la cola entrega en el orden de emisión y las dos políticas coinciden con el origen. Sirve para ver qué aspecto tiene una llegada que respeta el orden lógico antes de romperlo.
- `duplicate` · Entrega duplicada de un evento (incidente 6): La cola entrega dos veces el offset 5 (T008). Compara tres políticas: la versionada descarta la repetición; la ciega la reescribe con el mismo valor (idempotente, aunque escribe de más); append añade otra fila. Enseña que repetir un evento no daña si aplicarlo es idempotente.
- `reorder` · Desorden de dos eventos de la misma clave (incidente 7): T002 recibe dos actualizaciones (C102 y C102b) que llegan invertidas. Es la variante que separa el tiempo de llegada del orden lógico: la política ciega retrocede el valor y la versionada lo conserva.
- `ties` · Marca updated_at igual en transacciones distintas: C101 (T008) y C101b (T010) dejan el mismo updated_at porque el origen lo trunca a 1000 ms, y sus eventos llegan invertidos. Muestra que una marca de tiempo empatada no ordena y que, al ser claves distintas, el orden entre ellas no cambia el estado final: lo que importa es el orden por clave.
- `reinsert` · Borrado, reinserción y evento tardío (incidente 17): T003 se actualiza (C100) y se elimina (C103); el evento de la actualización llega después del borrado. Con corte a los 45 000 ms (antes de la reinserción de C105) muestra el efecto del marcador de borrado: sin él la clave reaparece con el valor antiguo.

**Guion sugerido**

- Antes de reproducir la variante de desorden, pida predecir el importe final de T002 con cada política y justificarlo con las versiones.
- En la vista Ordenamiento compare la fila de la secuencia de llegada con la secuencia lógica: la diferencia es el desorden.
- Muestre que el evento obsoleto no es un error: el consumidor versionado lo descarta con una decisión visible.
- Cambie a la variante de marcas iguales y pregunte si el orden entre T008 y T010 afecta al destino: separa orden por clave de orden global.
- Cierre con la variante de borrado y reinserción: sin marcador de borrado la clave resucita.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. Con la llegada en orden (0 llegadas tardías, 0 repetidas) la aplicación versionada y la ciega dejan 5 filas y 290.000 COP, sin divergencias: mientras la llegada respete el orden, comparar versiones no cambia el resultado; su utilidad aparece cuando la llegada se repite o se desordena.

**Limitaciones**

- Principio general: la cola de un sistema real puede repartir los eventos en varias particiones; el orden se garantiza, como mucho, dentro de cada partición, y la entrega suele ser al menos una vez. Aquí hay una sola partición y el desorden y la repetición los provoca el escenario de forma determinista.
- Decisión del escenario: la versión [commitLsn, seq] es la de este simulador; otros sistemas usan otra identidad del cambio (posición del log, secuencia por clave, marca del productor). Las marcas de tiempo del origen no ordenan: una resolución gruesa produce empates, como en la variante de marcas iguales.
- Orden por clave, por partición y global son garantías distintas: el simulador solo ofrece orden por clave, y lo hace por la política de aplicación, no por el transporte. No se modela ninguna restricción entre filas que exigiera un orden global.
- Deduplicación, idempotencia, semántica de entrega y garantía de procesamiento son cuatro conceptos diferentes: descartar un evento ya visto no es lo mismo que aplicar un evento de forma que repetirlo no cambie nada, ni que cuántas veces entrega la cola.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`

### Capítulo 11 · Checkpoints e idempotencia

**Objetivo:** Explicar por qué un offset confirmado no garantiza un efecto único y determinar, para cada orden entre commit y checkpoint, si un fallo pierde eventos o los repite.

**Pregunta guía:** ¿Qué ocurre con un evento si el consumidor falla justo antes o justo después de confirmar su efecto?

**Prerrequisito:** Capítulo 10 (Ordenamiento) y el simulador Medallion (idempotencia por lote).

**Vistas:** Checkpoint Explorer · Recovery Timeline · Matriz de reconciliación (abre en «Checkpoint Explorer»)

**Variantes:**

- `after-persist` · Fallo tras persistir y antes del checkpoint (incidente 10): El consumidor falla después de confirmar C102 en el destino y antes de persistir el checkpoint. La cola reentrega: con append el efecto se repite, con la aplicación versionada se descarta y con el checkpoint en el mismo commit ni siquiera hay reentrega. Es la variante que separa "el offset no avanzó" de "el efecto se duplicó".
- `before-commit` · Checkpoint antes del commit (incidente 11): Mismo fallo, distinto orden entre checkpoint y commit. Con el checkpoint primero, el offset acredita un evento que nunca llegó al destino y la reentrega no lo recupera; con el checkpoint después, el evento se reentrega. Enseña que el orden de esas dos escrituras decide si se pierde algo.
- `before-persist` · Fallo antes de persistir (incidente 9): El consumidor falla antes del commit del destino. Como el checkpoint no avanzó, el evento se reentrega y no se pierde nada, con las dos políticas correctas. Es el contraste con la variante anterior: la reentrega es la consecuencia deseada de un checkpoint tardío, no un defecto.
- `restart` · Reinicio del conector con re-captura (incidente 19): El conector se reinicia desde un checkpoint anterior y vuelve a capturar cambios ya entregados con eventId nuevos. A diferencia de la reentrega de la cola, es otro mecanismo de repetición: la deduplicación por eventId no lo reconoce, la de posición sí y la aplicación versionada lo absorbe aunque la deduplicación falle.

**Guion sugerido**

- Pida predecir, antes de reproducir la primera variante, cuántas veces se aplica el cambio del offset 6 con cada política.
- En el Checkpoint Explorer compare la columna «Checkpoint» con la de efecto: un offset acreditado sin efecto es la evidencia del checkpoint prematuro.
- En el Recovery Timeline siga el orden fallo, reintento, reentrega, aplicación o descarte y confirmación.
- Contraste las dos variantes de fallo antes del commit: lo único que cambia es si el checkpoint se persistió primero.
- Cierre con el reinicio del conector: explique que la deduplicación por eventId no sirve cuando la re-captura genera eventId nuevos.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. Tras el fallo, la cola reentrega 1 evento (offset 6). Con la aplicación versionada se descarta (1 descartado, 0 efectos repetidos, 5 filas, 0 divergencias); con append el mismo cambio se aplica 2 veces (1 repetido) y T002 queda con 3 filas; con el checkpoint en el mismo commit no hay reentrega (0) y el cambio se aplica una sola vez (0 repetidos). El offset no avanzó en ninguno de los tres: lo que cambia es si aplicar de nuevo es inofensivo.

**Limitaciones**

- Principio general: un offset o checkpoint confirmado no garantiza por sí mismo un efecto único. Lo que garantiza que repetir sea inofensivo es la idempotencia de la aplicación (o confirmar datos y checkpoint en la misma transacción), no el checkpoint.
- Terminología: deduplicación (descartar lo ya visto), idempotencia (repetir no cambia el estado), semántica de entrega (al menos una vez, como máximo una vez) y garantía de procesamiento (qué efecto queda en el destino) son conceptos distintos. Se usa «efectivamente una vez» para el efecto, no «exactamente una vez», que el simulador no afirma ni promete.
- Decisión del escenario: before-commit equivale aquí a como máximo una vez; after-commit, a al menos una vez; aplicación versionada o checkpoint en la misma transacción, a efecto efectivamente una vez. En sistemas reales eso depende de que el destino admita transacciones que incluyan el checkpoint, lo cual no siempre ocurre.
- Hay dos mecanismos de repetición distintos: la reentrega de la cola (mismo eventId) y el reinicio del conector desde un checkpoint anterior (eventId nuevos). El simulador conserva el conjunto de eventId vistos en el mismo commit del destino.
- Con append cada cambio es una fila (una tabla de historial), de modo que la reconciliación marca como duplicadas claves con actualizaciones legítimas; el efecto repetido se mide aparte, contando aplicaciones del mismo cambio.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q11-1`, `q11-2`, `q11-3`, `q11-4`

### Capítulo 12 · Atomicidad

**Objetivo:** Detectar un estado intermedio inconsistente del destino y relacionarlo con el límite de commit y con el momento del checkpoint.

**Pregunta guía:** ¿Puede alguien consultar el destino entre las dos operaciones de una misma transacción de origen?

**Prerrequisito:** Capítulo 6 (Transaction Log): operaciones y transacción confirmada.

**Vistas:** Transaction Boundary Viewer · Recovery Timeline · Matriz de reconciliación (abre en «Transaction Boundary Viewer»)

**Variantes:**

- `atomic` · Sin fallos: un commit por transacción o por evento: Sin ningún fallo, compara el límite transaccional del destino. C104 tiene dos operaciones: con un commit por transacción aparecen juntas; con un commit por evento hay un instante en que el destino ya tiene una y no la otra. Reúne las variantes «atomic» y «per-event» porque lo que enseña es el contraste entre ambas.
- `crash-between` · Fallo entre las sentencias de C104 (incidente 12): El consumidor falla entre las dos operaciones de C104. Con un commit por evento el destino queda con la transacción a medias hasta la reentrega; con atomic lo que estaba en memoria se descarta y ningún estado intermedio llegó a ser visible.
- `same-transaction` · Commit del destino correcto y checkpoint que falla: El destino confirma C104 completa y el consumidor falla en ese instante. Con el checkpoint en el mismo commit no queda nada por repetir; con el checkpoint aparte, la cola reentrega la transacción entera y la aplicación versionada la descarta. Muestra que el límite de la transacción de destino puede incluir también el checkpoint.
- `checkpoint-early` · Checkpoint confirmado antes de persistir C104: El checkpoint acredita las dos operaciones de C104 y el consumidor falla antes de su commit: el destino pierde la transacción completa. Contrasta una pérdida con las inconsistencias temporales de las variantes anteriores, que se corrigen solas.

**Guion sugerido**

- Antes de reproducir, pida predecir qué valores tendrán T001 y T009 en el destino entre los dos commits de C104 con un commit por evento.
- En el Transaction Boundary Viewer seleccione la última operación del primer commit de C104: es el estado temporalmente inconsistente.
- Con la variante de fallo entre sentencias, compare cuánto dura esa condición con un commit por evento y que con atomic no llega a existir.
- Con la variante del checkpoint en el mismo commit, muestre que desaparece la reentrega.
- Cierre con la pérdida del checkpoint previo al commit: no es una inconsistencia temporal, es un destino que ya no converge.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. Sin fallos, el destino con un commit por transacción hace 8 commits y deja 0 estados a medias; con un commit por evento hace 9 y deja 1 (C104 1/2): entre ambos commits el destino tuvo T001 actualizada y T009 ausente, un estado que el origen nunca tuvo. Las dos terminan con 5 filas y 0 COP de diferencia: la inconsistencia es temporal.

**Limitaciones**

- Principio general: no todo sistema CDC conserva los límites transaccionales en el consumidor. Muchos entregan eventos por fila, sin el tamaño de la transacción, y entonces el destino no puede aplicar de forma atómica; el simulador lo refleja rechazando «atomic» con eventos emitidos sin esperar el COMMIT.
- Decisión del escenario: «atomic» acumula los eventos de una transacción hasta tener su tamaño y los aplica en un solo commit del destino. Un estado intermedio solo se llama temporalmente inconsistente aquí cuando alguna transacción de origen aparece a medias; el simulador no modela lectores concurrentes ni niveles de aislamiento del destino.
- Un offset confirmado no garantiza por sí mismo un efecto único: que el checkpoint comparta el commit con los datos es lo que evita repetir, no el offset.
- Terminología: atomicidad (todo o nada en un commit), idempotencia (repetir no cambia el estado), deduplicación y semántica de entrega son conceptos distintos; se habla de efecto «efectivamente una vez», no «exactamente una vez».
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q12-1`, `q12-2`, `q12-3`, `q12-4`

### Capítulo 13 · Evolución de esquemas

**Objetivo:** Predecir el efecto de cada cambio de esquema del productor en un consumidor tolerante, uno estricto y dos ingenuos (por nombre y por posición), y detectarlo con la reconciliación.

**Pregunta guía:** ¿Qué hace cada consumidor cuando, a mitad del log, el productor cambia el esquema?

**Prerrequisito:** Capítulo 8 (Eventos de cambio)

**Vistas:** Esquemas · Diagrama · Matriz de reconciliación (abre en «Esquemas»)

**Variantes:**

- `optional` · Columna opcional (incidente 13): Cambio compatible: añade canal (admite nulos). Enseña que un consumidor estricto bloquea la replicación aunque el cambio no dañe a nadie, mientras los otros tres lo ignoran sin error.
- `required` · Columna obligatoria con valor por defecto: Añade canal NOT NULL DEFAULT 'web'. Los eventos anteriores no llevan la columna y los nuevos sí, con el valor 'web': enseña que el valor por defecto no evita el rechazo del estricto ni afecta a quien lee solo las columnas que conoce.
- `type` · Cambio de tipo: importe viaja como texto decimal. Enseña que tolerante convierte con una regla declarada y que los ingenuos aplican el texto como si fuera el número: el destino cambia de tipo sin error.
- `rename` · Renombramiento (incidente 14): cliente pasa a customer_id. Enseña que el consumidor por nombre deja cliente nulo con la suma intacta, y que el consumidor por posición, por casualidad, no se entera.
- `drop` · Eliminación de columna: Se elimina cliente. Enseña que el consumidor por posición desplaza los valores (cliente recibe el importe, importe recibe la versión) y que incluso el tolerante pierde el dato de las filas nuevas.

**Guion sugerido**

- Antes de reproducir, pida predecir qué hará cada consumidor con los dos eventos de esquema nuevo.
- En la variante de renombramiento compare la columna «Diferencia (COP)» con la de claves distintas: el total puede coincidir y los valores no.
- En la variante de eliminación de columna abra el Reconciliador y lea qué valor ocupa cada columna en el consumidor por posición.
- Con el estricto, pregunte qué ocurre con los eventos que llegan detrás del rechazado: se conservan sin aplicar y el checkpoint no avanza.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. Consumidor tolerante: sin divergencia; Consumidor estricto: no evaluable (7 eventos aplicados); Consumidor ingenuo por nombre: sin divergencia; Consumidor ingenuo por posición: sin divergencia. El consumidor bloqueado aplicó 7 de 9 eventos: los demás quedan conservados, sin aplicar.

**Limitaciones**

- Principio general: la evolución de esquemas se gobierna con contratos versionados y reglas de compatibilidad. Un cambio compatible para el productor puede ser incompatible para un consumidor, y el daño suele ser silencioso (valores nulos o desplazados sin error).
- Decisión del escenario: la DDL no viaja como cambio de datos; el simulador anuncia el esquema nuevo con el campo schemaVersion de cada evento. No hay Schema Registry: cada consumidor declara una versión conocida fija (v1) y el tolerante aplica reglas fijas de renombramiento y de conversión de tipo.
- Decisión del escenario: los consumidores ingenuos son antipatrones didácticos. Con eliminación de columna, incluso el tolerante pierde el dato de cliente en las filas nuevas porque el evento ya no lo trae; solo conserva el valor previo de las filas que ya existían.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q13-1`, `q13-2`, `q13-3`

### Capítulo 14 · Retención y recuperación

**Objetivo:** Distinguir un retraso recuperable de la pérdida de la ventana de recuperación, medir el retraso en milisegundos y en posiciones, y ejecutar la recuperación con un nuevo snapshot y reconciliación.

**Pregunta guía:** Cuando el conector vuelve de una desconexión, ¿sigue disponible la posición que necesita?

**Prerrequisito:** Capítulo 11 (Checkpoints e idempotencia)

**Vistas:** Retención y recuperación · Checkpoint y retención · Diagrama · Matriz de reconciliación (abre en «Retención y recuperación»)

**Variantes:**

- `short` · Desconexión corta (incidente 15): La retención conserva todo el log: al reconectar la posición necesaria sigue disponible. Enseña a medir el retraso (ms y posiciones) y a reconocer un retraso recuperable.
- `long` · Desconexión larga con retención corta (incidente 16): Misma desconexión con una ventana de 3 posiciones: la posición necesaria desaparece y el conector no continúa en silencio. Se compara con la ventana amplia en el mismo instante para ver que lo único distinto es la retención.
- `recovery` · Recuperación con nuevo snapshot: Tras el recovery-required se ejecuta un snapshot consistente, se reanuda desde su corte y se reconcilia. Se contrasta con quien se queda detenido, que nunca llega a un veredicto.

**Guion sugerido**

- Antes de reproducir, pida estimar cuántas posiciones se acumulan durante la desconexión y si el conector podrá continuar.
- En la vista «Checkpoint y retención» compare restartLsn con retainedFrom en el mismo instante: la comparación decide todo.
- Cambie entre la ventana amplia y la corta con la variante «Desconexión larga»: ambas se ven al mismo tiempo virtual.
- Pida distinguir las dos columnas de retraso: posiciones del log y milisegundos virtuales no se pueden convertir entre sí.

**Conclusión del capítulo:** Al corte (42.000 ms) el origen tiene 5 filas y 290.000 COP. La desconexión de 30.000 ms deja al conector hasta 10 posiciones atrás (a los 42.000 ms) y el cambio pendiente más antiguo espera hasta 24.510 ms (a los 45.010 ms): son dos medidas distintas. Como la posición necesaria 4 sigue retenida (primera disponible 1), el conector se pone al día: 5 de 5 claves coinciden, diferencia 0 COP.

**Limitaciones**

- Principio general: en un motor real la retención del log (o de los segmentos de WAL que un slot de replicación obliga a conservar) es una decisión de capacidad: conservar más protege la recuperación y consume disco. Perder la posición necesaria obliga a rehacer el destino desde un snapshot.
- Decisión del escenario: la ventana fija (keepLast) modela motores cuya retención no depende del consumidor. En PostgreSQL con slot de replicación el riesgo por defecto es otro: un consumidor detenido hace que el origen conserve WAL sin límite y llene su disco; solo si se configura max_slot_wal_keep_size el slot puede pasar a estado lost, lo que se parece al escenario aquí modelado.
- Decisión del escenario: la retención se define por el número de posiciones recientes (keepLast), el conector solo comprueba la retención al reconectar y el retraso en milisegundos es tiempo virtual del simulador, no un tiempo real.
- Decisión del escenario: la recuperación es un nuevo snapshot consistente que reemplaza el destino en un solo paso y reinicia el checkpoint; no se modela la recuperación parcial ni el reenvío manual desde otra fuente.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q14-1`, `q14-2`, `q14-3`

### Capítulo 15 · Reconciliación y gobernanza

**Objetivo:** Clasificar las divergencias por clave entre el destino y el estado esperado del oráculo y asignar a cada categoría su responsable de decisión, su acción y la evidencia que debe adjuntarse.

**Pregunta guía:** ¿Qué categoría tiene cada clave que no coincide, cuánto dinero difiere y quién debe decidir qué hacer?

**Prerrequisito:** Capítulos 1 a 14; simulador Medallion (gobernanza).

**Vistas:** Matriz y diferencia · Gobernanza (abre en «Matriz y diferencia»)

**Variantes:**

- `inc-sin-borrados` · Incremental sin borrados: Una eliminación que la consulta incremental no ve deja una clave de más en el destino: enseña la categoría de excedente («sobra») y su diferencia monetaria, con CDC al lado como referencia.
- `edicion-manual` · Edición manual en el destino: Una escritura fuera de la canalización (incidente 18) deja una clave con un valor distinto que ningún evento corrige: enseña la categoría «distinta» y que el pipeline sano no se autorrepara.
- `append-duplicado` · Append con evento duplicado: El mismo evento entregado dos veces con escritura append duplica filas; con escritura versionada no: enseña la categoría «duplicada» y que la política de escritura la evita.
- `bloqueo-esquema` · Bloqueo por esquema: Un consumidor estricto bloquea ante un esquema nuevo y la reconciliación no emite veredicto: enseña «no evaluable» y que la ausencia de veredicto no equivale a cero divergencias.

**Guion sugerido**

- Empiece por la variante «Incremental sin borrados» y pida predecir la categoría y la diferencia en COP antes de abrir la matriz.
- Avance a mitad de la reproducción de una variante con CDC: algunas claves aparecen como pendientes (todavía no aplicadas) y no son una divergencia.
- En «Edición manual» pregunte por qué un CDC sano no corrige la clave: no hay cambios nuevos en el origen que lo obliguen.
- En «Append con evento duplicado» compare las dos escrituras: la política de escritura decide si el duplicado se vuelve una fila.
- En «Bloqueo por esquema» insista en que sin veredicto no hay cifras: ni 0 divergencias ni coincidencia.
- Abra la vista Gobernanza en cada variante y pida justificar quién decide y qué evidencia adjuntaría antes de leer la tabla.

**Conclusión del capítulo:** Al corte 42.000 ms el origen confirmado tiene 5 filas y 290.000 COP. «Incremental sin detección de borrados»: 1 sobra en destino (T003), con una diferencia de +75.000 COP. «CDC basado en log»: todas las claves coinciden con el origen (diferencia 0 COP). La categoría dice qué ocurrió, no por qué: cada una tiene quien decide, quien ejecuta y una evidencia que adjuntar, y una reconciliación sin divergencias solo prueba que la copia es fiel, no que el dato sea de buena calidad.

**Limitaciones**

- Principio general: la reconciliación verifica la fidelidad de la copia frente al origen; no sustituye las validaciones de calidad (validez, unicidad de negocio, completitud), que se hacen aparte.
- Decisión del escenario: el reparto de responsabilidades (propietario del origen, equipo de plataforma, data steward) es una asignación ilustrativa y razonada; en una organización real los roles y los umbrales los fija su política de gobierno de datos.
- Decisión del escenario: el estado esperado lo calcula un oráculo que aplica las transacciones confirmadas del guion; en producción el esperado sale de una lectura consistente del origen o de sumas de control, con sus propios costos y retrasos.
- Decisión del escenario: «pendiente» se muestra a mitad de la reproducción (cambios confirmados aún no aplicados); en el corte final de estas variantes no hay claves pendientes, y «no evaluable» exige un destino bloqueado o un conector en recovery-required.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q15-1`, `q15-2`, `q15-3`, `q15-4`

### Capítulo 16 · Laboratorio experimental

**Objetivo:** Formular una hipótesis sobre el resultado de una configuración, registrarla antes de ejecutar y contrastarla con las métricas y con la reconciliación contra el oráculo, distinguiendo lo solicitado, lo aceptado y lo efectivo.

**Pregunta guía:** ¿Qué espero que ocurra con esta configuración y qué parámetro cambiaría el resultado?

**Prerrequisito:** Capítulos 1 a 15.

**Vistas:** Laboratorio (abre en «Laboratorio»)

**Variantes:**

- `referencia` · Referencia: guion base con CDC correcto: Única variante: lo que cambia es la configuración que se elige en el laboratorio, no el guion; el guion base con CDC correcto es un caso de referencia reproducible con los controles.

**Guion sugerido**

- Pida que registren la hipótesis ANTES de ejecutar: una hipótesis acertada por casualidad enseña menos que una errada razonada.
- Empiece con el preset «CDC correcto» y compare su predicción de 0 divergencias; luego «Append con duplicados» y «Esquema incompatible, consumidor estricto».
- Cambie un parámetro cada vez. La semilla fija el guion: dos corridas con la misma semilla y parámetros dan el mismo resultado.
- Compare solicitado, aceptado, efectivo y medido en las proporciones: lo medido sale del guion generado, no del número escrito.
- Pruebe 8.000 operaciones sin y con el volumen experimental para ver el límite ofrecido y su rótulo.
- Con 5.000 operaciones la ejecución puede tardar unos segundos: es la ocasión de mostrar «Ejecutando…».

**Conclusión del capítulo:** En la referencia (guion base con CDC correcto) el destino deja 5 filas y 290.000 COP frente a 5 filas y 290.000 COP del oráculo (diferencia 0 COP). Con la semilla 1 y 100 sentencias, una escritura append con 30 % de eventos duplicados produce 18 claves duplicadas y +1.863.500 COP, mientras que la escritura versionada deja 0 COP. Pedir 50/30/10 de inserción, actualización y eliminación se acepta pero se hace efectivo como 56/33/11: lo solicitado, lo aceptado y lo efectivo son tres valores distintos, y una hipótesis registrada antes de ejecutar es la única forma de saber cuál de sus supuestos falló.

**Limitaciones**

- Decisión del escenario: el laboratorio es un experimento activo. Sus resultados son visibles aunque la evaluación esté bloqueada, porque son la evidencia de lo que quien experimenta configuró; lo que el candado sigue ocultando son la conclusión y la narrativa del caso de referencia. Es la misma decisión que toma el laboratorio de Medallion (R4-12).
- Decisión del escenario: el volumen ofrecido se acota provisionalmente a 5.000 operaciones y registros iniciales; 10.000 (el máximo del motor) se ofrece como experimental y rotulado, pendiente del benchmark de interfaz. El cálculo se hace en el navegador, se difiere un fotograma para mostrar «Ejecutando…» y puede tardar varios segundos.
- Decisión del escenario: la hipótesis se compara solo con cifras (veredicto, claves divergentes y diferencia en COP); no hay evaluación automática del enunciado ni IA. El enunciado queda registrado para la discusión en clase.
- Decisión del escenario: el guion se genera con una semilla (misma semilla y parámetros, mismo resultado), por lo que no reproduce los importes fijos del escenario base; el caso de referencia sí los usa.
- Una sola tabla y una sola partición; las posiciones del log son enteros sintéticos y consecutivos (en un motor real son opacas); sin protocolo de ningún producto; lectura confirmada (read committed) simplificada.
- Los datos son sintéticos (tabla única ventas, cifras en COP) y los listados son ilustrativos: la aplicación simula estos conceptos y no ejecuta SQL, PostgreSQL, Debezium ni ningún motor real.

**Preguntas:** `q16-1`, `q16-2`, `q16-3`, `q16-4`
