import { parseAmountCOP } from './rules';
import { CANONICAL, type CatalogRow, type Cells, type Options, type Scenario, type SegmentRow, type SourceBatch, type SourceRecord } from './types';

/** Decisiones de diseño del escenario base. */
export const DEFAULT_OPTIONS: Options = {
  staging: 'transient', keepRaw: true, schemaPolicy: 'reject', nullPolicy: 'quarantine', conflictPolicy: 'quarantine',
  dedupe: true, joinMode: 'validated', outputGate: true, loadStrategy: 'merge', runs: 1, failure: null,
  piiControl: 'mask', ruleVersion: 1,
};

const WEB_MAP = { transaction_id: 'order.id', customer_id: 'order.customer.id', amount: 'order.total', date: 'order.createdAt' } as const;
const POS_MAP = { transaction_id: 'id_venta', customer_id: 'cod_cliente', amount: 'valor', date: 'fecha' } as const;
const ALIASES = { monto_total: 'amount', total_amount: 'amount' } as const;

const web = (rid: string, tx: string, customer: string | null, amount: string | number | null, date: string | null): SourceRecord =>
  ({ rid, native: { 'order.id': tx, 'order.customer.id': customer, 'order.total': amount, 'order.createdAt': date } });
const pos = (rid: string, tx: string, customer: string | null, amount: string | number | null, date: string | null): SourceRecord =>
  ({ rid, native: { id_venta: tx, cod_cliente: customer, valor: amount, fecha: date } });

const BASE_CATALOG: readonly CatalogRow[] = [
  { key: 'K01', customer_id: 'C01', city: ' bogotá ', email: 'ana.c01@ejemplo.test' },
  { key: 'K02', customer_id: 'C02', city: 'MEDELLÍN', email: 'luis.c02@ejemplo.test' },
  { key: 'K03', customer_id: 'C03', city: 'Cali', email: 'sara.c03@ejemplo.test' },
];
const BASE_SEGMENTS: readonly SegmentRow[] = [
  { customer_id: 'C01', segment: 'Frecuente' },
  { customer_id: 'C02', segment: 'Nuevo' },
];

/**
 * Escenario determinístico obligatorio: ocho registros de origen de una empresa ficticia de comercio
 * electrónico (tienda web en JSON y tiendas físicas en CSV), catálogo de clientes del CRM y segmentos
 * de una API local simulada. Importes en COP con separador de miles; fechas dd/mm/aaaa.
 */
export function baseScenario(options: Partial<Options> = {}): Scenario {
  return {
    id: 'base', label: 'Escenario base: ocho registros',
    batches: [
      { sourceId: 'web', format: 'JSON', batchId: 'B-WEB-01', declared: 4, fieldMap: WEB_MAP, aliases: ALIASES, records: [
        web('R01', 'T001', 'C01', '100.000', '01/12/2026'),
        web('R02', 'T002', 'C02', '50.000', '01/12/2026'),
        web('R03', 'T002', 'C02', '50.000', '01/12/2026'),
        web('R07', 'T006', 'C99', '80.000', '03/12/2026'),
      ] },
      { sourceId: 'pos', format: 'CSV', batchId: 'B-POS-01', declared: 4, fieldMap: POS_MAP, aliases: ALIASES, records: [
        pos('R04', 'T003', 'C01', '75.000', '02/12/2026'),
        pos('R05', 'T004', 'C03', '-5.000', '02/12/2026'),
        pos('R06', 'T005', 'C03', '40.000', '31/11/2026'),
        pos('R08', 'T007', 'C03', '55.000', '03/12/2026'),
      ] },
    ],
    catalog: BASE_CATALOG, segments: BASE_SEGMENTS,
    options: { ...DEFAULT_OPTIONS, ...options }, corrections: [], decisions: [], incidents: [],
  };
}

/** Escenario mínimo del capítulo de introducción: tres registros, uno con un importe inválido. */
export function introScenario(): Scenario {
  const base = baseScenario();
  return {
    ...base, id: 'intro', label: 'Escenario mínimo: tres registros',
    batches: [{ ...base.batches[0], declared: 3, records: [
      web('R01', 'T001', 'C01', '100.000', '01/12/2026'),
      web('R02', 'T002', 'C02', '50.000', '01/12/2026'),
      web('R05', 'T004', 'C03', '-5.000', '02/12/2026'),
    ] }],
  };
}

/* ── Incidentes ────────────────────────────────────────────────────────── */

export const INCIDENT_IDS = [
  'missing-field', 'null-value', 'invalid-date', 'invalid-amount', 'exact-duplicate', 'conflict-duplicate',
  'unknown-customer', 'catalog-duplicate', 'column-rename', 'type-change', 'load-failure', 'rerun',
  'incomplete-file', 'rule-change', 'pii-exposure',
] as const;
export type IncidentId = (typeof INCIDENT_IDS)[number];

