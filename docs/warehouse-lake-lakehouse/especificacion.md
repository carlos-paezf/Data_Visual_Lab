# Especificación · Data Warehouse vs. Data Lake vs. Lakehouse (Fase 8)

Identificador de módulo: `warehouse-lake-lakehouse` (reservado en `src/platform/catalog.ts`). Código en
`src/simulations/warehouse-lake-lakehouse/`. Autor de la especificación: Opus (dirección técnica). Normativa para los
Incrementos B–G; las decisiones posteriores se añaden como apéndices fechados y prevalecen sobre el cuerpo.

## 1. Objetivo pedagógico

Que el estudiante explique, con evidencia observada en el motor, qué **mecanismos** (organización física, formato de
archivo, formato de tabla, catálogo, plan de consulta, protocolo de commit, snapshots, gestión de archivos, separación
de almacenamiento y cómputo) justifican elegir un perfil Warehouse, Lake, Lakehouse o una combinación para una carga
de trabajo concreta. No es una comparación de costos, iconos o definiciones.

Errores conceptuales que el módulo debe desmontar con un contraejemplo ejecutable (cada uno con una pregunta o
variante que lo demuestre): Warehouse = solo estructurado; Lake = sin esquema / desorganizado; Warehouse ⇒ ETL;
Lakehouse ⇒ ELT; schema-on-read = sin esquema; schema-on-write ⇒ no se conserva el bruto; Parquet = tabla
transaccional; Parquet garantiza ACID; todos los Lakehouse tienen las mismas garantías; Medallion es exclusivo del
Lakehouse; Lakehouse siempre es más barato; categorías mutuamente excluyentes; separación almacenamiento/cómputo
exclusiva de una arquitectura; SQL sobre archivos = Lakehouse.

Vocabulario que se distingue en todo el módulo (glosario y textos): arquitectura, almacenamiento, formato de
archivo, formato de tabla, catálogo, motor de procesamiento, motor de consulta, protocolo transaccional, producto
comercial, patrón de organización de datos.

## 2. Prerrequisitos

ETL vs. ELT (orden de la transformación), Data Quality (reglas, rechazos), Medallion (capas; se cita, no se
reimplementa) y CDC (los cambios confirmados son la **entrada** del escenario de evolución; no se reimplementa el
protocolo CDC).

## D. Modelo de dominio

Determinístico, sin React, sin `Date.now()` ni `Math.random()` (aleatoriedad solo con `shared/random`). Capas
separadas: (1) estado lógico, (2) organización física simulada, (3) metadatos, (4) ejecución de consultas,
(5) control transaccional, (6) métricas, (7) reproducción, (8) renderizado, (9) contenido académico. Las capas 1–6
viven en `domain/` y no importan nada de `components/`, `content/` ni de otros simuladores. Utilidades numéricas
genéricas: `src/shared/numeric/` (política numérica de la bitácora de la Fase 8).

### D.1 Caso empresarial y escenario canónico (S0)

Registros brutos de ventas (fuente `ecommerce`, archivo de entrega `ventas_2026-12.csv`):

| Registro | txn | cliente | importe COP | fecha (texto bruto) |
|---|---|---|---:|---|
| R01 | T001 | C01 | 100000 | 01/12/2026 |
| R02 | T002 | C02 | 50000 | 01/12/2026 |
| R03 | T002 | C02 | 50000 | 01/12/2026 |
| R04 | T003 | C01 | 75000 | 02/12/2026 |
| R05 | T004 | C03 | -5000 | 02/12/2026 |
| R06 | T005 | C03 | 40000 | 31/11/2026 |
| R07 | T006 | C99 | 80000 | 03/12/2026 |
| R08 | T007 | C03 | 55000 | 03/12/2026 |

Maestro de clientes: C01 Bogotá, C02 Medellín, C03 Cali.

Reglas (mismas que los escenarios previos; implementación propia del módulo): R-IMP importe entero ≥ 0;
R-FEC fecha de calendario válida `dd/mm/aaaa`; R-CLI cliente existente en el maestro; R-DUP deduplicación por `txn`
conservando el **primer registro en orden de llegada** (R02 gana a R03, determinístico). Orden de evaluación: R-FEC,
R-IMP, R-CLI sobre cada registro; después R-DUP solo entre registros válidos.

Resultados normativos: 8 originales; válidas T001, T002, T003, T007 (4); rechazadas R05 (R-IMP), R06 (R-FEC),
R07 (R-CLI) (3); duplicado excedente R03 (1). Total 280000 COP; promedio 70000 COP (entero exacto). Ventas por
ciudad: Bogotá 175000, Medellín 50000, Cali 55000.

Estratos de almacenamiento que no se confunden (se nombran así en UI, métricas y código):
- **bruto**: los 8 registros tal como llegaron (archivo u objeto); disponible ≠ validado ≠ publicado;
- **físico**: archivos/segmentos simulados que materializan una tabla;
- **lógico**: el conjunto de filas que una versión de tabla expone;
- **analítico**: el resultado de una consulta (agregados).

