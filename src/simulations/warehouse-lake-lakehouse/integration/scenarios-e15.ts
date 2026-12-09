/**
 * `E15-governance` (capítulo 15): gobernanza y decisión arquitectónica. Todo sale del motor real: decisiones de acceso (`decideAccess`),
 * auditoría (`createAuditLog`/`authorizer`, con el motor de consulta autorizando cada lectura), clasificación única (`classification.ts`),
 * enmascaramiento (`maskRows`), minimización (`minimizeQuery`), retención (`retentionImpact`) y la evaluación de cargas con la fórmula única
 * de `cost.ts`. Los controles son SIMULADOS. Variantes (perfil Lakehouse: la gobernanza del módulo no depende del perfil):
 *  - `roles-y-acceso`: matriz rol × zona y dos lecturas del Analista (agregado por ciudad permitido; por cliente rechazado).
 *  - `clasificacion-y-mascaras`: tabla de clasificación, el Data Engineer lee en claro, el Data Scientist recibe `cliente` seudonimizado y el
 *    Analista es minimizado al agregado por ciudad.
 *  - `auditoria-y-retencion`: siete intentos de acceso (los rechazos también quedan en la bitácora), el Auditor lee la bitácora y la retención se
 *    evalúa en dos instantes lógicos.
 *  - `decision-arquitectonica`: las cinco cargas normativas evaluadas por criterios con la misma fórmula; el ganador emerge.
 */
import type { ExecContext } from '../domain/query/executor';
import type { DataFile, ObjectStore, OpaqueObject, ProfileId, StoredObject } from '../domain/contract';
import type { OracleSource } from '../domain/reference';
import type { Json } from '../domain/run';
import { toJson } from '../domain/run';
import { runQuery } from '../domain/query/executor';
import type { Query, SuppressionNote } from '../domain/types';
import { FACT_SCHEMA, Q_BY_CITY, S0_INITIAL_ROWS, S0_MASTER, S2_ROWS, S2_SCHEMA } from '../domain/scenario';
import { ATTRIBUTE_CLASSIFICATION, LEVEL_ORDER, derivedPolicies, maskDescription } from '../domain/classification';
import {
  ROLE_POLICIES, ZONE_LABEL, authorizer, auditedDecision, createAuditLog, decideAccess, minimizeQuery, retentionImpact,
  type AccessAttempt, type AccessDecision, type AuditLog, type RoleId, type Zone,
} from '../domain/governance';
import { COST_FORMULA, capabilityOf, evaluateWorkload, formatMilli, type OptionCost, type Workload } from '../domain/cost';
import { WORKLOADS } from '../domain/workloads';
import { createStore, putObject, type ClockedStore } from '../domain/storage/objectStore';
import { commitWrite, createTable, tableReader, type TableState } from '../domain/table';
import { createSteps, managedObs, done, prepare, reqOf, scriptedEngine, SIM_LIMIT, stepOf, traceSteps, type StepParts } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { DIMS, FACT, guard, io, Session } from './scenarios-run';

export const E15_VARIANTS: Readonly<Record<string, ProfileId>> = {
  'roles-y-acceso': 'lakehouse', 'clasificacion-y-mascaras': 'lakehouse', 'auditoria-y-retencion': 'lakehouse', 'decision-arquitectonica': 'lakehouse',
};

/* ───────────── Decisiones del escenario (entradas declaradas, no resultados) ───────────── */

/** Qué se prueba en cada zona: el objeto y las columnas de la solicitud (decisión del escenario). */
export const ZONE_PROBES: Readonly<Record<Zone, { readonly object: string; readonly columns: readonly string[] }>> = {
  raw: { object: 'lake/crudo/ventas_2026-12.csv', columns: ['txn', 'cliente', 'importe'] },
  published: { object: 'fact_ventas', columns: ['ciudad', 'sum(importe)'] },
  catalog: { object: 'catálogo técnico', columns: [] },
  'audit-log': { object: 'registro de auditoría', columns: [] },
};
export const ZONES: readonly Zone[] = ['raw', 'published', 'catalog', 'audit-log'];

