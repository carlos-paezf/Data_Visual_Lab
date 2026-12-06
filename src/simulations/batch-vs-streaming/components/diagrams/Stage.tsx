import type { Arch, Comp, Op, PipeState } from '../../engine/types';
import { consumerLabel } from '../../engine/metrics/metrics';
import { backlogOf } from '../../engine/simulate';
import { usePlayer } from '../../stores/player';
import { ARCH_COLOR, ARCH_TITLE, cop, copShort, secs, statusLook } from '../format';

/** Geometría fija: cambiar de nivel de profundidad nunca mueve los componentes. */
const X = {
  ingest: { x: 176, w: 104 }, buffer: { x: 312, w: 214 }, proc: { x: 592, w: 372 },
  sink: { x: 1000, w: 124 }, dash: { x: 1150, w: 140 },
};
const PW = 62;
const PH = 22;
const STATIONS: Comp[] = ['read', 'validate', 'transform', 'aggregate'];
/** Por encima de este número de eventos se usa la visualización agregada (sin paquetes individuales). */
export const AGGREGATE_ABOVE = 150;

const NAMES: Record<Arch, { ingest: string; buffer: string; proc: string; stations: string[]; concept: string[] }> = {
  batch: {
    ingest: 'Ingestion Layer', buffer: 'Staging Area', proc: 'Batch Processor',
    stations: ['Lectura', 'Validation', 'Transformation', 'Aggregation'],
    concept: ['Datos acumulados', 'Procesamiento por lotes', 'Resultado'],
  },
  micro: {
    ingest: 'Ingestion Layer', buffer: 'Buffer de entrada', proc: 'Microbatch Processor',
    stations: ['Lectura', 'Validation', 'Transformation', 'Aggregation'],
    concept: ['Datos acumulados', 'Procesamiento por microlotes', 'Resultado'],
  },
  stream: {
    ingest: 'Event Producer', buffer: 'Event Broker', proc: 'Stream Processor',
    stations: ['Consumer', 'Validation', 'Transformation', 'Stateful Agg.'],
    concept: ['Cola de eventos', 'Procesamiento continuo', 'Resultado'],
  },
};

interface Geo { y0: number; H: number; nodeY: number; nodeH: number; rows: number; cy: number }
const geoOf = (y0: number, H: number): Geo => {
  const nodeY = y0 + 58;
  const nodeH = H - 104;
  return { y0, H, nodeY, nodeH, rows: Math.max(2, Math.floor((nodeH - 40) / 26)), cy: nodeY + nodeH / 2 };
};

interface Pkt { id: string; x: number; y: number; cls: string; glyph: string; chip: boolean; ghost: boolean }

function layoutPackets(P: PipeState, generated: string[], g: Geo): { pkts: Pkt[]; more: Partial<Record<Comp, number>> } {
  const groups: Partial<Record<Comp, string[]>> = {};
  const pkts: Pkt[] = [];
  for (const id of generated) {
    const r = P.recs[id];
    if (!r) { pkts.push({ id, x: 146, y: g.cy - PH / 2, cls: 'pending', glyph: '○', chip: false, ghost: true }); continue; }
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
  const top = g.nodeY + 46;
  place('source', 3, false, (i) => [X.ingest.x + 21, top + i * 26]);
  place('ingest', g.rows, false, (i) => [X.ingest.x + 21, top + i * 26]);
  place('buffer', 3 * g.rows, false, (i) => [X.buffer.x + 9 + (i % 3) * 66, top + Math.floor(i / 3) * 26]);
  STATIONS.forEach((c, k) => place(c, g.rows, false, (i) => [X.proc.x + 52 + k * 90 - PW / 2, top + i * 26]));
  const sinkRows = Math.max(2, Math.floor((g.nodeH - 70) / 20));
  place('sink', 2 * sinkRows, true, (i) => [X.sink.x + 8 + (i % 2) * 56, g.nodeY + 44 + Math.floor(i / 2) * 20], true);
  place('dlq', 4, true, (i) => [X.proc.x + 110 + i * 66, g.nodeY + g.nodeH + 8]);
  place('lost', 2, true, (i) => [X.ingest.x + 21, g.nodeY + g.nodeH + 8 + i * 0]);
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
      aria-label={`${p.title}. ${p.tip}`}
      onKeyDown={(e) => { if (e.key === 'Enter') p.onClick(); }}>
      <title>{p.tip}</title>
      <rect x={p.x} y={p.y} width={p.w} height={p.h} rx={8} />
      <text className="node-title" x={p.x + 10} y={p.y + 18}>{p.title}</text>
      {p.sub && <text className="node-sub" x={p.x + 10} y={p.y + 33}>{p.sub}</text>}
    </g>
  );
}

