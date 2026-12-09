import type { ProfileId } from '../domain';
import { fmtInt, metricText, NOT_AVAILABLE, PROFILE_LABEL } from '../content/format';
import { metricInfo, QUERY_METRIC_IDS, STORAGE_METRIC_IDS, TX_METRIC_IDS, type MetricValue } from '../state/runs';
import type { ColumnView, WllView } from '../state/view';

type GroupKey = 'metrics:storage' | 'metrics:query' | 'metrics:tx';
const GROUPS: readonly { key: GroupKey; title: string; ids: readonly string[]; essential: readonly string[] }[] = [
  { key: 'metrics:storage', title: 'Almacenamiento', ids: STORAGE_METRIC_IDS, essential: ['logicalRecords', 'physicalFiles'] },
  { key: 'metrics:query', title: 'Consulta (bytes y tiempo SIMULADOS)', ids: QUERY_METRIC_IDS, essential: ['filesCandidates', 'bytesSimulatedRead'] },
  { key: 'metrics:tx', title: 'Transacciones', ids: TX_METRIC_IDS, essential: [] },
];

function Fact({ m, sid, profile }: { m: MetricValue; sid: string; profile: ProfileId }) {
  const info = metricInfo(m.id, profile);
  const unavailable = m.value === null;
  const simulated = m.id === 'bytesSimulated' || m.id === 'bytesSimulatedRead' || m.id === 'simulatedMs';
  return (
    <div data-testid={`m-${sid}-${m.id}`} data-available={!unavailable} data-partial={m.partial || undefined} title={info.definition}>
      <dt>{info.label}{simulated ? ' (simulado)' : ''}</dt>
      <dd className={unavailable ? 'na' : ''}>
        <span data-testid={`m-${sid}-${m.id}-value`}>{unavailable ? NOT_AVAILABLE : metricText(m.value, fmtInt)}</span>
        {unavailable ? <small data-testid={`m-${sid}-${m.id}-reason`} title={m.reason ?? undefined}>{m.reason}</small> : <small>{info.unit}{m.partial ? ' · parcial: la consulta sigue en curso' : ''}</small>}
      </dd>
    </div>
  );
}

function Block({ col, hidden, essential, many }: { col: ColumnView; hidden: ReadonlySet<string>; essential: boolean; many: boolean }) {
  const byId = new Map(col.metrics.map((m) => [m.id, m]));
  return (
    <section className="metric-block" aria-label={`Métricas: ${PROFILE_LABEL[col.profile]}`} data-testid={`metrics-${col.profile}`}>
      <h3><span className="badge-kind">{many ? PROFILE_LABEL[col.profile] : 'Métricas'}</span> <small>paso {col.position} de {col.total}</small></h3>
      {GROUPS.filter((g) => !hidden.has(g.key)).map((g) => {
        const ids = (essential ? g.essential : g.ids).filter((id) => byId.has(id));
        if (ids.length === 0) return null;
        return (
          <dl className="facts" key={g.key} aria-label={g.title}>
            {ids.map((id) => <Fact key={id} m={byId.get(id) as MetricValue} sid={col.profile} profile={col.profile} />)}
          </dl>
        );
      })}
    </section>
  );
}

/**
 * Métricas D.13 de la posición (`metricsAt`): un valor que todavía no existe o que el perfil no tiene se muestra como
 * «no disponible» con su motivo; nunca como cero. Los bytes y los tiempos se rotulan como SIMULADOS.
 */
export function MetricsPanel({ view, hidden, essential = false }: { view: WllView; hidden: ReadonlySet<string>; locked?: boolean; essential?: boolean }) {
  return (
    <section className="metrics wll-metrics" aria-label="Métricas de la ejecución" tabIndex={-1} data-testid="metrics" data-essential={essential || undefined}>
      <div className="metric-wrap" tabIndex={0} role="region" aria-label="Métricas por perfil">
        {view.columns.map((c) => <Block key={c.profile} col={c} hidden={hidden} essential={essential} many={view.columns.length > 1} />)}
      </div>
    </section>
  );
}
