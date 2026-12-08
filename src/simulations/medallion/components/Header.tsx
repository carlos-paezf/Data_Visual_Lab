import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { chapterById, chapterOptionLabel, CHAPTERS, variantsOf } from '../content/chapters';
import { playback, useMed } from '../state/store';

/** Los 16 capítulos se listan; los pendientes llevan «en preparación» y no se abren. */
const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: chapterOptionLabel(c) }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="2" y="3" width="22" height="5" rx="1.5" fill="none" stroke="var(--bronze)" strokeWidth="1.8" />
    <rect x="2" y="10.5" width="22" height="5" rx="1.5" fill="none" stroke="var(--silver)" strokeWidth="1.8" />
    <rect x="2" y="18" width="22" height="5" rx="1.5" fill="none" stroke="var(--gold)" strokeWidth="1.8" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y posición de la reproducción. */
export function Header({ libraryHref, term, locked, lab = false }: { libraryHref: string; term: string; locked: boolean; lab?: boolean }) {
  const chapterId = useMed((s) => s.chapterId);
  const variantId = useMed((s) => s.variantId);
  const setChapter = useMed((s) => s.setChapter);
  const setVariant = useMed((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  const variants = variantsOf(chapter);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => { setChapter(Number(id)); }}
      variants={variants.length > 1 ? variants.map((v) => ({ id: v.id, label: v.label })) : undefined} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId="medallion" playback={lab ? null : snapshot}
      statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA EJECUCIÓN' }} />
  );
}
