import { useId, useMemo, useState } from 'react';
import { fmtDiff, fmtInt, metricText, NOT_AVAILABLE, RECON_LABEL } from '../../../content/format';
import { LAB_DEFAULTS } from '../../../domain';
import {
  LAB_FIELDS, LAB_GROUPS, LAB_GROUP_LABEL, LAB_PRESETS, LAB_VOLUME_EXPERIMENTAL, LAB_VOLUME_OFFERED, HYPOTHESIS_MAX, HYPOTHESIS_MIN, labTable, resolveOffered,
  type LabField, type LabOffered, type LabOutcome,
} from '../../../domain/l5-lab';
import { CATEGORY_ORDER, describeMetric, GOVERNANCE_METRICS } from '../../../domain/l5-governance';
import type { ReconStatus } from '../../../domain';
import { useLab } from '../../../state/lab';
import { NarrativeCard } from '../../NarrativeCard';
import { ReconChip } from '../CompareView';
import type { StageViewDef, StageViewProps } from '../types';

const MAX_KEYS = 12;

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  const hid = useId();
  return <section className="cdc-l5-block" aria-labelledby={hid} data-testid={id}><h4 id={hid}>{title}</h4>{children}</section>;
}

function Field({ spec, value, locked, note, offered }: { spec: LabField; value: unknown; locked: boolean; note: string | null; offered: boolean }) {
  const set = useLab((s) => s.setParam);
  const id = useId();
  const hint = `${id}-h`;
  const body = spec.kind === 'enum' ? (
    <select id={id} disabled={locked} value={String(value)} aria-describedby={hint} data-testid={`lab-param-${spec.key}`} onChange={(e) => set(spec.key, e.target.value)}>
      {spec.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  ) : (
    <input id={id} type="number" inputMode="numeric" min={spec.min} max={spec.max} step={1} disabled={locked} aria-describedby={hint} data-testid={`lab-param-${spec.key}`}
      value={typeof value === 'number' || typeof value === 'string' ? String(value) : ''} placeholder={spec.kind === 'nullable' ? 'sin retención' : undefined}
      onChange={(e) => set(spec.key, e.target.value === '' ? (spec.kind === 'nullable' ? null : '') : Number(e.target.value))} />
  );
  const range = spec.kind === 'enum' ? '' : ` Rango ${fmtInt(spec.min)} a ${fmtInt(spec.key === 'operations' || spec.key === 'initialRecords' ? (offered ? LAB_VOLUME_EXPERIMENTAL : LAB_VOLUME_OFFERED) : spec.max)}${spec.unit ? ` ${spec.unit}` : ''}.`;
  return (
    <div className="cdc-l5-field">
      <label htmlFor={id}>{spec.label}</label>
      {body}
      <small id={hint}>{spec.help}{range}{note && <strong className="cdc-l5-adjust"> {note}</strong>}</small>
    </div>
  );
}

function ParamForm({ locked, preview }: { locked: boolean; preview: LabOffered }) {
  const draft = useLab((s) => s.draft);
  const experimental = useLab((s) => s.experimental);
  const noteOf = (key: string): string | null => {
    const a = preview.adjustments.filter((x) => x.param === key || x.param.split('/').includes(key));
    return a.length > 0 ? `${a[a.length - 1].stage === 'effective' ? 'Efectivo' : 'Se aceptará'} ${String(a[a.length - 1].value)}: ${a[a.length - 1].reason}.` : null;
  };
  return (
    <form className="cdc-l5-form" onSubmit={(e) => e.preventDefault()} aria-label="Parámetros del experimento" data-testid="lab-params">
      {LAB_GROUPS.map((g) => (
        <fieldset key={g} className="cdc-l5-group" disabled={locked}>
          <legend>{LAB_GROUP_LABEL[g]}</legend>
          <div className="cdc-l5-fields">
            {LAB_FIELDS.filter((f) => f.group === g).map((f) => (
              <Field key={f.key} spec={f} locked={locked} offered={experimental} note={noteOf(f.key)}
                value={Object.hasOwn(draft, f.key) ? draft[f.key] : LAB_DEFAULTS[f.key]} />
            ))}
          </div>
        </fieldset>
      ))}
    </form>
  );
}

function HypothesisBox() {
  const hypothesis = useLab((s) => s.hypothesis);
  const register = useLab((s) => s.registerHypothesis);
  const errors = useLab((s) => s.hypothesisErrors);
  const [statement, setStatement] = useState('');
  const [none, setNone] = useState(false);
  const [div, setDiv] = useState('');
  const [diff, setDiff] = useState('');
  const ids = { s: useId(), n: useId(), d: useId(), f: useId() };
  if (hypothesis !== null) {
    return (
      <Section id="lab-hypothesis" title="Hipótesis registrada">
        <p className="cdc-l5-note">Quedó registrada antes de ejecutar y no se puede cambiar. Para otra hipótesis hay que empezar un experimento nuevo.</p>
        <p data-testid="lab-hypothesis-statement"><b>Enunciado.</b> {hypothesis.statement}</p>
        <dl className="cdc-l5-facts" data-testid="lab-hypothesis-summary">
          <div><dt>Veredicto previsto</dt><dd>{hypothesis.notEvaluable ? 'no evaluable' : 'evaluable'}</dd></div>
          <div><dt>Claves divergentes previstas</dt><dd>{hypothesis.notEvaluable ? 'sin veredicto' : fmtInt(hypothesis.divergences)}</dd></div>
          <div><dt>Diferencia prevista (COP)</dt><dd>{hypothesis.notEvaluable ? 'sin veredicto' : fmtDiff(hypothesis.diffCOP)}</dd></div>
        </dl>
      </Section>
    );
  }
  const intOk = (s: string) => /^-?\d+$/.test(s);
  const ready = statement.trim().length >= HYPOTHESIS_MIN && (none || (/^\d+$/.test(div) && intOk(diff)));
  const submit = () => { if (ready) register({ statement, notEvaluable: none, divergences: none ? 0 : Number(div), diffCOP: none ? 0 : Number(diff) }); };
  return (
    <Section id="lab-hypothesis" title="Hipótesis, antes de ejecutar">
      <p className="cdc-l5-note">Escriba qué espera que ocurra y prediga las cifras. Al registrarla se congelan la hipótesis y los parámetros. La comparación es aritmética con el motor y el oráculo: no interviene ninguna IA.</p>
      <div className="cdc-l5-fields">
        <div className="cdc-l5-field wide">
          <label htmlFor={ids.s}>Enunciado de la hipótesis ({HYPOTHESIS_MIN} a {HYPOTHESIS_MAX} caracteres)</label>
          <textarea id={ids.s} rows={2} maxLength={HYPOTHESIS_MAX} value={statement} onChange={(e) => setStatement(e.target.value)} data-testid="lab-hyp-statement" />
        </div>
        <div className="cdc-l5-field">
          <label htmlFor={ids.d}>Claves divergentes (entero)</label>
          <input id={ids.d} type="number" min={0} step={1} inputMode="numeric" value={none ? '' : div} disabled={none} onChange={(e) => setDiv(e.target.value)} data-testid="lab-hyp-divergences" />
        </div>
        <div className="cdc-l5-field">
          <label htmlFor={ids.f}>Diferencia monetaria en COP (entero con signo)</label>
          <input id={ids.f} type="number" step={1} inputMode="numeric" value={none ? '' : diff} disabled={none} onChange={(e) => setDiff(e.target.value)} data-testid="lab-hyp-diff" />
        </div>
        <div className="cdc-l5-field">
          <label className="cdc-l5-inline" htmlFor={ids.n}><input id={ids.n} type="checkbox" checked={none} onChange={(e) => setNone(e.target.checked)} data-testid="lab-hyp-notevaluable" /> Predigo que no habrá veredicto</label>
          <small>Marque esta opción si espera un destino bloqueado o sin posición recuperable.</small>
        </div>
      </div>
      {errors.length > 0 && <ul className="cdc-l5-errors" role="alert" data-testid="lab-hyp-errors">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      <button type="button" className="cdc-l5-btn primary" disabled={!ready} onClick={submit} data-testid="lab-hyp-register">Registrar hipótesis</button>
    </Section>
  );
}

function ValuesTable({ res, outcome }: { res: LabOffered; outcome: LabOutcome | null }) {
  const rows = useMemo(() => labTable(res, outcome?.profile ?? null), [res, outcome]);
  return (
    <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Parámetros: solicitado, aceptado, efectivo y medido (desplazable)">
      <table className="cdc-table cdc-l5-table" data-testid="lab-table">
        <caption className="sr-only">Cada parámetro en cuatro valores: lo solicitado, lo aceptado tras validar, lo efectivo tras coordinar los parámetros entre sí y lo medido en el guion generado</caption>
        <thead><tr><th scope="col">Parámetro</th><th scope="col">Solicitado</th><th scope="col">Aceptado</th><th scope="col">Efectivo</th><th scope="col">Medido</th><th scope="col">Motivo del ajuste</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-param={r.key} data-adjusted={r.adjusted ? 'true' : undefined}>
              <th scope="row">{r.label}</th>
              <td data-testid={`lab-requested-${r.key}`}>{r.requested}</td>
              <td data-testid={`lab-accepted-${r.key}`}>{r.accepted}</td>
              <td data-testid={`lab-effective-${r.key}`}>{r.effective}</td>
              <td>{r.measured ?? '—'}</td>
              <td>{r.reasons.length ? <span className="cdc-l5-adjust">{r.reasons.join('; ')}</span> : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Profile({ o }: { o: LabOutcome }) {
  const p = o.profile;
  return (
    <dl className="cdc-l5-facts" data-testid="lab-profile" aria-label="Guion generado, medido">
      <div><dt>Transacciones</dt><dd>{fmtInt(p.transactions)}</dd></div>
      <div><dt>Confirmadas</dt><dd>{fmtInt(p.committed)}</dd></div>
      <div><dt>Abortadas</dt><dd>{fmtInt(p.aborted)}</dd></div>
      <div><dt>Sentencias</dt><dd>{fmtInt(p.statements)}</dd></div>
      <div><dt>Operaciones del motor</dt><dd>{fmtInt(o.operationsApplied)}</dd></div>
      <div><dt>Tiempo de cálculo</dt><dd>{fmtInt(o.ms)} ms</dd></div>
    </dl>
  );
}

function Recon({ o }: { o: LabOutcome }) {
  const r = o.recon;
  const bad = r.rows.filter((x) => x.status !== 'match');
  return (
    <div data-testid="lab-recon">
      {r.verdict === 'not-evaluable' || !r.counts || !r.aggregates ? (
        <p className="cdc-l5-na" data-testid="lab-recon-na"><ReconChip status="not-evaluable" /> {r.reason}. No hay conteo por categoría ni diferencia monetaria: no se muestran como 0.</p>
      ) : (
        <>
          <ul className="cdc-l5-cats" aria-label="Claves por categoría">
            {CATEGORY_ORDER.filter((c): c is ReconStatus => c !== 'not-evaluable').map((c) => (
              <li key={c} data-testid={`lab-recon-${c}`}><ReconChip status={c} /> <b className="mono">{fmtInt(r.counts![c])}</b></li>
            ))}
          </ul>
          <p data-testid="lab-diff">Esperado por el oráculo: {fmtInt(o.expectedRows)} filas y {o.expectedSum === null ? `total no evaluable (${o.expectedSumReason ?? 'sin motivo'})` : `${fmtInt(o.expectedSum)} COP`} · destino: {fmtInt(r.aggregates.actualRows)} filas y {fmtInt(r.aggregates.actualSum)} COP · diferencia <b className="mono" data-testid="lab-diff-cop">{fmtDiff(r.aggregates.diffCOP)}</b> COP.</p>
          {bad.length > 0 && (
            <p className="cdc-l5-keys" data-testid="lab-keys">{bad.slice(0, MAX_KEYS).map((x) => `${x.key} (${RECON_LABEL[x.status]})`).join(' · ')}{bad.length > MAX_KEYS ? ` · y ${fmtInt(bad.length - MAX_KEYS)} más` : ''}</p>
          )}
        </>
      )}
      <p className="cdc-l5-note" data-testid="lab-oracle">
        {o.agree === null ? 'Sin veredicto no hay comparación con el oráculo.'
          : o.agree ? 'Comparación independiente del oráculo: coincide con el motor en faltantes, excedentes, distintas, duplicadas y diferencia.'
            : `Comparación independiente del oráculo: difiere del motor en ${o.disagreements.join('; ')}.`}
      </p>
    </div>
  );
}

function Metrics({ o }: { o: LabOutcome }) {
  const ids = [...GOVERNANCE_METRICS, 'transfer.rowsRead', 'events.captured', 'events.duplicatesDiscarded'];
  return (
    <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Métricas del experimento (desplazable)">
      <table className="cdc-table cdc-l5-table" data-testid="lab-metrics">
        <caption className="sr-only">Métricas con definición, unidad y alcance; una métrica no calculable muestra su motivo, nunca 0</caption>
        <thead><tr><th scope="col">Métrica</th><th scope="col">Definición</th><th scope="col">Unidad</th><th scope="col">Alcance</th><th scope="col">Valor</th></tr></thead>
        <tbody>
          {ids.map((id) => {
            const m = o.metrics.find((x) => x.id === id);
            if (!m) return null;
            const d = describeMetric(m);
            const t = metricText(m, id === 'reconcile.diffCOP' ? fmtDiff : fmtInt);
            return (
              <tr key={id} data-metric={id}>
                <th scope="row">{d.label}</th><td>{d.definition}</td><td>{d.unitName}</td><td>{d.scopeName}</td>
                <td className="num mono" data-testid={`lab-metric-${id}`}>{t.reason ? <span className="cdc-l5-nullval">{NOT_AVAILABLE}<small>{t.reason}</small></span> : t.text}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Comparison() {
  const check = useLab((s) => s.check);
  const h = useLab((s) => s.hypothesis);
  if (!check || !h) return null;
  return (
    <div data-testid="lab-comparison">
      <table className="cdc-table cdc-l5-table">
        <caption className="sr-only">Hipótesis frente al resultado del motor contra el oráculo</caption>
        <thead><tr><th scope="col">Predicción</th><th scope="col">Hipótesis</th><th scope="col">Resultado</th><th scope="col">Veredicto</th></tr></thead>
        <tbody>
          {check.rows.map((r) => (
            <tr key={r.id} data-row={r.id}>
              <th scope="row">{r.label}</th><td>{r.predicted}</td>
              <td>{r.observed ? (() => { const t = metricText(r.observed, r.id === 'diffCOP' ? fmtDiff : fmtInt); return t.reason ? <span className="cdc-l5-nullval">{NOT_AVAILABLE}<small>{t.reason}</small></span> : t.text; })() : r.observedText}</td>
              <td data-testid={`lab-verdict-${r.id}`}>{r.ok ? <span className="cdc-l5-verdict" data-v="yes">✓ acierto</span> : <span className="cdc-l5-verdict" data-v="no">✕ distinto</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="cdc-l5-note" data-testid="lab-comparison-summary">{check.allOk ? 'La hipótesis coincide con el resultado.' : 'La hipótesis difiere del resultado: revise qué parámetro cambió la clasificación antes de repetir el experimento.'}</p>
    </div>
  );
}

/** Vista del capítulo 16: laboratorio (parámetros → hipótesis registrada → ejecución diferida → comparación con métricas y oráculo). */
export function LabView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const hypothesis = useLab((s) => s.hypothesis);
  const outcome = useLab((s) => s.outcome);
  const frozen = useLab((s) => s.frozen);
  const running = useLab((s) => s.running);
  const error = useLab((s) => s.error);
  const run = useLab((s) => s.execute);
  const reset = useLab((s) => s.reset);
  const preset = useLab((s) => s.applyPreset);
  const draft = useLab((s) => s.draft);
  const experimental = useLab((s) => s.experimental);
  const setExperimental = useLab((s) => s.setExperimental);
  const preview = useMemo(() => resolveOffered(draft, experimental), [draft, experimental]);
  const shown = frozen ?? preview;
  const expId = useId();
  const big = (preview.accepted?.operations ?? 0) >= 1000 || (preview.accepted?.initialRecords ?? 0) >= 1000;

  return (
    <div className="cdc-l5-lab" data-testid="lab-view" data-reduced={reducedMotion ? 'true' : undefined}>
      <header className="cdc-l5-block">
        <h3>Laboratorio experimental</h3>
        <p className="cdc-l5-note">Elija los parámetros, registre qué espera que ocurra y ejecute. El motor corre en el navegador sobre un guion generado con su semilla; el resultado se compara con un oráculo independiente. Sin IA.</p>
        {locked && <p className="cdc-l5-note" data-testid="lab-active-note" role="note">Experimento activo: los resultados del laboratorio son visibles aunque la evaluación esté bloqueada, porque son la evidencia de lo que usted mismo configuró. Lo que sigue oculto son la conclusión y las respuestas del capítulo.</p>}
        <div className="cdc-l5-row" role="group" aria-label="Escenarios predefinidos">
          {LAB_PRESETS.map((p) => <button key={p.id} type="button" className="cdc-l5-btn" disabled={hypothesis !== null} title={p.description} onClick={() => preset(p.id)} data-testid={`lab-preset-${p.id}`}>{p.label}</button>)}
          <button type="button" className="cdc-l5-btn" onClick={reset} data-testid="lab-reset">Nuevo experimento</button>
        </div>
        <div className="cdc-l5-field cdc-l5-exp">
          <label className="cdc-l5-inline" htmlFor={expId}>
            <input id={expId} type="checkbox" checked={experimental} disabled={hypothesis !== null} onChange={(e) => setExperimental(e.target.checked)} data-testid="lab-experimental" />
            Volumen experimental (hasta {fmtInt(LAB_VOLUME_EXPERIMENTAL)})
          </label>
          <small>Volumen ofrecido: hasta {fmtInt(LAB_VOLUME_OFFERED)} operaciones y registros iniciales (volumen oficial, medido en la interfaz de producción). Los {fmtInt(LAB_VOLUME_EXPERIMENTAL)} del motor se ofrecen como experimentales y rotulados: pueden bloquear la página alrededor de 1 s.</small>
        </div>
        {shown.experimentalVolume && <p className="cdc-l5-badge" data-testid="lab-experimental-badge">Experimental: volumen superior a {fmtInt(LAB_VOLUME_OFFERED)}</p>}
        {hypothesis !== null && <p className="cdc-l5-note" data-testid="lab-frozen">Parámetros congelados por la hipótesis registrada.</p>}
      </header>

      <ParamForm locked={hypothesis !== null} preview={preview} />
      {shown.status === 'rejected' && <ul className="cdc-l5-errors" data-testid="lab-rejected">{shown.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      {shown.warnings.length > 0 && <ul className="cdc-l5-warnings" data-testid="lab-warnings">{shown.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}
      <Section id="lab-values" title="Solicitado, aceptado, efectivo y medido"><ValuesTable res={shown} outcome={outcome} /></Section>
      <HypothesisBox />

      <div className="cdc-l5-row">
        <button type="button" className="cdc-l5-btn primary" disabled={hypothesis === null || outcome !== null || running} onClick={run} aria-describedby="lab-run-note" data-testid="lab-run">{running ? 'Ejecutando…' : 'Ejecutar experimento'}</button>
        <span id="lab-run-note" className="cdc-l5-note">{hypothesis === null ? 'Registre una hipótesis para poder ejecutar.' : big ? 'Con este volumen la ejecución puede tardar varios segundos.' : 'Ejecuta el motor sobre los datos generados.'}</span>
      </div>
      <p role="status" aria-live="polite" className="cdc-l5-status" data-testid="lab-status">{running ? 'Ejecutando el experimento' : error ? error : outcome ? 'Experimento ejecutado' : ''}</p>

      {outcome && (
        <>
          <Section id="lab-profile-block" title="Guion generado (medido)"><Profile o={outcome} /></Section>
          <Section id="lab-recon-block" title="Reconciliación contra el oráculo"><Recon o={outcome} /></Section>
          <Section id="lab-metrics-block" title="Métricas del experimento"><Metrics o={outcome} /></Section>
          <Section id="lab-comparison-block" title="Hipótesis frente al resultado"><Comparison /></Section>
        </>
      )}

      <Section id="lab-reference" title="Caso de referencia (reproducible con los controles)">
        <p className="cdc-l5-note">Los controles de reproducción recorren el guion base con CDC correcto, un caso conocido para entender la reconciliación antes de experimentar. No es el experimento de esta vista.</p>
      </Section>
      {/* Fuera de la sección para que la narrativa del caso de referencia quede fija al pie del laboratorio en alturas bajas (R3-03). */}
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </div>
  );
}

export const lab16View: StageViewDef = {
  id: 'lab', label: 'Laboratorio', hint: 'Laboratorio experimental: parámetros D.14, hipótesis previa, ejecución diferida y comparación con métricas y oráculo', Component: LabView,
};

