# Registro de hallazgos de la Fase 3: ETL vs. ELT

Fecha: 6 de diciembre de 2026. Commit de partida: `79b4080`. Revisado sobre `ca56303`; correcciones en
`f711584`, `380179d`, `ad94440` y `ba77099` (segunda comprobación).

Cuatro revisores independientes (subagentes sin acceso de escritura al proyecto) revisaron el simulador en
paralelo: Data Engineering, Frontend y pedagogía, Arquitectura y rendimiento, y QA adversarial. Un quinto
revisor hizo después la comprobación focalizada de las correcciones críticas y altas (sección final).

Criterio: crítico y alto se corrigen; medio, si afecta a lo que se enseña, a la integridad o a la accesibilidad;
bajo, se corrige si es trivial y seguro, y si no se documenta.

## Resumen

| Severidad | Identificados | Corregidos | Parciales | Diferidos o aceptados |
|---|---:|---:|---:|---:|
| Crítico | 1 | 1 | 0 | 0 |
| Alto | 10 | 9 | 0 | 1 (FE-05, política del armazón) |
| Medio | 25 | 19 | 3 | 3 |
| Bajo | 18 | 9 | 2 | 7 |
| Segunda comprobación: alto | 3 (N1–N3, residuos de FE-01) | 3 | 0 | 0 |
| Segunda comprobación: medio | 2 (N4, N5) | 2 | 0 | 0 |
| Segunda comprobación: bajo | 5 (N6–N10) | 2 (N10 y parte de N9) | 0 | 3 |

Los hallazgos repetidos por dos revisores se cuentan una vez (se indica la equivalencia).

## Crítico

| Id | Hallazgo | Corrección | Evidencia |
|---|---|---|---|
| FE-01 | En modo Evaluación solo las vistas Operación y Extracción respetaban el candado. Carga, Agregación, Zonas, Cuarentena y el inspector mostraban veredictos, clasificaciones («Inválido», «Incompleto»), valores esperados y «Posible corrección» que responden preguntas del banco. Extracción dejaba pistas en `title`, clase y recuento de leídos (QA-07) | Todas las vistas y el inspector reciben `locked` y omiten veredictos, clasificación, enunciado de la regla, valor esperado, remedio, `title` y clases de resultado. Siguen visibles los datos observables (filas, recuentos, valores) | `tests/etl-module.test.ts` («el candado de Evaluación no deja veredictos…»); `e2e/etl.spec.ts` FE-01 |

## Altos

| Id | Revisor | Hallazgo | Corrección | Evidencia |
|---|---|---|---|---|
| DE-01 | Data Eng. | Con un fallo de extracción o transformación sin reintento y dos ejecuciones, la segunda publicaba filas `undefined / NaN` o sin validar | La segunda ejecución se omite si la primera no produjo un lote transformado; `halted` registra la etapa. Tras un fallo de carga sí se completa | `tests/etl-domain.test.ts` DE-01 (dos pruebas) |
| DE-02 | Data Eng. | El MERGE del simulador sobrescribía en silencio cuando la clave venía repetida en el lote; se enseñaba que «Soacha sobrescribe a Bogotá», cosa que el dialecto declarado no hace | `applyLoad('merge')` rechaza el lote y deja el destino intacto; la pregunta del catálogo duplicado se reescribió | DE-02 (dos pruebas) |
| DE-03 | Data Eng. | Cambiar una probabilidad del laboratorio desplazaba toda la secuencia aleatoria: el experimento no aislaba una variable | Nueve tiradas fijas por registro, en orden fijo | DE-03 |
| QA-01 | QA | Un reintento de carga se ejecutaba aunque la validación de salida hubiera bloqueado la publicación: 4 filas publicadas con la puerta cerrada | Con la ejecución detenida el reintento también se omite | `tests/etl-domain.test.ts` QA-01; `e2e/etl.spec.ts` QA-01 |
| FE-02 | Frontend | Capítulo 13: notas y preguntas citaban escenarios de costo que no existían | Variantes «Cómputo del destino caro», «Reglas cambiantes» y «Reglas estables» (`Variant.cost`); las cifras citadas salen del modelo | Cálculo con el motor: 131.250 / 291.750 uc y 816.375 / 598.875 uc |
| FE-03 (= DE-04) | Frontend, Data Eng. | Capítulo 7: todas las variantes mezclaban nulo y duplicado contradictorio; las cifras de dos preguntas no se podían reproducir | Seis variantes de una sola variable, incluida la base | Con «Valor nulo · imputar 0»: 5 ventas, $280.000, promedio $56.000 |
| FE-04 | Frontend | A 720p los carriles ocupaban más de la mitad del escenario y la vista del capítulo quedaba recortada | En maquetación compacta, si la vista abierta no es Operación, cada carril se resume en su cabecera | `e2e/etl.spec.ts` FE-04; `e2e/etl-layout.spec.ts` |
| FE-06 | Frontend | `.halted` recortaba con elipsis también los mensajes `role="alert"` | La regla se limita a la bandeja del carril | Revisión de `styles/etl.css` |
| FE-07 (= ARQ-05) | Frontend, Arquitectura | Los campos numéricos se saneaban y reejecutaban las dos tuberías en cada pulsación (borrar «24» dejaba «4») | `NumberField`: borrador local; se aplica al salir del campo o con Intro | `e2e/etl.spec.ts` FE-07 |
| FE-05 | Frontend | El panel del docente se superpone al escenario y tapa columnas | **Aceptado**: es la política de paneles del armazón compartido, verificada en la Fase 2.2 con Batch vs. Stream; cambiarla sería refactorizar el núcleo, fuera del alcance de esta fase. Documentado en [limitaciones.md](limitaciones.md) | — |