export const Q_BY_CLIENT: Query = Object.freeze({ table: FACT, select: ['cliente'], filters: [], groupBy: ['cliente'], aggregates: Object.freeze([{ fn: 'sum' as const, column: 'importe' }]) }) as Query;
export const Q_DETAIL: Query = Object.freeze({ table: FACT, select: ['txn', 'cliente', 'importe'], filters: [], groupBy: [], aggregates: [] }) as Query;

/** Intentos de la variante de auditoría (decisión del escenario): mezcla permitidos y rechazos. */
export const AUDIT_ATTEMPTS: readonly (AccessAttempt & { readonly label: string })[] = [
  { label: 'Analista lee el bruto', role: 'analyst', zone: 'raw', object: ZONE_PROBES.raw.object, columns: ZONE_PROBES.raw.columns },
  { label: 'Analista lee agregados publicados', role: 'analyst', zone: 'published', object: ZONE_PROBES.published.object, columns: ZONE_PROBES.published.columns },
  { label: 'Administrador de plataforma lee el contenido publicado', role: 'platform-admin', zone: 'published', object: ZONE_PROBES.published.object, columns: ZONE_PROBES.published.columns },
  { label: 'Data Engineer lee el bruto', role: 'data-engineer', zone: 'raw', object: ZONE_PROBES.raw.object, columns: ZONE_PROBES.raw.columns },
  { label: 'Analista lee la bitácora', role: 'analyst', zone: 'audit-log', object: ZONE_PROBES['audit-log'].object, columns: [] },
  { label: 'Data Scientist lee el bruto', role: 'data-scientist', zone: 'raw', object: ZONE_PROBES.raw.object, columns: ZONE_PROBES.raw.columns },
  { label: 'Auditor lee la bitácora', role: 'auditor', zone: 'audit-log', object: ZONE_PROBES['audit-log'].object, columns: [] },
];

/** Instantes lógicos en los que se evalúa la retención (decisión del escenario): uno antes y otro después de la ventana más corta. */
export const RETENTION_CLOCKS: readonly number[] = [8_000, 30_000];

const oracle: OracleSource = { kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [] }, dimensions: S0_MASTER };

/* ───────────── Estado publicado (`metadata.gov`) ───────────── */

interface Gov {
  roles: Json[];
  matrix: Record<string, Record<string, Json>>;
  classification: Json[];
  policies: string[];
  reads: Json[];
  audit: Json[];
  auditSummary: { allowed: number; denied: number; total: number };
  auditRead: Json | null;
  retention: Json[];
  decisions: Json[];
  summary: Json | null;
}
const newGov = (): Gov => ({ roles: [], matrix: {}, classification: [], policies: [], reads: [], audit: [], auditSummary: { allowed: 0, denied: 0, total: 0 }, auditRead: null, retention: [], decisions: [], summary: null });

interface Box { st: TableState; audit: AuditLog; authorize: ExecContext['authorize']; gov: Gov }

const decisionJson = (d: AccessDecision): Json => toJson({ allowed: d.allowed, role: d.role, zone: d.zone, object: d.object, columns: d.columns, masked: d.masked, reason: d.reason });

function syncAudit(box: Box): void {
  box.gov.audit = toJson(box.audit.entries()) as Json[];
  box.gov.auditSummary = box.audit.summary();
}

function govEmit(s: Session, box: Box, p: StepParts): void {
  syncAudit(box);
  s.emit(stepOf(p), { metadata: { ...s.b.current().metadata, gov: toJson(box.gov) } });
}

const metricsOfAudit = (box: Box): Record<string, number> => ({ 'accesos permitidos': box.audit.summary().allowed, 'accesos rechazados': box.audit.summary().denied, 'decisiones registradas': box.audit.summary().total });

const GOV_LIMIT = `Control SIMULADO: no protege nada real ni sustituye a un sistema de identidades; el catálogo técnico no es la gobernanza completa. ${SIM_LIMIT}`;

