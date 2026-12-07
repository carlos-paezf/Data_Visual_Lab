/**
 * Generador sintético del escenario base (ventas, clientes, facturación) con anomalías sembradas y un MANIFIESTO
 * de verdad de referencia. El manifiesto se construye únicamente con lo que el generador hizo: no llama al motor
 * (`evaluate`) ni a ninguna regla; las «reglas esperadas» salen de una tabla estática de este archivo y se refieren
 * a las siete reglas base (`BASE_RULE_IDS`).
 *
 * Reglas de construcción:
 * - Los N registros base se generan con un flujo aleatorio independiente de los parámetros de anomalía; los copias
 *   duplicadas se añaden ENCIMA (después, con ingest_seq mayor y sin renumerar). Total = base + copias.
 * - Las claves de negocio (cliente, fecha, importe, canal) de los registros base son únicas por construcción, para que
 *   un dataset sin anomalías no produzca duplicados naturales (falsos positivos).
 * - Una copia duplicada solo se toma de registros cuyas anomalías no tocan la clave de UNQ-01 (solo faltante o ciudad).
 * - Datos ficticios: correos `@example.invalid`, importes en COP enteros.
 */
import { EVALUATED_AT, CITY_DOMAIN, customersTable, invoicesTable, SALES_COLUMNS, salesTable } from './dataset';
import { createRng, deriveSeed, type Rng } from './rng';
import { dayNumber, type Row, type Value } from './table';
import type { Dataset } from './types';

export const GENERATOR_VERSION = 'dq-gen-2';
export const MIN_BASE = 10;
export const MAX_BASE = 10_000;
export { EVALUATED_AT };

export type AnomalyType =
  | 'missing' | 'invalid' | 'duplicate' | 'contradictory-duplicate' | 'inconsistent' | 'referential'
  | 'stale' | 'outlier' | 'inexact' | 'schema-change'
  /** No es una anomalía: recompra legítima que comparte la clave de negocio de UNQ-01 (fuente de falsos positivos). */
  | 'lookalike';

export type SchemaColumn = 'email' | 'amount' | 'city' | 'customer_id' | 'updated_at' | 'order_date' | 'channel' | 'order_id';
export const SCHEMA_COLUMNS: readonly SchemaColumn[] = ['email', 'amount', 'city', 'customer_id', 'updated_at', 'order_date', 'channel', 'order_id'];

/** Reglas base que usan cada columna (para el cambio de esquema). Tabla estática, no consulta el motor. */
const RULES_USING: Record<SchemaColumn, readonly string[]> = {
  email: ['CMP-01'], amount: ['VAL-01', 'UNQ-01', 'ACC-01'], city: ['CON-01'], customer_id: ['UNQ-01', 'INT-01', 'CON-01'],
  updated_at: ['TIM-01'], order_date: ['UNQ-01'], channel: ['UNQ-01'], order_id: ['ACC-01'],
};

export interface GeneratorParams {
  seed: number;
  /** Registros base (10…10.000). */
  n: number;
  /** Correo nulo o cadena vacía. */
  missingRate: number;
  /** Importe negativo. */
  invalidRate: number;
  /** Copias por atributos de negocio con otro order_id (se añaden encima de la base). */
  duplicateRate: number;
  /** Copias con el mismo order_id y otro importe (se añaden encima de la base). */
  contradictoryRate: number;
  /** Ciudad distinta de la del CRM. */
  inconsistentRate: number;
  /** Cliente inexistente en el CRM. */
  referentialRate: number;
  /** Antigüedad superior al umbral. */
  staleRate: number;
  /** Importe extremo pero válido. */
  outlierRate: number;
  /** Renombra una columna de ventas. */
  schemaChange: boolean;
  schemaColumn: SchemaColumn;
  /** Proporción de pedidos con factura. */
  invoiceCoverage: number;
  /** Importe distinto del facturado (solo pedidos con factura). */
  inexactRate: number;
  /** Probabilidad de que un registro anómalo reciba una segunda anomalía. */
  overlap: number;
  /** Recompras legítimas con la misma clave de negocio (no son anomalías; se añaden encima de la base). */
  lookalikeRate: number;
}

