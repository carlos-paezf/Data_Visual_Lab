/**
 * Procedencia por fila: validación estructural de los `RowProvenance` (entrada no confiable), índices por versión de
 * salida y de entrada, y materialización de la capa de REGISTRO del grafo bajo demanda (O5).
 *
 * Las aristas de registro no se guardan en la ejecución (serían millones de objetos): se derivan del CSR. Cada bit de la
 * máscara de roles se materializa como una arista (`ROW_ROLE_EDGE`; `VALUE` toma el rol de `RECORD_VALUE_ROLE[op]`).
 * Las filas excluidas emiten `filter/predicate` hacia un nodo de decisión `dec:` y su relación informativa.
 */
import { RECORD_VALUE_ROLE, ROW_ROLE, ROW_ROLE_ALL, ROW_ROLE_EDGE } from '../contract';
import type { EdgeKind, EdgeRole } from '../contract';
import { formatDecisionId, formatEdgeId, formatRecordId, formatRuleNodeId, formatUnknownId, formatVersionKey, formatVersionNodeId, isPositiveInt, parseOpId } from '../ids';
import type { EvidenceRef, LineageEdge, LineageNode, NodeId, PipelineRun, RowProvenance, VersionRef } from '../types';
import { nodeFor } from './nodes';

const MAX_INPUTS = 16;
const MAX_ORDINAL = 2 ** 40;
/** Tope de filas para las que se materializa una arista desconocida por ejecución con evidencia perdida. */
export const MAX_UNKNOWN_ROWS = 100_000;

/** `true` si el `RowProvenance` es estructuralmente coherente (CSR bien formado, índices en rango, máscaras válidas). */
export function isValidProvenance(p: RowProvenance): boolean {
  try {
    if (parseOpId(p.opId) === null) return false;
    if (!Array.isArray(p.inputs) || p.inputs.length === 0 || p.inputs.length > MAX_INPUTS) return false;
    const { offsets, slots, ordinals, roleMasks } = p;
    if (!Array.isArray(offsets) || offsets.length < 1 || offsets[0] !== 0) return false;
    const len = slots.length;
    if (ordinals.length !== len || roleMasks.length !== len || offsets[offsets.length - 1] !== len) return false;
    for (let i = 1; i < offsets.length; i++) if (!Number.isInteger(offsets[i]) || offsets[i] < offsets[i - 1]) return false;
    for (let j = 0; j < len; j++) {
      const s = slots[j];
      if (!Number.isInteger(s) || s < 0 || s >= p.inputs.length) return false;
      if (!isPositiveInt(ordinals[j]) || ordinals[j] > MAX_ORDINAL) return false;
      const m = roleMasks[j];
      if (!Number.isInteger(m) || m < 0 || m > ROW_ROLE_ALL) return false;
    }
    if (!Array.isArray(p.dispositions) || p.dispositions.length !== p.inputs.length) return false;
    return true;
  } catch {
    return false;
  }
}

export interface ProvIndex {
  readonly valid: readonly RowProvenance[];
  readonly malformed: number;
  /** Clave `dataset@versión` de la salida → procedencias que la producen. */
  readonly byOutput: ReadonlyMap<string, readonly RowProvenance[]>;
  readonly byInput: ReadonlyMap<string, readonly RowProvenance[]>;
}

const safeKey = (ref: VersionRef): string | null => {
  try {
    return formatVersionKey(ref);
  } catch {
    return null;
  }
};

export function buildProvIndex(run: PipelineRun): ProvIndex {
  const valid: RowProvenance[] = [];
  const byOutput = new Map<string, RowProvenance[]>();
  const byInput = new Map<string, RowProvenance[]>();
  let malformed = 0;
  const push = (m: Map<string, RowProvenance[]>, k: string, p: RowProvenance): void => {
    const a = m.get(k);
    if (a) a.push(p);
    else m.set(k, [p]);
  };
  for (const p of run.provenance) {
    const ok = isValidProvenance(p);
    const outKey = ok ? safeKey(p.output) : null;
    const inKeys = ok ? p.inputs.map(safeKey) : [];
    if (!ok || outKey === null || inKeys.some((k) => k === null)) {
      malformed++;
      continue;
    }
    valid.push(p);
    push(byOutput, outKey, p);
    for (const k of new Set(inKeys as string[])) push(byInput, k, p);
  }
  return { valid, malformed, byOutput, byInput };
}

const FORWARD_BASE = 16;
const forwardCache = new WeakMap<RowProvenance, ReadonlyMap<number, readonly number[]>>();
const forwardValueCache = new WeakMap<RowProvenance, ReadonlyMap<number, readonly number[]>>();
/** Mapa entrada → filas de salida de una procedencia (clave `ordinal·16 + slot`), solo con el bit `VALUE` si `valueOnly`. */
export function forwardMap(p: RowProvenance, valueOnly: boolean): ReadonlyMap<number, readonly number[]> {
  const cache = valueOnly ? forwardValueCache : forwardCache;
  const hit = cache.get(p);
  if (hit) return hit;
  const m = new Map<number, number[]>();
  for (let i = 0; i + 1 < p.offsets.length; i++) {
    for (let j = p.offsets[i]; j < p.offsets[i + 1]; j++) {
      if (valueOnly && (p.roleMasks[j] & ROW_ROLE.VALUE) === 0) continue;
      const key = p.ordinals[j] * FORWARD_BASE + p.slots[j];
      const a = m.get(key);
      if (a) a.push(i + 1);
      else m.set(key, [i + 1]);
    }
  }
  cache.set(p, m);
  return m;
}
export const forwardKey = (slot: number, ordinal: number): number => ordinal * FORWARD_BASE + slot;

