import { CONTRACTS_V1 } from './contracts';
import { RULES_V1 } from './rules';
import type { Operation } from './types';

/**
 * Listados de código sincronizados con las operaciones reales del motor: SQL, Python/pandas, PySpark y YAML de contratos.
 * Son material didáctico: la aplicación SIMULA estos conceptos (no ejecuta SQL, Python, Spark ni Delta Lake). Cada listado
 * declara su dialecto cuando la sintaxis depende de una tecnología (p. ej. `MERGE INTO` de Delta Lake).
 *
 * El mapeo operación → línea activa usa una clave por operación (`opKey`). Cada línea declara las claves que representa;
 * así el motor y el listado comparten una sola fuente de verdad y una prueba comprueba que ninguna operación queda sin línea.
 */

export type CodeKind = 'sql' | 'pandas' | 'pyspark' | 'yaml';
export const CODE_KINDS: readonly CodeKind[] = ['sql', 'pandas', 'pyspark', 'yaml'];

export interface CodeLine { readonly text: string; readonly keys: readonly string[] }
export interface CodeListingDef {
  readonly kind: CodeKind;
  readonly label: string;
  readonly file: string;
  /** Dialecto o tecnología de referencia (se muestra junto al archivo). */
  readonly dialect: string;
  /** Aclaración permanente: la aplicación solo simula. */
  readonly disclaimer: string;
  readonly comment: '--' | '#';
  readonly lines: readonly CodeLine[];
}

const DISCLAIMER = 'Listado ilustrativo: la aplicación solo simula estos conceptos y no ejecuta este código.';
const L = (text: string, ...keys: string[]): CodeLine => ({ text, keys });

/** Clave de mapeo de una operación del motor. */
export function opKey(op: Pick<Operation, 'kind' | 'ruleId' | 'input'>): string {
  switch (op.kind) {
    case 'ingest-event': return 'ingest';
    case 'apply-correction': return 'correction';
    case 'dedupe': return 'dedupe';
    case 'validate': return op.ruleId ? `rule:${op.ruleId}` : 'validate';
    case 'promote-silver': return 'promote';
    case 'quarantine': return 'quarantine';
    case 'gate-decision': return `gate:${String(op.input.gate ?? 'bronze→silver')}`;
    case 'aggregate': return 'aggregate';
    case 'compute-indicator': return `indicator:${String(op.input.indicator ?? 'total')}`;
    case 'build-detail': return 'detail';
    case 'publish': return 'publish';
    case 'publish-failed': return 'publish-failed';
    case 'resume-checkpoint': return 'resume';
    case 'noop': return 'noop';
  }
}

