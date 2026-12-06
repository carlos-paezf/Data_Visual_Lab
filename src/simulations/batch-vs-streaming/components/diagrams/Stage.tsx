import type { KeyboardEvent } from 'react';
import type { Arch, Comp, Op, PipeState } from '../../engine/types';
import { consumerLabel, metricsAt } from '../../engine/metrics/metrics';
import { backlogOf, consumerLagOf } from '../../engine/simulate';
import { usePlayer } from '../../stores/player';
import { count } from '../../engine/processors/context';
import { FitSvg, fitParts, MONO_EM } from '../../../../shared/ui/FitSvg';
import { ARCH_COLOR, ARCH_TITLE, cop, copShort, secs, statusLook } from '../format';

/**
 * Geometría adaptable. El diagrama no es un dibujo fijo que se escala: cada medida se calcula a partir del
 * espacio disponible (en unidades de usuario) y el texto conserva su tamaño. Cuando falta espacio se muestran
 * menos paquetes y menos detalle secundario («+N más», detalle al pulsar), nunca letra más pequeña.
 * Cambiar de nivel de profundidad no mueve los componentes.
 */
const MIN_W = 1240;
const LANE_MIN_H = 168;
const PW = 69;
const PH = 22;
const PITCH_X = 73;
const PITCH_Y = 24;
/** Ancho de la ficha compacta según el identificador más largo (los duplicados añaden un sufijo). */
/** Ancho de un espacio en la tipografía monoespaciada de 12 unidades: el texto lleva espacios reales y `dx` conserva la separación. */
const SPACE = 12 * MONO_EM;
const arrivalText = (ms: number) => `t = ${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s`;
/**
 * Foco itinerante entre las fichas de evento (UX-11): cada carril tiene una sola parada de tabulador;
 * las flechas recorren las fichas del diagrama e Intro o Espacio abren el inspector del evento.
 */
export const packetKeys = (select: () => void) => (ev: KeyboardEvent<SVGGElement>) => {
  if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); ev.stopPropagation(); select(); return; }
  const dir = ev.key === 'ArrowRight' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' ? -1 : 0;
  if (!dir) return;
  ev.preventDefault();
  ev.stopPropagation();
  const all = [...(ev.currentTarget.ownerSVGElement?.querySelectorAll<SVGGElement>('.pkt[role="button"]:not(.ghost), .evt[role="button"]') ?? [])];
  all[(all.indexOf(ev.currentTarget) + dir + all.length) % all.length]?.focus();
};
const chipW = (idLen: number) => Math.max(50, Math.ceil(19 + idLen * 12 * MONO_EM));
const CHIP_H = 18;
const STATIONS: Comp[] = ['read', 'validate', 'transform', 'aggregate'];
/** Caracteres monoespaciados de 12 px que caben en `w` unidades. */
const chars = (w: number) => Math.max(0, Math.floor(w / (12 * MONO_EM)));
/** Por encima de este número de eventos se usa la visualización agregada (sin paquetes individuales). */
export const AGGREGATE_ABOVE = 150;

const NAMES: Record<Arch, { ingest: string; buffer: string; proc: string; stations: string[]; concept: string[] }> = {
  batch: {
    ingest: 'Ingestion Layer', buffer: 'Staging Area', proc: 'Batch Processor',
    stations: ['Lectura', 'Validation', 'Transform.', 'Aggregation'],
    concept: ['Datos acumulados', 'Procesamiento por lotes', 'Resultado'],
  },
  micro: {
    ingest: 'Ingestion Layer', buffer: 'Buffer de entrada', proc: 'Microbatch Processor',
    stations: ['Lectura', 'Validation', 'Transform.', 'Aggregation'],
    concept: ['Datos acumulados', 'Procesamiento por microlotes', 'Resultado'],
  },
  stream: {
    ingest: 'Event Producer', buffer: 'Event Broker', proc: 'Stream Processor',
    stations: ['Consumer', 'Validation', 'Transform.', 'Stateful Agg.'],
    concept: ['Cola de eventos', 'Procesamiento continuo', 'Resultado'],
  },
};

