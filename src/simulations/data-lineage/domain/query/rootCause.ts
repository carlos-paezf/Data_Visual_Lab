/**
 * Causa raíz (E8): dada una celda con un valor erróneo, qué filas de ORIGEN explican el desvío y a qué se propagó.
 *
 * Necesita una referencia: una línea base (`baseline`, una consulta histórica de la misma celda) o un valor `expected`.
 * Sin ninguna de las dos devuelve `not-evaluable` (no adivina). Con línea base, los candidatos son las filas de origen cuyo
 * valor cambió (alineadas por posición y contenido entre versiones de la fuente, no por clave#ocurrencia, que se desplaza cuando una clave cambia); `explainsDelta` indica que ese cambio, por su
 * multiplicidad, explica EXACTAMENTE el desvío. Solo con `expected`, un candidato explica el desvío si corregir su valor
 * lo dejaría en un entero ≥ 0.
 */
import { DATASET_KIND_OF, RECORD_VALUE_ROLE } from '../contract';
import type { DatasetId, Scalar } from '../contract';
import { formatRecordId, formatTableId, parseOpId } from '../ids';
import { getGraphIndex } from '../graph/adjacency';
import { nodeFor } from '../graph/nodes';
import { edgeOf, forwardKey, forwardMap } from '../graph/records';
import type { DatasetVersion, GraphResult, LineageEdge, LineageNode, LineageQuery, LineageResult, NodeId, PipelineRun, RootCauseCandidate, RootCauseDisposition, RootCauseResult } from '../types';
import { checkedMul } from '../../../../shared/numeric';
import { buildChain, resolveCell, sourceValue } from './contributions';
import type { Chain, SourceAgg } from './contributions';
import { lookupOf, tableOf, versionIdentities, versionKeys } from './datasets';
import type { VersionPlan } from './asOf';
import { resolveAsOf } from './asOf';
import { invalid, truncationOf } from './graphQueries';
import type { ResolvedContext } from './policy';
import { physicalAlignment } from './physicalAlign';

/** Tope de candidatas devueltas; el resultado informa `totalCandidates` y `truncated` cuando recorta. */
export const MAX_CANDIDATES = 20;
const PROPAGATE_TOP = 5;

interface Cand {
  readonly s: SourceAgg;
  readonly before: number | null;
  readonly after: number;
  readonly explains: boolean;
  readonly disposition: RootCauseDisposition | undefined;
  /** Fuente de la línea base que ya no contribuye: su disposición se resuelve después del recorte. */
  readonly missing?: boolean;
  /** Magnitud del cambio de la fuente (para ordenar). */
  readonly delta: number;
}

const positions = new WeakMap<readonly string[], Map<string, number>>();
function ordinalOfIdentity(ids: readonly string[], identityKey: string): number {
  let m = positions.get(ids);
  if (!m) {
    m = new Map();
    for (let i = ids.length - 1; i >= 0; i--) m.set(ids[i], i + 1);
    positions.set(ids, m);
  }
  return m.get(identityKey) ?? 0;
}

const alignMemo = new WeakMap<PipelineRun, Map<string, Int32Array>>();
/** Alineaciones obtenidas por identidad física (el resto, o las de la misma versión, no lo son o son triviales). */
const physicalMaps = new WeakSet<Int32Array>();
/**
 * Alineación de las filas de una fuente entre dos versiones: `result[i]` = ordinal (1-based) en `cur` de la fila `i + 1` de `old`
 * (0 si ya no existe).
 *
 * PRIMERA opción: identidad FÍSICA derivada del registro de operaciones de las épocas (`physicalAlignment`): cada fila se sigue por
 * las operaciones (borrar, duplicar, editar, cambiar de clave), resueltas como las resuelve el motor. Si las versiones no se derivan
 * de ese registro, RESPALDO heurístico (`alignment: 'heuristic'` en el resultado), que no recupera siempre la fila física:
 *   1. misma identidad y mismo contenido; 2. mismo contenido (la fila se desplazó); 3. misma identidad con contenido editado;
 *   4. misma posición, SOLO para filas viejas cuya identidad ya no existe en la versión vigente (cambio de clave en el sitio). El resto fue borrado.
 */