### D.2 Escenario de evolución (S1)

Cambios confirmados (entrada al almacenamiento; equivalen a C101–C104 de CDC, con `T008` asignado a C01 como en
Medallion porque este módulo valida cliente contra el maestro):

| Cambio | Operaciones | Estado lógico tras aplicarlo |
|---|---|---|
| E1 | insertar T008 (C01, 20000, 04/12/2026) | 5 filas, 300000 |
| E2 | actualizar T002 → 65000 | 5 filas, 315000 |
| E3 | eliminar T003 | 4 filas, 240000 |
| E4 | (atómico) actualizar T001 → 110000 e insertar T009 (C02, 40000, 05/12/2026) | 5 filas, 290000 |

Final: T001 110000, T002 65000, T007 55000, T008 20000, T009 40000 → 5 filas, 290000 COP; por ciudad Bogotá
130000, Medellín 105000, Cali 55000. Cada cambio es una transacción de tabla (V1 = carga inicial, V2..V5 = E1..E4 en
los perfiles que versionan).

### D.3 Escenario de lectura y pruning (S2, normativo)

Tabla `ventas_lectura`, 24 filas, columnas en archivo: `txn` (clave), `ciudad`, `importe`, `fecha`; columna de
partición `mes` (en la ruta, no en el archivo). 2 particiones × 3 archivos × 2 grupos de filas × 2 filas:

| Partición | Archivo | Grupo | Filas (importe, ciudad) | min–max importe |
|---|---|---|---|---|
| mes=2026-11 | F1 | g1 | 300000 Bogotá · 40000 Cali | 40000–300000 |
| | F1 | g2 | 70000 Medellín · 80000 Bogotá | 70000–80000 |
| | F2 | g1 | 25000 Cali · 35000 Medellín | 25000–35000 |
| | F2 | g2 | 110000 Cali · 50000 Bogotá | 50000–110000 |
| | F3 | g1 | 65000 Bogotá · 15000 Medellín | 15000–65000 |
| | F3 | g2 | 95000 Cali · 55000 Medellín | 55000–95000 |
| mes=2026-12 | F4 | g1 | 120000 Bogotá · 30000 Cali | 30000–120000 |
| | F4 | g2 | 20000 Medellín · 45000 Bogotá | 20000–45000 |
| | F5 | g1 | 10000 Cali · 60000 Medellín | 10000–60000 |
| | F5 | g2 | 15000 Bogotá · 90000 Cali | 15000–90000 |
| | F6 | g1 | 150000 Medellín · 200000 Cali | 150000–200000 |
| | F6 | g2 | 5000 Bogotá · 99999 Medellín | 5000–99999 |

`txn` = `L01`…`L24` en el orden de la tabla; `fecha` = un día del mes de la partición (determinístico).

Consulta Q-S2: `SELECT ciudad, SUM(importe) FROM ventas_lectura WHERE mes = '2026-12' AND importe >= 100000 GROUP BY
ciudad`. Resultado normativo (idéntico en todas las variantes válidas): Bogotá 120000, Medellín 150000, Cali 200000
(3 filas devueltas; total 470000).

Tamaños **simulados** (no son bytes reales ni compresión real): ancho por valor `txn` 6 B, `ciudad` 8 B,
`importe` 8 B, `fecha` 4 B; pie (footer) de archivo 32 B; un fragmento de columna (column chunk) = filas × ancho.

| Variante (Parquet, perfil Lake) | Archivos abiertos | Grupos leídos | Columnas | Filas examinadas | Bytes simulados |
|---|---:|---:|---:|---:|---:|
| sin optimización | 6 | 12 | 4 | 24 | 816 (= 6·32 + 24·26) |
| + partition pruning | 3 | 6 | 4 | 12 | 408 |
| + projection pruning | 3 | 6 | 2 | 12 | 288 (= 3·32 + 12·16) |
| + estadísticas por grupo (data skipping) | 3 (F5 se abre para leer su pie y se descarta) | 2 (F4.g1, F6.g1) | 2 | 4 | 160 (= 3·32 + 4·16) |

En los perfiles con estadísticas en metadatos de tabla (Lakehouse: manifiesto; Warehouse: metadatos de segmento del
catálogo gestionado) F5 se descarta **sin abrirlo**: 2 archivos abiertos, 128 B. En CSV (orientado a filas, sin
estadísticas ni pie) la proyección no reduce bytes: se leen filas completas. Predicate pushdown: el filtro
`importe >= 100000` se evalúa dentro del lector; con pushdown el lector entrega 3 filas al operador superior, sin él
entrega las 4 filas examinadas (o 12/24 según la variante) y el operador Filter descarta. Pushdown, partition pruning,
projection pruning y data skipping son contadores **distintos** en el plan.

