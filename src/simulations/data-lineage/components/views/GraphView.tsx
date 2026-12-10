import { BUSINESS_METADATA } from '../../content/metadata';
import { CLASSIFICATION_LABEL, EDGE_KIND_LABEL, EDGE_ROLE_LABEL, DISCREPANCY_LABEL, REASON_LABEL, fmtInt, plural, qual } from '../../content/format';
import { STATUS_ES, type DatasetId, type EdgeKind, type StatusReason } from '../../domain';
import { DEPTHS, type Direction } from '../../state/model';
import { useDl } from '../../state/store';
import type { NodeMetadata } from '../../state/model';
import { Masked, StatusBadge } from '../bits';
import { Legend } from '../graph/Legend';
import { LineageCanvas } from '../graph/LineageCanvas';
import { PathList } from '../graph/PathList';
import type { StageViewProps } from './types';

const DIRECTIONS: readonly { id: Direction; label: string }[] = [
  { id: 'upstream', label: 'Ascendente (hacia las fuentes)' },
  { id: 'downstream', label: 'Descendente (hacia los consumidores)' },
];
const depthLabel = (d: number | null): string => (d === null ? 'Completa' : String(d));

function Summary({ view }: Pick<StageViewProps, 'view'>) {
  const g = view.graph!;
  const c = g.counts;
  return (
    <p className="dl-summary" data-testid="graph-summary">
      <b>Recorrido.</b> Alcanza {plural(c.reachedNodes, 'nodo', 'nodos')} y {plural(c.reachedEdges, 'arista', 'aristas')}; en este paso se ven {fmtInt(c.shownNodes)} y {fmtInt(c.shownEdges)}.
      {' '}<span data-testid="hidden-depth"><b>{plural(c.hiddenByDepth, 'oculto', 'ocultos')}</b> por la profundidad</span>
      {c.atDepth !== null ? <> (y {plural(c.hiddenEdgesByDepth, 'arista', 'aristas')}, desde la profundidad {c.atDepth})</> : null}
      {c.hiddenByBudget > 0 ? <>, <b>{plural(c.hiddenByBudget, 'oculto', 'ocultos')}</b> por la cota de consulta</> : null}
      {c.pendingEdges > 0 ? <>; <span data-testid="pending-edges">{plural(c.pendingEdges, 'arista aún no emitida', 'aristas aún no emitidas')}</span> en este paso</> : null}.
    </p>
  );
}

function EdgeDetail({ view }: Pick<StageViewProps, 'view'>) {
  const e = view.edge;
  if (!e) return <p className="muted" data-testid="edge-empty">Seleccione una arista (en el grafo o en la lista) para ver su evidencia.</p>;
  return (
    <dl className="kv" data-testid="edge-detail">
      <div><dt>Arista</dt><dd>{qual(e.from)} → {qual(e.to)}</dd></div>
      <div><dt>Tipo y papel</dt><dd>{EDGE_KIND_LABEL[e.kind]} · {EDGE_ROLE_LABEL[e.role]}</dd></div>
      <div><dt>Estado</dt><dd><StatusBadge status={e.status} /></dd></div>
      <div><dt>Motivo</dt><dd>{REASON_LABEL[e.reason as StatusReason] ?? e.reason}{e.discrepancy ? ` · discrepancia: ${DISCREPANCY_LABEL[e.discrepancy] ?? e.discrepancy}` : ''}</dd></div>
      <div><dt>Evidencia</dt><dd>{e.evidence.length === 0 ? 'Ninguna ejecución la respalda' : e.evidence.join(', ')}</dd></div>
    </dl>
  );
}

function NodeInspector({ meta }: { meta: NodeMetadata | null }) {
  if (!meta) return <p className="muted">Seleccione un nodo.</p>;
  if (!meta.exists) return <p className="muted" data-testid="inspector-absent">{meta.label} todavía no existe en este paso: la ejecución que lo produce no se ha completado.</p>;
  const biz = meta.dataset ? BUSINESS_METADATA[meta.dataset as DatasetId] : undefined;
  return (
    <div className="dl-meta" data-testid="node-inspector" tabIndex={0} role="region" aria-label={`Metadatos de ${meta.label}`}>
      <h4>{meta.label}</h4>
      <div className="dl-meta-grid">
        <section data-family="technical"><h5>Técnicos</h5>
          {meta.technical ? (
            <dl className="kv">
              <div><dt>Versión</dt><dd>v{meta.technical.version}</dd></div>
              <div><dt>Filas</dt><dd>{fmtInt(meta.technical.rowCount)}</dd></div>
              <div><dt>Columnas</dt><dd>{meta.technical.columns.map((c) => `${c.name} (${CLASSIFICATION_LABEL[c.classification]})`).join(', ')}</dd></div>
            </dl>
          ) : <p className="muted">No aplica a este nodo.</p>}
        </section>
        <section data-family="business"><h5>De negocio <small className="muted">(declarados por el catálogo)</small></h5>
          {biz ? <dl className="kv"><div><dt>Descripción</dt><dd>{biz.description}</dd></div><div><dt>Responsable</dt><dd>{biz.owner}</dd></div></dl> : <p className="muted">Sin descripción declarada.</p>}
        </section>
        <section data-family="operational"><h5>Operativos</h5>
          {meta.operational ? (
            <dl className="kv">
              <div><dt>Creado en</dt><dd>{meta.operational.createdAt} ms simulados</dd></div>
              <div><dt>Ejecución</dt><dd>{meta.operational.runId === 'source' ? 'Fuente externa (sin ejecución)' : `${meta.operational.runId} · ${meta.operational.process ?? ''}`}</dd></div>
              <div><dt>Estado</dt><dd>{meta.operational.status === null ? '—' : (STATUS_ES[meta.operational.status] ?? meta.operational.status)}</dd></div>
              <div><dt>Huella del contenido</dt><dd><code>{meta.operational.fingerprint.slice(0, 12)}</code></dd></div>
            </dl>
          ) : <p className="muted">No aplica a este nodo.</p>}
        </section>
        <section data-family="provenance"><h5>Procedencia</h5>
          {meta.provenance ? (
            <dl className="kv">
              <div><dt>Ejecución</dt><dd>{meta.provenance.runId} · {meta.provenance.process}</dd></div>
              <div><dt>Entradas</dt><dd>{meta.provenance.inputs.join(', ') || '—'}</dd></div>
              <div><dt>Operaciones</dt><dd>{meta.provenance.ops.map((o) => `${o.opId} (${fmtInt(o.rowsIn)}→${fmtInt(o.rowsOut)} filas)`).join('; ')}</dd></div>
            </dl>
          ) : <p className="muted">Es una fuente: no la produjo ninguna ejecución del pipeline.</p>}
        </section>
      </div>
      <p className="muted">Aristas de tabla: {meta.inEdges} de entrada, {meta.outEdges} de salida.</p>
    </div>
  );
}

