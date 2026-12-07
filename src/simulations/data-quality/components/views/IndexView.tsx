import { DIMENSION_LABEL, pct } from '../../domain/metrics';
import { fitness, PURPOSES, qualityIndex, type MissingPolicy } from '../../domain/qindex';
import { DIMENSIONS } from '../../domain/types';
import { useDq } from '../../state/store';
import { useMode } from '../../state/view';
import { NumberField } from '../NumberField';
import type { ViewProps } from '../ViewArea';

const POLICY_LABEL: Record<MissingPolicy, string> = {
  renormalize: 'Excluir y repartir pesos (parcial)',
  zero: 'Contar como 0',
  block: 'No calcular el índice',
};
const STATUS_LABEL = { complete: 'Completo', 'partial-renormalized': 'Parcial (pesos repartidos)', 'partial-zero': 'Parcial (sin evidencia = 0)', 'not-calculable': 'No calculable' } as const;

/** Controles del Laboratorio: pesos, umbrales, cobertura mínima, política sin evidencia y bloqueantes. Todo se sanea en el almacén. */
function IndexLab() {
  const cfg = useDq((s) => s.indexConfig);
  const setIndex = useDq((s) => s.setIndex);
  return (
    <fieldset className="index-lab" data-testid="index-lab">
      <legend>Laboratorio del índice</legend>
      <div className="lab-weights">
        {DIMENSIONS.map((d) => (
          <label key={d}>{DIMENSION_LABEL[d]}
            <NumberField label={`Peso de ${DIMENSION_LABEL[d]}`} value={cfg.weights[d] ?? 0} min={0} max={100} step={1} testId={`lab-weight-${d}`} integer
              onCommit={(v) => setIndex({ weights: { [d]: v } })} />
          </label>
        ))}
      </div>
      <div className="lab-rest">
        <label>Cobertura mínima (%)
          <NumberField label="Cobertura mínima en porcentaje" value={Math.round(cfg.minCoverage * 100)} min={0} max={100} step={5} testId="lab-mincoverage" integer onCommit={(v) => setIndex({ minCoverage: v / 100 })} />
        </label>
        <label>Índice mínimo (%)
          <NumberField label="Índice mínimo en porcentaje" value={Math.round(cfg.globalThreshold * 100)} min={0} max={100} step={5} testId="lab-global" integer onCommit={(v) => setIndex({ globalThreshold: v / 100 })} />
        </label>
        <label>Sin evidencia
          <select value={cfg.missing} onChange={(e) => setIndex({ missing: e.target.value as MissingPolicy })} data-testid="lab-missing">
            {(Object.keys(POLICY_LABEL) as MissingPolicy[]).map((m) => <option key={m} value={m}>{POLICY_LABEL[m]}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={cfg.useBlocking} onChange={(e) => setIndex({ useBlocking: e.target.checked })} data-testid="lab-blocking" /> Aplicar reglas bloqueantes</label>
      </div>
    </fieldset>
  );
}

/**
 * Índice de calidad ponderado y adecuación por propósito. Todo sale de `qualityIndex` y `fitness`; con el candado de
 * evaluación se ocultan el valor, el veredicto y los motivos (son la respuesta) y queda la configuración.
 */
const verdictClass = (v: string): string => (v === 'apto' ? 'ok' : v === 'no apto' ? 'bad' : 'warn');
const verdictGlyph = (v: string): string => (v === 'apto' ? '✓' : v === 'no apto' ? '✕' : '!');

export function IndexView({ view, locked }: ViewProps) {
  const cfg = useDq((s) => s.indexConfig);
  const mode = useMode().mode;
  const lab = mode === 'lab' && !locked;
  if (locked) {
    return (
      <div className="index-view" data-testid="index-view">
        <p className="verdict" data-testid="index-locked">Los resultados del índice y la adecuación por propósito se ocultan durante la evaluación.</p>
      </div>
    );
  }
  const result = qualityIndex(view.evaluation, cfg, view.n);
  return (
    <div className="index-view" data-testid="index-view">
      {lab
        ? <IndexLab />
        : <p className="lens-meta" data-testid="index-config">Política sin evidencia: <b>{POLICY_LABEL[cfg.missing]}</b> · cobertura mínima {pct(cfg.minCoverage)} · índice mínimo {pct(cfg.globalThreshold)} · reglas bloqueantes {cfg.useBlocking ? 'activas' : 'desactivadas'}. Cambie la configuración en el modo Laboratorio.</p>}
      <div className="index-head">
        <p className="index-value"><span className="muted">Índice</span> <b data-testid="index-value">{result.value === null ? 'no calculable' : pct(result.value)}</b></p>
        <p className="index-status" data-testid="index-status">{STATUS_LABEL[result.status]} · peso con evidencia {result.weightWithEvidence === null ? '—' : pct(result.weightWithEvidence)}</p>
        <p className={`index-verdict ${verdictClass(result.verdict)}`} data-testid="index-verdict"><i className="glyph" aria-hidden="true">{verdictGlyph(result.verdict)}</i> Veredicto del índice (sin propósito): <b>{result.verdict}</b></p>
      </div>
      <p className="lens-meta" data-testid="index-purpose-note">La adecuación depende del uso: el mismo índice puede servir para un propósito y no para otro (véase la tabla de propósitos).</p>
      <p className="formula" data-testid="index-formula"><code>{result.formula}</code></p>
      <table className="mini" data-testid="index-terms">
        <caption>Dimensiones del índice en este paso</caption>
        <thead><tr><th scope="col">Dimensión</th><th scope="col">Resultado</th><th scope="col">Cobertura</th><th scope="col">Peso</th><th scope="col">Peso efectivo</th><th scope="col">Evidencia</th><th scope="col">Umbral</th></tr></thead>
        <tbody>
          {result.terms.map((t) => (
            <tr key={t.dimension} data-testid={`index-term-${t.dimension}`}>
              <th scope="row">{t.label}</th><td>{pct(t.value)}</td><td>{pct(t.coverage)}</td><td>{t.weight}</td><td>{pct(t.effectiveWeight)}</td>
              <td>{t.evidence}</td><td>{t.threshold === null ? '—' : `${pct(t.threshold)} ${t.meetsThreshold ? '✓ cumple' : '✕ no cumple'}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {result.blockedBy.length > 0 && (
        <p className="verdict bad" data-testid="index-blocked">Reglas bloqueantes con incumplimientos: {result.blockedBy.map((b) => `${b.ruleId} (${b.failures})`).join(', ')}. Un índice alto no las compensa.</p>
      )}
      {result.inconclusive.length > 0 && (
        <p className="verdict warn" data-testid="index-inconclusive">Reglas bloqueantes sin evidencia suficiente: {result.inconclusive.map((x) => `${x.ruleId} (${x.reason})`).join(', ')}. No puede descartarse que fallen.</p>
      )}
      {result.reasons.length > 0 && <ul className="reasons" data-testid="index-reasons">{result.reasons.map((r) => <li key={r}>{r}</li>)}</ul>}
      <h3>Adecuación por propósito</h3>
      <table className="mini" data-testid="index-purposes">
        <caption>El mismo dataset frente a cinco propósitos</caption>
        <thead><tr><th scope="col">Propósito</th><th scope="col">Veredicto</th><th scope="col">Motivos</th></tr></thead>
        <tbody>
          {PURPOSES.map((p) => {
            const f = fitness(view.evaluation, p, view.n);
            return (
              <tr key={p.id} data-testid={`purpose-${p.id}`}>
                <th scope="row">{p.label}<small>{p.description}</small></th>
                <td className={`fit ${f.verdict === 'apto' ? 'ok' : f.verdict === 'no apto' ? 'bad' : 'warn'}`}><b>{f.verdict}</b></td>
                <td>{f.reasons.length ? f.reasons.join(' ') : 'Sin reservas.'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