Variantes de estadísticas: **ausentes** (sin data skipping; se leen los 6 grupos de la partición), **incompletas**
(F6 sin estadísticas: se lee entero; F5 se descarta), **desactualizadas** (F4 reescrito fuera del protocolo: sus
estadísticas dicen máx. 90000 pero contiene 120000). Política segura (por defecto): cada estadística registra la
versión del archivo que describe; si no coincide, la estadística se ignora y el archivo se lee → resultado correcto.
Variante explícita **insegura** (rotulada): se confía en la estadística → se omite Bogotá 120000; el oráculo marca la
divergencia (resultado `divergent`, nunca silencioso).

### D.4 Perfiles arquitectónicos (definición explícita; no describen productos)

| Capacidad | Warehouse (W) | Lake (L) | Lakehouse (LH) |
|---|---|---|---|
| Almacenamiento | gestionado por el motor (segmentos) | objetos/archivos en un almacén | objetos/archivos en un almacén |
| Esquema | declarado al escribir (schema-on-write) | en el archivo o aplicado al leer (schema-on-read); variantes con contrato | esquema de tabla en metadatos + esquema de archivo |
| Formatos | interno (columnar simulado) | CSV, JSON, Avro, Parquet; también no estructurados (documentos/imágenes sintéticos como objetos opacos) | Parquet + metadatos de tabla educativos |
| Catálogo | integrado | opcional (variantes: sin catalogar, catalogado, particionado, con contrato y calidad) | catálogo + metadatos de tabla |
| Transacciones | ACID del motor sobre tablas gestionadas (aislamiento por snapshot simulado) | ninguna a nivel de tabla: escribir un archivo lo hace visible al listar | commit atómico por intercambio del puntero de versión (D.6) |
| Historial | retención histórica gestionada de N versiones (capacidad variable en productos reales) | ninguno (salvo copias) | snapshots + time travel dentro de la retención |
| Motor de consulta | integrado | independiente (lee archivos o catálogo) | independiente, lee metadatos de tabla |
| Estadísticas para skipping | metadatos de segmento en catálogo | pie de Parquet (requiere abrir el archivo) | estadísticas por archivo en el manifiesto + pie |

Cada vista y cada pregunta que compare perfiles dice «en este perfil simulado». Iceberg, Delta Lake y Hudi se
presentan conceptualmente con sus diferencias (organización de metadatos, estrategias de escritura, control de
concurrencia) y ninguno se emula.

### D.5 Organización física y formatos

- `DataFile { path, format: 'csv'|'json'|'avro'|'parquet', partition: Record<string,string>|null, rows, rowGroups?:
  RowGroup[], fileSchema: FileSchema, sizeBytesSimulated, version, status }` (`status` lo deriva quien lo consulta:
  activo en una versión, obsoleto, huérfano, no registrado).
- Parquet simulado: grupos de filas → fragmentos de columna con `min`, `max`, `nullCount` opcionales; pie con esquema
  y estadísticas. Avro: bloques por filas con esquema en cabecera. CSV: filas de texto sin tipos ni estadísticas.
  JSON (líneas): objetos autodescritos, tipos del JSON. No hay codificador binario. Tamaños = parámetros declarados
  (D.3). Ninguna relación de compresión se presenta como medición.
- Particionamiento: por fecha, región/ciudad o atributo elegido; métricas de archivos pequeños, particiones vacías,
  skew (máx./mediana de filas por partición) y explosión de particiones con claves de alta cardinalidad.

### D.6 Formato de tabla educativo (Lakehouse) y control transaccional

- `TableMetadata { tableId, schemas: Schema[] (con fieldId estable), currentSchemaId, partitionSpec, versions:
  Version[], current: versionId|null, properties }`; `Version { id, parent, schemaId, manifest: FileRef[],
  deleteFiles: DeleteFileRef[], committedAt (reloj lógico), operation, summary }`.
- **Frontera de atomicidad:** una escritura (1) escribe archivos candidatos en el almacén (visibles al listar, no
  publicados), (2) construye la nueva versión, (3) valida invariantes y conflictos contra la versión actual y
  (4) **intercambia el puntero `current` de forma atómica** (compare-and-swap sobre `current` = versión base). Solo el
  paso 4 publica. Un fallo en 1–3 deja `current` intacto y los archivos escritos como **huérfanos**.
- ACID observable: A = todo o nada en el puntero; C = invariantes declaradas (esquema, claves únicas, importes);
  I = aislamiento por snapshot (un lector fija una versión al empezar); D = el estado persistido **simulado** sobrevive
  a la reproducción y al retroceso; la aplicación en memoria no ofrece durabilidad física (declarado).