## Medios

| Id | Hallazgo | Estado |
|---|---|---|
| DE-05 | La segunda ejecución sumaba transferencias solo en ETL | **Corregido**: reutiliza el lote transformado y no cuenta transferencias nuevas; la nota lo dice |
| DE-06 | Los listados convertían el importe con más permisividad que la regla | **Corregido**: validan el formato antes de convertir |
| DE-07 | `drop_duplicates` y `DISTINCT ON` borraban el duplicado que la lección dice conservar | **Corregido**: `duplicated(...)` y `ROW_NUMBER()` hacia una tabla de duplicados |
| DE-08 | Advertencia inexacta sobre NaN | **Corregido**: distingue `<NA>` de NaN y avisa de `merge()` con claves nulas |
| DE-09 | Se refutaba «cargar primero termina antes» con el número de pasos | **Corregido**: los pasos son lógicos; el simulador no mide tiempo |
| DE-10 | Fallo «a mitad y sin transacción» aplicado a una sola sentencia SQL atómica | **Parcial**: OVERWRITE se muestra en transacción; el fallo parcial sigue modelando una carga por lotes sin transacción (limitación declarada) |
| DE-11 (= QA-05) | La completitud bajaba al 87,5 % con «columna renombrada · adaptar» | **Corregido**: reconoce el alias adaptado |
| QA-02 | `correct` y `decide` sobre un registro inexistente devolvían éxito y dejaban auditoría falsa | **Corregido**: se validan; las correcciones huérfanas se descartan |
| QA-03 | La excepción documentada no hacía nada salvo para integridad referencial, pero se auditaba | **Corregido**: solo se ofrece y se acepta para `FK_CUSTOMER`; acción desconocida ignorada |
| QA-04 | `sanitizeOptions` convertía un `failure` basura en un fallo de carga real | **Corregido**: etapa desconocida → sin fallo |
| ARQ-01 | Coste cuadrático en la carga (MERGE, INSERT y asignación de filas) | **Corregido**: 78,7 → 27,9 ms con 2.000 registros |
| ARQ-02 | El benchmark no medía el peor caso y su dato de memoria no era válido | **Corregido**: perfil «peor caso»; columna de memoria retirada |
| ARQ-03 | El benchmark de interfaz usaba una clave inexistente y no mide DOM por vista ni con CPU limitada | **Parcial**: clave corregida; el resto, declarado en [benchmarks.md](benchmarks.md) |
| ARQ-04 | Desplegables de 2.000 opciones, contribuyentes sin truncar, auditoría sin tope | **Corregido** |
| ARQ-06 | La guarda de CSS no cubría el módulo nuevo | **Corregido**: recorre todos los simuladores y exige declarar la clase raíz |
| FE-08 | La vista JOIN decía «LEFT JOIN» sobre «Resultado del INNER JOIN» | **Corregido**: el tipo arranca sincronizado con el pipeline |
| FE-09 | Textos por debajo de 10,5 px | **Corregido**: suelo de 10,5 px en `etl.css` |
| FE-10 | Estados solo por color (linaje, celdas cambiadas, filas con error, ficha seleccionada) | **Corregido**: glifos, borde y texto para lectores de pantalla |
| FE-11 | Resaltado de linaje obsoleto al cambiar de paso o de tubería | **Corregido** |
| FE-14 | Recuentos confusos («1491 filas 1491 registros») | **Corregido** |
| FE-13 | Texto y vista no coinciden (clasificación de la fecha, terminología) | **Parcial**: clasificación de la fecha corregida; la unificación de términos («descartado»/«perdido») queda diferida |
| FE-12 | Reglas de dominio recalculadas en componentes (`landed`, apartados, zonas) | **Diferido**: son derivaciones de lectura sobre el estado del motor, no cálculos de resultado; conviene moverlas a selectores del dominio |
| DE-12 | El modelo de extracción no cubre actualizaciones sin marca de tiempo, borrado lógico ni límites de CDC | **Aceptado** como limitación declarada en la propia vista y en [limitaciones.md](limitaciones.md) |
| ARQ-09 | Derivados sin memoizar en render (1–10 ms con 2.000 registros) | **Diferido**: sin impacto medido en la fluidez |
| QA-06 | El enmascarado del correo no se aplicaba en ETL sin staging | **Corregido** |

