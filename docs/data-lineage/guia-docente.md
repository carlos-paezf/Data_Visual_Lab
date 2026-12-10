# Guía docente · Data Lineage

Generada desde `src/simulations/data-lineage/content/chapters/*.ts`, `content/teacherGuide.ts` y `content/stages.ts`. No la edite a mano: regénerelo con `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo, rol analista, paso 0, como las calcula la aplicación).

Capítulos: 16. Preguntas: 49.

## Notas generales

- El linaje no se dibuja: cada operación del motor declara qué leyó y qué produjo, y el grafo y las consultas son lecturas de esa evidencia (I15: lo que la interfaz muestra como confirmado es exactamente lo que el motor emitió).
- Avanzar, retroceder, saltar o cambiar la velocidad no altera ningún resultado: el estado en el paso k es el prefijo de los eventos del motor hasta k (I9).
- Nunca se oculta sin contar: lo que la profundidad deja fuera, la cota de consulta recorta o aún no se ha emitido aparece como un recuento.
- El estado de confirmación (confirmado, declarado, inferido, desconocido) se codifica con trazo y símbolo, nunca solo con color.
- La redacción por rol (analista, auditor, custodio) es una demostración pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.
- Evaluación: el candado oculta los resultados, las conclusiones y los detalles que delatarían la respuesta; los nodos, las aristas y las filas que la pregunta necesita se mantienen visibles. Es un control de aula, no de seguridad.
- Esta versión incluye los 16 capítulos de la especificación. Las aristas del grafo se pueden seleccionar con el ratón o con el teclado (Tab hasta la arista e Intro o Espacio).

## Atajos de teclado

| tecla | acción |
|---|---|
| Espacio | Reproducir o pausar |
| ← / → | Paso anterior / siguiente |
| R | Volver al inicio |
| F | Pantalla completa |
| C | Panel lateral |
| D / P | Docente / presentación |
| Esc | Cerrar pregunta y paneles |
| Tab y flechas (en el grafo) | Entrar al grafo y moverse entre nodos; Intro selecciona |
| Tab en una arista | Intro o Espacio selecciona la arista y muestra su evidencia |

## Guía por capítulo

### Capítulo 1 · Fundamentos de Data Lineage

**Objetivo:** Distinguir el linaje ascendente del descendente y nombrar para qué sirve cada uno, recorriendo el mismo grafo desde «Total ventas» hacia sus fuentes y desde CRM hacia sus consumidores.

**Pregunta guía:** ¿De dónde sale el total de ventas y qué se vería afectado si CRM cambiara?

**Introducción:** El linaje de datos es el registro de por dónde viaja un dato. Aquí no se dibuja a mano: el motor ejecuta un pipeline sintético y cada operación declara qué leyó y qué produjo; el grafo es esa evidencia. Se lee en dos sentidos: el ascendente va del dato hacia su origen y el descendente va del dato hacia quien lo consume. Elija un nodo, un sentido y una profundidad, y observe qué aparece y qué queda oculto (siempre contado). Avance hasta el final de la ejecución para leer el linaje completo. La pestaña «Contribuciones» se presenta aquí solo como adelanto y no se evalúa: su vocabulario se define en los capítulos 5 y 8.

**Prerrequisito:** Idea general de un pipeline de datos por capas (fuente, bruto, intermedio, Silver, Gold). ETL vs. ELT y Medallion ofrecen ese contexto; aquí solo se citan.

**Vistas:** Grafo de linaje · Contribuciones

**Variantes:**

- `ascendente` · Ascendente · de «Total ventas» hacia las fuentes: Responde «¿de dónde sale este número?»: parte del indicador y sigue las aristas hacia atrás hasta llegar a las fuentes.
- `descendente` · Descendente · de CRM hacia sus consumidores: Responde «¿qué se afecta si esto cambia?»: parte de una fuente y sigue las aristas hacia adelante hasta los consumidores.

**Conceptos núcleo:** `upstream-lineage`, `downstream-lineage` · **de apoyo:** `data-lineage`, `data-product`

**Guion sugerido**

- Antes de abrir la variante ascendente, pida predecir cuántas fuentes alimentan el total de ventas.
- Variante ascendente: reduzca la profundidad a 1 y luego amplíela; observe que lo que no se muestra se cuenta («n ocultos»).
- Variante descendente: pregunte qué consumidores sufrirían si CRM dejara de entregar datos.
- Pestaña «Contribuciones»: muestre que el linaje no termina en la tabla; llega a las filas que forman una cifra.
- Cierre: el mismo grafo sirve para auditar (hacia atrás) y para planificar un cambio (hacia adelante).

**Duración sugerida:** 15 min

**Preparación**

- Abra el capítulo en modo Exploración y deje la reproducción al final: el linaje ya está emitido.
- Tenga a mano la leyenda del grafo (tipos de nodo y estado de las aristas).

**Secuencia en el simulador**

- Pregunta inicial: «¿de dónde sale el total de ventas?». Deje que el grupo la responda a mano antes de abrir el grafo.
- Recorrido ascendente desde Total ventas con profundidad 1, 2, 3 y completa: el grupo anota qué se añade en cada salto.
- Cambie el sentido (o la variante) y pregunte «¿y si CRM cambia?». Compare los dos recorridos sobre el mismo grafo.
- Retroceda la reproducción: muestre que el grafo de linaje se construyó con las operaciones del motor, no se dibujó.

**Para discutir**

- ¿Para qué decisión profesional sirve cada sentido (auditoría frente a gestión del cambio)?
- ¿Qué pasaría si una tabla intermedia no declarara sus entradas?

**Errores frecuentes**

- Confundir el sentido de las flechas: aquí apuntan del origen al derivado.
- Creer que el linaje de tablas basta para explicar una cifra: dice de qué tablas depende, no qué filas la forman.

**Cómo evaluar**

- El estudiante nombra las fuentes de un indicador a partir del grafo y los consumidores de una fuente.
- Distingue «ascendente» de «descendente» por la pregunta que responde.

**Conclusión del capítulo:** Hacia atrás desde ind.total_ventas (280.000 COP) el recorrido alcanza 8 tablas y 1 regla por 9 aristas; 2 tablas son fuentes (crm.clientes y ventas.transacciones). Hacia adelante desde crm.clientes alcanza 7 tablas, de las cuales 2 son consumidores (consumer.reporte y consumer.tablero). El mismo grafo responde dos preguntas según el sentido: de dónde viene un número y qué se afecta si cambia su origen.

**Limitaciones**

- El grafo de este capítulo es de tablas: dice qué tabla depende de cuál, no qué columnas ni qué filas intervienen (eso llega en los capítulos 4 y 5).
- La pestaña «Contribuciones» solo adelanta que el linaje llega hasta las filas de origen; el capítulo 5 lo desarrolla.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q1-1`, `q1-2`, `q1-3`

### Capítulo 2 · Metadatos y procedencia

**Objetivo:** Separar los metadatos técnicos, de negocio y operativos de un nodo del grafo e identificar la ejecución que lo produjo (procedencia).

**Pregunta guía:** ¿Qué se puede saber de una tabla sin abrir sus datos, y qué parte de eso lo escribe una persona?

**Introducción:** Los metadatos describen un dato sin ser el dato. Los técnicos salen de su estructura (columnas, tipos, clasificación, filas); los operativos salen de lo que ocurrió (versión, instante, ejecución); los de negocio los escribe una persona en el catálogo (qué significa y quién responde). La procedencia es la pieza que conecta: qué ejecución, con qué entradas, produjo esta versión. Seleccione un nodo y revise sus tres familias; luego inspeccione una fila y vea de qué filas de origen procede. Avance hasta el final de la ejecución: antes, los nodos que aún no se produjeron no tienen metadatos.

**Prerrequisito:** Capítulo 1: grafo de linaje, sentido ascendente y descendente.

**Vistas:** Grafo de linaje · Inspector de registros

**Variantes:**

- `silver` · Silver · una tabla con dos entradas y una columna restringida: Silver nace de dos entradas en una sola operación de integración y arrastra una columna restringida: sirve para ver los tres tipos de metadatos y la ejecución que lo produjo.
- `indicador` · Indicador · una cifra calculada a partir de Gold: Un indicador tiene una sola entrada y lo produce un proceso distinto del de su entrada: la procedencia cambia de ejecución al subir por el pipeline.

**Conceptos núcleo:** `metadata`, `provenance` · **de apoyo:** `metadata-catalog`, `data-classification`, `data-masking`

**Guion sugerido**

- Abra la variante Silver con el grafo en profundidad 1: pregunte qué tablas entran y quién las produce.
- Lea el inspector del nodo familia por familia y pida clasificar cada dato (técnico, de negocio, operativo).
- Cambie el rol (analista, auditor, custodio) en el inspector de registros y observe qué cambia en la columna restringida.
- Retroceda la reproducción hasta antes de la integración: el nodo todavía no existe y sus metadatos tampoco.

