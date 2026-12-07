import { sourceOf, stateAt, tableOf } from './catalog';
import { aggregate, filter, join, project, scan, sort, unionAll, type AggregateOptions, type JoinType } from './operators';
import { IvfError, type Aggregate, type Plan, type PlanNode, type Predicate, type Relation, type RunContext, type RunMetrics, type RunResult, type RunStatus, type Source, type TraceStep } from './types';

/**
 * Ejecutor del plan. Recorre los nodos en orden topológico, ejecuta cada operador sobre relaciones en memoria y
 * calcula su intervalo de tiempo simulado: un nodo empieza cuando terminan TODAS sus entradas (inicio = máximo de los
 * finales), así que las ramas paralelas no se suman. La traza completa se calcula de una vez: saltar = reproducir.
 */

export const DEFAULT_COST = { netLatencyMs: 40, bytesPerMs: 100_000, engineRowMs: 0.01 } as const;

const EMPTY: Relation = { columns: [], rows: [] };

/** Bytes en la red de una relación: parte proporcional de la fila completa según las columnas que viajan. */
export function transferBytes(rel: Relation, rowBytes: number, totalColumns: number): number {
  if (!rel.rows.length) return 0;
  const perRow = Math.round((rowBytes * Math.min(rel.columns.length, totalColumns)) / Math.max(1, totalColumns));
  return rel.rows.length * perRow;
}