const SQL: readonly CodeLine[] = [
  L('-- Dialecto: SQL con extensiones al estilo de Spark y Delta Lake (MERGE INTO, COUNT_IF, parámetros :nombre).'),
  L('-- Listado ilustrativo: la aplicación no usa Spark ni Delta Lake; solo simula estos conceptos y no ejecuta SQL.'),
  L(''),
  L('-- 1. Fuentes → Ingestión → Bronze (solo agregar; idempotente por event_id)'),
  L('INSERT INTO bronze.ventas_raw', 'ingest'),
  L('SELECT r.record_id, r.txn, r.cliente, r.importe, r.fecha, e.event_id, e.batch_id, e.source_id, current_timestamp() AS ingested_at', 'ingest'),
  L('FROM   staging.entrega e JOIN staging.registros r USING (event_id)', 'ingest'),
  L("WHERE  NOT EXISTS (SELECT 1 FROM bronze.recepciones x WHERE x.event_id = e.event_id AND x.outcome = 'persisted');", 'ingest'),
  L('-- La ingestión no interpreta ni corrige: exige la estructura técnica y guarda el texto de origen tal cual.'),
  L('-- El procesamiento no actualiza ni borra Bronze; solo una retención de gobernanza registrada elimina atributos restringidos.'),
  L(''),
  L('-- 2. Bronze → Silver: información complementaria, deduplicación y reglas'),
  L('CREATE OR REPLACE TEMP VIEW correcciones_por_registro AS', 'correction'),
  L('SELECT target_record_id,', 'correction'),
  L("       MAX(CASE WHEN field = 'importe' THEN value END) AS importe,", 'correction'),
  L("       MAX(CASE WHEN field = 'fecha'   THEN value END) AS fecha", 'correction'),
  L('FROM bronze.correcciones GROUP BY target_record_id;', 'correction'),
  L(''),
  L('CREATE OR REPLACE TEMP VIEW efectivo AS', 'correction'),
  L('SELECT b.record_id, b.source_id, b.txn, b.cliente,', 'correction'),
  L('       COALESCE(c.importe, b.importe) AS importe,', 'correction'),
  L('       COALESCE(c.fecha,   b.fecha)   AS fecha          -- la corrección no reescribe Bronze', 'correction'),
  L('FROM bronze.ventas_raw b LEFT JOIN correcciones_por_registro c ON c.target_record_id = b.record_id;', 'correction'),
  L(''),
  L('-- La deduplicación va ANTES de validar: el excedente (rn > 1) va a cuarentena sin evaluarse con las reglas de validez.', 'dedupe'),
  L('CREATE OR REPLACE TEMP VIEW ordenados AS', 'dedupe'),
  L('SELECT e.*, ROW_NUMBER() OVER (PARTITION BY txn', 'dedupe'),
  L("         ORDER BY CASE source_id WHEN 'ecommerce' THEN 0 ELSE 1 END, record_id) AS rn FROM efectivo e;", 'dedupe'),
  L('CREATE OR REPLACE TEMP VIEW unicos AS SELECT * FROM ordenados WHERE rn = 1;', 'dedupe'),
  L(''),
  L('CREATE OR REPLACE TEMP VIEW validado AS', 'validate'),
  L('SELECT u.*, k.city_raw,', 'validate'),
  L("  (txn <> '' AND cliente <> '' AND importe <> '' AND fecha <> '')      AS ok_obligatorios,   -- R-OBLIGATORIOS", 'rule:R-OBLIGATORIOS'),
  L("  importe RLIKE '^-?([0-9]{1,3}(\\\\.[0-9]{3})+|[0-9]+)$'                AS ok_formato,        -- R-IMPORTE-FORMATO", 'rule:R-IMPORTE-FORMATO'),
  L("  COALESCE(CAST(REPLACE(importe, '.', '') AS BIGINT) >= 0, TRUE)      AS ok_no_negativo,    -- R-IMPORTE-NO-NEGATIVO (no aplica si no se interpreta)", 'rule:R-IMPORTE-NO-NEGATIVO'),
  L("  COALESCE(to_date(fecha, 'dd/MM/yyyy'), to_date(fecha, 'yyyy-MM-dd')) IS NOT NULL AS ok_fecha,   -- R-FECHA-ESTRICTA (31/11 no existe; ISO solo en correcciones)", 'rule:R-FECHA-ESTRICTA'),
  L("  COALESCE(initcap(trim(k.city_raw)) <> '', TRUE)                     AS ok_ciudad,         -- R-CIUDAD-NORMALIZADA", 'rule:R-CIUDAD-NORMALIZADA'),
  L('  k.city_raw IS NOT NULL                                              AS ok_referencial     -- R-REFERENCIAL-CLIENTE (bloqueante)', 'rule:R-REFERENCIAL-CLIENTE'),
  L("FROM unicos u LEFT JOIN bronze.clientes_raw k ON k.customer_id = u.cliente AND k.catalog_version = :catalogo;", 'validate'),
  L('CREATE OR REPLACE TEMP VIEW evaluado AS    -- ok: cumple todas las reglas de severidad error o bloqueante', 'validate'),
  L('SELECT *, (ok_obligatorios AND ok_formato AND ok_no_negativo AND ok_fecha AND ok_ciudad AND ok_referencial) AS ok FROM validado;', 'validate'),
  L(''),
  L('-- Gate bronze→silver · contrato C-BRONZE-SILVER@1.0 · política :politica (reject-affected | block-all)', 'gate:bronze→silver'),
  L("SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM bronze.clientes_raw WHERE catalog_version = :catalogo) THEN 'blocked'   -- BS-CATALOGO: sin evidencia no es cumplimiento", 'gate:bronze→silver'),
  L("            WHEN :politica = 'block-all' AND COUNT_IF(NOT ok_referencial) > 0 THEN 'blocked'", 'gate:bronze→silver'),
  L("            WHEN COUNT_IF(NOT ok) > 0 THEN 'partial' ELSE 'authorized' END AS decision FROM evaluado;", 'gate:bronze→silver'),
  L(''),
  L('MERGE INTO silver.ventas s                       -- Delta Lake: escritura idempotente por clave de negocio', 'promote'),
  L("USING (SELECT txn AS txn_id, record_id, cliente AS customer_id, CAST(REPLACE(importe,'.','') AS BIGINT) AS importe_cop,", 'promote'),
  L("              COALESCE(to_date(fecha,'dd/MM/yyyy'), to_date(fecha,'yyyy-MM-dd')) AS fecha_venta, initcap(trim(city_raw)) AS ciudad", 'promote'),
  L('       FROM evaluado WHERE ok) v ON s.txn_id = v.txn_id   -- email y documento no llegan a Silver (minimización)', 'promote'),
  L('WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *;', 'promote'),
  L(''),
  L('INSERT INTO silver.cuarentena                    -- rechazados: cada incumplimiento con su regla, valor observado y esperado', 'quarantine'),
  L("SELECT record_id, 'rechazado', 'R-IMPORTE-NO-NEGATIVO', importe, 'importe ≥ 0', 'open' FROM evaluado WHERE NOT ok_no_negativo", 'quarantine'),
  L("UNION ALL SELECT record_id, 'rechazado', 'R-FECHA-ESTRICTA', fecha, 'fecha dd/mm/aaaa existente', 'open' FROM evaluado WHERE NOT ok_fecha", 'quarantine'),
  L("UNION ALL SELECT record_id, 'rechazado', 'R-REFERENCIAL-CLIENTE', cliente, 'cliente existente en el catálogo', 'open' FROM evaluado WHERE NOT ok_referencial;   -- y así con cada regla", 'quarantine'),
  L('INSERT INTO silver.cuarentena                    -- duplicados excedentes (antes de validar)', 'quarantine'),
  L("SELECT record_id, 'duplicado excedente', 'R-DEDUP-TXN', txn, 'una fila por clave de negocio', 'open' FROM ordenados WHERE rn > 1;", 'quarantine'),
  L(''),
  L('-- 3. Silver → Gold: solo filas aceptadas'),
  L('-- Gate silver→gold · contrato C-SILVER-GOLD@1.0 (filas mínimas, conservación, tasa de rechazo)', 'gate:silver→gold'),
  L('CREATE TABLE gold.ventas_por_ciudad_candidato AS', 'aggregate'),
  L('SELECT ciudad, COUNT(*) AS transacciones, SUM(importe_cop) AS total', 'aggregate'),
  L('FROM silver.ventas GROUP BY ciudad;', 'aggregate'),
  L('SELECT SUM(transacciones) AS transacciones FROM gold.ventas_por_ciudad_candidato;   -- indicador', 'indicator:transacciones'),
  L('SELECT SUM(total) AS total FROM gold.ventas_por_ciudad_candidato;                   -- indicador', 'indicator:total'),
  L('SELECT SUM(total) / SUM(transacciones) AS promedio FROM gold.ventas_por_ciudad_candidato;', 'indicator:promedio'),
  L('CREATE TABLE gold.ventas_detalle_candidato AS      -- acceso restringido: solo el token del cliente, no su código', 'detail'),
  L('SELECT txn_id, customer_token, ciudad, importe_cop, fecha_venta FROM silver.ventas;', 'detail'),
  L(''),
  L('-- 4. Gold → Consumo: publicación atómica del candidato'),
  L('-- Gate gold→consumo · contrato C-GOLD-CONSUMO@1.0 (reconciliación, esquema, cobertura, clasificación)', 'gate:gold→consumo'),
  L("UPDATE catalogo.publicaciones SET version = :candidata WHERE producto = 'ventas_por_ciudad';", 'publish'),
  L('-- Las versiones anteriores siguen consultables: SELECT * FROM gold.ventas_por_ciudad VERSION AS OF 1;', 'publish'),
  L('-- Si la escritura falla: ROLLBACK; el puntero vigente no cambia (la ejecución queda failed).', 'publish-failed'),
  L('-- Reintento tras un fallo: reanuda desde el último checkpoint válido de Silver, si es compatible con la configuración.', 'resume'),
  L('-- Candidato idéntico a la versión vigente o configuración inválida: no se crea versión nueva.', 'noop'),
];

