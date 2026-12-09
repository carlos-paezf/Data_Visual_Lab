# Limitaciones y decisiones del escenario · Arquitectura Medallion

El simulador es una herramienta didáctica con datos sintéticos. Este documento reúne las limitaciones que declara, agrupadas por tema. Cada capítulo las repite en su ficha
(«Limitaciones y decisiones del escenario», ver [guia-docente.md](guia-docente.md)); aquí se distinguen cuatro clases:

- **Principio general**: algo cierto de Medallion que el escenario no puede mostrar.
- **Decisión del escenario**: una elección para que el caso sea comprensible; en otro contexto se decidiría distinto.
- **Límite de los motores reales**: algo que Delta Lake, Iceberg, Spark o un servicio gestionado hacen distinto.
- **Declarado y no producido**: algo que el vocabulario del motor contempla y que el motor no genera.

## Qué es y qué no es

- **No ejecuta SQL, Spark ni Delta Lake**: el dominio es TypeScript puro. Los listados de SQL, pandas, PySpark y YAML son **ilustrativos** y no se ejecutan; el YAML del contrato se genera a partir de `CONTRACTS_V1`.
- **Las capas son lógicas** (principio general): Bronze, Silver y Gold pueden ser esquemas, tablas o zonas de un mismo almacenamiento; el simulador no representa tres sistemas físicos.
- **Datos sintéticos**: ocho ventas ficticias, correos y documentos ficticios. Los resultados no se extrapolan a un caso real.
- **Los tiempos son simulados**: instantes en minutos desde el inicio del escenario; el simulador publica en el mismo instante en que procesa. No hay relojes, latencias ni costes reales.
- **No es un simulador de operaciones**: sin planificadores, alertas, trazas distribuidas ni paneles de infraestructura (capítulo 15).

## Datos, reglas y contratos

- El caso se limita a una transacción por registro, sin devoluciones (importe negativo es un defecto); una devolución real exigiría otra regla.
- Las reglas son declarativas, de un enumerado cerrado (`required`, `parse-amount`, `non-negative`, `strict-date`, `normalize-city`, `referential`, `dedupe-business-key`, `amount-min`, `amount-range`); no se ejecuta código de usuario.
- **Contratos informativos**: la vigencia (`validFrom`/`validTo`), la frecuencia, el productor, el consumidor y el responsable no se hacen cumplir; el motor evalúa condiciones y umbrales.
- El tipo de condición `business-rule` está en el vocabulario y ninguna condición de conjunto lo usa; las reglas por registro no llevan tipo de condición.
- Los contratos 2.0 se aplican a toda la ejecución de la variante: no se modela la convivencia de versiones ni la migración gradual de consumidores.
- **Evolución de esquemas**: siete cambios con un criterio de compatibilidad por modo (`backward`, `forward`, `full`, `none`); no se emula un registro de esquemas real ni la reescritura de datos. Una migración sobre Bronze es una vista derivada, no una modificación (Bronze es append-only).

## Gates, cuarentena y remediación

- **Declarado y no producido**: los resultados `technical-error` y `pending` de una comprobación están en el vocabulario y el motor no los genera; un error técnico detiene la ejecución (`failed`).
- La **revisión** (`require-review`) deja el candidato inspeccionable y con responsable, y queda `pending`; **el motor no modela un flujo de aprobación**: la revisión se resuelve con una ejecución posterior.
- La política de cuarentena **no se configura por separado**: la determina la política de promoción. La tasa de rechazo es una advertencia salvo que se marque bloqueante.
- Las remediaciones «solicitud a la fuente» y «exclusión» son registros de flujo de trabajo sin efecto en el motor; solo corrección, catálogo y excepción se ejecutan.
- Una excepción autorizada es una concesión puntual (registro, regla, gate) con caducidad; no es una política de excepciones general. No son exceptuables las reglas no negativas, los problemas estructurales ni la clasificación.
- Ante un rechazo técnico en la ingestión (I09) el contenido rechazado no se conserva; solo queda la recepción con su motivo. Una zona de rechazo permitiría reprocesarlo sin pedir la reentrega.

## Versionado, reproceso e idempotencia

