import { useMemo } from 'react';
import { evidenceLabel, evidenceValueText, INCIDENTS, LAB_CAPACITY, LAB_DEFAULTS, LAB_REJECT_MS, LAB_STAGES, LAB_WARN_MS, resolveLabParams, type HypothesisMetric, type Json, type LabHypothesis, type LabParams } from '../../domain';
import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { HYPOTHESIS_EXPECT_LABEL, HYPOTHESIS_METRIC_LABEL, LAB_STAGE_LABEL } from '../../integration/scenarios-e16';
import { isIncidentVariant } from '../../state/lab';
import { asNum, asObject, asText } from '../../state/runs';
import { useWll } from '../../state/store';
import type { WllView } from '../../state/view';
import { Masked, VerdictBadge } from '../bits';
import type { StageViewProps } from '../views/types';

/** Rótulo y unidad de cada parámetro del laboratorio (los mismos nombres que `LabParams`). */
export const PARAM_LABEL: Readonly<Record<string, string>> = {
  profile: 'Perfil', records: 'Registros', files: 'Archivos', distribution: 'Distribución', format: 'Formato de archivo', partitioning: 'Particionamiento', targetFileBytes: 'Tamaño objetivo (bytes SIMULADOS)',
  columns: 'Columnas de la consulta', selectivity: 'Selectividad (%)', statistics: 'Estadísticas', partitionPruning: 'Poda de particiones', projectionPruning: 'Poda de proyección', dataSkipping: 'Descarte por estadísticas',
  predicatePushdown: 'Delegación del filtro (pushdown)', writeStrategy: 'Estrategia de escritura', versions: 'Rondas de escritura', concurrentWriters: 'Escritores concurrentes', retentionKeepLast: 'Retención (versiones)',
  compaction: 'Compactación', computeUnits: 'Unidades de cómputo', storagePricePct: 'Precio de almacenado (%)', readPricePct: 'Precio de lectura (%)', computePricePct: 'Precio de cómputo (%)', incidents: 'Incidentes', seed: 'Semilla',
};
const PROFILE_OPTIONS = [['lakehouse', 'Lakehouse'], ['lake', 'Lake'], ['warehouse', 'Warehouse']] as const;
const SELECTS: Readonly<Record<string, readonly (readonly [string, string])[]>> = {
  profile: PROFILE_OPTIONS,
  distribution: [['uniform', 'uniforme'], ['skewed', 'sesgada']],
  format: [['parquet', 'Parquet'], ['csv', 'CSV'], ['json', 'JSON'], ['avro', 'Avro']],
  partitioning: [['none', 'sin partición'], ['mes', 'por mes'], ['ciudad', 'por ciudad']],
  statistics: [['complete', 'completas'], ['absent', 'ausentes'], ['incomplete', 'incompletas'], ['stale', 'desactualizadas']],
  writeStrategy: [['append', 'añadir (append)'], ['cow', 'Copy-on-Write'], ['mor', 'Merge-on-Read']],
};
const NUMBERS: readonly (readonly [string, number, number])[] = [
  ['records', 1, 10000], ['files', 1, 500], ['targetFileBytes', 100, 10000000], ['columns', 1, 4], ['selectivity', 1, 100], ['versions', 0, 20], ['concurrentWriters', 1, 4],
  ['computeUnits', 1, 4], ['storagePricePct', 10, 1000], ['readPricePct', 10, 1000], ['computePricePct', 10, 1000], ['seed', 0, 4294967295],
];
const BOOLEANS = ['partitionPruning', 'projectionPruning', 'dataSkipping', 'predicatePushdown', 'compaction'] as const;
const HYP_METRICS = Object.keys(HYPOTHESIS_METRIC_LABEL) as HypothesisMetric[];
const HYP_EXPECTS: readonly LabHypothesis['expect'][] = ['lower', 'higher', 'equal'];

const OUTCOME_TEXT: Readonly<Record<string, string>> = {
  converges: '✓ converge: el sistema vuelve a un estado correcto',
  unavailable: '? sigue «no disponible» con su motivo (no se inventa un resultado)',
  'external-recovery-required': '✕ requiere recuperación externa: dentro del sistema no hay copia',
};

