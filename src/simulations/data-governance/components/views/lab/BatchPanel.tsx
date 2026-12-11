import { useState } from 'react';
import { OUTCOME_LABEL } from '../../../content/format';
import { fmtInt } from '../../../content/format';
import { LAB_UI_CAPACITY, LAB_RANGE, contrastRuns, estimateCost, labFieldLabel, runLab, summarizeLab, validateLab, type Contrast, type LabSummary } from '../../../state/lab';
import { useLab } from '../../../state/labStore';
import { reasonLabel } from '../../../state/models/lab';
import { Masked } from '../../bits';
import { INCIDENT_CACHE_TTL } from '../../../domain';

interface BatchOut { readonly summary: LabSummary; readonly contrast: Contrast; readonly engineMs: number; readonly oracleMs: number; readonly events: number }

type FieldKey = 'seed' | 'dataSubjects' | 'requests' | 'rules' | 'cities' | 'salesPerSubjectMax' | 'k' | 'differencingWindow';
const NUMERIC: readonly { readonly key: Exclude<FieldKey, 'seed'>; readonly max?: number }[] = [
  { key: 'dataSubjects', max: LAB_UI_CAPACITY.dataSubjects }, { key: 'requests', max: LAB_UI_CAPACITY.requests }, { key: 'rules', max: LAB_UI_CAPACITY.rules },
  { key: 'cities' }, { key: 'salesPerSubjectMax' }, { key: 'k' }, { key: 'differencingWindow' },
];

const ALL_FIELDS: readonly { readonly key: FieldKey; readonly max?: number }[] = [{ key: 'seed' }, ...NUMERIC];
const numValue = (v: number): number | string => (Number.isNaN(v) ? '' : v);

