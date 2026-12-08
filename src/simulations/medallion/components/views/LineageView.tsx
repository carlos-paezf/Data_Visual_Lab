import { useMemo, useState } from 'react';
import { buildLineage, contributorsOf, impactOf } from '../../domain/lineage';
import type { LakeState, LineageEdge, LineageGraph, LineageNode, LineageNodeKind, ProductVersion, SilverRow } from '../../domain/types';
import { fmtAvg, fmtCop, fmtInt } from '../../content/format';
import { ruleShort } from '../../state/view';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/lineage.css';

type KindId = 'bronze' | 'silver' | 'column' | 'rule' | 'transformation' | 'gold' | 'indicator' | 'version' | 'run' | 'table' | 'quarantine' | 'held';
type LineageType = 'tabla' | 'columna' | 'registro' | 'ejecucion' | 'version';
type Direction = 'back' | 'forward';
type Status = 'confirmado' | 'inferido' | 'declarado';

interface KindDef { readonly id: KindId; readonly label: string; readonly graph?: LineageNodeKind; readonly type: LineageType }
const KINDS: readonly KindDef[] = [
  { id: 'bronze', label: 'Registro Bronze', graph: 'bronze-record', type: 'registro' },
  { id: 'silver', label: 'Fila Silver', graph: 'silver-row', type: 'registro' },
  { id: 'column', label: 'Columna', type: 'columna' },
  { id: 'rule', label: 'Regla', graph: 'rule', type: 'registro' },
  { id: 'transformation', label: 'Transformación', graph: 'transformation', type: 'registro' },
  { id: 'gold', label: 'Fila Gold', graph: 'gold-row', type: 'registro' },
  { id: 'indicator', label: 'Indicador', graph: 'indicator', type: 'registro' },
  { id: 'quarantine', label: 'Entrada de cuarentena (rechazado)', graph: 'quarantine-entry', type: 'registro' },
  { id: 'held', label: 'Registro retenido por un gate', graph: 'held', type: 'registro' },
  { id: 'version', label: 'Versión', graph: 'version', type: 'version' },
  { id: 'run', label: 'Ejecución', graph: 'run', type: 'ejecucion' },
  { id: 'table', label: 'Tabla (dataset)', type: 'tabla' },
];

const NODE_KIND_TEXT: Readonly<Record<LineageNodeKind, string>> = {
  'bronze-record': 'Registro Bronze', 'silver-row': 'Fila Silver', 'gold-row': 'Fila Gold', indicator: 'Indicador', rule: 'Regla', transformation: 'Transformación', run: 'Ejecución', version: 'Versión',
  'quarantine-entry': 'Entrada de cuarentena', held: 'Registro retenido', action: 'Acción de gobernanza',
};
const NODE_GLYPH: Readonly<Record<LineageNodeKind, string>> = { 'bronze-record': 'B', 'silver-row': 'S', 'gold-row': 'G', indicator: 'Σ', rule: 'R', transformation: 'T', run: '▶', version: 'v', 'quarantine-entry': 'Q', held: 'H', action: 'A' };
const RELATION_TEXT: Readonly<Record<string, string>> = {
  'derived-from': 'derivación', 'aggregated-into': 'agregación', 'validated-by': 'validación', 'transformed-by': 'transformación', 'produced-by': 'producción',
  'corrected-by': 'corrección', 'duplicate-of': 'duplicado de', 'version-of': 'pertenece a la versión',
  'rejected-by': 'rechazo o retención por regla', 'restored-from': 'restauración desde', 'rolled-back-to': 'rollback a',
};
const STATUS_GLYPH: Readonly<Record<Status, string>> = { confirmado: '✓', inferido: '≈', declarado: '✎' };
const STATUS_HELP: Readonly<Record<Status, string>> = {
  confirmado: 'respaldado por evidencia registrada del motor', inferido: 'reconstruido del manifiesto de una versión purgada: no hay evidencia de fila',
  declarado: 'catálogo o contrato del escenario: el motor no lo mide',
};