function harness(opts: ScenarioOptions, seed: number, variantId: string, withTable: boolean): { s: Session; box: Box } | string {
  const created = createTable({ tableId: FACT, schema: FACT_SCHEMA, profile: 'lakehouse', fileFormat: 'parquet', rowsPerFile: 2, rowsPerGroup: 2 });
  if (created.status !== 'ok') return created.reason;
  const box: Box = { st: created.state, audit: createAuditLog(), authorize: undefined, gov: newGov() };
  const eng = scriptedEngine({
    profile: 'lakehouse', format: 'parquet',
    ctx: () => ({ profile: 'lakehouse', store: box.st.store, reader: tableReader(box.st), dimensions: DIMS, ...(box.authorize ? { authorize: box.authorize } : {}) }),
    observe: () => managedObs([box.st], 0, box.st),
  });
  const s = new Session({ scenarioId: 'E15-governance', profile: 'lakehouse', seed, params: { variantId }, keyframeEvery: opts.keyframeEvery }, eng);
  if (withTable) {
    createSteps(s, created.trace, box.st);
    const load = reqOf(FACT, 'etl', 0, 'append', S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })));
    const r = commitWrite(box.st, load, io);
    box.st = r.state;
    if (r.outcome.status !== 'committed') return `la carga inicial falló: ${r.outcome.detail}`;
    traceSteps(s, r.trace, load, 'V1 carga inicial');
  }
  return { s, box };
}

const rowsOf = (r: { status: string }): Json[] => ((r as unknown as { rows?: Json[] }).rows ?? []);
const useRole = (box: Box, role: RoleId, zone: Zone = 'published'): void => { box.authorize = authorizer({ role, zone, audit: box.audit }); };
const roleLabel = (id: RoleId): string => ROLE_POLICIES.find((r) => r.id === id)?.label ?? id;
const levelLabelOf = (rank: number): string => LEVEL_ORDER.find((l) => l.rank === rank)?.label ?? 'ninguno';

function defineRoles(s: Session, box: Box): void {
  box.gov.roles = ROLE_POLICIES.map((r) => toJson({
    id: r.id, label: r.label, rationale: r.rationale, clearance: r.clearanceRank === 0 ? 'ninguna' : levelLabelOf(r.clearanceRank), clearanceRank: r.clearanceRank,
    aboveClearance: r.aboveClearance === 'mask' ? 'enmascara' : 'rechaza', aggregatesOnly: r.aggregatesOnly,
  }));
  govEmit(s, box, {
    kind: 'catalog', location: 'catalog', component: 'role-policies', input: { roles: ROLE_POLICIES.length }, output: { roles: ROLE_POLICIES.map((r) => r.label) },
    metrics: { roles: ROLE_POLICIES.length }, metadataUsed: ['políticas de rol'],
    code: ROLE_POLICIES.map((r) => ({ id: r.id, zones: r.zones, clearanceRank: r.clearanceRank, aboveClearance: r.aboveClearance, aggregatesOnly: r.aggregatesOnly })),
    explanation: 'Cada rol tiene zonas permitidas, una autorización máxima por nivel de clasificación y una regla para lo que la supera (rechazar o enmascarar). Los roles se definen por responsabilidad, no por persona.',
    limitation: GOV_LIMIT,
  });
}

function probeRole(s: Session, box: Box, role: RoleId): void {
  const cells: Record<string, Json> = {};
  for (const z of ZONES) {
    const probe = ZONE_PROBES[z];
    const d = auditedDecision({ role, zone: z, object: probe.object, columns: probe.columns }, box.audit);
    cells[z] = decisionJson(d);
  }
  box.gov.matrix[role] = cells;
  const allowed = ZONES.filter((z) => (cells[z] as { allowed: boolean }).allowed).length;
  govEmit(s, box, {
    kind: 'access', location: 'engine', component: 'access-decision', input: { role, zones: ZONES.map((z) => ZONE_LABEL[z]) }, output: { role: roleLabel(role), decisions: cells },
    metrics: { 'zonas permitidas': allowed, 'zonas rechazadas': ZONES.length - allowed, ...metricsOfAudit(box) }, metadataUsed: ['políticas de rol', 'clasificación de atributos'],
    code: ZONES.map((z) => cells[z]),
    explanation: `Se prueba el rol ${roleLabel(role)} en las cuatro zonas con una solicitud por zona. Cada decisión, permitida o rechazada, queda registrada en la bitácora de auditoría con su rol, objeto y motivo.`,
    limitation: GOV_LIMIT,
  });
}

