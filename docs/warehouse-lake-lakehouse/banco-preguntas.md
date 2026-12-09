# Banco de preguntas · Data Warehouse vs. Data Lake vs. Lakehouse

Generado desde `content/chapters/*.ts`. No lo edite a mano: regénerelo con `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`. Las cifras de las respuestas las calcula el motor con la configuración por defecto de cada capítulo.

Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.

Total: 92 preguntas (88 claves de elemento).

## Capítulo 1 · Fundamentos

### q1-1

**Objetivo:** Predecir el resultado de la misma consulta en los tres perfiles.

**Contexto:** Los tres perfiles reciben los mismos ocho registros brutos y aplican las mismas reglas antes de almacenar.

**Pregunta:** En S0, ¿cuánto suman las ventas válidas y cuánto vende cada ciudad en cada uno de los tres perfiles? ¿Cambia el resultado entre perfiles?

**Respuesta:** La suma es Warehouse 280.000 · Lake 280.000 · Lakehouse 280.000 COP y por ciudad Bogotá 175.000, Cali 55.000, Medellín 50.000: no cambia entre perfiles, y los tres son equivalentes al oráculo.

**Por qué:** El resultado válido depende de los datos y de las reglas, no de la arquitectura; las arquitecturas se distinguen por mecanismos (dónde se guarda, cómo se publica, quién lee), no por la cifra.

**Cómo comprobarlo:** Elija la variante S0, avance hasta el final y compare la fila «Analítico» de las tres columnas con el veredicto del oráculo.

**Errores frecuentes:**

- Creer que un Lakehouse o un Warehouse devuelven cifras «más correctas» que un Lake.
- Creer que cada arquitectura aplica reglas distintas.

**Evidencia:** `cmp:logical`

**Oculta bajo el candado:** `cmp:analytic`, `cmp:verdict`, `narrative:result`, `history:results`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q1-2

**Objetivo:** Distinguir bruto (llegó) de lógico (publicado) y reconocer qué regla de validación rechaza cada registro.

**Contexto:** Un registro disponible en la zona de aterrizaje no está validado ni publicado.

**Pregunta:** ¿Cuántos de los ocho registros brutos llegan a la tabla y cuáles quedan fuera? ¿Por qué regla?

**Respuesta:** Llegan 4 de 8. Quedan fuera R05 (importe negativo, R-IMP), R06 (31/11 no existe, R-FEC), R07 (cliente C99 inexistente, R-CLI) y R03 (duplicado de la transacción T002, R-DUP, que conserva a R02 por llegar primero). La evidencia del rechazo se conserva.

**Por qué:** Disponible ≠ validado ≠ publicado: el bruto se conserva, pero solo lo válido forma la tabla; las reglas son las mismas en los tres perfiles.

**Cómo comprobarlo:** Avance las ocho validaciones y compare el estrato «Bruto» con el «Lógico».

**Errores frecuentes:**

- Creer que schema-on-write obliga a descartar el dato bruto.
- Creer que un duplicado se rechaza por la misma regla que un dato inválido.

**Evidencia:** `cmp:raw`, `cmp:logical`

**Oculta bajo el candado:** `cmp:raw-status`, `narrative:result`, `narrative:explanation`, `narrative:metrics`, `history:results`, `code:active`, `chapter:conclusion`, `chapter:limitations`

### q1-3

**Objetivo:** Explicar por qué un formato de archivo no es un formato de tabla: la publicación atómica.

**Contexto:** E4 cambia dos filas a la vez. En el Lake son dos pasos sobre objetos; en los perfiles con tabla es una sola versión.

**Pregunta:** En S1, durante E4 (actualizar T001 e insertar T009), ¿qué total ve un lector que lista los archivos entre los dos pasos del trabajo en el Lake? ¿Y en el Lakehouse?

**Respuesta:** En el Lake, 250.000 COP, un estado que nunca fue una versión (el oráculo lo marca divergente). En el Lakehouse y en el Warehouse no hay lectura intermedia posible: el puntero de versión se intercambia una sola vez y se lee 240.000 (V4) o 290.000 (V5), nunca otro valor.

**Por qué:** Parquet describe cómo se guarda UN archivo; qué archivos forman la tabla y cuándo un cambio es visible lo decide el formato de tabla con su commit atómico.

**Cómo comprobarlo:** Elija la variante «Parquet no es una tabla transaccional», avance con el Lake hasta E4 y mire la lectura intermedia y su veredicto; luego repita con el Lakehouse.

**Errores frecuentes:**

- Creer que usar Parquet garantiza ACID.
- Creer que todos los Lakehouse tienen las mismas garantías (aquí es un formato educativo).

**Evidencia:** `cmp:physical`, `cmp:logical`

**Oculta bajo el candado:** `cmp:analytic`, `cmp:verdict`, `cmp:profiles`, `narrative:result`, `narrative:explanation`, `history:results`, `metrics:query`, `metrics:tx`, `chapter:conclusion`, `chapter:limitations`

### q1-4

**Objetivo:** Desmontar «Lake = sin esquema» y distinguir esquema en escritura de esquema en lectura.

**Contexto:** El Lake guarda objetos; el motor que los lee necesita saber qué columnas y tipos esperar.

**Pregunta:** El Lake de S0, ¿carece de esquema? ¿Qué esquema aplica cada perfil y cuándo?

**Respuesta:** Los tres perfiles tienen esquema: el Warehouse lo declara al escribir (esquema declarado al escribir (schema-on-write)); el Lake lo aplica al leer con un esquema de lectura declarado y reglas previas (esquema aplicado al leer, con esquema de lectura declarado y reglas previas (schema-on-read)); el Lakehouse lo guarda en metadatos de tabla y además en cada archivo (esquema de tabla en los metadatos más esquema de cada archivo).

**Por qué:** Schema-on-read no es «sin esquema»: es esquema aplicado más tarde; sin contrato, los errores aparecen al leer. La diferencia con el Lakehouse es de mecanismo, no de existencia del esquema.

**Cómo comprobarlo:** Elija la variante «Lake gobernado», observe el estrato «Lógico» de cada columna y lea la línea de esquema.

**Errores frecuentes:**

- Creer que un Lake es un almacén desorganizado.
- Creer que schema-on-write y schema-on-read son categorías excluyentes de arquitecturas.

**Evidencia:** `cmp:logical`, `cmp:physical`

**Oculta bajo el candado:** `cmp:schema`, `cmp:profiles`, `narrative:explanation`, `metrics:tx`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 2 · Tipos de datos y almacenamiento

### q2-1

**Objetivo:** Distinguir la clase de estructura de un objeto de su ubicación y de su tamaño.

**Contexto:** El almacén guarda tres archivos con las mismas cuatro ventas (CSV, JSON y Parquet) y dos objetos sintéticos: un documento y una imagen.

**Pregunta:** Clasifique los cinco objetos del almacén por su estructura (estructurado, semiestructurado o no estructurado) e indique cuáles son tabulares.

**Respuesta:** ventas_2026-12.csv (estructurado, tabular); ventas_2026-12.json (semiestructurado, tabular); ventas_2026-12.parquet (estructurado, tabular); contrato_proveedor.pdf (no estructurado, opaco); foto_fachada.jpg (no estructurado, opaco). Los 3 primeros tienen filas que un motor puede leer; los 2 opacos no (objeto opaco: el motor de consulta no lo lee).

**Por qué:** La estructura depende del contenido (columnas fijas, contenido autodescrito o ninguno), no de la carpeta ni del tamaño: el almacén los guarda con el mismo mecanismo.

**Cómo comprobarlo:** Elija la variante de objetos y recorra los cinco primeros pasos; observe la tabla de objetos y su columna «¿Tabular?».

**Errores frecuentes:**

- Creer que JSON es «no estructurado» porque no es una tabla.
- Creer que un objeto es más «estructurado» cuanto más pequeño es.
- Creer que la carpeta decide la estructura.

**Evidencia:** `storage:objects`, `storage:tree`

**Oculta bajo el candado:** `chapter:conclusion`, `chapter:limitations`

### q2-2

**Objetivo:** Entender que un objeto opaco está guardado pero no es consultable por un motor de consulta.

**Contexto:** La carpeta contiene un documento y una imagen; ningún archivo tiene columnas.

**Pregunta:** Una consulta de suma de importes sobre la carpeta de objetos no estructurados: ¿cuántos archivos candidatos encuentra y qué valor devuelve?

**Respuesta:** 0 archivos candidatos y sin valor (no hay filas que sumar); el veredicto del oráculo es «equivalente al oráculo» (esperaba una carpeta sin filas). Los objetos siguen guardados, pero el motor no los lee.

**Por qué:** El motor solo planifica sobre archivos que entiende; los opacos no aportan filas, ni como error ni como cero: simplemente no hay nada que sumar.

**Cómo comprobarlo:** Avance hasta la primera consulta y mire el operador que lista los archivos candidatos y el resultado.

**Errores frecuentes:**

- Creer que «guardado» significa «consultable».
- Creer que el resultado vacío es un error del motor.
- Creer que la suma de nada es cero.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q2-3

**Objetivo:** Comparar una carpeta consultable con una no consultable usando la misma consulta.

**Contexto:** La carpeta curada tiene un único archivo Parquet con las mismas cuatro ventas.

**Pregunta:** La misma consulta sobre la carpeta curada: ¿qué devuelve, cuántos archivos abre y qué dice el oráculo?

**Respuesta:** 280.000 COP con 1 archivo abierto (64 bytes SIMULADOS leídos), equivalente al oráculo.

**Por qué:** Cambia la carpeta, no la consulta: en la carpeta curada hay un archivo tabular con el esquema que el lector espera.

**Cómo comprobarlo:** Avance hasta la segunda consulta; compare el resultado y los archivos abiertos con la consulta anterior y mire la marca de la última consulta en la tabla de objetos.

**Errores frecuentes:**

- Creer que el resultado depende de la sintaxis de la consulta y no del contenido de la carpeta.
- Creer que el oráculo solo valida las consultas con datos.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q2-4

**Objetivo:** Reconocer que el Warehouse administra los segmentos y que valida el esquema al escribir.

**Contexto:** El motor guarda la tabla en segmentos propios; el lote ofrece dos filas con una columna extra.

**Pregunta:** En la tabla gestionada del Warehouse, ¿qué rutas de archivo puede listar quien consulta y qué ocurre con un lote que trae una columna que el esquema no define?

**Respuesta:** Ninguna: el motor administra 2 segmentos internos y no se exponen como archivos (solo se ve el total por tabla). El lote se rechaza completo (columna desconocida «canal»); la tabla sigue en la versión 1 (2 versiones retenidas) y la consulta de control devuelve 280.000 COP, equivalente al oráculo.

**Por qué:** El esquema se exige al escribir y el rechazo es atómico: el motor no deja segmentos a medias ni una versión nueva.

**Cómo comprobarlo:** Elija la variante de tabla gestionada, avance hasta el intento de escritura y compare la tabla de tablas gestionadas antes y después.

**Errores frecuentes:**

- Creer que un Warehouse guarda archivos que el usuario puede abrir.
- Creer que un lote con una fila inválida publica las filas buenas y descarta la mala.
- Creer que el rechazo deja basura que hay que limpiar.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q2-5

**Objetivo:** Separar el almacenamiento (ruta, tamaño, bytes) de la capacidad de consulta (formato, esquema, filas).

**Contexto:** Ambos objetos tienen ruta y bytes SIMULADOS en la tabla de objetos.

**Pregunta:** Un documento y un Parquet están en el mismo almacén de objetos. ¿Qué tienen en común y qué los distingue para un motor de consulta?

**Respuesta:** En común: una ruta, un tamaño en bytes SIMULADOS y la forma de listarlos. Los distingue el contenido: el Parquet tiene esquema, filas (4) y estadísticas; el documento es un objeto opaco y 2 de los 5 objetos del almacén son así.

**Por qué:** El almacén de objetos ofrece persistencia; la capacidad de consulta la da el formato que el motor entiende, no el hecho de estar guardado.

**Cómo comprobarlo:** Compare la fila del documento con la del archivo Parquet: estructura, formato, ¿tabular?, filas y estado.

**Errores frecuentes:**

- Creer que un almacén de objetos es una base de datos.
- Creer que el tamaño en bytes indica cuánta información útil hay.

**Evidencia:** `storage:objects`, `storage:tree`

**Oculta bajo el candado:** `chapter:conclusion`, `chapter:limitations`

## Capítulo 3 · Data Warehouse

### q3-1

**Objetivo:** Reconocer que el modelo en estrella se consulta uniendo el hecho con una dimensión.

**Contexto:** `fact_ventas` guarda cliente, fecha e importe; `dim_cliente` guarda la ciudad de cada cliente.

**Pregunta:** En el esquema estrella, ¿qué devuelve la consulta de ventas por ciudad y qué dice el oráculo independiente?

**Respuesta:** Bogotá 175.000, Cali 55.000, Medellín 50.000 (COP), equivalente al oráculo.

**Por qué:** La ciudad no está en el hecho: se obtiene uniendo por la clave del cliente con la dimensión, y el oráculo recalcula el mismo resultado sin usar el planificador.

**Cómo comprobarlo:** Elija la variante de esquema estrella y avance hasta el veredicto de la primera consulta.

**Errores frecuentes:**

- Creer que cada tabla de hechos guarda todas las columnas descriptivas.
- Creer que el join cambia los importes.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q3-2

**Objetivo:** Relacionar el modelo lógico (tablas y filas) con el almacenamiento administrado por el motor.

**Contexto:** El motor cargó tres tablas: una de hechos y dos de dimensiones.

