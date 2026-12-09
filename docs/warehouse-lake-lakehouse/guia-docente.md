# Guía docente · Data Warehouse vs. Data Lake vs. Lakehouse

Generada desde `src/simulations/warehouse-lake-lakehouse/content/chapters/*.ts` y `content/teacherGuide.ts`. No la edite a mano: regénerelo con `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo).

Capítulos: 16. Preguntas: 92.

## Guía por capítulo

### Capítulo 1 · Fundamentos

**Objetivo:** Comparar, con los mismos ocho registros brutos y la misma consulta, qué cambia entre un Warehouse, un Lake y un Lakehouse (bruto, físico, lógico y analítico) y qué no cambia (el resultado válido).

**Pregunta guía:** ¿Qué distingue de verdad a los tres perfiles si, con los mismos datos, la misma consulta devuelve la misma cifra?

**Prerrequisito:** ETL vs. ELT (orden de la transformación), calidad de datos (reglas y rechazos) y Medallion (capas): aquí se citan, no se reimplementan.

**Vistas:** Comparador de arquitecturas

**Variantes:**

- `s0` · S0 · carga de 8 registros brutos en los tres perfiles: Los mismos ocho registros brutos, las mismas reglas y la misma consulta en los tres perfiles: cambia dónde y cómo se guardan, no el resultado válido.
- `s1` · S1 · evolución de la tabla (E1 a E4): Cuatro cambios confirmados (insertar, actualizar, eliminar y un cambio atómico de dos operaciones) y la misma consulta tras cada uno, con viaje en el tiempo a la versión 3.
- `lake-governed` · Lake gobernado: ¿un Lake no tiene esquema?: Desmonta «Lake = sin esquema ni organización»: el Lake aplica las mismas reglas antes de poner los objetos y se lee con un esquema de lectura declarado; lo que no tiene es una frontera atómica de escritura.
- `parquet-not-table` · Parquet no es una tabla transaccional: Desmonta «Parquet = tabla transaccional»: los archivos Parquet del Lake son visibles al listar apenas se ponen, así que un lector que lista a mitad de E4 ve un estado que nunca existió como versión.

**Conceptos núcleo:** `file-format`, `table-format` · **de apoyo:** `data-warehouse`, `data-lake`, `lakehouse`, `technical-catalog`, `query-engine`, `schema-on-write`, `schema-on-read`

**Guion sugerido**

- Antes de reproducir, pida predecir si la consulta de ventas por ciudad devolverá lo mismo en los tres perfiles.
- Recorra los ocho registros: observe que reglas y rechazos son idénticos y que el bruto se conserva en una zona de aterrizaje en los tres perfiles.
- Cambie el perfil conductor y compare el estrato físico: segmentos, objetos sueltos y archivos con versión.
- Variante «Lake gobernado»: muestre el esquema de lectura declarado y pregunte qué le falta al Lake para publicar un cambio de forma atómica.
- Variante «Parquet no es una tabla»: avance con el Lake hasta E4 y compare la lectura intermedia con las versiones del Lakehouse.

**Conclusión del capítulo:** Los tres perfiles aplican las mismas reglas: de 8 registros brutos, 4 son válidos, 3 se rechazan y 1 es un duplicado excedente. La suma de ventas es Warehouse 280.000 · Lake 280.000 · Lakehouse 280.000 COP y todos coinciden con el oráculo independiente: la arquitectura cambia el mecanismo, no el resultado válido. Lo que sí cambia es lo que hay debajo: segmentos gestionados en el Warehouse, objetos visibles al listar en el Lake y archivos más un puntero de versión en el Lakehouse.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: una sola tabla de hechos (fact_ventas, grano = una venta) y una dimensión (dim_cliente); las reglas se aplican antes de almacenar en los tres perfiles, porque conservar el bruto o validar al escribir es una política y no una consecuencia del perfil.
- El Lake de S1 reescribe archivos en trabajos no atómicos por diseño del escenario (A7): sirve para observar el estado intermedio, no describe a todo Lake (con un formato de tabla encima ya no sería este perfil).
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q1-1`, `q1-2`, `q1-3`, `q1-4`

### Capítulo 2 · Tipos de datos y almacenamiento

**Objetivo:** Clasificar lo que guarda un almacén (datos estructurados, semiestructurados y no estructurados), distinguir «guardado» de «consultable» con una consulta real, y reconocer qué almacén expone sus archivos (objetos con ruta) y cuál no (segmentos administrados por el motor).

**Pregunta guía:** ¿Todo lo que está guardado en un almacén se puede consultar con un motor, y quién conoce la ruta de lo que se guarda?

**Prerrequisito:** Capítulo 1 (los tres perfiles y los cuatro estratos). Conceptos: formato de archivo, esquema y consulta.

**Vistas:** Explorador de almacenamiento

**Variantes:**

- `objetos` · Objetos en un almacén: Cinco objetos conviven en un mismo almacén de objetos (CSV, JSON, Parquet, un documento y una imagen sintéticos): todos tienen ruta y tamaño, pero solo los tabulares los puede leer un motor. Una consulta sobre la carpeta de opacos y otra sobre la carpeta curada lo comprueban con el motor real.
- `tabla-gestionada` · Tabla gestionada por el motor: En el Warehouse el motor administra los segmentos y no los expone como archivos; un lote con una columna que el esquema no define se rechaza completo y la tabla queda como estaba. Contrasta quién conoce las rutas en cada perfil.

**Conceptos núcleo:** `object-storage`, `unstructured-data` · **de apoyo:** `file-format`, `query-engine`, `schema-on-write`, `data-warehouse`, `data-lake`

**Guion sugerido**

- Antes de reproducir, pida clasificar cada objeto y predecir cuáles devolverán filas a una consulta.
- Recorra los cinco objetos del almacén: todos tienen ruta y tamaño SIMULADO; solo los tabulares tienen filas, y la tabla marca los opacos con «objeto opaco: el motor de consulta no lo lee».
- En la consulta sobre la carpeta de opacos, pida explicar por qué el resultado no es un error ni un cero: no había nada tabular que leer.
- Cambie a la tabla gestionada y contraste quién conoce las rutas: en el Warehouse el usuario ve tablas, no segmentos.
- Pregunte qué diferencia hay entre «el lote falló» y «la tabla quedó a medias»: la primera ocurre, la segunda no.

**Conclusión del capítulo:** El almacén guarda 5 objetos (3 tabulares y 2 opacos). La consulta sobre la carpeta de objetos no estructurados encontró 0 archivos candidatos y devolvió sin valor (no hay filas que sumar); la consulta sobre la carpeta curada abrió 1 archivo y devolvió 280.000 COP, equivalente al oráculo. Guardar un objeto no lo vuelve consultable.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: los objetos opacos (un documento y una imagen) son sintéticos y solo tienen ruta, tamaño y fecha de escritura; no se interpreta su contenido. Un motor real puede extraer texto o metadatos de ellos con otras herramientas que esta simulación no modela.
- La clasificación estructurado / semiestructurado / no estructurado es la del módulo (CSV y Parquet con columnas fijas, JSON autodescrito, opacos sin filas); otras clasificaciones del sector son válidas.
- El Warehouse de esta simulación no expone sus segmentos como archivos por diseño del perfil; un producto real puede exponer más o menos detalle.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q2-1`, `q2-2`, `q2-3`, `q2-4`, `q2-5`

### Capítulo 3 · Data Warehouse

**Objetivo:** Describir un Warehouse por sus mecanismos y comprobarlos en el motor: modelo en estrella (hechos y dimensiones), esquema exigido al escribir con rechazo atómico del lote, DML atómico y retención limitada de versiones.

**Pregunta guía:** ¿Qué garantiza un Warehouse al escribir, y qué precio tiene: qué no puede entrar, qué se retiene y qué deja de poder consultarse?

**Prerrequisito:** Capítulos 1 y 2 (perfiles y tipos de almacenamiento). Conceptos: esquema y consulta.

**Vistas:** Explorador de almacenamiento · Explorador de metadatos

**Variantes:**

- `estrella` · Esquema estrella: Una tabla de hechos y dos dimensiones, cargadas por el motor; la consulta por ciudad une el hecho con la dimensión. Enseña cómo se organiza un modelo analítico y qué ve (y qué no ve) quien consulta del almacenamiento.
- `schema-on-write` · Esquema al escribir: Un lote con una fila inválida se rechaza completo y la versión vigente no cambia; el bruto se conserva aparte y el lote corregido se publica. Enseña que validar al escribir no obliga a perder el dato bruto.
- `dml-retencion` · DML atómico y retención: Un UPDATE y un DELETE atómicos con una retención de solo dos versiones: la versión más antigua expira y un viaje en el tiempo hacia ella ya no es posible. Enseña que el Warehouse retiene un número limitado de versiones.

**Conceptos núcleo:** `data-warehouse`, `schema-on-write` · **de apoyo:** `star-schema`, `table-format`, `file-format`, `query-engine`

**Guion sugerido**

- Antes de reproducir, pida predecir qué ocurre con las filas buenas de un lote que trae una fila inválida.
- Estrella: pida identificar cuál tabla guarda la ciudad y cuál el importe, y por qué la consulta necesita unirlas.
- Esquema al escribir: contraste «el lote se rechazó» con «el dato se perdió»; el bruto sigue en la zona de aterrizaje.
- DML y retención: pida explicar por qué la consulta a la versión 1 no devuelve ni el estado vigente ni cero.
- Cierre contrastando con el Lake (capítulo 4): allí el esquema se aplica al leer y la escritura no es atómica.

**Conclusión del capítulo:** Warehouse: la consulta por ciudad une el hecho con la dimensión y devuelve Bogotá 175.000, Cali 55.000, Medellín 50.000, equivalente al oráculo. El motor abrió 1 segmento del hecho; quien consulta ve tablas, no segmentos.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: el esquema estrella es mínimo (tres tablas pequeñas, un join por cliente) y no modela claves foráneas impuestas por el motor ni dimensiones que cambian con el tiempo.
- Rechazar el lote completo es la política de este perfil simulado; un Warehouse real puede ofrecer otras (por ejemplo, apartar solo las filas inválidas).
- La retención de dos versiones del escenario de DML es deliberadamente corta para observar la expiración; el valor por defecto del perfil es mayor.
- Los segmentos del Warehouse no se exponen como archivos por diseño del perfil; los bytes y los tiempos son SIMULADOS.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q3-1`, `q3-2`, `q3-3`, `q3-4`, `q3-5`, `q3-6`

