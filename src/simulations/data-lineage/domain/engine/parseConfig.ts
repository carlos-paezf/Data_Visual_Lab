/**
 * `parsePipelineConfig`: «analizar, no validar». Convierte una entrada DESCONOCIDA en un `PipelineConfig` NUEVO y limpio
 * (copia profunda, sin claves ajenas) o la rechaza con motivos. Nunca lanza y nunca ejecuta código de la entrada más allá
 * de leer propiedades propias conocidas (los getters hostiles se capturan).
 *
 *  - Ajustes (`adjustments`): lo que se normaliza sin rechazar (semilla fuera de rango, opciones omitidas, −0).
 *  - Motivos (`reasons`): llevan la RUTA del defecto y nunca el valor (I13). Se cortan en `MAX_REASONS`.
 *  - Cotas: se comprueba el tamaño ANTES de recorrer cada colección (la hostilidad no cuesta tiempo cuadrático).
 */
import { CHANGE_KINDS, DEDUPE_POLICIES, EDGE_KINDS, SOURCE_IDS, isEdgeKind, isRoleValidForKind } from '../contract';
import type {
  CatalogEdgeSpec,
  Change,
  DedupePolicy,
  EdgeKind,
  Epoch,
  EmissionGap,
  PipelineConfig,
  PipelineOptions,
  RowSel,
  RuleSpec,
  RunSelector,
  Scalar,
  SourceId,
  SourceRow,
  SourceVersion,
} from '../contract';
import { isValidColumnName, parseNodeId } from '../ids';
import { MAX_ABS, MAX_CATALOG_EDGES, MAX_CHANGES_PER_EPOCH, MAX_COLUMNS, MAX_EPOCHS, MAX_REASONS, MAX_SELECTORS, MAX_SOURCE_ROWS_EXPERIMENTAL, MAX_STRING, MAX_TIME } from '../limits';
import type { ConfigParseResult } from '../types';
import { PROCESS_IDS } from './specs';

type Obj = Readonly<Record<string, unknown>>;
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const UINT32_MAX = 4_294_967_295;

function isObj(v: unknown): v is Obj {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
}

class Ctx {
  readonly reasons: string[] = [];
  readonly adjustments: string[] = [];
  negZero = 0;
  fail(path: string, msg: string): void {
    if (this.reasons.length < MAX_REASONS) this.reasons.push(`${path}: ${msg}`);
  }
  get full(): boolean {
    return this.reasons.length >= MAX_REASONS;
  }
}

const FAIL: unique symbol = Symbol('fail');
type Parsed<T> = T | typeof FAIL;

function safeInt(c: Ctx, v: unknown, path: string, lo: number, hi: number): Parsed<number> {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) {
    c.fail(path, 'se esperaba un entero seguro');
    return FAIL;
  }
  if (v < lo || v > hi) {
    c.fail(path, `fuera del rango admitido [${lo}, ${hi}]`);
    return FAIL;
  }
  return v === 0 ? 0 : v;
}

function str(c: Ctx, v: unknown, path: string): Parsed<string> {
  if (typeof v !== 'string') {
    c.fail(path, 'se esperaba texto');
    return FAIL;
  }
  if (v.length > MAX_STRING) {
    c.fail(path, `texto demasiado largo (máximo ${MAX_STRING})`);
    return FAIL;
  }
  return v;
}

function colName(c: Ctx, v: unknown, path: string): Parsed<string> {
  if (!isValidColumnName(v) || FORBIDDEN_KEYS.has(v)) {
    c.fail(path, 'nombre de columna no válido');
    return FAIL;
  }
  return v;
}

function scalar(c: Ctx, v: unknown, path: string): Parsed<Scalar> {
  if (v === null) return null;
  if (typeof v === 'string') return str(c, v, path);
  if (typeof v === 'number') {
    if (Object.is(v, -0)) c.negZero++;
    return safeInt(c, v, path, -MAX_ABS, MAX_ABS);
  }
  c.fail(path, 'valor de celda no admitido (se esperaba texto, entero o null)');
  return FAIL;
}

function arr(c: Ctx, v: unknown, path: string, max: number): Parsed<readonly unknown[]> {
  if (!Array.isArray(v)) {
    c.fail(path, 'se esperaba una lista');
    return FAIL;
  }
  if (v.length > max) {
    c.fail(path, `demasiados elementos (máximo ${max})`);
    return FAIL;
  }
  return v;
}

