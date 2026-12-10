/**
 * Análisis de impacto (A5, I6, I7): POTENCIAL en dos fases con ensanchamiento y EFECTIVO por reejecución completa.
 *
 * Fase 1 (columnas): BFS sobre estados (nodo, ¿camino no local?) siguiendo `value`, `filter`, `control` e `integration`.
 *   Una arista `integration` o `control` cambia la pertenencia o la asignación de grupo de OTRAS filas: toda columna del
 *   dataset destino queda alcanzada y marcada «no local». `filter/predicate` decide la pertenencia de la propia fila (el
 *   cierre por registros ya la cubre), así que no ensancha. Un cambio sobre una fila ya excluida (rechazada, duplicada o
 *   huérfana) puede hacerla entrar: ensancha desde el principio.
 * Fase 2 (registros): si un dataset solo se alcanza por caminos locales, se estrecha a las filas del cierre por procedencia
 *   (solo bit `VALUE`), con `narrowing: 'record'`; si se alcanza por un camino no local, se ensancha a TODAS sus filas con
 *   `narrowing: 'column-wide'`. Las relaciones `duplicate-of` se recorren al revés (el duplicado sustituye al original).
 *
 * Efectivo: `ctx.rerun` con la configuración + una época con el cambio; se compara la última versión de cada dataset por
 * CLAVE DE NEGOCIO (no por ordinal). `falseNegatives = efectivo \ potencial` (≠ ∅ ⇒ linaje incompleto) y
 * `reachableUnchanged = potencial \ efectivo`. Las filas NUEVAS del efectivo se cuentan contra el potencial a nivel de dataset.
 * No hay motor incremental: se informa `rowsToReprocess` (filas del potencial) frente a `rowsTotal`.
 */
import { CHANGE_KINDS, DATASET_IDS, DATASET_KIND_OF, EDGE_KINDS, LEVELS } from '../contract';
import type { Change, DatasetId, EdgeKind, Level, PipelineConfig, SourceId } from '../contract';
import { MAX_DERIVED_ROWS } from '../limits';
import { formatRecordId, formatTableId, isPositiveInt, isValidColumnName, isValidKebab, normalizeRowSel, resolveRowSel } from '../ids';
import { getGraphIndex } from '../graph/adjacency';
import { forwardKey, forwardMap } from '../graph/records';
import { nodeFor } from '../graph/nodes';
import type { CellState, ImpactItem, ImpactResult, LineageNode, LineageQuery, LineageResult, PipelineRun, RowProvenance, Truncation } from '../types';
import { KEY_COLUMNS, lookupOf, measureColumnOf, tableOf, versionIdentities, versionKeys } from './datasets';
import { invalid } from './graphQueries';
import type { ResolvedContext } from './policy';

const PHASE1_KINDS: ReadonlySet<EdgeKind> = new Set(['value', 'control', 'filter', 'integration']);
const bit = (k: EdgeKind): number => 1 << EDGE_KINDS.indexOf(k);
const kindsOf = (m: number): EdgeKind[] => EDGE_KINDS.filter((k) => (m & bit(k)) !== 0);
const SOURCE_DATASET: Readonly<Record<SourceId, DatasetId>> = { ventas: 'ventas.transacciones', clientes: 'crm.clientes' };
const ABSENT: CellState = { kind: 'absent', reason: 'no-group-rows' };
export const MAX_DATASET_ROWS_FOR_DIFF = MAX_DERIVED_ROWS;

interface Seeds {
  readonly nodes: readonly string[];
  readonly initialFlag: 0 | 1;
  /** Fila de origen cambiada (para el cierre por registros). */
  readonly row: { readonly dataset: DatasetId; readonly version: number; readonly ordinal: number } | null;
  /** Datasets de origen enteros afectados (rename-column, drop-source). */
  readonly wholeSource: DatasetId | null;
}

