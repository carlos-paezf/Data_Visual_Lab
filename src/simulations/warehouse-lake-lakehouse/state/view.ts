import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import type { ProfileId, Run, RunState, Step } from '../domain';
import type { Chapter, ChapterFacts, Variant } from '../content/chapters';
import { stepLine } from '../content/present';
import { experienceOf } from './experiences';
import type { S2Facts } from './facts';
import { metricsAt, queryAt, queriesOf, stateOf, type MetricValue } from './runs';
import type { LabSelection } from './lab';
import { ctxOf, modes, playback, useWll, type S2Selection } from './store';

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
  /** Ejecución que conduce la reproducción (perfil conductor en el capítulo 1; perfil elegido en el 9; la única en los demás). */
  readonly focus: ColumnView;
  /** Capítulo 1: los tres perfiles alineados con el conductor. Resto: solo la ejecución del capítulo. */
  readonly columns: readonly ColumnView[];
  readonly s2: S2Facts | null;
  readonly selection: S2Selection;
  /** Primer paso de la primera consulta (las cargas previas son del escenario), o `null` si la ejecución no consulta. */
  readonly queryStart: number | null;
  readonly facts: ChapterFacts;
}

function column(run: Run, position: number): ColumnView {
  const p = Math.max(0, Math.min(run.steps.length, position));
  return { profile: run.profile, run, position: p, total: run.steps.length, state: stateOf(run, p), step: p > 0 ? run.steps[p - 1] : null, query: queryAt(run, p), metrics: metricsAt(run, p) };
}

/** Modelo de vista: función pura de la selección y la posición (sin React), reutilizada por las pruebas. La construye la experiencia del capítulo. */
export function buildView(chapterId: number, variantId: string, focus: ProfileId, selection: S2Selection, position: number, lab?: LabSelection): WllView {
  const ctx = ctxOf(chapterId, variantId, focus, selection, lab);
  const exp = experienceOf(ctx.chapter);
  const built = exp.build(ctx);
  const at = exp.align(built, position);
  const columns = built.runs.map((r, i) => column(r, i === built.driver ? position : at[i] ?? 0));
  const main = columns[built.driver];
  const facts: ChapterFacts = { variant: ctx.variant, ...exp.facts(ctx, built) };
  const queryStart = queriesOf(main.run)[0]?.first ?? null;
  return { chapter: ctx.chapter, variant: ctx.variant, position: main.position, total: main.total, focus: main, columns, s2: facts.s2, selection, queryStart: ctx.chapter.experience === 'comparator' ? null : queryStart, facts };
}

export function useView(): WllView {
  const chapterId = useWll((s) => s.chapterId);
  const variantId = useWll((s) => s.variantId);
  const focus = useWll((s) => s.focus);
  const s2 = useWll((s) => s.s2);
  const lab = useWll((s) => s.lab);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => buildView(chapterId, variantId, focus, s2, snapshot.position, lab), [chapterId, variantId, focus, s2, lab, snapshot.position]);
}

/** Texto para el anuncio y la línea de progreso. */
export function describe(view: WllView, hidden: ReadonlySet<string>): string {
  return stepLine(view.focus.step, view.position, view.total, hidden);
}
