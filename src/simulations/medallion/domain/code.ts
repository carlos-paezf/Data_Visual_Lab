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
  L('-- Dialecto: SQL estándar con extensiones de Delta Lake (MERGE INTO, VERSION AS OF).'),
  L('-- Listado ilustrativo: la aplicación solo simula estos conceptos; no ejecuta SQL.'),
  L(''),
  L('-- 1. Fuentes → Ingestión → Bronze (solo agregar; idempotente por event_id)'),
  L('INSERT INTO bronze.ventas_raw', 'ingest'),
  L('SELECT r.record_id, r.payload, e.event_id, e.batch_id, e.source_id, current_timestamp()', 'ingest'),
  L('FROM   staging.entrega e JOIN staging.registros r USING (event_id)', 'ingest'),
  L("WHERE  NOT EXISTS (SELECT 1 FROM bronze.recepciones x WHERE x.event_id = e.event_id AND x.outcome = 'persisted');", 'ingest'),
  L('-- Bronze nunca se actualiza ni se borra: el texto de origen se conserva tal cual.'),
  L(''),
  L('-- 2. Bronze → Silver: información complementaria, deduplicación y reglas'),
  L('CREATE OR REPLACE TEMP VIEW efectivo AS', 'correction'),
  L('SELECT b.row_id, b.record_id, b.source_id, b.txn, b.cliente,', 'correction'),
  L('       COALESCE(c.importe, b.importe) AS importe,', 'correction'),
  L('       COALESCE(c.fecha,   b.fecha)   AS fecha          -- la corrección no reescribe Bronze', 'correction'),
  L('FROM bronze.ventas_raw b LEFT JOIN bronze.correcciones_vigentes c ON c.target_record_id = b.record_id;', 'correction'),
  L(''),
  L('CREATE OR REPLACE TEMP VIEW unicos AS', 'dedupe'),
  L('SELECT * FROM (SELECT e.*, ROW_NUMBER() OVER (PARTITION BY txn', 'dedupe'),
  L("         ORDER BY CASE source_id WHEN 'ecommerce' THEN 0 ELSE 1 END, record_id) AS rn FROM efectivo e) WHERE rn = 1;", 'dedupe'),
  L(''),
  L('CREATE OR REPLACE TEMP VIEW validado AS', 'validate'),
  L('SELECT u.*, k.city_raw,', 'validate'),
  L("  (txn <> '' AND cliente <> '' AND importe <> '' AND fecha <> '')      AS ok_obligatorios,   -- R-OBLIGATORIOS", 'rule:R-OBLIGATORIOS'),
  L("  importe RLIKE '^-?([0-9]{1,3}(\\\\.[0-9]{3})+|[0-9]+)$'                AS ok_formato,        -- R-IMPORTE-FORMATO", 'rule:R-IMPORTE-FORMATO'),
  L("  CAST(REPLACE(importe, '.', '') AS BIGINT) >= 0                      AS ok_no_negativo,    -- R-IMPORTE-NO-NEGATIVO", 'rule:R-IMPORTE-NO-NEGATIVO'),
  L("  to_date(fecha, 'dd/MM/yyyy') IS NOT NULL                            AS ok_fecha,          -- R-FECHA-ESTRICTA (31/11 no existe)", 'rule:R-FECHA-ESTRICTA'),
  L("  initcap(trim(k.city_raw)) <> ''                                      AS ok_ciudad,         -- R-CIUDAD-NORMALIZADA", 'rule:R-CIUDAD-NORMALIZADA'),
  L('  k.city_raw IS NOT NULL                                              AS ok_referencial     -- R-REFERENCIAL-CLIENTE (bloqueante)', 'rule:R-REFERENCIAL-CLIENTE'),
  L("FROM unicos u LEFT JOIN bronze.clientes_raw k ON k.customer_id = u.cliente AND k.catalog_version = :catalogo;", 'validate'),
  L(''),
  L('-- Gate bronze→silver · contrato C-BRONZE-SILVER@1.0 · política :politica (reject-affected | block-all)', 'gate:bronze→silver'),
  L("SELECT CASE WHEN :politica = 'block-all' AND COUNT_IF(NOT ok_referencial) > 0 THEN 'blocked'", 'gate:bronze→silver'),
  L("            WHEN COUNT_IF(NOT ok) > 0 THEN 'partial' ELSE 'authorized' END AS decision FROM validado;", 'gate:bronze→silver'),
  L(''),
  L('MERGE INTO silver.ventas s                       -- Delta Lake: escritura idempotente por clave de negocio', 'promote'),
  L("USING (SELECT txn AS txn_id, record_id, cliente, CAST(REPLACE(importe,'.','') AS BIGINT) AS importe_cop,", 'promote'),
  L("              to_date(fecha,'dd/MM/yyyy') AS fecha_venta, initcap(trim(city_raw)) AS ciudad", 'promote'),
  L('       FROM validado WHERE ok) v ON s.txn_id = v.txn_id', 'promote'),
  L('WHEN MATCHED THEN UPDATE SET * WHEN NOT MATCHED THEN INSERT *;', 'promote'),
  L(''),
  L('INSERT INTO silver.cuarentena                    -- rechazados y duplicados excedentes, con motivo', 'quarantine'),
  L("SELECT record_id, rule_id, observado, esperado, 'open' FROM validado_con_fallos;", 'quarantine'),
  L(''),
  L('-- 3. Silver → Gold: solo filas aceptadas'),
  L('-- Gate silver→gold · contrato C-SILVER-GOLD@1.0 (filas mínimas, conservación, tasa de rechazo)', 'gate:silver→gold'),
  L('CREATE TABLE gold.ventas_por_ciudad_candidato AS', 'aggregate'),
  L('SELECT ciudad, COUNT(*) AS transacciones, SUM(importe_cop) AS total', 'aggregate'),
  L('FROM silver.ventas GROUP BY ciudad;', 'aggregate'),
  L('SELECT COUNT(*) AS transacciones FROM gold.ventas_por_ciudad_candidato;   -- indicador', 'indicator:transacciones'),
  L('SELECT SUM(total) AS total FROM gold.ventas_por_ciudad_candidato;          -- indicador', 'indicator:total'),
  L('SELECT SUM(total) / SUM(transacciones) AS promedio FROM gold.ventas_por_ciudad_candidato;', 'indicator:promedio'),
  L('CREATE TABLE gold.ventas_detalle_candidato AS SELECT * FROM silver.ventas;  -- acceso restringido', 'detail'),
  L(''),
  L('-- 4. Gold → Consumo: publicación atómica del candidato'),
  L('-- Gate gold→consumo · contrato C-GOLD-CONSUMO@1.0 (reconciliación, esquema, cobertura)', 'gate:gold→consumo'),
  L("UPDATE catalogo.publicaciones SET version = :candidata WHERE producto = 'ventas_por_ciudad';", 'publish'),
  L('-- Las versiones anteriores siguen consultables: SELECT * FROM gold.ventas_por_ciudad VERSION AS OF 1;', 'publish'),
  L('-- Si la escritura falla: ROLLBACK; el puntero vigente no cambia (la ejecución queda failed).', 'publish-failed'),
  L('-- Reintento tras un fallo: reanuda desde el último checkpoint válido de Silver.', 'resume'),
  L('-- Candidato idéntico a la versión vigente o configuración inválida: no se crea versión nueva.', 'noop'),
];

