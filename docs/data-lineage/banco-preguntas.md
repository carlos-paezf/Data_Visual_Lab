# Banco de preguntas · Data Lineage

Generado desde `content/chapters/*.ts` y `content/questions.ts`. No lo edite a mano: regénerelo con `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`. Las referencias a variantes que lleva el texto en el código se muestran resueltas con la etiqueta del selector SIN el candado, que es lo que ve el docente.

Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.

Total: 49 preguntas (56 claves de elemento).

## Capítulo 1 · Fundamentos de Data Lineage

### q1-1

**Objetivo:** Recorrer el linaje ascendente hasta las fuentes.

**Contexto:** Todos los nodos tienen un tipo; las fuentes son las tablas que entran al pipeline desde un sistema externo.

**Pregunta:** ¿Cuántas fuentes (sistemas de origen) alimentan «Total ventas» y cuáles son?

**Respuesta:** 2 fuentes: crm.clientes y ventas.transacciones. Son los nodos de tipo Fuente a los que llega el recorrido ascendente; el resto son pasos intermedios.

**Por qué:** El linaje ascendente termina donde ya no hay un origen declarado: ahí están las fuentes. Saber cuáles son permite saber a quién preguntar por el dato.

**Cómo comprobarlo:** Abra «Ascendente · de «Total ventas» hacia las fuentes», deje la profundidad completa y lea el tipo de cada nodo del extremo izquierdo.

**Errores frecuentes:**

- Contar todas las tablas alcanzadas como si fueran fuentes.
- Creer que solo el sistema más cercano al indicador interviene.

**Evidencia:** `graph:canvas`

**Oculta bajo el candado:** `graph:summary`, `graph:paths`, `narrative:result`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q1-2

**Objetivo:** Recorrer el linaje descendente hasta los consumidores.

**Contexto:** Los consumidores son las tablas que leen indicadores y no producen ninguna otra.

**Pregunta:** Si CRM dejara de entregar datos, ¿qué consumidores se quedarían sin su cifra?

**Respuesta:** 2 consumidores: consumer.reporte y consumer.tablero. Todos están aguas abajo de crm.clientes: es lo que muestra el recorrido descendente.

**Por qué:** El linaje descendente responde «¿qué se afecta?» antes de cambiar nada. Es la base del análisis de impacto, que se trata más adelante.

**Cómo comprobarlo:** Elija «Descendente · de CRM hacia sus consumidores» (o cambie el sentido) desde crm.clientes con profundidad completa y busque los nodos de tipo Consumidor.

**Errores frecuentes:**

- Pensar que solo se afecta lo que lee la fuente directamente.
- Confundir «alcanzable» con «cambia su cifra»: aquí solo se afirma la dependencia.

**Evidencia:** `graph:canvas`

**Oculta bajo el candado:** `graph:summary`, `graph:paths`, `narrative:result`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q1-3

**Objetivo:** Observar el truncamiento del recorrido: lo que no se muestra se cuenta.

**Contexto:** La profundidad limita cuántos saltos desde el nodo de partida se muestran; el resto no desaparece, se cuenta en la insignia del nodo que lo deja atrás.

**Pregunta:** En el recorrido ascendente desde «Total ventas» con profundidad 1, ¿qué tabla aparece, qué indica la insignia «+n» de su nodo y significa que ahí termina el linaje?

**Respuesta:** Aparece gold.ventas_ciudad; su insignia dice ventas_ciudad («+1»): 1 nodo queda justo más allá del extremo dibujado, y en total la profundidad 1 deja fuera 8 nodos ocultos. No termina ahí: el recorrido sigue hasta las fuentes y lo que no se dibuja se cuenta.

**Por qué:** Un grafo grande no se dibuja entero: se expande desde un nodo, y lo que se deja fuera se cuenta para que nadie crea que el recorrido terminó donde se cortó.

**Cómo comprobarlo:** «Ascendente · de «Total ventas» hacia las fuentes», profundidad 1. Lea la insignia «+n» del nodo extremo y compárela con lo que aparece al elegir la profundidad completa.

**Errores frecuentes:**

- Creer que con profundidad 1 el linaje «termina» en esa tabla.
- Ignorar la insignia de nodos ocultos.

**Evidencia:** `graph:canvas`

**Oculta bajo el candado:** `graph:summary`, `graph:paths`, `narrative:result`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 2 · Metadatos y procedencia

### q2-1

**Objetivo:** Leer la procedencia de un nodo.

**Contexto:** La procedencia identifica la ejecución, el proceso y las versiones de entrada que dieron origen a una versión.

**Pregunta:** ¿Qué ejecución produjo silver.ventas y con qué versiones de entrada?

**Respuesta:** La ejecución R5 (proceso integrate), con dedup.transacciones v1 y raw.clientes v1.

**Por qué:** La procedencia ata una versión a la ejecución que la creó y a las versiones exactas que leyó; sin eso, «de dónde viene» no se puede responder con evidencia.

**Cómo comprobarlo:** En «Silver · una tabla con dos entradas y una columna restringida»: seleccione silver.ventas en el grafo y lea la sección «Procedencia» del inspector del nodo.

**Errores frecuentes:**

- Responder con la tabla de origen sin indicar la versión.
- Confundir el proceso con el instante en que se ejecutó.

**Evidencia:** `graph:canvas`, `graph:inspector`

**Oculta bajo el candado:** `narrative:result`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q2-2

**Objetivo:** Separar metadatos derivados de la ejecución de los declarados por personas.

**Contexto:** Los metadatos de negocio los escribe una persona en el catálogo; los técnicos y operativos salen de lo que el motor ejecutó.

**Pregunta:** Suponga que se reejecuta la integración y su contenido cambia. De los datos de silver.ventas (número de filas, versión y responsable), ¿cuáles se actualizarían solos con la ejecución y cuál quedaría desactualizado sin que nada lo detecte? Justifique.

**Respuesta:** Se actualizarían las filas y la versión, porque las deriva la ejecución; el responsable (Ingeniería de datos) es un metadato de negocio que declara el catálogo y no cambia aunque cambie el contenido.

**Por qué:** Lo que se declara puede quedar desactualizado sin que nada lo detecte; lo que se deriva de la ejecución cambia con ella. Por eso se distinguen.

**Cómo comprobarlo:** Inspeccione el nodo y compare la sección «De negocio» con las de «Técnicos» y «Operativos»: pregúntese de dónde sale cada dato.

**Errores frecuentes:**

- Creer que el catálogo se actualiza solo con la ejecución.
- Creer que todo metadato es verificable.

**Evidencia:** `graph:inspector`

