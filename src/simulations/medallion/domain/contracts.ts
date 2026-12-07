import { deepFreeze } from './freeze';
import { isRecord } from './rules';
import { CONDITION_CHECKS } from './types';
import type { Condition, ConditionType, ConfigError, DataContract, ExceptionGrant, DatasetId, FieldSpec, FieldType, GateId, RuleSet, Validated } from './types';

/**
 * Contratos de datos versionados entre capas (especificación §6). Un contrato es un dato: esquema, reglas por
 * referencia, severidades, umbrales y condiciones de promoción y publicación. Se valida como configuración; no se ejecuta.
 */

export const GATES: readonly GateId[] = ['ingest→bronze', 'bronze→silver', 'silver→gold', 'gold→consumo'];

const field = (name: string, type: FieldType, required = true, nullable = false): FieldSpec => ({ name, type, required, ...(nullable ? { nullable } : {}) });
const cond = (id: string, type: ConditionType, severity: Condition['severity'], description: string, check: Condition['check'], threshold?: string): Condition =>
  ({ id, type, severity, description, check, ...(threshold ? { threshold } : {}) });

/** Esquemas de las cargas útiles de Bronze por dataset (todo texto: el origen no se interpreta al ingerir). */
export const DATASET_SCHEMAS: Readonly<Record<DatasetId, readonly FieldSpec[]>> = deepFreeze({
  'bronze.ventas_raw': [field('txn', 'string'), field('cliente', 'string'), field('importe', 'string'), field('fecha', 'string')],
  'bronze.clientes_raw': [field('customerId', 'string'), field('cityRaw', 'string'), field('catalogVersion', 'string')],
  'bronze.correcciones': [field('correctionId', 'string'), field('targetRecordId', 'string'), field('field', 'string'), field('value', 'string'), field('evidence', 'string'), field('authorizedBy', 'string')],
});

export const SILVER_SCHEMA: readonly FieldSpec[] = deepFreeze([
  field('silverRowId', 'string'), field('txnId', 'string'), field('recordId', 'string'), field('customerId', 'string'),
  field('amountCop', 'integer'), field('saleDate', 'date', true, true), field('city', 'string'),
]);
export const GOLD_CITY_SCHEMA: readonly FieldSpec[] = deepFreeze([field('city', 'string'), field('transactions', 'integer'), field('total', 'integer')]);