- **Concurrencia (optimista, educativa):** dos escritores A y B leen V1; A publica V2. B intenta publicar con base V1:
  el CAS falla. Política declarada por escenario: `abort` (B aborta), `retry` (B relee V2, revalida y reintenta: si
  sus cambios no conflictan con los de A según la regla de conflicto, publica V3; si conflictan, aborta), `fail-on-any`
  (todo cambio concurrente aborta). Regla de conflicto: por **claves** lógicas tocadas en operaciones de
  actualización/borrado y por **archivos** reescritos (dos escritores que reescriben el mismo archivo conflictan aunque
  las claves sean disjuntas). Un append puro no conflicta con otro append. No se fusiona automáticamente por defecto.
  No se declara serializabilidad.
- **Estrategias de escritura:** append, overwrite (de partición o de tabla), merge (upsert por clave),
  Copy-on-Write (reescribe los archivos afectados) y Merge-on-Read (escribe archivos de borrado por posición/clave y
  combina al leer). Métricas: archivos y bytes escritos, archivos leídos por consulta, costo de lectura combinada.
  Ninguna estrategia duplica efectos: tras E2 el total es 315000 tanto en CoW como en MoR.
- **Snapshots y time travel:** una consulta con `version` lee esa versión (su manifiesto y sus archivos de borrado),
  nunca el estado vigente. Una versión expirada no es consultable: resultado `unavailable` con motivo (no cero, no
  vigente). Rollback = publicar una versión nueva cuyo manifiesto es el de una versión anterior (no borra historial).
- **Retención y limpieza:** expirar versiones más antiguas que la ventana (por cantidad o reloj lógico); un archivo es
  eliminable si no lo referencia ninguna versión retenida **ni** una escritura en curso; limpieza de huérfanos con
  umbral de antigüedad (un archivo recién escrito por una escritura no confirmada no se borra antes del umbral).
  Time travel ≠ backup: si el almacén se pierde, se pierden todas las versiones (incidente de pérdida irrecuperable).
- **Compactación:** reescribe N archivos pequeños en archivos de tamaño objetivo como una versión nueva
  (`operation: 'compact'`, mismo conjunto lógico). Los archivos antiguos siguen referenciados por versiones retenidas.
  Fallo durante la compactación = huérfanos, `current` intacto. La compactación puede empeorar una carga (reescritura
  costosa, pérdida de skipping si mezcla rangos): el modelo de costos lo muestra.
- **Evolución de esquemas:** añadir opcional (archivos viejos leen `null`), añadir obligatoria (rechazada salvo valor
  por defecto declarado), ampliación compatible (int → long; importe entero → decimal no se modela), incompatible
  (texto → número: rechazada), renombrar (por `fieldId`: los archivos viejos siguen leyéndose), eliminar columna (se
  oculta; los archivos la conservan). Se distinguen esquema de archivo, de tabla, del consumidor y del catálogo.
  Perfil Lake sin metadatos de tabla: el renombrado por nombre rompe la lectura de archivos viejos (contraejemplo).
- **Warehouse:** tablas gestionadas con el mismo modelo de versión interno (no expuesto como archivos), DML atómico
  (UPDATE/DELETE/MERGE), carga completa e incremental, esquema estrella mínimo (`fact_ventas` grano = una venta,
  `dim_cliente`, `dim_fecha`), retención histórica de N versiones.
- **Lake (base):** escribir = poner objetos; un lector lista la carpeta → ve archivos a medio publicar (escritura en
  dos archivos: lector intermedio ve uno) → lectura inconsistente demostrable. Con catálogo: la tabla es lo que el
  catálogo registra (archivos no registrados son invisibles para el motor que usa el catálogo y visibles para el que
  lista).

### D.7 Catálogo y metadatos

`CatalogEntry { tableId, location, format, tableFormat: 'managed'|'none'|'educativo', schema, partitionSpec,
activeFiles, stats, versions, owner, steward, classification, policies, dataProduct?, registeredAt }`. Estados
demostrables: datos sin metadatos suficientes; tabla catalogada; archivo agregado fuera del mecanismo de publicación;
archivo existente pero no visible en un snapshot; catálogo desactualizado (particiones nuevas no registradas);
referencia a archivo inexistente (lectura → error `missing-file`, nunca resultado parcial silencioso). El catálogo
técnico no es la gobernanza completa (texto explícito).

### D.8 Consultas

Modelo tipado `Query { table, version?: number|'current', select: Column[], filters: Predicate[] (conjunción;
operadores = ≠ < ≤ > ≥ in), groupBy: Column[], aggregates: ('sum'|'count'|'avg'|'min'|'max')(col)[], orderBy?,
join?: { dim: 'dim_cliente', on: 'cliente' } }`. Validación previa (columnas existentes, tipos, agregados numéricos);
nunca SQL arbitrario. Plan = árbol de operadores `ResolveTable → ResolveMetadata → ListOrSelectFiles →
(PartitionPrune) → (FileSkip por estadísticas) → Scan(projection, pushdown?) → (RowGroupSkip) → Filter → (Join) →
Aggregate → Sort → Result`, cada uno con contadores. El ejecutor sigue el plan: los contadores del plan son los de la
ejecución (no estimaciones aparte). Optimizaciones conmutables por consulta según capacidad del perfil. El listado SQL
y el JSON del plan se generan del mismo objeto `Query`/`Plan`.

