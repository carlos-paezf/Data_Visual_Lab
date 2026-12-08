import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode, type SVGProps } from 'react';
import { NODE_IDS, NODE_META, SUBPROCESSES, type NodeId } from '../content/chapters';
import { fmtCop } from '../content/format';
import type { Operation } from '../domain/types';
import { activeSubprocesses, neutralNodesOf, ruleShort, type ConnectorState, type Ficha, type MedView } from '../state/view';

/**
 * Diagrama principal: Fuentes → Ingestión → Bronze → Silver → Gold → Consumo. Cada registro es una ficha que avanza por las
 * capas; una ficha bloqueada se detiene en la cuarentena de Silver y se marca con un icono, un texto y su motivo. Todo se
 * dibuja con geometría exacta en un único SVG (unidades de usuario) y el estado lógico no depende del movimiento.
 */

const W = 1200;
const H = 362;
const NODE_W = 150;
const STEP = 206;
const X0 = 10;
const HEAD_Y = 10;
const HEAD_H = 96;
const SLOT_Y = 132;
const ROW = 40;
const FICHA_W = 70;
const FICHA_H = 36;
const COL = 76;
const STRIP_Y = 322;

/**
 * Texto SVG que nunca rebasa su caja (R3-03): si el texto medido supera `max` (unidades de usuario), se comprime con
 * `textLength` en lugar de desbordar. El texto completo sigue en el DOM.
 */
function FitText({ max, children, ...props }: Omit<SVGProps<SVGTextElement>, 'ref'> & { max: number; children: ReactNode }) {
  const ref = useRef<SVGTextElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof el.getComputedTextLength !== 'function') return;
    el.removeAttribute('textLength');
    el.removeAttribute('lengthAdjust');
    const w = el.getComputedTextLength();
    if (w > max) { el.setAttribute('textLength', String(Math.floor(max))); el.setAttribute('lengthAdjust', 'spacingAndGlyphs'); }
  });
  return <text ref={ref} {...props}>{children}</text>;
}

const nodeX = (i: number) => X0 + i * STEP;
const CONNECTOR_Y = HEAD_Y + 46;

export const NODE_COLOR: Readonly<Record<NodeId, string>> = {
  sources: 'var(--source)', ingest: 'var(--transform)', bronze: 'var(--bronze)', silver: 'var(--silver)', gold: 'var(--gold)', consumption: 'var(--done)',
};

const STATUS_TEXT: Readonly<Record<Ficha['status'], string>> = {
  waiting: 'en la fuente', bronze: 'en Bronze', accepted: 'aceptada', rejected: 'rechazada', duplicate: 'duplicado excedente', held: 'retenida', gold: 'en Gold', published: 'publicada',
};
const MARK: Readonly<Record<Ficha['status'], string>> = { waiting: '○', bronze: '◆', accepted: '✓', rejected: '✕', duplicate: '⧉', held: '⏸', gold: '✓', published: '✓' };
const GATE_GLYPH: Readonly<Record<string, string>> = { authorized: '✓', partial: '◐', blocked: '⛔', 'review-required': '?' };
const GATE_TEXT: Readonly<Record<string, string>> = { authorized: 'autorizado', partial: 'parcial', blocked: 'bloqueado', 'review-required': 'requiere revisión' };
const GATE_OF_CONNECTOR: readonly (string | null)[] = [null, 'ingest→bronze', 'bronze→silver', 'silver→gold', 'gold→consumo'];

/** Posición (unidades de usuario) de la ficha dentro de su columna. */
function slotXY(node: NodeId, column: Ficha['column'], slot: number): { x: number; y: number } {
  const i = NODE_IDS.indexOf(node);
  if (node === 'silver') return { x: nodeX(i) + (column === 'quarantine' ? COL : 0), y: SLOT_Y + slot * ROW };
  return { x: nodeX(i) + (slot % 2) * COL, y: SLOT_Y + Math.floor(slot / 2) * ROW };
}

function ficheText(f: Ficha, hidden: ReadonlySet<string>): string {
  if (f.status === 'waiting') return f.sourceId;
  if (f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held') {
    if (hidden.has('diagram:reasons')) return 'bloqueada';
    return f.status === 'rejected' ? (f.ruleId ? ruleShort(f.ruleId) : 'rechazada') : f.status === 'duplicate' ? 'duplicado' : 'retenida';
  }
  return STATUS_TEXT[f.status];
}