function validateChange(c: unknown): string | null {
  if (typeof c !== 'object' || c === null) return 'el cambio debe ser un objeto';
  const ch = c as Record<string, unknown>;
  if (typeof ch.kind !== 'string' || !(CHANGE_KINDS as readonly string[]).includes(ch.kind)) return 'el tipo de cambio no es válido';
  const srcOk = ch.source === 'ventas' || ch.source === 'clientes';
  switch (ch.kind) {
    case 'set-cell':
      if (!srcOk || typeof ch.column !== 'string' || !isValidColumnName(ch.column)) return 'set-cell necesita una fuente y una columna válidas';
      if (typeof ch.row !== 'object' || ch.row === null || normalizeRowSel(ch.row as never) === null) return 'el selector de fila no es válido';
      if (!(ch.value === null || typeof ch.value === 'string' || typeof ch.value === 'number')) return 'el valor nuevo no es un escalar';
      if (typeof ch.value === 'number' && !Number.isSafeInteger(ch.value)) return 'el valor nuevo no es un entero seguro';
      return null;
    case 'delete-row':
    case 'duplicate-row':
      if (!srcOk) return 'la fuente no es válida';
      return typeof ch.row === 'object' && ch.row !== null && normalizeRowSel(ch.row as never) !== null ? null : 'el selector de fila no es válido';
    case 'set-rule': {
      const r = ch.rule as Record<string, unknown> | null;
      if (typeof r !== 'object' || r === null || !isValidKebab(r.id) || !isPositiveInt(r.version) || typeof r.column !== 'string' || !isValidColumnName(r.column)) return 'la regla no es válida';
      if (typeof r.min !== 'number' || !Number.isSafeInteger(r.min) || typeof r.inclusive !== 'boolean') return 'la regla no es válida';
      return null;
    }
    case 'rename-column':
      return srcOk && typeof ch.from === 'string' && isValidColumnName(ch.from) && typeof ch.to === 'string' && isValidColumnName(ch.to) ? null : 'el renombre no es válido';
    case 'drop-source':
      return srcOk ? null : 'la fuente no es válida';
    default:
      return 'el tipo de cambio no es válido';
  }
}

const dupIndex = new WeakMap<RowProvenance, Map<number, number[]>>();
function duplicatesOf(p: RowProvenance, slot: number): Map<number, number[]> {
  let all = dupIndex.get(p);
  if (!all) {
    all = new Map();
    p.dispositions.forEach((col, s) => {
      col.forEach((d, k) => {
        if (d.kind !== 'duplicate') return;
        const key = s * 2 ** 40 + d.ofOrdinal;
        const a = all?.get(key);
        if (a) a.push(k + 1);
        else all?.set(key, [k + 1]);
      });
    });
    dupIndex.set(p, all);
  }
  const out = new Map<number, number[]>();
  for (const [k, v] of all) if (Math.floor(k / 2 ** 40) === slot) out.set(k - slot * 2 ** 40, v);
  return out;
}

function isExcludedSomewhere(prov: ReadonlyMap<string, readonly RowProvenance[]>, ds: DatasetId, version: number, ordinal: number): boolean {
  for (const p of prov.get(`${ds}@${version}`) ?? []) {
    for (let s = 0; s < p.inputs.length; s++) {
      if (p.inputs[s].dataset !== ds || p.inputs[s].version !== version) continue;
      const d = p.dispositions[s]?.[ordinal - 1];
      if (d && d.kind !== 'passed') return true;
    }
  }
  return false;
}