function alignRows(run: PipelineRun, old: DatasetVersion, cur: DatasetVersion): Int32Array {
  const cacheable = Object.isFrozen(run);
  const k = `${old.dataset}@${old.version}>${cur.version}`;
  const hit = cacheable ? alignMemo.get(run)?.get(k) : undefined;
  if (hit) return hit;
  const rowsOld = tableOf(run, old.dataset, old.version) ?? [];
  const rowsCur = tableOf(run, cur.dataset, cur.version) ?? [];
  let out: Int32Array = new Int32Array(rowsOld.length);
  const physical = old.version === cur.version ? null : physicalAlignment(run, old, cur);
  if (old.version === cur.version) {
    for (let i = 0; i < out.length; i++) out[i] = i + 1;
  } else if (physical !== null && physical.length === out.length) {
    out = physical;
    physicalMaps.add(out);
  } else if (old.schema.join('|') !== cur.schema.join('|')) {
    // Esquema distinto (renombre): sin contenido comparable, se cae a la identidad clave#ocurrencia.
    const idsOld = versionIdentities(run, old);
    const idsCur = versionIdentities(run, cur);
    for (let i = 0; i < out.length; i++) out[i] = ordinalOfIdentity(idsCur, idsOld[i]);
  } else {
    const sig = (r: readonly Scalar[] | undefined): string => JSON.stringify(r ?? null);
    const sigOld = rowsOld.map(sig);
    const sigCur = rowsCur.map(sig);
    const used = new Uint8Array(rowsCur.length);
    const idsOld = versionIdentities(run, old);
    const idsCur = versionIdentities(run, cur);
    const posCur = new Map<string, number>();
    idsCur.forEach((id, j) => posCur.set(id, j));
    // 1. misma identidad (clave#ocurrencia) e igual contenido.
    for (let i = 0; i < rowsOld.length; i++) {
      const j = posCur.get(idsOld[i]);
      if (j !== undefined && used[j] === 0 && sigCur[j] === sigOld[i]) {
        out[i] = j + 1;
        used[j] = 1;
      }
    }
    const byContent = new Map<string, number[]>();
    for (let j = 0; j < rowsCur.length; j++) {
      if (used[j] !== 0) continue;
      const list = byContent.get(sigCur[j]);
      if (list) list.push(j);
      else byContent.set(sigCur[j], [j]);
    }
    for (let i = 0; i < rowsOld.length; i++) {
      if (out[i] !== 0) continue;
      const j = byContent.get(sigOld[i])?.shift();
      if (j !== undefined) {
        out[i] = j + 1;
        used[j] = 1;
      }
    }
    // 3. misma identidad con contenido EDITADO (la ocurrencia ya tomada por otra pareja de igual contenido no se reutiliza).
    for (let i = 0; i < rowsOld.length; i++) {
      if (out[i] !== 0) continue;
      const j = posCur.get(idsOld[i]);
      if (j !== undefined && used[j] === 0) {
        out[i] = j + 1;
        used[j] = 1;
      }
    }
    // 4. por posición SOLO si la identidad vieja ya no existe en la versión vigente (cambio de clave en el sitio). Una fila vieja
    //    cuya identidad sigue existiendo (ya emparejada por otra) es una ocurrencia desplazada por un borrado: queda como borrada.
    for (let i = 0; i < rowsOld.length && i < rowsCur.length; i++) {
      if (out[i] === 0 && used[i] === 0 && !posCur.has(idsOld[i])) {
        out[i] = i + 1;
        used[i] = 1;
      }
    }
  }
  if (cacheable) {
    let m = alignMemo.get(run);
    if (!m) alignMemo.set(run, (m = new Map()));
    m.set(k, out);
  }
  return out;
}