function rowSel(c: Ctx, v: unknown, path: string): Parsed<RowSel> {
  if (!isObj(v)) {
    c.fail(path, 'se esperaba un selector de fila');
    return FAIL;
  }
  const key = str(c, v.key, `${path}.key`);
  if (key === FAIL) return FAIL;
  if (key.length === 0 || key.includes('#')) {
    c.fail(path, 'la clave del selector no puede ser vacía ni contener «#»');
    return FAIL;
  }
  if (v.occurrence === undefined) return { key };
  const occ = safeInt(c, v.occurrence, `${path}.occurrence`, 1, MAX_SOURCE_ROWS_EXPERIMENTAL * 2);
  return occ === FAIL ? FAIL : { key, occurrence: occ };
}

function sourceId(c: Ctx, v: unknown, path: string): Parsed<SourceId> {
  if (typeof v === 'string' && (SOURCE_IDS as readonly string[]).includes(v)) return v as SourceId;
  c.fail(path, 'fuente desconocida');
  return FAIL;
}

function rule(c: Ctx, v: unknown, path: string): Parsed<RuleSpec> {
  if (!isObj(v)) {
    c.fail(path, 'se esperaba una regla');
    return FAIL;
  }
  if (v.id !== 'importe-positivo') {
    c.fail(`${path}.id`, 'identificador de regla desconocido');
    return FAIL;
  }
  const version = safeInt(c, v.version, `${path}.version`, 1, 1_000_000);
  const column = colName(c, v.column, `${path}.column`);
  const min = safeInt(c, v.min, `${path}.min`, -MAX_ABS, MAX_ABS);
  if (typeof v.inclusive !== 'boolean') c.fail(`${path}.inclusive`, 'se esperaba un booleano');
  if (version === FAIL || column === FAIL || min === FAIL || typeof v.inclusive !== 'boolean') return FAIL;
  return { id: 'importe-positivo', version, column, min, inclusive: v.inclusive };
}

function change(c: Ctx, v: unknown, path: string): Parsed<Change> {
  if (!isObj(v)) {
    c.fail(path, 'se esperaba un cambio');
    return FAIL;
  }
  const kind = v.kind;
  if (typeof kind !== 'string' || !(CHANGE_KINDS as readonly string[]).includes(kind)) {
    c.fail(`${path}.kind`, 'tipo de cambio desconocido');
    return FAIL;
  }
  if (kind === 'set-rule') {
    const r = rule(c, v.rule, `${path}.rule`);
    return r === FAIL ? FAIL : { kind, rule: r };
  }
  const source = sourceId(c, v.source, `${path}.source`);
  if (source === FAIL) return FAIL;
  switch (kind) {
    case 'drop-source':
      return { kind, source };
    case 'rename-column': {
      const from = colName(c, v.from, `${path}.from`);
      const to = colName(c, v.to, `${path}.to`);
      if (from === FAIL || to === FAIL) return FAIL;
      if (from === to) {
        c.fail(path, 'el renombre no cambia el nombre');
        return FAIL;
      }
      return { kind, source, from, to };
    }
    case 'delete-row': {
      const row = rowSel(c, v.row, `${path}.row`);
      return row === FAIL ? FAIL : { kind, source, row };
    }
    case 'set-cell': {
      const row = rowSel(c, v.row, `${path}.row`);
      const column = colName(c, v.column, `${path}.column`);
      const value = scalar(c, v.value, `${path}.value`);
      return row === FAIL || column === FAIL || value === FAIL ? FAIL : { kind, source, row, column, value };
    }
    case 'duplicate-row': {
      const row = rowSel(c, v.row, `${path}.row`);
      if (row === FAIL) return FAIL;
      if (v.override === undefined) return { kind, source, row };
      if (!isObj(v.override)) {
        c.fail(`${path}.override`, 'se esperaba un objeto');
        return FAIL;
      }
      const keys = Object.keys(v.override);
      if (keys.length > MAX_COLUMNS) {
        c.fail(`${path}.override`, 'demasiadas columnas');
        return FAIL;
      }
      const override: Record<string, Scalar> = {};
      let ok = true;
      for (const k of keys) {
        const name = colName(c, k, `${path}.override`);
        const val = scalar(c, v.override[k], `${path}.override.${name === FAIL ? '?' : name}`);
        if (name === FAIL || val === FAIL) ok = false;
        else override[name] = val;
      }
      return ok ? { kind, source, row, override } : FAIL;
    }
    default:
      c.fail(`${path}.kind`, 'tipo de cambio desconocido');
      return FAIL;
  }
}

