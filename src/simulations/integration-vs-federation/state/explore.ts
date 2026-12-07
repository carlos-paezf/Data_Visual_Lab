import { shortName } from '../content/format';
import type { JoinChoice, PushdownId, QueryShape } from '../content/chapters';
import { catalogJoinInput, DUPLICATE_C01, caseInput, compareJoinStrategies, joinCases, planJoin, type DistJoinStrategy, type JoinInput, type JoinOutcome } from '../domain/joins';
import { FULL_PUSHDOWN, plan } from '../domain/planner';
import { runLab, sanitizeLab, type LabRun } from '../domain/pushdownLab';
import { classOf, type Classification } from '../domain/security';
import { IvfError, type AggFn, type Column, type Query, type RunResult } from '../domain/types';
import { CATALOG, queryFor, runFor, scenarioSources } from './scenario';

/**
 * Cálculos de los exploradores de los capítulos 2 y 5 a 8. Todo sale del dominio (`plan`, `run`, `runLab`, `planJoin`):
 * aquí solo se ordenan sus cifras para mostrarlas. Nada se escribe a mano.
 */

/* ── Capítulo 2: fuentes, esquemas y capacidades ─────────────────────────────────────────────────────────────────── */

export interface CapabilityRow {
  id: string;
  name: string;
  engine: string;
  predicate: boolean;
  projection: boolean;
  aggregation: boolean;
  join: boolean;
  ops: readonly string[];
  connectMs: number;
  perRowMs: number;
  rowBytes: number;
}

export const capabilityRows = (): CapabilityRow[] => scenarioSources().map((s) => ({
  id: s.id, name: s.name, engine: s.engine, predicate: s.capabilities.predicate, projection: s.capabilities.projection,
  aggregation: s.capabilities.aggregation, join: s.capabilities.join, ops: s.capabilities.ops,
  connectMs: s.latency.connectMs, perRowMs: s.latency.perRowMs, rowBytes: s.rowBytes,
}));

/** Operaciones que un conector puede recibir delegadas, en el orden de la matriz. */
export function delegableOf(c: CapabilityRow): string[] {
  return [
    ...(c.predicate ? [`filtro (${c.ops.join(' ')})`] : []), ...(c.projection ? ['proyección'] : []),
    ...(c.aggregation ? ['agregación'] : []), ...(c.join ? ['join'] : []),
  ];
}

export interface SchemaRow { table: string; column: string; type: Column['type']; canonical: string | null; classification: Classification }

/** Columnas de las tablas de una fuente, con su nombre canónico (si la consulta del escenario las usa) y su clasificación. */
export function schemaRows(sourceId: string): SchemaRow[] {
  const src = scenarioSources().find((s) => s.id === sourceId);
  if (!src) return [];
  const q = queryFor('left');
  const refs = [...q.facts, ...(q.dimension ? [q.dimension] : [])].filter((r) => r.source === sourceId);
  return src.tables.flatMap((t) => t.columns.map((c): SchemaRow => {
    const ref = refs.find((r) => r.table === t.name);
    const canonical = ref ? Object.entries(ref.map).find(([, local]) => local === c.name)?.[0] ?? null : null;
    return { table: t.name, column: c.name, type: c.type, canonical, classification: classOf(sourceId, t.name, c.name) };
  }));
}

/* ── Capítulo 5: plan lógico y plan físico ───────────────────────────────────────────────────────────────────────── */

export interface LogicalStep { id: string; label: string }

const aggText = (a: Query['aggregates'][number]): string => `${a.fn.toUpperCase()}(${a.column ?? '*'}) AS ${a.as}`;

/** Plan lógico de la consulta: qué se pide, sin decir dónde corre cada parte. Sale de la consulta tipada. */
export function logicalPlan(q: Query): LogicalStep[] {
  const steps: LogicalStep[] = [
    ...q.facts.map((f, i): LogicalStep => ({ id: `read-${i}`, label: `Leer ${f.source}.${f.table} con nombres canónicos (${Object.keys(f.map).join(', ')})` })),
    ...(q.facts.length > 1 ? [{ id: 'union', label: 'UNION ALL de los hechos' }] : []),
    ...(q.filter ? [{ id: 'filter', label: `Filtrar ${q.filter.column} ${q.filter.op} ${q.filter.value}` }] : []),
    ...(q.dimension && q.join ? [{ id: 'join', label: `${q.join.type.toUpperCase()} JOIN con ${q.dimension.source}.${q.dimension.table} por ${q.join.factKey} = ${q.join.dimKey}` }] : []),
    { id: 'aggregate', label: `${q.groupBy ? `Agrupar por ${q.groupBy}: ` : 'Agregar: '}${q.aggregates.map(aggText).join(', ')}` },
    ...(q.orderBy ? [{ id: 'sort', label: `Ordenar por ${q.orderBy.column} ${q.orderBy.dir === 'desc' ? 'descendente' : 'ascendente'}` }] : []),
  ];
  return steps;
}

