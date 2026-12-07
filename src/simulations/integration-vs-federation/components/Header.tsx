import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { AVAILABLE_CHAPTERS, chapterById, variantsOf } from '../content/chapters';
import { playback, useIvf } from '../state/store';

/** Solo los capítulos con interfaz: los pendientes no se ofrecen ni se muestran como terminados. */
const CHAPTER_OPTIONS = AVAILABLE_CHAPTERS.map((c) => ({ id: String(c.id), label: `Cap. ${c.id} · ${c.title}` }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="2" y="3" width="7" height="5" rx="1.2" fill="none" stroke="var(--source)" strokeWidth="1.7" />
    <rect x="2" y="11" width="7" height="5" rx="1.2" fill="none" stroke="var(--source)" strokeWidth="1.7" />
    <rect x="2" y="19" width="7" height="5" rx="1.2" fill="none" stroke="var(--source)" strokeWidth="1.7" />
    <path d="M9 5.5h4M9 13.5h4M9 21.5h4M13 5.5v16" fill="none" stroke="var(--batch)" strokeWidth="1.7" strokeLinecap="round" />
    <rect x="16" y="9" width="8" height="9" rx="1.5" fill="none" stroke="var(--transform)" strokeWidth="1.7" strokeDasharray="3 2" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y posición de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useIvf((s) => s.chapterId);
  const variantId = useIvf((s) => s.variantId);
  const setChapter = useIvf((s) => s.setChapter);
  const setVariant = useIvf((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  const variants = variantsOf(chapter);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => setChapter(Number(id))}
      variants={variants.length > 1 ? variants.map((v) => ({ id: v.id, label: v.label })) : undefined} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId="integration-vs-federation"
      playback={snapshot} statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DEL PLAN' }} />
  );
}