**Duración sugerida:** 15 min

**Preparación**

- Elija la variante Silver y deje la reproducción al final.
- Prepare una pregunta de cierre: «¿qué metadato dejaría de ser verdad si cambia la ejecución?»

**Secuencia en el simulador**

- Pida al grupo que liste, antes de abrir nada, qué sabe de una tabla sin ver sus filas.
- Abra el inspector del nodo y clasifique cada campo en técnico, de negocio u operativo.
- Siga la procedencia: ejecución, proceso, entradas y operaciones, con filas de entrada y de salida.
- En el inspector de registros, elija una fila de Silver y recorra las filas de origen de las que procede; cambie el rol para ver la redacción.

**Para discutir**

- ¿Quién es responsable de mantener cada familia de metadatos?
- ¿Qué se pierde si el catálogo solo guarda metadatos de negocio?

**Errores frecuentes**

- Llamar «linaje» a cualquier metadato: el linaje es la relación entre activos, no sus atributos.
- Creer que ocultar un valor lo vuelve no clasificado: la clasificación sigue siendo metadato técnico visible.

**Cómo evaluar**

- Clasifica correctamente un campo nuevo en una de las tres familias.
- Nombra la ejecución y las entradas que produjeron una versión concreta.

**Conclusión del capítulo:** silver.ventas v1 tiene 7 columnas y 1 columna restringida (documento): eso es metadato técnico. La produjo la ejecución R5 (integrate) en el instante simulado 39 ms a partir de dedup.transacciones v1 y raw.clientes v1, con 5 filas de entrada y 4 filas de salida en la integración: eso es metadato operativo y procedencia. Su descripción y su responsable (Ingeniería de datos) no los calcula el motor: los declara el catálogo.

**Limitaciones**

- Los metadatos de negocio de este simulador son textos sintéticos escritos para el ejemplo: el motor no los deriva ni los verifica.
- La procedencia es de tabla y de fila (por justificación): qué entradas intervinieron, no la fórmula algebraica que las combina.
- La redacción por rol es pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q2-1`, `q2-2`, `q2-3`

### Capítulo 3 · Linaje de tablas

**Objetivo:** Construir el linaje de tablas a partir de las ejecuciones: cada operación del motor añade las aristas que leyó y produjo, y cada arista lleva su estado de confirmación.

**Pregunta guía:** ¿Qué hace que una arista del grafo sea confirmada y no solo afirmada?

**Introducción:** Un grafo de linaje (lineage graph) es el conjunto de tablas y de dependencias entre ellas. Aquí se arma paso a paso: avance la reproducción y vea aparecer cada arista cuando la operación que la emite se ejecuta. Cada arista tiene un estado de confianza (lineage confidence): confirmada si una ejecución la respalda, declarada si solo la afirma el catálogo, inferida si salió de una heurística y desconocida si no hay ninguna evidencia. El trazo y el símbolo lo muestran sin depender del color.

**Prerrequisito:** Capítulos 1 y 2: sentidos del linaje, metadatos y procedencia.

**Vistas:** Grafo de linaje

**Variantes:**

- `s0` · S0 · cada arista nace de una ejecución: El pipeline completo con toda su evidencia: el grafo de tablas se arma operación por operación y cada arista queda confirmada por la ejecución que la emitió.
- `e6` · E6 · se pierde la evidencia de la integración: La ejecución de la integración pierde su registro: el catálogo todavía afirma sus aristas, pero ya nada las respalda. Desmonta «si está en el grafo, está confirmado».

**Conceptos núcleo:** `lineage-graph`, `lineage-confidence` · **de apoyo:** `data-lineage`, `metadata-catalog`, `data-product`

**Guion sugerido**

- Con la variante S0 en el paso 0, pregunte qué tablas existen antes de ejecutar nada y por qué el grafo está vacío.
- Avance operación por operación: cada arista resaltada es la que emite el paso activo.
- En la integración aparece Silver con dos entradas a la vez; pida identificar qué proceso las emite.
- Cambie a la variante E6 y vuelva a recorrer: dos aristas ya existen desde el paso 0 (el catálogo las declara) pero ninguna ejecución las emite.
- Cierre con la leyenda: trazo continuo, discontinuo largo, punteado y gris con «?».

**Duración sugerida:** 18 min

**Preparación**

- Variante S0 en el paso 0 (el capítulo abre al inicio para ver el grafo crecer).
- Deje visible la leyenda de estados.

**Secuencia en el simulador**

- Pregunta inicial: «si no hay ejecuciones, ¿hay linaje?». El grafo vacío del paso 0 es la respuesta.
- Avance de operación en operación y pida predecir qué arista aparece en el siguiente paso.
- Seleccione una arista y lea su evidencia: operación, ejecución y estado.
- Cambie a la variante E6 y compare con S0 en el mismo paso: las aristas declaradas ya están dibujadas pero no tienen evidencia.

**Para discutir**

- ¿Qué riesgo corre un auditor que trata una arista declarada como confirmada?
- ¿Quién debería mantener el catálogo declarado y cómo se detecta que quedó desactualizado?

**Errores frecuentes**

- Pensar que el color indica el estado: el estado va en el trazo y en el símbolo.
- Creer que «declarado» es un estado intermedio entre confirmado y falso: es una afirmación sin respaldo, no un error.

**Cómo evaluar**

- Predice qué arista emite la siguiente operación.
- Explica por qué dos aristas pasan de confirmadas a declaradas en E6.

**Conclusión del capítulo:** El grafo de tablas termina con 12 tablas y 13 aristas emitidas a lo largo de 8 ejecuciones: 13 confirmadas por la evidencia de una ejecución. Ninguna queda sin respaldo: el linaje es exactamente lo que el motor ejecutó.

**Limitaciones**

- Es linaje de tablas: no distingue columnas ni filas (capítulos 4 y 5). Una arista de tabla no dice qué valor pasa por ella.
- La confianza «inferida» existe en el modelo del dominio, pero estos escenarios no la producen: aquí solo se ven aristas confirmadas y declaradas.
- El «inferido» de este simulador es una heurística declarada; no es el «inferido» de Arquitectura Medallion (reconstruido de un manifiesto).
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q3-1`, `q3-2`, `q3-3`

### Capítulo 4 · Linaje de columnas

**Objetivo:** Seguir una columna hasta las columnas de las que sale e identificar la transformación de cada arista: copia, renombre, cálculo, clave, filtro o agregado.

**Pregunta guía:** ¿De qué columnas sale cada columna de Silver y cuáles de esas aristas transportan valor?

**Introducción:** El linaje de columna (column-level lineage) baja un nivel respecto del de tablas: cada arista une una columna de entrada con una de salida y dice qué hace el proceso entre ambas. Las aristas de valor (value) llevan el valor de la entrada a la salida y tienen cuatro papeles: copia (el mismo valor), renombre (el mismo valor con otro nombre), cálculo (un valor nuevo derivado de otro) y agregado (un valor que resume muchas filas). Las demás aristas no transportan valor: la clave de integración asocia filas, el filtro decide qué filas pertenecen. Elija una columna y lea de dónde sale; la tabla muestra también la columna de entrada y el estado de cada arista.

**Prerrequisito:** Capítulo 3: grafo de tablas y estado de confirmación de las aristas.

**Vistas:** Explorador de columnas

**Variantes:**

- `silver` · Silver · renombre y cálculo: Silver es la tabla donde las columnas cambian de forma: una se renombra, otra se calcula, la clave de cliente aparece también como clave de integración y el resto se copia.
- `gold` · Gold · agregado: La columna total_cop de Gold resume muchas filas: recibe un agregado de los importes y una clave de grupo que decide en qué fila cae cada venta. Seguirla hasta las fuentes muestra qué columnas importan de verdad.

**Conceptos núcleo:** `column-lineage`, `value-dependency` · **de apoyo:** `lineage-graph`, `lineage-confidence`, `data-lineage`

**Guion sugerido**

- Empiece con la variante Silver y pida predecir, sin mirar, qué columnas se copian y cuáles cambian.
- Seleccione cliente_id: recibe un renombre y dos claves de integración desde columnas distintas; pregunte cuál de las tres transporta valor.
- Cambie a la variante Gold y siga total_cop hacia las fuentes; observe que ciudad llega como clave de grupo, no como valor.
- Retroceda la reproducción: antes de la proyección, las columnas de Silver no tienen entradas.

**Duración sugerida:** 18 min

**Preparación**

- Variante Silver con la reproducción al final.
- Deje abierta la tabla «Cómo se obtiene cada columna» y la columna cliente_id seleccionada.

**Secuencia en el simulador**

- Pida al grupo clasificar a mano las siete columnas de Silver antes de abrir la tabla: copia, renombre o cálculo.
- Abra la tabla y compare; detenga la discusión en cliente_id, que recibe tres aristas.
- Pregunte qué diferencia hay entre «de dónde sale el valor» y «qué columna se usó para unir filas».
- Cambie a la variante Gold y recorra total_cop hacia las fuentes; cierre pidiendo nombrar las columnas de origen.

