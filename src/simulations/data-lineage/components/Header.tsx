import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { chapterById, chapterOptionLabel, CHAPTERS } from '../content/chapters';
import { MODULE_ID, playback, useDl } from '../state/store';
import { variantOptionLabel } from '../content/variants';

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: chapterOptionLabel(c) }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <circle cx="5" cy="13" r="3" fill="none" stroke="var(--dl-source)" strokeWidth="1.8" />
    <circle cx="13" cy="6" r="3" fill="none" stroke="var(--dl-mid)" strokeWidth="1.8" />
    <circle cx="13" cy="20" r="3" fill="none" stroke="var(--dl-mid)" strokeWidth="1.8" />
    <circle cx="21" cy="13" r="3" fill="none" stroke="var(--dl-end)" strokeWidth="1.8" />
    <path d="M8 12 L10.5 8 M8 14 L10.5 18 M16 7.5 L18.5 11 M16 18.5 L18.5 15" stroke="currentColor" strokeWidth="1.4" fill="none" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y estado de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useDl((s) => s.chapterId);
  const variantId = useDl((s) => s.variantId);
  const setChapter = useDl((s) => s.setChapter);
  const setVariant = useDl((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => { setChapter(Number(id)); }}
      variants={chapter.variants.length > 1 ? chapter.variants.map((v) => ({ id: v.id, label: variantOptionLabel(chapter, v.id, locked) })) : undefined}
      variantId={variantId} onVariant={setVariant} labelsAreNeutral
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID} playback={snapshot}
      statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA EJECUCIÓN' }} />
  );
}
