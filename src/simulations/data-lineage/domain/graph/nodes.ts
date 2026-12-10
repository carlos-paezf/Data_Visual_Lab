/**
 * Construcción de nodos a partir de su id canónico. La etiqueta NUNCA contiene valores de celda (I13): solo nombres de
 * dataset y de columna, versiones y ordinales.
 */
import { parseNodeId } from '../ids';
import type { ParsedNode } from '../ids';
import type { DatasetId, Level } from '../contract';
import type { LineageNode, NodeId } from '../types';

export function levelOfParsed(p: ParsedNode): Level {
  switch (p.kind) {
    case 'col':
      return 'column';
    case 'rec':
    case 'dec':
      return 'record';
    case 'run':
    case 'ver':
      return 'run';
    default:
      return 'table';
  }
}

export function labelOfParsed(p: ParsedNode): string {
  switch (p.kind) {
    case 'tbl':
      return p.dataset;
    case 'col':
      return `${p.dataset}.${p.column}`;
    case 'rec':
      return `${p.dataset} v${p.version} #${p.ordinal}`;
    case 'ver':
      return `${p.dataset} v${p.version}`;
    case 'run':
      return `Ejecución ${p.runId}`;
    case 'rule':
      return `Regla ${p.ruleId} v${p.version}`;
    case 'dec':
      return `Decisión ${p.opId} #${p.ordinal}`;
    case 'unk':
      return `Desconocido: ${p.dataset}`;
  }
}

/** Nodo para un id canónico, o `null` si el id no lo es. */
export function nodeFor(id: string): LineageNode | null {
  const p = parseNodeId(id);
  if (p === null) return null;
  return {
    id: id as NodeId,
    level: levelOfParsed(p),
    label: labelOfParsed(p),
    ...('dataset' in p ? { dataset: p.dataset } : {}),
    ...(p.kind === 'col' ? { column: p.column } : {}),
    ...(p.kind === 'rec' || p.kind === 'ver' ? { version: p.version } : {}),
    ...(p.kind === 'rec' ? { ordinal: p.ordinal } : {}),
  };
}

/** Dataset al que pertenece un id de nodo (`tbl`, `col`, `rec`, `ver`, `unk`), si lo tiene. */
export function datasetOfNode(id: string): DatasetId | null {
  const p = parseNodeId(id);
  return p !== null && 'dataset' in p ? p.dataset : null;
}