**Para discutir**

- ¿Qué riesgo tiene tratar una clave de integración como si aportara valor?
- ¿Qué cambia para un consumidor si una columna se renombra pero no se calcula de otra forma?

**Errores frecuentes**

- Creer que un renombre crea un dato nuevo.
- Creer que toda arista de columna transporta valor: las claves y los filtros no lo hacen.

**Cómo evaluar**

- Clasifica correctamente una columna de Silver en copia, renombre o cálculo.
- Distingue, en una columna con varias aristas, la que transporta valor.

**Conclusión del capítulo:** En silver.ventas, 5 columnas son copias directas de 7 (txn, importe_cop, fecha, ciudad y documento); cliente_id se obtiene por renombre de dedup.transacciones.cliente; mes se calcula a partir de dedup.transacciones.fecha. La columna cliente_id recibe además 2 aristas de clave (dedup.transacciones.cliente y raw.clientes.cliente) que asocian filas pero no aportan valor: solo 1 arista de las 3 que llegan a ella transporta valor. Siguiendo total_cop de Gold hacia las fuentes, el recorrido termina en crm.clientes.ciudad, ventas.transacciones.importe_cop y ventas.transacciones.txn.

**Limitaciones**

- El linaje de columna dice de qué columnas sale otra y con qué papel, pero no la expresión que las combina: una arista de cálculo no revela la fórmula.
- Una columna sin aristas de entrada es una columna de origen del escenario; que no tenga linaje no significa que no tenga procedencia fuera del pipeline.
- Las aristas de columna se emiten operación por operación, igual que las de tabla: antes de que la operación se ejecute, la columna no tiene entradas visibles.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q4-1`, `q4-2`, `q4-3`

### Capítulo 5 · Linaje de registros y celdas

**Objetivo:** Explicar una celda por las filas de origen que la forman y separar de ellas las filas rechazadas, duplicadas o huérfanas, que son evidencia y no contribuyentes.

**Pregunta guía:** ¿Qué filas de Ventas forman la celda de Bogotá y por qué otras filas relacionadas con ella no la forman?

**Introducción:** El linaje de registro baja hasta las filas: de una celda de Gold se llega a las filas de origen que la producen, con cuánto aporta cada una. No todo lo que toca a la celda la forma. Una fila rechazada por una regla, una fila duplicada o una fila sin cliente quedaron fuera por una razón que la ejecución dejó registrada; esa razón es evidencia informativa (informative): documenta qué pasó, pero no aporta valor. En la vista de contribuciones, los contribuyentes van en una lista y las filas relacionadas que no aportan, en otra, con su motivo. El inspector de registros sigue una fila concreta de principio a fin.

**Prerrequisito:** Capítulos 3 y 4: aristas de tabla y de columna.

**Vistas:** Contribuciones · Inspector de registros

**Variantes:**

- `s0` · S0 · la celda de Bogotá y las filas de origen: Una celda de Gold se explica con las filas de origen que la forman; las filas rechazadas y duplicadas que la rodean no la forman y se muestran aparte como evidencia.
- `e3` · E3 · se elimina T003: Si desaparece una fila de origen, pierden exactamente su aporte las celdas que la contenían (la de su ciudad y el total que las suma); las celdas que no la contenían no cambian: la contribución es específica de cada fila.

**Conceptos núcleo:** `informative-evidence` · **de apoyo:** `record-lineage`, `provenance`, `data-lineage`

**Guion sugerido**

- Abra la variante S0 en Contribuciones con la celda de Bogotá: cuente contribuyentes y compare con las filas apartadas.
- Pida predecir, antes de mirar, cuántas filas de Ventas «tocan» Bogotá y cuántas la forman.
- En el inspector de registros, abra T004 y la segunda T001 y lea su disposición; después abra una fila de Silver y recorra de dónde procede.
- Cambie a la variante E3 y repita: desaparece un contribuyente de Bogotá y del total; las celdas que no lo contenían no cambian.

**Duración sugerida:** 20 min

**Preparación**

- Variante S0, Contribuciones, celda de Bogotá, reproducción al final.
- Deje a mano la pestaña de Inspector de registros con T004 seleccionada.

**Secuencia en el simulador**

- Pregunte cuántas transacciones tienen cliente en Bogotá y cuántas aparecen en la celda.
- Abra la lista de contribuyentes y la de filas relacionadas: la diferencia son las filas apartadas.
- Abra T004 en el inspector y lea por qué no llega a Silver; abra la segunda T001 y lea con cuál se queda el pipeline.
- Cambie a E3: ¿qué contribuyente desaparece y qué hace la evidencia con las filas apartadas?

**Para discutir**

- ¿Qué pasaría con una auditoría si las filas rechazadas contaran como contribuyentes?
- ¿Quién necesita ver las filas apartadas: el analista, el auditor, el custodio?

**Errores frecuentes**

- Creer que toda fila relacionada con la celda la forma.
- Confundir «duplicado» (misma clave, conserva la primera) con «rechazado» (no cumple una regla).

**Cómo evaluar**

- Lista las filas que forman una celda y su aporte.
- Explica con la evidencia por qué una fila relacionada no aporta.

**Conclusión del capítulo:** La celda de Bogotá vale 175.000 y la forman 2 filas de origen distintas: T001 (100.000) y T003 (75.000). Además 2 filas relacionadas no aportan y quedan como evidencia aparte: T001#2: duplicado, repite a T001#1, que sí continúa y T004: rechazada, no cumple la regla importe-positivo@1. El total de ventas (280.000) tiene 4 contribuyentes distintos.

**Limitaciones**

- La contribución se calcula por justificación: qué filas de origen intervinieron y con qué multiplicidad, no una fórmula algebraica por celda.
- La evidencia informativa documenta lo que ocurrió en una ejecución concreta: si cambia la regla o la fuente, cambia con ella.
- Las filas relacionadas se muestran por su clave y su aparición (T001#2 es la segunda fila con la clave T001), nunca por su contenido restringido.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q5-1`, `q5-2`, `q5-3`

### Capítulo 6 · Transformaciones y dependencias

**Objetivo:** Distinguir las dependencias que aportan valor de las que solo deciden qué pasa: la regla es control y la columna evaluada es filtro.

**Pregunta guía:** ¿Qué hace la regla importe-positivo con val.transacciones y por qué no aporta ningún valor?

**Introducción:** Una tabla puede depender de otra por razones distintas. Una dependencia de valor (value) lleva el valor de una columna a otra. Una de control (control) viene de una regla: decide qué filas pasan, pero no aporta ningún valor a las que pasan. Una de filtro (filter) viene de la columna que la regla evalúa: determina si una fila pertenece al resultado. La misma columna importe_cop llega a la validación por dos aristas distintas: una de valor (su copia) y una de filtro (su uso como predicado). Seleccione la columna y lea el papel de cada arista; en el grafo, la leyenda lista los tipos de arista presentes.

**Prerrequisito:** Capítulos 3 y 4: aristas de tabla y de columna.

**Vistas:** Grafo de linaje · Explorador de columnas

**Variantes:**

- `validacion` · S0 · val.transacciones: una regla y una columna: El mismo nodo recibe aristas de varios tipos: una de control (la regla), una de valor (la copia de importe_cop) y una de filtro (importe_cop como predicado). Sirve para separar lo que aporta valor de lo que solo decide.
- `e4` · E4 · la regla pasa a ≥ 60.000 (versión 2): Cambiar una regla de control no cambia ninguna arista de valor, pero cambia qué filas pasan: el grafo conserva las dos versiones de la regla porque ambas controlaron una versión de la tabla.

**Conceptos núcleo:** `control-dependency`, `filter-dependency` · **de apoyo:** `value-dependency`, `column-lineage`, `data-lineage`

**Guion sugerido**

- Abra la variante S0: en el grafo (profundidad 1) están la regla y raw.transacciones; en el explorador de columnas, importe_cop de val.transacciones.
- Pida clasificar cada arista: ¿aporta valor? ¿decide qué filas pasan? ¿cuál de las dos cosas?
- Compare la leyenda con las aristas visibles: control, filtro y valor tienen trazos y nombres distintos.
- Cambie a E4: la regla tiene ahora dos versiones; ninguna arista de valor cambió, pero sí qué filas pasan.

**Duración sugerida:** 18 min

**Preparación**

- Variante S0 con el grafo en val.transacciones, profundidad 1.
- Tenga preparada la pestaña del explorador de columnas con importe_cop.

**Secuencia en el simulador**

- Pregunte qué pasaría con una fila si se apagara la regla y qué pasaría con su importe.
- Abra el grafo y nombre cada arista que llega a val.transacciones; use la leyenda.
- En el explorador, lea las dos aristas de importe_cop: copia y predicado.
- Cambie a E4 y observe que el grafo conserva las dos versiones de la regla.

**Para discutir**

