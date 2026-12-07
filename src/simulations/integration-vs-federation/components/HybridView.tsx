import { hybridNote } from '../content/conclusions';
import { fmt, fmtMoney, fmtMs } from '../content/format';
import { bestFor, HYBRID_CRITERIA, hybridOptions, type HybridOption } from '../state/govern';
import { useIvf } from '../state/store';

const dash = '—';
const avail = (o: HybridOption): string => (o.availability === null ? dash : `${o.availability.answers ? '✓ responde' : '✕ falla'}: ${o.availability.text}`);

/**
 * Capítulo 15: arquitecturas híbridas. Cada fila es una combinación (integración, federación, caché sobre federación,
 * materialización parcial o completa) con cifras que calcula el dominio; el criterio que elige la persona marca la opción con la
 * mejor cifra. No hay una recomendación universal: con otro criterio, otra opción. «—»: el simulador no evalúa esa cifra.
 */
export function HybridView({ hidden }: { hidden: ReadonlySet<string> }) {
  const criterion = useIvf((s) => s.hybridCriterion);
  const set = useIvf((s) => s.set);
  const options = hybridOptions();
  const best = new Set(bestFor(criterion, options));
  // La marca «mejor cifra» es la respuesta de la pregunta del capítulo: con el candado no se dibuja (ni el atributo data-best).
  const bestHidden = hidden.has('hybrid:best');
  const crit = HYBRID_CRITERIA.find((c) => c.id === criterion) ?? HYBRID_CRITERIA[0];
  return (
    <div className="hybrid operate" data-testid="hybrid-view" data-criterion={criterion}>
      <div className="join-controls" role="group" aria-label="Criterio de comparación">
        <div className="segmented" role="group" aria-label="Criterio">
          {HYBRID_CRITERIA.map((c) => (
            <button key={c.id} type="button" className={criterion === c.id ? 'on' : ''} aria-pressed={criterion === c.id} data-testid={`hyb-crit-${c.id}`} onClick={() => set({ hybridCriterion: c.id })}>{c.label}</button>
          ))}
        </div>
      </div>

      {!hidden.has('hybrid:table') && (
        <section className="pl-card wide" aria-label="Combinaciones" data-testid="hybrid-table-card">
          <h3>Combinaciones <small>cifras del dominio · cada fila usa la secuencia de consultas indicada</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="hybrid-table">
              <caption>Cada opción frente al criterio «{crit.label}»</caption>
              <thead>
                <tr>
                  <th scope="col">Opción</th><th scope="col">Consultas</th><th scope="col">Bytes de carga <small>(observado)</small></th><th scope="col">Bytes por consulta <small>(observado)</small></th>
                  <th scope="col">Consultas con datos viejos</th><th scope="col">Latencia por consulta <small>(estimado por el modelo, sin la carga)</small></th><th scope="col">Latencia de carga <small>(estimado por el modelo)</small></th><th scope="col">Costo <small>(supuesto, ilustrativo)</small></th>
                  <th scope="col">Con una fuente caída <small>(política de cada fila; no comparable)</small></th>{!bestHidden && <th scope="col">Según el criterio</th>}
                </tr>
              </thead>
              <tbody>
                {options.map((o) => {
                  const isBest = best.has(o.id);
                  return (
                    <tr key={o.id} data-option={o.id} {...(bestHidden ? {} : { 'data-best': isBest ? 'true' : 'false' })}>
                      <th scope="row">{o.label}<small className="opt-desc">{o.description}</small></th>
                      <td>{o.queries}</td>
                      <td data-testid={`hyb-${o.id}-load`}>{o.loadBytes === null ? dash : `${fmt(o.loadBytes)} B`}</td>
                      <td data-testid={`hyb-${o.id}-bytes`}>{o.bytesPerQuery === null ? dash : `${fmt(o.bytesPerQuery)} B`}</td>
                      <td data-testid={`hyb-${o.id}-stale`}>{o.staleQueries === null ? dash : `${o.staleQueries} de ${o.queries}`}</td>
                      <td data-testid={`hyb-${o.id}-latency`}>{o.latencyMs === null ? dash : `${fmtMs(o.latencyMs)} ms`}</td>
                      <td data-testid={`hyb-${o.id}-load-latency`}>{o.loadLatencyMs === null ? dash : `${fmtMs(o.loadLatencyMs)} ms`}</td>
                      <td data-testid={`hyb-${o.id}-cost`}>{o.cost === null ? dash : fmtMoney(o.cost)}</td>
                      <td className="txt" data-testid={`hyb-${o.id}-avail`}>{avail(o)}</td>
                      {!bestHidden && <td className="txt"><i className="glyph" aria-hidden="true">{isBest ? '◆' : '·'}</i> {isBest ? 'mejor cifra' : 'no es la mejor'}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="muted">«—» indica que el simulador no evalúa esa cifra para la opción; no es cero. Las latencias y los costos son estimados por el modelo y supuestos, no mediciones. «Consultas» es el tamaño de la secuencia de cada fila (una consulta en las tres primeras); el costo se calcula con el horizonte por defecto del capítulo 11, no con esa cifra. La latencia de la integración excluye su carga (columna aparte) y por eso no entra en el criterio de latencia.</p>
        </section>
      )}

      {!hidden.has('text:hybrid') && <p className="diff wide" data-testid="hybrid-note">{hybridNote(criterion, options)}</p>}
    </div>
  );
}
