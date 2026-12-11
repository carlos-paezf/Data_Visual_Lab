/**
 * Soporte de la prueba tripartita (B-int): comprueba las expectativas de la matriz contra la ejecución del MOTOR y compara el motor
 * con el ORÁCULO. Nada de lo que hay aquí vive en el dominio: son ayudas de prueba.
 */
import { expect } from 'vitest';
import { ASSET_LIST, CONSUMERS, HOLDS, LEAK_PATTERNS, POLICIES, SUBJECT_LIST, TABLES } from '../src/simulations/data-governance/domain';
import type { Expectation, MatrixCase, MatrixFacts, RunResult } from '../src/simulations/data-governance/domain';
import { runScenario, type RunInput } from '../src/simulations/data-governance/domain';
import { RETENTION } from '../src/simulations/data-governance/domain/data/scenario';
import { oracleRun, oracleUnitKey, type OracleBase, type OracleRecord, type OracleRun } from '../src/simulations/data-governance/domain/reference';
import { unitKey } from '../src/simulations/data-governance/domain/policy';
import { policyHashOf } from '../src/simulations/data-governance/domain/policy';
import type { ObligationEffect, Request, Row, ScenarioEvent } from '../src/simulations/data-governance/domain';

export const ORACLE_BASE: OracleBase = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, consumers: CONSUMERS };
export const ENGINE_BASE = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, retention: RETENTION, consumers: CONSUMERS };

export const runEngine = (c: { events: readonly ScenarioEvent[] }, extra: Partial<RunInput> = {}): RunResult => runScenario({ events: c.events, base: ENGINE_BASE, ...extra });
export const runOracle = (c: Pick<MatrixCase, 'id' | 'policy' | 'events'>): OracleRun => oracleRun(c, ORACLE_BASE);

const TRANSFORMS = ['mask', 'pseudonymize', 'generalize'];

/** Celdas transformadas por columna, según los efectos entregados (sin las subsumidas). */
export function transformedCells(effects: readonly ObligationEffect[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of effects) if (TRANSFORMS.includes(e.kind) && e.column !== undefined && e.subsumed !== true) out[e.column] = (out[e.column] ?? 0) + e.count;
  return out;
}

export function engineFacts(f: MatrixFacts, run: RunResult, id: string): void {
  const { decision, delivered } = run.requests[id];
  const ev = run.evidence[id];
  if (f.suppressedGroups !== undefined) expect(delivered?.suppressedGroups, `${id}: grupos suprimidos`).toBe(f.suppressedGroups);
  if (f.groups) expect(delivered?.rows.map((r) => [r.ciudad, r.n_clientes, r.n_ventas, r.total]), `${id}: grupos entregados`).toEqual(f.groups.map((g) => [...g]));
  if (f.total !== undefined) expect(delivered?.rows[0]?.total, `${id}: total`).toBe(f.total);
  if (f.population !== undefined) expect(ev.population.length, `${id}: población`).toBe(f.population);
  const cells = transformedCells(delivered?.effects ?? []);
  if (f.transformedCells) for (const [col, n] of Object.entries(f.transformedCells)) expect(cells[col], `${id}: celdas transformadas de ${col}`).toBe(n);
  if (f.firstRow) for (const [col, v] of Object.entries(f.firstRow)) expect(delivered?.rows[0]?.[col], `${id}: primera fila · ${col}`).toBe(v);
  if (f.clearColumns) expect([...(delivered?.columns ?? [])].filter((c) => cells[c] === undefined).sort(), `${id}: columnas en claro`).toEqual([...f.clearColumns].sort());
  if (f.columnsDropped) expect(delivered?.columnsDropped.map((c) => c.column), `${id}: columnas eliminadas`).toEqual([...f.columnsDropped]);
  if (f.hiddenStatsColumns) expect(delivered?.catalog?.filter((c) => c.stats === null).map((c) => c.column), `${id}: estadísticas ocultas`).toEqual([...f.hiddenStatsColumns]);
  if (f.visibleStatsColumns) expect(delivered?.catalog?.filter((c) => c.stats !== null).map((c) => c.column), `${id}: estadísticas visibles`).toEqual([...f.visibleStatsColumns]);
  if (f.watermark !== undefined) expect(delivered?.watermark !== undefined, `${id}: marca de agua`).toBe(f.watermark);
  if (f.executedUnits) expect((decision.units ?? []).filter((u) => u.status === 'executed').map(unitKey), `${id}: unidades ejecutadas`).toEqual([...f.executedUnits]);
  if (f.deferredUnits) expect((decision.units ?? []).filter((u) => u.status === 'deferred').map(unitKey), `${id}: unidades diferidas`).toEqual([...f.deferredUnits]);
  if (f.quarantined) expect(ev.quarantinedAfter, `${id}: cuarentena`).toEqual([...f.quarantined]);
  if (f.order) expect(delivered?.rows.map((r) => r.cliente), `${id}: orden`).toEqual([...f.order]);
}

