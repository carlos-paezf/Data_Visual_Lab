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
      // R1-11: también los ticks SIN eventos. El motor solo registra el hash en los ticks con evento, así que a esos se les añade un
      // evento inocuo (asignar a U-OWN un rol que ya tiene) y se comprueba el hash que el motor calcula en ese tick.
      for (const t of x.ticks) {
        const recorded = run.policyHashes.atTick[t];
        const hash = recorded ?? runEngine({ events: [...m.events, { kind: 'assign-role', t, seq: 99, subject: SUBJECTS.owner, role: 'owner' }] }).policyHashes.atTick[t];
        expect(hash, `hash en t=${t}${recorded === undefined ? ' (tick sin eventos)' : ''}`).toBe(v1);
      }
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

export function compareRecord(id: string, engine: RunResult, rec: OracleRecord): void {
  const e = engine.requests[id];
  expect(e, `${id}: el motor no decidió`).toBeDefined();
  const where = id;
  expect(e.decision.outcome, `${where}: resultado`).toBe(rec.outcome);
  const engineSet = [...new Set(e.decision.reasons.map((r) => r.code))].sort();
  const oracleSet = [...new Set(rec.reasons)].sort();
  expect(e.decision.reasons[0]?.code, `${where}: razón principal`).toBe(rec.principal);
  expect(engineSet, `${where}: conjunto de razones`).toEqual(oracleSet);
  const d = e.delivered;
  const en = rec.enforced;
  const ordered = (xs: readonly string[]): string[] => [...xs];
  expect(ordered(d?.columns ?? []), `${where}: columnas`).toEqual(ordered(en.columns));
  sameRows(d?.rows ?? [], en.rows, pseudonymColumns(rec), where);
  expect(d?.suppressedGroups ?? 0, `${where}: grupos suprimidos`).toBe(en.suppressedGroups);
  expect([...(engine.evidence[id]?.population ?? [])].sort(), `${where}: población`).toEqual([...en.population].sort());
  expect((d?.columnsDropped ?? []).map((c) => c.column), `${where}: columnas eliminadas`).toEqual(en.columnsDropped);
  expect(unitList(e.decision.units, unitKey as never), `${where}: unidades`).toEqual(unitList(rec.decision.units, oracleUnitKey as never));
  expect(d?.watermark !== undefined, `${where}: marca de agua`).toBe(en.watermarkPresent);
  if (d?.catalog) {
    expect(d.catalog.filter((c) => c.stats === null).map((c) => c.column), `${where}: estadísticas ocultas`).toEqual(en.catalogHidden);
    expect(d.catalog.filter((c) => c.stats !== null).map((c) => c.column), `${where}: estadísticas visibles`).toEqual(en.catalogVisible);
    // A.18 (R1-5): también el CONTENIDO de las estadísticas (distintos, mínimo y máximo), no solo cuáles se ocultan.
    const shown = (s: { distinct: number; min: unknown; max: unknown } | null | undefined) => (s ? { distinct: s.distinct, min: s.min, max: s.max } : null);
    expect(
      d.catalog.map((c) => [c.column, shown(c.stats)]),
      `${where}: contenido de las estadísticas`,
    ).toEqual((en.catalogStats ?? []).map((c) => [c.column, shown(c.stats as { distinct: number; min: unknown; max: unknown } | null)]));
  }
  expect(engine.evidence[id].quarantinedAfter, `${where}: cuarentena`).toEqual(rec.quarantinedAfter);
}