### D.9 Oráculo independiente (`domain/reference.ts`)

Evalúa una `Query` sobre las **filas lógicas** esperadas de una versión, reconstruidas por el propio oráculo desde la
definición del escenario (registros brutos + reglas propias + lista de cambios confirmados hasta la versión) sin
usar planificador, pruning, estadísticas, archivos, manifiestos ni funciones del ejecutor. Implementación propia y
simple (mapas por clave, sin copias completas por cambio: aplicación incremental sobre un único mapa con snapshot
por versión solo cuando se consulta). Comparación por clave de grupo: filas, columnas, agregados, ausencia de
pérdidas y duplicados. Veredictos: `equivalent`, `divergent` (con arquitectura, motivo y claves), `not-evaluable`
(con motivo: versión no disponible en el oráculo, consulta inválida, resultado `unavailable` del motor esperado).

### D.10 Gobernanza

Roles: Data Owner, Data Steward, Administrador de plataforma, Data Engineer, Analista, Data Scientist, Auditor.
**Una sola fuente de verdad** de clasificación de atributos (`domain/classification.ts`): `cliente` = identificador
seudónimo (restringido), `ciudad` = interno, `importe` = confidencial de negocio, `txn` = interno; los documentos y
las imágenes sintéticas del Lake = restringido. Toda política, máscara, vista y texto deriva de esa tabla (lección
Medallion). Acceso a bruto vs. publicado; minimización (el analista recibe agregados por ciudad, no `cliente`);
retención; auditoría (cada decisión de acceso queda registrada: permitida/rechazada, rol, objeto, motivo). Controles
simulados y declarados como tales.

### D.11 Separación almacenamiento/cómputo y costos ilustrativos

Cómputo: unidades de cómputo simuladas, cola FIFO de consultas, concurrencia máxima, escalado manual (1/2/4
unidades); latencia simulada = costo fijo + archivos abiertos × costo de apertura + bytes simulados / ancho de banda
por unidad. Varios motores leyendo el mismo almacenamiento (LH, L). No se afirma escalabilidad ilimitada.
Costos: parámetros con unidad, valor, alcance, supuesto y fórmula (almacenado, leído, escrito, transferencia,
archivos abiertos, cómputo, metadatos, costo fijo por consulta, retención, compactación) en **unidades de costo
ilustrativas (uc)**; ningún precio de proveedor. Cargas normativas donde gana cada perfil y una híbrida; la fórmula es
la misma para todos los perfiles (no se manipula). Pruebas: cambiar un supuesto cambia el ganador en al menos una
carga.

### D.12 Incidentes (≥ 18, efecto real en el motor)

1 archivo con esquema incompatible; 2 archivo corrupto simulado; 3 duplicados; 4 particionamiento excesivo; 5 skew;
6 archivos pequeños; 7 estadísticas ausentes; 8 metadatos desactualizados; 9 archivo no registrado; 10 referencia a
archivo inexistente; 11 fallo de escritura antes del commit; 12 conflicto entre escritores; 13 fallo de
compactación; 14 consulta sobre versión no disponible; 15 eliminación prematura de archivo referenciado;
16 evolución incompatible de esquema; 17 acceso no autorizado simulado; 18 sobrecarga de consultas.
Cada uno: `id, preconditions, activation (config), cause, evidence (contadores/estado observables), impact,
outcome, recovery (config), recoveryOutcome ('converges'|'unavailable'|'external-recovery-required'), limits`.
El catálogo estructurado se genera o valida contra `docs/warehouse-lake-lakehouse/incidentes.md`. Pruebas: activación
produce la evidencia; recuperación produce el `recoveryOutcome` declarado (15 = irrecuperable si la versión que lo
necesitaba se conserva y el archivo no tiene copia: `external-recovery-required`).

### D.13 Métricas

Calculadas del dominio, cada una con definición, unidad, alcance, fuente y limitación (tabla en `metricas.md`
generada o verificada desde `domain/metrics.ts`). Almacenamiento: registros lógicos, archivos físicos simulados,
activos, obsoletos, huérfanos, particiones, bytes simulados, versiones. Consulta: archivos candidatos/descartados,
grupos examinados, columnas, filas leídas/devueltas, bytes simulados, operaciones, tiempo simulado. Transacciones:
commits, abortos, conflictos, reintentos, versiones. Gobernanza: objetos catalogados, atributos clasificados,
accesos permitidos/rechazados, elementos afectados por retención. Costos: almacenamiento, lectura, escritura, cómputo,
metadatos, transferencia. «No disponible» = `null` + motivo. Ningún valor simulado se presenta como bytes leídos por
el navegador.

### D.14 Laboratorio