**Oculta bajo el candado:** `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q2-3

**Objetivo:** Reconocer la clasificación como metadato técnico.

**Contexto:** La clasificación de una columna es un dato sobre su estructura: forma parte de los metadatos técnicos del nodo.

**Pregunta:** ¿Qué columnas de silver.ventas están clasificadas como restringidas y a qué familia de metadatos pertenece esa clasificación? ¿Qué cambiaría si la columna se clasificara como pública?

**Respuesta:** documento. Es un metadato técnico: está en la lista de columnas de la familia «Técnicos». Si fuera pública cambiaría esa marca de la columna, no los valores ni la procedencia del nodo.

**Por qué:** La clasificación describe la columna, no cambia lo que la ejecución hizo: es un metadato técnico visible para quien consulte el nodo.

**Cómo comprobarlo:** Inspector de metadatos del nodo: lea la lista de columnas con su clasificación en la familia «Técnicos».

**Errores frecuentes:**

- Confundir la clasificación con un metadato de negocio.
- Creer que clasificar una columna cambia su procedencia.

**Evidencia:** `graph:inspector`

**Oculta bajo el candado:** `narrative:result`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 3 · Linaje de tablas

### q3-1

**Objetivo:** Relacionar las aristas con la operación que las emite.

**Contexto:** Cada arista de este grafo la emite una operación del motor; al avanzar, la aparición de silver.ventas coincide con una sola operación.

**Pregunta:** Avance hasta que aparezca silver.ventas. ¿Qué tablas lo alimentan y qué proceso emite esas aristas?

**Respuesta:** dedup.transacciones y raw.clientes. Las emite el proceso integrate (ejecución R5), en una sola operación de integración.

**Por qué:** Silver no existe antes de la integración: es lo que enseña que el linaje deriva de lo ejecutado y no de un diagrama previo.

**Cómo comprobarlo:** En «S0 · cada arista nace de una ejecución»: avance paso a paso hasta que silver.ventas y sus dos entradas se dibujen; seleccione una de las aristas y lea su evidencia.

**Errores frecuentes:**

- Creer que las aristas existían antes de ejecutarse.
- Atribuirlas a la agregación, que es la operación siguiente.

**Evidencia:** `graph:canvas`

**Oculta bajo el candado:** `graph:edge`, `graph:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q3-2

**Objetivo:** Distinguir una arista confirmada de una declarada y explicar el motivo.

**Contexto:** Cada arista lleva un estado y un motivo que se leen en el lienzo.

**Pregunta:** En «E6 · se pierde la evidencia de la integración», ¿qué estado tienen las aristas que entran a silver.ventas y por qué?

**Respuesta:** declarado: se perdió la evidencia de la ejecución. El catálogo las afirma, pero ninguna ejecución las respalda.

**Por qué:** Una dependencia sin evidencia no desaparece: se degrada y se muestra con su motivo, sin presentarla como confirmada.

**Cómo comprobarlo:** En «E6 · se pierde la evidencia de la integración»: seleccione cada arista que entra a silver.ventas y lea su estado y su motivo; compárelas con las demás.

**Errores frecuentes:**

- Creer que el grafo omite lo que no puede confirmar.
- Creer que declarado significa falso.

**Evidencia:** `graph:canvas`, `graph:legend`

**Oculta bajo el candado:** `graph:edge`, `graph:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q3-3

**Objetivo:** Comparar dos escenarios y distinguir el linaje confirmado del total.

**Contexto:** El recuento sale de las aristas del grafo, no de una cifra escrita.

**Pregunta:** Compare el final de la ejecución en «S0 · cada arista nace de una ejecución» y en «E6 · se pierde la evidencia de la integración»: ¿cambia el número total de aristas de tabla? ¿Y el de confirmadas? Justifique qué mide esa diferencia.

**Respuesta:** El total no cambia (13 aristas en las dos), pero las confirmadas pasan de 13 a 11 (2 declaradas). La diferencia mide cuánto del linaje se puede afirmar con evidencia.

**Por qué:** El total de aristas no cambia entre S0 y E6; cambia cuántas se pueden afirmar con evidencia. Esa diferencia es la medida de la calidad del linaje.

**Cómo comprobarlo:** Avance al final en «S0 · cada arista nace de una ejecución» y en «E6 · se pierde la evidencia de la integración» y cuente, en cada una, las aristas según su trazo.

**Errores frecuentes:**

- Creer que menos aristas confirmadas significa menos dependencias.
- Sumar confirmadas y declaradas como si fueran lo mismo.

**Evidencia:** `graph:canvas`, `graph:legend`

**Oculta bajo el candado:** `graph:summary`, `narrative:result`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 4 · Linaje de columnas

### q4-1

**Objetivo:** Distinguir la transformación que expresa cada arista de columna.

**Contexto:** Cada arista de columna lleva su papel: la copia conserva el valor, el renombre cambia solo el nombre y el cálculo produce un valor nuevo.

**Pregunta:** Prediga, antes de abrir el detalle, qué columnas de silver.ventas conservan el valor de su entrada y cuáles lo producen nuevo; luego compruébelo y diga qué columna sale por renombre y cuál por cálculo, y de qué columna sale cada una.

**Respuesta:** cliente_id se obtiene por renombre de dedup.transacciones.cliente; mes se calcula a partir de dedup.transacciones.fecha.

**Por qué:** En el renombre cambia el nombre y en el cálculo cambia el valor: ambas son aristas de valor, pero el linaje las distingue para que un cambio de nombre no se confunda con un cambio de significado.

**Cómo comprobarlo:** En «Silver · renombre y cálculo»: en la tabla «Cómo se obtiene cada columna de silver.ventas», compare la columna de entrada con la de salida.

**Errores frecuentes:**

- Creer que un renombre crea un dato nuevo.
- Creer que todas las columnas de Silver son copias.

**Evidencia:** `columns:overview`

**Oculta bajo el candado:** `columns:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q4-2

**Objetivo:** Separar las aristas que transportan valor de las que no.

**Contexto:** Una arista de columna puede transportar el valor de su entrada o solo relacionar filas sin aportarlo; la tabla de transformaciones indica cuál es cuál.

**Pregunta:** Compare las aristas que llegan a silver.ventas.cliente_id: ¿cuántas hay, cuántas transportan el valor de su entrada y en qué se distinguen las demás de ellas?

**Respuesta:** 3 aristas desde 2 columnas (dedup.transacciones.cliente y raw.clientes.cliente); solo 1 transporta valor (renombre). Las otras 2 no transportan valor: relacionan cada transacción con su cliente, pero su valor no pasa a la columna.

**Por qué:** La misma columna puede ser a la vez el valor que viaja y la clave que une; el linaje de columna las separa en aristas distintas con papeles distintos.

**Cómo comprobarlo:** En «Silver · renombre y cálculo»: seleccione cliente_id y cuente sus filas en la tabla de transformaciones.

**Errores frecuentes:**

- Creer que cada arista de columna significa «de aquí sale el valor».
- Contar las columnas de origen en lugar de las aristas.

**Evidencia:** `columns:overview`

