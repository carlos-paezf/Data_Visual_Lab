/**
 * Código de referencia sincronizado con la regla en curso. Es ILUSTRATIVO: no se ejecuta en el simulador.
 *  - Pandas 2.x. Las llamadas a `leer(...)` son seudocódigo (conector de lectura).
 *  - SQL con sintaxis de PostgreSQL 15 o posterior (CON-01 usa la extensión `unaccent`).
 * Cada bloque respeta la semántica del motor (`domain/evaluate.ts`): una referencia ausente da UNKNOWN (no es un
 * fallo), un valor nulo en una regla de formato, rango o dominio da NOT_APPLICABLE (lo juzga la completitud) y el
 * instante de evaluación es fijo.
 */
export interface Listing {
  file: string;
  kind: string;
  kindTitle: string;
  lines: readonly { text: string }[];
  /** Línea activa de cada regla (índice dentro de `lines`). */
  lineOf: Readonly<Record<string, number>>;
  footer: string;
  comment: '#' | '--';
}

/**
 * Línea de código sin comentarios, para el candado de evaluación: los comentarios explican el resultado
 * («UNKNOWN», «excedentes», «el FAIL se mantiene»…) y el estudiante debe razonarlo. Se conserva el número de línea.
 */
export function neutralLine(text: string, comment: '#' | '--'): string {
  if (text.trimStart().startsWith(comment)) return '';
  return text.replace(comment === '#' ? /\s+#.*$/ : /\s+--.*$/, '');
}

interface Block { id: string; lines: readonly string[]; active: number }

const PY_PRE: readonly string[] = [
  '# Ilustrativo: no se ejecuta aquí (Pandas 2.x).',
  'import pandas as pd',
  'ventas = leer("ventas")            # seudocódigo: conector de lectura',
  'clientes = leer("clientes")        # catálogo maestro (referencia)',
  'facturacion = leer("facturacion")  # referencia autorizada del importe',
  'EVALUADO = pd.Timestamp("2026-11-30")   # instante fijo, no el reloj',
];

const PY: readonly Block[] = [
  { id: 'CMP-01', active: 1, lines: [
    '# CMP-01 · Correo obligatorio (nulo o vacío = ausente)',
    'falla = ventas["email"].isna() | (ventas["email"].str.strip() == "")',
  ] },
  { id: 'VAL-01', active: 2, lines: [
    '# VAL-01 · Importe no negativo (sin importe: no aplica)',
    'aplica = ventas["amount"].notna()',
    'falla = aplica & (ventas["amount"] < 0)',
  ] },
  { id: 'UNQ-01', active: 4, lines: [
    '# UNQ-01 · Venta única: sobrevive la primera en llegar',
    'clave = ["customer_id", "order_date", "amount", "channel"]',
    'completa = ventas[clave].notna().all(axis=1)   # clave incompleta → UNKNOWN',
    'orden = ventas[completa].sort_values(["ingest_seq", "record_id"])',
    'falla = orden.duplicated(subset=clave, keep="first")   # excedentes',
  ] },
  { id: 'INT-01', active: 2, lines: [
    '# INT-01 · Cliente existente en el CRM (sin cliente: no aplica)',
    'existe = ventas["customer_id"].isin(clientes["customer_id"])',
    'falla = ventas["customer_id"].notna() & ~existe',
  ] },
  { id: 'ACC-01', active: 4, lines: [
    '# ACC-01 · Importe igual al facturado (sin factura: UNKNOWN, no es fallo)',
    'ref = facturacion.drop_duplicates("order_id", keep=False)   # varias facturas: ambigua → UNKNOWN',
    'm = ventas.merge(ref, on="order_id", how="left")',
    'con_ref = m["amount_billed"].notna() & m["amount"].notna()',
    'falla = con_ref & (m["amount"] != m["amount_billed"])   # tolerancia 0',
  ] },
  { id: 'TIM-01', active: 3, lines: [
    '# TIM-01 · Actualizado hace 7 días o menos',
    'dias = (EVALUADO - pd.to_datetime(ventas["updated_at"], errors="coerce")).dt.days',
    'conocida = dias.notna() & (dias >= 0)   # sin fecha o futura → UNKNOWN',
    'falla = conocida & (dias > 7)',
  ] },
  { id: 'CON-01', active: 5, lines: [
    '# CON-01 · Ciudad coherente con el CRM (sin mayúsculas ni tildes)',
    'quitar = lambda s: s.str.normalize("NFD").str.replace(r"[\\u0300-\\u036f]", "", regex=True).str.strip().str.lower()',
    'crm = clientes.drop_duplicates("customer_id", keep=False)[["customer_id", "city"]]',
    'm = ventas.merge(crm, on="customer_id", how="left", suffixes=("", "_crm"))',
    'con_ref = m["city_crm"].notna() & m["city"].notna()   # sin CRM → UNKNOWN',
    'falla = con_ref & (quitar(m["city"]) != quitar(m["city_crm"]))',
  ] },
  { id: 'FMT-02', active: 3, lines: [
    '# FMT-02 · Teléfono opcional: si existe, móvil de 10 dígitos que empieza por 3',
    'aplica = ventas["phone"].notna()      # sin teléfono → NOT_APPLICABLE (es opcional)',
    'valido = ventas["phone"].astype(str).str.match(r"^3\\d{9}$")',
    'falla = aplica & ~valido',
  ] },
];


const PA_PRE: readonly string[] = [
  '# Ilustrativo: no se ejecuta aquí (Pandera 0.20 sobre Pandas 2.x).',
  'import pandera as pa',
  'from pandera import Check, Column, DataFrameSchema',
  'EVALUADO = pd.Timestamp("2026-11-30")   # instante fijo, no el reloj',
];

/** Reglas expresadas como esquema declarativo; las referencias cruzadas (INT, ACC, CON) usan comprobaciones de tabla con `ventas` ya unida. */
const PA: readonly Block[] = [
  { id: 'CMP-01', active: 1, lines: [
    '# CMP-01 · Correo obligatorio (nulo o vacío = ausente)',
    'cmp01 = Column(str, Check(lambda s: s.str.strip() != "", name="CMP-01"), nullable=False)',
  ] },
  { id: 'VAL-01', active: 1, lines: [
    '# VAL-01 · Importe no negativo (sin importe: no aplica)',
    'val01 = Column(float, Check.ge(0, name="VAL-01"), nullable=True)',
  ] },
  { id: 'UNQ-01', active: 2, lines: [
    '# UNQ-01 · Venta única: sobrevive la primera en llegar',
    'clave = ["customer_id", "order_date", "amount", "channel"]',
    'unq01 = Check(lambda df: ~df.sort_values(["ingest_seq", "record_id"]).duplicated(subset=clave, keep="first"), name="UNQ-01")',
  ] },
  { id: 'INT-01', active: 1, lines: [
    '# INT-01 · Cliente existente en el CRM (sin cliente: no aplica)',
    'int01 = Column(str, Check.isin(clientes["customer_id"]), nullable=True)',
  ] },
  { id: 'ACC-01', active: 2, lines: [
    '# ACC-01 · Importe igual al facturado (sin factura: UNKNOWN, no es fallo)',
    'm = ventas.merge(facturacion.drop_duplicates("order_id", keep=False), on="order_id", how="left")',
    'acc01 = Check(lambda df: df["amount"].eq(df["amount_billed"]) | df["amount_billed"].isna(), name="ACC-01")',
  ] },
  { id: 'TIM-01', active: 1, lines: [
    '# TIM-01 · Actualizado hace 7 días o menos',
    'tim01 = Column("datetime64[ns]", Check(lambda s: (EVALUADO - s).dt.days <= 7, name="TIM-01"), nullable=True)',
  ] },
  { id: 'CON-01', active: 2, lines: [
    '# CON-01 · Ciudad coherente con el CRM (sin mayúsculas ni tildes)',
    'm = ventas.merge(clientes, on="customer_id", how="left", suffixes=("", "_crm"))',
    'con01 = Check(lambda df: quitar(df["city"]) == quitar(df["city_crm"]), ignore_na=True, name="CON-01")',
  ] },
  { id: 'FMT-02', active: 1, lines: [
    '# FMT-02 · Teléfono opcional: si existe, móvil de 10 dígitos que empieza por 3',
    'fmt02 = Column(str, Check.str_matches(r"^3\\d{9}$", name="FMT-02"), nullable=True)',
  ] },
];

const SQL_PRE: readonly string[] = [
  '-- Ilustrativo: PostgreSQL 15 o posterior. No se ejecuta aquí.',
  '-- Cada consulta devuelve un estado por venta; el instante es fijo.',
  '-- CON-01 necesita: CREATE EXTENSION unaccent;',
];

const SQL: readonly Block[] = [
  { id: 'CMP-01', active: 2, lines: [
    '-- CMP-01 · Correo obligatorio',
    'SELECT record_id,',
    "       CASE WHEN email IS NULL OR btrim(email) = '' THEN 'FAIL' ELSE 'PASS' END AS estado",
    'FROM ventas;',
  ] },
  { id: 'VAL-01', active: 3, lines: [
    '-- VAL-01 · Importe no negativo',
    'SELECT record_id,',
    "       CASE WHEN amount IS NULL THEN 'NOT_APPLICABLE'",
    "            WHEN amount >= 0 THEN 'PASS' ELSE 'FAIL' END AS estado",
    'FROM ventas;',
  ] },
  { id: 'UNQ-01', active: 3, lines: [
    '-- UNQ-01 · Venta única: sobrevive la primera en llegar',
    'SELECT record_id,',
    "       CASE WHEN customer_id IS NULL OR order_date IS NULL OR amount IS NULL OR channel IS NULL THEN 'UNKNOWN'",
    '            WHEN row_number() OVER (PARTITION BY customer_id, order_date, amount, channel',
    "                                    ORDER BY ingest_seq, record_id) > 1 THEN 'FAIL'",
    "            ELSE 'PASS' END AS estado",
    'FROM ventas;',
  ] },
  { id: 'INT-01', active: 3, lines: [
    '-- INT-01 · Cliente existente en el CRM',
    'SELECT v.record_id,',
    "       CASE WHEN v.customer_id IS NULL THEN 'NOT_APPLICABLE'",
    "            WHEN EXISTS (SELECT 1 FROM clientes c WHERE c.customer_id = v.customer_id) THEN 'PASS'",
    "            ELSE 'FAIL' END AS estado",
    'FROM ventas v;',
  ] },
  { id: 'ACC-01', active: 3, lines: [
    '-- ACC-01 · Importe igual al facturado',
    'SELECT v.record_id,',
    "       CASE WHEN f.amount_billed IS NULL OR v.amount IS NULL THEN 'UNKNOWN'   -- sin referencia: no es fallo",
    "            WHEN v.amount = f.amount_billed THEN 'PASS' ELSE 'FAIL' END AS estado",
    'FROM ventas v',
    'LEFT JOIN facturacion f ON f.order_id = v.order_id;',
  ] },
  { id: 'TIM-01', active: 3, lines: [
    '-- TIM-01 · Actualizado hace 7 días o menos',
    'SELECT record_id,',
    "       CASE WHEN updated_at IS NULL OR updated_at > DATE '2026-11-30' THEN 'UNKNOWN'",
    "            WHEN DATE '2026-11-30' - updated_at <= 7 THEN 'PASS' ELSE 'FAIL' END AS estado",
    'FROM ventas;',
  ] },
  { id: 'CON-01', active: 3, lines: [
    '-- CON-01 · Ciudad coherente con el CRM',
    'SELECT v.record_id,',
    "       CASE WHEN c.city IS NULL OR v.city IS NULL THEN 'UNKNOWN'",
    "            WHEN unaccent(lower(btrim(v.city))) = unaccent(lower(btrim(c.city))) THEN 'PASS' ELSE 'FAIL' END AS estado",
    'FROM ventas v',
    'LEFT JOIN clientes c ON c.customer_id = v.customer_id;',
  ] },
  { id: 'FMT-02', active: 3, lines: [
    '-- FMT-02 · Teléfono opcional',
    'SELECT record_id,',
    "       CASE WHEN phone IS NULL THEN 'NOT_APPLICABLE'   -- opcional: no aplica",
    "            WHEN phone ~ '^3[0-9]{9}$' THEN 'PASS' ELSE 'FAIL' END AS estado",
    'FROM ventas;',
  ] },
];

function assemble(pre: readonly string[], blocks: readonly Block[]): { lines: { text: string }[]; lineOf: Record<string, number> } {
  const lines: { text: string }[] = pre.map((text) => ({ text }));
  const lineOf: Record<string, number> = {};
  for (const b of blocks) {
    lines.push({ text: '' });
    lineOf[b.id] = lines.length + b.active;
    b.lines.forEach((text) => lines.push({ text }));
  }
  return { lines, lineOf };
}

const PANDAS = assemble(PY_PRE, PY);
const POSTGRES = assemble(SQL_PRE, SQL);
const PANDERA_LISTING = assemble(PA_PRE, PA);

export type CodeKind = 'pandas' | 'sql' | 'pandera';

export const listingOf = (kind: CodeKind): Listing => kind === 'pandera'
  ? {
    file: 'esquema.py', kind: 'Python · Pandera', kindTitle: 'Listado ilustrativo con Pandera: esquema declarativo equivalente a las reglas. No se ejecuta en el simulador.',
    ...PANDERA_LISTING, comment: '#',
    footer: 'Ilustrativo. Un esquema declarativo expresa las mismas reglas; cada comprobación corresponde a la regla del mismo identificador.',
  }
  : kind === 'pandas'
  ? {
    file: 'calidad.py', kind: 'Python · pandas', kindTitle: 'Listado ilustrativo en Pandas; las llamadas a leer(...) son seudocódigo. No se ejecuta en el simulador.',
    ...PANDAS, comment: '#',
    footer: 'Ilustrativo. Una cadena vacía cuenta como ausente (igual que el motor). Una referencia ausente o ambigua da UNKNOWN, no un fallo.',
  }
  : {
    file: 'calidad.sql', kind: 'SQL · PostgreSQL', kindTitle: 'Listado ilustrativo en SQL con sintaxis de PostgreSQL 15 o posterior. No se ejecuta en el simulador.',
    ...POSTGRES, comment: '--',
    footer: 'Ilustrativo. Se omiten por brevedad las cadenas vacías como ausentes y las referencias con filas repetidas (UNKNOWN en el motor).',
  };

export const PY_KEYWORDS: ReadonlySet<string> = new Set(['import', 'lambda', 'and', 'or', 'not', 'in', 'True', 'False', 'None']);
export const SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'LEFT', 'JOIN', 'ON', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'IS', 'NULL', 'OR', 'AND', 'EXISTS', 'OVER',
  'PARTITION', 'BY', 'ORDER', 'DATE', 'CREATE', 'EXTENSION',
]);

/** Texto de la línea activa de una regla en el listado Pandas (para la banda de operación). */
export function activePandasLine(ruleId: string): { n: number; text: string } | null {
  const i = PANDAS.lineOf[ruleId];
  return i === undefined ? null : { n: i + 1, text: PANDAS.lines[i].text.trim() };
}
