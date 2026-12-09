import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { chapterById, chapterOptionLabel, CHAPTERS } from '../content/chapters';
import { MODULE_ID, playback, useWll } from '../state/store';

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: chapterOptionLabel(c) }));

const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="2" y="13" width="7" height="9" rx="1.5" fill="none" stroke="var(--source)" strokeWidth="1.8" />
    <rect x="9.5" y="6" width="7" height="16" rx="1.5" fill="none" stroke="var(--transform)" strokeWidth="1.8" />
    <rect x="17" y="2" width="7" height="20" rx="1.5" fill="none" stroke="var(--done)" strokeWidth="1.8" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo y estado de la reproducción. */
export function Header({ libraryHref, term, locked }: { libraryHref: string; term: string; locked: boolean }) {
  const chapterId = useWll((s) => s.chapterId);
  const variantId = useWll((s) => s.variantId);
  const setChapter = useWll((s) => s.setChapter);
  const setVariant = useWll((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => { setChapter(Number(id)); }}
      variants={chapter.variants.length > 1 ? chapter.variants.map((v) => ({ id: v.id, label: v.label })) : undefined} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID} playback={snapshot}
      statusLabels={{ idle: 'SIN EJECUTAR', ended: 'FIN DE LA EJECUCIÓN' }} />
  );
}
