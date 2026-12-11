/**
 * Laboratorio (capítulo 16), parte pura y sin React: parámetros, generador sintético determinista, ejecución con el motor y con el
 * oráculo, contraste y estimador de coste.
 *
 *  - El generador usa `createRng` (nunca `Math.random` ni el reloj): misma semilla, mismo mundo y mismas solicitudes.
 *  - Motor y oráculo reciben el MISMO mundo y los MISMOS eventos; el contraste compara resultado, razones, entrega, población,
 *    unidades y cuarentena. Un desacuerdo se informa (`Discrepancy`), nunca se oculta.
 *  - Las entradas externas se validan con funciones que nunca lanzan: devuelven el motivo (§6).
 *  - Todo es sintético y ficticio: ningún dato corresponde a una persona real.
 */
import { createRng, deriveSeed, type Rng } from '../../../shared/random/rng';
import {
  ASSETS, ASSET_LIST, CONSUMERS, DIFF_HISTORY, HOLDS, POLICIES, TABLES, EXPERIMENTAL_MAX_REQUESTS, EXPERIMENTAL_MAX_SUBJECTS, INCIDENT_CACHE_TTL,
  LAB_CACHE_TTL_MAX, LAB_DIFF_WINDOW_MAX, LAB_K_MAX, LAB_K_MIN, LAB_MAX_CITIES, LAB_MAX_SALES_PER_SUBJECT, LAB_MIN_RULES, LAB_MIN_SUBJECTS,
  LAB_REJECT_MS, LAB_WARN_MS, OFFICIAL_MAX_RULES, PEPS, POLICY_V1, PURPOSES, SEED_MAX, SUBJECTS, SUBJECT_LIST, runScenario,
  type Asset, type Base, type LabParams, type LegalHold, type PolicySet, type QueryShape, type Request, type RetentionRule, type Row, type RunResult,
  type ScenarioEvent, type Subject, type Table,
} from '../domain';
import { oracleRun, type OracleBase, type OracleRun } from '../domain/reference';
import { canonicalStringify } from '../domain/util/canonical';
import { eventsOf, type ChapterScript } from './script';

// ── Parámetros ───────────────────────────────────────────────────────────────────────────────────────────────────────

export type { LabParams };

/** Parámetros por defecto: un laboratorio pequeño que se ejecuta de forma instantánea. */
export const LAB_DEFAULTS: LabParams = Object.freeze({
  seed: 20_261_211, dataSubjects: 100, requests: 150, rules: 24, cities: 4, salesPerSubjectMax: 3, k: 3,
  differencing: false, differencingWindow: 30, pepCacheTtl: INCIDENT_CACHE_TTL, legalHold: true,
});

/** Rango entero de cada parámetro numérico del dominio (`limits.ts`). El tope de capacidad que ofrece la interfaz es otro: `LAB_UI_CAPACITY`. */
export const LAB_RANGE = Object.freeze({
  seed: [0, SEED_MAX], dataSubjects: [LAB_MIN_SUBJECTS, EXPERIMENTAL_MAX_SUBJECTS], requests: [1, EXPERIMENTAL_MAX_REQUESTS], rules: [LAB_MIN_RULES, OFFICIAL_MAX_RULES],
  cities: [2, LAB_MAX_CITIES], salesPerSubjectMax: [1, LAB_MAX_SALES_PER_SUBJECT], k: [LAB_K_MIN, LAB_K_MAX], differencingWindow: [1, LAB_DIFF_WINDOW_MAX], pepCacheTtl: [0, LAB_CACHE_TTL_MAX],
} as const);

export type LabNumericKey = keyof typeof LAB_RANGE;
export type LabValidation = { readonly ok: true; readonly params: LabParams } | { readonly ok: false; readonly field: keyof LabParams | null; readonly error: string };

const FIELD_LABEL: Readonly<Record<keyof LabParams, string>> = {
  seed: 'semilla', dataSubjects: 'titulares', requests: 'solicitudes', rules: 'reglas', cities: 'ciudades', salesPerSubjectMax: 'ventas por titular', k: 'umbral k',
  differencing: 'control de diferenciación', differencingWindow: 'ventana de diferenciación', pepCacheTtl: 'TTL de la caché del PEP', legalHold: 'conservación justificada',
};
export const labFieldLabel = (k: keyof LabParams): string => FIELD_LABEL[k];

/**
 * Valida una entrada externa (formulario o enlace): nunca lanza. Un campo ausente toma su valor por defecto; uno presente debe ser entero
 * dentro de su rango (o booleano), si no se rechaza con el motivo. No aplica el tope de la interfaz: eso lo decide `labOffer`.
 */