const LINEAGE_TYPES: readonly { id: LineageType; label: string; question: string; source: string }[] = [
  { id: 'tabla', label: 'Linaje de tabla', question: '¿Qué datasets alimentan a este dataset?', source: 'Contratos y catálogo del escenario (declarado)' },
  { id: 'columna', label: 'Linaje de columna', question: '¿De qué columnas y transformaciones sale esta columna?', source: 'Catálogo de columnas del escenario (declarado); se verifica con un registro' },
  { id: 'registro', label: 'Linaje de registro', question: '¿De qué filas concretas sale este valor y qué filas afecta?', source: 'Grafo del motor (buildLineage, contributorsOf, impactOf)' },
  { id: 'ejecucion', label: 'Linaje de ejecución', question: '¿Qué corrida produjo esta versión o esta fila?', source: 'Aristas «producción» del grafo del motor' },
  { id: 'version', label: 'Linaje de versión', question: '¿Qué versiones de Bronze, catálogo, reglas y contratos usó?', source: 'Manifiesto de cada versión publicada' },
];

/** Linaje de tabla declarado (contratos y catálogo del escenario). */
const TABLE_EDGES: readonly (readonly [string, string])[] = [
  ['fuente ecommerce (JSON)', 'bronze.ventas_raw'], ['fuente stores (CSV)', 'bronze.ventas_raw'], ['fuente crm (SQL)', 'bronze.clientes_raw'], ['fuente aux (API)', 'bronze.correcciones'],
  ['bronze.ventas_raw', 'silver.ventas'], ['bronze.clientes_raw', 'silver.ventas'], ['bronze.correcciones', 'silver.ventas'],
  ['silver.ventas', 'gold.ventas_por_ciudad'], ['silver.ventas', 'gold.ventas_detalle'],
];
const TABLES: readonly string[] = ['bronze.ventas_raw', 'bronze.clientes_raw', 'bronze.correcciones', 'silver.ventas', 'gold.ventas_por_ciudad', 'gold.ventas_detalle'];

interface ColumnDef {
  readonly id: string; readonly label: string; readonly steps: readonly string[]; readonly ruleIds: readonly string[];
  /** Cómo se verifica con un registro: columna de origen en Bronze y valor derivado de la fila Silver. */
  readonly bronze: (p: Readonly<Record<string, string>>) => string | null;
  readonly silver: (r: SilverRow) => string | null;
  readonly bronzeField: string; readonly silverField: string;
}
/** Linaje de columna declarado por el escenario (el grafo del motor no tiene columnas). */
const COLUMNS: readonly ColumnDef[] = [
  { id: 'gold.ventas_por_ciudad.total', label: 'gold.ventas_por_ciudad.total', bronzeField: 'importe', silverField: 'amountCop', ruleIds: ['R-IMPORTE-FORMATO'],
    steps: ['bronze.ventas_raw.importe (texto de origen)', 'silver.ventas.amountCop (parseo: texto → entero)', 'gold.ventas_por_ciudad.total (suma por ciudad)'],
    bronze: (p) => p.importe ?? null, silver: (r) => fmtInt(r.amountCop) },
  { id: 'gold.ventas_por_ciudad.city', label: 'gold.ventas_por_ciudad.city', bronzeField: 'cliente (clave) + cityRaw del catálogo', silverField: 'city', ruleIds: ['R-CIUDAD-NORMALIZADA', 'R-REFERENCIAL-CLIENTE'],
    steps: ['bronze.ventas_raw.cliente (clave de unión)', 'bronze.clientes_raw.cityRaw (catálogo)', 'silver.ventas.city (ciudad normalizada)', 'gold.ventas_por_ciudad.city (agrupación)'],
    bronze: (p) => p.cliente ?? null, silver: (r) => r.city },
  { id: 'gold.ventas_por_ciudad.transactions', label: 'gold.ventas_por_ciudad.transactions', bronzeField: 'txn', silverField: 'txnId', ruleIds: ['R-DEDUP-TXN'],
    steps: ['bronze.ventas_raw.txn (clave de negocio)', 'silver.ventas.txnId (una fila por transacción)', 'gold.ventas_por_ciudad.transactions (conteo por ciudad)'],
    bronze: (p) => p.txn ?? null, silver: (r) => r.txnId },
  { id: 'gold.ventas_detalle.saleDate', label: 'gold.ventas_detalle.saleDate', bronzeField: 'fecha', silverField: 'saleDate', ruleIds: ['R-FECHA-ESTRICTA'],
    steps: ['bronze.ventas_raw.fecha (dd/mm/aaaa)', 'silver.ventas.saleDate (fecha ISO validada)', 'gold.ventas_detalle.saleDate'],
    bronze: (p) => p.fecha ?? null, silver: (r) => r.saleDate },
  { id: 'gold.ventas_detalle.customerToken', label: 'gold.ventas_detalle.customerToken', bronzeField: 'cliente', silverField: 'customerToken', ruleIds: [],
    steps: ['bronze.ventas_raw.cliente', 'silver.ventas.customerToken (seudonimización simulada)', 'gold.ventas_detalle.customerToken'],
    bronze: (p) => p.cliente ?? null, silver: (r) => r.customerToken ?? null },
];