- ¿Quién debe aprobar un cambio de regla, si no cambia ningún valor pero sí qué filas pasan?
- ¿Qué dependencia de control convendría documentar aunque no aporte valor?

**Errores frecuentes**

- Creer que la regla «produce» el valor de salida.
- Creer que «filtro» y «control» son sinónimos: uno nace de la regla y el otro de la columna que evalúa.

**Cómo evaluar**

- Dice cuáles de las aristas que llegan a una tabla aportan valor.
- Explica por qué un cambio de regla no aparece como cambio de valor.

**Conclusión del capítulo:** A val.transacciones llegan 2 aristas de tabla; 1 es de control (importe-positivo@1) y no aporta ningún valor: decide qué filas pasan. La columna importe_cop llega por 2 aristas: 1 de valor (la copia) y 1 de filtro (el predicado). El filtro decide la pertenencia de cada fila; tampoco transporta su valor.

**Limitaciones**

- El control se modela como una arista de la regla hacia la tabla: no dice qué condición evalúa ni qué filas apartó (eso lo cuenta la evidencia de registro, capítulo 5).
- La separación entre control y filtro es de este simulador: otras herramientas de linaje las llaman dependencias de control o de filtro con otros nombres.
- Las versiones de una regla son nodos distintos: el grafo muestra todas las que intervinieron en alguna versión de la tabla.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q6-1`, `q6-2`, `q6-3`

### Capítulo 7 · Joins y cardinalidad

**Objetivo:** Entender cómo un join puede multiplicar filas por su cardinalidad, distinguir contribuyentes distintos de aportes y comprobar la recuperación con dimensionDedupe.

**Pregunta guía:** ¿Por qué Bogotá suma más cuando una clave se repite en la dimensión, si ninguna transacción cambió?

**Introducción:** Un join asocia cada fila de una tabla con las filas de otra que comparten una clave. La cardinalidad de esa relación decide cuántas filas salen: si cada transacción empareja con un solo cliente (muchos a uno), cada una aparece una vez; si la clave del cliente está repetida, la transacción empareja con dos filas y aparece dos veces. Las aristas de integración (integration) registran esa clave. En la vista de contribuciones hay dos números distintos: los contribuyentes distintos (filas de origen) y los aportes (cuántas veces aportan, contando la multiplicidad). Cuando difieren, algo se está contando más de una vez.

**Prerrequisito:** Capítulos 4 y 5: aristas de columna y contribuciones de una celda.

**Vistas:** Contribuciones · Grafo de linaje

**Variantes:**

- `duplicada` · Incidente 4 · C01 repetido en CRM: La clave C01 aparece dos veces en la dimensión de clientes: el join empareja T001 con las dos filas y la multiplica. Bogotá se infla sin que ninguna transacción cambie.
- `recuperada` · Recuperación · dimensionDedupe: Se deduplica la dimensión antes del join: aparece una tabla nueva (dedup.clientes) y cada transacción vuelve a emparejar con una sola fila de cliente.
- `contradictoria` · Variante contradictoria · la fila repetida cambia de ciudad: La fila repetida de C01 trae otra ciudad: T001 aporta a dos grupos a la vez. No hay recuperación posible sin decidir cuál de las dos filas manda.

**Conceptos núcleo:** `integration-dependency`, `cardinality` · **de apoyo:** `deduplication`, `record-lineage`, `data-lineage`

**Guion sugerido**

- Abra la variante «C01 repetido» y la celda de Bogotá: compare contribuyentes distintos y aportes antes de leer la tabla.
- Pida predecir qué otra celda se infla y confirme con el total del indicador.
- Cambie a la recuperación: en el grafo aparece dedup.clientes entre raw.clientes y silver.ventas.
- Cierre con la contradictoria: elija la celda de Medellín y observe que T001 aporta a dos ciudades.

**Duración sugerida:** 20 min

**Preparación**

- Variante «C01 repetido» en Contribuciones, celda de Bogotá, reproducción al final.
- Prepare la pregunta: «¿qué cifra se movió sin que nadie tocara las ventas?»

**Secuencia en el simulador**

- Muestre el valor de Bogotá y pida estimarlo a mano con las ventas de la ciudad.
- Lea contribuyentes distintos frente a aportes y busque la fila con multiplicidad.
- Abra el grafo de Silver en profundidad 1 y localice la arista de integración con la clave de cliente.
- Cambie a la recuperación y compare el grafo y las cifras; termine con la variante contradictoria.

**Para discutir**

- ¿Dónde conviene detectar una clave duplicada: en la fuente, antes del join o en el indicador?
- ¿Qué evidencia necesita un auditor para aceptar la cifra recuperada?

**Errores frecuentes**

- Buscar el error en las transacciones, que no cambiaron.
- Creer que deduplicar siempre arregla un join: depende de si las filas repetidas coinciden.

**Cómo evaluar**

- Explica la diferencia entre contribuyentes distintos y aportes.
- Identifica la tabla que introduce la recuperación y por qué va antes del join.

**Conclusión del capítulo:** Bogotá vale 275.000 con 2 contribuyentes distintos pero 3 aportes: T001 ×2 (200.000) y T003 (75.000). La multiplicidad sale de la cardinalidad del join, no de las ventas. El total del indicador sube a 380.000.

**Limitaciones**

- La multiplicidad se declara en el join del motor; el simulador no detecta cardinalidades en consultas arbitrarias.
- La recuperación con dimensionDedupe supone que las filas repetidas son idénticas; con la fila contradictoria no basta.
- Los contribuyentes distintos y los aportes se calculan sobre la ejecución en curso: otra versión de CRM puede dar otros números.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q7-1`, `q7-2`, `q7-3`

### Capítulo 8 · Agregaciones e indicadores

**Objetivo:** Leer un indicador como la suma de las contribuciones de sus filas de origen y distinguir un agregado que depende del valor (suma) de uno que depende de la pertenencia (cuenta).

**Pregunta guía:** ¿Qué cambia en el total de ventas y qué no cambia en el número de ventas cuando se corrige un importe?

**Introducción:** Una agregación resume muchas filas en una celda. Cada fila de origen aporta una contribución a la celda: en una suma, su importe; en una cuenta, la unidad. La suma de las contribuciones reconstruye la celda (reconstrucción exacta): si falta o sobra una fila, no coincide. Por eso un indicador no es un número suelto, sino el resultado de un conjunto de filas con sus aportes. Un agregado de suma depende del valor de cada fila; un agregado de cuenta (COUNT) depende solo de que la fila pertenezca al grupo. La vista de contribuciones explica la celda; el explorador de columnas, de qué columnas de Silver sale cada agregado.

**Prerrequisito:** Capítulos 5 y 6: contribuciones de una celda y dependencias que no aportan valor.

**Vistas:** Contribuciones · Explorador de columnas

**Variantes:**

- `s0` · S0 · el total de ventas y el número de ventas: El indicador total es la suma de las contribuciones de sus filas de origen (I1); el número de ventas cuenta filas. Dos agregados de la misma tabla que dependen de cosas distintas.
- `e8` · E8 · error de captura: T007 = 550.000: Un solo importe cambia de valor: el total cambia porque depende del valor, el número de ventas no cambia porque depende solo de qué filas pertenecen al grupo.

**Conceptos núcleo:** `contribution` · **de apoyo:** `value-dependency`, `column-lineage`, `record-lineage`

**Guion sugerido**

- Abra la variante S0 en Contribuciones con el total de ventas: lea los contribuyentes y la reconstrucción.
- Cambie la celda a «Gold · Bogotá · número de ventas»: ahora cada aporte es una unidad.
- En el explorador de columnas, abra n_ventas: lea el tipo de cada arista de entrada (txn y ciudad): ninguna viene de importe_cop.
- Cambie a E8 y compare: el total cambia, el número de ventas no.

**Duración sugerida:** 18 min

**Preparación**

- Variante S0 en Contribuciones con el total de ventas, reproducción al final.
- Prepare la celda «Gold · Cali · número de ventas» para la comparación con E8.

**Secuencia en el simulador**

- Pregunte de qué filas sale el total y compruebe con la lista de contribuyentes.
- Cambie a la celda de número de ventas y compare lo que aporta cada fila.
- Abra n_ventas en el explorador de columnas y nombre de qué columna depende.
- Cambie a E8: ¿qué celdas cambian y cuáles no? Pida justificarlo con las dependencias.

**Para discutir**

- ¿Qué indicadores de su organización son cuentas y cuáles son sumas? ¿Qué cambia al corregir un dato?
- ¿Cómo se debería comunicar a los consumidores un cambio que afecta solo a los agregados de suma?

**Errores frecuentes**

- Creer que todo agregado cambia cuando cambia una fila de origen.
- Creer que la reconstrucción exacta valida el indicador: solo valida su construcción.

**Cómo evaluar**

- Reconstruye un indicador con sus contribuciones.
- Predice si un cambio de importe altera un agregado de suma o de cuenta.