/** Texto de cada superficie de salida de una solicitud (A.7). */
export function surfaceText(run: RunResult, id: string, surface: 'result' | 'trace' | 'audit' | 'messages' | 'export'): string {
  const { decision, delivered } = run.requests[id];
  switch (surface) {
    case 'result':
      return JSON.stringify(delivered);
    case 'trace':
      return run.trace[id].join('\n');
    case 'audit':
      return JSON.stringify(run.audit.records.filter((r) => r.requestId === id));
    case 'messages':
      return JSON.stringify(decision.reasons);
    case 'export':
      return run.evidence[id].request.operation === 'export' ? JSON.stringify(delivered) : '';
  }
}

export function checkEngine(x: Expectation, m: MatrixCase, run: RunResult): void {
  switch (x.kind) {
    case 'decision': {
      const rec = run.requests[x.request];
      expect(rec, `${m.id}: el motor no decidió ${x.request}`).toBeDefined();
      expect(rec.decision.outcome, `resultado de ${x.request}`).toBe(x.outcome);
      if (x.principal) expect(rec.decision.reasons[0]?.code, `razón principal de ${x.request}`).toBe(x.principal);
      const codes = rec.decision.reasons.map((r) => r.code);
      for (const r of x.reasons ?? []) expect(codes, `${x.request} debe incluir ${r}`).toContain(r);
      if (x.facts) engineFacts(x.facts, run, x.request);
      return;
    }
    case 'reconstruction': {
      const a = run.requests[x.minuend].delivered;
      const b = run.requests[x.subtrahend].delivered;
      expect(Number(a?.rows[0].total) - Number(b?.rows[0].total)).toBe(x.difference);
      const pa = run.evidence[x.minuend].population;
      const pb = run.evidence[x.subtrahend].population;
      expect(pa.filter((id) => !pb.includes(id))).toEqual([x.isolates]);
      expect(pb.every((id) => pa.includes(id))).toBe(true);
      return;
    }
    case 'impact': {
      const imp = run.impact.find((i) => i.t === x.at);
      expect(imp, `análisis de impacto en t=${x.at}`).toBeDefined();
      expect(imp?.entries.map((e) => e.consumer)).toEqual(x.entries.map((e) => e.consumer));
      for (const want of x.entries) {
        const got = imp?.entries.find((e) => e.consumer === want.consumer);
        expect([got?.before, got?.after], want.consumer).toEqual([want.before, want.after]);
        if (want.suppressedBefore !== undefined) expect(got?.suppressedGroupsBefore, `${want.consumer}: suprimidos antes`).toBe(want.suppressedBefore);
        if (want.suppressedAfter !== undefined) expect(got?.suppressedGroupsAfter, `${want.consumer}: suprimidos después`).toBe(want.suppressedAfter);
      }
      expect(imp?.pastDecisionsUnchanged).toBe(x.pastDecisionsUnchanged);
      return;
    }
    case 'no-leak': {
      for (const surface of x.surfaces) {
        const text = surfaceText(run, x.request, surface);
        for (const p of LEAK_PATTERNS) expect(p.test(text), `${m.id}: ${surface} contiene ${p}`).toBe(false);
      }
      return;
    }
    case 'policy-hash-stable': {
      const v1 = policyHashOf(POLICIES[0]);
      expect(run.policyHashes.byVersion.v1).toBe(v1);
      for (const rec of Object.values(run.requests)) expect(rec.decision.policyHash, `hash en t=${rec.decision.t}`).toBe(v1);
      for (const t of x.ticks) if (run.policyHashes.atTick[t] !== undefined) expect(run.policyHashes.atTick[t], `hash en t=${t}`).toBe(v1);
      return;
    }
    case 'lifecycle': {
      const lc = run.lifecycle.runs.find((l) => l.at === x.at);
      expect(lc, `ejecución del ciclo de vida en t=${x.at}`).toBeDefined();
      if (x.facts.executedUnits) expect(lc?.executedUnits).toEqual([...x.facts.executedUnits]);
      if (x.facts.deferredUnits) expect(lc?.deferredUnits).toEqual([...x.facts.deferredUnits]);
      if (x.facts.quarantined) expect(lc?.quarantined).toEqual([...x.facts.quarantined]);
      return;
    }
  }
}