function recordRead(s: Session, box: Box, p: { id: string; role: RoleId; label: string; columns: readonly string[]; allowed: boolean; reason: string; masked?: readonly string[]; rowsClear?: Json[]; rowsShown?: Json[]; minimizedFrom?: string; verdict?: string; suppressed?: SuppressionNote | null }): void {
  box.gov.reads.push(toJson({ masked: [], rowsClear: null, rowsShown: null, minimizedFrom: null, verdict: null, ...p, suppressed: p.suppressed ?? null }));
  govEmit(s, box, {
    kind: 'access', location: 'engine', component: 'governed-read', input: { rol: roleLabel(p.role), consulta: p.label },
    output: { allowed: p.allowed, reason: p.reason, masked: p.masked ?? [], rows: p.rowsShown ?? null, suppressed: p.suppressed ?? null, verdict: p.verdict ?? null },
    metrics: { 'filas entregadas': p.rowsShown ? p.rowsShown.length : null, ...metricsOfAudit(box) }, metricReasons: p.rowsShown ? {} : { 'filas entregadas': 'el acceso fue rechazado: no se entregó ningún resultado' },
    metadataUsed: ['políticas de rol', 'clasificación de atributos'],
    code: { role: p.role, columns: p.columns, allowed: p.allowed, masked: p.masked ?? [], reason: p.reason },
    explanation: p.allowed
      ? `El motor de consulta pidió autorización antes de leer (${roleLabel(p.role)}) y la decisión quedó auditada. ${p.masked && p.masked.length > 0 ? 'El propio motor entregó enmascaradas las columnas por encima de la autorización del rol.' : 'El resultado se entrega tal como lo calcula el motor.'}${p.suppressed && p.suppressed.groups > 0 ? ` Además, ${p.suppressed.reason}.` : ''}`
      : `El motor de consulta pidió autorización y el acceso fue rechazado: no se lee nada ni se entrega un resultado parcial. El rechazo queda en la bitácora con su motivo.`,
    limitation: GOV_LIMIT,
  });
}

const lastDeniedReason = (box: Box): string => ([...box.audit.entries()].reverse().find((e) => e.decision === 'denied')?.reason ?? '');

interface ReadOut { ok: boolean; rows: Json[]; clearRows: Json[] | null; masked: readonly string[]; suppressed: SuppressionNote | null; reason: string; verdict: string }

/**
 * Lectura gobernada: el motor autoriza, ENMASCARA y suprime grupos pequeños (R2-05/R2-06); aquí solo se recoge lo que entregó. Las filas
 * «sin enmascarar» (para comparar en pantalla) se calculan con el mismo motor sin autorizador y no forman parte del recorrido del rol.
 */
function runRead(s: Session, box: Box, role: RoleId, q: Query, label: string): ReadOut {
  const before = box.audit.entries().length;
  useRole(box, role);
  const { result, verdict } = s.query(q, label, oracle, { oracleVersion: 1 });
  const entries = box.audit.entries().slice(before);
  const allowed = result.status === 'ok';
  const masked = result.status === 'ok' ? (result.masked ?? []) : [];
  let clearRows: Json[] | null = null;
  if (allowed && masked.length > 0) {
    const clear = runQuery(q, { profile: 'lakehouse', store: box.st.store, reader: tableReader(box.st), dimensions: DIMS });
    clearRows = clear.status === 'ok' ? toJson(clear.rows) as Json[] : null;
  }
  return {
    ok: allowed, rows: allowed ? rowsOf(result) : [], clearRows, masked, suppressed: result.status === 'ok' ? (result.suppressed ?? null) : null,
    reason: allowed ? (entries.find((e) => e.decision === 'allowed')?.reason ?? '') : lastDeniedReason(box), verdict: verdict.kind,
  };
}

/* ───────────── Variantes ───────────── */

function buildRoles(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'roles-y-acceso', true);
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  defineRoles(s, box);
  for (const r of ROLE_POLICIES) probeRole(s, box, r.id);
  const a = runRead(s, box, 'analyst', Q_BY_CITY, 'Analista · ventas por ciudad');
  recordRead(s, box, { id: 'analyst-city', role: 'analyst', label: 'ventas por ciudad', columns: ['ciudad', 'sum(importe)'], allowed: a.ok, reason: a.reason, rowsShown: a.rows, suppressed: a.suppressed, verdict: a.verdict });
  const b = runRead(s, box, 'analyst', Q_BY_CLIENT, 'Analista · ventas por cliente');
  recordRead(s, box, { id: 'analyst-client', role: 'analyst', label: 'ventas por cliente', columns: ['cliente', 'sum(importe)'], allowed: b.ok, reason: b.reason, verdict: b.verdict });
  return done(s);
}

