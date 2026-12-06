import type { ReactNode } from 'react';
import { THROUGHPUT_WINDOW } from '../../engine/metrics/metrics';
import type { Arch, Sample } from '../../engine/types';
import { usePlayer, type ChartId } from '../../stores/player';
import { ARCH_COLOR, cop, secs } from '../format';

const W = 640;
const H = 210;
const M = { l: 58, r: 12, t: 12, b: 24 };
const PW = W - M.l - M.r;
const PH = H - M.t - M.b;

export const CHARTS: { id: ChartId; label: string; unit: string; help: string }[] = [
  { id: 'value', label: 'Valor publicado', unit: 'COP', help: 'Ventas visibles en cada dashboard. Batch avanza en escalones; Streaming, en pasos frecuentes.' },
  { id: 'completed', label: 'Procesados acumulados', unit: 'eventos', help: 'Eventos publicados acumulados.' },
  { id: 'pending', label: 'Pendientes', unit: 'eventos', help: 'Eventos recibidos que aún no inician procesamiento.' },
  { id: 'backlog', label: 'Backlog', unit: 'eventos', help: 'Trabajo acumulado: buffer interno más eventos retenidos aguas arriba por contrapresión.' },
  { id: 'buffer', label: 'Buffer interno', unit: 'eventos', help: 'Eventos admitidos que esperan lectura. Con buffer limitado, la curva se aplana en el límite.' },
  { id: 'held', label: 'Retenidos aguas arriba', unit: 'eventos', help: 'Eventos que el productor no ha podido enviar por contrapresión. Con buffer sin límite siempre vale 0.' },
  { id: 'latency', label: 'Latencia', unit: 's', help: 'Latencia de extremo a extremo de cada evento publicado (publicación − llegada).' },
  { id: 'throughput', label: 'Throughput', unit: 'ev/s', help: `Eventos completados en los últimos ${THROUGHPUT_WINDOW / 1000} s ÷ ${THROUGHPUT_WINDOW / 1000} s.` },
  { id: 'wait', label: 'Espera por evento', unit: 's', help: 'Tiempo de espera de cada evento (inicio de procesamiento − llegada).' },
  { id: 'gantt', label: 'Líneas de tiempo', unit: '', help: 'Por evento: espera (trama) y servicio (sólido) en cada arquitectura.' },
];

type Pt = [number, number];

/** Máximo de las ordenadas sin expandir la serie como argumentos (FP-07: `Math.max(...serie)` tiene un límite de argumentos). */
const maxY = (data: number[][][], floor: number) => data.reduce((m, serie) => serie.reduce((n, p) => Math.max(n, p[1]), m), floor);

function Frame({ xMax, yMax, yFmt, now, children }: { xMax: number; yMax: number; yFmt: (v: number) => string; now: number; children: ReactNode }) {
  const x = (t: number) => M.l + (t / xMax) * PW;
  const y = (v: number) => M.t + PH - (v / yMax) * PH;
  const step = xMax <= 16000 ? 2000 : xMax <= 40000 ? 5000 : 10000;
  const xt = Array.from({ length: Math.floor(xMax / step) + 1 }, (_, i) => i * step);
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Gráfica comparativa por arquitectura. Los valores exactos del instante actual están en la tabla de métricas.">
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line className="grid" x1={M.l} x2={W - M.r} y1={y(yMax * f)} y2={y(yMax * f)} />
          <text className="tick" x={M.l - 6} y={y(yMax * f) + 4} textAnchor="end">{yFmt(yMax * f)}</text>
        </g>
      ))}
      {xt.map((t) => <text key={t} className="tick" x={x(t)} y={H - 7} textAnchor="middle">{t / 1000} s</text>)}
      {children}
      <line className="now" x1={x(Math.min(now, xMax))} x2={x(Math.min(now, xMax))} y1={M.t} y2={M.t + PH} />
    </svg>
  );
}