const HIDDEN = 'oculto durante la evaluación';

interface Item { readonly index: number; readonly label: string; readonly nodeId: string | null }

const productOf = (state: LakeState, product: string, version: number): ProductVersion | undefined => state.goldVersions.find((g) => g.productId === product && g.version === version);

/** Texto legible de un nodo del grafo con las cifras del motor. Las reglas se rotulan por su nombre corto salvo que el candado esté inactivo. */
function describe(n: LineageNode, state: LakeState, locked: boolean): string {
  // R2-08: el motivo (rechazo, duplicado, decisión del gate) es conclusión; bajo el candado solo se nombra el registro.
  if (locked && (n.kind === 'quarantine-entry' || n.kind === 'held')) return n.label.replace(/ \([^)]*\)$/, '');
  if (n.kind === 'rule') {
    const rid = n.id.slice('rule:'.length).split('@')[0];
    return locked ? ruleShort(rid) : `${ruleShort(rid)} (${n.label})`;
  }
  const gold = /^gold:([a-z_]+)@(\d+):(.+)$/.exec(n.id);
  if (n.kind === 'gold-row' && gold) {
    const pv = productOf(state, gold[1], Number(gold[2]));
    if (gold[1] === 'ventas_por_ciudad') {
      const row = pv?.rows.find((r) => r.kind === 'city' && r.city === gold[3]);
      if (row && row.kind === 'city') return `${row.city} · ${fmtCop(row.total)} · ${row.transactions} tx · ventas_por_ciudad@${gold[2]}`;
    } else {
      const row = pv?.rows.find((r) => r.kind === 'detail' && r.recordId === gold[3]);
      if (row && row.kind === 'detail') return `${row.txnId} (${row.recordId}) · ${fmtCop(row.amountCop)} · ventas_detalle@${gold[2]}`;
    }
  }
  const ind = /^indicator:([a-z_]+)@(\d+):(.+)$/.exec(n.id);
  if (n.kind === 'indicator' && ind) {
    const i = productOf(state, ind[1], Number(ind[2]))?.indicators.find((x) => x.id === ind[3]);
    if (i) return `${i.id} = ${i.value === null ? 'no disponible' : i.id === 'promedio' ? fmtAvg(i.value) : i.id === 'total' ? fmtCop(i.value) : fmtInt(i.value)} · @${ind[2]}`;
  }
  const silver = /^silver@(\d+):(.+)$/.exec(n.id);
  if (n.kind === 'silver-row' && silver) {
    const row = state.silverVersions.find((s) => s.version === Number(silver[1]))?.rows.find((r) => r.silverRowId === silver[2]);
    if (row) return `${row.txnId} (${row.recordId}) · ${fmtCop(row.amountCop)} · ${row.city} · Silver@${silver[1]}`;
  }
  return n.label;
}

