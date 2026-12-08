import { deepFreeze } from './freeze';
import { canPerform } from './authority';
import { clip, guard, hasOwn, own, setOwn } from './safe';
import { isRecord } from './rules';
import { CONDITION_CHECKS, THRESHOLD_CHECKS } from './types';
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
  'bronze.ventas_raw': [field('txn', 'string'), field('cliente', 'string'), field('importe', 'string'), field('fecha', 'string'), field('canal', 'string', false)],
  'bronze.clientes_raw': [field('customerId', 'string'), field('cityRaw', 'string'), field('catalogVersion', 'string'), field('email', 'string', false), field('documento', 'string', false)],
  'bronze.correcciones': [field('correctionId', 'string'), field('targetRecordId', 'string'), field('field', 'string'), field('value', 'string'), field('evidence', 'string'), field('authorizedBy', 'string')],
});

export const SILVER_SCHEMA: readonly FieldSpec[] = deepFreeze([
  field('silverRowId', 'string'), field('txnId', 'string'), field('recordId', 'string'), field('customerId', 'string'),
  field('amountCop', 'integer'), field('saleDate', 'date', true, true), field('city', 'string'), field('customerToken', 'string', false),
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
      cond('SG-ESQUEMA', 'technical-contract', 'blocking', 'Las filas de Silver cumplen el esquema del contrato (SILVER_SCHEMA)', 'schema-valid'),
      cond('SG-RECHAZO', 'quality-expectation', 'warning', 'La tasa de rechazo no supera el umbral', 'max-reject-rate', 'maxRejectRate'),
    ],
    publicationCondition: [],
  },
  {
    id: 'C-GOLD-CONSUMO', version: '1.0', gate: 'gold→consumo', producer: 'gold', consumer: 'consumidores-autorizados', owner: 'analitica',
    dataset: 'gold.ventas_por_ciudad', schema: GOLD_CITY_SCHEMA, keys: ['city'], rules: [],
    thresholds: { minCoverage: 0.5, minSourceCoverage: 1 }, validFrom: '2026-12-01', frequency: 'por publicación', compatibility: 'backward', classification: 'internal',
    treatment: 'publicar de forma atómica; versión anterior intacta ante cualquier fallo',
    promotionCondition: [],
    publicationCondition: [
      cond('GC-RECONCILIACION', 'technical-contract', 'blocking', 'Total de Gold = suma de los importes que contribuyen', 'reconciliation'),
      cond('GC-ESQUEMA', 'technical-contract', 'blocking', 'Las filas cumplen el esquema del contrato', 'schema-valid'),
      cond('GC-COBERTURA', 'sla', 'warning', 'La cobertura (aceptados / originales) alcanza el mínimo', 'min-coverage', 'minCoverage'),
      cond('GC-COBERTURA-FUENTES', 'sla', 'error', 'Todas las fuentes esperadas entregaron: si no, la publicación se rotula incompleta (o se bloquea con block-all)', 'source-coverage', 'minSourceCoverage'),
      cond('GC-CLASIFICACION', 'acceptance', 'blocking', 'Ningún producto publica columnas por encima de la clasificación autorizada para sus consumidores', 'classification'),
    ],
  },
];
export const CONTRACTS_V1: readonly DataContract[] = deepFreeze(CONTRACT_DEFS);

/**
 * `contracts-v2` (D.5): declarativos como v1. Ingestión admite la columna opcional `canal` (compatible); Bronze→Silver exige además la regla de
 * importe mínimo de `rules-v2` y declara el token; Silver→Gold y Gold→consumo suben de versión sin cambiar umbrales.
 */
const SILVER_SCHEMA_V2: readonly FieldSpec[] = [...SILVER_SCHEMA.filter((f) => f.name !== 'customerToken'), field('customerToken', 'string'), field('canal', 'string', false)];
const upTo2 = (c: DataContract): DataContract => ({ ...c, version: '2.0', validFrom: '2026-12-05' });
export const CONTRACTS_V2: readonly DataContract[] = deepFreeze(CONTRACTS_V1.map((c): DataContract => {
  switch (c.gate) {
    case 'bronze→silver': return { ...upTo2(c), schema: SILVER_SCHEMA_V2, rules: [...c.rules, 'R-IMPORTE-MINIMO'], treatment: `${c.treatment}; importe mínimo de negocio (rules-v2)` };
    case 'silver→gold': return { ...upTo2(c), schema: SILVER_SCHEMA_V2 };
    default: return upTo2(c);
  }
}));
/** Conjuntos de contratos conocidos por versión (para `RunRequest.contractVersion`). */
export const CONTRACT_SETS: Readonly<Record<string, readonly DataContract[]>> = deepFreeze({ '1.0': CONTRACTS_V1, '2.0': CONTRACTS_V2 });

