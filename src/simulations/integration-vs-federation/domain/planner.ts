import { sourceOf, tableOf } from './catalog';
import { decomposable } from './operators';
import { IvfError, type Catalog, type Location, type OpKind, type Plan, type PlanNode, type Predicate, type PushdownConfig, type Query, type Source, type Strategy, type TableRef } from './types';

/**
 * Planificador educativo. Construye el plan físico a partir de la consulta tipada, la estrategia y las capacidades de
 * cada conector. Cada delegación aceptada o rechazada queda registrada en `decisions` con su motivo.
 * Los nodos se emiten en orden topológico: un nodo solo depende de nodos anteriores.
 */

export interface PlanConfig { strategy: Strategy; pushdown: PushdownConfig }

export const NO_PUSHDOWN: PushdownConfig = { predicate: false, projection: false, aggregation: false };
export const FULL_PUSHDOWN: PushdownConfig = { predicate: true, projection: true, aggregation: true };

export const FED = 'fed';
export const DWH = 'dwh';
export const FACT_TABLE = 'fact_sales';
export const DIM_TABLE = 'dim_customer';

/**
 * ¿Se puede delegar este predicado sin cambiar el resultado? Un filtro de texto en una fuente que compara sin
 * distinguir mayúsculas ni tildes devolvería otras filas que el motor federado: no se delega (salvo `ignoreSemantics`,
 * que existe solo para mostrar el error). Registra la decisión en el plan.
 */
function semanticsOk(src: Source, p: Predicate, pd: PushdownConfig, b: Builder): boolean {
  const coll = src.capabilities.collation ?? 'binary';
  if (coll === 'binary' || typeof p.value !== 'string') return true;
  if (pd.ignoreSemantics) {
    b.decisions.push(`${src.name}: compara texto sin distinguir mayúsculas ni tildes y el motor sí; se delega «${p.column} ${p.op} ${p.value}» de todos modos (configuración insegura): el resultado puede diferir.`);
    return true;
  }
  b.decisions.push(`${src.name}: compara texto sin distinguir mayúsculas ni tildes y el motor sí; delegar «${p.column} ${p.op} ${p.value}» cambiaría el resultado, así que se filtra en el motor federado.`);
  return false;
}

class Builder {
  nodes: PlanNode[] = [];
  decisions: string[] = [];
  add(n: Omit<PlanNode, 'inputs'> & { inputs?: string[] }): string {
    if (this.nodes.some((x) => x.id === n.id)) throw new IvfError('duplicate-node', `Nodo repetido: ${n.id}`);
    for (const i of n.inputs ?? []) if (!this.nodes.some((x) => x.id === i)) throw new IvfError('bad-plan', `${n.id} depende de ${i}, que no existe antes`);
    this.nodes.push({ ...n, inputs: n.inputs ?? [] });
    return n.id;
  }
}

const node = (id: string, op: OpKind, location: Location, system: string, phase: 'load' | 'query', label: string, params: Record<string, unknown>, inputs: string[] = [], pushed?: boolean) =>
  ({ id, op, location, system, phase, label, params, inputs, ...(pushed ? { pushed } : {}) });

/** Columnas canónicas que la consulta necesita de una tabla de hechos. */
function neededFactColumns(q: Query, ref: TableRef): string[] {
  const need = new Set<string>();
  if (q.join) need.add(q.join.factKey);
  for (const a of q.aggregates) if (a.column) need.add(a.column);
  if (q.filter) need.add(q.filter.column);
  if (q.groupBy && q.groupBy in ref.map) need.add(q.groupBy);
  for (const c of need) if (!(c in ref.map)) throw new IvfError('unmapped-column', `La columna canónica «${c}» no tiene correspondencia en ${ref.source}.${ref.table}.`);
  return [...need];
}

function validateQuery(catalog: Catalog, q: Query) {
  if (!q.facts.length) throw new IvfError('bad-query', 'La consulta necesita al menos una tabla de hechos.');
  for (const ref of [...q.facts, ...(q.dimension ? [q.dimension] : [])]) {
    const t = tableOf(sourceOf(catalog, ref.source), ref.table);
    for (const [canon, col] of Object.entries(ref.map)) if (!t.columns.some((c) => c.name === col)) throw new IvfError('unknown-column', `${ref.source}.${ref.table} no tiene la columna ${col} (para ${canon}).`);
  }
  if (q.orderBy && q.orderBy.column !== q.groupBy && !q.aggregates.some((a) => a.as === q.orderBy!.column)) throw new IvfError('bad-query', `No se puede ordenar por «${q.orderBy.column}»: no es una columna del resultado.`);
  if (new Set(q.aggregates.map((a) => a.as)).size !== q.aggregates.length) throw new IvfError('bad-query', 'Dos agregados con el mismo nombre.');
  if (q.dimFilter && (!q.dimension || !(q.dimFilter.column in q.dimension.map))) throw new IvfError('bad-query', `El filtro de la dimensión usa «${q.dimFilter.column}», que la dimensión no declara.`);
  if (!!q.join !== !!q.dimension) throw new IvfError('bad-query', 'Join y dimensión van juntos.');
  if (q.groupBy && q.dimension && !(q.groupBy in q.dimension.map) && !q.facts.every((f) => q.groupBy! in f.map)) throw new IvfError('bad-query', `No hay de dónde sacar «${q.groupBy}».`);
}

