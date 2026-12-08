import { useEffect, useState, type ReactNode } from 'react';
import { CodeListing } from '../../../../shared/code-viewer/CodeListing';
import { Tabs } from '../../../../shared/ui/Tabs';
import { GATE_VIEW } from '../../content/chapters/ch07';
import { fmtCop } from '../../content/format';
import { CONTRACT_SETS, CONTRACTS_V1 } from '../../domain';
import type { CheckResult, CheckStatus, Condition, DataContract, GateId } from '../../domain/types';
import { NarrativeCard } from '../NarrativeCard';
import { GATE_SQL_DIALECT, GATE_SQL_FILE, GATE_SQL_KEYWORDS, gateSql } from './GateCode';
import {
  checkLabel, codeKeyOf, contrastOf, currentGate, DECISION_GATES, DECISION_GLYPH, DECISION_LABEL, gateChecks, POLICY_LABEL, policyOf, productStages, rawOf, ruleRows, SEVERITY_GLYPH,
  SEVERITY_LABEL, shownStatus, STATUS_GLYPH, STATUS_LABEL, STATUS_ORDER, statusCounts, type GateChecks, type StageState,
} from './GateModel';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/gate.css';

type Panel = 'validaciones' | 'decision' | 'producto' | 'evidencia' | 'codigo';
const PANELS: readonly { id: Panel; label: string }[] = [
  { id: 'validaciones', label: 'Resultado por validación' }, { id: 'decision', label: 'Decisión del gate' }, { id: 'producto', label: 'Calculado · candidato · publicado' },
  { id: 'evidencia', label: 'Sin evidencia ≠ cumplido' }, { id: 'codigo', label: 'Código' },
];
const STAGE_TEXT: Readonly<Record<StageState, string>> = { pending: 'pendiente', absent: 'no se produce', waiting: 'en espera del gate', done: 'listo' };

const Sev = ({ s }: { s: keyof typeof SEVERITY_LABEL }) => <span className={`gv-sev gv-sev-${s}`}><span className="glyph" aria-hidden="true">{SEVERITY_GLYPH[s]}</span> {SEVERITY_LABEL[s]}</span>;
const Status = ({ s, exception, plain }: { s: CheckStatus; exception?: string; plain?: boolean }) => (
  <span className={`gv-st gv-st-${s}`} data-status={plain ? undefined : s}><span className="glyph" aria-hidden="true">{STATUS_GLYPH[s]}</span> {STATUS_LABEL[s]}{exception ? ` · excepción ${exception}` : ''}</span>
);

