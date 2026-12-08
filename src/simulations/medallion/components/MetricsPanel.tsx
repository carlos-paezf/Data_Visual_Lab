import type { Metric } from '../domain/types';
import { fmtAvg, fmtCop, fmtPct, metricText } from '../content/format';
import type { MedView } from '../state/view';

const GATE_TEXT: Readonly<Record<string, string>> = { authorized: 'autorizado', partial: 'parcial', blocked: 'bloqueado', 'review-required': 'requiere revisión' };
const OUTCOME_TEXT: Readonly<Record<string, string>> = {
  published: 'publicada', unchanged: 'sin cambios', blocked: 'bloqueada', 'review-required': 'requiere revisión', failed: 'fallida', 'en curso': 'en curso',
};

/** Motivo que sustituye al del dominio bajo el candado: el del dominio nombra el resultado de la ejecución («blocked», «failed»). */
const MASKED_REASON = 'motivo no mostrado durante la evaluación';

function Fact({ id, label, metric, format, note, mask }: { id: string; label: string; metric: Metric; format?: (n: number) => string; note?: string; mask: boolean }) {
  const raw = metricText(metric, format);
  const t = mask && raw.reason !== null ? { ...raw, reason: MASKED_REASON } : raw;
  return (
    <div data-testid={`m-${id}`} data-available={t.reason === null}>
      <dt>{label}</dt>
      <dd className={t.reason === null ? '' : 'na'}>
        <span data-testid={`m-${id}-value`}>{t.text}</span>
        {t.reason !== null && <small data-testid={`m-${id}-reason`}>{t.reason}</small>}
        {t.reason === null && note && <small>{note}</small>}
      </dd>
    </div>
  );
}

/**
 * Métricas derivadas de las operaciones aplicadas. Un valor que todavía no existe, o que una ejecución bloqueada o fallida
 * no produjo, se muestra como «no disponible» con su motivo; nunca como cero.
 */
export function MetricsPanel({ view, hidden, essential = false }: { view: MedView; hidden: ReadonlySet<string>; essential?: boolean }) {
  const m = view.metrics;
  // El motivo de un valor no disponible dice cómo terminó la ejecución: es conclusión (`metrics:gates`), no evidencia (VC-01).
  const mask = hidden.has('metrics:gates');
  return (
    <section className="metrics med-metrics" aria-label="Métricas de la ejecución" tabIndex={-1} data-testid="metrics" data-essential={essential || undefined}>
      <div className="metric-wrap" tabIndex={0} role="region" aria-label="Métricas de registros y de Gold">
        {!hidden.has('metrics:counts') && (
          <section className="metric-block" aria-labelledby="mm-records">
            <h3 id="mm-records"><span className="badge-kind">Registros</span> <small>hasta la operación {view.position} de {view.total}</small></h3>
            <dl className="facts">
              {!essential && <Fact id="received" label="Recibidos" metric={m.received} mask={mask} />}
              {!essential && <Fact id="persisted" label="Persistidos en Bronze" metric={m.persisted} mask={mask} />}
              <Fact id="accepted" label="Aceptados" metric={m.accepted} mask={mask} />
              <Fact id="rejected" label="Rechazados" metric={m.rejected} mask={mask} />
              <Fact id="duplicates" label="Duplicados excedentes" metric={m.duplicates} mask={mask} />
            </dl>
          </section>
        )}
        {!hidden.has('metrics:gold') && (
          <section className="metric-block" aria-labelledby="mm-gold">
            <h3 id="mm-gold"><span className="badge-kind gold">Gold</span> <small>ventas_por_ciudad</small></h3>
            <dl className="facts">
              {!essential && <Fact id="gold-rows" label="Filas de ciudad" metric={m.goldRows} mask={mask} />}
              {!essential && <Fact id="gold-transactions" label="Transacciones" metric={m.goldTransactions} mask={mask} />}
              <Fact id="gold-total" label="Total de Gold, resumen derivado (COP)" metric={m.goldTotal} format={fmtCop} mask={mask} />
              {!essential && <Fact id="gold-average" label="Promedio por transacción" metric={m.goldAverage} format={fmtAvg} mask={mask} />}
              <Fact id="coverage" label="Cobertura (aceptados / originales)" metric={m.coverage} format={fmtPct} mask={mask} />
            </dl>
          </section>
        )}
        {!hidden.has('metrics:gates') && (
          <section className="metric-block" aria-labelledby="mm-gates">
            <h3 id="mm-gates"><span className="badge-kind gate">Gates</span> <small>ejecución {view.mr.run.runId}: <b data-testid="m-outcome">{OUTCOME_TEXT[m.outcome] ?? m.outcome}</b></small></h3>
            {m.gates.length === 0
              ? <p className="muted" data-testid="m-gates-empty">Ningún Quality Gate se ha evaluado todavía.</p>
              : (
                <ul className="gate-list" data-testid="m-gates">
                  {m.gates.map((g) => <li key={g.gate} data-ok={g.ok}><b>{g.ok ? '✓' : '⛔'}</b> {g.gate}: {GATE_TEXT[g.decision] ?? g.decision}</li>)}
                </ul>
              )}
          </section>
        )}
      </div>
    </section>
  );
}

