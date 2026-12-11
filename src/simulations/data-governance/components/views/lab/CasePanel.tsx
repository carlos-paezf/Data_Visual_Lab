import { useMemo } from 'react';
import { OUTCOME_LABEL } from '../../../content/format';
import { oracleForScript } from '../../../state/lab';
import { useLab } from '../../../state/labStore';
import { CH16_SCRIPT } from '../../../content/chapters/ch16';
import { runScript } from '../../../state/script';
import { EMPTY_PREDICTION, OBLIGATION_KINDS, OUTCOME_CHOICES, REASON_CHOICES, caseTruth, kindLabel, reasonLabel, scorePrediction } from '../../../state/models/lab';
import { variantTag } from '../../../content/variants';
import { Masked } from '../../bits';
import { RequestCard } from '../EngineView';
import type { StageViewProps } from '../types';

const Mark = ({ ok, label }: { ok: boolean; label: string }) => (
  <span className={`lab-mark ${ok ? 'is-ok' : 'is-bad'}`}><b aria-hidden="true">{ok ? '✓' : '✗'}</b> {label}: {ok ? 'acierto' : 'no coincide'}</span>
);

function VerdictBlock({ title, outcome, principal, kinds, hidden, keyName }: { title: string; outcome: string; principal: string; kinds: readonly string[]; hidden: ReadonlySet<string>; keyName: string }) {
  return (
    <section className="lab-verdict" data-testid={`lab-${keyName}`} aria-label={title}>
      <h4>{title}</h4>
      {hidden.has(`lab:${keyName}`) ? <Masked /> : (
        <dl>
          <div><dt>Resultado</dt><dd>{OUTCOME_LABEL[outcome as keyof typeof OUTCOME_LABEL]}</dd></div>
          <div><dt>Razón principal</dt><dd>{reasonLabel(principal)}</dd></div>
          <div><dt>Obligaciones</dt><dd>{kinds.length === 0 ? 'Ninguna' : kinds.map(kindLabel).join('; ')}</dd></div>
        </dl>
      )}
    </section>
  );
}

/** Caso activo: tarjeta de solicitud sin la solución, predicción del estudiante y contraste motor-oráculo. */
export function CasePanel({ view, hidden, locked }: Pick<StageViewProps, 'view' | 'hidden' | 'locked'>) {
  const id = view.model.requestId;
  const pred = useLab((s) => s.predictions[id]) ?? EMPTY_PREDICTION;
  const done = useLab((s) => s.contrasted[id] === true);
  const predict = useLab((s) => s.predict);
  const contrast = useLab((s) => s.contrast);
  // El oráculo se calcula solo al contrastar (una vez por guion): hasta entonces no se toca.
  const truth = useMemo(() => (done ? caseTruth(runScript(CH16_SCRIPT), oracleForScript(CH16_SCRIPT), id) : null), [done, id]);
  const score = truth ? scorePrediction(pred, truth) : null;
  const canRun = pred.outcome !== null && pred.principal !== null;
  const toggle = (k: string) => predict(id, { kinds: pred.kinds.includes(k) ? pred.kinds.filter((x) => x !== k) : [...pred.kinds, k] });
  return (
    <div className="lab-case" data-testid="lab-case">
      <RequestCard model={view.model} position={2} hidden={hidden} tag={locked ? variantTag(view.chapter, view.variant.id) : undefined} />
      <form className="lab-predict" aria-label="Su predicción" onSubmit={(e) => { e.preventDefault(); if (canRun) contrast(id); }}>
        <fieldset>
          <legend>1 · ¿Qué resultado espera?</legend>
          {OUTCOME_CHOICES.map((o) => (
            <label key={o.id} className="lab-opt"><input type="radio" name={`outcome-${id}`} checked={pred.outcome === o.id} onChange={() => predict(id, { outcome: o.id })} data-testid={`lab-outcome-${o.id}`} /> {o.label}</label>
          ))}
        </fieldset>
        <label className="lab-field">2 · Razón principal
          <select value={pred.principal ?? ''} onChange={(e) => predict(id, { principal: e.target.value || null })} data-testid="lab-principal">
            <option value="">Elija una razón</option>
            {REASON_CHOICES.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </label>
        <fieldset>
          <legend>3 · ¿Qué obligaciones exige? (ninguna, una o varias)</legend>
          <div className="lab-kinds">
            {OBLIGATION_KINDS.map((k) => <label key={k.id} className="lab-opt"><input type="checkbox" checked={pred.kinds.includes(k.id)} onChange={() => toggle(k.id)} data-testid={`lab-kind-${k.id}`} /> {k.label}</label>)}
          </div>
        </fieldset>
        <button type="submit" className="btn" disabled={!canRun} data-testid="lab-run" title={canRun ? undefined : 'Elija un resultado y una razón'}>Ejecutar y contrastar</button>
      </form>
      {truth && score && (
        <div className="lab-result" data-testid="lab-contrast" data-agree={hidden.has('lab:oracle') ? undefined : truth.agree ? 'true' : 'false'} role="status">
          <h3>Contraste</h3>
          {hidden.has('lab:verdict') ? <Masked what="Corrección de su predicción" /> : (
            <p className="lab-score" data-testid="lab-score" data-all={score.all ? 'true' : 'false'}>
              <Mark ok={score.outcome} label="Resultado" /> <Mark ok={score.principal} label="Razón" /> <Mark ok={score.kinds} label="Obligaciones" />
            </p>
          )}
          <div className="lab-pair">
            <VerdictBlock title="Motor" outcome={truth.engine.outcome} principal={truth.engine.principal} kinds={truth.engine.kinds} hidden={hidden} keyName="engine" />
            {truth.oracle && <VerdictBlock title="Oráculo independiente" outcome={truth.oracle.outcome} principal={truth.oracle.principal} kinds={truth.oracle.kinds} hidden={hidden} keyName="oracle" />}
          </div>
          {hidden.has('lab:oracle') ? <Masked what="Coincidencia del motor y el oráculo" /> : truth.agree
            ? <p className="lab-agree" data-testid="lab-agree"><b aria-hidden="true">✓</b> El motor y el oráculo coinciden en este caso.{truth.discrepancies.length > 0 ? ` Difieren solo en el orden de ${truth.discrepancies.length === 1 ? 'un elemento' : 'algunos elementos'} del resultado.` : ''}</p>
            : (
              <div className="lab-diff" data-testid="lab-diff">
                <p><b aria-hidden="true">!</b> El motor y el oráculo <b>difieren</b>: es un hallazgo, no se oculta.</p>
                <ul>{truth.discrepancies.map((d, i) => <li key={i}>{d.field} ({d.severity === 'order' ? 'solo orden' : 'contenido'})</li>)}</ul>
              </div>
            )}
        </div>
      )}
    </div>
  );
}