export const DEFAULT_PARAMS: GeneratorParams = {
  seed: 1, n: 200, missingRate: 0.05, invalidRate: 0.03, duplicateRate: 0.05, contradictoryRate: 0.02, inconsistentRate: 0.05,
  referentialRate: 0.03, staleRate: 0.05, outlierRate: 0.02, schemaChange: false, schemaColumn: 'email', invoiceCoverage: 0.6,
  inexactRate: 0.03, overlap: 0, lookalikeRate: 0,
};

export const NO_ANOMALIES: GeneratorParams = {
  ...DEFAULT_PARAMS, missingRate: 0, invalidRate: 0, duplicateRate: 0, contradictoryRate: 0, inconsistentRate: 0, referentialRate: 0,
  staleRate: 0, outlierRate: 0, schemaChange: false, inexactRate: 0, overlap: 0, lookalikeRate: 0,
};

export interface ParamAdjustment {
  field: keyof GeneratorParams | 'total';
  requested: unknown;
  applied: number | boolean | string;
  /**
   * `input`: se saneó la entrada; `capacity`: el conjunto de datos no admite el recuento pedido;
   * `rounding`: la tasa × N no es entera y se aplica el recuento redondeado. `requested` y `applied` son tasas.
   */
  source: 'input' | 'capacity' | 'rounding';
  reason: string;
}

export interface ManifestEntry {
  id: string;
  /** Registro afectado; `null` si la anomalía es de tabla (cambio de esquema). */
  recordId: string | null;
  /** Columna lógica afectada (nombre original). */
  column: string;
  type: AnomalyType;
  original: Value;
  contaminated: Value;
  /** Reglas base que deberían marcar FAIL (o ERROR en el cambio de esquema). Vacío = ninguna regla la cubre. */
  expectedRules: string[];
  note?: string;
  /** Registro del que procede una copia. */
  related?: string;
  /** Entrada que NO es una anomalía (recompra legítima): sirve para contar falsos positivos. */
  benign?: boolean;
  seed: number;
  generatorVersion: string;
}

export interface Manifest {
  generatorVersion: string;
  seed: number;
  evaluatedAt: string;
  /** Reglas contra las que se formularon las expectativas. */
  ruleBasis: readonly string[];
  entries: ManifestEntry[];
}

export interface EffectiveCounts {
  baseRecords: number;
  duplicateCopies: number;
  contradictoryCopies: number;
  lookalikeCopies: number;
  /** base + copias (filas de ventas). */
  totalRecords: number;
  maxTotalRecords: number;
  customers: number;
  invoices: number;
  /** Anomalías realmente aplicadas por tipo (incluye las secundarias por solapamiento). */
  applied: Record<AnomalyType, number>;
  /** Registros con dos o más anomalías. */
  overlappedRecords: number;
}

export interface GeneratedDataset {
  dataset: Dataset;
  manifest: Manifest;
  params: { requested: Readonly<Record<string, unknown>>; accepted: GeneratorParams; effective: EffectiveCounts; adjustments: ParamAdjustment[] };
}

/* ── saneado ── */

type NumKey = Exclude<keyof GeneratorParams, 'schemaChange' | 'schemaColumn'>;
const LIMITS: Record<NumKey, { min: number; max: number; integer: boolean }> = {
  seed: { min: 0, max: 4_294_967_295, integer: true }, n: { min: MIN_BASE, max: MAX_BASE, integer: true },
  missingRate: { min: 0, max: 1, integer: false }, invalidRate: { min: 0, max: 1, integer: false }, duplicateRate: { min: 0, max: 1, integer: false },
  contradictoryRate: { min: 0, max: 1, integer: false }, inconsistentRate: { min: 0, max: 1, integer: false }, referentialRate: { min: 0, max: 1, integer: false },
  staleRate: { min: 0, max: 1, integer: false }, outlierRate: { min: 0, max: 1, integer: false }, invoiceCoverage: { min: 0, max: 1, integer: false },
  inexactRate: { min: 0, max: 1, integer: false }, overlap: { min: 0, max: 1, integer: false }, lookalikeRate: { min: 0, max: 1, integer: false },
};