## Bajos

Corregidos: byte NUL en `lineage.ts` (ARQ-07), recorrido cuadrático al resaltar el linaje (ARQ-08), `fieldset`
global acotado al panel (ARQ-12), título y descripción del proyecto (ARQ-11, parte), «Paso siguiente» y
«(sql)» en las explicaciones (FE-15, parte), explicación de la segunda ejecución (DE-14), unidades y fórmulas de
dos métricas (DE-15), nota sobre INITCAP (DE-17), conservación con registros en curso (DE-19), incidentes
desconocidos y tipos de entrada en el almacén (QA-08, parte).

Diferidos o aceptados:

| Id | Hallazgo | Motivo |
|---|---|---|
| DE-13 | El motor etiqueta la conversión de fecha como cambio de formato | La pregunta ya lo explica como tipo y formato; cambiar la categoría afecta a la vista Registro |
| DE-16 | El linaje del promedio no tiene nodo propio | Termina en total y ciudades; mejora de presentación |
| DE-18 | El control de salida del listado SQL revisa la tabla intermedia | Ilustrativo; el motor sí valida tras el JOIN |
| DE-20 | El modo validado se rotula INNER JOIN aunque una excepción conserva el huérfano | Caso de laboratorio; documentado |
| ARQ-10 | `apply` es una función larga; `statusOf` duplicado; algunos `as` | Calidad; sin efecto funcional |
| ARQ-11 (resto) | Tokens `--batch`/`--micro` reutilizados con alias | Decisión ARQ3-02: mantener y documentar ([nucleo-compartido.md](../nucleo-compartido.md)) |
| FE-15 (resto) | Nombres accesibles repetidos en «linaje», información solo en `title` en dos controles, `aria-live` al pasar el ratón | Menores; no los detecta axe |
| QA-08 (resto) | `lineageOf` con una regla inexistente lanza; sin tope de magnitud en correcciones | Solo alcanzable por código, no desde la interfaz |

## Sospechas no confirmadas

- «Prevalece el último» se decide por orden del identificador de origen, no por marca de actualización.
- El almacenamiento del modelo de costos se cobra al volumen de fin de mes y excluye la cuarentena.
- En equipos cuatro veces más lentos, el cambio de parámetro con 2.000 registros podría rondar 150–250 ms.

## Áreas que los revisores dieron por correctas

- Escenario base (8 / 4 / 3 / 1, $280.000, promedio $70.000, ciudades y Raw con 8); ETL y ELT coinciden.
- Semántica de JOIN; modelo de costos en unidades propias; métricas sin «exactitud» ni índice global.
- Aislamiento entre simuladores, generalizaciones de `shared` con dos consumidores y pruebas, `PlaybackController`
  intacto, dominio puro y determinista, carga diferida, CSP y gancho de pruebas ausente de producción.
- Unas 14.000 combinaciones aleatorias de opciones, incidentes, correcciones y decisiones y 6.000 acciones sobre
  el almacén: conservación de registros, determinismo y posición de reproducción siempre válidos.

