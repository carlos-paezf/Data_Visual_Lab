import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import type { Chapter, ChapterFacts, StageId, Variant } from '../content/chapters';
import { chapterById, variantOf } from '../content/chapters';
import { stepLine } from '../content/present';
import { engineModel, PHASES, PHASE_COUNT, type EngineModel } from './model';
import { runFor } from './run';
import { modes, playback, useDg } from './store';

export { variantTag } from '../content/variants';

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

export interface DgView {
  readonly chapter: Chapter;
  readonly variant: Variant;
  /** Posición de la reproducción (fases aplicadas). */
  readonly position: number;
  readonly total: number;
  /** Fase activa (`null` antes de la primera) y la siguiente. */
  readonly phase: (typeof PHASES)[number] | null;
  readonly nextPhase: (typeof PHASES)[number] | null;
  /** Proyección de la ejecución congelada para la solicitud de la variante. */
  readonly model: EngineModel;
  readonly facts: ChapterFacts;
}

const models = new Map<string, EngineModel>();
/** Modelo de la solicitud de una variante: se proyecta una vez desde la ejecución congelada. */
function modelOf(variant: Variant): EngineModel {
  const key = `${variant.scenario}:${variant.request}`;
  let m = models.get(key);
  if (!m) { m = engineModel(runFor(variant.scenario), variant.request); models.set(key, m); }
  return m;
}

/** Modelo de vista: función pura de capítulo, variante y posición (sin React), reutilizada por las pruebas (I16). */
export function buildView(chapterId: number, variantId: string, position: number): DgView {
  const chapter = chapterById(chapterId);
  const variant = variantOf(chapter, variantId);
  const at = Math.max(0, Math.min(PHASE_COUNT, Math.trunc(position)));
  const model = modelOf(variant);
  return { chapter, variant, position: at, total: PHASE_COUNT, phase: at > 0 ? PHASES[at - 1] : null, nextPhase: at < PHASE_COUNT ? PHASES[at] : null, model, facts: { variant, facts: model } };
}

export function useView(): DgView {
  const chapterId = useDg((s) => s.chapterId);
  const variantId = useDg((s) => s.variantId);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => buildView(chapterId, variantId, snapshot.position), [chapterId, variantId, snapshot.position]);
}

/**
 * Vistas cuyo estado se deriva de la fase activa (A.18, R4-M3). Las demás muestran el estado en el instante de la variante y no se animan por fases.
 */
export const PHASE_STAGES: readonly StageId[] = ['engine', 'comparator'];
export const isPhaseStage = (stage: StageId): boolean => PHASE_STAGES.includes(stage);

/**
 * Texto para el anuncio y la línea de progreso. Antes de la primera fase habla de las fases DEL MOTOR: con una vista que no se deriva de ellas
 * (que ya muestra el estado de la variante) «sin fases aplicadas» contradiría lo que se ve.
 */
export function describe(view: DgView, hidden: ReadonlySet<string>, stage?: StageId): string {
  if (view.position < 1) {
    return stage !== undefined && !isPhaseStage(stage)
      ? 'La vista muestra el estado en el instante de la variante. Fases del motor: ninguna aplicada todavía.'
      : 'Fases del motor: ninguna aplicada todavía; la solicitud espera su primera fase.';
  }
  return stepLine(view.model, view.position, hidden);
}

