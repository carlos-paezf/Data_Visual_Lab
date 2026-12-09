import type { Metric } from '../domain';
import { METRIC_LABEL, fmtDiff, fmtInt, metricText, UNIT_LABEL } from '../content/format';
import type { CdcView, TargetView } from '../state/view';

type Group = 'metrics:volume' | 'metrics:events' | 'metrics:reconcile';
const GROUPS: readonly { key: Group; title: string; ids: readonly string[]; essential: readonly string[] }[] = [
  { key: 'metrics:volume', title: 'Volumen y efectos', ids: ['transfer.rowsRead', 'target.rows', 'target.inserted', 'target.updated', 'target.deleted'], essential: ['transfer.rowsRead', 'target.rows'] },
  { key: 'metrics:events', title: 'Eventos', ids: ['events.captured', 'events.applied', 'events.pending', 'lag.ms'], essential: ['events.applied'] },
  { key: 'metrics:reconcile', title: 'Reconciliación (oráculo)', ids: ['reconcile.divergences', 'reconcile.diffCOP'], essential: ['reconcile.divergences'] },
];

const MASKED_REASON = 'motivo no mostrado durante la evaluación';

function Fact({ m, mask, sid }: { m: Metric; mask: boolean; sid: string }) {
  const t = metricText(m, m.id === 'reconcile.diffCOP' ? fmtDiff : fmtInt);
  const reason = t.reason !== null && mask ? MASKED_REASON : t.reason;
  return (
    <div data-testid={`m-${sid}-${m.id}`} data-available={t.reason === null}>
      <dt>{METRIC_LABEL[m.id] ?? m.id}</dt>
      <dd className={t.reason === null ? '' : 'na'}>
        <span data-testid={`m-${sid}-${m.id}-value`}>{t.text}</span>
        {t.reason === null ? <small>{UNIT_LABEL[m.unit] ?? m.unit}</small> : <small data-testid={`m-${sid}-${m.id}-reason`}>{reason}</small>}
      </dd>
    </div>
  );
}

function Block({ t, hidden, essential, many, locked }: { t: TargetView; hidden: ReadonlySet<string>; essential: boolean; many: boolean; locked: boolean }) {
  const byId = new Map(t.metrics.map((m) => [m.id, m]));
  const mask = hidden.has('metrics:reconcile');
  const name = locked ? t.lockedLabel : t.label;
  return (
    <section className="metric-block" aria-label={`Métricas: ${name}`} data-testid={`metrics-${t.id}`}>
      <h3><span className="badge-kind">{many ? name : 'Métricas'}</span> <small>hasta la operación {t.position} de {t.run.operations.length}</small></h3>
      {GROUPS.filter((g) => !hidden.has(g.key)).map((g) => {
        const ids = (essential ? g.essential : g.ids).filter((id) => byId.has(id));
        // Las métricas de eventos no aplican a estrategias que no emiten eventos: se omite el grupo si todas son «no disponibles» por esa razón.
        const metrics = ids.map((id) => byId.get(id) as Metric);
        if (g.key === 'metrics:events' && t.strategy !== 'log-cdc') return null;
        return (
          <dl className="facts" key={g.key} aria-label={g.title}>
            {metrics.map((m) => <Fact key={m.id} m={m} mask={mask} sid={t.id} />)}
          </dl>
        );
      })}
    </section>
  );
}

/**
 * Métricas D.13 en la posición actual (`metricsAt`). Un valor que todavía no existe o que no se puede calcular se muestra como
 * «no disponible» con su motivo; nunca como cero.
 */
export function MetricsPanel({ view, hidden, essential = false, locked = hidden.size > 0 }: { view: CdcView; hidden: ReadonlySet<string>; essential?: boolean; locked?: boolean }) {
  return (
    <section className="metrics cdc-metrics" aria-label="Métricas de la ejecución" tabIndex={-1} data-testid="metrics" data-essential={essential || undefined}>
      <div className="metric-wrap" tabIndex={0} role="region" aria-label="Métricas por estrategia">
        {view.targets.map((t) => <Block key={t.id} t={t} hidden={hidden} essential={essential} many={view.targets.length > 1} locked={locked} />)}
      </div>
    </section>
  );
}
