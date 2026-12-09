import type { ProfileId } from '../domain';
import { fmtInt, metricText, NOT_AVAILABLE, PROFILE_LABEL } from '../content/format';
import { metricInfo, QUERY_METRIC_IDS, STORAGE_METRIC_IDS, TX_METRIC_IDS, type MetricValue } from '../state/runs';
import { chapterMetricGroups, type ChapterMetric } from '../state/chapter-metrics';
import type { ColumnView, WllView } from '../state/view';
import { Masked } from './bits';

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

function ChapterFact({ m }: { m: ChapterMetric }) {
  const unavailable = m.text === null;
  return (
    <div data-testid={`m-chapter-${m.id}`} data-available={!unavailable} title={m.definition || undefined}>
      <dt>{m.label}</dt>
      <dd className={unavailable ? 'na' : ''}>
        <span data-testid={`m-chapter-${m.id}-value`}>{unavailable ? NOT_AVAILABLE : m.text}</span>
        {unavailable ? <small data-testid={`m-chapter-${m.id}-reason`} title={m.reason ?? undefined}>{m.reason}</small> : null}
      </dd>
    </div>
  );
}

/** Métricas propias de los capítulos 14 a 16 (costo, cola y latencia, decisiones de acceso, medidas del laboratorio). */
function ChapterBlock({ view, hidden, essential }: { view: WllView; hidden: ReadonlySet<string>; essential: boolean }) {
  const groups = chapterMetricGroups(view);
  if (!groups) return null;
  return (
    <section className="metric-block" aria-label="Métricas del capítulo" data-testid="metrics-chapter">
      <h3><span className="badge-kind">Métricas del capítulo</span> <small>paso {view.position} de {view.total}</small></h3>
      {hidden.size > 0 ? <p><Masked what="Métricas del capítulo" /></p> : groups.map((g) => (
        <dl className="facts" key={g.id} aria-label={g.title}>
          {(essential ? g.metrics.slice(0, 2) : g.metrics).map((m) => <ChapterFact key={m.id} m={m} />)}
        </dl>
      ))}
    </section>
  );
}

function Block({ col, hidden, essential, many, only }: { col: ColumnView; hidden: ReadonlySet<string>; essential: boolean; many: boolean; only?: boolean }) {
  const byId = new Map(col.metrics.map((m) => [m.id, m]));
  const groups = GROUPS.filter((g) => !hidden.has(g.key)).map((g) => ({ g, ids: (essential ? g.essential : g.ids).filter((id) => byId.has(id)) }))
    // En los capítulos con métricas propias solo se muestran los grupos genéricos que tienen algún valor (R3-03).
    .filter(({ ids }) => ids.length > 0 && (!only || ids.some((id) => { const v = byId.get(id)?.value; return v !== null && v !== undefined && v !== 0; })));
  if (only && groups.length === 0) return null;
  return (
    <section className="metric-block" aria-label={`Métricas: ${PROFILE_LABEL[col.profile]}`} data-testid={`metrics-${col.profile}`}>
      <h3><span className="badge-kind">{many ? PROFILE_LABEL[col.profile] : 'Métricas'}</span> <small>paso {col.position} de {col.total}</small></h3>
      {groups.map(({ g, ids }) => (
        <dl className="facts" key={g.key} aria-label={g.title}>
          {ids.map((id) => <Fact key={id} m={byId.get(id) as MetricValue} sid={col.profile} profile={col.profile} />)}
        </dl>
      ))}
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
        <ChapterBlock view={view} hidden={hidden} essential={essential} />
        {view.columns.map((c) => <Block key={c.profile} col={c} hidden={hidden} essential={essential} many={view.columns.length > 1} only={chapterMetricGroups(view) !== null} />)}
      </div>
    </section>
  );
}