export function validateLab(input: unknown): LabValidation {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return { ok: false, field: null, error: 'los parámetros del laboratorio deben ser un objeto' };
  const src = input as Record<string, unknown>;
  const out: Record<string, number | boolean> = { ...LAB_DEFAULTS };
  for (const key of Object.keys(LAB_RANGE) as LabNumericKey[]) {
    if (!Object.hasOwn(src, key) || src[key] === undefined) continue;
    const v = src[key];
    const [lo, hi] = LAB_RANGE[key];
    if (typeof v !== 'number' || !Number.isInteger(v)) return { ok: false, field: key, error: `${FIELD_LABEL[key]}: debe ser un entero` };
    if (v < lo || v > hi) return { ok: false, field: key, error: `${FIELD_LABEL[key]}: debe estar entre ${lo} y ${hi}` };
    out[key] = v;
  }
  for (const key of ['differencing', 'legalHold'] as const) {
    if (!Object.hasOwn(src, key) || src[key] === undefined) continue;
    if (typeof src[key] !== 'boolean') return { ok: false, field: key, error: `${FIELD_LABEL[key]}: debe ser verdadero o falso` };
    out[key] = src[key] as boolean;
  }
  return { ok: true, params: Object.freeze(out as unknown as LabParams) };
}

// ── Mundo sintético ──────────────────────────────────────────────────────────────────────────────────────────────────

