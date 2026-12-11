import { useMemo, type ReactNode } from 'react';
import { fmtInt, plural } from '../../content/format';
import { STAGE_REGISTRY } from '../../content/stages';
import { impactModel, type ImpactEntryRow, type ImpactReportModel, type ReviewRow } from '../../state/models/impact';
import { runFor } from '../../state/run';
import { Masked } from '../bits';
import { GridTable, MaskedCell } from './audit/grid';
import '../../styles/views/impact.css';
import type { StageViewProps } from './types';

const flag = (ok: boolean, good: string, bad: string): ReactNode => <span className={`dg-chip ${ok ? 's-aplica' : 'o-deny'}`}><b aria-hidden="true">{ok ? '✓' : '✗'}</b> {ok ? good : bad}</span>;

const Outcome = ({ glyph, label }: { glyph: string; label: string }) => <span className="dg-chip"><b aria-hidden="true">{glyph}</b> {label}</span>;

function EntriesMatrix({ rep, hidden }: { rep: ImpactReportModel; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('impact:entries');
  return (
    <GridTable<ImpactEntryRow>
      label={`Impacto del cambio de ${rep.from} a ${rep.to} sobre los consumidores`} testId="impact-matrix" rows={rep.entries} rowKey={(e) => e.consumer.id}
      rowClass={(e) => (!concealed && e.changes ? 'is-changed' : undefined)}
      columns={[
        { key: 'consumer', header: 'Consumidor', cell: (e) => <><b>{e.consumer.label}</b><br /><span className="muted">{e.consumer.subject} · {e.consumer.operation} · {e.consumer.purpose ?? 'sin finalidad'}</span></> },
        { key: 'before', header: `Con ${rep.from}`, cell: (e) => (concealed ? <MaskedCell /> : <Outcome glyph={e.beforeGlyph} label={e.beforeLabel} />) },
        { key: 'arrow', header: 'Cambio', cell: (e) => (concealed ? <MaskedCell /> : e.changes ? <span data-changes="true"><b aria-hidden="true">⇒</b> cambia</span> : <span data-changes="false"><b aria-hidden="true">＝</b> sin cambio</span>) },
        { key: 'after', header: `Con ${rep.to}`, cell: (e) => (concealed ? <MaskedCell /> : <Outcome glyph={e.afterGlyph} label={e.afterLabel} />) },
        { key: 'groups', header: 'Grupos suprimidos', cell: (e) => (concealed ? <MaskedCell /> : <>{fmtInt(e.suppressedBefore)} <b aria-hidden="true">→</b> {fmtInt(e.suppressedAfter)}</>) },
        { key: 'reasons', header: `Razones con ${rep.to}`, className: 'wrap', cell: (e) => (concealed ? <MaskedCell /> : <code>{e.reasonsAfter.join(' · ') || '—'}</code>) },
      ]}
    />
  );
}

function ExceptionsTable({ rep }: { rep: ImpactReportModel }) {
  return (
    <GridTable<ReviewRow>
      label="Excepciones y su estado al evaluar el cambio" testId="impact-exceptions" rows={rep.exceptions} rowKey={(e) => e.id} empty="La ejecución no tiene excepciones aprobadas."
      columns={[
        { key: 'id', header: 'Excepción', cell: (e) => <code>{e.id}</code> },
        { key: 'created', header: 'Creada con', cell: (e) => e.createdUnder },
        { key: 'validity', header: 'Vigencia', cell: (e) => e.validity },
        { key: 'state', header: 'Estado', cell: (e) => <span className="dg-chip"><b aria-hidden="true">{e.state === 'vigente' ? '●' : '○'}</b> {e.state}</span> },
        { key: 'overrides', header: 'Cancela', cell: (e) => (e.overrides.length === 0 ? <span className="muted">ninguna regla</span> : <code>{e.overrides.join(', ')}</code>) },
        { key: 'flag', header: 'Señalada por el informe', cell: (e) => (e.flagged ? <span><b aria-hidden="true">⚠</b> por revisar</span> : <span><b aria-hidden="true">–</b> no</span>) },
        { key: 'live', header: 'Viva bajo otra versión', cell: (e) => (e.liveUnderOtherVersion ? <span><b aria-hidden="true">⚠</b> sí</span> : <span><b aria-hidden="true">–</b> no</span>) },
      ]}
    />
  );
}

function Report({ rep, hidden }: { rep: ImpactReportModel; hidden: ReadonlySet<string> }) {
  const review = hidden.has('impact:review');
  const past = hidden.has('impact:past');
  return (
    <article className="dg-sec" data-testid="impact-report" aria-label={`Informe de impacto de ${rep.from} a ${rep.to}`}>
      <h3>Cambio de {rep.from} a {rep.to} · análisis en t = {rep.t}</h3>
      <p className="muted">Es una simulación aparte: evalúa la solicitud representativa de cada consumidor con la política anterior y con la nueva. No toca decisiones pasadas ni escribe en la auditoría.</p>
      <EntriesMatrix rep={rep} hidden={hidden} />
      {hidden.has('impact:entries') ? null : (
        <p data-testid="impact-summary">{plural(rep.changed, 'consumidor cambia', 'consumidores cambian')} (de {fmtInt(rep.entries.length)}); {plural(rep.outcomeChanged, 'cambia de resultado', 'cambian de resultado')}. El resto cambia solo cuántos grupos se suprimen, o nada.</p>
      )}
      <h4>Excepciones por revisar</h4>
      {review ? <Masked what="Excepciones por revisar" /> : (
        <div data-testid="impact-review">
          <ExceptionsTable rep={rep} />
          <p data-testid="impact-flagged">{rep.flagged.length === 0
            ? <><b aria-hidden="true">✓</b> El informe no señala ninguna excepción: ninguna cancela una regla que cambie entre {rep.from} y {rep.to}.</>
            : <><b aria-hidden="true">⚠</b> El informe señala {plural(rep.flagged.length, 'excepción', 'excepciones')}: {rep.flagged.join(', ')}.</>}</p>
          <p className="muted">Son dos señales distintas: el informe señala las excepciones que cancelan reglas que cambian; el indicador «excepciones por revisar» cuenta toda excepción viva creada con otra versión.</p>
        </div>
      )}
      <h4>Decisiones pasadas (I18)</h4>
      {past ? <Masked what="Decisiones pasadas" /> : (
        <p data-testid="impact-past">{flag(rep.pastUnchanged, 'Ninguna decisión pasada cambió', 'Alguna decisión pasada cambió')}{' '}
          <span className="muted">Los registros ya guardados conservan la versión con la que se decidieron: {rep.pastByVersion.map((v) => `${plural(v.count, 'decisión', 'decisiones')} con ${v.version}`).join('; ') || 'ninguna'}.</span></p>
      )}
    </article>
  );
}

/** Vista `impact`: v1 frente a v2 sobre los consumidores registrados (M15) y las excepciones por revisar. Proyección de la ejecución. */
export function ImpactView({ view, hidden }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  const model = useMemo(() => impactModel(run), [run]);
  const { label } = STAGE_REGISTRY.impact;
  return (
    <div className="dg-impact" data-testid="impact-view">
      <header className="dg-view-head">
        <h2>{label}</h2>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      <section className="dg-sec" aria-labelledby="impact-h-consumers" data-testid="impact-sec-consumers">
        <h3 id="impact-h-consumers">Consumidores registrados</h3>
        <p className="muted">Cada consumidor lee de forma recurrente con una solicitud representativa; el análisis la repite con las dos versiones.</p>
        <GridTable
          label="Consumidores registrados" testId="impact-consumers" rows={model.consumers} rowKey={(c) => c.id}
          columns={[
            { key: 'label', header: 'Consumidor', cell: (c) => <b>{c.label}</b> },
            { key: 'subject', header: 'Sujeto', cell: (c) => c.subject },
            { key: 'op', header: 'Operación', cell: (c) => c.operation },
            { key: 'purpose', header: 'Finalidad', cell: (c) => (c.purpose ? <code>{c.purpose}</code> : <span className="muted">sin finalidad</span>) },
            { key: 'pep', header: 'Punto de aplicación', cell: (c) => <code>{c.pep}</code> },
          ]}
        />
      </section>
      {model.reports.length === 0
        ? <p className="muted dg-none" data-testid="impact-none">Esta ejecución no pidió ningún análisis de impacto.</p>
        : model.reports.map((rep) => <Report key={`${rep.t}-${rep.to}`} rep={rep} hidden={hidden} />)}
      <p className="muted dg-foot">Las políticas v1 y v2 son ficticias: el análisis de impacto del simulador no certifica cumplimiento ni sustituye la revisión de un comité de cambios.</p>
    </div>
  );
}
