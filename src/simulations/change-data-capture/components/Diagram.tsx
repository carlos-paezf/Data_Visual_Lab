import { useLayoutEffect, useRef, type ReactNode, type SVGProps } from 'react';
import { FitSvg } from '../../../shared/ui/FitSvg';
import { useCdc } from '../state/store';
import { fmtDiff, fmtInt, RECON_GLYPH, RECON_LABEL } from '../content/format';
import { maskedLabel, maskedType } from '../content/narrative';
import { maskedNodeStatus } from '../content/mask';
import type { LogRecord } from '../domain';
import type { CdcView, SourceRowView, TargetRowView } from '../state/view';

/**
 * Diagrama principal (Apéndice B.2): Origen → Log → Conector o Extractor → Cola → Consumidor → Destino, con el checkpoint y el
 * indicador de divergencia. Todo se dibuja en un único SVG adaptable (FitSvg) y se deriva de la operación activa: la ficha viaja del
 * actor al siguiente nodo, las celdas cambiadas se resaltan (antes → después) y, en un DELETE, la fila se retira con una marca mientras el
 * evento permanece en el log. Con movimiento reducido no hay desplazamiento: la ficha queda en destino y el resaltado es estático.
 * El estado lógico no depende del movimiento.
 */

const MIN_W = 1180;
const MIN_H = 380;
const NODE_IDS = ['source', 'log', 'connector', 'queue', 'consumer', 'target'] as const;
type NodeId = (typeof NODE_IDS)[number];
const TOP = 58;
const GAP = 22;
const MARGIN = 6;
const HEAD_H = 50;
/** Columna propia de la marca de fila («sin confirmar», «retirada», «×n»): nunca comparte caja con el importe (R3-01). */
const MARK_W = 26;
const ROW_H = 23;
const BOTTOM_H = 60;
/** Por encima de este número de elementos una tabla se representa de forma agregada (B.2). */
export const AGGREGATE_ABOVE = 150;

const NODE_COLOR: Readonly<Record<NodeId, string>> = {
  source: 'var(--source)', log: 'var(--transform)', connector: 'var(--micro)', queue: 'var(--batch)', consumer: 'var(--stream)', target: 'var(--done)',
};

/** Texto SVG que nunca rebasa su caja: si el texto medido supera `max`, se comprime con `textLength`. */
function FitText({ max, children, ...props }: Omit<SVGProps<SVGTextElement>, 'ref'> & { max: number; children: ReactNode }) {
  const ref = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.getComputedTextLength !== 'function') return;
    el.removeAttribute('textLength');
    el.removeAttribute('lengthAdjust');
    const w = el.getComputedTextLength();
    if (w > max && max > 10) { el.setAttribute('textLength', String(Math.floor(max))); el.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
  });
  return <text ref={ref} {...props}>{children}</text>;
}

const STATUS_TEXT: Readonly<Record<string, string>> = {
  idle: 'inactivo', snapshotting: 'lectura inicial', streaming: 'leyendo el log', disconnected: 'desconectado', 'recovery-required': 'recuperación requerida', stopped: 'detenido',
};
const CONSUMER_TEXT: Readonly<Record<string, string>> = { idle: 'en espera', running: 'aplicando', down: 'caído', blocked: 'bloqueado' };

/** Ruta de la ficha de una operación: nodo origen y nodo destino (6 = franja del checkpoint). */
function routeOf(view: CdcView): [number, number] | null {
  const op = view.op;
  if (!op) return null;
  const cdc = view.primary.strategy === 'log-cdc';
  switch (op.actor) {
    case 'source': return [0, 1];
    case 'snapshot': return cdc ? [0, 3] : [0, 5];
    case 'extractor': return [0, 5];
    case 'connector': return op.kind === 'emit' ? [2, 3] : op.kind === 'read' ? [1, 2] : [2, 2];
    case 'queue': return [3, 4];
    case 'consumer': return [4, 4];
    case 'target': return cdc ? [4, 5] : [2, 5];
    case 'checkpoint': return [5, 6];
    case 'retention': return [1, 1];
    default: return null;
  }
}