// ── Motor frente a oráculo ───────────────────────────────────────────────────────────────────────────────────────────────

/** Partición de celdas iguales: cada valor se sustituye por el índice de su primera aparición. */
export const equalityPattern = (values: readonly unknown[]): number[] => {
  const first = new Map<unknown, number>();
  return values.map((v, i) => {
    if (!first.has(v)) first.set(v, i);
    return first.get(v) as number;
  });
};

const pseudonymColumns = (rec: OracleRecord): string[] => rec.decision.obligations.filter((o) => o.kind === 'pseudonymize').map((o) => (o as { column: string }).column);

/** Filas iguales; las columnas seudonimizadas se comparan por patrón de igualdad (los hashes difieren por diseño). */
export function sameRows(engine: readonly Row[], oracle: readonly Row[], pseudonymized: readonly string[], where: string): void {
  expect(engine.length, `${where}: número de filas`).toBe(oracle.length);
  const columns = [...new Set([...engine.flatMap((r) => Object.keys(r)), ...oracle.flatMap((r) => Object.keys(r))])];
  for (const c of columns) {
    const a = engine.map((r) => r[c] ?? null);
    const b = oracle.map((r) => r[c] ?? null);
    if (pseudonymized.includes(c)) expect(equalityPattern(a), `${where}: partición de ${c}`).toEqual(equalityPattern(b));
    else expect(a, `${where}: columna ${c}`).toEqual(b);
  }
}

const unitList = (units: readonly { asset: string; dataSubject: string; columns: readonly string[] | 'row'; status: string }[] | undefined, key: (u: never) => string): string[] =>
  (units ?? []).map((u) => `${key(u as never)}:${u.status}`);

/**
 * Discrepancias entre motor y oráculo que NI la matriz NI la especificación deciden (informe «Discrepancias para Opus»).
 * Clave: `caso/solicitud`. Cada una excluye SOLO su dimensión de la comparación y se fija con un `it.todo`; una prueba comprueba que
 * la discrepancia sigue existiendo (si alguien la resuelve, esa prueba falla y obliga a retirar la excepción).
 *   reasons-set      el oráculo lista además `rule-permit` / `exception-permit` en una denegación; el motor, solo las razones de denegación.
 *   principal        el orden de las razones difiere (nivel de `exception-expired` y de `legal-hold` parcial); el conjunto es el mismo.
 *   catalog-columns  `columns` de un `catalog-view`: el motor lista las columnas del activo; el oráculo, ninguna.
 */
export type Dimension = 'reasons-set' | 'principal' | 'catalog-columns';
export const DISCREPANCIES: Readonly<Record<string, { readonly dimension: Dimension; readonly note: string }>> = {
  'M12/M12': { dimension: 'reasons-set', note: 'rule-permit junto a structural-deny' },
  'M12b/M12b': { dimension: 'reasons-set', note: 'rule-permit junto a exception-rejected' },
  'M16/M16': { dimension: 'reasons-set', note: 'rule-permit(P-ANA-AGG-SILVER) junto a indirect-use' },
  'M17a/M17a': { dimension: 'reasons-set', note: 'rule-permit(P-ANA-AGG-SILVER) junto a indirect-use' },
  'M18/M18': { dimension: 'reasons-set', note: 'exception-permit(EX-01) junto a indirect-use' },
  'M13/M13b': { dimension: 'principal', note: 'default-deny (motor) frente a exception-expired (oráculo)' },
  'M14/M14': { dimension: 'principal', note: 'rule-permit (motor) frente a legal-hold (oráculo) en una supresión parcial' },
  'M22/M22': { dimension: 'catalog-columns', note: 'columns de un catálogo' },
  'M22b/M22b': { dimension: 'catalog-columns', note: 'columns de un catálogo' },
  'M23/M23': { dimension: 'catalog-columns', note: 'columns de un catálogo' },
};

