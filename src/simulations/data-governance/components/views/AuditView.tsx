import { useMemo, useState, type ReactNode } from 'react';
import { fmtInt, plural } from '../../content/format';
import { auditModel, reevaluate, type ChainRow, type ChainState, type IncidentRow, type KindsModel, type ReconRow, type AuditModel, type Reevaluation } from '../../state/models/audit';
import { runFor } from '../../state/run';
import { Masked, OutcomeChip } from '../bits';
import { STAGE_REGISTRY } from '../../content/stages';
import { GridTable, MaskedCell, type GridCol } from './audit/grid';
import '../../styles/views/audit.css';
import type { StageViewProps } from './types';

const yes = (ok: boolean, good: string, bad: string): ReactNode => <span className={`dg-chip ${ok ? 's-aplica' : 'o-deny'}`}><b aria-hidden="true">{ok ? '✓' : '✗'}</b> {ok ? good : bad}</span>;

/** Bloque de un solo elemento del candado: se sustituye entero por la marca de oculto. */
function Gate({ k, hidden, what, children }: { k: string; hidden: ReadonlySet<string>; what: string; children: ReactNode }) {
  return hidden.has(k) ? <Masked what={what} /> : <>{children}</>;
}

function chainColumns(hidden: ReadonlySet<string>): GridCol<ChainRow>[] {
  const concealed = hidden.has('audit:outcome');
  return [
    { key: 'id', header: 'Registro', cell: (r) => (
      <>
        <code>{r.id}</code>
        {r.reprocessed && <span className="dg-flag"> <b aria-hidden="true">↻</b> reprocesado</span>}
        {r.current && <span className="dg-flag dg-flag-now"> <b aria-hidden="true">◆</b> esta solicitud</span>}
      </>
    ) },
    { key: 'pep', header: 'Punto de aplicación', cell: (r) => <><code>{r.pep}</code><br /><span className="muted">pepSeq {r.pepSeq}</span></> },
    { key: 't', header: 't', cell: (r) => r.t },
    { key: 'req', header: 'Solicitud y forma guardada', className: 'wrap', cell: (r) => <><code>{r.requestId}</code><br /><span className="muted dg-shape">{r.shape}</span></> },
    { key: 'policy', header: 'Política', cell: (r) => <>{r.policyVersion} <span className="muted">(ficticia)</span><br /><code>{r.policyHash}</code></> },
    { key: 'hash', header: 'Hash y enlace', cell: (r) => <><code>{r.hash}</code><br /><span className="muted">anterior <code>{r.prevHash}</code></span> {r.linked ? <span title="Enlazado con el registro anterior"><b aria-hidden="true">✓</b> enlazado</span> : <span><b aria-hidden="true">✗</b> sin enlace</span>}</> },
    { key: 'outcome', header: 'Resultado', cell: (r) => (concealed ? <MaskedCell /> : <OutcomeChip outcome={r.outcome} />) },
    { key: 'reasons', header: 'Razones', className: 'wrap', cell: (r) => (concealed ? <MaskedCell /> : <ul className="dg-reasons">{r.reasons.length === 0 ? <li className="muted">sin razones</li> : r.reasons.map((x, i) => <li key={`${x}-${i}`}><code>{x}</code></li>)}</ul>) },
  ];
}

function Integrity({ state, label, testId }: { state: ChainState; label: string; testId: string }) {
  const v = state.verification;
  return (
    <p data-testid={testId}>
      {yes(v.ok, 'Cadena íntegra', 'Cadena rota')} <span className="muted">{label}: {plural(v.length, 'registro', 'registros')}{v.ok ? '' : `; falla en el registro ${v.brokenAt} (${v.reason})`}.</span>
    </p>
  );
}

function Gaps({ state, testId }: { state: ChainState; testId: string }) {
  return (
    <div data-testid={testId}>
      {state.gaps.length === 0
        ? <p><b aria-hidden="true">✓</b> Sin huecos de <code>pepSeq</code>: cada punto de aplicación numeró sus registros sin saltos.</p>
        : <ul className="dg-reasons">{state.gaps.map((g) => <li key={g.pep}><b aria-hidden="true">⚠</b> <code>{g.pep}</code> no tiene el <code>pepSeq</code> {g.missing.join(', ')}: registro perdido en silencio.</li>)}</ul>}
    </div>
  );
}