**Conclusión del capítulo:** El total de ventas vale 280.000 y es la suma exacta de 4 contribuyentes distintos: T001 (100.000), T002 (50.000), T003 (75.000) y T007 (55.000). El número de ventas de Bogotá (2) depende de silver.ventas.ciudad (clave de grupo, no transporta valor) y silver.ventas.txn (agregado, transporta valor): cuenta filas y no depende de ningún importe.

**Limitaciones**

- Solo hay dos agregados (suma y cuenta) sobre una sola tabla: el simulador no cubre promedios, máximos ni agregados no aditivos.
- La contribución de una fila a una cuenta es siempre una unidad; no hay una noción de «peso» de la fila.
- La reconstrucción exacta comprueba que los aportes suman el valor de la celda, no que la celda sea la cifra que el negocio espera.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q8-1`, `q8-2`, `q8-3`

### Capítulo 9 · Linaje de procesos y ejecuciones

**Objetivo:** Leer el linaje desde las ejecuciones: qué proceso corrió, qué versiones leyó y cuáles produjo, y qué evidencia dejó.

**Pregunta guía:** ¿Qué ejecución produjo silver.ventas, qué versiones leyó y qué dejó registrado?

**Introducción:** Hasta aquí el grafo unía datos con datos. El linaje de procesos añade el eslabón intermedio: la ejecución (execution) de un proceso en un momento dado. Cada ejecución consume versiones de entrada y produce versiones de salida; esas versiones son nodos propios (ver:) y las aristas de ejecución las unen: «consumida» de la versión a la ejecución y «producida» de la ejecución a la versión. La ejecución también guarda su estado final y si dejó evidencia. Una versión nueva solo existe si el contenido cambió; si no cambió, la ejecución se omite y la versión anterior sigue siendo la vigente. Elija una ejecución en la línea de tiempo y siga sus aristas.

**Prerrequisito:** Capítulos 2 y 3: procedencia y grafo de tablas.

**Vistas:** Línea de tiempo de ejecuciones

**Variantes:**

- `s0` · S0 · ocho ejecuciones, una por proceso: Cada proceso se ejecuta una vez: lee versiones de datasets y produce otras. La ejecución es el eslabón que explica cada versión.
- `e7` · E7 · reprocesamiento: dos ejecuciones por proceso: Tras un cambio en Ventas se vuelve a ejecutar el pipeline: el mismo proceso tiene dos ejecuciones, las versiones nuevas conviven con las viejas y la ingesta de CRM se omite porque su entrada no cambió.
- `e6` · E6 · la integración pierde su evidencia: La ejecución existe y calculó igual, pero perdió su evidencia: sus aristas de ejecución siguen apareciendo, pero solo como declaradas, sin respaldo que las confirme.

**Conceptos núcleo:** `process-execution` · **de apoyo:** `dataset-version`, `provenance`, `data-lineage`

**Guion sugerido**

- Abra S0 con R5 seleccionada y lea sus aristas de ejecución: dos consumidas y una producida.
- Avance la reproducción desde el inicio y observe cómo pasan las ejecuciones de pendiente a terminada y aparecen sus aristas.
- Cambie a E7: dos ejecuciones por proceso; compare R13 con R5 y observe qué ejecución se omitió.
- Cambie a E6: las aristas de la ejecución de la integración aparecen como declaradas, no confirmadas, aunque su registro sigue ahí.

**Duración sugerida:** 18 min

**Preparación**

- Variante S0, línea de tiempo con R5 seleccionada, reproducción al final.
- Prepare la pregunta: «¿qué ejecución produjo la versión que consume el tablero?»

**Secuencia en el simulador**

- Pregunte qué ejecución produjo Silver y pida leer, en la línea de tiempo, su proceso y sus versiones.
- Abra las aristas de ejecución de R5 y nombre qué versión es nodo y qué ejecución es nodo.
- Cambie a E7 y busque la ejecución omitida; pregunte por qué no produjo una versión nueva.
- Cierre con E6: qué se pierde cuando una ejecución no deja evidencia: sus aristas dejan de estar confirmadas.

**Para discutir**

- ¿Qué información de una ejecución necesita un auditor que no está en el dato final?
- ¿Cómo se debería marcar en un catálogo una ejecución sin evidencia?

**Errores frecuentes**

- Confundir la versión de un dataset con la ejecución que la produjo.
- Creer que una ejecución omitida es un error: significa que su entrada no cambió.

**Cómo evaluar**

- Nombra la ejecución, el proceso y las versiones de entrada y de salida de una versión.
- Explica por qué las aristas de una ejecución sin evidencia son declaradas y no confirmadas.

**Conclusión del capítulo:** La ejecución R5 (integrate) leyó dedup.transacciones v1 y raw.clientes v1 y produjo silver.ventas v1; quedó exitosa y dejó evidencia. R8 (consume) consumió ind.total_ventas v1 y ind.ventas_por_ciudad v1 y no produjo ninguna versión: aparece en el linaje solo por sus aristas de consumo.

**Limitaciones**

- Las ejecuciones son simuladas: sus instantes son milisegundos simulados, no tiempos de un planificador real.
- El linaje de procesos dice qué versiones leyó y produjo cada ejecución, no cómo se programó ni quién la lanzó.
- Una ejecución sin evidencia sigue existiendo en el registro (sus operaciones se conservan) pero sus aristas solo pueden declararse, no confirmarse.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q9-1`, `q9-2`, `q9-3`

### Capítulo 10 · Versionado y linaje temporal

**Objetivo:** Comparar dos versiones de un dataset (versionado por contenido): qué filas, celdas y aristas de ejecución cambian y qué versiones se reutilizan sin cambio.

**Pregunta guía:** ¿Qué cambió entre la versión 1 y la versión 2 de un dataset, y qué versiones siguen siendo las mismas?

**Introducción:** Un dataset no se sobrescribe: cada vez que su contenido cambia nace una versión nueva y la anterior sigue ahí, con la ejecución que la produjo. El versionado es por contenido: si una ejecución recalcula y obtiene el mismo contenido, no hay versión nueva; si su entrada no cambió, la ejecución ni siquiera se hace (queda omitida). El comparador pone dos versiones lado a lado y distingue tres cosas: las filas y celdas que cambian, las aristas de ejecución de cada versión (qué versiones leyó la ejecución que la produjo) y las versiones que se reutilizan sin cambio. Elija la variante y lea primero el resumen; después, la tabla de celdas. La consulta histórica (as-of) pregunta por el valor de una celda tal como era en una versión anterior: se resuelve con las versiones que registró la ejecución, no con las últimas.

**Prerrequisito:** Capítulo 9: ejecuciones y versiones de dataset.

**Vistas:** Comparador de versiones

**Variantes:**

- `e7-total` · E7 · el total en v1 frente a v2: El indicador cambia de versión tras reprocesar una venta corregida: la comparación muestra el valor antes y después sin escribir encima del anterior.
- `e7-silver` · E7 · Silver v1 frente a v2: Una capa intermedia: cambia una sola celda de una sola fila, y la nueva integración reutiliza sin cambio la versión de CRM que ya existía.
- `e7-asof` · E7 · consulta histórica: el total de la versión 1: Preguntar al pasado: explicar el total que se informó con la versión 1 exige resolver cada dato con la versión que se usó entonces; con la última versión la explicación ya no cuadra.
- `e3` · E3 · Silver con una fila menos: No todo cambio es una celda: aquí la versión nueva pierde una fila entera y el resto queda igual.
- `e5` · E5 · el esquema cambia y el resto no se ejecuta: Las filas son las mismas pero una columna cambia de nombre: la versión nueva existe, las ejecuciones siguientes quedan omitidas y los productos no se actualizan.

**Conceptos núcleo:** `content-versioning` · **de apoyo:** `dataset-version`, `process-execution`, `data-lineage`

**Guion sugerido**

- Abra E7 con el total: v1 y v2 tienen huellas distintas y cambia una sola fila.
- Cambie a Silver: una fila, una celda; lea qué versión de entrada reutiliza la nueva integración.
- E3: la versión nueva pierde una fila. E5: las filas son las mismas, cambia el esquema y lo de abajo no se ejecuta.

**Duración sugerida:** 18 min

**Preparación**

- Variante E7 con el total y el panel lateral abierto.
- Pregunta de arranque: «si el total pasó de una cifra a otra, ¿qué se conserva de la primera?»

**Secuencia en el simulador**

- Pida leer, en las dos versiones del total, la huella, el número de filas y la ejecución que cada una produjo.
- Pase a Silver y localice la única celda que cambia; pida que la ubiquen en la tabla de antes y después.
- Lea las aristas de ejecución: cuáles son «en ambas» y qué significa que se reutilicen.
- Cierre con E3 y E5: no todo cambio es una celda (una fila entera, un nombre de columna) y no todo cambio produce versiones aguas abajo.
- Termine con la consulta histórica: pida predecir qué cuadra al preguntar por el total de la versión 1 y comprobar la reconstrucción con las versiones registradas y con las últimas.