**Pregunta:** ¿Cuántas filas tiene cada tabla del esquema estrella y puede el usuario listar los segmentos donde se guardan?

**Respuesta:** dim_cliente 3 filas, dim_fecha 3 filas y fact_ventas 4 filas. No: los segmentos los administra el motor y no se exponen como archivos; solo se ve el total por tabla.

**Por qué:** La tabla es la unidad que ve el usuario; los segmentos son un detalle interno del motor.

**Cómo comprobarlo:** Recorra los pasos de carga y mire la tabla de tablas gestionadas.

**Errores frecuentes:**

- Creer que cada tabla es un archivo que se puede abrir.
- Creer que las dimensiones tienen tantas filas como los hechos.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `chapter:conclusion`, `chapter:limitations`

### q3-3

**Objetivo:** Aplicar el esquema al escribir: el rechazo del lote es atómico.

**Contexto:** Las otras dos filas del lote son válidas.

**Pregunta:** Un lote de tres filas trae una con un importe que no es un número. ¿Cuántas de sus filas se publican y qué versión sigue vigente?

**Respuesta:** Ninguna: el lote se rechaza completo (invariant: «importe» es una cadena, no un número) y sigue vigente la versión 1; la consulta de control devuelve 280.000 COP, equivalente al oráculo.

**Por qué:** La escritura es todo o nada: publicar solo las filas buenas dejaría una versión que nadie pidió.

**Cómo comprobarlo:** Elija «Esquema al escribir» y avance hasta el intento de escritura; compare las versiones antes y después.

**Errores frecuentes:**

- Creer que se publican las filas válidas y se descarta la inválida.
- Creer que el rechazo cambia la versión vigente.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q3-4

**Objetivo:** Distinguir validar al escribir de descartar el dato bruto.

**Contexto:** La fuente reenvió el lote con el importe corregido.

**Pregunta:** Después de corregir el lote y publicarlo, ¿qué total devuelve la consulta y dónde sigue el primer lote rechazado?

**Respuesta:** 370.000 COP, equivalente al oráculo. El primer lote sigue guardado en la zona de aterrizaje: hay 2 objetos brutos, el lote original y el corregido.

**Por qué:** Conservar el bruto es una política; el Warehouse rechaza el lote en la tabla pero nada obliga a borrar lo que llegó.

**Cómo comprobarlo:** Avance hasta la consulta final y mire el árbol de carpetas: la zona de aterrizaje.

**Errores frecuentes:**

- Creer que schema-on-write obliga a descartar el dato bruto.
- Creer que el lote corregido reemplaza el archivo original.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q3-5

**Objetivo:** Seguir el efecto de un DML atómico sobre el resultado de una consulta.

**Contexto:** El UPDATE cambia el importe de una venta y el DELETE elimina otra.

**Pregunta:** Con un UPDATE y luego un DELETE atómicos, ¿qué total devuelve la consulta tras cada uno?

**Respuesta:** Tras el UPDATE 295.000 COP (equivalente al oráculo) y tras el DELETE 220.000 COP (equivalente al oráculo).

**Por qué:** Cada cambio se publica de una vez: la consulta ve el estado anterior o el nuevo, nunca uno intermedio.

**Cómo comprobarlo:** Elija «DML atómico y retención» y avance hasta las dos consultas posteriores a cada cambio.

**Errores frecuentes:**

- Creer que un DELETE borra los archivos en el mismo instante.
- Creer que la consulta puede ver el cambio a medias.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q3-6

**Objetivo:** Entender que la retención limitada hace expirar versiones y que lo expirado no se reconstruye.

**Contexto:** La tabla pasó por tres versiones: la carga, el UPDATE y el DELETE.

**Pregunta:** Con una retención de dos versiones, ¿qué versiones quedan y qué ocurre al consultar la versión 1?

**Respuesta:** Quedan V2 y V3 y expira V0, V1. La consulta a la versión 1 no está disponible (fact_ventas@1: la versión expiró por retención; no se devuelve el estado vigente ni cero): no se devuelve el estado vigente ni cero.

**Por qué:** Un resultado «no disponible» con su motivo es distinto de un resultado vacío o de un cero: informa que esa versión ya no existe para consultar.

**Cómo comprobarlo:** Avance hasta la última consulta y mire las versiones retenidas en las métricas de almacenamiento.

**Errores frecuentes:**

- Creer que el viaje en el tiempo siempre llega a la primera versión.
- Creer que una versión expirada devuelve el estado actual.
- Creer que «no disponible» significa cero filas.

**Evidencia:** `metrics:storage`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 4 · Data Lake

### q4-1

**Objetivo:** Reconocer que, sin publicación atómica, existe un estado intermedio visible que ninguna versión describió.

**Contexto:** El trabajo reemplaza el archivo de T001 y después añade el de T009; entre ambos pasos la carpeta ya cambió.

**Pregunta:** A mitad del trabajo de escritura, un lector que lista la carpeta consulta el total: ¿qué valor ve y qué dice el oráculo?

**Respuesta:** 290.000 COP, DIVERGENTE del oráculo: ya está el importe nuevo de T001, pero todavía no se añadió T009. Al terminar el trabajo el total es 330.000 COP.

**Por qué:** Cada paso es visible al listar apenas termina; sin versión ni puntero, no hay un instante en que «todo el cambio» se publique de una vez.

**Cómo comprobarlo:** Elija «Sin catálogo» y avance hasta la lectura marcada como intermedia (después del primer paso del trabajo).

**Errores frecuentes:**

- Creer que un archivo Parquet es una tabla transaccional.
- Creer que el lector vio un error del motor.
- Creer que el estado intermedio coincide con la versión anterior o con la nueva.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q4-2

**Objetivo:** Comprobar que el estado final es consistente aunque el intermedio no lo fuera.

**Contexto:** El trabajo ya puso los dos archivos; la carpeta tiene tres archivos de datos.

**Pregunta:** Al terminar el trabajo, ¿qué total y qué reparto por ciudad devuelve la consulta, y cuántos archivos abre?

**Respuesta:** 330.000 COP (equivalente al oráculo) con 3 archivos abiertos; por ciudad: Bogotá 185.000, Cali 55.000, Medellín 90.000. Antes del trabajo el total era 280.000 COP.

**Por qué:** Cuando todos los pasos terminan, lo que se lista coincide con el estado esperado; la inconsistencia solo existe mientras el trabajo está a medias.

**Cómo comprobarlo:** Avance hasta las dos últimas consultas y compare con la lectura intermedia.

**Errores frecuentes:**

- Creer que el Lake pierde datos al reescribir archivos.
- Creer que el estado final también puede ser intermedio.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q4-3

**Objetivo:** Distinguir guardar el bruto de validarlo y ubicar el esquema en el lector (schema-on-read).

**Contexto:** El bruto contiene registros con fechas imposibles, importes negativos y un cliente que no existe.

**Pregunta:** El archivo bruto llegó con 8 registros. ¿Qué valida el almacén al guardarlo y quién declara el esquema al consultar?

**Respuesta:** Nada: el almacén guarda los 8 registros tal como llegaron. El esquema lo declara quien lee y se aplica al leer cada archivo; si el lector declara otro, lee otra cosa de los mismos archivos.

**Por qué:** Schema-on-read mueve la validación a la lectura: no significa «sin esquema», significa que el esquema se aplica después.

**Cómo comprobarlo:** Mire el primer paso del escenario y el paso que declara el esquema de lectura.

**Errores frecuentes:**

- Creer que un Lake no tiene esquema.
- Creer que guardar un archivo lo valida.
- Creer que el esquema está escrito en la carpeta.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q4-4

**Objetivo:** Ver que el catálogo define qué archivos cuentan como publicados.

**Contexto:** Alguien dejó en la carpeta un archivo con una venta que nunca se registró en el catálogo.

**Pregunta:** Sobre la misma carpeta, ¿qué total devuelve el lector que lista y cuál el motor que consulta con catálogo?

**Respuesta:** El que lista: 300.000 COP con 3 archivos candidatos, DIVERGENTE del oráculo. El motor con catálogo: 280.000 COP con 2 archivos candidatos, equivalente al oráculo.

**Por qué:** Quien lista lee todo lo que hay en la carpeta; el motor con catálogo lee solo lo registrado como activo.

**Cómo comprobarlo:** Elija «Con catálogo» y avance hasta las dos consultas finales; compare los archivos candidatos y el veredicto.

**Errores frecuentes:**

- Creer que dos motores sobre los mismos archivos siempre devuelven lo mismo.
- Creer que el catálogo copia los datos.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q4-5

**Objetivo:** Reconocer un archivo presente en el almacén pero fuera de la publicación.

**Contexto:** La carpeta tiene tres archivos de datos y el catálogo registró dos.

**Pregunta:** ¿Qué archivo hace diferir a los dos lectores y qué encuentra el catálogo al compararse con la carpeta?

**Respuesta:** El archivo part-9000.parquet, que está en la carpeta pero fuera del catálogo. La inspección lo informa como «file-outside-publication».

**Por qué:** Comparar lo registrado con lo que hay en la carpeta es la forma de detectar archivos que ningún mecanismo de publicación registró.

**Cómo comprobarlo:** Mire el estado de cada archivo en la tabla de objetos y la inspección del catálogo.

**Errores frecuentes:**

- Creer que todo archivo en la carpeta forma parte de la tabla.
- Creer que el catálogo se actualiza solo al poner un archivo.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `meta:findings`, `meta:catalog`, `chapter:conclusion`, `chapter:limitations`

### q4-6

**Objetivo:** Atribuir la causa a la falta de publicación atómica y no al lector.

**Contexto:** El motor ejecutó su plan correctamente sobre lo que había en la carpeta.

**Pregunta:** ¿Por qué la lectura intermedia no es un fallo del motor de consulta?

**Respuesta:** Porque el motor lee lo que hay en la carpeta en ese instante; el problema es que la escritura del trabajo no se publica de una vez. El oráculo marca la divergencia respecto del estado esperado, no un error del plan.

**Por qué:** La causa está en la escritura (varios pasos visibles) y no en la lectura: hace falta un protocolo de publicación para que el cambio sea atómico.

**Cómo comprobarlo:** Compare el plan de la lectura intermedia con el de la consulta final: ambos son correctos sobre su carpeta.

**Errores frecuentes:**

- Creer que el motor debería «esperar» a que termine el trabajo.
- Creer que reintentar la consulta arregla el estado intermedio.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 5 · Lakehouse

### q5-1

**Objetivo:** Distinguir un archivo escrito de un archivo publicado.

**Contexto:** La escritura preparó un archivo nuevo; el almacén ya lo lista.

**Pregunta:** Mientras el escritor ya dejó sus archivos candidatos pero todavía no publicó, ¿qué total devuelve la consulta de un lector y cuántos archivos candidatos hay en el almacén?

**Respuesta:** 280.000 COP (equivalente al oráculo): el lector sigue en la versión anterior. En el almacén hay 1 archivo candidato junto a 2 archivos activos, y la consulta abrió 2 (solo los de la versión vigente).

**Por qué:** El lector resuelve la versión vigente y lee solo los archivos de su manifiesto; los candidatos no están en ningún manifiesto.

**Cómo comprobarlo:** Elija «Commit» y avance hasta la primera consulta; mire los archivos candidatos en el explorador.

**Errores frecuentes:**

- Creer que todo archivo que aparece en el almacén forma parte de la tabla.
- Creer que el lector ve la escritura a medias.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q5-2

**Objetivo:** Reconocer el instante de la publicación como el cambio del puntero de la versión vigente.

**Contexto:** La publicación cambió la versión vigente de la tabla sin mover ningún archivo.

**Pregunta:** Tras publicar, ¿qué total devuelve la consulta, qué versión es la vigente y cuántos archivos abre?

**Respuesta:** 300.000 COP (equivalente al oráculo) con 3 archivos abiertos; la versión vigente es la 2.

**Por qué:** Publicar no copia datos: cambia el puntero para que el manifiesto de la nueva versión incluya el archivo candidato.

**Cómo comprobarlo:** Avance hasta la segunda consulta y compare con la primera.

**Errores frecuentes:**

- Creer que publicar mueve o reescribe los archivos.
- Creer que el lector tiene que reiniciarse para ver la versión nueva.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q5-3

**Objetivo:** Aplicar el CAS: solo gana quien compara contra la versión que sigue vigente.

**Contexto:** Los dos prepararon su escritura sobre la misma versión; el primero publicó antes.

**Pregunta:** Con dos escritores que parten de la misma versión, ¿cuál publica, cuál pierde el CAS y qué total ve después un lector?

**Respuesta:** Publica el escritor A y pierde el B (esperaba la versión 1 y la vigente ya era la 2). Un lector ve 295.000 COP, equivalente al oráculo.

**Por qué:** El intercambio solo ocurre si el puntero sigue donde el escritor lo leyó; si otro lo movió antes, la escritura aborta en lugar de pisarlo.

**Cómo comprobarlo:** Elija «Dos escritores y un solo puntero» y avance hasta el paso de comparación fallida.

**Errores frecuentes:**

- Creer que gana el escritor que empezó primero.
- Creer que las dos escrituras se combinan solas.
- Creer que el aborto deja una versión a medias.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q5-4

**Objetivo:** Identificar los archivos huérfanos y comprobar que la versión vigente no se movió por el aborto.

**Contexto:** El escritor B ya había dejado sus archivos candidatos en el almacén.

**Pregunta:** Tras el aborto, ¿qué pasa con los archivos que había preparado el escritor B y qué versión sigue vigente?

**Respuesta:** Quedan 2 archivos huérfanos en el almacén (ninguna versión los referencia) y la versión vigente sigue siendo la 2, la de A; hay 1 aborto registrado.