const patchBatch = (s: Scenario, index: number, fn: (b: SourceBatch) => SourceBatch): Scenario =>
  ({ ...s, batches: s.batches.map((b, i) => (i === index ? fn(b) : b)) });
const addRecord = (s: Scenario, rid: string, cells: Record<string, string | number | null | undefined>): Scenario =>
  patchBatch(s, 0, (b) => {
    const native: Record<string, string | number | null> = {};
    for (const field of ['transaction_id', 'customer_id', 'amount', 'date'] as const) {
      const v = cells[field];
      if (v !== undefined) native[b.fieldMap[field]] = v;
    }
    return { ...b, declared: b.declared + 1, records: [...b.records, { rid, native }] };
  });
const canonical = (b: SourceBatch, r: SourceRecord) => ({
  transaction_id: r.native[b.fieldMap.transaction_id], customer_id: r.native[b.fieldMap.customer_id],
  amount: r.native[b.fieldMap.amount], date: r.native[b.fieldMap.date],
});

const APPLY: Record<IncidentId, (s: Scenario) => Scenario> = {
  'missing-field': (s) => addRecord(s, 'R91', { transaction_id: 'T091', amount: '30.000', date: '04/12/2026' }),
  'null-value': (s) => addRecord(s, 'R92', { transaction_id: 'T092', customer_id: 'C01', amount: null, date: '04/12/2026' }),
  'invalid-date': (s) => addRecord(s, 'R93', { transaction_id: 'T093', customer_id: 'C02', amount: '20.000', date: '30/02/2026' }),
  'invalid-amount': (s) => addRecord(s, 'R94', { transaction_id: 'T094', customer_id: 'C02', amount: '12,5 mil', date: '04/12/2026' }),
  'exact-duplicate': (s) => addRecord(s, 'R95', canonical(s.batches[0], s.batches[0].records[0])),
  'conflict-duplicate': (s) => addRecord(s, 'R96', { ...canonical(s.batches[0], s.batches[0].records[0]), amount: '120.000' }),
  'unknown-customer': (s) => addRecord(s, 'R97', { transaction_id: 'T097', customer_id: 'C98', amount: '60.000', date: '04/12/2026' }),
  'catalog-duplicate': (s) => ({ ...s, catalog: [...s.catalog, { key: 'K91', customer_id: s.catalog[0].customer_id, city: 'Soacha', email: 'ana.otra@ejemplo.test' }] }),
  'column-rename': (s) => patchBatch(s, s.batches.length - 1, (b) => ({
    ...b, records: b.records.map((r) => {
      const { [b.fieldMap.amount]: amount, ...rest } = r.native as Record<string, string | number | null>;
      return { rid: r.rid, native: amount === undefined ? rest : { ...rest, monto_total: amount } };
    }),
  })),
  'type-change': (s) => patchBatch(s, 0, (b) => ({
    ...b, records: b.records.map((r) => {
      const n = parseAmountCOP(r.native[b.fieldMap.amount]);
      return n === null ? r : { rid: r.rid, native: { ...r.native, [b.fieldMap.amount]: n } };
    }),
  })),
  'load-failure': (s) => ({ ...s, options: { ...s.options, failure: { stage: 'load', atomic: false, retry: true } } }),
  rerun: (s) => ({ ...s, options: { ...s.options, runs: 2 } }),
  'incomplete-file': (s) => patchBatch(s, s.batches.length - 1, (b) => ({ ...b, records: b.records.slice(0, Math.max(1, b.records.length - 2)) })),
  'rule-change': (s) => ({ ...s, options: { ...s.options, ruleVersion: 2 } }),
  'pii-exposure': (s) => ({ ...s, options: { ...s.options, piiControl: 'none' } }),
};

/**
 * Aplica incidentes a un escenario. El orden de aplicación es el del catálogo, no el de inyección:
 * el mismo conjunto de incidentes produce siempre el mismo escenario.
 */
export function withIncidents(base: Scenario, ids: readonly string[]): Scenario {
  const wanted = INCIDENT_IDS.filter((id) => ids.includes(id));
  return { ...wanted.reduce((s, id) => APPLY[id](s), base), incidents: wanted };
}

/* ── Validación de la configuración ────────────────────────────────────── */

/** Volumen máximo de registros de origen que ofrece el laboratorio (respaldado por `bench-results/`). */
export const MAX_RECORDS = 2000;
export const MAX_TEXT = 40;

