import { Tabs } from '../../../shared/ui/Tabs';
import type { StageId } from '../content/chapters';
import { STAGE_IDS, STAGE_REGISTRY } from '../content/stages';
import { useWll } from '../state/store';
import { ComparatorView } from './views/ComparatorView';
import { PruningView } from './views/PruningView';
import { QueryPlanView } from './views/QueryPlanView';
import { StorageExplorer } from './views/StorageExplorer';
import { FileFormatExplorer } from './views/FileFormatExplorer';
import { ParquetInspector } from './views/ParquetInspector';
import { MetadataExplorer } from './views/MetadataExplorer';
import { TransactionViewer } from './views/TransactionViewer';
import { SnapshotExplorer } from './views/SnapshotExplorer';
import { CompactionViewer } from './views/CompactionViewer';
import { WorkloadCostComparator } from './views/WorkloadCostComparator';
import { GovernanceInspector } from './views/GovernanceInspector';
import { LabWorkspace } from './lab/LabWorkspace';
import type { StageViewProps } from './views/types';

type StageComponent = (p: StageViewProps) => React.ReactNode;

/**
 * Componente de cada vista. `Record<StageId, …>` obliga al compilador a exigir un componente por cada entrada de `STAGE_REGISTRY`
 * (`content/stages.ts`): una vista nueva = una entrada en el registro + una línea aquí. Las vistas reciben el modelo ya calculado (K2).
 */
const STAGE_COMPONENTS: Record<StageId, StageComponent> = {
  comparator: ComparatorView,
  plan: QueryPlanView,
  pruning: PruningView,
  storage: StorageExplorer,
  formats: FileFormatExplorer,
  parquet: ParquetInspector,
  metadata: MetadataExplorer,
  transactions: TransactionViewer,
  snapshots: SnapshotExplorer,
  compaction: CompactionViewer,
  cost: WorkloadCostComparator,
  governance: GovernanceInspector,
};

interface StageDef { id: StageId; label: string; hint: string; Component: StageComponent }

export const STAGE_VIEWS: readonly StageDef[] = STAGE_IDS.map((id) => ({ id, ...STAGE_REGISTRY[id], Component: STAGE_COMPONENTS[id] }));

export const stageViewById = (id: string): StageDef | undefined => STAGE_VIEWS.find((v) => v.id === id);

/** Vista mostrada de un capítulo: la elegida si el capítulo la ofrece; si no, la primera. */
export function resolveStage(offered: readonly StageId[], stored: string): StageId {
  return offered.includes(stored as StageId) ? (stored as StageId) : offered[0];
}

/** Escenario: la vista (o pestañas de vista) que ofrece el capítulo. Un capítulo con una sola vista no muestra pestañas. */
export function Stage(props: StageViewProps) {
  const stored = useWll((s) => s.stage);
  const set = useWll((s) => s.set);
  const offered = props.view.chapter.stages;
  const current = resolveStage(offered, stored);
  // Capítulo 16 (experiencia `lab`): el espacio de trabajo del laboratorio NO es una 13.ª vista; sustituye al escenario y respeta el candado (`hidden`).
  if (props.view.chapter.experience === 'lab') return <LabWorkspace {...props} />;
  const def = stageViewById(current);
  if (!def) return null;
  const View = def.Component;
  if (offered.length === 1) return <View {...props} />;
  const items = offered.map((id) => stageViewById(id)!).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="wll-views" aria-label="Vistas del escenario">
      <Tabs items={items} value={current} onChange={(id) => set({ stage: id })} label="Vista del escenario" panelId="wll-view" className="tabs wll-view-tabs" />
      <div id="wll-view" role="tabpanel" className="wll-view-body" data-view={current} tabIndex={0} aria-label={def.hint}><View {...props} /></div>
    </section>
  );
}