/** Lote sintético: parámetros dentro de los límites, costo estimado antes de ejecutar y contraste con el oráculo. */
export function BatchPanel({ hidden }: { hidden: ReadonlySet<string> }) {
  const params = useLab((s) => s.params);
  const setParams = useLab((s) => s.setParams);
  const [out, setOut] = useState<BatchOut | null>(null);
  const [busy, setBusy] = useState(false);
  const valid = validateLab(params);
  // Error de cada campo (entero, rango del dominio y capacidad medida del formulario): marca el campo concreto con `aria-invalid`.
  const errors: Partial<Record<FieldKey, string>> = {};
  for (const f of ALL_FIELDS) {
    const own = validateLab({ [f.key]: params[f.key] });
    if (!own.ok) errors[f.key] = own.error;
    else if (f.max !== undefined && params[f.key] > f.max) errors[f.key] = `${labFieldLabel(f.key)}: la capacidad medida del formulario llega a ${f.max}`;
  }
  const invalid = Object.keys(errors).length > 0 || !valid.ok;
  // Sin estimación mientras haya un campo inválido: con un campo vacío (NaN) o fuera de rango la cifra no significa nada.
  const est = invalid ? null : estimateCost(params);
  const blocked = invalid || est === null || est.level === 'reject';
  const set = (key: string, value: number | boolean) => { setParams({ ...params, [key]: value } as typeof params); setOut(null); };
  const run = () => {
    if (!valid.ok || blocked) return;
    setBusy(true);
    // Se cede el hilo un instante para que «Ejecutando» se pinte antes del cálculo síncrono.
    setTimeout(() => {
      const r = runLab(valid.params);
      setOut({ summary: summarizeLab(r.engine, valid.params.rules), contrast: contrastRuns(r.engine, r.oracle), engineMs: r.engineMs, oracleMs: r.oracleMs, events: r.events });
      setBusy(false);
    }, 20);
  };
  return (
    <div className="lab-batch" data-testid="lab-batch">
      <form aria-label="Parámetros del lote" onSubmit={(e) => { e.preventDefault(); run(); }}>
        <div className="lab-grid">
          <label className="lab-field">{labFieldLabel('seed')}
            <input type="number" value={numValue(params.seed)} min={LAB_RANGE.seed[0]} max={LAB_RANGE.seed[1]} onChange={(e) => set('seed', e.target.valueAsNumber)}
              aria-invalid={errors.seed ? true : undefined} aria-describedby={errors.seed ? 'lab-err-seed' : undefined} data-testid="lab-seed" />
            {errors.seed && <span id="lab-err-seed" className="lab-error" data-testid="lab-err-seed">{errors.seed}</span>}
          </label>
          {NUMERIC.map((f) => (
            <label key={f.key} className="lab-field">{labFieldLabel(f.key)} <span className="muted">({LAB_RANGE[f.key][0]} a {f.max ?? LAB_RANGE[f.key][1]})</span>
              <input type="number" value={numValue(params[f.key])} min={LAB_RANGE[f.key][0]} max={f.max ?? LAB_RANGE[f.key][1]} onChange={(e) => set(f.key, e.target.valueAsNumber)}
                aria-invalid={errors[f.key] ? true : undefined} aria-describedby={errors[f.key] ? `lab-err-${f.key}` : undefined} data-testid={`lab-${f.key}`} />
              {errors[f.key] && <span id={`lab-err-${f.key}`} className="lab-error" data-testid={`lab-err-${f.key}`}>{errors[f.key]}</span>}
            </label>
          ))}
          <label className="lab-opt"><input type="checkbox" checked={params.differencing} onChange={(e) => set('differencing', e.target.checked)} data-testid="lab-differencing" /> {labFieldLabel('differencing')}</label>
          <label className="lab-opt"><input type="checkbox" checked={params.legalHold} onChange={(e) => set('legalHold', e.target.checked)} data-testid="lab-legalHold" /> {labFieldLabel('legalHold')}</label>
          <p className="muted lab-fixed">{labFieldLabel('pepCacheTtl')}: {INCIDENT_CACHE_TTL} (fijo en el dominio, no editable).</p>
        </div>
        {est === null
          ? <p className="lab-cost" data-testid="lab-cost" data-level="invalid" role="status"><b aria-hidden="true">✗</b> Sin estimación: corrija los campos marcados.</p>
          : (
            <p className="lab-cost" data-testid="lab-cost" data-level={est.level} role="status">
              <b aria-hidden="true">{est.level === 'ok' ? '✓' : est.level === 'warn' ? '!' : '✗'}</b> {est.message}
            </p>
          )}
        <button type="submit" className="btn" disabled={blocked || busy} data-testid="lab-batch-run">{busy ? 'Ejecutando…' : 'Ejecutar lote'}</button>
      </form>
      {out && (
        <div className="lab-batch-out" data-testid="lab-batch-out" role="status">
          {hidden.has('lab:batch') ? <Masked what="Resultado del lote" /> : (
            <>
              <p data-testid="lab-batch-contrast" data-diff={out.contrast.discrepancyCount}>
                {fmtInt(out.contrast.compared)} solicitudes: el motor y el oráculo coinciden en {fmtInt(out.contrast.agreeing)}; {out.contrast.discrepancyCount === 0 ? 'ninguna diferencia de contenido' : `${fmtInt(out.contrast.discrepancyCount)} diferencias de contenido (hallazgos)`}
                {out.contrast.orderOnlyCount > 0 ? ` y ${fmtInt(out.contrast.orderOnlyCount)} diferencias solo de orden de filas o columnas` : ''}.
              </p>
              <p>Resultados: {(['PERMIT', 'PERMIT+O', 'DENY'] as const).map((o) => `${OUTCOME_LABEL[o]} ${fmtInt(out.summary.byOutcome[o])}`).join(' · ')}. Grupos suprimidos: {fmtInt(out.summary.suppressedGroups)}. Registros de auditoría: {fmtInt(out.summary.auditRecords)} (cadena {out.summary.chainValid ? 'íntegra' : 'rota'}).</p>
              <p>Razones más frecuentes: {out.summary.topReasons.map((r) => `${reasonLabel(r.code)} (${fmtInt(r.count)})`).join('; ') || 'ninguna'}.</p>
              <p className="muted" data-testid="lab-timing">Medido aquí: motor {Math.round(out.engineMs)} ms, oráculo {Math.round(out.oracleMs)} ms (estimado {est?.ms ?? '—'} ms).</p>
              {out.contrast.discrepancies.length > 0 && <ul className="lab-list" data-testid="lab-batch-diffs">{out.contrast.discrepancies.map((d, i) => <li key={i}>{d.requestId} · {d.field} ({d.severity === 'order' ? 'solo orden' : 'contenido'})</li>)}</ul>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