export function sanitizeParams(input: Partial<GeneratorParams> | null | undefined): { accepted: GeneratorParams; adjustments: ParamAdjustment[] } {
  const src: Record<string, unknown> = input !== null && typeof input === 'object' ? { ...input } : {};
  const accepted: GeneratorParams = { ...DEFAULT_PARAMS };
  const adjustments: ParamAdjustment[] = [];
  for (const key of Object.keys(LIMITS) as NumKey[]) {
    const req = src[key];
    if (req === undefined) continue;
    const { min, max, integer } = LIMITS[key];
    if (typeof req !== 'number' || !Number.isFinite(req)) {
      adjustments.push({ field: key, requested: req, applied: DEFAULT_PARAMS[key], source: 'input', reason: 'Valor no numérico o no finito: se usa el valor por defecto.' });
      continue;
    }
    let v = integer ? Math.round(req) : req;
    let reason = '';
    if (v < min) { v = min; reason = `Por debajo del mínimo (${min}): se acota.`; }
    else if (v > max) { v = max; reason = `Por encima del máximo (${max}): se acota.`; }
    else if (v !== req) reason = 'Se redondea al entero más cercano.';
    accepted[key] = v;
    if (reason) adjustments.push({ field: key, requested: req, applied: v, source: 'input', reason });
  }
  if (src.schemaChange !== undefined) {
    if (typeof src.schemaChange === 'boolean') accepted.schemaChange = src.schemaChange;
    else adjustments.push({ field: 'schemaChange', requested: src.schemaChange, applied: false, source: 'input', reason: 'Debe ser booleano: se usa false.' });
  }
  if (src.schemaColumn !== undefined) {
    if (typeof src.schemaColumn === 'string' && (SCHEMA_COLUMNS as readonly string[]).includes(src.schemaColumn)) accepted.schemaColumn = src.schemaColumn as SchemaColumn;
    else adjustments.push({ field: 'schemaColumn', requested: src.schemaColumn, applied: DEFAULT_PARAMS.schemaColumn, source: 'input', reason: `Columna no permitida: se usa ${DEFAULT_PARAMS.schemaColumn}.` });
  }
  return { accepted, adjustments };
}

/* ── utilidades ── */

/** Recuento pedido para una tasa; si tasa × N no es entero, deja constancia del redondeo (DS-04). */
function countFor(field: NumKey, rate: number, N: number, adjustments: ParamAdjustment[]): number {
  const exact = rate * N;
  const want = Math.round(exact);
  if (rate > 0 && Math.abs(exact - want) > 1e-9) {
    adjustments.push({ field, requested: rate, applied: want / N, source: 'rounding', reason: `${rate} × ${N} = ${Number(exact.toFixed(2))} registros: se aplican ${want}${want === 0 ? ' (ninguno)' : ''}.` });
  }
  return want;
}

const EVAL_DAY = dayNumber(EVALUATED_AT) as number;
const dateOf = (day: number): string => new Date(day * 86_400_000).toISOString().slice(0, 10);
const pad = (n: number, w: number): string => String(n).padStart(w, '0');
const businessKey = (r: Record<string, Value>): string => `${r.customer_id}|${r.order_date}|${r.amount}|${r.channel}`;

type MutRow = Record<string, Value>;
interface Draft {
  n: number;
  row: MutRow;
  cleanCity: string;
  cleanEmail: string;
  cleanAmount: number;
  invoiced: boolean;
  billed: number;
  types: AnomalyType[];
}

const PRIMARY_ORDER = ['inexact', 'invalid', 'outlier', 'missing', 'inconsistent', 'referential', 'stale'] as const;
type RecordType = (typeof PRIMARY_ORDER)[number];
const RATE_OF: Record<RecordType, NumKey> = {
  inexact: 'inexactRate', invalid: 'invalidRate', outlier: 'outlierRate', missing: 'missingRate', inconsistent: 'inconsistentRate',
  referential: 'referentialRate', stale: 'staleRate',
};
const AMOUNT_TYPES: ReadonlySet<AnomalyType> = new Set(['inexact', 'invalid', 'outlier']);

const emptyApplied = (): Record<AnomalyType, number> => ({
  missing: 0, invalid: 0, duplicate: 0, 'contradictory-duplicate': 0, inconsistent: 0, referential: 0, stale: 0, outlier: 0, inexact: 0, 'schema-change': 0, lookalike: 0,
});

/* ── generación ── */