interface Col { x: number; w: number }
interface Cols { src: Col; ingest: Col; buffer: Col; proc: Col; sink: Col; dash: Col; right: number; bufCols: number; stW: number }
/** Columnas del carril para un ancho dado: el espacio que sobra va al buffer, al procesador y a los conectores. */
function colsOf(vw: number): Cols {
  const extra = Math.max(0, vw - MIN_W);
  const gap = (base: number) => base + extra * 0.07;
  const ingest = { x: 168, w: 124 + extra * 0.04 };
  const buffer = { x: ingest.x + ingest.w + gap(26), w: 230 + extra * 0.26 };
  const proc = { x: buffer.x + buffer.w + gap(52), w: 308 + extra * 0.28 };
  const sink = { x: proc.x + proc.w + gap(28), w: 118 + extra * 0.04 };
  const dash = { x: sink.x + sink.w + gap(20), w: 160 + extra * 0.1 };
  return {
    src: { x: 10, w: 134 }, ingest, buffer, proc, sink, dash, right: vw - 6,
    bufCols: Math.max(3, Math.floor((buffer.w - 11) / PITCH_X)), stW: (proc.w - 12) / 4,
  };
}

interface Geo { y0: number; H: number; nodeY: number; nodeH: number; rows: number; cy: number; top: number }
const geoOf = (y0: number, H: number): Geo => {
  const nodeY = y0 + 40;
  const nodeH = H - 62;
  return { y0, H, nodeY, nodeH, top: nodeY + 40, rows: Math.max(1, Math.floor((nodeH - 58) / PITCH_Y)), cy: nodeY + nodeH / 2 };
};

interface Pkt { id: string; x: number; y: number; cls: string; glyph: string; chip: boolean; ghost: boolean }

function layoutPackets(P: PipeState, generated: string[], g: Geo, X: Cols, bufRows: number, CHIP_W: number): { pkts: Pkt[]; more: Partial<Record<Comp, number>> } {
  const groups: Partial<Record<Comp, string[]>> = {};
  const pkts: Pkt[] = [];
  for (const id of generated) {
    const r = P.recs[id];
    if (!r) { pkts.push({ id, x: X.src.x + X.src.w - PW, y: g.cy - PH / 2, cls: 'pending', glyph: '○', chip: false, ghost: true }); continue; }
    (groups[r.comp] ??= []).push(id);
  }
  const more: Partial<Record<Comp, number>> = {};
  const place = (comp: Comp, cap: number, tail: boolean, at: (i: number) => [number, number], chip = false) => {
    const ids = (groups[comp] ?? []).sort((a, b) => P.recs[a].enteredAt - P.recs[b].enteredAt);
    const shown = tail ? ids.slice(-cap) : ids.slice(0, cap);
    if (ids.length > shown.length) more[comp] = ids.length - shown.length;
    shown.forEach((id, i) => {
      const [x, y] = at(i);
      const look = statusLook(P.recs[id].status);
      pkts.push({ id, x, y, cls: look.cls, glyph: look.glyph, chip, ghost: false });
    });
  };
  const inX = X.ingest.x + (X.ingest.w - PW) / 2;
  place('source', g.rows, false, (i) => [inX, g.top + i * PITCH_Y]);
  place('ingest', g.rows, false, (i) => [inX, g.top + i * PITCH_Y]);
  place('buffer', X.bufCols * bufRows, false, (i) => [X.buffer.x + 6 + (i % X.bufCols) * PITCH_X, g.top + Math.floor(i / X.bufCols) * PITCH_Y]);
  STATIONS.forEach((c, k) => place(c, g.rows, false, (i) => [X.proc.x + 6 + k * X.stW + (X.stW - PW) / 2, g.top + i * PITCH_Y]));
  const sinkCols = Math.max(2, Math.floor((X.sink.w - 10) / (CHIP_W + 4)));
  const sinkRows = Math.max(1, Math.floor((g.nodeH - 58) / (CHIP_H + 3)));
  place('sink', sinkCols * sinkRows, true, (i) => [X.sink.x + 6 + (i % sinkCols) * (CHIP_W + 4), g.top + Math.floor(i / sinkCols) * (CHIP_H + 3)], true);
  const below = g.nodeY + g.nodeH + 3;
  place('dlq', 3, true, (i) => [X.proc.x + 150 + i * (CHIP_W + 4), below], true);
  place('lost', 1, true, () => [X.ingest.x, below], true);
  return { pkts, more };
}