/** Resumen del plan físico: cuántos operadores hay, cuántos corren en la fuente (delegados) y cuántos en el motor. */
export function physicalSummary(run: RunResult): { total: number; atSource: number; atEngine: number; pushed: number; network: number } {
  const nodes = run.plan.nodes;
  return {
    total: nodes.length, atSource: nodes.filter((n) => n.location === 'source').length,
    atEngine: nodes.filter((n) => n.location === 'federation-engine' || n.location === 'warehouse').length,
    pushed: nodes.filter((n) => n.pushed).length, network: nodes.filter((n) => n.location === 'network').length,
  };
}

/* ── Capítulos 6 y 7: transferencia por fuente ───────────────────────────────────────────────────────────────────── */

export interface TransferRow {
  source: string;
  name: string;
  /** Filas leídas por el Scan de la fuente. */
  read: number;
  /** Sin delegación: filas, columnas y bytes que cruzan la red. */
  plainRows: number;
  plainColumns: number;
  plainBytes: number;
  /** Con la delegación de la variante. */
  rows: number;
  columns: number;
  bytes: number;
  /** Operadores delegados a esta fuente (nombre corto), en el orden de la traza. */
  pushed: string[];
}

function transferOf(run: RunResult, sid: string) {
  const x = run.steps.find((s) => s.node.id === `xfer:${sid}`);
  return { rows: x?.input[0]?.rows.length ?? 0, columns: x?.output.columns.length ?? 0, bytes: x?.bytes ?? 0 };
}

/** Por fuente: lo que transfiere el plan sin delegación y el de la variante (misma forma de consulta). */
export function transferRows(join: JoinChoice, pushdown: PushdownId, shape: QueryShape): TransferRow[] {
  const plain = runFor('federation', join, 'none', shape);
  const variant = runFor('federation', join, pushdown, shape);
  const ids = variant.steps.filter((s) => s.node.op === 'transfer').map((s) => s.node.system);
  return ids.map((sid): TransferRow => {
    const p = transferOf(plain, sid);
    const v = transferOf(variant, sid);
    const scan = variant.steps.find((s) => s.node.id === `scan:${sid}`);
    return {
      source: sid, name: scenarioSources().find((s) => s.id === sid)?.name ?? sid, read: scan?.output.rows.length ?? 0,
      plainRows: p.rows, plainColumns: p.columns, plainBytes: p.bytes, rows: v.rows, columns: v.columns, bytes: v.bytes,
      pushed: variant.steps.filter((s) => s.node.system === sid && s.node.pushed).map((s) => shortName(s.node)),
    };
  });
}

/** Reducción de bytes en % (entero) frente a «sin delegación»; negativa si la delegación transfiere más. */
export const reductionPct = (plain: number, now: number): number => (plain === 0 ? 0 : Math.round((1 - now / plain) * 100));

const labs = new Map<string, LabRun>();
/** Laboratorio de delegación del dominio con la selectividad y las columnas elegidas (resto de parámetros: los del dominio). */
export function labFor(selectivityPct: number, projectedColumns: number): LabRun {
  const accepted = sanitizeLab({ selectivityPct, projectedColumns }).accepted;
  const key = `${accepted.selectivityPct}|${accepted.projectedColumns}`;
  let r = labs.get(key);
  if (!r) { r = runLab(accepted); labs.set(key, r); }
  return r;
}

export interface AggregateRow { fn: AggFn; column: string | null; delegated: boolean; reason: string | null }

const AGG_FNS: readonly { fn: AggFn; column: string | null }[] = [
  { fn: 'count', column: null }, { fn: 'sum', column: 'amount' }, { fn: 'min', column: 'amount' }, { fn: 'max', column: 'amount' },
  { fn: 'avg', column: 'amount' }, { fn: 'count_distinct', column: 'customer_id' },
];

