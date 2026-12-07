import { Tabs } from '../../../shared/ui/Tabs';
import { STAGE_VIEWS } from '../content/chapters';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';
import { Comparator } from './Comparator';
import { PlanDiagram } from './PlanDiagram';
import { ResultCard } from './ResultCard';
import { SourcesView } from './SourcesView';
import { StepCard } from './StepCard';

/** Escenario: pestañas de vista (plan, comparador, fuentes). El plan es un diagrama técnico con el resultado a la derecha. */
export function Stage({ view, locked, hidden }: { view: IvfView; locked: boolean; hidden: ReadonlySet<string> }) {
  const current = useIvf((s) => s.stage);
  const set = useIvf((s) => s.set);
  const items = STAGE_VIEWS.map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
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
        {current === 'sources' && <SourcesView />}
      </div>
    </section>
  );
}
