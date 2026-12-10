# Hallazgos de las revisiones independientes (Fase 8, Incremento G)

Base revisada: commit `64b14c9`, congelada en el worktree `dvl-rev-f8`. Las cuatro revisiones terminaron con «apto con condiciones».
Las correcciones van en el commit «fix(wll): correcciones de las revisiones R1–R4».

| Revisión | Perspectiva | Modelo solicitado | Veredicto |
|---|---|---|---|
| R1 | Ingeniería de datos y corrección del modelo | Opus | apto con condiciones |
| R2 | Transacciones, concurrencia y gobernanza | Opus | apto con condiciones |
| R3 | Frontend, pedagogía, accesibilidad y rendimiento | Sonnet | apto con condiciones |
| R4 | QA adversarial | Sonnet | apto con condiciones |

## Hallazgos y estado

| Id | Sev. | Hallazgo | Corrección | Estado |
|---|---|---|---|---|
| R2-01 | crítica | Un agregado con alias (p. ej. `max(cliente)` con alias `fecha`) pasaba la autorización y el analista reconstruía filas | Se autoriza sobre las columnas base (`fn(columna)`, `groupBy`, filtros, `join`); se rechazan alias que coinciden con columnas o atributos clasificados | corregido |
| R2-02 | alta | La versión confirmada tras un `retry` guardaba la huella previa al rebase, lo que incumplía A5/I9 | Se guarda `plan.footprint`; fuzz de 240 semillas con varios escritores y una mutación que demuestra que el fuzz la detecta | corregido |
| R3-01 | alta | En Presentación con A+ a 1280×720, los controles tapaban las métricas y la narrativa | Pie de controles acotado con desplazamiento propio; prueba geométrica de 16 capítulos × modos × escalas × 2 resoluciones | corregido |
| R3-02 | alta | JSON crudo, claves internas y booleanos crudos en la narrativa | Presentador `content/narrative.ts` con rótulos del dominio; prueba que recorre todos los pasos de todas las variantes | corregido |
| R3-06 | media (WCAG A) | La región desplazable `.wll-scroll` no tenía elemento enfocable | `tabIndex=0`, rol y nombre; axe sobre todas las variantes | corregido |
| R2-03/04/05/06/10/13 | media/baja | `decideAccess` no fallaba cerrado; los errores no se auditaban; la máscara no viajaba con la decisión; había celdas de 1 fila y `max(txn)`; `retentionImpact` aceptaba entradas hostiles; `audit.record` aceptaba decisiones fabricadas | Decisión total y fail-closed; auditoría de cada intento; máscara aplicada por el motor; k=2 y sin min/max sobre identificadores; cotas; registro solo de decisiones reales | corregido |
| R2-07 | media | `publish` no verificaba la tabla ni la doble publicación | Verificación de `tableId` y registro de handles publicados | corregido |
| R2-08 / R1-12 | media | La seudonimización es un hash sin clave, reversible por diccionario | Declarada en el cap. 15 y en las limitaciones | declarado |
| R2-09 / R1-02 | media | El laboratorio aceptaba incidentes y los ignoraba | Se rechazan con un ajuste visible en la etapa «efectivo» (los incidentes se ejecutan en el catálogo del cap. 16) | corregido |
| R1-01 | media | Un `null` en una columna de partición opcional se leía como `'__null__'` | Centinela único (`NULL_PARTITION`) y `null` materializado al leer | corregido |
| R1-03 | media | La política segura no detecta un objeto reescrito fuera del protocolo | `OpenFile` compara la versión del objeto y lo registra en traza y veredicto; el caso «descartado sin abrir» se declara en el cap. 9 y en A1 | corregido y declarado |
| R1-10 | media | Iceberg, Delta y Hudi solo aparecían en descargos | Comparación conceptual en el cap. 5 («conceptual, no emulado») | corregido |
| R3-03/04/05 | media | Métricas vacías en los caps. 14–16; palabras partidas; motivos truncados | Métricas propias por capítulo; `break-word` y anchos mínimos; motivos en varias líneas | corregido |
| R1-04..09, R1-11 | baja | Predicados mostrados por operadores que no los usan; `merge`+`merge` sin conflicto por clave; borrados por igualdad muertos tras compactar; mutación M02 sin detectar; costo en coma flotante; costo 0 con consulta fallida; Avro con «pie» | Corregidos con pruebas | corregido |
| R1-13 | info | Las cifras A1 de LH/W solo se fijaban con instantáneas a mano | Prueba que recorre el formato de tabla B2 real | corregido |
| R2-11/12/14 | baja | Huérfanos tras un rebase abortado; segmentos del Warehouse con `retry`; recuperación del incidente 12 | Corregidos; la recuperación del 12 se rotula «última escritura gana» | corregido |
| R2-15 | info | Dos trabajos concurrentes en el Lake pierden una actualización | Declarado en el cap. 4 | declarado |
| R4-01/03/04/05/06/07/08 | baja | Constructores del cap. 16 que lanzaban; veredicto `divergent` en consultas inválidas; `gcd` colgado; entradas `unknown` que lanzaban; carrera laboratorio/capítulo; precio negativo; ganchos de desarrollo | Corregidos con pruebas (`tests/wll-r4-hardening.test.ts`) | corregido |
| R4-02 / R3-11 | baja | El laboratorio calcula de forma síncrona y su límite de 3 s se calibró en esta máquina | Sin Web Workers (decisión de fase); declarado en la interfaz y en las limitaciones con la cifra medida (WebKit ≈ 68 % del límite) | aceptado |
| R3-07 | baja | La validación nativa del navegador bloqueaba el laboratorio con un mensaje en inglés | Se quitan `min/max`; el motor ajusta los valores con un motivo | corregido |
| R3-08/09/10 | baja/info | Nombres internos e ids de invariantes en textos del estudiante; `leaks` vacías; `heading-order` | Textos del dominio; `leaks` completas y prueba de que ninguna aparece en su enunciado | corregido |