**Para discutir**

- ¿Cuándo conviene conservar versiones antiguas y cuándo cuesta demasiado?
- ¿Qué decisión se tomó con la versión anterior y cómo se reconstruiría?

**Errores frecuentes**

- Pensar que una versión nueva sobrescribe a la anterior.
- Creer que una ejecución omitida es un error: significa que su entrada no cambió.

**Cómo evaluar**

- Nombra las filas y celdas que cambian entre dos versiones.
- Explica por qué una versión se reutiliza sin cambio y qué ejecución se omite.

**Conclusión del capítulo:** ind.total_ventas v1 vale 280.000 y v2 vale 295.000: cambia 1 fila. Las dos versiones tienen huellas distintas y las produjeron las ejecuciones R7 y R15; la primera sigue disponible para explicar lo que se informó con ella.

**Limitaciones**

- El versionado es por contenido de un dataset de la simulación: no modela ramas, etiquetas ni versiones de código o de esquema fuera de lo que cambia el contenido.
- La comparación empareja las filas por su clave de negocio y aparición: no detecta que una fila «se movió» de lugar.
- Las huellas se muestran abreviadas; dos versiones con la misma huella tienen el mismo contenido.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`

### Capítulo 11 · Análisis de impacto

**Objetivo:** Distinguir el impacto potencial (lo que el linaje alcanza) del efectivo (lo que cambia al reejecutar) y leer sus falsos positivos y falsos negativos.

**Pregunta guía:** Si cambia este dato, ¿qué alcanza el linaje y qué cambia de verdad?

**Introducción:** Antes de tocar un dato conviene saber qué depende de él. El impacto potencial sale de recorrer el linaje hacia abajo con una propagación ampliada (por columna, sin mirar valores): es prudente y puede alcanzar nodos que en realidad no cambian (falsos positivos). El impacto efectivo sale de volver a ejecutar el pipeline completo con el cambio y comparar las salidas: es lo que cambia de verdad. Todo lo efectivo debería estar dentro del potencial; si algo cambia sin que el linaje lo alcanzara (falso negativo), el linaje está incompleto. Elija la variante y compare, por dataset, el potencial con el efectivo.

**Prerrequisito:** Capítulos 3 y 6: linaje descendente y dependencias de valor, control y filtro.

**Vistas:** Análisis de impacto

**Variantes:**

- `c02` · S0 · C02 cambia de ciudad: El caso típico de falso positivo: el cliente cambia de ciudad, el linaje alcanza al total, pero el total no cambia porque solo se mueve entre ciudades.
- `rule` · S0 · la regla de validación sube a 60.000: Un cambio de regla alcanza a todo lo que pasa por la validación (potencial amplio), pero solo cambia lo que la regla deja fuera.
- `doc` · S0 · se cambia el documento de C01: Un atributo restringido que no se usa en las agregaciones: el impacto potencial lo alcanza, pero casi nada cambia al reejecutar.
- `doc-rg` · RG · el mismo cambio con Gold proyectando el documento: Con la opción de proyectar el atributo restringido hasta Gold el pipeline proyecta el documento hasta Gold: el mismo cambio ahora sí cambia una fila de Gold, y por eso el impacto efectivo crece.
- `inc11` · Incidente 11 · dependencia oculta: El mismo cambio de C02, pero la integración y la agregación no emiten sus aristas: el efectivo contiene celdas que el potencial no alcanzó (falsos negativos, linaje incompleto).

**Conceptos núcleo:** `impact-analysis`, `potential-effective-impact` · **de apoyo:** `downstream-lineage`, `data-lineage`

**Guion sugerido**

- Abra el cambio de C02: lea, por dataset, cuántos nodos alcanza el linaje y cuántos cambian.
- Compare el cambio de regla con el de una celda: el potencial es mucho más amplio.
- Pase a la variante en la que Gold proyecta el documento: el cambio llega a Gold.
- Abra el incidente 11: el aviso de linaje incompleto aparece cuando hay falsos negativos.

**Duración sugerida:** 20 min

**Preparación**

- Variante del cambio de C02 con el panel lateral abierto.
- Pregunta de arranque: «si cambiamos esto, ¿a quién avisamos?»

**Secuencia en el simulador**

- Pida predecir qué alcanza el cambio de C02 y luego leer la tabla de potencial y efectivo por dataset.
- Pida nombrar los falsos positivos y explicar por qué el total no cambia.
- Compare con el cambio de regla: potencial mucho más ancho, efectivo menor.
- Cierre con el incidente 11: falsos negativos = linaje incompleto, y por qué eso es más grave que un falso positivo.

**Para discutir**

- ¿A quién se avisa cuando el impacto potencial es mayor que el efectivo?
- ¿Qué costaría reejecutar siempre para conocer el efectivo?

**Errores frecuentes**

- Confundir «alcanzado» con «cambiado».
- Creer que un falso positivo es un error del linaje.

**Cómo evaluar**

- Distingue impacto potencial y efectivo con cifras de la variante.
- Explica qué indica un falso negativo.

**Conclusión del capítulo:** El cambio de C02 alcanza 12 nodos (potencial) y cambian 8 (efectivo): 4 falsos positivos (gold.ventas_ciudad, ind.total_ventas, ind.ventas_por_ciudad y consumer.reporte) y 0 falsos negativos. El potencial es una cota segura: contiene todo lo que cambia y también el total, que no cambia.

**Limitaciones**

- El impacto efectivo reejecuta el pipeline de la simulación con el cambio hipotético: no toca ningún dato ni sistema real.
- El potencial se estrecha a nivel de fila solo cuando el linaje por registro lo permite; en las agregaciones y las reglas queda a nivel de columna.
- Un falso positivo no es un error del linaje: es el precio de una cota segura. Un falso negativo sí revela un hueco del linaje.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q11-1`, `q11-2`, `q11-3`

### Capítulo 12 · Causa raíz y propagación de errores

**Objetivo:** Seguir el linaje hacia arriba desde una celda anómala hasta las filas de origen candidatas y ver cómo la causa se propaga a los consumidores.

**Pregunta guía:** Este valor está mal: ¿de qué fila de origen viene la diferencia y a quién más alcanza?

**Introducción:** Cuando un indicador sale mal, el linaje permite ir hacia arriba: de la celda anómala a las filas de Silver, Raw y las fuentes que la forman. Para saber cuál de esas filas es la causa hace falta una referencia: el valor esperado o la versión anterior de la misma celda. Una fila candidata «explica la diferencia» si su aportación la reconstruye exactamente. Después se sigue la causa hacia abajo, para ver qué otros nodos y qué consumidores recibieron el mismo error. Cada variante es un incidente del catálogo, activado por separado.

**Prerrequisito:** Capítulos 5 y 11: contribuciones a una celda y análisis de impacto.

**Vistas:** Causa raíz

**Variantes:**

- `inc5` · Incidente 5 · Cali muestra 550.000: Un error de captura en una fila de origen se propaga hasta Cali, el total y los dos consumidores; la referencia es la versión anterior del propio dataset.
- `inc4` · Incidente 4 · Bogotá infla su total: La causa no está en un dato equivocado sino en una fila de CRM repetida: la venta aporta dos veces. La referencia es la ejecución limpia (S0).
- `e7` · E7 · el total sube con un reprocesamiento: Un reprocesamiento legítimo cambia el total: la causa raíz es la fila de Ventas modificada, hallada comparando con la versión anterior del indicador.

**Conceptos núcleo:** `root-cause-analysis` · **de apoyo:** `upstream-lineage`, `impact-analysis`, `data-lineage`

**Guion sugerido**

- Abra el incidente 5: lea la celda anómala, el valor esperado y el recorrido ascendente hasta la fila de Ventas.
- Compare con el incidente 4: aquí la fila de origen es la misma que antes, pero aparece dos veces en el ascenso.
- En E7 la referencia es la versión anterior del total: la causa es una fila modificada por el reprocesamiento.

**Duración sugerida:** 20 min

**Preparación**

- Variante del incidente 5 con el panel lateral abierto.
- Pregunta de arranque: «el tablero dice una cifra que nadie reconoce, ¿por dónde empezamos?»

**Secuencia en el simulador**

- Pida leer el valor observado, el esperado y la diferencia antes de mirar el linaje.
- Recorra el ascenso nivel a nivel hasta las filas de origen y pida nombrar las candidatas.
- Compare las candidatas: cuál explica exactamente la diferencia y por qué las otras no.
- Siga la propagación hacia los consumidores y repita con el incidente 4 para ver una causa que no es un dato equivocado.

**Para discutir**

- ¿Qué referencia usaría en su organización para saber que un valor está mal?
- ¿Qué pasa si hay dos filas que explican la diferencia?

**Errores frecuentes**

- Corregir el síntoma (la celda) y no la fila de origen.
- Creer que la fila candidata siempre tiene un dato equivocado.

**Cómo evaluar**

