import { rawPayload, RULE_LABEL, transformPayload } from '../../engine/processors/rules';
import type { Arch, Comp, Rec } from '../../engine/types';
import { LANE_NAME, OP_LABEL } from '../../explain';
import { usePlayer } from '../../stores/player';
import { InspectorPanel, PropertyList } from '../../../../shared/inspectors/InspectorPanel';
import { OperationHistory } from '../../../../shared/inspectors/OperationLog';
import { ARCH_TITLE, secs, statusLook } from '../format';

const COMP_NAME: Record<Arch, Record<Comp, string>> = {
  batch: {
    source: 'Data Source', ingest: 'Ingestion Layer', buffer: 'Staging Area', read: 'Batch Processor · lectura',
    validate: 'Data Validation', transform: 'Data Transformation', aggregate: 'Aggregation', sink: 'Data Sink',
    dlq: 'Rechazados', lost: 'Perdido',
  },
  micro: {
    source: 'Data Source', ingest: 'Ingestion Layer', buffer: 'Buffer de entrada', read: 'Microbatch · lectura',
    validate: 'Data Validation', transform: 'Data Transformation', aggregate: 'Aggregation', sink: 'Data Sink',
    dlq: 'Rechazados', lost: 'Perdido',
  },
  stream: {
    source: 'Event Producer', ingest: 'Event Producer', buffer: 'Event Broker', read: 'Consumer',
    validate: 'Data Validation', transform: 'Stream Processor', aggregate: 'Stateful Aggregation', sink: 'Data Sink',
    dlq: 'Dead letter queue', lost: 'Perdido',
  },
};

const TRANSFORMED = ['TRANSFORMED', 'PROCESSED', 'PUBLISHED', 'RETRYING'];

/** Inspección de un registro: trazabilidad y linaje desde la generación hasta la publicación. */
export function Inspector() {
  const id = usePlayer((s) => s.selected);
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const cursor = usePlayer((s) => s.cursor);
  const now = usePlayer((s) => s.simTime);
  const set = usePlayer((s) => s.set);
  const seekTime = usePlayer((s) => s.seekTime);
  if (!id) return null;
  const e = trace.byId[id];
  if (!e) return null;
  const archs: Arch[] = trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  const recs = archs.map((a) => sim.pipes[a].recs[id] as Rec | undefined);
  const generated = sim.generated.includes(id);
  const transformed = recs.some((r) => r && TRANSFORMED.includes(r.status));
  const history = (trace.opsByRec[id] ?? []).filter((i) => i <= cursor).map((i) => trace.ops[i]);
  const fate = sim.win.fate[id];

  const row = (label: string, f: (r: Rec, a: Arch) => string) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      {recs.map((r, i) => <td key={archs[i]}>{r ? f(r, archs[i]) : '—'}</td>)}
    </tr>
  );

  return (
    <InspectorPanel label={`Inspector del evento ${id}`} eyebrow="Inspector de registro · linaje" onClose={() => set({ selected: null })}
      title={<>{e.id} {e.txId !== e.id && <small>duplicado de {e.txId}</small>}</>}>
        <PropertyList items={[
          { label: 'Tipo de evento', value: <>{e.kind} · canal {e.channel}</> },
          { label: 'Event Time', value: secs(e.eventTime) },
          { label: 'Arrival Time', value: <>{secs(e.arrival)}{!generated && ' (aún no generado)'}</> },
          { label: 'Retraso de origen', value: secs(e.arrival - e.eventTime) },
        ]} />
        <div className="payloads">
          <div>
            <span className="eyebrow">Payload original</span>
            <pre>{JSON.stringify(rawPayload(e), null, 1)}</pre>
          </div>
          <div>
            <span className="eyebrow">Payload transformado</span>
            <pre>{transformed ? JSON.stringify(transformPayload(e), null, 1) : e.value === null || e.value <= 0 ? '— no se transforma:\n  el registro es inválido' : '— aún no transformado'}</pre>
          </div>
        </div>
        <table className="insp-table">
          <thead><tr><th />{archs.map((a) => <th key={a} scope="col" style={{ color: `var(--${a})` }}>{ARCH_TITLE[a].replace(' Processing', '')}</th>)}</tr></thead>
          <tbody>
            {row('Estado actual', (r) => `${statusLook(r.status).glyph} ${r.status}`)}
            {row('Componente actual', (r, a) => COMP_NAME[a][r.comp])}
            {row('Componente anterior', (r, a) => (r.prevComp ? COMP_NAME[a][r.prevComp] : '—'))}
            {row('Processing Start', (r) => secs(r.procStart))}
            {row('Processing End', (r) => secs(r.procEnd))}
            {row('Publication Time', (r) => secs(r.publishedAt))}
            {row('Tiempo de espera', (r) => (r.procStart === null ? `${secs(Math.max(0, now - e.arrival))} y contando` : secs(r.procStart - e.arrival)))}
            {row('Latencia acumulada', (r) => (r.publishedAt !== null ? secs(r.publishedAt - e.arrival)
              : r.status === 'REJECTED' || r.status === 'FAILED' ? 'no aplica' : `${secs(Math.max(0, now - e.arrival))} transcurridos`))}
            {row('Lote / offset', (r) => r.batch ?? (r.partition !== null ? `P${r.partition} @ ${r.offset}` : '—'))}
            {row('Intentos', (r) => String(r.attempts))}
            {row('Resultado', (r) => (r.status === 'PUBLISHED' ? 'Incluido en el agregado' : r.reason ?? 'En curso'))}
          </tbody>
        </table>
        <span className="eyebrow">Reglas de validación ejecutadas</span>
        <ul className="rules">
          {archs.map((a, i) => (
            <li key={a}><b style={{ color: `var(--${a})` }}>{LANE_NAME[a]}:</b>{' '}
              {recs[i]?.rules.length ? recs[i]?.rules.map((x) => `${x.ok ? '✓' : '✕'} ${RULE_LABEL[x.rule]}`).join(' · ') : 'ninguna todavía'}
            </li>
          ))}
          {fate && <li><b>Ventanas:</b> {fate}</li>}
        </ul>
        <span className="eyebrow">Historial de operaciones ({history.length})</span>
        <OperationHistory empty="Sin operaciones todavía." entries={history.map((op) => ({
          key: op.i, at: secs(op.t, 2), source: LANE_NAME[op.lane], sourceClass: `lane-${op.lane}`, label: OP_LABEL[op.type],
          note: op.note ?? '', onSelect: () => seekTime(op.t),
        }))} />
    </InspectorPanel>
  );
}
