import type { Arch, OpType, PipeState, SimState, Trace } from '../../engine/types';
import { usePlayer } from '../../stores/player';
import { Icon } from '../../../../shared/ui/Icons';
import { ARCH_TITLE, cop, secs } from '../format';

interface Detail {
  title: string;
  tech: string;
  rows: [string, string][];
  steps: { label: string; on: OpType[] }[];
  note?: string;
}

const waiting = (P: PipeState, trace: Trace, now: number) =>
  P.ids.filter((id) => P.recs[id].status === 'BUFFERED' || P.recs[id].status === 'QUEUED')
    .slice(0, 5).map((id) => `${id} (${secs(now - trace.byId[id].arrival)})`).join(' · ') || 'ninguno';

function detail(arch: Arch, id: string, sim: SimState, trace: Trace, now: number): Detail {
  const P = sim.pipes[arch];
  const cfg = trace.config;
  const stream = arch === 'stream';
  const p = arch === 'micro' ? cfg.micro : cfg.batch;
  const buffered = P.ids.filter((x) => P.recs[x].status === 'BUFFERED');
  switch (id) {
    case 'ingest': return stream ? {
      title: 'Event Producer', tech: 'Clientes productores (p. ej. Kafka Producer API)',
      rows: [['Eventos publicados', String(P.ids.length - P.n.GENERATED - P.n.FAILED)], ['Retenidos por backpressure', String(P.held.length)], ['Perdidos', String(P.n.FAILED)]],
      steps: [
        { label: 'Generación del evento', on: ['enqueue'] }, { label: 'Identificador y Event Time', on: ['enqueue'] },
        { label: 'Payload', on: ['enqueue'] }, { label: 'Serialización', on: ['enqueue'] },
        { label: 'Publicación en el topic', on: ['enqueue', 'release'] }, { label: 'Reintento o espera', on: ['retry', 'backpressure'] },
      ],
    } : {
      title: 'Ingestion Layer', tech: 'Conectores de ingesta, cargas de archivos, CDC',
      rows: [['Registros recibidos', String(P.ids.length - P.n.GENERATED)]],
      steps: [
        { label: 'Lectura de datos', on: ['ingest'] }, { label: 'Identificación del registro', on: ['ingest'] },
        { label: 'Asignación de timestamp', on: ['ingest'] }, { label: 'Envío al almacenamiento temporal', on: ['append'] },
      ],
    };
    case 'buffer': return stream ? {
      title: 'Event Broker · topic "ventas"', tech: 'Apache Kafka (log distribuido particionado)',
      rows: [
        ...P.parts.map((part, i): [string, string] => [`Partición ${i}`, `fin ${part.log.length} · leído ${part.pos} · commit ${part.committed}`]),
        ['Consumer lag (fin − commit)', String(P.parts.reduce((a, x) => a + x.log.length - x.committed, 0))],
        ['En espera', waiting(P, trace, now)],
        ['Capacidad', cfg.stream.bufferCapacity ? `${cfg.stream.bufferCapacity} eventos (${cfg.stream.overflow === 'block' ? 'backpressure' : 'descarte'})` : 'sin límite'],
      ],
      steps: [
        { label: 'Entrada al topic', on: ['enqueue'] }, { label: 'Asignación de partición', on: ['enqueue'] },
        { label: 'Asignación de offset', on: ['enqueue'] }, { label: 'Entrega al consumidor', on: ['dequeue'] },
        { label: 'Confirmación de offset', on: ['ack'] },
      ],
      note: 'Un log como Kafka no elimina un evento al consumirlo: lo conserva según su retención. Broker, topics y particiones son una arquitectura representativa, no un requisito universal del streaming.',
    } : {
      title: arch === 'micro' ? 'Buffer de entrada' : 'Staging Area', tech: 'Almacenamiento de objetos, tablas de aterrizaje, data lake (zona raw)',
      rows: [['Registros pendientes', String(buffered.length)], ['Tiempo de espera individual', waiting(P, trace, now)]],
      steps: [
        { label: 'Llegada progresiva de registros', on: ['append'] }, { label: 'Crecimiento del buffer', on: ['append'] },
        { label: 'Entrega del lote al procesador', on: ['read_batch'] },
      ],
      note: 'Un registro puede estar disponible aquí sin haber sido procesado todavía.',
    };
    case 'sched': return {
      title: arch === 'micro' ? 'Trigger de microlote' : 'Batch Scheduler', tech: 'Apache Airflow, cron, orquestadores de workflows',
      rows: [
        ['Tiempo actual', secs(now)], ['Intervalo configurado', secs(p.interval)], ['Próxima ejecución', `t = ${secs(P.sched.nextRun)}`],
        ['Condición now ≥ next_run', now >= P.sched.nextRun ? 'true' : 'false'],
        ['Incluidos en el próximo lote', buffered.slice(0, p.maxSize).slice(0, 8).join(', ') || 'ninguno'],
        ['Quedan para después', String(Math.max(0, buffered.length - p.maxSize))],
        ['Lotes ejecutados', String(P.batches.filter((b) => b.status === 'done').length)],
      ],
      steps: [
        { label: 'Evaluar la condición de activación', on: ['trigger', 'trigger_skip'] }, { label: 'Identificar el lote', on: ['trigger'] },
        { label: 'Agrupar los registros pendientes', on: ['trigger'] }, { label: 'Enviar el lote al procesador', on: ['read_batch'] },
      ],
    };
    case 'proc': return stream ? {
      title: 'Consumer + Stream Processor', tech: 'Apache Flink, Kafka Streams · Spark Structured Streaming (microbatch)',
      rows: [
        ['Consumidores', P.consumers.map((c, i) => `C${i}: ${c.status === 'busy' ? c.rec : c.status === 'down' ? 'caído' : 'libre'}`).join(' · ')],
        ['Paralelismo efectivo', `${Math.min(cfg.stream.consumers, cfg.stream.partitions)} = min(consumidores, particiones)`],
        ['Tiempo de servicio', `${secs(cfg.stream.serviceTime * P.capFactor, 2)} por evento`],
        ['Estado acumulado', `${P.agg.count} tx · ${cop(P.agg.total)}`],
        ['Último checkpoint', P.ckpt.at === null ? '—' : `#${P.ckpt.n} en t = ${secs(P.ckpt.at)}`],
        ['Reentregas', String(P.counters.redelivered)],
      ],
      steps: [
        { label: 'Obtener el siguiente evento (poll)', on: ['dequeue'] }, { label: 'Deserializar', on: ['dequeue'] },
        { label: 'Validar estructura y reglas de negocio', on: ['validate', 'reject'] }, { label: 'Identificar duplicados', on: ['validate', 'dedup'] },
        { label: 'Normalizar y transformar', on: ['transform'] }, { label: 'Actualizar agregados y estado', on: ['aggregate'] },
      ],
    } : {
      title: arch === 'micro' ? 'Microbatch Processor' : 'Batch Processor', tech: 'Apache Spark (batch), motores SQL, dbt',
      rows: [
        ['Lote en curso', P.sched.current ?? 'ninguno'], ['Agregado parcial', `${P.agg.count} tx · ${cop(P.agg.total)}`],
        ['Costo', `arranque ${secs(p.startup * P.capFactor, 2)} + ${secs(p.perRecord * P.capFactor, 2)}/registro + commit ${secs(p.commit * P.capFactor, 2)}`],
        ['Lotes', P.batches.map((b) => `${b.id}: ${b.status === 'done' ? `${b.count} tx · ${cop(b.total)}` : b.status === 'aborted' ? 'abortado' : 'en curso'}`).join(' · ') || '—'],
      ],
      steps: [
        { label: 'Lectura del lote', on: ['read_batch'] }, { label: 'Validación de estructura', on: ['validate', 'reject'] },
        { label: 'Validación de reglas de negocio', on: ['validate', 'reject'] }, { label: 'Identificación de duplicados', on: ['validate', 'dedup'] },
        { label: 'Normalización', on: ['transform'] }, { label: 'Transformación', on: ['transform'] },
        { label: 'Agregación', on: ['aggregate'] }, { label: 'Preparación de resultados', on: ['persist'] },
      ],
    };
    case 'sink': return {
      title: 'Data Sink', tech: 'Data warehouse, lakehouse, base analítica',
      rows: [
        ['Filas escritas', String(P.sink.count)], ['Total persistido', cop(P.sink.total)],
        ['Escritura idempotente', P.sink.idempotent ? 'sí (upsert por tx_id)' : 'no (append)'],
        ['Filas duplicadas', String(P.sink.dupWrites)], ['Reintentos absorbidos', String(P.sink.dedupedWrites)],
        ['Estado', P.sinkDown ? 'NO DISPONIBLE' : 'disponible'],
      ],
      steps: [
        { label: 'Escritura de resultados', on: ['persist'] }, { label: 'Confirmación de persistencia', on: ['publish'] },
        { label: stream ? 'Confirmación según el modelo de entrega' : 'Marcar el lote como completado', on: stream ? ['ack'] : ['publish'] },
        { label: 'Reintento ante fallo', on: ['retry'] },
      ],
    };
    default: return {
      title: 'Analytics Dashboard', tech: 'Herramientas de BI y tableros operacionales',
      rows: [
        ['Transacciones', String(P.dash.count)], ['Ventas', cop(P.dash.total)],
        ['Promedio', cop(P.dash.count ? P.dash.total / P.dash.count : 0)],
        ['Última actualización', P.dash.updatedAt === null ? 'sin publicar' : `t = ${secs(P.dash.updatedAt)}`],
        ['Actualizaciones', String(P.dash.updates)],
      ],
      steps: [{ label: 'Actualización del dashboard', on: ['publish'] }, { label: 'Registro de latencia y métricas', on: ['publish'] }],
    };
  }
}