function Lane({ arch, y0, H, depth, now }: {
  arch: Arch; y0: number; H: number; depth: number; now: number;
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
  const { pkts, more } = aggregated ? { pkts: [], more: {} } : layoutPackets(P, sim.generated, g);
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
  const cfg = trace.config;

  return (
    <g className={`lane lane-${arch}`} style={{ ['--lane' as string]: color }}>
      <text className="lane-title" x={176} y={y0 + 30}>{ARCH_TITLE[arch]}</text>
      <text className="lane-state" x={1290} y={y0 + 30} textAnchor="end">
        {isStream
          ? `${cfg.stream.consumers} consumidor${cfg.stream.consumers > 1 ? 'es' : ''} · ${cfg.stream.partitions} partición${cfg.stream.partitions > 1 ? 'es' : ''} · ${cfg.stream.delivery} · ${consumerLabel(P)}`
          : `cada ${secs(P.sched.interval)} · ${consumerLabel(P)}`}
      </text>

      {/* Conectores */}
      <g className="edges">
        <path className={edge === 'src' ? 'on' : ''} d={`M146 ${mid} H${X.ingest.x - 3}`} markerEnd="url(#arrow)" />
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
            sub={isStream ? 'evento por evento, en cuanto está disponible' : `todo lo pendiente, cada ${secs(P.sched.interval)}`}
            tip="Validar, transformar y agregar." onClick={() => open('proc')} active={isOpen('proc')} />
          <Node x={X.sink.x} w={X.dash.x + X.dash.w - X.sink.x} y={g.nodeY} h={g.nodeH} title={names.concept[2]}
            tip="Indicadores disponibles para el negocio." onClick={() => open('dash')} active={isOpen('dash')} />
          <text className="concept-foot" x={X.ingest.x + 10} y={g.nodeY + g.nodeH - 12}>
            {isStream ? 'Flujo NO ACOTADO: sigue llegando sin un final definido' : 'Conjunto ACOTADO: tiene inicio y fin; se procesa completo'}
          </text>
          <text className="concept-foot" x={X.proc.x + 10} y={g.nodeY + g.nodeH - 12}>
            {isStream ? '¿Cuándo? En cuanto el evento está disponible' : '¿Cuándo? Cuando el reloj o una condición lo indica'}
          </text>
        </g>
      ) : (
        <g>
          <Node x={X.ingest.x} w={X.ingest.w} y={g.nodeY} h={g.nodeH} title={names.ingest}
            cls={P.backpressure ? 'warn' : ''} sub={P.backpressure ? `retiene ${P.held.length}` : undefined}
            tip={isStream ? 'Serializa y publica cada evento en el broker.' : 'Lee, identifica y fecha cada registro.'}
            onClick={() => open('ingest')} active={isOpen('ingest')} />
          <Node x={X.buffer.x} w={X.buffer.w} y={g.nodeY} h={g.nodeH} title={names.buffer}
            sub={isStream ? `topic "ventas" · lag ${backlog}` : `${backlog} pendientes`}
            tip={isStream ? 'Log particionado: consumir un evento no lo elimina.' : 'Almacenamiento temporal: los registros esperan al scheduler.'}
            onClick={() => open('buffer')} active={isOpen('buffer')} />
          <Node x={X.proc.x} w={X.proc.w} y={g.nodeY} h={g.nodeH} title={names.proc} cls={down ? 'down' : partlyDown || P.capFactor > 1 ? 'warn' : ''}
            tip="Validación, transformación y agregación." onClick={() => open('proc')} active={isOpen('proc')} />
          <Node x={X.sink.x} w={X.sink.w} y={g.nodeY} h={g.nodeH} title="Data Sink" cls={P.sinkDown ? 'down' : ''}
            sub={`${P.sink.count} filas`} tip="Persistencia durable de los resultados." onClick={() => open('sink')} active={isOpen('sink')} />
          <Node x={X.dash.x} w={X.dash.w} y={g.nodeY} h={g.nodeH} title="Analytics Dashboard"
            tip="Indicadores visibles para el negocio." onClick={() => open('dash')} active={isOpen('dash')} />
          {/* Estaciones internas del procesador */}
          {names.stations.map((s, k) => (
            <g key={s} className={`station ${depth >= 3 ? 'open' : ''} ${last && STATION_OF[last.type] === k && now - last.t < 500 ? 'on' : ''}`}>
              {depth >= 3 && <rect x={X.proc.x + 10 + k * 90} y={g.nodeY + 26} width={84} height={g.nodeH - 54} rx={5} />}
              <text x={X.proc.x + 52 + k * 90} y={g.nodeY + 39} textAnchor="middle">{depth >= 3 ? s : ''}</text>
            </g>
          ))}
          <text className="node-foot" x={X.proc.x + 10} y={g.nodeY + g.nodeH - 9}>
            {down ? 'CAÍDO · sin procesar'
              : isStream ? `estado: ${P.agg.count} tx · ${cop(P.agg.total)}${depth >= 3 ? ` · checkpoint #${P.ckpt.n}` : ''}`
                : P.sched.current ? `${P.sched.current}: agregado parcial ${P.agg.count} · ${cop(P.agg.total)}` : `en espera · ${P.batches.filter((b) => b.status === 'done').length} lotes ejecutados`}
            {P.capFactor > 1 ? ` · capacidad ÷${P.capFactor}` : ''}
            {isStream && depth >= 3 && idle.length > 0 ? ` · sin partición: ${idle.map((i) => `C${i}`).join(', ')}` : ''}
            {isStream && depth >= 2 && P.generation > 0 ? ` · rebalanceos: ${P.generation}` : ''}
          </text>
          {depth >= 3 && isStream && P.parts.slice(0, 3).map((part, i) => (
            <text key={i} className="node-foot" x={X.buffer.x + 10} y={g.nodeY + g.nodeH - 9 - (Math.min(3, P.parts.length) - 1 - i) * 14}>
              {`P${i}→${P.consumers[P.assign[i]]?.status === 'down' ? 'sin consumidor' : `C${P.assign[i]}`}: fin ${part.log.length} · leído ${part.pos} · commit ${part.committed}`}
            </text>
          ))}
          {depth >= 3 && !isStream && P.sched.current && (
            <text className="node-foot" x={X.buffer.x + 10} y={g.nodeY + g.nodeH - 9}>{`lote activo: ${P.sched.current}`}</text>
          )}
          {depth >= 3 && (P.sink.dupWrites > 0 || P.sink.dedupedWrites > 0) && (
            <text className="node-foot bad" x={X.sink.x + 8} y={g.nodeY + g.nodeH - 9}>
              {P.sink.dupWrites ? `${P.sink.dupWrites} fila duplicada` : `${P.sink.dedupedWrites} upsert sin efecto`}
            </text>
          )}
        </g>
      )}

      {(down || P.sinkDown) && (
        <>
          {down && <text className="down-label" x={X.proc.x + X.proc.w - 10} y={g.nodeY + 18} textAnchor="end">✕ NO DISPONIBLE</text>}
          {P.sinkDown && <text className="down-label" x={X.sink.x + X.sink.w - 8} y={g.nodeY + 18} textAnchor="end">✕ CAÍDO</text>}
        </>
      )}

      {/* Scheduler: reloj que gobierna el procesamiento por lotes */}
      {!isStream && (
        <g className={`sched ${triggered ? 'fire' : ''} ${isOpen('sched') ? 'active' : ''}`} onClick={() => open('sched')} role="button" tabIndex={0}
          aria-label="Batch Scheduler" onKeyDown={(e) => { if (e.key === 'Enter') open('sched'); }}>
          <title>Scheduler: activa un lote cada {secs(P.sched.interval)}</title>
          <rect x={452} y={y0 + 12} width={214} height={30} rx={6} />
          <circle cx={468} cy={y0 + 27} r={7} />
          <path d={`M468 ${y0 + 27} V${y0 + 22.5} M468 ${y0 + 27} h3.5`} />
          <text x={482} y={y0 + 31}>{depth === 1 ? 'Reloj' : 'Scheduler'} · próx. {secs(P.sched.nextRun)}</text>
          <rect className="bar-bg" x={452} y={y0 + 42} width={214} height={3} />
          <rect className="bar" x={452} y={y0 + 42} width={Math.max(0, Math.min(1, progress)) * 214} height={3} />
          <path className="drop" d={`M559 ${y0 + 46} V${mid - 4}`} markerEnd="url(#arrow)" />
        </g>
      )}

      {/* Dashboard: lo único que ve el negocio */}
      <g className="kpi" key={P.dash.updates}>
        <text className="kpi-label" x={X.dash.x + 10} y={(depth === 1 ? g.nodeY + 22 : g.nodeY + 22) + 22}>Transacciones</text>
        <text className="kpi-value" x={X.dash.x + 10} y={g.nodeY + 64}>{P.dash.count}</text>
        <text className="kpi-label" x={X.dash.x + 10} y={g.nodeY + 86}>Ventas</text>
        <text className="kpi-value" x={X.dash.x + 10} y={g.nodeY + 106}>{cop(P.dash.total)}</text>
        {g.nodeH > 150 && (
          <>
            <text className="kpi-label" x={X.dash.x + 10} y={g.nodeY + 128}>Promedio</text>
            <text className="kpi-value small" x={X.dash.x + 10} y={g.nodeY + 146}>{cop(avg)}</text>
          </>
        )}
        <text className="node-foot" x={X.dash.x + 10} y={g.nodeY + g.nodeH - 9}>
          {P.dash.updatedAt === null ? 'sin publicar' : `act. t = ${secs(P.dash.updatedAt)}`}
        </text>
      </g>

      {aggregated ? (
        <g className="agg">
          <text x={X.buffer.x + X.buffer.w / 2} y={mid + 6} textAnchor="middle">{backlog}</text>
          <text className="agg-label" x={X.buffer.x + X.buffer.w / 2} y={mid + 26} textAnchor="middle">en espera</text>
          <rect className="bar-bg" x={X.buffer.x + 14} y={mid + 36} width={X.buffer.w - 28} height={6} rx={3} />
          <rect className="bar" x={X.buffer.x + 14} y={mid + 36} rx={3} height={6}
            width={Math.min(1, backlog / Math.max(20, trace.events.length / 4)) * (X.buffer.w - 28)} />
          <text x={X.proc.x + X.proc.w / 2} y={mid + 6} textAnchor="middle">{inProc}</text>
          <text className="agg-label" x={X.proc.x + X.proc.w / 2} y={mid + 26} textAnchor="middle">en procesamiento</text>
          <text x={X.sink.x + X.sink.w / 2} y={mid + 6} textAnchor="middle">{P.n.PUBLISHED}</text>
          <text className="agg-label" x={X.sink.x + X.sink.w / 2} y={mid + 26} textAnchor="middle">publicados</text>
        </g>
      ) : (
        <g>
          {pkts.map((p) => {
            const e = trace.byId[p.id];
            return (
              <g key={p.id} className={`pkt ${p.cls} ${p.chip ? 'chip' : ''} ${p.ghost ? 'ghost' : ''} ${selected === p.id ? 'sel' : ''}`}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` }} onClick={() => set({ selected: p.id })}
                role="button" tabIndex={-1} aria-label={`Evento ${p.id}`}
                onKeyDown={(ev) => { if (ev.key === 'Enter') set({ selected: p.id }); }}>
                <title>{`${p.id} · ${e.value === null ? 'sin monto' : cop(e.value)} · ${statusLook(P.recs[p.id]?.status ?? 'GENERATED').text}`}</title>
                <rect width={p.chip ? 52 : PW} height={p.chip ? 17 : PH} rx={4} />
                <text x={5} y={p.chip ? 12.5 : 15}>
                  <tspan className="glyph">{p.glyph}</tspan>
                  <tspan dx={3}>{p.id}</tspan>
                  {!p.chip && p.id.length <= 3 && <tspan className="amount" dx={4}>{copShort(e.value).replace('$', '')}</tspan>}
                </text>
              </g>
            );
          })}
          {more.buffer && <text className="more" x={X.buffer.x + X.buffer.w - 8} y={g.nodeY + 33} textAnchor="end">+{more.buffer} más</text>}
          {more.sink && <text className="more" x={X.sink.x + X.sink.w - 8} y={g.nodeY + g.nodeH - 22} textAnchor="end">+{more.sink}</text>}
        </g>
      )}
      {P.n.REJECTED > 0 && <text className="bin bad" x={X.proc.x + 10} y={g.nodeY + g.nodeH + 23}>✕ Rechazados: {P.n.REJECTED}</text>}
      {P.n.FAILED > 0 && <text className="bin bad" x={X.ingest.x + 90} y={g.nodeY + g.nodeH + 23}>! Perdidos: {P.n.FAILED}</text>}
    </g>
  );
}

const STATION_OF: Partial<Record<Op['type'], number>> = {
  read_batch: 0, dequeue: 0, validate: 1, reject: 1, dedup: 1, transform: 2, aggregate: 3,
};

function Source({ height }: { height: number }) {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const selected = usePlayer((s) => s.selected);
  const set = usePlayer((s) => s.set);
  const done = new Set(sim.generated);
  const upcoming = trace.events.filter((e) => !done.has(e.id));
  const cap = Math.max(3, Math.floor((height - 150) / 26));
  const last = sim.last.source;
  const firing = last?.type === 'generate' && sim.now - last.t < 300;
  return (
    <g className={`source ${firing ? 'fire' : ''}`}>
      <rect className="source-box" x={14} y={24} width={128} height={height - 40} rx={8} />
      <text className="node-title" x={24} y={44}>Data Source</text>
      <text className="node-sub" x={24} y={60}>Canales digitales</text>
      <text className="node-sub" x={24} y={82}>gen. {sim.generated.length}/{trace.events.length}</text>
      <text className="source-next" x={24} y={108}>{upcoming.length ? 'Próximos eventos' : 'Sin más eventos'}</text>
      {trace.events.length <= AGGREGATE_ABOVE && upcoming.slice(0, cap).map((e, i) => (
        <g key={e.id} className={`pkt pending ${selected === e.id ? 'sel' : ''}`} style={{ transform: `translate(24px, ${118 + i * 26}px)` }}
          onClick={() => set({ selected: e.id })} role="button" tabIndex={-1} aria-label={`Evento ${e.id}, llega en ${secs(e.arrival)}`}
          onKeyDown={(ev) => { if (ev.key === 'Enter') set({ selected: e.id }); }}>
          <title>{`${e.id} llegará en t = ${secs(e.arrival)}`}</title>
          <rect width={108} height={PH} rx={4} />
          <text x={5} y={15}>
            <tspan>{e.id}</tspan>
            <tspan className="amount" dx={5}>{copShort(e.value).replace('$', '')}</tspan>
            <tspan className="amount" dx={5}>t={(e.arrival / 1000).toFixed(1)}</tspan>
          </text>
        </g>
      ))}
      {upcoming.length > cap && trace.events.length <= AGGREGATE_ABOVE && (
        <text className="more" x={24} y={118 + cap * 26 + 12}>+{upcoming.length - cap} más</text>
      )}
    </g>
  );
}

/** Regiones B y C: fuente compartida y arquitecturas ejecutándose sobre el mismo reloj. */
export function Stage() {
  const trace = usePlayer((s) => s.trace);
  const depth = usePlayer((s) => s.depth);
  const now = usePlayer((s) => s.simTime);
  const lanes: Arch[] = trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  const H = lanes.length === 2 ? 340 : 250;
  const total = lanes.length * H + 20;
  return (
    <svg className="stage-svg" viewBox={`0 0 1300 ${total}`} preserveAspectRatio="xMidYMid meet" role="group"
      aria-label="Comparador de arquitecturas: los mismos eventos recorren cada paradigma" aria-describedby="stage-desc">
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9" fill="none" stroke="context-stroke" strokeWidth="1.6" />
        </marker>
        <pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="8" stroke="var(--error)" strokeWidth="1.5" opacity="0.35" />
        </pattern>
      </defs>
      <Source height={total} />
      {lanes.map((arch, i) => (
        <g key={arch}>
          {i > 0 && <line className="lane-sep" x1={160} x2={1296} y1={i * H + 6} y2={i * H + 6} />}
          <Lane arch={arch} y0={i * H + 6} H={H} depth={depth} now={now} />
        </g>
      ))}
    </svg>
  );
}
