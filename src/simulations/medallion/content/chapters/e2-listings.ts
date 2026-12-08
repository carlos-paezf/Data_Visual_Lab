/**
 * Listados de código de los capítulos 9, 11 y 12 (material didáctico). La aplicación SIMULA estos conceptos: no ejecuta SQL, Python,
 * Spark, Delta Lake ni Iceberg y no los usa. Cada listado declara su dialecto; la sintaxis de Time Travel, `MERGE INTO`, `RESTORE` y
 * `replaceWhere` depende del motor y se marca como tal. Cada línea declara las claves de concepto que representa para resaltarla desde la vista.
 *
 * Coherencia con `domain/code.ts`: las tablas y columnas son las mismas (`bronze.ventas_raw`, `silver.ventas` con `txn_id`, `batch_id`,
 * `event_id`) y todo cálculo de Silver pasa por las reglas (la vista validada), nunca por una copia en crudo de Bronze.
 */

export interface ListingLine { readonly text: string; readonly keys: readonly string[] }
export interface ListingDef {
  readonly id: string;
  readonly label: string;
  readonly file: string;
  readonly dialect: string;
  readonly disclaimer: string;
  readonly comment: '--' | '#';
  readonly keywords: ReadonlySet<string>;
  readonly lines: readonly ListingLine[];
}

const DISCLAIMER = 'Listado ilustrativo: la aplicación solo simula estos conceptos y no ejecuta este código. La sintaxis depende del motor.';
const L = (text: string, ...keys: string[]): ListingLine => ({ text, keys });

const SQL_KW: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'JOIN', 'ON', 'USING', 'INSERT', 'INTO', 'MERGE', 'WHEN', 'MATCHED', 'THEN', 'UPDATE', 'SET', 'NOT', 'EXISTS', 'CREATE', 'OR', 'REPLACE',
  'TABLE', 'VERSION', 'OF', 'FOR', 'TO', 'RESTORE', 'DESCRIBE', 'HISTORY', 'AND', 'VALUES', 'PARTITION', 'OVERWRITE', 'VIEW', 'GROUP', 'BY', 'COUNT', 'SUM', 'CALL',
]);
const PY_KW: ReadonlySet<string> = new Set(['import', 'from', 'def', 'return', 'if', 'in', 'and', 'or', 'not', 'as', 'True', 'False', 'None', 'else', 'for']);

// ---------------------------------------------------------------------------------------------------------------
// Capítulo 9 · ingestión incremental e idempotencia
// ---------------------------------------------------------------------------------------------------------------

