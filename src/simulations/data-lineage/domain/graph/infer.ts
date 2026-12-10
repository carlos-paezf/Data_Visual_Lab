/**
 * Inferencia DECLARADA de aristas `inferred` (O10): registro cerrado de tres reglas, cada una con id, descripción en
 * español, precondición explícita y `reason`. Determinista; nunca entra en `contributions`; nunca modifica el motor.
 *
 * Una arista inferida es una SUGERENCIA, jamás un hecho: lleva `status: 'inferred'`, evidencia vacía y su motivo.
 * Las reglas se aplican en orden y un par de columnas lo toma la primera regla que lo cubre.
 */
import { formatColumnId } from '../ids';
import type { DatasetId, EdgeRole } from '../contract';
import type { NodeId, PipelineRun, StatusReason } from '../types';

export interface InferredEdge {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly role: EdgeRole;
  readonly reason: StatusReason;
}

/** Tamaño máximo (filas) hasta el cual se comparan valores; por encima la regla de valores se omite (acotado). */
export const INFERENCE_MAX_ROWS = 5_000;

type ColType = 'number' | 'string' | 'empty' | 'mixed';
interface Side {
  readonly columns: readonly string[];
  readonly types: readonly ColType[];
  readonly values: readonly (readonly (string | number | null)[])[];
  readonly rows: number;
}

export interface InferenceContext {
  /** Pares (entrada, salida) de cada ejecución exitosa con evidencia perdida O presente: las reglas miran los datos. */
  readonly pairs: readonly { readonly input: Side; readonly output: Side; readonly datasetIn: DatasetId; readonly datasetOut: DatasetId }[];
  readonly has: (from: string, to: string) => boolean;
}

export interface InferenceRule {
  readonly id: 'name-type' | 'rename-position' | 'containment';
  readonly reason: StatusReason;
  /** Descripción para la interfaz (sin valores). */
  readonly description: string;
  readonly precondition: string;
  readonly apply: (ctx: InferenceContext) => readonly InferredEdge[];
}

function typeOf(col: readonly (string | number | null)[]): ColType {
  let t: ColType = 'empty';
  for (const v of col) {
    if (v === null) continue;
    const x: ColType = typeof v === 'number' ? 'number' : 'string';
    if (t === 'empty') t = x;
    else if (t !== x) return 'mixed';
  }
  return t;
}
const colEq = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const sortedKey = (col: readonly (string | number | null)[]): (string | number | null)[] => [...col].sort((x, y) => (x === y ? 0 : x === null ? -1 : y === null ? 1 : typeof x === typeof y ? (x < y ? -1 : 1) : typeof x === 'number' ? -1 : 1));

const mk = (di: DatasetId, ci: string, dout: DatasetId, co: string, role: EdgeRole, reason: StatusReason): InferredEdge => ({
  from: formatColumnId(di, ci),
  to: formatColumnId(dout, co),
  role,
  reason,
});