Parámetros: registros, archivos, distribución, formato, particionamiento, tamaño objetivo de archivo, columnas,
selectividad, estadísticas, optimizaciones, estrategia de escritura, versiones, escritores concurrentes, retención,
compactación, unidades de cómputo, costos unitarios, incidentes, semilla. Valores solicitados → aceptados (con ajuste y
motivo) → efectivos generados. Estimador de costo previo a la ejecución con umbral de rechazo con motivo visible
(lección R4-08 de CDC); la capacidad oficial y la experimental se fijan con los benchmarks de esta fase, no se copian
de CDC ni de Medallion. Hipótesis antes de ejecutar (patrón del laboratorio de CDC).

## K. Contratos (resumen normativo)

- K1 `domain/` puro y determinístico; `run*` nunca lanza: devuelve resultado o rechazo con motivos.
- K2 Toda vista recibe estados del dominio ya calculados; el renderizado no recalcula reglas.
- K3 Una ejecución es una lista de pasos (`Step { id, kind, location, component, input, output, metadataUsed,
  metrics, codeRef, explanation, limitation }`) reproducible hacia delante y atrás (I18/I19).
- K4 Los listados de código se generan desde los objetos `Query`, `Plan`, `TableMetadata` y estrategias; los
  listados estáticos indican dialecto o «ilustrativo».
- K5 Ninguna importación desde otros simuladores; extracción a `shared` solo con segundo consumidor real.
- K6 Política numérica de la Fase 8: importes enteros seguros |v| ≤ 10^11, sumas comprobadas, `null` con motivo.

## I. Invariantes (cada una con prueba automática; numeración normativa)

I1 Una consulta correcta devuelve el resultado del oráculo. I2 Las optimizaciones válidas no alteran el resultado.
I3 El particionamiento no pierde ni duplica registros. I4 La compactación conserva el conjunto lógico.
I5 Escribir archivos candidatos no publica una versión. I6 Un commit fallido no altera la versión vigente.
I7 Un lector de snapshot obtiene el contenido de la versión seleccionada. I8 Una versión publicada no referencia
archivos inexistentes en un escenario válido. I9 Un conflicto sigue la política declarada. I10 Una actualización no
duplica efectos monetarios. I11 Una eliminación retira el registro del estado vigente. I12 La retención no elimina
archivos necesarios para versiones conservadas. I13 La limpieza de huérfanos no elimina archivos activos ni
escrituras en curso dentro del umbral. I14 Los datos rechazados conservan evidencia cuando la política lo exige.
I15 Parámetros inválidos → resultado controlado con motivo. I16 Importes y agregados exactos (contraste BigInt en
pruebas). I17 No disponible ≠ 0. I18 Velocidad y resolución no modifican resultados. I19 Retroceder reconstruye el
estado lógico esperado. I20 La semilla reproduce el escenario. I21 Las tres arquitecturas producen el mismo
resultado para la misma consulta, datos y corte lógico (S0: 280000; S1: 290000; S2: Q-S2). I22 El plan mostrado es
el plan ejecutado (contadores iguales).

Pruebas: unitarias, de propiedades (fuzz con semillas fijas), diferenciales motor-vs-oráculo para los tres perfiles,
adversariales, y mutaciones focalizadas (p. ej. desactivar la comprobación de versión de estadísticas, publicar antes
del CAS, borrar archivos referenciados) que las pruebas deben detectar.

## X. Experiencia (normativo para C–E)

Estructura del módulo según el patrón de CDC (`app/`, `components/`, `components/views/`, `content/chapters/`,
`state/`, `styles/`), shell compartido (`SimulationShell`, `ShellHeader`, `ShellControls`, `PlaybackController`,
modos, inspector, historial, visor de código, glosario, evaluación, preferencias, layout, movimiento reducido).

Capítulos (16): 1 Fundamentos (comparador arquitectónico, S0 en los tres perfiles); 2 Tipos de datos y
almacenamiento; 3 Data Warehouse (tablas gestionadas, estrella mínima); 4 Data Lake (bruto, formatos, variantes de
catalogación); 5 Lakehouse (archivos + metadatos de tabla); 6 Formatos (CSV/JSON/Avro/Parquet, Parquet Inspector);
7 Particionamiento; 8 Catálogos y metadatos (+ variante de evolución de esquema por `fieldId`); 9 Consultas y
optimización (S2, Query Plan Viewer, Pruning Inspector); 10 Transacciones (frontera de atomicidad, fallo antes del
commit, huérfanos; + variante de esquema incompatible); 11 Concurrencia (2 escritores + lector); 12 Versionado y time
travel (S1, rollback, retención, + variante de esquema histórico); 13 Escrituras y compactación (append/overwrite/
merge/CoW/MoR, archivos pequeños); 14 Rendimiento y costos (almacenamiento/cómputo, cargas, costos ilustrativos);
15 Gobernanza y decisión arquitectónica; 16 Laboratorio. Cada capítulo: objetivo observable, prerrequisitos,
≤ 2 conceptos núcleo + complementarios, escenario, variantes, operaciones, código sincronizado, métricas, preguntas,
conclusión y limitaciones. Cada paso muestra entrada, ubicación, componente activo, operación, metadatos usados,
resultado, métrica, código, explicación y limitación.