function ficheLabel(f: Ficha, hidden: ReadonlySet<string>): string {
  const blocked = f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held';
  if (blocked && hidden.has('diagram:reasons')) return `${f.recordId} ${ficheText(f, hidden)}, transacción ${f.txn}: bloqueada`;
  return `${f.recordId} ${ficheText(f, hidden)}, transacción ${f.txn}: ${STATUS_TEXT[f.status]}${blocked && f.reason ? `. ${f.reason}` : ''}`;
}

function onKey(action: () => void) {
  // Espacio lo resuelve el armazón sobre los elementos con rol de botón (dispara el clic); aquí solo Intro.
  return (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); action(); } };
}

function nodeLines(view: MedView, node: NodeId, hidden: ReadonlySet<string>): [string, string] {
  const count = (pred: (f: Ficha) => boolean) => view.fichas.filter(pred).length;
  const m = view.metrics;
  switch (node) {
    case 'sources': { const n = count((f) => f.status === 'waiting'); return ['5 sistemas de origen', n ? `${n} registro${n === 1 ? '' : 's'} por ingerir` : 'todos ingeridos']; }
    case 'ingest': return view.events.count ? [`${view.events.count} evento${view.events.count === 1 ? '' : 's'}`, String(view.events.last?.input.eventId ?? '')] : ['sin eventos', 'en espera'];
    case 'bronze': { const n = count((f) => f.status !== 'waiting'); return n ? [`${n} fila${n === 1 ? '' : 's'} guardada${n === 1 ? '' : 's'}`, 'texto de origen'] : ['sin filas', 'solo agregar']; }
    case 'silver': {
      const a = count((f) => f.status === 'accepted' || f.status === 'gold' || f.status === 'published');
      const b = count((f) => f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held');
      return a + b === 0 ? ['sin evaluar', 'reglas y contrato'] : [`${a} promovida${a === 1 ? '' : 's'}`, `${b} en cuarentena`];
    }
    // Gold y Consumo dicen si hubo resultado: son conclusión salvo que el total de Gold (`metrics:gold`) o la decisión del gate sean evidencia.
    case 'gold': if (hidden.has('metrics:gold')) return ['producto de datos', 'resultado no mostrado']; return m.goldTotal.value !== null ? ['resumen derivado', `total ${fmtCop(m.goldTotal.value)}`] : ['sin calcular', 'producto de datos'];
    case 'consumption': if (hidden.has('diagram:gates')) return ['ventas_por_ciudad', 'estado no mostrado']; return view.published ? ['ventas_por_ciudad', 'publicado'] : ['sin publicar', 'versión vigente: ninguna'];
  }
}

function cityLines(view: MedView): string[] {
  return view.mr.run.operations.slice(0, view.position).filter((o) => o.kind === 'aggregate').map((o) => `${String(o.input.city)} · ${String(o.output.transactions)} · ${fmtCop(Number(o.output.total))}`);
}
function publishLines(view: MedView): string[] {
  return view.mr.run.operations.slice(0, view.position).filter((o) => o.kind === 'publish' && o.state === 'applied').map((o) => `${String(o.input.product)}@${String(o.output.published)}`);
}

function Connector({ i, state, gate, hidden }: { i: number; state: ConnectorState; gate: Operation | null; hidden: ReadonlySet<string> }) {
  const x1 = nodeX(i) + NODE_W + 3;
  const x2 = nodeX(i + 1) - 3;
  const mid = (x1 + x2) / 2;
  // VC-01: con el candado ningún conector distingue pasó, bloqueó o falló (ni siquiera «activo», que solo aparece si la compuerta autoriza).
  const shown: ConnectorState = hidden.has('diagram:gates') ? 'idle' : state;
  const decision = gate && !hidden.has('diagram:gates') ? String(gate.output.decision ?? gate.result) : null;
  return (
    <g className="med-conn" data-state={shown} data-testid={`connector-${i}`}>
      <line className="med-conn-line" x1={x1} y1={CONNECTOR_Y} x2={x2 - 5} y2={CONNECTOR_Y} markerEnd={`url(#med-arrow-${shown})`} />
      {shown === 'blocked' && (
        <g className="med-conn-block"><circle cx={mid} cy={CONNECTOR_Y} r={9} /><text x={mid} y={CONNECTOR_Y + 4.5} textAnchor="middle">✕</text><title>Bloqueado</title></g>
      )}
      {decision && (
        <g className="med-gate" data-decision={decision}>
          <text x={mid} y={CONNECTOR_Y + 30} textAnchor="middle" className="med-gate-glyph">{GATE_GLYPH[decision] ?? '·'}</text>
          <FitText max={STEP - NODE_W - 4} x={mid} y={CONNECTOR_Y + 44} textAnchor="middle" className="med-gate-text">{GATE_TEXT[decision] ?? decision}</FitText>
          <title>{`Quality Gate ${String(gate?.input.gate)}: ${GATE_TEXT[decision] ?? decision}`}</title>
        </g>
      )}
    </g>
  );
}

export function Diagram({ view, hidden, layer, record, onLayer, onRecord, reducedMotion }: {
  view: MedView;
  hidden: ReadonlySet<string>;
  layer: NodeId | null;
  record: string | null;
  onLayer: (node: NodeId | null) => void;
  onRecord: (id: string | null, origin?: Element) => void;
  reducedMotion: boolean;
}) {
  const activeNodes: ReadonlySet<NodeId> = hidden.has('diagram:gates') && view.op ? new Set(neutralNodesOf(view.op)) : view.activeNodes;
  const subActive = layer ? activeSubprocesses(layer, view.op) : new Set<string>();
  const subs = layer ? SUBPROCESSES[layer] : [];
  const gates = view.mr.run.operations.slice(0, view.position).filter((o) => o.kind === 'gate-decision');
  const gateFor = (g: string | null) => (g ? gates.filter((o) => o.input.gate === g).pop() ?? null : null);
  const chipW = subs.length ? Math.min(156, (W - 2 * X0 - (subs.length - 1) * 8) / subs.length) : 0;
  const ghosts = view.fichas.filter((f) => f.bronzeSlot !== null);
  const moving = [...view.fichas].sort((a, b) => Number(a.active) - Number(b.active));
  const cities = cityLines(view);
  const published = publishLines(view);
  const ingest = view.events.last;

  return (
    <svg className="med-svg" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Diagrama de capas: Fuentes, Ingestión, Bronze, Silver, Gold y Consumo" data-testid="diagram" data-reduced={reducedMotion}>
      <defs>
        {(['idle', 'passed', 'active', 'blocked'] as const).map((s) => (
          <marker key={s} id={`med-arrow-${s}`} className={`med-arrow ${s}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" /></marker>
        ))}
      </defs>

      {[0, 1, 2, 3, 4].map((i) => <Connector key={i} i={i} state={view.connectors[i]} gate={gateFor(GATE_OF_CONNECTOR[i])} hidden={hidden} />)}

      {NODE_IDS.map((node, i) => {
        const x = nodeX(i);
        const meta = NODE_META[node];
        const [l1, l2] = nodeLines(view, node, hidden);
        const active = activeNodes.has(node);
        const selected = layer === node;
        const toggle = () => onLayer(selected ? null : node);
        return (
          <g key={node} className="med-node" data-node={node} data-active={active} data-selected={selected} style={{ ['--c' as string]: NODE_COLOR[node] }}>
            <rect className="med-node-bg" x={x} y={HEAD_Y} width={NODE_W} height={HEAD_H} rx={9} />
            <g className="med-node-hit" role="button" tabIndex={0} aria-expanded={selected} data-testid={`node-${node}`} onClick={toggle} onKeyDown={onKey(toggle)}>
              {/* El nombre accesible sale del texto visible (título, subtítulo y cifras); aria-expanded indica si los subprocesos están a la vista. */}
              <rect className="med-node-hit-area" x={x} y={HEAD_Y} width={NODE_W} height={HEAD_H} rx={9} />
              <text className="med-node-title" x={x + 12} y={HEAD_Y + 27}>{meta.label}</text>
              <FitText max={NODE_W - 24} className="med-node-sub" x={x + 12} y={HEAD_Y + 46}>{meta.sub}</FitText>
              <FitText max={NODE_W - 24} className="med-node-l1" x={x + 12} y={HEAD_Y + 68}>{l1}</FitText>
              <FitText max={NODE_W - 24} className="med-node-l2" x={x + 12} y={HEAD_Y + 86}>{l2}</FitText>
              <text className="med-node-flag" x={x + NODE_W - 10} y={HEAD_Y + 24} textAnchor="end" aria-hidden="true">{active ? '▶' : selected ? '▼' : '▷'}</text>
            </g>
          </g>
        );
      })}

      {/* Ingestión: detalle del último evento (no hay fichas: las ventas la atraviesan en un solo paso). */}
      <g className="med-ingest-info" data-testid="ingest-info">
        <text x={nodeX(1)} y={SLOT_Y + 14} className="med-slot-label">Último evento</text>
        {ingest ? (
          <>
            <text x={nodeX(1)} y={SLOT_Y + 38} className="med-info-big">{String(ingest.input.eventId)}</text>
            <text x={nodeX(1)} y={SLOT_Y + 58} className="med-info">{`${String(ingest.input.source)} · ${String(ingest.input.records)} reg.`}</text>
            <text x={nodeX(1)} y={SLOT_Y + 76} className="med-info">{String(ingest.input.batchId)}</text>
            <text x={nodeX(1)} y={SLOT_Y + 100} className="med-info">{hidden.has('narrative:result') ? '· recibido' : ingest.state === 'applied' ? '✓ persistido' : ingest.state === 'skipped' ? '↷ ya persistido' : '✕ no persistido'}</text>
          </>
        ) : <text x={nodeX(1)} y={SLOT_Y + 38} className="med-info">sin eventos aún</text>}
      </g>

      <text x={nodeX(3)} y={SLOT_Y - 6} className="med-slot-label">Promovidas</text>
      <text x={nodeX(3) + COL} y={SLOT_Y - 6} className="med-slot-label">Cuarentena</text>
      <text x={nodeX(2)} y={SLOT_Y - 6} className="med-slot-label">Conservadas (origen)</text>

      {ghosts.map((f) => {
        const p = slotXY('bronze', 'main', f.bronzeSlot as number);
        return (
          <g key={`ghost-${f.recordId}`} className="med-ghost" transform={`translate(${p.x} ${p.y})`} aria-hidden="true">
            <rect width={FICHA_W} height={FICHA_H} rx={6} />
            <text x={7} y={15}>{f.recordId}</text>
            <FitText max={FICHA_W - 12} x={7} y={29} className="med-ficha-sub">conservada</FitText>
          </g>
        );
      })}

      {moving.map((f) => {
        const p = slotXY(f.node, f.column, f.slot);
        const blocked = f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held';
        const sel = record === f.recordId;
        return (
          <g key={f.recordId} className="med-ficha" role="button" tabIndex={0} aria-pressed={sel} aria-label={ficheLabel(f, hidden)} data-testid={`ficha-${f.recordId}`}
            data-status={blocked ? 'blocked' : f.status} data-kind={!hidden.has('diagram:reasons') ? f.status : undefined} data-active={f.active} data-selected={sel}
            style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={(e) => onRecord(sel ? null : f.recordId, e.currentTarget)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onRecord(sel ? null : f.recordId, e.currentTarget); } }}>
            <rect width={FICHA_W} height={FICHA_H} rx={6} />
            <text x={7} y={15} className="med-ficha-id">{f.recordId}<tspan className="med-ficha-mark" dx={5} aria-hidden="true">{MARK[f.status]}</tspan></text>
            <FitText max={FICHA_W - 12} x={7} y={29} className="med-ficha-sub">{ficheText(f, hidden)}</FitText>
            {!hidden.has('diagram:reasons') && f.reason && blocked && <title>{`${f.recordId}: ${f.reason}`}</title>}
          </g>
        );
      })}

      {cities.length > 0 && (
        <g className="med-gold-info" data-testid="gold-info">
          {cities.slice(0, 4).map((c, k) => <text key={c} x={nodeX(4)} y={SLOT_Y + 2 * ROW + 20 + k * 17} className="med-info">{c}</text>)}
        </g>
      )}
      {published.length > 0 && (
        <g className="med-publish-info" data-testid="publish-info">
          {published.map((p, k) => <text key={p} x={nodeX(5)} y={SLOT_Y + 2 * ROW + 20 + k * 17} className="med-info">{p}</text>)}
        </g>
      )}

      <g className="med-strip" data-testid="subprocesses" aria-label="Subprocesos de la capa seleccionada">
        {layer ? (
          <>
            <text x={X0} y={STRIP_Y - 6} className="med-strip-title" style={{ fill: NODE_COLOR[layer] }}>{`Subprocesos de ${NODE_META[layer].label} (${subs.length})`}</text>
            {subs.map((s, k) => {
              const on = subActive.has(s.id);
              return (
                <g key={s.id} className="med-chip" data-active={on} data-testid={`sub-${layer}-${s.id}`} transform={`translate(${X0 + k * (chipW + 8)} ${STRIP_Y})`} style={{ ['--c' as string]: NODE_COLOR[layer] }}>
                  <rect width={chipW} height={34} rx={6} />
                  <FitText max={chipW - 14} x={8} y={15} className="med-chip-label">{`${on ? '▶ ' : ''}${s.label}`}</FitText>
                  {s.ruleId && !hidden.has('narrative:rule') && <FitText max={chipW - 14} x={8} y={28} className="med-chip-sub">{s.ruleId.replace('R-', '')}</FitText>}
                  <title>{s.detail}</title>
                </g>
              );
            })}
          </>
        ) : <text x={X0} y={STRIP_Y + 18} className="med-strip-hint">Seleccione una capa para expandir sus subprocesos y una ficha para inspeccionar el registro.</text>}
      </g>
    </svg>
  );
}
