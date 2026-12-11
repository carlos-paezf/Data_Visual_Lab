import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { chapterById, chapterOptionLabel, CHAPTERS } from '../content/chapters';
import { variantOptionLabel } from '../content/variants';
import { MODULE_ID, playback, useDg } from '../state/store';

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: chapterOptionLabel(c) }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <path d="M13 2 L22 6 V13 C22 18 18 22 13 24 C8 22 4 18 4 13 V6 Z" fill="none" stroke="currentColor" strokeWidth="1.8" />
    <path d="M8.5 13 L12 16.5 L18 9.5" fill="none" stroke="var(--done)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y estado de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useDg((s) => s.chapterId);
  const variantId = useDg((s) => s.variantId);
  const setChapter = useDg((s) => s.setChapter);
  const setVariant = useDg((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => { setChapter(Number(id)); }}
      variants={chapter.variants.length > 1 ? chapter.variants.map((v) => ({ id: v.id, label: variantOptionLabel(chapter, v.id, locked) })) : undefined}
      variantId={variantId} onVariant={setVariant} labelsAreNeutral
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID} playback={snapshot}
      statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA SOLICITUD' }} />
  );
}