function sourceVersion(c: Ctx, v: unknown, path: string): Parsed<SourceVersion> {
  if (!isObj(v)) {
    c.fail(path, 'se esperaba una versión de fuente');
    return FAIL;
  }
  const version = safeInt(c, v.version, `${path}.version`, 1, 1_000_000);
  const loadedAt = safeInt(c, v.loadedAt, `${path}.loadedAt`, 0, MAX_TIME);
  const rawSchema = arr(c, v.schema, `${path}.schema`, MAX_COLUMNS);
  const rawRows = arr(c, v.rows, `${path}.rows`, MAX_SOURCE_ROWS_EXPERIMENTAL);
  if (version === FAIL || loadedAt === FAIL || rawSchema === FAIL || rawRows === FAIL) return FAIL;
  const schema: string[] = [];
  let ok = true;
  rawSchema.forEach((x, i) => {
    const n = colName(c, x, `${path}.schema[${i}]`);
    if (n === FAIL) ok = false;
    else if (schema.includes(n)) {
      c.fail(`${path}.schema[${i}]`, 'columna repetida');
      ok = false;
    } else schema.push(n);
  });
  if (schema.length === 0) {
    c.fail(`${path}.schema`, 'el esquema no puede ser vacío');
    ok = false;
  }
  if (!ok) return FAIL;
  const allowed = new Set(schema);
  const rows: SourceRow[] = [];
  for (let i = 0; i < rawRows.length && !c.full; i++) {
    const r = rawRows[i];
    if (!isObj(r)) {
      c.fail(`${path}.rows[${i}]`, 'se esperaba una fila (objeto)');
      ok = false;
      continue;
    }
    const keys = Object.keys(r);
    if (keys.length > MAX_COLUMNS) {
      c.fail(`${path}.rows[${i}]`, 'demasiadas columnas');
      ok = false;
      continue;
    }
    const out: Record<string, Scalar> = {};
    for (const k of keys) {
      if (!allowed.has(k)) {
        c.fail(`${path}.rows[${i}]`, 'la fila tiene una columna que no está en el esquema');
        ok = false;
        break;
      }
      const val = scalar(c, r[k], `${path}.rows[${i}].${k}`);
      if (val === FAIL) {
        ok = false;
        break;
      }
      out[k] = val;
    }
    rows.push(out);
  }
  return ok ? { version, loadedAt, schema, rows } : FAIL;
}

function catalogSpecs(c: Ctx, v: unknown, path: string): Parsed<readonly CatalogEdgeSpec[]> {
  const list = arr(c, v, path, MAX_CATALOG_EDGES);
  if (list === FAIL) return FAIL;
  const out: CatalogEdgeSpec[] = [];
  let ok = true;
  list.forEach((x, i) => {
    const at = `${path}[${i}]`;
    if (!isObj(x)) {
      c.fail(at, 'se esperaba una arista de catálogo');
      ok = false;
      return;
    }
    const from = str(c, x.from, `${at}.from`);
    const to = str(c, x.to, `${at}.to`);
    const level = x.level;
    const kind = x.kind;
    const role = x.role;
    if (from === FAIL || to === FAIL) {
      ok = false;
      return;
    }
    if (parseNodeId(from) === null || parseNodeId(to) === null) {
      c.fail(at, 'extremo de arista no canónico');
      ok = false;
      return;
    }
    if (level !== 'table' && level !== 'column') {
      c.fail(`${at}.level`, 'nivel desconocido');
      ok = false;
      return;
    }
    if (!isEdgeKind(kind) || kind === 'execution' || kind === 'informative') {
      c.fail(`${at}.kind`, 'tipo de arista no declarable en el catálogo');
      ok = false;
      return;
    }
    if (!isRoleValidForKind(kind, role)) {
      c.fail(`${at}.role`, 'rol no válido para el tipo de arista');
      ok = false;
      return;
    }
    out.push({ from, to, level, kind: kind as CatalogEdgeSpec['kind'], role });
  });
  return ok ? out : FAIL;
}

function selectors(c: Ctx, v: unknown, path: string, maxEpoch: number): Parsed<readonly RunSelector[]> {
  const list = arr(c, v, path, MAX_SELECTORS);
  if (list === FAIL) return FAIL;
  const out: RunSelector[] = [];
  let ok = true;
  list.forEach((x, i) => {
    const s = parseSelector(c, x, `${path}[${i}]`, maxEpoch);
    if (s === FAIL) ok = false;
    else out.push(s);
  });
  return ok ? out : FAIL;
}
function parseSelector(c: Ctx, x: unknown, at: string, maxEpoch: number): Parsed<RunSelector & { kind?: EdgeKind }> {
  if (!isObj(x)) {
    c.fail(at, 'se esperaba un selector de ejecución');
    return FAIL;
  }
  const pid = x.processId;
  if (typeof pid !== 'string' || !(PROCESS_IDS as readonly string[]).includes(pid)) {
    c.fail(`${at}.processId`, 'proceso desconocido');
    return FAIL;
  }
  const epoch = safeInt(c, x.epoch, `${at}.epoch`, 0, maxEpoch);
  return epoch === FAIL ? FAIL : { processId: pid, epoch };
}

