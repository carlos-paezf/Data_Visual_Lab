/**
 * Análisis del catálogo declarado (O12): `parseCatalog` valida una entrada no confiable y la rechaza CON MOTIVO.
 *
 * Rechaza: forma incorrecta, tamaño por encima de `MAX_CATALOG_EDGES`, ids de nodo no canónicos, rol que no corresponde
 * al tipo de arista, extremos que no concuerdan con el nivel, autobucles, aristas duplicadas, aristas a nodos
 * inexistentes (si se da `knownNodes`) y clasificaciones inválidas. Los motivos nombran la POSICIÓN y el campo, nunca el
 * contenido recibido (I13: la entrada puede traer valores restringidos).
 *
 * Un ciclo NO se rechaza (el incidente 8 es un catálogo cíclico): se informa en `warnings` y los recorridos son seguros.
 */
import { CLASSIFICATIONS, isRoleValidForKind } from '../contract';
import type { Classification, EdgeRole } from '../contract';
import { isDatasetId, isValidColumnName, parseNodeId } from '../ids';
import { MAX_CATALOG_EDGES } from '../limits';
import type { CatalogEdge, DeclaredCatalog, NodeId } from '../types';
import { buildCsr } from './csr';
import { findCycles } from './scc';

export const MAX_CATALOG_CLASSIFICATIONS = 5_000;
const MAX_REASONS = 20;
const CATALOG_KINDS = ['value', 'control', 'filter', 'integration'] as const;

export type CatalogParseResult =
  | { readonly ok: true; readonly catalog: DeclaredCatalog; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly reasons: readonly string[] };

export interface ParseCatalogOptions {
  /** Si se da, toda arista debe unir nodos de este conjunto (las reglas `rule:` se comparan sin versión). */
  readonly knownNodes?: ReadonlySet<string>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
const stripRuleVersion = (id: string): string => (id.startsWith('rule:') ? id.slice(0, id.lastIndexOf('@') >= 0 ? id.lastIndexOf('@') : id.length) : id);

export function parseCatalog(input: unknown, options: ParseCatalogOptions = {}): CatalogParseResult {
  const reasons: string[] = [];
  const reject = (r: string): void => {
    if (reasons.length < MAX_REASONS) reasons.push(r);
    else if (reasons.length === MAX_REASONS) reasons.push('hay más motivos de rechazo');
  };
  if (!isRecord(input)) return { ok: false, reasons: ['el catálogo debe ser un objeto con `edges`'] };
  const rawEdges = input.edges;
  if (!Array.isArray(rawEdges)) return { ok: false, reasons: ['`edges` debe ser una lista'] };
  if (rawEdges.length > MAX_CATALOG_EDGES) return { ok: false, reasons: [`el catálogo tiene demasiadas aristas (el máximo es ${MAX_CATALOG_EDGES})`] };

  const edges: CatalogEdge[] = [];
  const seen = new Set<string>();
  const known = options.knownNodes;
  rawEdges.forEach((raw, i) => {
    const at = `arista ${i}`;
    if (!isRecord(raw)) return reject(`${at}: debe ser un objeto`);
    const { from, to, level, kind, role } = raw;
    if (typeof from !== 'string' || typeof to !== 'string') return reject(`${at}: \`from\` y \`to\` deben ser cadenas`);
    const pf = parseNodeId(from);
    const pt = parseNodeId(to);
    if (pf === null) return reject(`${at}: \`from\` no es un id de nodo canónico`);
    if (pt === null) return reject(`${at}: \`to\` no es un id de nodo canónico`);
    if (level !== 'table' && level !== 'column') return reject(`${at}: \`level\` debe ser 'table' o 'column'`);
    if (typeof kind !== 'string' || !(CATALOG_KINDS as readonly string[]).includes(kind)) return reject(`${at}: \`kind\` no es válido para el catálogo`);
    if (typeof role !== 'string' || !isRoleValidForKind(kind as (typeof CATALOG_KINDS)[number], role)) return reject(`${at}: \`role\` no corresponde al tipo de arista`);
    const wanted = level === 'table' ? 'tbl' : 'col';
    if (pt.kind !== wanted) return reject(`${at}: el destino no concuerda con el nivel`);
    if (pf.kind !== wanted && !(pf.kind === 'rule' && kind === 'control')) return reject(`${at}: el origen no concuerda con el nivel`);
    if (from === to) return reject(`${at}: autobucle (un nodo no puede depender de sí mismo)`);
    const key = `${from}|${kind}|${role}|${to}`;
    if (seen.has(key)) return reject(`${at}: arista duplicada`);
    if (known) {
      const ok = (id: string): boolean => known.has(id) || (id.startsWith('rule:') && [...known].some((k) => stripRuleVersion(k) === stripRuleVersion(id)));
      if (!ok(from) || !ok(to)) return reject(`${at}: une un nodo inexistente`);
    }
    seen.add(key);
    edges.push({ from: from as NodeId, to: to as NodeId, level, kind: kind as CatalogEdge['kind'], role: role as EdgeRole });
  });

  const classification: Record<string, Classification> = {};
  const rawClass = input.classification;
  if (rawClass !== undefined) {
    if (!isRecord(rawClass)) reject('`classification` debe ser un objeto');
    else {
      const keys = Object.keys(rawClass);
      if (keys.length > MAX_CATALOG_CLASSIFICATIONS) reject('`classification` tiene demasiadas entradas');
      else {
        keys.forEach((k, i) => {
          const dot = k.lastIndexOf('.');
          const v = rawClass[k];
          if (dot <= 0 || !isDatasetId(k.slice(0, dot)) || !isValidColumnName(k.slice(dot + 1))) return reject(`clasificación ${i}: la clave no es \`<dataset>.<columna>\``);
          if (typeof v !== 'string' || !(CLASSIFICATIONS as readonly string[]).includes(v)) return reject(`clasificación ${i}: valor no válido`);
          classification[k] = v as Classification;
        });
      }
    }
  }
  if (reasons.length > 0) return { ok: false, reasons };

  const warnings: string[] = [];
  const cycles = catalogCycleCount(edges);
  if (cycles > 0) warnings.push(`el catálogo declara ${cycles} componente(s) cíclica(s): los recorridos terminan y el ciclo se informa con su camino`);
  return { ok: true, catalog: { edges, classification }, warnings };
}

/** Número de componentes cíclicas del catálogo (autobucles incluidos). Iterativo. */
export function catalogCycleCount(edges: readonly CatalogEdge[]): number {
  const index = new Map<string, number>();
  const idx = (id: string): number => {
    let v = index.get(id);
    if (v === undefined) {
      v = index.size;
      index.set(id, v);
    }
    return v;
  };
  const from: number[] = [];
  const to: number[] = [];
  for (const e of edges) {
    from.push(idx(e.from));
    to.push(idx(e.to));
  }
  return findCycles(buildCsr(index.size, from, to), 0).cyclicComponents;
}