const PANDAS: readonly CodeLine[] = [
  L('# Dialecto: Python 3 con pandas. Listado ilustrativo: la aplicación solo simula estos conceptos y no ejecuta Python.'),
  L('import pandas as pd'),
  L(''),
  L('# 1. Fuentes → Ingestión → Bronze (solo agregar; idempotente por event_id)'),
  L('def ingestar(entrega, bronze, recepciones):', 'ingest'),
  L("    persistidos = set(recepciones.query(\"outcome == 'persisted'\").event_id)", 'ingest'),
  L('    if entrega.event_id in persistidos:          # reentrega: se registra, no se escribe', 'ingest'),
  L('        return bronze', 'ingest'),
  L('    return pd.concat([bronze, entrega.registros])  # Bronze conserva el texto de origen, sin interpretarlo', 'ingest'),
  L(''),
  L('# 2. Bronze → Silver'),
  L('def efectivo(bronze, correcciones):', 'correction'),
  L('    corr = correcciones.pivot(index="target_record_id", columns="field", values="value").add_prefix("corr_")', 'correction'),
  L('    df = bronze.merge(corr, left_on="record_id", right_index=True, how="left")   # no reescribe Bronze', 'correction'),
  L('    for campo in ("importe", "fecha"):', 'correction'),
  L('        if f"corr_{campo}" in df: df[campo] = df[f"corr_{campo}"].fillna(df[campo])', 'correction'),
  L('    return df', 'correction'),
  L(''),
  L('def deduplicar(df):  # antes de validar: el excedente va a cuarentena sin evaluarse con las reglas de validez', 'dedupe'),
  L('    df = df.assign(rango=(df.source_id != "ecommerce").astype(int)).sort_values(["rango", "record_id"])   # ecommerce gana sobre stores', 'dedupe'),
  L('    return df.drop_duplicates("txn", keep="first"), df[df.duplicated("txn", keep="first")]', 'dedupe'),
  L(''),
  L('def validar(df, catalogo):', 'validate'),
  L('    df = df.merge(catalogo, left_on="cliente", right_on="customer_id", how="left")', 'validate'),
  L('    df["ok_obligatorios"] = df[["txn", "cliente", "importe", "fecha"]].ne("").all(axis=1)', 'rule:R-OBLIGATORIOS'),
  L('    df["ok_formato"] = df.importe.str.match(r"^-?(\\d{1,3}(\\.\\d{3})+|\\d+)$")', 'rule:R-IMPORTE-FORMATO'),
  L('    df["importe_cop"] = pd.to_numeric(df.importe.str.replace(".", "", regex=False), errors="coerce")', 'rule:R-IMPORTE-FORMATO'),
  L('    df["ok_no_negativo"] = (df.importe_cop >= 0) | df.importe_cop.isna()   # no aplica si no se interpreta', 'rule:R-IMPORTE-NO-NEGATIVO'),
  L('    df["fecha_venta"] = pd.to_datetime(df.fecha, format="%d/%m/%Y", errors="coerce").fillna(pd.to_datetime(df.fecha, format="%Y-%m-%d", errors="coerce"))   # 31/11 → NaT', 'rule:R-FECHA-ESTRICTA'),
  L('    df["ok_fecha"] = df.fecha_venta.notna()', 'rule:R-FECHA-ESTRICTA'),
  L('    df["ciudad"] = df.city_raw.str.strip().str.lower().str.title()', 'rule:R-CIUDAD-NORMALIZADA'),
  L('    df["ok_ciudad"] = df.city_raw.isna() | (df.city_raw.str.strip() != "")', 'rule:R-CIUDAD-NORMALIZADA'),
  L('    df["ok_referencial"] = df.city_raw.notna()                      # regla bloqueante', 'rule:R-REFERENCIAL-CLIENTE'),
  L('    df["ok"] = df[[c for c in df.columns if c.startswith("ok_")]].all(axis=1)', 'validate'),
  L('    return df', 'validate'),
  L(''),
  L('def gate_bronce_plata(v, politica):', 'gate:bronze→silver'),
  L('    if v.empty: return "blocked"                                 # sin evidencia no es cumplimiento', 'gate:bronze→silver'),
  L('    if politica == "block-all" and (~v.ok_referencial).any(): return "blocked"', 'gate:bronze→silver'),
  L('    return "partial" if (~v.ok).any() else "authorized"', 'gate:bronze→silver'),
  L(''),
  L('def promover(silver, v):  # equivalente a un MERGE por clave de negocio (txn)', 'promote'),
  L('    nuevas = v[v.ok][["txn", "record_id", "cliente", "importe_cop", "fecha_venta", "ciudad"]]   # sin email ni documento', 'promote'),
  L('    return pd.concat([silver, nuevas]).drop_duplicates("txn", keep="last")', 'promote'),
  L('rechazados = v[~v.ok].assign(categoria="rechazado")   # con su regla, campo, valor observado y esperado', 'quarantine'),
  L('cuarentena = pd.concat([rechazados, excedentes.assign(categoria="duplicado excedente")])', 'quarantine'),
  L(''),
  L('# 3. Silver → Gold'),
  L('def gate_plata_oro(silver, originales, rechazados, duplicados, retenidos, min_filas=1):  # filas mínimas y conservación (bloqueantes)', 'gate:silver→gold'),
  L('    conserva = len(silver) + rechazados + duplicados + retenidos == originales', 'gate:silver→gold'),
  L('    return len(silver) >= min_filas and conserva                 # la tasa de rechazo (≤ 0,5) solo avisa', 'gate:silver→gold'),
  L('gold = silver.groupby("ciudad").agg(transacciones=("txn", "count"), total=("importe_cop", "sum"))', 'aggregate'),
  L('transacciones = int(gold.transacciones.sum())', 'indicator:transacciones'),
  L('total = int(gold.total.sum())', 'indicator:total'),
  L('promedio = total / transacciones', 'indicator:promedio'),
  L('detalle = silver[["txn", "customer_token", "ciudad", "importe_cop", "fecha_venta"]]  # acceso restringido: token, no código', 'detail'),
  L(''),
  L('# 4. Gold → Consumo'),
  L('def gate_oro_consumo(gold, silver):  # reconciliación, esquema, cobertura y clasificación', 'gate:gold→consumo'),
  L('    assert gold.total.sum() == silver.importe_cop.sum()', 'gate:gold→consumo'),
  L('publicaciones["ventas_por_ciudad"] = candidata_version   # puntero atómico; la anterior queda consultable', 'publish'),
  L('# Si la escritura falla, el puntero no cambia (ejecución failed).', 'publish-failed'),
  L('# Reintento: reanuda desde el último checkpoint válido de Silver, si es compatible con la configuración.', 'resume'),
  L('# Candidato idéntico a la versión vigente: no se crea versión nueva.', 'noop'),
];