const scale = (xMax: number, yMax: number) => ({
  x: (t: number) => M.l + (t / xMax) * PW,
  y: (v: number) => M.t + PH - (v / yMax) * PH,
});

/** Serie escalonada: el valor se mantiene hasta la siguiente operación. Reduce puntos por columna de píxel. */
function stepPath(pts: Pt[], now: number, xMax: number, yMax: number): string {
  const { x, y } = scale(xMax, yMax);
  let d = `M${x(0)} ${y(0)}`;
  let lastPx = -1;
  let hold: Pt | null = null;
  const flush = () => { if (hold) d += ` H${x(hold[0]).toFixed(1)} V${y(hold[1]).toFixed(1)}`; };
  for (const p of pts) {
    if (p[0] > now) break;
    const px = Math.round(x(p[0]));
    if (px !== lastPx) { flush(); lastPx = px; }
    hold = p;
  }
  flush();
  return `${d} H${x(Math.min(now, xMax)).toFixed(1)}`;
}

const niceMax = (v: number) => {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  return Math.ceil(v / pow) * pow;
};

export function Chart({ id, now, archs }: { id: ChartId; now: number; archs: Arch[] }) {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const xMax = trace.endTime;
  const sec1 = (v: number) => `${(v / 1000).toFixed(1)} s`;

  if (id === 'value' || id === 'completed' || id === 'pending' || id === 'backlog' || id === 'buffer' || id === 'held') {
    const pick = (s: Sample) => s[id];
    const yMax = niceMax(archs.reduce((m, a) => trace.series[a].reduce((n, s) => Math.max(n, pick(s)), m), 1));
    return (
      <Frame xMax={xMax} yMax={yMax} now={now} yFmt={id === 'value' ? (v) => `${Math.round(v / 1000)}k` : (v) => String(Math.round(v))}>
        {archs.map((a) => (
          <path key={a} className="series" stroke={ARCH_COLOR[a]} d={stepPath(trace.series[a].map((s) => [s.t, pick(s)]), now, xMax, yMax)} />
        ))}
      </Frame>
    );
  }

  if (id === 'latency' || id === 'wait') {
    const data = archs.map((a) => {
      const P = sim.pipes[a];
      const pts: Pt[] = [];
      for (const rid of P.ids) {
        const r = P.recs[rid];
        const e = trace.byId[rid];
        if (id === 'latency' && r.publishedAt !== null) pts.push([r.publishedAt, r.publishedAt - e.arrival]);
        if (id === 'wait' && r.procStart !== null) pts.push([e.arrival, r.procStart - e.arrival]);
      }
      return pts.sort((p, q) => p[0] - q[0]);
    });
    const yMax = niceMax(maxY(data, 500));
    const { x, y } = scale(xMax, yMax);
    return (
      <Frame xMax={xMax} yMax={yMax} now={now} yFmt={sec1}>
        {data.map((pts, i) => (
          <g key={archs[i]} stroke={ARCH_COLOR[archs[i]]} fill={ARCH_COLOR[archs[i]]}>
            <path className="series thin" d={pts.map((p, j) => `${j ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ')} />
            {pts.length <= 80 && pts.map((p, j) => (
              i % 2 === 0
                ? <circle key={j} cx={x(p[0])} cy={y(p[1])} r={3.2} />
                : <rect key={j} x={x(p[0]) - 3} y={y(p[1]) - 3} width={6} height={6} />
            ))}
          </g>
        ))}
      </Frame>
    );
  }

  if (id === 'throughput') {
    const win = THROUGHPUT_WINDOW;
    const step = Math.max(100, Math.round(xMax / 200));
    const data = archs.map((a) => {
      const P = sim.pipes[a];
      const pub = P.ids.map((rid) => P.recs[rid].publishedAt).filter((v): v is number => v !== null).sort((p, q) => p - q);
      const pts: Pt[] = [];
      let lo = 0;
      let hi = 0;
      for (let t = 0; t <= now; t += step) {
        while (hi < pub.length && pub[hi] <= t) hi++;
        while (lo < hi && pub[lo] <= t - win) lo++;
        pts.push([t, (hi - lo) / (Math.min(win, Math.max(t, 1)) / 1000)]);
      }
      return pts;
    });
    const yMax = niceMax(maxY(data, 1));
    const { x, y } = scale(xMax, yMax);
    return (
      <Frame xMax={xMax} yMax={yMax} now={now} yFmt={(v) => v.toFixed(1)}>
        {data.map((pts, i) => (
          <path key={archs[i]} className="series" stroke={ARCH_COLOR[archs[i]]}
            d={pts.map((p, j) => `${j ? 'L' : 'M'}${x(p[0]).toFixed(1)} ${y(p[1]).toFixed(1)}`).join(' ')} />
        ))}
      </Frame>
    );
  }

  // Líneas de tiempo individuales por evento.
  const rows = sim.generated.slice(0, 12);
  const rowH = Math.min(26, (H - M.b - 6) / Math.max(1, rows.length));
  const barH = Math.max(3, (rowH - 6) / archs.length);
  const x = (t: number) => M.l + (Math.min(t, xMax) / xMax) * PW;
  const step = xMax <= 16000 ? 2000 : 5000;
  return (
    <svg className="chart gantt" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label="Líneas de tiempo por evento: espera y servicio en cada arquitectura. Los valores exactos están en la tabla de métricas y en el inspector de eventos.">
      <defs>
        <pattern id="wait-hatch" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="5" stroke="var(--pending)" strokeWidth="2" />
        </pattern>
      </defs>
      {Array.from({ length: Math.floor(xMax / step) + 1 }, (_, i) => i * step).map((t) => (
        <g key={t}>
          <line className="grid" x1={x(t)} x2={x(t)} y1={4} y2={H - M.b} />
          <text className="tick" x={x(t)} y={H - 7} textAnchor="middle">{t / 1000} s</text>
        </g>
      ))}
      {rows.map((rid, i) => {
        const e = trace.byId[rid];
        const y0 = 6 + i * rowH;
        return (
          <g key={rid}>
            <text className="tick" x={M.l - 6} y={y0 + rowH / 2 + 3} textAnchor="end">{rid}</text>
            {archs.map((a, k) => {
              const r = sim.pipes[a].recs[rid];
              if (!r) return null;
              const yb = y0 + 2 + k * barH;
              const final = r.status === 'REJECTED' || r.status === 'FAILED';
              const start = r.procStart ?? (final ? r.procEnd ?? now : now);
              const end = r.publishedAt ?? r.procEnd ?? now;
              return (
                <g key={a}>
                  <title>{`${rid} · ${a}: espera ${secs(start - e.arrival)}${r.publishedAt !== null ? ` · latencia ${secs(r.publishedAt - e.arrival)}` : ' · sin publicar'}`}</title>
                  <rect x={x(e.arrival)} y={yb} width={Math.max(0, x(start) - x(e.arrival))} height={barH - 1} fill="url(#wait-hatch)" />
                  {r.procStart !== null && (
                    <rect x={x(r.procStart)} y={yb} width={Math.max(1.5, x(end) - x(r.procStart))} height={barH - 1}
                      fill={final ? 'var(--error)' : ARCH_COLOR[a]} opacity={r.publishedAt !== null || final ? 1 : 0.55} />
                  )}
                </g>
              );
            })}
          </g>
        );
      })}
      {sim.generated.length > rows.length && <text className="tick" x={W - M.r} y={12} textAnchor="end">primeros {rows.length} de {sim.generated.length} eventos</text>}
      <line className="now" x1={x(now)} x2={x(now)} y1={4} y2={H - M.b} />
    </svg>
  );
}

export const fmtValue = cop;