function activeEdge(op: Op | undefined, now: number): string | null {
  if (!op || now - op.t > 400) return null;
  switch (op.type) {
    case 'ingest': return 'src';
    case 'append': case 'enqueue': case 'release': return 'in';
    case 'read_batch': case 'dequeue': return 'buf';
    case 'persist': return 'proc';
    case 'publish': return 'sink';
    default: return null;
  }
}

function Node(p: {
  x: number; w: number; y: number; h: number; title: string; sub?: string; cls?: string;
  tip: string; onClick: () => void; active?: boolean;
}) {
  return (
    <g className={`node ${p.cls ?? ''} ${p.active ? 'active' : ''}`} onClick={p.onClick} tabIndex={0} role="button"
      aria-label={`${p.title}${p.sub ? ` ${p.sub}` : ''}. ${p.tip}`}
      onKeyDown={(e) => { if (e.key === 'Enter') p.onClick(); }}>
      <title>{p.tip}</title>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={8} />
      <text className="node-title" x={p.x + 8} y={p.y + 18}>{p.title}</text>
      {/* El espacio inicial no se dibuja (SVG lo descarta); separa título y subtítulo en el texto que leen las herramientas de asistencia. */}
      {p.sub && <text className="node-sub" x={p.x + 8} y={p.y + 34}>{` ${p.sub}`}</text>}
    </g>
  );
}