## Comprobación focalizada de las correcciones

Un quinto revisor, sin acceso de escritura y sin conocer el razonamiento de las correcciones, las comprobó sobre
`ad94440` con una sonda propia del motor y del almacén y con el render de las vistas con candado en todos los pasos
de 12 escenarios. Sus correcciones están en `ba77099`.

| Hallazgo original | Veredicto del verificador | Evidencia |
|---|---|---|
| DE-01 (fallos, reintento y segunda ejecución) | Resuelto | 2.304 combinaciones en ETL y ELT: 0 filas basura, 0 NaN, conservación en todos los estados |
| DE-02 (MERGE con clave repetida, cap. 8) | Resuelto | Cifras de las cinco variantes coinciden con preguntas e incidentes |
| DE-03 (generador) | Resuelto, con un borde (N7) | 7 semillas × 4 tamaños × 3 fuentes × 5 probabilidades: 0 celdas ajenas alteradas |
| QA-01 (reintento salta la puerta) | Resuelto | Puerta bloqueada + fallo con reintento: carga y reintento omitidos, 0 filas |
| FE-02/03 (cifras de cap. 7 y 13) | Resuelto | Cifras exactas por el almacén |
| QA-02..06 (almacén) | Resuelto, con residuos bajos (N8) | Entradas inexistentes o inválidas rechazadas |
| FE-01 (candado) | **Parcial** → corregido | N1–N3 |
| FE-07 (campos numéricos) | **Parcial** → corregido | N4 |
| `demo` y cifras de las preguntas | **Parcial** → corregido | N5, N9 |

Hallazgos nuevos o residuales de la segunda comprobación:

| Id | Sev. | Hallazgo | Estado |
|---|---|---|---|
| N1 | Alto | Con candado, Carga listaba la nota del motor de cada carga, reintento y fallo (nombra y explica la estrategia) | **Corregido**: solo paso, operación y estado |
| N2 | Alto | Con candado, «Salida» de Operación y el aviso de Código mostraban la nota del motor | **Corregido**: `explainOp(op, locked)`; aviso genérico |
| N3 | Alto | Clase de cambio, veredictos de Capas, JOIN y Costos, y motivo en los nodos de Linaje visibles con candado | **Corregido** en Operación, Registro, inspector, Capas, JOIN, Costos y Linaje |
| N4 | Medio | `NumberField` no se resincronizaba si el almacén saneaba a un valor igual al vigente; auditoría y recálculo espurios | **Corregido**: acota antes de confirmar y resincroniza siempre |
| N5 | Medio | `q-etl-favorable` afirmaba que subir los reprocesos invierte la comparación; el motor dice lo contrario | **Corregido** |
| N6 | Bajo | El identificador de la regla (`REQUIRED`, `DATE_VALID`…) sigue visible con candado | **Aceptado**: es el dato de auditoría observable; el enunciado, el valor esperado y el remedio se ocultan |
| N7 | Bajo | Con 2.000 registros, subir la probabilidad de duplicados sustituye registros base (el tope es del lote total) y renumera los `rid` | Diferido; documentado en limitaciones |
| N8 | Bajo | La auditoría registra el parche pedido aunque el valor aplicado sea otro; `decide('exclude')` sobre un registro sano se audita sin efecto | Diferido; solo alcanzable por código, no desde la interfaz |
| N9 | Bajo | Campos `demo` que citaban incidentes o configuraciones que no son variantes del capítulo; «24 registros» del laboratorio | **Corregido** (9 preguntas). Queda: la variante «ETL sin staging» del cap. 13 da las mismas cifras que la variante por defecto, e `incomplete-file` no enlaza pregunta |
| N10 | Bajo | Nota engañosa cuando un MERGE rechazado coincide con un fallo parcial | **Corregido** |

Pruebas añadidas: `tests/etl-module.test.ts` (render con candado de Carga y Operación en todos los pasos de seis
escenarios, y de JOIN, Capas, Costos y Registro) y `e2e/etl.spec.ts` (Carga, Linaje e inspector con candado; campo
numérico fuera de rango).

**Límite de la comprobación.** El inspector, el historial y Linaje con una selección distinta de la inicial se
verificaron por lectura de código y por E2E, no por el render exhaustivo.

## Gate de entrada a la Fase 4 (revisión independiente de `ba77099`)