export const INFERENCE_RULES: readonly InferenceRule[] = Object.freeze([
  Object.freeze({
    id: 'name-type' as const,
    reason: 'inference:name-type' as const,
    description: 'La columna de salida tiene el mismo nombre y el mismo tipo que una columna de entrada de la misma ejecución.',
    precondition: 'mismo nombre, mismo tipo (número o texto) y sin arista de valor ya conocida',
    apply: (ctx: InferenceContext): readonly InferredEdge[] => {
      const out: InferredEdge[] = [];
      for (const p of ctx.pairs) {
        p.output.columns.forEach((c, ci) => {
          const k = p.input.columns.indexOf(c);
          if (k < 0 || ctx.has(`${p.datasetIn}.${c}`, `${p.datasetOut}.${c}`)) return;
          const t = p.output.types[ci];
          if ((t === 'number' || t === 'string') && t === p.input.types[k]) out.push(mk(p.datasetIn, c, p.datasetOut, c, 'copy', 'inference:name-type'));
        });
      }
      return out;
    },
  }),
  Object.freeze({
    id: 'rename-position' as const,
    reason: 'inference:rename-position' as const,
    description: 'La columna nueva ocupa la posición de una columna desaparecida, con el mismo tipo y el mismo multiconjunto de valores.',
    precondition: 'columna sin correspondencia por nombre, misma posición y tipo, mismos valores (hasta el tope de filas)',
    apply: (ctx: InferenceContext): readonly InferredEdge[] => {
      const out: InferredEdge[] = [];
      for (const p of ctx.pairs) {
        if (p.input.rows > INFERENCE_MAX_ROWS || p.output.rows > INFERENCE_MAX_ROWS || p.input.rows !== p.output.rows) continue;
        p.output.columns.forEach((c, pos) => {
          if (p.input.columns.includes(c)) return;
          const old = p.input.columns[pos];
          if (old === undefined || p.output.columns.includes(old)) return;
          if (ctx.has(`${p.datasetIn}.${old}`, `${p.datasetOut}.${c}`)) return;
          const t = p.output.types[pos];
          if ((t !== 'number' && t !== 'string') || t !== p.input.types[pos]) return;
          if (colEq(sortedKey(p.output.values[pos]), sortedKey(p.input.values[pos]))) out.push(mk(p.datasetIn, old, p.datasetOut, c, 'rename', 'inference:rename-position'));
        });
      }
      return out;
    },
  }),
  Object.freeze({
    id: 'containment' as const,
    reason: 'inference:containment' as const,
    description: 'Los valores distintos de la columna de salida están contenidos en los de una columna de entrada.',
    precondition: 'nombres distintos, mismo tipo y valores de salida contenidos en los de entrada (hasta el tope de filas)',
    apply: (ctx: InferenceContext): readonly InferredEdge[] => {
      const out: InferredEdge[] = [];
      for (const p of ctx.pairs) {
        if (p.input.rows > INFERENCE_MAX_ROWS || p.output.rows > INFERENCE_MAX_ROWS) continue;
        p.output.columns.forEach((c, ci) => {
          const t = p.output.types[ci];
          if (t !== 'number' && t !== 'string') return;
          const distinctOut = new Set(p.output.values[ci].filter((v) => v !== null));
          if (distinctOut.size === 0) return;
          p.input.columns.forEach((cin, k) => {
            if (cin === c || p.input.types[k] !== t || ctx.has(`${p.datasetIn}.${cin}`, `${p.datasetOut}.${c}`)) return;
            const distinctIn = new Set(p.input.values[k]);
            if ([...distinctOut].every((v) => distinctIn.has(v))) out.push(mk(p.datasetIn, cin, p.datasetOut, c, 'copy', 'inference:containment'));
          });
        });
      }
      return out;
    },
  }),
]);

function sideOf(run: PipelineRun, dataset: DatasetId, version: number): Side | null {
  const v = run.versions.find((x) => x.dataset === dataset && x.version === version);
  const rows = run.tables[`${dataset}@${version}`];
  if (!v || !rows) return null;
  const columns = v.schema;
  const values = columns.map((_, i) => rows.map((r) => (r[i] === undefined ? null : r[i])));
  return { columns, types: values.map(typeOf), values, rows: rows.length };
}

/** Aristas inferidas para `run`. `existing` contiene `dataset.columna|dataset.columna` de las aristas de valor ya conocidas. */
export function inferEdges(run: PipelineRun, existing: ReadonlySet<string>): readonly InferredEdge[] {
  const pairs: InferenceContext['pairs'][number][] = [];
  for (const r of run.runs) {
    if (r.status !== 'succeeded') continue;
    for (const i of r.inputs) {
      for (const o of r.outputs) {
        const si = sideOf(run, i.dataset, i.version);
        const so = sideOf(run, o.dataset, o.version);
        if (si && so) pairs.push({ input: si, output: so, datasetIn: i.dataset, datasetOut: o.dataset });
      }
    }
  }
  const taken = new Set<string>();
  const ctx: InferenceContext = { pairs, has: (a, b) => existing.has(`${a}|${b}`) || taken.has(`${a}|${b}`) };
  const out: InferredEdge[] = [];
  for (const rule of INFERENCE_RULES) {
    for (const e of rule.apply(ctx)) {
      const key = `${e.from.slice(4)}|${e.to.slice(4)}`;
      if (taken.has(key)) continue;
      taken.add(key);
      out.push(e);
    }
  }
  return out.sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.to < b.to ? -1 : a.to > b.to ? 1 : 0));
}