const PANDAS: readonly CodeLine[] = [
  L('# Dialecto: Python 3 con pandas. Listado ilustrativo: la aplicación solo simula estos conceptos.'),
  L('import pandas as pd'),
  L(''),
  L('# 1. Fuentes → Ingestión → Bronze (solo agregar; idempotente por event_id)'),
  L('def ingestar(entrega, bronze, recepciones):', 'ingest'),
  L("    persistidos = set(recepciones.query(\"outcome == 'persisted'\").event_id)", 'ingest'),
  L('    if entrega.event_id in persistidos:          # reentrega: se registra, no se escribe', 'ingest'),
  L('        return bronze', 'ingest'),
  L('    return pd.concat([bronze, entrega.registros])  # Bronze conserva el texto de origen', 'ingest'),
  L(''),
  L('# 2. Bronze → Silver'),
  L('def efectivo(bronze, correcciones):', 'correction'),
  L('    return bronze.merge(correcciones, left_on="record_id", right_on="target_record_id", how="left")  # no reescribe Bronze', 'correction'),
  L(''),
  L('def deduplicar(df):', 'dedupe'),
  L('    df["rango"] = (df.source_id != "ecommerce").astype(int)      # ecommerce gana sobre stores', 'dedupe'),
  L('    return df.sort_values(["rango", "record_id"]).drop_duplicates("txn", keep="first")', 'dedupe'),
  L(''),
  L('def validar(df, catalogo):', 'validate'),
  L('    df = df.merge(catalogo, left_on="cliente", right_on="customer_id", how="left")', 'validate'),
  L('    df["ok_obligatorios"] = df[["txn", "cliente", "importe", "fecha"]].ne("").all(axis=1)', 'rule:R-OBLIGATORIOS'),
  L('    df["ok_formato"] = df.importe.str.match(r"^-?(\\d{1,3}(\\.\\d{3})+|\\d+)$")', 'rule:R-IMPORTE-FORMATO'),
  L('    df["importe_cop"] = pd.to_numeric(df.importe.str.replace(".", "", regex=False), errors="coerce")', 'rule:R-IMPORTE-FORMATO'),
  L('    df["ok_no_negativo"] = df.importe_cop >= 0', 'rule:R-IMPORTE-NO-NEGATIVO'),
  L('    df["fecha_venta"] = pd.to_datetime(df.fecha, format="%d/%m/%Y", errors="coerce")  # 31/11 → NaT', 'rule:R-FECHA-ESTRICTA'),
  L('    df["ciudad"] = df.city_raw.str.strip().str.lower().str.title()', 'rule:R-CIUDAD-NORMALIZADA'),
  L('    df["ok_referencial"] = df.city_raw.notna()                      # regla bloqueante', 'rule:R-REFERENCIAL-CLIENTE'),
  L('    return df', 'validate'),
  L(''),
  L('def gate_bronce_plata(v, politica):', 'gate:bronze→silver'),
  L('    if politica == "block-all" and (~v.ok_referencial).any(): return "blocked"', 'gate:bronze→silver'),
  L('    return "partial" if (~v.ok).any() else "authorized"', 'gate:bronze→silver'),
  L(''),
  L('def promover(silver, v):  # equivalente a un MERGE por clave de negocio (txn_id)', 'promote'),
  L('    nuevas = v[v.ok][["txn", "record_id", "cliente", "importe_cop", "fecha_venta", "ciudad"]]', 'promote'),
  L('    return pd.concat([silver, nuevas]).drop_duplicates("txn", keep="last")', 'promote'),
  L('cuarentena = v[~v.ok][["record_id", "regla", "observado", "esperado"]]   # rechazados y duplicados', 'quarantine'),
  L(''),
  L('# 3. Silver → Gold'),
  L('def gate_plata_oro(silver, n_originales):  # filas mínimas, conservación y tasa de rechazo', 'gate:silver→gold'),
  L('    ...', 'gate:silver→gold'),
  L('gold = silver.groupby("ciudad").agg(transacciones=("txn", "count"), total=("importe_cop", "sum"))', 'aggregate'),
  L('transacciones = int(gold.transacciones.sum())', 'indicator:transacciones'),
  L('total = int(gold.total.sum())', 'indicator:total'),
  L('promedio = total / transacciones', 'indicator:promedio'),
  L('detalle = silver[["txn", "ciudad", "importe_cop", "fecha_venta"]]  # acceso restringido', 'detail'),
  L(''),
  L('# 4. Gold → Consumo'),
  L('def gate_oro_consumo(gold, silver):  # reconciliación, esquema y cobertura', 'gate:gold→consumo'),
  L('    assert gold.total.sum() == silver.importe_cop.sum()', 'gate:gold→consumo'),
  L('publicaciones["ventas_por_ciudad"] = candidata_version   # puntero atómico; la anterior queda consultable', 'publish'),
  L('# Si la escritura falla, el puntero no cambia (ejecución failed).', 'publish-failed'),
  L('# Reintento: reanuda desde el último checkpoint válido.', 'resume'),
  L('# Candidato idéntico a la versión vigente: no se crea versión nueva.', 'noop'),
];