/** `'physical'` si todas las fuentes de la línea base se alinearon por identidad física; `'heuristic'` si alguna cayó al respaldo. */
function alignmentOf(run: PipelineRun, plan: VersionPlan, sources: readonly SourceAgg[]): 'physical' | 'heuristic' {
  const lk = lookupOf(run);
  const seen = new Set<string>();
  for (const s of sources) {
    const key = `${s.dataset}@${s.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const old = lk.versionByKey.get(key);
    const curVersion = plan.versionOf.get(s.dataset);
    const cur = curVersion === undefined ? undefined : lk.versionByKey.get(`${s.dataset}@${curVersion}`);
    if (!old || !cur || old.version === cur.version) continue;
    if (!physicalMaps.has(alignRows(run, old, cur))) return 'heuristic';
  }
  return 'physical';
}

/** Ordinal actual (en la versión vigente del plan) de una fuente de la línea base; 0 si la fila ya no existe en la fuente. */
function currentOrdinal(run: PipelineRun, plan: VersionPlan, s: SourceAgg): number {
  const lk = lookupOf(run);
  const old = lk.versionByKey.get(`${s.dataset}@${s.version}`);
  const curVersion = plan.versionOf.get(s.dataset);
  const cur = curVersion === undefined ? undefined : lk.versionByKey.get(`${s.dataset}@${curVersion}`);
  if (!old || !cur) return s.ordinal;
  return alignRows(run, old, cur)[s.ordinal - 1] ?? 0;
}

const MAX_FORWARD_HOPS = 12;
/**
 * Destino actual de una fila de la línea base que ya no contribuye. Si su identidad (clave#ocurrencia) ya no está en la
 * versión actual de la fuente, fue borrada (`removed`); si sigue en ella, se avanza por la procedencia de la ejecución actual
 * hasta la primera operación que la excluye (regla, duplicado, huérfana). Sin destino identificable: `unknown`.
 */
function dispositionOf(run: PipelineRun, plan: VersionPlan, s: SourceAgg): RootCauseDisposition {
  const lk = lookupOf(run);
  const old = lk.versionByKey.get(`${s.dataset}@${s.version}`);
  const curVersion = plan.versionOf.get(s.dataset);
  const cur = curVersion === undefined ? undefined : lk.versionByKey.get(`${s.dataset}@${curVersion}`);
  if (!old || !cur || curVersion === undefined) return { kind: 'unknown' };
  // La fila se sigue por su posición en la fuente (alineación entre versiones), no por clave#ocurrencia.
  let o = alignRows(run, old, cur)[s.ordinal - 1] ?? 0;
  if (o === 0) return { kind: 'removed' };
  const idx = getGraphIndex(run);
  let ds = s.dataset;
  let v = curVersion;
  for (let hop = 0; hop < MAX_FORWARD_HOPS; hop++) {
    let advanced = false;
    for (const P of idx.prov.byInput.get(`${ds}@${v}`) ?? []) {
      const slot = P.inputs.findIndex((i) => i.dataset === ds && i.version === v);
      if (slot < 0) continue;
      const wanted = plan.versionOf.get(P.output.dataset);
      if (wanted !== undefined && P.output.version !== wanted) continue;
      const d = P.dispositions[slot]?.[o - 1];
      if (d !== undefined && d.kind !== 'passed') {
        if (d.kind === 'rejected') return { kind: 'rejected', ruleId: d.ruleId, ruleVersion: d.ruleVersion };
        if (d.kind === 'duplicate') return { kind: 'duplicate', ofOrdinal: d.ofOrdinal };
        if (d.kind === 'orphan') return { kind: 'orphan' };
        return { kind: 'unknown' };
      }
      const outs = forwardMap(P, true).get(forwardKey(slot, o));
      if (outs !== undefined && outs.length > 0) {
        ds = P.output.dataset;
        v = P.output.version;
        o = outs[0];
        advanced = true;
        break;
      }
    }
    if (!advanced) return { kind: 'unknown' };
  }
  return { kind: 'unknown' };
}
/**
 * Propagación de una fila de origen: cierre HACIA ADELANTE por procedencia (solo el bit `VALUE`) y, desde cada dataset alcanzado,
 * las tablas de consumo que lo leen. Se calcula desde el índice de procedencia (`forwardMap`), sin construir la capa completa de
 * registros del grafo (≈ 10^5 aristas con 10 000 filas), que era lo que dominaba el costo de `rootCause`.
 */
function propagate(run: PipelineRun, rec: NodeId, ctx: ResolvedContext): GraphResult | null {
  const m = /^rec:(.+)@(\d+)#(\d+)$/.exec(rec);
  if (!m) return null;
  const idx = getGraphIndex(run);
  const startVersion = lookupOf(run).versionByKey.get(`${m[1]}@${m[2]}`);
  if (!startVersion || Number(m[3]) < 1 || Number(m[3]) > startVersion.rowCount) return null;
  const startNode = nodeFor(rec);
  if (!startNode) return null;
  const { maxDepth, maxNodes, maxEdges } = ctx.limits;
  const nodes: LineageNode[] = [startNode];
  const edges: LineageEdge[] = [];
  const reached: GraphResult['reached'][number][] = [];
  const seen = new Set<string>([rec]);
  const seenEdge = new Set<string>();
  let frontier: { ds: string; v: number; o: number; id: NodeId }[] = [{ ds: m[1], v: Number(m[2]), o: Number(m[3]), id: rec }];
  let hiddenNodes = 0;
  let hiddenEdges = 0;
  let atDepth: number | null = null;
  for (let depth = 1; depth <= maxDepth && frontier.length > 0; depth++) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      for (const P of idx.prov.byInput.get(`${f.ds}@${f.v}`) ?? []) {
        const role = RECORD_VALUE_ROLE[P.op];
        if (role === null) continue;
        const runId = parseOpId(P.opId)?.runId ?? '';
        for (let slot = 0; slot < P.inputs.length; slot++) {
          if (P.inputs[slot].dataset !== f.ds || P.inputs[slot].version !== f.v) continue;
          for (const out of forwardMap(P, true).get(forwardKey(slot, f.o)) ?? []) {
            const to = formatRecordId({ dataset: P.output.dataset, version: P.output.version, ordinal: out });
            const e = edgeOf(f.id, to, 'value', role, [{ runId, opId: P.opId }], 'confirmed', 'run-evidence');
            if (seenEdge.has(e.id)) continue;
            seenEdge.add(e.id);
            if (edges.length >= maxEdges) {
              hiddenEdges++;
              atDepth ??= depth;
              continue;
            }
            edges.push(e);
            if (seen.has(to)) continue;
            seen.add(to);
            const node = nodeFor(to);
            if (!node) continue;
            if (nodes.length >= maxNodes) {
              hiddenNodes++;
              atDepth ??= depth;
              continue;
            }
            nodes.push(node);
            reached.push({ node, depth, pathKinds: ['value'], weakestStatus: 'confirmed' });
            next.push({ ds: P.output.dataset, v: P.output.version, o: out, id: to });
          }
        }
      }
    }
    frontier = next;
  }
  // Consumidores: tablas de consumo que leen un indicador alcanzado (aristas de valor de tabla).
  const s = idx.structural;
  const base = nodes.length;
  for (let i = 1; i < base; i++) {
    const n = nodes[i];
    if (!n.dataset || !n.id.startsWith('rec:')) continue;
    const t = s.nodeIndex.get(formatTableId(n.dataset));
    if (t === undefined) continue;
    const depth = reached[i - 1].depth;
    for (let k = s.csr.outStart[t]; k < s.csr.outStart[t + 1]; k++) {
      const e = s.edges[s.csr.outEdges[k]];
      const target = s.nodes[s.csr.edgeTo[s.csr.outEdges[k]]];
      if (e.kind !== 'value' || e.level !== 'table' || !target.dataset || DATASET_KIND_OF[target.dataset] !== 'consumer') continue;
      if (!edges.some((x) => x.id === e.id)) edges.push(e);
      if (!seen.has(target.id)) {
        seen.add(target.id);
        nodes.push(target);
        reached.push({ node: target, depth: depth + 1, pathKinds: ['value'], weakestStatus: e.status });
      }
    }
  }
  return { nodes, edges, reached, truncation: truncationOf({ totalNodes: nodes.length + hiddenNodes, totalEdges: edges.length + hiddenEdges, hiddenNodes, hiddenEdges, atDepth }), cycles: [] };
}

export function runRootCause(run: PipelineRun, q: Extract<LineageQuery, { kind: 'rootCause' }>, ctx: ResolvedContext): LineageResult<RootCauseResult> {
  if (q.expected !== undefined && !Number.isSafeInteger(q.expected)) return invalid('`expected` debe ser un entero seguro');
  if (q.expected === undefined && q.baseline === undefined) return { status: 'not-evaluable', reason: 'falta una línea base (baseline) o un valor esperado (expected): la causa raíz no se adivina' };
  const naive = ctx.resolution === 'naive-latest';
  const cur = resolveAsOf(run, undefined, ctx.resolution);
  if (!cur.ok) return invalid(cur.reason);
  const cell = resolveCell(run, q.cell, cur.plan);
  if (!cell.ok) return cell.status === 'invalid' ? invalid(cell.reason) : { status: 'not-evaluable', reason: cell.reason };
  if (cell.cell.state.kind !== 'value') return { status: 'not-evaluable', reason: 'la celda no tiene un valor numérico que explicar' };
  const observed = cell.cell.state.value;

  let baseValue: number | null = null;
  let baseChain: Chain | null = null;
  let baseCell: ReturnType<typeof resolveCell> | null = null;
  if (q.baseline !== undefined) {
    const bp = resolveAsOf(run, q.baseline, ctx.resolution);
    if (!bp.ok) return invalid(bp.reason);
    baseCell = resolveCell(run, { ...q.cell, version: undefined }, bp.plan);
    if (!baseCell.ok) return baseCell.status === 'invalid' ? invalid(baseCell.reason) : { status: 'not-evaluable', reason: 'la línea base no contiene la celda' };
    if (baseCell.cell.state.kind !== 'value') return { status: 'not-evaluable', reason: 'la celda no tiene valor en la línea base' };
    baseValue = baseCell.cell.state.value;
    const bc = buildChain(run, baseCell.cell, 'source', bp.plan, { naive, includeInformative: false });
    if (!bc.ok) return { status: 'not-evaluable', reason: `la línea base no es reconstruible: ${bc.reason}` };
    baseChain = bc.chain;
  }
  const expected = q.expected ?? baseValue;
  if (expected === null) return { status: 'not-evaluable', reason: 'no hay valor de referencia' };
  const delta = observed - expected;
  const chainOut = buildChain(run, cell.cell, 'source', cur.plan, { naive, includeInformative: ctx.hooks.includeInformativeInContributions === true });
  if (!chainOut.ok) return { status: 'not-evaluable', reason: `la cadena hasta el origen no es reconstruible: ${chainOut.reason}` };
  const chain = chainOut.chain;
  // Plan COHERENTE con la cadena: la versión de cada dataset que la cadena usa realmente (el camino via de cada fuente, de la fila de origen a la celda). Puede ser anterior a la última si una época posterior no cambió el valor; mezclarla con cur.plan descartaba la procedencia correcta.
  const chainVersions = new Map<DatasetId, number>();
  for (const x of chain.sources) {
    chainVersions.set(x.dataset, x.version);
    for (const id of x.via) {
      const m = /^rec:(.+)@(\d+)#\d+$/.exec(id);
      if (m) chainVersions.set(m[1] as DatasetId, Number(m[2]));
    }
  }
  const srcPlan: VersionPlan = { ...cur.plan, versionOf: new Map([...cur.plan.versionOf, ...chainVersions]) };
  const emptyProp: GraphResult = { nodes: [], edges: [], reached: [], truncation: { totalNodes: 0, shownNodes: 0, hiddenNodes: 0, totalEdges: 0, shownEdges: 0, hiddenEdges: 0, atDepth: null }, cycles: [] };
  if (delta === 0) return { status: 'ok', query: q, data: { candidates: [], totalCandidates: 0, truncated: false, alignment: 'none', propagation: emptyProp } };

  // Cada fuente de la línea base se identifica por su POSICIÓN ACTUAL en la fuente (alineación de filas entre versiones), no por
  // clave#ocurrencia: si una clave cambia, las ocurrencias se desplazan y la identidad ya no designa a la misma fila.
  const posKey = (s: SourceAgg, ordinal: number): string => (ordinal > 0 ? `${s.dataset}|${ordinal}` : `${s.dataset}|gone:${s.version}#${s.ordinal}`);
  const before = new Map<string, { s: SourceAgg; value: number }>();
  if (baseChain) for (const s of baseChain.sources) before.set(posKey(s, currentOrdinal(run, srcPlan, s)), { s, value: sourceValue(run, baseChain, s) ?? 0 });
  const raw: Cand[] = [];
  const present = new Set<string>();
  for (const s of chain.sources) {
    const after = sourceValue(run, chain, s);
    if (after === null) continue;
    const idn = posKey(s, s.ordinal);
    present.add(idn);
    const b = baseChain ? (before.get(idn)?.value ?? null) : null;
    if (baseChain && b === after) continue;
    let explains: boolean;
    if (baseChain) {
      const p = checkedMul(after - (b ?? 0), s.mult);
      explains = p.ok && p.value === delta;
    } else {
      const corrected = after - delta / s.mult;
      explains = Number.isInteger(corrected) && corrected >= 0;
    }
    raw.push({ s, before: b, after, explains, disposition: undefined, delta: Math.abs(after - (b ?? 0)) });
  }
  // Fuentes de la línea base que ya no contribuyen (borradas de la fuente, rechazadas por una regla, duplicadas o huérfanas):
  // son la causa de un desvío a la baja y no están en la cadena actual.
  if (baseChain && baseCell) {
    for (const [idn, { s, value }] of before) {
      if (present.has(idn)) continue;
      const p = checkedMul(0 - value, s.mult);
      raw.push({ s, before: value, after: 0, explains: p.ok && p.value === delta, missing: true, disposition: undefined, delta: Math.abs(value) });
    }
  }
  if (raw.length === 0) return { status: 'not-evaluable', reason: 'el desvío no se debe a ninguna fila de origen identificable: ninguna fuente de la cadena actual ni de la línea base cambió' };
  // Se ordena y se recorta ANTES de resolver claves (cada resolución de clave es de la versión, no de la fila: ya está memoizada).
  raw.sort((x, y) => Number(y.explains) - Number(x.explains) || y.delta - x.delta || x.s.ordinal - y.s.ordinal || (x.s.dataset < y.s.dataset ? -1 : x.s.dataset > y.s.dataset ? 1 : 0));
  const top: RootCauseCandidate[] = raw.slice(0, MAX_CANDIDATES).map((c) => {
    const v = lookupOf(run).versionByKey.get(`${c.s.dataset}@${c.s.version}`);
    // La disposición (avance por la procedencia) solo se resuelve para las candidatas que se informan, no para todas las retiradas.
    const disposition = c.missing ? dispositionOf(run, srcPlan, c.s) : c.disposition;
    return { source: { dataset: c.s.dataset, version: c.s.version, ordinal: c.s.ordinal, key: v ? (versionKeys(run, v)[c.s.ordinal - 1] ?? '') : '' }, column: chain.srcColumn, before: c.before, after: c.after, explainsDelta: c.explains, propagatedTo: [], ...(disposition ? { disposition } : {}) };
  });
  let propagation: GraphResult = emptyProp;
  const withProp = top.map((c, i) => {
    if (i >= PROPAGATE_TOP) return c;
    const g = propagate(run, formatRecordId(c.source), ctx);
    if (g === null) return c;
    if (i === 0) propagation = g;
    return { ...c, propagatedTo: g.reached.map((r) => r.node.id) };
  });
  void nodeFor;
  return { status: 'ok', query: q, data: { candidates: withProp, totalCandidates: raw.length, truncated: raw.length > withProp.length, alignment: baseChain ? alignmentOf(run, srcPlan, baseChain.sources) : 'none', propagation } };
}