function buildClassification(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'clasificacion-y-mascaras', true);
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  box.gov.classification = ATTRIBUTE_CLASSIFICATION.map((a) => toJson({
    attribute: a.attribute, level: a.level.label, rank: a.level.rank, kind: a.kind, mask: maskDescription(a.level), retentionTicks: a.level.retentionTicks, rationale: a.rationale,
  }));
  box.gov.policies = [...derivedPolicies()];
  box.gov.roles = ROLE_POLICIES.map((r) => toJson({
    id: r.id, label: r.label, rationale: r.rationale, clearance: r.clearanceRank === 0 ? 'ninguna' : levelLabelOf(r.clearanceRank), clearanceRank: r.clearanceRank,
    aboveClearance: r.aboveClearance === 'mask' ? 'enmascara' : 'rechaza', aggregatesOnly: r.aggregatesOnly,
  }));
  govEmit(s, box, {
    kind: 'catalog', location: 'catalog', component: 'classification', input: { atributos: ATTRIBUTE_CLASSIFICATION.length }, output: { classification: box.gov.classification, policies: box.gov.policies },
    metrics: { 'atributos clasificados': ATTRIBUTE_CLASSIFICATION.length, 'niveles': LEVEL_ORDER.length }, metadataUsed: ['clasificación de atributos'],
    code: ATTRIBUTE_CLASSIFICATION.map((a) => ({ attribute: a.attribute, level: a.level.id, kind: a.kind, mask: a.level.mask })),
    explanation: 'Una sola tabla clasifica cada atributo; de ella derivan las máscaras, las ventanas de retención, los motivos de rechazo y las políticas del catálogo. Un atributo sin clasificar se trata como el más sensible.',
    limitation: GOV_LIMIT,
  });
  // Data Engineer: lectura en claro del detalle.
  const e = runRead(s, box, 'data-engineer', Q_DETAIL, 'Data Engineer · detalle de ventas');
  recordRead(s, box, { id: 'engineer-detail', role: 'data-engineer', label: 'detalle de ventas', columns: [...Q_DETAIL.select], allowed: e.ok, reason: e.reason, masked: e.masked, rowsClear: e.rows, rowsShown: e.rows, verdict: e.verdict });
  // Data Scientist: mismas filas, `cliente` seudonimizado.
  // El motor entrega el resultado YA enmascarado (la máscara viaja con la decisión): aquí no se enmascara una segunda vez.
  const d = runRead(s, box, 'data-scientist', Q_DETAIL, 'Data Scientist · detalle de ventas');
  recordRead(s, box, { id: 'scientist-detail', role: 'data-scientist', label: 'detalle de ventas', columns: [...Q_DETAIL.select], allowed: d.ok, reason: d.reason, masked: d.masked, ...(d.clearRows ? { rowsClear: d.clearRows } : {}), rowsShown: d.rows, verdict: d.verdict });
  // Analista: el detalle se minimiza al agregado por ciudad.
  const first = auditedDecision({ role: 'analyst', zone: 'published', object: FACT, columns: Q_DETAIL.select as string[] }, box.audit);
  const m = minimizeQuery('analyst', Q_DETAIL);
  const a = runRead(s, box, 'analyst', m.query, 'Analista · detalle de ventas, segundo intento');
  recordRead(s, box, { id: 'analyst-minimized', role: 'analyst', label: 'detalle de ventas (segundo intento)', columns: ['ciudad', 'sum(importe)'], allowed: a.ok, reason: a.reason, rowsShown: a.rows, suppressed: a.suppressed, minimizedFrom: `El detalle pedido fue rechazado (${first.reason}). ${m.note}`, verdict: a.verdict });
  return done(s);
}

