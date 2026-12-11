import { useMemo } from 'react';
import { fmtInt, plural } from '../../content/format';
import { variantTag } from '../../content/variants';
import { CH15_BASELINE } from '../../content/chapters/ch15.script';
import { STAGE_REGISTRY } from '../../content/stages';
import { GENERAL_LIMITS, MATURITY_NOTE, indicatorsModel, type IndicatorsModel, type MetricGroupModel, type MetricModel } from '../../state/models/indicators';
import { qualityModel } from '../../state/models/indicators.quality';
import { runFor, scenarioEvents } from '../../state/run';
import { runScript } from '../../state/script';
import { Masked } from '../bits';
import { QualityPanel } from './indicators/QualityPanel';
import '../../styles/views/indicators.css';
import type { StageViewProps } from './types';

/** Capítulos que comparan con una ejecución sin el incidente: la ejecución de referencia de cada uno. */
const BASELINES = { 15: CH15_BASELINE } as const;

function MetricCard({ m }: { m: MetricModel }) {
  return (
    <li className="dg-metric" data-metric={m.id} data-null={m.value === null ? 'true' : undefined}>
      <h5>{m.label}</h5>
      <p className="dg-metric-value">
        {m.value === null ? <span className="dg-chip s-pending"><b aria-hidden="true">∅</b> Sin valor</span> : <output data-testid={`metric-${m.id}`}>{m.display}</output>}
      </p>
      {m.nullExplanation !== null && <p className="dg-null" data-testid={`metric-null-${m.id}`}><b>Por qué no hay valor.</b> {m.nullExplanation}</p>}
      <p><b>Definición.</b> {m.definition}</p>
      <p className="muted"><b>Límites.</b> {m.limits}</p>
    </li>
  );
}

function Group({ g, hidden }: { g: MetricGroupModel; hidden: ReadonlySet<string> }) {
  return (
    <section className="dg-sec" aria-labelledby={`ind-h-${g.id}`} data-testid={`indicators-group-${g.id}`}>
      <h3 id={`ind-h-${g.id}`}>{g.title}</h3>
      {hidden.has(g.key) ? <Masked what={g.title} /> : <ul className="dg-metrics">{g.metrics.map((m) => <MetricCard key={m.id} m={m} />)}</ul>}
    </section>
  );
}

function PrivilegePanel({ model, hidden }: { model: IndicatorsModel; hidden: ReadonlySet<string> }) {
  const p = model.privilege;
  if (hidden.has('indicators:privilege')) return null;
  return (
    <section className="dg-sec" aria-labelledby="ind-h-priv" data-testid="indicators-privilege">
      <h3 id="ind-h-priv">Índice de mínimo privilegio: de qué se compone</h3>
      <p className="muted">Se cuentan cuádruplas (sujeto, activo, operación, finalidad): las alcanzables por reglas, autorizaciones y excepciones vigentes frente a las ejercidas en una decisión que permitió.</p>
      <div className="dg-table-wrap">
        <table className="dg-table" data-testid="privilege-table">
          <caption className="sr-only">Cuádruplas alcanzables y usadas, con y sin el incidente 1</caption>
          <thead><tr><th scope="col">Ejecución</th><th scope="col">Alcanzables</th><th scope="col">Usadas</th><th scope="col">Índice</th></tr></thead>
          <tbody>
            {p.baseline && <tr data-run="baseline"><th scope="row">Sin el incidente 1</th><td>{fmtInt(p.baseline.reachable)}</td><td>{fmtInt(p.baseline.used)}</td><td>{p.baseline.display}</td></tr>}
            <tr data-run="current"><th scope="row">{p.baseline ? 'Con el incidente 1' : 'Esta ejecución'}</th><td>{fmtInt(p.current.reachable)}</td><td>{fmtInt(p.current.used)}</td><td data-testid="privilege-index">{p.current.display}</td></tr>
          </tbody>
        </table>
      </div>
      {p.baseline && p.addedReachable !== null && p.addedUsed !== null && (
        <p data-testid="privilege-delta" data-direction={p.current.index === null || p.baseline.index === null ? 'none' : p.current.index < p.baseline.index ? 'down' : p.current.index > p.baseline.index ? 'up' : 'same'}>
          El incidente añade {plural(p.addedReachable, 'cuádrupla alcanzable', 'cuádruplas alcanzables')} y {plural(p.addedUsed, 'usada', 'usadas')}: el índice pasa de {p.baseline.display} a {p.current.display}
          {p.current.index !== null && p.baseline.index !== null ? (p.current.index < p.baseline.index ? ' (baja)' : p.current.index > p.baseline.index ? ' (sube)' : ' (no cambia)') : ''}.
        </p>
      )}
      {p.excess.length > 0 && <p data-testid="privilege-excess"><b aria-hidden="true">⚠</b> La revisión de accesos señala {p.excess.map((x) => `${x.subject} con el rol ${x.role}`).join('; ')}, fuera de la base.</p>}
      <p className="muted">Un índice bajo señala privilegios alcanzables que no se ejercen: pide una revisión, no prueba un incumplimiento ni una brecha. {p.coherent ? 'El cociente coincide con la métrica del panel.' : 'El cociente no coincide con la métrica del panel.'}</p>
    </section>
  );
}