**Oculta bajo el candado:** `columns:roles`, `columns:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q4-3

**Objetivo:** Leer un recorrido ascendente de columna y reconocer lo que no aporta valor.

**Contexto:** Un agregado recibe el valor de una columna y otra columna que solo decide en qué fila cae cada venta.

**Pregunta:** Siguiendo gold.ventas_ciudad.total_cop hacia las fuentes, ¿en qué columnas de origen termina el recorrido y cuál de ellas no aporta su valor a la suma? Justifique cómo lo comprobó.

**Respuesta:** Termina en crm.clientes.ciudad, ventas.transacciones.importe_cop y ventas.transacciones.txn. silver.ventas.ciudad y val.transacciones.txn no aporta su valor a la suma: decide en qué fila de Gold cae cada venta.

**Por qué:** El recorrido llega a dos columnas de fuentes distintas: una aporta el importe y la otra solo decide el grupo. Quien cambie cualquiera de las dos afecta a la cifra, por razones diferentes.

**Cómo comprobarlo:** En «Gold · agregado»: lea el recorrido «Hacia las fuentes desde total_cop» hasta su último salto.

**Errores frecuentes:**

- Creer que el recorrido termina en Silver.
- Creer que toda columna de origen aporta su valor a la suma.

**Evidencia:** `columns:chain`

**Oculta bajo el candado:** `columns:summary`, `columns:roles`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 5 · Linaje de registros y celdas

### q5-1

**Objetivo:** Leer los contribuyentes de una celda.

**Contexto:** Cada contribuyente es una fila de origen que llegó a Silver y entró en el grupo de la ciudad.

**Pregunta:** ¿Qué filas de origen forman la celda de Bogotá y cuánto aporta cada una?

**Respuesta:** T001 (100.000) y T003 (75.000); en total 175.000.

**Por qué:** La celda es la suma exacta de los aportes de sus contribuyentes; si falta o sobra una fila, la reconstrucción no coincide.

**Cómo comprobarlo:** En «S0 · la celda de Bogotá y las filas de origen»: en Contribuciones, con la celda de Bogotá, lea la lista de contribuyentes.

**Errores frecuentes:**

- Incluir las filas rechazadas o duplicadas entre los contribuyentes.
- Creer que la celda guarda las filas en lugar de poder reconstruirlas.

**Evidencia:** `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q5-2

**Objetivo:** Separar la evidencia informativa de los contribuyentes.

**Contexto:** Las filas rechazadas, duplicadas y huérfanas quedan como evidencia con su motivo; no aportan valor.

**Pregunta:** Dos filas de Ventas están relacionadas con Bogotá pero no la forman. ¿Cuáles son y por qué queda cada una fuera?

**Respuesta:** T001#2: duplicado, repite a T001#1, que sí continúa y T004: rechazada, no cumple la regla importe-positivo@1.

**Por qué:** Una arista informativa dice «esta fila existió y se apartó por esta razón»; no transporta valor, pero es lo que permite explicar por qué un total no incluye todas las transacciones.

**Cómo comprobarlo:** En «S0 · la celda de Bogotá y las filas de origen»: en Contribuciones, tome la lista de contribuyentes de la celda de Bogotá; en el «Inspector de registros», abra ventas.transacciones y busque las filas de la misma ciudad que no figuran entre ellos y compare sus valores con la regla de validación que el inspector muestra.

**Errores frecuentes:**

- Creer que una fila apartada desapareció del linaje.
- Creer que la fila duplicada se descarta sin dejar rastro.

**Evidencia:** `rec:values`, `rec:rule`, `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `rec:disposition`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q5-3

**Objetivo:** Seguir una fila concreta hasta el valor que decide su disposición.

**Contexto:** La disposición de una fila la decide una regla aplicada a sus valores; el inspector muestra la definición de la regla (su condición) y el valor de la fila; decidir si la cumple es el razonamiento.

**Pregunta:** Abra T004 en el inspector de registros. ¿Qué valor de la fila decide que se aparte y por qué ese valor la deja fuera de toda celda de Gold?

**Respuesta:** El importe de T004 es -20.000: es negativo y la regla pide importe positivo, así que la fila se aparta antes de Silver y ninguna celda de Gold la tiene como contribuyente; solo queda como evidencia informativa.

**Por qué:** La regla se aplica al valor de la fila: un importe negativo la deja fuera, y lo que decide es la disposición registrada por la ejecución, no una interpretación del valor.

**Cómo comprobarlo:** En «S0 · la celda de Bogotá y las filas de origen»: pestaña «Inspector de registros»; el dataset ventas.transacciones abre en T004 (fila 4). Lea sus valores y compárelos con la regla de validación que el inspector muestra sobre la disposición.

**Errores frecuentes:**

- Creer que una fila rechazada llega a Silver y se filtra después.
- Creer que la evidencia informativa cuenta en la suma.

**Evidencia:** `rec:values`, `rec:rule`

**Oculta bajo el candado:** `rec:disposition`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 6 · Transformaciones y dependencias

### q6-1

**Objetivo:** Separar valor, control y filtro en un mismo nodo.

**Contexto:** Una dependencia puede aportar valor, decidir qué filas pasan o decidir su pertenencia.

**Pregunta:** Prediga qué pasaría con las filas de val.transacciones si se apagara la regla importe-positivo: ¿cambiarían los importes de las que pasan, o solo cuáles pasan? Compruébelo leyendo qué arista aporta el valor y qué papel cumple cada una de las otras.

**Respuesta:** El valor lo aporta la copia de importe_cop. La regla (importe-positivo@1) es una arista de control: decide qué filas pasan, pero no aporta ningún valor. Además importe_cop actúa como predicado (filtro): decide la pertenencia de la fila sin transportar su valor.

**Por qué:** Quitar la regla no cambiaría los importes de las filas que pasan, pero sí cuáles pasan: el control y el filtro afectan al conjunto de filas, el valor afecta al contenido.

**Cómo comprobarlo:** En «S0 · val.transacciones: una regla y una columna»: en el grafo, lea las aristas que llegan a val.transacciones y, en el explorador de columnas, las de importe_cop.

**Errores frecuentes:**

- Creer que la regla es una entrada de valor.
- Creer que el predicado y la copia son la misma arista.

**Evidencia:** `graph:canvas`, `columns:overview`

**Oculta bajo el candado:** `columns:roles`, `columns:summary`, `graph:edge`, `graph:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q6-2

**Objetivo:** Contar dependencias que aportan valor.

**Contexto:** Solo las aristas de tipo valor llevan el valor de la entrada a la salida.

**Pregunta:** Compare las aristas que llegan a val.transacciones.importe_cop: ¿cuántas transportan valor y cuántas no? ¿En qué se distingue la pregunta que responde la copia de la que responde el predicado?

**Respuesta:** 1 transporta valor de 2 (copia); 1 no lo transporta (filtro).

**Por qué:** El predicado sale de la misma columna que la copia, pero responde a otra pregunta: no «qué valor», sino «si la fila pertenece».

**Cómo comprobarlo:** En «S0 · val.transacciones: una regla y una columna»: en el explorador de columnas, seleccione importe_cop de val.transacciones y cuente las filas de la tabla.

**Errores frecuentes:**

- Contar las columnas de origen en lugar de las aristas.
- Suponer que toda arista que sale de una columna lleva su valor.

**Evidencia:** `columns:overview`