### Capítulo 4 · Data Lake

**Objetivo:** Describir un Data Lake por sus mecanismos y comprobarlos en el motor: el bruto se guarda tal cual, el esquema lo declara quien lee (schema-on-read), una escritura de varios pasos NO es atómica y el catálogo de carpeta decide qué archivos cuentan como publicados.

**Pregunta guía:** ¿Qué ve un lector que lista una carpeta mientras otro la está escribiendo, y qué cambia cuando un catálogo dice qué archivos forman la tabla?

**Prerrequisito:** Capítulos 1 a 3. Conceptos: esquema, formato de archivo y oráculo independiente.

**Vistas:** Explorador de almacenamiento · Explorador de metadatos

**Variantes:**

- `sin-catalogo` · Sin catálogo: el lector lista la carpeta: El bruto se guarda sin transformar, el lector declara el esquema al leer y un trabajo de escritura que reemplaza un archivo y añade otro se ejecuta paso a paso: a mitad del trabajo, quien lista la carpeta ve un estado que nunca fue una versión.
- `catalogo-carpeta` · Con catálogo de carpeta: Se registra la carpeta en un catálogo técnico y alguien deja un archivo sin registrarlo: dos lectores sobre la misma carpeta (uno que lista y otro que consulta con catálogo) devuelven resultados distintos y el oráculo señala cuál diverge.

**Conceptos núcleo:** `data-lake`, `schema-on-read` · **de apoyo:** `technical-catalog`, `file-format`, `table-format`, `query-engine`, `lakehouse`

**Guion sugerido**

- Antes de reproducir, pida predecir qué total verá un lector que consulta a mitad del trabajo.
- Sin catálogo: pida distinguir tres cosas: el bruto guardado sin validar, el esquema que declara el lector y la escritura que no es atómica.
- Insista en que la lectura intermedia no es un error del motor: es consecuencia de no tener un protocolo de publicación.
- Con catálogo: pida explicar por qué dos motores sobre la misma carpeta pueden devolver cifras distintas y cuál de las dos es la «correcta» según el oráculo.
- Cierre con el capítulo 5: un formato de tabla resuelve la publicación atómica que aquí falta.

**Conclusión del capítulo:** Lake: a mitad del trabajo, un lector que lista la carpeta ve 290.000 COP (DIVERGENTE del oráculo); al terminar ve 330.000 COP, equivalente al oráculo (Bogotá 185.000, Cali 55.000, Medellín 90.000). Sin publicación atómica, el estado intermedio existe y es visible.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: el trabajo de escritura (actualizar T001 e insertar T009) es el cambio E4 de S1, ejecutado por pasos; el estado intermedio es observable por diseño de la simulación y no describe a todo Lake (con un formato de tabla encima el perfil sería otro).
- Pérdida de actualización (lost update): sin formato de tabla el Lake no tiene CAS ni detección de conflictos, así que dos trabajos concurrentes que reescriben los mismos datos no se avisan: el último en escribir pisa al otro sin error. No es un fallo de este escenario sino la lección: los formatos de tabla (capítulos 10 y 11) existen para detectarlo.
- El catálogo del escenario es técnico (ruta, formato, esquema, archivos activos): no modela dueños, políticas ni linaje, que son gobernanza y no están en el perfil.
- Lo que el oráculo considera «publicado» es la tabla antes del archivo suelto; que ese archivo deba o no publicarse es una decisión de quien opera la carpeta, no del motor.
- Bytes y tiempos son SIMULADOS.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q4-1`, `q4-2`, `q4-3`, `q4-4`, `q4-5`, `q4-6`

### Capítulo 5 · Lakehouse

**Objetivo:** Describir un Lakehouse por sus mecanismos y comprobarlos en el motor: un formato de tabla sobre archivos en un almacén de objetos, con versiones, un puntero a la versión vigente que se cambia con una comparación atómica (CAS) y archivos candidatos que no son visibles hasta publicarse.

**Pregunta guía:** ¿Qué ve un lector mientras un escritor prepara una escritura, y qué le pasa a un segundo escritor que parte de una versión que ya cambió?

**Prerrequisito:** Capítulos 1 a 4. Conceptos: versión, manifiesto y oráculo independiente.

**Vistas:** Explorador de metadatos · Explorador de almacenamiento

**Variantes:**

- `commit` · Commit: preparar y publicar: Un escritor deja archivos candidatos en el almacén y solo después publica la versión: un lector que consulta entre ambos momentos sigue viendo la versión anterior. Enseña que los archivos y la versión son cosas distintas.
- `cas` · Dos escritores y un solo puntero: Dos escritores parten de la misma versión y publican uno tras otro: el segundo pierde la comparación del puntero y su escritura aborta, deja archivos huérfanos y no mueve la versión vigente. Enseña qué protege el CAS y qué cuesta perderlo.

**Conceptos núcleo:** `lakehouse`, `compare-and-swap` · **de apoyo:** `table-format`, `table-metadata`, `orphan-file`, `technical-catalog`, `file-format`

**Guion sugerido**

- Antes de reproducir, pida predecir qué total verá el lector mientras la escritura está preparada pero no publicada.
- Commit: pida distinguir «los archivos ya están en el almacén» de «los archivos ya forman parte de la tabla».
- CAS: pida explicar por qué el segundo escritor aborta aunque haya tocado otra clave y otro archivo.
- Pregunte qué se pierde y qué no se pierde con un aborto: los datos vigentes no se tocan; ocupan espacio los archivos huérfanos.
- Cierre contrastando con el Lake del capítulo 4: allí no existe este puntero y la lectura intermedia es posible.

**Conclusión del capítulo:** Lakehouse: mientras los archivos candidatos estaban en el almacén, el lector vio 280.000 COP (equivalente al oráculo), la versión anterior; tras publicar vio 300.000 COP (equivalente al oráculo), la versión 2. Escribir archivos y publicar una versión son pasos distintos.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Formato de tabla educativo: no emula Iceberg, Delta Lake ni Hudi. Modela solo versiones, manifiesto, un puntero vigente con CAS y archivos de datos; el protocolo real de cada producto tiene más piezas.
- Comparación CONCEPTUAL, no emulada: Iceberg registra cada versión en un árbol de metadatos (archivo de metadatos, listas de manifiestos y manifiestos) y publica cambiando de forma atómica el puntero que guarda el catálogo; Delta Lake registra las versiones en un log ordenado de transacciones junto a la tabla; Hudi lleva una línea de tiempo de instantes y ofrece tablas Copy-on-Write y Merge-on-Read. Los tres usan concurrencia optimista: cada escritor prepara sus archivos y, al confirmar, se comprueba que ningún cambio concurrente entre en conflicto con el suyo. Este módulo solo emula la versión con manifiesto, el puntero con CAS y las dos estrategias de escritura (CoW y MoR).
- Decisión del escenario: las dos escrituras concurrentes se intercalan en un orden fijo (las dos se preparan antes de que la primera se publique) y la política del segundo escritor es abortar; con la política de reintento el resultado podría ser otro.
- Los archivos huérfanos permanecen en el almacén hasta una limpieza explícita, que este capítulo no ejecuta.
- Bytes y tiempos son SIMULADOS.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q5-1`, `q5-2`, `q5-3`, `q5-4`, `q5-5`, `q5-6`

### Capítulo 6 · Formatos

**Objetivo:** Comparar cuatro formatos de archivo con el mismo contenido (qué guardan, cuánto ocupan y cuántos bytes lee la misma consulta) y distinguir un formato de archivo, que describe UN archivo, de un formato de tabla, que decide qué archivos forman una versión.

**Pregunta guía:** ¿Qué cambia cuando el mismo contenido se guarda en otro formato y qué NO puede resolver ningún formato de archivo por sí solo?

**Prerrequisito:** Capítulos 1 y 4 (Lake) y 5 (Lakehouse). Conceptos: formato de archivo y formato de tabla.

**Vistas:** Explorador de formatos de archivo · Inspector de Parquet

**Variantes:**

