import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import type { ReplayState, Role, Step } from '../domain';
import type { Chapter, ChapterFacts, Variant } from '../content/chapters';
import { chapterById, variantOf } from '../content/chapters';
import { DEFAULT_COLUMN, DEFAULT_RUN } from '../content/chapters/common';
import { stepLine } from '../content/present';
import { catalogModel, governanceModel, impactModel, rootCauseModel, versionsModel, type CatalogModel, type GovernanceModel, type ImpactModel, type RootCauseModel, type VersionsModel } from './analysis';
import { experienceOf } from './experiences';
import { exportModel, type ExportModel } from './lineageExport';
import {
  columnsModel, contributionsModel, graphModel, nodeMetadata, recordModel, runsModel, wholeTableEdges,
  type CellSelection, type ColumnSelection, type ColumnsModel, type ContributionsModel, type GraphModel, type GraphSelection, type NodeMetadata, type RecordModel, type RecordSelection, type RunsModel, type ViewEdge,
} from './model';
import { edgeSeq, type TraceRun } from './runs';
import { modes, playback, useDl } from './store';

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

export interface ViewSelection {
  readonly role: Role;
  readonly graph: GraphSelection;
  readonly record: RecordSelection;
  readonly cell: CellSelection;
  readonly edge: string | null;
  /** Columna del explorador y ejecución de la línea de tiempo; si faltan, las de la variante. */
  readonly column?: ColumnSelection;
  readonly run?: string;
}

/** Aristas de tabla que emite el paso activo y cuántas hay visibles hasta él. */
export interface StepProgress {
  readonly emitted: readonly { readonly from: string; readonly to: string; readonly kind: ViewEdge['kind']; readonly role: ViewEdge['role']; readonly status: ViewEdge['status'] }[];
  readonly visible: number;
  readonly total: number;
}

export interface DlView {
  readonly chapter: Chapter;
  readonly variant: Variant;
  readonly role: Role;
  /** Posición de la reproducción (pasos aplicados). */
  readonly position: number;
  readonly total: number;
  readonly trace: TraceRun;
  readonly step: Step | null;
  readonly nextStep: Step | null;
  readonly replay: ReplayState;
  readonly progress: StepProgress;
  /** Modelos de las vistas que ofrece el capítulo (los demás son `null`). */
  readonly graph: GraphModel | null;
  readonly records: RecordModel | null;
  readonly contributions: ContributionsModel | null;
  readonly columns: ColumnsModel | null;
  readonly runs: RunsModel | null;
  /** Vistas de análisis (capítulos 10 a 13). */
  readonly versions: VersionsModel | null;
  readonly impact: ImpactModel | null;
  readonly rootCause: RootCauseModel | null;
  readonly catalog: CatalogModel | null;
  /** Capítulos 14 y 15: gobierno por rol y exportación de eventos. */
  readonly governance: GovernanceModel | null;
  readonly exportDoc: ExportModel | null;
  /** Metadatos del nodo seleccionado (solo si el capítulo ofrece el grafo). */
  readonly metadata: NodeMetadata | null;
  /** Arista elegida (si sigue visible en la posición actual). */
  readonly edge: ViewEdge | null;
  readonly facts: ChapterFacts;
}

/** Modelo de vista: función pura de capítulo, variante, selección y posición (sin React), reutilizada por las pruebas (I9, I15). */
export function buildView(chapterId: number, variantId: string, sel: ViewSelection, position: number): DlView {
  const chapter = chapterById(chapterId);
  const variant = variantOf(chapter, variantId);
  const exp = experienceOf(chapter);
  const ctx = { chapter, variant };
  const trace = exp.build(ctx);
  const total = trace.steps.length;
  const at = Math.max(0, Math.min(total, Math.trunc(position)));
  const whole = wholeTableEdges(trace);
  const graph = chapter.stages.includes('graph') ? graphModel(trace, sel.graph, sel.role, at) : null;
  return {
    chapter, variant, role: sel.role, position: at, total, trace,
    step: at > 0 ? trace.steps[at - 1] : null, nextStep: at < total ? trace.steps[at] : null, replay: trace.replay[at],
    progress: {
      emitted: whole.filter((e) => at > 0 && edgeSeq(trace, e) === at).map((e) => ({ from: e.from.slice(e.from.indexOf(':') + 1), to: e.to.slice(e.to.indexOf(':') + 1), kind: e.kind, role: e.role, status: e.status })),
      visible: whole.filter((e) => edgeSeq(trace, e) <= at).length, total: whole.length,
    },
    graph,
    records: chapter.stages.includes('records') ? recordModel(trace, sel.record, sel.role, at) : null,
    contributions: chapter.stages.includes('contributions') ? contributionsModel(trace, sel.cell, sel.role, at) : null,
    columns: chapter.stages.includes('columns') ? columnsModel(trace, sel.column ?? variant.column ?? DEFAULT_COLUMN, sel.role, at) : null,
    runs: chapter.stages.includes('runs') ? runsModel(trace, { runId: sel.run ?? variant.run ?? DEFAULT_RUN }, sel.role, at) : null,
    versions: chapter.stages.includes('versions') ? versionsModel(trace, variant, sel.role) : null,
    impact: chapter.stages.includes('impact') ? impactModel(trace, variant, sel.role) : null,
    rootCause: chapter.stages.includes('rootcause') ? rootCauseModel(trace, variant, sel.role) : null,
    catalog: chapter.stages.includes('catalog') ? catalogModel(trace, variant, sel.role) : null,
    governance: chapter.stages.includes('governance') ? governanceModel(trace, variant, sel.role) : null,
    exportDoc: chapter.stages.includes('export') ? exportModel(trace, sel.run ?? variant.run ?? DEFAULT_RUN, sel.role) : null,
    metadata: graph ? nodeMetadata(trace, sel.graph.node, at) : null,
    edge: sel.edge === null ? null : (graph?.edges.find((e) => e.id === sel.edge) ?? null),
    facts: exp.facts(ctx),
  };
}

export function useView(): DlView {
  const chapterId = useDl((s) => s.chapterId);
  const variantId = useDl((s) => s.variantId);
  const role = useDl((s) => s.role);
  const graph = useDl((s) => s.graph);
  const record = useDl((s) => s.record);
  const cell = useDl((s) => s.cell);
  const column = useDl((s) => s.column);
  const run = useDl((s) => s.run);
  const edge = useDl((s) => s.edge);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => buildView(chapterId, variantId, { role, graph, record, cell, edge, column, run }, snapshot.position), [chapterId, variantId, role, graph, record, cell, edge, column, run, snapshot.position]);
}

/** Texto para el anuncio y la línea de progreso. */
export function describe(view: DlView, hidden: ReadonlySet<string>): string {
  return stepLine(view.step, view.position, view.total, hidden);
}