Un revisor independiente (Sonnet, sin participación en las correcciones) recorrió con candado los 16 capítulos, sus
variantes, las vistas y todos los pasos en Chromium (1280×720 y 1920×1080) y WebKit (1280×720; a 1920×1080 solo
persistencia). Confirmó N1–N3 y la persistencia del candado (cambio de capítulo y variante, navegación entre
simuladores, atrás, recarga, paneles abiertos antes y después de activar). Veredicto inicial: **no superado**.

| Id | Sev. | Hallazgo | Decisión |
|---|---|---|---|
| G1 | Alto | La pestaña Código nombraba la estrategia de carga y explicaba su efecto en comentarios (`# sin clave: no detecta repetidos`, `-- PRIMARY KEY`), y el JOIN mostraba `how="inner"`/`LEFT JOIN` | **Corregido**: `listingOf(…, locked)` muestra la carga y el JOIN genéricos |
| G2 | Medio | El borde del carril y la vista Carga mostraban el motivo de la detención («clave duplicada», «sin reintento») | **Corregido**: con candado solo «Ejecución detenida» / «Publicación bloqueada» |
| G3 | Medio | La ficha del registro perdido por el INNER JOIN decía «perdido» (glifo, `title`, texto accesible) y aparecía en la bandeja de apartados | **Corregido**: con candado no se rotula ni se lista aparte, ni se cuenta «perdidos» (un pipeline real no deja ese rastro) |
| G4 | Bajo-medio | Fichas y Cuarentena decían «Duplicado» frente a «En cuarentena» | **Corregido**: con candado todo apartado se rotula «En cuarentena» |
| G5 | Bajo | Estados de operación («Con advertencia», «Fallida», «Omitida») visibles con candado | **Aceptado**: es el estado observable de la ejecución, no su razón |
| G6 | Bajo | Algunas vistas nombran la configuración del caso (tipo de extracción, JOIN) | **Aceptado**: es el enunciado del caso; el listado de código ya no la repite |
| G7 | Bajo | Definición estática de «Validez» | **Aceptado** |

Prueba de regresión: `tests/etl-module.test.ts` («gate Fase 3 (G1–G4)»): 4 estrategias × 3 JOIN × 2 listados, motivo
de detención, etiquetas de fichas y Cuarentena. E2E de ETL en Chromium: 62/62. La verificación focalizada de G1–G4 la
hace un revisor distinto del que implementó.

**Verificación focalizada 1 (sobre `35f4d64`): no superado.** G1 y G2 resueltos en Chromium y WebKit, sin regresión sin
candado. Residuos: **G3b** (Medio) Cuarentena y Tablas seguían listando el registro perdido y la leyenda «Perdido»;
**G4b** (Bajo-medio) el contador «duplicados N» de los carriles, el glifo `2×` y la tabla «Duplicados apartados».
Corrección: `maskStatus`/`apartOf` en `format.ts`, aplicados en carriles, Cuarentena, Tablas (sin tabla ni filtro de
duplicados o perdidos), comparador e inspector; un solo contador «cuarentena» con candado. La prueba «gate Fase 3»
cubre ahora esas vistas. E2E de ETL: 124/124 en Chromium y WebKit.

Observaciones del subagente de documentación, sin corregir: `OUT_UNIQUE` figura en el catálogo de reglas y ninguna
traza la cita; `COLUMN_LINEAGE` nombra `api.segmentos.segment` sin nodo de fuente; el promedio no tiene nodo de linaje.

**Verificación focalizada 2 (sobre `7827037`): superado.** Mismo revisor independiente, Chromium y WebKit a 1280×720,
caps. 2, 7, 8 (`inner`, `dup-naive`), 9 `raw`, 10 `insert` y 15 `load-partial`; vistas Operación, Cuarentena, Carga,
Capas, Tablas (todas las tablas y filtros), Registro e inspector. Con candado no aparecen «Duplicado», «Perdido», `2×`,
`✕` ni `data-status` duplicate/dropped; G1 y G2 siguen resueltos; sin candado no hay regresión. Residuos aceptados: el
paso genérico «Resolver duplicados» del listado y la operación como evidencia de auditoría (N6).

**Veredicto documental de la Fase 3: cerrada con limitaciones aceptadas** (Firefox no disponible en el equipo de
pruebas, lector de pantalla y proyector físico no verificados).