export function runImpact(run: PipelineRun, q: Extract<LineageQuery, { kind: 'impact' }>, ctx: ResolvedContext): LineageResult<ImpactResult> {
  const bad = validateChange(q.change);
  if (bad) return invalid(bad);
  if (q.mode !== 'potential' && q.mode !== 'effective') return invalid('`mode` debe ser potential o effective');
  const level: Level = q.level ?? 'record';
  if (level !== 'record' && level !== 'column' && level !== 'table') return invalid(`\`level\` debe ser uno de ${LEVELS.filter((l) => l !== 'run').join(', ')}`);
  const change: Change = q.change;
  const idx = getGraphIndex(run);
  const lk = lookupOf(run);
  const layer = idx.structural;
  const g = layer.csr;

  // ---- Semillas ----
  const srcOf = (c: Change): DatasetId | null => ('source' in c ? SOURCE_DATASET[c.source] : null);
  const srcDs = srcOf(change);
  const srcVersion = srcDs ? lk.latest.get(srcDs) : undefined;
  if (srcDs && !srcVersion) return { status: 'not-evaluable', reason: 'la fuente no tiene ninguna versión' };
  const allColumns = (ds: DatasetId): string[] => (idx.columnsOf.get(ds) ?? []).map((i) => layer.nodes[i].id);
  let seeds: Seeds;
  if (change.kind === 'set-rule') {
    const ruleNodes = layer.nodes.filter((n) => n.id.startsWith(`rule:${change.rule.id}@`)).map((n) => n.id as string);
    const fallback = layer.nodeIndex.has(formatTableId('val.transacciones')) ? [formatTableId('val.transacciones') as string] : [];
    seeds = { nodes: ruleNodes.length > 0 ? ruleNodes : fallback, initialFlag: 1, row: null, wholeSource: null };
  } else if (srcDs && srcVersion) {
    const nodes = [formatTableId(srcDs) as string];
    if (change.kind === 'set-cell' || change.kind === 'rename-column') nodes.push(`col:${srcDs}.${change.kind === 'set-cell' ? change.column : change.from}`);
    else nodes.push(...allColumns(srcDs));
    if ((change.kind === 'set-cell' || change.kind === 'rename-column') && !srcVersion.schema.includes(change.kind === 'set-cell' ? change.column : change.from)) return invalid('la columna no existe en la fuente');
    if (change.kind === 'rename-column' && srcVersion.schema.includes(change.to)) return invalid('la columna de destino ya existe');
    let row: Seeds['row'] = null;
    if (change.kind === 'set-cell' || change.kind === 'delete-row' || change.kind === 'duplicate-row') {
      const ordinal = resolveRowSel(versionKeys(run, srcVersion), change.row);
      if (ordinal === null) return invalid('la fila no existe en la fuente');
      row = { dataset: srcDs, version: srcVersion.version, ordinal };
    }
    const widen = change.kind === 'rename-column' || change.kind === 'drop-source' || change.kind === 'duplicate-row' || (row !== null && isExcludedSomewhere(idx.prov.byInput, row.dataset, row.version, row.ordinal));
    seeds = { nodes, initialFlag: widen ? 1 : 0, row, wholeSource: change.kind === 'rename-column' || change.kind === 'drop-source' ? srcDs : null };
  } else {
    return invalid('el cambio no es válido');
  }

  // ---- Fase 1: BFS sobre (nodo, bandera no local) ----
  const seen = new Uint8Array(g.n * 2);
  const mask = new Int32Array(g.n * 2);
  const queue: number[] = [];
  const enqueue = (node: number, flag: number, m: number): void => {
    const s = node * 2 + flag;
    if (seen[s] === 1) return;
    seen[s] = 1;
    mask[s] = m;
    queue.push(s);
  };
  const seedIdx = new Set<number>();
  for (const id of seeds.nodes) {
    const i = layer.nodeIndex.get(id);
    if (i === undefined) continue;
    seedIdx.add(i);
    enqueue(i, seeds.initialFlag, 0);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const s = queue[qi];
    const u = s >> 1;
    const f = s & 1;
    for (let k = g.outStart[u]; k < g.outStart[u + 1]; k++) {
      const eIdx = g.outEdges[k];
      const e = layer.edges[eIdx];
      if (!PHASE1_KINDS.has(e.kind)) continue;
      const v = g.edgeTo[eIdx];
      const nonLocal = e.kind === 'integration' || e.kind === 'control';
      const nf = f | (nonLocal ? 1 : 0);
      const m = mask[s] | bit(e.kind);
      enqueue(v, nf, m);
      if (nonLocal) {
        const ds = layer.nodes[v].dataset;
        if (ds) for (const c of idx.columnsOf.get(ds) ?? []) enqueue(c, 1, m);
      }
    }
  }
  // Resumen por nodo.
  interface Reach {
    nl: boolean;
    mask: number;
  }
  const reach = new Map<number, Reach>();
  for (let n = 0; n < g.n; n++) {
    const a = seen[n * 2] === 1;
    const b = seen[n * 2 + 1] === 1;
    if (!a && !b) continue;
    // Las semillas no son «alcanzadas» salvo que otro camino vuelva a ellas con la otra bandera.
    if (seedIdx.has(n) && !(b && seeds.initialFlag === 0) && seen[n * 2 + (1 - seeds.initialFlag)] !== 1) continue;
    reach.set(n, { nl: b, mask: (a ? mask[n * 2] : 0) | (b ? mask[n * 2 + 1] : 0) });
  }
  const datasetReach = new Map<DatasetId, Reach>();
  for (const [n, r] of reach) {
    const node = layer.nodes[n];
    if (!node.dataset || (node.level !== 'column' && node.level !== 'table')) continue;
    const cur = datasetReach.get(node.dataset);
    if (cur) {
      cur.nl = cur.nl || r.nl;
      cur.mask |= r.mask;
    } else datasetReach.set(node.dataset, { nl: r.nl, mask: r.mask });
  }
  if (seeds.wholeSource) datasetReach.set(seeds.wholeSource, { nl: true, mask: datasetReach.get(seeds.wholeSource)?.mask ?? 0 });
  if (seeds.row) datasetReach.delete(seeds.row.dataset);

  // Borrar una fila desplaza las ocurrencias posteriores de la misma clave: sus identidades (clave#ocurrencia) cambian.
  const shifted: number[] = [];
  // Cambiar la propia clave de negocio (set-cell sobre la columna clave) hace lo mismo con la clave vieja (sus ocurrencias
  // posteriores retroceden) y con la nueva (las posteriores avanzan): sus identidades cambian aunque sus datos no.
  if (seeds.row && (change.kind === 'delete-row' || (change.kind === 'set-cell' && change.column === KEY_COLUMNS[seeds.row.dataset]))) {
    const keys = versionKeys(run, srcVersion as NonNullable<typeof srcVersion>);
    const moved = new Set<string>([keys[seeds.row.ordinal - 1]]);
    if (change.kind === 'set-cell' && change.value !== null) moved.add(String(change.value));
    for (let o = seeds.row.ordinal + 1; o <= keys.length; o++) if (moved.has(keys[o - 1])) shifted.push(o);
  }

  // ---- Fase 2: cierre por registros (solo VALUE) y relaciones de duplicado ----
  const rowsByKey = new Map<string, Set<number>>(); // `ds@v` → ordinales
  const informative = new Map<string, Set<number>>();
  const addTo = (m: Map<string, Set<number>>, ds: DatasetId, v: number, o: number): boolean => {
    const k = `${ds}@${v}`;
    let s = m.get(k);
    if (!s) m.set(k, (s = new Set()));
    if (s.has(o)) return false;
    s.add(o);
    return true;
  };
  if (seeds.row) {
    const work: { ds: DatasetId; v: number; o: number }[] = [{ ds: seeds.row.dataset, v: seeds.row.version, o: seeds.row.ordinal }];
    addTo(rowsByKey, seeds.row.dataset, seeds.row.version, seeds.row.ordinal);
    for (const o of shifted) {
      addTo(rowsByKey, seeds.row.dataset, seeds.row.version, o);
      work.push({ ds: seeds.row.dataset, v: seeds.row.version, o });
    }
    // Grupo de clave del cambio (criterio del Anexo A: la deduplicación agrupa por clave, `integration/group-key`): las filas de la
    // fuente que comparten clave con la cambiada (la vieja y, si se edita la clave, la nueva) son un solo grupo de deduplicación.
    // Con copias idénticas el diff efectivo no puede decidir cuál de ellas «salió», así que TODO el grupo es impacto potencial:
    // se siembra el cierre con sus hermanas (la fila hermana no se lista como cambiada en la fuente, solo su cierre aguas abajo).
    {
      const srcKeys = versionKeys(run, srcVersion as NonNullable<typeof srcVersion>);
      const groupKeys = new Set<string>([srcKeys[seeds.row.ordinal - 1]]);
      if (change.kind === 'set-cell' && change.column === KEY_COLUMNS[seeds.row.dataset] && change.value !== null) groupKeys.add(String(change.value));
      for (let o = 1; o <= srcKeys.length; o++) {
        if (o === seeds.row.ordinal || !groupKeys.has(srcKeys[o - 1])) continue;
        if (addTo(rowsByKey, seeds.row.dataset, seeds.row.version, o)) work.push({ ds: seeds.row.dataset, v: seeds.row.version, o });
      }
    }
    while (work.length > 0) {
      const { ds, v, o } = work.pop() as (typeof work)[number];
      for (const p of idx.prov.byInput.get(`${ds}@${v}`) ?? []) {
        for (let s = 0; s < p.inputs.length; s++) {
          if (p.inputs[s].dataset !== ds || p.inputs[s].version !== v) continue;
          for (const out of forwardMap(p, true).get(forwardKey(s, o)) ?? []) {
            if (addTo(rowsByKey, p.output.dataset, p.output.version, out)) work.push({ ds: p.output.dataset, v: p.output.version, o: out });
          }
          for (const dup of duplicatesOf(p, s).get(o) ?? []) addTo(informative, ds, v, dup);
          // Con keep-last (o cualquier política donde la fila cambiada es la duplicada) el superviviente es otra fila: si esta cambia,
          // el superviviente puede cambiar de identidad o de contenido, así que también entra (relación `duplicate-of` hacia delante).
          const own = p.dispositions[s]?.[o - 1];
          if (own !== undefined && own.kind === 'duplicate') addTo(informative, ds, v, own.ofOrdinal);
        }
      }
    }
  }

  // ---- Elementos potenciales ----
  interface Pot {
    readonly key: string;
    readonly item: ImpactItem;
    readonly dataset: DatasetId | null;
    readonly row: boolean;
  }
  const potential = new Map<string, Pot>();
  const recNode = (ds: DatasetId, v: number, o: number): LineageNode => nodeFor(formatRecordId({ dataset: ds, version: v, ordinal: o })) as LineageNode;
  const orderIdx = (d: DatasetId): number => DATASET_IDS.indexOf(d);
  const latestOf = (ds: DatasetId): { version: number; rows: number } | null => {
    const v = lk.latest.get(ds);
    return v ? { version: v.version, rows: v.rowCount } : null;
  };
  let rowsToReprocess = 0;
  let rowsTotal = 0;
  for (const [ds, v] of lk.latest) if (DATASET_KIND_OF[ds] !== 'source' && DATASET_KIND_OF[ds] !== 'consumer') rowsTotal += v.rowCount;

  const rowEntries: { ds: DatasetId; v: number; o: number; narrowing: 'record' | 'column-wide'; kinds: number }[] = [];
  const seenRow = new Set<string>();
  const addRow = (ds: DatasetId, v: number, o: number, narrowing: 'record' | 'column-wide', kinds: number): void => {
    const k = `${ds}@${v}#${o}`;
    if (seenRow.has(k)) return;
    seenRow.add(k);
    rowEntries.push({ ds, v, o, narrowing, kinds });
  };
  if (seeds.row) addRow(seeds.row.dataset, seeds.row.version, seeds.row.ordinal, 'record', 0);
  if (seeds.row) for (const o of shifted) addRow(seeds.row.dataset, seeds.row.version, o, 'record', 0);
  const reachedDatasets = [...datasetReach.keys()].sort((a, b) => orderIdx(a) - orderIdx(b));
  for (const ds of reachedDatasets) {
    const info = datasetReach.get(ds) as Reach;
    if (DATASET_KIND_OF[ds] === 'consumer') continue;
    const lat = latestOf(ds);
    if (!lat) continue;
    const closureRows = rowsByKey.get(`${ds}@${lat.version}`);
    if (info.nl || !closureRows || closureRows.size === 0) {
      for (let o = 1; o <= lat.rows; o++) addRow(ds, lat.version, o, 'column-wide', info.mask);
    } else {
      for (const o of [...closureRows].sort((a, b) => a - b)) addRow(ds, lat.version, o, 'record', info.mask);
    }
  }
  for (const [k, set] of informative) {
    const at = k.lastIndexOf('@');
    const ds = k.slice(0, at) as DatasetId;
    const v = Number(k.slice(at + 1));
    for (const o of [...set].sort((a, b) => a - b)) addRow(ds, v, o, 'record', bit('informative'));
  }
  rowEntries.sort((a, b) => orderIdx(a.ds) - orderIdx(b.ds) || a.v - b.v || a.o - b.o);
  rowsToReprocess = rowEntries.filter((r) => DATASET_KIND_OF[r.ds] !== 'source').length;
  const identityCache = new Map<string, string[]>();
  const identityOf = (ds: DatasetId, v: number, o: number): string => {
    const k = `${ds}@${v}`;
    let ids = identityCache.get(k);
    if (!ids) {
      const rec = lk.versionByKey.get(k);
      ids = rec ? [...versionIdentities(run, rec)] : [];
      identityCache.set(k, ids);
    }
    return ids[o - 1] ?? String(o);
  };

  const mkItem = (node: LineageNode, kinds: number, narrowing: 'record' | 'column-wide', change?: ImpactItem['change']): ImpactItem => ({ node, pathKinds: kindsOf(kinds), narrowing, ...(change ? { change } : {}) });
  if (level === 'record') {
    for (const r of rowEntries) {
      const key = `${r.ds}|${identityOf(r.ds, r.v, r.o)}`;
      potential.set(key, { key, item: mkItem(recNode(r.ds, r.v, r.o), r.kinds, r.narrowing), dataset: r.ds, row: true });
    }
    for (const [ds, info] of datasetReach) {
      if (DATASET_KIND_OF[ds] !== 'consumer') continue;
      const node = nodeFor(formatTableId(ds)) as LineageNode;
      potential.set(node.id, { key: node.id, item: mkItem(node, info.mask, info.nl ? 'column-wide' : 'record'), dataset: ds, row: false });
    }
  } else if (level === 'column') {
    for (const [n, r] of reach) {
      const node = layer.nodes[n];
      if (node.level !== 'column') continue;
      potential.set(node.id, { key: node.id, item: mkItem(node, r.mask, r.nl ? 'column-wide' : 'record'), dataset: node.dataset ?? null, row: false });
    }
    // Criterio de coherencia entre niveles (cierre E, ronda 2):
    //  (1) La FUENTE cambiada pertenece al potencial: las columnas de origen tocadas (todas, si se borra o duplica una fila o se
    //      retira una fuente; la columna editada, o la renombrada con su destino) son impacto potencial por definición, igual que
    //      en el nivel registro la fila semilla.
    //  (2) Una fila que entra o sale de un dataset (regla, filtro, deduplicación, integración, fila nueva o retirada) cambia TODAS
    //      sus columnas en el diff efectivo: si el dataset se alcanza por una arista filter/control/integration, o el cambio altera
    //      la pertenencia de filas, el potencial ensancha a todas sus columnas (`column-wide`).
    const seedCols = new Set<string>(seeds.nodes.filter((id) => id.startsWith('col:')));
    if (change.kind === 'rename-column' && srcDs) {
      // El nombre nuevo se propaga por las copias: cada dataset alcanzado que tenía la columna vieja pasa a tener la nueva.
      seedCols.add(`col:${srcDs}.${change.to}`);
      for (const ds of datasetReach.keys()) if (reach.has(layer.nodeIndex.get(`col:${ds}.${change.from}`) ?? -1)) seedCols.add(`col:${ds}.${change.to}`);
    }
    for (const id of seedCols) {
      if (potential.has(id)) continue;
      const node = nodeFor(id);
      if (node) potential.set(id, { key: id, item: mkItem(node, 0, 'record'), dataset: node.dataset ?? null, row: false });
    }
    const widenMask = bit('filter') | bit('control') | bit('integration');
    // Editar la clave de negocio mueve la fila de grupo y desplaza identidades (clave#ocurrencia): en el diff es retirar y añadir filas.
    const keyEdit = change.kind === 'set-cell' && srcDs !== null && change.column === KEY_COLUMNS[srcDs];
    const membership = keyEdit || change.kind === 'delete-row' || change.kind === 'duplicate-row' || change.kind === 'set-rule' || change.kind === 'drop-source';
    if (srcDs && membership) {
      for (const i of idx.columnsOf.get(srcDs) ?? []) {
        const node = layer.nodes[i];
        if (!potential.has(node.id)) potential.set(node.id, { key: node.id, item: mkItem(node, 0, 'column-wide'), dataset: srcDs, row: false });
      }
    }
    for (const [ds, info] of datasetReach) {
      if (DATASET_KIND_OF[ds] === 'consumer' || !(info.nl || membership || (info.mask & widenMask) !== 0)) continue;
      for (const i of idx.columnsOf.get(ds) ?? []) {
        const node = layer.nodes[i];
        if (!potential.has(node.id)) potential.set(node.id, { key: node.id, item: mkItem(node, info.mask, 'column-wide'), dataset: ds, row: false });
      }
    }
  } else {
    for (const [ds, info] of datasetReach) {
      const node = nodeFor(formatTableId(ds)) as LineageNode;
      potential.set(node.id, { key: node.id, item: mkItem(node, info.mask, info.nl ? 'column-wide' : 'record'), dataset: ds, row: false });
    }
    // La fuente cambiada es impacto potencial (coherente con el nivel registro, donde la fila semilla está en el potencial).
    if (srcDs && !potential.has(formatTableId(srcDs))) {
      const node = nodeFor(formatTableId(srcDs)) as LineageNode;
      potential.set(node.id, { key: node.id, item: mkItem(node, 0, 'record'), dataset: srcDs, row: false });
    }
  }

  const cap = ctx.limits.maxNodes;
  const finish = (partial: Omit<ImpactResult, 'truncation' | 'rowsToReprocess' | 'rowsTotal' | 'potential'>, potList: readonly ImpactItem[]): LineageResult<ImpactResult> => {
    const truncation: Truncation = { totalNodes: potList.length, shownNodes: Math.min(potList.length, cap), hiddenNodes: Math.max(0, potList.length - cap), totalEdges: 0, shownEdges: 0, hiddenEdges: 0, atDepth: null };
    const data: ImpactResult = { ...partial, potential: potList.slice(0, cap), rowsToReprocess, rowsTotal, truncation };
    if (data.effective) (data as { effective?: readonly ImpactItem[] }).effective = data.effective.slice(0, cap);
    if (data.reachableUnchanged) (data as { reachableUnchanged?: readonly ImpactItem[] }).reachableUnchanged = data.reachableUnchanged.slice(0, cap);
    if (data.falseNegatives) (data as { falseNegatives?: readonly ImpactItem[] }).falseNegatives = data.falseNegatives.slice(0, cap);
    return { status: 'ok', query: q, data };
  };
  const potList = [...potential.values()].map((p) => p.item);
  if (q.mode === 'potential') return finish({ mode: 'potential' }, potList);

  // ---- Efectivo: reejecución completa y diff por clave de negocio ----
  if (ctx.rerun === undefined) return { status: 'not-evaluable', reason: 'el impacto efectivo necesita la reejecución inyectada (ctx.rerun)' };
  let maxAt = 0;
  for (const r of run.runs) maxAt = Math.max(maxAt, r.finishedAt);
  for (const e of run.config.epochs) maxAt = Math.max(maxAt, e.at);
  maxAt = Math.max(maxAt, run.config.sources.ventas.loadedAt, run.config.sources.clientes.loadedAt);
  const config: PipelineConfig = { ...run.config, epochs: [...run.config.epochs, { label: 'impacto', at: maxAt + 1000, changes: [change], reprocess: true }] };
  let res;
  try {
    res = ctx.rerun(config);
  } catch {
    return { status: 'not-evaluable', reason: 'la reejecución falló de forma inesperada' };
  }
  if (res.status !== 'ok') return { status: 'not-evaluable', reason: `la reejecución fue rechazada: ${res.reasons.slice(0, 3).map((r) => r.slice(0, 160)).join('; ')}` };
  const after = res.run;
  const lkA = lookupOf(after);

  interface RowDiff {
    readonly ds: DatasetId;
    readonly delta: 'changed' | 'removed' | 'added';
    readonly node: LineageNode;
    readonly key: string;
    readonly before: CellState;
    readonly after: CellState;
    readonly columns: readonly string[];
  }
  const diffs: RowDiff[] = [];
  const stateOf = (rows: readonly (readonly (string | number | null)[])[], i: number, c: number): CellState => {
    if (c < 0) return { kind: 'unavailable', reason: 'sin medida numérica' };
    const x = rows[i]?.[c];
    return typeof x === 'number' && Number.isSafeInteger(x) ? { kind: 'value', value: x } : { kind: 'unavailable', reason: 'sin medida numérica' };
  };
  const datasets = new Set<DatasetId>([...lk.latest.keys(), ...lkA.latest.keys()]);
  for (const ds of [...datasets].sort((a, b) => orderIdx(a) - orderIdx(b))) {
    const vb = lk.latest.get(ds);
    const va = lkA.latest.get(ds);
    if (vb && va && vb.contentHash === va.contentHash && vb.schema.join('|') === va.schema.join('|')) continue;
    const rb = vb ? (tableOf(run, ds, vb.version) ?? []) : [];
    const ra = va ? (tableOf(after, ds, va.version) ?? []) : [];
    if (rb.length > MAX_DATASET_ROWS_FOR_DIFF || ra.length > MAX_DATASET_ROWS_FOR_DIFF) return { status: 'not-evaluable', reason: 'el dataset es demasiado grande para comparar' };
    const idB = vb ? versionIdentities(run, vb) : [];
    const idA = va ? versionIdentities(after, va) : [];
    const posA = new Map(idA.map((k, i) => [k, i]));
    const mB = vb ? vb.schema.indexOf(measureColumnOf(vb.schema) ?? '') : -1;
    const mA = va ? va.schema.indexOf(measureColumnOf(va.schema) ?? '') : -1;
    // La identidad clave#ocurrencia se desplaza cuando cambia una clave o se borra una fila: dos filas con los mismos
    // datos son la misma fila aunque su identidad haya cambiado. Se empareja en tres pasos: (1) identidad y contenido,
    // (2) solo contenido (identidad desplazada: no hay cambio), (3) solo identidad (cambió); el resto se retira o se añade.
    const sameSchema = vb !== undefined && va !== undefined && vb.schema.join('|') === va.schema.join('|');
    const sig = (row: readonly (string | number | null)[] | undefined): string => JSON.stringify(row ?? null);
    const matchedB = new Int32Array(idB.length).fill(-1);
    const usedA = new Uint8Array(idA.length);
    if (sameSchema) {
      // Con filas idénticas (T001 repetida) el empate se resuelve a favor de la misma posición: así se señala la fila editada.
      for (let i = 0; i < Math.min(idB.length, idA.length); i++) {
        if (sig(rb[i]) === sig(ra[i])) {
          matchedB[i] = i;
          usedA[i] = 1;
        }
      }
      for (let i = 0; i < idB.length; i++) {
        if (matchedB[i] >= 0) continue;
        const j = posA.get(idB[i]);
        if (j !== undefined && usedA[j] === 0 && sig(rb[i]) === sig(ra[j])) {
          matchedB[i] = j;
          usedA[j] = 1;
        }
      }
      const byContent = new Map<string, number[]>();
      for (let j = 0; j < idA.length; j++) if (usedA[j] === 0) byContent.set(sig(ra[j]), [...(byContent.get(sig(ra[j])) ?? []), j]);
      for (let i = 0; i < idB.length; i++) {
        if (matchedB[i] >= 0) continue;
        const list = byContent.get(sig(rb[i]));
        const j = list?.shift();
        if (j !== undefined) {
          matchedB[i] = j;
          usedA[j] = 1;
        }
      }
    }
    const unchangedPair = new Set<number>();
    if (sameSchema) for (let i = 0; i < idB.length; i++) if (matchedB[i] >= 0) unchangedPair.add(i);
    idB.forEach((k, i) => {
      if (unchangedPair.has(i)) return;
      const node = recNode(ds, (vb as NonNullable<typeof vb>).version, i + 1);
      const j = posA.get(k);
      if (j === undefined || usedA[j] === 1 || !va || !vb) {
        diffs.push({ ds, delta: 'removed', node, key: `${ds}|${k}`, before: stateOf(rb, i, mB), after: ABSENT, columns: vb ? vb.schema : [] });
        return;
      }
      usedA[j] = 1;
      const cols = new Set([...vb.schema, ...va.schema]);
      const changedCols: string[] = [];
      for (const c of cols) {
        const x = vb.schema.indexOf(c) >= 0 ? rb[i][vb.schema.indexOf(c)] : undefined;
        const y = va.schema.indexOf(c) >= 0 ? ra[j][va.schema.indexOf(c)] : undefined;
        if (!Object.is(x, y)) changedCols.push(c);
      }
      if (changedCols.length > 0) diffs.push({ ds, delta: 'changed', node, key: `${ds}|${k}`, before: stateOf(rb, i, mB), after: stateOf(ra, j, mA), columns: changedCols });
    });
    idA.forEach((k, j) => {
      if (usedA[j] === 1 || !va) return;
      diffs.push({ ds, delta: 'added', node: recNode(ds, va.version, j + 1), key: `${ds}|${k}`, before: ABSENT, after: stateOf(ra, j, mA), columns: va.schema });
    });
  }
  const changedDatasets = new Set(diffs.map((d) => d.ds));
  const readsOf = (consumer: DatasetId): DatasetId[] => {
    const to = layer.nodeIndex.get(formatTableId(consumer));
    if (to === undefined) return [];
    const out: DatasetId[] = [];
    for (let k = g.inStart[to]; k < g.inStart[to + 1]; k++) {
      const e = layer.edges[g.inEdges[k]];
      const d = layer.nodes[g.edgeFrom[g.inEdges[k]]].dataset;
      if (e.kind === 'value' && e.level === 'table' && d) out.push(d);
    }
    return out;
  };
  const consumers = [...lk.latest.keys(), ...layer.nodes.filter((n) => n.id.startsWith('tbl:') && n.dataset && DATASET_KIND_OF[n.dataset] === 'consumer').map((n) => n.dataset as DatasetId)].filter((d, i, a) => DATASET_KIND_OF[d] === 'consumer' && a.indexOf(d) === i);

  const effective = new Map<string, ImpactItem>();
  const narrowingOf = (key: string): 'record' | 'column-wide' => potential.get(key)?.item.narrowing ?? 'column-wide';
  if (level === 'record') {
    for (const d of diffs) effective.set(d.key, { node: d.node, pathKinds: potential.get(d.key)?.item.pathKinds ?? [], narrowing: narrowingOf(d.key), change: { before: d.before, after: d.after, delta: d.delta } });
    for (const c of consumers) {
      if (!readsOf(c).some((d) => changedDatasets.has(d))) continue;
      const node = nodeFor(formatTableId(c)) as LineageNode;
      effective.set(node.id, { node, pathKinds: potential.get(node.id)?.item.pathKinds ?? [], narrowing: narrowingOf(node.id) });
    }
  } else if (level === 'column') {
    const cols = new Set<string>();
    for (const d of diffs) for (const c of d.columns) cols.add(`col:${d.ds}.${c}`);
    for (const id of [...cols].sort()) {
      const node = nodeFor(id);
      if (node) effective.set(id, { node, pathKinds: potential.get(id)?.item.pathKinds ?? [], narrowing: narrowingOf(id) });
    }
  } else {
    for (const ds of [...changedDatasets, ...consumers.filter((c) => readsOf(c).some((d) => changedDatasets.has(d)))]) {
      const node = nodeFor(formatTableId(ds)) as LineageNode;
      effective.set(node.id, { node, pathKinds: potential.get(node.id)?.item.pathKinds ?? [], narrowing: narrowingOf(node.id) });
    }
  }

  const potDatasetsWithRows = new Set<DatasetId>();
  for (const p of potential.values()) if (p.row && p.dataset) potDatasetsWithRows.add(p.dataset);
  const inPotential = (key: string, item: ImpactItem): boolean => {
    if (potential.has(key)) return true;
    if (level === 'record' && item.change?.delta === 'added') {
      const ds = item.node.dataset;
      return ds !== undefined && potDatasetsWithRows.has(ds);
    }
    return false;
  };
  const effList = [...effective.entries()];
  const falseNegatives = effList.filter(([k, it]) => !inPotential(k, it)).map(([, it]) => it);
  const reachableUnchanged = [...potential.values()].filter((p) => !effective.has(p.key)).map((p) => p.item);
  const hit = effList.length - falseNegatives.length;
  const precision = potential.size === 0 ? null : { effectiveInPotential: hit, potential: potential.size };
  return finish({ mode: 'effective', effective: effList.map(([, it]) => it), reachableUnchanged, falseNegatives, precision }, potList);
}