function Lane({ arch, y0, H, depth, now, X }: {
  arch: Arch; y0: number; H: number; depth: number; now: number; X: Cols;
}) {
  // El estado y la traza se leen del almacén, no por props: son objetos grandes y React (en desarrollo) compara las props en profundidad.
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const P = sim.pipes[arch];
  const g = geoOf(y0, H);
  const names = NAMES[arch];
  const selected = usePlayer((s) => s.selected);
  const node = usePlayer((s) => s.node);
  const set = usePlayer((s) => s.set);
  const aggregated = trace.events.length > AGGREGATE_ABOVE;
  const last = sim.last[arch];
  const edge = activeEdge(last, now);
  const open = (id: string) => set({ node: node?.lane === arch && node.id === id ? null : { lane: arch, id } });
  const isOpen = (id: string) => node?.lane === arch && node.id === id;
  const isStream = arch === 'stream';
  const backlog = backlogOf(P);
  const inProc = P.n.PROCESSING + P.n.VALIDATED + P.n.TRANSFORMED + P.n.PROCESSED + P.n.RETRYING;
  const down = isStream ? P.consumers.every((c) => c.status === 'down') : P.procDown;
  // Consumidores activos que no tienen ninguna partición asignada (más consumidores que particiones, o tras un rebalanceo).
  const idle = isStream ? P.consumers.map((_, i) => i).filter((i) => P.consumers[i].status !== 'down' && !P.assign.includes(i)) : [];
  const partlyDown = isStream && !down && P.consumers.some((c) => c.status === 'down');
  const color = ARCH_COLOR[arch];
  const avg = P.dash.count ? P.dash.total / P.dash.count : 0;
  const mid = g.cy;
  const untilNext = Math.max(0, P.sched.nextRun - now);
  const progress = 1 - untilNext / P.sched.interval;
  const triggered = last?.type === 'trigger' && now - last.t < 500;
  const schedText = `${depth === 1 ? 'Reloj' : 'Scheduler'} · próx. ${secs(P.sched.nextRun)}`;
  const cfg = trace.config;
  const CHIP_W = chipW(trace.events.reduce((n, e) => Math.max(n, e.id.length), 3));
  const foot = g.nodeY + g.nodeH - 7;
  // El reloj del scheduler se dibuja sobre el conector buffer → procesador.
  const schedW = 216;
  const schedX = (X.buffer.x + X.buffer.w + X.proc.x) / 2 - schedW / 2;
  // Encabezado del carril: primero lo esencial para comparar (latencia y avance); la configuración, si cabe.
  const m = metricsAt(sim, trace, arch, now);
  const stateFrom = isStream ? X.ingest.x + 250 : schedX + schedW + 14;
  const laneState = fitParts([
    `latencia media ${secs(m.latencyAvg, 2)}`,
    `publicados ${m.completed}/${trace.events.length}`,
    consumerLabel(P),
    depth >= 2 && (isStream ? cfg.stream.delivery : `cada ${secs(P.sched.interval)}`),
    depth >= 2 && isStream && `${cfg.stream.consumers} consumidor${cfg.stream.consumers > 1 ? 'es' : ''}`,
    depth >= 2 && isStream && `${cfg.stream.partitions} partición${cfg.stream.partitions > 1 ? 'es' : ''}`,
  ], chars(X.right - stateFrom));
  const procFoot = down ? 'CAÍDO · sin procesar' : fitParts([
    isStream ? `estado: ${P.agg.count} tx · ${cop(P.agg.total)}`
      : P.sched.current ? `${P.sched.current}: parcial ${P.agg.count} tx · ${cop(P.agg.total)}` : `en espera · ${count(P.batches.filter((b) => b.status === 'done').length, 'lote ejecutado', 'lotes ejecutados')}`,
    P.capFactor > 1 && `capacidad ÷${P.capFactor}`,
    isStream && depth >= 2 && P.generation > 0 && `rebalanceos: ${P.generation}`,
    isStream && depth >= 3 && idle.length > 0 && `sin partición: ${idle.map((i) => `C${i}`).join(', ')}`,
    isStream && depth >= 3 && `checkpoint #${P.ckpt.n}`,
  ], chars(X.proc.w - 16));
  // Detalle de particiones (nivel 3 o superior): una línea por partición si hay altura; si no, un resumen.
  const partLines = isStream && depth >= 3 ? P.parts.slice(0, 3).map((part, i) =>
    `P${i}→${P.consumers[P.assign[i]]?.status === 'down' ? '✕' : `C${P.assign[i]}`} fin ${part.log.length} leído ${part.pos} conf. ${part.committed}`) : [];
  const partRoom = Math.floor((g.nodeH - 40 - PITCH_Y - 6) / 15);
  const partShown = partLines.length <= partRoom ? partLines : [];
  const partSummary = partLines.length > partShown.length
    ? fitParts([P.parts.map((_, i) => `P${i}→${P.consumers[P.assign[i]]?.status === 'down' ? '✕' : `C${P.assign[i]}`}`).join(' '), 'detalle al pulsar'], chars(X.buffer.w - 16))
    : '';
  // Las filas de paquetes del buffer ceden altura a las líneas de particiones.
  const bufRows = Math.max(1, Math.floor((g.nodeH - 58 - Math.max(0, partShown.length - 1) * 15) / PITCH_Y));
  const { pkts, more } = aggregated ? { pkts: [], more: {} } : layoutPackets(P, sim.generated, g, X, bufRows, CHIP_W);
  // Fichas del procesador que no caben en sus estaciones: se declaran con «+N más» (QA2-08).
  const procMore = STATIONS.reduce((n, c) => n + (more[c] ?? 0), 0);

  return (
    <g className={`lane lane-${arch}`} style={{ ['--lane' as string]: color }}>
      <text className="lane-title" x={X.ingest.x} y={y0 + 25}>{ARCH_TITLE[arch]}</text>
      <text className="lane-state" x={X.right} y={y0 + 25} textAnchor="end">{laneState}</text>

      {/* Conectores */}
      <g className="edges">
        <path className={edge === 'src' ? 'on' : ''} d={`M${X.src.x + X.src.w + 2} ${mid} H${X.ingest.x - 3}`} markerEnd="url(#arrow)" />
        <path className={edge === 'in' ? 'on' : ''} d={`M${X.ingest.x + X.ingest.w} ${mid} H${X.buffer.x - 3}`} markerEnd="url(#arrow)" />
        <path className={edge === 'buf' ? 'on' : ''} d={`M${X.buffer.x + X.buffer.w} ${mid} H${X.proc.x - 3}`} markerEnd="url(#arrow)" />
        <path className={edge === 'proc' ? 'on' : ''} d={`M${X.proc.x + X.proc.w} ${mid} H${X.sink.x - 3}`} markerEnd="url(#arrow)" />
        <path className={edge === 'sink' ? 'on' : ''} d={`M${X.sink.x + X.sink.w} ${mid} H${X.dash.x - 3}`} markerEnd="url(#arrow)" />
      </g>

      {depth === 1 ? (
        <g className="concept">
          <Node x={X.ingest.x} w={X.buffer.x + X.buffer.w - X.ingest.x} y={g.nodeY} h={g.nodeH} title={names.concept[0]}
            sub={`${backlog} en espera`} tip="Los datos llegan y esperan aquí hasta ser procesados." onClick={() => open('buffer')} active={isOpen('buffer')} />
          <Node x={X.proc.x} w={X.proc.w} y={g.nodeY} h={g.nodeH} title={names.concept[1]} cls={down ? 'down' : ''}
            sub={isStream ? 'evento por evento' : `todo lo pendiente, cada ${secs(P.sched.interval)}`}
            tip="Validar, transformar y agregar." onClick={() => open('proc')} active={isOpen('proc')} />
          <Node x={X.sink.x} w={X.dash.x + X.dash.w - X.sink.x} y={g.nodeY} h={g.nodeH} title={names.concept[2]}
            tip="Indicadores disponibles para el negocio." onClick={() => open('dash')} active={isOpen('dash')} />
          <text className="concept-foot" x={X.ingest.x + 8} y={foot}>
            {isStream ? 'Flujo NO ACOTADO: sigue llegando, sin final definido' : 'Conjunto ACOTADO: tiene inicio y fin'}
          </text>
          <text className="concept-foot" x={X.proc.x + 8} y={foot}>
            {isStream ? '¿Cuándo? En cuanto el evento está disponible' : '¿Cuándo? Cuando el reloj lo indica'}
          </text>
        </g>
      ) : (
        <g>
          <Node x={X.ingest.x} w={X.ingest.w} y={g.nodeY} h={g.nodeH} title={names.ingest}
            cls={P.backpressure ? 'warn' : ''} sub={P.backpressure ? `retiene ${P.held.length}` : undefined}
            tip={isStream ? 'Serializa y publica cada evento en el broker.' : 'Lee, identifica y fecha cada registro.'}
            onClick={() => open('ingest')} active={isOpen('ingest')} />
          <Node x={X.buffer.x} w={X.buffer.w} y={g.nodeY} h={g.nodeH} title={names.buffer}
            sub={isStream ? `topic "ventas" · lag ${consumerLagOf(P)}` : count(backlog, 'pendiente', 'pendientes')}
            tip={isStream ? 'Log particionado: consumir un evento no lo elimina.' : 'Almacenamiento temporal: los registros esperan al scheduler.'}
            onClick={() => open('buffer')} active={isOpen('buffer')} />
          <Node x={X.proc.x} w={X.proc.w} y={g.nodeY} h={g.nodeH} title={names.proc} cls={down ? 'down' : partlyDown || P.capFactor > 1 ? 'warn' : ''}
            tip="Validación, transformación y agregación." onClick={() => open('proc')} active={isOpen('proc')} />
          <Node x={X.sink.x} w={X.sink.w} y={g.nodeY} h={g.nodeH} title="Data Sink" cls={P.sinkDown ? 'down' : ''}
            sub={count(P.sink.count, 'fila', 'filas')} tip="Persistencia durable de los resultados." onClick={() => open('sink')} active={isOpen('sink')} />
          <Node x={X.dash.x} w={X.dash.w} y={g.nodeY} h={g.nodeH} title="Analytics Dashboard"
            tip="Indicadores visibles para el negocio." onClick={() => open('dash')} active={isOpen('dash')} />
          {/* Estaciones internas del procesador */}
          {names.stations.map((s, k) => (
            <g key={s} className={`station ${depth >= 3 ? 'open' : ''} ${last && STATION_OF[last.type] === k && now - last.t < 500 ? 'on' : ''}`}>
              {depth >= 3 && <rect x={X.proc.x + 6 + k * X.stW + 2} y={g.nodeY + 23} width={X.stW - 4} height={g.nodeH - 44} rx={5} />}
              <text x={X.proc.x + 6 + (k + 0.5) * X.stW} y={g.nodeY + 35} textAnchor="middle">{depth >= 3 ? s : ''}</text>
            </g>
          ))}
          <text className="node-foot" x={X.proc.x + 8} y={foot}>{procFoot}</text>
          {!aggregated && partShown.map((line, i) => (
            <text key={i} className="node-foot" x={X.buffer.x + 8} y={foot - (partShown.length - 1 - i) * 15}>{line}</text>
          ))}
          {!aggregated && partSummary && <text className="node-foot" x={X.buffer.x + 8} y={foot}>{partSummary}</text>}
          {depth >= 3 && !isStream && P.sched.current && (
            <text className="node-foot" x={X.buffer.x + 8} y={foot}>{`lote activo: ${P.sched.current}`}</text>
          )}
          {depth >= 3 && (P.sink.dupWrites > 0 || P.sink.dedupedWrites > 0) && (
            <text className="node-foot bad" x={X.sink.x + 8} y={foot}>
              {P.sink.dupWrites ? `${P.sink.dupWrites} duplicada${P.sink.dupWrites > 1 ? 's' : ''}` : `${P.sink.dedupedWrites} sin efecto`}
            </text>
          )}
        </g>
      )}

      {down && <text className="down-label" x={X.proc.x + X.proc.w - 8} y={g.nodeY + 18} textAnchor="end">✕ NO DISPONIBLE</text>}
      {P.sinkDown && <text className="down-label" x={X.sink.x + X.sink.w - 8} y={g.nodeY + 34} textAnchor="end">✕ CAÍDO</text>}

      {/* Scheduler: reloj que gobierna el procesamiento por lotes */}
      {!isStream && (
        <g className={`sched ${triggered ? 'fire' : ''} ${isOpen('sched') ? 'active' : ''}`} onClick={() => open('sched')} role="button" tabIndex={0}
          aria-label={`${schedText}. Batch Scheduler`} onKeyDown={(e) => { if (e.key === 'Enter') open('sched'); }}>
          <title>Scheduler: activa un lote cada {secs(P.sched.interval)}</title>
          <rect x={schedX} y={y0 + 6} width={schedW} height={27} rx={6} />
          <circle cx={schedX + 15} cy={y0 + 19.5} r={7} />
          <path d={`M${schedX + 15} ${y0 + 19.5} V${y0 + 15} M${schedX + 15} ${y0 + 19.5} h3.5`} />
          <text x={schedX + 28} y={y0 + 24}>{schedText}</text>
          <rect className="bar-bg" x={schedX} y={y0 + 33} width={schedW} height={3} />
          <rect className="bar" x={schedX} y={y0 + 33} width={Math.max(0, Math.min(1, progress)) * schedW} height={3} />
          <path className="drop" d={`M${schedX + schedW / 2} ${y0 + 37} V${mid - 4}`} markerEnd="url(#arrow)" />
        </g>
      )}

      {/* Dashboard: lo único que ve el negocio */}
      <g className="kpi" key={P.dash.updates}>
        <text className="kpi-label" x={X.dash.x + 8} y={g.nodeY + 33}>Transacciones</text>
        <text className="kpi-value" x={X.dash.x + 8} y={g.nodeY + 50}>{P.dash.count}</text>
        <text className="kpi-label" x={X.dash.x + 8} y={g.nodeY + 65}>Ventas</text>
        <text className="kpi-value" x={X.dash.x + 8} y={g.nodeY + 82}>{cop(P.dash.total)}</text>
        {g.nodeH > 150 && (
          <>
            <text className="kpi-label" x={X.dash.x + 8} y={g.nodeY + 100}>Promedio</text>
            <text className="kpi-value small" x={X.dash.x + 8} y={g.nodeY + 116}>{cop(avg)}</text>
          </>
        )}
        <text className="node-foot" x={X.dash.x + 8} y={foot}>
          {P.dash.updatedAt === null ? 'sin publicar' : `act. t = ${secs(P.dash.updatedAt)}`}
        </text>
      </g>

      {aggregated ? (
        <g className="agg">
          <text x={X.buffer.x + X.buffer.w / 2} y={mid + 8} textAnchor="middle">{backlog}</text>
          <text className="agg-label" x={X.buffer.x + X.buffer.w / 2} y={mid + 25} textAnchor="middle">en espera</text>
          <rect className="bar-bg" x={X.buffer.x + 14} y={mid + 30} width={X.buffer.w - 28} height={5} rx={2.5} />
          <rect className="bar" x={X.buffer.x + 14} y={mid + 30} rx={2.5} height={5}
            width={Math.min(1, backlog / Math.max(20, trace.events.length / 4)) * (X.buffer.w - 28)} />
          <text x={X.proc.x + X.proc.w / 2} y={mid + 8} textAnchor="middle">{inProc}</text>
          <text className="agg-label" x={X.proc.x + X.proc.w / 2} y={mid + 25} textAnchor="middle">en procesamiento</text>
          <text x={X.sink.x + X.sink.w / 2} y={mid + 8} textAnchor="middle">{P.n.PUBLISHED}</text>
          <text className="agg-label" x={X.sink.x + X.sink.w / 2} y={mid + 25} textAnchor="middle">publicados</text>
        </g>
      ) : (
        <g>
          {pkts.map((p) => {
            const e = trace.byId[p.id];
            const firstPkt = pkts.find((x) => !x.ghost)?.id;
            const w = p.chip ? CHIP_W : PW;
            const amount = !p.chip && p.id.length <= 3 ? copShort(e.value).replace('$', '') : '';
            return (
              <g key={p.id} className={`pkt ${p.cls} ${p.chip ? 'chip' : ''} ${p.ghost ? 'ghost' : ''} ${selected === p.id ? 'sel' : ''}`}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={() => set({ selected: p.id })}
                role="button" tabIndex={p.id === firstPkt ? 0 : -1} aria-label={`${p.id}${amount ? ` ${amount}` : ''}, evento, ${statusLook(P.recs[p.id]?.status ?? 'GENERATED').text}`}
                onKeyDown={packetKeys(() => set({ selected: p.id }))}>
                <title>{`${p.id} · ${e.value === null ? 'sin monto' : cop(e.value)} · ${statusLook(P.recs[p.id]?.status ?? 'GENERATED').text}`}</title>
                <rect width={w} height={p.chip ? CHIP_H : PH} rx={4} />
                <text x={4} y={p.chip ? 13.5 : 16}>
                  <tspan className="glyph">{p.glyph}</tspan>
                  <tspan dx={3 - SPACE}>{` ${p.id}`}</tspan>
                  {amount && <tspan className="amount" dx={4 - SPACE}>{` ${amount}`}</tspan>}
                </text>
              </g>
            );
          })}
          {more.buffer && <text className="more" x={X.buffer.x + X.buffer.w - 8} y={g.nodeY + 18} textAnchor="end">+{more.buffer} más</text>}
          {procMore > 0 && !down && <text className="more" x={X.proc.x + X.proc.w - 8} y={g.nodeY + 18} textAnchor="end">+{procMore} más</text>}
          {more.sink && <text className="more" x={X.sink.x + X.sink.w - 8} y={g.nodeY + 18} textAnchor="end">+{more.sink}</text>}
        </g>
      )}
      {P.n.REJECTED > 0 && <text className="bin bad" x={X.proc.x + 8} y={g.nodeY + g.nodeH + 16}>✕ Rechazados: {P.n.REJECTED}</text>}
      {P.n.FAILED > 0 && <text className="bin bad" x={X.ingest.x + CHIP_W + 6} y={g.nodeY + g.nodeH + 16}>! Perdidos: {P.n.FAILED}</text>}
    </g>
  );
}