- `same` · Mismo contenido en CSV, JSON, Avro y Parquet: Las mismas 24 filas se guardan en los cuatro formatos y se consultan con el mismo filtro: cambian los bytes simulados que se guardan y que se leen; no cambia el resultado.
- `parquet-lake` · Dos archivos Parquet de un mismo cambio en el Lake: Desmonta «Parquet = formato de tabla»: el cambio son dos archivos Parquet puestos en dos pasos y el lector que lista entre ambos ve un estado que nunca fue una versión.
- `parquet-table` · El mismo cambio publicado por el formato de tabla: Contraste: los mismos archivos Parquet, pero publicados en un solo commit del formato de tabla; mientras tanto el lector sigue viendo la versión anterior.

**Conceptos núcleo:** `file-format`, `file-footer` · **de apoyo:** `row-group`, `table-format`, `data-skipping`, `independent-reference`

**Guion sugerido**

- Antes de reproducir, pida predecir qué formato ocupa menos y cuál lee menos bytes con el mismo filtro: no son necesariamente el mismo.
- Recorra la tabla comparativa por columnas de propiedades (orientación, tipos, identificador de campo, estadísticas) antes de mostrar los bytes.
- Abra el inspector de Parquet: pie de 32 bytes simulados, cuatro grupos de seis filas y estadísticas mínimo, máximo y nulos por columna.
- Variante «Dos archivos Parquet»: avance hasta la lectura intermedia y pregunte si el total que se ve alguna vez fue una versión.
- Variante de contraste: repita con el formato de tabla y compare qué ve el lector durante la escritura.
- Insista en que nada de esto es compresión real: la lección es qué metadatos permite leer cada formato, no cuántos bytes ocuparía un archivo de verdad.

**Conclusión del capítulo:** Con las mismas 24 filas, el tamaño simulado es CSV 816, JSON 1.056, Avro 848, Parquet 848 bytes y la consulta lee CSV 816, JSON 1.056, Avro 848, Parquet 416 bytes simulados (menos: Parquet; más: JSON). El resultado es el mismo en los cuatro formatos (3 ciudades, suma 880.000) y todos son equivalentes al oráculo independiente: el formato cambia el costo, no la respuesta.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- No hay codificación binaria ni compresión real: los tamaños y los bytes leídos son SIMULADOS con anchos fijos (txn 6 B, ciudad 8 B, importe 8 B, fecha 4 B, pie 32 B) y el sobrecoste de campo de JSON es una regla del escenario, no una medición.
- Decisión del escenario: 24 filas sin partición en cuatro grupos de seis filas; la consulta es una sola, tipada, con el mismo filtro para todos los formatos (sin SQL arbitrario).
- Un formato de archivo real tiene muchas más opciones (compresión, diccionarios, anidamiento); aquí solo se modelan las que cambian lo que el lector puede hacer: orientación, tipos, identificadores de campo y estadísticas por grupo.
- Simplificación del modelo: la cabecera de Avro lleva el esquema y en este módulo se simula con 32 bytes y con identificadores de campo (fieldId); el Avro real identifica los campos por nombre y los renombrados se resuelven con alias. Parquet lleva el pie al final del archivo y Avro la cabecera al principio.
- El «formato de tabla» del contraste es el educativo de este módulo: no describe a Iceberg, Delta Lake ni Hudi.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q6-1`, `q6-2`, `q6-3`, `q6-4`, `q6-5`

### Capítulo 7 · Particionamiento

**Objetivo:** Reconocer que particionar es elegir una clave para agrupar archivos en carpetas, comprobar con consultas reales qué consulta se beneficia de la poda por partición y cuál no, y detectar cuándo una clave de alta cardinalidad produce archivos pequeños y una explosión de carpetas.

**Pregunta guía:** ¿Qué ahorra exactamente la partición, a quién, y cuándo deja de servir?

**Prerrequisito:** Capítulos 4 (Lake) y 6 (formatos). Conceptos: archivo, carpeta y consulta con filtro.

**Vistas:** Explorador de almacenamiento

**Variantes:**

- `mes` · Partición por mes: Las mismas filas se guardan en carpetas por mes y se lanzan dos consultas distintas: una filtra por el atributo de la partición y otra por un atributo que no lo es.
- `ciudad` · Partición por ciudad: Mismos datos y mismas consultas con otra clave de partición: la poda cambia de consulta beneficiada. La clave se elige por cómo se consulta.
- `sin-particion` · Sin partición: Línea base: una sola carpeta. Sirve para medir cuánto de lo que ahorra la partición es de la partición y cuánto de otras podas.
- `alta-cardinalidad` · Partición por un atributo casi único (error): Variante de error: particionar por un atributo con un valor distinto por fila crea una carpeta y un archivo por fila. Las filas no se pierden, pero el costo sube.

**Conceptos núcleo:** `partitioning`, `small-files` · **de apoyo:** `partition-pruning`, `data-skipping`, `file-format`, `independent-reference`

**Guion sugerido**

- Antes de reproducir, pida predecir cuántos archivos abrirá cada consulta con la partición por mes.
- Recorra la variante «Partición por mes» y compare la consulta por mes con la consulta por ciudad: la misma partición ayuda a una y no a la otra.
- Cambie a «Partición por ciudad» y repita: la consulta beneficiada es otra. Pregunte cómo elegir la clave.
- Muestre «Sin partición» como línea base y compare los bytes con la consulta sin optimizaciones.
- Cierre con la variante de error: mire el árbol de carpetas y los archivos marcados como pequeños, y recuerde que el resultado sigue siendo correcto.

**Conclusión del capítulo:** Con esta disposición hay 2 carpetas, 6 archivos y 0 archivos pequeños (menos de 3 filas). La consulta por mes: abre 3 de 6 archivos (3 descartados por la ruta) y lee 160 bytes SIMULADOS, equivalente al oráculo; la consulta por ciudad: abre 6 de 6 archivos (0 descartados por la ruta) y lee 512 bytes SIMULADOS, equivalente al oráculo; la consulta por mes sin optimizaciones: abre 6 de 6 archivos (0 descartados por la ruta) y lee 816 bytes SIMULADOS, equivalente al oráculo. No hay explosión de particiones. La partición no cambia el resultado: cambia cuánto se abre.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: 24 filas, archivos de hasta 4 filas, un solo atributo de partición por variante y umbrales declarados (archivo pequeño: menos de 3 filas; explosión: más de 6 carpetas); no son valores universales.
- Bytes y tiempos son SIMULADOS con anchos fijos: la comparación entre disposiciones es cualitativa, no una medición de rendimiento.
- Las dos consultas son tipadas (sin SQL arbitrario). El escenario no reparte la partición por columnas calculadas ni modela archivos que se compactan con el tiempo.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q7-1`, `q7-2`, `q7-3`, `q7-4`, `q7-5`

### Capítulo 8 · Catálogos y metadatos

**Objetivo:** Distinguir los metadatos de tabla (esquema por identificador de campo, manifiesto con estadísticas, versiones) del catálogo técnico que apunta a la tabla, y comprobar por qué renombrar una columna no exige reescribir archivos cuando existe un identificador de campo.

**Pregunta guía:** ¿Qué sabe cada capa (archivo, metadatos de tabla, catálogo) de la tabla y qué ocurre cuando alguna de ellas queda desactualizada o no tiene identificador de campo?

**Prerrequisito:** Capítulo 5 (Lakehouse) y capítulo 6 (formatos). Conceptos: formato de tabla y catálogo técnico.

**Vistas:** Explorador de metadatos

**Variantes:**

- `catalog` · Catálogo técnico de una tabla: Se registra la tabla con propietario y administrador, se inspeccionan esquema, manifiesto y versiones, y un commit sin registrar deja el catálogo desactualizado.
- `rename-fieldid` · Renombrar una columna con identificador de campo: Desmonta «renombrar exige reescribir»: el esquema asocia el nombre nuevo al mismo identificador de campo y ningún archivo se reescribe.
- `rename-name` · Renombrar una columna en archivos CSV sin identificador: Contraejemplo: los archivos CSV solo conocen el nombre antiguo; leer por el nombre nuevo no encuentra la columna y el oráculo marca la diferencia.

**Conceptos núcleo:** `field-id`, `technical-catalog` · **de apoyo:** `table-metadata`, `table-format`, `schema-on-read`, `independent-reference`

**Guion sugerido**

- Antes de reproducir, pida predecir si renombrar una columna obliga a reescribir los archivos de datos.
- En la variante del catálogo, recorra primero los metadatos de tabla y después el catálogo: son capas distintas con responsables distintos.
- Muestre el estado «catálogo desactualizado» y pregunte quién debe registrar la nueva versión y qué política lo exige.
- En la variante por identificador de campo, compare el esquema 1 y el esquema 2: cambia el nombre y el identificador se conserva.
- En el contraejemplo, abra el Lake: sin metadatos de tabla la vista lo dice y la consulta por el nombre nuevo no encuentra la columna.
- Cierre distinguiendo catálogo técnico, metadatos de tabla y gobernanza: tres cosas distintas que a veces se confunden.