function options(c: Ctx, v: unknown, maxEpoch: number): Parsed<PipelineOptions> {
  const defaults: PipelineOptions = {
    dedupePolicy: 'keep-first',
    dimensionDedupe: false,
    catalog: { extra: [], remove: [] },
    evidenceLoss: [],
    emissionGaps: [],
    restrictedToGold: false,
    inference: false,
  };
  if (v === undefined) {
    c.adjustments.push('options omitido: se usan los valores por omisión (keep-first, sin variantes, sin pérdidas)');
    return defaults;
  }
  if (!isObj(v)) {
    c.fail('$.options', 'se esperaba un objeto');
    return FAIL;
  }
  let ok = true;
  const take = <T>(key: string, parse: (x: unknown) => Parsed<T>, fallback: T): T => {
    if (v[key] === undefined) {
      c.adjustments.push(`options.${key} omitido: se usa el valor por omisión`);
      return fallback;
    }
    const r = parse(v[key]);
    if (r === FAIL) {
      ok = false;
      return fallback;
    }
    return r;
  };
  const dedupePolicy = take<DedupePolicy>(
    'dedupePolicy',
    (x) => {
      if (typeof x === 'string' && (DEDUPE_POLICIES as readonly string[]).includes(x)) return x as DedupePolicy;
      c.fail('$.options.dedupePolicy', 'política de deduplicación desconocida');
      return FAIL;
    },
    'keep-first',
  );
  const bool = (key: string): boolean =>
    take<boolean>(
      key,
      (x) => {
        if (typeof x === 'boolean') return x;
        c.fail(`$.options.${key}`, 'se esperaba un booleano');
        return FAIL;
      },
      false,
    );
  const dimensionDedupe = bool('dimensionDedupe');
  const inference = bool('inference');
  const restrictedToGold = bool('restrictedToGold');
  let extra: readonly CatalogEdgeSpec[] = [];
  let remove: readonly CatalogEdgeSpec[] = [];
  if (v.catalog === undefined) c.adjustments.push('options.catalog omitido: catálogo sin deriva');
  else if (!isObj(v.catalog)) {
    c.fail('$.options.catalog', 'se esperaba un objeto');
    ok = false;
  } else {
    const e = v.catalog.extra === undefined ? [] : catalogSpecs(c, v.catalog.extra, '$.options.catalog.extra');
    const r = v.catalog.remove === undefined ? [] : catalogSpecs(c, v.catalog.remove, '$.options.catalog.remove');
    if (e === FAIL || r === FAIL) ok = false;
    else {
      extra = e;
      remove = r;
    }
  }
  const evidenceLoss = take<readonly RunSelector[]>('evidenceLoss', (x) => selectors(c, x, '$.options.evidenceLoss', maxEpoch), []);
  let emissionGaps: readonly EmissionGap[] = [];
  if (v.emissionGaps === undefined) c.adjustments.push('options.emissionGaps omitido: sin brechas de emisión');
  else {
    const list = arr(c, v.emissionGaps, '$.options.emissionGaps', MAX_SELECTORS);
    if (list === FAIL) ok = false;
    else {
      const out: EmissionGap[] = [];
      list.forEach((x, i) => {
        const at = `$.options.emissionGaps[${i}]`;
        const s = parseSelector(c, x, at, maxEpoch);
        const kind = isObj(x) ? x.kind : undefined;
        if (s === FAIL) ok = false;
        else if (!isEdgeKind(kind) || !(EDGE_KINDS as readonly string[]).includes(kind)) {
          c.fail(`${at}.kind`, 'tipo de arista desconocido');
          ok = false;
        } else out.push({ processId: s.processId, epoch: s.epoch, kind });
      });
      emissionGaps = out;
    }
  }
  return ok ? { dedupePolicy, dimensionDedupe, catalog: { extra, remove }, evidenceLoss, emissionGaps, restrictedToGold, inference } : FAIL;
}