**Por qué:** Abortar protege la versión vigente, pero lo ya escrito no se deshace solo: los huérfanos ocupan espacio hasta que una limpieza los elimine.

**Cómo comprobarlo:** Mire los estados de los archivos en el explorador y el contador de abortos.

**Errores frecuentes:**

- Creer que un aborto borra lo que el escritor había escrito.
- Creer que los huérfanos aparecen en las consultas.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q5-5

**Objetivo:** Entender que la política «abortar» reacciona al cambio de la base, no solo a un conflicto lógico.

**Contexto:** Las claves y archivos de A y B no se solapan.

**Pregunta:** El escritor B tocó otra clave y otro archivo que A. ¿Por qué aborta igualmente?

**Respuesta:** Porque con la política de abortar basta que la versión vigente (2) ya no sea la base de B (1); no hace falta un conflicto lógico. Otras políticas (reintentar) revalidarían el cambio sobre la versión nueva.

**Por qué:** El CAS compara versiones, no contenidos; reconocer que dos cambios no chocan es un trabajo adicional que solo hacen otras políticas.

**Cómo comprobarlo:** Compare las versiones esperada y vigente en el paso de comparación fallida.

**Errores frecuentes:**

- Creer que abortar solo ocurre si se tocan los mismos datos.
- Creer que el CAS analiza el contenido de las escrituras.

**Evidencia:** `storage:objects`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

### q5-6

**Objetivo:** Ubicar la diferencia en el formato de tabla (versiones y puntero) y no en el formato de archivo.

**Contexto:** Los archivos de ambos perfiles son Parquet en un almacén de objetos.

**Pregunta:** ¿Qué mecanismo tiene aquí el Lakehouse que le faltaba al Lake del capítulo anterior para que un lector no vea una escritura a medias?

**Respuesta:** Una versión vigente que se cambia con una comparación atómica del puntero: el lector lee solo el manifiesto de esa versión, así que los archivos candidatos no cuentan hasta publicarse. El Lake lista la carpeta y lee todo lo que encuentra.

**Por qué:** La atomicidad no la da Parquet sino el protocolo de tabla que decide qué archivos forman cada versión.

**Cómo comprobarlo:** Compare la consulta durante la escritura de este capítulo con la lectura intermedia del capítulo 4.

**Errores frecuentes:**

- Creer que Parquet es una tabla transaccional.
- Creer que el Lakehouse reemplaza el almacén de objetos.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `meta:reads`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 6 · Formatos

### q6-1

**Objetivo:** Relacionar el tamaño simulado con lo que cada formato guarda (tipos, identificadores, pie, sobrecoste de campo).

**Contexto:** Los cuatro archivos contienen exactamente las mismas filas; solo cambia la forma de codificarlas.

**Pregunta:** Con las mismas 24 filas, ¿cuántos bytes simulados ocupa el archivo en cada formato y cuál es el menor y el mayor?

**Respuesta:** CSV 816, JSON 1.056, Avro 848, Parquet 848 bytes simulados: el menor es CSV y el mayor JSON. JSON paga el nombre del campo en cada fila; Avro guarda tipos y una CABECERA con el esquema; Parquet guarda tipos y un PIE con las estadísticas; en ambos se simulan 32 bytes fijos.

**Por qué:** El tamaño depende de lo que el formato añade (nombres de campo, cabecera, pie), no de las filas, que son las mismas.

**Cómo comprobarlo:** Elija la variante «Mismo contenido», avance hasta que los cuatro archivos estén puestos y compare la columna de tamaño simulado de la tabla.

**Errores frecuentes:**

- Creer que un formato columnar siempre ocupa menos que uno por filas.
- Creer que el tamaño simulado es el tamaño real de un archivo comprimido.

**Evidencia:** `formats:traits`

**Oculta bajo el candado:** `formats:sizes`, `parquet:chunks`, `metrics:storage`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q6-2

**Objetivo:** Distinguir tamaño guardado de bytes leídos: la orientación por columnas y el pie permiten leer solo lo necesario.

**Contexto:** La consulta usa solo ciudad e importe; el archivo tiene además txn y fecha.

**Pregunta:** Con el mismo filtro, ¿cuántos bytes simulados lee la consulta en cada formato y qué formato lee menos? ¿Por qué?

**Respuesta:** CSV 816, JSON 1.056, Avro 848, Parquet 416 bytes simulados leídos: lee menos Parquet. Un formato por columnas lee solo las dos columnas que la consulta necesita (más el pie); uno por filas lee la fila entera.

**Por qué:** Leer menos columnas solo ahorra bytes si el formato las guarda por separado y declara dónde empieza cada una.

**Cómo comprobarlo:** Con la variante «Mismo contenido», avance hasta la última consulta y compare la columna de bytes leídos con la orientación de cada formato.

**Errores frecuentes:**

- Creer que todos los formatos leen lo mismo si el resultado es el mismo.
- Creer que el formato más pequeño en disco es siempre el que menos lee.

**Evidencia:** `formats:traits`

**Oculta bajo el candado:** `formats:read`, `metrics:query`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q6-3

**Objetivo:** Reconocer que el formato cambia el costo de leer y no el resultado correcto.

**Contexto:** El oráculo calcula el resultado esperado sobre las filas lógicas, sin leer ningún archivo.

**Pregunta:** La misma consulta sobre los cuatro formatos, ¿devuelve el mismo resultado? ¿Qué dice el oráculo independiente?

**Respuesta:** Sí: en los cuatro formatos devuelve 3 ciudades con suma 880.000 y el veredicto es equivalente en todos. Lo que cambia es el costo (bytes leídos), no la respuesta.

**Por qué:** La corrección depende de los datos y del lector, no del formato; el formato afecta el costo y las optimizaciones posibles.

**Cómo comprobarlo:** Avance hasta el final de la variante «Mismo contenido» y compare el resultado y el veredicto por formato.

**Errores frecuentes:**

- Creer que un formato «mejor» devuelve datos distintos.
- Creer que el oráculo depende del formato del archivo.

**Evidencia:** `formats:traits`

**Oculta bajo el candado:** `formats:result`, `narrative:result`, `history:results`, `code:active`, `inspector:step`, `chapter:conclusion`, `chapter:limitations`

### q6-4

**Objetivo:** Desmontar «Parquet = formato de tabla»: el formato de archivo no define qué archivos forman una versión.

**Contexto:** Los archivos Parquet son visibles al listar apenas se ponen; no hay puntero de versión que los agrupe.

**Pregunta:** En el Lake, un cambio se escribe como dos archivos Parquet puestos en dos pasos. ¿Qué total ve un lector que lista entre ambos y fue alguna vez una versión?

**Respuesta:** El lector suma 1.155.000 y el veredicto es DIVERGENTE: ese estado nunca fue una versión. Al terminar el trabajo suma 1.784.999.

**Por qué:** Parquet describe cómo se guarda UN archivo; el cambio sigue siendo dos objetos sueltos y el lector puede verlos a medias.

**Cómo comprobarlo:** Elija la variante «Dos archivos Parquet», avance con el Lake hasta la lectura intermedia y compare su veredicto con el del final.

**Errores frecuentes:**

- Creer que usar Parquet garantiza ACID.
- Creer que un cambio de dos archivos es atómico porque ambos son Parquet.

**Evidencia:** `parquet:footer`, `parquet:groups`

**Oculta bajo el candado:** `formats:result`, `narrative:result`, `narrative:metrics`, `history:results`, `metrics:query`, `code:active`, `inspector:step`, `chapter:conclusion`, `chapter:limitations`

### q6-5

**Objetivo:** Contrastar la publicación en un solo commit con los archivos sueltos del Lake.

**Contexto:** Los archivos candidatos existen en el almacén, pero ninguna versión los incluye todavía.

**Pregunta:** Con el mismo cambio publicado por el formato de tabla, ¿qué total ve el lector mientras se escriben los archivos y tras el commit?

**Respuesta:** Durante la escritura suma 710.000 (la versión anterior, equivalente al oráculo); tras el commit suma 1.784.999. Nunca se ve un valor intermedio porque el puntero de versión se intercambia una sola vez.

**Por qué:** Qué archivos forman la tabla y cuándo un cambio es visible lo decide el formato de tabla con su commit atómico, no el formato del archivo.

**Cómo comprobarlo:** Elija la variante de contraste (Lakehouse) y compare la lectura durante la escritura con la lectura tras el commit.

**Errores frecuentes:**

- Creer que el formato de tabla reemplaza al formato de archivo.
- Creer que los archivos candidatos ya forman parte de la tabla.

**Evidencia:** `parquet:footer`, `parquet:groups`

**Oculta bajo el candado:** `formats:result`, `narrative:result`, `narrative:metrics`, `history:results`, `metrics:query`, `code:active`, `inspector:step`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 7 · Particionamiento

### q7-1

**Objetivo:** Cuantificar el efecto de la poda por partición sobre una consulta que filtra por la clave de partición.

**Contexto:** La consulta filtra por mes; la mitad de las carpetas corresponde a otro mes.

**Pregunta:** Con la partición por mes, ¿cuántos archivos abre la consulta filtrada por mes y cuántos se descartan mirando solo la ruta? ¿Y sin ninguna optimización?

**Respuesta:** Abre 3 de 6 archivos y descarta 3 por la ruta (160 bytes SIMULADOS). Sin optimizaciones abre 6 de 6 y lee 816 bytes SIMULADOS; el resultado es el mismo (equivalente al oráculo).

**Por qué:** La clave de partición está en la ruta: el motor decide qué carpetas descartar sin abrir ningún archivo, y por eso baja lo que se abre pero no el resultado.

**Cómo comprobarlo:** Elija la variante «Partición por mes» y compare las decisiones por archivo de la consulta con y sin optimizaciones.

**Errores frecuentes:**

- Creer que la poda por partición cambia el resultado.
- Creer que sin optimizaciones el motor solo abre los archivos necesarios.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q7-2

**Objetivo:** Entender que la partición solo sirve a las consultas que filtran por su clave.

**Contexto:** La consulta por ciudad no filtra por mes; las carpetas se llaman mes=…

**Pregunta:** Con la misma partición por mes, ¿ayuda la poda por partición a la consulta filtrada por ciudad?

**Respuesta:** No: abre 6 de 6 archivos, 0 descartados por la ruta, y lee 512 bytes SIMULADOS. El resultado es correcto (equivalente al oráculo); la partición simplemente no tiene nada que podar para esa consulta.

**Por qué:** La ruta solo informa de la clave de partición; para otro atributo el motor tiene que abrir los archivos (y quizá descartar grupos por estadísticas).

**Cómo comprobarlo:** En la variante «Partición por mes», avance hasta la consulta filtrada por ciudad y mire cuántos archivos descarta la partición.

**Errores frecuentes:**

- Creer que cualquier partición acelera cualquier consulta.
- Creer que una consulta que no se beneficia devuelve un resultado distinto.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q7-3

**Objetivo:** Ver que la clave de partición se elige según cómo se consulta, no por costumbre.

**Contexto:** Los mismos datos y las mismas dos consultas, con otra clave.

**Pregunta:** Si la partición es por ciudad, ¿qué consulta se beneficia ahora y cuántos archivos abre?

**Respuesta:** La consulta por ciudad abre 2 de 6 archivos (4 descartados por la ruta, 128 bytes SIMULADOS) y la consulta por mes abre 6 de 6 (0 descartados). Los resultados son idénticos a los de la partición por mes.

**Por qué:** Cada clave de partición beneficia a las consultas que filtran por ella; las demás pagan lo mismo que sin partición.

**Cómo comprobarlo:** Cambie a «Partición por ciudad» y compare los archivos abiertos de la consulta por ciudad y de la consulta por mes.

**Errores frecuentes:**

- Creer que existe una clave de partición ideal independiente de las consultas.
- Creer que cambiar la clave cambia los datos.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q7-4

**Objetivo:** Detectar la explosión de particiones por alta cardinalidad y relacionarla con los archivos pequeños.

**Contexto:** El atributo toma un valor distinto en cada fila.

**Pregunta:** Si se particiona por un atributo casi único, ¿cuántas carpetas y archivos hay, cuántos son pequeños y se pierde alguna fila?

**Respuesta:** Hay 24 carpetas y 24 archivos, 24 de ellos pequeños; se cargaron 24 filas: no se pierde ninguna. Explosión detectada: hay 24 particiones (> 6).

**Por qué:** Particionar no pierde ni duplica filas (cada una cae en una carpeta), pero con un valor por fila cada carpeta tiene un archivo de una fila y los metadatos pesan más que los datos.

**Cómo comprobarlo:** Elija «Partición por un atributo casi único», avance hasta el paso de métricas de partición y mire el árbol de carpetas.

**Errores frecuentes:**