function Cell({ x, y, w, hl, pending, children, anchor = 'start', className = '' }: { x: number; y: number; w: number; hl: boolean; pending?: boolean; children: ReactNode; anchor?: 'start' | 'end'; className?: string }) {
  const tx = anchor === 'end' ? x + w - 4 : x + 4;
  return (
    <g>
      {hl && <rect className="cdc-cell-hl" x={x} y={y + 2} width={w} height={ROW_H - 4} rx={3} />}
      {pending && <rect className="cdc-cell-pending" x={x} y={y + 2} width={w} height={ROW_H - 4} rx={3} />}
      <FitText max={w - 6} className={`cdc-cell ${className}`} x={tx} y={y + 16.5} textAnchor={anchor}>{children}</FitText>
    </g>
  );
}

function SourceTable({ rows, x, y, w, cap, hidden }: { rows: readonly SourceRowView[]; x: number; y: number; w: number; cap: number; hidden: ReadonlySet<string> }) {
  if (hidden.has('diagram:tables')) return <text className="cdc-note" x={x} y={y + 18}>tabla oculta en evaluación</text>;
  if (rows.length > AGGREGATE_ABOVE) return <text className="cdc-note" x={x} y={y + 18}>{`${fmtInt(rows.length)} filas (vista agregada)`}</text>;
  const shown = rows.slice(0, cap);
  const w1 = 40; const w3 = 64; const w2 = w - w1 - MARK_W - w3;
  return (
    <g data-testid="diagram-source-rows">
      <text className="cdc-th" x={x + 4} y={y + 14}>txn</text><text className="cdc-th" x={x + w1 + 4} y={y + 14}>cliente</text><text className="cdc-th" x={x + w - 4} y={y + 14} textAnchor="end">importe</text>
      {shown.map((r, i) => {
        const yy = y + 20 + i * ROW_H;
        const p = r.pending;
        const removed = r.mark === 'removed' || p?.type === 'DELETE';
        return (
          <g key={r.key} className={`cdc-row ${removed ? 'removed' : ''}`} data-key={r.key} data-mark={r.mark} data-pending={p ? p.type.toLowerCase() : undefined}>
            <Cell x={x} y={yy} w={w1} hl={r.mark === 'new'} pending={p?.type === 'INSERT'} className="mono">{r.key}</Cell>
            <Cell x={x + w1} y={yy} w={w2} hl={r.cols.includes('cliente') && r.mark !== 'none'}>{r.cliente || '—'}</Cell>
            <Cell x={x + w1 + w2 + MARK_W} y={yy} w={w3} anchor="end" hl={r.cols.includes('importe') && r.mark !== 'none'} pending={p?.type === 'UPDATE'} className="mono">
              {p?.type === 'UPDATE' || p?.type === 'INSERT' ? fmtInt(p.after ?? 0) : fmtInt(r.importe)}
            </Cell>
            {removed && <text className="cdc-removed-mark" data-testid="row-mark" x={x + w1 + w2 + MARK_W / 2} y={yy + 16.5} textAnchor="middle"><title>{p?.type === 'DELETE' ? 'borrado sin confirmar' : 'fila retirada'}</title>✕</text>}
            {p && p.type !== 'DELETE' && <text className="cdc-pending-mark" data-testid="row-mark" x={x + w1 + w2 + MARK_W / 2} y={yy + 16.5} textAnchor="middle"><title>{p.type === 'INSERT' ? 'inserción sin confirmar' : 'actualización sin confirmar'}</title>{p.type === 'INSERT' ? '＋' : '✎'}</text>}
          </g>
        );
      })}
      {rows.length > cap && <text className="cdc-note" x={x + 4} y={y + 20 + cap * ROW_H + 14}>{`… +${rows.length - cap} filas`}</text>}
    </g>
  );
}