function relationCardinality(edges: readonly LineageEdge[]): string {
  const outs = new Map<string, number>(); const ins = new Map<string, number>();
  for (const e of edges) { outs.set(e.from, (outs.get(e.from) ?? 0) + 1); ins.set(e.to, (ins.get(e.to) ?? 0) + 1); }
  const manyIn = [...ins.values()].some((v) => v > 1); const manyOut = [...outs.values()].some((v) => v > 1);
  return manyIn && manyOut ? 'N:M' : manyIn ? 'N:1' : manyOut ? '1:N' : '1:1';
}

/** Cierre transitivo de la tabla declarada en una dirección. */
function tableReach(start: string, dir: Direction): string[] {
  const seen = new Set<string>([start]); const queue = [start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const [a, b] of TABLE_EDGES) {
      const [from, to] = dir === 'back' ? [b, a] : [a, b];
      if (from === cur && !seen.has(to)) { seen.add(to); queue.push(to); }
    }
  }
  seen.delete(start);
  return [...seen];
}

function StatusTag({ status }: { status: Status }) {
  return <span className="lin-tag" data-status={status} title={STATUS_HELP[status]}><span aria-hidden="true">{STATUS_GLYPH[status]}</span> {status}</span>;
}

/** Vista del capítulo 13: explorador del grafo de linaje (contribuyentes, impacto, tipos de linaje y estado de cada vínculo). */
export function LineageView({ view, hidden, locked }: StageViewProps) {
  const { state, graph: built } = view.mr;
  const graph: LineageGraph = useMemo(() => built ?? buildLineage(state), [built, state]);
  const [kindId, setKindId] = useState<KindId>('gold');
  const [pick, setPick] = useState<Record<string, number>>({});
  const [dir, setDir] = useState<Direction>('back');
  const [onlyConfirmed, setOnlyConfirmed] = useState(false);
  const [recordId, setRecordId] = useState('R01');
  const kind = KINDS.find((k) => k.id === kindId) ?? KINDS[0];
  const concealTrace = hidden.has('lineage:trace');
  const concealRel = hidden.has('lineage:relations');
  const concealRecon = hidden.has('lineage:reconcile');

  const items: readonly Item[] = useMemo(() => {
    if (kind.id === 'column') return COLUMNS.map((c, i) => ({ index: i, label: c.label, nodeId: null }));
    if (kind.id === 'table') return TABLES.map((t, i) => ({ index: i, label: t, nodeId: null }));
    return graph.nodes.filter((n) => n.kind === kind.graph).sort((a, b) => a.id.localeCompare(b.id, 'es', { numeric: true }))
      .map((n, i) => ({ index: i, label: describe(n, state, locked), nodeId: n.id }));
  }, [graph, kind, state, locked]);
  const nodeById = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph]);

  // Selección por defecto: la fila Gold de Bogotá de la última versión de ventas_por_ciudad; si no existe, el primer elemento.
  const defaultIndex = useMemo(() => {
    if (kind.id !== 'gold') return 0;
    const bogota = items.findIndex((it) => it.nodeId !== null && /^gold:ventas_por_ciudad@\d+:Bogotá$/.test(it.nodeId));
    const latest = items.map((it, i) => ({ it, i })).filter(({ it }) => it.nodeId !== null && /^gold:ventas_por_ciudad@\d+:Bogotá$/.test(it.nodeId)).pop();
    return latest ? latest.i : bogota >= 0 ? bogota : 0;
  }, [items, kind.id]);
  const idx = Math.min(Math.max(pick[`${view.variant.id}:${kind.id}`] ?? defaultIndex, 0), Math.max(0, items.length - 1));
  const item: Item | undefined = items[idx];
  const node = item?.nodeId ? nodeById.get(item.nodeId) : undefined;

  const opts = { confirmedOnly: onlyConfirmed };
  const back = node ? contributorsOf(graph, node.id, opts) : [];
  const fwd = node ? impactOf(graph, node.id, opts) : [];
  const shown = dir === 'back' ? back : fwd;
  const confirmedBack = new Set((node ? contributorsOf(graph, node.id, { confirmedOnly: true }) : []).map((n) => n.id));
  const confirmedFwd = new Set((node ? impactOf(graph, node.id, { confirmedOnly: true }) : []).map((n) => n.id));
  const confirmedSet = dir === 'back' ? confirmedBack : confirmedFwd;

  const grouped = (Object.keys(NODE_KIND_TEXT) as LineageNodeKind[]).map((k) => ({ k, nodes: shown.filter((n) => n.kind === k) })).filter((g) => g.nodes.length > 0);
  const inferred = shown.filter((n) => !confirmedSet.has(n.id)).length;

  const sub = useMemo(() => {
    if (!node) return [] as LineageEdge[];
    const set = new Set<string>([node.id, ...contributorsOf(graph, node.id, opts).map((n) => n.id), ...impactOf(graph, node.id, opts).map((n) => n.id)]);
    return graph.edges.filter((e) => set.has(e.from) && set.has(e.to) && (!onlyConfirmed || e.confirmed));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, node, onlyConfirmed]);
  const relations = useMemo(() => {
    const by = new Map<string, LineageEdge[]>();
    for (const e of sub) by.set(e.relation, [...(by.get(e.relation) ?? []), e]);
    return [...by.entries()].map(([relation, es]) => ({ relation, count: es.length, declared: [...new Set(es.map((e) => e.cardinality))].join(' / '), observed: relationCardinality(es), confirmed: es.filter((e) => e.confirmed).length }));
  }, [sub]);

  const direct = node ? graph.edges.filter((e) => e.from === node.id || e.to === node.id) : [];
  const reconcile = node ? reconciliation(node, state, back) : null;
  const edgeStats = { confirmed: graph.edges.filter((e) => e.confirmed).length, inferred: graph.edges.filter((e) => !e.confirmed).length };
  const countFor = (t: LineageType): { confirmed: number; inferred: number } => {
    const es = graph.edges.filter((e) => (t === 'ejecucion' ? e.relation === 'produced-by' : t === 'version' ? e.relation === 'version-of' : e.relation !== 'produced-by' && e.relation !== 'version-of'));
    return { confirmed: es.filter((e) => e.confirmed).length, inferred: es.filter((e) => !e.confirmed).length };
  };

  return (
    <div className="lin" data-testid="lineage-view">
      <section className="lin-controls" aria-label="Selección del elemento a rastrear">
        <label className="lin-field">Qué rastrear
          <select value={kind.id} onChange={(e) => setKindId(e.target.value as KindId)} data-testid="lineage-kind">
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
        </label>
        <label className="lin-field lin-wide">Elemento
          <select value={idx} onChange={(e) => setPick({ ...pick, [`${view.variant.id}:${kind.id}`]: Number(e.target.value) })} data-testid="lineage-item" disabled={items.length === 0}>
            {items.map((it) => <option key={it.index} value={it.index}>{it.label}</option>)}
          </select>
        </label>
        {kind.graph && (
          <div className="segmented lin-dir" role="group" aria-label="Sentido del rastreo">
            <button type="button" className={dir === 'back' ? 'on' : ''} aria-pressed={dir === 'back'} onClick={() => setDir('back')} data-testid="lineage-back">Contribuyentes (hacia atrás)</button>
            <button type="button" className={dir === 'forward' ? 'on' : ''} aria-pressed={dir === 'forward'} onClick={() => setDir('forward')} data-testid="lineage-forward">Impacto (hacia adelante)</button>
          </div>
        )}
        {kind.graph && (
          <label className="lin-check"><input type="checkbox" checked={onlyConfirmed} onChange={(e) => setOnlyConfirmed(e.target.checked)} data-testid="lineage-confirmed" />Solo vínculos confirmados</label>
        )}
      </section>

      <section className="lin-types" aria-label="Los cinco linajes">
        <table className="lin-table" data-testid="lineage-types">
          <caption>Cinco linajes: cada uno responde una pregunta distinta</caption>
          <thead><tr><th scope="col">Linaje</th><th scope="col">Pregunta que responde</th><th scope="col">Evidencia</th><th scope="col">Estado de los vínculos</th></tr></thead>
          <tbody>
            {LINEAGE_TYPES.map((t) => {
              const declared = t.id === 'tabla' || t.id === 'columna';
              const c = countFor(t.id);
              return (
                <tr key={t.id} data-active={t.id === kind.type}>
                  <th scope="row">{t.label}{t.id === kind.type && <span className="lin-here"> · el seleccionado</span>}</th>
                  <td>{t.question}</td><td>{t.source}</td>
                  <td>{declared ? <StatusTag status="declarado" />
                    : <><StatusTag status="confirmado" /> {c.confirmed} {c.inferred > 0 && <><StatusTag status="inferido" /> {c.inferred}</>}</>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {kind.id === 'column' ? (
        <ColumnPanel view={view} hidden={hidden} locked={locked} column={COLUMNS[idx] ?? COLUMNS[0]} recordId={recordId} setRecordId={setRecordId} />
      ) : kind.id === 'table' ? (
        <section className="lin-result" aria-label="Linaje de tabla" data-testid="lineage-table-panel">
          <h3>{item?.label}</h3>
          {concealTrace ? <p className="locked">{HIDDEN}</p> : (
            <div className="lin-cols">
              <div><h4>Alimentan a la tabla (hacia atrás)</h4><ul>{(item ? tableReach(item.label, 'back') : []).map((t) => <li key={t}>{t}</li>)}</ul></div>
              <div><h4>Se alimentan de la tabla (hacia adelante)</h4><ul>{(item ? tableReach(item.label, 'forward') : []).map((t) => <li key={t}>{t}</li>)}</ul></div>
            </div>
          )}
          <p className="muted"><StatusTag status="declarado" /> El linaje de tabla se declara en los contratos y el catálogo del escenario; no dice qué filas intervienen.</p>
        </section>
      ) : node ? (
        <section className="lin-result" aria-label={`Rastreo de ${describe(node, state, locked)}`} data-testid="lineage-result">
          <h3><span className="lin-glyph" aria-hidden="true">{NODE_GLYPH[node.kind]}</span> {NODE_KIND_TEXT[node.kind]}: {describe(node, state, locked)}</h3>
          {concealTrace ? <p className="locked" data-testid="lineage-hidden">El recorrido (contribuyentes e impacto) se oculta durante la evaluación.</p> : (
            <>
              <p className="muted" data-testid="lineage-summary">
                {dir === 'back' ? 'Contribuyentes' : 'Impacto'}: {shown.length} elemento(s){inferred > 0 ? `, de los cuales ${inferred} solo por vínculos inferidos` : ''}.
                {onlyConfirmed ? ' Se muestran solo los vínculos confirmados.' : ''}
              </p>
              {grouped.length === 0 ? <p className="muted">Ningún elemento {dir === 'back' ? 'contribuye a' : 'depende de'} este nodo con los vínculos seleccionados.</p> : (
                <div className="lin-groups">
                  {grouped.map((g) => (
                    <section key={g.k} className="lin-group" aria-label={`${NODE_KIND_TEXT[g.k]} (${g.nodes.length})`}>
                      <h4>{NODE_KIND_TEXT[g.k]} · {g.nodes.length}</h4>
                      <ul>
                        {g.nodes.map((n) => (
                          <li key={n.id}><span className="lin-glyph" aria-hidden="true">{NODE_GLYPH[n.kind]}</span> {describe(n, state, locked)} <StatusTag status={confirmedSet.has(n.id) ? 'confirmado' : 'inferido'} /></li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
              {reconcile && (concealRecon ? <p className="locked">La reconciliación se oculta durante la evaluación.</p> : (
                <p className="lin-recon" data-testid="lineage-recon" data-ok={reconcile.ok}>
                  <b>Reconciliación:</b> {reconcile.text} <span className="lin-ok"><span aria-hidden="true">{reconcile.ok ? '✓' : '✕'}</span> {reconcile.ok ? 'coincide' : 'no coincide'}</span>
                </p>
              ))}
            </>
          )}
          {concealRel ? <p className="locked">Las relaciones y su cardinalidad se ocultan durante la evaluación.</p> : (
            <>
              <h4>Relaciones del recorrido (cardinalidad observada)</h4>
              <table className="lin-table" data-testid="lineage-relations">
                <caption>Aristas del subgrafo mostrado, agrupadas por relación</caption>
                <thead><tr><th scope="col">Relación</th><th scope="col">Aristas</th><th scope="col">Cardinalidad del motor</th><th scope="col">Observada</th><th scope="col">Confirmadas</th></tr></thead>
                <tbody>
                  {relations.map((r) => (
                    <tr key={r.relation}><th scope="row">{RELATION_TEXT[r.relation] ?? r.relation}</th><td>{r.count}</td><td>{r.declared}</td><td><b>{r.observed}</b></td><td>{r.confirmed}/{r.count}</td></tr>
                  ))}
                </tbody>
              </table>
              <h4>Vínculos directos del elemento</h4>
              <ul className="lin-direct" data-testid="lineage-direct">
                {direct.map((e) => {
                  const a = nodeById.get(e.from); const b = nodeById.get(e.to);
                  return (
                    <li key={`${e.from}|${e.to}|${e.relation}`}>
                      {a ? describe(a, state, locked) : e.from} <span aria-hidden="true">→</span><span className="sr-only"> hacia </span> {b ? describe(b, state, locked) : e.to}
                      {' · '}{RELATION_TEXT[e.relation] ?? e.relation}{e.role === 'related' ? ' · relacionado (no contribuyente)' : ''} ({e.cardinality}) <StatusTag status={e.confirmed ? 'confirmado' : 'inferido'} />
                    </li>
                  );
                })}
                {direct.length === 0 && <li className="muted">Sin vínculos directos.</li>}
              </ul>
            </>
          )}
        </section>
      ) : <p className="muted">No hay elementos de este tipo en la ejecución.</p>}

      <p className="muted lin-limits">
        <b>Limitaciones.</b> Un vínculo confirmado es evidencia del motor para este escenario sintético, no una auditoría; los vínculos de tabla y de columna son declaraciones del escenario. Con versiones purgadas el linaje se reconstruye del manifiesto y queda inferido. {' '}
        <span data-testid="lineage-stats">El grafo tiene {graph.nodes.length} nodos y {graph.edges.length} aristas ({edgeStats.confirmed} confirmadas, {edgeStats.inferred} inferidas).</span>
      </p>
    </div>
  );
}

/** Suma de las filas Silver contribuyentes frente al valor de la fila o el indicador de Gold seleccionado. */
function reconciliation(node: LineageNode, state: LakeState, contributors: readonly LineageNode[]): { text: string; ok: boolean } | null {
  const isCity = node.kind === 'gold-row' && node.id.startsWith('gold:ventas_por_ciudad@');
  const ind = /^indicator:ventas_por_ciudad@(\d+):(.+)$/.exec(node.id);
  if (!isCity && !ind) return null;
  const rows: SilverRow[] = [];
  for (const c of contributors) {
    const m = /^silver@(\d+):(.+)$/.exec(c.id);
    if (!m || c.kind !== 'silver-row') continue;
    const row = state.silverVersions.find((s) => s.version === Number(m[1]))?.rows.find((r) => r.silverRowId === m[2]);
    if (row) rows.push(row);
  }
  if (rows.length === 0) return null;
  const sum = rows.reduce((t, r) => t + r.amountCop, 0);
  const parts = rows.map((r) => `${r.txnId} (${r.recordId}) ${fmtCop(r.amountCop)}`).join(' + ');
  if (isCity) {
    const m = /^gold:ventas_por_ciudad@(\d+):(.+)$/.exec(node.id)!;
    const row = productOf(state, 'ventas_por_ciudad', Number(m[1]))?.rows.find((r) => r.kind === 'city' && r.city === m[2]);
    const total = row && row.kind === 'city' ? row.total : null;
    return { text: `${parts} = ${fmtCop(sum)}; la fila Gold declara ${total === null ? 'no disponible' : fmtCop(total)}.`, ok: total === sum };
  }
  const value = productOf(state, 'ventas_por_ciudad', Number(ind![1]))?.indicators.find((i) => i.id === ind![2])?.value ?? null;
  if (ind![2] === 'total') return { text: `suma de ${rows.length} fila(s) Silver = ${fmtCop(sum)}; el indicador declara ${value === null ? 'no disponible' : fmtCop(value)}.`, ok: value === sum };
  if (ind![2] === 'transacciones') return { text: `${rows.length} fila(s) Silver contribuyentes; el indicador declara ${value === null ? 'no disponible' : fmtInt(value)}.`, ok: value === rows.length };
  const avg = sum / rows.length;
  return { text: `${fmtCop(sum)} / ${rows.length} = ${fmtAvg(avg)}; el indicador declara ${value === null ? 'no disponible' : fmtAvg(value)}.`, ok: value !== null && Math.abs(value - avg) < 1e-6 };
}

function ColumnPanel({ view, hidden, locked, column, recordId, setRecordId }: Pick<StageViewProps, 'view' | 'hidden' | 'locked'> & { column: ColumnDef; recordId: string; setRecordId: (id: string) => void }) {
  const { state, run } = view.mr;
  const ids = useMemo(() => [...new Set(state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw').map((b) => b.recordId))].sort(), [state]);
  const bronze = state.bronze.find((b) => b.dataset === 'bronze.ventas_raw' && b.recordId === recordId);
  const silver = state.silverVersions.find((s) => s.version === run.silverVersion);
  const row = silver && !silver.purged ? silver.rows.find((r) => r.recordId === recordId) : undefined;
  const concealTrace = hidden.has('lineage:trace');
  return (
    <section className="lin-result" aria-label={`Linaje de la columna ${column.label}`} data-testid="lineage-column-panel">
      <h3><span className="lin-glyph" aria-hidden="true">C</span> Columna: {column.label}</h3>
      <p><StatusTag status="declarado" /> La cadena de columnas es una declaración del escenario: el grafo del motor no tiene columnas. Se verifica con un registro.</p>
      {concealTrace ? <p className="locked">{HIDDEN}</p> : (
        <ol className="lin-steps" data-testid="lineage-steps">
          {column.steps.map((s) => <li key={s}>{s}</li>)}
        </ol>
      )}
      {column.ruleIds.length > 0 && !concealTrace && (
        <p className="muted">Reglas asociadas: {column.ruleIds.map((r) => (locked ? ruleShort(r) : `${ruleShort(r)} (${r})`)).join('; ')}.</p>
      )}
      <label className="lin-field">Verificar con el registro
        <select value={recordId} onChange={(e) => setRecordId(e.target.value)} data-testid="lineage-record">
          {ids.map((id) => <option key={id} value={id}>{id}</option>)}
        </select>
      </label>
      <table className="lin-table" data-testid="lineage-verify">
        <caption>Verificación en el registro {recordId} ({column.bronzeField} → {column.silverField})</caption>
        <thead><tr><th scope="col">Capa</th><th scope="col">Valor observado</th><th scope="col">Estado</th></tr></thead>
        <tbody>
          <tr><th scope="row">Bronze (original)</th><td><code>{bronze ? column.bronze(bronze.payload) ?? '—' : 'sin fila en Bronze'}</code></td><td><StatusTag status="confirmado" /></td></tr>
          <tr><th scope="row">Silver (derivado)</th>
            <td>{concealTrace ? <span className="locked">{HIDDEN}</span> : row ? <code>{column.silver(row) ?? '—'}</code> : <span className="muted">sin fila Silver para este registro en la versión evaluada</span>}</td>
            <td>{concealTrace ? <span className="locked">{HIDDEN}</span> : row ? <StatusTag status="confirmado" /> : <span className="muted">no aplica</span>}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

export const lineageView: StageViewDef = {
  id: 'lineage', label: 'Linaje', hint: 'Explorador del linaje: contribuyentes, impacto, tipos de linaje y estado de cada vínculo', Component: LineageView,
};