export function compareRecord(id: string, engine: RunResult, rec: OracleRecord, skip: Dimension | null = null): void {
  const e = engine.requests[id];
  expect(e, `${id}: el motor no decidió`).toBeDefined();
  const where = id;
  expect(e.decision.outcome, `${where}: resultado`).toBe(rec.outcome);
  const engineSet = [...new Set(e.decision.reasons.map((r) => r.code))].sort();
  const oracleSet = [...new Set(rec.reasons)].sort();
  if (skip !== 'principal') expect(e.decision.reasons[0]?.code, `${where}: razón principal`).toBe(rec.principal);
  if (skip !== 'reasons-set') expect(engineSet, `${where}: conjunto de razones`).toEqual(oracleSet);
  else {
    expect(engineSet.every((c) => oracleSet.includes(c)), `${where}: el motor solo lista razones que el oráculo también lista`).toBe(true);
    expect(oracleSet.filter((c) => !engineSet.includes(c)).every((c) => c === 'rule-permit' || c === 'exception-permit'), `${where}: lo que falta en el motor son permisos`).toBe(true);
  }
  const d = e.delivered;
  const en = rec.enforced;
  if (skip !== 'catalog-columns') expect(d?.columns ?? [], `${where}: columnas`).toEqual(en.columns);
  sameRows(d?.rows ?? [], en.rows, pseudonymColumns(rec), where);
  expect(d?.suppressedGroups ?? 0, `${where}: grupos suprimidos`).toBe(en.suppressedGroups);
  expect([...(engine.evidence[id]?.population ?? [])].sort(), `${where}: población`).toEqual([...en.population].sort());
  expect((d?.columnsDropped ?? []).map((c) => c.column), `${where}: columnas eliminadas`).toEqual(en.columnsDropped);
  expect(unitList(e.decision.units, unitKey as never), `${where}: unidades`).toEqual(unitList(rec.decision.units, oracleUnitKey as never));
  expect(d?.watermark !== undefined, `${where}: marca de agua`).toBe(en.watermarkPresent);
  if (d?.catalog) {
    expect(d.catalog.filter((c) => c.stats === null).map((c) => c.column), `${where}: estadísticas ocultas`).toEqual(en.catalogHidden);
    expect(d.catalog.filter((c) => c.stats !== null).map((c) => c.column), `${where}: estadísticas visibles`).toEqual(en.catalogVisible);
  }
  expect(engine.evidence[id].quarantinedAfter, `${where}: cuarentena`).toEqual(rec.quarantinedAfter);
}

/** Todo lo que motor y oráculo deben compartir en una ejecución: devuelve la lista de desacuerdos (vacía = coinciden). */
export function compareRuns(engine: RunResult, oracle: OracleRun, caseId = ''): void {
  for (const rec of oracle.records) compareRecord(rec.request.id, engine, rec, DISCREPANCIES[`${caseId}/${rec.request.id}`]?.dimension ?? null);
  expect(engine.order.length, 'mismo número de solicitudes').toBe(oracle.records.length);
  for (const imp of oracle.impacts) {
    const got = engine.impact.find((i) => i.t === imp.at);
    expect(got, `impacto en t=${imp.at}`).toBeDefined();
    expect(got?.from).toBe(imp.from);
    expect(got?.to).toBe(imp.to);
    expect(got?.entries.map((x) => [x.consumer, x.before, x.after, x.suppressedGroupsBefore, x.suppressedGroupsAfter])).toEqual(imp.entries.map((x) => [x.consumer, x.before, x.after, x.suppressedBefore, x.suppressedAfter]));
    expect(got?.entries.map((x) => x.reasonsAfter.map((r) => r.code))).toEqual(imp.entries.map((x) => x.reasonsAfter));
    expect([...(got?.exceptionsToReview ?? [])].sort()).toEqual([...imp.exceptionsToReview].sort());
    expect(got?.pastDecisionsUnchanged).toBe(imp.pastDecisionsUnchanged);
  }
  expect(engine.impact.length).toBe(oracle.impacts.length);
  for (const lc of oracle.lifecycle) {
    const got = engine.lifecycle.runs.find((r) => r.at === lc.at);
    expect(got?.executedUnits, `ciclo de vida en t=${lc.at}: ejecutadas`).toEqual(lc.executedUnits);
    expect(got?.deferredUnits, `ciclo de vida en t=${lc.at}: diferidas`).toEqual(lc.deferredUnits);
    expect(got?.quarantined, `ciclo de vida en t=${lc.at}: cuarentena`).toEqual(lc.quarantined);
  }
  expect(engine.lifecycle.quarantined, 'cuarentena final').toEqual(oracle.quarantined);
  expect(engine.state.context.grants.map((g) => [g.id, g.approvedBy, g.approvedAt, g.revokedAt ?? null]), 'autorizaciones').toEqual(oracle.grants.map((g) => [g.id, g.approvedBy, g.approvedAt, g.revokedAt ?? null]));
  expect(engine.state.context.exceptions.map((x) => [x.id, x.approvedBy, x.createdUnder]), 'excepciones').toEqual(oracle.exceptions.map((x) => [x.id, x.approvedBy, x.createdUnder]));
}

