import { INCIDENTS, LAB_PREDICTIONS, type LabPrediction } from '../../domain';
import type { StageId } from '../../content/stages';
import { fmtInt, plural } from '../../content/format';
import { HYPOTHESIS_PRESETS, PREDICTION_LABEL, choiceProblem, incidentSummary, labCaseByKey, runHypothesis } from '../../state/lab';
import { useDl, type LabState } from '../../state/store';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

const OPEN: readonly (readonly [string, string])[] = [['graph', 'Grafo'], ['columns', 'Columnas'], ['records', 'Registro'], ['impact', 'Impacto'], ['rootcause', 'Causa raíz']];
const PREDICT_TEXT: Readonly<Record<string, string>> = { changes: 'Cambia', unchanged: 'No cambia', disappears: 'Desaparece', blocked: 'Se bloquea o falla' };

/**
 * Laboratorio: el estudiante recibe un caso sin nombre, lo investiga con las demás vistas y envía su diagnóstico. Antes del envío no hay en el DOM
 * ni en ningún atributo qué incidentes contiene el caso: la corrección sale de `evaluateDiagnosis` solo cuando se pulsa «Enviar».
 */
export interface LabActions {
  readonly toggle: (id: number) => unknown;
  readonly submit: () => unknown;
  readonly reset: () => unknown;
  readonly experiment: (patch: { preset?: string; predict?: LabPrediction; checked?: boolean }) => unknown;
  readonly open: (stage: StageId) => unknown;
}

/** Vista conectada al almacén: las acciones y el estado salen de `useDl`; el panel es puro para poder probarlo sin React DOM. */
export function LabWorkspace(props: StageViewProps) {
  const lab = useDl((s) => s.lab);
  const toggle = useDl((s) => s.labToggle);
  const submit = useDl((s) => s.labSubmit);
  const reset = useDl((s) => s.labReset);
  const experiment = useDl((s) => s.labExperiment);
  const set = useDl((s) => s.set);
  const attempts = useDl((s) => s.labAttempts[props.view.variant.id] ?? 0);
  return <LabPanel {...props} lab={lab} attempts={attempts} actions={{ toggle, submit, reset, experiment, open: (stage) => set({ stage }) }} />;
}

