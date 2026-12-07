import { Tabs } from '../../../shared/ui/Tabs';
import { STAGE_VIEWS, stagesOf } from '../content/chapters';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';
import { AvailabilityView } from './AvailabilityView';
import { CacheView } from './CacheView';
import { Comparator } from './Comparator';
import { CostsView } from './CostsView';
import { FreshnessView } from './FreshnessView';
import { HybridView } from './HybridView';
import { JoinsView } from './JoinsView';
import { LabView } from './LabView';
import { LineageView } from './LineageView';
import { SecurityView } from './SecurityView';
import { PlanDiagram } from './PlanDiagram';
import { PlanningView } from './PlanningView';
import { ResultCard } from './ResultCard';
import { SourcesView } from './SourcesView';
import { StepCard } from './StepCard';
import { TransferView } from './TransferView';

/** Escenario: pestañas de vista según el capítulo (plan, comparador, fuentes, planificación, transferencia y joins). */
export function Stage({ view, locked, hidden }: { view: IvfView; locked: boolean; hidden: ReadonlySet<string> }) {
  const stored = useIvf((s) => s.stage);
  const set = useIvf((s) => s.set);
  const stages = stagesOf(view.chapter);
  const current = stages.includes(stored) ? stored : stages[0];
  const items = stages.map((id) => STAGE_VIEWS.find((v) => v.id === id)!).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="lens" aria-label="Vistas del escenario">
      <Tabs items={items} value={current} onChange={(id) => set({ stage: id })} label="Vista del escenario" panelId="ivf-view" className="tabs lens-tabs" />
      <div id="ivf-view" role="tabpanel" className="lens-body" data-view={current} tabIndex={0} aria-label={STAGE_VIEWS.find((v) => v.id === current)?.hint}>
        {current === 'plan' && (
          <div className="plan-view">
            <div className="plan-main">
              <PlanDiagram view={view} hidden={hidden} />
              <StepCard view={view} locked={locked} hidden={hidden} />
            </div>
            <ResultCard view={view} hidden={hidden} />
          </div>
        )}
        {current === 'comparison' && <Comparator view={view} hidden={hidden} />}
        {current === 'sources' && <SourcesView hidden={hidden} />}
        {current === 'planning' && <PlanningView view={view} hidden={hidden} />}
        {current === 'transfer' && <TransferView view={view} hidden={hidden} locked={locked} />}
        {current === 'joins' && <JoinsView view={view} hidden={hidden} />}
        {current === 'freshness' && <FreshnessView view={view} hidden={hidden} />}
        {current === 'cache' && <CacheView hidden={hidden} />}
        {current === 'costs' && <CostsView view={view} hidden={hidden} locked={locked} />}
        {current === 'availability' && <AvailabilityView view={view} hidden={hidden} />}
        {current === 'security' && <SecurityView view={view} hidden={hidden} locked={locked} />}
        {current === 'lineage' && <LineageView view={view} hidden={hidden} />}
        {current === 'hybrid' && <HybridView hidden={hidden} />}
        {current === 'lab' && <LabView hidden={hidden} />}
      </div>
    </section>
  );
}