## Limitaciones residuales declaradas

- La columna de `join` no se autoriza como columna de salida.
- Ordenar por una columna enmascarada revela el orden real.
- k=2 no es k-anonimato.
- La clave de seudónimo no es secreta.
- El límite del laboratorio depende de la máquina.
- Las vistas del cap. 14 rotulan los costos en «milli-uc ilustrativas». La métrica «costo de la opción ganadora» se refiere a la última carga con ganador (W-HYB).

## Verificación posterior a las correcciones (Opus)

- `tsc` sin errores.
- Vitest: 2984 de 2984.
- Playwright (`wll`, `wll-d`, `wll-e`, `wll-r3`, `library`) en Chromium + WebKit: 686 de 686.
- La verificación independiente de los críticos y altos (R2-01, R2-02, R3-01, R3-02) se hizo sobre `348e31a`. Su resultado está abajo.

## Verificación independiente y defectos nuevos (R5)

El verificador (Opus) no participó en las correcciones y trabajó sobre `348e31a`. Las correcciones R5 están en `fbabd9c`.

| Id | Severidad | Hallazgo | Corrección | Estado |
|---|---|---|---|---|
| R2-01 | crítica | Re-verificación | `cliente` y `txn` ya no salen por las vías originales (22 intentos hostiles). Quedan N1 y N2 | cerrado, con N1 y N2 |
| R2-02 | alta | Re-verificación | Fuzz de 1.500 semillas sin divergencias; el fuzz detecta el defecto original con el gancho de mutación | cerrado |
| R3-01 | alta | Re-verificación | 5.520 mediciones de solape (Chromium y WebKit), 0 fallos | cerrado |
| R3-02 | alta | Re-verificación | 2.286 pasos sin texto interno en narrativa, métricas, inspector e historial | cerrado |
| N3 | alta | Un borrado MoR por igualdad guardaba `partitions: []` y no chocaba con un overwrite de la misma partición: podía borrar una fila recién escrita | La huella incluye las particiones de las filas que coinciden; el overwrite registra `insertKeys`; con retry, la regla de partición se reevalúa con la huella rebasada y aborta | corregido (`tests/wll-r5-overwrite-delete.test.ts`) |
| N1 | media | Tabla particionada por un identificador: la traza mostraba sus valores a un rol restringido | Para roles restringidos, la traza redacta los valores (`cliente=***`) | corregido (`tests/wll-r5-governance-trace.test.ts`) |
| N2 | media | Con k=2 se reconstruyen filas (min/max/count, diferencias); la traza revelaba el conteo de celdas suprimidas | Sin conteos en la traza cuando hay supresión; `decideAccess` sin `grouped` es fail-closed | traza corregida; reconstrucción **declarada** |
| N4 | media | Texto interno en la vista principal (caps. 8, 15 y 16) | Textos para estudiantes; prueba sobre `.wll-scroll` | corregido (`e2e/wll-r5.spec.ts`, `tests/wll-r5-text.test.ts`) |
| N5 | baja–media | A ≤ 800 px de alto se ocultaban las métricas «no disponible»; `wll-r3` medía con el lateral cerrado | Línea compacta con motivo en `title`; la prueba abre el lateral y exige presencia | corregido (`e2e/wll-r3.spec.ts`) |
| N6 | baja | El tooltip «Operaciones del plan» citaba «I22» | Texto sin id | corregido |