- Creer que más particiones siempre significa más poda.
- Creer que una explosión de particiones pierde filas.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:objects`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

### q7-5

**Objetivo:** Mostrar que el costo de una mala clave está en los archivos abiertos, no en el resultado.

**Contexto:** Ninguna de las dos consultas filtra por el atributo casi único.

**Pregunta:** Con la partición casi única, ¿cuántos archivos abre la consulta filtrada por mes y qué resultado devuelve respecto de la partición por mes?

**Respuesta:** Abre 24 de 24 archivos y lee 840 bytes SIMULADOS (con la partición por mes eran 3 de 6 y 160). El resultado es el mismo (sin valor (no hay filas que sumar) en el total mostrado) y el veredicto es equivalente al oráculo.

**Por qué:** Con una carpeta por fila ninguna consulta puede descartar carpetas útiles y cada archivo cuesta una apertura: es más caro que no particionar.

**Cómo comprobarlo:** En la variante de error, avance hasta las consultas y compare la decisión por archivo con la de «Partición por mes».

**Errores frecuentes:**

- Creer que una mala partición produce resultados incorrectos.
- Creer que los archivos pequeños no cuestan nada porque tienen pocas filas.

**Evidencia:** `storage:tree`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `storage:decisions`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 8 · Catálogos y metadatos

### q8-1

**Objetivo:** Reconocer el contenido de una entrada de catálogo técnico y distinguirla de los metadatos de tabla.

**Contexto:** La tabla tiene dos archivos de datos en su versión 1; el catálogo guarda una copia de lo que sabe en el momento de registrar.

**Pregunta:** Tras registrar la tabla en el catálogo, ¿qué versión conoce el catálogo, cuántos archivos activos tiene registrados y quiénes son su propietario y su administrador?

**Respuesta:** El catálogo conoce la versión 2 tras el último registro (la entrada final muestra la versión 2 con 3 archivos), con propietario «Data Owner · Ventas» y administrador «Data Steward · Comercial».

**Por qué:** El catálogo técnico apunta a la tabla y guarda quién responde por ella; los esquemas y el manifiesto con estadísticas son metadatos de tabla y viven con ella.

**Cómo comprobarlo:** Elija la variante «Catálogo técnico», avance hasta después de registrar y lea la entrada del catálogo.

**Errores frecuentes:**

- Creer que el catálogo contiene los datos de la tabla.
- Creer que el catálogo y los metadatos de tabla son lo mismo.

**Evidencia:** `meta:schema`, `meta:manifest`

**Oculta bajo el candado:** `meta:catalog`, `code:active`, `narrative:result`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q8-2

**Objetivo:** Reconocer que el catálogo técnico puede quedar atrás de la tabla y que la detección es una inspección, no un efecto automático.

**Contexto:** La tabla pasó de la versión 1 a la 2; el catálogo solo se actualiza cuando alguien registra.

**Pregunta:** Después de un segundo commit que nadie registró, ¿qué informa la inspección del catálogo?

**Respuesta:** Informa: «el catálogo conoce la versión 1 y la vigente es 2». El catálogo está desactualizado hasta que alguien vuelve a registrar la tabla.

**Por qué:** Los metadatos de tabla y el catálogo evolucionan por separado: el commit actualiza la tabla, no el catálogo.

**Cómo comprobarlo:** Avance hasta la inspección posterior al segundo commit y lea el resultado de la inspección.

**Errores frecuentes:**

- Creer que el catálogo se actualiza solo en cada commit.
- Creer que un catálogo desactualizado corrompe los datos (solo apunta a una versión anterior).

**Evidencia:** `meta:schema`, `meta:versions`

**Oculta bajo el candado:** `meta:findings`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q8-3

**Objetivo:** Desmontar «renombrar exige reescribir»: con identificador de campo es un cambio de metadatos.

**Contexto:** El esquema asocia nombres a identificadores; los archivos guardan los datos con el identificador.

**Pregunta:** En el Lakehouse, al renombrar importe→monto, ¿cuántos archivos de datos se escriben y qué devuelve la consulta por el nombre nuevo?

**Respuesta:** Se escriben 0 archivos de datos (solo se publica una versión nueva con el esquema 1). La consulta por «monto» suma 280.000 y es equivalente al oráculo.

**Por qué:** El nombre es una etiqueta del esquema; el identificador de campo es lo que encuentra la columna en cada archivo.

**Cómo comprobarlo:** Elija la variante «Renombrar con identificador de campo», avance hasta el final y compare el esquema 1 con el 2.

**Errores frecuentes:**

- Creer que cambiar un nombre exige reescribir toda la tabla.
- Creer que el identificador de campo cambia al renombrar.

**Evidencia:** `meta:schema`, `meta:manifest`

**Oculta bajo el candado:** `meta:evolution`, `meta:reads`, `meta:catalog`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `metrics:storage`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q8-4

**Objetivo:** Mostrar que un esquema por nombre se rompe cuando el nombre cambia y el archivo no tiene identificador de campo.

**Contexto:** Los archivos CSV conservan en su encabezado el nombre antiguo; no hay identificador que lo relacione con el nuevo.

**Pregunta:** En el Lake con archivos CSV, si el esquema de lectura pasa a llamarse «monto», ¿qué devuelve la consulta y qué dice el oráculo?

**Respuesta:** La consulta por «monto» da no disponible (no encuentra la columna) y es DIVERGENTE del oráculo; el renombrado no reescribió archivos (0) y por eso los datos siguen bajo el nombre antiguo.

**Por qué:** Leer por nombre depende de que el nombre no cambie; sin identificador de campo, un renombrado es un cambio incompatible para los archivos antiguos.

**Cómo comprobarlo:** Elija la variante «Renombrar en CSV sin identificador», avance hasta la última consulta y mire su resultado y su veredicto.

**Errores frecuentes:**

- Creer que un Lake «se adapta» a cualquier cambio de nombre.
- Creer que un resultado nulo es lo mismo que un resultado correcto sin filas.

**Evidencia:** `meta:schema`

**Oculta bajo el candado:** `meta:evolution`, `meta:reads`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q8-5

**Objetivo:** Distinguir catálogo técnico de gobernanza: registrar responsables no decide ni hace cumplir políticas.

**Contexto:** El catálogo guardó el propietario y el administrador, y aun así quedó atrás de la tabla tras un commit.

**Pregunta:** Si el catálogo registra un propietario y un administrador de la tabla, ¿queda la tabla gobernada? ¿Qué muestra la ejecución?

**Respuesta:** No. El catálogo guardó propietario «Data Owner · Ventas» y administrador «Data Steward · Comercial», y aun así «el catálogo conoce la versión 1 y la vigente es 2»: nada obligó a registrar la versión nueva. Una política (quién actualiza, cada cuánto, con qué revisión) es gobernanza y no sale del catálogo.

**Por qué:** El catálogo técnico guarda y expone información; la gobernanza son políticas, responsabilidades y controles que alguien define y hace cumplir.

**Cómo comprobarlo:** Con la variante «Catálogo técnico», compare la entrada registrada con la inspección posterior al segundo commit.

**Errores frecuentes:**

- Creer que tener catálogo equivale a gobernar los datos.
- Creer que el propietario registrado actualiza solo el catálogo.

**Evidencia:** `meta:schema`, `meta:versions`

**Oculta bajo el candado:** `meta:catalog`, `meta:findings`, `code:active`, `narrative:result`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 9 · Consultas y optimización

### q9-1

**Objetivo:** Cuantificar el efecto de la poda de particiones (la partición está en la ruta).

**Contexto:** La consulta filtra mes = 2026-12; la mitad de los archivos está en la partición de noviembre.

**Pregunta:** Q-S2 en el Lake con Parquet: sin ninguna optimización y con poda de particiones, ¿cuántos archivos se abren, cuántos grupos se leen y cuántos bytes simulados se leen en cada caso?

**Respuesta:** Sin optimización: 6 archivos abiertos, 12 grupos leídos, 4 columnas, 24 filas examinadas, 816 bytes simulados. Con poda de particiones: 3 archivos abiertos, 6 grupos leídos, 4 columnas, 12 filas examinadas, 408 bytes simulados. La poda descarta archivos por la ruta, sin abrirlos; el resultado es el mismo (Bogotá 120.000, Cali 200.000, Medellín 150.000).

**Por qué:** La partición está en la ruta, no en el archivo: el motor descarta carpetas enteras antes de abrir nada.

**Cómo comprobarlo:** Elija la variante «Estadísticas completas», perfil Lake y formato Parquet, y alterne «sin optimización» y «poda de particiones» mirando los contadores del operador OpenFile y Scan.

**Errores frecuentes:**

- Creer que la poda de particiones usa estadísticas del archivo.
- Creer que podar cambia el resultado.

**Evidencia:** `plan:operators`

**Oculta bajo el candado:** `code:active`, `plan:counters`, `plan:totals`, `pruning:funnel`, `pruning:cards`, `pruning:files`, `metrics:query`, `narrative:result`, `narrative:metrics`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-2

**Objetivo:** Explicar por qué la proyección solo ahorra bytes en formatos columnares.

**Contexto:** La consulta usa mes, ciudad e importe; el archivo tiene txn, ciudad, importe y fecha.

**Pregunta:** Al añadir la poda de proyección en Parquet, ¿cuántas columnas se leen y cuántos bytes simulados? ¿Qué pasa con el mismo plan en CSV?

**Respuesta:** En Parquet: 3 archivos abiertos, 6 grupos leídos, 2 columnas, 12 filas examinadas, 288 bytes simulados (de 4 columnas del archivo se leen 2). En CSV: 3 archivos abiertos, 3 grupos leídos, 4 columnas, 12 filas examinadas, 312 bytes simulados (los mismos bytes que solo con poda de particiones, 312 bytes simulados), porque el formato es orientado a filas y se lee la fila entera; el motor informa que ignora la optimización.

**Por qué:** Leer menos columnas solo reduce bytes si el formato las guarda por separado; CSV no tiene columnas ni estadísticas independientes.

**Cómo comprobarlo:** Alterne Parquet y CSV con «poda de proyección» y compare las columnas leídas, los bytes y las optimizaciones no aplicables.

**Errores frecuentes:**

- Creer que cualquier formato se beneficia de leer menos columnas.
- Creer que CSV y Parquet son equivalentes salvo por el tamaño.

**Evidencia:** `plan:operators`

**Oculta bajo el candado:** `code:active`, `plan:counters`, `plan:totals`, `pruning:funnel`, `pruning:cards`, `pruning:files`, `query:ignored`, `metrics:query`, `narrative:result`, `narrative:metrics`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-3

**Objetivo:** Distinguir estadísticas de metadatos de tabla (no abren el archivo) de estadísticas del pie (hay que abrirlo).

**Contexto:** F5 no puede contener importes ≥ 100.000 (máximo 90.000) y está en la partición pedida.

**Pregunta:** Con descarte por estadísticas completas, ¿abre menos archivos un Lakehouse que un Lake con Parquet? ¿Por qué?

**Respuesta:** Sí. Lake: 3 archivos abiertos, 2 grupos leídos, 2 columnas, 4 filas examinadas, 160 bytes simulados (F5 se abre para leer su pie y se descarta). Lakehouse: 2 archivos abiertos, 2 grupos leídos, 2 columnas, 4 filas examinadas, 128 bytes simulados (el manifiesto descarta F5 sin abrirlo).

**Por qué:** Las estadísticas del manifiesto viajan en los metadatos de la tabla; las del pie viajan con el archivo y obligan a abrirlo para consultarlas.

**Cómo comprobarlo:** Con la optimización «descarte por estadísticas», alterne los perfiles Lake y Lakehouse y compare «archivos abiertos» y «pies leídos».

**Errores frecuentes:**

- Creer que el descarte por estadísticas nunca abre archivos.
- Creer que Lake y Lakehouse leen igual con el mismo formato.

**Evidencia:** `plan:operators`

**Oculta bajo el candado:** `code:active`, `plan:counters`, `plan:totals`, `pruning:funnel`, `pruning:cards`, `pruning:files`, `metrics:query`, `narrative:result`, `narrative:metrics`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-4

**Objetivo:** Reconocer el riesgo de confiar en una estadística que no describe la versión actual del archivo.

**Contexto:** F4 contiene un importe mayor que el máximo que declara su estadística de metadatos.

**Pregunta:** Si las estadísticas de F4 están desactualizadas (F4 se reescribió fuera del protocolo), ¿qué resultado devuelve la consulta con la política segura y con la política insegura?

**Respuesta:** Política segura: Bogotá 120.000, Cali 200.000, Medellín 150.000 (equivalente al oráculo; 1 estadística ignorada y el archivo se abre). Política insegura: Cali 200.000, Medellín 150.000 (DIVERGENTE: pérdida: falta ciudad=Bogotá).

**Por qué:** Una estadística solo es válida para la versión del archivo que describe; ignorar una estadística cuesta bytes, confiar en una vieja cuesta corrección, y el oráculo hace visible la diferencia.

**Cómo comprobarlo:** Elija las variantes «desactualizadas», perfil Lakehouse y optimización «todas», y compare el resultado y el veredicto del oráculo.

**Errores frecuentes:**

- Creer que una optimización «válida» nunca cambia el resultado, sin condiciones.
- Creer que el error sería silencioso: el oráculo lo marca.

**Evidencia:** `plan:operators`

**Oculta bajo el candado:** `code:active`, `plan:counters`, `plan:totals`, `pruning:funnel`, `pruning:cards`, `pruning:files`, `query:result`, `query:verdict`, `variant:note`, `metrics:query`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

### q9-5

**Objetivo:** Distinguir el predicate pushdown (evita entregar filas) de las podas (evitan leer).

**Contexto:** El filtro importe ≥ 100.000 puede evaluarse dentro del lector.

**Pregunta:** En el plan con todas las optimizaciones, ¿qué diferencia hay entre filas examinadas, filas tras pushdown y filas devueltas?

**Respuesta:** Con todas las optimizaciones el lector examina 4 filas y entrega 3 al operador superior; se devuelven 3 filas agrupadas. Sin pushdown el lector entrega las 4 examinadas y el operador Filter descarta las que no cumplen.

**Por qué:** Pushdown, partición, proyección y estadísticas son contadores distintos: las tres podas evitan leer; el pushdown evita entregar filas que el filtro descartaría.

**Cómo comprobarlo:** Mire el operador Scan con «descarte por estadísticas» (sin pushdown) y con «todas», y el operador Filter.

**Errores frecuentes:**

- Creer que el pushdown reduce los bytes leídos.
- Creer que filas examinadas y filas devueltas son lo mismo.

**Evidencia:** `plan:operators`

**Oculta bajo el candado:** `code:active`, `plan:counters`, `plan:totals`, `pruning:funnel`, `pruning:cards`, `pruning:files`, `metrics:query`, `narrative:result`, `narrative:metrics`, `inspector:step`, `history:results`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 10 · Transacciones

### q10-1

**Objetivo:** Distinguir «los archivos están en el almacén» de «la escritura está publicada»: solo la fase 4 publica.

**Contexto:** A inserta una venta; el lector R consulta el total con el oráculo como juez.

**Pregunta:** Mientras el escritor A ya escribió sus archivos candidatos y construyó su versión candidata pero todavía no hizo el CAS, ¿cuántos COP suma el lector R y qué versión sigue siendo la vigente?

**Respuesta:** Suma 280.000 COP (equivalente al oráculo) y sigue vigente la versión anterior: hay 1 archivo(s) candidato(s) en el almacén, pero ninguna versión los referencia. Tras el CAS suma 300.000 COP y la vigente es V2.

**Por qué:** Los archivos candidatos son visibles al listar pero no forman parte de la tabla hasta que el CAS intercambia el puntero; por eso el lector no cambia.

**Cómo comprobarlo:** Elija «Commit atómico», avance hasta la segunda consulta de R (con A en la fase 2) y compare con la consulta posterior al CAS.

**Errores frecuentes:**

- Creer que escribir los archivos publica la escritura.
- Creer que el lector ve una versión intermedia (a medias).

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q10-2

**Objetivo:** Aplicar la regla de atomicidad del commit: un fallo antes del CAS deja current intacto y los archivos escritos como huérfanos.

**Contexto:** La escritura de A se inyecta con un fallo antes del CAS.

**Pregunta:** Si la escritura falla después de dejar sus archivos y antes del CAS, ¿qué versión sigue vigente, cuántos archivos huérfanos quedan y cuánto suma el lector?

**Respuesta:** La vigente sigue siendo la misma de antes de empezar (el CAS no intercambió el puntero, motivo «failure-before-cas»), quedan 1 archivo(s) huérfano(s) y el lector suma 280.000 COP (equivalente al oráculo).

**Por qué:** La atomicidad está en el puntero: sin CAS no hay versión nueva; los archivos que no referencia ninguna versión son huérfanos, no parte de la tabla.

**Cómo comprobarlo:** Elija «Fallo antes del commit», avance hasta el CAS fallido y lea el estado de los archivos y la consulta posterior del lector.

**Errores frecuentes:**

- Creer que un fallo deja la tabla a medias o corrupta.
- Creer que los archivos escritos desaparecen solos.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q10-3

**Objetivo:** Comprobar que reintentar publica una versión nueva pero no limpia los archivos del intento fallido.

**Contexto:** El reintento es una escritura nueva que parte de la versión vigente.

**Pregunta:** Después de reintentar la misma escritura con éxito, ¿cuántos archivos huérfanos hay y cuál es la versión vigente?

**Respuesta:** Quedan 1 archivo(s) huérfano(s) del primer intento y la vigente es V2; el lector suma 300.000 COP (equivalente al oráculo). El reintento publicó con su propio CAS.

**Por qué:** Reintentar escribe archivos nuevos y publica con otro CAS; los huérfanos del intento fallido solo desaparecen con una limpieza explícita con umbral de antigüedad.

**Cómo comprobarlo:** En «Fallo antes del commit» avance hasta el final y compare los archivos y las versiones antes y después del reintento.

**Errores frecuentes:**

- Creer que el reintento reutiliza los archivos del primer intento.
- Creer que la limpieza de huérfanos es automática.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q10-4

**Objetivo:** Explicar el aislamiento por snapshot: un lector conserva la versión con la que empezó.

**Contexto:** R consulta con la versión fijada; R2 empieza después del commit de A.

**Pregunta:** El lector R fijó su snapshot antes de que A publicara. Después del commit de A, ¿cuánto suma R con su snapshot y cuánto suma un lector que empieza ahora?

**Respuesta:** R suma 280.000 COP (equivalente al oráculo) con su snapshot V1, igual que mientras A escribía (280.000 COP); R2 suma 300.000 COP en la versión V2.

**Por qué:** La versión se fija al empezar: las publicaciones posteriores no cambian lo que lee quien ya empezó, y quien empieza después ve la versión vigente.

**Cómo comprobarlo:** Elija «Lector concurrente» y compare las tres lecturas de la tabla de lecturas.

**Errores frecuentes:**

- Creer que un lector ve siempre lo último publicado.
- Creer que un escritor bloquea a los lectores.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q10-5

**Objetivo:** Reconocer que las invariantes de esquema se validan antes de escribir y que un rechazo no deja rastro en el almacén.

**Contexto:** Un escritor pide cambiar el tipo; otro pide añadir una columna opcional.

**Pregunta:** ¿Qué ocurre con un cambio de tipo de texto a número en la columna «cliente»: se publica una versión, cuántos archivos candidatos deja y qué dice el motor?

**Respuesta:** No se publica nada y no se escribe ningún archivo (0 huérfanos): el motor lo rechaza con el motivo «schema-incompatible» y el lector sigue sumando 280.000 COP. El cambio compatible sí se publica (confirmado) y el esquema vigente pasa a 1.

**Por qué:** La validación del esquema ocurre al planificar la escritura, antes de tocar el almacén; por eso el rechazo no deja candidatos y nunca llega al CAS.

**Cómo comprobarlo:** Elija «Esquema incompatible», avance hasta el rechazo y luego hasta la publicación del cambio compatible.

**Errores frecuentes:**

- Creer que el rechazo deja archivos huérfanos.
- Creer que cualquier cambio de tipo es compatible.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 11 · Concurrencia

### q11-1

**Objetivo:** Reconocer que abort rechaza por la versión base cambiada aunque no haya conflicto lógico.

**Contexto:** A actualiza T001 y B actualiza T003; A publica primero.

**Pregunta:** Con claves disjuntas y política abort, ¿B publica? ¿Qué motivo informa el motor y cuántos COP suma el lector final?

**Respuesta:** B abortó (motivo «conflict»; conflicto: ninguna (la base cambió, pero nada colisiona)). La vigente es V2 y el lector final suma 290.000 COP (equivalente al oráculo).

**Por qué:** La política abort no revalida: la base cambió y eso basta; la escritura de B se pierde aunque no colisionara con A.

**Cómo comprobarlo:** Elija «Abort con claves disjuntas» y lea el resultado de B y el conflicto-check.

**Errores frecuentes:**

- Creer que abort solo aborta ante conflictos reales.
- Creer que B publica porque toca otra clave.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q11-2

**Objetivo:** Comprobar que retry revalida contra la versión nueva y publica si no hay conflicto.

**Contexto:** A actualiza T001 y B actualiza T003; B reintenta.

**Pregunta:** Con las mismas escrituras y política retry, ¿cuántos reintentos hace B y cuánto suma el lector final?

**Respuesta:** B publicó con 1 reintento(s); la vigente es V3 y el lector final suma 295.000 COP (equivalente al oráculo), frente a 290.000 COP con abort.

**Por qué:** El reintento rehace la preparación sobre la versión nueva y publica con otro CAS; ambas actualizaciones quedan en la tabla.

**Cómo comprobarlo:** Elija «Retry con claves disjuntas» y compare con la variante abort.

**Errores frecuentes:**

- Creer que retry repite la escritura sin revalidar.
- Creer que el reintento no deja archivos huérfanos del primer intento.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q11-3

**Objetivo:** Contrastar el extremo conservador: aborta ante cualquier cambio concurrente.

**Contexto:** Mismas escrituras disjuntas con fail-on-any.

**Pregunta:** Con fail-on-any, ¿qué conflicto informa el motor y cuántos abortos hay frente a las otras dos políticas?

**Respuesta:** B abortó (conflict): cambio concurrente (2 ≠ 1); fail-on-any aborta ante cualquier cambio. Abortos de escritores: 1 (abort: 1, retry: 0). El lector final suma 290.000 COP (equivalente al oráculo).

**Por qué:** fail-on-any no mira qué tocó cada escritura: cualquier versión intermedia basta para abortar, por eso ve conflictos donde otras políticas no.

**Cómo comprobarlo:** Elija «Fail-on-any con claves disjuntas» y compare el detalle del aborto con el de abort.

**Errores frecuentes:**

- Creer que fail-on-any coincide con abort.
- Creer que fail-on-any publica si no hay solape.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q11-4

**Objetivo:** Distinguir un conflicto real (misma clave) de uno que se resuelve reintentando.

**Contexto:** Ambos actualizan T001; B reintenta.

**Pregunta:** Si A y B actualizan T001 con política retry, ¿publica B? ¿Qué clave y qué archivo entran en conflicto?

**Respuesta:** B abortó; conflicto: clave ["T001"]; archivo fact_ventas/data/f00001.parquet. Reintentos: 0. La vigente es V2 y el lector final suma 290.000 COP (equivalente al oráculo).

**Por qué:** Reintentar solo revalida: si la misma clave cambió, el conflicto persiste y la escritura se pierde; la aplicación debe releer y decidir.

**Cómo comprobarlo:** Elija «Retry con la misma clave» y lea el detalle del conflicto de B.

**Errores frecuentes:**

- Creer que retry resuelve cualquier conflicto.
- Creer que gana la última escritura.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q11-5

**Objetivo:** Entender que en Copy-on-Write el conflicto puede ser por archivo aunque las claves difieran.

**Contexto:** Las dos claves viven en el mismo archivo de datos.

**Pregunta:** A actualiza T001 y B actualiza T002, claves distintas del mismo archivo. ¿Hay conflicto y de qué tipo?

**Respuesta:** B abortó; conflicto: archivo fact_ventas/data/f00001.parquet. La vigente es V2 y el lector final suma 290.000 COP (equivalente al oráculo).

**Por qué:** Al reescribir el archivo completo, ambas escrituras reemplazan el mismo archivo: solo una puede hacerlo sobre la misma base.

**Cómo comprobarlo:** Elija «Retry con claves distintas en el mismo archivo» y lea el conflicto.

**Errores frecuentes:**

- Creer que claves distintas implican escrituras independientes.
- Creer que retry ayuda cuando el conflicto es por archivo.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q11-6

**Objetivo:** Reconocer que el reintento revalida invariantes y que dos appends de la misma clave no son independientes.

**Contexto:** A inserta T008 y B inserta también T008.

**Pregunta:** Dos escritores insertan T008 con política retry. ¿Publica B y qué motivo da el motor?

**Respuesta:** B abortó (invariant): revalidación tras el rebase: clave duplicada ["T008"]. La vigente es V2 y el lector final suma 300.000 COP (equivalente al oráculo).

**Por qué:** El append no choca por archivo ni por clave existente al planificar, pero al reintentar la clave ya existe y la invariante de unicidad lo impide.

**Cómo comprobarlo:** Elija «Retry con dos inserciones de la misma clave» y lea el motivo del aborto.

**Errores frecuentes:**

- Creer que un append nunca entra en conflicto.
- Creer que la clave duplicada se acepta con la última escritura.

**Evidencia:** `tx:boundary`, `tx:actors`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `tx:outcomes`, `tx:current`, `tx:files`, `tx:reads`, `metrics:tx`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 12 · Versionado y time travel

### q12-1

**Objetivo:** Comprobar que una consulta con versión lee el snapshot que fija, no el estado vigente, y que leerlo no mueve el puntero.

**Contexto:** La tabla pasó por V1 (carga) y V2..V5 (E1..E4 de S1); cada consulta del escenario fija una versión distinta.

**Pregunta:** Tras publicar cinco versiones, ¿qué total devuelve la consulta que fija la versión 2 y cuál la que fija la versión 4? ¿Cambia con ellas la versión vigente?

**Respuesta:** La versión 2 devuelve 300.000 COP y la versión 4 240.000 COP, ambas equivalentes al oráculo. La vigente sigue siendo V5: leer una versión anterior no la cambia.

**Por qué:** Cada versión es una instantánea inmutable con su propio manifiesto; el planificador resuelve la versión pedida antes de leer archivos.

**Cómo comprobarlo:** Elija «Leer cada versión de la tabla» y avance hasta las lecturas; compare la columna «Pidió» con «Leyó».

**Errores frecuentes:**

- Creer que una consulta siempre lee el estado vigente.
- Creer que leer una versión anterior la «restaura» o mueve el puntero.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `chapter:conclusion`, `chapter:limitations`

### q12-2

**Objetivo:** Entender que las versiones comparten archivos inmutables y que solo se escriben los que cambian.

**Contexto:** El último cambio (E4) actualizó una fila e insertó otra con escritura copia al escribir.

**Pregunta:** Mire el manifiesto de la versión 4 y el de la versión 5: ¿cuántos archivos referencia cada una y cuántos comparten?

**Respuesta:** La versión 4 referencia 4 archivos y la 5 4; 3 son comunes a ambas. Solo se escribió lo que cambió; el resto se reutiliza.

**Por qué:** Los archivos son inmutables: una versión nueva reutiliza los que no cambian y añade o retira referencias en el manifiesto, por eso conservar versiones cuesta menos que copiar la tabla.

**Cómo comprobarlo:** Con la variante de lectura, observe la matriz «Manifiesto de cada versión» en las columnas V4 y V5.

**Errores frecuentes:**

- Creer que cada versión es una copia completa de la tabla.
- Creer que un cambio modifica el archivo existente.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `snap:manifest`, `snap:files`, `narrative:result`, `narrative:metrics`, `inspector:step`, `history:results`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q12-3

**Objetivo:** Distinguir el rollback (publicar una versión nueva con un manifiesto anterior) de borrar historial.

**Contexto:** El último cambio se consideró un error y se decidió restaurar el manifiesto de la versión 4.

**Pregunta:** Tras restaurar una versión anterior, ¿qué total devuelve la vigente, sigue siendo legible la versión 5 y qué versión nueva se creó (número y padre)?

**Respuesta:** La vigente pasa de 290.000 a 240.000 COP y la versión 5 sigue devolviendo 290.000 COP. Se creó V6 con padre V5 y el manifiesto de V4.

**Por qué:** El rollback es una publicación más (cambia el puntero hacia una versión nueva): nada se borra, el cambio «erróneo» sigue consultable y auditable.

**Cómo comprobarlo:** Elija «Deshacer un cambio publicando una versión nueva» y compare la línea de versiones y las lecturas antes y después.

**Errores frecuentes:**

- Creer que el rollback elimina las versiones posteriores a la restaurada.
- Creer que el rollback reutiliza el número de la versión restaurada.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `snap:timeline`, `snap:manifest`, `chapter:conclusion`, `chapter:limitations`

### q12-4

**Objetivo:** Entender que la retención acota el time travel y que la limpieza solo elimina archivos que ninguna versión retenida referencia.

**Contexto:** Se expiran las versiones anteriores a la ventana y después se eliminan los archivos de las expiradas.

**Pregunta:** Con una ventana que conserva solo las dos últimas versiones, ¿qué devuelve la consulta a la versión 2 y cuántos archivos elimina la limpieza?

**Respuesta:** La lectura de V2 pasa de 300.000 COP a «no disponible» (fact_ventas@2: la versión expiró por retención; no se devuelve el estado vigente ni cero): no es cero ni el estado vigente. Expiraron V0, V1, V2, V3 y quedaron V4 y V5. La limpieza eliminó 2 archivos y conservó 3 porque una versión retenida los referencia; V4 sigue dando 240.000 COP y la vigente 290.000 COP.

**Por qué:** Expirar solo toca metadatos y limpiar solo borra lo que nadie retenido necesita: así se acota el historial sin romper las versiones que se conservan.

**Cómo comprobarlo:** Elija «Expirar versiones y limpiar archivos» y avance hasta las lecturas posteriores a la expiración y a la limpieza.

**Errores frecuentes:**

- Creer que una versión expirada devuelve el estado vigente.
- Creer que «no disponible» es lo mismo que cero filas.
- Creer que expirar borra al instante todos sus archivos.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `snap:timeline`, `snap:files`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q12-5

**Objetivo:** Aceptar que time travel no es una copia de seguridad: las versiones viven en el mismo almacén que los datos.

**Contexto:** Después de limpiar, un incidente simulado destruye el almacén de la tabla.

**Pregunta:** Si el almacén se pierde, ¿qué devuelve la consulta a la versión 5 y qué quedó de las versiones retenidas?

**Respuesta:** La versión 5 queda «no disponible» (fact_ventas@5: el almacén se perdió: no hay archivos que leer); se perdieron 5 archivos y las 2 versiones que seguían retenidas.

**Por qué:** Retener versiones protege contra errores lógicos (un cambio malo), no contra la pérdida del medio: para eso hace falta una copia en otra ubicación.

**Cómo comprobarlo:** En la variante de retención, avance hasta el paso final y compare la línea de versiones con la lectura de la versión 5.

**Errores frecuentes:**

- Creer que time travel sirve de copia de seguridad.
- Creer que los metadatos sobreviven aunque se pierdan los archivos.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `snap:timeline`, `snap:files`, `metrics:storage`, `chapter:conclusion`, `chapter:limitations`

### q12-6

**Objetivo:** Comprobar que una versión anterior se lee con el esquema con que se escribió y que una columna añadida es nula en las filas antiguas.

**Contexto:** La tabla pasó por tres esquemas: el original, el del renombrado y el de la columna nueva.

**Pregunta:** Después de renombrar «importe» a «monto» y añadir la columna «canal», ¿qué devuelve la lectura de la versión 1 por «importe» y por «monto»? ¿Y la vigente por canal?

**Respuesta:** Por «importe» suma 280.000 COP (equivalente al oráculo); por «monto» falla: consulta inválida: aggregates[0]: la columna «monto» no existe. La vigente por canal da web 20.000 y sin canal (nulo) 280.000.

**Por qué:** El esquema forma parte de cada versión: el identificador de campo enlaza los nombres antiguos y nuevos, pero una versión sigue exponiendo el nombre que tenía.

**Cómo comprobarlo:** Elija «Leer una versión anterior con su esquema» y compare las lecturas de la versión 1 con la de la versión vigente.

**Errores frecuentes:**

- Creer que el nombre nuevo se aplica a todas las versiones.
- Creer que una columna añadida reescribe los archivos antiguos con valores.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `chapter:conclusion`, `chapter:limitations`

### q12-7

**Objetivo:** Reconocer que el historial de versiones lo aporta el formato de tabla, no el almacenamiento.

**Contexto:** La carpeta recibió una carga y dos trabajos de escritura que reescribieron archivos.

**Pregunta:** En un Lake sin formato de tabla, ¿qué devuelve la lectura de la «versión 1» y por qué no puede devolver el estado anterior?

**Respuesta:** No está disponible (el perfil Lake no conserva historial de versiones: no se puede leer la versión 1 (ni se devuelve el estado vigente)); no devuelve el estado vigente (315.000 COP) ni cero. Sin versiones ni manifiestos, lo anterior ya no existe.

**Por qué:** Un almacén de objetos guarda archivos; las versiones, el puntero y el historial son metadatos de un formato de tabla.

**Cómo comprobarlo:** Elija «Intentar leer una versión anterior en un Lake» y avance hasta la última consulta.

**Errores frecuentes:**

- Creer que el almacenamiento de objetos conserva versiones de las tablas.
- Creer que el Lake devuelve el estado vigente cuando se le pide una versión.

**Evidencia:** `snap:schema`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `snap:reads`, `snap:timeline`, `metrics:tx`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 13 · Escrituras y compactación

### q13-1

**Objetivo:** Reconocer que un overwrite de partición reemplaza solo los archivos de esa partición y que el resultado lógico sigue siendo el que el oráculo reconstruye.

**Contexto:** La tabla está particionada por fecha; la partición sobrescrita tenía una venta y las demás no se tocan.

**Pregunta:** En la variante «Estrategias de escritura», la cuarta escritura sobrescribe solo la partición fecha=2026-12-03. ¿Cuántos archivos quita y cuántos añade esa escritura, y qué total devuelve después la consulta según el oráculo?

**Respuesta:** Quita 1 archivo y añade 1 archivo (versión 4); las otras particiones conservan sus archivos. La consulta devuelve 360.000 COP, equivalente al oráculo.

**Por qué:** Overwrite de partición es una escritura acotada: reemplaza los archivos de su partición y nada más; por eso no pierde ni duplica filas del resto de la tabla.

**Cómo comprobarlo:** Reproduzca hasta la cuarta escritura, lea la tabla de operaciones y compare con la lista de archivos de la tabla.

**Errores frecuentes:**

- Creer que un overwrite siempre reemplaza toda la tabla.
- Creer que sobrescribir una partición borra los archivos de las demás.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

### q13-2

**Objetivo:** Comprobar que el merge (upsert por clave) no duplica efectos monetarios aunque escriba archivos nuevos.

**Contexto:** El merge actualiza el importe de una venta que ya existía e inserta otra clave nueva.

**Pregunta:** Después del merge (actualiza una venta existente e inserta una nueva), ¿qué total devuelve la consulta y qué dice el oráculo? ¿Se duplicó algún efecto?

**Respuesta:** El total es 355.000 COP, equivalente al oráculo: la venta actualizada cuenta una sola vez (con su importe nuevo) y la insertada se suma. Ningún efecto se duplicó aunque el motor escribió 3 archivos y retiró 1 archivo.

**Por qué:** La estrategia decide qué archivos se escriben; el conjunto lógico lo define la clave, y por eso el oráculo, que no mira archivos, coincide.

**Cómo comprobarlo:** Reproduzca hasta la consulta posterior al merge y compare el resultado con la consulta anterior.

**Errores frecuentes:**

- Creer que actualizar una fila suma el importe nuevo al viejo.
- Creer que el merge y el append producen el mismo resultado cuando la clave ya existe.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

### q13-3

**Objetivo:** Ver dónde paga cada estrategia el trabajo: Copy-on-Write al escribir, Merge-on-Read al leer, con el mismo resultado.

**Contexto:** Las tres tablas parten de los mismos datos y reciben el mismo UPDATE y el mismo DELETE.

**Pregunta:** Con el mismo UPDATE en las tres tablas, ¿cuántos bytes SIMULADOS escribe Copy-on-Write y cuántos Merge-on-Read por posición? ¿Cuántos archivos de borrado lee la consulta posterior al DELETE en cada una y qué total devuelven?

**Respuesta:** Copy-on-Write escribe 116 bytes y Merge-on-Read por posición 104 (igualdad de clave: 98). Tras el DELETE, la consulta lee 0 archivos de borrado en Copy-on-Write y 2 en Merge-on-Read por posición (2 activos). El total es el mismo en las tres: 240.000 COP, equivalente al oráculo.

**Por qué:** Merge-on-Read evita reescribir los archivos de datos, pero obliga a cada consulta a combinar los archivos de borrado; Copy-on-Write hace lo contrario. El resultado lógico no depende de la estrategia.

**Cómo comprobarlo:** Elija la variante de Copy-on-Write frente a Merge-on-Read y lea la tabla de comparación al final.

**Errores frecuentes:**

- Creer que Merge-on-Read es siempre más barato.
- Creer que Copy-on-Write produce un resultado distinto al de Merge-on-Read.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

### q13-4

**Objetivo:** Medir el efecto de la compactación en archivos abiertos y confirmar que conserva el conjunto lógico y la versión anterior.

**Contexto:** Cinco appends de una fila dejaron archivos diminutos; la compactación los reescribe en una versión nueva.

**Pregunta:** La tabla de la variante «Archivos pequeños y compactación» tiene seis archivos activos. ¿Cuántos archivos abre la consulta antes y después de compactar, qué total devuelve y puede consultarse todavía la versión anterior?

**Respuesta:** Antes abre 6 archivos y después 1 archivo; el total es 405.000 COP en ambos casos (equivalente al oráculo). La versión anterior se sigue leyendo (405.000 COP, 6 archivos abiertos) porque sus archivos siguen referenciados (6 retenidos).

**Por qué:** La compactación solo cambia qué archivos materializan las mismas filas: el resultado no cambia, y los archivos que reemplazó se conservan mientras alguna versión retenida los referencie.

**Cómo comprobarlo:** Reproduzca las cinco consultas de la variante y compare las filas de la tabla de lecturas.

**Errores frecuentes:**

- Creer que compactar borra los archivos antiguos al instante.
- Creer que compactar modifica los datos.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

### q13-5

**Objetivo:** Distinguir un fallo antes del CAS (huérfanos, versión vigente intacta) de un conflicto con otro escritor (CAS perdido).

**Contexto:** Las dos compactaciones parten de la misma versión; el UPDATE concurrente reescribe uno de los archivos que la segunda compactación reemplazaba.

**Pregunta:** En la variante «Fallo, conflicto y limpieza», la primera compactación falla antes del CAS y la segunda coincide con un UPDATE. ¿Cuántos huérfanos deja el fallo, qué versión sigue vigente tras el conflicto y qué total devuelve la consulta?

**Respuesta:** El fallo deja 1 archivo huérfano(s) y la versión vigente no cambia (total 370.000 COP). La compactación 2 pierde el CAS: conflict: la versión vigente (5) ya no es la base (4); política abort; tras el UPDATE concurrente la consulta devuelve 385.000 COP, equivalente al oráculo.

**Por qué:** Publicar es lo único que cambia la versión vigente: un fallo antes del CAS, o un CAS perdido, solo deja archivos sin referenciar.

**Cómo comprobarlo:** Reproduzca los pasos de la compactación 1, la lectura posterior, y los pasos de la compactación 2 y su publicación.

**Errores frecuentes:**

- Creer que una compactación fallida deja la tabla a medias.
- Creer que dos escritores que tocan el mismo archivo pueden publicar los dos.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

### q13-6

**Objetivo:** Entender que el umbral de antigüedad protege las escrituras en curso y que la limpieza nunca toca archivos referenciados.

**Contexto:** Hay huérfanos de los dos intentos de compactación y, además, archivos candidatos de un append que todavía no publicó.

**Pregunta:** La limpieza de huérfanos se ejecuta dos veces mientras hay una escritura en curso sin publicar. ¿Cuántos archivos borra y cuántos protege cada vez, y puede publicarse después la escritura en curso?

**Respuesta:** Con un umbral enorme borra 0 y protege 3; con el umbral de la escritura en curso borra 2 y protege 1. Los archivos activos y retenidos no se tocan; después la escritura en curso publica y la compactación 3 publica la versión 7; la tabla conserva 8 versiones y devuelve 385.000 COP antes de la última compactación.

**Por qué:** La limpieza decide por antigüedad: un umbral menor que la edad de una escritura en curso la dejaría sin archivos; por eso el umbral protege lo reciente aunque aún no esté referenciado.

**Cómo comprobarlo:** Avance hasta los dos pasos de mantenimiento y lea el resultado de cada uno; después reproduzca la publicación.

**Errores frecuentes:**

- Creer que cualquier archivo sin versión es basura inmediata.
- Creer que la limpieza de huérfanos puede borrar archivos de versiones retenidas.

**Evidencia:** `compaction:files`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `compaction:ops`, `compaction:reads`, `compaction:compare`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 14 · Rendimiento y costos

### q14-1

**Objetivo:** Observar el efecto de añadir plazas de ejecución sobre la espera de una ráfaga y reconocer cuándo la cola se desborda.

**Contexto:** Todas las consultas llegan a la vez, piden lo mismo y se atienden por orden de llegada; la cola admite un máximo de consultas esperando.

**Pregunta:** Con 40 consultas simultáneas, ¿cuántas se rechazan con 1 unidad de cómputo y cuánto tarda el peor cliente con 2 y con 4 unidades?

**Respuesta:** Con 1 unidad (5 plazas) se rechazan 3 consultas por sobrecarga y el peor cliente aceptado responde en 424 ms; con 2 unidades nadie se rechaza y el peor responde en 212 ms; con 4 unidades, en 106 ms (tiempos SIMULADOS).

**Por qué:** Más unidades añaden plazas de ejecución simultánea: la espera baja porque hay más consultas en paralelo, y la cola deja de desbordarse cuando las plazas alcanzan para absorber la ráfaga.

**Cómo comprobarlo:** Elija la variante de cómputo, avance hasta las tres simulaciones de la cola y compare las tres tarjetas.

**Errores frecuentes:**

- Creer que una unidad más hace más rápida cada consulta.
- Creer que la cola nunca rechaza consultas.

**Evidencia:** `cost:burst-config`

**Oculta bajo el candado:** `cost:queue`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-2

**Objetivo:** Reconocer que el escalado del cómputo está acotado y que el módulo no promete un escalado sin tope.

**Contexto:** El escalado es manual y solo admite algunos valores; un valor fuera de ese conjunto se rechaza con motivo.

**Pregunta:** Si se pide escalar el cómputo a 8 unidades, ¿qué responde el simulador y por qué?

**Respuesta:** Se rechaza: solo se admiten 1, 2 o 4 unidades de cómputo (no hay escalabilidad ilimitada).

**Por qué:** Un modelo honesto declara sus límites: añadir cómputo tiene un conjunto acotado de tamaños y no garantiza que cualquier carga se absorba.

**Cómo comprobarlo:** Avance hasta el paso de escalado manual y lea el aviso de la vista.

**Errores frecuentes:**

- Creer que la separación de almacenamiento y cómputo permite escalar sin límite.

**Evidencia:** `cost:burst-config`

**Oculta bajo el candado:** `cost:queue`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-3

**Objetivo:** Comprobar que varios motores pueden leer el mismo almacenamiento y que cada uno trae su propia configuración de cómputo y su propia demanda.

**Contexto:** Los dos motores leen la misma carpeta de objetos Parquet; el Lakehouse usa los metadatos de tabla y el Lake lista la carpeta.

**Pregunta:** Con el mismo almacenamiento y 1 unidad cada uno, ¿qué motor responde antes al peor cliente de la ráfaga, el Lakehouse o el Lake, y cuántas consultas rechaza cada uno?

**Respuesta:** El Lakehouse responde al peor cliente en 424 ms y rechaza 3; el Lake, en 783 ms y rechaza 4 (tiempos SIMULADOS).

**Por qué:** El almacenamiento es el mismo, pero cada motor abre distinto número de archivos por consulta y tiene sus propias plazas, costo fijo y ancho de banda.

**Cómo comprobarlo:** Avance hasta el último paso de la variante de cómputo y compare las dos filas de la tabla de motores.

**Errores frecuentes:**

- Creer que dos motores sobre los mismos datos rinden igual.
- Creer que compartir almacenamiento obliga a compartir cómputo.

**Evidencia:** `cost:burst-config`

**Oculta bajo el candado:** `cost:engines`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-4

**Objetivo:** Ver que el ganador emerge de la fórmula y que cargas distintas favorecen arquitecturas distintas.

**Contexto:** W-BI son tableros SQL repetitivos con muchos clientes a la vez; W-ARCH es un archivo grande de brutos semiestructurados y no estructurados de acceso esporádico.

**Pregunta:** Con la fórmula única y los supuestos por defecto, ¿qué opción gana la carga W-BI y cuál la W-ARCH, y cuánto cuesta cada una?

**Respuesta:** W-BI: Warehouse con 2.206.600 milli-uc ILUSTRATIVAS. W-ARCH: Lake con 3.113.928 milli-uc. Cada una gana donde sus requisitos (concurrencia y latencia; objetos no estructurados y bajo costo de almacenamiento) pesan en la fórmula.

**Por qué:** No hay un ganador universal: la misma fórmula, aplicada a cantidades y restricciones distintas, favorece a cada perfil en su carga.

**Cómo comprobarlo:** Elija la variante de cargas, avance hasta las dos primeras cargas y compare sus opciones y el desglose.

**Errores frecuentes:**

- Creer que el Lakehouse siempre es más barato.
- Creer que el Warehouse solo sirve para datos estructurados pequeños.

**Evidencia:** `cost:requirements`

**Oculta bajo el candado:** `cost:winner`, `cost:totals`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-5

**Objetivo:** Entender que una combinación puede ser la única opción factible cuando los componentes de una carga tienen necesidades distintas, y que mover datos entre perfiles también cuesta.

**Contexto:** W-HYB tiene un archivo de brutos no estructurados y una capa pequeña servida a tableros con objetivo de latencia exigente.

**Pregunta:** En la carga W-HYB, ¿cumple alguna sola arquitectura las necesidades de la carga? ¿Qué gana y cuánto cuesta?

**Respuesta:** Ninguna sola arquitectura cumple: Warehouse no cumple (brutos en warehouse: no almacena documentos ni imágenes (objetos opacos)); Lake no cumple (servida en lake: latencia: con 4 unidades el peor cliente de 100 simultáneos espera 1925 ms simulados y el objetivo es 1200 ms); Lakehouse no cumple (brutos en lakehouse: no almacena documentos ni imágenes (objetos opacos)). Gana la combinación híbrida (Lake + Warehouse) con 3.203.128 milli-uc ILUSTRATIVAS, que incluyen 60.000 de transferencia entre perfiles.

**Por qué:** Cada componente va al perfil factible más barato para sus necesidades; el movimiento de datos entre perfiles se suma a la factura con la misma fórmula.

**Cómo comprobarlo:** Avance hasta la carga W-HYB, mire qué opciones cumplen las restricciones y abra el desglose de la opción ganadora.

**Errores frecuentes:**

- Creer que una arquitectura híbrida es siempre más cara por su complejidad.
- Creer que la transferencia entre sistemas es gratis.

**Evidencia:** `cost:requirements`

**Oculta bajo el candado:** `cost:winner`, `cost:totals`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-6

**Objetivo:** Aceptar que una decisión puede no tener ganadora y leer el motivo de cada descarte.

**Contexto:** W-NONE pide respuesta subsegundo con miles de clientes simultáneos y un presupuesto mínimo.

**Pregunta:** En la carga W-NONE, ¿qué opción gana y qué impide a cada arquitectura cumplir?

**Respuesta:** Ninguna: ninguna opción cumple las restricciones: warehouse (extremo en warehouse: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 2950 ms simulados y el objetivo es 300 ms); lake (extremo en lake: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 34375 ms simulados y el objetivo es 300 ms); lakehouse (extremo en lakehouse: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 14400 ms simulados y el objetivo es 300 ms). Por opción: Warehouse: extremo en warehouse: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 2950 ms simulados y el objetivo es 300 ms; Lake: extremo en lake: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 34375 ms simulados y el objetivo es 300 ms; Lakehouse: extremo en lakehouse: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 14400 ms simulados y el objetivo es 300 ms.

**Por qué:** Las restricciones (latencia, concurrencia y presupuesto) se evalúan antes del costo: una opción barata que no las cumple no puede ganar.

**Cómo comprobarlo:** Avance hasta la carga W-NONE y lea el aviso de la decisión y la columna de restricciones.

**Errores frecuentes:**

- Creer que siempre hay una arquitectura que gana.
- Creer que más cómputo siempre cubre cualquier objetivo de latencia.

**Evidencia:** `cost:requirements`

**Oculta bajo el candado:** `cost:winner`, `cost:totals`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q14-7

**Objetivo:** Mostrar que la decisión arquitectónica depende de un supuesto declarado y que conviene probar su sensibilidad.

**Contexto:** Solo cambia un precio de un perfil; la fórmula, las cargas y los demás precios son los mismos.

**Pregunta:** Si el precio de «Archivos abiertos» en el Warehouse sube del valor por defecto a 2 milli-uc, ¿en qué cargas cambia el ganador y cuál es el nuevo?

**Respuesta:** Cambia el ganador de W-BI (Warehouse → Lakehouse); en W-BI pasa de 2.206.600 a 6.598.560 milli-uc.

**Por qué:** El supuesto era lo que sostenía la ventaja: si es discutible, la decisión también lo es. Declarar supuestos y probarlos es parte de decidir.

**Cómo comprobarlo:** Elija la variante de sensibilidad y compare los ganadores antes y después en la tabla.

**Errores frecuentes:**

- Creer que el ganador de una carga es una propiedad de la arquitectura y no de sus supuestos.
- Creer que un cambio pequeño de precio nunca invierte una decisión.

**Evidencia:** `cost:assumption`

**Oculta bajo el candado:** `cost:sensitivity`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 15 · Gobernanza y decisión arquitectónica

### q15-1

**Objetivo:** Leer la matriz de roles y zonas como decisiones del motor y explicar el mínimo privilegio.

**Contexto:** Cada rol se probó con una solicitud por zona; las decisiones las tomó el motor y quedaron auditadas.

**Pregunta:** ¿A cuántas de las cuatro zonas probadas (bruto, publicado, catálogo y auditoría) accede el Analista y por qué se le rechaza la zona bruta?

**Respuesta:** Accede a 2 de 4 (publicado, catálogo); se le rechazan bruto, auditoría. Motivo del rechazo del bruto: «el rol Analista no accede a la zona «bruto (tal como llegó; disponible ≠ validado ≠ publicado)»».

**Por qué:** El bruto no es lo publicado: sin validar ni curar, y el Analista consume la capa publicada. El rol define las zonas, no la persona.

**Cómo comprobarlo:** Elija «Quién accede a qué zona», avance hasta que el Analista aparezca en la matriz y lea sus cuatro celdas (el motivo está en cada celda).

**Errores frecuentes:**

- Creer que todo rol interno puede leer el bruto.
- Creer que la matriz es una lista estática y no una decisión del motor.

**Evidencia:** `gov:roles`

**Oculta bajo el candado:** `gov:matrix`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-2

**Objetivo:** Ver la minimización en acción: el motor rechaza lo que supera la autorización y entrega agregados.

**Contexto:** Las dos consultas pasaron por el mismo autorizador; la segunda pide un identificador.

**Pregunta:** El Analista pide las ventas por cliente. ¿Qué responde el motor y qué devuelve su consulta por ciudad?

**Respuesta:** La consulta por cliente se rechaza («minimización: cliente: Restringido — identificador seudónimo de una persona: permite reidentificar al cruzarlo con otras fuentes; el rol Analista solo recibe agregados y dimensiones») y no devuelve ningún resultado; la consulta por ciudad devuelve Bogotá 175.000 (se suprimieron 2 grupo(s) con menos de 2 filas: umbral mínimo de celda) y es equivalente al oráculo.

**Por qué:** El rechazo es de la solicitud, no del dato: lo que no identifica a nadie (agregados por ciudad) sí se entrega. El oráculo valida el resultado permitido, no el permiso.

**Cómo comprobarlo:** Avance hasta el final de la variante de roles y lea las dos lecturas del Analista y su veredicto.

**Errores frecuentes:**

- Creer que un rechazo devuelve un resultado vacío.
- Creer que el oráculo decide quién tiene permiso.

**Evidencia:** `gov:roles`

**Oculta bajo el candado:** `gov:reads`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-3

**Objetivo:** Relacionar la clasificación de un atributo con su máscara y con la autorización del rol.

**Contexto:** La tabla de clasificación asigna un nivel a cada atributo y el rol tiene una autorización máxima.

**Pregunta:** Cuando el Data Scientist consulta txn, cliente e importe, ¿qué columnas recibe enmascaradas y cómo se ve el cliente C01?

**Respuesta:** Recibe enmascarada: cliente. El cliente C01 se ve como h64b29c29; el importe llega en claro (100.000 para la primera fila) porque su autorización máxima (Confidencial de negocio) lo cubre.

**Por qué:** Se enmascara lo que supera la autorización del rol y la máscara sale del nivel del atributo (seudónimo con hash para el restringido). El mismo cliente da siempre el mismo seudónimo, así que se pueden contar y enlazar filas por cliente. Es SEUDONIMIZACIÓN simulada, no anonimización: el hash no lleva clave y cualquiera que pruebe los identificadores candidatos reproduce los seudónimos (ataque por diccionario).

**Cómo comprobarlo:** Elija «Clasificar para enmascarar», avance hasta la lectura del Data Scientist y compare las dos tablas (sin y con enmascaramiento).

**Errores frecuentes:**

- Creer que se enmascara todo lo sensible por igual.
- Creer que el hash es un cifrado que protege de verdad (aquí es una máscara ilustrativa).

**Evidencia:** `gov:classification`, `gov:roles`

**Oculta bajo el candado:** `gov:reads`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-4

**Objetivo:** Distinguir rechazar de minimizar: la consulta se reduce al agregado autorizado.

**Contexto:** El detalle contiene un identificador que el Analista no puede recibir; la minimización sustituye la consulta.

**Pregunta:** Si el Analista pide el detalle (txn, cliente e importe), ¿qué recibe finalmente y cuál es el veredicto del oráculo?

**Respuesta:** El detalle se rechaza y se le entrega el agregado por ciudad: Bogotá 175.000 (se suprimieron 2 grupo(s) con menos de 2 filas: umbral mínimo de celda), equivalente al oráculo.

**Por qué:** La minimización conserva la utilidad analítica entregando solo lo necesario; el veredicto compara el agregado entregado con el esperado.

**Cómo comprobarlo:** En «Clasificar para enmascarar», avance hasta la última lectura y lea la nota de minimización.

**Errores frecuentes:**

- Creer que minimizar es lo mismo que rechazar.
- Creer que el agregado es menos exacto que el detalle.

**Evidencia:** `gov:classification`, `gov:roles`

**Oculta bajo el candado:** `gov:reads`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-5

**Objetivo:** Reconocer que la auditoría registra todas las decisiones, rechazos incluidos.

**Contexto:** Algunos de los intentos de la variante son accesos que el motor debe rechazar; el Auditor también lee la bitácora.

**Pregunta:** Tras siete intentos de acceso y la revisión del Auditor, ¿cuántas decisiones registra la bitácora y cuántas son rechazos?

**Respuesta:** 8 decisiones: 4 permitidas y 4 rechazadas (analyst → bruto; platform-admin → publicado; analyst → auditoría; data-scientist → bruto). El Auditor vio 7 entradas; su propia lectura quedó registrada.

**Por qué:** Los rechazos son evidencia de intentos indebidos; una bitácora solo de éxitos oculta justo lo que el auditor necesita. Leer la bitácora también es un acceso auditado.

**Cómo comprobarlo:** Elija «Dejar evidencia y vencer», avance hasta el final y lea el resumen de la bitácora.

**Errores frecuentes:**

- Creer que se audita solo lo permitido.
- Creer que la auditoría impide el acceso.

**Evidencia:** `gov:roles`

**Oculta bajo el candado:** `gov:audit`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-6

**Objetivo:** Derivar la retención de la clasificación del atributo más sensible de cada objeto.

**Contexto:** Cada objeto tiene la ventana del atributo más sensible que contiene; el reloj es lógico.

**Pregunta:** Con el reloj lógico en 30.000, ¿qué objetos afecta la retención y por qué el archivo servido por ciudad no?

**Respuesta:** Afecta 3 objetos (ventas_con_cliente.parquet, contrato_proveedor.pdf, foto_fachada.jpg); no afecta a ventas_por_ciudad.parquet (ventana 50.000 frente a antigüedad 29.998). En el reloj 8.000 no afecta a ninguno (0).

**Por qué:** La tabla con cliente y los documentos e imágenes (restringidos) tienen la ventana más corta; el servido por ciudad no contiene cliente y su atributo más sensible (importe) tiene una ventana mayor.

**Cómo comprobarlo:** Avance hasta la segunda evaluación de la retención y compare ventana y antigüedad de cada objeto.

**Errores frecuentes:**

- Creer que la retención es igual para todos los objetos.
- Creer que depende de fechas reales y no de la clasificación.

**Evidencia:** `gov:classification`

**Oculta bajo el candado:** `gov:retention`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-7

**Objetivo:** Razonar la decisión por criterios y descartar la idea de un ganador universal.

**Contexto:** La misma fórmula de costo se aplica a todas las opciones; los criterios de cada carga descartan opciones antes de comparar costos.

**Pregunta:** En las cargas W-BI y W-ARCH, ¿qué opción recomienda la evaluación en cada una y por qué no es la misma?

**Respuesta:** W-BI: Warehouse (2.206,6 uc). W-ARCH: Lake (3.113,928 uc); el Warehouse queda descartado («archivo en warehouse: no almacena documentos ni imágenes (objetos opacos)»).

**Por qué:** W-BI exige latencia en una ráfaga sobre datos estructurados y el Warehouse la cumple al menor costo; W-ARCH exige almacenar documentos e imágenes, algo que solo el Lake ofrece en este perfil simulado.

**Cómo comprobarlo:** Elija «Elegir una arquitectura para cada carga», avance hasta W-BI y W-ARCH y lea la tabla de opciones y los motivos de descarte.

**Errores frecuentes:**

- Creer que el Lakehouse es siempre la mejor opción.
- Creer que la opción más barata gana aunque incumpla un criterio.

**Evidencia:** `gov:criteria`

**Oculta bajo el candado:** `gov:decision`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

### q15-8

**Objetivo:** Reconocer la opción híbrida y el caso en que no hay opción viable.

**Contexto:** W-HYB combina brutos no estructurados con una capa servida a BI; W-NONE exige latencia y presupuesto incompatibles.

**Pregunta:** En W-HYB y en W-NONE, ¿qué recomienda la evaluación?

**Respuesta:** W-HYB: Híbrida (Lake + Warehouse) (3.203,128 uc), porque ningún perfil único cumple los dos componentes. W-NONE: ninguna opción cumple las restricciones; por ejemplo, extremo en warehouse: latencia: con 4 unidades el peor cliente de 2000 simultáneos espera 2950 ms simulados y el objetivo es 300 ms.

**Por qué:** Cuando los componentes de una carga necesitan capacidades distintas, la combinación gana; cuando las restricciones son incompatibles, la respuesta honesta es que ninguna opción cumple y hay que cambiar el requisito.

**Cómo comprobarlo:** Avance hasta W-HYB y W-NONE y lea la recomendación y los motivos de descarte de cada opción.

**Errores frecuentes:**

- Creer que siempre existe una opción que cumple.
- Creer que la combinación es solo una moda y no sale de los criterios.

**Evidencia:** `gov:criteria`

**Oculta bajo el candado:** `gov:decision`, `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `chapter:conclusion`, `chapter:limitations`

