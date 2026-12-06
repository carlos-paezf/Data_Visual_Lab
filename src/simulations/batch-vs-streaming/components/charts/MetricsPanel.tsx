import { metricsAt, type Metrics } from '../../engine/metrics/metrics';
import type { Arch } from '../../engine/types';
import { usePlayer } from '../../stores/player';
import { ARCH_TITLE, cop, num, secs } from '../format';
import { Chart, CHARTS } from './Chart';
import { Tabs } from '../../../../shared/ui/Tabs';

const ROWS: { label: string; tip: string; get: (m: Metrics) => string }[] = [
  { label: 'Recibidos', tip: 'Eventos que entraron a la arquitectura.', get: (m) => String(m.received) },
  { label: 'Pendientes', tip: 'Recibidos que aún no inician procesamiento.', get: (m) => String(m.pending) },
  { label: 'En proceso', tip: 'Eventos dentro del procesador.', get: (m) => String(m.inProcess) },
  { label: 'Completados', tip: 'Eventos con resultado publicado.', get: (m) => String(m.completed) },
  { label: 'Rechazados', tip: 'No superaron la validación.', get: (m) => String(m.rejected) },
  { label: 'Duplicados', tip: 'Duplicados detectados por tx_id.', get: (m) => String(m.duplicates) },
  { label: 'Filas publicadas', tip: 'Filas escritas en el destino (incluye duplicadas si las hay).', get: (m) => String(m.publishedRows) },
  { label: 'Backlog', tip: 'Trabajo acumulado: buffer interno más retenidos aguas arriba.', get: (m) => String(m.backlog) },
  { label: 'Buffer interno', tip: 'Eventos admitidos que esperan lectura (staging o broker).', get: (m) => String(m.buffer) },
  { label: 'Retenidos aguas arriba', tip: 'Eventos que el productor no ha podido enviar por contrapresión (Backpressure). No se pierden: esperan.', get: (m) => String(m.held) },
  { label: 'Consumer lag', tip: 'Mensajes escritos en el log − offset confirmado. Solo aplica a Streaming.', get: (m) => (m.consumerLag === null ? 'n/a' : String(m.consumerLag)) },
  { label: 'Tasa de generación', tip: 'Demanda externa: eventos emitidos por la fuente en los últimos 2 s ÷ 2 s.', get: (m) => `${num(m.genRate)} ev/s` },
  { label: 'Entrada efectiva', tip: 'Eventos admitidos por la arquitectura en los últimos 2 s ÷ 2 s. Menor que la generación cuando hay contrapresión o descartes.', get: (m) => `${num(m.ingestRate)} ev/s` },
  { label: 'Latencia prom.', tip: 'Promedio de (publicación − llegada) de los eventos publicados.', get: (m) => secs(m.latencyAvg, 2) },
  { label: 'Latencia máx.', tip: 'Máximo de (publicación − llegada).', get: (m) => secs(m.latencyMax, 2) },
  { label: 'Lat. en el sistema', tip: 'Promedio de (publicación − admisión). Excluye la espera aguas arriba por contrapresión.', get: (m) => secs(m.systemLatencyAvg, 2) },
  { label: 'Espera prom.', tip: 'Promedio de (inicio de procesamiento − llegada). En Batch y Microbatch el inicio es la lectura del lote: el arranque del job cuenta como espera.', get: (m) => secs(m.waitAvg, 2) },
  { label: 'Proc. prom.', tip: 'Promedio de (finalización − inicio). En Batch y Microbatch va de la lectura del lote a su publicación: es común a todo el lote, no el servicio propio de cada registro.', get: (m) => secs(m.procTimeAvg, 2) },
  { label: 'Throughput', tip: 'Completados en los últimos 2 s ÷ 2 s. Un lote publica todos sus registros a la vez: justo después de publicar, la cifra puede superar la capacidad nominal, y entre publicaciones vale 0.', get: (m) => `${num(m.throughput)} ev/s` },
  { label: 'Entregas', tip: 'Lecturas hechas por el procesador. Una reentrega cuenta de nuevo: por eso puede superar a los recibidos.', get: (m) => String(m.deliveries) },
  { label: 'Reentregas', tip: 'Eventos leídos otra vez tras un fallo o un rebalanceo (procesamiento repetido).', get: (m) => String(m.redelivered) },
  { label: 'No completados', tip: 'Eventos descartados o perdidos. Quedan contabilizados; no desaparecen en silencio.', get: (m) => String(m.failed) },
  { label: 'Escrituras duplicadas', tip: 'Filas repetidas en el destino por reprocesos sin idempotencia (efecto duplicado).', get: (m) => String(m.dupWrites) },
  { label: 'Escrituras idempotentes', tip: 'Reescrituras que el destino absorbió sin duplicar (upsert por tx_id).', get: (m) => String(m.dedupedWrites) },
  { label: 'Lotes', tip: 'Lotes ejecutados (no aplica a Streaming).', get: (m) => String(m.batches) },
  { label: 'Sin publicar hace', tip: 'Tiempo transcurrido del evento más antiguo sin publicar. No es latencia final.', get: (m) => secs(m.oldestPendingAge) },
];