const oneOf = <T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T =>
  (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;

/** Acota unas opciones que vienen de la interfaz: todo valor desconocido vuelve a su valor por defecto. */
export function sanitizeOptions(input: unknown): Options {
  const o = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const f = (typeof o.failure === 'object' && o.failure !== null && !Array.isArray(o.failure) ? o.failure : null) as Record<string, unknown> | null;
  // Una etapa desconocida no es un fallo de carga: es «sin fallo».
  const stage = f && (['extract', 'transform', 'load'] as const).find((x) => x === f.stage);
  return {
    staging: oneOf(o.staging, ['none', 'transient', 'persistent'] as const, DEFAULT_OPTIONS.staging),
    keepRaw: typeof o.keepRaw === 'boolean' ? o.keepRaw : DEFAULT_OPTIONS.keepRaw,
    schemaPolicy: oneOf(o.schemaPolicy, ['reject', 'adapt', 'accept'] as const, DEFAULT_OPTIONS.schemaPolicy),
    nullPolicy: oneOf(o.nullPolicy, ['quarantine', 'impute-zero', 'exclude'] as const, DEFAULT_OPTIONS.nullPolicy),
    conflictPolicy: oneOf(o.conflictPolicy, ['quarantine', 'latest'] as const, DEFAULT_OPTIONS.conflictPolicy),
    dedupe: typeof o.dedupe === 'boolean' ? o.dedupe : DEFAULT_OPTIONS.dedupe,
    joinMode: oneOf(o.joinMode, ['validated', 'inner', 'left'] as const, DEFAULT_OPTIONS.joinMode),
    outputGate: typeof o.outputGate === 'boolean' ? o.outputGate : DEFAULT_OPTIONS.outputGate,
    loadStrategy: oneOf(o.loadStrategy, ['insert', 'append', 'overwrite', 'merge'] as const, DEFAULT_OPTIONS.loadStrategy),
    runs: oneOf(o.runs, [1, 2] as const, 1),
    failure: f && stage ? { stage, atomic: f.atomic === true, retry: f.retry !== false } : null,
    piiControl: oneOf(o.piiControl, ['none', 'mask', 'drop'] as const, DEFAULT_OPTIONS.piiControl),
    ruleVersion: oneOf(o.ruleVersion, [1, 2] as const, 1),
  };
}

/** Defectos de un escenario que impiden ejecutarlo. Vacío = se puede ejecutar. */
export function checkScenario(s: Scenario): string[] {
  const errors: string[] = [];
  const rids = s.batches.flatMap((b) => b.records.map((r) => r.rid));
  if (!s.batches.length) errors.push('El escenario no tiene fuentes transaccionales.');
  if (rids.length > MAX_RECORDS) errors.push(`El escenario supera el máximo de ${MAX_RECORDS} registros.`);
  if (new Set(rids).size !== rids.length) errors.push('Hay identificadores de registro de origen repetidos.');
  if (new Set(s.batches.map((b) => b.batchId)).size !== s.batches.length) errors.push('Hay identificadores de lote repetidos.');
  if (new Set(s.catalog.map((c) => c.key)).size !== s.catalog.length) errors.push('Hay filas de catálogo con el mismo identificador.');
  for (const b of s.batches) if (!Number.isInteger(b.declared) || b.declared < 0) errors.push(`El lote ${b.batchId} declara un total inválido.`);
  for (const c of s.corrections) {
    if (!rids.includes(c.rid)) errors.push(`La corrección apunta a un registro inexistente (${c.rid}).`);
    if (!(CANONICAL as readonly string[]).includes(c.field)) errors.push(`La corrección de ${c.rid} apunta a un campo desconocido (${String(c.field)}).`);
    if (typeof c.value !== 'string' || c.value.length > MAX_TEXT) errors.push(`La corrección de ${c.rid} no es un texto de hasta ${MAX_TEXT} caracteres.`);
  }
  for (const d of s.decisions) if (!rids.includes(d.rid)) errors.push(`La decisión apunta a un registro inexistente (${d.rid}).`);
  return errors;
}

/* ── Generador del laboratorio ─────────────────────────────────────────── */

export interface LabParams {
  records: number;
  /** 2 = tienda web y CRM; 3 = además tiendas físicas; 4 = además la API de segmentos. */
  sources: 2 | 3 | 4;
  pNull: number; pDuplicate: number; pBadAmount: number; pBadDate: number; pOrphan: number;
  seed: number;
}
export const LAB_DEFAULTS: LabParams = { records: 24, sources: 3, pNull: 0.05, pDuplicate: 0.1, pBadAmount: 0.05, pBadDate: 0.05, pOrphan: 0.05, seed: 7 };
export const LAB_LIMITS = { records: [4, MAX_RECORDS], p: [0, 0.5], seed: [1, 9999] } as const;

const num = (value: unknown, min: number, max: number, fallback: number, integer = false): number => {
  const n = typeof value === 'number' ? value : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  const c = Math.min(max, Math.max(min, n));
  return integer ? Math.round(c) : Math.round(c * 100) / 100;
};

export function sanitizeLab(input: unknown): LabParams {
  const p = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>;
  const prob = (key: keyof LabParams) => num(p[key], LAB_LIMITS.p[0], LAB_LIMITS.p[1], LAB_DEFAULTS[key]);
  return {
    records: num(p.records, LAB_LIMITS.records[0], LAB_LIMITS.records[1], LAB_DEFAULTS.records, true),
    sources: oneOf(p.sources, [2, 3, 4] as const, LAB_DEFAULTS.sources),
    pNull: prob('pNull'), pDuplicate: prob('pDuplicate'), pBadAmount: prob('pBadAmount'), pBadDate: prob('pBadDate'), pOrphan: prob('pOrphan'),
    seed: num(p.seed, LAB_LIMITS.seed[0], LAB_LIMITS.seed[1], LAB_DEFAULTS.seed, true),
  };
}

/** Generador pseudoaleatorio determinístico (mulberry32). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CITIES = [' bogotá ', 'MEDELLÍN', 'Cali', 'barranquilla', ' CARTAGENA', 'Bucaramanga '];
const pad = (n: number, width: number) => String(n).padStart(width, '0');
const dotted = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Escenario sintético del laboratorio. La misma semilla y los mismos parámetros dan el mismo escenario. */
export function generateScenario(input: unknown, options: Options = DEFAULT_OPTIONS): Scenario {
  const p = sanitizeLab(input);
  const rnd = prng(p.seed);
  const customers = Math.min(12, Math.max(3, Math.ceil(p.records / 4)));
  const catalog: CatalogRow[] = Array.from({ length: customers }, (_, i) => ({
    key: `K${pad(i + 1, 2)}`, customer_id: `C${pad(i + 1, 2)}`, city: CITIES[i % CITIES.length], email: `cliente${pad(i + 1, 2)}@ejemplo.test`,
  }));
  const rows: { source: 'web' | 'pos'; cells: Cells }[] = [];
  for (let i = 0; i < p.records; i++) {
    // Cada registro consume siempre las mismas nueve tiradas, en el mismo orden: así cambiar una probabilidad solo
    // altera el atributo que gobierna y el resto del lote queda igual (un experimento, una variable).
    const [uSource, uOrphan, uCustomer, uValue, uNull, uBad, uBadDate, uDay, uDup] = Array.from({ length: 9 }, rnd);
    const source = p.sources >= 3 && uSource < 0.5 ? 'pos' : 'web';
    const customer = uOrphan < p.pOrphan ? 'C99' : `C${pad(1 + Math.floor(uCustomer * customers), 2)}`;
    const value = (5 + Math.floor(uValue * 40)) * 5000;
    const amount = uNull < p.pNull ? null : dotted(uBad < p.pBadAmount ? -value : value);
    const date = uBadDate < p.pBadDate ? '31/11/2026' : `${pad(1 + Math.floor(uDay * 28), 2)}/12/2026`;
    const cells = { transaction_id: `T${pad(i + 1, 4)}`, customer_id: customer, amount, date };
    rows.push({ source, cells });
    if (rows.length < MAX_RECORDS && uDup < p.pDuplicate) rows.push({ source, cells });
  }
  const limited = rows.slice(0, MAX_RECORDS);
  const build = (source: 'web' | 'pos', map: typeof WEB_MAP | typeof POS_MAP, format: 'JSON' | 'CSV'): SourceBatch => {
    const records = limited.flatMap((row, i) => (row.source === source ? [{
      rid: `R${pad(i + 1, 4)}`,
      native: { [map.transaction_id]: row.cells.transaction_id, [map.customer_id]: row.cells.customer_id, [map.amount]: row.cells.amount, [map.date]: row.cells.date },
    }] : []));
    return { sourceId: source, format, batchId: `B-${source.toUpperCase()}-01`, declared: records.length, fieldMap: map, aliases: ALIASES, records };
  };
  const batches = [build('web', WEB_MAP, 'JSON'), ...(p.sources >= 3 ? [build('pos', POS_MAP, 'CSV')] : [])].filter((b) => b.records.length);
  const segments: SegmentRow[] = p.sources === 4 ? catalog.filter((_, i) => i % 2 === 0).map((c) => ({ customer_id: c.customer_id, segment: 'Frecuente' })) : [];
  return {
    id: `lab-${p.seed}-${p.records}`, label: `Laboratorio: ${limited.length} registros, semilla ${p.seed}`,
    batches, catalog, segments, options, corrections: [], decisions: [], incidents: [],
  };
}