const PYSPARK: readonly CodeLine[] = [
  L('# Dialecto: PySpark con Delta Lake (DeltaTable.merge, versionAsOf). Listado ilustrativo: la aplicación solo simula estos conceptos.'),
  L('from pyspark.sql import functions as F'),
  L('from delta.tables import DeltaTable'),
  L(''),
  L('# 1. Fuentes → Ingestión → Bronze (append-only, idempotente por event_id)'),
  L('nuevos = entrega.join(recepciones.filter("outcome = \'persisted\'"), "event_id", "left_anti")', 'ingest'),
  L('nuevos.write.format("delta").mode("append").saveAsTable("bronze.ventas_raw")', 'ingest'),
  L(''),
  L('# 2. Bronze → Silver'),
  L('efectivo = bronze.join(correcciones, bronze.record_id == correcciones.target_record_id, "left")', 'correction'),
  L(''),
  L('w = Window.partitionBy("txn").orderBy(F.when(F.col("source_id") == "ecommerce", 0).otherwise(1), "record_id")', 'dedupe'),
  L('unicos = efectivo.withColumn("rn", F.row_number().over(w)).filter("rn = 1")', 'dedupe'),
  L(''),
  L('v = unicos.join(catalogo, unicos.cliente == catalogo.customer_id, "left")', 'validate'),
  L('v = v.withColumn("ok_obligatorios", F.col("txn") != "")', 'rule:R-OBLIGATORIOS'),
  L('v = v.withColumn("ok_formato", F.col("importe").rlike(r"^-?(\\d{1,3}(\\.\\d{3})+|\\d+)$"))', 'rule:R-IMPORTE-FORMATO'),
  L('v = v.withColumn("importe_cop", F.regexp_replace("importe", r"\\.", "").cast("long"))', 'rule:R-IMPORTE-FORMATO'),
  L('v = v.withColumn("ok_no_negativo", F.col("importe_cop") >= 0)', 'rule:R-IMPORTE-NO-NEGATIVO'),
  L('v = v.withColumn("fecha_venta", F.to_date("fecha", "dd/MM/yyyy"))     # fecha inexistente → null', 'rule:R-FECHA-ESTRICTA'),
  L('v = v.withColumn("ciudad", F.initcap(F.trim("city_raw")))', 'rule:R-CIUDAD-NORMALIZADA'),
  L('v = v.withColumn("ok_referencial", F.col("city_raw").isNotNull())      # regla bloqueante', 'rule:R-REFERENCIAL-CLIENTE'),
  L(''),
  L('decision = gate_bronce_plata(v, politica)   # authorized | partial | blocked', 'gate:bronze→silver'),
  L(''),
  L('(DeltaTable.forName(spark, "silver.ventas").alias("s")          # Delta Lake: MERGE por clave de negocio', 'promote'),
  L('   .merge(v.filter("ok").alias("v"), "s.txn_id = v.txn")', 'promote'),
  L('   .whenMatchedUpdateAll().whenNotMatchedInsertAll().execute())', 'promote'),
  L('v.filter("NOT ok").write.format("delta").mode("append").saveAsTable("silver.cuarentena")', 'quarantine'),
  L(''),
  L('# 3. Silver → Gold'),
  L('decision_gold = gate_plata_oro(spark.table("silver.ventas"))', 'gate:silver→gold'),
  L('gold = silver.groupBy("ciudad").agg(F.count("*").alias("transacciones"), F.sum("importe_cop").alias("total"))', 'aggregate'),
  L('transacciones = gold.agg(F.sum("transacciones")).first()[0]', 'indicator:transacciones'),
  L('total = gold.agg(F.sum("total")).first()[0]', 'indicator:total'),
  L('promedio = total / transacciones', 'indicator:promedio'),
  L('detalle = silver.select("txn", "ciudad", "importe_cop", "fecha_venta")   # acceso restringido', 'detail'),
  L(''),
  L('# 4. Gold → Consumo'),
  L('decision_consumo = gate_oro_consumo(gold, silver)   # reconciliación, esquema, cobertura', 'gate:gold→consumo'),
  L('gold.write.format("delta").mode("overwrite").saveAsTable("gold.ventas_por_ciudad")   # commit atómico del log de Delta', 'publish'),
  L('# Si la escritura falla, no hay commit: la versión vigente no cambia (failed).', 'publish-failed'),
  L('# Reintento: reanuda desde el último checkpoint válido; spark.read.option("versionAsOf", 1) consulta @1.', 'resume'),
  L('# Candidato idéntico a la versión vigente: no se crea versión nueva.', 'noop'),
];