**Conclusión del capítulo:** La tabla se registra en la versión 2 con 3 archivos activos, propietario «Data Owner · Ventas» y administrador «Data Steward · Comercial». Tras un commit sin registrar la inspección informa: «el catálogo conoce la versión 1 y la vigente es 2». El catálogo es técnico: apunta a la tabla y puede quedar atrás; la política, la calidad y el acceso no los decide él.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- El catálogo es técnico y educativo: registra ubicación, esquema, archivos activos, versión y responsables, pero no aplica políticas de acceso, calidad ni retención; eso es gobernanza, que es más que el catálogo.
- Decisión del escenario: una sola tabla (fact_ventas) con ocho filas y dos commits; el contraejemplo del Lake usa archivos CSV por diseño, porque el CSV no guarda identificador de campo ni tipos.
- Los tamaños son SIMULADOS (no hay codificación binaria ni compresión real) y el «formato de tabla» es el educativo de este módulo, no Iceberg, Delta Lake ni Hudi.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q8-1`, `q8-2`, `q8-3`, `q8-4`, `q8-5`

### Capítulo 9 · Consultas y optimización

**Objetivo:** Leer el plan ejecutado de una consulta (cada operador con sus contadores reales) y distinguir cuatro mecanismos que evitan trabajo: poda de particiones, poda de proyección, descarte por estadísticas y predicate pushdown, comprobando que ninguno cambia el resultado salvo una estadística insegura.

**Pregunta guía:** ¿Cuánto trabajo evita cada mecanismo, dónde lo evita y qué ocurre si la estadística en la que confía ya no describe al archivo?

**Prerrequisito:** Capítulo 1 (estratos y perfiles). Conceptos: formato de archivo y formato de tabla.

**Vistas:** Visor del plan · Inspector de poda

**Variantes:**

- `complete` · Estadísticas completas: Todos los grupos de filas tienen estadísticas por columna: el descarte por estadísticas puede actuar sobre F5, F4.g2, F6.g2…
- `absent` · Estadísticas ausentes: Sin estadísticas no hay descarte posible: se leen los seis grupos de la partición aunque la optimización esté pedida; el resultado sigue siendo correcto.
- `incomplete` · Estadísticas incompletas (F6 sin estadísticas): F6 no tiene estadísticas ni en el pie ni en el manifiesto: se lee entero; F5 sí se descarta. Lo que falta cuesta bytes, no corrección.
- `stale-safe` · Estadísticas desactualizadas · política segura: F4 se reescribió fuera del protocolo: sus estadísticas de metadatos describen la versión 1. La política segura las ignora y abre el archivo: el resultado es correcto.
- `stale-unsafe` · Estadísticas desactualizadas · política INSEGURA (rotulada): Variante deliberadamente INSEGURA: se confía en la estadística vieja y se omite la fila de Bogotá (120.000). El oráculo lo marca divergente: nunca queda en silencio.

**Conceptos núcleo:** `partition-pruning`, `data-skipping` · **de apoyo:** `projection-pruning`, `predicate-pushdown`, `row-group`, `independent-reference`, `file-format`

**Guion sugerido**

- Antes de reproducir, pida predecir cuántos archivos se abrirán sin optimización y con cada poda.
- Recorra el plan operador por operador: cada fila de la tabla muestra solo los contadores que ese operador produjo.
- Alterne la optimización (ninguna, partición, proyección, estadísticas, todas) y compruebe que el resultado no cambia mientras bytes y archivos sí.
- Cambie a CSV: la proyección no reduce bytes porque se leen filas completas, y el motor informa por qué la ignora.
- Estadísticas desactualizadas: compare la política segura (se ignora la estadística) con la insegura (se pierde Bogotá y el oráculo lo marca).

**Conclusión del capítulo:** Lake · todas (incluye predicate pushdown): 3 archivos abiertos, 2 grupos leídos, 2 columnas, 4 filas examinadas, 160 bytes simulados (3 archivos descartados por partición, 0 por estadísticas, 4 grupos descartados, 3 filas tras pushdown). Resultado: Bogotá 120.000, Cali 200.000, Medellín 150.000, equivalente al oráculo independiente.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Los bytes y los tiempos son SIMULADOS con los anchos declarados de la especificación (txn 6 B, ciudad 8 B, importe 8 B, fecha 4 B, pie 32 B); no son bytes reales leídos por el navegador ni una medición de rendimiento.
- Decisión del escenario: 24 filas en 6 archivos de 2 grupos y una sola consulta tipada (sin SQL arbitrario); el plan sigue el orden ResolveTable, ResolveMetadata, ListOrSelectFiles, PartitionPrune, FileSkip, OpenFile, RowGroupSkip, Scan, Filter, Aggregate y Result, y un operador que el perfil no puede aplicar no aparece.
- Límite de la política segura: compara la versión del archivo del manifiesto con la de las estadísticas y, si abre el archivo, también con la del almacén (la discrepancia queda en la traza y en el veredicto); NO detecta un objeto reescrito fuera del protocolo que se descarta SIN abrirse. Eso solo lo detecta el oráculo independiente.
- La variante «insegura» existe solo para mostrar el riesgo de confiar en una estadística desactualizada: el motor por defecto usa la política segura.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q9-1`, `q9-2`, `q9-3`, `q9-4`, `q9-5`

### Capítulo 10 · Transacciones

**Objetivo:** Explicar la frontera de atomicidad de una escritura en un formato de tabla (escribir candidatos, construir la versión, validar y comparar-e-intercambiar el puntero) y comprobar en el motor qué ocurre cuando falla antes del CAS, qué ve un lector concurrente y cuándo se rechaza una escritura antes de tocar el almacén.

**Pregunta guía:** ¿En qué instante exacto se publica una escritura, qué queda en el almacén si falla antes de ese instante y qué ve un lector mientras tanto?

**Prerrequisito:** Capítulo 5 (Lakehouse) y capítulo 8 (esquemas por identificador de campo). Conceptos: versión, manifiesto, puntero current y oráculo independiente.

**Vistas:** Visor de transacciones

**Variantes:**

- `commit-atomico` · Commit atómico: cuatro fases y un solo paso que publica: Un escritor recorre las cuatro fases de la frontera de atomicidad mientras un lector consulta antes, durante y después. Enseña que escribir archivos no publica: solo el compare-and-swap del puntero lo hace.
- `fallo-antes-del-cas` · Fallo antes del commit: huérfanos y versión intacta: La escritura falla después de dejar sus archivos candidatos y antes del CAS; luego se reintenta. Enseña que un fallo no altera la versión vigente, que los archivos escritos quedan huérfanos y que reintentar no los limpia.
- `lector-concurrente` · Lector concurrente: aislamiento por snapshot: Un lector fija su snapshot, un escritor publica y el lector sigue leyendo su versión mientras un lector nuevo ve la publicada. Enseña que un lector nunca ve una escritura a medias ni cambia de versión a mitad de su lectura.
- `esquema-incompatible` · Esquema incompatible rechazado: Un cambio de tipo de texto a número se rechaza antes de escribir ningún archivo; un cambio compatible sí se publica. Enseña que las invariantes se validan antes del CAS y que un rechazo no deja rastro en el almacén.

**Conceptos núcleo:** `compare-and-swap`, `snapshot-isolation` · **de apoyo:** `orphan-file`, `table-format`, `table-metadata`, `independent-reference`, `snapshot`

**Guion sugerido**

- Antes de reproducir, pida predecir qué verá un lector que consulta justo después de que el escritor deja sus archivos y antes del CAS.
- Avance fase por fase: pida nombrar la fase que publica y por qué las otras tres no cambian lo que ve un lector.
- En el fallo antes del commit, compare la versión vigente y el estado de los archivos antes y después del fallo, y luego tras el reintento.
- Con el lector concurrente, pregunte qué pasaría si el lector listara la carpeta en lugar de leer una versión (conecte con el Lake del capítulo 4).
- Con el esquema incompatible, contraste «rechazada» con «abortada»: aquí nunca se escribió nada y nunca se llegó al CAS.
- Cierre recordando lo que el CAS NO hace: no limpia archivos, no ordena escritores y no ofrece durabilidad física.

**Duración sugerida:** 50 min

**Preparación**

- Repase el capítulo 5 (Lakehouse): versión, manifiesto y puntero current.
- Tenga a mano la distinción entre archivo escrito, archivo referenciado y archivo huérfano.

**Secuencia en el simulador**

- Variante «commit atómico»: avance fase por fase y pida señalar cuál fase publica antes de llegar al CAS.
- Variante «fallo antes del commit»: pida predecir la versión vigente y el estado de los archivos tras el fallo, y luego tras el reintento.
- Variante «lector concurrente»: pida explicar por qué el lector que empezó antes sigue leyendo su versión.
- Variante «esquema incompatible»: contraste el rechazo (sin archivos) con el cambio compatible (nueva versión de esquema).

**Para discutir**

- ¿Qué garantiza el CAS y qué no garantiza (limpieza, orden entre escritores, durabilidad física)?
- ¿Quién debería limpiar los huérfanos y cuándo es seguro hacerlo?
- ¿Qué cambia para un lector si la escritura fuera visible al listar, como en un Lake sin formato de tabla?

**Errores frecuentes**

- Creer que escribir los archivos es publicar.
- Creer que un fallo deja la tabla «a medias».
- Creer que reintentar limpia los archivos del intento fallido.
- Confundir aislamiento por snapshot con bloqueo de los lectores.

**Cómo evaluar**

- Pida al estudiante dibujar la línea de tiempo de una escritura fallida con el estado del almacén en cada fase.
- Use las preguntas del capítulo en modo Evaluación y verifique que justifiquen con la evidencia visible.

