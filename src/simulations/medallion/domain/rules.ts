import { deepFreeze } from './freeze';
import { canonicalJson, clip, guard, own, setOwn } from './safe';
import { RULE_KINDS } from './types';
import type { CatalogRow, CatalogVersion, CheckResult, ConfigError, RuleDef, RuleSet, Severity, Validated } from './types';

/**
 * Reglas declarativas y su evaluación. Una regla es un dato (`RuleDef`) con un `kind` de un enumerado cerrado; no hay
 * `eval` ni código de usuario: la configuración se valida y cada `kind` tiene una implementación fija.
 */

// ---------------------------------------------------------------------------------------------------------------
// Primitivas observables
// ---------------------------------------------------------------------------------------------------------------

/** «100.000» → 100000, «-5.000» → -5000. Solo enteros con «.» como separador de miles; cualquier otro formato → null. */
export function parseAmount(text: string | undefined | null): number | null {
  if (text === undefined || text === null) return null;
  const t = text.trim();
  if (!/^-?(\d{1,3}(\.\d{3})+|\d+)$/.test(t)) return null;
  const n = Number(t.replace(/\./g, ''));
  return Number.isSafeInteger(n) ? n : null;
}

const daysIn = (year: number, month: number): number => {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};
const iso = (y: number, m: number, d: number): string | null =>
  y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) ? `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;

/** Fecha estricta dd/mm/aaaa → ISO; rechaza fechas inexistentes como 31/11/2026. */
export function parseStrictDate(text: string | undefined | null): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((text ?? '').trim());
  return m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** Fecha de una corrección: ISO aaaa-mm-dd estricto o dd/mm/aaaa estricto. */
export function parseCorrectionDate(text: string | undefined | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((text ?? '').trim());
  return m ? iso(Number(m[1]), Number(m[2]), Number(m[3])) : parseStrictDate(text);
}

/** Recorta, pasa a minúsculas y capitaliza cada palabra preservando las tildes: «bogotá» → «Bogotá», «MEDELLÍN» → «Medellín». */
export function normalizeCity(raw: string): string {
  // Se conservan los separadores tal cual: solo se capitaliza la primera letra de cada palabra.
  return raw.trim().toLowerCase().split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Evaluación
// ---------------------------------------------------------------------------------------------------------------

export interface RecordContext {
  readonly recordId: string;
  /** Campos efectivos (ya con la información complementaria aplicada). */
  readonly fields: Readonly<Record<string, string | undefined>>;
  readonly catalog: CatalogVersion | null;
  /** Campos cuyo valor procede de una corrección (información complementaria vinculada). */
  readonly correctedFields?: readonly string[];
}

const present = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** Campo efectivo de un registro: solo miembros propios (un nombre como «constructor» nunca resuelve a un miembro heredado). */
const fieldOf = (ctx: RecordContext, name: string): string | undefined => { const v = own(ctx.fields, name); return typeof v === 'string' ? v : undefined; };
/**
 * Índice cliente → fila del catálogo (N5): la PRIMERA fila de cada `customerId`, igual que `rows.find`, sin recorrer el catálogo por registro.
 * Un catálogo congelado (el de Bronze) es inmutable: su índice se guarda por identidad del objeto; uno mutable se indexa en cada llamada.
 */
const CATALOG_INDEX = new WeakMap<CatalogVersion, Map<string, CatalogRow>>();
export function catalogByCustomer(catalog: CatalogVersion): ReadonlyMap<string, CatalogRow> {
  const cached = CATALOG_INDEX.get(catalog);
  if (cached) return cached;
  const idx = new Map<string, CatalogRow>();
  for (const r of catalog.rows) if (!idx.has(r.customerId)) idx.set(r.customerId, r);
  if (Object.isFrozen(catalog)) CATALOG_INDEX.set(catalog, idx);
  return idx;
}
const customerCity = (ctx: RecordContext): string | null | undefined => {
  if (!ctx.catalog || ctx.catalog.rows.length === 0) return undefined; // sin evidencia
  const id = fieldOf(ctx, 'cliente')?.trim();
  const c = id === undefined ? undefined : catalogByCustomer(ctx.catalog).get(id);
  return c ? c.cityRaw : null; // null = cliente inexistente
};

/** Evalúa una regla sobre un registro. Devuelve `null` para reglas estructurales (deduplicación) que no son una comprobación por registro. */
export function evaluateRule(rule: RuleDef, ctx: RecordContext): CheckResult | null {
  const base = { checkId: `${rule.id}:${ctx.recordId}`, ruleId: rule.id, ruleVersion: rule.version, recordId: ctx.recordId, severity: rule.severity };
  const res = (field: string | undefined, observed: string | null, expected: string, status: CheckResult['status']): CheckResult =>
    ({ ...base, ...(field ? { field } : {}), observed, expected, status });
  const importe = fieldOf(ctx, 'importe'); const fecha = fieldOf(ctx, 'fecha'); const cliente = fieldOf(ctx, 'cliente');
  const amount = parseAmount(importe);
  switch (rule.kind) {
    case 'dedupe-business-key': return null;
    case 'required': {
      const fields = String(own(rule.params, 'fields') ?? 'txn,cliente,importe,fecha').split(',').map((f) => f.trim());
      const missing = fields.filter((f) => !present(fieldOf(ctx, f)));
      return res(undefined, missing.length ? `ausentes: ${missing.join(', ')}` : null, `campos obligatorios: ${fields.join(', ')}`, missing.length ? 'fail' : 'pass');
    }
    case 'parse-amount': {
      if (!present(importe)) return res('importe', null, 'entero con «.» como separador de miles', 'not-applicable');
      return res('importe', importe, 'entero con «.» como separador de miles (p. ej. 100.000)', amount === null ? 'fail' : 'pass');
    }
    case 'non-negative':
      return res('importe', importe ?? null, 'importe ≥ 0', amount === null ? 'not-applicable' : amount >= 0 ? 'pass' : 'fail');
    case 'amount-range': {
      const max = Number(own(rule.params, 'max'));
      return res('importe', importe ?? null, `importe ≤ ${max}`, amount === null ? 'not-applicable' : amount <= max ? 'pass' : 'fail');
    }
    case 'amount-min': {
      // Importe mínimo de negocio (rules-v2): los negativos los gobierna R-IMPORTE-NO-NEGATIVO, no esta regla.
      const min = Number(own(rule.params, 'min'));
      return res('importe', importe ?? null, `importe ≥ ${min}`, amount === null || amount < 0 ? 'not-applicable' : amount >= min ? 'pass' : 'fail');
    }
    case 'strict-date': {
      if (!present(fecha)) return res('fecha', null, 'fecha dd/mm/aaaa existente', 'not-applicable');
      // El valor de origen debe ser dd/mm/aaaa; una corrección vinculada puede venir también en ISO.
      const ok = (ctx.correctedFields?.includes('fecha') ? parseCorrectionDate(fecha) : parseStrictDate(fecha)) !== null;
      return res('fecha', fecha, 'fecha dd/mm/aaaa existente (o aaaa-mm-dd en una corrección)', ok ? 'pass' : 'fail');
    }
    case 'normalize-city': {
      const raw = customerCity(ctx);
      if (raw === undefined) return res('ciudad', null, 'ciudad no vacía en el catálogo', 'insufficient-evidence');
      if (raw === null) return res('ciudad', null, 'ciudad no vacía en el catálogo', 'not-applicable');
      return res('ciudad', raw, 'ciudad no vacía en el catálogo', normalizeCity(raw) === '' ? 'fail' : 'pass');
    }
    case 'referential': {
      if (!present(cliente)) return res('cliente', null, 'cliente existente en el catálogo', 'not-applicable');
      const raw = customerCity(ctx);
      if (raw === undefined) return res('cliente', cliente, 'cliente existente en el catálogo', 'insufficient-evidence');
      return res('cliente', cliente, 'cliente existente en el catálogo', raw === null ? 'fail' : 'pass');
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Conjunto de reglas del escenario y validación de configuraciones
// ---------------------------------------------------------------------------------------------------------------

const def = (id: string, kind: RuleDef['kind'], severity: Severity, field: string | undefined, params: RuleDef['params'] = {}): RuleDef =>
  ({ id, version: '1', kind, ...(field ? { field } : {}), severity, params });

/** `rules-v1`: reglas del escenario base. La violación referencial es bloqueante; el resto de incumplimientos son errores. */
export const RULES_V1: RuleSet = deepFreeze({
  version: 'rules-v1',
  rules: [
    def('R-OBLIGATORIOS', 'required', 'error', undefined, { fields: 'txn,cliente,importe,fecha' }),
    def('R-IMPORTE-FORMATO', 'parse-amount', 'error', 'importe'),
    def('R-IMPORTE-NO-NEGATIVO', 'non-negative', 'error', 'importe'),
    def('R-FECHA-ESTRICTA', 'strict-date', 'error', 'fecha'),
    def('R-CIUDAD-NORMALIZADA', 'normalize-city', 'error', 'ciudad'),
    def('R-REFERENCIAL-CLIENTE', 'referential', 'blocking', 'cliente'),
    def('R-DEDUP-TXN', 'dedupe-business-key', 'warning', 'txn', { key: 'txn' }),
  ],
});

/**
 * `rules-v2` (I15): añade la regla de negocio «importe mínimo 50.000» (inclusive). Las demás reglas conservan su versión y su definición.
 * Datos declarativos, igual que `rules-v1`.
 */
export const RULES_V2: RuleSet = deepFreeze({
  version: 'rules-v2',
  rules: [
    ...RULES_V1.rules.slice(0, 3),
    { id: 'R-IMPORTE-MINIMO', version: '2', kind: 'amount-min', field: 'importe', severity: 'error', params: { min: 50000 } },
    ...RULES_V1.rules.slice(3),
  ],
});

/** Conjuntos de reglas conocidos por versión (para `RunRequest.rulesVersion`). */
export const RULESETS: Readonly<Record<string, RuleSet>> = deepFreeze({ 'rules-v1': RULES_V1, 'rules-v2': RULES_V2 });

export interface RuleChange { readonly field: string; readonly from: string; readonly to: string }
export interface RuleDiff {
  readonly fromVersion: string;
  readonly toVersion: string;
  readonly added: readonly RuleDef[];
  readonly removed: readonly RuleDef[];
  readonly changed: readonly { readonly id: string; readonly changes: readonly RuleChange[] }[];
}

/** Diferencias declarativas entre dos conjuntos de reglas: reglas añadidas, retiradas y modificadas (versión, tipo, severidad, parámetros). */
export function diffRules(a: RuleSet, b: RuleSet): RuleDiff {
  const ma = new Map(a.rules.map((r) => [r.id, r])); const mb = new Map(b.rules.map((r) => [r.id, r]));
  const attrs = (r: RuleDef): Record<string, string> => ({ version: r.version, kind: r.kind, field: r.field ?? '', severity: r.severity, params: canonicalJson(r.params) });
  return {
    fromVersion: a.version, toVersion: b.version,
    added: b.rules.filter((r) => !ma.has(r.id)), removed: a.rules.filter((r) => !mb.has(r.id)),
    changed: b.rules.filter((r) => ma.has(r.id)).map((r) => {
      const x = attrs(ma.get(r.id)!); const y = attrs(r);
      return { id: r.id, changes: Object.keys(x).filter((k) => x[k] !== y[k]).map((field) => ({ field, from: x[field], to: y[field] })) };
    }).filter((c) => c.changes.length > 0),
  };
}

const SEVERITIES: readonly string[] = ['blocking', 'error', 'warning'];
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valida un conjunto de reglas recibido como dato. Nunca ejecuta nada: devuelve errores tipados (también ante getters o Proxy que lanzan). */
export function validateRuleSet(input: unknown): Validated<RuleSet> {
  return guard('El conjunto de reglas', () => validateRuleSetUnsafe(input));
}

function validateRuleSetUnsafe(input: unknown): Validated<RuleSet> {
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path: clip(path, 300), message: clip(message, 400) });
  if (!isRecord(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'El conjunto de reglas debe ser un objeto' }] };
  const version = own(input, 'version'); const rawRules = own(input, 'rules');
  if (typeof version !== 'string' || version.trim() === '') err('missing-field', '$.version', 'Falta la versión del conjunto de reglas');
  if (!Array.isArray(rawRules)) err('missing-field', '$.rules', 'Falta la lista de reglas');
  const rules: RuleDef[] = [];
  const seen = new Set<string>();
  (Array.isArray(rawRules) ? rawRules : []).forEach((raw: unknown, i: number) => {
    const p = `$.rules[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'La regla debe ser un objeto');
    const id = own(raw, 'id'); const rversion = own(raw, 'version'); const kind = own(raw, 'kind'); const severity = own(raw, 'severity'); const rfield = own(raw, 'field');
    if (typeof id !== 'string' || id.trim() === '') return err('missing-field', `${p}.id`, 'Falta el identificador de la regla');
    if (seen.has(id)) err('duplicate-id', `${p}.id`, `Regla duplicada: ${clip(id)}`);
    seen.add(id);
    if (typeof rversion !== 'string' || rversion === '') err('missing-field', `${p}.version`, 'Falta la versión de la regla');
    if (typeof kind !== 'string' || !(RULE_KINDS as readonly string[]).includes(kind)) return err('unknown-kind', `${p}.kind`, `Tipo de regla no permitido: ${clip(kind)}`);
    if (typeof severity !== 'string' || !SEVERITIES.includes(severity)) err('invalid-value', `${p}.severity`, `Severidad no válida: ${clip(severity)}`);
    if (rfield !== undefined && typeof rfield !== 'string') err('invalid-type', `${p}.field`, 'El campo debe ser texto');
    const params = own(raw, 'params') ?? {};
    if (!isRecord(params) || Object.keys(params).some((k) => !['string', 'number', 'boolean'].includes(typeof (params as Record<string, unknown>)[k]))) return err('invalid-type', `${p}.params`, 'Los parámetros deben ser un objeto de valores simples (sin código)');
    const pmax = own(params, 'max'); const pfields = own(params, 'fields');
    if (kind === 'amount-range' && !(typeof pmax === 'number' && Number.isFinite(pmax) && pmax > 0)) err('invalid-value', `${p}.params.max`, 'amount-range exige un máximo numérico positivo');
    const pmin = own(params, 'min');
    if (kind === 'amount-min' && !(typeof pmin === 'number' && Number.isFinite(pmin) && pmin > 0)) err('invalid-value', `${p}.params.min`, 'amount-min exige un mínimo numérico positivo');
    if (kind === 'required' && !(typeof pfields === 'string' && pfields.trim() !== '')) err('invalid-value', `${p}.params.fields`, 'required exige la lista de campos');
    const copy: Record<string, string | number | boolean> = {};
    for (const k of Object.keys(params)) setOwn(copy, k, (params as Record<string, unknown>)[k]);
    rules.push({ id, version: String(rversion), kind: kind as RuleDef['kind'], ...(typeof rfield === 'string' ? { field: rfield } : {}), severity: severity as Severity, params: copy });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: deepFreeze({ version: String(version), rules }) };
}