- Nombra la fila y la columna de origen que explican la diferencia.
- Describe a qué consumidores llega el error.

**Conclusión del capítulo:** Cali muestra 550.000 y debería mostrar 55.000. La fila T007 (importe_cop: 55.000 → 550.000) explica la diferencia; el error se propaga a 9 nodos, incluidos consumer.reporte y consumer.tablero.

**Limitaciones**

- La causa raíz se busca contra una referencia (valor esperado o versión anterior): sin ella el motor no adivina cuál valor es el correcto.
- Una fila candidata que explica la diferencia es la causa de la aportación, no necesariamente un dato equivocado: en el incidente 4 el dato es correcto y la causa es la multiplicidad del join.
- Cada variante activa un solo incidente; la simulación no combina incidentes incompatibles en una misma experiencia.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q12-1`, `q12-2`, `q12-3`

### Capítulo 13 · Linaje incompleto e incertidumbre

**Objetivo:** Contrastar lo que el catálogo declara con lo que las ejecuciones observaron, e identificar aristas desconocidas, inferidas y discrepancias.

**Pregunta guía:** ¿Qué afirma el catálogo que nadie observó, y qué observó una ejecución que el catálogo no afirma?

**Introducción:** El linaje tiene dos orígenes. El catálogo declara dependencias (lo que se dice que ocurre) y las ejecuciones las observan con evidencia (lo que ocurrió). Cuando coinciden, la arista está confirmada. Cuando no, hay una discrepancia: observada y no declarada, declarada y contradicha, o declarada sin evidencia con la que verificarla. Además puede haber aristas inferidas por una heurística (una sugerencia) y aristas desconocidas, donde no hay ninguna evidencia. Un linaje incompleto es el que no muestra algo que existe: por eso, ante la duda, se contrasta con el impacto efectivo. Cada variante es un solo escenario o incidente.

**Prerrequisito:** Capítulos 3, 9 y 11: estados de las aristas, ejecuciones con evidencia e impacto efectivo.

**Vistas:** Catálogo frente a observado

**Variantes:**

- `e6` · E6 · la integración pierde su evidencia: El escenario que la especificación asigna al linaje incompleto: la ejecución existe pero ya no hay respaldo; sus aristas pasan a declaradas y las de fila, a desconocidas.
- `inc1` · Incidente 1 · una dependencia que el catálogo no declara: La ejecución emitió la arista y el catálogo no la declara: está confirmada pero con discrepancia «no declarada».
- `inc2` · Incidente 2 · el catálogo declara una dependencia falsa: El catálogo afirma una dependencia que ninguna ejecución respalda: queda declarada y contradicha por la ejecución.
- `inc11` · Incidente 11 · dependencia oculta: La dependencia no se emitió ni se declaró: el grafo no muestra ninguna discrepancia y solo el impacto efectivo delata el hueco.
- `inc12` · Incidente 12 · aristas inferidas por heurística: Con la inferencia activa aparecen aristas inferidas por heurística (el motivo de cada una se lee en la lista): son sugerencias, no confirmaciones.

**Conceptos núcleo:** `incomplete-lineage`, `catalog-discrepancy` · **de apoyo:** `metadata-catalog`, `lineage-confidence`, `process-execution`

**Guion sugerido**

- Abra E6: lea la matriz por nivel y estado y busque las aristas declaradas y desconocidas.
- Compare los incidentes 1 y 2: la misma discrepancia al revés (observada y no declarada, o declarada y contradicha).
- En el incidente 11 no hay ninguna arista marcada: mire la completitud y el falso negativo.
- En el incidente 12 aparecen aristas inferidas: lea el motivo de cada una (la heurística que las sugirió).

**Duración sugerida:** 20 min

**Preparación**

- Variante E6 con el panel lateral abierto.
- Pregunta de arranque: «¿cuánto de lo que dice el catálogo ha visto alguien ejecutarse?»

**Secuencia en el simulador**

- Pida leer la matriz: cuántas aristas hay confirmadas y cuántas no, por nivel.
- Pida clasificar cada arista del listado: declarada, inferida o desconocida, y su motivo.
- Compare los incidentes 1 y 2 para distinguir «observada y no declarada» de «declarada y contradicha».
- Cierre con el incidente 11: sin discrepancias visibles, el hueco solo aparece en el falso negativo.

**Para discutir**

- ¿Qué haría con una arista declarada que ninguna ejecución respalda?
- ¿Cómo se detecta un linaje incompleto que no deja ninguna marca?

**Errores frecuentes**

- Tratar una arista declarada o inferida como confirmada.
- Creer que sin discrepancias el linaje está completo.

**Cómo evaluar**

- Clasifica una arista como confirmada, declarada, inferida o desconocida y justifica el motivo.
- Explica por qué el incidente 11 no deja discrepancias visibles.

**Conclusión del capítulo:** La ejecución R5 perdió su evidencia: 14 aristas pasan de confirmadas a declaradas (14 sin verificar) y la fila silver.ventas@1#1 tiene 2 aristas desconocidas. Los valores no cambian; cambia cuánto se puede afirmar.

**Limitaciones**

- El catálogo y las ejecuciones son simulados: las discrepancias y las aristas inferidas se generan por construcción para enseñar su lectura.
- Una arista inferida es una heurística (nombre, tipo, posición, contención de valores): sugiere, nunca confirma.
- El linaje incompleto no se ve en el grafo: se detecta por contraste (falsos negativos del impacto, lecturas no declaradas).
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q13-1`, `q13-2`, `q13-3`

### Capítulo 14 · Gobernanza, privacidad y auditoría

**Objetivo:** Leer cómo cambia lo que se ve del linaje según el rol, y reconocer que la redacción ocurre en un único punto de salida.

**Pregunta guía:** ¿Qué recibe cada rol de una columna restringida y hasta dónde llega esa restricción?

**Introducción:** El linaje puede revelar datos que el lector no debe ver: un valor, una clave de fila, una suma. Por eso cada columna tiene una clasificación (pública, interna o restringida) y cada rol una regla: el custodio recibe el valor, el auditor una máscara que deja solo los últimos caracteres y el analista no recibe nada. Esa regla se aplica en un único punto de salida, la redacción del dominio, por el que pasa todo resultado de una consulta de linaje: la interfaz nunca recibe el original, solo lo que su rol permite. Cambie de rol con el selector y compare la fila y la matriz. Después, en el incidente 10, mire hasta dónde se propaga la restricción.

**Prerrequisito:** Capítulos 2 y 8: metadatos y clasificación de columnas, y dependencias de valor.

**Vistas:** Gobierno y redacción

**Variantes:**

- `s0` · S0 · una fila de clientes con su documento: El caso base: «documento» es restringido y el pipeline no lo proyecta a Gold, así que la restricción se queda aguas arriba.
- `inc10` · Incidente 10 · Gold proyecta el documento: Cuando Gold proyecta el documento, el atributo restringido llega a una tabla de consumo: la fila de Gold hereda la restricción y cada rol la ve distinta.

**Conceptos núcleo:** `role-based-redaction`, `restricted-propagation` · **de apoyo:** `data-classification`, `data-masking`, `column-lineage`

**Guion sugerido**

- Cambie de rol con el selector y observe qué columnas cambian en la fila y cuáles no.
- En la matriz, busque la única columna cuya visibilidad depende del rol.
- En el incidente 10, siga «documento» hasta Gold y relacione la propagación con la clasificación.
- Lea el eco de la consulta: es el mismo literal con otro texto según el rol.

**Duración sugerida:** 20 min

**Preparación**

- Variante S0 con el rol Analista y el panel lateral abierto.
- Pregunta de arranque: «¿qué le muestra el linaje a quien no puede ver el dato?»

**Secuencia en el simulador**

- Pida leer la fila como analista y localizar la columna que no recibe valor.
- Cambie a Auditor y a Custodio y pida describir qué cambió y qué no.
- Lea la matriz de roles: la única columna que depende del rol y las tres formas de visibilidad.
- Pase al incidente 10 y pida seguir la restricción hasta Gold y explicar por qué hereda la clasificación.

**Para discutir**

- ¿Quién debería poder pedir el valor completo de una columna restringida, y quién lo registra?
- ¿Qué otras cosas, además del valor, podrían delatarlo (una suma, una clave de fila, un mensaje de error)?

**Errores frecuentes**

- Pensar que ocultar el valor en pantalla basta: la redacción debe ocurrir antes de que el dato salga del dominio.
- Creer que la redacción es una medida de seguridad: aquí es una demostración con datos sintéticos.

**Cómo evaluar**

- Describe qué recibe cada rol de una columna restringida.
- Explica por qué una columna de Gold puede heredar una restricción.

**Conclusión del capítulo:** La fila tiene 1 columna restringida (documento): analista no la recibe, auditor recibe una máscara y custodio el valor. La restricción llega a Gold en 0 columnas: el linaje de columna permite comprobarlo antes de publicar.

**Limitaciones**