**Conclusión del capítulo:** Con los archivos candidatos en el almacén (1) y la versión candidata construida, el lector aún vio 280.000 COP (equivalente al oráculo); tras el CAS vio 300.000 COP (equivalente al oráculo) y la versión vigente pasó a V2. Solo la fase 4 publica.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Formato de tabla educativo: modela versiones, manifiesto, un puntero vigente con CAS y archivos de datos; no emula el protocolo de Iceberg, Delta Lake ni Hudi.
- ACID observable en este simulador: atomicidad del puntero, invariantes declaradas, aislamiento por snapshot y durabilidad solo del estado simulado (la aplicación en memoria no ofrece durabilidad física).
- Decisión del escenario: el fallo se inyecta con una opción del motor (antes del CAS) y los actores se intercalan en un orden fijo; no se modelan relojes reales, bloqueos ni niveles de aislamiento adicionales.
- Un rechazo previo al CAS (esquema) no suma al contador de abortos del CAS: el contador cuenta CAS fallidos.
- Bytes y tiempos son SIMULADOS.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q10-1`, `q10-2`, `q10-3`, `q10-4`, `q10-5`

### Capítulo 11 · Concurrencia

**Objetivo:** Predecir y comprobar en el motor qué ocurre cuando dos escritores parten de la misma versión según su política de conflicto (abort, retry, fail-on-any) y lo que tocan (claves disjuntas, misma clave, mismo archivo, inserciones de la misma clave), y verificar que el resultado final coincide siempre con el oráculo.

**Pregunta guía:** ¿Qué escritor gana, qué le pasa al perdedor y qué ve cada lector cuando dos escrituras parten de la misma versión?

**Prerrequisito:** Capítulo 10 (Transacciones). Conceptos: CAS, versión base, archivo huérfano y oráculo independiente.

**Vistas:** Visor de transacciones

**Variantes:**

- `abort-disjuntas` · Abort con claves disjuntas: A actualiza T001 y B actualiza T003, con política abort para B. Enseña que abort rechaza a B aunque no haya conflicto lógico: basta con que la versión base haya cambiado.
- `retry-disjuntas` · Retry con claves disjuntas: Mismo caso con política retry: B revalida contra la versión nueva, no encuentra conflicto y publica tras un reintento. Enseña que reintentar es seguro cuando las escrituras no se tocan.
- `fail-on-any-disjuntas` · Fail-on-any con claves disjuntas: Mismo caso con fail-on-any: B falla ante cualquier cambio concurrente. Enseña el extremo conservador de las políticas y su coste en escrituras perdidas.
- `retry-misma-clave` · Retry con la misma clave: A y B actualizan T001: el reintento revalida y encuentra conflicto por clave y por archivo, así que B aborta. Enseña que reintentar no resuelve un conflicto real.
- `retry-mismo-archivo` · Retry con claves distintas en el mismo archivo: A actualiza T001 y B actualiza T002, ambas en el mismo archivo con Copy-on-Write: el conflicto es por archivo, no por clave. Enseña que la granularidad del conflicto depende de cómo se reescriben los archivos.
- `retry-appends-misma-clave` · Retry con dos inserciones de la misma clave: A y B insertan T008: el rebase revalida las invariantes y aborta por clave duplicada. Enseña que dos appends solo parecen independientes.

**Conceptos núcleo:** `optimistic-concurrency`, `conflict-policy` · **de apoyo:** `compare-and-swap`, `orphan-file`, `snapshot-isolation`, `table-format`, `independent-reference`

**Guion sugerido**

- Antes de reproducir cada variante, pida predecir si B publica y con cuántos reintentos.
- Compare las tres variantes de claves disjuntas: cambian solo la política y el resultado de B.
- Con la misma clave, pregunte por qué retry no ayuda y qué tendría que hacer la aplicación.
- Con el mismo archivo, pregunte qué cambiaría si la tabla usara Merge-on-Read (conecte con el capítulo 9).
- Con las inserciones de la misma clave, haga notar que la invariante se comprueba al reintentar.
- En todas las variantes, verifique que el lector con snapshot fijo no cambia y que el veredicto final es equivalente al oráculo.

**Duración sugerida:** 50 min

**Preparación**

- Repase el capítulo 10: las cuatro fases y el CAS.
- Prepare el contraste entre conflicto por clave, por archivo y por invariante.

**Secuencia en el simulador**

- Empiece por las tres variantes de claves disjuntas: solo cambia la política de B; pida predecir el resultado de cada una.
- Siga con la misma clave y con el mismo archivo: pida distinguir qué colisiona en cada caso.
- Cierre con las dos inserciones de la misma clave: pida explicar por qué un append no es siempre independiente.

**Para discutir**

- ¿Cuándo es preferible abort a retry y cuándo fail-on-any?
- ¿Qué cambiaría si la tabla reescribiera filas individuales en lugar de archivos completos?
- ¿Qué coste tiene perder el CAS (huérfanos, trabajo repetido) frente a bloquear a los demás escritores?

**Errores frecuentes**

- Creer que dos escrituras sobre claves distintas nunca entran en conflicto.
- Creer que retry siempre termina publicando.
- Creer que el escritor perdedor deja efectos parciales en la versión vigente.

**Cómo evaluar**

- Pida una tabla con política, qué tocan A y B, resultado de B y motivo, para las seis variantes.
- Use las preguntas en modo Evaluación y exija citar la evidencia visible.

**Conclusión del capítulo:** A publicó primero. B abortó (conflict); conflicto: ninguna (la base cambió, pero nada colisiona). La versión vigente es V2, el lector final suma 290.000 COP (equivalente al oráculo), el lector con snapshot fijo sigue en 280.000 COP y quedan 2 huérfanos.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Formato de tabla educativo: la regla de conflicto (claves, archivos reescritos, particiones, esquema e invariantes) es una simplificación de los productos reales y no declara serializabilidad.
- Decisión del escenario: A y B se preparan antes de que A publique y A siempre gana; no se exploran todos los órdenes posibles ni se modelan relojes o reintentos con espera.
- El mismo archivo implica conflicto solo porque la tabla reescribe archivos completos (Copy-on-Write); con otra estrategia de escritura el resultado cambiaría.
- Las métricas de commits y abortos salen de los contadores del motor y cuentan CAS; los conflictos y reintentos salen del resultado de cada escritura.
- Bytes y tiempos son SIMULADOS.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q11-1`, `q11-2`, `q11-3`, `q11-4`, `q11-5`, `q11-6`

### Capítulo 12 · Versionado y time travel

**Objetivo:** Explicar el versionado de una tabla por sus mecanismos y comprobarlo en el motor: cada publicación crea una instantánea inmutable, una consulta puede leer la versión que fija, un rollback publica una versión nueva sin borrar historial, la retención expira versiones y limita el time travel, y una versión anterior se lee con su propio esquema.

**Pregunta guía:** ¿Qué conserva una tabla versionada, durante cuánto tiempo y qué ocurre cuando se pide una versión que ya no existe, o cuando se pierde el almacén que la guardaba?

**Prerrequisito:** Capítulo 5 (Lakehouse), capítulo 8 (metadatos de tabla) y capítulo 10 (transacciones). Conceptos: instantánea de versión y consulta de versiones anteriores.

**Vistas:** Explorador de snapshots

**Variantes:**

- `reads` · Leer cada versión de la tabla: La tabla pasa de la versión 1 a la 5 (S1) y cada consulta fija la versión que lee. Enseña que una versión es una instantánea inmutable: leerla no mueve el puntero ni toca el estado vigente.
- `rollback` · Deshacer un cambio publicando una versión nueva: El último cambio se considera un error y se restaura el manifiesto de una versión anterior. Desmonta «volver atrás borra lo posterior»: el rollback es una publicación nueva y el historial sigue ahí.
- `retention` · Expirar versiones y limpiar archivos: Una ventana de retención expira versiones, la limpieza elimina solo los archivos que ninguna versión retenida usa y, al final, se pierde el almacén. Enseña los límites del time travel: acotado por la retención y no es una copia de seguridad.
- `schema-history` · Leer una versión anterior con su esquema: Se renombra una columna y se añade otra opcional. Una versión anterior se lee con el esquema con que se escribió: su nombre viejo funciona y el nuevo no existe en ella, mientras que la columna añadida es nula en las filas antiguas.
- `lake` · Intentar leer una versión anterior en un Lake: Contraejemplo: sin formato de tabla el Lake solo conoce lo que hay ahora en la carpeta. Pedir una versión anterior no devuelve el estado vigente ni cero: informa que el perfil no conserva historial.

**Conceptos núcleo:** `snapshot`, `time-travel` · **de apoyo:** `table-metadata`, `table-rollback`, `version-expiration`, `orphan-file`, `field-id`

**Guion sugerido**

- Antes de reproducir, pida predecir qué total devolverá la consulta a la versión 2 y si moverá el puntero de la tabla.
- En la variante de lectura, use la matriz de manifiestos para mostrar qué archivos comparten dos versiones consecutivas y cuáles reescribió el cambio.
- En el rollback, pregunte cuántas versiones habrá después y de qué versión será el padre de la nueva.
- En la retención, contraste «expirar» (metadatos) con «limpiar» (archivos) y pregunte por qué un archivo viejo puede seguir existiendo.
- Cierre la retención con la pérdida del almacén: todas las versiones se pierden juntas porque viven en él.
- En el esquema histórico, compare el nombre antiguo y el nuevo sobre la versión 1 y explique por qué no hay contradicción.
- Cierre con el Lake: pida el estado de hace un momento y observe que ni siquiera existe como versión.

**Duración sugerida:** 40 min

**Preparación**