const STATION_OF: Partial<Record<Op['type'], number>> = {
  read_batch: 0, dequeue: 0, validate: 1, reject: 1, dedup: 1, transform: 2, aggregate: 3,
};

function Source({ height, X }: { height: number; X: Cols }) {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const selected = usePlayer((s) => s.selected);
  const set = usePlayer((s) => s.set);
  const done = new Set(sim.generated);
  const upcoming = trace.events.filter((e) => !done.has(e.id));
  const x = X.src.x + 8;
  const w = X.src.w - 16;
  const cap = Math.max(2, Math.floor((height - 112 - 22) / PITCH_Y));
  const last = sim.last.source;
  const firing = last?.type === 'generate' && sim.now - last.t < 300;
  return (
    <g className={`source ${firing ? 'fire' : ''}`}>
      <rect className="source-box" x={X.src.x} y={8} width={X.src.w} height={height - 16} rx={8} />
      <text className="node-title" x={x} y={28}>Data Source</text>
      <text className="node-sub" x={x} y={44}>Canales digitales</text>
      <text className="node-sub" x={x} y={60}>gen. {sim.generated.length}/{trace.events.length}</text>
      <text className="source-next" x={x} y={82}>{upcoming.length ? 'Próximos' : 'Sin más eventos'}</text>
      {trace.events.length <= AGGREGATE_ABOVE && upcoming.slice(0, cap).map((e, i) => (
        <g key={e.id} className={`pkt pending ${selected === e.id ? 'sel' : ''}`} style={{ transform: `translate(${x}px, ${90 + i * PITCH_Y}px)` }}
          onClick={() => set({ selected: e.id })} role="button" tabIndex={-1} aria-label={`${e.id} ${arrivalText(e.arrival)}, evento por llegar`}
          onKeyDown={packetKeys(() => set({ selected: e.id }))}>
          <title>{`${e.id} · ${e.value === null ? 'sin monto' : cop(e.value)} · llegará en t = ${secs(e.arrival)}`}</title>
          <rect width={w} height={PH} rx={4} />
          <text x={4} y={16}>
            <tspan>{e.id}</tspan>
            <tspan className="amount" dx={6 - SPACE}>{` ${arrivalText(e.arrival)}`}</tspan>
          </text>
        </g>
      ))}
      {upcoming.length > cap && trace.events.length <= AGGREGATE_ABOVE && (
        <text className="more" x={x} y={90 + cap * PITCH_Y + 13}>+{upcoming.length - cap} más</text>
      )}
    </g>
  );
}