/** Almacén de la retención: tablas y objetos con distinta clasificación (decisión del escenario: qué objetos y cuándo se escribieron). */
function retentionStore(): { store: ObjectStore; objects: { path: string; kind: string; columns: string; writtenAt: number }[] } {
  let store: ClockedStore = createStore();
  const items: { obj: StoredObject; columns: string }[] = [
    { obj: io.build({ path: 'lake/curado/ventas_con_cliente.parquet', format: 'parquet', schema: FACT_SCHEMA, rows: S0_INITIAL_ROWS, partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: 1 }) as DataFile, columns: 'txn, cliente, importe, fecha' },
    { obj: io.build({ path: 'lake/servido/ventas_por_ciudad.parquet', format: 'parquet', schema: S2_SCHEMA, rows: S2_ROWS, partitionSpec: [], rowsPerGroup: 6, fileVersion: 1, writtenAt: 2 }) as DataFile, columns: 'txn, ciudad, importe, fecha' },
    { obj: { path: 'lake/no_estructurado/contrato_proveedor.pdf', kind: 'document', sizeBytes: 184_320, writtenAt: 3 } as OpaqueObject, columns: 'documento sintético' },
    { obj: { path: 'lake/no_estructurado/foto_fachada.jpg', kind: 'image', sizeBytes: 2_097_152, writtenAt: 4 } as OpaqueObject, columns: 'imagen sintética' },
  ];
  for (const it of items) {
    const r = putObject(store, it.obj);
    if (!r.ok) throw new Error(r.reason);
    store = r.store;
  }
  return { store, objects: items.map((it) => ({ path: it.obj.path, kind: 'format' in it.obj ? it.obj.format : (it.obj as OpaqueObject).kind, columns: it.columns, writtenAt: it.obj.writtenAt })) };
}

function buildAudit(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'auditoria-y-retencion', true);
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  for (const a of AUDIT_ATTEMPTS) {
    const d = auditedDecision({ role: a.role, zone: a.zone, object: a.object, columns: a.columns }, box.audit);
    govEmit(s, box, {
      kind: 'access', location: 'engine', component: 'audit-trail', input: { intento: a.label, role: roleLabel(a.role), zone: ZONE_LABEL[a.zone], object: a.object, columns: a.columns },
      output: { decision: d.allowed ? 'permitido' : 'rechazado', reason: d.reason, entry: toJson(box.audit.entries().at(-1)) },
      metrics: metricsOfAudit(box), metadataUsed: ['políticas de rol', 'bitácora de auditoría'], code: decisionJson(d),
      explanation: `${a.label}: ${d.allowed ? 'la decisión es permitir' : 'la decisión es rechazar'} y, en ambos casos, se añade una entrada a la bitácora con el rol, el objeto y el motivo. La bitácora solo se anexa: no se edita ni se desactiva desde esta API.`,
      limitation: GOV_LIMIT,
    });
  }
  const auditor = auditedDecision({ role: 'auditor', zone: 'audit-log', object: ZONE_PROBES['audit-log'].object, columns: [] }, box.audit);
  box.gov.auditRead = toJson({ role: 'auditor', allowed: auditor.allowed, entriesSeen: box.audit.entries().length - 1, reason: auditor.reason });
  govEmit(s, box, {
    kind: 'access', location: 'engine', component: 'audit-review', input: { role: 'Auditor', zone: ZONE_LABEL['audit-log'] }, output: { entriesSeen: box.audit.entries().length - 1, allowed: auditor.allowed },
    metrics: metricsOfAudit(box), metadataUsed: ['bitácora de auditoría'], code: box.gov.auditRead,
    explanation: 'El Auditor revisa la bitácora completa, rechazos incluidos. Leerla es, a su vez, un acceso que queda registrado.',
    limitation: GOV_LIMIT,
  });
  const { store, objects } = retentionStore();
  for (const clock of RETENTION_CLOCKS) {
    const imp = retentionImpact(store, clock);
    if (imp.affected === null || imp.windows === null) return { status: 'rejected', reason: `retención no evaluable: ${imp.reason}` };
    box.gov.retention.push(toJson({
      clock, examined: imp.examined, affected: imp.affected,
      objects: objects.map((o) => ({ ...o, window: imp.windows[o.path], age: clock - o.writtenAt, affected: imp.affected.includes(o.path) })),
    }));
    govEmit(s, box, {
      kind: 'maintenance', location: 'storage', component: 'retention-impact', input: { clock, objects: imp.examined }, output: { clock, affected: imp.affected, windows: imp.windows },
      metrics: { 'elementos afectados': imp.affected.length, 'objetos examinados': imp.examined, 'reloj lógico': clock }, metadataUsed: ['clasificación de atributos'],
      code: { clock, examined: imp.examined, affected: imp.affected, windows: imp.windows },
      explanation: 'La ventana de cada objeto es la del atributo más sensible que contiene (la más corta); un objeto está afectado cuando su antigüedad lógica supera esa ventana. Depende de la clasificación y del reloj lógico, no de fechas reales.',
      limitation: `${GOV_LIMIT} El reloj es lógico: los instantes de evaluación son una decisión del escenario.`,
    });
  }
  return done(s);
}