const aggRows: AggregateRow[] = [];
/**
 * Para cada función de agregación: ¿el planificador la delega como parcial? Se pregunta al planificador con una consulta
 * que tiene solo ese agregado y delegación completa; el motivo es su propia decisión registrada.
 */
export function aggregateRows(): readonly AggregateRow[] {
  if (aggRows.length) return aggRows;
  const base = queryFor('left');
  for (const { fn, column } of AGG_FNS) {
    const q: Query = { ...base, id: `agg-${fn}`, aggregates: [{ fn, column, as: 'valor' }], orderBy: null };
    const p = plan(CATALOG, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN });
    const reason = p.decisions.find((d) => d.startsWith('Agregación no delegada')) ?? null;
    aggRows.push({ fn, column, delegated: p.nodes.some((n) => n.op === 'aggregate' && n.pushed), reason });
  }
  return aggRows;
}

/* ── Capítulo 8: joins distribuidos ──────────────────────────────────────────────────────────────────────────────── */

export interface JoinCaseInfo { id: string; title: string; description: string }

const SCENARIO_CASES: readonly JoinCaseInfo[] = [
  { id: 'escenario', title: 'Escenario: hechos y CRM', description: 'Hechos unificados en el motor federado frente a la dimensión de clientes que vive en el CRM, que no hace joins.' },
  { id: 'escenario-duplicado', title: 'Escenario con C01 duplicado', description: 'La dimensión del CRM repite al cliente C01: sus ventas se cuentan dos veces.' },
];
export const joinCaseInfos = (): JoinCaseInfo[] => [...SCENARIO_CASES, ...joinCases().map(({ id, title, description }) => ({ id, title, description }))];
export const JOIN_CASE_IDS: readonly string[] = joinCaseInfos().map((c) => c.id);
export const JOIN_STRATEGIES: readonly { id: DistJoinStrategy; label: string }[] = [
  { id: 'centralized', label: 'Centralizado' }, { id: 'ship-small', label: 'Mover la pequeña' }, { id: 'semi-join', label: 'Semi-join' },
  { id: 'delegated', label: 'Delegado' }, { id: 'broadcast', label: 'Broadcast' }, { id: 'repartition', label: 'Shuffle (repartición)' },
];

function inputFor(caseId: string, type: JoinChoice, strategy: DistJoinStrategy, partitions: number): JoinInput {
  if (caseId === 'escenario' || caseId === 'escenario-duplicado') {
    const base = catalogJoinInput(CATALOG, queryFor(type), caseId === 'escenario-duplicado' ? { extraDimRows: [DUPLICATE_C01] } : {});
    return { ...base, strategy, partitions };
  }
  const c = joinCases().find((x) => x.id === caseId);
  if (!c) throw new IvfError('unknown-case', `Caso de join desconocido: ${caseId}`);
  return caseInput(c, type, strategy, { partitions });
}

export type JoinResult = { outcome: JoinOutcome; error: null } | { outcome: null; error: string };
const joinMemo = new Map<string, JoinResult>();

/** Un join con la estrategia elegida; un error de dominio (tipos incompatibles…) se devuelve como texto, no se lanza. */
export function joinFor(caseId: string, type: JoinChoice, strategy: DistJoinStrategy, partitions: number): JoinResult {
  const key = `${caseId}|${type}|${strategy}|${partitions}`;
  let r = joinMemo.get(key);
  if (!r) {
    try { r = { outcome: planJoin(inputFor(caseId, type, strategy, partitions)), error: null }; } catch (e) {
      if (!(e instanceof IvfError)) throw e;
      r = { outcome: null, error: e.message };
    }
    joinMemo.set(key, r);
  }
  return r;
}

/** Las seis estrategias sobre la misma entrada (vacío si la entrada es inválida). */
export function joinCompareFor(caseId: string, type: JoinChoice, partitions: number): JoinOutcome[] {
  try {
    const { strategy: _s, ...base } = inputFor(caseId, type, 'centralized', partitions);
    void _s;
    return compareJoinStrategies(base);
  } catch (e) {
    if (!(e instanceof IvfError)) throw e;
    return [];
  }
}
