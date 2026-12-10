import { Tabs } from '../../../shared/ui/Tabs';
import type { StageId } from '../content/chapters';
import { ROLE_HINT, ROLE_LABEL } from '../content/format';
import { STAGE_IDS, STAGE_REGISTRY } from '../content/stages';
import { ROLES, type Role } from '../domain';
import { useDl } from '../state/store';
import { ColumnsView } from './views/ColumnsView';
import { ContributionsView } from './views/ContributionsView';
import { GraphView } from './views/GraphView';
import { RecordInspector } from './views/RecordInspector';
import { CatalogDiscrepancyView } from './views/CatalogDiscrepancyView';
import { ExportView } from './views/ExportView';
import { GovernanceView } from './views/GovernanceView';
import { ImpactView } from './views/ImpactView';
import { LabWorkspace } from './views/LabWorkspace';
import { RootCauseView } from './views/RootCauseView';
import { RunsView } from './views/RunsView';
import { VersionComparator } from './views/VersionComparator';
import type { StageViewProps } from './views/types';

type StageComponent = (p: StageViewProps) => React.ReactNode;

/**
 * Componente de cada vista. `Record<StageId, …>` obliga al compilador a exigir un componente por cada entrada de `STAGE_REGISTRY`:
 * una vista nueva = una entrada en el registro + una línea aquí. Las vistas reciben el modelo ya calculado.
 */
const STAGE_COMPONENTS: Record<StageId, StageComponent> = {
  graph: GraphView,
  records: RecordInspector,
  contributions: ContributionsView,
  columns: ColumnsView,
  runs: RunsView,
  versions: VersionComparator,
  impact: ImpactView,
  rootcause: RootCauseView,
  catalog: CatalogDiscrepancyView,
  governance: GovernanceView,
  export: ExportView,
  lab: LabWorkspace,
};

interface StageDef { id: StageId; label: string; hint: string; Component: StageComponent }

export const STAGE_VIEWS: readonly StageDef[] = STAGE_IDS.map((id) => ({ id, ...STAGE_REGISTRY[id], Component: STAGE_COMPONENTS[id] }));
export const stageViewById = (id: string): StageDef | undefined => STAGE_VIEWS.find((v) => v.id === id);

/** Vista mostrada de un capítulo: la elegida si el capítulo la ofrece; si no, la primera. */
export function resolveStage(offered: readonly StageId[], stored: string): StageId {
  return offered.includes(stored as StageId) ? (stored as StageId) : offered[0];
}

/** Selector de rol: todo valor restringido pasa por la redacción del dominio para el rol elegido. */
export function RoleSelector() {
  const role = useDl((s) => s.role);
  const setRole = useDl((s) => s.setRole);
  // Grupo de radio: una sola parada de tabulador (el rol vigente) y las flechas mueven la selección, como en un radiogroup nativo.
  const onArrow = (e: React.KeyboardEvent<HTMLButtonElement>, current: Role) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0) return;
    e.preventDefault();
    const next = ROLES[(ROLES.indexOf(current) + step + ROLES.length) % ROLES.length];
    setRole(next);
    const group = e.currentTarget.parentElement;
    requestAnimationFrame(() => (group?.querySelector(`[data-testid="role-${next}"]`) as HTMLElement | null)?.focus());
  };
  return (
    <div className="dl-role" role="group" aria-label="Rol del lector">
      <span className="dl-role-label" id="dl-role-label">Rol</span>
      <div className="segmented" role="radiogroup" aria-labelledby="dl-role-label">
        {ROLES.map((r: Role) => (
          <button key={r} type="button" role="radio" aria-checked={role === r} tabIndex={role === r ? 0 : -1} className={role === r ? 'on' : ''} data-testid={`role-${r}`} title={ROLE_HINT[r]} onClick={() => setRole(r)}
            onKeyDown={(e) => onArrow(e, r)}>{ROLE_LABEL[r]}</button>
        ))}
      </div>
    </div>
  );
}

/** Escenario: rol + la vista (o pestañas de vista) que ofrece el capítulo. */
export function Stage(props: StageViewProps) {
  const stored = useDl((s) => s.stage);
  const set = useDl((s) => s.set);
  const offered = props.view.chapter.stages;
  const current = resolveStage(offered, stored);
  const def = stageViewById(current);
  if (!def) return null;
  const View = def.Component;
  const items = offered.map((id) => stageViewById(id)!).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="dl-views" aria-label="Vistas del escenario">
      <div className="dl-stage-bar">
        {offered.length > 1 && <Tabs items={items} value={current} onChange={(id) => set({ stage: id })} label="Vista del escenario" panelId="dl-view" className="tabs dl-view-tabs" />}
        <RoleSelector />
      </div>
      <div id="dl-view" role={offered.length > 1 ? 'tabpanel' : 'region'} className="dl-view-body" data-view={current} tabIndex={0} aria-label={def.label} aria-description={def.hint}><View {...props} /></div>
    </section>
  );
}