export interface RecordLayer {
  readonly nodes: readonly LineageNode[];
  readonly edges: readonly LineageEdge[];
  /** Aristas de registro descartadas por repetidas (mismo id). */
  readonly duplicates: number;
}

export const edgeOf = (from: NodeId, to: NodeId, kind: EdgeKind, role: EdgeRole, ev: readonly EvidenceRef[], status: LineageEdge['status'], reason: LineageEdge['reason'], extra: Partial<LineageEdge> = {}): LineageEdge => ({
  id: formatEdgeId({ from, kind, role, to }),
  from,
  to,
  kind,
  role,
  level: 'record',
  status,
  reason,
  evidence: ev,
  ...extra,
});

export function buildRecordLayer(run: PipelineRun, prov: ProvIndex, lostSkipTo?: ReadonlySet<string>): RecordLayer {
  const edges = new Map<string, LineageEdge>();
  const nodes = new Map<string, LineageNode>();
  let duplicates = 0;
  const addNode = (id: string): void => {
    if (nodes.has(id)) return;
    const n = nodeFor(id);
    if (n) nodes.set(id, n);
  };
  const add = (e: LineageEdge): void => {
    if (edges.has(e.id)) {
      duplicates++;
      return;
    }
    edges.set(e.id, e);
    addNode(e.from);
    addNode(e.to);
  };
  const rec = (ref: VersionRef, ordinal: number): NodeId => formatRecordId({ dataset: ref.dataset, version: ref.version, ordinal });

  for (const p of prov.valid) {
    const runId = parseOpId(p.opId)?.runId ?? '';
    const ev: EvidenceRef[] = [{ runId, opId: p.opId }];
    const valueRole = RECORD_VALUE_ROLE[p.op];
    for (let i = 0; i + 1 < p.offsets.length; i++) {
      const out = rec(p.output, i + 1);
      for (let j = p.offsets[i]; j < p.offsets[i + 1]; j++) {
        const from = rec(p.inputs[p.slots[j]], p.ordinals[j]);
        const mask = p.roleMasks[j];
        if ((mask & ROW_ROLE.VALUE) !== 0 && valueRole !== null) add(edgeOf(from, out, 'value', valueRole, ev, 'confirmed', 'run-evidence'));
        if ((mask & ROW_ROLE.FILTER) !== 0) add(edgeOf(from, out, ROW_ROLE_EDGE.FILTER.kind, ROW_ROLE_EDGE.FILTER.role, ev, 'confirmed', 'run-evidence'));
        if ((mask & ROW_ROLE.JOIN_KEY) !== 0) add(edgeOf(from, out, ROW_ROLE_EDGE.JOIN_KEY.kind, ROW_ROLE_EDGE.JOIN_KEY.role, ev, 'confirmed', 'run-evidence', { cardinality: 'N:1' }));
        if ((mask & ROW_ROLE.GROUP_KEY) !== 0) add(edgeOf(from, out, ROW_ROLE_EDGE.GROUP_KEY.kind, ROW_ROLE_EDGE.GROUP_KEY.role, ev, 'confirmed', 'run-evidence', { cardinality: 'N:1' }));
      }
    }
    // Filas excluidas: decisión + relación informativa (sujeto → evidencia).
    p.dispositions.forEach((col, slot) => {
      const input = p.inputs[slot];
      col.forEach((d, k) => {
        if (d.kind === 'passed') return;
        const ordinal = k + 1;
        const subject = rec(input, ordinal);
        const dec = formatDecisionId(p.opId, ordinal);
        add(edgeOf(subject, dec, 'filter', 'predicate', ev, 'confirmed', 'run-evidence'));
        if (d.kind === 'rejected') {
          try {
            add(edgeOf(subject, formatRuleNodeId(d.ruleId, d.ruleVersion), 'informative', 'rejected-by', ev, 'confirmed', 'run-evidence'));
          } catch {
            /* regla con id no canónico: la decisión basta */
          }
        } else if (d.kind === 'duplicate') {
          if (Number.isInteger(d.ofOrdinal) && d.ofOrdinal >= 1) add(edgeOf(subject, rec(input, d.ofOrdinal), 'informative', 'duplicate-of', ev, 'confirmed', 'run-evidence', { conflict: !d.exact }));
        } else if (d.kind === 'orphan') {
          const other = p.inputs.find((_, s) => s !== slot);
          add(edgeOf(subject, other ? formatVersionNodeId(other) : dec, 'informative', 'orphan-of', ev, 'confirmed', 'run-evidence'));
        }
      });
    });
  }

  // Ejecuciones con evidencia perdida (E6): el registro queda DESCONOCIDO, hacia el centinela `unk:<dataset de entrada>`.
  for (const r of run.runs) {
    if (r.evidencePresent) continue;
    for (const out of r.outputs) {
      const v = run.versions.find((x) => x.dataset === out.dataset && x.version === out.version);
      const rows = Math.min(v?.rowCount ?? 0, MAX_UNKNOWN_ROWS);
      const key = safeKey(out);
      if (key === null || (lostSkipTo && lostSkipTo.has(key))) continue;
      for (const input of r.inputs) {
        const unk = formatUnknownId(input.dataset);
        for (let o = 1; o <= rows; o++) add(edgeOf(unk, rec(out, o), 'value', 'copy', [], 'unknown', 'no-evidence'));
      }
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()], duplicates };
}