const YAML: readonly CodeLine[] = [
  L('# Contratos de datos y reglas (YAML ilustrativo). La aplicación los valida como datos: nunca ejecuta código.'),
  L('contratos:'),
  L('  - id: C-INGESTA-BRONZE            # ingest→bronze', 'ingest'),
  L('    version: "1.0"', 'ingest'),
  L('    dataset: bronze.ventas_raw', 'ingest'),
  L('    tratamiento: conservar tal cual (append-only)', 'ingest'),
  L('    condicion: { id: IB-ESQUEMA, tipo: contrato técnico, severidad: blocking }', 'ingest', 'gate:ingest→bronze'),
  L('  - id: C-BRONZE-SILVER             # bronze→silver', 'gate:bronze→silver', 'promote', 'quarantine', 'validate', 'correction'),
  L('    version: "1.0"', 'gate:bronze→silver'),
  L('    claves: [txnId]', 'dedupe'),
  L('    reglas:', 'validate'),
  L('      - { id: R-OBLIGATORIOS,         tipo: required,      severidad: error }', 'rule:R-OBLIGATORIOS'),
  L('      - { id: R-IMPORTE-FORMATO,      tipo: parse-amount,  severidad: error }', 'rule:R-IMPORTE-FORMATO'),
  L('      - { id: R-IMPORTE-NO-NEGATIVO,  tipo: non-negative,  severidad: error }', 'rule:R-IMPORTE-NO-NEGATIVO'),
  L('      - { id: R-FECHA-ESTRICTA,       tipo: strict-date,   severidad: error }', 'rule:R-FECHA-ESTRICTA'),
  L('      - { id: R-CIUDAD-NORMALIZADA,   tipo: normalize-city, severidad: error }', 'rule:R-CIUDAD-NORMALIZADA'),
  L('      - { id: R-REFERENCIAL-CLIENTE,  tipo: referential,   severidad: blocking }', 'rule:R-REFERENCIAL-CLIENTE'),
  L('      - { id: R-DEDUP-TXN,            tipo: dedupe-business-key, severidad: warning }', 'dedupe'),
  L('    condicion: { id: BS-CATALOGO, tipo: aceptación, severidad: blocking }   # existe evidencia del catálogo', 'gate:bronze→silver'),
  L('  - id: C-SILVER-GOLD               # silver→gold', 'gate:silver→gold', 'aggregate', 'detail'),
  L('    umbrales: { minRows: 1, maxRejectRate: 0.5 }', 'gate:silver→gold'),
  L('    condiciones: [SG-FILAS, SG-CONSERVACION, SG-RECHAZO]', 'gate:silver→gold'),
  L('    tratamiento: agregar por ciudad solo filas aceptadas', 'aggregate', 'detail', 'indicator:transacciones', 'indicator:total', 'indicator:promedio'),
  L('  - id: C-GOLD-CONSUMO              # gold→consumo', 'gate:gold→consumo', 'publish', 'publish-failed', 'resume', 'noop'),
  L('    umbrales: { minCoverage: 0.5 }', 'gate:gold→consumo'),
  L('    condiciones: [GC-RECONCILIACION, GC-ESQUEMA, GC-COBERTURA]', 'gate:gold→consumo'),
  L('    tratamiento: publicar de forma atómica; versión anterior intacta ante cualquier fallo', 'publish', 'publish-failed', 'resume', 'noop'),
];

export const LISTINGS: Readonly<Record<CodeKind, CodeListingDef>> = {
  sql: { kind: 'sql', label: 'SQL', file: 'medallion.sql', dialect: 'SQL + Delta Lake', disclaimer: DISCLAIMER, comment: '--', lines: SQL },
  pandas: { kind: 'pandas', label: 'pandas', file: 'medallion.py', dialect: 'Python + pandas', disclaimer: DISCLAIMER, comment: '#', lines: PANDAS },
  pyspark: { kind: 'pyspark', label: 'PySpark', file: 'medallion_spark.py', dialect: 'PySpark + Delta Lake', disclaimer: DISCLAIMER, comment: '#', lines: PYSPARK },
  yaml: { kind: 'yaml', label: 'Contratos', file: 'contratos.yaml', dialect: 'YAML de contratos', disclaimer: DISCLAIMER, comment: '#', lines: YAML },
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