export function run(plan: Plan, ctx: RunContext): RunResult {
  const policy = ctx.onUnavailable ?? 'fail';
  const unavailable = ctx.unavailable ?? new Set<string>();
  const states = new Map<number, Source[]>();
  const stateFor = (t: number): Source[] => {
    if (!states.has(t)) states.set(t, stateAt(ctx.catalog, t));
    return states.get(t)!;
  };
  /** Instante en que un nodo lee su fuente: sincronización (carga), o el de la consulta salvo lectura desfasada. */
  const timeOf = (n: PlanNode, sid: string): number => (n.phase === 'load' ? ctx.syncAt : ctx.readAt?.[sid] ?? ctx.queryAt);
  const factor = (sid: string): number => Math.max(0, ctx.latencyFactor?.[sid] ?? 1);
  const readAt: Record<string, number> = {};
  const modifiedAt: Record<string, number> = {};
  const warehouse = new Map<string, Relation>();
  const out = new Map<string, Relation>();
  const dead = new Set<string>();
  const ends = new Map<string, number>();
  const versions: Record<string, number> = {};
  const steps: TraceStep[] = [];
  const missing = new Set<string>();
  let failed = false;
  let rowsRead = 0;
  let rowsTransferred = 0;
  let loadBytes = 0;
  let queryBytes = 0;
  let sumOfWork = 0;
  const sourcesRead = new Set<string>();

  for (const n of plan.nodes) {
    if (failed) break;
    const inputs = n.inputs.map((id) => {
      if (!out.has(id) && !dead.has(id)) throw new IvfError('bad-plan', `${n.id} se ejecuta antes que su entrada ${id}`);
      return id;
    });
    const live = inputs.filter((id) => !dead.has(id));
    const start = Math.max(0, ...inputs.map((id) => ends.get(id) ?? 0));
    const srcOf = (id: string): Source => sourceOf({ sources: stateFor(timeOf(n, id)), events: [] }, id);

    // Una entrada caída mata al nodo, salvo UNION ALL con política «parcial» y al menos una entrada viva.
    const blocked = n.op === 'union_all' ? live.length === 0 : live.length < inputs.length;
    if (blocked) {
      dead.add(n.id);
      ends.set(n.id, start);
      steps.push({ index: steps.length, node: n, input: [], output: EMPTY, bytes: 0, start, end: start, status: 'skipped', note: 'Omitido: depende de una fuente que no respondió.' });
      continue;
    }

    if (n.op === 'scan' && n.location === 'source') {
      const sid = String(n.params.source);
      const src = srcOf(sid);
      const t = tableOf(src, String(n.params.table));
      const wouldTake = (src.latency.connectMs + t.rows.length * src.latency.perRowMs) * factor(sid);
      const down = unavailable.has(sid);
      const timedOut = !down && ctx.timeoutMs !== undefined && wouldTake > ctx.timeoutMs;
      if (down || timedOut) {
        missing.add(sid);
        dead.add(n.id);
        const end = start + (timedOut ? ctx.timeoutMs! : src.latency.connectMs);
        ends.set(n.id, end);
        steps.push({
          index: steps.length, node: n, input: [], output: EMPTY, bytes: 0, start, end, status: 'failed',
          note: timedOut
            ? `${src.name} no respondió en ${ctx.timeoutMs} ms (timeout). No es «cero filas»: el dato es desconocido.`
            : `${src.name} no respondió. No es «cero filas»: el dato es desconocido.`,
        });
        if (policy === 'fail') failed = true;
        continue;
      }
    }

    const ins = live.map((id) => out.get(id)!);
    let output: Relation;
    let bytes = 0;
    let duration: number;
    let note = '';
    const engineCost = (rows: number) => rows * ctx.cost.engineRowMs;
    switch (n.op) {
      case 'scan': {
        const p = n.params as { source: string; table: string; columns?: string[] };
        if (n.location === 'warehouse') {
          const rel = warehouse.get(p.table);
          if (!rel) throw new IvfError('not-materialized', `La tabla ${p.table} no está materializada en el DWH.`);
          output = scan(rel, p.columns);
          duration = srcOf('dwh').latency.connectMs + rel.rows.length * srcOf('dwh').latency.perRowMs;
          note = `Lee ${rel.rows.length} filas de ${p.table} en el DWH${p.columns ? ` (solo ${p.columns.length} columnas)` : ''}.`;
        } else {
          const src = srcOf(p.source);
          const t = tableOf(src, p.table);
          output = scan({ columns: t.columns, rows: t.rows }, p.columns);
          const key = `${src.id}.${t.name}`;
          versions[key] = t.version;
          readAt[key] = timeOf(n, src.id);
          modifiedAt[key] = t.updatedAt;
          rowsRead += t.rows.length;
          sourcesRead.add(src.id);
          duration = (src.latency.connectMs + t.rows.length * src.latency.perRowMs) * factor(src.id);
          note = `Lee ${t.rows.length} filas de ${src.name} (versión ${t.version})${p.columns ? `, solo ${p.columns.length} de ${t.columns.length} columnas` : ''}.`;
        }
        break;
      }
      case 'filter': {
        const p = n.params.predicate as Predicate;
        // En origen, el filtro usa la semántica de comparación de la fuente (puede diferir de la del motor).
        output = filter(ins[0], p, n.location === 'source' ? (srcOf(n.system).capabilities.collation ?? 'binary') : 'binary');
        duration = n.location === 'source' ? ins[0].rows.length * srcOf(n.system).latency.perRowMs * factor(n.system) : engineCost(ins[0].rows.length);
        note = `${p.column} ${p.op} ${p.value}: pasan ${output.rows.length} de ${ins[0].rows.length} filas.`;
        break;
      }
      case 'project':
        output = project(ins[0], n.params.mapping as { from: string; as: string }[]);
        duration = n.location === 'source' ? ins[0].rows.length * srcOf(n.system).latency.perRowMs * factor(n.system) : engineCost(ins[0].rows.length);
        note = `Deja ${output.columns.length} columnas con nombres canónicos.`;
        break;
      case 'union_all':
        output = unionAll(ins);
        duration = engineCost(output.rows.length);
        note = `${ins.map((r) => r.rows.length).join(' + ')} = ${output.rows.length} filas (UNION ALL conserva duplicados).${live.length < inputs.length ? ' Faltan ramas: resultado parcial.' : ''}`;
        break;
      case 'join': {
        const p = n.params as { type: JoinType; leftKey: string; rightKey: string };
        output = join(ins[0], ins[1], p.type, p.leftKey, p.rightKey);
        duration = engineCost(ins[0].rows.length + ins[1].rows.length);
        note = `${p.type === 'left' ? 'LEFT' : 'INNER'} JOIN: ${ins[0].rows.length} filas × dimensión de ${ins[1].rows.length} → ${output.rows.length} filas.`;
        break;
      }
      case 'aggregate': {
        const p = n.params as { groupBy: string | null; aggregates: Aggregate[]; mode?: AggregateOptions['mode']; nullLabel?: string };
        output = aggregate(ins[0], p.groupBy, p.aggregates, { mode: p.mode, nullLabel: p.nullLabel });
        duration = n.location === 'source' ? ins[0].rows.length * srcOf(n.system).latency.perRowMs * factor(n.system) : engineCost(ins[0].rows.length);
        note = `${ins[0].rows.length} filas → ${output.rows.length} grupos${p.mode === 'partial' ? ' (parciales)' : p.mode === 'final' ? ' (combinando parciales)' : ''}.`;
        break;
      }
      case 'sort': {
        const p = n.params as { column: string; dir: 'asc' | 'desc' };
        output = sort(ins[0], p.column, p.dir);
        duration = engineCost(ins[0].rows.length);
        note = `Ordena por ${p.column} ${p.dir === 'asc' ? 'ascendente' : 'descendente'}.`;
        break;
      }
      case 'transfer': {
        const p = n.params as { from: string; to: string; rowBytes: number; totalColumns: number };
        output = ins[0];
        bytes = transferBytes(ins[0], p.rowBytes, p.totalColumns);
        rowsTransferred += ins[0].rows.length;
        if (n.phase === 'load') loadBytes += bytes; else queryBytes += bytes;
        duration = ctx.cost.netLatencyMs + bytes / ctx.cost.bytesPerMs;
        note = `${ins[0].rows.length} filas × ${ins[0].columns.length} columnas = ${fmtInt(bytes)} B por la red.`;
        break;
      }
      case 'materialize': {
        const tableName = String(n.params.table);
        warehouse.set(tableName, ins[0]);
        output = ins[0];
        duration = engineCost(ins[0].rows.length);
        note = `Guarda ${ins[0].rows.length} filas en ${tableName}: copia física con la versión leída en la sincronización.`;
        break;
      }
      case 'cache_read': case 'cache_write':
        // La caché se resuelve fuera del ejecutor (cache.ts); aquí el nodo solo pasa su relación.
        output = (n.params.relation as Relation | undefined) ?? ins[0] ?? EMPTY;
        duration = engineCost(output.rows.length);
        note = n.op === 'cache_read' ? 'Lee el resultado guardado en caché.' : 'Guarda el resultado en caché.';
        break;
      default:
        throw new IvfError('bad-op', `Operador desconocido: ${String((n as PlanNode).op)}`);
    }
    const end = start + duration;
    sumOfWork += duration;
    out.set(n.id, output);
    ends.set(n.id, end);
    steps.push({ index: steps.length, node: n, input: ins, output, bytes, start, end, status: 'ok', note });
  }

  const rootDead = dead.has(plan.root) || !out.has(plan.root);
  const status: RunStatus = failed || rootDead ? 'failed' : missing.size ? 'partial' : 'complete';
  const loadEnd = Math.max(0, ...plan.nodes.filter((n) => n.phase === 'load').map((n) => ends.get(n.id) ?? 0));
  const queryNodes = plan.nodes.filter((n) => n.phase === 'query');
  // La consulta integrada empieza cuando ya existe la copia: su latencia se mide desde el fin de la carga.
  const queryStart = plan.strategy === 'integration' ? loadEnd : 0;
  const latency = status === 'failed' ? 0 : Math.max(0, ...queryNodes.map((n) => (ends.get(n.id) ?? 0) - queryStart));
  const metrics: RunMetrics = {
    observed: {
      rowsRead, rowsTransferred, bytesTransferred: loadBytes + queryBytes, loadBytes, queryBytes,
      operators: steps.filter((s) => s.status === 'ok').length, sourcesRead: sourcesRead.size,
    },
    estimated: { latencyMs: round(latency), loadLatencyMs: round(loadEnd), sumOfWorkMs: round(sumOfWork) },
  };
  const readTime = plan.strategy === 'integration' ? ctx.syncAt : ctx.queryAt;
  return {
    plan, steps, status, missing: [...missing],
    result: status === 'failed' ? EMPTY : out.get(plan.root)!,
    snapshot: { versions, at: readTime, readAt, modifiedAt, label: plan.strategy === 'integration' ? `Copia sincronizada en t = ${readTime / 1000} s` : `Lectura en origen en t = ${readTime / 1000} s` },
    metrics,
  };
}

const round = (x: number) => Math.round(x * 1000) / 1000;
/** Entero con separador de miles «.», independiente de la configuración regional del entorno. */
export const fmtInt = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