- Recuerde el capítulo 5: una versión se publica con un solo paso atómico sobre el puntero.
- Decida con qué variante empieza; la de lectura por versión sirve de base para las demás.
- Tenga a mano la distinción entre versión (metadatos) y archivo (almacén).

**Secuencia en el simulador**

- Variante de lectura: pida predecir el total de la versión 2 antes de ejecutar su consulta.
- Muestre la matriz de manifiestos: qué archivos comparten dos versiones consecutivas y cuáles cambian.
- Variante de rollback: haga que el grupo decida cuál versión restaurar y qué número tendrá la nueva.
- Variante de retención: expire, consulte lo expirado y limpie; observe qué archivos sobreviven y por qué.
- Cierre con la variante del esquema histórico y con el contraejemplo del Lake.

**Para discutir**

- ¿Por qué una versión es inmutable y qué ganan los lectores con ello?
- ¿Qué diferencia hay entre expirar una versión y borrar sus archivos?
- ¿Cuánto historial necesita conservar su organización y quién decide la ventana de retención?

**Errores frecuentes**

- Creer que el rollback borra las versiones posteriores.
- Creer que una versión expirada devuelve el estado vigente o cero.
- Creer que time travel sustituye a una copia de seguridad.
- Creer que una versión anterior se lee con el esquema vigente.

**Cómo evaluar**

- Pida que expliquen con la evidencia de la ejecución por qué la consulta a una versión expirada no devuelve ni cero ni el estado vigente.
- Pida que justifiquen qué archivos puede eliminar la limpieza y cuáles no.
- Use las preguntas del capítulo en modo evaluación con el candado puesto.

**Conclusión del capítulo:** Cada consulta leyó la versión que fijó: V1 280.000, V2 300.000, V3 315.000, V4 240.000, V5 290.000; la vigente (V5) devuelve 290.000 COP. Las 6 versiones siguen retenidas y las consultas a versiones anteriores no movieron el puntero. Versiones consecutivas comparten archivos: V4 y V5 tienen 3 en común.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: la ventana de retención de la variante de expiración (las dos últimas versiones) y la versión restaurada en el rollback son elecciones didácticas, no valores recomendados.
- El reloj es lógico (un tick por evento de dominio) y los bytes son SIMULADOS; no hay copias de seguridad, replicación ni durabilidad física: la pérdida del almacén es un incidente simulado.
- No se modela la lectura de una versión por fecha ni etiquetas o ramas de versiones; el formato de tabla es el educativo de este módulo, no Iceberg, Delta Lake ni Hudi.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q12-1`, `q12-2`, `q12-3`, `q12-4`, `q12-5`, `q12-6`, `q12-7`

### Capítulo 13 · Escrituras y compactación

**Objetivo:** Comparar las estrategias de escritura (append, overwrite, merge, Copy-on-Write y Merge-on-Read) por los archivos que escriben y los que las consultas deben leer, y comprobar que la compactación reduce los archivos abiertos sin cambiar el resultado, que puede fallar o perder un conflicto, y que la limpieza de huérfanos no borra lo que una escritura en curso necesita.

**Pregunta guía:** ¿Dónde paga cada estrategia el trabajo (al escribir o al leer), qué cambia una compactación y qué debe respetar la limpieza de archivos?

**Prerrequisito:** Capítulo 5 (Lakehouse: commit atómico) y capítulo 7 (archivos pequeños). Conceptos: Merge-on-Read y compactación.

**Vistas:** Visor de compactación

**Variantes:**

- `estrategias` · Estrategias de escritura: Una tabla particionada por fecha recibe un append, un merge (upsert), un overwrite de una partición y un overwrite de toda la tabla. Enseña qué archivos reemplaza cada estrategia y que ninguna duplica efectos: el oráculo confirma el total tras cada una.
- `cow-vs-mor` · Copy-on-Write frente a Merge-on-Read: Tres tablas gemelas reciben el mismo UPDATE y el mismo DELETE: una reescribe los archivos afectados, otra añade archivos de borrado por posición y otra por igualdad de clave. Enseña dónde se paga el trabajo (escritura o lectura) con el mismo resultado lógico.
- `archivos-pequenos` · Archivos pequeños y compactación: Cinco appends de una fila dejan una tabla con seis archivos; la compactación los reescribe como una versión nueva con el mismo conjunto lógico. Enseña el efecto en archivos abiertos y que los archivos antiguos siguen disponibles para la versión anterior.
- `fallo-y-limpieza` · Fallo, conflicto y limpieza de huérfanos: Una compactación falla antes del CAS, otra pierde contra un UPDATE concurrente, y la limpieza de huérfanos respeta una escritura en curso por su umbral de antigüedad. Enseña que mantener la tabla es escribir en ella y que la limpieza no puede borrar lo que alguien aún necesita.

**Conceptos núcleo:** `merge-on-read`, `compaction` · **de apoyo:** `copy-on-write`, `small-files`, `orphan-file`, `compare-and-swap`, `table-format`, `independent-reference`

**Guion sugerido**

- Antes de reproducir cada variante, pida predecir qué archivos escribe y cuáles retira la operación siguiente.
- Estrategias: contraste el overwrite de una partición con el de la tabla completa mirando qué archivos conserva cada uno.
- Copy-on-Write frente a Merge-on-Read: compare, en la tabla de comparación, bytes escritos con archivos de borrado leídos por la consulta.
- Archivos pequeños: reproduzca la consulta antes y después de compactar y observe que el resultado no cambia, solo los archivos abiertos.
- Fallo y limpieza: detenga la reproducción ante la escritura en curso y pida decidir qué debe borrar la limpieza.
- Cierre recordando que mantener una tabla (compactar, limpiar) es escribir en ella y se rige por las mismas reglas de commit.

**Duración sugerida:** 50 min

**Preparación**

- Repase los capítulos del commit por intercambio del puntero y de las versiones retenidas: la compactación es una escritura más y se apoya en ambos.
- Decida qué variante proyectará primero; las cuatro son independientes.

**Secuencia en el simulador**

- Estrategias: pida predecir qué archivos reemplaza cada escritura antes de reproducirla, y compare con la tabla de operaciones.
- Copy-on-Write frente a Merge-on-Read: pida que cada grupo defienda una estrategia para una tabla con muchas actualizaciones y otra con muchas lecturas.
- Archivos pequeños: compare los archivos abiertos antes y después de compactar; abra después la versión anterior y pregunte por qué sus archivos siguen ahí.
- Fallo y limpieza: provoque el fallo antes del CAS y pregunte qué ve un lector; después deje que la limpieza intente borrar y observe qué protege el umbral.

**Para discutir**

- ¿Por qué ninguna estrategia puede duplicar efectos monetarios aunque escriba archivos distintos?
- ¿Cuándo conviene cambiar el costo de escritura por el de lectura, y cuándo compactar?
- ¿Qué haría falta para limpiar huérfanos sin ayuda de un umbral de antigüedad?

**Errores frecuentes**

- Creer que compactar cambia el resultado de las consultas: solo cambia los archivos.
- Creer que Merge-on-Read no reescribe nada nunca: la compactación lo hace después.
- Creer que un huérfano es un archivo corrupto: es un archivo sin versión que lo referencie.
- Creer que limpiar huérfanos es seguro con cualquier umbral.

**Cómo evaluar**

- Que el estudiante explique con un contador de la ejecución dónde pagó el trabajo cada estrategia.
- Que identifique qué archivos debe conservar la limpieza y por qué.
- Que distinga fallo antes del CAS (huérfanos) de conflicto (CAS perdido).

**Conclusión del capítulo:** La sobrescritura de la partición fecha=2026-12-03 quita 1 archivo y añade 1 archivo; el merge publica la versión 3 con total 355.000 COP y el overwrite de toda la tabla deja 30.000 COP, todos equivalente al oráculo. Ninguna estrategia duplicó efectos: cambian los archivos escritos, no el conjunto lógico que el oráculo reconstruye.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Decisión del escenario: el tamaño objetivo de la compactación y el umbral de «archivo pequeño» son parámetros declarados del escenario (bytes SIMULADOS), no valores universales; los tamaños salen de anchos fijos y no hay compresión real.
- Decisión del escenario: la limpieza de huérfanos usa el reloj lógico del dominio (un tick por evento) y su umbral es el único mecanismo de protección de una escritura en curso; un sistema real combina varios.
- La comparación entre Copy-on-Write y Merge-on-Read usa tablas de cinco filas: las magnitudes absolutas no se extrapolan; lo que se observa es la dirección del costo (escritura frente a lectura).
- El escenario no muestra una compactación que empeore la lectura: con estos datos las consultas leen igual o menos tras compactar; mezclar rangos de valores podría perder descarte por estadísticas, y aquí solo se declara.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q13-1`, `q13-2`, `q13-3`, `q13-4`, `q13-5`, `q13-6`

### Capítulo 14 · Rendimiento y costos

**Objetivo:** Comprobar con el motor qué cambia y qué no al separar el cómputo del almacenamiento (cola, plazas, escalado 1/2/4 y límites) y decidir con una sola fórmula de costo ilustrativo qué arquitectura conviene a cada carga, sabiendo que el ganador depende de supuestos declarados y que a veces ninguna cumple las restricciones.

**Pregunta guía:** ¿Qué mejora al añadir cómputo, qué no mejora, y cómo se comprueba que el ganador de una carga no depende de que alguien haya manipulado la fórmula sino de sus supuestos?