export interface ContractChange { readonly what: string; readonly from: string; readonly to: string }
export interface ContractDiff {
  readonly contractId: string;
  readonly gate: GateId;
  readonly fromVersion: string | null;
  readonly toVersion: string | null;
  readonly status: 'added' | 'removed' | 'changed';
  readonly changes: readonly ContractChange[];
}

/** Diferencias declarativas entre dos conjuntos de contratos: esquema, reglas, umbrales, condiciones, clasificación y compatibilidad. */
export function diffContracts(a: readonly DataContract[], b: readonly DataContract[]): ContractDiff[] {
  const out: ContractDiff[] = [];
  const list = (xs: readonly string[]) => [...xs].sort().join(',');
  for (const y of b) {
    const x = a.find((c) => c.id === y.id);
    if (!x) { out.push({ contractId: y.id, gate: y.gate, fromVersion: null, toVersion: y.version, status: 'added', changes: [] }); continue; }
    const changes: ContractChange[] = [];
    const add = (what: string, from: string, to: string) => { if (from !== to) changes.push({ what, from, to }); };
    add('version', x.version, y.version); add('compatibility', x.compatibility, y.compatibility); add('classification', x.classification, y.classification);
    add('owner', x.owner, y.owner); add('dataset', x.dataset, y.dataset); add('keys', list(x.keys), list(y.keys)); add('rules', list(x.rules), list(y.rules));
    for (const k of new Set([...Object.keys(x.thresholds), ...Object.keys(y.thresholds)])) add(`threshold:${k}`, String(own(x.thresholds, k) ?? '—'), String(own(y.thresholds, k) ?? '—'));
    for (const n of new Set([...x.schema.map((f) => f.name), ...y.schema.map((f) => f.name)])) {
      const fx = x.schema.find((f) => f.name === n); const fy = y.schema.find((f) => f.name === n);
      const show = (f?: FieldSpec) => (f ? `${f.type}${f.required ? '' : '?'}` : '—');
      add(`schema:${n}`, show(fx), show(fy));
    }
    for (const [k, cx, cy] of [['promotion', x.promotionCondition, y.promotionCondition], ['publication', x.publicationCondition, y.publicationCondition]] as const) {
      for (const id of new Set([...cx.map((c) => c.id), ...cy.map((c) => c.id)])) {
        const px = cx.find((c) => c.id === id); const py = cy.find((c) => c.id === id);
        const show = (c?: Condition) => (c ? `${c.severity}/${c.check}${c.threshold ? `(${c.threshold})` : ''}` : '—');
        add(`${k}:${id}`, show(px), show(py));
      }
    }
    if (changes.length) out.push({ contractId: y.id, gate: y.gate, fromVersion: x.version, toVersion: y.version, status: 'changed', changes });
  }
  for (const x of a) if (!b.some((c) => c.id === x.id)) out.push({ contractId: x.id, gate: x.gate, fromVersion: x.version, toVersion: null, status: 'removed', changes: [] });
  return out;
}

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
      const v = own(rec, f.name);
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
  return guard('Los contratos', () => validateContractSetUnsafe(input, rules));
}