Vistas: Architecture Comparator, Storage Explorer, File Format Explorer, Parquet Inspector, Metadata Explorer, Query
Plan Viewer, Pruning Inspector, Transaction Viewer, Snapshot Explorer, Compaction Viewer, Workload & Cost Comparator,
Governance Inspector. Primero una experiencia vertical completa (Incremento C: capítulos 1 y 9) antes de ampliar.

Evaluación: candado pedagógico existente; cada pregunta con objetivo, contexto, evidencia, revelaciones, respuesta,
justificación, error frecuente y demostración; pruebas de fuga sobre nombres de variantes, notas, código, veredictos,
métricas, clases, inspectores, historial, metadatos, resultados de consultas, estados transaccionales y costos. El
candado no es seguridad contra lectura del JavaScript (declarado).

Accesibilidad y diseño: 1280×720, 1366×768, 1920×1080, 2560×1440, 3840×2160; cuatro modos; foco visible, teclado,
movimiento reducido, estados no solo por color, tablas con desplazamiento interno, narrativa visible, sin
superposiciones (pruebas geométricas como `e2e/cdc-r3-layout.spec.ts`; lecciones R3-03 de CDC y VF-10 de IvF). No se
reduce la tipografía para acomodar elementos.

## Limitaciones declaradas (iniciales)

Formatos sin codificación binaria; tamaños simulados; una sola tabla de hechos por escenario principal; cómputo y
costos ilustrativos; durabilidad solo del estado simulado; sin SQL arbitrario; Iceberg, Delta Lake y Hudi solo
conceptuales; controles de acceso simulados; Firefox no verificable en este entorno. La seudonimización simulada es un hash
sin clave, reversible por diccionario (no anonimiza). Los roles de solo agregados reciben celdas con al menos 2 filas
(k = 2) y no reciben min/max/primeros de identificadores. En el Lake sin formato de tabla dos trabajos concurrentes
pierden actualizaciones sin aviso (lección del capítulo 4). Los incidentes del laboratorio no se inyectan en la corrida:
se descartan con un ajuste visible. El límite de 3000 ms del laboratorio se calibró en esta máquina; el cálculo es
síncrono (sin Web Workers, decisión de fase) y el peor caso aceptado midió cerca del 68 % del límite en WebKit.

## Apéndice A · Decisiones de Opus tras la coplanificación con Sonnet (normativo; prevalece)

La sección «B. Experiencia» pasa a llamarse **X** para no chocar con los Incrementos y las líneas B1/B2.

- **A1 Cifras de las variantes de estadísticas (S2, consulta Q-S2):**

  | Variante | Lake (Parquet, pie) | Lakehouse (manifiesto) | Resultado |
  |---|---|---|---|
  | ausentes | 3 archivos, 6 grupos, 12 filas, 288 B | 3 archivos, 6 grupos, 288 B | correcto |
  | incompletas (F6 sin estadísticas en pie ni manifiesto) | 3 archivos, 3 grupos (F4.g1, F6.g1, F6.g2), 6 filas, 192 B | 2 archivos, 3 grupos, 160 B | correcto |
  | desactualizadas, política segura | no aplica (el pie se reescribe con el archivo) | 2 archivos, 2 grupos (F4.g1 por el pie nuevo, F6.g1), 4 filas, 128 B | correcto |
  | desactualizadas, insegura (rotulada) | no aplica | 1 archivo (F6), 1 grupo, 2 filas, 64 B | sin Bogotá: Medellín 150000, Cali 200000 (350000), `divergent` |

  La variante desactualizada usa el escenario **S2-stale**: las estadísticas **de metadatos** (manifiesto del
  Lakehouse; catálogo de segmentos en Warehouse) de F4 se escribieron cuando F4.g1 contenía 90000 en lugar de 120000
  (máx. 90000, `statsFileVersion` = 1); después F4 se reescribió fuera del protocolo (`fileVersion` = 2) con 120000 y
  con un pie nuevo y correcto. En Lake (solo pies) no aplica: lección «las estadísticas del pie viajan con el
  archivo; las de metadatos pueden quedar atrás». Política segura: estadística con `statsFileVersion ≠ fileVersion` se
  ignora y el archivo se abre. El oráculo usa las filas actuales. **Límite declarado:** la política segura compara
  la versión del manifiesto con la de las estadísticas y, al abrir un archivo, con la del almacén (la discrepancia
  queda en la traza y en el veredicto); NO detecta un objeto reescrito fuera del protocolo que se descarta sin
  abrirse: eso solo lo detecta el oráculo.
- **A2** `mes` no está en el archivo: el lector lo materializa desde la ruta. Sin partition pruning las filas de
  noviembre se leen y el filtro `mes` las descarta (no contaminan el resultado).