const PYSPARK: readonly CodeLine[] = [
  L('# Dialecto: PySpark con Delta Lake (DeltaTable.merge, versionAsOf). Listado ilustrativo: la aplicación no usa Spark ni Delta Lake; solo simula estos conceptos.'),
  L('from pyspark.sql import functions as F, Window'),
  L('from delta.tables import DeltaTable'),
  L(''),
  L('# 1. Fuentes → Ingestión → Bronze (append-only, idempotente por event_id)'),
  L('nuevos = entrega.join(recepciones.filter("outcome = \'persisted\'"), "event_id", "left_anti")', 'ingest'),
  L('nuevos.write.format("delta").mode("append").saveAsTable("bronze.ventas_raw")', 'ingest'),
  L(''),
  L('# 2. Bronze → Silver'),
  L('efectivo = bronze.join(correcciones, bronze.record_id == correcciones.target_record_id, "left")   # correcciones: una columna por campo corregido', 'correction'),
  L('efectivo = efectivo.withColumn("importe", F.coalesce("corr_importe", "importe")).withColumn("fecha", F.coalesce("corr_fecha", "fecha"))', 'correction'),
  L(''),
  L('# La deduplicación va antes de validar: el excedente (rn > 1) va a cuarentena sin evaluarse con las reglas de validez.', 'dedupe'),
  L('w = Window.partitionBy("txn").orderBy(F.when(F.col("source_id") == "ecommerce", 0).otherwise(1), "record_id")', 'dedupe'),
  L('ordenados = efectivo.withColumn("rn", F.row_number().over(w))', 'dedupe'),
  L('unicos, excedentes = ordenados.filter("rn = 1"), ordenados.filter("rn > 1")', 'dedupe'),
  L(''),
  L('v = unicos.join(catalogo, unicos.cliente == catalogo.customer_id, "left")', 'validate'),
  L('v = v.withColumn("ok_obligatorios", (F.col("txn") != "") & (F.col("cliente") != "") & (F.col("importe") != "") & (F.col("fecha") != ""))', 'rule:R-OBLIGATORIOS'),
  L('v = v.withColumn("ok_formato", F.col("importe").rlike(r"^-?(\\d{1,3}(\\.\\d{3})+|\\d+)$"))', 'rule:R-IMPORTE-FORMATO'),
  L('v = v.withColumn("importe_cop", F.regexp_replace("importe", r"\\.", "").cast("long"))', 'rule:R-IMPORTE-FORMATO'),
  L('v = v.withColumn("ok_no_negativo", F.coalesce(F.col("importe_cop") >= 0, F.lit(True)))', 'rule:R-IMPORTE-NO-NEGATIVO'),
  L('v = v.withColumn("fecha_venta", F.coalesce(F.to_date("fecha", "dd/MM/yyyy"), F.to_date("fecha", "yyyy-MM-dd")))   # fecha inexistente → null', 'rule:R-FECHA-ESTRICTA'),
  L('v = v.withColumn("ok_fecha", F.col("fecha_venta").isNotNull())', 'rule:R-FECHA-ESTRICTA'),
  L('v = v.withColumn("ciudad", F.initcap(F.trim("city_raw")))', 'rule:R-CIUDAD-NORMALIZADA'),
  L('v = v.withColumn("ok_ciudad", F.col("city_raw").isNull() | (F.trim("city_raw") != ""))', 'rule:R-CIUDAD-NORMALIZADA'),
  L('v = v.withColumn("ok_referencial", F.col("city_raw").isNotNull())      # regla bloqueante', 'rule:R-REFERENCIAL-CLIENTE'),
  L('v = v.withColumn("ok", F.col("ok_obligatorios") & F.col("ok_formato") & F.col("ok_no_negativo") & F.col("ok_fecha") & F.col("ok_ciudad") & F.col("ok_referencial"))', 'validate'),
  L(''),
  L('def gate_bronce_plata(v, politica):   # authorized | partial | blocked', 'gate:bronze→silver'),
  L('    if politica == "block-all" and v.filter(~F.col("ok_referencial")).count() > 0: return "blocked"', 'gate:bronze→silver'),
  L('    return "partial" if v.filter(~F.col("ok")).count() > 0 else "authorized"', 'gate:bronze→silver'),
  L('decision = gate_bronce_plata(v, politica)', 'gate:bronze→silver'),
  L(''),
  L('(DeltaTable.forName(spark, "silver.ventas").alias("s")          # Delta Lake: MERGE por clave de negocio', 'promote'),
  L('   .merge(v.filter("ok").alias("v"), "s.txn_id = v.txn")', 'promote'),
  L('   .whenMatchedUpdateAll().whenNotMatchedInsertAll().execute())', 'promote'),
  L('v.filter("NOT ok").withColumn("categoria", F.lit("rechazado")).unionByName(excedentes.withColumn("categoria", F.lit("duplicado excedente")), allowMissingColumns=True) \\', 'quarantine'),
  L('    .write.format("delta").mode("append").saveAsTable("silver.cuarentena")', 'quarantine'),
  L(''),
  L('# 3. Silver → Gold'),
  L('decision_gold = gate_plata_oro(spark.table("silver.ventas"))   # filas mínimas, conservación y tasa de rechazo', 'gate:silver→gold'),
  L('silver = spark.table("silver.ventas")', 'aggregate'),
  L('gold = silver.groupBy("ciudad").agg(F.count("*").alias("transacciones"), F.sum("importe_cop").alias("total"))', 'aggregate'),
  L('transacciones = gold.agg(F.sum("transacciones")).first()[0]', 'indicator:transacciones'),
  L('total = gold.agg(F.sum("total")).first()[0]', 'indicator:total'),
  L('promedio = total / transacciones', 'indicator:promedio'),
  L('detalle = silver.select("txn", "customer_token", "ciudad", "importe_cop", "fecha_venta")   # acceso restringido: token, no código', 'detail'),
  L(''),
  L('# 4. Gold → Consumo'),
  L('decision_consumo = gate_oro_consumo(gold, silver)   # reconciliación, esquema, cobertura y clasificación', 'gate:gold→consumo'),
  L('gold.write.format("delta").mode("overwrite").saveAsTable("gold.ventas_por_ciudad")   # commit atómico del log de Delta', 'publish'),
  L('# Si la escritura falla, no hay commit: la versión vigente no cambia (failed).', 'publish-failed'),
  L('# Reintento: reanuda desde el último checkpoint válido de Silver; spark.read.option("versionAsOf", 1) consulta @1.', 'resume'),
  L('# Candidato idéntico a la versión vigente: no se crea versión nueva.', 'noop'),
];