function Findings({ rows, testId, emptyText }: { rows: readonly ReconRow[]; testId: string; emptyText: string }) {
  if (rows.length === 0) return <p data-testid={testId}><b aria-hidden="true">✓</b> {emptyText}</p>;
  return (
    <ul className="dg-reasons" data-testid={testId}>
      {rows.map((f, i) => (
        <li key={`${f.requestId}-${f.kind}-${i}`}>
          <b aria-hidden="true">⚠</b> <b>{f.label}</b> · <code>{f.requestId}</code> en <code>{f.pep}</code>, t = {f.t}{f.auditId ? <> · respaldada por <code>{f.auditId}</code></> : null}
          <br /><span className="muted">{f.why}</span>
        </li>
      ))}
    </ul>
  );
}

function IncidentList({ rows }: { rows: readonly IncidentRow[] }) {
  return (
    <ul className="dg-incidents" data-testid="audit-incidents">
      {rows.map((i) => (
        <li key={i.id} data-incident={i.id} data-state={i.state}>
          <header>
            <b>Incidente {i.number} · {i.title}</b>{' '}
            <span className="dg-chip"><b aria-hidden="true">{i.state === 'activo' ? '●' : '○'}</b> {i.state === 'activo' ? `activo desde t = ${i.activeFrom}` : `recuperado en t = ${i.recoveredAt}`}</span>
          </header>
          <dl>
            <div><dt>Activación</dt><dd>{i.activation}</dd></div>
            <div><dt>Efecto</dt><dd>{i.effect}</dd></div>
            <div><dt>Detección</dt><dd>{i.evidenceOnActivation} <span className="muted">Hallazgos: {fmtInt(i.detected)}.</span></dd></div>
            <div><dt>Recuperación</dt><dd>{i.recovery}{i.afterRecovery !== null ? <> {i.evidenceOnRecovery} <span className="muted">Hallazgos posteriores: {fmtInt(i.afterRecovery)}.</span></> : null}</dd></div>
          </dl>
        </li>
      ))}
    </ul>
  );
}

function Kinds({ kinds }: { kinds: KindsModel }) {
  return (
    <div className="dg-kinds" data-testid="audit-kinds">
      <article data-kind="exception">
        <h4><b aria-hidden="true">✎</b> Excepción autorizada</h4>
        <p className="muted">Tiene alcance, vigencia y aprobador, y no modifica la política.</p>
        {kinds.exceptions.length === 0 && kinds.rejected.length === 0 ? <p className="muted">Ninguna en esta ejecución.</p> : (
          <ul>
            {kinds.exceptions.map((e) => <li key={e.id}><code>{e.id}</code> · aprobó {e.approvedBy} en t = {e.approvedAt} · vigencia {e.validity} · creada con {e.createdUnder}<br /><span className="muted">Alcance: {e.scope}. Cancela: {e.overrides}.</span></li>)}
            {kinds.rejected.map((r) => <li key={r.requestId}><b aria-hidden="true">✗</b> <code>{r.draft}</code> rechazada ({r.rule}): una prohibición estructural no se exceptúa.</li>)}
          </ul>
        )}
      </article>
      <article data-kind="breach">
        <h4><b aria-hidden="true">⚠</b> Incumplimiento</h4>
        <p className="muted">Un acceso o un uso que la política no autoriza; no tiene alcance, vigencia ni aprobador.</p>
        {kinds.breaches.length === 0 ? <p className="muted">Ninguno en esta ejecución.</p> : (
          <ul>{kinds.breaches.map((b, i) => <li key={`${b.requestId}-${i}`}><b>{b.label}</b> · <code>{b.requestId}</code> en <code>{b.pep}</code>, t = {b.t}{b.cause !== null ? <> · causa: incidente {b.cause}</> : null}</li>)}</ul>
        )}
      </article>
      <article data-kind="incident">
        <h4><b aria-hidden="true">●</b> Incidente</h4>
        <p className="muted">La falla de un control (un punto de aplicación, una caché, una copia local) que produce el incumplimiento; se detecta y se recupera.</p>
        {kinds.incidents.length === 0 ? <p className="muted">Ninguno en esta ejecución.</p> : (
          <ul>{kinds.incidents.map((i) => <li key={i.id}>Incidente {i.number} · {i.title} · {i.state === 'activo' ? `activo desde t = ${i.activeFrom}` : `recuperado en t = ${i.recoveredAt}`}</li>)}</ul>
        )}
      </article>
    </div>
  );
}