/** Regiones B y C: fuente compartida y arquitecturas ejecutándose sobre el mismo reloj. */
export function Stage() {
  const trace = usePlayer((s) => s.trace);
  const depth = usePlayer((s) => s.depth);
  const now = usePlayer((s) => s.simTime);
  const fontScale = usePlayer((s) => s.fontScale);
  const lanes: Arch[] = trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  return (
    <FitSvg className="stage-svg" minW={MIN_W} minH={lanes.length * LANE_MIN_H + 8} textScale={fontScale}
      label="Comparador de arquitecturas: los mismos eventos recorren cada paradigma" describedBy="stage-desc">
      {(vw, vh) => {
        const X = colsOf(vw);
        const H = (vh - 8) / lanes.length;
        return (
          <>
            <defs>
              <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M1 1 L9 5 L1 9" fill="none" stroke="context-stroke" strokeWidth="1.6" />
              </marker>
              <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <line x1="0" y1="0" x2="0" y2="8" stroke="var(--error)" strokeWidth="1.5" opacity="0.35" />
              </pattern>
            </defs>
            <Source height={vh} X={X} />
            {lanes.map((arch, i) => (
              <g key={arch}>
                {i > 0 && <line className="lane-sep" x1={X.ingest.x - 8} x2={X.right} y1={4 + i * H} y2={4 + i * H} />}
                <Lane arch={arch} y0={4 + i * H} H={H} depth={depth} now={now} X={X} />
              </g>
            ))}
          </>
        );
      }}
    </FitSvg>
  );
}
