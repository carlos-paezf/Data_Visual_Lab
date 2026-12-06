import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { chapterById } from '../content/chapters';
import { clampStep, opAt, stateAt } from '../domain/engine';
import type { OpResult, PipelineState, Strategy, Trace } from '../domain/types';
import { modes, playback, useEtl } from './store';

export interface LaneView { strategy: Strategy; trace: Trace; state: PipelineState; op: OpResult | null; applied: number }

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

/**
 * Lo que se ve en un instante: el estado de las dos tuberías en el paso global actual. Todo se lee de la
 * traza precalculada; la interfaz no calcula nada del procesamiento.
 */
export function useView() {
  const comparison = useEtl((s) => s.comparison);
  const chapterId = useEtl((s) => s.chapterId);
  const snapshot = usePlaybackSnapshot(playback);
  const chapter = chapterById(chapterId);
  // Un capítulo con guion propio (extracción) no recorre el pipeline: sus vistas usan `scriptStep`.
  const step = chapter.script ? comparison.positions.length - 1 : clampStep(comparison, snapshot.position);
  const scriptStep = chapter.script ? snapshot.position : 0;
  return useMemo(() => {
    const lane = (strategy: Strategy): LaneView => ({
      strategy, trace: comparison[strategy], state: stateAt(comparison, strategy, step), op: opAt(comparison, strategy, step), applied: comparison.positions[step][strategy],
    });
    return { chapter, comparison, scenario: comparison.scenario, step, scriptStep, etl: lane('etl'), elt: lane('elt') };
  }, [chapter, comparison, step, scriptStep]);
}
export type View = ReturnType<typeof useView>;
