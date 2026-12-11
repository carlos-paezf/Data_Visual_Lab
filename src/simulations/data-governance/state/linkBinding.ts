import type { DeepLinkBinding } from '../../../shared/links/deepLink';
import { answersLocked } from '../../../shared/modes/modes';
import { linkManifest } from '../links';
import { modes, useDg } from './store';

/** Enlace profundo: lee y escribe el almacén solo con sus acciones públicas (las mismas que la interfaz). */
export const linkBinding: DeepLinkBinding = {
  manifest: linkManifest,
  // Con el candado (o entrando en evaluación en el mismo enlace) la variante no se fija: su identificador nombra la respuesta (A.18, R2-M1).
  hideVariantWhenLocked: true,
  read: () => {
    const s = useDg.getState();
    const m = modes.getState();
    return { chapter: String(s.chapterId), variant: s.variantId, mode: m.mode, locked: answersLocked(m) };
  },
  subscribe: (listener) => {
    const offStore = useDg.subscribe(listener);
    const offModes = modes.subscribe(listener);
    return () => { offStore(); offModes(); };
  },
  setChapter: (id) => useDg.getState().setChapter(Number(id)),
  setVariant: (id) => useDg.getState().setVariant(id),
  // Sin código: con una evaluación protegida la sesión de modos lo rechaza.
  setMode: (mode) => modes.setMode(mode),
};