**Oculta bajo el candado:** `columns:roles`, `columns:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q6-3

**Objetivo:** Leer las versiones de una regla en el grafo.

**Contexto:** Cada versión de la regla que controló una versión de la tabla es un nodo propio.

**Pregunta:** En «E4 · la regla pasa a ≥ 60.000 (versión 2)», ¿cuántas aristas de control llegan a val.transacciones y de qué versiones de la regla?

**Respuesta:** 2 aristas de control: importe-positivo@1 y importe-positivo@2. Cada versión controló una versión distinta de val.transacciones; ninguna aporta valor.

**Por qué:** Un cambio de regla no sustituye a la anterior en el linaje: ambas versiones siguen explicando las versiones de la tabla que controlaron.

**Cómo comprobarlo:** En «E4 · la regla pasa a ≥ 60.000 (versión 2)»: en el grafo (profundidad 1) lea los nodos de regla que llegan a val.transacciones.

**Errores frecuentes:**

- Creer que el grafo solo muestra la regla vigente.
- Creer que la versión 2 de la regla cambia el valor de las filas.

**Evidencia:** `graph:canvas`

**Oculta bajo el candado:** `graph:summary`, `graph:edge`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 7 · Joins y cardinalidad

### q7-1

**Objetivo:** Distinguir contribuyentes distintos de aportes y relacionarlos con la cardinalidad.

**Contexto:** Cuando una fila de origen empareja con varias filas de la dimensión, aporta varias veces.

**Pregunta:** En «Incidente 4 · C01 repetido en CRM» Bogotá se infla. ¿Cuántos contribuyentes distintos y cuántos aportes tiene, y por qué difieren?

**Respuesta:** 2 contribuyentes distintos y 3 aportes: T001 aporta 2 veces porque la clave del cliente C01 está repetida en CRM. Por eso Bogotá suma 275.000 en lugar de 175.000.

**Por qué:** El join multiplicó la fila por la cardinalidad de la relación; la multiplicidad está declarada en la arista, y por eso la reconstrucción de la celda sigue siendo exacta aunque el valor sea incorrecto.

**Cómo comprobarlo:** En «Incidente 4 · C01 repetido en CRM»: en Contribuciones, con la celda de Bogotá, lea la tabla y su multiplicidad.

**Errores frecuentes:**

- Buscar el error en el importe de la transacción.
- Creer que una reconstrucción exacta prueba que el valor es correcto.

**Evidencia:** `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q7-2

**Objetivo:** Leer en el grafo y en la tabla el efecto de la recuperación.

**Contexto:** Una corrección aplicada antes del join cambia lo que cada fila aporta.

**Pregunta:** En «Recuperación · dimensionDedupe», ¿qué tabla nueva aparece antes del join y cuántas veces aporta ahora la transacción repetida a Bogotá?

**Respuesta:** Aparece dedup.clientes entre raw.clientes y silver.ventas. T001 aporta 1 vez y Bogotá vuelve a 175.000.

**Por qué:** Corregir antes del join evita que la fila se multiplique; corregir después (en Gold o en el indicador) taparía el síntoma sin quitar la causa.

**Cómo comprobarlo:** En «Recuperación · dimensionDedupe»: en el grafo (Silver, profundidad 1) busque la tabla nueva y, en Contribuciones, la multiplicidad.

**Errores frecuentes:**

- Creer que la recuperación cambia las ventas.
- Creer que la tabla nueva está después de Silver.

**Evidencia:** `graph:canvas`, `contrib:list`

**Oculta bajo el candado:** `graph:summary`, `graph:edge`, `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q7-3

**Objetivo:** Reconocer una multiplicidad que cruza grupos.

**Contexto:** Si la fila repetida trae otra ciudad, la transacción cae en dos grupos a la vez.

**Pregunta:** En «Variante contradictoria · la fila repetida cambia de ciudad», ¿a cuántos grupos aporta la misma transacción y cuánto suma Medellín?

**Respuesta:** T001 aporta a 2 grupos (Bogotá y Medellín): Medellín suma 150.000 con T001 (100.000) y T002 (50.000), y Bogotá 175.000. El total (380.000) deja de coincidir con las ventas válidas únicas (280.000).

**Por qué:** La misma venta cuenta dos veces en dos ciudades distintas: no es un error de suma sino una clave que identifica dos hechos incompatibles.

**Cómo comprobarlo:** En «Variante contradictoria · la fila repetida cambia de ciudad»: en Contribuciones, lea la celda de Medellín y compárela con la de Bogotá.

**Errores frecuentes:**

- Creer que dimensionDedupe lo arregla sin más.
- Creer que Medellín solo tiene las ventas de Medellín.

**Evidencia:** `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 8 · Agregaciones e indicadores

### q8-1

**Objetivo:** Leer un indicador como suma de contribuciones.

**Contexto:** El indicador es la suma de lo que aporta cada fila de origen (invariante I1).

**Pregunta:** ¿Cuántos contribuyentes distintos tiene el total de ventas y cuánto aporta cada uno?

**Respuesta:** 4 contribuyentes distintos: T001 (100.000), T002 (50.000), T003 (75.000) y T007 (55.000); suman 280.000.

**Por qué:** El total no es un número independiente: se reconstruye con exactitud de sus filas de origen. Eso es lo que permite auditarlo.

**Cómo comprobarlo:** En «S0 · el total de ventas y el número de ventas»: en Contribuciones, con «Indicador · total de ventas», lea la lista de contribuyentes.

**Errores frecuentes:**

- Creer que el indicador guarda un valor sin filas detrás.
- Contar las filas rechazadas o duplicadas como contribuyentes.

**Evidencia:** `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q8-2

**Objetivo:** Distinguir un agregado de cuenta de uno de suma por sus columnas de entrada.

**Contexto:** Una cuenta depende de qué filas pertenecen al grupo, no del valor de ninguna de sus columnas de importe.

**Pregunta:** Prediga: si se corrige el importe de una venta, ¿cambia el número de ventas de Bogotá? Compruébelo con las aristas de gold.ventas_ciudad.n_ventas, diga de qué columnas de Silver depende y qué tipo de arista es cada una.

**Respuesta:** No cambia. Depende de silver.ventas.ciudad (clave de grupo, no transporta valor) y silver.ventas.txn (agregado, transporta valor). No depende de importe_cop: corregir un importe cambia el total, no el número de ventas, que solo cambia si una fila entra o sale del grupo.

**Por qué:** Las columnas de entrada responden a «qué filas cuentan» y «a qué grupo pertenecen»; ninguna lleva un valor monetario.

**Cómo comprobarlo:** En «S0 · el total de ventas y el número de ventas»: en el explorador de columnas, abra gold.ventas_ciudad.n_ventas y lea sus aristas de entrada.

**Errores frecuentes:**

- Creer que todo agregado de Gold depende de importe_cop.
- Creer que la columna que decide el grupo aporta valor a la cuenta.

**Evidencia:** `columns:overview`

**Oculta bajo el candado:** `columns:roles`, `columns:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q8-3

**Objetivo:** Predecir el efecto de un cambio de valor sobre agregados de suma y de cuenta.

**Contexto:** Un cambio de valor mueve los agregados de suma y no mueve los de cuenta.

**Pregunta:** En «E8 · error de captura: T007 = 550.000» cambia el importe de una venta de Cali. ¿Qué cambia: el total de ventas o el número de ventas de Cali? Justifique.

**Respuesta:** Cambia el total (de 280.000 a 775.000), porque el aporte de T007 depende del valor. El número de ventas de Cali sigue en 1: depende de la pertenencia de la fila, no de su importe.

**Por qué:** La contribución de una fila a una suma es su valor y a una cuenta es la unidad; por eso el mismo cambio afecta a un agregado y al otro no.

**Cómo comprobarlo:** En «E8 · error de captura: T007 = 550.000»: en Contribuciones compare el total, la celda de Cali y el número de ventas de Cali.

**Errores frecuentes:**

- Creer que un error de captura cambia todo lo que depende de la fila.
- Creer que el número de ventas cambia porque cambia el importe.

**Evidencia:** `contrib:list`

**Oculta bajo el candado:** `contrib:reconstruction`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 9 · Linaje de procesos y ejecuciones

### q9-1

**Objetivo:** Leer una ejecución con sus versiones de entrada y de salida.

