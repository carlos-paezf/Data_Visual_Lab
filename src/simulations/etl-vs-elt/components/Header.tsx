import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { CHAPTERS, chapterById } from '../content/chapters';
import { MODULE_ID, playback, useEtl } from '../state/store';

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: `${c.lab ? 'Lab' : `Cap. ${c.id}`} · ${c.title}` }));

/** Dos carriles con la transformación (T) antes o después de la carga: el orden es la identidad del módulo. */
const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <path d="M3 8h20M3 18h20" stroke="var(--border-strong)" strokeWidth="1.6" strokeLinecap="round" />
    <rect x="9" y="4.5" width="7" height="7" rx="1.5" fill="var(--bg)" stroke="var(--batch)" strokeWidth="1.8" />
    <rect x="15" y="14.5" width="7" height="7" rx="1.5" fill="var(--bg)" stroke="var(--micro)" strokeWidth="1.8" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo, glosario y posición de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useEtl((s) => s.chapterId);
  const variantId = useEtl((s) => s.variantId);
  const setChapter = useEtl((s) => s.setChapter);
  const setVariant = useEtl((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => setChapter(Number(id))}
      variants={chapter.variants} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID}
      playback={snapshot} statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA EJECUCIÓN' }} />
  );
}
