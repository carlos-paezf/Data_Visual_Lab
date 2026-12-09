import { fmtDiff, fmtInt, metricText, NOT_AVAILABLE } from '../../../content/format';
import {
  categoriesPresent, describeMetric, GOVERNANCE_METRICS, QUALITY_NOTICE, RESPONSIBILITIES, ROLE_DUTY, ROLE_LABEL, type L5Category, type Role,
} from '../../../domain/l5-governance';
import type { ReconStatus } from '../../../domain';
import type { TargetView } from '../../../state/view';
import { ReconChip } from '../CompareView';
import type { StageViewDef, StageViewProps } from '../types';

const HIDDEN = 'oculto en evaluación';
const ROLES: readonly Role[] = ['source-owner', 'platform', 'steward'];
const roleList = (rs: readonly Role[]): string => (rs.length === 0 ? 'nadie' : rs.map((r) => ROLE_LABEL[r]).join(', '));

function keysOf(t: TargetView, c: L5Category): string {
  if (c === 'not-evaluable') return '';
  const ks = t.recon.rows.filter((r) => r.status === c).map((r) => r.key);
  return ks.length > 6 ? `${ks.slice(0, 6).join(', ')} y ${ks.length - 6} más` : ks.join(', ');
}

function Card({ t, c }: { t: TargetView; c: L5Category }) {
  const r = RESPONSIBILITIES[c];
  const n = c === 'not-evaluable' ? null : t.recon.counts?.[c as ReconStatus] ?? 0;
  return (
    <article className="cdc-l5-card" data-testid={`gov-${t.id}-${c}`} data-category={c}>
      <h5><ReconChip status={c} />{n !== null && <span className="mono"> ×{fmtInt(n)}</span>}{keysOf(t, c) && <span className="muted"> · {keysOf(t, c)}</span>}</h5>
      <p className="muted">{r.meaning}</p>
      <dl className="cdc-l5-dl">
        <div><dt>Decide</dt><dd data-testid={`gov-${t.id}-${c}-decides`}>{r.decides ? ROLE_LABEL[r.decides] : 'nadie: no hay decisión que tomar'}</dd></div>
        <div><dt>Ejecuta</dt><dd>{r.executes ? ROLE_LABEL[r.executes] : 'nadie'}</dd></div>
        <div><dt>Consulta</dt><dd>{roleList(r.consulted)}</dd></div>
        <div className="wide"><dt>Acción</dt><dd>{r.action}</dd></div>
        <div className="wide"><dt>Evidencia que se adjunta</dt><dd><ul>{r.evidence.map((e) => <li key={e}>{e}</li>)}</ul></dd></div>
      </dl>
    </article>
  );
}

function Responsibilities({ targets, hidden }: { targets: readonly TargetView[]; hidden: ReadonlySet<string> }) {
  if (hidden.has('governance:table') || hidden.has('recon:verdict')) return <p className="muted" data-testid="gov-hidden">Responsabilidad y acción por categoría: {HIDDEN}.</p>;
  return (
    <>
      {targets.map((t) => {
        const present = categoriesPresent(t.recon.counts);
        const list: readonly L5Category[] = present.length > 0 ? present : ['match'];
        return (
          <section key={t.id} className="cdc-l5-block" aria-label={`Responsabilidades de ${t.label}`} data-testid={`gov-${t.id}`}>
            <h4>{t.label}</h4>
            <div className="cdc-l5-cards">{list.map((c) => <Card key={c} t={t} c={c} />)}</div>
          </section>
        );
      })}
    </>
  );
}

function MetricsTable({ targets, hidden }: { targets: readonly TargetView[]; hidden: ReadonlySet<string> }) {
  return (
    <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Métricas con definición, unidad y alcance (desplazable)">
      <table className="cdc-table cdc-l5-metrics" data-testid="gov-metrics">
        <caption className="sr-only">Métricas pertinentes con su definición, unidad, alcance y valor por estrategia; una métrica no calculable muestra su motivo, nunca 0</caption>
        <thead><tr><th scope="col">Métrica</th><th scope="col">Definición</th><th scope="col">Unidad</th><th scope="col">Alcance</th>{targets.map((t) => <th scope="col" key={t.id}>{t.label}</th>)}</tr></thead>
        <tbody>
          {GOVERNANCE_METRICS.map((id) => {
            const first = targets[0].metrics.find((m) => m.id === id);
            if (!first) return null;
            const d = describeMetric(first);
            const masked = hidden.has('metrics:reconcile') && id.startsWith('reconcile.');
            return (
              <tr key={id} data-metric={id}>
                <th scope="row">{d.label}</th>
                <td>{d.definition}</td>
                <td>{d.unitName}</td>
                <td>{d.scopeName}</td>
                {targets.map((t) => {
                  const m = t.metrics.find((x) => x.id === id);
                  if (!m) return <td key={t.id}>—</td>;
                  if (masked) return <td key={t.id} className="muted">{HIDDEN}</td>;
                  const text = metricText(m, id === 'reconcile.diffCOP' ? fmtDiff : fmtInt);
                  return (
                    <td key={t.id} className="num mono" data-testid={`gov-metric-${id}-${t.id}`} data-null={text.reason ? 'true' : undefined}>
                      {text.reason ? <span className="cdc-l5-nullval">{NOT_AVAILABLE}<small>{text.reason}</small></span> : text.text}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Responsabilidades y acciones de gobernanza por categoría de divergencia, y las métricas que las respaldan. */
export function GovernanceView({ view, hidden }: StageViewProps) {
  return (
    <>
      <section className="cdc-l5-block" aria-label="Quién interviene" data-testid="gov-roles">
        <h4>Quién interviene</h4>
        <dl className="cdc-l5-dl cdc-l5-roles">
          {ROLES.map((r) => <div key={r}><dt>{ROLE_LABEL[r]}</dt><dd>{ROLE_DUTY[r]}</dd></div>)}
        </dl>
      </section>
      <section aria-label="Responsabilidad y acción por categoría" data-testid="gov-categories">
        <h3 className="cdc-l5-h">Responsabilidad y acción por categoría</h3>
        <Responsibilities targets={view.targets} hidden={hidden} />
      </section>
      <section className="cdc-l5-block" aria-label="Métricas" data-testid="gov-metrics-block">
        <h4>Métricas que respaldan la decisión</h4>
        <MetricsTable targets={view.targets} hidden={hidden} />
      </section>
      <p className="muted cdc-l5-quality" data-testid="quality-notice">{QUALITY_NOTICE}</p>
    </>
  );
}

export const governanceView: StageViewDef = {
  id: 'recon-governance', label: 'Gobernanza', hint: 'Quién decide, quién ejecuta y qué evidencia se adjunta por categoría de divergencia, con las métricas definidas', Component: GovernanceView,
};