export type { Request };

/**
 * Clases de discrepancia del fuzz que ni la matriz ni la especificación deciden (informe «Discrepancias para Opus»):
 *   note-level-principal           el motor pone `default-deny` primero y el oráculo `out-of-scope` / `exception-expired` / `legal-hold`.
 *   structural-over-indeterminate  con el permiso indeterminado (atributo ausente), el motor aplica D-USO-INDIRECTO (principal
 *                                  `indirect-use`) y el oráculo no (principal `indeterminate`).
 *   eliminated-column-use          una columna usada en un filtro (u orden) que `project-only` elimina: el motor deniega con
 *                                  `obligation-unfulfillable`; el oráculo la evalúa como ausente (sin filas) y permite.
 */
export type FuzzClass = 'note-level-principal' | 'structural-over-indeterminate' | 'eliminated-column-use';
export const FUZZ_CLASSES: readonly FuzzClass[] = ['note-level-principal', 'structural-over-indeterminate', 'eliminated-column-use'];

export function classifyMismatch(engine: { outcome: string; reasons: readonly { code: string }[] }, oracle: { outcome: string; principal: string }): FuzzClass | null {
  const code = engine.reasons[0]?.code;
  if (engine.outcome === oracle.outcome) {
    if (code === 'default-deny' && ['out-of-scope', 'exception-expired', 'legal-hold'].includes(oracle.principal)) return 'note-level-principal';
    if (code === 'indirect-use' && oracle.principal === 'indeterminate') return 'structural-over-indeterminate';
    return null;
  }
  return engine.outcome === 'DENY' && code === 'obligation-unfulfillable' && oracle.outcome !== 'DENY' ? 'eliminated-column-use' : null;
}
// ── Generador de escenarios aleatorios (fuzz) ──────────────────────────────────────────────────────────────────────────

import { createRng, type Rng } from '../src/shared/random/rng';
import { ASSETS, G1, PURPOSES, SUBJECTS } from '../src/simulations/data-governance/domain';
import type { ColumnRef, Purpose, QueryRequest, QueryShape } from '../src/simulations/data-governance/domain';