export function plan(catalog: Catalog, q: Query, cfg: PlanConfig): Plan {
  validateQuery(catalog, q);
  return cfg.strategy === 'federation' ? planFederation(catalog, q, cfg.pushdown) : planIntegration(catalog, q, cfg.pushdown);
}

function planFederation(catalog: Catalog, q: Query, pd: PushdownConfig): Plan {
  const b = new Builder();
  const groupInFacts = !!q.groupBy && q.facts.every((f) => q.groupBy! in f.map);
  // Agregación delegada (parcial por la clave del join): solo si todos los agregados se pueden combinar.
  const nonDecomposable = q.aggregates.filter((a) => !decomposable(a));
  let partial = pd.aggregation && q.aggregates.length > 0;
  if (pd.aggregation && nonDecomposable.length) {
    partial = false;
    b.decisions.push(`Agregación no delegada: ${nonDecomposable.map((a) => `${a.fn.toUpperCase()}(${a.column})`).join(', ')} no se puede combinar a partir de parciales (sumar conteos distintos parciales cuenta dos veces).`);
  }
  // R1-01: la parcial agrupa por una sola clave. Con join y un agrupamiento de hechos distinto de la clave del join
  // harían falta las dos (clave compuesta); el modelo no la tiene, así que no se delega en vez de perder el agrupamiento.
  if (partial && q.join && groupInFacts && q.groupBy !== q.join.factKey) {
    partial = false;
    b.decisions.push(`Agregación no delegada: agrupar por «${q.groupBy}» y unir por «${q.join.factKey}» exigiría una parcial por clave compuesta, que este planificador no modela.`);
  }
  const partialKey = q.join ? q.join.factKey : groupInFacts ? q.groupBy : null;

  const branches: string[] = [];
  for (const ref of q.facts) {
    const src = sourceOf(catalog, ref.source);
    const t = tableOf(src, ref.table);
    const cap = src.capabilities;
    const sid = src.id;
    const need = neededFactColumns(q, ref);
    const pushProj = pd.projection && cap.projection;
    const opOk = !!q.filter && pd.predicate && cap.predicate && cap.ops.includes(q.filter.op);
    const pushPred = opOk && semanticsOk(src, q.filter!, pd, b);
    // Agregar en origen antes de un filtro que no se pudo delegar daría un resultado incorrecto.
    const pushAgg = partial && cap.aggregation && (!q.filter || pushPred);
    if (pd.projection && !cap.projection) b.decisions.push(`${src.name}: no admite proyección; se transfieren las ${t.columns.length} columnas.`);
    if (q.filter && pd.predicate && !opOk) b.decisions.push(`${src.name}: no admite el filtro «${q.filter.op}»; se filtra en el motor federado.`);
    if (partial && !cap.aggregation) b.decisions.push(`${src.name}: no agrega; su agregación parcial corre en el motor federado después de transferir.`);
    const atSource = pushProj || pushAgg;

    let last = b.add(node(`scan:${sid}`, 'scan', 'source', sid, 'query', `Scan ${src.name}`,
      { source: sid, table: ref.table, columns: pushProj ? [...new Set(need.map((c) => ref.map[c]))] : undefined }, [], pushProj));
    if (pushPred) last = b.add(node(`filter:${sid}`, 'filter', 'source', sid, 'query', `Filter en ${src.name}`, { predicate: { ...q.filter!, column: ref.map[q.filter!.column] } }, [last], true));
    const mapping = need.map((c) => ({ from: ref.map[c], as: c }));
    if (atSource) last = b.add(node(`project:${sid}`, 'project', 'source', sid, 'query', `Project en ${src.name}`, { mapping }, [last], true));
    if (pushAgg) last = b.add(node(`pagg:${sid}`, 'aggregate', 'source', sid, 'query', `Agregación parcial en ${src.name}`, { groupBy: partialKey, aggregates: q.aggregates, mode: 'partial' }, [last], true));
    last = b.add(node(`xfer:${sid}`, 'transfer', 'network', sid, 'query', `Transfer ${src.name} → motor federado`, { from: sid, to: FED, rowBytes: src.rowBytes, totalColumns: t.columns.length }, [last]));
    if (!atSource) last = b.add(node(`project:${sid}`, 'project', 'federation-engine', FED, 'query', `Project de ${src.name}`, { mapping }, [last]));
    if (q.filter && !pushPred) last = b.add(node(`filter:${sid}`, 'filter', 'federation-engine', FED, 'query', `Filter de ${src.name}`, { predicate: q.filter }, [last]));
    if (partial && !pushAgg) last = b.add(node(`pagg:${sid}`, 'aggregate', 'federation-engine', FED, 'query', `Agregación parcial de ${src.name}`, { groupBy: partialKey, aggregates: q.aggregates, mode: 'partial' }, [last]));
    branches.push(last);
  }
  let facts = branches.length > 1 ? b.add(node('union', 'union_all', 'federation-engine', FED, 'query', 'UNION ALL de hechos', {}, branches)) : branches[0];

  if (q.dimension && q.join) {
    const ref = q.dimension;
    const src = sourceOf(catalog, ref.source);
    const t = tableOf(src, ref.table);
    const cap = src.capabilities;
    const pushProj = pd.projection && cap.projection;
    const df = q.dimFilter ?? null;
    // El filtro de la dimensión puede ser una política: se aplica siempre, en origen si se puede delegar o en el motor.
    const pushDf = !!df && pd.predicate && cap.predicate && cap.ops.includes(df.op) && semanticsOk(src, df, pd, b);
    const cols = [...new Set([q.join.dimKey, ...(q.groupBy && q.groupBy in ref.map && !groupInFacts ? [q.groupBy] : []), ...(df ? [df.column] : [])])];
    const mapping = cols.map((c) => ({ from: ref.map[c], as: c }));
    let last = b.add(node(`scan:${src.id}`, 'scan', 'source', src.id, 'query', `Scan ${src.name}`,
      { source: src.id, table: ref.table, columns: pushProj ? mapping.map((m) => m.from) : undefined }, [], pushProj));
    if (pushDf) last = b.add(node(`filter:${src.id}`, 'filter', 'source', src.id, 'query', `Filter en ${src.name}`, { predicate: { ...df, column: ref.map[df.column] } }, [last], true));
    if (pushProj) last = b.add(node(`project:${src.id}`, 'project', 'source', src.id, 'query', `Project en ${src.name}`, { mapping }, [last], true));
    last = b.add(node(`xfer:${src.id}`, 'transfer', 'network', src.id, 'query', `Transfer ${src.name} → motor federado`, { from: src.id, to: FED, rowBytes: src.rowBytes, totalColumns: t.columns.length }, [last]));
    if (!pushProj) last = b.add(node(`project:${src.id}`, 'project', 'federation-engine', FED, 'query', `Project de ${src.name}`, { mapping }, [last]));
    if (df && !pushDf) last = b.add(node(`filter:${src.id}`, 'filter', 'federation-engine', FED, 'query', `Filter de ${src.name}`, { predicate: df }, [last]));
    facts = b.add(node('join', 'join', 'federation-engine', FED, 'query', `${q.join.type === 'left' ? 'LEFT' : 'INNER'} JOIN por ${q.join.factKey}`,
      { type: q.join.type, leftKey: q.join.factKey, rightKey: q.join.dimKey }, [facts, last]));
  }
  let root = b.add(node('agg', 'aggregate', 'federation-engine', FED, 'query', partial ? 'Agregación final (combina parciales)' : 'Agregación',
    { groupBy: q.groupBy, aggregates: q.aggregates, mode: partial ? 'final' : 'full', nullLabel: q.unmatchedLabel }, [facts]));
  if (q.orderBy) root = b.add(node('sort', 'sort', 'federation-engine', FED, 'query', `Sort por ${q.orderBy.column}`, { ...q.orderBy }, [root]));
  if (partial) b.decisions.push('Agregación delegada como parcial por clave de join; el motor federado combina SUM y COUNT (AVG = SUM/COUNT).');
  return { strategy: 'federation', nodes: b.nodes, root, decisions: b.decisions };
}

