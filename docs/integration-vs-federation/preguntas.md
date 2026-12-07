# Banco de preguntas · Integración vs. Federación

Generado desde `src/simulations/integration-vs-federation/content/*Questions.ts` y `questions.ts`. No lo edite a mano:
regenérelo con `UPDATE_IVF_DOCS=1 npx vitest run ivf-docs`. Las cifras de las respuestas las calcula el dominio en el
escenario por defecto; si el escenario cambia, cambian aquí.

Política del candado (estándar §16): `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que
contienen su conclusión y se ocultan en evaluación. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.

Total: 45 preguntas.

## Capítulo 1 · Fundamentos

### Compare las dos rutas en el comparador: ¿qué total de transacciones y de ventas entrega cada una y por qué coinciden?

- **Id:** `q-ivf-misma-cifra`
- **Objetivo:** Verificar que integración y federación dan el mismo resultado lógico sobre la misma instantánea.
- **Contexto:** Dos equipos entregan el informe de ventas por ciudad: uno consulta la copia del almacén y el otro consulta las fuentes en el momento.
- **Respuesta:** Las dos rutas entregan 6 transacciones por 400.000 (Bogotá 2/175.000; Sin correspondencia 1/80.000; Barranquilla 1/55.000; Medellín 1/50.000; Cali 1/40.000). Coinciden porque leen la misma instantánea (ecommerce.orders v1, erp.facturas v1, crm.customers v1) y aplican la misma consulta; la referencia independiente, calculada con bucles simples y sin planificador, da el mismo resultado.
- **Por qué:** Integración y federación solo difieren en dónde y cuándo se mueven los datos, no en lo que significa la consulta. Si entre la carga y la consulta cambiara una fuente, las cifras podrían diferir: eso es un problema de vigencia, no de lógica.
- **Concepciones erróneas:** Creer que la federación devuelve cifras distintas, «más actuales», aunque lea la misma instantánea. · Suponer que la copia introduce errores por sí misma. · Tomar cualquier diferencia entre rutas por un error del motor: puede ser vigencia (capítulo 9).
- **Comprobación en el simulador:** Capítulo 1, pestaña «Comparador»: compare la tabla por ciudad de cada ruta y lea la marca de equivalencia. Después recorra las dos variantes en el plan hasta el último operador.
- **Evidencia visible:** `routes:table`, `result:table` · **Oculta con candado:** `routes:equivalence`

### Compare los bytes que cruzan la red en cada ruta, separando carga y consulta. ¿Qué ruta evita transferir datos?

- **Id:** `q-ivf-federar-copia`
- **Objetivo:** Explicar cuándo se paga el movimiento de datos en cada ruta.
- **Contexto:** Alguien afirma que la federación «no copia datos» y que por eso no mueve nada.
- **Respuesta:** Ninguna. La integración mueve 10 filas y 1.580 B en la carga y 0 B durante la consulta; la federación, sin delegación, mueve 10 filas y 1.580 B en la consulta. Cambia cuándo se paga: una vez al sincronizar frente a cada consulta.
- **Por qué:** Federar evita mantener una copia, no el movimiento de datos. Reducir lo que viaja exige delegar operadores a la fuente (capítulos 6 y 7); en este capítulo no hay delegación.
- **Concepciones erróneas:** Confundir «sin copia persistente» con «sin transferencia». · Mirar solo los bytes de la consulta y olvidar los de la carga. · Creer que la integración tiene costo de red en cada consulta.
- **Comprobación en el simulador:** Capítulo 1: en «Comparador» lea los bytes de carga y de consulta de cada ruta; abra Métricas (M) en cada variante del plan.
- **Evidencia visible:** `routes:table`, `metrics:observed` · **Oculta con candado:** `text:phases`

### ¿Se puede concluir que integrar es más rápido? ¿Qué falta en la comparación?

- **Id:** `q-ivf-latencia-comparable`
- **Objetivo:** Interpretar una latencia estimada sin atribuirle más de lo que mide.
- **Contexto:** El modelo estima la consulta integrada en 10,23 ms y la consulta federada, sin delegación, en 120,66 ms.
- **Respuesta:** No. La latencia de consulta integrada (10,23 ms) no incluye la carga previa, estimada en 120,49 ms; la federada (120,66 ms) lo hace todo en la consulta. Qué ruta conviene depende de cuántas consultas atiende cada sincronización y de cuán vigente debe ser el dato. Además son estimaciones del modelo, no mediciones.
- **Por qué:** La integración traslada el costo a la carga; la federación lo paga en cada consulta. Comparar solo la fase de consulta esconde la mitad del costo. Y toda latencia de este simulador sale de un modelo con supuestos declarados.
- **Concepciones erróneas:** «Integrar siempre es más rápido» (o «federar siempre es más rápido»). · Leer una latencia estimada como si fuera una medición. · Sumar el trabajo de todas las ramas en lugar de seguir el camino crítico.
- **Comprobación en el simulador:** Capítulo 1: en Métricas (M) compare, para cada variante, la latencia de consulta, la de carga y la suma de trabajo.
- **Evidencia visible:** `routes:table`, `metrics:estimated` · **Oculta con candado:** `text:latency`

## Capítulo 2 · Sistemas heterogéneos

### Lea la matriz de capacidades: ¿qué operaciones puede recibir delegadas cada fuente? ¿Cuáles no agregan y cuáles solo filtran por igualdad?

- **Id:** `q-ivf-delegar-conector`
- **Objetivo:** Deducir de la matriz de capacidades qué puede delegar cada conector.
- **Contexto:** El planificador solo delega lo que el conector declara. Las cuatro fuentes no declaran lo mismo.
- **Respuesta:** Tienda en línea: filtro (= != > >= < <=), proyección, agregación, join. ERP de ventas en tienda: filtro (= != > >= < <=), proyección. CRM de clientes: filtro (=), proyección. API REST de segmentos: filtro (=). No agregan: ERP de ventas en tienda, CRM de clientes, API REST de segmentos. Solo filtran por «=»: CRM de clientes, API REST de segmentos. Hacen joins en origen: Tienda en línea.
- **Por qué:** Cada conector es un sistema distinto con su propio lenguaje. Lo que no declara se hace en el motor federado después de transferir los datos; por eso las capacidades fijan cuánto se puede ahorrar con la delegación.
- **Concepciones erróneas:** Suponer que todas las fuentes ejecutan SQL completo. · Creer que una API que filtra por igualdad también filtra por rango. · Pensar que la capacidad de agregar es igual en todos los conectores.
- **Comprobación en el simulador:** Capítulo 2, pestaña «Fuentes»: lea la matriz de capacidades y recorra las cuatro fuentes.
- **Evidencia visible:** `sources:caps` · **Oculta con candado:** `text:delegable`, `plan:decisions`

### En el esquema del ERP, ¿cómo se llaman las columnas que la consulta llama amount y customer_id? ¿Qué columnas están marcadas como datos personales?

- **Id:** `q-ivf-esquema-erp`
- **Objetivo:** Relacionar los nombres de columna de una fuente con el modelo canónico e identificar los datos personales.
- **Contexto:** El ERP nombra distinto las mismas columnas que la tienda en línea. El CRM guarda datos de personas.
- **Respuesta:** En el ERP: id_txn → tx_id; cliente → customer_id; valor → amount. Datos personales marcados: crm.customers.name, crm.customers.email. El nombre canónico es el de la consulta; el del conector es el que ese sistema usa.
- **Por qué:** Sin una correspondencia de nombres no se puede apilar fuentes distintas. Marcar los datos personales desde el inicio permite que la seguridad y la gobernanza (capítulos 13 y 14) decidan qué puede ver cada rol.
- **Concepciones erróneas:** Suponer que las mismas columnas se llaman igual en todos los sistemas. · Creer que la clasificación de un dato solo importa al final. · Confundir el nombre canónico con el nombre físico de la fuente.
- **Comprobación en el simulador:** Capítulo 2, pestaña «Fuentes»: elija «ERP de ventas en tienda» y lea la tabla de esquema (nombre canónico y clasificación).
- **Evidencia visible:** `sources:caps` · **Oculta con candado:** `text:delegable`, `plan:decisions`

## Capítulo 3 · Integración materializada

### ¿Qué cruza la red en la carga y qué cruza en la consulta? ¿Cuántas fuentes toca la fase de consulta?

- **Id:** `q-ivf-fases`
- **Objetivo:** Distinguir lo que ocurre en la fase de carga y en la de consulta de una integración.
- **Contexto:** El diagrama de la integración separa dos fases. La consulta de ventas por ciudad ya terminó una vez.
- **Respuesta:** En la carga cruzan la red 10 filas (1.580 B) y se materializan fact_sales (6 filas) y dim_customer (4 filas). La consulta mueve 0 B y toca 0 fuentes: solo lee la copia del DWH.
- **Por qué:** En la integración materializada el trabajo con las fuentes ocurre al sincronizar. La consulta es rápida y estable, pero tan vigente como la última carga.
- **Concepciones erróneas:** Creer que la consulta integrada vuelve a leer las fuentes. · Olvidar que la copia solo se actualiza al sincronizar. · Confundir materializar con consultar: materializar es guardar la copia física.
- **Comprobación en el simulador:** Capítulo 3: avance hasta el último operador de carga (Materialize dim_customer) y después hasta el final. Compare los bytes de carga y de consulta en Métricas (M).
- **Evidencia visible:** `plan:locations`, `metrics:observed` · **Oculta con candado:** `text:phases`

### Observe el operador «Modelo canónico» del ERP: ¿cuántas columnas entran y cuántas salen? ¿Cuántas filas entrega después el UNION ALL?

- **Id:** `q-ivf-canonico`
- **Objetivo:** Explicar por qué se unifica el esquema antes de apilar las fuentes.
- **Contexto:** El ERP nombra distinto las mismas columnas que la tienda en línea y trae columnas que la consulta no necesita.
- **Respuesta:** La factura del ERP entra con 5 columnas (id_txn, cliente, valor, sucursal, fecha) y sale con 3 (tx_id, customer_id, amount). Con el mismo esquema, el UNION ALL de las dos fuentes entrega 6 filas (3 + 3).
- **Por qué:** Sin un esquema común no se puede apilar: la proyección al modelo canónico renombra y descarta lo que sobra. Es el trabajo de integración que la federación repite en cada consulta.
- **Concepciones erróneas:** Pensar que UNION ALL «adivina» la correspondencia entre columnas con distinto nombre. · Creer que el modelo canónico copia todas las columnas de origen. · Suponer que UNION ALL elimina duplicados (los conserva).
- **Comprobación en el simulador:** Capítulo 3: seleccione el operador «Modelo canónico de ERP de ventas en tienda» y lea la entrada, el resultado intermedio y las columnas.
- **Evidencia visible:** `step:output`, `plan:locations` · **Oculta con candado:** `text:step`

## Capítulo 4 · Federación y virtualización

### ¿Qué operadores se delegan? ¿Qué agregación parcial corre en el motor federado y por qué? ¿Cuántos bytes viajan?

- **Id:** `q-ivf-delegado`
- **Objetivo:** Identificar qué operadores se delegan a cada fuente y cuáles corre el motor federado.
- **Contexto:** La variante «Con delegación» pide a cada conector que haga lo que su motor admite.
- **Respuesta:** Se delegan 7 operadores (ecommerce: scan, project, pagg; erp: scan, project; crm: scan, project). La agregación parcial de erp corre en el motor federado porque ese conector no agrega. Viajan 712 B frente a 1.580 B sin delegación (−55 %).
- **Por qué:** Cada conector declara sus capacidades; el planificador delega solo lo que admiten y registra cada decisión. Delegar reduce lo que viaja, pero lo que el conector no sabe hacer se hace después de transferir.
- **Concepciones erróneas:** Suponer que todas las fuentes pueden agregar. · Creer que delegar cambia el resultado (solo cambia dónde se calcula). · Ignorar las columnas que la proyección delegada deja fuera de la red.
- **Comprobación en el simulador:** Capítulo 4, variante «Con delegación»: recorra los operadores marcados «delegado» y compárelos con los del motor federado; abra las decisiones del planificador.
- **Evidencia visible:** `plan:locations`, `step:output` · **Oculta con candado:** `plan:decisions`

### Cambie entre «Con delegación» y «Sin delegación» y compare bytes y latencia estimada de consulta. ¿Delegar reduce ambos?

- **Id:** `q-ivf-sin-delegar`
- **Objetivo:** Contrastar bytes y latencia estimada con y sin delegación.
- **Contexto:** La variante «Sin delegación» transfiere cada tabla completa al motor federado.
- **Respuesta:** Los bytes pasan de 1.580 B sin delegación a 712 B con ella (−55 %), pero la latencia estimada de consulta es 120,66 ms sin delegar y 120,99 ms delegando: delegar reduce lo que viaja, no necesariamente el tiempo. El camino crítico lo marca la fuente más lenta, y el trabajo delegado corre con el costo por fila de cada conector.
- **Por qué:** La latencia sigue el camino crítico del plan, no la suma de bytes. Una optimización que reduce la transferencia puede dejar intacta la latencia si la rama más lenta no cambia.
- **Concepciones erróneas:** «Delegar el filtro siempre reduce la latencia». · Equiparar menos bytes con menos tiempo. · Leer la latencia estimada como una medición.
- **Comprobación en el simulador:** Capítulo 4: use el selector de variante y observe Métricas (M): bytes observados y latencia estimada de cada variante.
- **Evidencia visible:** `metrics:observed`, `metrics:estimated` · **Oculta con candado:** `text:latency`

### Cambie el conmutador a INNER JOIN. ¿Qué cambia en el resultado y es un error?

- **Id:** `q-ivf-inner-diferencia`
- **Objetivo:** Explicar la diferencia entre LEFT JOIN e INNER JOIN en el resultado.
- **Contexto:** El informe por ciudad usa LEFT JOIN con la dimensión de clientes del CRM.
- **Respuesta:** INNER devuelve 5 transacciones por 320.000 frente a 6 por 400.000 con LEFT: desaparece el grupo «Sin correspondencia» (1 transacción, 80.000), la de C99, que no tiene cliente en el CRM. No es un error: LEFT conserva lo que no tiene pareja e INNER solo lo que la tiene.
- **Por qué:** Los dos joins responden preguntas distintas. Con LEFT el total del informe coincide con el de las transacciones; con INNER se descartan, sin avisar, las que no se pueden clasificar.
- **Concepciones erróneas:** «LEFT JOIN e INNER JOIN deberían coincidir; si no, hay un error». · Creer que INNER «pierde» datos por un fallo del motor. · Olvidar que la diferencia es un cliente sin correspondencia.
- **Comprobación en el simulador:** Capítulo 4: en el panel «Resultado» alterne LEFT e INNER con el motor ya terminado y lea el aviso de diferencia.
- **Evidencia visible:** `result:table` · **Oculta con candado:** `text:difference`

## Capítulo 5 · Plan de ejecución

### En «Con delegación», ¿cuántos operadores tiene el plan físico, cuántos corren en las fuentes y cuántos están delegados?

- **Id:** `q-ivf-plan-fisico`
- **Objetivo:** Contar los operadores del plan físico y ubicar cuáles se delegan a las fuentes.
- **Contexto:** La consulta lógica es la misma con y sin delegación; el plan físico no lo es.
- **Respuesta:** 15 operadores: 7 corren en las fuentes, de los cuales 7 están marcados como delegados; 5 corren en el motor federado y 3 son transferencias por la red. Sin delegación el plan tiene 13 operadores: 0 delegados y 3 que corren en la fuente (los Scan).
- **Por qué:** El plan lógico solo dice qué se quiere. El plan físico decide dónde corre cada operador y qué se transfiere; esa decisión se apoya en las capacidades de cada fuente.
- **Concepciones erróneas:** Pensar que el plan físico es el mismo con y sin delegación. · Creer que el Scan en la fuente cuenta como un operador delegado. · Olvidar que las transferencias también son operadores del plan.
- **Comprobación en el simulador:** Capítulo 5: cambie entre «Con delegación» y «Sin delegación» y cuente los operadores por ubicación en la tabla del plan físico.
- **Evidencia visible:** `plan:locations`, `plan:decisions` · **Oculta con candado:** `text:physical`

### Lea las decisiones del planificador: ¿por qué la agregación parcial del ERP corre en el motor federado?

- **Id:** `q-ivf-decision-erp`
- **Objetivo:** Justificar una decisión del planificador a partir de la capacidad que falta.
- **Contexto:** Con delegación completa, la agregación parcial del ERP no se delega.
- **Respuesta:** ERP de ventas en tienda: no agrega; su agregación parcial corre en el motor federado después de transferir. Con delegación completa el planificador registra 2 decisiones: ERP de ventas en tienda: no agrega; su agregación parcial corre en el motor federado después de transferir. Agregación delegada como parcial por clave de join; el motor federado combina SUM y COUNT (AVG = SUM/COUNT).
- **Por qué:** Una decisión registrada permite explicar el plan: cita la fuente y la capacidad que falta. Delegar lo que el conector no puede hacer daría un plan inválido; el planificador conserva ese trabajo en el motor federado.
- **Concepciones erróneas:** Creer que el planificador ignora las capacidades de los conectores. · Suponer que una agregación siempre se delega si el plan lo pide. · Pensar que las decisiones del planificador son opcionales o no se pueden leer.
- **Comprobación en el simulador:** Capítulo 5: en «Con delegación» abra la lista de decisiones y busque el nodo de agregación parcial del ERP en el plan físico.
- **Evidencia visible:** `plan:decisions`, `plan:locations` · **Oculta con candado:** `text:physical`

## Capítulo 6 · Predicate Pushdown

### Compare «Sin delegación» y «Filtro delegado»: ¿cuántas filas y bytes cruzan la red en total y por fuente?

- **Id:** `q-ivf-filtro-bytes`
- **Objetivo:** Calcular la reducción de filas y bytes al delegar el filtro de la consulta.
- **Contexto:** La consulta pide solo las ventas con importe de al menos 60.000.
- **Respuesta:** Sin delegar cruzan 10 filas y 1.580 B; con el filtro delegado, 7 filas y 1.180 B (25 % menos). Tienda en línea: 3 → 2 filas; ERP de ventas en tienda: 3 → 1 fila; CRM de clientes: 4 → 4 filas. La fuente que no recibe el filtro, el CRM, transfiere lo mismo.
- **Por qué:** El filtro delegado descarta filas en la fuente, antes de la red. Solo ahorra en las tablas a las que se aplica y siempre que el conector lo admita.
- **Concepciones erróneas:** Creer que el filtro delegado cambia el resultado. · Suponer que el ahorro afecta a todas las fuentes por igual. · Olvidar que la dimensión del CRM no se filtra.
- **Comprobación en el simulador:** Capítulo 6, pestaña «Transferencia»: alterne las dos variantes y lea la tabla por fuente.
- **Evidencia visible:** `transfer:table` · **Oculta con candado:** `text:predicate`

### Compare 10 % y 100 % de selectividad: ¿cuántas filas transfiere el plan con filtro delegado y cuánto ahorra?

- **Id:** `q-ivf-selectividad`
- **Objetivo:** Relacionar el ahorro de la delegación con la selectividad del filtro.
- **Contexto:** El laboratorio genera 10.000 registros sintéticos y delega el mismo filtro con distinta selectividad.
- **Respuesta:** Con 10 % transfiere 1.000 filas de 10.000 y ahorra 90 % de los bytes; con 100 % transfiere 10.000 filas y ahorra 0 %. Cuanta más fracción cumple el filtro, menos descarta la fuente.
- **Por qué:** El ahorro de la delegación es proporcional a lo que el filtro descarta. Con una selectividad del 100 % no hay nada que descartar: delegar no reduce nada (y puede cargar a la fuente).
- **Concepciones erróneas:** «Delegar el filtro siempre reduce la transferencia». · Olvidar que la selectividad es la fracción de filas que cumple el filtro, no la que se descarta. · Suponer que el ahorro no depende de los datos.
- **Comprobación en el simulador:** Capítulo 6, laboratorio: mueva la selectividad del 10 % al 100 % y observe las filas transferidas del plan con filtro delegado.
- **Evidencia visible:** `transfer:table` · **Oculta con candado:** `text:predicate`

### Compare «Semántica distinta: plan correcto» con «Semántica distinta: delegación insegura». ¿Qué grupos aparecen frente a la referencia y por qué el plan correcto no delega el filtro?

- **Id:** `q-ivf-semantica-bogota`
- **Objetivo:** Explicar por qué un filtro que el conector «admite» puede no ser seguro de delegar, a partir de la comparación con la referencia.
- **Contexto:** El CRM compara texto sin distinguir mayúsculas ni tildes y el cliente C03 quedó capturado como «bogota». La consulta pide las ventas de «Bogotá».
- **Respuesta:** Plan correcto: 2 transacciones por 175.000, igual que la referencia (2 transacciones por 175.000); el filtro se aplica en el motor federado. Delegación insegura: 3 transacciones por 215.000, con el grupo «bogota» (sobra: 1 transacción, 40.000). CRM de clientes: compara texto sin distinguir mayúsculas ni tildes y el motor sí; delegar «city = Bogotá» cambiaría el resultado, así que se filtra en el motor federado.
- **Por qué:** Que un conector admita el operador no basta: si su semántica de comparación difiere de la del motor, delegarlo cambia el resultado. El planificador comprueba la semántica además de la capacidad; la configuración insegura existe solo para mostrar el error.
- **Concepciones erróneas:** Pensar que todo filtro que el conector admite se puede delegar sin cambiar el resultado. · Creer que la diferencia es un error de los datos y no de la semántica de comparación. · Suponer que la referencia independiente y el plan inseguro coinciden porque «filtran igual».
- **Comprobación en el simulador:** Capítulo 6: elija la variante «Semántica distinta: delegación insegura», abra la pestaña «Transferencia» y lea la comparación con la referencia; repita con «plan correcto».
- **Evidencia visible:** `semantic:table` · **Oculta con candado:** `text:semantic`, `plan:decisions`, `semantic:verdict`

## Capítulo 7 · Projection y Aggregation Pushdown

### Lea la tabla de agregados: ¿cuáles se delegan como parciales y cuáles no? ¿Qué ocurre con AVG y con COUNT DISTINCT?

- **Id:** `q-ivf-avg-parciales`
- **Objetivo:** Distinguir los agregados que se pueden combinar a partir de parciales de los que no.
- **Contexto:** El planificador pregunta, para cada función, si sus parciales se pueden combinar sin cambiar el resultado.
- **Respuesta:** Se delegan: COUNT, SUM, MIN, MAX, AVG; AVG se descompone en SUM y COUNT. No se delegan: COUNT_DISTINCT (Agregación no delegada: COUNT_DISTINCT(customer_id) no se puede combinar a partir de parciales (sumar conteos distintos parciales cuenta dos veces).).
- **Por qué:** Un parcial por fuente solo es válido si combinarlos da el resultado global. SUM, COUNT, MIN y MAX lo cumplen; el promedio también si se transportan suma y conteo; los conteos distintos no, porque el mismo valor puede aparecer en dos fuentes.
- **Concepciones erróneas:** Promediar los promedios parciales (da un resultado incorrecto si los grupos tienen tamaños distintos). · Sumar los conteos distintos de cada fuente. · Creer que toda función de agregación se puede delegar.
- **Comprobación en el simulador:** Capítulo 7, pestaña «Transferencia»: lea la tabla de agregados y compare las variantes «Agregación delegada (con AVG)» y «Con COUNT DISTINCT».
- **Evidencia visible:** `agg:table`, `transfer:table` · **Oculta con candado:** `text:aggregation`, `plan:decisions`

### En «Agregación delegada (con AVG)», compare con «Proyección delegada» los bytes del ERP. ¿Se delega su agregación?

- **Id:** `q-ivf-erp-no-agrega`
- **Objetivo:** Explicar qué ocurre con una fuente que no puede agregar cuando se pide agregación delegada.
- **Contexto:** El ERP filtra y proyecta, pero no agrega.
- **Respuesta:** No: la agregación parcial del ERP corre en el motor federado. Sus bytes son 168 B con agregación delegada y 168 B con solo proyección (operadores delegados al ERP: Scan, Project).
- **Por qué:** El planificador delega solo lo que el conector declara. Un conector que no agrega transfiere filas proyectadas y el motor federado hace el resto.
- **Concepciones erróneas:** Suponer que la agregación delegada afecta a todas las fuentes. · Creer que la proyección delegada implica agregación. · Ignorar las decisiones del planificador al interpretar los bytes.
- **Comprobación en el simulador:** Capítulo 7: alterne las variantes y compare, en la tabla por fuente, la fila del ERP.
- **Evidencia visible:** `transfer:table` · **Oculta con candado:** `text:aggregation`, `plan:decisions`

### Compare el total de bytes de «Proyección delegada» y «Agregación delegada (con AVG)». ¿Cuál transfiere menos?

- **Id:** `q-ivf-agregar-no-siempre`
- **Objetivo:** Comprobar con cifras que delegar la agregación no siempre reduce los bytes.
- **Contexto:** Los parciales de un promedio llevan más de una columna (suma y conteo).
- **Respuesta:** «Proyección delegada» transfiere 712 B y «Agregación delegada (con AVG)» 808 B en total: la agregación transfiere más. Con tablas tan pequeñas, los parciales (suma y conteo por cliente) casi no reducen filas y añaden columnas.
- **Por qué:** La agregación delegada reduce filas si hay muchas filas por grupo; con pocas filas por clave y varias columnas de parciales puede transferir más. Se decide con cifras, no por principio.
- **Concepciones erróneas:** «Agregar en origen siempre reduce lo que viaja». · Ignorar el tamaño de los datos al elegir qué delegar. · Medir solo filas y olvidar las columnas de los parciales.
- **Comprobación en el simulador:** Capítulo 7, pestaña «Transferencia»: compare la fila «Total» de las variantes «Proyección delegada» y «Agregación delegada (con AVG)».
- **Evidencia visible:** `transfer:table` · **Oculta con candado:** `text:aggregation`, `plan:decisions`

## Capítulo 8 · Joins distribuidos

### Con LEFT JOIN en ese caso, ¿cuántas filas devuelve y cuántas tenía la izquierda? ¿Por qué hay más?

- **Id:** `q-ivf-cardinalidad-nm`
- **Objetivo:** Predecir cuántas filas devuelve un join con claves repetidas en ambos lados.
- **Contexto:** En el caso «Muchos a muchos», la clave C1 aparece varias veces en cada lado.
- **Respuesta:** Devuelve 7 filas frente a 3 filas izquierdas (multiplicación 2,33): cardinalidad N:M, con una clave que se repite hasta 2 veces a la izquierda y 3 a la derecha. Cada fila izquierda se empareja con todas las derechas de su clave.
- **Por qué:** En un join, las filas por clave son el producto de las filas izquierdas y derechas con esa clave. Si ambos lados repiten la clave, el resultado crece y cualquier suma posterior se infla.
- **Concepciones erróneas:** Esperar que un join devuelva siempre tantas filas como la izquierda. · Ignorar las claves repetidas de la dimensión (el caso del cliente duplicado). · Creer que el tipo de estrategia cambia el número de filas.
- **Comprobación en el simulador:** Capítulo 8, pestaña «Joins»: elija «Muchos a muchos», LEFT y lea las cardinalidades y los pares emparejados.
- **Evidencia visible:** `joins:stats` · **Oculta con candado:** `text:joins`

### Compare INNER y LEFT en ese caso: ¿cuántas filas devuelve cada uno y cuántas claves nulas hay?

- **Id:** `q-ivf-claves-nulas`
- **Objetivo:** Explicar por qué una clave nula no empareja ni siquiera con otra clave nula.
- **Contexto:** En el caso «Claves nulas», ambos lados tienen filas con clave NULL.
- **Respuesta:** INNER devuelve 1 fila y LEFT 3 filas. Hay 2 claves nulas a la izquierda y 1 a la derecha, y 1 fila izquierda con pareja: NULL no es igual a NULL, así que esas filas no emparejan; LEFT las conserva con valores vacíos.
- **Por qué:** La comparación con NULL no da verdadero. Por eso una clave nula nunca encuentra pareja: en INNER desaparece la fila y en LEFT se conserva sin datos de la derecha.
- **Concepciones erróneas:** Creer que NULL = NULL empareja las filas. · No contar las filas con clave nula al validar un join. · Suponer que LEFT y INNER dan lo mismo si hay claves nulas.
- **Comprobación en el simulador:** Capítulo 8: elija «Claves nulas», alterne INNER y LEFT y lea la fila «NULL (no empareja)» de la tabla de claves.
- **Evidencia visible:** `joins:stats` · **Oculta con candado:** `text:joins`

### Compare las seis estrategias en «Escenario: hechos y CRM»: ¿cuál mueve menos bytes por la red? ¿Qué ocurre con «Delegado»?

- **Id:** `q-ivf-estrategia-crm`
- **Objetivo:** Elegir la estrategia de join que menos transfiere y explicar por qué otra no es posible.
- **Contexto:** En el escenario, los hechos ya están en el motor federado y la dimensión vive en el CRM, que no hace joins.
- **Respuesta:** Mueven lo mínimo («Centralizado», «Mover la pequeña», «Delegado», «Difusión (broadcast)», «Reparto por hash (shuffle)»): 400 B por la red, frente a 650 B de la que más mueve («Semi-join»). La estrategia centralizada mueve 400 B. «Delegado» no es posible (hechos (UNION ALL) y CRM de clientes viven en sistemas distintos (Motor federado y CRM)) y se aplica «Centralizado». Con el cliente C01 duplicado el mismo join devuelve 8 filas en lugar de 6.
- **Por qué:** Delegar un join exige que ambas relaciones vivan en la misma fuente y que esta lo declare. Si no, el planificador vuelve a la estrategia centralizada y lo registra.
- **Concepciones erróneas:** Suponer que cualquier fuente puede ejecutar un join. · Creer que la estrategia que mueve menos bytes es siempre la más rápida. · Ignorar que una clave duplicada en la dimensión cambia el resultado.
- **Comprobación en el simulador:** Capítulo 8: en «Escenario: hechos y CRM» pulse las seis estrategias y lea la tabla comparativa.
- **Evidencia visible:** `joins:transfers` · **Oculta con candado:** `text:joins`

## Capítulo 9 · Vigencia y consistencia

### En «Instantánea integrada anterior», ¿qué cifra entrega cada ruta, qué tabla lee la integración en una versión anterior y por qué no es un error?

- **Id:** `q-ivf-vigencia-copia`
- **Objetivo:** Explicar la diferencia de cifras entre integración y federación por las versiones que cada una leyó.
- **Contexto:** El DWH se sincronizó en t = 0 s, T007 llegó a la tienda en t = 60 s y se consulta en t = 120 s.
- **Respuesta:** Integración: 6 transacciones por 400.000; federación: 7 transacciones por 460.000. Versiones de la integración: ecommerce.orders v1 (vigente v2, leída en t = 0 s, modificada en t = 0 s); erp.facturas v1 (vigente v1, leída en t = 0 s, modificada en t = 0 s); crm.customers v1 (vigente v1, leída en t = 0 s, modificada en t = 0 s). Lee en versión anterior: ecommerce.orders. La diferencia viene de las versiones, no de la lógica de la consulta.
- **Por qué:** La copia es tan vigente como su última sincronización. Dos rutas pueden ser correctas y dar cifras distintas a la misma hora si leyeron versiones distintas.
- **Concepciones erróneas:** Tomar cualquier diferencia entre rutas por un defecto del motor. · Creer que la copia integrada siempre está al día. · Pensar que la federación devuelve siempre «el mismo dato» que el DWH.
- **Comprobación en el simulador:** Capítulo 9, pestaña «Vigencia»: elija «Instantánea integrada anterior» y lea la tabla de versiones y la comparación de rutas.
- **Evidencia visible:** `freshness:table`, `freshness:routes` · **Oculta con candado:** `text:freshness`, `fresh:verdict`

### En «Sin coordinación global», ¿en qué instante se leyó cada tabla y forman las lecturas una instantánea global consistente?

- **Id:** `q-ivf-instantanea-global`
- **Objetivo:** Decidir si lecturas hechas en instantes distintos forman una instantánea consistente.
- **Contexto:** Cada fuente se lee cuando responde, sin coordinación global.
- **Respuesta:** ecommerce.orders: leída en t = 85 s (v2); erp.facturas: leída en t = 95 s (v2); crm.customers: leída en t = 110 s (v1). No: las lecturas se hicieron en instantes distintos y sin coordinación, así que la combinación puede no haber existido nunca en la empresa. El resultado es 8 transacciones por 490.000.
- **Por qué:** Una instantánea global consistente exige coordinar la lectura de todas las fuentes en un mismo instante. Sin coordinación, cada tabla puede reflejar un momento distinto.
- **Concepciones erróneas:** Creer que leer «a la vez» garantiza consistencia. · Pensar que si cada fuente es consistente por sí sola, la combinación también lo es. · Confundir la hora de la consulta con la hora de lectura de cada tabla.
- **Comprobación en el simulador:** Capítulo 9, pestaña «Vigencia»: elija «Sin coordinación global» y compare las horas de lectura de cada tabla.
- **Evidencia visible:** `freshness:table` · **Oculta con candado:** `text:freshness`, `fresh:verdict`

## Capítulo 10 · Caché y materialización

### Con política «TTL» y TTL de 100 s, ¿qué ocurre en cada consulta y cuántas respuestas con datos viejos se sirven? ¿Cambia algo con invalidación?

- **Id:** `q-ivf-cache-obsoleta`
- **Objetivo:** Predecir los resultados de una secuencia de consultas con TTL y con TTL más invalidación.
- **Contexto:** La tienda en línea recibe T007 en t = 60 s. Se consulta en seis instantes, con TTL de 100 s.
- **Respuesta:** TTL: t = 0 s Analista comercial: fallo; t = 30 s Analista comercial: acierto; t = 45 s Gestor regional (Bogotá): fallo; t = 70 s Analista comercial: acierto desactualizado; t = 130 s Analista comercial: expirada; t = 150 s Analista comercial: denegada; 1 respuesta con datos viejos. TTL + invalidación: t = 0 s Analista comercial: fallo; t = 30 s Analista comercial: acierto; t = 45 s Gestor regional (Bogotá): fallo; t = 70 s Analista comercial: invalidada; t = 130 s Analista comercial: acierto; t = 150 s Analista comercial: denegada; 0 respuestas con datos viejos.
- **Por qué:** Con solo TTL, un acierto puede servir un dato que ya cambió en origen hasta que expire. La invalidación compara versiones y descarta la entrada, a cambio de más consultas a las fuentes.
- **Concepciones erróneas:** Creer que un acierto de caché siempre devuelve el dato vigente. · Pensar que el TTL protege de los datos viejos antes de que expire. · Suponer que invalidar no tiene costo.
- **Comprobación en el simulador:** Capítulo 10, pestaña «Caché»: deje TTL de 100 s, alterne «TTL» y «TTL + invalidación» y lea la línea de tiempo.
- **Evidencia visible:** `cache:timeline` · **Oculta con candado:** `text:cache`

### Con «TTL» y TTL de 100 s, ¿acierta la consulta del gestor regional con lo que guardó el analista? ¿Qué pasa con la consulta del analista tras la revocación?

- **Id:** `q-ivf-cache-autorizacion`
- **Objetivo:** Explicar por qué la clave de caché incluye el contexto de autorización.
- **Contexto:** El analista llena la caché y luego consulta el gestor regional; al final el analista pierde el acceso.
- **Respuesta:** La consulta del gestor regional (t = 45 s) da «fallo»: la clave incluye el contexto de autorización, así que no reutiliza lo guardado por otro rol; su cifra es 2 transacciones por 175.000. La consulta posterior a la revocación (t = 150 s) queda «denegada»: se vuelve a autorizar al leer y no se sirve ninguna copia.
- **Por qué:** Una entrada guardada para un rol puede contener datos que otro no puede ver. Además, la autorización se evalúa al leer: una revocación vale aunque la entrada siga viva.
- **Concepciones erróneas:** Suponer que la caché es neutra frente a los permisos. · Creer que una entrada viva puede servirse a quien ya no tiene acceso. · Pensar que la caché compartida entre roles es siempre segura.
- **Comprobación en el simulador:** Capítulo 10, pestaña «Caché»: con «TTL» lea las filas del gestor regional y de la última solicitud.
- **Evidencia visible:** `cache:timeline` · **Oculta con candado:** `text:cache`

### ¿Cuántos bytes cruzan la red durante las consultas y cuántas respuestas sirven datos viejos con cada modo de materialización?

- **Id:** `q-ivf-materializacion`
- **Objetivo:** Comparar materialización ninguna, parcial y completa por bytes en la consulta y por vigencia.
- **Contexto:** Se refresca en t = 0 s y t = 80 s; se consulta en cuatro instantes.
- **Respuesta:** ninguna: 2.992 B en las consultas y 0 consultas con datos viejos; parcial: 1.600 B en las consultas y 1 consulta con datos viejos; completa: 0 B en las consultas y 1 consulta con datos viejos.
- **Por qué:** Materializar mueve el costo del momento de la consulta al del refresco, pero la copia envejece entre refrescos. La parcial deja viva la dimensión.
- **Concepciones erróneas:** Creer que materializar elimina el riesgo de datos viejos. · Pensar que la materialización completa y la parcial transfieren lo mismo. · Olvidar que el costo se paga en cada refresco.
- **Comprobación en el simulador:** Capítulo 10, pestaña «Caché»: alterne la materialización y lea la tabla de consultas y el resumen por modo.
- **Evidencia visible:** `cache:materialization` · **Oculta con candado:** `text:cache`

## Capítulo 11 · Rendimiento y costos

### En la federación sin delegación, ¿cuántos bytes y filas se observan, qué latencia estima el modelo y por qué la suma de trabajo no es la latencia? ¿Qué cifras son supuestos?

- **Id:** `q-ivf-observado-estimado`
- **Objetivo:** Clasificar una cifra como observada, estimada por el modelo o supuesta.
- **Contexto:** Un informe mezcla bytes transferidos, una latencia y un costo en unidades.
- **Respuesta:** Observado: 1.580 B y 10 filas transferidas. Estimado por el modelo: latencia de 120,66 ms por camino crítico, frente a 291 ms de suma de trabajo (las ramas paralelas no se suman). Supuestos: los precios unitarios, el número de consultas y de sincronizaciones y el horizonte.
- **Por qué:** Los volúmenes los cuenta el motor; la latencia sale de un modelo con parámetros declarados; los precios los fija quien configura. Mezclarlos sin etiqueta hace pasar un supuesto por un hecho.
- **Concepciones erróneas:** Tomar la latencia estimada por una medición. · Creer que la suma de trabajo es el tiempo que espera el usuario. · Pensar que los precios unitarios son tarifas reales.
- **Comprobación en el simulador:** Capítulo 11, pestaña «Costos»: lea los tres bloques con sus etiquetas.
- **Evidencia visible:** `costs:observed`, `costs:estimated` · **Oculta con candado:** `text:costs`

### Con los parámetros por defecto, ¿cuánto cuesta cada ruta y a partir de cuántas consultas (1, 10, 100, 1.000, 10.000) la federación cuesta más que la integración?

- **Id:** `q-ivf-costo-consultas`
- **Objetivo:** Identificar cómo el número de consultas cambia el orden de costo entre integración y federación.
- **Contexto:** La integración paga la carga en cada sincronización; la federación paga en cada consulta.
- **Respuesta:** Con 1.000 consultas: integración 23,09 y federación 321,66 unidades ilustrativas. Por consultas (integración / federación): 1 → 7,6 / 0,32; 10 → 7,74 / 3,22; 100 → 9,14 / 32,17; 1.000 → 23,09 / 321,66; 10.000 → 162,59 / 3.216,6. La federación supera a la integración desde 100 consultas.
- **Por qué:** El orden depende del volumen de consultas y de los precios supuestos: no hay una ruta «más barata» en abstracto.
- **Concepciones erróneas:** Creer que una ruta es siempre más barata. · Ignorar el costo de las sincronizaciones. · Tomar las unidades ilustrativas por dinero real.
- **Comprobación en el simulador:** Capítulo 11, pestaña «Costos»: lea la tabla de costo por número de consultas.
- **Evidencia visible:** `costs:table` · **Oculta con candado:** `text:costs`

### ¿Qué valor acepta el modelo para esos dos parámetros y por qué?

- **Id:** `q-ivf-parametro-aceptado`
- **Objetivo:** Distinguir el valor solicitado del valor aceptado de un parámetro del modelo.
- **Contexto:** Alguien pide 150 % de aciertos de caché y −5 consultas.
- **Respuesta:** Para «Consultas federadas servidas desde caché» se pidió 150 y se acepta 100; para «Consultas en el horizonte» se pidió -5 y se acepta 0. El modelo nunca recibe un valor fuera de su rango: lo acota y lo muestra.
- **Por qué:** Un parámetro fuera de rango no tiene sentido físico. Mostrar el valor pedido junto al aceptado evita que el modelo trabaje con un número distinto del que la persona cree haber usado.
- **Concepciones erróneas:** Suponer que el modelo usa exactamente lo que se escribió. · Creer que un porcentaje puede superar 100 %. · Ignorar el ajuste porque «el resultado salió».
- **Comprobación en el simulador:** Capítulo 11, pestaña «Costos»: escriba 150 en «Consultas servidas desde caché» y lea la tabla de parámetros.
- **Evidencia visible:** `costs:params` · **Oculta con candado:** `text:costs`

## Capítulo 12 · Disponibilidad

### Marque el ERP como caído. ¿Qué entrega la política «Fallar» y qué la «Parcial»? ¿Son cero ventas del ERP?

- **Id:** `q-ivf-erp-caido`
- **Objetivo:** Distinguir fallar de entregar un resultado parcial identificado cuando una fuente cae.
- **Contexto:** El ERP de ventas en tienda no responde a la consulta.
- **Respuesta:** «Fallar»: la consulta falla y no entrega cifra. «Parcial»: resultado PARCIAL con 3 transacciones por 225.000 (2 de 3 fuentes), frente a 6 transacciones por 400.000 sin el fallo. No son cero ventas: faltan erp y su dato es desconocido.
- **Por qué:** Un total sin la fuente que falta es otro número. Publicarlo exige rotularlo como parcial e informar la completitud; de lo contrario parece un total completo.
- **Concepciones erróneas:** Interpretar una fuente caída como «cero filas». · Publicar un parcial sin marcarlo como tal. · Creer que el parcial y el completo son comparables sin la lista de fuentes ausentes.
- **Comprobación en el simulador:** Capítulo 12, pestaña «Disponibilidad»: marque el ERP como caído y alterne «Fallar» y «Parcial».
- **Evidencia visible:** `avail:sources`, `avail:result` · **Oculta con candado:** `text:availability`

### Marque el CRM como caído con política «Parcial». ¿Hay resultado parcial?

- **Id:** `q-ivf-crm-caido`
- **Objetivo:** Reconocer que algunas fuentes son indispensables y no admiten resultado parcial.
- **Contexto:** El CRM aporta la dimensión de clientes del join.
- **Respuesta:** No: el estado es «failed». Sin crm no se puede calcular el join, aunque la política permita parciales, y no se entrega cifra.
- **Por qué:** La política parcial solo puede omitir una rama que se combina por unión. Una fuente sin la cual el resultado no se puede calcular hace fallar la consulta.
- **Concepciones erróneas:** Creer que la política parcial siempre entrega algo. · Pensar que todas las fuentes son intercambiables. · Suponer que sin la dimensión se agrupa todo como «sin correspondencia».
- **Comprobación en el simulador:** Capítulo 12, pestaña «Disponibilidad»: marque solo el CRM como caído, elija «Parcial» y lea el estado.
- **Evidencia visible:** `avail:sources`, `avail:result` · **Oculta con candado:** `text:availability`

### Active «CRM» como fuente lenta con factor 50 y tiempo máximo de 200 ms. ¿Qué entrega la consulta y qué dice el estado del CRM?

- **Id:** `q-ivf-timeout-crm`
- **Objetivo:** Interpretar un timeout como un fallo y no como un resultado vacío.
- **Contexto:** El CRM responde 50 veces más lento y la consulta tiene un tiempo máximo de 200 ms por lectura.
- **Respuesta:** La consulta falla; sin respuesta: crm. El timeout no equivale a cero clientes: el dato es desconocido.
- **Por qué:** Superar el tiempo máximo es un fallo de esa lectura. Tratarlo como «sin filas» cambiaría el resultado sin avisarlo.
- **Concepciones erróneas:** Interpretar un timeout como «cero filas». · Creer que esperar más siempre es mejor que fallar. · Pensar que la latencia solo afecta al tiempo y no al resultado.
- **Comprobación en el simulador:** Capítulo 12, pestaña «Disponibilidad»: elija el CRM como fuente lenta, factor 50 y tiempo máximo de 200 ms.
- **Evidencia visible:** `avail:sources`, `avail:result` · **Oculta con candado:** `text:availability`

### En el incidente «Reintento» con la política predeterminada, ¿qué indicador se publica, cuántos reintentos hubo y cuánta latencia estimada se acumula?

- **Id:** `q-ivf-incidente-reintento`
- **Objetivo:** Leer el efecto de un reintento en el indicador y en la latencia.
- **Contexto:** El ERP falla en el primer intento y responde en el segundo.
- **Respuesta:** Indicador: 6 transacciones · $400.000 (completo). Estado: completo; reintentos: 1; latencia estimada: 290,75 ms.
- **Por qué:** Reintentar cuesta tiempo (el intento fallido y la espera) pero puede devolver un resultado completo; el indicador debe llevar su estado de completitud.
- **Concepciones erróneas:** Creer que un reintento no cambia la latencia. · Pensar que un resultado tras un reintento es parcial. · Olvidar que los reintentos deben tener un límite.
- **Comprobación en el simulador:** Capítulo 12, pestaña «Disponibilidad»: elija el incidente «Reintento» con su política predeterminada.
- **Evidencia visible:** `avail:incident` · **Oculta con candado:** `text:availability`

## Capítulo 13 · Seguridad y privacidad

### Con el rol «Gestor regional (Bogotá)» y la solicitud de ventas, ¿qué filtro y qué tipo de join añade la política, qué recibe el gestor y dónde se aplica?

- **Id:** `q-ivf-politica-gestor`
- **Objetivo:** Explicar qué añade la política del gestor regional a la consulta y por qué el resultado sigue coincidiendo con la referencia.
- **Contexto:** El gestor regional pide el mismo informe de ventas por ciudad que el analista, pero solo está autorizado para su región.
- **Respuesta:** La política añade el filtro city = Bogotá y un INNER JOIN antes de planificar (políticas: RBAC: ventas agregadas; Filtrado por fila: city = Bogotá). El gestor recibe 2 transacciones por 175.000, y el resultado coincide con la referencia independiente evaluada con la consulta efectiva. El analista, con la misma solicitud, recibe 6 transacciones por 400.000.
- **Por qué:** El INNER JOIN evita que las ventas sin cliente se cuenten como «Sin correspondencia» dentro de la región del gestor. La política se inyecta antes de planificar, de modo que ninguna ruta puede ejecutar la consulta sin ella.
- **Concepciones erróneas:** Creer que el filtro por región se aplica al mostrar el resultado y no antes de planificar. · Pensar que un LEFT JOIN daría lo mismo porque «solo se ve Bogotá». · Suponer que el gestor consulta una copia distinta de los datos.
- **Comprobación en el simulador:** Capítulo 13, pestaña «Seguridad»: elija el rol del gestor con la solicitud de ventas y lea la consulta efectiva y el resultado.
- **Evidencia visible:** `sec:decision`, `sec:result` · **Oculta con candado:** `text:security`

### Pida «Clientes con nombre y correo (detalle)» con los roles de analista, auditoría y administración. ¿Qué entrega cada uno y qué columnas se enmascaran?

- **Id:** `q-ivf-enmascaramiento`
- **Objetivo:** Distinguir quién puede ver datos personales individuales, quién los ve enmascarados y por qué el enmascaramiento ocurre antes de salir de la frontera.
- **Contexto:** El CRM guarda nombre y correo de cada cliente, clasificados como datos personales.
- **Respuesta:** Analista: denegado. Auditoría: autorizado con name y email enmascaradas (por ejemplo A*** y a***@ejemplo.test). Administración: autorizado sin columnas enmascaradas.
- **Por qué:** El enmascaramiento se aplica antes de que el dato salga de la frontera de la fuente o del motor: lo que no sale enmascarado no se puede desenmascarar después en una capa superior. Quien solo necesita agregados no recibe individuos.
- **Concepciones erróneas:** Pensar que enmascarar es una decisión de la pantalla y no del motor. · Creer que auditoría ve los datos completos porque «audita». · Suponer que si el analista no ve el correo, tampoco puede inferirlo de un agregado fino.
- **Comprobación en el simulador:** Capítulo 13: elija la solicitud de detalle de clientes y recorra los cuatro roles.
- **Evidencia visible:** `sec:decision`, `sec:result` · **Oculta con candado:** `text:security`

### Compare las cuatro rutas para el gestor y la línea de tiempo de la caché. ¿Cambia la cifra? ¿Por qué el gestor no recibe lo que guardó el analista?

- **Id:** `q-ivf-optimizacion-permisos`
- **Objetivo:** Demostrar con las cifras que ni la delegación ni la caché saltan los permisos.
- **Contexto:** El gestor regional ejecuta su consulta con la copia, con federación sin delegación, con el filtro delegado y con delegación completa; además la caché ya fue llenada por el analista.
- **Respuesta:** Las cuatro rutas entregan 2 transacciones por 175.000 (4 de 4 iguales). La clave de caché incluye el contexto de autorización (analista:u-analista frente a gestor-bogota:u-gestor) y la consulta efectiva (ventas-por-ciudad-left frente a ventas-por-ciudad-left@bogota). En la línea de tiempo, gestor: t = 45 s: fallo; analista: t = 0 s: fallo, t = 30 s: acierto, t = 70 s: acierto desactualizado, t = 130 s: expirada, t = 150 s: denegada.
- **Por qué:** La política se evalúa antes de planificar y la clave de caché la incluye; además se vuelve a autorizar al leer. Por eso una entrada guardada para un rol no se sirve a otro y un acceso revocado se deniega aunque haya un acierto posible.
- **Concepciones erróneas:** Creer que un acierto de caché «ya fue autorizado» para cualquiera. · Pensar que delegar el filtro a la fuente permite saltar la política del motor. · Suponer que la copia integrada es un lugar fuera del alcance de las políticas.
- **Comprobación en el simulador:** Capítulo 13: con el rol del gestor, lea la tabla de optimizaciones y la tabla de la caché.
- **Evidencia visible:** `sec:optimization`, `sec:cache` · **Oculta con candado:** `text:security`

### Con el rol de analista y la solicitud de ventas, compare «Federación sin delegación» con «Federación con delegación completa». ¿Qué columnas personales hay en el motor en cada caso?

- **Id:** `q-ivf-exposicion-motor`
- **Objetivo:** Identificar cuándo el motor federado llega a tener datos personales en memoria aunque el resultado no los muestre.
- **Contexto:** La consulta de ventas por ciudad no necesita nombres ni correos, pero el CRM los tiene.
- **Respuesta:** Sin delegación: name y email en xfer:crm (network). Con delegación completa: ninguna columna personal en el motor.
- **Por qué:** Sin minimización (proyección), el motor federado recibe filas completas de la fuente y puede convertirse en un punto de exposición. Delegar la proyección es una medida de privacidad además de rendimiento.
- **Concepciones erróneas:** Creer que si el resultado final no muestra datos personales, el motor nunca los tuvo. · Pensar que la proyección solo sirve para ahorrar bytes. · Suponer que el motor federado es un lugar «neutro».
- **Comprobación en el simulador:** Capítulo 13: lea la tabla «Exposición en el motor» con la variante sin delegación y con delegación.
- **Evidencia visible:** `sec:exposure` · **Oculta con candado:** `text:security`

## Capítulo 14 · Gobernanza y linaje

### Elija «Bogotá» y «Ventas». ¿Qué registros contribuyen, con qué fila de la dimensión se emparejan, qué versión de cada tabla se leyó y se reconstruye la celda?

- **Id:** `q-ivf-linaje-bogota`
- **Objetivo:** Rastrear una cifra del resultado hasta sus registros, sus operadores y las versiones leídas.
- **Contexto:** El informe dice que Bogotá vendió una cifra concreta y un auditor quiere saber de dónde sale.
- **Respuesta:** Contribuyen T001, T003 emparejados con la fila C01 del CRM. Versiones leídas: ecommerce.orders v1 (leída en t = 0 s); crm.customers v1 (leída en t = 0 s). Los importes suman 175.000 y la celda se reconstruye exactamente (2 registros).
- **Por qué:** El linaje distingue procedencia, ejecución y versión. Que la suma reconstruya la celda es la comprobación de que no falta ni sobra ningún registro.
- **Concepciones erróneas:** Confundir el linaje con la lista de tablas de la consulta. · Creer que el linaje se obtiene del estado actual de las fuentes. · Pensar que basta saber la fuente sin la versión.
- **Comprobación en el simulador:** Capítulo 14, pestaña «Linaje»: elija el grupo y la columna y lea las tablas de procedencia y versiones.
- **Evidencia visible:** `lineage:value`, `lineage:provenance`, `lineage:execution`, `lineage:versions` · **Oculta con candado:** `text:lineage`

### Active el cambio del CRM y compare «Bogotá» en federación y en integración. ¿Qué registros contribuyen y qué versión del CRM leyó cada ruta?

- **Id:** `q-ivf-linaje-version`
- **Objetivo:** Explicar por qué dos rutas dan una cifra distinta para el mismo grupo cuando una de ellas leyó una versión anterior.
- **Contexto:** C02 se muda a Bogotá en t = 10 s y la consulta ocurre en t = 20 s; la copia integrada se sincronizó en t = 0 s.
- **Respuesta:** Federación: T001, T002, T003 con ecommerce.orders v1 (leída en t = 20 s); crm.customers v2 (leída en t = 20 s). Integración: T001, T003 con ecommerce.orders v1 (leída en t = 0 s); crm.customers v1 (leída en t = 0 s). El linaje conserva la versión leída, no la vigente.
- **Por qué:** Se reconstruye desde las versiones registradas en la ejecución: así se puede explicar una cifra aunque el origen ya haya cambiado.
- **Concepciones erróneas:** Creer que la diferencia entre rutas es un error de cálculo. · Pensar que el linaje siempre muestra la última versión. · Olvidar que la copia solo conoce el instante de su sincronización.
- **Comprobación en el simulador:** Capítulo 14: elija «C02 se muda a Bogotá», cambie de variante entre federación e integración y compare la tabla de versiones.
- **Evidencia visible:** `lineage:value`, `lineage:provenance`, `lineage:execution`, `lineage:versions` · **Oculta con candado:** `text:lineage`

### Elija «Sin correspondencia». ¿Qué registro lo forma y qué fila de la dimensión tiene?

- **Id:** `q-ivf-linaje-sin-correspondencia`
- **Objetivo:** Explicar el origen de las ventas del grupo «Sin correspondencia».
- **Contexto:** El informe incluye un grupo que no es una ciudad.
- **Respuesta:** 1 registro lo forma: T005 (cliente C99, 80.000, fila de la dimensión: ninguna).
- **Por qué:** Un LEFT JOIN conserva lo que no tiene pareja: el linaje lo muestra con la fila de la dimensión vacía, que es exactamente lo que significa «sin correspondencia».
- **Concepciones erróneas:** Pensar que el grupo es un dato basura que debería descartarse. · Creer que el cliente existe en el CRM con otra ortografía. · Confundir «sin correspondencia» con «importe cero».
- **Comprobación en el simulador:** Capítulo 14: elija el grupo «Sin correspondencia» y lea la columna «Fila de la dimensión».
- **Evidencia visible:** `lineage:value`, `lineage:provenance`, `lineage:execution`, `lineage:versions` · **Oculta con candado:** `text:lineage`

## Capítulo 15 · Arquitecturas híbridas

### Recorra los cuatro criterios. ¿Qué opción tiene la mejor cifra con cada uno y por qué no hay una recomendación para todos los casos?

- **Id:** `q-ivf-hibrido-criterio`
- **Objetivo:** Justificar una combinación con las cifras de la tabla y reconocer que cambia según el criterio.
- **Contexto:** Un equipo debe decidir cómo servir el informe con los datos de las tres fuentes.
- **Respuesta:** Menos bytes por consulta: Integración (copia en el DWH), Materialización completa del resultado; Menos datos viejos: Federación sin delegación, Federación con delegación, Caché con TTL e invalidación sobre federación; Menor latencia: Caché con TTL sobre federación, Caché con TTL e invalidación sobre federación; Menor costo: Integración (copia en el DWH). La opción cambia con el criterio, y varias cifras no se evalúan para todas las opciones. La disponibilidad con una fuente caída no se compara porque cada fila se probó con otro incidente.
- **Por qué:** Cada combinación mueve el costo de un lugar a otro: la copia consulta sin leer las fuentes pero paga una carga aparte y envejece; la federación está al día pero depende de las fuentes; la caché y la materialización intercambian vigencia por bytes.
- **Concepciones erróneas:** Buscar «la» mejor arquitectura sin fijar un criterio. · Comparar cifras de secuencias distintas sin fijarse en cuántas consultas tiene cada una. · Tomar «—» como si fuera cero.
- **Comprobación en el simulador:** Capítulo 15, pestaña «Híbridas»: cambie el criterio y observe qué fila se marca.
- **Evidencia visible:** `hybrid:table` · **Oculta con candado:** `text:hybrid`, `hybrid:best`

### Compare «Materialización parcial» con «Materialización completa del resultado». ¿Qué bytes mueve y cuántas consultas sirven datos viejos? ¿Es una buena idea materializar los hechos aquí?

- **Id:** `q-ivf-hibrido-parcial`
- **Objetivo:** Evaluar una materialización parcial según qué datos cambian.
- **Contexto:** En el escenario cambian los hechos (T007 llega a la tienda en línea) y el CRM no cambia.
- **Respuesta:** Parcial: 400 B por consulta y 1 de 4 consultas con datos viejos. Completa: 0 B por consulta y 1 de 4 con datos viejos. La parcial materializa los hechos y lee el CRM en vivo; si lo volátil son los hechos, materializarlos no evita servir datos viejos.
- **Por qué:** Integrar lo estable y federar lo volátil solo funciona si se acierta qué es estable. Con otra volatilidad, la misma combinación sirve datos viejos.
- **Concepciones erróneas:** Creer que «parcial» es siempre un punto medio entre las dos opciones. · Suponer que leer la dimensión en vivo hace actual todo el resultado. · Olvidar que la volatilidad depende de la fuente.
- **Comprobación en el simulador:** Capítulo 15: compare las dos filas de materialización con el criterio «Menos datos viejos».
- **Evidencia visible:** `hybrid:table` · **Oculta con candado:** `text:hybrid`, `hybrid:best`

## Capítulo 16 · Laboratorio

### Con los parámetros por defecto, ¿cuántas filas cruzan la red con el filtro delegado y qué variante transfiere menos bytes? Registre su predicción y ejecute.

- **Id:** `q-ivf-lab-prediccion`
- **Objetivo:** Formular una predicción con los parámetros aceptados y compararla con el resultado del motor.
- **Contexto:** El laboratorio genera 10.000 registros con una selectividad de 10 % y una semilla fija.
- **Respuesta:** Con el filtro delegado cruzan 1.000 filas (sin delegar cruzan 10.000) y la variante con menos bytes es «Predicado delegado», con 500.000 B frente a 5.000.000 B sin delegación.
- **Por qué:** Con selectividad s, el filtro delegado deja pasar exactamente round(N × s) filas; la predicción es aritmética que el motor confirma o corrige.
- **Concepciones erróneas:** Creer que la delegación siempre transfiere menos filas sin mirar la selectividad. · Predecir con los valores solicitados en lugar de los aceptados. · Pensar que «menos filas» implica siempre «menos latencia».
- **Comprobación en el simulador:** Capítulo 16: escriba su predicción, regístrela y pulse «Ejecutar»; después lea la comparación.
- **Evidencia visible:** `lab:params` · **Oculta con candado:** `lab:result`, `text:lab`

### Ejecute dos veces con los mismos parámetros y luego cambie solo la semilla. ¿Qué se repite y qué cambia?

- **Id:** `q-ivf-lab-determinismo`
- **Objetivo:** Comprobar que los mismos parámetros y la misma semilla dan el mismo resultado.
- **Contexto:** El generador de datos del laboratorio es determinista a partir de la semilla.
- **Respuesta:** Con los mismos parámetros el resultado se repite (1.000 filas transferidas con el filtro delegado, mismas cifras de muestra: 658, 779, 159). Con otra semilla (7) cambian los importes generados (653, 501, 892) pero no el número de filas que cumplen el filtro (1.000 frente a 1.000).
- **Por qué:** La selectividad fija cuántas filas cumplen; la semilla solo decide cuáles y con qué importes. Un experimento reproducible exige registrar la semilla.
- **Concepciones erróneas:** Pensar que otra semilla cambia las filas que cruzan la red. · Creer que ejecutar dos veces puede dar cifras distintas por azar. · Olvidar anotar la semilla al comparar experimentos.
- **Comprobación en el simulador:** Capítulo 16: ejecute, reinicie, vuelva a ejecutar y luego cambie la semilla.
- **Evidencia visible:** `lab:params` · **Oculta con candado:** `lab:result`, `text:lab`

### Pida 50 registros y una selectividad de 250 %. ¿Qué valores acepta el motor y qué se informa?

- **Id:** `q-ivf-lab-saneado`
- **Objetivo:** Distinguir el valor solicitado del aceptado cuando el parámetro está fuera de rango.
- **Contexto:** El laboratorio acepta registros entre 100 y 10.000 y una selectividad entre 1 y 100 %.
- **Respuesta:** Registros de la fuente de laboratorio: solicitado 50, aceptado 100; Selectividad del filtro (%): solicitado 250, aceptado 100. Registros: 50 es menor que el mínimo; se acota a 100. Selectividad (%): 250 es mayor que el máximo; se acota a 100.
- **Por qué:** El modelo nunca recibe un valor fuera de rango: se acota, se informa y se muestra la diferencia, de modo que quien configura sabe qué se ejecutó realmente.
- **Concepciones erróneas:** Suponer que el motor ejecutó exactamente lo que se pidió. · Creer que un valor fuera de rango produce un error o un resultado extraño. · No leer la columna «Aceptado» al interpretar el resultado.
- **Comprobación en el simulador:** Capítulo 16: escriba 50 y 250 en los campos y lea las columnas solicitado y aceptado.
- **Evidencia visible:** `lab:params` · **Oculta con candado:** `lab:result`, `text:lab`