- La redacción por rol es pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.
- La matriz de roles es una simplificación de tres perfiles; un sistema real combina roles, propósitos, consentimientos y registros de acceso.
- No hay registro de auditoría de accesos: el simulador muestra qué recibe cada rol, no quién consultó qué.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q14-1`, `q14-2`, `q14-3`

### Capítulo 15 · Linaje automatizado y estándares

**Objetivo:** Leer los eventos de una ejecución en un formato de intercambio: ejecución, proceso, entradas, salidas y facetas de columna.

**Pregunta guía:** ¿Qué tendría que decir una ejecución para que otra herramienta reconstruyera su linaje sin conocer el simulador?

**Introducción:** Cuando el linaje se captura de forma automática, cada ejecución emite eventos: uno al empezar y otro al terminar. Cada evento nombra la ejecución (run), el proceso (job), los datasets que leyó (entradas) y los que produjo (salidas); las salidas pueden llevar facetas, información adicional como, para cada columna, de qué columnas sale y con qué transformación. Un formato común hace que herramientas distintas intercambien linaje. Aquí se genera, desde las ejecuciones del motor, un JSON legible. Formato inspirado en OpenLineage: es un concepto didáctico, no una implementación ni una validación contra su esquema. Además, pasa por la misma redacción que el resto de las vistas: cambie de rol y compare la fila de muestra.

**Prerrequisito:** Capítulos 4, 9 y 14: linaje de columna, ejecuciones y redacción por rol.

**Vistas:** Exportación de eventos

**Variantes:**

- `s0` · S0 · la integración con su evidencia: La ejecución R5 integra ventas y clientes: sus eventos llevan entradas, salida y las facetas de columna de lo que produjo.
- `e6` · E6 · la misma ejecución sin evidencia: La ejecución existe pero perdió su evidencia: el evento lo declara en la faceta de la ejecución y las aristas de columna dejan de ser confirmadas.

**Conceptos núcleo:** `lineage-event`, `column-lineage-facet` · **de apoyo:** `process-execution`, `column-lineage`, `data-masking`

**Guion sugerido**

- Abra R5 y localice el run, el job, las entradas y la salida de cada evento.
- Busque la faceta de linaje de columna de la salida y lea una columna con sus columnas de entrada.
- Cambie a E6 y compare la faceta de evidencia de la ejecución.
- Cambie de rol y mire qué recibe «documento» en la fila de muestra.

**Duración sugerida:** 20 min

**Preparación**

- Variante S0, ejecución R5, panel lateral abierto.
- Pregunta de arranque: «si otra herramienta recibiera solo estos eventos, ¿qué sabría de lo que ocurrió?»

**Secuencia en el simulador**

- Pida identificar, en el evento de fin, la ejecución, el proceso, las entradas y las salidas.
- Pida leer la faceta de columnas de la salida y relacionarla con el explorador de columnas del capítulo 4.
- Pase a E6: qué cambia en el evento cuando la ejecución pierde su evidencia.
- Cambie de rol y compruebe que el JSON pasa por la misma redacción que la interfaz.

**Para discutir**

- ¿Qué ganaría y qué perdería su organización al adoptar un formato común de eventos?
- ¿Qué información de un evento real no debería viajar entre herramientas?

**Errores frecuentes**

- Creer que este JSON es válido para OpenLineage o que se puede enviar a un servidor de linaje.
- Pensar que el evento contiene datos: solo contiene identificadores, esquemas y relaciones.

**Cómo evaluar**

- Nombra los elementos de un evento de linaje: run, job, entradas, salidas y facetas.
- Explica por qué la exportación debe pasar por la misma redacción que la interfaz.

**Conclusión del capítulo:** La ejecución R5 (integrate) emite 2 eventos (START y COMPLETE); lee dedup.transacciones y raw.clientes y produce silver.ventas. Sus facetas de columna recogen 9 aristas y la faceta de evidencia dice «con evidencia».

**Limitaciones**

- Formato inspirado en OpenLineage: es un concepto didáctico, no una implementación ni una validación contra su esquema.
- Los nombres y la estructura de los campos siguen la idea de OpenLineage (run, job, inputs, outputs, facetas) pero no su contrato: no hay esquema, versiones de especificación ni transporte.
- La fila de muestra es una extensión propia del simulador para mostrar la redacción; un evento real no lleva valores de datos.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q15-1`, `q15-2`, `q15-3`

### Capítulo 16 · Laboratorio experimental

**Objetivo:** Diagnosticar un caso desconocido con las vistas del linaje y contrastar una predicción con un oráculo independiente.

**Pregunta guía:** ¿Qué incidentes explican lo que muestran el grafo, las columnas, el impacto y la causa raíz de este caso?

**Introducción:** Cada caso es una ejecución del motor con uno o dos incidentes del catálogo activos, sin decir cuáles. Elija un caso, investíguelo con las vistas que ya conoce (grafo, columnas, registro, impacto, causa raíz) y marque en el diagnóstico los incidentes que cree activos. La evaluación es determinista: se compara su selección con el conjunto exacto de incidentes del caso, y solo al enviar se muestra la corrección. Algunos incidentes no se pueden combinar porque sus efectos se anulan o se enmascaran, y el formulario no deja marcarlos juntos. Además, un experimento de predicción reejecuta el motor con un cambio y lo contrasta con un oráculo independiente.

**Prerrequisito:** Capítulos 1 a 15: el grafo, las columnas, las ejecuciones, el impacto, la causa raíz y el linaje incompleto.

**Vistas:** Laboratorio · Grafo de linaje · Explorador de columnas · Inspector de registros · Análisis de impacto · Causa raíz

**Variantes:**

- `caso-a` · Caso A: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-b` · Caso B: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-c` · Caso C: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-d` · Caso D: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-e` · Caso E: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-f` · Caso F: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-g` · Caso G: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-h` · Caso H: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-i` · Caso I: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-j` · Caso J: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-k` · Caso K: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-l` · Caso L: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-m` · Caso M: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.
- `caso-n` · Caso N: Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.

**Conceptos núcleo:** `incident-diagnosis` · **de apoyo:** `root-cause-analysis`, `impact-analysis`, `incomplete-lineage`

**Guion sugerido**

- Elija un caso y empiece por el grafo: ¿hay aristas sin confirmar o ejecuciones fallidas?
- Compare el impacto potencial con el efectivo y la causa raíz con la referencia limpia.
- Marque los incidentes que explican todo lo que ve y compruebe que el formulario no deja combinar los incompatibles.
- Pruebe el experimento de predicción antes de ver el resultado.

**Duración sugerida:** 20 min

**Preparación**

- Cualquier caso con el panel lateral abierto.
- Pregunta de arranque: «¿qué síntoma delataría que algo falla en este linaje?»

**Secuencia en el simulador**

- Asigne un caso distinto a cada grupo (la letra no revela el incidente).
- Pida investigar con al menos tres vistas y anotar la evidencia que sostiene cada incidente marcado.
- Pida enviar el diagnóstico y comparar con la corrección: aciertos, faltas y sobras.
- Cierre con el experimento de predicción: pida predecir antes de comprobar y explicar la diferencia con el oráculo.

**Para discutir**

- ¿Qué síntoma hizo dudar entre dos incidentes y qué lo resolvió?
- ¿Por qué el formulario no deja combinar algunos pares de incidentes?

**Errores frecuentes**

- Marcar incidentes por tanteo: el diagnóstico debe apoyarse en evidencia de una vista.
- Asumir un solo incidente: dos casos tienen dos.

**Cómo evaluar**

- Justifica cada incidente diagnosticado con la evidencia de una vista.
- Explica por qué dos incidentes concretos no se pueden combinar.

**Conclusión del capítulo:** La corrección aparece solo al enviar el diagnóstico: hasta entonces, ni el rótulo del caso ni la interfaz dicen qué incidentes contiene. Si se equivoca, revise la evidencia de cada vista y pruebe otro diagnóstico.

**Limitaciones**

- Los casos son configuraciones del motor sobre datos sintéticos: cada incidente se activa por construcción, no se descubre en un sistema real.
- El laboratorio de predicción usa datos escalados de semilla fija y cotas provisionales: no es una medición de rendimiento ni de capacidad.
- La evaluación compara conjuntos de incidentes: no valora la calidad del razonamiento que condujo al diagnóstico.
- La letra de cada caso es fija (A, B, C…): quien repita el laboratorio, o un grupo que haya visto el caso de otro, puede reconocerlo por la letra; para evaluar, asigne casos distintos a cada grupo o cambie el orden entre convocatorias.
- El linaje se emite por construcción, operación por operación: el simulador no analiza SQL ni código para descubrirlo, que es lo difícil en un sistema real.
- Los datos son sintéticos (ventas en COP) y el pipeline es una simulación: no ejecuta SQL ni se conecta a ningún sistema, catálogo o producto de linaje real.

**Preguntas:** `q16-1`, `q16-2`, `q16-3`