- **A3 Operadores:** `FileSkip` solo usa estadísticas de manifiesto (Lakehouse) o de catálogo de segmentos
  (Warehouse) y no abre archivos. En Lake: `OpenFile(pie) → RowGroupSkip`. Contadores separados: `filesOpened`,
  `footersRead`, `filesSkippedByPartition`, `filesSkippedByStats`, `groupsRead`, `groupsSkipped`, `columnsRead`,
  `rowsExamined`, `rowsAfterPushdown`, `rowsReturned`, `bytesSimulated`. En Warehouse la unidad es el segmento.
- **A4 I22:** `Plan` es una estructura inmutable sin contadores; `ExecTrace` lleva los contadores por id de
  operador. I22 = el conjunto y el orden de ids del plan mostrado son los del trace ejecutado, y todo contador visible
  procede del trace. No se muestran contadores estimados como si fueran de ejecución.
- **A5 Conflictos (ampliación de D.6):** tras el rebase de `retry` se revalidan las invariantes contra la versión
  vigente (dos appends concurrentes de la misma clave: el segundo aborta por `invariant`). Conflictan además:
  MoR por archivo objetivo + clave; overwrite de partición contra append en la misma partición; compactación contra
  update/delete que reescribe o marca un archivo que la compactación reemplaza.
- **A6 Reloj lógico:** un tick entero por evento de dominio (escritura, commit, expiración, limpieza), nunca por paso
  de reproducción. El umbral de antigüedad de huérfanos es el único mecanismo de protección de escrituras en curso.
- **A7 S1 en Lake:** E1–E4 son trabajos que reescriben archivos de forma no atómica y visible al listar; el estado
  intermedio de E4 (T001 ya en 110000, T009 aún ausente) es observable por un lector que lista. I21 para Lake se evalúa
  al terminar cada trabajo.
- **A8 Oráculo:** recibe una `LogicalHistory` declarada por el escenario o la prueba (entradas
  `data | noop | restore | schema`); para S0 aplica **sus propias** reglas a los registros brutos (no importa
  `rules.ts`). No se deriva de la salida del formato de tabla.
- **A9 Numérico:** `avg` es racional `{ num, den }` reducido (presentación con redondeo declarado; `den = 0` →
  `null` con motivo). Costos en **milésimas de uc** enteras. `src/shared/numeric` añade `checkedMul`.
- **A10 Tipos:** `DataFile` sin `status` almacenado (se deriva); `fileVersion` en lugar de `version`; `rowCount`;
  formato `'segment'` (Warehouse) y `OpaqueObject` para documentos e imágenes sintéticos.
- **A11 Incidentes:** 10 = referencia colgante por causa externa; 15 = eliminación por una limpieza propia
  insegura (mutación o retención mal configurada); su recuperación es `external-recovery-required` cuando no hay copia
  externa. 17 y 18 dependen de gobernanza y cómputo (integrador B3).
- **A12 Catálogo:** las estadísticas tienen una sola fuente (la instantánea de tabla o el pie); el catálogo guarda
  `registeredVersion` y las particiones registradas (lo que se desactualiza en el incidente 8).
- **A13 Cargas normativas (D.11):** W-BI (dashboards SQL repetitivos sobre estrella curada, alta concurrencia) →
  Warehouse; W-ARCH (archivo de brutos semiestructurados y no estructurados de acceso esporádico) → Lake; W-MIX
  (BI + ML sobre las mismas tablas curadas con actualizaciones, time travel y varios motores) → Lakehouse; W-HYB
  (brutos en Lake + capa servida a BI en Warehouse) → híbrida; W-NONE (latencia subsegundo a concurrencia muy alta con
  presupuesto mínimo) → ningún perfil cumple las restricciones. El ganador **emerge** de la fórmula única con los
  parámetros por defecto; las pruebas comprueban que cambiar un supuesto declarado cambia el ganador de al menos una
  carga. Latencia simulada entera con `ceil`.
- **A14 Reproducción:** la posición es el paso (`Step`); `stateAt(run, position)` con keyframes cada k pasos.
- **A15 Contrato compartido:** `domain/contract.ts` (propiedad de Opus, v1) es el único archivo que comparten las
  líneas B1 y B2; ninguna importa de la otra (prueba de importaciones). B2 recibe `FileIO` por inyección. Hitos:
  B1-α (`FileIO`, `ObjectStore`, S2) y B2-α (`createTable`, `append`, `snapshotOf`) desbloquean el Incremento C.
- **A16 Reutilización:** el módulo copia el esqueleto de shell de CDC (Header, Controls, Stage, ChapterClosing,
  `concealedKeys`) sin importarlo. Con tres consumidores la extracción a `shared` está justificada, pero se difiere a
  un cambio propio con su regresión (deuda registrada), para no tocar CDC y Medallion durante la fase.