const SUBJECT_IDS = SUBJECT_LIST.map((s) => s.id);
const CLIENT_ASSETS = [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes];
const CLIENT_COLUMNS = ['cliente', 'nombre', 'documento', 'correo', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing'];
const SALES_ASSETS = [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas];
const SALES_COLUMNS = ['txn', 'cliente', 'fecha', 'importe', 'canal'];
const VALUES: Readonly<Record<string, readonly (string | boolean)[]>> = {
  cliente: ['C01', 'C03', 'C05', 'C07'],
  nombre: ['Cliente 01', 'Cliente 04'],
  documento: ['900100006', '900100001'],
  correo: ['c02@correo.test'],
  ciudad: ['Bogotá', 'Medellín', 'Cali'],
  rango_edad: ['25-34', '35-44'],
  segmento: ['empresa', 'pyme', 'persona'],
  consentimiento_marketing: [true, false],
  canal: ['web', 'tienda', 'app'],
  txn: ['T01', 'T07'],
};

function pickColumns(rng: Rng, asset: string, all: readonly string[], min: number, max: number): ColumnRef[] {
  const n = rng.int(min, Math.min(max, all.length));
  return rng.shuffle(all).slice(0, n).map((column) => ({ asset, column }));
}

function predicate(rng: Rng, asset: string, columns: readonly string[]): QueryShape['predicates'][number] {
  const column = rng.pick(columns.filter((c) => VALUES[c] !== undefined));
  const values = VALUES[column] as readonly (string | boolean)[];
  const op = rng.pick(['eq', 'neq', 'in'] as const);
  return { col: { asset, column }, op, value: op === 'in' ? values.slice(0, 2) : rng.pick(values) };
}

function genShape(rng: Rng): { shape: QueryShape; operation: QueryRequest['operation'] } {
  const kind = rng.pick(['clientes', 'clientes', 'ventas', 'agg', 'agg', 'gold'] as const);
  if (kind === 'gold') return { operation: rng.pick(['read-aggregate', 'export', 'read'] as const), shape: { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] } };
  if (kind === 'agg') {
    const groupBy: ColumnRef[] = rng.pick([[], [{ asset: ASSETS.silverClientes, column: 'ciudad' }], [{ asset: ASSETS.silverClientes, column: 'segmento' }], [{ asset: ASSETS.silverClientes, column: 'ciudad' }, { asset: ASSETS.silverClientes, column: 'segmento' }]]);
    const preds = Array.from({ length: rng.int(0, 2) }, () => predicate(rng, ASSETS.silverClientes, ['ciudad', 'segmento', 'rango_edad', 'documento']));
    const joinOnDoc = rng.int(0, 9) === 0;
    return {
      operation: 'read-aggregate',
      shape: {
        source: [ASSETS.silverVentas, ASSETS.silverClientes],
        projection: groupBy,
        predicates: preds,
        join: { left: { asset: ASSETS.silverVentas, column: 'cliente' }, right: { asset: ASSETS.silverClientes, column: joinOnDoc ? 'documento' : 'cliente' } },
        aggregate: { groupBy, measures: [{ fn: 'count-distinct', col: { asset: ASSETS.silverVentas, column: 'cliente' }, as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: { asset: ASSETS.silverVentas, column: 'importe' }, as: 'total' }] },
      },
    };
  }
  const clients = kind === 'clientes';
  const asset = rng.pick(clients ? CLIENT_ASSETS : SALES_ASSETS);
  const all = clients ? CLIENT_COLUMNS : SALES_COLUMNS;
  const projection: ColumnRef[] | 'all' = rng.int(0, 3) === 0 ? 'all' : pickColumns(rng, asset, all, 1, 4);
  const predicates = Array.from({ length: rng.int(0, 2) }, () => predicate(rng, asset, all));
  const sort = rng.int(0, 3) === 0 ? [{ asset, column: rng.pick(all) }] : undefined;
  return { operation: rng.pick(['read', 'read', 'export'] as const), shape: { source: [asset], projection, predicates, ...(sort ? { sort } : {}) } };
}

/** Escenario aleatorio determinista: solicitudes de lectura válidas, alguna aprobación y alguna revocación. */
export function genScenario(seed: number): ScenarioEvent[] {
  const rng = createRng(seed);
  const events: ScenarioEvent[] = [];
  const ids: string[] = [];
  if (rng.int(0, 2) === 0) {
    const t = rng.int(1, 5);
    events.push({ kind: 'request', t, seq: 0, request: { id: 'approve-G1', t, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: 'pep-app', operation: 'grant-approve', target: { kind: 'grant', draft: { ...G1, validity: { from: t, to: t + rng.int(2, 30) } } } } });
    if (rng.int(0, 2) === 0) events.push({ kind: 'revoke-grant', t: t + rng.int(0, 6), seq: 1, grantId: 'G1', by: SUBJECTS.owner });
  }
  const count = rng.int(3, 9);
  for (let i = 0; i < count; i++) {
    const t = rng.int(1, 45);
    const seq = rng.int(0, 3);
    const id = `F${seed}-${i}`;
    const { shape, operation } = genShape(rng);
    const purpose: Purpose = rng.pick(PURPOSES);
    const derivedFrom = operation === 'export' && ids.length > 0 && rng.int(0, 2) === 0 ? rng.pick(ids) : undefined;
    const request: QueryRequest = { id, t, seq, subject: rng.pick(SUBJECT_IDS), purpose, pep: 'pep-app', operation, shape, ...(derivedFrom ? { derivedFrom } : {}) };
    events.push({ kind: 'request', t, seq, request });
    ids.push(id);
  }
  return events;
}