/** Contratos v1 del escenario: `ingest→bronze`, `bronze→silver`, `silver→gold` y `gold→consumo`. */
const CONTRACT_DEFS: DataContract[] = [
  {
    id: 'C-INGESTA-BRONZE', version: '1.0', gate: 'ingest→bronze', producer: 'fuentes', consumer: 'bronze', owner: 'ingenieria-de-datos',
    dataset: 'bronze.ventas_raw', schema: DATASET_SCHEMAS['bronze.ventas_raw'], keys: ['txn'], rules: [], thresholds: {},
    validFrom: '2026-12-01', frequency: 'por lote', compatibility: 'backward', classification: 'internal', treatment: 'conservar tal cual (append-only)',
    promotionCondition: [cond('IB-ESQUEMA', 'technical-contract', 'blocking', 'La carga útil trae todos los campos del esquema', 'schema-valid')],
    publicationCondition: [],
  },
  {
    id: 'C-BRONZE-SILVER', version: '1.0', gate: 'bronze→silver', producer: 'bronze', consumer: 'silver', owner: 'ingenieria-de-datos',
    dataset: 'silver.ventas', schema: SILVER_SCHEMA, keys: ['txnId'],
    rules: ['R-OBLIGATORIOS', 'R-IMPORTE-FORMATO', 'R-IMPORTE-NO-NEGATIVO', 'R-FECHA-ESTRICTA', 'R-CIUDAD-NORMALIZADA', 'R-REFERENCIAL-CLIENTE', 'R-DEDUP-TXN'],
    thresholds: {}, validFrom: '2026-12-01', frequency: 'por lote', compatibility: 'backward', classification: 'internal',
    treatment: 'validar, estandarizar, deduplicar e integrar con el catálogo',
    promotionCondition: [cond('BS-CATALOGO', 'acceptance', 'blocking', 'Existe evidencia del catálogo de clientes', 'catalog-evidence')],
    publicationCondition: [],
  },
  {
    id: 'C-SILVER-GOLD', version: '1.0', gate: 'silver→gold', producer: 'silver', consumer: 'gold', owner: 'analitica',
    dataset: 'silver.ventas', schema: SILVER_SCHEMA, keys: ['txnId'], rules: [],
    thresholds: { minRows: 1, maxRejectRate: 0.5 }, validFrom: '2026-12-01', frequency: 'por ejecución', compatibility: 'backward', classification: 'internal',
    treatment: 'agregar por ciudad solo filas aceptadas',
    promotionCondition: [
      cond('SG-FILAS', 'quality-expectation', 'blocking', 'Silver aporta al menos las filas mínimas', 'min-rows', 'minRows'),
      cond('SG-CONSERVACION', 'technical-contract', 'blocking', 'Originales = aceptados + rechazados + duplicados + retenidos', 'conservation'),
      cond('SG-RECHAZO', 'quality-expectation', 'warning', 'La tasa de rechazo no supera el umbral', 'max-reject-rate', 'maxRejectRate'),
    ],
    publicationCondition: [],
  },
  {
    id: 'C-GOLD-CONSUMO', version: '1.0', gate: 'gold→consumo', producer: 'gold', consumer: 'consumidores-autorizados', owner: 'analitica',
    dataset: 'gold.ventas_por_ciudad', schema: GOLD_CITY_SCHEMA, keys: ['city'], rules: [],
    thresholds: { minCoverage: 0.5 }, validFrom: '2026-12-01', frequency: 'por publicación', compatibility: 'backward', classification: 'internal',
    treatment: 'publicar de forma atómica; versión anterior intacta ante cualquier fallo',
    promotionCondition: [],
    publicationCondition: [
      cond('GC-RECONCILIACION', 'technical-contract', 'blocking', 'Total de Gold = suma de los importes que contribuyen', 'reconciliation'),
      cond('GC-ESQUEMA', 'technical-contract', 'blocking', 'Las filas cumplen el esquema del contrato', 'schema-valid'),
      cond('GC-COBERTURA', 'sla', 'warning', 'La cobertura (aceptados / originales) alcanza el mínimo', 'min-coverage', 'minCoverage'),
    ],
  },
];
export const CONTRACTS_V1: readonly DataContract[] = deepFreeze(CONTRACT_DEFS);

export function contractFor(contracts: readonly DataContract[], gate: GateId): DataContract {
  const c = contracts.find((x) => x.gate === gate);
  if (!c) throw new Error(`Falta el contrato de ${gate}`);
  return c;
}

export const contractVersions = (contracts: readonly DataContract[]): Readonly<Record<string, string>> =>
  Object.fromEntries(contracts.map((c) => [c.id, c.version]));

// ---------------------------------------------------------------------------------------------------------------
// Validación de esquema de filas
// ---------------------------------------------------------------------------------------------------------------

export interface SchemaViolation { readonly index: number; readonly field: string; readonly message: string }