/** Vista `indicators`: el panel de métricas de §9–17, con definición y límites de cada una y el motivo cuando no hay valor. */
export function IndicatorsView({ view, hidden, locked }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  const chapterId = view.chapter.id;
  const baseline = chapterId in BASELINES ? runScript(BASELINES[chapterId as keyof typeof BASELINES]) : null;
  const model = useMemo(() => indicatorsModel(run, baseline), [run, baseline]);
  const quality = useMemo(() => (chapterId === 12 ? qualityModel(run, scenarioEvents(view.variant.scenario), view.variant.request) : null), [chapterId, run, view.variant.scenario, view.variant.request]);
  const { label } = STAGE_REGISTRY.indicators;
  // Los indicadores son de toda la ejecución: lo que cambia con la variante es la solicitud (A.18, R4-M4). Con el candado no se nombra su código.
  const request = run.evidence[view.variant.request]?.request;
  const nth = run.order.indexOf(view.variant.request) + 1;
  return (
    <div className="dg-indicators" data-testid="indicators-view">
      <header className="dg-view-head">
        <h2>{label}</h2>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      {request && (
        <p className="dg-current-request" data-testid="indicators-current">
          <b aria-hidden="true">◆</b> <b>Solicitud de la variante</b>: {locked ? variantTag(view.chapter, view.variant.id) : <code>{request.id}</code>} · t = {request.t} · {nth} de {plural(run.order.length, 'solicitud', 'solicitudes')} de la ejecución. Las métricas de abajo cubren toda la ejecución, no solo esta solicitud.
        </p>
      )}
      {quality && <QualityPanel model={quality} hidden={hidden} />}
      <PrivilegePanel model={model} hidden={hidden} />
      <section className="dg-sec" aria-labelledby="ind-h-limits" data-testid="indicators-limits">
        <h3 id="ind-h-limits">Cómo leer el panel</h3>
        <ul className="dg-limits">{GENERAL_LIMITS.map((l) => <li key={l}>{l}</li>)}</ul>
        <p className="muted" data-testid="indicators-nulls">{model.nulls.length === 0 ? 'Todos los indicadores de esta ejecución tienen valor.' : `${plural(model.nulls.length, 'indicador no tiene valor', 'indicadores no tienen valor')}: cada uno explica por qué.`}</p>
        {hidden.has('indicators:maturity') ? <Masked what="Nota sobre madurez" /> : <p data-testid="indicators-maturity"><b>Madurez.</b> {MATURITY_NOTE}</p>}
      </section>
      {model.groups.map((g) => <Group key={g.id} g={g} hidden={hidden} />)}
    </div>
  );
}