## Capítulo 16 · Laboratorio

### q16-1

**Objetivo:** Distinguir valor solicitado, aceptado y efectivo, y reconocer que cada ajuste lleva un motivo.

**Contexto:** Los valores pedidos incluyen un formato y unas unidades de cómputo que el perfil elegido puede no admitir tal cual.

**Pregunta:** Con los valores solicitados de la variante «Laboratorio paramétrico», ¿qué parámetros ajusta el motor antes de ejecutar y por qué? ¿Qué se ejecuta: lo solicitado o lo efectivo?

**Respuesta:** Se ajustan: computeUnits, format. Motivos: computeUnits: solo se admiten 1, 2 o 4 unidades: se ajusta a la más cercana · format: el perfil Lakehouse usa Parquet con metadatos de tabla. Se ejecuta lo EFECTIVO, nunca lo solicitado.

**Por qué:** El dominio sanea primero (aceptado) y hace coherentes los valores entre sí después (efectivo); así un valor hostil o incoherente nunca llega al motor.

**Cómo comprobarlo:** Elija la variante «Laboratorio paramétrico», avance hasta el paso de resolución y lea la tabla solicitado → aceptado → efectivo.

**Errores frecuentes:**

- Creer que el motor ejecuta exactamente lo que se escribió.
- Creer que un ajuste es un error del estudiante.