/** Panel contextual de un componente: subprocesos, valores actuales y tecnología de referencia. */
export function NodeDetail() {
  const node = usePlayer((s) => s.node);
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const now = usePlayer((s) => s.simTime);
  const set = usePlayer((s) => s.set);
  if (!node || node.lane === 'source' || node.lane === 'win') return null;
  const d = detail(node.lane, node.id, sim, trace, now);
  const last = sim.last[node.lane];
  const fresh = last && sim.now - last.t < 800 ? last.type : null;
  return (
    <aside className="node-detail" style={{ ['--lane' as string]: `var(--${node.lane})` }} aria-label={`Detalle de ${d.title}`}>
      <header>
        <div>
          <span className="eyebrow">{ARCH_TITLE[node.lane]} · subprocesos</span>
          <h3>{d.title}</h3>
        </div>
        <button className="icon-btn" onClick={() => set({ node: null })} aria-label="Cerrar detalle"><Icon name="close" /></button>
      </header>
      <ol className="steps">
        {d.steps.map((s, i) => (
          <li key={s.label} className={fresh && s.on.includes(fresh) ? 'on' : ''}>
            <span className="step-n">{i + 1}</span>{s.label}
          </li>
        ))}
      </ol>
      <dl className="kv">
        {d.rows.map(([k, v]) => (<div key={k}><dt>{k}</dt><dd>{v}</dd></div>))}
      </dl>
      {d.note && <p className="detail-note">{d.note}</p>}
      <p className="detail-tech"><b>En la industria:</b> {d.tech}</p>
    </aside>
  );
}
