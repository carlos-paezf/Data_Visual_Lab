import type { DeepLinkBinding } from '../../../shared/links/deepLink';
import { answersLocked } from '../../../shared/modes/modes';
import { CHAPTERS, chapterById } from '../chapters';
import { linkManifest } from '../links';
import { usePlayer } from './player';

/** Enlace profundo: Batch guarda el modo en su propio almacén (no usa `createModeSession`). */
export const linkBinding: DeepLinkBinding = {
  manifest: linkManifest,
  read: () => {
    const s = usePlayer.getState();
    return { chapter: String(s.chapterId), variant: s.variantId, mode: s.mode, locked: answersLocked(s) };
  },
  subscribe: (listener) => usePlayer.subscribe(listener),
  setChapter: (id) => {
    const n = Number(id);
    if (!CHAPTERS.some((c) => c.id === n)) return false;
    usePlayer.getState().setChapter(n);
    return true;
  },
  setVariant: (id) => {
    if (!chapterById(usePlayer.getState().chapterId).variants?.some((v) => v.id === id)) return false;
    usePlayer.getState().setVariant(id);
    return true;
  },
  // Sin código: con una evaluación protegida el almacén lo rechaza.
  setMode: (mode) => usePlayer.getState().setMode(mode),
};