/* ───────────── Decisión arquitectónica ───────────── */

export interface CriterionDef { readonly id: string; readonly label: string }
const CRITERION_TEXT: Readonly<Record<string, string>> = {
  unstructured: 'Datos no estructurados (documentos e imágenes)', updates: 'Actualizaciones atómicas', timeTravel: 'Historial y time travel',
  multiEngine: 'Varios motores sobre el mismo almacenamiento', latency: 'Latencia en la ráfaga del pico', budget: 'Presupuesto', governance: 'Gobernanza (clasificación, acceso y auditoría)', cost: 'Costo ilustrativo más bajo entre las opciones factibles',
};
const BLOCKER_CRITERION: readonly (readonly [string, string])[] = [
  ['no almacena documentos', 'unstructured'], ['sin transacciones', 'updates'], ['sin historial', 'timeTravel'], ['motor integrado', 'multiEngine'], ['latencia:', 'latency'], ['presupuesto:', 'budget'],
];

export function criteriaOf(w: Workload): readonly CriterionDef[] {
  const c = w.components;
  const ids = [
    ...(c.some((x) => x.needsUnstructured) ? ['unstructured'] : []), ...(c.some((x) => x.needsUpdates) ? ['updates'] : []),
    ...(c.some((x) => x.needsTimeTravel) ? ['timeTravel'] : []), ...(c.some((x) => x.needsMultiEngine) ? ['multiEngine'] : []),
    ...(c.some((x) => x.sloMs !== null) ? ['latency'] : []), ...(w.budgetMilli !== null ? ['budget'] : []), 'governance', 'cost',
  ];
  return ids.map((id) => ({ id, label: CRITERION_TEXT[id] }));
}

const OPTION_LABEL: Readonly<Record<string, string>> = { warehouse: 'Warehouse', lakehouse: 'Lakehouse', lake: 'Lake', hybrid: 'Híbrida (Lake + Warehouse)', none: 'Ninguna' };
export const optionLabel = (o: string): string => OPTION_LABEL[o] ?? o;

function optionJson(o: OptionCost, w: Workload, winner: string, governanceOk: boolean): Json {
  const failed = new Set(o.blockers.flatMap((b) => BLOCKER_CRITERION.filter(([p]) => b.includes(p)).map(([, id]) => id)));
  const met: Record<string, boolean> = {};
  for (const c of criteriaOf(w)) met[c.id] = c.id === 'governance' ? governanceOk : c.id === 'cost' ? (o.feasible && o.option === winner) : !failed.has(c.id);
  return toJson({
    option: o.option, label: optionLabel(o.option), feasible: o.feasible, totalMilli: o.totalMilli, totalReason: o.totalReason, assignment: o.assignment, blockers: o.blockers, met,
    capabilities: o.option === 'hybrid' ? null : capabilityOf(o.option as ProfileId),
  });
}