const CITY_POOL: readonly string[] = ['Bogotá', 'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Manizales', 'Cúcuta', 'Santa Marta', 'Ibagué', 'Villavicencio'];
const AGES: readonly string[] = ['18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
const SEGMENTS: readonly string[] = ['empresa', 'pyme', 'persona'];
const CHANNELS: readonly string[] = ['web', 'tienda', 'app'];

const pad = (n: number, width: number): string => String(n).padStart(width, '0');
/** Identificador de titular sintético: `S` + número (nunca con la forma de los literales de las pruebas de fuga). */
export const labSubjectId = (i: number): string => `S${pad(i, 5)}`;
/** Documento sintético de 9 caracteres (como los del escenario canónico): la máscara `ultimos-4` del motor y la del oráculo coinciden en esa longitud. */
const labDocument = (i: number): string => `8${pad(i, 8)}`;

export interface LabWorld {
  readonly base: Partial<Base>;
  readonly oracle: OracleBase;
  /** Reglas del conjunto (para el estimador y para mostrarlas). */
  readonly ruleCount: number;
  readonly cities: readonly string[];
}

function goldByCity(clientes: readonly Row[], ventas: readonly Row[]): Row[] {
  const cityOf = new Map<string, string>();
  const order: string[] = [];
  const agg = new Map<string, { holders: Set<string>; n: number; total: number }>();
  for (const c of clientes) {
    const city = String(c.ciudad);
    cityOf.set(String(c.cliente), city);
    if (!agg.has(city)) { order.push(city); agg.set(city, { holders: new Set(), n: 0, total: 0 }); }
  }
  for (const v of ventas) {
    const a = agg.get(cityOf.get(String(v.cliente)) ?? '');
    if (!a) continue;
    a.holders.add(String(v.cliente));
    a.n += 1;
    a.total += Number(v.importe);
  }
  return order.map((city) => { const a = agg.get(city)!; return { ciudad: city, n_clientes: a.holders.size, n_ventas: a.n, total: a.total }; });
}

/** Datos sintéticos: `dataSubjects` titulares con ciudad, edad y segmento, y de 1 a `salesPerSubjectMax` ventas cada uno. */
export function labTables(p: LabParams, rng: Rng = createRng(deriveSeed(p.seed, 1))): readonly Table[] {
  const cities = CITY_POOL.slice(0, p.cities);
  const clientes: Row[] = [];
  const ventas: Row[] = [];
  let txn = 0;
  for (let i = 1; i <= p.dataSubjects; i++) {
    const id = labSubjectId(i);
    clientes.push({
      cliente: id, nombre: `Persona ${pad(i, 5)}`, documento: labDocument(i), correo: `p${pad(i, 5)}@correo.test`, ciudad: rng.pick(cities), rango_edad: rng.pick(AGES),
      segmento: rng.pick(SEGMENTS), consentimiento_marketing: rng.random() < 0.6,
    });
    const n = rng.int(1, p.salesPerSubjectMax);
    for (let j = 0; j < n; j++) { txn += 1; ventas.push({ txn: `V${pad(txn, 7)}`, cliente: id, fecha: `2026-11-${pad(rng.int(1, 28), 2)}`, importe: rng.int(10, 100) * 5_000, canal: rng.pick(CHANNELS) }); }
  }
  const segmentos: Row[] = clientes.map((c, i) => ({ cliente_seudonimo: `Z${pad(i + 1, 5)}`, segmento: c.segmento, puntaje: 40 + (i * 7) % 60 }));
  return [
    { asset: ASSETS.crmClientes, rows: clientes }, { asset: ASSETS.ventas, rows: ventas },
    { asset: ASSETS.bronzeClientes, rows: clientes }, { asset: ASSETS.bronzeVentas, rows: ventas },
    { asset: ASSETS.silverClientes, rows: clientes }, { asset: ASSETS.silverVentas, rows: ventas },
    { asset: ASSETS.goldVentasCiudad, rows: goldByCity(clientes, ventas) }, { asset: ASSETS.goldSegmentos, rows: segmentos },
  ];
}

/** Orden en que se conservan las reglas canónicas cuando el laboratorio pide menos reglas que las 19 de la política (las demás se descartan). */
const RULE_PRIORITY: readonly string[] = [
  'P-ANA-AGG', 'P-CAT-GOLD', 'D-FINALIDAD', 'D-USO-INDIRECTO', 'D-SOD', 'P-OWNER-APPROVE', 'P-AUD', 'P-SCI', 'P-ANA-AGG-SILVER', 'P-MKT', 'D-GOLD-RESTRINGIDO', 'P-CAT-REST',
  'P-EXPORT-AGG', 'P-ANA-VENTAS', 'P-ENG-TEMP', 'P-PUBLISH-GOLD', 'P-CUS', 'P-SUPRESION', 'D-HOLD',
];

/** Plantillas de las reglas sintéticas de relleno: objetivo real pero condición falsa para quien la cumple (ficticias, sin efecto en la decisión). */
const PADDING_TARGETS: readonly { readonly role: 'analyst' | 'auditor' | 'scientist' | 'marketing' | 'engineer'; readonly operation: 'read-aggregate' | 'read' | 'export' | 'catalog-view'; readonly asset: string; readonly purpose: (typeof PURPOSES)[number] }[] = [
  { role: 'analyst', operation: 'read-aggregate', asset: 'gold.ventas_ciudad', purpose: 'analisis-comercial' },
  { role: 'analyst', operation: 'read-aggregate', asset: 'silver.ventas', purpose: 'analisis-comercial' },
  { role: 'auditor', operation: 'read', asset: 'silver.clientes', purpose: 'auditoria-cumplimiento' },
  { role: 'scientist', operation: 'read', asset: 'silver.clientes', purpose: 'modelado-analitico' },
  { role: 'marketing', operation: 'read', asset: 'silver.clientes', purpose: 'marketing-directo' },
  { role: 'engineer', operation: 'catalog-view', asset: 'gold.segmentos_modelo', purpose: 'operacion-plataforma' },
];

/** Política del laboratorio: la v1 canónica (ficticia) con el umbral `k`, recortada o completada hasta `rules` reglas. */
export function labPolicy(p: LabParams): PolicySet {
  const canonical = POLICY_V1.rules.map((r) => (r.effect === 'permit' ? { ...r, obligations: r.obligations.map((o) => (o.kind === 'suppress-small-groups' ? { ...o, k: p.k } : o)) } : r));
  let rules = canonical;
  if (p.rules < canonical.length) {
    const keep = new Set(RULE_PRIORITY.slice(0, p.rules));
    rules = canonical.filter((r) => keep.has(r.id));
  } else {
    const extra = Array.from({ length: p.rules - canonical.length }, (_, i) => {
      const t = PADDING_TARGETS[i % PADDING_TARGETS.length];
      return {
        id: `P-LAB-${pad(i + 1, 2)}`, description: 'Regla sintética de relleno del laboratorio (ficticia): no concede nada, solo añade una condición que se evalúa.', effect: 'permit' as const, structural: false, exceptionable: false,
        target: { roles: [t.role], operations: [t.operation], resources: [{ assets: [t.asset], columns: '*' as const }], purposes: [t.purpose] },
        condition: { kind: 'attr-eq' as const, attr: 'vinculo' as const, value: `externo-${i + 1}` }, obligations: [],
      };
    });
    rules = [...canonical, ...extra];
  }
  return { version: 'v1', validFrom: 0, rules, differencing: { enabled: p.differencing, windowTicks: p.differencingWindow, maxHistory: DIFF_HISTORY } };
}

/** Mundo completo del laboratorio para el motor y para el oráculo: la misma instancia de datos, activos, sujetos y política. */
export function labWorld(p: LabParams): LabWorld {
  const tables = labTables(p);
  const policy = labPolicy(p);
  const holds: readonly LegalHold[] = p.legalHold ? [{ id: 'H-LAB', assets: [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas], dataSubjects: [labSubjectId(1)], from: 0, reason: 'Conservación sintética del laboratorio (ficticia)' }] : [];
  const retention: readonly RetentionRule[] = [{ id: 'RET-CLIENTES', assets: [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes], ticksAfterExit: 1_825 }];
  const subjects: readonly Subject[] = SUBJECT_LIST;
  const assets: readonly Asset[] = ASSET_LIST;
  return {
    base: { subjects, assets, tables, policies: [policy], holds, retention, consumers: CONSUMERS },
    oracle: { subjects, assets, tables, policies: [policy], holds, consumers: CONSUMERS },
    ruleCount: policy.rules.length, cities: CITY_POOL.slice(0, p.cities),
  };
}

// ── Solicitudes sintéticas ───────────────────────────────────────────────────────────────────────────────────────────

const SV = ASSETS.silverVentas;
const SC = ASSETS.silverClientes;
const ref = (asset: string, column: string) => ({ asset, column });
const CLIENT_COLUMNS = ['cliente', 'nombre', 'documento', 'correo', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing'];
const SUBJECT_IDS = SUBJECT_LIST.map((s) => s.id);
const READERS: readonly (readonly [string, (typeof PURPOSES)[number]])[] = [
  [SUBJECTS.analyst, 'analisis-comercial'], [SUBJECTS.auditor, 'auditoria-cumplimiento'], [SUBJECTS.scientist, 'modelado-analitico'], [SUBJECTS.marketing, 'marketing-directo'],
  [SUBJECTS.analyst, 'marketing-directo'], [SUBJECTS.engineer, 'operacion-plataforma'], [SUBJECTS.custodian, 'operacion-plataforma'],
];

function silverAggregate(groupBy: ReturnType<typeof ref>[], predicates: QueryShape['predicates'], joinOnDocument = false): QueryShape {
  return {
    source: [SV, SC], projection: groupBy, predicates, join: { left: ref(SV, 'cliente'), right: ref(SC, joinOnDocument ? 'documento' : 'cliente') },
    aggregate: { groupBy, measures: [{ fn: 'count-distinct', col: ref(SV, 'cliente'), as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] },
  };
}

/**
 * Solicitudes del laboratorio. Mezcla fija de plantillas (agregado de Gold, agregado de Silver con filtro por ciudad, lecturas acotadas,
 * catálogo, publicación, aprobación, exportación derivada, supresión y sondas de uso indirecto), con sujetos y finalidades que a veces no
 * encajan: así salen permisos, denegaciones y obligaciones. Las lecturas de clientes se acotan por titular para que el lote no entregue
 * millones de celdas.
 */
export function labEvents(p: LabParams): ScenarioEvent[] {
  const rng = createRng(deriveSeed(p.seed, 2));
  const cities = CITY_POOL.slice(0, p.cities);
  const events: ScenarioEvent[] = [];
  const decided: string[] = [];
  const perTick = 5;
  for (let i = 0; i < p.requests; i++) {
    const t = 1 + Math.floor(i / perTick);
    const seq = i % perTick;
    const id = `L${i + 1}`;
    const base = { id, t, seq, pep: PEPS.app as string };
    const roll = rng.int(0, 99);
    let request: Request;
    if (roll < 22) {
      const [subject, purpose] = rng.int(0, 9) === 0 ? [SUBJECTS.analystNoArea, 'analisis-comercial' as const] : rng.int(0, 5) === 0 ? [SUBJECTS.analyst, 'marketing-directo' as const] : [SUBJECTS.analyst, 'analisis-comercial' as const];
      request = { ...base, subject, purpose, operation: 'read-aggregate', shape: { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] } };
      decided.push(id);
    } else if (roll < 40) {
      const group = rng.int(0, 2) === 0 ? [] : [ref(SC, 'ciudad')];
      const preds = rng.int(0, 1) === 0 ? [] : [{ col: ref(SC, 'ciudad'), op: rng.pick(['eq', 'neq'] as const), value: rng.pick(cities) }];
      request = { ...base, subject: SUBJECTS.analyst, purpose: 'analisis-comercial', operation: 'read-aggregate', shape: silverAggregate(group, preds) };
    } else if (roll < 62) {
      const [subject, purpose] = rng.pick(READERS);
      const columns = rng.shuffle(CLIENT_COLUMNS).slice(0, rng.int(1, 4)).map((c) => ref(SC, c));
      const ids = Array.from({ length: rng.int(2, 8) }, () => labSubjectId(rng.int(1, p.dataSubjects)));
      request = { ...base, subject, purpose, operation: 'read', shape: { source: [SC], projection: rng.int(0, 7) === 0 ? 'all' : columns, predicates: [{ col: ref(SC, 'cliente'), op: 'in', value: ids }], ...(rng.int(0, 5) === 0 ? { sort: [ref(SC, 'correo')] } : {}) } };
    } else if (roll < 70) {
      request = { ...base, subject: rng.pick(SUBJECT_IDS), purpose: null, operation: 'catalog-view', asset: rng.pick(ASSET_LIST).id };
    } else if (roll < 76) {
      request = { ...base, subject: rng.int(0, 3) === 0 ? SUBJECTS.analyst : SUBJECTS.engineer, purpose: 'operacion-plataforma', operation: 'publish', from: rng.int(0, 4) === 0 ? SC : SV, columns: rng.int(0, 4) === 0 ? ['correo'] : ['cliente', 'importe'], to: ASSETS.goldVentasCiudad };
    } else if (roll < 82) {
      const approver = rng.int(0, 3) === 0 ? SUBJECTS.steward : SUBJECTS.owner;
      request = {
        ...base, subject: approver, purpose: null, operation: 'grant-approve',
        target: { kind: 'grant', draft: { id: `G-${id}`, scope: { subjects: [SUBJECTS.engineer], operations: ['read'], resources: [{ assets: ['bronze.*', 'silver.*'], columns: '*' }], purposes: ['operacion-plataforma'] }, validity: { from: t, to: t + rng.int(2, 20) }, requestedBy: SUBJECTS.engineer } },
      };
    } else if (roll < 88 && decided.length > 0) {
      request = { ...base, subject: SUBJECTS.analyst, purpose: 'analisis-comercial', operation: 'export', derivedFrom: rng.pick(decided), shape: { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] } };
    } else if (roll < 91) {
      // Supresiones: del titular bajo conservación (se difiere en parte, M14) o de otro titular sin conservación (se ejecuta entera). Desde
      // A.17 el motor recalcula Gold desde las tablas vigentes, igual que el oráculo, así que ambos casos entran en el lote.
      const target = p.legalHold && rng.int(0, 2) === 0 ? labSubjectId(1) : labSubjectId(rng.int(1, p.dataSubjects));
      request = { ...base, pep: PEPS.lifecycle, subject: SUBJECTS.steward, purpose: 'atencion-titular', operation: 'delete', dataSubject: target, assets: ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'] };
    } else if (roll < 95) {
      request = { ...base, subject: SUBJECTS.analyst, purpose: 'analisis-comercial', operation: 'read-aggregate', shape: silverAggregate([ref(SC, 'ciudad')], [{ col: ref(SC, 'documento'), op: 'eq', value: labDocument(rng.int(1, p.dataSubjects)) }], rng.int(0, 3) === 0) };
    } else {
      request = { ...base, subject: SUBJECTS.engineer, purpose: 'operacion-plataforma', operation: 'read', shape: { source: [ASSETS.bronzeClientes], projection: 'all', predicates: [{ col: ref(ASSETS.bronzeClientes, 'cliente'), op: 'in', value: [labSubjectId(rng.int(1, p.dataSubjects))] }] } };
    }
    events.push({ kind: 'request', t, seq, request });
  }
  return events;
}

// ── Ejecución y contraste ────────────────────────────────────────────────────────────────────────────────────────────

export interface LabRuns {
  readonly params: LabParams;
  readonly engine: RunResult;
  readonly oracle: OracleRun;
  /** Milisegundos medidos con `performance.now()` en este entorno (no se usan para decidir nada, solo para informar). */
  readonly engineMs: number;
  readonly oracleMs: number;
  readonly events: number;
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** Ejecuta el motor con el mundo y las solicitudes del laboratorio. La ejecución es determinista (I11). */
export function runLabEngine(world: LabWorld, events: readonly ScenarioEvent[]): RunResult {
  return runScenario({ events, base: world.base });
}

/** Ejecuta el oráculo independiente sobre el mismo mundo y los mismos eventos. */
export function runLabOracle(world: LabWorld, events: readonly ScenarioEvent[]): OracleRun {
  return oracleRun({ id: 'laboratorio', policy: 'v1', events }, world.oracle);
}

const SCRIPT_ORACLE_BASE: OracleBase = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, consumers: CONSUMERS };
const scriptOracles = new Map<ChapterScript, OracleRun>();

/**
 * Oráculo sobre los eventos de un guion de capítulo (mundo canónico). Memoizado por la referencia del guion, igual que su ejecución con el
 * motor. Solo vale para guiones sin incidentes ni `base` propia: el oráculo no los cubre (A.6).
 */
export function oracleForScript(script: ChapterScript): OracleRun {
  const hit = scriptOracles.get(script);
  if (hit) return hit;
  const run = oracleRun({ id: 'guion', policy: 'v1→v2', events: eventsOf(script) }, SCRIPT_ORACLE_BASE);
  scriptOracles.set(script, run);
  return run;
}
/** Genera, ejecuta con el motor y con el oráculo, y mide cada parte. Sin memoria: cada llamada recalcula (lo usa el benchmark). */
export function runLab(params: LabParams): LabRuns {
  const world = labWorld(params);
  const events = labEvents(params);
  const t0 = now();
  const engine = runLabEngine(world, events);
  const t1 = now();
  const oracle = runLabOracle(world, events);
  const t2 = now();
  return { params, engine, oracle, engineMs: t1 - t0, oracleMs: t2 - t1, events: events.length };
}

/**
 * Un desacuerdo entre el motor y el oráculo. `semantic` cambia lo que recibe quien pide (resultado, razones, valores, población, unidades);
 * `order` solo cambia el orden de columnas o de filas de un resultado cuyo orden no está fijado por una cláusula de orden. Las dos clases
 * se informan: ninguna se oculta.
 */
export interface Discrepancy {
  readonly requestId: string;
  readonly field: string;
  readonly engine: string;
  readonly oracle: string;
  readonly severity: 'semantic' | 'order';
}

const show = (v: unknown): string => (typeof v === 'string' ? v : canonicalStringify(v));

/** Columnas seudonimizadas: el motor y el oráculo difieren por diseño en el hash; se compara la partición de igualdad (como la prueba tripartita). */
function pattern(values: readonly unknown[]): number[] {
  const first = new Map<unknown, number>();
  return values.map((v, i) => { if (!first.has(v)) first.set(v, i); return first.get(v) as number; });
}

const sameSet = (a: readonly string[], b: readonly string[]): boolean => show([...a].sort()) === show([...b].sort());

/**
 * Contrasta una solicitud entre el motor y el oráculo. Devuelve la lista de desacuerdos (vacía = coinciden). Compara el resultado final, la
 * razón principal y el conjunto de razones, la entrega (columnas, filas, grupos suprimidos), la población, las columnas eliminadas, la marca de
 * agua, las unidades de supresión y la cuarentena.
 */
export function contrastRequest(engine: RunResult, oracle: OracleRun, id: string): Discrepancy[] {
  const out: Discrepancy[] = [];
  const e = engine.requests[id];
  const o = oracle.byRequest.get(id);
  const push = (field: string, a: unknown, b: unknown, severity: Discrepancy['severity'] = 'semantic'): void => { if (show(a) !== show(b)) out.push({ requestId: id, field, engine: show(a), oracle: show(b), severity }); };
  if (!e || !o) { out.push({ requestId: id, field: 'solicitud', engine: e ? 'decidida' : 'ausente', oracle: o ? 'decidida' : 'ausente', severity: 'semantic' }); return out; }
  const request = engine.evidence[id]?.request;
  const sorted = request !== undefined && 'shape' in request && request.shape.sort !== undefined && request.shape.sort.length > 0;
  push('resultado', e.decision.outcome, o.outcome);
  push('razón principal', e.decision.reasons[0]?.code ?? '', o.principal);
  push('conjunto de razones', [...new Set(e.decision.reasons.map((r) => r.code))].sort(), [...new Set(o.reasons)].sort());
  const d = e.delivered;
  const en = o.enforced;
  const colsE = d?.columns ?? [];
  push('columnas entregadas', colsE, en.columns, sameSet(colsE, en.columns) ? 'order' : 'semantic');
  push('grupos suprimidos', d?.suppressedGroups ?? 0, en.suppressedGroups);
  // Solo el campo que difiere: los valores de la población (titulares) no se imprimen nunca (A.18, R2-B2).
  if (show([...(engine.evidence[id]?.population ?? [])].sort()) !== show([...en.population].sort())) out.push({ requestId: id, field: 'población', engine: 'población del motor', oracle: 'población del oráculo', severity: 'semantic' });
  push('columnas eliminadas', (d?.columnsDropped ?? []).map((c) => c.column), en.columnsDropped);
  push('marca de agua', d?.watermark !== undefined, en.watermarkPresent);
  const pseudo = new Set(o.decision.obligations.filter((x) => x.kind === 'pseudonymize').map((x) => (x as { column: string }).column));
  const rowsE = d?.rows ?? [];
  const rowsO = en.rows;
  if (rowsE.length !== rowsO.length) push('filas entregadas', rowsE.length, rowsO.length);
  else {
    for (const col of new Set([...rowsE.flatMap((r) => Object.keys(r)), ...rowsO.flatMap((r) => Object.keys(r))])) {
      const a = rowsE.map((r) => r[col] ?? null);
      const b = rowsO.map((r) => r[col] ?? null);
      const same = pseudo.has(col) ? show(pattern(a)) === show(pattern(b)) : show(a) === show(b);
      if (same) continue;
      // Mismas filas en otro orden (agregado sin cláusula de orden): diferencia de orden, no de contenido.
      const canon = (rs: readonly Record<string, unknown>[]): string[] => rs.map((r) => show(Object.fromEntries(Object.entries(r).filter(([k]) => !pseudo.has(k))))).sort();
      const orderOnly = !sorted && !pseudo.has(col) && show(canon(rowsE)) === show(canon(rowsO));
      out.push({ requestId: id, field: orderOnly ? 'orden de las filas' : `columna ${col}`, engine: 'valores del motor', oracle: 'valores del oráculo', severity: orderOnly ? 'order' : 'semantic' });
      break;
    }
  }
  const unitKey = (u: { asset: string; dataSubject: string; columns: readonly string[] | 'row'; status: string }): string => `${u.asset}:${u.dataSubject}:${u.columns === 'row' ? 'fila' : u.columns.length}:${u.status}`;
  push('unidades de supresión', (e.decision.units ?? []).map(unitKey), (o.decision.units ?? []).map(unitKey));
  push('cuarentena', engine.evidence[id]?.quarantinedAfter ?? [], o.quarantinedAfter);
  return out;
}

export interface Contrast {
  readonly compared: number;
  /** Solicitudes sin ningún desacuerdo semántico (puede haber diferencias de orden). */
  readonly agreeing: number;
  /** Primeros desacuerdos, los semánticos antes que los de orden (la lista se recorta). */
  readonly discrepancies: readonly Discrepancy[];
  /** Cuántos desacuerdos semánticos hay en total. */
  readonly discrepancyCount: number;
  /** Cuántos desacuerdos son solo de orden. */
  readonly orderOnlyCount: number;
}

export const MAX_DISCREPANCIES_LISTED = 20;

/** Contrasta todas las solicitudes de la ejecución. */
export function contrastRuns(engine: RunResult, oracle: OracleRun, ids: readonly string[] = engine.order): Contrast {
  const semantic: Discrepancy[] = [];
  const order: Discrepancy[] = [];
  let agreeing = 0;
  for (const id of ids) {
    const d = contrastRequest(engine, oracle, id);
    const s = d.filter((x) => x.severity === 'semantic');
    if (s.length === 0) agreeing += 1;
    semantic.push(...s);
    order.push(...d.filter((x) => x.severity === 'order'));
  }
  return { compared: ids.length, agreeing, discrepancies: [...semantic, ...order].slice(0, MAX_DISCREPANCIES_LISTED), discrepancyCount: semantic.length, orderOnlyCount: order.length };
}
/** Resumen derivado de la ejecución del laboratorio (todo sale de `RunResult`, nada se escribe a mano). */
export interface LabSummary {
  readonly requests: number;
  readonly byOutcome: Readonly<Record<'PERMIT' | 'PERMIT+O' | 'DENY', number>>;
  readonly topReasons: readonly { readonly code: string; readonly count: number }[];
  readonly suppressedGroups: number;
  readonly auditRecords: number;
  readonly chainValid: boolean;
  readonly policyRules: number;
}

export function summarizeLab(run: RunResult, ruleCount: number): LabSummary {
  const byOutcome = { PERMIT: 0, 'PERMIT+O': 0, DENY: 0 };
  const reasons = new Map<string, number>();
  let suppressed = 0;
  for (const id of run.order) {
    const r = run.requests[id];
    byOutcome[r.decision.outcome] += 1;
    const code = r.decision.reasons[0]?.code ?? 'sin razón';
    reasons.set(code, (reasons.get(code) ?? 0) + 1);
    suppressed += r.delivered?.suppressedGroups ?? 0;
  }
  const topReasons = [...reasons.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || (a.code < b.code ? -1 : 1)).slice(0, 5);
  return { requests: run.order.length, byOutcome, topReasons, suppressedGroups: suppressed, auditRecords: run.audit.records.length, chainValid: run.audit.verification.ok, policyRules: ruleCount };
}

// ── Estimador de coste ───────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Modelo de coste, en milisegundos estimados para motor + oráculo en un solo hilo:
 *   motor  ≈ R · (a + b · S) + c · R²          (a: trabajo fijo por solicitud, b: recorrido de las tablas, c: crecimiento con el número de solicitudes; 0 porque la medición no lo muestra)
 *   oráculo ≈ R · (d + e · S²)                 (el oráculo recalcula desde cero: crece con el cuadrado de los titulares)
 *   total  = (motor + oráculo) · (1 + r · reglas) / (1 + r · 24) · (1,5 si hay control de diferenciación) · browser (1,5: margen para un equipo cargado o más lento)
 * El factor `browser` (1,5) es margen para un equipo cargado o más lento, no un coste medido: con la máquina libre el modelo sin factor
 * acertó entre 0,9 y 1,05 veces el tiempo hasta el pintado en los lotes de calibración (0,76 a 1,39 en los de producción; el factor ×1,5 los cubre).
 * Los coeficientes se ajustaron con las mediciones de este equipo (`bench-results/dg-engine.txt` y la nota `source`); NO son teóricos y son una
 * estimación gruesa: el tiempo real se mide y se muestra al ejecutar.
 */
export interface CostCoefficients {
  readonly a: number; readonly b: number; readonly c: number; readonly d: number; readonly e: number; readonly r: number; readonly diff: number; readonly browser: number; readonly source: string;
}

export const LAB_COST_COEFFICIENTS: CostCoefficients = Object.freeze({
  a: 0.4, b: 0.0005, c: 0, d: 0.6, e: 0.000063, r: 0.008, diff: 1.5, browser: 1.5,
  source: 'recalibrado tras la optimización del motor (A.17, 627a486) con bench-results/dg-engine.txt y bench-results/dg-ui-calibracion*.json (bench-dg-ui con el estimador desactivado a propósito, Chromium y WebKit, 24 reglas salvo indicación): el motor pasó de 1,4 a 0,4 ms por solicitud con 50 titulares y de 4,7 a 0,5 con 200; el oráculo no cambió y domina (1,2 s en 200x500; 2,4 a 2,9 s en 400x300; e ≈ 6,3e-5 ms por titular al cuadrado y solicitud). Total medido hasta el pintado en WebKit (Chromium fue algo más lento en los lotes grandes: 3,1 s en 400x300 y 5,2 s en 400x500): 1,0 s en 200x300, 1,6 s en 200x500, 2,0 s en 300x300, 2,8 s en 400x300 y 4,5 s en 400x500, es decir 0,9 a 1,05 veces el modelo sin factor en los lotes de calibración (en los lotes de producción la razón fue de 0,76 a 1,39); ×1,5 deja margen para un equipo cargado o más lento (con la máquina ocupada las mediciones de Node llegaron a triplicarse). Reglas: 8 cuesta mucho menos que 24 y 50 cuesta entre 0,85 y 1,25 veces 24; diferenciación: entre 1,3 y 1,7 veces. La caída del costo por solicitud con muchas solicitudes (200x1000 cuesta menos que el doble de 200x500) hace que el modelo sobrestime los lotes largos',
});

/**
 * Capacidad que ofrece el formulario (§18: solo lo que `bench-dg-ui` midió). Cada tope es el mayor valor de ese campo con el que
 * `scripts/bench-dg-ui.mjs` ejecutó un lote aceptado por el estimador, en Chromium y WebKit (`bench-results/dg-ui-produccion.json`):
 * 400 titulares (400x150, con 24 y con 50 reglas), 500 solicitudes (200x500 y, con diferenciación, 100x500) y 50 reglas (200x300 y 400x150).
 * El estimador sigue decidiendo qué combinaciones se aceptan dentro de esos topes. Los tamaños oficiales (1000 titulares, 50 reglas,
 * 5000 solicitudes) y los experimentales NO se ofrecen en la interfaz: se miden con el benchmark de Node (`bench-results/dg-engine.txt`).
 * `tests/dg-d4-lab.test.ts` comprueba que estos topes sigan cubiertos por la medición vigente.
 */
export const LAB_UI_CAPACITY = Object.freeze({ dataSubjects: 400, requests: 500, rules: OFFICIAL_MAX_RULES });

export type CostLevel = 'ok' | 'warn' | 'reject';
export interface CostEstimate { readonly ms: number; readonly level: CostLevel; readonly message: string }

export function estimateCost(p: Pick<LabParams, 'dataSubjects' | 'requests' | 'rules'> & { readonly differencing?: boolean }, k: CostCoefficients = LAB_COST_COEFFICIENTS): CostEstimate {
  const { dataSubjects: S, requests: R, rules } = p;
  const engine = R * (k.a + k.b * S) + k.c * R * R;
  const oracle = R * (k.d + k.e * S * S);
  const ms = Math.round((engine + oracle) * ((1 + k.r * rules) / (1 + k.r * 24)) * (p.differencing ? k.diff : 1) * k.browser);
  if (ms > LAB_REJECT_MS) return { ms, level: 'reject', message: `Costo estimado de ${ms} ms: supera el límite de ${LAB_REJECT_MS} ms y el laboratorio no ejecuta este lote.` };
  if (ms > LAB_WARN_MS) return { ms, level: 'warn', message: `Costo estimado de ${ms} ms: supera el aviso de ${LAB_WARN_MS} ms. Puede bloquear la página unos segundos.` };
  return { ms, level: 'ok', message: `Costo estimado de ${ms} ms: dentro del aviso de ${LAB_WARN_MS} ms.` };
}