import { EDGE_KIND_HINT, EDGE_KIND_LABEL, NODE_TONES, NODE_TONE_GLYPH, NODE_TONE_LABEL, STATUSES, STATUS_GLYPH, STATUS_HINT, STATUS_LABEL } from '../../content/format';
import type { EdgeKind } from '../../domain';

const DASH: Readonly<Record<string, string | undefined>> = { confirmed: undefined, declared: '10 6', inferred: '2 5', unknown: undefined };

/** Leyenda: tipos de nodo y estado de confirmación (trazo + símbolo, nunca solo color). */
export function Legend({ counts, kinds, pending }: { counts: Readonly<Record<string, number>>; kinds: readonly EdgeKind[]; pending: number }) {
  const shown = kinds;
  return (
    <div className="dl-legend" data-testid="legend" role="group" aria-label="Leyenda del grafo">
      <ul className="dl-legend-group" aria-label="Tipos de nodo">
        <li className="muted">Nodo:</li>
        {NODE_TONES.map((t) => (
          <li key={t} className={`t-${t}`}><span className="swatch" aria-hidden="true">{NODE_TONE_GLYPH[t]}</span>{NODE_TONE_LABEL[t]}</li>
        ))}
      </ul>
      <ul className="dl-legend-group" aria-label="Estado de confirmación de las aristas">
        <li className="muted">Arista:</li>
        {STATUSES.map((s) => (
          <li key={s} className={`s-${s}`} data-status={s} title={STATUS_HINT[s]}>
            <svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="33" y2="5" strokeDasharray={DASH[s]} /></svg>
            <b aria-hidden="true">{STATUS_GLYPH[s]}</b> {STATUS_LABEL[s]} <span className="count">({counts[s] ?? 0})</span>
          </li>
        ))}
      </ul>
      <ul className="dl-legend-group" aria-label="Pendiente en este paso">
        <li className="pending" data-testid="legend-pending" title="Posición de la reproducción: la ejecución todavía no emitió esa arista">
          <svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="33" y2="5" /></svg>
          Pendiente en este paso <span className="count">({pending})</span>
        </li>
      </ul>
      <p className="dl-legend-note">«Pendiente» no es un estado del linaje: indica en qué punto de la reproducción está el grafo. Al avanzar, la ejecución confirma cada arista pendiente; el estado de confirmación (arriba) es otra cosa.</p>
      {shown.length > 0 && (
        <ul className="dl-legend-group" aria-label="Tipos de arista">
          <li className="muted">Tipo de arista:</li>
          {shown.map((k) => <li key={k} title={EDGE_KIND_HINT[k]}>{EDGE_KIND_LABEL[k]}</li>)}
        </ul>
      )}
    </div>
  );
}