**Prerrequisito:** Capítulos 5 (Lakehouse) y 9 (consultas y optimización). Conceptos: separación de almacenamiento y cómputo y unidad de costo ilustrativa.

**Vistas:** Comparador de cargas y costos

**Variantes:**

- `separacion-computo` · Separar el cómputo del almacenamiento: La misma ráfaga de consultas contra 1, 2 y 4 unidades de cómputo, un intento de escalar fuera de ese conjunto y dos motores que leen el mismo almacenamiento. Enseña qué mejora y qué no mejora al añadir cómputo.
- `cargas-de-trabajo` · Cinco cargas, una sola fórmula: Cinco cargas de trabajo normativas evaluadas en los tres perfiles y en una combinación híbrida con la misma fórmula de costo: el ganador emerge de la fórmula y a veces no existe. Enseña que ninguna arquitectura gana siempre.
- `sensibilidad-supuesto` · Cambiar un supuesto: Las cinco cargas se evalúan, se cambia un solo supuesto declarado y se evalúan de nuevo. Enseña que la decisión depende de supuestos que hay que declarar y probar, no de una verdad de cada arquitectura.

**Conceptos núcleo:** `compute-storage-separation`, `illustrative-cost-unit` · **de apoyo:** `object-storage`, `query-engine`, `lakehouse`, `independent-reference`

**Guion sugerido**

- Antes de reproducir la variante de cómputo, pida predecir cuántos clientes de la ráfaga esperan con 1, 2 y 4 unidades y si alguno se rechaza.
- Insista en que escalar no acelera una consulta individual: compare el tiempo de servicio de una consulta aislada con la respuesta del peor cliente.
- Pida explicar por qué «dos motores sobre el mismo almacenamiento» no significa «mismo costo ni mismo tiempo»: cada motor trae su configuración.
- En las cargas, pida predecir el ganador antes de abrir el desglose; después busque qué parámetro explica la diferencia.
- Con W-NONE discuta que «ninguna opción cumple» es un resultado válido de la decisión, no un fallo del simulador.
- En la variante de sensibilidad, pida adivinar qué carga cambia antes de mostrar el resultado y qué supuesto habría que defender para sostener la decisión.

**Duración sugerida:** 50 min

**Preparación**

- Repase el capítulo 5 (Lakehouse) y el 9 (qué cuenta una consulta: archivos abiertos y bytes simulados).
- Tenga a mano la fórmula única de costo y la tabla de parámetros con su supuesto declarado.

**Secuencia en el simulador**

- Variante de cómputo: ráfaga contra 1, 2 y 4 unidades, escalado rechazado y dos motores.
- Variante de cargas: parámetros, cinco cargas y el desglose de cada opción.
- Variante de sensibilidad: cambiar un supuesto y comparar antes y después.

**Para discutir**

- ¿Qué mejora al añadir unidades de cómputo y qué no? ¿Por qué la cola puede seguir desbordándose?
- ¿Qué significa que ninguna arquitectura cumpla las restricciones de una carga?
- ¿Qué supuesto defendería para sostener su decisión y cómo lo comprobaría?

**Errores frecuentes**

- Creer que separar almacenamiento y cómputo es exclusivo del Lakehouse o que escala sin límite.
- Creer que el Lakehouse (o el Warehouse) siempre es más barato.
- Leer los costos ilustrativos como precios de un proveedor.

**Cómo evaluar**

- Pida el ganador de una carga con su desglose y el parámetro que lo explica.
- Pida un supuesto cuyo cambio invierta una decisión y la evidencia en el simulador.

**Conclusión del capítulo:** Con 40 consultas simultáneas, 1 unidad (5 plazas) rechaza 3 por sobrecarga; con 2 unidades el peor cliente responde en 212 ms SIMULADOS y con 4 en 106 ms. Pedir 8 unidades se rechaza: no hay escalabilidad ilimitada. Sobre el mismo almacenamiento, el Lakehouse responde al peor cliente en 424 ms y el Lake en 783 ms.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Los costos son ILUSTRATIVOS: milli-uc enteras (milésimas de unidad de costo), sin precios, proveedores ni productos reales. Los precios por perfil son supuestos declarados del módulo (cada parámetro dice el suyo) y cambiarlos puede cambiar el ganador.
- La cola es un modelo educativo con tiempos SIMULADOS: cada consulta usa el ancho de banda de una unidad, escalar solo añade plazas de ejecución y no se afirma escalabilidad ilimitada (solo 1, 2 o 4 unidades).
- Decisión del escenario: las cargas son cinco casos normativos con cantidades declaradas (consultas, kB, clientes en el pico, objetivo de latencia) y la demanda por consulta es la medida por el motor en la consulta de ventas por ciudad; no representan una empresa concreta.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q14-1`, `q14-2`, `q14-3`, `q14-4`, `q14-5`, `q14-6`, `q14-7`

### Capítulo 15 · Gobernanza y decisión arquitectónica

**Objetivo:** Aplicar roles, una única clasificación de atributos, enmascaramiento, minimización, auditoría y retención sobre el mismo dato, y justificar una decisión arquitectónica por criterios (sin asumir que un perfil gana siempre), reconociendo que los controles del simulador son simulados.

**Pregunta guía:** ¿Quién puede ver qué, con qué máscara y con qué evidencia, y cómo se elige entre Warehouse, Lake, Lakehouse o una combinación cuando se razona por criterios y no por preferencia?

**Prerrequisito:** Capítulos 8 (catálogo técnico) y 14 (costos ilustrativos). Conceptos: clasificación de datos y auditoría de acceso.

**Vistas:** Inspector de gobernanza

**Variantes:**

- `roles` · Quién accede a qué zona: Siete roles probados en cuatro zonas (bruto, publicado, catálogo, auditoría) y dos lecturas reales del Analista: agregado por ciudad permitido y detalle por cliente rechazado. Enseña mínimo privilegio y minimización.
- `classification` · Clasificar para enmascarar: Una sola tabla de clasificación de la que derivan máscaras, retención y rechazos; el mismo detalle de ventas lo reciben distinto el Data Engineer, el Data Scientist y el Analista. Enseña que enmascarar y minimizar son consecuencias de clasificar.
- `audit` · Dejar evidencia y vencer: Siete intentos de acceso (los rechazos también quedan registrados), la revisión del Auditor y la retención evaluada en dos instantes lógicos. Enseña que auditar es dejar evidencia y que la retención depende de la clasificación del atributo más sensible.
- `decision` · Elegir una arquitectura para cada carga: Cinco cargas normativas evaluadas por criterios con la misma fórmula: el ganador emerge y no siempre es el mismo; en una carga ninguna opción cumple. Desmonta «el Lakehouse siempre gana».

**Conceptos núcleo:** `data-classification`, `access-audit` · **de apoyo:** `data-masking`, `data-minimization`, `retention`, `data-owner`, `data-steward`, `technical-catalog`, `architecture-decision`

**Guion sugerido**

- Antes de avanzar, pida predecir qué zonas puede leer cada rol; la matriz confirma o corrige.
- Insista en que cada celda de la matriz es una decisión real del motor y que todas quedaron en la bitácora.
- En la variante de clasificación, compare tres lectores del mismo detalle: claro, enmascarado y minimizado.
- En la variante de auditoría, pregunte qué se perdería si la bitácora solo guardara los accesos permitidos.
- En la variante de decisión, pida justificar por criterios cumplidos e incumplidos, y señale la carga donde ninguna opción cumple.
- Cierre diciendo que gobernar es definir y hacer cumplir políticas; el catálogo y la clasificación solo las hacen posibles.

**Duración sugerida:** 60 min

**Preparación**

- Repase el capítulo 8 (catálogo técnico) y el 14 (costos ilustrativos): aquí se usan sus resultados.
- Tenga presente que todos los controles del simulador son simulados y que no sustituyen a un sistema de identidades.

**Secuencia en el simulador**

- Variante de roles: pida predecir qué zonas ve cada rol antes de avanzar, y compare con la matriz.
- Variante de clasificación: contraste lo que recibe cada rol con el mismo detalle de ventas.
- Variante de auditoría: pida contar de antemano los rechazos y verifique con la bitácora; luego observe la retención en los dos instantes.
- Variante de decisión: avance carga por carga y pida justificar la elección por criterios antes de ver la recomendación.

**Para discutir**

- ¿Por qué el Administrador de plataforma ve el catálogo pero no el contenido?
- ¿Qué cambia si se reclasifica un atributo? ¿Qué se deriva automáticamente?
- ¿Qué evidencia necesita un auditor y por qué los rechazos importan tanto como los accesos permitidos?
- ¿Qué criterio descarta una opción aunque sea la más barata?

**Errores frecuentes**

- Creer que tener catálogo equivale a gobernar.
- Creer que enmascarar es cifrar o que clasificar protege por sí solo.
- Creer que el Lakehouse (o cualquier perfil) gana siempre.
- Creer que la auditoría impide el acceso.

**Cómo evaluar**

- Que el estudiante explique una decisión de acceso con su motivo y la ubique en la bitácora.
- Que justifique una recomendación arquitectónica nombrando los criterios cumplidos e incumplidos y sin apelar a una preferencia por un perfil.

**Conclusión del capítulo:** El Analista accede a 2 de 4 zonas (publicado, catálogo) y se le rechazan bruto, auditoría. Su consulta por ciudad devuelve Bogotá 175.000 (se suprimieron 2 grupo(s) con menos de 2 filas: umbral mínimo de celda) (equivalente al oráculo); la consulta por cliente se rechaza: «minimización: cliente: Restringido — identificador seudónimo de una persona: permite reidentificar al cruzarlo con otras fuentes; el rol Analista solo recibe agregados y dimensiones». Todas las decisiones quedaron en la bitácora (30 entradas, 11 rechazos). Los controles son simulados.

**Limitaciones**

- Warehouse, Lake y Lakehouse son perfiles arquitectónicos definidos por capacidades «en este perfil simulado»: no describen productos comerciales ni son categorías mutuamente excluyentes.
- Los controles de acceso, el enmascaramiento y la auditoría son SIMULADOS: no protegen nada real, no cifran, y no sustituyen a un sistema de gestión de identidades. El catálogo técnico (capítulo 8) no es la gobernanza completa.
- La seudonimización simulada es un hash determinista sin clave: es reversible por diccionario (se calcula el hash de cada identificador candidato y se compara), así que NO anonimiza ni protege de quien conozca el espacio de identificadores. Una protección real exigiría un HMAC con clave custodiada o una tokenización con bóveda, fuera de este módulo.
- Minimización: los roles de solo agregados no reciben min/max/primeros de identificadores y solo reciben celdas con al menos 2 filas (umbral mínimo de celda, k = 2); los grupos más pequeños se suprimen y la supresión se informa. Es una defensa simple, no garantiza anonimato (k-anonimato) frente a consultas diferenciales repetidas. Además, a un rol restringido se le ocultan en la traza los valores de partición de columnas no autorizadas (por ejemplo «cliente=***») y los contadores de filas cuando hubo supresión; aun así, el resto de la traza (archivos abiertos, mínimos y máximos, diferencias entre consultas) permite reconstruir parte de lo suprimido: es una limitación declarada y no se intenta resolver.
- Decisión del escenario: la gobernanza del módulo no depende del perfil (las mismas políticas aplican en Warehouse, Lake y Lakehouse), por eso «gobernanza» es un criterio que no discrimina entre ellos; sí discriminan las capacidades de D.4.
- La retención usa el reloj lógico y dos instantes elegidos por el escenario; las ventanas son las de la clasificación y no corresponden a ninguna norma.
- Las cargas, las cantidades y los precios de la decisión arquitectónica son ILUSTRATIVOS (milli-uc), sin proveedores ni precios reales; la recomendación vale para esos supuestos y cambia si cambian.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q15-1`, `q15-2`, `q15-3`, `q15-4`, `q15-5`, `q15-6`, `q15-7`, `q15-8`

