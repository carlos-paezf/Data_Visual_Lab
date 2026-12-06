import { COMPACT_QUERY } from '../../../../shared/ui/hooks';
import { ShellHeader } from '../../../../shared/simulation-shell/ShellHeader';
import { usePlaybackSnapshot } from '../../../../shared/playback/usePlayback';
import { bvsPlayback } from '../../adapters/playback';
import { CHAPTERS, chapterById } from '../../chapters';
import { usePlayer } from '../../stores/player';

const DEPTHS: { v: 1 | 2 | 3 | 4; label: string; tip: string }[] = [
  { v: 1, label: 'Conceptual', tip: 'Solo fuente, procesamiento y destino.' },
  { v: 2, label: 'Arquitectónico', tip: 'Scheduler, staging, broker, consumidor, procesador y almacenamiento.' },
  { v: 3, label: 'Operacional', tip: 'Operaciones internas de cada componente.' },
  { v: 4, label: 'Implementación', tip: 'Datos, variables, código, historial, reglas y métricas.' },
];

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: `${c.id === 13 ? 'Lab' : `Cap. ${c.id}`} · ${c.title}` }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="2" y="5" width="6" height="16" rx="1.5" fill="none" stroke="var(--batch)" strokeWidth="1.8" />
    <path d="M12 8h3M12 13h3M12 18h3M18 8h3M18 13h3M18 18h3" stroke="var(--stream)" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

/** Región A: la cabecera del armazón con los capítulos, el reloj simulado y los niveles de profundidad del módulo. */
export function Header({ libraryHref }: { libraryHref: string }) {
  const chapterId = usePlayer((s) => s.chapterId);
  const variantId = usePlayer((s) => s.variantId);
  const depth = usePlayer((s) => s.depth);
  const presentation = usePlayer((s) => s.presentation);
  const setChapter = usePlayer((s) => s.setChapter);
  const setVariant = usePlayer((s) => s.setVariant);
  const set = usePlayer((s) => s.set);
  // Con el candado de evaluación, el objetivo y el nombre de las variantes no adelantan respuestas.
  const locked = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  const playback = usePlaybackSnapshot(bvsPlayback);
  const ch = chapterById(chapterId);
  const setDepth = (v: 1 | 2 | 3 | 4) => set({ depth: v, ...(v === 4 && !window.matchMedia(COMPACT_QUERY).matches ? { showCode: true, showMetrics: true } : {}) });

  return (
    <ShellHeader libraryHref={libraryHref} term="Batch vs. Stream Processing" logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => setChapter(Number(id))}
      variants={ch.variants} variantId={variantId} onVariant={setVariant}
      objective={ch.objective} locked={locked} glossaryModuleId="batch-vs-streaming"
      playback={playback} clock={{ label: 'Tiempo simulado', value: playback.positionLabel }} statusLabels={{ idle: 'DISCUSIÓN', ended: 'FIN DEL CAPÍTULO' }}>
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
    </ShellHeader>
  );
}