**Contexto:** Cada ejecución consume versiones y produce versiones; esas relaciones son aristas de ejecución.

**Pregunta:** ¿Qué ejecución produjo silver.ventas, qué versiones leyó y qué aristas de ejecución quedan registradas?

**Respuesta:** La ejecución R5 (integrate) leyó dedup.transacciones v1 y raw.clientes v1 y produjo silver.ventas v1: 2 aristas «consumida» y 1 «producida».

**Por qué:** La ejecución es el eslabón que ata una versión a las versiones exactas que leyó; sin ella, solo se sabría que Silver «viene de» tablas, no de qué versiones.

**Cómo comprobarlo:** En «S0 · ocho ejecuciones, una por proceso»: en la línea de tiempo, elija la ejecución que produce silver.ventas y lea sus aristas.

**Errores frecuentes:**

- Responder con las tablas de origen sin la versión.
- Creer que la ejecución es lo mismo que la versión que produce.

**Evidencia:** `runs:timeline`, `runs:edges`

**Oculta bajo el candado:** `runs:detail`, `runs:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-2

**Objetivo:** Leer qué ejecuciones se omiten y qué versiones sobreviven a un reprocesamiento.

**Contexto:** Cada ejecución del escenario tiene un estado y lee versiones concretas.

**Pregunta:** En «E7 · reprocesamiento: dos ejecuciones por proceso», ¿qué estado tiene la ejecución de la ingesta de CRM y qué versión de raw.clientes lee la nueva integración?

**Respuesta:** R9 (ingest-crm) queda omitida (la entrada no cambió). La nueva integración R13 lee dedup.transacciones v2 y raw.clientes v1: la versión de raw.clientes sigue siendo la anterior.

**Por qué:** Omitir una ejecución no es un fallo: es la prueba de que no hubo cambio. El linaje lo registra para que la versión antigua siga explicándose.

**Cómo comprobarlo:** En «E7 · reprocesamiento: dos ejecuciones por proceso»: en la línea de tiempo, compare las ejecuciones de ingest-crm e integrate de la segunda ronda.

**Errores frecuentes:**

- Creer que una ejecución omitida falló.
- Creer que todo reprocesamiento crea versiones nuevas de todos los datasets.

**Evidencia:** `runs:timeline`

**Oculta bajo el candado:** `runs:detail`, `runs:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-3

**Objetivo:** Reconocer qué estado tienen las aristas de una ejecución sin evidencia.

**Contexto:** Sin evidencia vigente, las aristas de la ejecución solo pueden declararse, aunque su registro se conserve.

**Pregunta:** En «E6 · la integración pierde su evidencia», ¿qué ejecución perdió su evidencia y con qué estado aparecen sus aristas de ejecución?

**Respuesta:** R5 (integrate): sus 3 aristas de ejecución aparecen como declaradas, no confirmadas, aunque sus operaciones siguen registradas; las demás ejecuciones conservan las suyas confirmadas.

**Por qué:** Declarar es más honesto que confirmar sin respaldo: el linaje confirma solo lo que una ejecución con evidencia emitió.

**Cómo comprobarlo:** En «E6 · la integración pierde su evidencia»: seleccione la ejecución de la integración y lea sus aristas de ejecución.

**Errores frecuentes:**

- Creer que la ejecución no ocurrió.
- Creer que el catálogo puede presentar como confirmadas aristas que solo están declaradas.

**Evidencia:** `runs:timeline`, `runs:edges`

**Oculta bajo el candado:** `runs:detail`, `runs:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 10 · Versionado y linaje temporal

### q10-1

**Objetivo:** Leer en el comparador el valor de una celda antes y después.

**Contexto:** Cada versión conserva su valor: comparar dos versiones es leer dos estados, no uno.

**Pregunta:** ¿Cuánto vale el total en la versión 1 y en la versión 2 de ind.total_ventas, y cuántas filas cambian?

**Respuesta:** Vale 280.000 en v1 y 295.000 en v2: cambia 1 fila (la única que tiene).

**Por qué:** El indicador no se pisa: la versión anterior explica lo que se informó antes y la nueva, lo que se informa ahora.

**Cómo comprobarlo:** En «E7 · el total en v1 frente a v2»: lea la tabla de celdas que cambian.

**Errores frecuentes:**

- Creer que el valor anterior se pierde al reprocesar.
- Creer que cambia más de una fila porque cambió una venta.

**Evidencia:** `versions:meta`, `versions:rows`

**Oculta bajo el candado:** `versions:summary`, `versions:reused`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q10-2

**Objetivo:** Localizar la celda que cambia y reconocer lo que no cambia.

**Contexto:** Una versión nueva rara vez cambia todo: la comparación separa lo que cambió de lo que se hereda.

**Pregunta:** Entre silver.ventas v1 y v2, ¿qué fila y qué columna cambian y cuántas filas quedan iguales?

**Respuesta:** Cambia la fila T002, columna importe_cop (50.000 → 65.000); 3 filas quedan iguales.

**Por qué:** Saber qué celda cambió acota qué decisiones dependen de ella y evita reprocesar o revisar lo que no cambió.

**Cómo comprobarlo:** En «E7 · Silver v1 frente a v2»: lea la tabla de celdas y el resumen.

**Errores frecuentes:**

- Responder solo con el total, sin ubicar la fila.
- Creer que Silver cambia en todas sus filas.

**Evidencia:** `versions:rows`, `versions:meta`

**Oculta bajo el candado:** `versions:summary`, `versions:reused`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q10-3

**Objetivo:** Reconocer qué versiones de entrada se reutilizan sin cambio.

**Contexto:** Una ejecución nueva puede leer versiones antiguas que no cambiaron: las aristas de ejecución lo muestran.

**Pregunta:** En «E7 · Silver v1 frente a v2», prediga qué versión de entrada de la ejecución que produce silver.ventas v2 no cambió y explique cómo lo comprobaría en las aristas de ejecución de ambas versiones.

**Respuesta:** R13 reutiliza raw.clientes v1: la misma versión entra en la ejecución que produjo v1 y en la que produjo v2.

**Por qué:** Reutilizar una versión es la prueba de que su contenido no cambió; el linaje lo registra para que ambas versiones sigan explicándose.

**Cómo comprobarlo:** En «E7 · Silver v1 frente a v2»: lea las aristas de ejecución de cada versión y fíjese en las que están «en ambas».

**Errores frecuentes:**

- Creer que una ejecución omitida falló.
- Creer que el reprocesamiento vuelve a crear todas las versiones.

**Evidencia:** `versions:edges`

**Oculta bajo el candado:** `versions:reused`, `versions:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q10-4

**Objetivo:** Razonar por qué una consulta histórica necesita las versiones registradas.

**Contexto:** Una consulta as-of explica un valor pasado con las versiones de entrada que se usaron entonces; si se resuelve con las últimas, mezcla estados.

**Pregunta:** En «E7 · consulta histórica: el total de la versión 1» se pregunta por el total de la versión 1 de ind.total_ventas. Compare la consulta con las versiones que registró la ejecución y la que usa la última versión de cada dato: ¿cuál reconstruye el valor y por qué la otra no?

**Respuesta:** Con las versiones registradas la reconstrucción es exacta (suma 280.000); con la última versión de cada dato los aportes suman 295.000 frente a 280.000, porque lee versiones posteriores a las que se usaron para el valor de la versión 1.