/** Vista del grafo: lienzo con recorrido ascendente o descendente, leyenda, resumen con lo oculto contado, evidencia de aristas y metadatos. */
export function GraphView({ view, hidden, reducedMotion }: StageViewProps) {
  const g = view.graph;
  const sel = useDl((s) => s.graph);
  const edgeId = useDl((s) => s.edge);
  const selectNode = useDl((s) => s.selectNode);
  const selectEdge = useDl((s) => s.selectEdge);
  const setDirection = useDl((s) => s.setDirection);
  const setDepth = useDl((s) => s.setDepth);
  const setScope = useDl((s) => s.setScope);
  if (!g) return null;
  const kinds = [...new Set(g.edges.map((e) => e.kind))] as EdgeKind[];
  return (
    <div className="dl-graph" data-testid="graph-view">
      <div className="dl-toolbar" role="group" aria-label="Recorrido del grafo">
        <div className="segmented" role="group" aria-label="Alcance">
          <button type="button" className={sel.scope === 'node' ? 'on' : ''} aria-pressed={sel.scope === 'node'} data-testid="scope-node" onClick={() => setScope('node')}>Desde un nodo</button>
          <button type="button" className={sel.scope === 'all' ? 'on' : ''} aria-pressed={sel.scope === 'all'} data-testid="scope-all" onClick={() => setScope('all')}>Grafo completo</button>
        </div>
        {sel.scope === 'node' && (
          <>
            <div className="segmented" role="group" aria-label="Sentido del recorrido">
              {DIRECTIONS.map((d) => <button key={d.id} type="button" className={sel.direction === d.id ? 'on' : ''} aria-pressed={sel.direction === d.id} data-testid={`dir-${d.id}`} onClick={() => setDirection(d.id)}>{d.label}</button>)}
            </div>
            <div className="segmented" role="group" aria-label="Profundidad">
              {DEPTHS.map((d) => <button key={String(d)} type="button" className={sel.depth === d ? 'on' : ''} aria-pressed={sel.depth === d} data-testid={`depth-${d ?? 'all'}`} onClick={() => setDepth(d)}>Profundidad {depthLabel(d)}</button>)}
            </div>
          </>
        )}
      </div>
      {g.status !== 'ok' ? <p className="muted" data-testid="graph-invalid">{g.reason ?? 'No se puede evaluar el recorrido.'}</p> : (
        <>
          <p className="muted dl-start" data-testid="graph-start">Nodo de partida: <b>{sel.node.slice(sel.node.indexOf(':') + 1)}</b>. Elija otro nodo del grafo (clic o Intro) para recorrerlo desde allí.</p>
          <div className="dl-canvas-wrap" data-testid="graph-canvas">
            <LineageCanvas model={g} edgeId={edgeId} onNode={selectNode} onEdge={selectEdge} reducedMotion={reducedMotion} />
          </div>
          <Legend counts={g.byStatus} kinds={kinds} pending={g.counts.pendingEdges} />
          <div className="dl-graph-info">
            {hidden.has('graph:summary') ? <Masked what="Recuento del recorrido" /> : <Summary view={view} />}
            <section className="dl-edge-box" aria-label="Evidencia de la arista"><h4>Evidencia de la arista</h4>
              {hidden.has('graph:edge') ? <Masked what="Evidencia" /> : <EdgeDetail view={view} />}
            </section>
            {view.chapter.inspector && (
              <section className="dl-edge-box" aria-label="Metadatos del nodo" data-testid="inspector-box"><h4>Metadatos del nodo</h4>
                {hidden.has('graph:inspector') ? <Masked what="Metadatos" /> : <NodeInspector meta={view.metadata} />}
              </section>
            )}
          </div>
          {hidden.has('graph:paths') ? <Masked what="Caminos" /> : <PathList model={g} edgeId={edgeId} onEdge={selectEdge} />}
        </>
      )}
    </div>
  );
}
