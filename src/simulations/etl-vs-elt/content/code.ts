import type { OpKind, Options, Strategy } from '../domain/types';

/**
 * Código de referencia sincronizado con las operaciones. Es ilustrativo: no se ejecuta en el simulador.
 *  - ETL: Python con pandas. Las llamadas a conectores (leer, guardar, cargar) son seudocódigo.
 *  - ELT: SQL con sintaxis de PostgreSQL 15 o posterior. La primera instrucción (copia a Raw) es seudocódigo.
 * La instrucción de carga y el tipo de JOIN se generan a partir de las opciones del escenario.
 */
export interface Listing {
  file: string;
  kind: string;
  kindTitle: string;
  lines: readonly { text: string }[];
  /** Línea de cada tipo de operación. */
  lineOf: Readonly<Record<Exclude<OpKind, 'retry'>, number>>;
  footer: string;
}

const PY_LOAD: Record<Options['loadStrategy'], string> = {
  merge: 'destino.merge(df, tabla="analytics.ventas", clave="transaction_id")',
  append: 'destino.append(df, tabla="analytics.ventas")          # sin clave: no detecta repetidos',
  overwrite: 'destino.overwrite(df, tabla="analytics.ventas")       # reemplaza toda la tabla',
  insert: 'destino.insert(df, tabla="analytics.ventas")          # la clave primaria rechaza repetidos',
};
const SQL_LOAD: Record<Options['loadStrategy'], string> = {
  merge: 'MERGE INTO analytics.ventas t USING int_ventas s ON t.transaction_id = s.transaction_id WHEN MATCHED THEN UPDATE SET … WHEN NOT MATCHED THEN INSERT …;',
  append: 'INSERT INTO analytics.ventas SELECT * FROM int_ventas;   -- tabla sin clave: admite repetidos',
  overwrite: 'BEGIN; TRUNCATE analytics.ventas; INSERT INTO analytics.ventas SELECT * FROM int_ventas; COMMIT;',
  insert: 'INSERT INTO analytics.ventas SELECT * FROM int_ventas;   -- PRIMARY KEY (transaction_id)',
};

/** Con candado de evaluación, la carga y el JOIN se muestran genéricos: su nombre y su comentario adelantarían la respuesta. */
const PY_LOAD_LOCKED = 'destino.cargar(df, tabla="analytics.ventas")          # estrategia de carga: la de esta variante';
const SQL_LOAD_LOCKED = '-- carga en analytics.ventas con la estrategia de esta variante';

