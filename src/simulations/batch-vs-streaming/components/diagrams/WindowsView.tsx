import { packetKeys } from './Stage';
import { usePlayer } from '../../stores/player';
import { FitSvg, fitParts, MONO_EM } from '../../../../shared/ui/FitSvg';
import { cop, secs } from '../format';

/** Geometría adaptable: las alturas se reparten según el espacio; el texto conserva su tamaño (ver FitSvg). */
const MIN_W = 1240;
const X0 = 190;
const CHIP_W = 54;
const CHIP_H = 20;

const FATE: Record<string, { cls: string; text: string; glyph: string }> = {
  assigned: { cls: 'done', text: 'asignado', glyph: '✓' },
  late_update: { cls: 'retry', text: 'tardío: corrige', glyph: '↻' },
  late_drop: { cls: 'bad', text: 'tardío: descartado', glyph: '✕' },
  late_side: { cls: 'retry', text: 'tardío: salida lateral', glyph: '→' },
  invalid: { cls: 'bad', text: 'rechazado por el consumidor', glyph: '✕' },
  lost: { cls: 'bad', text: 'no llegó al operador', glyph: '✕' },
};

/** Capítulos 9 y 10: ventanas sobre una línea de tiempo, con Event Time y Processing Time a la vez. */
export function WindowsView() {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const now = usePlayer((s) => s.simTime);
  const selected = usePlayer((s) => s.selected);
  const set = usePlayer((s) => s.set);
  const cfg = trace.config.windows;
  const W = sim.win;
  const span = trace.endTime;
  const ticks = Array.from({ length: Math.floor(span / 1000) + 1 }, (_, i) => i * 1000);
  const generated = new Set(sim.generated);
  const eventMode = cfg.timeMode === 'event';
  const lanes = cfg.type === 'sliding' ? Math.max(1, Math.ceil(cfg.size / Math.max(1, cfg.slide))) : 1;
  const baseRow = lanes > 2 ? 46 : 68;
  const minH = 304 + lanes * baseRow + 66;
  const last = sim.last.win;
  const recs = sim.pipes.stream.recs;
  const fontScale = usePlayer((s) => s.fontScale);

  return (
    <FitSvg className="stage-svg windows" minW={MIN_W} minH={minH} textScale={fontScale}
      label="Ventanas temporales sobre la línea de eventos" describedBy="stage-desc">
      {(vw, vh) => {
        // El espacio vertical que sobra separa los ejes (la inclinación de las líneas es el retraso) y agranda las ventanas.
        const spare = Math.max(0, vh - minH);
        const X1 = vw - 30;
        const Y_ARR = 152 + spare * 0.15;
        const Y_EVT = Y_ARR + 112 + spare * 0.35;
        const Y_WIN = Y_EVT + 40 + spare * 0.1;
        const rowH = baseRow + Math.min(30, (spare * 0.25) / lanes);
        const x = (t: number) => X0 + (Math.max(0, Math.min(span, t)) / span) * (X1 - X0);
        return (
          <>
      <defs>
        <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M1 1 L9 5 L1 9" fill="none" stroke="context-stroke" strokeWidth="1.6" />
        </marker>
      </defs>
      <text className="lane-title" x={20} y={26} style={{ ['--lane' as string]: 'var(--stream)' }}>
        Ventanas {cfg.type} · {eventMode ? 'Event Time' : 'Processing Time'}
      </text>
      <text className="lane-state" x={vw - 8} y={26} textAnchor="end">
        {fitParts([
          cfg.type === 'tumbling' && `tamaño ${secs(cfg.size)}`,
          cfg.type === 'sliding' && `tamaño ${secs(cfg.size)} · desplazamiento ${secs(cfg.slide)}`,
          cfg.type === 'session' && `inactividad (gap) ${secs(cfg.gap)}`,
          eventMode && `watermark = máx. event time − ${secs(cfg.watermarkDelay)}`,
          eventMode && `allowed lateness ${secs(cfg.allowedLateness)}`,
          eventMode && `tardíos: ${cfg.latePolicy}`,
        ], Math.floor((vw - 8 - 400) / (12 * MONO_EM)))}
      </text>

      {/* Ejes */}
      {[{ y: Y_ARR, label: 'Processing Time', sub: 'reloj del sistema' }, { y: Y_EVT, label: 'Event Time', sub: 'cuándo ocurrió' }].map((a) => (
        <g key={a.label} className="axis">
          <text className="axis-name" x={20} y={a.y - 2}>{a.label}</text>
          <text className="axis-sub" x={20} y={a.y + 14}>{a.sub}</text>
          <line x1={X0} x2={X1} y1={a.y} y2={a.y} />
          {ticks.map((t) => (
            <g key={t}>
              <line x1={x(t)} x2={x(t)} y1={a.y - 4} y2={a.y + 4} />
              {t % 2000 === 0 && <text className="tick" x={x(t)} y={a.y + 18} textAnchor="middle">{t / 1000} s</text>}
            </g>
          ))}
        </g>
      ))}

      {/* Eventos: llegada arriba, ocurrencia abajo; la inclinación de la línea es el retraso */}
      {trace.events.map((e, i) => {
        const seen = generated.has(e.id);
        // El operador de ventanas está dentro del pipeline de Streaming: un evento puede no llegar a él.
        const fate = FATE[W.fate[e.id] ?? (recs[e.id]?.status === 'FAILED' ? 'lost' : '')];
        // Instante en que el operador recibió el evento: llegada + espera en el broker + proceso.
        const at = W.at[e.id];
        const cls = !seen ? 'ghost-evt' : fate?.cls ?? 'pending';
        const ya = Y_ARR - 30 - (i % 3) * 24;
        const delayed = e.eventTime < e.arrival;
        return (
          <g key={e.id}>
          <g className={`evt ${cls} ${selected === e.id ? 'sel' : ''}`} onClick={() => set({ selected: e.id })}
            role="button" tabIndex={i === 0 ? 0 : -1} aria-label={`Evento ${e.id}`} onKeyDown={packetKeys(() => set({ selected: e.id }))}>
            <title>{`${e.id} · ocurrió ${secs(e.eventTime)} · llegó ${secs(e.arrival)}${at !== undefined ? ` · el operador lo recibió en ${secs(at)}` : ''}${fate ? ` · ${fate.text}` : ''}`}</title>
            {seen && <line className={`link ${delayed ? 'delayed' : ''}`} x1={x(at ?? e.arrival)} y1={Y_ARR} x2={x(e.eventTime)} y2={Y_EVT - 6} />}
            {seen && at !== undefined && at > e.arrival && (
              <g className="op-at">
                <line x1={x(e.arrival)} x2={x(at)} y1={Y_ARR - 5} y2={Y_ARR - 5} />
                <path d={`M${x(at) - 4} ${Y_ARR - 9} L${x(at)} ${Y_ARR - 1} L${x(at) + 4} ${Y_ARR - 9} Z`} />
              </g>
            )}
            <line className="stem" x1={x(e.arrival)} x2={x(e.arrival)} y1={ya + CHIP_H} y2={Y_ARR} />
            <g className={`pkt chip ${cls === 'ghost-evt' ? 'pending' : cls}`} style={{ transform: `translate(${x(e.arrival) - CHIP_W / 2}px, ${ya}px)` }}>
              <rect width={CHIP_W} height={CHIP_H} rx={4} />
              <text x={5} y={14.5}><tspan className="glyph">{seen ? fate?.glyph ?? '○' : '·'}</tspan><tspan dx={3 - 12 * MONO_EM}>{` ${e.id}`}</tspan></text>
            </g>
            {seen && <circle cx={x(e.eventTime)} cy={Y_EVT} r={5.5} />}
          </g>
          {/* Rótulo del evento tardío sobre el eje de tiempo del evento: fuera del botón, para no duplicar su nombre. */}
          {seen && delayed && <text className="tick" aria-hidden="true" x={x(e.eventTime)} y={Y_EVT - 12} textAnchor="middle">{e.id}</text>}
          </g>
        );
      })}

      {/* Reloj del sistema y watermark */}
      <g className="nowline">
        <line x1={x(now)} x2={x(now)} y1={50} y2={Y_ARR + 6} />
        <text x={x(now)} y={44} textAnchor={x(now) > X1 - 40 ? 'end' : 'middle'}>ahora {secs(now)}</text>
      </g>
      {eventMode && (
        <g className={`wmline ${last?.type === 'watermark' ? 'fire' : ''}`} style={{ transform: `translateX(${x(W.watermark)}px)` }}>
          <line x1={0} x2={0} y1={Y_EVT - 44} y2={Y_WIN + lanes * rowH + 6} />
          <text x={0} y={Y_EVT - 50} textAnchor="middle">watermark {secs(W.watermark)}</text>
        </g>
      )}

      {/* Ventanas */}
      {W.wins.map((w, i) => {
        const y = Y_WIN + (cfg.type === 'sliding' ? i % lanes : 0) * rowH;
        const wx = x(w.start);
        const ww = Math.max(40, x(w.end) - wx);
        const fresh = last?.data?.window === w.id && sim.now - last.t < 600;
        const state = w.status === 'open' ? 'ABIERTA' : w.updates ? `CORREGIDA ×${w.updates}` : `EMITIDA t = ${secs(w.emittedAt)}`;
        return (
          <g key={w.id} className={`win ${w.status} ${w.updates ? 'updated' : ''} ${fresh ? 'fresh' : ''}`}>
            <title>{`${w.id}: [${secs(w.start)}, ${secs(w.end)}) · ${w.count} tx · ${cop(w.total)} · ${state} · ${w.recs.join(', ')}`}</title>
            <rect x={wx + 1} y={y} width={ww - 2} height={rowH - 8} rx={6} />
            {/* En ventanas estrechas se muestra solo lo que cabe; el detalle completo está en la descripción emergente. */}
            <text className="win-id" x={wx + 8} y={y + 17}>{ww >= 96 ? `${w.id} · ${w.count} tx` : w.id}</text>
            {ww >= 96 && <text className="win-total" x={wx + 8} y={y + 34}>{cop(w.total)}</text>}
            {rowH > 58 && <text className="win-state" x={wx + 8} y={y + 51}>{w.status === 'open' ? '○' : w.updates ? '↻' : '✓'}{ww >= 150 ? ` ${state}` : ''}</text>}
          </g>
        );
      })}

      <g className="win-summary">
        <text x={X0} y={Y_WIN + lanes * rowH + 20}>
          Ventanas: {W.wins.length} · abiertas {W.wins.filter((w) => w.status === 'open').length} · emitidas {W.wins.filter((w) => w.status === 'closed').length}
          {W.dropped.length > 0 && ` · descartados: ${W.dropped.join(', ')}`}
          {W.side.length > 0 && ` · salida lateral: ${W.side.join(', ')}`}
        </text>
        <text className="axis-sub" x={X0} y={Y_WIN + lanes * rowH + 56}>
          ▼ sobre Processing Time: instante en que el operador de ventanas recibió el evento, tras la cola y el proceso del pipeline.
          {W.merges > 0 ? ` Sesiones fusionadas: ${W.merges}.` : ''}
        </text>
        <text className="axis-sub" x={X0} y={Y_WIN + lanes * rowH + 38}>
          {eventMode
            ? 'Una ventana emite cuando el watermark alcanza su fin. El watermark es una estimación: pueden llegar eventos anteriores.'
            : 'Una ventana emite cuando el reloj del operador alcanza su fin. Cada evento se asigna por el instante en que el operador lo recibe (▼), no por su llegada.'}
        </text>
      </g>
          </>
        );
      }}
    </FitSvg>
  );
}