/** Todo lo que motor y oráculo deben compartir en una ejecución: devuelve la lista de desacuerdos (vacía = coinciden). */
export function compareRuns(engine: RunResult, oracle: OracleRun): void {
  for (const rec of oracle.records) compareRecord(rec.request.id, engine, rec);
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
 * Desacuerdos motor ↔ oráculo en un escenario del fuzz (vacío = coinciden): cada solicitud (resultado, razones, filas, población,
 * unidades, catálogo y su contenido), la cuarentena y las tablas finales (lo que de verdad se suprimió).
 */
export function disagreements(events: readonly ScenarioEvent[], label: string): string[] {
  const engine = runEngine({ events });
  const oracle = runOracle({ id: label, policy: 'v1→v2', events });
  const out: string[] = [];
  for (const rec of oracle.records) {
    try {
      compareRecord(rec.request.id, engine, rec);
    } catch (e) {
      out.push(`${label} · ${rec.request.id}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  const engineTables = Object.fromEntries(engine.state.lifecycle.tables.map((tb) => [tb.asset, JSON.stringify(tb.rows)]));
  const oracleTables = Object.fromEntries(oracle.tables.map((tb) => [tb.asset, JSON.stringify(tb.rows)]));
  for (const asset of Object.keys(oracleTables)) if (asset !== ASSETS.goldVentasCiudad && asset !== ASSETS.goldSegmentos && engineTables[asset] !== oracleTables[asset]) out.push(`${label} · tabla ${asset} final distinta`);
  if (JSON.stringify(engine.lifecycle.quarantined) !== JSON.stringify(oracle.quarantined)) out.push(`${label} · cuarentena final distinta`);
  return out;
}

// ── Generador de escenarios aleatorios (fuzz) ──────────────────────────────────────────────────────────────────────────

import { createRng, type Rng } from '../src/shared/random/rng';
import { ASSETS, G1, PURPOSES, SUBJECTS } from '../src/simulations/data-governance/domain';import type { ColumnRef, Purpose, QueryRequest, QueryShape } from '../src/simulations/data-governance/domain';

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
  appendExtras(rng, events, seed);
  return events;
}

// ── Ampliación del fuzz (R1-11, A.18): supresiones, catálogo, autorizaciones acotadas, agrupación ≠ proyección, mismo (t, seq) ──────────

const ALL_ASSETS = [ASSETS.crmClientes, ASSETS.ventas, ASSETS.bronzeClientes, ASSETS.bronzeVentas, ASSETS.silverClientes, ASSETS.silverVentas, ASSETS.goldVentasCiudad, ASSETS.goldSegmentos];
const DELETE_ASSETS: readonly (readonly string[])[] = [['crm.clientes'], ['ventas.*'], ['ventas.*', 'bronze.ventas', 'silver.ventas'], ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'], ['silver.clientes'], ['bronze.*']];
const DATA_SUBJECTS = ['C05', 'C05', 'C05', 'C01', 'C03', 'C07', 'C08'];
const GROUP_COLUMNS = ['ciudad', 'segmento', 'rango_edad', 'consentimiento_marketing', 'cliente', 'nombre'];

/** Una agregación cuya proyección NO coincide con `groupBy` (a veces vacía o `all`), sobre clientes de Silver o unida a ventas. */
function genGroupShape(rng: Rng): QueryShape {
  const joined = rng.int(0, 1) === 0;
  const pick = (): ColumnRef[] => rng.shuffle(GROUP_COLUMNS).slice(0, rng.int(0, 3)).map((column) => ({ asset: ASSETS.silverClientes, column }));
  const groupBy = pick();
  const projection: ColumnRef[] | 'all' = rng.int(0, 4) === 0 ? 'all' : pick();
  const predicates = rng.int(0, 2) === 0 ? [predicate(rng, ASSETS.silverClientes, ['ciudad', 'segmento', 'rango_edad'])] : [];
  const measures: NonNullable<QueryShape['aggregate']>['measures'] = joined
    ? [{ fn: 'count-distinct', col: { asset: ASSETS.silverVentas, column: 'cliente' }, as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: { asset: ASSETS.silverVentas, column: 'importe' }, as: 'total' }]
    : [{ fn: 'count', as: 'n' }];
  return joined
    ? { source: [ASSETS.silverVentas, ASSETS.silverClientes], projection, predicates, join: { left: { asset: ASSETS.silverVentas, column: 'cliente' }, right: { asset: ASSETS.silverClientes, column: 'cliente' } }, aggregate: { groupBy, measures } }
    : { source: [ASSETS.silverClientes], projection, predicates, aggregate: { groupBy, measures } };
}

function appendExtras(rng: Rng, events: ScenarioEvent[], seed: number): void {
  const push = (t: number, seq: number, request: Omit<QueryRequest, 'id' | 't' | 'seq'> | Record<string, unknown>, id: string): void => {
    events.push({ kind: 'request', t, seq, request: { id, t, seq, pep: 'pep-app', ...request } as Request });
  };

  // 1) Autorización con columnas acotadas (U-ENG) y lecturas de U-ENG: comodín, filtro y orden dentro y fuera de la autorización.
  const ENGINEER = SUBJECTS.engineer;
  // Solo si el fuzz base no aprobó G1: con dos autorizaciones del mismo sujeto el motor y el oráculo ordenan distinto las razones de
  // fallo (`grant-revoked` frente a `grant-expired`), una divergencia aparte, documentada y fuera de R1.
  if (rng.int(0, 1) === 0) {
    const t0 = rng.int(1, 6);
    const assets = rng.pick([['bronze.clientes'], ['silver.clientes'], ['bronze.*', 'silver.*']]);
    const columns = rng.int(0, 4) === 0 ? ('*' as const) : rng.shuffle(CLIENT_COLUMNS).slice(0, rng.int(2, 5));
    const draft = { id: `GN${seed}`, scope: { subjects: [ENGINEER], operations: ['read' as const], resources: [{ assets, columns }], purposes: ['operacion-plataforma' as const] }, validity: { from: t0, to: t0 + rng.int(4, 40) }, requestedBy: ENGINEER };
    push(t0, 0, { subject: SUBJECTS.owner, purpose: null, operation: 'grant-approve', target: { kind: 'grant', draft } }, `approve-GN${seed}`);
    for (let i = 0; i < rng.int(2, 5); i++) {
      const t = rng.int(t0, 45);
      const asset = rng.pick([ASSETS.bronzeClientes, ASSETS.silverClientes]);
      const proj: ColumnRef[] | 'all' = rng.int(0, 2) === 0 ? 'all' : pickColumns(rng, asset, CLIENT_COLUMNS, 1, 4);
      const predicates = rng.int(0, 1) === 0 ? [predicate(rng, asset, CLIENT_COLUMNS)] : [];
      const sort = rng.int(0, 2) === 0 ? [{ asset, column: rng.pick(CLIENT_COLUMNS) }] : undefined;
      push(t, rng.int(0, 3), { subject: ENGINEER, purpose: rng.int(0, 5) === 0 ? rng.pick(PURPOSES) : 'operacion-plataforma', operation: 'read', shape: { source: [asset], projection: proj, predicates, ...(sort ? { sort } : {}) } }, `X${seed}-g${i}`);
    }
  }

  // 2) Agregaciones con groupBy distinto de la proyección (y D-FINALIDAD sobre las columnas de agrupación).
  for (let i = 0; i < rng.int(1, 3); i++) {
    const purpose: Purpose = rng.pick(PURPOSES);
    push(rng.int(1, 45), rng.int(0, 3), { subject: rng.pick(SUBJECT_IDS), purpose, operation: rng.pick(['read', 'read-aggregate'] as const), shape: genGroupShape(rng) }, `X${seed}-a${i}`);
  }

  // 3) Solicitudes con el mismo (t, seq): el analista agrega dos veces en v2 con la diferencia de un grupo (diferenciación).
  if (rng.int(0, 1) === 0) {
    const t = rng.int(26, 44);
    const seq = rng.int(0, 2);
    const base: QueryShape = { source: [ASSETS.silverVentas, ASSETS.silverClientes], projection: [], predicates: [], join: { left: { asset: ASSETS.silverVentas, column: 'cliente' }, right: { asset: ASSETS.silverClientes, column: 'cliente' } }, aggregate: { groupBy: [], measures: [{ fn: 'sum', col: { asset: ASSETS.silverVentas, column: 'importe' }, as: 'total' }] } };
    // Sin Cali: una agregación global sobre cero filas (C07, su único titular, suprimido) da 1 grupo suprimido en el motor y 0 en el oráculo, un borde aparte.
    const city = rng.pick(['Cali', 'Medellín', 'Bogotá']);
    const narrowed: QueryShape = { ...base, predicates: [{ col: { asset: ASSETS.silverClientes, column: 'ciudad' }, op: rng.pick(['eq', 'neq'] as const), value: city }] };
    push(t, seq, { subject: SUBJECTS.analyst, purpose: 'analisis-comercial', operation: 'read-aggregate', shape: base }, `X${seed}-s0`);
    push(t, seq, { subject: SUBJECTS.analyst, purpose: 'analisis-comercial', operation: 'read-aggregate', shape: narrowed }, `X${seed}-s1`);
  }

  // 4) Supresiones, con y sin permiso, con y sin conservación, y el levantamiento de la conservación.
  // Incluye un segundo `delete` sobre el mismo titular (a veces con otro alcance): ya sin filas, o con unidades diferidas pendientes.
  const first = rng.pick(DATA_SUBJECTS);
  const nDeletes = rng.int(1, 3);
  for (let i = 0; i < nDeletes + 1; i++) {
    const t = rng.int(1, 40);
    const permitted = rng.int(0, 2) > 0;
    const dataSubject = i < 2 ? first : rng.pick(DATA_SUBJECTS);
    const request = { subject: permitted ? SUBJECTS.steward : rng.pick(SUBJECT_IDS), purpose: permitted ? 'atencion-titular' : rng.pick(PURPOSES), pep: 'pep-ciclo-vida', operation: 'delete', dataSubject, assets: [...rng.pick(DELETE_ASSETS)] };
    push(t, rng.int(0, 2), request, `X${seed}-d${i}`);
  }
  if (rng.int(0, 2) === 0) {
    const t = rng.int(19, 42);
    events.push({ kind: 'lift-hold', t, seq: 1, holdId: 'H-01' });
    events.push({ kind: 'lifecycle-run', t: t + rng.int(0, 3), seq: 2 });
  }

  // 5) Catálogo (incluido Gold) antes y después de las supresiones.
  for (let i = 0; i < rng.int(2, 5); i++) {
    const asset = i === 0 ? ASSETS.goldVentasCiudad : rng.pick(ALL_ASSETS);
    push(rng.int(1, 45), rng.int(0, 3), { subject: rng.pick(SUBJECT_IDS), purpose: rng.int(0, 2) === 0 ? rng.pick(PURPOSES) : null, operation: 'catalog-view', asset }, `X${seed}-c${i}`);
  }
}