**Por qué:** El linaje temporal conserva qué versión exacta leyó cada ejecución; sin ese registro, preguntar al pasado devolvería una explicación que no cuadra con el valor que se informó.

**Cómo comprobarlo:** En «E7 · consulta histórica: el total de la versión 1»: lea la sección «Consulta histórica» y compare, en cada lado, la suma de los aportes con el valor registrado y la versión de cada contribuyente.

**Errores frecuentes:**

- Creer que la última versión de cada dato explica cualquier valor pasado.
- Creer que una reconstrucción que no coincide indica un error del linaje y no de la consulta.

**Evidencia:** `versions:asof`

**Oculta bajo el candado:** `versions:verdict`, `versions:summary`, `versions:reused`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 11 · Análisis de impacto

### q11-1

**Objetivo:** Leer el impacto potencial y el efectivo de un mismo cambio.

**Contexto:** El potencial sale del linaje; el efectivo, de reejecutar el pipeline.

**Pregunta:** En «S0 · C02 cambia de ciudad», si C02 cambia de ciudad, ¿cuántos nodos alcanza el linaje (impacto potencial) y cuántos cambian al reejecutar (impacto efectivo)?

**Respuesta:** El linaje alcanza 12 nodos (potencial) y cambian 8 (efectivo).

**Por qué:** El potencial es una cota segura calculada sin ejecutar nada; el efectivo es lo que de verdad cambia. La diferencia mide cuánto exagera la cota.

**Cómo comprobarlo:** En «S0 · C02 cambia de ciudad»: sume, en la tabla por dataset, las columnas Potencial y Efectivo.

**Errores frecuentes:**

- Creer que alcanzar un nodo es lo mismo que cambiarlo.
- Sumar solo una de las dos columnas.

**Evidencia:** `impact:potential`, `impact:effective`

**Oculta bajo el candado:** `impact:summary`, `impact:false`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q11-2

**Objetivo:** Reconocer los falsos positivos del impacto potencial y explicar por qué lo son.

**Contexto:** Un falso positivo está en el potencial pero no cambia al reejecutar.

**Pregunta:** En «S0 · C02 cambia de ciudad», compare por dataset el impacto potencial con el efectivo: ¿el total de ventas cambia? ¿Qué datasets alcanza el linaje sin que cambien (falsos positivos) y cómo lo dedujo?

**Respuesta:** El total no cambia: es un falso positivo. Los 4 falsos positivos están en gold.ventas_ciudad, ind.total_ventas, ind.ventas_por_ciudad y consumer.reporte: C02 solo se mueve entre ciudades y la suma no se altera.

**Por qué:** Cambiar la ciudad de un cliente reparte distinto el mismo dinero; el linaje por columna no puede saberlo sin mirar los valores.

**Cómo comprobarlo:** En «S0 · C02 cambia de ciudad»: compare las columnas Potencial y Efectivo de la tabla por dataset; donde el potencial supera al efectivo, el linaje alcanza nodos que no cambian.

**Errores frecuentes:**

- Creer que el total cambia porque está aguas abajo.
- Creer que un falso positivo indica un fallo del linaje.

**Evidencia:** `impact:potential`, `impact:effective`

**Oculta bajo el candado:** `impact:false`, `impact:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q11-3

**Objetivo:** Reconocer un falso negativo como señal de linaje incompleto.

**Contexto:** Si cambia algo que el potencial no alcanzó, falta una arista en el linaje.

**Pregunta:** En «Incidente 11 · dependencia oculta», compare por dataset el impacto potencial con el efectivo: ¿hay datasets que cambian sin haber sido alcanzados (falsos negativos)? ¿Qué indica eso sobre el linaje?

**Respuesta:** Sí: 2 falsos negativos (gold.ventas_ciudad y ind.ventas_por_ciudad). Indican linaje incompleto: hay una dependencia que ninguna ejecución emitió ni el catálogo declaró.

**Por qué:** Un falso positivo cuesta una revisión de más; un falso negativo cuesta un cambio que nadie esperaba.

**Cómo comprobarlo:** En «Incidente 11 · dependencia oculta»: compare las columnas Potencial y Efectivo de la tabla por dataset; donde el efectivo supera al potencial, algo cambia sin que el linaje lo alcance.

**Errores frecuentes:**

- Creer que el potencial siempre contiene al efectivo.
- Pensar que los falsos negativos se arreglan ampliando la propagación.

**Evidencia:** `impact:potential`, `impact:effective`

**Oculta bajo el candado:** `impact:false`, `impact:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 12 · Causa raíz y propagación de errores

### q12-1

**Objetivo:** Ubicar la fila de origen que explica una celda anómala.

**Contexto:** La causa raíz es la fila cuya aportación reconstruye la diferencia con la referencia.

**Pregunta:** En «Incidente 5 · Cali muestra 550.000», Cali muestra un valor inflado: ¿qué fila de origen y qué columna son la causa raíz?

**Respuesta:** La fila T007, columna importe_cop: pasó de 55.000 a 550.000 y explica la diferencia de 495.000.

**Por qué:** Con la referencia en mano, el linaje reduce el problema de «el tablero está mal» a una fila concreta de una fuente concreta.

**Cómo comprobarlo:** En «Incidente 5 · Cali muestra 550.000»: lea la celda anómala y siga el recorrido ascendente hasta las fuentes.

**Errores frecuentes:**

- Corregir la celda de Gold y no la fila de origen.
- Creer que toda fila del ascenso es causa.

**Evidencia:** `rootcause:ascent`

**Oculta bajo el candado:** `rootcause:candidates`, `rootcause:summary`, `rootcause:propagation`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q12-2

**Objetivo:** Reconocer una causa que no es un dato equivocado sino una fila repetida.

**Contexto:** Una fila puede aportar dos veces si la dimensión repite a su cliente.

**Pregunta:** En «Incidente 4 · Bogotá infla su total», Bogotá suma de más: ¿qué fila de origen explica la diferencia y qué muestra el recorrido ascendente que lo aclara?

**Respuesta:** T001 explica la diferencia (T003 no); en el ascenso, la dimensión repite la misma clave de cliente y la venta aporta dos veces.

**Por qué:** El dato de la venta es correcto; la causa está en el join con una dimensión que repite una clave. Por eso la causa raíz no siempre es un valor mal capturado.

**Cómo comprobarlo:** En «Incidente 4 · Bogotá infla su total»: lea el recorrido ascendente y busque qué se repite en CRM.

**Errores frecuentes:**

- Creer que la venta tiene un importe equivocado.
- Buscar la causa solo en las tablas de Ventas.

**Evidencia:** `rootcause:ascent`

**Oculta bajo el candado:** `rootcause:candidates`, `rootcause:summary`, `rootcause:propagation`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q12-3

**Objetivo:** Razonar sobre la diferencia de una celda con su versión anterior y leer la profundidad del ascenso.

**Contexto:** La versión anterior del propio indicador sirve de referencia cuando no hay otro valor esperado: la diferencia con ella acota qué cambió.

**Pregunta:** En «E7 · el total sube con un reprocesamiento», el total difiere de su versión 1. Con el valor observado y el esperado (la versión 1), ¿cuánto subió y a cuántos pasos arriba del total está el ascenso hasta las fuentes? ¿Por qué sirve la versión anterior como referencia?