Verificación de `b53c1f9` sin carga: `tsc` limpio, Vitest 3.069/3.069 y specs WLL 684/684. Detalle en [regresion.md](regresion.md).

## Gate F9 (G01)

Verificación independiente de la Fase 9 sobre `2e4410e`. Dos defectos medios, ambos corregidos con pruebas.

| Id | Severidad | Causa | Corrección | Prueba | Estado |
|---|---|---|---|---|---|
| D1 | media | Con retry, un `delete`/`update`/`merge` podía borrar o modificar una fila que el escritor no vio, llegada por un `append` concurrente. La huella solo registraba claves existentes en la base, así que la regla 1 de A5 no veía la clave pedida y tras el rebase solo se reevaluaba la regla de partición | (a) `planDml` registra en `writeKeys` las claves pedidas aunque no existan en la base; chocan con las `insertKeys` del append y el commit aborta con `conflictKeys` = la clave. (b) Defensa en profundidad en `publish`: tras el rebase, si el plan afecta claves que no estaban en la huella original, aborta. Un append de otra clave o de otra partición no conflicta y el retry se confirma | `tests/wll-g01-retry-unseen.test.ts`: CoW, MoR posición y MoR igualdad, delete, update y merge; misma clave (aborta), otra clave y otra partición (confirma); fuzz de 300 semillas contra un modelo serial | corregido para `delete`, `update` y `merge` (decisión de Opus: un `merge` con `update` de una clave que el escritor no vio también aborta, como en Delta Lake con el conflicto de append concurrente). **Cambio de expectativa de R2-02:** su escenario esperaba que Y (merge) confirmara actualizando la T008 que añadió X, que es el propio defecto D1; ahora espera el aborto con `conflictKeys` = T008. El rebase legítimo de R2-02 se cubre con un merge sobre claves de la base de Y y con una compactación rebasada que retira el archivo de X; el test de mutación (`keepStaleFootprintOnRebase`) usa ese escenario y el fuzz incluye compactaciones |
| D2 | media | N1 incompleto: los errores de ejecución (`missing-file`, `corrupt-file`, `schema-incompatible`) publicaban la ruta sin redactar en `detail`, `path` y en la auditoría (`reason`, vía `onError`) | El ejecutor fija las columnas de partición restringidas al resolver la fuente (`isRestrictedFor`) y redacta `col=valor` en cualquier posición de los textos de error, de `path`, de `problems` y de la entrada de auditoría. Un rol sin restricciones (data-engineer) conserva la ruta real; un rol desconocido se deniega antes de ejecutar | `tests/wll-g01-redaction-errors.test.ts`: archivo ausente y corrupto, partición `[cliente]` y `[fecha, cliente]`, analyst y auditor, rol desconocido y data-engineer; ningún campo serializado contiene C01, C02 ni C03 | corregido |
| G01-b1 | baja | `decideAccess` trataba un `grouped` no booleano (`'yes'`) como verdadero | Un valor no booleano se trata como ausente (fail-closed) | `tests/wll-g01-redaction-errors.test.ts` | corregido |