/**
 * YAML de los contratos generado desde `CONTRACTS_V1` y `RULES_V1` (R1-08): no se escribe a mano, así que no puede quedar incompleto
 * ni desalineado del motor. Cada línea lleva las claves de operación del contrato al que pertenece.
 */
function yamlLines(): CodeLine[] {
  const out: CodeLine[] = [];
  const push = (text: string, ...keys: string[]) => out.push(L(text, ...keys));
  const severity = (id: string): string => RULES_V1.rules.find((r) => r.id === id)?.severity ?? 'error';
  const ruleKind = (id: string): string => RULES_V1.rules.find((r) => r.id === id)?.kind ?? '?';
  const KEYS: Readonly<Record<string, readonly string[]>> = {
    'ingest→bronze': ['ingest', 'gate:ingest→bronze'],
    'bronze→silver': ['gate:bronze→silver', 'promote', 'quarantine', 'validate', 'correction', 'dedupe'],
    'silver→gold': ['gate:silver→gold', 'aggregate', 'detail', 'indicator:transacciones', 'indicator:total', 'indicator:promedio'],
    'gold→consumo': ['gate:gold→consumo', 'publish', 'publish-failed', 'resume', 'noop'],
  };
  push('# Contratos de datos 1.0 (YAML ilustrativo, formato propio del simulador, generado desde CONTRACTS_V1 y RULES_V1).');
  push('# La aplicación los valida como datos y nunca ejecuta código.');
  push('contratos:');
  for (const c of CONTRACTS_V1) {
    const k = KEYS[c.gate] ?? [];
    push(`  - id: ${c.id}            # ${c.gate}`, ...k);
    push(`    version: "${c.version}"`, ...k);
    push(`    productor: ${c.producer}   # consumidor: ${c.consumer}   # responsable: ${c.owner}`, ...k);
    push(`    dataset: ${c.dataset}`, ...k);
    push(`    vigencia: { desde: ${c.validFrom} }   # frecuencia: ${c.frequency}; compatibilidad: ${c.compatibility}; clasificación: ${c.classification}`, ...k);
    push(`    claves: [${c.keys.join(', ')}]`, ...(c.gate === 'bronze→silver' ? ['dedupe'] : k));
    push('    esquema:', ...k);
    for (const f of c.schema) push(`      - { campo: ${f.name}, tipo: ${f.type}, obligatorio: ${f.required}${f.nullable ? ', nulo: permitido' : ''} }`, ...k);
    if (c.rules.length > 0) {
      push('    reglas:', 'validate');
      for (const r of c.rules) push(`      - { id: ${r}, tipo: ${ruleKind(r)}, severidad: ${severity(r)} }`, `rule:${r}`, ...(r === 'R-DEDUP-TXN' ? ['dedupe'] : []));
    }
    const th = Object.entries(c.thresholds);
    if (th.length > 0) push(`    umbrales: { ${th.map(([n, v]) => `${n}: ${v}`).join(', ')} }`, ...k);
    for (const [name, list] of [['promocion', c.promotionCondition], ['publicacion', c.publicationCondition]] as const) {
      if (list.length === 0) continue;
      push(`    ${name}:`, ...k);
      for (const cd of list) push(`      - { id: ${cd.id}, tipo: ${cd.type}, severidad: ${cd.severity}, comprobacion: ${cd.check}${cd.threshold ? `, umbral: ${cd.threshold}` : ''} }`, ...k);
    }
    push(`    tratamiento: "${c.treatment}"`, ...k);
  }
  return out;
}
const YAML: readonly CodeLine[] = yamlLines();