function Table({ caption, head, children }: { caption: string; head: readonly ReactNode[]; children: ReactNode }) {
  return (
    <div className="gv-table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="gv-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const contractFor = (version: string, gate: GateId): DataContract | undefined => (Object.hasOwn(CONTRACT_SETS, version) ? CONTRACT_SETS[version] : CONTRACTS_V1).find((c) => c.gate === gate);

export function GateView({ view, hidden, locked }: StageViewProps) {
  const [picked, setPicked] = useState<GateId | null>(null);
  const [panel, setPanel] = useState<Panel>('validaciones');
  const variantId = view.variant.id;
  useEffect(() => { setPicked(null); }, [variantId]);
  const gate: GateId = picked ?? (locked ? 'bronze→silver' : currentGate(view));
  const policy = policyOf(view);
  const g = gateChecks(view, gate);
  const showResults = !hidden.has('gate:results');
  const showDecision = !hidden.has('gate:decision');
  const showProduct = !hidden.has('gate:publication');
  const showContrast = !hidden.has('gate:contrast');
  const sqlLines = gateSql(policy);
  const key = hidden.has('code:active') ? null : codeKeyOf(view.op);
  const active = key ? sqlLines.findIndex((l) => l.key === key) : -1;

  return (
    <div className="gv" data-testid="gate-view">
      <div className="gv-bar">
        <div className="segmented gv-seg" role="group" aria-label="Gate">
          {DECISION_GATES.map((t) => (
            <button key={t.id} type="button" className={gate === t.id ? 'on' : ''} aria-pressed={gate === t.id} data-testid={`gv-gate-${t.id}`} onClick={() => setPicked(t.id)}>{t.label}</button>
          ))}
        </div>
        <p className="gv-policy" data-testid="gv-policy">Política de la variante: <b>{POLICY_LABEL[policy]}</b></p>
      </div>
      <Tabs items={PANELS.map((p) => ({ id: p.id, label: p.label, testId: `gv-panel-${p.id}` }))} value={panel} onChange={setPanel} label="Secciones del Quality Gate" panelId="gv-panel" className="tabs gv-tabs" />
      <div id="gv-panel" role="tabpanel" className="gv-panel" tabIndex={0} aria-label={`${gate}: ${PANELS.find((p) => p.id === panel)?.label}`}>
        {panel === 'validaciones' && <Validations view={view} gate={gate} g={g} showResults={showResults} showDecision={showDecision} locked={locked} />}
        {panel === 'decision' && <Decision g={g} show={showDecision} gate={gate} />}
        {panel === 'producto' && <Product view={view} show={showProduct} />}
        {panel === 'evidencia' && <Evidence view={view} show={showContrast} locked={locked} />}
        {panel === 'codigo' && (
          <div className="gv-code">
            <CodeListing file={GATE_SQL_FILE} kind="SQL" kindTitle={GATE_SQL_DIALECT} lines={sqlLines.map((l) => ({ text: l.text }))} activeIndex={active}
              variables={[['política', policy], ['dialecto', 'SQL estándar genérico']]} annotation={active >= 0 ? 'operación activa' : undefined}
              footer={`${GATE_SQL_DIALECT}. La aplicación solo simula estos conceptos; el listado se genera según la política de la variante.`}
              keywords={GATE_SQL_KEYWORDS} comment="--" instant />
          </div>
        )}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </div>
  );
}

function Legend({ counts }: { counts: Readonly<Record<CheckStatus, number>> | null }) {
  return (
    <ul className="gv-legend" aria-label="Resultados posibles de una validación" data-testid="gv-legend">
      {STATUS_ORDER.map((s) => (
        <li key={s}><Status s={s} plain />{counts ? <b className="gv-count" data-testid={`gv-count-${s}`}>{counts[s]}</b> : null}</li>
      ))}
    </ul>
  );
}

function Validations({ view, gate, g, showResults, showDecision, locked }: { view: StageViewProps['view']; gate: GateId; g: GateChecks; showResults: boolean; showDecision: boolean; locked: boolean }) {
  const applied = view.mr.run.operations.slice(0, view.position);
  const ingested = new Set(applied.filter((o) => o.kind === 'ingest-event').flatMap((o) => o.effect.recordIds));
  const records = view.mr.state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw' && ingested.has(b.recordId)).map((b) => b.recordId).sort();
  const byKey = new Map<string, CheckResult>();
  for (const c of g.checks) if (c.recordId !== undefined) byKey.set(`${c.ruleId}|${c.recordId}`, c);
  const recordRules = [...new Set(g.checks.filter((c) => c.recordId !== undefined).map((c) => c.ruleId))];
  const contract = contractFor(view.mr.run.request.contractVersion ?? '1.0', gate);
  const conds: readonly Condition[] = contract ? (gate === 'gold→consumo' ? contract.publicationCondition : contract.promotionCondition) : [];
  const sevOf = new Map(g.checks.map((c) => [c.ruleId, c.severity] as const));
  const setCheck = (id: string): CheckResult | undefined => g.checks.find((c) => c.ruleId === id && c.recordId === undefined);
  const decision = g.decision;
  const counts = showResults ? statusCounts(g) : null;
  const rows = showResults ? ruleRows(g) : [];

  return (
    <div className="gv-stack">
      <p className="gv-note">Cada validación produce su propio resultado. Ese resultado todavía no es la decisión del gate: la decisión agregada se toma después, según la severidad y la política (véase «Decisión del gate»).</p>
      <Legend counts={counts} />
      {gate === 'bronze→silver' && (
        <section className="gv-card" aria-label="Matriz de validaciones por registro" data-testid="gv-matrix">
          <h3>Validaciones por registro <small>valores de origen y resultado de cada regla</small></h3>
          {records.length === 0 ? <p className="muted">Todavía no hay registros en Bronze: avance las operaciones de ingestión.</p> : (
            <Table caption="Valores de origen y resultado de cada validación por registro" head={[<span key="h" className="sr-only">Validación</span>, ...records]}>
              {(['importe', 'fecha', 'cliente'] as const).map((f) => (
                <tr key={f} className="gv-raw"><th scope="row">{f} <small>(origen)</small></th>{records.map((r) => <td key={r} className="gv-mono">{rawOf(view, r)[f]}</td>)}</tr>
              ))}
              {recordRules.map((rid) => {
                const sev = sevOf.get(rid) ?? 'error';
                return (
                  <tr key={rid}>
                    <th scope="row">{checkLabel(rid, locked)} <small className={`gv-sev gv-sev-${sev}`}><span className="glyph" aria-hidden="true">{SEVERITY_GLYPH[sev]}</span> {SEVERITY_LABEL[sev]}</small></th>
                    {records.map((r) => {
                      const c = byKey.get(`${rid}|${r}`);
                      if (!c) return <td key={r} className="gv-cell"><span aria-hidden="true">·</span><span className="sr-only">sin comprobación</span></td>;
                      if (!showResults) return <td key={r} className="gv-cell"><span aria-hidden="true">·</span><span className="sr-only">resultado oculto en evaluación</span></td>;
                      const st = shownStatus(g, c);
                      return <td key={r} className="gv-cell" data-status={st}><span className="glyph" aria-hidden="true">{STATUS_GLYPH[st]}</span><span className="sr-only">{STATUS_LABEL[st]}</span>{c.exceptionRef ? <small className="gv-exc"> exc.</small> : null}</td>;
                    })}
                  </tr>
                );
              })}
              <tr className="gv-verdict">
                <th scope="row">Decisión para el registro</th>
                {records.map((r) => {
                  if (!showDecision) return <td key={r} className="gv-cell"><span aria-hidden="true">·</span><span className="sr-only">decisión oculta en evaluación</span></td>;
                  const word = !g.decided || !decision ? 'pendiente' : decision.exceptions.includes(r) ? 'por excepción' : decision.promoted.includes(r) ? 'promovido' : decision.held.includes(r) ? 'retenido' : 'sin decisión';
                  return <td key={r} className="gv-cell" data-verdict={word}>{word}</td>;
                })}
              </tr>
            </Table>
          )}
        </section>
      )}
      <section className="gv-card" aria-label="Condiciones de conjunto del gate" data-testid="gv-set">
        <h3>Condiciones de conjunto de {gate}</h3>
        {conds.length === 0 ? <p className="muted">Este gate no declara condiciones de conjunto.</p> : (
          <Table caption={`Condiciones de conjunto de ${gate}`} head={['Condición', 'Qué exige', 'Severidad', 'Esperado', 'Observado', 'Resultado']}>
            {conds.map((cd) => {
              const c = setCheck(cd.id);
              const st = c && showResults ? shownStatus(g, c) : null;
              const shown = c !== undefined && g.evaluated.get(c.checkId) === true && showResults;
              return (
                <tr key={cd.id} data-testid={`gv-cond-${cd.id}`}>
                  <th scope="row">{cd.id}</th><td>{cd.description}</td><td><Sev s={cd.severity} /></td>
                  <td className="gv-mono">{shown && c ? c.expected : cd.threshold && contract ? `${cd.threshold} = ${contract.thresholds[cd.threshold]}` : '—'}</td>
                  <td className="gv-mono">{shown && c ? (c.observed ?? 'sin valor') : '—'}</td>
                  <td>{st ? <Status s={st} /> : <span className="muted">{showResults ? 'pendiente' : 'oculto en evaluación'}</span>}</td>
                </tr>
              );
            })}
          </Table>
        )}
      </section>
      {showResults && rows.length > 0 && (
        <section className="gv-card" aria-label="Resumen de resultados por validación" data-testid="gv-summary">
          <h3>Resumen por validación</h3>
          <Table caption="Cuántas comprobaciones hay en cada estado por validación" head={['Validación', 'Nivel', 'Severidad', ...STATUS_ORDER.map((s) => `${STATUS_GLYPH[s]} ${STATUS_LABEL[s]}`), 'Registros con problema']}>
            {rows.map((r) => (
              <tr key={r.ruleId}>
                <th scope="row">{checkLabel(r.ruleId, locked)}</th><td>{r.scope === 'record' ? 'registro' : 'conjunto'}</td><td><Sev s={r.severity} /></td>
                {STATUS_ORDER.map((s) => <td key={s} className="gv-num">{r.counts[s]}</td>)}
                <td className="gv-mono">{r.failed.join(', ') || '—'}</td>
              </tr>
            ))}
          </Table>
        </section>
      )}
    </div>
  );
}

function Decision({ g, show, gate }: { g: GateChecks; show: boolean; gate: GateId }) {
  if (!show) return <p className="gv-hidden" data-testid="gv-decision-hidden">La decisión agregada del gate se oculta en evaluación: a partir de las validaciones, la severidad y la política, anticípela antes de revelarla.</p>;
  const d = g.decision;
  if (!d) return <p className="muted" data-testid="gv-decision">La ejecución no llegó a decidir el gate {gate}: no hay decisión que mostrar (una decisión ausente no es una autorización).</p>;
  return (
    <div className="gv-stack" data-testid="gv-decision">
      <section className={`gv-card gv-decision gv-decision-${g.decided ? d.decision : 'pending'}`} aria-label={`Decisión del gate ${gate}`}>
        <h3>Decisión agregada de {gate}</h3>
        {!g.decided ? <p className="muted">Pendiente: el gate decide cuando se aplica la operación «Decisión del Quality Gate».</p> : (
          <>
            <p className="gv-verdict-big" data-testid="gv-verdict"><span className="glyph" aria-hidden="true">{DECISION_GLYPH[d.decision]}</span> {DECISION_LABEL[d.decision]}</p>
            <dl className="gv-facts">
              <div><dt>Política</dt><dd>{d.policy}</dd></div>
              <div><dt>Promovidos</dt><dd className="gv-mono">{d.promoted.join(', ') || 'ninguno'}</dd></div>
              <div><dt>Retenidos</dt><dd className="gv-mono">{d.held.join(', ') || 'ninguno'}</dd></div>
              <div><dt>Por excepción</dt><dd className="gv-mono">{d.exceptions.join(', ') || 'ninguno'}</dd></div>
            </dl>
            <h4>Razones registradas por el motor</h4>
            {d.reasons.length === 0 ? <p className="muted">Sin razones: todas las comprobaciones se cumplieron.</p> : <ul className="gv-reasons">{d.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
          </>
        )}
      </section>
    </div>
  );
}

function Stage({ title, state, children }: { title: string; state: StageState; children: ReactNode }) {
  return (
    <li className={`gv-stage gv-stage-${state}`} data-state={state}>
      <h4>{title}</h4>
      <p className="gv-stage-state"><span className="glyph" aria-hidden="true">{state === 'done' ? '✓' : state === 'waiting' ? '⏸' : state === 'pending' ? '…' : '–'}</span> {STAGE_TEXT[state]}</p>
      <div className="gv-stage-body">{children}</div>
    </li>
  );
}

function Product({ view, show }: { view: StageViewProps['view']; show: boolean }) {
  if (!show) return <p className="gv-hidden" data-testid="gv-product-hidden">El estado del producto (calculado, candidato o publicado) se oculta en evaluación: deduzca hasta dónde llega la ejecución.</p>;
  const s = productStages(view);
  const na = (n: number | null, why: string) => (n === null ? <span className="gv-na">no disponible <small>({why})</small></span> : <b className="gv-mono">{fmtCop(n)}</b>);
  return (
    <div className="gv-stack" data-testid="gv-product">
      <p className="gv-note">Gold se calcula primero como candidato en un área separada; solo se publica si el gate gold → consumo lo autoriza. Un resultado no calculado o no publicado se muestra como «no disponible», nunca como cero.</p>
      <ol className="gv-stages" aria-label="Estados del producto ventas_por_ciudad">
        <Stage title="Calculado" state={s.calculated.state}>
          <p>Total: {na(s.calculated.total, 'Gold no se calculó o aún no termina')}</p><p>Filas de ciudad: {s.calculated.state === 'done' ? s.calculated.cities : '—'}</p>
        </Stage>
        <li className="gv-arrow" aria-hidden="true">→</li>
        <Stage title="Candidato" state={s.candidate.state}>
          <p>{s.version === null ? 'Sin versión candidata' : `ventas_por_ciudad@${s.version}`}</p>
          <p>Gate gold → consumo: {s.candidate.gate ? <b>{DECISION_LABEL[s.candidate.gate]}</b> : 'sin decidir'}</p>
        </Stage>
        <li className="gv-arrow" aria-hidden="true">→</li>
        <Stage title="Publicado" state={s.published.state}>
          <p>Total vigente: {na(s.published.total, 'no hay versión publicada')}</p>
          <p>Calidad: {s.quality === null ? '—' : s.quality === 'ok' ? 'sin observaciones' : s.quality === 'with-exceptions' ? 'con excepciones' : s.quality}</p>
        </Stage>
      </ol>
    </div>
  );
}

function Evidence({ view, show, locked }: { view: StageViewProps['view']; show: boolean; locked: boolean }) {
  if (!show) return <p className="gv-hidden" data-testid="gv-contrast-hidden">La comparación «sin evidencia frente a cumplido» se oculta en evaluación: decida qué debe hacer el gate cuando no hay evidencia.</p>;
  const c = contrastOf(view);
  return (
    <div className="gv-stack" data-testid="gv-contrast">
      <p className="gv-note">Principio general: una condición sin evidencia suficiente no equivale a una cumplida. Para un gate, «no sé» nunca es «sí»: una condición bloqueante sin evidencia bloquea o pide revisión.</p>
      {!c ? <p className="muted">En esta variante ninguna comprobación quedó sin evidencia. Elija la variante «Catálogo ausente» para ver el contraste.</p> : (
        <section className="gv-card" aria-label="Contraste entre contar la ausencia de evidencia como cumplida y la regla del gate">
          <h3>{c.gate}: validaciones sin evidencia suficiente <small>{c.insufficient.map((id) => checkLabel(id, locked)).join(', ')}</small></h3>
          <Table caption="Decisión si la ausencia de evidencia contara como cumplimiento y decisión real" head={['Criterio', 'Decisión', 'Registros promovidos']}>
            <tr data-testid="gv-contrast-naive"><th scope="row">Contrafactual: la ausencia de evidencia se cuenta como cumplida</th><td><span className="glyph" aria-hidden="true">{DECISION_GLYPH[c.naive]}</span> {DECISION_LABEL[c.naive]}</td><td className="gv-mono">{c.naivePromoted.join(', ') || 'ninguno'}</td></tr>
            <tr data-testid="gv-contrast-real"><th scope="row">Regla del gate: la ausencia de evidencia no es cumplimiento</th><td><span className="glyph" aria-hidden="true">{DECISION_GLYPH[c.real]}</span> {DECISION_LABEL[c.real]}</td><td className="gv-mono">{c.realPromoted.join(', ') || 'ninguno'}</td></tr>
          </Table>
          <p className="gv-note">El contrafactual se calcula con la misma función de decisión del motor, reescribiendo en memoria las comprobaciones sin evidencia como cumplidas; no es un resultado de la ejecución.</p>
        </section>
      )}
    </div>
  );
}

export const gateView: StageViewDef = {
  id: GATE_VIEW, label: 'Quality Gates', hint: 'Resultado por validación frente a la decisión agregada del gate, y estado calculado, candidato y publicado del producto', Component: GateView,
};