function TargetTable({ rows, x, y, w, cap, hidden }: { rows: readonly TargetRowView[]; x: number; y: number; w: number; cap: number; hidden: ReadonlySet<string> }) {
  if (hidden.has('diagram:tables')) return <text className="cdc-note" x={x} y={y + 18}>tabla oculta en evaluación</text>;
  if (rows.length > AGGREGATE_ABOVE) return <text className="cdc-note" x={x} y={y + 18}>{`${fmtInt(rows.length)} filas (vista agregada)`}</text>;
  if (rows.length === 0) return <text className="cdc-note" x={x + 4} y={y + 18}>tabla vacía</text>;
  const shown = rows.slice(0, cap);
  const w1 = 40; const w3 = 64; const w2 = w - w1 - MARK_W - w3;
  return (
    <g data-testid="diagram-target-rows">
      <text className="cdc-th" x={x + 4} y={y + 14}>txn</text><text className="cdc-th" x={x + w1 + 4} y={y + 14}>cliente</text><text className="cdc-th" x={x + w - 4} y={y + 14} textAnchor="end">importe</text>
      {shown.map((r, i) => {
        const yy = y + 20 + i * ROW_H;
        const removed = r.mark === 'removed';
        return (
          <g key={`${r.key}-${i}`} className={`cdc-row ${removed ? 'removed' : ''}`} data-key={r.key} data-mark={r.mark}>
            <Cell x={x} y={yy} w={w1} hl={r.mark === 'new'} className="mono">{r.key}</Cell>
            <Cell x={x + w1} y={yy} w={w2} hl={r.mark !== 'none' && r.cols.includes('cliente')}>{r.cliente ?? '—'}</Cell>
            <Cell x={x + w1 + w2 + MARK_W} y={yy} w={w3} anchor="end" hl={r.mark !== 'none' && r.cols.includes('importe')} className="mono">{typeof r.importe === 'number' ? fmtInt(r.importe) : String(r.importe ?? '—')}</Cell>
            {removed && <text className="cdc-removed-mark" data-testid="row-mark" x={x + w1 + w2 + MARK_W / 2} y={yy + 16.5} textAnchor="middle"><title>fila retirada</title>✕</text>}
            {!removed && r.copies > 1 && <text className="cdc-pending-mark" data-testid="row-mark" x={x + w1 + w2 + MARK_W / 2} y={yy + 16.5} textAnchor="middle"><title>{`${r.copies} copias de la clave`}</title>{`×${r.copies}`}</text>}
          </g>
        );
      })}
      {rows.length > cap && <text className="cdc-note" x={x + 4} y={y + 20 + cap * ROW_H + 14}>{`… +${rows.length - cap} filas`}</text>}
    </g>
  );
}

function LogList({ records, x, y, w, cap, activeLsn, retainedFrom, hidden }: { records: readonly LogRecord[]; x: number; y: number; w: number; cap: number; activeLsn: number | null; retainedFrom: number; hidden: ReadonlySet<string> }) {
  if (hidden.has('diagram:log')) return <text className="cdc-note" x={x} y={y + 18}>log oculto en evaluación</text>;
  if (records.length === 0) return <text className="cdc-note" x={x + 4} y={y + 18}>sin registros</text>;
  const room = cap - 1;
  const activeIdx = activeLsn === null ? -1 : records.findIndex((r) => r.lsn === activeLsn);
  let start = Math.max(0, records.length - room);
  if (activeIdx >= 0 && activeIdx < start) start = activeIdx;
  const shown = records.slice(start, start + room);
  return (
    <g data-testid="diagram-log">
      <text className="cdc-th" x={x + 4} y={y + 14}>{start > 0 ? `… ${start} anteriores` : 'posición · registro'}</text>
      {shown.map((r, i) => {
        const yy = y + 20 + i * ROW_H;
        const active = r.lsn === activeLsn;
        const dead = r.lsn < retainedFrom;
        return (
          <g key={r.lsn} className={`cdc-logrow ${active ? 'active' : ''} ${dead ? 'expired' : ''}`} data-lsn={r.lsn} data-active={active}>
            {active && <rect className="cdc-cell-hl" x={x} y={yy + 2} width={w} height={ROW_H - 4} rx={3} />}
            <text className="cdc-cell mono" x={x + 4} y={yy + 16.5}>{r.lsn}</text>
            <FitText max={w - 36} className="cdc-cell" x={x + 32} y={yy + 16.5}>{`${maskedType(r.type, hidden)} ${r.key ?? r.txId}`}</FitText>
          </g>
        );
      })}
    </g>
  );
}