function validateContractSetUnsafe(input: unknown, rules?: RuleSet): Validated<readonly DataContract[]> {
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path: clip(path, 300), message: clip(message, 400) });
  if (!Array.isArray(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'Los contratos deben ser una lista' }] };
  const ids = new Set<string>();
  const out: DataContract[] = [];
  input.forEach((raw: unknown, i: number) => {
    const p = `$[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'El contrato debe ser un objeto');
    const str = (k: string) => { const v = own(raw, k); return typeof v === 'string' && v.trim() !== '' ? v : (err('missing-field', `${p}.${k}`, `Falta ${k}`), ''); };
    const id = str('id'); const version = str('version');
    if (id && ids.has(id)) err('duplicate-id', `${p}.id`, `Contrato duplicado: ${clip(id)}`);
    ids.add(id);
    const gate = own(raw, 'gate');
    if (typeof gate !== 'string' || !(GATES as readonly string[]).includes(gate)) err('invalid-value', `${p}.gate`, `Gate no válido: ${clip(gate)}`);
    for (const k of ['producer', 'consumer', 'owner', 'dataset', 'validFrom', 'frequency', 'treatment']) str(k);
    const compatibility = own(raw, 'compatibility'); const classification = own(raw, 'classification');
    if (typeof compatibility !== 'string' || !COMPAT.includes(compatibility)) err('invalid-value', `${p}.compatibility`, 'Compatibilidad no válida');
    if (typeof classification !== 'string' || !CLASSES.includes(classification)) err('invalid-value', `${p}.classification`, 'Clasificación no válida');
    const rawSchema = own(raw, 'schema');
    if (!Array.isArray(rawSchema)) err('missing-field', `${p}.schema`, 'Falta el esquema');
    const schema: FieldSpec[] = [];
    (Array.isArray(rawSchema) ? rawSchema : []).forEach((f: unknown, j: number) => {
      const fname = own(f, 'name'); const ftype = own(f, 'type'); const fpattern = own(f, 'pattern');
      if (!isRecord(f) || typeof fname !== 'string' || fname === '') return err('invalid-value', `${p}.schema[${j}]`, 'Campo sin nombre');
      if (typeof ftype !== 'string' || !FIELD_TYPES.includes(ftype)) return err('invalid-type', `${p}.schema[${j}].type`, `Tipo de campo no válido: ${clip(ftype)}`);
      if (fpattern !== undefined) {
        if (typeof fpattern !== 'string') return err('invalid-type', `${p}.schema[${j}].pattern`, 'El patrón debe ser texto');
        try { new RegExp(fpattern); } catch { return err('invalid-value', `${p}.schema[${j}].pattern`, 'Patrón no válido'); }
      }
      schema.push({ name: fname, type: ftype as FieldType, required: own(f, 'required') !== false, ...(own(f, 'nullable') === true ? { nullable: true } : {}), ...(typeof fpattern === 'string' ? { pattern: fpattern } : {}) });
    });
    const strList = (k: string): string[] => { const v = own(raw, k); return Array.isArray(v) && v.every((x) => typeof x === 'string') ? (v as string[]) : (err('invalid-type', `${p}.${k}`, `${k} debe ser una lista de textos`), []); };
    const keys = strList('keys'); const ruleRefs = strList('rules');
    if (rules) for (const r of ruleRefs) if (!rules.rules.some((x) => x.id === r)) err('unknown-reference', `${p}.rules`, `Regla inexistente: ${clip(r)}`);
    const thresholds: Record<string, number> = {};
    const rawThresholds = own(raw, 'thresholds');
    if (!isRecord(rawThresholds)) err('missing-field', `${p}.thresholds`, 'Faltan los umbrales');
    else for (const [k, v] of Object.entries(rawThresholds)) {
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) err('invalid-value', `${p}.thresholds.${k}`, 'El umbral debe ser un número finito no negativo');
      else if ((k === 'minCoverage' || k === 'maxRejectRate' || k === 'minSourceCoverage') && v > 1) err('invalid-value', `${p}.thresholds.${k}`, 'La proporción debe estar entre 0 y 1');
      else setOwn(thresholds, k, v);
    }
    const conds = (k: string): Condition[] => {
      const rawList = own(raw, k);
      if (!Array.isArray(rawList)) { err('missing-field', `${p}.${k}`, `Falta ${k}`); return []; }
      const list: Condition[] = [];
      rawList.forEach((c: unknown, j: number) => {
        const q = `${p}.${k}[${j}]`;
        const cid = own(c, 'id'); const ccheck = own(c, 'check'); const cseverity = own(c, 'severity'); const ctype = own(c, 'type'); const cthreshold = own(c, 'threshold');
        if (!isRecord(c) || typeof cid !== 'string' || cid === '') return err('missing-field', q, 'Condición sin identificador');
        if (typeof ccheck !== 'string' || !(CONDITION_CHECKS as readonly string[]).includes(ccheck)) return err('unknown-kind', `${q}.check`, `Comprobación no permitida: ${clip(ccheck)}`);
        if (typeof cseverity !== 'string' || !SEVS.includes(cseverity)) return err('invalid-value', `${q}.severity`, 'Severidad no válida');
        if (typeof ctype !== 'string' || !COND_TYPES.includes(ctype)) return err('invalid-value', `${q}.type`, 'Tipo de condición no válido');
        if (cthreshold !== undefined && (typeof cthreshold !== 'string' || !hasOwn(thresholds, cthreshold))) return err('unknown-reference', `${q}.threshold`, `Umbral inexistente: ${clip(cthreshold)}`);
        // R2-13: una comprobación con umbral sin `threshold` declarado no tiene criterio (antes caía a un valor por defecto permisivo).
        if ((THRESHOLD_CHECKS as readonly string[]).includes(ccheck) && typeof cthreshold !== 'string') return err('missing-field', `${q}.threshold`, `La comprobación ${ccheck} exige declarar su threshold`);
        const cdesc = own(c, 'description');
        list.push({ id: cid, type: ctype as ConditionType, severity: cseverity as Condition['severity'], description: typeof cdesc === 'string' ? cdesc : '', check: ccheck as Condition['check'], ...(typeof cthreshold === 'string' ? { threshold: cthreshold } : {}) });
      });
      return list;
    };
    const promotionCondition = conds('promotionCondition'); const publicationCondition = conds('publicationCondition');
    if (gate === 'gold→consumo') {
      // R2-02: las condiciones de gobernanza no se retiran ni se degradan por contrato.
      if (!publicationCondition.some((x) => x.check === 'classification' && x.severity === 'blocking')) err('invalid-value', `${p}.publicationCondition`, 'El contrato gold→consumo debe conservar la condición de clasificación (check «classification», severidad «blocking»): GC-CLASIFICACION no se retira ni se degrada');
      if (classification === 'restricted') err('invalid-value', `${p}.classification`, 'El contrato gold→consumo no puede autorizar la clasificación «restricted» a sus consumidores: anularía la condición de clasificación');
    }
    out.push({
      id, version, gate: gate as GateId, producer: String(own(raw, 'producer')), consumer: String(own(raw, 'consumer')), owner: String(own(raw, 'owner')), dataset: String(own(raw, 'dataset')),
      schema, keys, rules: ruleRefs, thresholds, validFrom: String(own(raw, 'validFrom')), ...(typeof own(raw, 'validTo') === 'string' ? { validTo: own(raw, 'validTo') as string } : {}),
      frequency: String(own(raw, 'frequency')), compatibility: compatibility as DataContract['compatibility'], classification: classification as DataContract['classification'],
      treatment: String(own(raw, 'treatment')), promotionCondition, publicationCondition,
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
  return guard('Las concesiones', () => validateExceptionGrantsUnsafe(input, rules, contracts));
}

function validateExceptionGrantsUnsafe(input: unknown, rules: RuleSet, contracts: readonly DataContract[]): Validated<readonly ExceptionGrant[]> {
  if (!Array.isArray(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'Las concesiones deben ser una lista' }] };
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path: clip(path, 300), message: clip(message, 400) });
  const known = new Set([...rules.rules.map((r) => r.id), ...contracts.flatMap((c) => [...c.promotionCondition, ...c.publicationCondition].map((x) => x.id))]);
  const seen = new Set<string>();
  const out: ExceptionGrant[] = [];
  input.forEach((raw: unknown, i: number) => {
    const p = `$[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'La concesión debe ser un objeto');
    const text = (k: string): string => { const v = own(raw, k); return typeof v === 'string' && v.trim() !== '' ? v : (err('missing-field', `${p}.${k}`, `Falta ${k}`), ''); };
    const grantId = text('grantId'); const ruleId = text('ruleId'); const authorizedBy = text('authorizedBy'); const reason = text('reason');
    if (grantId && seen.has(grantId)) err('duplicate-id', `${p}.grantId`, `Concesión duplicada: ${clip(grantId)}`);
    seen.add(grantId);
    const gate = own(raw, 'gate'); const recordId = own(raw, 'recordId'); const expires = own(raw, 'expires');
    if (typeof gate !== 'string' || !(GATES as readonly string[]).includes(gate)) err('invalid-value', `${p}.gate`, `Gate no válido: ${clip(gate)}`);
    if (ruleId && !known.has(ruleId)) err('unknown-reference', `${p}.ruleId`, `Regla o condición inexistente: ${clip(ruleId)}`);
    // R2-02: quien autoriza una excepción es un rol conocido con autoridad para ello (no un texto libre).
    if (authorizedBy) { const d = canPerform(authorizedBy, 'authorize-exception'); if (!d.allowed) err('invalid-value', `${p}.authorizedBy`, d.reason); }
    if (recordId !== undefined && (typeof recordId !== 'string' || recordId === '')) err('invalid-type', `${p}.recordId`, 'recordId debe ser texto no vacío');
    if (expires !== undefined && (typeof expires !== 'number' || !Number.isFinite(expires))) err('invalid-type', `${p}.expires`, 'expires debe ser un tick numérico');
    out.push({ grantId, gate: gate as GateId, ruleId, ...(typeof recordId === 'string' ? { recordId } : {}), authorizedBy, reason, ...(typeof expires === 'number' ? { expires } : {}) });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: deepFreeze(out) };
}