**Respuesta:** Subió 15.000 (de 280.000 a 295.000) y el ascenso llega a 5 pasos arriba de la celda. La versión 1 es la referencia porque es lo que se informó antes con los mismos procesos: si el valor cambia, lo que cambió fue una entrada, no la lógica.

**Por qué:** Sin la versión anterior no habría referencia; el versionado por contenido (capítulo 10) es lo que permite buscar la causa de un cambio. Un reprocesamiento legítimo también mueve los indicadores: no todo cambio es un error.

**Cómo comprobarlo:** En «E7 · el total sube con un reprocesamiento»: lea el valor observado, el esperado y el recorrido ascendente hasta las fuentes.

**Errores frecuentes:**

- Responder solo con la diferencia, sin justificar la referencia.
- Creer que todo cambio de un indicador es un error.

**Evidencia:** `rootcause:ascent`

**Oculta bajo el candado:** `rootcause:candidates`, `rootcause:summary`, `rootcause:propagation`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 13 · Linaje incompleto e incertidumbre

### q13-1

**Objetivo:** Contar las aristas declaradas y reconocer la ejecución que perdió su evidencia.

**Contexto:** Sin evidencia, una arista que antes estaba confirmada solo puede quedar declarada.

**Pregunta:** En «E6 · la integración pierde su evidencia», ¿cuántas aristas del grafo quedan solo declaradas por la pérdida de evidencia y qué ejecución la perdió? Explique por qué ninguna desaparece.

**Respuesta:** 14 aristas quedan declaradas (2 de tabla, 9 de columna y 3 de ejecución); la ejecución sin evidencia es R5.

**Por qué:** El linaje confirma solo lo que una ejecución con evidencia emitió; lo demás se degrada con su motivo, sin desaparecer.

**Cómo comprobarlo:** En «E6 · la integración pierde su evidencia»: lea la matriz por nivel y estado y la lista de completitud.

**Errores frecuentes:**

- Creer que las aristas desaparecen.
- Contar solo las aristas de tabla.

**Evidencia:** `catalog:matrix`

**Oculta bajo el candado:** `catalog:edges`, `catalog:why`, `catalog:record`, `catalog:reads`, `catalog:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q13-2

**Objetivo:** Distinguir una arista observada y no declarada de una declarada y contradicha.

**Contexto:** La discrepancia depende de quién afirma qué: el catálogo, la ejecución o ambos.

**Pregunta:** Compare «Incidente 1 · una dependencia que el catálogo no declara» con «Incidente 2 · el catálogo declara una dependencia falsa»: ¿qué afirma el catálogo y qué observó la ejecución en cada una, y cuál de las dos exagera lo que se sabe?

**Respuesta:** Primera: 1 arista observada que el catálogo no declara (confirmada, no declarada). Segunda: 1 arista declarada que la ejecución contradice (declarada, nunca confirmada).

**Por qué:** En el primer caso falta metadato en el catálogo; en el segundo sobra una afirmación sin respaldo. Las dos se corrigen en el catálogo, pero con efectos distintos.

**Cómo comprobarlo:** En «Incidente 1 · una dependencia que el catálogo no declara» y en «Incidente 2 · el catálogo declara una dependencia falsa»: compare el estado de la arista marcada en cada una.

**Errores frecuentes:**

- Tratar las dos como el mismo defecto.
- Presentar como confirmada la arista declarada.

**Evidencia:** `catalog:edges`

**Oculta bajo el candado:** `catalog:why`, `catalog:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q13-3

**Objetivo:** Reconocer cómo se delata un linaje incompleto que no deja marcas.

**Contexto:** Lo que ninguna ejecución emitió ni el catálogo declaró no aparece en el grafo.

**Pregunta:** En «Incidente 11 · dependencia oculta» no hay aristas con discrepancia. Prediga qué señales distintas del grafo delatarían un linaje incompleto y compruébelas con la matriz y el impacto efectivo del cambio de C02.

**Respuesta:** Hay 0 discrepancias, pero 3 ejecuciones tienen lecturas no declaradas y el impacto efectivo tiene 2 falsos negativos: cambia algo que el linaje no alcanzó.

**Por qué:** El linaje incompleto no avisa; se detecta contrastando con otra fuente de verdad, aquí la reejecución.

**Cómo comprobarlo:** En «Incidente 11 · dependencia oculta»: lea la matriz y compárela con el impacto efectivo del cambio de C02.

**Errores frecuentes:**

- Creer que sin discrepancias el linaje está completo.
- Buscar la arista ausente en la lista de discrepancias.

**Evidencia:** `catalog:matrix`, `catalog:record`

**Oculta bajo el candado:** `catalog:summary`, `catalog:edges`, `catalog:reads`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 14 · Gobernanza, privacidad y auditoría

### q14-1

**Objetivo:** Distinguir las tres formas de visibilidad: valor, máscara y oculto.

**Contexto:** Una misma columna produce tres vistas distintas según el rol: no es el dato el que cambia sino su redacción.

**Pregunta:** En «S0 · una fila de clientes con su documento», el auditor debe verificar un documento sin poder reutilizarlo, el analista no lo necesita y el custodio lo gestiona: ¿qué rol conviene a cada tarea y qué recibe cada uno de la columna documento? Justifique con la matriz.

**Respuesta:** Oculta para analista; enmascarada, con solo los últimos caracteres, para auditor; con su valor para custodio.

**Por qué:** Cada rol recibe lo mínimo que necesita: el custodio gestiona el dato, el auditor lo verifica sin poder reutilizarlo y el analista no lo necesita.

**Cómo comprobarlo:** En «S0 · una fila de clientes con su documento»: lea la matriz «Qué recibe cada rol».

**Errores frecuentes:**

- Creer que el analista recibe el valor con una máscara.
- Creer que la máscara deja ver el valor completo.

**Evidencia:** `governance:roles`

**Oculta bajo el candado:** `governance:record`, `governance:summary`, `governance:echo`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q14-2

**Objetivo:** Seguir una columna restringida hasta las tablas de consumo.

**Contexto:** Quien recibe un valor restringido hereda su clasificación aunque se llame distinto.

**Pregunta:** En «Incidente 10 · Gold proyecta el documento», ¿a qué columnas de Gold llega la clasificación restringida de documento?

**Respuesta:** Llega a gold.ventas_ciudad.documento: 1 columna de Gold hereda la clasificación restringida.

**Por qué:** Publicar Gold sin revisar su linaje de columna expondría el atributo que se protegió en el origen.

**Cómo comprobarlo:** En «Incidente 10 · Gold proyecta el documento»: lea la lista de columnas a las que llega «documento».

**Errores frecuentes:**

- Creer que la restricción termina en la tabla de origen.
- Creer que Gold solo contiene agregados y no puede llevar el atributo.

**Evidencia:** `governance:propagation`

**Oculta bajo el candado:** `governance:summary`, `governance:echo`, `governance:record`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q14-3

**Objetivo:** Reconocer que la redacción también barre el eco de la consulta, con la misma regla que las celdas.

**Contexto:** El valor protegido puede colarse en un mensaje o en el eco de la pregunta, no solo en una celda.

**Pregunta:** Una consulta de impacto repite el documento de C01 en su pregunta. Con la matriz de roles, ¿quién recibiría el valor tal cual en el eco, quién una máscara y quién nada, y por qué el eco sigue la misma regla que las celdas?

