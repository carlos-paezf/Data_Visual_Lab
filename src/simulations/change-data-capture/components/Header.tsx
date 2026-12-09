import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { chapterById, chapterOptionLabel, CHAPTERS, variantsOf } from '../content/chapters';
import { MODULE_ID, playback, useCdc } from '../state/store';

/** Los 16 capítulos se listan; los pendientes llevan «en preparación» y no se abren. */
const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: chapterOptionLabel(c) }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="2" y="4" width="8" height="18" rx="2" fill="none" stroke="var(--source)" strokeWidth="1.8" />
    <path d="M12 9 H16 M12 13 H18 M12 17 H15" stroke="var(--transform)" strokeWidth="1.8" strokeLinecap="round" />
    <rect x="19" y="4" width="5" height="18" rx="2" fill="none" stroke="var(--done)" strokeWidth="1.8" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y posición de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useCdc((s) => s.chapterId);
  const variantId = useCdc((s) => s.variantId);
  const setChapter = useCdc((s) => s.setChapter);
  const setVariant = useCdc((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  const variants = variantsOf(chapter);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => { setChapter(Number(id)); }}
      variants={variants.length > 1 ? variants.map((v) => ({ id: v.id, label: v.label })) : undefined} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID} playback={snapshot}
      statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA EJECUCIÓN' }} />
  );
}
