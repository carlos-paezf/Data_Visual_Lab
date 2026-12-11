import type { DeepLinkBinding } from '../../../shared/links/deepLink';
import { answersLocked } from '../../../shared/modes/modes';
import { linkManifest } from '../links';
import { modes, useIvf } from './store';

/** Enlace profundo: lee y escribe el almacén solo con sus acciones públicas (las mismas que la interfaz). */
export const linkBinding: DeepLinkBinding = {
  manifest: linkManifest,
  read: () => {
    const s = useIvf.getState();
    const m = modes.getState();
    return { chapter: String(s.chapterId), variant: s.variantId, mode: m.mode, locked: answersLocked(m) };
  },
  subscribe: (listener) => {
    const offStore = useIvf.subscribe(listener);
    const offModes = modes.subscribe(listener);
    return () => { offStore(); offModes(); };
  },
  setChapter: (id) => useIvf.getState().setChapter(Number(id)),
  setVariant: (id) => useIvf.getState().setVariant(id),
  // Sin código: con una evaluación protegida la sesión de modos lo rechaza.
  setMode: (mode) => modes.setMode(mode),
};
