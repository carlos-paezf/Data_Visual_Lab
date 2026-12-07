import { interpretIndicator, STATE_GLYPH, STATE_LABEL } from '../../content/explain';
import { DIMENSION_LABEL, pct } from '../../domain/metrics';
import { ruleById } from '../../domain/rules';
import type { DqView } from '../../state/view';


const NON_EVALUABLE = ['UNKNOWN', 'NOT_APPLICABLE', 'ERROR', 'NOT_EVALUATED'] as const;

/**
 * Indicadores por regla (definición, numerador, denominador, resultado, cobertura, no evaluables por estado y umbral)
 * y resumen del dataset con unidades separadas. Con el candado de evaluación los resultados (y su lectura) son
 * respuestas y se omiten; las definiciones y el umbral de cada control siguen visibles.
 */
export function IndicatorsView({ view, locked }: { view: DqView; locked: boolean }) {
  const s = view.summary;
  const unique = view.indicators.find((i) => i.duplicates);
  return (
    <div className="indicators-view" data-testid="indicators-view">
      {locked && <p className="locked" data-testid="indicators-locked">Los resultados de los indicadores y del resumen se ocultan durante la evaluación. Quedan visibles las definiciones y los umbrales.</p>}
      <table className="mini ind" data-testid="indicator-table">
        <caption>Indicadores por regla en el paso {view.position} de {view.steps}</caption>
        <thead>
          <tr>
            <th scope="col">Control</th>
            {!locked && <><th scope="col">Cumplen / evaluables</th><th scope="col">Resultado</th><th scope="col">Cobertura</th><th scope="col">No evaluables</th></>}
            <th scope="col">Umbral</th>
          </tr>
        </thead>
        <tbody>
          {view.indicators.map((i) => (
            <tr key={i.ruleId} data-rule={i.ruleId}>
              <th scope="row">{i.ruleId} · {i.label}<small>{DIMENSION_LABEL[i.dimension]}. {i.definition}</small>{!locked && <small className="reading">{interpretIndicator(i)}</small>}</th>
              {!locked && (
                <>
                  <td data-testid={`ind-ratio-${i.ruleId}`}>{i.counts.NOT_EVALUATED === i.total ? '—' : `${i.numerator} / ${i.denominator}`}</td>
                  <td data-testid={`ind-value-${i.ruleId}`}><b>{i.counts.NOT_EVALUATED === i.total ? 'sin evaluar' : pct(i.value)}</b>
                    {i.meetsThreshold !== null && <small>{i.meetsThreshold ? '✓ alcanza el umbral' : '✕ no alcanza el umbral'}</small>}</td>
                  <td data-testid={`ind-coverage-${i.ruleId}`}>{i.counts.NOT_EVALUATED === i.total ? '—' : pct(i.coverage)}</td>
                  <td>{NON_EVALUABLE.filter((st) => i.counts[st] > 0 && !(st === 'NOT_EVALUATED' && i.counts.NOT_EVALUATED === i.total)).map((st) => `${STATE_GLYPH[st]} ${i.counts[st]} ${STATE_LABEL[st]}`).join(' · ') || 'ninguno'}</td>
                </>
              )}
              <td>{pct(i.threshold)}{ruleById(i.ruleId)?.blocking ? <small>bloqueante</small> : null}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {!locked && (
        <section className="summary" aria-label="Resumen del dataset" data-testid="summary">
          <h3>Resumen del dataset</h3>
          <p className="muted">Cada cifra tiene su propia unidad: no se pueden sumar ni sustituir entre sí.</p>
          <dl className="facts">
            <div><dt>Registros evaluados</dt><dd data-testid="sum-records">{s.records}</dd></div>
            <div><dt>Celdas (registro × regla)</dt><dd data-testid="sum-cells">{s.evaluated} de {s.cells}</dd></div>
            <div><dt>Incidencias (celdas ✕)</dt><dd data-testid="sum-incidents">{s.incidents}</dd></div>
            <div><dt>Registros afectados</dt><dd data-testid="sum-affected">{s.affected} <small>({pct(s.affectedShare)})</small></dd></div>
            <div><dt>Sin incumplimientos detectados</dt><dd data-testid="sum-clean">{s.clean}</dd></div>
            <div><dt>Con algún resultado desconocido</dt><dd data-testid="sum-unknown">{s.withUnknown}</dd></div>
            <div><dt>Incidencias en reglas bloqueantes</dt><dd data-testid="sum-blocking">{s.blocking}</dd></div>
            {unique?.duplicates && (
              <>
                <div><dt>Grupos duplicados</dt><dd data-testid="sum-groups">{unique.duplicates.groups}</dd></div>
                <div><dt>Registros en grupos duplicados</dt><dd data-testid="sum-ingroups">{unique.duplicates.inGroups}</dd></div>
                <div><dt>Duplicados excedentes</dt><dd data-testid="sum-excess">{unique.duplicates.excess}</dd></div>
              </>
            )}
          </dl>
          <p className="muted note">Sin incumplimientos detectados no significa correcto: solo que ninguna regla encontró un fallo. Con al menos una incidencia en una regla bloqueante el dataset no puede declararse apto, sea cual sea el porcentaje de las demás.</p>
        </section>
      )}
    </div>
  );
}