export function generateDataset(input: Partial<GeneratorParams> | null | undefined = {}): GeneratedDataset {
  const { accepted: p, adjustments } = sanitizeParams(input);
  const requested: Readonly<Record<string, unknown>> = input !== null && typeof input === 'object' ? { ...input } : {};
  const N = p.n;
  const stream = (tag: number): Rng => createRng(deriveSeed(p.seed, tag));

  // CRM
  const customerCount = Math.min(2000, Math.max(5, Math.ceil(N / 5)));
  const crmRng = stream(101);
  const crm: Row[] = Array.from({ length: customerCount }, (_, i) => ({
    customer_id: `C${pad(i + 1, 4)}`, name: `Cliente ${pad(i + 1, 4)}`, city: crmRng.pick(CITY_DOMAIN), segment: crmRng.pick(['nuevo', 'ocasional', 'frecuente']),
  }));

  // Base (independiente de los parámetros de anomalía)
  const baseRng = stream(102);
  const keys = new Set<string>();
  const drafts: Draft[] = [];
  for (let i = 0; i < N; i++) {
    const n = i + 1;
    const customer = crm[baseRng.int(0, customerCount - 1)];
    const updatedDay = EVAL_DAY - baseRng.int(0, 6);
    const orderDay = updatedDay - baseRng.int(0, 3);
    const row: MutRow = {
      record_id: `R${pad(n, 5)}`, order_id: `O-${1000 + n}`, channel: baseRng.pick(['tienda', 'web']), customer_id: customer.customer_id as string,
      email: `cliente.${pad(n, 5)}@example.invalid`, amount: 100 * baseRng.int(200, 5000), city: customer.city as string, order_date: dateOf(orderDay),
      updated_at: dateOf(updatedDay), phone: baseRng.random() < 0.85 ? `3${pad(baseRng.int(0, 999_999_999), 9)}` : null, ingest_seq: n,
    };
    while (keys.has(businessKey(row))) row.amount = (row.amount as number) + 100;
    keys.add(businessKey(row));
    drafts.push({ n, row, cleanCity: row.city as string, cleanEmail: row.email as string, cleanAmount: row.amount as number, invoiced: false, billed: row.amount as number, types: [] });
  }

  // Cobertura de facturación
  const invoicedCount = Math.round(p.invoiceCoverage * N);
  for (const i of stream(103).shuffle(drafts.map((_, k) => k)).slice(0, invoicedCount)) drafts[i].invoiced = true;

  // Asignación primaria sin solapamiento, con límites declarados
  const allocRng = stream(104);
  const pool = allocRng.shuffle(drafts.map((_, k) => k));
  const taken = new Set<number>();
  const byType: Record<RecordType, number[]> = { inexact: [], invalid: [], outlier: [], missing: [], inconsistent: [], referential: [], stale: [] };
  for (const type of PRIMARY_ORDER) {
    const want = countFor(RATE_OF[type], p[RATE_OF[type]], N, adjustments);
    const out: number[] = [];
    for (const i of pool) {
      if (out.length >= want) break;
      if (taken.has(i) || (type === 'inexact' && !drafts[i].invoiced)) continue;
      out.push(i); taken.add(i);
    }
    if (out.length < want) {
      adjustments.push({
        field: RATE_OF[type], requested: want / N, applied: out.length / N, source: 'capacity',
        reason: type === 'inexact' ? `Se pedían ${want} y solo hay ${out.length} pedidos con factura disponibles (cobertura ${Math.round(p.invoiceCoverage * 100)} %): los inexactos se limitan a ellos.` : `Se pedían ${want} y solo quedan ${out.length} registros base sin otra anomalía.`,
      });
    }
    byType[type] = out;
    for (const i of out) drafts[i].types.push(type);
  }

  // Solapamiento: segunda anomalía compatible
  if (p.overlap > 0) {
    const ovRng = stream(105);
    const anomalous = drafts.filter((d) => d.types.length === 1).map((d) => d.n - 1);
    for (const i of anomalous) {
      if (ovRng.random() >= p.overlap) continue;
      const d = drafts[i];
      const candidates = PRIMARY_ORDER.filter((t) => !d.types.includes(t) && !(AMOUNT_TYPES.has(t) && d.types.some((x) => AMOUNT_TYPES.has(x))) && !(t === 'inexact' && !d.invoiced));
      if (!candidates.length) continue;
      const t = ovRng.pick(candidates);
      d.types.push(t);
      byType[t].push(i);
    }
    for (const t of PRIMARY_ORDER) byType[t].sort((a, b) => a - b);
  }

  // Aplicación de anomalías de registro (por tipo, en orden de índice, cada tipo con su flujo)
  const entries: ManifestEntry[] = [];
  const applied = emptyApplied();
  const entry = (d: Draft, e: Omit<ManifestEntry, 'id' | 'recordId' | 'seed' | 'generatorVersion'>): void => {
    entries.push({ id: '', recordId: d.row.record_id as string, seed: p.seed, generatorVersion: GENERATOR_VERSION, ...e });
  };
  const rekey = (d: Draft, change: () => void): void => {
    keys.delete(businessKey(d.row));
    change();
    keys.add(businessKey(d.row));
  };
  const tagRng: Record<RecordType, number> = { inexact: 111, invalid: 112, outlier: 113, missing: 114, inconsistent: 115, referential: 116, stale: 117 };

  for (const type of PRIMARY_ORDER) {
    const rng = stream(tagRng[type]);
    for (const i of byType[type]) {
      const d = drafts[i];
      applied[type]++;
      switch (type) {
        case 'missing': {
          const value: Value = rng.random() < 0.5 ? null : '';
          d.row.email = value;
          entry(d, { column: 'email', type, original: d.cleanEmail, contaminated: value, expectedRules: ['CMP-01'] });
          break;
        }
        case 'invalid': {
          const old = d.row.amount as number;
          rekey(d, () => { d.row.amount = -d.cleanAmount; while (keys.has(businessKey(d.row))) d.row.amount = (d.row.amount as number) - 100; });
          entry(d, {
            column: 'amount', type, original: old, contaminated: d.row.amount as number, expectedRules: d.invoiced ? ['VAL-01', 'ACC-01'] : ['VAL-01'],
            ...(d.invoiced ? { note: 'Con factura: el importe negativo también difiere del facturado (ACC-01).' } : {}),
          });
          break;
        }
        case 'outlier': {
          const old = d.row.amount as number;
          rekey(d, () => { d.row.amount = 100 * rng.int(100_000, 300_000); while (keys.has(businessKey(d.row))) d.row.amount = (d.row.amount as number) + 100; });
          d.billed = d.row.amount as number; // la factura sigue al importe: es extremo pero legítimo
          entry(d, { column: 'amount', type, original: old, contaminated: d.row.amount as number, expectedRules: [], note: 'Importe extremo pero válido: ninguna regla base lo cubre. Es la lección sobre cobertura: se necesita perfilamiento o un detector estadístico.' });
          break;
        }
        case 'inexact': {
          const old = d.row.amount as number;
          rekey(d, () => {
            const delta = 100 * rng.int(5, 40) * (rng.random() < 0.5 ? -1 : 1);
            let v = old + delta;
            if (v <= 0) v = old + Math.abs(delta);
            d.row.amount = v;
            while (keys.has(businessKey(d.row)) || d.row.amount === d.billed) d.row.amount = (d.row.amount as number) + 100;
          });
          entry(d, { column: 'amount', type, original: old, contaminated: d.row.amount as number, expectedRules: ['ACC-01'], note: `Factura autorizada: ${d.billed}.` });
          break;
        }
        case 'inconsistent': {
          const options = CITY_DOMAIN.filter((c) => c !== d.cleanCity);
          const city = rng.pick(options);
          d.row.city = city;
          entry(d, { column: 'city', type, original: d.cleanCity, contaminated: city, expectedRules: ['CON-01'] });
          break;
        }
        case 'referential': {
          const old = d.row.customer_id as string;
          rekey(d, () => { d.row.customer_id = `X${pad(d.n, 5)}`; });
          entry(d, { column: 'customer_id', type, original: old, contaminated: d.row.customer_id as string, expectedRules: ['INT-01'] });
          break;
        }
        case 'stale': {
          const old = d.row.updated_at as string;
          const oldDay = dayNumber(old) as number;
          const orderOld = dayNumber(d.row.order_date) as number;
          const lag = orderOld - oldDay; // ≤ 0
          let newUpdated = EVAL_DAY - rng.int(8, 40);
          rekey(d, () => {
            for (;;) {
              d.row.updated_at = dateOf(newUpdated);
              d.row.order_date = dateOf(newUpdated + lag); // se conserva updated_at ≥ order_date
              if (!keys.has(businessKey(d.row))) break;
              newUpdated -= 1;
            }
          });
          entry(d, { column: 'updated_at', type, original: old, contaminated: d.row.updated_at as string, expectedRules: ['TIM-01'], note: 'order_date se desplaza con updated_at para conservar su orden.' });
          break;
        }
      }
    }
  }

  // Nota de enmascaramiento: ciudad incoherente en un registro con cliente inexistente
  for (const e of entries) {
    if (e.type === 'inconsistent') {
      const d = drafts[Number((e.recordId as string).slice(1)) - 1];
      if (d.types.includes('referential')) e.note = 'El cliente no existe en el CRM: CON-01 no tiene referencia y dará UNKNOWN (anomalía enmascarada por otra).';
    }
  }

  // Copias duplicadas y contradictorias: se AÑADEN encima de la base
  const copies: MutRow[] = [];
  const dupRng = stream(120);
  const eligible = dupRng.shuffle(drafts.filter((d) => d.types.every((t) => t === 'missing' || t === 'inconsistent')).map((d) => d.n - 1));
  const dupWant = countFor('duplicateRate', p.duplicateRate, N, adjustments);
  const dupSources = eligible.slice(0, dupWant);
  if (dupSources.length < dupWant) {
    adjustments.push({ field: 'duplicateRate', requested: dupWant / N, applied: dupSources.length / N, source: 'capacity', reason: `Se pedían ${dupWant} copias y solo ${dupSources.length} registros base tienen una clave de negocio libre de otras anomalías para copiar.` });
  }
  const conWant = countFor('contradictoryRate', p.contradictoryRate, N, adjustments);
  const conSources = eligible.slice(dupSources.length, dupSources.length + conWant);
  if (conSources.length < conWant) {
    adjustments.push({ field: 'contradictoryRate', requested: conWant / N, applied: conSources.length / N, source: 'capacity', reason: `Se pedían ${conWant} copias y, tras reservar fuentes para duplicados, solo quedan ${conSources.length} registros base elegibles.` });
  }
  const lookWant = countFor('lookalikeRate', p.lookalikeRate, N, adjustments);
  const lookSources = eligible.slice(dupSources.length + conSources.length, dupSources.length + conSources.length + lookWant);
  if (lookSources.length < lookWant) {
    adjustments.push({ field: 'lookalikeRate', requested: lookWant / N, applied: lookSources.length / N, source: 'capacity', reason: `Se pedían ${lookWant} recompras y, tras reservar duplicados y contradictorios, solo quedan ${lookSources.length} registros base elegibles.` });
  }
  const conRng = stream(121);
  let seq = N;
  const fromClean = (d: Draft): MutRow => ({
    ...d.row, email: d.cleanEmail, city: d.cleanCity,
  });
  for (const i of dupSources) {
    const d = drafts[i];
    seq++;
    const copy: MutRow = { ...fromClean(d), record_id: `R${pad(seq, 5)}`, order_id: `O-${1000 + seq}`, ingest_seq: seq };
    copies.push(copy);
    applied.duplicate++;
    entries.push({
      id: '', recordId: copy.record_id as string, column: 'order_id', type: 'duplicate', original: d.row.order_id as string, contaminated: copy.order_id as string,
      expectedRules: ['UNQ-01'], related: d.row.record_id as string, note: 'Copia por atributos de negocio con otro número de pedido; llega después.', seed: p.seed, generatorVersion: GENERATOR_VERSION,
    });
  }
  for (const i of conSources) {
    const d = drafts[i];
    seq++;
    const copy: MutRow = { ...fromClean(d), record_id: `R${pad(seq, 5)}`, ingest_seq: seq };
    copy.amount = 100 * Math.round((d.cleanAmount * (1.2 + 0.6 * conRng.random())) / 100);
    while (keys.has(businessKey(copy)) || copy.amount === d.cleanAmount) copy.amount = (copy.amount as number) + 100;
    keys.add(businessKey(copy));
    copies.push(copy);
    applied['contradictory-duplicate']++;
    entries.push({
      id: '', recordId: copy.record_id as string, column: 'amount', type: 'contradictory-duplicate', original: d.cleanAmount, contaminated: copy.amount as number,
      expectedRules: d.invoiced ? ['ACC-01'] : [], related: d.row.record_id as string, seed: p.seed, generatorVersion: GENERATOR_VERSION,
      note: d.invoiced ? 'Mismo order_id con otro importe: UNQ-01 no lo ve (su clave incluye el importe); solo ACC-01 lo detecta por la factura.' : 'Mismo order_id con otro importe y sin factura: UNQ-01 no lo ve (su clave incluye el importe) y ACC-01 no tiene referencia.',
    });
  }

  // Recompras legítimas: misma clave de negocio, otro pedido real. NO son anomalías, pero UNQ-01 las marcará.
  for (const i of lookSources) {
    const d = drafts[i];
    seq++;
    const copy: MutRow = { ...fromClean(d), record_id: `R${pad(seq, 5)}`, order_id: `O-${1000 + seq}`, ingest_seq: seq };
    copies.push(copy);
    applied.lookalike++;
    entries.push({
      id: '', recordId: copy.record_id as string, column: 'order_id', type: 'lookalike', original: d.row.order_id as string, contaminated: copy.order_id as string,
      expectedRules: [], benign: true, related: d.row.record_id as string, seed: p.seed, generatorVersion: GENERATOR_VERSION,
      note: 'Recompra legítima del mismo cliente, el mismo día, por el mismo importe y canal: no es un error, pero UNQ-01 no puede distinguirla de un reintento (falso positivo).',
    });
  }

  // Facturación (referencia autorizada del importe)
  const invoices: Row[] = drafts.filter((d) => d.invoiced).map((d, k) => ({ invoice_id: `F-${pad(k + 1, 5)}`, order_id: d.row.order_id as string, amount_billed: d.billed }));

  // Cambio de esquema
  let sales: Row[] = [...drafts.map((d) => d.row), ...copies];
  let columns = SALES_COLUMNS;
  if (p.schemaChange) {
    const from = p.schemaColumn;
    const to = `${from}_v2`;
    sales = sales.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k === from ? to : k, v])));
    columns = SALES_COLUMNS.map((c) => (c.name === from ? { ...c, name: to } : c));
    applied['schema-change'] = 1;
    entries.push({
      id: '', recordId: null, column: from, type: 'schema-change', original: from, contaminated: to, expectedRules: [...RULES_USING[from]],
      note: `La columna ${from} se renombra a ${to}: las reglas que la usan no pueden ejecutarse y dan ERROR (fallo de la regla, no de los datos).`, seed: p.seed, generatorVersion: GENERATOR_VERSION,
    });
  }

  // Orden estable de entradas y numeración
  const order = (e: ManifestEntry): number => (e.recordId === null ? Number.MAX_SAFE_INTEGER : Number(e.recordId.slice(1)));
  entries.sort((a, b) => order(a) - order(b) || a.type.localeCompare(b.type));
  const width = Math.max(4, String(entries.length).length);
  entries.forEach((e, i) => { e.id = `A-${pad(i + 1, width)}`; });

  const dataset: Dataset = {
    id: 'generado', label: `Escenario generado · ${N} registros base (+${copies.length} copias)`, evaluatedAt: EVALUATED_AT, main: 'ventas',
    tables: { ventas: { ...salesTable(sales), columns }, clientes: customersTable(crm), facturacion: invoicesTable(invoices) },
  };
  const maxTotal = 2 * N;
  return {
    dataset,
    manifest: { generatorVersion: GENERATOR_VERSION, seed: p.seed, evaluatedAt: EVALUATED_AT, ruleBasis: ['CMP-01', 'VAL-01', 'UNQ-01', 'INT-01', 'ACC-01', 'TIM-01', 'CON-01'], entries },
    params: {
      requested, accepted: p, adjustments,
      effective: {
        baseRecords: N, duplicateCopies: applied.duplicate, contradictoryCopies: applied['contradictory-duplicate'], lookalikeCopies: applied.lookalike, totalRecords: sales.length, maxTotalRecords: maxTotal,
        customers: customerCount, invoices: invoices.length, applied, overlappedRecords: drafts.filter((d) => d.types.length >= 2).length,
      },
    },
  };
}