/** Texto de un valor de parámetro (null = sin valor; booleanos en palabras; números con separador de miles salvo la semilla). */
export function paramText(key: string, v: Json | undefined): string {
  if (v === undefined) return '—';
  if (v === null) return key === 'retentionKeepLast' ? 'sin retención' : 'ninguno';
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (typeof v === 'number') return key === 'seed' ? String(v) : fmtInt(v);
  if (Array.isArray(v)) return v.length === 0 ? 'ninguno' : v.join(', ');
  const opt = SELECTS[key]?.find((o) => o[0] === v);
  return opt ? opt[1] : String(v);
}

const labState = (view: WllView) => asObject(view.focus.state.metadata['lab']);
const labAnalytic = (view: WllView) => asObject(view.focus.state.analytic['lab']);
const ms = (n: number | null): string => (n === null ? NOT_AVAILABLE : `${fmtInt(n)} ms`);

/* ───────────── Formulario ───────────── */

function Form({ view }: { view: WllView }) {
  const draft = useWll((s) => s.labDraft);
  const running = useWll((s) => s.labRunning);
  const setDraft = useWll((s) => s.setLabDraft);
  const run = useWll((s) => s.runLab);
  const reset = useWll((s) => s.resetLab);
  const val = (k: string): unknown => (Object.hasOwn(draft.params, k) ? draft.params[k] : (LAB_DEFAULTS as unknown as Record<string, unknown>)[k]);
  const hyp = draft.hypothesis;
  return (
    <section className="wll-lab-form" aria-label="Parámetros del laboratorio" data-testid="lab-form-section">
      <h4>Parámetros solicitados</h4>
      <p className="muted wll-lab-note">Escribir aquí NO ejecuta nada: el experimento se calcula solo al pulsar «Ejecutar».</p>
      <form className="wll-lab-grid" onSubmit={(e) => { e.preventDefault(); void run(); }} aria-label="Formulario del laboratorio" data-testid="lab-form">
        {Object.keys(SELECTS).map((k) => (
          <label key={k}><span>{PARAM_LABEL[k]}</span>
            <select value={String(val(k))} onChange={(e) => setDraft({ params: { [k]: e.target.value } })} data-testid={`lab-param-${k}`}>
              {SELECTS[k].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
        ))}
        {NUMBERS.map(([k]) => (
          <label key={k}><span>{PARAM_LABEL[k]}</span>
            <input type="number" inputMode="numeric" value={val(k) === undefined || val(k) === null ? '' : String(val(k))} data-testid={`lab-param-${k}`}
              onChange={(e) => setDraft({ params: { [k]: e.target.value === '' ? undefined : Number(e.target.value) } })} />
          </label>
        ))}
        <label><span>{PARAM_LABEL.retentionKeepLast}</span>
          <input type="number" inputMode="numeric" placeholder="sin retención" value={val('retentionKeepLast') === null || val('retentionKeepLast') === undefined ? '' : String(val('retentionKeepLast'))} data-testid="lab-param-retentionKeepLast"
            onChange={(e) => setDraft({ params: { retentionKeepLast: e.target.value === '' ? null : Number(e.target.value) } })} />
        </label>
        <label><span>{PARAM_LABEL.incidents} (identificadores 1–18, separados por coma; el laboratorio NO los aplica: se descartan con un ajuste visible)</span>
          <input type="text" value={Array.isArray(val('incidents')) ? (val('incidents') as number[]).join(', ') : ''} data-testid="lab-param-incidents"
            onChange={(e) => setDraft({ params: { incidents: e.target.value.split(',').map((x) => x.trim()).filter(Boolean).map(Number) } })} />
        </label>
        <fieldset className="wll-lab-checks"><legend>Optimizaciones y compactación</legend>
          {BOOLEANS.map((k) => (
            <label key={k} className="wll-lab-check"><input type="checkbox" checked={val(k) === true} onChange={(e) => setDraft({ params: { [k]: e.target.checked } })} data-testid={`lab-param-${k}`} /> <span>{PARAM_LABEL[k]}</span></label>
          ))}
        </fieldset>
        <fieldset className="wll-lab-hyp"><legend>Hipótesis (se registra antes de ejecutar)</legend>
          <label className="wll-lab-check"><input type="checkbox" checked={hyp !== null} data-testid="lab-hyp-on"
            onChange={(e) => setDraft({ hypothesis: e.target.checked ? { metric: 'filesOpened', expect: 'lower' } : null })} /> <span>Registrar una hipótesis</span></label>
          {hyp ? (
            <>
              <label><span>Con las optimizaciones, esta métrica…</span>
                <select value={hyp.metric} onChange={(e) => setDraft({ hypothesis: { ...hyp, metric: e.target.value as HypothesisMetric } })} data-testid="lab-hyp-metric">
                  {HYP_METRICS.map((m) => <option key={m} value={m}>{HYPOTHESIS_METRIC_LABEL[m]}</option>)}
                </select>
              </label>
              <label><span>…será, frente a la ejecución sin optimizaciones</span>
                <select value={hyp.expect} onChange={(e) => setDraft({ hypothesis: { ...hyp, expect: e.target.value as LabHypothesis['expect'] } })} data-testid="lab-hyp-expect">
                  {HYP_EXPECTS.map((x) => <option key={x} value={x}>{HYPOTHESIS_EXPECT_LABEL[x]}</option>)}
                </select>
              </label>
            </>
          ) : null}
        </fieldset>
        <div className="wll-lab-actions">
          <button type="submit" className="btn" disabled={running} data-testid="lab-run" aria-describedby="lab-run-hint">Ejecutar</button>
          <button type="button" className="btn" onClick={() => reset()} disabled={running} data-testid="lab-reset">Restablecer</button>
          <span id="lab-run-hint" className="muted wll-lab-note">Nada se calcula hasta pulsar «Ejecutar».</span>
        </div>
      </form>
      {running ? <p role="status" className="wll-lab-running" data-testid="lab-running"><b aria-hidden="true">⏳</b> Ejecutando… el cálculo ocurre en el navegador y está acotado por el límite declarado.</p> : null}
      <span hidden data-testid="lab-variant-sink">{view.chapter.id}</span>
    </section>
  );
}

/* ───────────── Secciones de resultados ───────────── */

function Capacity({ hidden }: { hidden: ReadonlySet<string> }) {
  return (
    <section aria-label="Capacidad del laboratorio" data-testid="lab-capacity" className="wll-lab-capacity">
      {hidden.has('lab:capacity') ? <Masked what="Capacidad" /> : (
        <p><b>Capacidad oficial:</b> hasta <span data-testid="lab-capacity-official" data-value={LAB_CAPACITY.official}>{fmtInt(LAB_CAPACITY.official)}</span> registros.{' '}
          <b>Experimental:</b> hasta <span data-testid="lab-capacity-experimental" data-value={LAB_CAPACITY.experimental}>{fmtInt(LAB_CAPACITY.experimental)}</span> registros (el cálculo ocurre en el navegador y puede tardar).{' '}
          <span className="muted">Aviso desde {fmtInt(LAB_WARN_MS)} ms estimados de CPU; rechazo desde {fmtInt(LAB_REJECT_MS)} ms. Los bytes y los tiempos de la consulta son SIMULADOS.</span></p>
      )}
    </section>
  );
}

function Flow({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const lab = labState(view);
  const requested = asObject(lab['requested']);
  const accepted = asObject(lab['accepted']);
  const effective = asObject(lab['effective']);
  const adjustments = (Array.isArray(lab['adjustments']) ? lab['adjustments'] : []).map(asObject);
  const resolved = lab['phase'] === 'resolved';
  const keys = [...new Set([...Object.keys(requested), ...adjustments.map((a) => asText(a['param']))])].filter(Boolean);
  const reasons = (Array.isArray(lab['reasons']) ? lab['reasons'] : []).map(asText);
  return (
    <section aria-label="Solicitado, aceptado y efectivo" data-testid="lab-flow">
      <h4>Solicitado → aceptado → efectivo</h4>
      {hidden.has('lab:flow') ? <Masked /> : view.position === 0 ? <p className="muted">Todavía no hay una ejecución: avance un paso.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Flujo de parámetros (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Parámetro</th><th scope="col">Solicitado</th><th scope="col">Aceptado</th><th scope="col">Efectivo</th><th scope="col">Motivo del ajuste</th></tr></thead>
            <tbody>
              {keys.length === 0 ? <tr><td colSpan={5} className="muted">No se solicitó ningún valor: se usan los valores por defecto.</td></tr> : keys.map((k) => {
                const why = adjustments.filter((a) => asText(a['param']) === k);
                return (
                  <tr key={k} data-testid={`lab-flow-row-${k}`}>
                    <th scope="row">{PARAM_LABEL[k] ?? k}</th>
                    <td data-testid={`lab-req-${k}`}>{paramText(k, requested[k])}</td>
                    <td data-testid={`lab-acc-${k}`}>{resolved && lab['status'] !== 'rejected' ? paramText(k, accepted[k]) : resolved ? '—' : 'pendiente'}</td>
                    <td data-testid={`lab-eff-${k}`}>{resolved && lab['status'] !== 'rejected' ? paramText(k, effective[k]) : resolved ? '—' : 'pendiente'}</td>
                    <td data-testid={`lab-reason-${k}`}>{why.length === 0 ? '—' : why.map((a, i) => <span key={i} className="wll-lab-reason">{asText(a['stage']) === 'accepted' ? 'al aceptar' : 'al hacerlo coherente'}: {asText(a['reason'])}{i < why.length - 1 ? ' · ' : ''}</span>)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!hidden.has('lab:flow') && resolved && reasons.length > 0 ? <ul className="wll-lab-reasons" data-testid="lab-reasons">{reasons.map((r, i) => <li key={i}><b aria-hidden="true">✕</b> {r}</li>)}</ul> : null}
    </section>
  );
}

function Estimate({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const draft = useWll((s) => s.labDraft);
  const lab = labState(view);
  const est = asObject(lab['estimate']);
  const resolved = lab['phase'] === 'resolved';
  const rejected = lab['status'] === 'rejected';
  const effectiveMs = asNum(est['effectiveMs']);
  const warn = est['warn'] === true;
  const state = rejected ? 'rejected' : warn ? 'warn' : resolved ? 'ok' : 'pending';
  // Estimación del borrador (la de la tabla de abajo es la de la ejecución mostrada).
  const preview = useMemo(() => resolveLabParams(draft.params), [draft.params]);
  const previewMs = preview.cost ? preview.cost.effective.ms : null;
  const previewState = preview.status === 'rejected' ? 'rejected' : preview.cost?.warn ? 'warn' : 'ok';
  // R3-07: si el motor ajustó el borrador, la vista previa lo dice (solicitado → aceptado → efectivo con motivo).
  const previewAdjustments = preview.status === 'rejected' ? [] : preview.adjustments;
  const glyph = (s: string): string => (s === 'rejected' ? '✕ rechazo' : s === 'warn' ? '⚠ aviso' : s === 'ok' ? '✓ dentro del límite' : '… pendiente');
  return (
    <section aria-label="Estimación previa" data-testid="lab-estimate">
      <h4>Estimación previa (CPU del cálculo)</h4>
      {hidden.has('lab:estimate') ? <Masked /> : (
        <dl className="wll-kv">
          <div><dt>Ejecución mostrada</dt><dd data-testid="lab-estimate-state" data-state={state}>{glyph(state)}{resolved && !rejected ? <> · <span data-testid="lab-estimate-ms" data-value={effectiveMs ?? undefined}>{ms(effectiveMs)}</span> estimados</> : null}</dd></div>
          <div><dt>Umbrales</dt><dd data-testid="lab-estimate-limits">aviso desde {fmtInt(LAB_WARN_MS)} ms · rechazo desde {fmtInt(LAB_REJECT_MS)} ms</dd></div>
          <div><dt>Borrador del formulario</dt><dd data-testid="lab-preview" data-state={previewState}>{glyph(previewState)}{previewMs !== null ? <> · <span data-testid="lab-preview-ms" data-value={previewMs}>{ms(previewMs)}</span> estimados</> : null}</dd></div>
        </dl>
      )}
      {!hidden.has('lab:estimate') && previewAdjustments.length > 0 ? (
        <ul className="wll-lab-reasons" data-testid="lab-preview-adjustments" aria-label="Ajustes del borrador">
          {previewAdjustments.map((a, i) => <li key={`${a.param}-${a.stage}-${i}`}><b aria-hidden="true">≈</b> {a.stage === 'accepted' ? 'aceptado' : 'efectivo'} · {PARAM_LABEL[a.param] ?? a.param}: se pidió {a.requested} y queda {String(a.value)}. {a.reason}</li>)}
        </ul>
      ) : null}
      <p className="muted" data-testid="lab-calibration">El límite de {fmtInt(LAB_REJECT_MS)} ms se calibró en esta máquina; el cálculo es síncrono (sin Web Workers) y bloquea la página mientras corre. Medido: en WebKit, el peor caso aceptado tarda cerca del 68 % del límite.</p>
      {!hidden.has('lab:estimate') && preview.status === 'rejected' ? <p className="wll-lab-reasons" data-testid="lab-preview-reason"><b aria-hidden="true">✕</b> {preview.reasons.join('; ')}</p> : null}
    </section>
  );
}

const MEASURED: readonly (readonly [string, string, boolean])[] = [
  ['filesCandidates', 'Archivos candidatos', false], ['filesOpened', 'Archivos abiertos', false], ['bytesSimulated', 'Bytes leídos (SIMULADOS)', true], ['rowsReturned', 'Filas devueltas', false],
  ['simulatedMs', 'Tiempo de la consulta (SIMULADO)', true], ['physicalFiles', 'Archivos físicos', false], ['smallFiles', 'Archivos pequeños', false], ['partitions', 'Particiones', false],
  ['commits', 'Commits', false], ['aborts', 'Abortos', false], ['conflicts', 'Conflictos', false], ['versionsRetained', 'Versiones retenidas', false], ['totalCostMilli', 'Costo ilustrativo (milli-uc)', true],
];

function Result({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const lab = labAnalytic(view);
  const measured = asObject(lab['measured']);
  const executed = lab['executed'] === true;
  const done = Object.keys(measured).length > 0;
  const effective = asObject(labState(view)['effective']);
  const reasonOf = (k: string): string => (k === 'simulatedMs' ? asText(measured['simulatedMsReason']) : k === 'totalCostMilli' ? asText(measured['costReason']) : k === 'versionsRetained' ? 'el perfil no versiona' : k === 'physicalFiles' ? 'no se pudo contar' : 'el valor no existe en este perfil');
  return (
    <section aria-label="Resultado frente al oráculo y métricas medidas" data-testid="lab-result">
      <h4>Resultado frente al oráculo y métricas medidas</h4>
      {hidden.has('lab:result') ? <Masked /> : lab['outcome'] === 'rejected' || lab['outcome'] === 'error' ? (
        <p className="wll-divergent" role="alert" data-testid="lab-not-executed"><b aria-hidden="true">✕</b> <b>No se ejecutó.</b> {asText(lab['reason'])}</p>
      ) : !executed || !done ? <p className="muted" data-testid="lab-result-pending">El experimento todavía no terminó: avance la reproducción o pulse «Ejecutar» (al terminar salta al final).</p> : (
        <>
          <p>Veredicto del oráculo independiente: <VerdictBadge kind={asText(measured['verdict'])} reason={asText(measured['verdictReason']) || null} testId="lab-verdict" /></p>
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Métricas medidas (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Métrica</th><th scope="col">Valor</th></tr></thead>
              <tbody>
                {MEASURED.map(([k, label]) => {
                  const v = measured[k];
                  const n = typeof v === 'number' ? v : null;
                  return (
                    <tr key={k} data-testid={`lab-m-${k}`} data-value={n ?? undefined} data-available={n !== null}>
                      <th scope="row">{label}</th>
                      <td className="num">{n === null ? <>{NOT_AVAILABLE} <small className="muted">({reasonOf(k)})</small></> : fmtInt(n)}</td>
                    </tr>
                  );
                })}
                <tr data-testid="lab-m-seed" data-value={asNum(effective['seed']) ?? undefined}><th scope="row">Semilla (misma semilla, mismos datos)</th><td className="num">{paramText('seed', effective['seed'])}</td></tr>
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function Hypothesis({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const h = asObject(view.focus.state.analytic['hypothesis']);
  const has = Object.keys(h).length > 0;
  const holds = h['holds'];
  const word = holds === true ? '✓ confirmada' : holds === false ? '✕ refutada' : '? no evaluable';
  return (
    <section aria-label="Hipótesis" data-testid="lab-hypothesis">
      <h4>Hipótesis</h4>
      {hidden.has('lab:hypothesis') ? <Masked /> : !has ? <p className="muted" data-testid="lab-hyp-none">No se registró ninguna hipótesis en esta ejecución.</p> : (
        <>
          <p data-testid="lab-hyp-registered">Registrada antes de ejecutar: con las optimizaciones, <b>{HYPOTHESIS_METRIC_LABEL[asText(h['metric']) as HypothesisMetric] ?? asText(h['metric'])}</b> será <b>{HYPOTHESIS_EXPECT_LABEL[asText(h['expect']) as LabHypothesis['expect']] ?? asText(h['expect'])}</b> que sin ellas.</p>
          {h['evaluated'] === true
            ? <p data-testid="lab-hyp-outcome" data-state={holds === true ? 'confirmed' : holds === false ? 'refuted' : 'unknown'}><b>{word}.</b> {asText(h['text'])}</p>
            : <p className="muted" data-testid="lab-hyp-pending">Todavía sin evaluar: se evalúa al final de la ejecución, con aritmética sobre dos ejecuciones reales.</p>}
        </>
      )}
    </section>
  );
}

function Stages({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const stages = asObject(labAnalytic(view)['stages']);
  return (
    <section aria-label="Etapas del experimento" data-testid="lab-stages">
      <h4>Etapas del experimento</h4>
      {hidden.has('lab:stages') ? <Masked /> : (
        <ol className="wll-chips">
          {LAB_STAGES.map((s) => {
            const done = Object.hasOwn(stages, s);
            return <li key={s} data-testid={`lab-stage-${s}`} data-done={done}>{done ? '✓' : '○'} {LAB_STAGE_LABEL[s]}</li>;
          })}
        </ol>
      )}
    </section>
  );
}

function LabPanel({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  return (
    <section className="wll-lab" aria-label="Laboratorio" data-testid="lab-workspace">
      <Capacity hidden={hidden} />
      {hidden.has('lab:form') ? <Masked what="Formulario" /> : <Form view={view} />}
      <Estimate view={view} hidden={hidden} />
      <Flow view={view} hidden={hidden} />
      <Stages view={view} hidden={hidden} />
      <Result view={view} hidden={hidden} />
      <Hypothesis view={view} hidden={hidden} />
    </section>
  );
}

/* ───────────── Incidentes ───────────── */

function Checks({ checks }: { checks: readonly Json[] }) {
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Evidencia observada (tabla desplazable)">
      <table className="wll-table">
        <thead><tr><th scope="col">Evidencia</th><th scope="col">Lo que debe observarse</th><th scope="col">Observado</th><th scope="col">¿Se cumple?</th></tr></thead>
        <tbody>
          {checks.map(asObject).map((c) => (
            <tr key={asText(c['key'])} data-testid={`inc-check-${asText(c['key'])}`} data-holds={c['holds'] === true}>
              <th scope="row">{evidenceLabel(asText(c['key']))}</th><td>{asText(c['expectation'])}</td>
              <td className="num" data-testid={`inc-value-${asText(c['key'])}`}>{c['value'] === null || c['value'] === undefined ? NOT_AVAILABLE : typeof c['value'] === 'number' ? fmtInt(c['value']) : typeof c['value'] === 'boolean' ? (c['value'] ? 'sí' : 'no') : evidenceValueText(asText(c['value']))}</td>
              <td>{c['holds'] === true ? '✓ sí' : '✕ no'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function IncidentPanel({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const id = useWll((s) => s.lab.incidentId);
  const setIncident = useWll((s) => s.setIncident);
  const inc = asObject(view.focus.state.metadata['incident']);
  const an = asObject(view.focus.state.analytic['incident']);
  const act = asObject(an['activation']);
  const rec = asObject(an['recovery']);
  const activation = asObject(inc['activation']);
  const recovery = asObject(inc['recovery']);
  const checks = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? v : []);
  const outcome = asText(rec['observedOutcome']);
  return (
    <section className="wll-lab" aria-label="Incidentes" data-testid="incident-workspace">
      <label className="wll-lab-select"><span>Incidente</span>
        <select value={id} onChange={(e) => setIncident(Number(e.target.value))} data-testid="incident-select" aria-label="Incidente a ejecutar">
          {INCIDENTS.map((i) => <option key={i.id} value={i.id}>{i.id}. {i.title}</option>)}
        </select>
      </label>
      <section aria-label="Definición del incidente" data-testid="inc-catalog">
        <h4>Definición</h4>
        {hidden.has('inc:catalog') ? <Masked /> : view.position === 0 ? <p className="muted">Avance un paso para presentar el incidente.</p> : (
          <dl className="wll-kv">
            <div><dt>Incidente</dt><dd data-testid="inc-title">{asText(inc['id'])}. {asText(inc['title'])}</dd></div>
            <div><dt>Precondiciones</dt><dd>{asText(inc['preconditions'])}</dd></div>
            <div><dt>Causa</dt><dd>{asText(inc['cause'])}</dd></div>
            {Object.keys(activation).length > 0 ? <div><dt>Activación (configuración)</dt><dd className="mono" data-testid="inc-activation">{asText(activation['summary'])}</dd></div> : null}
          </dl>
        )}
      </section>
      <section aria-label="Evidencia observada" data-testid="inc-evidence">
        <h4>Evidencia observada e impacto</h4>
        {hidden.has('inc:evidence') ? <Masked /> : Object.keys(act).length === 0 ? <p className="muted">Todavía no se activó el incidente.</p> : (
          <>
            <Checks checks={checks(act['checks'])} />
            {inc['impact'] !== undefined ? <dl className="wll-kv"><div><dt>Impacto</dt><dd data-testid="inc-impact">{asText(inc['impact'])}</dd></div><div><dt>Si nadie interviene</dt><dd>{asText(inc['outcome'])}</dd></div></dl> : null}
          </>
        )}
      </section>
      <section aria-label="Recuperación" data-testid="inc-recovery">
        <h4>Recuperación y su resultado</h4>
        {hidden.has('inc:recovery') ? <Masked /> : Object.keys(recovery).length === 0 ? <p className="muted">Todavía no se ejecutó la recuperación.</p> : (
          <>
            <dl className="wll-kv"><div><dt>Recuperación (configuración)</dt><dd className="mono" data-testid="inc-recovery-config">{asText(recovery['summary'])}</dd></div></dl>
            {Object.keys(rec).length > 0 ? (
              <>
                <Checks checks={checks(rec['checks'])} />
                <p data-testid="inc-outcome" data-outcome={outcome}><b>Resultado observado:</b> {OUTCOME_TEXT[outcome] ?? outcome}. <span className="muted">Declarado: <code>{evidenceValueText(asText(rec['declaredOutcome']))}</code> · {rec['consistent'] === true ? '✓ coincide con lo observado' : '✕ no coincide'}.</span></p>
                <p className="muted" data-testid="inc-limits">{asText(rec['limits'])}</p>
              </>
            ) : null}
          </>
        )}
      </section>
    </section>
  );
}

/** Espacio de trabajo del capítulo 16 (experiencia `lab`): el formulario y los resultados del laboratorio, o el selector de incidentes. */
export function LabWorkspace({ view, hidden }: StageViewProps) {
  return isIncidentVariant(view.variant) ? <IncidentPanel view={view} hidden={hidden} /> : <LabPanel view={view} hidden={hidden} />;
}

export type { LabParams };