function buildDecision(opts: ScenarioOptions, seed: number): RunResult {
  const h = harness(opts, seed, 'decision-arquitectonica', false);
  if (typeof h === 'string') return { status: 'rejected', reason: h };
  const { s, box } = h;
  const governanceOk = decideAccess({ role: 'analyst', zone: 'published', object: 'fact_ventas', columns: ZONE_PROBES.published.columns }).allowed;
  govEmit(s, box, {
    kind: 'catalog', location: 'catalog', component: 'decision-criteria', input: { cargas: WORKLOADS.map((w) => w.id), fórmula: COST_FORMULA }, output: { criterios: Object.values(CRITERION_TEXT), governanceDoesNotDiscriminate: governanceOk },
    metrics: { cargas: WORKLOADS.length }, metadataUsed: ['capacidades de los perfiles (D.4)'], code: { workloads: WORKLOADS.map((w) => ({ id: w.id, components: w.components.map((c) => c.id), budgetMilli: w.budgetMilli })) },
    explanation: 'Una decisión arquitectónica se razona por criterios: qué necesita la carga (tipo de datos, actualizaciones, historial, varios motores, latencia, presupuesto) y qué ofrece cada opción. La misma fórmula de costo se aplica a todas las opciones; el costo solo desempata entre las que cumplen.',
    limitation: `Cargas, cantidades y precios son ILUSTRATIVOS (milli-uc), sin proveedores ni precios reales. ${GOV_LIMIT}`,
  });
  for (const w of WORKLOADS) {
    const ev = evaluateWorkload(w);
    const winnerOpt = ev.options.find((o) => o.option === ev.winner);
    box.gov.decisions.push(toJson({
      id: w.id, title: w.title, description: w.description, criteria: criteriaOf(w), winner: ev.winner, winnerLabel: optionLabel(ev.winner), reason: ev.reason, budgetMilli: w.budgetMilli,
      options: ev.options.map((o) => optionJson(o, w, ev.winner, governanceOk)), expected: w.expected,
    }));
    govEmit(s, box, {
      kind: 'cost', location: 'compute', component: 'decision-by-criteria', input: { carga: w.id, titulo: w.title, criterios: criteriaOf(w).map((c) => c.label) },
      output: { winner: ev.winner, reason: ev.reason, options: ev.options.map((o) => ({ option: o.option, feasible: o.feasible, totalMilli: o.totalMilli })) },
      metrics: { 'opciones evaluadas': ev.options.length, 'opciones factibles': ev.options.filter((o) => o.feasible).length, 'costo de la opción recomendada (milli-uc)': winnerOpt?.totalMilli ?? null },
      metricReasons: winnerOpt?.totalMilli === null || winnerOpt === undefined ? { 'costo de la opción recomendada (milli-uc)': 'ninguna opción cumple las restricciones: no hay costo recomendado' } : {},
      metadataUsed: ['capacidades de los perfiles (D.4)', 'fórmula única de costo'],
      code: { workload: w.id, winner: ev.winner, options: ev.options.map((o) => ({ option: o.option, feasible: o.feasible, totalMilli: o.totalMilli, blockers: o.blockers })) },
      explanation: `Se evalúan los tres perfiles y la combinación híbrida con la misma fórmula contra los criterios de la carga. Una opción que incumple un criterio obligatorio queda descartada aunque sea más barata; entre las factibles gana la de menor costo ilustrativo (${formatMilli(winnerOpt?.totalMilli ?? null)}).`,
      limitation: `Cantidades y precios ILUSTRATIVOS (milli-uc); la recomendación vale para estos supuestos y cambia si cambian. ${GOV_LIMIT}`,
    });
  }
  const winners = (box.gov.decisions as { winner: string }[]).map((d) => d.winner);
  const tally: Record<string, number> = {};
  for (const w of winners) tally[w] = (tally[w] ?? 0) + 1;
  box.gov.summary = toJson({ tally, workloads: WORKLOADS.length, distinct: Object.keys(tally).length, alwaysSame: Object.keys(tally).length === 1 });
  govEmit(s, box, {
    kind: 'cost', location: 'compute', component: 'decision-summary', input: { cargas: WORKLOADS.length }, output: { tally, distinct: Object.keys(tally).length },
    metrics: { 'ganadores distintos': Object.keys(tally).length, cargas: WORKLOADS.length }, metadataUsed: ['fórmula única de costo'], code: { tally },
    explanation: 'Al juntar las cinco decisiones se ve que ninguna opción gana siempre: el ganador sale de lo que exige cada carga y de la fórmula, y en una de ellas ninguna opción cumple las restricciones.',
    limitation: `Cinco cargas normativas no agotan los casos reales. ${GOV_LIMIT}`,
  });
  return done(s);
}

export function buildE15(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E15_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    switch (p.variant) {
      case 'roles-y-acceso': return buildRoles(opts, p.seed);
      case 'clasificacion-y-mascaras': return buildClassification(opts, p.seed);
      case 'auditoria-y-retencion': return buildAudit(opts, p.seed);
      default: return buildDecision(opts, p.seed);
    }
  });
}

export const E_BUILDERS_15: EBuilders = { 'E15-governance': buildE15 };