### Capítulo 16 · Laboratorio

**Objetivo:** Diseñar un experimento paramétrico sobre el motor real (parámetros solicitados, aceptados y efectivos), registrar una hipótesis antes de ejecutar, interpretar el resultado frente al oráculo y las métricas SIMULADAS, reconocer los límites declarados del laboratorio y recorrer los incidentes con su causa, evidencia y recuperación.

**Pregunta guía:** ¿Qué se ejecuta realmente cuando se piden valores, qué dicen las métricas medidas frente al oráculo, cuándo se rechaza un experimento y qué incidentes se recuperan dentro del sistema?

**Prerrequisito:** Capítulos 9 (consultas y optimización), 12 (versionado), 13 (escrituras y compactación) y 14 (costos ilustrativos). Conceptos: hipótesis evaluable y resultado de la recuperación.

**Vistas:** Inspector de poda (con el espacio de trabajo del laboratorio)

**Variantes:**

- `laboratorio` · Laboratorio paramétrico: El estudiante pide valores y ve cómo pasan de solicitados a aceptados y a efectivos (cada ajuste con su motivo) antes de ejecutar; el resultado se compara con el oráculo y las métricas medidas son SIMULADAS. Enseña que lo que se ejecuta es lo efectivo, no lo pedido.
- `hipotesis` · Hipótesis antes de ejecutar: Se registra una hipótesis antes de ejecutar y se evalúa contra la misma carga sin optimizaciones: confirmada, refutada o no evaluable. Enseña a predecir antes de medir.
- `limites` · Límites del laboratorio: Un experimento por encima de la capacidad oficial y con demasiadas rondas se rechaza ANTES de ejecutar, con el motivo visible; así la interfaz no se bloquea. Enseña que un límite declarado es una decisión de diseño, no un error.
- `incidentes` · Catálogo de incidentes: Dieciocho incidentes con causa, activación, evidencia observada, impacto, recuperación y resultado (converge, requiere recuperación externa o no disponible). Enseña que algunas fallas se recuperan dentro del sistema y otras no.

**Conceptos núcleo:** `lab-hypothesis`, `recovery-outcome` · **de apoyo:** `independent-reference`, `small-files`, `compaction`, `data-skipping`, `partition-pruning`

**Guion sugerido**

- Antes de ejecutar, pida predecir qué parámetros ajustará el motor y por qué.
- Escribir en el formulario no ejecuta nada: el cálculo ocurre solo al pulsar «Ejecutar», y mientras tanto se muestra «Ejecutando…».
- Compare siempre solicitado, aceptado y efectivo: lo que se ejecuta es lo efectivo, y cada ajuste lleva su motivo.
- Registre la hipótesis ANTES de ejecutar y evalúela con los números medidos; una hipótesis refutada enseña tanto como una confirmada.
- Suba los registros y las rondas hasta ver el aviso y el rechazo: el límite protege la interfaz y su motivo queda visible.
- En los incidentes, distinga lo declarado (lo que debe observarse) de lo observado (lo que el motor midió).

**Duración sugerida:** 60 min

**Preparación**

- Repase los capítulos 9 (consultas y optimización), 13 (escrituras y compactación) y 14 (costos ilustrativos): el laboratorio los combina.
- Recuerde al grupo que los bytes y los tiempos son SIMULADOS y que el cálculo ocurre en el navegador: el laboratorio tiene límites declarados.

**Secuencia en el simulador**

- Variante del laboratorio: pida predecir qué ajustará el motor antes de avanzar; después compare solicitado, aceptado y efectivo.
- Variante de hipótesis: pida escribir la hipótesis antes de pulsar «Ejecutar» y evaluarla con los números medidos.
- Variante de límites: cambie los registros y las rondas y observe cuándo aparece el aviso y cuándo el rechazo.
- Variante de incidentes: elija un incidente, pida explicar la causa y la evidencia esperada y luego avance hasta el resultado de la recuperación.

**Para discutir**

- ¿Por qué el motor ejecuta lo efectivo y no lo pedido, y qué ocurre con un valor hostil?
- ¿Qué hace evaluable a una hipótesis y por qué se registra antes de ejecutar?
- ¿Por qué conviene rechazar un experimento antes de ejecutarlo?
- ¿Qué diferencia hay entre una recuperación que converge, una que requiere acción externa y un resultado que sigue no disponible?

**Errores frecuentes**

- Creer que lo solicitado es lo que se ejecuta.
- Creer que una hipótesis confirmada se generaliza a otros volúmenes o perfiles.
- Tomar los milisegundos estimados de CPU como el tiempo SIMULADO de la consulta.
- Creer que toda falla se recupera dentro del sistema.

**Cómo evaluar**

- Que el estudiante justifique por qué cada parámetro se ajustó y cite el motivo que muestra el motor.
- Que formule una hipótesis evaluable, la registre antes de ejecutar y la declare confirmada, refutada o no evaluable con la evidencia.
- Que clasifique un incidente por su resultado de recuperación y diga qué evidencia lo sostiene.

**Conclusión del capítulo:** Se ejecutó lo EFECTIVO (2 ajustes sobre lo solicitado): 4 archivos abiertos de 9, 1.936 bytes SIMULADOS, 3 filas, veredicto del oráculo: equivalente al oráculo. Costo ilustrativo 138 milli-uc; tiempo SIMULADO 216 ms.

**Limitaciones**

- La capacidad oficial del laboratorio es 5.000 registros y la experimental 10.000; el cálculo ocurre en el navegador y el estimador avisa desde 1.000 ms y rechaza desde 3.000 ms de CPU estimados (no es el tiempo SIMULADO de la consulta).
- El límite de 3000 ms se calibró en esta máquina; el cálculo es síncrono (sin Web Workers) y bloquea la página mientras corre. Cifra medida: en WebKit el peor caso aceptado tarda cerca del 68 % del límite; en un equipo más lento puede acercarse más.
- Los bytes, los tiempos y los costos son SIMULADOS o ilustrativos (milli-uc): no son una medición de rendimiento ni precios de ningún proveedor.
- Una hipótesis confirmada vale para estos datos sintéticos y esta carga; no se generaliza a otros volúmenes, perfiles ni formatos.
- Los incidentes son configuraciones del motor simulado, no reproducciones de fallas de productos; sus recuperaciones se observan, no se suponen.
- Decisión del escenario: el laboratorio usa una sola consulta tipada y un conjunto fijo de parámetros (sin SQL arbitrario); cada parámetro se sanea antes de ejecutar.
- Los datos son sintéticos (ventas en COP), los tamaños y los tiempos son SIMULADOS y los listados son ilustrativos: la aplicación no ejecuta SQL arbitrario ni emula ningún producto (Iceberg, Delta Lake y Hudi se presentan solo de forma conceptual).

**Preguntas:** `q16-1`, `q16-2`, `q16-3`, `q16-4`, `q16-5`, `q16-6`
