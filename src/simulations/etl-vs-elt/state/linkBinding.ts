import type { DeepLinkBinding } from '../../../shared/links/deepLink';
import { answersLocked } from '../../../shared/modes/modes';
import { CHAPTERS, chapterById } from '../content/chapters';
import { linkManifest } from '../links';
import { modes, useEtl } from './store';

/** Enlace profundo: el almacén ETL no valida ni informa en `setChapter`/`setVariant`; aquí se valida antes de llamarlos. */
export const linkBinding: DeepLinkBinding = {
  manifest: linkManifest,
  read: () => {
    const s = useEtl.getState();
    const m = modes.getState();
    return { chapter: String(s.chapterId), variant: s.variantId, mode: m.mode, locked: answersLocked(m) };
  },
  subscribe: (listener) => {
    const offStore = useEtl.subscribe(listener);
    const offModes = modes.subscribe(listener);
    return () => { offStore(); offModes(); };
  },
  setChapter: (id) => {
    const n = Number(id);
    if (!CHAPTERS.some((c) => c.id === n)) return false;
    useEtl.getState().setChapter(n);
    return true;
  },
  setVariant: (id) => {
    if (!chapterById(useEtl.getState().chapterId).variants?.some((v) => v.id === id)) return false;
    useEtl.getState().setVariant(id);
    return true;
  },
  setMode: (mode) => modes.setMode(mode),
};