**Evidencia:** `lab:form`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `lab:flow`, `lab:result`, `lab:stages`, `lab:estimate`, `lab:hypothesis`, `chapter:conclusion`, `chapter:limitations`

### q16-2

**Objetivo:** Leer el resultado frente al oráculo y las métricas medidas, sabiendo que los bytes son SIMULADOS.

**Contexto:** El oráculo reconstruye las filas desde los registros generados, sin archivos, estadísticas ni planificador.

**Pregunta:** En la ejecución del laboratorio, ¿coincide el resultado de la consulta con el oráculo independiente? ¿Cuántos archivos se abren y cuántos bytes SIMULADOS se leen?

**Respuesta:** Veredicto del oráculo: equivalente al oráculo. Métricas medidas: 4 archivos abiertos de 9 candidatos, 1.936 bytes SIMULADOS leídos, 3 filas devueltas.

**Por qué:** Un resultado equivalente al oráculo dice que el motor devolvió las filas correctas; los bytes y los archivos dicen cuánto trabajo costó, y son SIMULADOS.

**Cómo comprobarlo:** Avance hasta el final de la variante «Laboratorio paramétrico» y lea el veredicto y la tabla de métricas medidas.

**Errores frecuentes:**

- Creer que un resultado correcto implica un costo bajo.
- Tomar los bytes SIMULADOS como bytes reales del navegador.

