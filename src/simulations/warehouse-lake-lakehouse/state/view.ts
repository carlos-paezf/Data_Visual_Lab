import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { PROFILES, type ProfileId, type Run, type RunState, type Step } from '../domain';
import { chapterById, variantOf, type Chapter, type ChapterFacts, type Variant } from '../content/chapters';
import { stepLine } from '../content/present';
import { s2Facts, scenarioFacts, type S2Facts } from './facts';
import { alignPositions, metricsAt, queryAt, queriesOf, runsOf, stateOf, type MetricValue } from './runs';
import { modes, playback, s2ConfigOf, useWll, type S2Selection } from './store';

/** Rótulo neutro de una variante bajo el candado (coincide con el de la cabecera compartida). */
export function variantTag(chapter: Chapter, variantId: string): string {
  const i = Math.max(0, chapter.variants.findIndex((v) => v.id === variantId));
  return `Variante ${String.fromCharCode(65 + i)}`;
}

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

/** Una ejecución (un perfil) en una posición: estado por estratos, paso activo, consulta y métricas. */
export interface ColumnView {
  readonly profile: ProfileId;
  readonly run: Run;
  readonly position: number;
  readonly total: number;
  readonly state: RunState;
  readonly step: Step | null;
  readonly query: ReturnType<typeof queryAt>;
  readonly metrics: readonly MetricValue[];
}

export interface WllView {
  readonly chapter: Chapter;
  readonly variant: Variant;
  /** Posición de la reproducción (pasos aplicados de la ejecución que la conduce). */
  readonly position: number;
  readonly total: number;
  /** Ejecución que conduce la reproducción (perfil conductor en el capítulo 1; perfil elegido en el 9). */
  readonly focus: ColumnView;
  /** Capítulo 1: los tres perfiles alineados con el conductor. Capítulo 9: solo el perfil elegido. */
  readonly columns: readonly ColumnView[];
  readonly s2: S2Facts | null;
  readonly selection: S2Selection;
  /** Capítulo 9: posición del primer paso de la consulta (las cargas previas son del escenario). */
  readonly queryStart: number | null;
  readonly facts: ChapterFacts;
}

function column(run: Run, position: number): ColumnView {
  const p = Math.max(0, Math.min(run.steps.length, position));
  return { profile: run.profile, run, position: p, total: run.steps.length, state: stateOf(run, p), step: p > 0 ? run.steps[p - 1] : null, query: queryAt(run, p), metrics: metricsAt(run, p) };
}

/** Modelo de vista: función pura de la selección y la posición (sin React), reutilizada por las pruebas. */
export function buildView(chapterId: number, variantId: string, focus: ProfileId, selection: S2Selection, position: number): WllView {
  const chapter = chapterById(chapterId);
  const variant = variantOf(chapter, variantId);
  if (chapter.kind === 'query') {
    const s2 = s2Facts(s2ConfigOf(variant.id, selection));
    const col = column(s2.run, position);
    const facts: ChapterFacts = { variant, scenario: null, s2 };
    return { chapter, variant, position: col.position, total: col.total, focus: col, columns: [col], s2, selection, queryStart: queriesOf(s2.run)[0]?.first ?? null, facts };
  }
  const runs = runsOf(variant.scenario, {});
  const at = alignPositions(runs, focus, position);
  const columns = PROFILES.map((p) => column(runs[p], at[p]));
  const main = columns.find((c) => c.profile === focus) ?? columns[0];
  const facts: ChapterFacts = { variant, scenario: scenarioFacts(variant.scenario as 'S0-load' | 'S1-evolution'), s2: null };
  return { chapter, variant, position: main.position, total: main.total, focus: main, columns, s2: null, selection, queryStart: null, facts };
}

export function useView(): WllView {
  const chapterId = useWll((s) => s.chapterId);
  const variantId = useWll((s) => s.variantId);
  const focus = useWll((s) => s.focus);
  const s2 = useWll((s) => s.s2);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => buildView(chapterId, variantId, focus, s2, snapshot.position), [chapterId, variantId, focus, s2, snapshot.position]);
}

/** Texto para el anuncio y la línea de progreso. */
export function describe(view: WllView, hidden: ReadonlySet<string>): string {
  return stepLine(view.focus.step, view.position, view.total, hidden);
}
