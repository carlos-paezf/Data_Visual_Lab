import { Tabs } from '../../../shared/ui/Tabs';
import type { StageId } from '../content/chapters';
import { STAGE_IDS, STAGE_REGISTRY } from '../content/stages';
import { useDg } from '../state/store';
import { isPhaseStage } from '../state/view';
import { EngineView } from './views/EngineView';
import { RaciView } from './views/RaciView';
import { CatalogView } from './views/CatalogView';
import { PermissionsView } from './views/PermissionsView';
import { ComparatorView } from './views/ComparatorView';
import { LifecycleView } from './views/LifecycleView';
import { GrantsView } from './views/GrantsView';
import { AuditView } from './views/AuditView';
import { ImpactView } from './views/ImpactView';
import { ContractView } from './views/ContractView';
import { IndicatorsView } from './views/IndicatorsView';
import { LabView } from './views/LabView';
import type { StageViewProps } from './views/types';

type StageComponent = (p: StageViewProps) => React.ReactNode;

/**
 * Componente de cada vista. `Record<StageId, …>` obliga al compilador a exigir un componente por cada entrada de `STAGE_REGISTRY`:
 * una vista nueva = una entrada en el registro + una línea aquí. Las vistas reciben el modelo ya calculado.
 */
const STAGE_COMPONENTS: Record<StageId, StageComponent> = {
  engine: EngineView,
  raci: RaciView,
  catalog: CatalogView,
  permissions: PermissionsView,
  comparator: ComparatorView,
  lifecycle: LifecycleView,
  grants: GrantsView,
  audit: AuditView,
  impact: ImpactView,
  contract: ContractView,
  indicators: IndicatorsView,
  lab: LabView,
};

interface StageDef { id: StageId; label: string; hint: string; Component: StageComponent }

export const STAGE_VIEWS: readonly StageDef[] = STAGE_IDS.map((id) => ({ id, ...STAGE_REGISTRY[id], Component: STAGE_COMPONENTS[id] }));
export const stageViewById = (id: string): StageDef | undefined => STAGE_VIEWS.find((v) => v.id === id);

/** Vista mostrada de un capítulo: la elegida si el capítulo la ofrece; si no, la primera. */
export function resolveStage(offered: readonly StageId[], stored: string): StageId {
  return offered.includes(stored as StageId) ? (stored as StageId) : offered[0];
}

/**
 * Aviso de las vistas que NO se derivan de la fase (A.18, R4-M3): muestran el estado en el instante de la variante y las fases del motor se
 * ven en su pestaña. Sin él, avanzar las fases parecería no hacer nada.
 */
function InstantNote({ offered }: { offered: readonly StageId[] }) {
  return (
    <p className="dg-instant-note" role="note" data-testid="instant-note">
      <b aria-hidden="true">ⓘ</b> Esta vista muestra el estado en el instante de la variante; no avanza con las fases.
      {offered.includes('engine') ? ' Las fases del motor se ven en la pestaña «Motor de políticas».' : ' Las fases del motor se narran en el panel inferior.'}
    </p>
  );
}

/** Escenario: la vista (o las pestañas de vista) que ofrece el capítulo. */
export function Stage(props: StageViewProps) {
  const stored = useDg((s) => s.stage);
  const set = useDg((s) => s.set);
  const offered = props.view.chapter.stages;
  const current = resolveStage(offered, stored);
  const def = stageViewById(current);
  if (!def) return null;
  const View = def.Component;
  const items = offered.map((id) => stageViewById(id)!).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="dg-views" aria-label="Vistas del escenario">
      {offered.length > 1 && (
        <div className="dg-stage-bar">
          <Tabs items={items} value={current} onChange={(id) => set({ stage: id })} label="Vista del escenario" panelId="dg-view" className="tabs dg-view-tabs" />
        </div>
      )}
      <div id="dg-view" role={offered.length > 1 ? 'tabpanel' : 'region'} className="dg-view-body" data-view={current} tabIndex={0} aria-label={def.label} aria-description={def.hint}>
        {!isPhaseStage(current) && current !== 'lab' && <InstantNote offered={offered} />}
        <View {...props} />
      </div>
    </section>
  );
}