**Evidencia:** `lab:form`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `lab:result`, `lab:stages`, `chapter:conclusion`, `chapter:limitations`

### q16-3

**Objetivo:** Evaluar una hipótesis registrada antes de ejecutar con aritmética sobre dos ejecuciones reales.

**Contexto:** La hipótesis compara una métrica entre la ejecución con las optimizaciones y la misma carga sin ellas.

**Pregunta:** En la variante «Hipótesis antes de ejecutar», ¿la hipótesis registrada se confirma, se refuta o no es evaluable? ¿Con qué evidencia?

**Respuesta:** La hipótesis «con las optimizaciones, archivos abiertos será menor que sin ellas» queda confirmada: archivos abiertos: referencia 9, ejecución 4; se esperaba «menor»: se cumple.

**Por qué:** Una hipótesis es evaluable porque nombra una métrica y un sentido; se evalúa con los dos valores medidos, no con una impresión.

**Cómo comprobarlo:** Avance hasta el final de la variante «Hipótesis antes de ejecutar» y lea el bloque de hipótesis.

**Errores frecuentes:**

- Creer que una hipótesis refutada es un fallo del experimento.
- Creer que confirmar una hipótesis prueba que vale para cualquier volumen.

**Evidencia:** `lab:form`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `lab:hypothesis`, `lab:result`, `lab:stages`, `chapter:conclusion`, `chapter:limitations`

