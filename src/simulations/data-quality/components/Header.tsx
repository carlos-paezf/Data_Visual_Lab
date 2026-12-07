import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { ShellHeader } from '../../../shared/simulation-shell/ShellHeader';
import { CHAPTERS, chapterById } from '../content/chapters';
import { MODULE_ID, playback, useDq } from '../state/store';
import type { DqView } from '../state/view';

const CHAPTER_OPTIONS = CHAPTERS.map((c) => ({ id: String(c.id), label: `Cap. ${c.id} · ${c.title}` }));

/** Matriz de resultados: columnas de reglas y una celda en cada estado básico. */
const LOGO = (
  <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true">
    <rect x="3" y="3" width="8" height="8" rx="1.5" fill="none" stroke="var(--done)" strokeWidth="1.8" />
    <rect x="15" y="3" width="8" height="8" rx="1.5" fill="none" stroke="var(--error)" strokeWidth="1.8" />
    <rect x="3" y="15" width="8" height="8" rx="1.5" fill="none" stroke="var(--batch)" strokeWidth="1.8" strokeDasharray="3 2" />
    <rect x="15" y="15" width="8" height="8" rx="1.5" fill="none" stroke="var(--border-strong)" strokeWidth="1.8" />
  </svg>
);

/** Región A: capítulos, variantes, objetivo, glosario y posición de la reproducción. */
export function Header({ libraryHref, term, locked, view }: { libraryHref: string; term: string; locked: boolean; view: DqView }) {
  const chapterId = useDq((s) => s.chapterId);
  const variantId = useDq((s) => s.variantId);
  const setChapter = useDq((s) => s.setChapter);
  const setVariant = useDq((s) => s.setVariant);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  const unit = view.granularity === 'rule' ? 'Regla' : 'Celda';
  return (
    <ShellHeader libraryHref={libraryHref} term={term} logo={LOGO}
      chapters={CHAPTER_OPTIONS} chapterId={String(chapterId)} onChapter={(id) => setChapter(Number(id))}
      variants={chapter.variants} variantId={variantId} onVariant={setVariant}
      objective={chapter.objective} locked={locked} glossaryModuleId={MODULE_ID}
      playback={snapshot} clock={{ label: 'Posición de la reproducción', value: `${unit} ${view.position} de ${view.steps}` }}
      statusLabels={{ idle: 'SIN EVALUAR', ended: 'FIN DE LA EVALUACIÓN' }} />
  );
}