export const INC_LISTINGS: readonly ListingDef[] = [
  {
    id: 'sql', label: 'SQL', file: 'incremental.sql', dialect: 'SQL estilo Spark / Delta Lake (MERGE INTO), ilustrativo', disclaimer: DISCLAIMER, comment: '--', keywords: SQL_KW,
    lines: [
      L('-- Dialecto: SQL con extensiones al estilo de Delta Lake (MERGE INTO). Es sintaxis dependiente del motor.'),
      L('-- Listado ilustrativo: la aplicación no usa Delta Lake; solo simula estos conceptos y no ejecuta SQL.'),
      L(''),
      L('-- 1. Ingestión con idempotencia: la clave es el identificador del evento (event_id)'),
      L('INSERT INTO bronze.ventas_raw', 'guard'),
      L('SELECT r.record_id, r.txn, r.cliente, r.importe, r.fecha, e.event_id, e.batch_id, e.source_id', 'guard'),
      L('FROM staging.registros r JOIN staging.entrega e USING (event_id)', 'guard'),
      L('WHERE NOT EXISTS (SELECT 1 FROM bronze.recepciones x', 'guard'),
      L("                  WHERE x.event_id = e.event_id AND x.outcome = 'persisted');", 'guard'),
      L(''),
      L('-- Sin esa guardia, la misma entrega se escribe otra vez en Bronze:'),
      L('INSERT INTO bronze.ventas_raw', 'noguard'),
      L('SELECT r.record_id, r.txn, r.cliente, r.importe, r.fecha, e.event_id, e.batch_id, e.source_id', 'noguard'),
      L('FROM staging.registros r JOIN staging.entrega e USING (event_id);', 'noguard'),
      L(''),
      L('-- `nuevos` son las filas del lote que superaron la vista validada de medallion.sql (reglas y catálogo), con txn_id como clave de negocio.'),
      L('-- 2. Escritura de Silver con MERGE: una fila por clave de negocio (txn_id)'),
      L('MERGE INTO silver.ventas s USING nuevos n ON s.txn_id = n.txn_id', 'merge'),
      L('WHEN MATCHED THEN UPDATE SET *', 'merge'),
      L('WHEN NOT MATCHED THEN INSERT *;', 'merge'),
      L(''),
      L('-- 2b. Escritura APPEND: agrega todo sin mirar la clave de negocio'),
      L('INSERT INTO silver.ventas SELECT * FROM nuevos;', 'append'),
    ],
  },
  {
    id: 'pandas', label: 'pandas', file: 'incremental.py', dialect: 'Python + pandas', disclaimer: DISCLAIMER, comment: '#', keywords: PY_KW,
    lines: [
      L('# Dialecto: Python con pandas. Listado ilustrativo: la aplicación solo simula estos conceptos.'),
      L('import pandas as pd'),
      L(''),
      L('# 1. Ingestión idempotente: se descarta el evento cuya clave ya se persistió'),
      L("ya = set(recepciones.loc[recepciones.outcome == 'persisted', 'event_id'])", 'guard'),
      L("entrega = entrega[~entrega.event_id.isin(ya)]", 'guard'),
      L('bronze = pd.concat([bronze, entrega])', 'guard', 'noguard'),
      L(''),
      L('# `nuevos` son las filas del lote ya validadas con las reglas (véase medallion.py).'),
      L('# 2. Silver con MERGE por clave de negocio: se conserva una fila por txn'),
      L("silver = pd.concat([silver, nuevos]).drop_duplicates(subset='txn', keep='last')", 'merge'),
      L(''),
      L('# 2b. APPEND: se agrega todo; el duplicado de negocio queda en Silver'),
      L('silver = pd.concat([silver, nuevos])', 'append'),
    ],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Capítulo 11 · versionado y Time Travel
// ---------------------------------------------------------------------------------------------------------------

export const VER_LISTINGS: readonly ListingDef[] = [
  {
    id: 'delta', label: 'Delta Lake', file: 'time_travel_delta.sql', dialect: 'SQL + Delta Lake (ilustrativo)', disclaimer: DISCLAIMER, comment: '--', keywords: SQL_KW,
    lines: [
      L('-- Dialecto: Delta Lake. Las versiones @1, @2 y @3 de la aplicación son manifiestos propios, no el log de Delta.'),
      L('-- Listado ilustrativo: la aplicación no usa Delta Lake; solo simula estos conceptos y no ejecuta SQL.'),
      L('-- Límite real: solo se consultan las versiones que la retención del log y la limpieza de archivos (VACUUM) no hayan eliminado.'),
      L(''),
      L('-- Consulta histórica: solo lectura, no cambia nada'),
      L('SELECT * FROM gold.ventas_por_ciudad VERSION AS OF 1;', 'query'),
      L("SELECT * FROM gold.ventas_por_ciudad TIMESTAMP AS OF '2026-12-02 00:00:00';", 'query'),
      L('DESCRIBE HISTORY gold.ventas_por_ciudad;', 'history'),
      L(''),
      L('-- Restauración: crea una versión NUEVA con el contenido de la antigua'),
      L('RESTORE TABLE gold.ventas_por_ciudad TO VERSION AS OF 2;', 'restore'),
      L(''),
      L('-- Rollback de la publicación: mover el puntero vigente (no es una función de la tabla)'),
      L("UPDATE publicacion.vigente SET version = 2 WHERE producto = 'ventas_por_ciudad';", 'rollback'),
      L(''),
      L('-- Reprocesamiento: recalcular desde Bronze con las reglas y el catálogo indicados (vista validada, no Bronze en crudo)'),
      L('CREATE OR REPLACE TABLE gold.ventas_por_ciudad_candidato AS', 'reprocess'),
      L('SELECT ciudad, COUNT(*) AS transacciones, SUM(importe_cop) AS total FROM silver.ventas_validadas GROUP BY ciudad;', 'reprocess'),
    ],
  },
  {
    id: 'iceberg', label: 'Iceberg', file: 'time_travel_iceberg.sql', dialect: 'SQL + Apache Iceberg (ilustrativo)', disclaimer: DISCLAIMER, comment: '--', keywords: SQL_KW,
    lines: [
      L('-- Dialecto: Apache Iceberg (otra sintaxis para la misma idea). Dependiente del motor.'),
      L('-- Listado ilustrativo: la aplicación no usa Iceberg; solo simula estos conceptos y no ejecuta SQL.'),
      L('-- En Iceberg el argumento de VERSION AS OF es el identificador de una instantánea (snapshot) del motor, no el número @n de la aplicación.'),
      L('-- Límite real: solo se consultan las instantáneas que la expiración de instantáneas no haya eliminado.'),
      L(''),
      L('-- Consulta histórica por instantánea (snapshot)'),
      L('SELECT * FROM gold.ventas_por_ciudad FOR VERSION AS OF 1;', 'query'),
      L("SELECT * FROM gold.ventas_por_ciudad FOR TIMESTAMP AS OF '2026-12-02 00:00:00';", 'query'),
      L('SELECT * FROM gold.ventas_por_ciudad.history;', 'history'),
      L(''),
      L('-- Restauración y rollback según el motor (procedimientos del catálogo)'),
      L("CALL catalogo.system.rollback_to_snapshot('gold.ventas_por_ciudad', 2);", 'restore', 'rollback'),
      L(''),
      L('-- Reprocesamiento: se recalcula desde Bronze (vista validada) y se escribe una instantánea nueva'),
      L('INSERT OVERWRITE gold.ventas_por_ciudad', 'reprocess'),
      L('SELECT ciudad, COUNT(*) AS transacciones, SUM(importe_cop) AS total FROM silver.ventas_validadas GROUP BY ciudad;', 'reprocess'),
    ],
  },
];

// ---------------------------------------------------------------------------------------------------------------
// Capítulo 12 · reprocesamiento y Backfill
// ---------------------------------------------------------------------------------------------------------------

export const BF_LISTINGS: readonly ListingDef[] = [
  {
    id: 'pyspark', label: 'PySpark', file: 'backfill_spark.py', dialect: 'PySpark + Delta Lake (replaceWhere), ilustrativo', disclaimer: DISCLAIMER, comment: '#', keywords: PY_KW,
    lines: [
      L('# Dialecto: PySpark con Delta Lake (replaceWhere). Dependiente del motor; la aplicación no usa Spark ni Delta Lake y solo simula estos conceptos.'),
      L(''),
      L('# 1. Candidato: la partición se lee de la VISTA VALIDADA (reglas y catálogo indicados), no de Bronze en crudo'),
      L("parte = spark.table('silver.ventas_validadas_v2').where(\"batch_id = 'B-2026-12-02'\")   # reglas rules-v2 y catálogo cat-v2", 'candidate'),
      L("tabla = DeltaTable.forName(spark, 'silver.ventas_candidato')", 'candidate'),
      L(''),
      L('# 2a. replace-partition: la partición reprocesada sustituye a la anterior'),
      L("(parte.write.format('delta').mode('overwrite')", 'replace'),
      L("   .option('replaceWhere', \"batch_id = 'B-2026-12-02'\")", 'replace'),
      L("   .saveAsTable('silver.ventas_candidato'))", 'replace'),
      L(''),
      L('# 2b. merge: se combina por clave de negocio; lo que el reproceso ya no produce se conserva'),
      L("tabla.alias('s').merge(parte.alias('n'), 's.txn_id = n.txn_id').whenMatchedUpdateAll().whenNotMatchedInsertAll().execute()", 'merge'),
      L(''),
      L('# 3. Validación: el candidato es un Silver COMPLETO (partición + resto vigente) y pasa los gates'),
      L('assert candidato.cobertura.completa and gate_gold_a_consumo(candidato).autorizado', 'validate'),
      L(''),
      L('# 4. Confirmación explícita: una ejecución parcial no reemplaza en silencio a una completa'),
      L('confirmar(candidato, por="data-owner")', 'confirm'),
      L(''),
      L('# 5. Publicación atómica: el puntero vigente cambia en una sola operación'),
      L("publicar(candidato)  # si falla, la versión vigente anterior sigue intacta", 'publish', 'fail'),
      L("reintentar(desde_checkpoint=True)  # recuperación: reanuda sin recalcular lo ya validado", 'recover'),
    ],
  },
  {
    id: 'sql', label: 'SQL', file: 'backfill.sql', dialect: 'SQL estilo Spark / Delta Lake (INSERT OVERWRITE / MERGE), ilustrativo', disclaimer: DISCLAIMER, comment: '--', keywords: SQL_KW,
    lines: [
      L('-- Dialecto: SQL con extensiones al estilo de Delta Lake. Dependiente del motor; la aplicación no lo usa y solo simula estos conceptos.'),
      L(''),
      L('-- 1. Candidato desde Bronze, solo el intervalo, PASANDO POR LAS REGLAS: la vista validada aplica rules-v2 y cat-v2'),
      L('CREATE OR REPLACE VIEW silver.ventas_validadas_v2 AS SELECT * FROM evaluado_v2 WHERE ok;   -- misma lógica que medallion.sql', 'candidate'),
      L("CREATE OR REPLACE TABLE silver.ventas_parte AS SELECT * FROM silver.ventas_validadas_v2 WHERE batch_id = 'B-2026-12-02';", 'candidate'),
      L(''),
      L('-- 2a. replace-partition: la partición presente en el SELECT sustituye a la anterior (sobrescritura dinámica de particiones)'),
      L('INSERT OVERWRITE silver.ventas_candidato PARTITION (batch_id) SELECT * FROM silver.ventas_parte;', 'replace'),
      L(''),
      L('-- 2b. merge por clave de negocio'),
      L('MERGE INTO silver.ventas_candidato c USING silver.ventas_parte p ON c.txn_id = p.txn_id', 'merge'),
      L('WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *;', 'merge'),
      L(''),
      L('-- 3. Validación y 4. confirmación'),
      L('SELECT cobertura_completa, gate_gold_consumo FROM control.validacion_candidato;', 'validate'),
      L("UPDATE control.candidato SET confirmado = TRUE, confirmado_por = 'data-owner';", 'confirm'),
      L(''),
      L('-- 5. Publicación atómica: un solo cambio de puntero'),
      L("UPDATE publicacion.vigente SET version = 3 WHERE producto = 'ventas_por_ciudad';", 'publish', 'fail'),
      L('-- Recuperación: reintentar desde el checkpoint registrado', 'recover'),
    ],
  },
];