### q16-4

**Objetivo:** Reconocer que un experimento se rechaza antes de ejecutar y que los límites son una decisión declarada.

**Contexto:** La variante pide el volumen experimental con muchas rondas de escritura y varios escritores.

**Pregunta:** En la variante «Límites del laboratorio», ¿se ejecuta el experimento? ¿Qué motivo da el motor y cuáles son las capacidades oficial y experimental?

**Respuesta:** No se ejecuta (rejected): rechazado: el costo estimado (3158 ms de CPU) supera el límite de 3000 ms; reduzca registros, rondas o escritores. Capacidad oficial: 5.000 registros; experimental: 10.000. Aviso desde 1.000 ms y rechazo desde 3.000 ms de CPU estimados.

**Por qué:** Estimar antes de ejecutar protege la interfaz: el rechazo ocurre sin generar datos y deja el motivo a la vista.

**Cómo comprobarlo:** Avance hasta el final de la variante «Límites del laboratorio», lea la estimación y el motivo del rechazo.

**Errores frecuentes:**

- Creer que un rechazo es un fallo del motor.
- Creer que la estimación de CPU es el tiempo SIMULADO de la consulta.

**Evidencia:** `lab:form`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `lab:capacity`, `lab:estimate`, `lab:flow`, `lab:result`, `lab:stages`, `chapter:conclusion`, `chapter:limitations`

### q16-5

**Objetivo:** Distinguir una recuperación que requiere acción externa de un resultado que sigue «no disponible».

**Contexto:** Ambos incidentes terminan sin un estado correcto dentro del sistema, pero por razones distintas.

**Pregunta:** En el catálogo de incidentes, el incidente 10 («Referencia a archivo inexistente (causa externa)») y el 14 («Consulta sobre versión no disponible»): ¿qué resultado tiene la recuperación de cada uno y en qué se diferencian?

**Respuesta:** Incidente 10: requiere recuperación externa. Incidente 14: sigue «no disponible» con su motivo. En el primero falta un recurso fuera del sistema que permita restaurar; en el segundo el dato sigue sin poder entregarse y se informa «no disponible» con su motivo en lugar de un cero o del estado vigente.

**Por qué:** El simulador no inventa una solución: informa cuando la recuperación debe venir de fuera o cuando lo perdido no se puede entregar.

**Cómo comprobarlo:** Elija el incidente 10 y avance hasta «resultado de la recuperación»; repita con el incidente 14.

**Errores frecuentes:**

- Creer que toda falla se recupera dentro del sistema.
- Creer que «no disponible» equivale a cero.

**Evidencia:** `inc:catalog`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `inc:recovery`, `inc:evidence`, `chapter:conclusion`, `chapter:limitations`

### q16-6

**Objetivo:** Comparar lo declarado con lo observado en la recuperación de un incidente.

**Contexto:** Cada incidente declara de antemano cuál será el resultado de su recuperación; el motor lo observa de verdad.

**Pregunta:** En el incidente 11 («Fallo de escritura antes del commit»), ¿qué resultado tiene la recuperación y coincide con el declarado por el catálogo?

**Respuesta:** La recuperación converge (el sistema vuelve a un estado correcto); lo declarado es «converges» y coincide con lo observado. Las comprobaciones de evidencia se cumplen todas.

**Por qué:** Declarar y observar son cosas distintas: la prueba de que la recuperación funcionó es el valor observado, no la intención del catálogo.

**Cómo comprobarlo:** Elija el incidente 11, avance hasta el final y lea el resultado observado y el declarado.

**Errores frecuentes:**

- Creer que declarar un resultado equivale a obtenerlo.

**Evidencia:** `inc:catalog`

**Oculta bajo el candado:** `code:active`, `narrative:result`, `narrative:metrics`, `narrative:explanation`, `history:results`, `inspector:step`, `metrics:query`, `inc:recovery`, `inc:evidence`, `chapter:conclusion`, `chapter:limitations`