/** Métricas y gráficas calculadas desde el estado real del motor en el cursor actual. */
export function MetricsPanel() {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const now = usePlayer((s) => s.simTime);
  const chart = usePlayer((s) => s.chart);
  const set = usePlayer((s) => s.set);
  const archs: Arch[] = trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  const metrics = archs.map((a) => metricsAt(sim, trace, a, now));
  const info = CHARTS.find((c) => c.id === chart) ?? CHARTS[0];
  return (
    <section className="metrics" aria-label="Métricas en tiempo simulado" tabIndex={-1}>
      <div className="metric-table-wrap" tabIndex={0} role="group" aria-label="Tabla de métricas">
        <table className="metric-table">
          <thead>
            <tr>
              <th scope="col">Métrica</th>
              {archs.map((a) => <th key={a} scope="col" style={{ color: `var(--${a})` }}>{ARCH_TITLE[a].replace(' Processing', '')}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr className="strong">
              <th scope="row" title="Valor de ventas visible en el dashboard.">Valor publicado</th>
              {metrics.map((m, i) => <td key={archs[i]}>{cop(m.value)}</td>)}
            </tr>
            <tr>
              <th scope="row" title="Estado del procesador o del grupo de consumidores.">Estado</th>
              {metrics.map((m, i) => <td key={archs[i]} className="state">{m.consumer}</td>)}
            </tr>
            {ROWS.map((r) => (
              <tr key={r.label}>
                <th scope="row" title={r.tip}>{r.label}</th>
                {metrics.map((m, i) => <td key={archs[i]}>{r.get(m)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
        {archs.some((a) => a !== 'stream') && (
          <p className="metric-note" data-testid="metric-note">
            Simplificaciones del modelo en Batch y Microbatch: «Proc. prom.» va de la lectura del lote a su publicación (igual para todos sus registros; el arranque del job cuenta como «Espera»), y «Throughput» se mide en una ventana de 2 s, por lo que sube en ráfaga al publicar un lote y cae a 0 entre publicaciones.
          </p>
        )}
      </div>
      <div className="chart-box">
        <Tabs className="chart-tabs" label="Gráficas comparativas" value={chart} onChange={(id) => set({ chart: id })} panelId="chart-panel"
          items={CHARTS.map((c) => ({ id: c.id, label: c.label, testId: `chart-${c.id}` }))} />
        <div className="chart-area" id="chart-panel" role="tabpanel" aria-label={`${info.label}. ${info.help}`}>
          <Chart id={chart} now={now} archs={archs} />
        </div>
        <p className="chart-help">
          {archs.map((a, i) => (
            <span key={a} className="legend" style={{ color: `var(--${a})` }}>
              <i className={i % 2 ? 'sq' : 'dot'} />{ARCH_TITLE[a].replace(' Processing', '')}
            </span>
          ))}
          <span>{info.help}{info.unit ? ` Unidad: ${info.unit}.` : ''}</span>
        </p>
      </div>
    </section>
  );
}