**Respuesta:** Lo mismo que en las celdas: custodio recibiría el valor tal cual, auditor una máscara y analista nada (el eco del analista es «[restringido]»). Es la misma regla porque la redacción ocurre en un único punto de salida.

**Por qué:** Un único punto de salida garantiza que ningún camino (celda, clave, suma, mensaje o eco) devuelva el valor a quien no puede verlo.

**Cómo comprobarlo:** En «S0 · una fila de clientes con su documento»: lea la matriz «Qué recibe cada rol» y aplique esa misma regla al eco de la consulta.

**Errores frecuentes:**

- Creer que solo se ocultan las celdas.
- Creer que cada vista decide por su cuenta qué ocultar.

**Evidencia:** `governance:roles`

**Oculta bajo el candado:** `governance:echo`, `governance:record`, `governance:summary`, `governance:propagation`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 15 · Linaje automatizado y estándares

### q15-1

**Objetivo:** Reconocer job, entradas y salidas en un evento.

**Contexto:** El evento nombra el proceso y los datasets que tocó: es la unidad mínima de linaje de ejecución.

**Pregunta:** ¿Qué proceso ejecuta R5 y qué datasets lee y produce, según su evento de fin?

**Respuesta:** Es el proceso integrate: lee dedup.transacciones y raw.clientes y produce silver.ventas.

**Por qué:** Con eso otra herramienta puede dibujar la arista de ejecución sin conocer cómo funciona el proceso.

**Cómo comprobarlo:** En «S0 · la integración con su evidencia»: lea el evento COMPLETE del JSON.

**Errores frecuentes:**

- Confundir el proceso (job) con la ejecución (run).
- Creer que el evento incluye las filas leídas.

**Evidencia:** `export:json`

**Oculta bajo el candado:** `export:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q15-2

**Objetivo:** Leer en el evento la situación de evidencia de la ejecución.

**Contexto:** Un evento puede declarar que la ejecución no dejó evidencia: el consumidor no debe tratar sus aristas como confirmadas.

**Pregunta:** Compare la faceta de evidencia de R5 en «S0 · la integración con su evidencia» y en «E6 · la misma ejecución sin evidencia»: ¿qué dice cada una y qué debería hacer un consumidor con las aristas de la ejecución de «E6 · la misma ejecución sin evidencia»?

**Respuesta:** En la primera la evidencia está presente y en la segunda está ausente; en la segunda las aristas de columna sin confirmar son 9 (en la primera, 0).

**Por qué:** La exportación no maquilla la incertidumbre: lleva al evento lo que el linaje sabe y lo que no.

**Cómo comprobarlo:** En «S0 · la integración con su evidencia» y en «E6 · la misma ejecución sin evidencia»: compare la faceta de evidencia de la ejecución.

**Errores frecuentes:**

- Creer que un evento siempre implica evidencia.
- Creer que la pérdida de evidencia borra el evento.

**Evidencia:** `export:json`

**Oculta bajo el candado:** `export:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q15-3

**Objetivo:** Comprobar que la exportación pasa por la redacción del rol.

**Contexto:** Un formato de intercambio es otra salida por la que el valor protegido podría escapar.

**Pregunta:** En el JSON que ve el analista, ¿qué recibe la columna documento de la fila de muestra?

**Respuesta:** Recibe «oculto»: el JSON se genera con la misma redacción que las vistas, así que el valor no sale de ahí para quien no tiene permiso.

**Por qué:** Quien exporta linaje debe asumir que el archivo viaja: se redacta antes de generarlo, no después.

**Cómo comprobarlo:** En «S0 · la integración con su evidencia» con el rol Analista: lea la fila de muestra de la salida.

**Errores frecuentes:**

- Creer que la redacción es solo cosa de la interfaz.
- Creer que el JSON es una vista distinta con otras reglas.

**Evidencia:** `export:json`

**Oculta bajo el candado:** `export:summary`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 16 · Laboratorio experimental

### q16-1

**Objetivo:** Diagnosticar un caso a partir de la evidencia de las vistas.

**Contexto:** Un caso no dice qué contiene: se deduce de lo que el motor muestra.

**Pregunta:** En «Caso A», ¿qué incidente hay activo? Justifique con la evidencia de al menos dos vistas.

**Respuesta:** Incidente 9 · Duplicado contradictorio. Llega un reenvío de T001 con un importe distinto.

**Por qué:** Cada incidente deja una firma observable en el linaje; el diagnóstico es leerla, no adivinarla.

**Cómo comprobarlo:** Abra «Caso A», investigue con el grafo, las columnas y la causa raíz, y envíe su diagnóstico.

**Errores frecuentes:**

- Marcar varios incidentes por si acaso.
- Diagnosticar por el síntoma sin comprobar la causa.

**Evidencia:** `lab:case`, `lab:choices`

**Oculta bajo el candado:** `lab:result`, `lab:experiment`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q16-2

**Objetivo:** Reconocer que algunos incidentes no se pueden combinar.

**Contexto:** Dos incidentes pueden anularse o enmascararse: un caso con ambos no tendría una sola lectura.

**Pregunta:** ¿Se pueden marcar a la vez los incidentes 11 y 12 en el diagnóstico? ¿Por qué?

**Respuesta:** No: la deriva (12) detiene la validación y deja omitidas la integración y la agregación: no hay lectura que ocultar ni impacto efectivo que comparar.

**Por qué:** El catálogo declara 8 pares incompatibles: el laboratorio no genera casos con ellos ni deja diagnosticarlos juntos.

**Cómo comprobarlo:** Marque el incidente 11 en el formulario y observe el 12.

**Errores frecuentes:**

- Creer que todos los incidentes se combinan.
- Creer que el formulario solo avisa y deja marcar.

**Evidencia:** `lab:choices`

**Oculta bajo el candado:** `lab:result`, `lab:experiment`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q16-3

**Objetivo:** Contrastar una predicción propia con un oráculo independiente.

**Contexto:** El oráculo recalcula desde los datos sin usar el linaje: es la verdad con la que se compara el motor.

**Pregunta:** En el experimento de predicción, elija el cambio «se elimina la primera venta» y decida usted, antes de comprobar, si el total cambia. Después compare su predicción con el oráculo y con el motor: ¿coinciden? ¿Qué diría una divergencia entre ellos?

**Respuesta:** Se elimina la primera venta; ¿cambia el total? El oráculo dice que cambia y el motor que cambia (coinciden); el impacto potencial alcanza 74 nodos y el efectivo, 10. Una divergencia entre motor y oráculo indicaría un fallo del motor, no un linaje incompleto.

**Por qué:** El oráculo y el motor responden a la misma pregunta con métodos distintos: si divergen, hay un fallo del motor. El linaje incompleto es otra cosa y se ve en los falsos negativos del impacto (cambia algo que el potencial no alcanzó).

**Cómo comprobarlo:** En el experimento elija el cambio «se elimina la primera venta», escoja su predicción y pulse Comprobar.

**Errores frecuentes:**

- Confundir lo que el linaje alcanza con lo que cambia.
- Creer que una divergencia entre motor y oráculo indica un linaje incompleto.

**Evidencia:** `lab:experiment`

**Oculta bajo el candado:** `lab:result`, `narrative:result`, `narrative:explanation`, `history:results`, `chapter:conclusion`, `chapter:limitations`