export const LISTINGS: Readonly<Record<CodeKind, CodeListingDef>> = {
  sql: { kind: 'sql', label: 'SQL', file: 'medallion.sql', dialect: 'SQL estilo Spark / Delta Lake (ilustrativo)', disclaimer: DISCLAIMER, comment: '--', lines: SQL },
  pandas: { kind: 'pandas', label: 'pandas', file: 'medallion.py', dialect: 'Python + pandas', disclaimer: DISCLAIMER, comment: '#', lines: PANDAS },
  pyspark: { kind: 'pyspark', label: 'PySpark', file: 'medallion_spark.py', dialect: 'PySpark + Delta Lake (ilustrativo; la aplicación no los usa)', disclaimer: DISCLAIMER, comment: '#', lines: PYSPARK },
  yaml: { kind: 'yaml', label: 'Contratos', file: 'contratos.yaml', dialect: 'YAML ilustrativo generado desde CONTRACTS_V1', disclaimer: DISCLAIMER, comment: '#', lines: YAML },
};

/** Índices de las líneas que representan una clave en un listado (vacío si el listado no la cubre). */
export function linesOfKey(kind: CodeKind, key: string): number[] {
  return LISTINGS[kind].lines.flatMap((l, i) => (l.keys.includes(key) ? [i] : []));
}

/** Líneas activas de una operación en un listado. La primera es la que se centra en el visor. */
export function activeLines(kind: CodeKind, op: Pick<Operation, 'kind' | 'ruleId' | 'input'>): number[] {
  const key = opKey(op);
  const own = linesOfKey(kind, key);
  // Una regla definida por el usuario (sin línea propia) se muestra en el bloque general de validación.
  return own.length === 0 && key.startsWith('rule:') ? linesOfKey(kind, 'validate') : own;
}

/** Claves que cubre un listado (para comprobar que ninguna operación queda sin línea). */
export const coveredKeys = (kind: CodeKind): ReadonlySet<string> => new Set(LISTINGS[kind].lines.flatMap((l) => l.keys));