/**
 * Integración física: la fase de carga copia y unifica los datos en el DWH en el instante de sincronización; la
 * consulta corre después, entera dentro del DWH. Con la misma instantánea el resultado es el mismo que el federado.
 */
function planIntegration(catalog: Catalog, q: Query, pd: PushdownConfig): Plan {
  const b = new Builder();
  const loaded: string[] = [];
  const canonFacts = Object.keys(q.facts[0].map);
  for (const ref of q.facts) {
    if (Object.keys(ref.map).join() !== canonFacts.join()) throw new IvfError('bad-query', 'Las tablas de hechos deben declarar las mismas columnas canónicas.');
    const src = sourceOf(catalog, ref.source);
    const t = tableOf(src, ref.table);
    const sid = src.id;
    let last = b.add(node(`load:scan:${sid}`, 'scan', 'source', sid, 'load', `Extracción completa de ${src.name}`, { source: sid, table: ref.table }));
    last = b.add(node(`load:xfer:${sid}`, 'transfer', 'network', sid, 'load', `Transfer ${src.name} → DWH`, { from: sid, to: DWH, rowBytes: src.rowBytes, totalColumns: t.columns.length }, [last]));
    last = b.add(node(`load:project:${sid}`, 'project', 'warehouse', DWH, 'load', `Modelo canónico de ${src.name}`, { mapping: canonFacts.map((c) => ({ from: ref.map[c], as: c })) }, [last]));
    loaded.push(last);
  }
  const u = loaded.length > 1 ? b.add(node('load:union', 'union_all', 'warehouse', DWH, 'load', 'UNION ALL en el DWH', {}, loaded)) : loaded[0];
  const fact = b.add(node('load:mat:fact', 'materialize', 'warehouse', DWH, 'load', `Materialize ${FACT_TABLE}`, { table: FACT_TABLE }, [u]));
  let dim: string | null = null;
  if (q.dimension) {
    const ref = q.dimension;
    const src = sourceOf(catalog, ref.source);
    const t = tableOf(src, ref.table);
    let last = b.add(node(`load:scan:${src.id}`, 'scan', 'source', src.id, 'load', `Extracción completa de ${src.name}`, { source: src.id, table: ref.table }));
    last = b.add(node(`load:xfer:${src.id}`, 'transfer', 'network', src.id, 'load', `Transfer ${src.name} → DWH`, { from: src.id, to: DWH, rowBytes: src.rowBytes, totalColumns: t.columns.length }, [last]));
    last = b.add(node(`load:project:${src.id}`, 'project', 'warehouse', DWH, 'load', `Modelo canónico de ${src.name}`, { mapping: Object.entries(ref.map).map(([as, from]) => ({ from, as })) }, [last]));
    dim = b.add(node('load:mat:dim', 'materialize', 'warehouse', DWH, 'load', `Materialize ${DIM_TABLE}`, { table: DIM_TABLE }, [last]));
  }
  // Consulta en el DWH. En un almacén columnar la proyección «delegada» es leer solo las columnas necesarias.
  const factNeed = neededFactColumns(q, q.facts[0]);
  let last = b.add(node('scan:fact', 'scan', 'warehouse', DWH, 'query', `Scan ${FACT_TABLE}`, { source: DWH, table: FACT_TABLE, columns: pd.projection ? factNeed : undefined, after: fact }, [fact], pd.projection));
  if (q.filter) last = b.add(node('filter:fact', 'filter', 'warehouse', DWH, 'query', 'Filter en el DWH', { predicate: q.filter }, [last]));
  if (q.join && dim) {
    const df = q.dimFilter ?? null;
    const dimCols = [...new Set([q.join.dimKey, ...(q.groupBy && q.dimension && q.groupBy in q.dimension.map ? [q.groupBy] : []), ...(df ? [df.column] : [])])];
    let d = b.add(node('scan:dim', 'scan', 'warehouse', DWH, 'query', `Scan ${DIM_TABLE}`, { source: DWH, table: DIM_TABLE, columns: pd.projection ? dimCols : undefined, after: dim }, [dim], pd.projection));
    if (df) d = b.add(node('filter:dim', 'filter', 'warehouse', DWH, 'query', 'Filter de la dimensión en el DWH', { predicate: df }, [d]));
    last = b.add(node('join', 'join', 'warehouse', DWH, 'query', `${q.join.type === 'left' ? 'LEFT' : 'INNER'} JOIN por ${q.join.factKey}`, { type: q.join.type, leftKey: q.join.factKey, rightKey: q.join.dimKey }, [last, d]));
  }
  let root = b.add(node('agg', 'aggregate', 'warehouse', DWH, 'query', 'Agregación', { groupBy: q.groupBy, aggregates: q.aggregates, mode: 'full', nullLabel: q.unmatchedLabel }, [last]));
  if (q.orderBy) root = b.add(node('sort', 'sort', 'warehouse', DWH, 'query', `Sort por ${q.orderBy.column}`, { ...q.orderBy }, [root]));
  b.decisions.push('Integración: la carga copia los datos al DWH en el instante de sincronización; la consulta no toca las fuentes.');
  return { strategy: 'integration', nodes: b.nodes, root, decisions: b.decisions };
}
