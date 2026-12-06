import { CASES } from '../../chapters';
import { usePlayer } from '../../stores/player';

const TONE: Record<string, string> = { Batch: 'batch', Streaming: 'stream', Microbatch: 'micro', 'Híbrido': 'hybrid' };

/** Capítulo 12: el docente pregunta primero y revela la referencia después. */
export function CasesView() {
  const revealed = usePlayer((s) => s.revealedCases);
  const toggle = usePlayer((s) => s.toggleCase);
  const locked = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  return (
    <div className="cases">
      <p className="cases-lead">
        Para cada necesidad: ¿qué arquitectura seleccionaría y por qué? No existe una única respuesta correcta;
        la referencia depende de supuestos sobre oportunidad, volumen, exactitud y costo.
      </p>
      <div className="cases-grid">
        {CASES.map((c, i) => {
          const open = revealed.includes(c.id) && !locked;
          return (
            <article key={c.id} className={`case ${open ? `open tone-${TONE[c.reference]}` : ''}`}>
              <header>
                <span className="case-n">{String(i + 1).padStart(2, '0')}</span>
                <h3>{c.need}</h3>
              </header>
              <p className="case-context">{c.context}</p>
              {open ? (
                <div className="case-answer">
                  <span className="case-ref">Referencia: {c.reference}</span>
                  <p>{c.rationale}</p>
                  <p className="case-alt"><b>También válido:</b> {c.alternative}</p>
                </div>
              ) : (
                <p className="case-ask">¿Batch, Streaming, Microbatch o una combinación?</p>
              )}
              <button className="btn small" onClick={() => toggle(c.id)} aria-expanded={open} disabled={locked}
                title={locked ? 'Modo evaluación: el docente debe autorizar las respuestas' : undefined}>
                {locked ? '🔒 Referencia bloqueada' : open ? 'Ocultar referencia' : 'Revelar referencia'}
              </button>
            </article>
          );
        })}
      </div>
    </div>
  );
}