export function listingOf(strategy: Strategy, options: Options, locked = false): Listing {
  const left = options.joinMode === 'left';
  if (strategy === 'etl') {
    return {
      file: 'pipeline_etl.py', kind: 'Python · pandas',
      kindTitle: 'Python con pandas, ilustrativo. Las llamadas a conectores (leer_*, guardar_*, destino.*) son seudocódigo.',
      lines: [
        { text: '# 1. Extracción (conectores: seudocódigo)' },
        { text: 'web = leer_json("pedidos.json"); pos = leer_csv("ventas_tienda.csv", sep=";")' },
        { text: 'clientes = leer_sql("SELECT customer_id, city FROM clientes")' },
        { text: options.staging === 'none' ? '# sin staging: los datos viajan en memoria' : 'guardar_en_staging(web, pos)                 # copia original' },
        { text: '# 2. Transformación en el motor externo (pandas)' },
        { text: 'df = pd.concat([web.rename(columns=MAPA_WEB), pos.rename(columns=MAPA_POS)], ignore_index=True)' },
        { text: 'incompletos = df[OBLIGATORIOS].isna().any(axis=1)                # → cuarentena' },
        { text: 'df["amount"] = pd.to_numeric(df["amount"].where(df["amount"].str.fullmatch(FORMATO_MILES)).str.replace(".", "", regex=False), errors="coerce").astype("Int64")  # formato inválido → <NA>' },
        { text: 'negativos = df["amount"] < 0                                     # → cuarentena' },
        { text: 'df["date"] = pd.to_datetime(df["date"], format="%d/%m/%Y", errors="coerce")   # NaT → cuarentena' },
        { text: 'repetidos = df.duplicated(subset=["transaction_id", "customer_id", "amount", "date"], keep="first"); duplicados, df = df[repetidos], df[~repetidos]  # se apartan, no se borran' },
        { text: 'clientes["city"] = clientes["city"].str.strip().str.title()' },
        { text: 'sin_cliente = ~df["customer_id"].isin(clientes["customer_id"])   # → cuarentena' },
        { text: locked ? 'df = df.merge(clientes, on="customer_id", how=TIPO_JOIN)   # tipo de JOIN: el de esta variante' : `df = df.merge(clientes, on="customer_id", how="${left ? 'left' : 'inner'}"${options.joinMode === 'validated' ? ', validate="many_to_one"' : ''})` },
        { text: 'assert df["transaction_id"].is_unique and len(df) + apartados == adquiridos' },
        { text: '# 3. Carga en el destino analítico (conector: seudocódigo)' },
        { text: locked ? PY_LOAD_LOCKED : PY_LOAD[options.loadStrategy] },
        { text: 'destino.consultar("SELECT city, COUNT(*), SUM(amount) FROM analytics.ventas GROUP BY city")' },
      ],
      lineOf: {
        extract: 1, rerun: 1, land: 3, standardize: 5, 'check-required': 6, 'cast-amount': 7, 'check-amount': 8, 'cast-date': 9,
        dedupe: 10, 'clean-catalog': 11, 'check-customer': 12, enrich: 13, 'check-output': 14, load: 16, aggregate: 17,
      },
      footer: 'Ilustrativo. FORMATO_MILES es la expresión regular del formato de importe. En pandas, comparar con <NA> da <NA> y comparar con NaN da False; merge() sí empareja dos claves nulas, al contrario que un JOIN de SQL.',
    };
  }
  return {
    file: 'pipeline_elt.sql', kind: 'SQL · PostgreSQL',
    kindTitle: 'SQL con sintaxis de PostgreSQL 15 o posterior, ilustrativo. La copia a la zona Raw es seudocódigo del conector.',
    lines: [
      { text: '-- 1. Extracción y carga (conector: seudocódigo)' },
      { text: 'COPIAR pedidos.json, ventas_tienda.csv → raw.ventas;  COPIAR clientes → raw.clientes' },
      { text: '-- raw.ventas conserva los registros originales, sin transformar' },
      { text: '-- 2. Transformación dentro del destino (SQL)' },
      { text: "CREATE VIEW stg_ventas AS SELECT COALESCE(order_id, id_venta) AS transaction_id, … FROM raw.ventas;" },
      { text: 'SELECT * FROM stg_ventas WHERE transaction_id IS NULL OR customer_id IS NULL OR amount IS NULL OR date IS NULL;  -- → cuarentena' },
      { text: "SELECT CASE WHEN amount ~ FORMATO_MILES THEN CAST(REPLACE(amount, '.', '') AS INTEGER) END AS amount FROM stg_ventas;  -- formato inválido → NULL" },
      { text: 'SELECT * FROM int_ventas WHERE amount < 0;                       -- → cuarentena' },
      { text: "SELECT TO_DATE(date, 'DD/MM/YYYY') AS date FROM int_ventas;      -- una fecha inexistente da error: se valida antes" },
      { text: 'SELECT *, ROW_NUMBER() OVER (PARTITION BY transaction_id, customer_id, amount, date ORDER BY _rid) AS rn FROM int_ventas;  -- rn > 1 → tabla de duplicados' },
      { text: 'CREATE VIEW clientes AS SELECT customer_id, INITCAP(TRIM(city)) AS city FROM raw.clientes;' },
      { text: 'SELECT v.* FROM int_ventas v WHERE NOT EXISTS (SELECT 1 FROM clientes c WHERE c.customer_id = v.customer_id);  -- → cuarentena' },
      { text: locked ? 'SELECT v.*, c.city FROM int_ventas v <TIPO> JOIN clientes c ON c.customer_id = v.customer_id;  -- tipo de JOIN: el de esta variante' : `SELECT v.*, c.city FROM int_ventas v ${left ? 'LEFT JOIN' : 'JOIN'} clientes c ON c.customer_id = v.customer_id;` },
      { text: 'SELECT transaction_id FROM int_ventas GROUP BY 1 HAVING COUNT(*) > 1;   -- debe devolver 0 filas' },
      { text: '-- 3. Publicación de la tabla analítica' },
      { text: locked ? SQL_LOAD_LOCKED : SQL_LOAD[options.loadStrategy] },
      { text: 'SELECT city, COUNT(*) AS transacciones, SUM(amount) AS valor FROM analytics.ventas GROUP BY city;' },
    ],
    lineOf: {
      extract: 1, rerun: 1, land: 2, standardize: 4, 'check-required': 5, 'cast-amount': 6, 'check-amount': 7, 'cast-date': 8,
      dedupe: 9, 'clean-catalog': 10, 'check-customer': 11, enrich: 12, 'check-output': 13, load: 15, aggregate: 16,
    },
    footer: 'Ilustrativo. FORMATO_MILES es la expresión regular del formato de importe; el operador ~ es de PostgreSQL e INITCAP no es SQL estándar (su resultado depende del motor). En SQL, NULL = NULL no es verdadero y el orden de las filas no está garantizado sin ORDER BY.',
  };
}

/** Palabras clave para el resaltado de cada listado. */
export const PY_KEYWORDS: ReadonlySet<string> = new Set(['assert', 'and', 'or', 'not', 'in', 'import', 'True', 'False', 'None']);
export const SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'CREATE', 'VIEW', 'JOIN', 'LEFT', 'ON', 'GROUP', 'BY', 'HAVING', 'ORDER', 'DISTINCT', 'MERGE', 'INTO', 'USING',
  'WHEN', 'MATCHED', 'THEN', 'UPDATE', 'SET', 'NOT', 'INSERT', 'TRUNCATE', 'NULL', 'IS', 'OR', 'AND', 'EXISTS', 'CAST', 'INTEGER', 'COPIAR',
]);