function epochs(c: Ctx, v: unknown, floor: number): Parsed<readonly Epoch[]> {
  const list = arr(c, v, '$.epochs', MAX_EPOCHS);
  if (list === FAIL) return FAIL;
  const out: Epoch[] = [];
  let ok = true;
  let prev = floor;
  list.forEach((x, i) => {
    const at = `$.epochs[${i}]`;
    if (!isObj(x)) {
      c.fail(at, 'se esperaba una época');
      ok = false;
      return;
    }
    const label = str(c, x.label, `${at}.label`);
    const when = safeInt(c, x.at, `${at}.at`, 0, MAX_TIME);
    const rawChanges = arr(c, x.changes, `${at}.changes`, MAX_CHANGES_PER_EPOCH);
    if (typeof x.reprocess !== 'boolean') c.fail(`${at}.reprocess`, 'se esperaba un booleano');
    if (label === FAIL || when === FAIL || rawChanges === FAIL || typeof x.reprocess !== 'boolean') {
      ok = false;
      return;
    }
    if (when <= prev) {
      c.fail(`${at}.at`, 'el instante debe ser estrictamente posterior al de la época anterior y a la carga de las fuentes');
      ok = false;
    }
    prev = when;
    const changes: Change[] = [];
    rawChanges.forEach((ch, j) => {
      const p = change(c, ch, `${at}.changes[${j}]`);
      if (p === FAIL) ok = false;
      else changes.push(p);
    });
    out.push({ label, at: when, changes, reprocess: x.reprocess });
  });
  return ok ? out : FAIL;
}

const KNOWN_ROOT: ReadonlySet<string> = new Set(['schemaVersion', 'seed', 'sources', 'rule', 'epochs', 'options']);

function parse(input: unknown): ConfigParseResult {
  const c = new Ctx();
  if (!isObj(input)) return { ok: false, reasons: ['$: se esperaba un objeto de configuración'] };
  if (input.schemaVersion !== 1) c.fail('$.schemaVersion', 'versión de esquema no soportada (se esperaba 1)');
  let seed: Parsed<number> = FAIL;
  if (typeof input.seed !== 'number' || !Number.isSafeInteger(input.seed)) c.fail('$.seed', 'se esperaba un entero');
  else if (input.seed < 0 || input.seed > UINT32_MAX) {
    seed = input.seed < 0 ? 0 : UINT32_MAX;
    c.adjustments.push(`seed fuera de [0, ${UINT32_MAX}]: se ajusta al extremo del rango`);
  } else seed = input.seed === 0 ? 0 : input.seed;
  const sources = isObj(input.sources) ? input.sources : undefined;
  if (!sources) c.fail('$.sources', 'se esperaba un objeto con `ventas` y `clientes`');
  const ventas = sources ? sourceVersion(c, sources.ventas, '$.sources.ventas') : FAIL;
  const clientes = sources ? sourceVersion(c, sources.clientes, '$.sources.clientes') : FAIL;
  const r = rule(c, input.rule, '$.rule');
  const floor = Math.max(ventas === FAIL ? 0 : ventas.loadedAt, clientes === FAIL ? 0 : clientes.loadedAt);
  const eps = epochs(c, input.epochs === undefined ? [] : input.epochs, floor);
  if (input.epochs === undefined) c.adjustments.push('epochs omitido: sin épocas posteriores a la base');
  const opts = options(c, input.options, eps === FAIL ? MAX_EPOCHS : eps.length);
  if (input.schemaVersion !== 1 || seed === FAIL || ventas === FAIL || clientes === FAIL || r === FAIL || eps === FAIL || opts === FAIL || c.reasons.length > 0) {
    return { ok: false, reasons: c.reasons.length > 0 ? c.reasons : ['$: configuración no válida'] };
  }
  const unknown = Object.keys(input).filter((k) => !KNOWN_ROOT.has(k)).length;
  if (unknown > 0) c.adjustments.push(`${unknown} clave(s) desconocida(s) en la raíz ignorada(s)`);
  if (c.negZero > 0) c.adjustments.push(`${c.negZero} valor(es) −0 normalizado(s) a 0`);
  const config: PipelineConfig = { schemaVersion: 1, seed, sources: { ventas, clientes }, rule: r, epochs: eps, options: opts };
  return { ok: true, config, adjustments: c.adjustments };
}

/** Nunca lanza: una entrada que provoque una excepción (getters hostiles, proxies) se rechaza como ilegible. */
export function parsePipelineConfig(input: unknown): ConfigParseResult {
  try {
    return parse(input);
  } catch {
    return { ok: false, reasons: ['$: la entrada no se pudo leer (propiedades hostiles)'] };
  }
}
