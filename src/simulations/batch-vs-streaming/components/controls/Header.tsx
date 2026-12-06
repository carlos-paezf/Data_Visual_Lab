import { COMPACT_QUERY } from '../../../../shared/ui/hooks';
import { CHAPTERS, chapterById } from '../../chapters';
import { segmentOf, usePlayer } from '../../stores/player';
import { secs } from '../format';
import { Icon } from '../../../../shared/ui/Icons';
import { GlossaryButton } from '../../../../shared/ui/GlossaryDialog';

const DEPTHS: { v: 1 | 2 | 3 | 4; label: string; tip: string }[] = [
  { v: 1, label: 'Conceptual', tip: 'Solo fuente, procesamiento y destino.' },
  { v: 2, label: 'Arquitectónico', tip: 'Scheduler, staging, broker, consumidor, procesador y almacenamiento.' },
  { v: 3, label: 'Operacional', tip: 'Operaciones internas de cada componente.' },
  { v: 4, label: 'Implementación', tip: 'Datos, variables, código, historial, reglas y métricas.' },
];

/** Región A: identidad, capítulo, objetivo, reloj simulado, estado y profundidad. */
export function Header({ libraryHref }: { libraryHref: string }) {
  const chapterId = usePlayer((s) => s.chapterId);
  const variantId = usePlayer((s) => s.variantId);
  const simTime = usePlayer((s) => s.simTime);
  const playing = usePlayer((s) => s.playing);
  const depth = usePlayer((s) => s.depth);
  const trace = usePlayer((s) => s.trace);
  const presentation = usePlayer((s) => s.presentation);
  const setChapter = usePlayer((s) => s.setChapter);
  const setVariant = usePlayer((s) => s.setVariant);
  const set = usePlayer((s) => s.set);
  // Con el candado de evaluación, el objetivo y el nombre de las variantes no adelantan respuestas.
  const locked = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  const ch = chapterById(chapterId);
  const ended = simTime >= segmentOf(ch, trace)[1];
  const status = ch.view === 'cases' ? 'DISCUSIÓN' : playing ? 'REPRODUCIENDO' : ended ? 'FIN DEL CAPÍTULO' : 'EN PAUSA';
  const setDepth = (v: 1 | 2 | 3 | 4) => set({ depth: v, ...(v === 4 && !window.matchMedia(COMPACT_QUERY).matches ? { showCode: true, showMetrics: true } : {}) });

  return (
    <header className="app-header">
      <div className="brand">
        <a className="brand-link" href={libraryHref} title="Volver a la biblioteca de simulaciones" data-testid="library-link">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
            <rect x="2" y="5" width="6" height="16" rx="1.5" fill="none" stroke="var(--batch)" strokeWidth="1.8" />
            <path d="M12 8h3M12 13h3M12 18h3M18 8h3M18 13h3M18 18h3" stroke="var(--stream)" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
          <div>
            <strong>Data Visual Lab</strong>
            <span>‹ Biblioteca<i> · Batch vs. Stream Processing</i></span>
          </div>
        </a>
      </div>

      <div className="chapter">
        <label className="sr-only" htmlFor="chapter-select">Capítulo</label>
        <select id="chapter-select" value={chapterId} onChange={(e) => setChapter(Number(e.target.value))}>
          {CHAPTERS.map((c) => <option key={c.id} value={c.id}>{c.id === 13 ? 'Lab' : `Cap. ${c.id}`} · {c.title}</option>)}
        </select>
        {ch.variants && (
          <>
            <label className="sr-only" htmlFor="variant-select">Variante del escenario</label>
            <select id="variant-select" value={variantId ?? ''} onChange={(e) => setVariant(e.target.value)}>
              {ch.variants.map((v, i) => <option key={v.id} value={v.id}>{locked ? `Variante ${String.fromCharCode(65 + i)}` : v.label}</option>)}
            </select>
          </>
        )}
        {locked
          ? <p className="objective" data-testid="objective-hidden"><b>Modo evaluación:</b> objetivo oculto hasta que el docente autorice.</p>
          : <p className="objective" title={ch.objective}><b>Objetivo:</b> {ch.objective}</p>}
      </div>

      <GlossaryButton moduleId="batch-vs-streaming" className="btn small glossary-btn" definitionsOnly={locked} />

      <div className="clock" role="group" aria-label="Tiempo simulado">
        <Icon name="clock" size={16} />
        <span className="clock-t" data-testid="sim-time">{secs(simTime, 2)}</span>
        <span className={`status ${playing ? 'run' : ended ? 'end' : ''}`} data-testid="status">{playing ? '▶' : ended ? '■' : '❚❚'} <span>{status}</span></span>
      </div>

      {!presentation && ch.view !== 'cases' && (
        <div className="depth" role="group" aria-label="Profundidad conceptual">
          {DEPTHS.map((d) => (
            <button key={d.v} className={depth === d.v ? 'on' : ''} aria-pressed={depth === d.v} title={`Nivel ${d.v}: ${d.tip}`}
              onClick={() => setDepth(d.v)} disabled={ch.view === 'windows'}>
              <i>{d.v}</i><span>{d.label}</span>
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