function Node({ i, x, y, w, h, id, title, sub, active, idle, children }: { i: number; x: number; y: number; w: number; h: number; id: NodeId; title: string; sub: string; active: boolean; idle?: boolean; children?: ReactNode }) {
  return (
    <g className="cdc-node" data-node={id} data-active={active} data-idle={idle ? 'true' : 'false'} data-testid={`node-${id}`} style={{ ['--c' as string]: NODE_COLOR[id] }} aria-label={`${title}: ${sub}`} role="group">
      <rect className="cdc-node-bg" x={x} y={y} width={w} height={h} rx={9} />
      <FitText max={w - 36} className="cdc-node-title" x={x + 10} y={y + 22}>{title}</FitText>
      <text className="cdc-node-flag" x={x + w - 10} y={y + 22} textAnchor="end" aria-hidden="true">{active ? '▶' : idle ? '–' : String(i + 1)}</text>
      <FitText max={w - 20} className="cdc-node-sub" x={x + 10} y={y + 41}>{sub}</FitText>
      {children}
    </g>
  );
}

export function Diagram({ view, hidden, reducedMotion, locked = hidden.size > 0 }: { view: CdcView; hidden: ReadonlySet<string>; reducedMotion: boolean; locked?: boolean }) {
  const fontScale = useCdc((st) => st.fontScale);
  const strategy = view.primary.strategy;
  const logBased = strategy === 'log-cdc';
  const pollBased = strategy === 'full-load' || strategy === 'incremental';
  const s = view.state;
  const op = view.op;
  const route = routeOf(view);
  const opText = op ? maskedLabel(op, hidden) : '';
  const active = (n: number): boolean => route !== null && (route[0] === n || route[1] === n);

  const sourceRowsList = view.sourceRows;
  const recon = view.primary.recon;
  const div = hidden.has('diagram:divergence') || hidden.has('recon:verdict') || hidden.has('metrics:reconcile')
    ? { glyph: '·', text: 'Reconciliación: oculta en evaluación', kind: 'hidden' }
    : recon.verdict === 'not-evaluable'
      ? { glyph: RECON_GLYPH['not-evaluable'], text: 'Reconciliación: no evaluable', kind: 'na' }
      : (() => {
        const c = recon.counts!;
        const n = c.missing + c.extra + c.different + c.duplicate;
        return n === 0
          ? { glyph: RECON_GLYPH.match, text: `Reconciliación: sin divergencia${c.pending ? ` · ${c.pending} pendiente(s)` : ''}`, kind: 'ok' }
          : { glyph: '≠', text: `Reconciliación: ${n} clave(s) divergente(s) · ${fmtDiff(recon.aggregates!.diffCOP)} COP`, kind: 'diff' };
      })();

  return (
    <FitSvg minW={MIN_W} minH={MIN_H} textScale={fontScale} className="cdc-svg" label="Diagrama: origen, log, conector, cola, consumidor y destino">
      {(vw, vh) => {
        const nodeW = (vw - 2 * MARGIN - 5 * GAP) / 6;
        const nodeH = vh - TOP - BOTTOM_H - 12;
        const cap = Math.max(3, Math.floor((nodeH - HEAD_H - 10) / ROW_H) - 1);
        const nx = (i: number): number => MARGIN + i * (nodeW + GAP);
        const bodyY = TOP + HEAD_H;
        const connY = TOP + 24;
        const stripY = TOP + nodeH + 10;
        const fromX = route ? (route[0] === 6 ? nx(5) : nx(route[0])) + nodeW / 2 : 0;
        const toX = route ? (route[1] === 6 ? nx(4) : nx(route[1])) + nodeW / 2 : 0;
        const laneY = TOP - 18;
        const tokenText = op ? String(op.refs.eventId ?? op.refs.key ?? op.refs.txId ?? (op.refs.offset !== undefined ? `#${op.refs.offset}` : '·')) : '';
        const lastEvent = s.queue.emitted > 0 ? view.cr.primary.run.events[s.queue.emitted - 1] : null;
        const shared = { y: TOP, w: nodeW, h: nodeH };
        const retained = s.source.retainedFrom;
        const cp = s.consumer.checkpoint;
        return (
          <>
            <defs>
              <marker id="cdc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" className="cdc-arrow-path" /></marker>
            </defs>
            <g className="cdc-status" data-testid="divergence" data-kind={div.kind}>
              <text className="cdc-status-text" x={MARGIN} y={20}><tspan className="cdc-status-glyph">{div.glyph}</tspan>{` ${div.text}`}</text>
              <text className="cdc-status-sub" x={vw - MARGIN} y={20} textAnchor="end">{`Estrategia: ${locked ? view.primary.lockedLabel : view.primary.label}${view.targets.length > 1 ? ' · las demás se ven en el Comparador' : ''}`}</text>
            </g>

            {NODE_IDS.slice(0, 5).map((_, i) => {
              const on = route !== null && Math.min(route[0], route[1]) <= i && Math.max(route[0], route[1]) > i;
              const idle = pollBased && i >= 1;
              return (
                <g key={i} className="cdc-conn" data-active={on} data-idle={idle}>
                  <line className="cdc-conn-line" x1={nx(i) + nodeW + 2} y1={connY} x2={nx(i + 1) - 6} y2={connY} markerEnd="url(#cdc-arrow)" />
                </g>
              );
            })}

            <Node i={0} id="source" x={nx(0)} {...shared} title="Origen" sub="tabla ventas · confirmada" active={active(0)}>
              <SourceTable rows={sourceRowsList} x={nx(0) + 6} y={bodyY} w={nodeW - 12} cap={cap - 1} hidden={hidden} />
              <FitText max={nodeW - 16} className="cdc-node-foot" x={nx(0) + 10} y={TOP + nodeH - 10}>
                {view.openTx.length ? `▸ ${view.openTx.map((t) => `${t.txId} abierta`).join(', ')}` : 'sin transacción abierta'}
              </FitText>
            </Node>

            <Node i={1} id="log" x={nx(1)} {...shared} title="Log de transacciones" sub={logBased ? `hasta la posición ${s.source.lastLsn}` : 'no interviene en esta estrategia'} active={active(1)} idle={!logBased}>
              <LogList records={view.log} x={nx(1) + 6} y={bodyY} w={nodeW - 12} cap={cap} activeLsn={op?.refs.lsn ?? null} retainedFrom={retained} hidden={hidden} />
              <FitText max={nodeW - 16} className="cdc-node-foot" x={nx(1) + 10} y={TOP + nodeH - 10}>{retained > 1 ? `retenido desde la posición ${retained}` : 'sin recorte de retención'}</FitText>
            </Node>

            <Node i={2} id="connector" x={nx(2)} {...shared} title={logBased ? 'Conector' : 'Extractor'}
              sub={logBased ? maskedNodeStatus('connector', s.connector.status, STATUS_TEXT[s.connector.status] ?? s.connector.status, hidden) : strategy === 'full-load' ? 'lee la tabla completa' : strategy === 'incremental' ? 'consulta por cursor' : 'lee la tabla de cambios'}
              active={active(2)}>
              <g className="cdc-info">
                {logBased ? (
                  <>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18}>{`leído hasta: ${s.connector.readLsn}`}</text>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18 + ROW_H}>{s.connector.restartLsn === null ? 'restartLsn: —' : `restartLsn: ${s.connector.restartLsn}`}</text>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18 + 2 * ROW_H}>{s.connector.confirmedCommitLsn === null ? 'confirmado: —' : `confirmado: ${s.connector.confirmedCommitLsn}`}</text>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18 + 3 * ROW_H}>{s.connector.snapshotLsn === null ? 'corte del snapshot: —' : `corte del snapshot: ${s.connector.snapshotLsn}`}</text>
                  </>
                ) : (
                  <>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18}>{strategy === 'incremental' ? `watermark: ${s.extractor.watermark ?? '—'}` : 'sin cursor'}</text>
                    <text className="cdc-line" x={nx(2) + 10} y={bodyY + 18 + ROW_H}>{`filas leídas: ${fmtInt(s.counters.rowsRead ?? 0)}`}</text>
                    <FitText max={nodeW - 16} className="cdc-note" x={nx(2) + 10} y={bodyY + 18 + 2 * ROW_H}>{opText}</FitText>
                  </>
                )}
              </g>
            </Node>

            <Node i={3} id="queue" x={nx(3)} {...shared} title="Cola (offsets)" sub={logBased ? `${s.queue.emitted} emitidos · ${s.queue.pending} pendientes` : 'no interviene'} active={active(3)} idle={!logBased}>
              {logBased && (
                <g className="cdc-info">
                  <text className="cdc-line" x={nx(3) + 10} y={bodyY + 18}>{lastEvent ? `último: ${lastEvent.eventId}` : 'sin eventos'}</text>
                  {lastEvent && <text className="cdc-line" x={nx(3) + 10} y={bodyY + 18 + ROW_H}>{`offset ${lastEvent.offset} · ${lastEvent.operation} ${lastEvent.businessKey}`}</text>}
                  {lastEvent && <text className="cdc-note" x={nx(3) + 10} y={bodyY + 18 + 2 * ROW_H}>{`posición ${lastEvent.logPosition ?? 'snapshot'}`}</text>}
                </g>
              )}
            </Node>

            <Node i={4} id="consumer" x={nx(4)} {...shared} title="Consumidor" sub={logBased ? maskedNodeStatus('consumer', s.consumer.status, CONSUMER_TEXT[s.consumer.status] ?? s.consumer.status, hidden) : 'no interviene'} active={active(4)} idle={!logBased}>
              {logBased && (
                <g className="cdc-info">
                  <text className="cdc-line" x={nx(4) + 10} y={bodyY + 18}>{`en búfer: ${s.consumer.buffered}`}</text>
                  <text className="cdc-line" x={nx(4) + 10} y={bodyY + 18 + ROW_H}>{`aplicados: ${s.counters.applied ?? 0}`}</text>
                  <text className="cdc-line" x={nx(4) + 10} y={bodyY + 18 + 2 * ROW_H}>{`pendientes: ${s.queue.pending}`}</text>
                </g>
              )}
            </Node>

            <Node i={5} id="target" x={nx(5)} {...shared} title="Destino" sub={`ventas_replica · ${view.primary.count} fila(s)`} active={active(5)}>
              <TargetTable rows={view.primary.rows} x={nx(5) + 6} y={bodyY} w={nodeW - 12} cap={cap - 1} hidden={hidden} />
              <FitText max={nodeW - 16} className="cdc-node-foot" x={nx(5) + 10} y={TOP + nodeH - 10}>{`suma: ${fmtInt(view.primary.sum)} COP`}</FitText>
            </Node>

            <g className="cdc-strip" data-active={route?.[1] === 6} data-testid="checkpoint-strip">
              <rect className="cdc-strip-bg" x={nx(4)} y={stripY} width={2 * nodeW + GAP} height={BOTTOM_H - 14} rx={8} />
              <text className="cdc-strip-title" x={nx(4) + 10} y={stripY + 20}>Checkpoint</text>
              <FitText max={2 * nodeW + GAP - 24} className="cdc-line" x={nx(4) + 10} y={stripY + 38}>
                {logBased
                  ? cp ? `consumidor: offset ${cp.offset}, commitLsn ${cp.commitLsn} · conector: restartLsn ${s.connector.restartLsn ?? '—'}` : 'consumidor: aún sin checkpoint'
                  : 'esta estrategia no usa checkpoint de consumidor'}
              </FitText>
            </g>
            <g className="cdc-legend-strip">
              <text className="cdc-note" x={nx(0) + 4} y={stripY + 18}>Resaltado: celda cambiada · borde discontinuo: sin confirmar · ✕ fila retirada (el log conserva el DELETE)</text>
              <text className="cdc-note" x={nx(0) + 4} y={stripY + 38}>{op ? `${view.position}/${view.total} · ${opText} · ${fmtInt(op.at)} ms` : 'Sin operaciones aplicadas'}</text>
            </g>

            {route && op && (
              <g className="cdc-token" key={`${view.variant.id}-${view.position}`} data-testid="token" data-reduced={reducedMotion} data-from={route[0]} data-to={route[1]}
                style={{ ['--fx' as string]: `${fromX}px`, ['--fy' as string]: `${laneY}px`, ['--tx' as string]: `${toX}px`, ['--ty' as string]: `${laneY}px` }}>
                <g className="cdc-token-body">
                  <rect x={-32} y={-12} width={64} height={24} rx={12} />
                  <FitText max={56} className="cdc-token-text" x={0} y={5} textAnchor="middle">{tokenText}</FitText>
                </g>
              </g>
            )}
          </>
        );
      }}
    </FitSvg>
  );
}

/** Texto accesible de la categoría de una clave (icono + texto). */
export const reconText = (status: keyof typeof RECON_LABEL): string => `${RECON_GLYPH[status]} ${RECON_LABEL[status]}`;