export function LabPanel({ view, hidden, lab, actions, attempts = 0 }: StageViewProps & { readonly lab: LabState; readonly actions: LabActions; /** Diagnósticos enviados de este caso (se conserva al reiniciar el diagnóstico). */ readonly attempts?: number }) {
  const { toggle, submit, reset, experiment } = actions;
  const setStage = (patch: { stage: StageId }) => actions.open(patch.stage);
  const kase = labCaseByKey(view.variant.scenario);
  const done = lab.submitted !== null;
  const outcome = lab.checked ? runHypothesis(lab.preset, lab.predict) : null;
  return (
    <div className="dl-an dl-lab" data-testid="lab-view">
      <section className="dl-box" aria-label="Caso y pistas de investigación" data-testid="lab-case">
        <h4>Caso {kase?.letter ?? '—'}</h4>
        {hidden.has('lab:case') ? <Masked what="Caso" /> : (
          <>
            <p>Esta ejecución tiene <b>uno o dos incidentes</b> del catálogo activos sobre el escenario limpio. Investíguela con las demás vistas y diagnostique cuáles son.</p>
            <div className="dl-lab-open" role="group" aria-label="Abrir otra vista para investigar">
              {OPEN.map(([id, label]) => <button key={id} type="button" className="btn" data-testid={`lab-open-${id}`} onClick={() => setStage({ stage: id as StageId })}>{label}</button>)}
            </div>
          </>
        )}
      </section>
      <section className="dl-box" aria-label="Diagnóstico" data-testid="lab-diagnosis">
        <h4>Diagnóstico</h4>
        {hidden.has('lab:choices') ? <Masked what="Incidentes del catálogo" /> : (
          <fieldset className="dl-lab-choices">
            <legend>Incidentes que cree que están activos</legend>
            <ul className="dl-lab-list">
              {INCIDENTS.map((i) => {
                const why = choiceProblem(lab.draft, i.id);
                const checked = lab.draft.includes(i.id);
                return (
                  <li key={i.id}>
                    <label className={why !== null && !checked ? 'is-off' : ''}>
                      <input type="checkbox" checked={checked} disabled={done || (why !== null && !checked)} data-testid={`lab-choice-${i.id}`} aria-describedby={why !== null && !checked ? `lab-why-${i.id}` : undefined} onChange={() => toggle(i.id)} />
                      {' '}Incidente {i.id} · {i.title}
                    </label>
                    {why !== null && !checked && <span id={`lab-why-${i.id}`} className="muted dl-lab-why" data-testid={`lab-why-${i.id}`}> ({why})</span>}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        )}
        <p className="muted" data-testid="lab-attempts" data-attempts={attempts}>Intentos de este caso: {fmtInt(attempts)}.</p>
        <div className="dl-lab-actions">
          <button type="button" className="btn primary" data-testid="lab-submit" disabled={done || lab.draft.length === 0} onClick={() => submit()}>Enviar diagnóstico</button>
          {done && <button type="button" className="btn" data-testid="lab-reset" onClick={() => reset()}>Probar otro diagnóstico</button>}
        </div>
        {lab.submitted !== null && (hidden.has('lab:result') ? <p><Masked what="Corrección" /></p> : (
          <div className="dl-lab-result" role="status" data-testid="lab-result" data-correct={lab.submitted.correct}>
            <p><b>{lab.submitted.correct ? 'Diagnóstico correcto.' : 'Diagnóstico incompleto o equivocado.'}</b>
              {' '}Acertó {plural(lab.submitted.hits.length, 'incidente', 'incidentes')}; faltan {fmtInt(lab.submitted.missing.length)} y sobran {fmtInt(lab.submitted.extra.length)}.</p>
            <ul className="dl-evidence">
              {[...lab.submitted.hits.map((id) => ['acierto', id] as const), ...lab.submitted.missing.map((id) => ['falta', id] as const), ...lab.submitted.extra.map((id) => ['sobra', id] as const)].map(([kind, id]) => {
                const s = incidentSummary(id);
                return <li key={`${kind}${id}`} data-kind={kind}><b>{kind === 'acierto' ? 'Acierto' : kind === 'falta' ? 'Falta' : 'Sobra'}:</b> incidente {id} · {s?.title}. {kind !== 'sobra' && <>{s?.cause} </>}<span className="muted">{s?.impact}</span></li>;
              })}
            </ul>
          </div>
        ))}
      </section>
      <section className="dl-box" aria-label="Experimento de predicción" data-testid="lab-experiment">
        <h4>Experimento de predicción</h4>
        {hidden.has('lab:experiment') ? <Masked what="Experimento" /> : (
          <>
            <p className="muted">Con datos escalados de semilla fija, el laboratorio reejecuta el motor con un cambio y lo contrasta con un oráculo independiente. No depende del caso.</p>
            <label className="dl-field" htmlFor="lab-preset">Cambio
              <select id="lab-preset" data-testid="lab-preset" value={lab.preset} onChange={(e) => experiment({ preset: e.target.value })}>
                {HYPOTHESIS_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </label>
            <div className="dl-lab-predict" role="radiogroup" aria-label="Su predicción">
              {LAB_PREDICTIONS.map((p) => (
                <label key={p}><input type="radio" name="lab-predict" checked={lab.predict === p} data-testid={`lab-predict-${p}`} onChange={() => experiment({ predict: p })} /> {PREDICT_TEXT[p]}</label>
              ))}
            </div>
            <button type="button" className="btn" data-testid="lab-check" onClick={() => experiment({ checked: true })}>Comprobar</button>
            {outcome && (
              <p role="status" data-testid="lab-outcome" data-prediction={outcome.prediction}>
                {outcome.status !== 'ok' ? outcome.reason : <>Su predicción es <b>{outcome.prediction === 'correct' ? 'correcta' : 'incorrecta'}</b>: la celda <b>{PREDICTION_LABEL[outcome.oracle ?? ''] ?? '—'}</b> según el oráculo y <b>{PREDICTION_LABEL[outcome.engine ?? ''] ?? '—'}</b> según el motor ({outcome.agree ? 'coinciden' : 'divergen'}). El impacto potencial alcanza {fmtInt(outcome.potential ?? 0)} nodos y el efectivo, {fmtInt(outcome.effective ?? 0)}.</>}
              </p>
            )}
          </>
        )}
      </section>
    </div>
  );
}