const validDate = (v: unknown): boolean => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Valida filas contra el esquema de un contrato. Devuelve las violaciones (lista vacía = cumple). */
export function validateRows(schema: readonly FieldSpec[], rows: readonly object[]): SchemaViolation[] {
  const out: SchemaViolation[] = [];
  rows.forEach((row, index) => {
    const rec = row as Record<string, unknown>;
    for (const f of schema) {
      const v = rec[f.name];
      if (v === undefined || v === null) {
        if (f.required && !(f.nullable && v === null)) out.push({ index, field: f.name, message: `falta el campo obligatorio ${f.name}` });
        continue;
      }
      const okType = f.type === 'string' ? typeof v === 'string' && v.trim() !== ''
        : f.type === 'integer' ? typeof v === 'number' && Number.isInteger(v)
          : f.type === 'boolean' ? typeof v === 'boolean' : validDate(v);
      if (!okType) out.push({ index, field: f.name, message: `${f.name} no es de tipo ${f.type}` });
      else if (f.pattern && typeof v === 'string' && !new RegExp(f.pattern).test(v)) out.push({ index, field: f.name, message: `${f.name} no cumple el patrón` });
    }
  });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Validación de configuraciones de contratos
// ---------------------------------------------------------------------------------------------------------------

const FIELD_TYPES: readonly string[] = ['string', 'integer', 'date', 'boolean'];
const SEVS: readonly string[] = ['blocking', 'error', 'warning'];
const COND_TYPES: readonly string[] = ['technical-contract', 'business-rule', 'quality-expectation', 'sla', 'acceptance'];
const COMPAT: readonly string[] = ['backward', 'forward', 'full', 'none'];
const CLASSES: readonly string[] = ['public', 'internal', 'restricted'];

/**
 * Valida un conjunto de contratos recibido como dato. Exige un contrato por gate, esquemas bien formados, condiciones
 * de un enumerado cerrado, umbrales numéricos y referencias a reglas existentes (si se pasa el `RuleSet`).
 */
export function validateContractSet(input: unknown, rules?: RuleSet): Validated<readonly DataContract[]> {
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path, message });
  if (!Array.isArray(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'Los contratos deben ser una lista' }] };
  const ids = new Set<string>();
  const out: DataContract[] = [];
  input.forEach((raw: unknown, i: number) => {
    const p = `$[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'El contrato debe ser un objeto');
    const str = (k: string) => (typeof raw[k] === 'string' && (raw[k] as string).trim() !== '' ? (raw[k] as string) : (err('missing-field', `${p}.${k}`, `Falta ${k}`), ''));
    const id = str('id'); const version = str('version');
    if (id && ids.has(id)) err('duplicate-id', `${p}.id`, `Contrato duplicado: ${id}`);
    ids.add(id);
    if (typeof raw.gate !== 'string' || !(GATES as readonly string[]).includes(raw.gate)) err('invalid-value', `${p}.gate`, `Gate no válido: ${String(raw.gate)}`);
    for (const k of ['producer', 'consumer', 'owner', 'dataset', 'validFrom', 'frequency', 'treatment']) str(k);
    if (typeof raw.compatibility !== 'string' || !COMPAT.includes(raw.compatibility)) err('invalid-value', `${p}.compatibility`, 'Compatibilidad no válida');
    if (typeof raw.classification !== 'string' || !CLASSES.includes(raw.classification)) err('invalid-value', `${p}.classification`, 'Clasificación no válida');
    if (!Array.isArray(raw.schema)) err('missing-field', `${p}.schema`, 'Falta el esquema');
    const schema: FieldSpec[] = [];
    (Array.isArray(raw.schema) ? raw.schema : []).forEach((f: unknown, j: number) => {
      if (!isRecord(f) || typeof f.name !== 'string' || f.name === '') return err('invalid-value', `${p}.schema[${j}]`, 'Campo sin nombre');
      if (typeof f.type !== 'string' || !FIELD_TYPES.includes(f.type)) return err('invalid-type', `${p}.schema[${j}].type`, `Tipo de campo no válido: ${String(f.type)}`);
      if (f.pattern !== undefined) {
        try { new RegExp(String(f.pattern)); } catch { return err('invalid-value', `${p}.schema[${j}].pattern`, 'Patrón no válido'); }
      }
      schema.push({ name: f.name, type: f.type as FieldType, required: f.required !== false, ...(f.nullable === true ? { nullable: true } : {}), ...(typeof f.pattern === 'string' ? { pattern: f.pattern } : {}) });
    });
    const strList = (k: string): string[] => (Array.isArray(raw[k]) && (raw[k] as unknown[]).every((x) => typeof x === 'string') ? (raw[k] as string[]) : (err('invalid-type', `${p}.${k}`, `${k} debe ser una lista de textos`), []));
    const keys = strList('keys'); const ruleRefs = strList('rules');
    if (rules) for (const r of ruleRefs) if (!rules.rules.some((x) => x.id === r)) err('unknown-reference', `${p}.rules`, `Regla inexistente: ${r}`);
    const thresholds: Record<string, number> = {};
    if (!isRecord(raw.thresholds)) err('missing-field', `${p}.thresholds`, 'Faltan los umbrales');
    else for (const [k, v] of Object.entries(raw.thresholds)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) err('invalid-value', `${p}.thresholds.${k}`, 'El umbral debe ser un número finito no negativo');
      else if ((k === 'minCoverage' || k === 'maxRejectRate') && v > 1) err('invalid-value', `${p}.thresholds.${k}`, 'La proporción debe estar entre 0 y 1');
      else thresholds[k] = v;
    }
    const conds = (k: string): Condition[] => {
      if (!Array.isArray(raw[k])) { err('missing-field', `${p}.${k}`, `Falta ${k}`); return []; }
      const list: Condition[] = [];
      (raw[k] as unknown[]).forEach((c, j) => {
        const q = `${p}.${k}[${j}]`;
        if (!isRecord(c) || typeof c.id !== 'string' || c.id === '') return err('missing-field', q, 'Condición sin identificador');
        if (typeof c.check !== 'string' || !(CONDITION_CHECKS as readonly string[]).includes(c.check)) return err('unknown-kind', `${q}.check`, `Comprobación no permitida: ${String(c.check)}`);
        if (typeof c.severity !== 'string' || !SEVS.includes(c.severity)) return err('invalid-value', `${q}.severity`, 'Severidad no válida');
        if (typeof c.type !== 'string' || !COND_TYPES.includes(c.type)) return err('invalid-value', `${q}.type`, 'Tipo de condición no válido');
        if (c.threshold !== undefined && (typeof c.threshold !== 'string' || !(c.threshold in thresholds))) return err('unknown-reference', `${q}.threshold`, `Umbral inexistente: ${String(c.threshold)}`);
        list.push({ id: c.id, type: c.type as ConditionType, severity: c.severity as Condition['severity'], description: String(c.description ?? ''), check: c.check as Condition['check'], ...(typeof c.threshold === 'string' ? { threshold: c.threshold } : {}) });
      });
      return list;
    };
    const promotionCondition = conds('promotionCondition'); const publicationCondition = conds('publicationCondition');
    out.push({
      id, version, gate: raw.gate as GateId, producer: String(raw.producer), consumer: String(raw.consumer), owner: String(raw.owner), dataset: String(raw.dataset),
      schema, keys, rules: ruleRefs, thresholds, validFrom: String(raw.validFrom), ...(typeof raw.validTo === 'string' ? { validTo: raw.validTo } : {}),
      frequency: String(raw.frequency), compatibility: raw.compatibility as DataContract['compatibility'], classification: raw.classification as DataContract['classification'],
      treatment: String(raw.treatment), promotionCondition, publicationCondition,
    });
  });
  for (const g of GATES) if (!out.some((c) => c.gate === g)) err('missing-field', '$', `Falta el contrato del gate ${g}`);
  return errors.length ? { ok: false, errors } : { ok: true, value: deepFreeze(out) };
}

/**
 * Valida las concesiones de excepción recibidas como dato. Cada concesión nombra un gate, una regla o condición existente
 * y quién la autoriza y por qué; `recordId` ausente significa una condición de conjunto.
 */
export function validateExceptionGrants(input: unknown, rules: RuleSet, contracts: readonly DataContract[]): Validated<readonly ExceptionGrant[]> {
  if (!Array.isArray(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'Las concesiones deben ser una lista' }] };
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path, message });
  const known = new Set([...rules.rules.map((r) => r.id), ...contracts.flatMap((c) => [...c.promotionCondition, ...c.publicationCondition].map((x) => x.id))]);
  const seen = new Set<string>();
  const out: ExceptionGrant[] = [];
  input.forEach((raw: unknown, i: number) => {
    const p = `$[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'La concesión debe ser un objeto');
    const text = (k: string): string => (typeof raw[k] === 'string' && (raw[k] as string).trim() !== '' ? (raw[k] as string) : (err('missing-field', `${p}.${k}`, `Falta ${k}`), ''));
    const grantId = text('grantId'); const ruleId = text('ruleId'); const authorizedBy = text('authorizedBy'); const reason = text('reason');
    if (grantId && seen.has(grantId)) err('duplicate-id', `${p}.grantId`, `Concesión duplicada: ${grantId}`);
    seen.add(grantId);
    if (typeof raw.gate !== 'string' || !(GATES as readonly string[]).includes(raw.gate)) err('invalid-value', `${p}.gate`, `Gate no válido: ${String(raw.gate)}`);
    if (ruleId && !known.has(ruleId)) err('unknown-reference', `${p}.ruleId`, `Regla o condición inexistente: ${ruleId}`);
    if (raw.recordId !== undefined && (typeof raw.recordId !== 'string' || raw.recordId === '')) err('invalid-type', `${p}.recordId`, 'recordId debe ser texto no vacío');
    if (raw.expires !== undefined && (typeof raw.expires !== 'number' || !Number.isFinite(raw.expires))) err('invalid-type', `${p}.expires`, 'expires debe ser un tick numérico');
    out.push({ grantId, gate: raw.gate as GateId, ruleId, ...(typeof raw.recordId === 'string' ? { recordId: raw.recordId } : {}), authorizedBy, reason, ...(typeof raw.expires === 'number' ? { expires: raw.expires } : {}) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: deepFreeze(out) };
}