- Las versiones `@n` son manifiestos propios del simulador. Un candidato fallido o bloqueado **consume su número** (decisión del escenario). En motores reales el número o la instantánea lo asigna el motor y la sintaxis de Time Travel cambia.
- **Límite de los motores reales**: la ventana consultable de Time Travel está acotada por la retención y la limpieza de archivos antiguos; no sustituye una copia de respaldo.
- La retención es simple (`keepLast` por capa); no hay políticas por tiempo ni por tamaño. La retención, la consulta, la restauración y el rollback del capítulo 11 se calculan sobre una copia del lago.
- **APPEND y duplicados entre lotes** (VB-13): en APPEND la deduplicación solo ve el delta; el motor lo detecta y emite una advertencia, y lo declara como la **única excepción** a la equivalencia APPEND = ejecución desde cero.
- La idempotencia es por `eventId` y por clave de negocio; no se modelan otras claves ni ventanas de deduplicación.
- Los incidentes se inyectan en un **contexto fijo** (I10–I12 e I15–I18 sobre v1 más reproceso v2; I13 sobre un reintento; el resto sobre la carga inicial). Otro contexto podría dar otra consecuencia.
- Los checkpoints y la huella de configuración son un modelo didáctico de la reanudación, no el mecanismo de un motor concreto.

## Gobernanza y seguridad

- La **seudonimización es simulada** (hash no criptográfico con una sal fija del escenario) y **no es anonimización**: se puede reidentificar. Silver conserva `customerId` junto al token; la pseudonimización protege lo que expone Gold.
- `cliente` se clasifica `internal` (decisión del escenario); en otro caso el identificador del cliente podría ser dato personal. Los atributos restringidos declarados son `email` y `documento`; además se depura todo atributo no declarado (`classify` falla cerrado, F7-G05), y `RESTRICTED_ATTRIBUTES` es derivado e informativo.
- Los roles y la autoridad son una tabla didáctica; no sustituyen un sistema de control de acceso, de gestión de claves ni de auditoría. No es una evaluación legal del tratamiento de datos personales.
- La eliminación controlada deja evidencia por hash y depura las copias en las peticiones guardadas; no modela el borrado físico de archivos ni de copias de respaldo.
- `COR-001` está autorizada por `steward-ventas`, un responsable del escenario que no es un rol de `ROLES`; las concesiones de excepción sí validan el rol.
- La depuración de atributos restringidos actúa sobre las claves de primer nivel del payload: el contrato de tipos es `Record<string,string>`. Un valor anidado bajo un atributo `internal` queda fuera del contrato y no se analiza.
- `payloadHash` es un hash sin sal: sirve como evidencia de existencia del registro, no como anonimización (un valor de entropía baja puede recuperarse por fuerza bruta).

## Linaje y observabilidad

- El linaje de **tabla y columna** de la vista es declarado, no calculado por el motor; el grafo del motor llega hasta el registro, la ejecución y la versión. Una versión purgada se reconstruye desde el manifiesto (aristas inferidas).
- No se modela intercambio de linaje con herramientas externas (por ejemplo, formatos estándar de linaje).
- Las estimaciones (antigüedad de la publicación) se rotulan como estimadas. Una métrica no disponible es `null` con motivo, nunca 0.
- «Contratos satisfechos» no figura entre las métricas calculadas (la especificación lo contemplaba).

## Laboratorio (capítulo 16)

- Experimento activo: ofrece solo los incidentes I02, I10, I11 e I12; los resultados son visibles aunque la evaluación esté bloqueada (las predicciones no se evalúan con el candado).
- El escenario base usa los ocho registros fijos del caso; los demás experimentos usan datos generados con la semilla elegida (`shared/random`).
- El motor admite hasta 10.000 registros, 1–3 fuentes y 1–6 lotes; la **capacidad oficial** del laboratorio la fija [benchmarks.md](benchmarks.md), que fija 5.000 registros como oficial y 10.000 como experimental, medidos en el motor (Node) y, desde la Fase 7 (F7-G01), también en la interfaz (Chromium, compilación de producción).
- Se compara el motor con un oráculo independiente (`labReference.ts`); la equivalencia es una verificación del simulador, no una validación de un sistema real.

## Evaluación y docencia

- El **candado de Evaluación** es un control **pedagógico, no de seguridad**: la marca vive en `sessionStorage` (`dvl:medallion:eval`) y un estudiante que conozca la interfaz puede saltárselo. No sustituye la supervisión.
- La guía docente por capítulo, el banco de preguntas, los capítulos y el inventario de escenarios se generan desde el código y los mantiene al día `tests/medallion-docs.test.ts` (DOC-10, corregido en F7-G02). Lo que no está en el código vive en [guia-general.md](guia-general.md), que se edita a mano y no repite cifras.
- Ganchos de prueba: `window.__dvl_med` (`{ store, playback, modes }`) y `window.__dvl_lab` (`{ store }`), solo con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`; ausentes del build normal. `__dvl_medallion` no existe.
- Los **cinco módulos de la cátedra** no constan en la documentación del repositorio; la matriz de [cobertura-academica.md](cobertura-academica.md) se apoya en los cinco simuladores y está rotulada como inferida.
- Plataforma: ver [../limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md) para las limitaciones comunes y la evolución prevista.