function ReevaluationPanel({ run, requestId, hidden }: { run: ReturnType<typeof runFor>; requestId: string; hidden: ReadonlySet<string> }) {
  const [shown, setShown] = useState<string | null>(null);
  const result: Reevaluation | null = useMemo(() => (shown === requestId ? reevaluate(run, requestId) : null), [shown, requestId, run]);
  if (hidden.has('audit:reevaluation')) return <Masked what="Reevaluación con lo guardado" />;
  return (
    <div data-testid="audit-reeval">
      <p className="muted">Reevalúa <code>{requestId}</code> con lo que guardó su registro: la versión de la política (por su identificador, no «la vigente»), su hash y el contexto. Si lo guardado basta, la decisión se reproduce (I7).</p>
      <button type="button" className="btn" data-testid="audit-reeval-run" onClick={() => setShown(requestId)} aria-expanded={result !== null}>Reevaluar con lo guardado</button>
      {shown === requestId && result === null && <p className="muted" data-testid="audit-reeval-none">Esta solicitud no tiene un registro de decisión que reevaluar.</p>}
      {result && (
        <div data-testid="audit-reeval-result" data-reproduces={result.reproduces ? 'true' : 'false'}>
          <p>{yes(result.reproduces, 'La decisión se reproduce', 'La decisión no se reproduce')}</p>
          <div className="dg-table-wrap">
            <table className="dg-table">
              <caption className="sr-only">Comparación entre lo guardado y lo reevaluado</caption>
              <thead><tr><th scope="col">Dato</th><th scope="col">Guardado en el registro</th><th scope="col">Reevaluado</th><th scope="col">Coincide</th></tr></thead>
              <tbody>
                <tr><th scope="row">Versión y hash de la política</th><td>{result.savedVersion} · <code>{result.savedHash}</code></td><td>{result.savedVersion} · <code>{result.versionHash ?? '—'}</code></td><td>{yes(result.hashMatches, 'Sí', 'No')}</td></tr>
                <tr><th scope="row">Resultado</th><td>{result.savedOutcomeLabel}</td><td>{result.redoneOutcomeLabel}</td><td>{yes(result.sameOutcome, 'Sí', 'No')}</td></tr>
                <tr><th scope="row">Razones</th><td><code>{result.savedReasons.join(' · ') || '—'}</code></td><td><code>{result.redoneReasons.join(' · ') || '—'}</code></td><td>{yes(result.sameReasons, 'Sí', 'No')}</td></tr>
                <tr><th scope="row">Estado de cada política</th><td>{result.savedRules.length} evaluadas</td><td>{result.redoneRules.length} evaluadas</td><td>{yes(result.sameRules, 'Sí', 'No')}</td></tr>
                <tr><th scope="row">Resumen del contexto leído</th><td colSpan={2}>La huella del contexto leída por la decisión es la guardada.</td><td>{yes(result.digestMatches, 'Sí', 'No')}</td></tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function ChainTables({ model, hidden }: { model: AuditModel; hidden: ReadonlySet<string> }) {
  const columns = useMemo(() => chainColumns(hidden), [hidden]);
  return (
    <section className="dg-sec" aria-labelledby="audit-h-chain" data-testid="audit-sec-chain">
      <h3 id="audit-h-chain">Cadena de registros</h3>
      <p className="muted">Cada registro guarda el hash del anterior: alterar uno rompe la cadena. La forma de la solicitud sustituye los literales por su clase; nunca guarda el valor ni su hash. Flechas: recorren las celdas.</p>
      <GridTable label="Cadena de registros de auditoría" columns={columns} rows={model.final.rows} rowKey={(r) => String(r.seq)} rowClass={(r) => (r.current ? 'is-current' : r.reprocessed ? 'is-reprocessed' : undefined)} testId="audit-chain" empty="La ejecución no dejó registros." />
      <div data-testid="audit-integrity"><Gate k="audit:integrity" hidden={hidden} what="Verificación de la cadena"><Integrity state={model.final} label="Verificación final" testId="audit-integrity-final" /><p className="muted">Cabeza de la cadena <code>{model.head || '—'}</code>.</p></Gate></div>
    </section>
  );
}

/** Vista `audit`: la cadena de registros encadenados y su conciliación con los accesos. Proyección de la ejecución congelada. */
export function AuditView({ view, hidden }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  const model = useMemo(() => auditModel(run, view.variant.request), [run, view.variant.request]);
  const d = model.detected;
  const { label } = STAGE_REGISTRY.audit;
  return (
    <div className="dg-audit" data-testid="audit-view">
      <header className="dg-view-head">
        <h2>{label}</h2>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      <ChainTables model={model} hidden={hidden} />

      <section className="dg-sec" aria-labelledby="audit-h-recon" data-testid="audit-sec-recon">
        <h3 id="audit-h-recon">Huecos de <code>pepSeq</code> y conciliación</h3>
        <p className="muted">Cada punto de aplicación numera sus registros. Un número ausente es un registro perdido; un hueco al final no se ve, y por eso se concilia además cada acceso observado con su registro de decisión.</p>
        <div className={d ? 'dg-pair' : undefined}>
          {d && (
            <article className="dg-state" data-state="detected">
              <h4>Al detectar el incidente 10 <span className="muted">(antes de reprocesar)</span></h4>
              <Gate k="audit:gaps" hidden={hidden} what="Huecos al detectar"><Integrity state={d} label="Cadena al detectar" testId="audit-integrity-detected" /><Gaps state={d} testId="audit-gaps-detected" /></Gate>
              <Gate k="audit:reconciliation" hidden={hidden} what="Conciliación al detectar"><Findings rows={d.findings} testId="audit-recon-detected" emptyText="La conciliación no informa nada." /></Gate>
            </article>
          )}
          <article className="dg-state" data-state="final">
            <h4>{d ? <>Tras la recuperación <span className="muted">(t = {model.recoveredAt})</span></> : 'Estado final de la ejecución'}</h4>
            <Gate k="audit:gaps" hidden={hidden} what="Huecos"><Gaps state={model.final} testId="audit-gaps-final" />{model.reprocessed.length > 0 && <p data-testid="audit-reprocessed"><b aria-hidden="true">↻</b> Los registros reprocesados llegaron tarde a la cadena con su <code>pepSeq</code> original: {model.reprocessed.map((s) => `AUD-${String(s).padStart(3, '0')}`).join(', ')}. {model.monotone ? 'El resto conserva el orden de cada punto de aplicación.' : 'El orden de algún punto de aplicación se rompe.'}</p>}</Gate>
            <Gate k="audit:reconciliation" hidden={hidden} what="Conciliación"><Findings rows={model.final.findings} testId="audit-recon-final" emptyText="La conciliación no informa nada: todo acceso tiene su decisión y ninguna entrega contradice al registro." /></Gate>
          </article>
        </div>
      </section>

      <section className="dg-sec" aria-labelledby="audit-h-access" data-testid="audit-sec-access">
        <h3 id="audit-h-access">Accesos observados en los puntos de aplicación</h3>
        <GridTable
          label="Accesos observados" testId="audit-access" rows={model.access} rowKey={(a, i) => `${a.requestId}-${i}`} empty="Sin accesos observados."
          columns={[
            { key: 'req', header: 'Solicitud', cell: (a) => <code>{a.requestId}</code> },
            { key: 'pep', header: 'Punto de aplicación', cell: (a) => <code>{a.pep}</code> },
            { key: 't', header: 't', cell: (a) => a.t },
            { key: 'delivered', header: 'Entregó datos', cell: (a) => (a.delivered ? <><b aria-hidden="true">●</b> sí</> : <><b aria-hidden="true">○</b> no</>) },
            { key: 'audit', header: 'Respaldo', cell: (a) => (a.auditId ? <code>{a.auditId}</code> : <span className="muted">sin registro propio</span>) },
          ]}
        />
      </section>

      {model.incidents.length > 0 && (
        <section className="dg-sec" aria-labelledby="audit-h-inc" data-testid="audit-sec-incidents">
          <h3 id="audit-h-inc">Incidentes: activación, detección y recuperación</h3>
          <Gate k="audit:incidents" hidden={hidden} what="Incidentes"><IncidentList rows={model.incidents} /></Gate>
        </section>
      )}

      {model.findings.some((f) => f.items.length > 0) && (
        <section className="dg-sec" aria-labelledby="audit-h-find" data-testid="audit-sec-findings">
          <h3 id="audit-h-find">Hallazgos de las revisiones</h3>
          <Gate k="audit:findings" hidden={hidden} what="Hallazgos">
            <ul className="dg-reasons" data-testid="audit-findings">{model.findings.filter((f) => f.items.length > 0).map((f) => <li key={f.kind}><b aria-hidden="true">⚠</b> <b>{f.label}:</b> {f.items.join('; ')}</li>)}</ul>
          </Gate>
        </section>
      )}

      {(model.kinds.exceptions.length > 0 || model.kinds.rejected.length > 0 || model.kinds.breaches.length > 0) && (
        <section className="dg-sec" aria-labelledby="audit-h-kinds" data-testid="audit-sec-kinds">
          <h3 id="audit-h-kinds">Incidente, incumplimiento y excepción autorizada</h3>
          <Gate k="audit:kinds" hidden={hidden} what="Clasificación"><Kinds kinds={model.kinds} /></Gate>
        </section>
      )}

      <section className="dg-sec" aria-labelledby="audit-h-reeval" data-testid="audit-sec-reeval">
        <h3 id="audit-h-reeval">Reevaluar con lo guardado (I7)</h3>
        <ReevaluationPanel run={run} requestId={view.variant.request} hidden={hidden} />
      </section>
      <p className="muted dg-foot">Las políticas son ficticias y los datos, sintéticos: la auditoría del simulador no certifica cumplimiento ni ofrece seguridad real.</p>
    </div>
  );
}
