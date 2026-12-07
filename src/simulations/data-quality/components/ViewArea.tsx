import type { ReactNode } from 'react';
import { Tabs } from '../../../shared/ui/Tabs';
import { VIEWS, type ViewId } from '../content/chapters';
import { useDq } from '../state/store';
import type { DqView } from '../state/view';
import { IndicatorsView } from './views/IndicatorsView';
import { MatrixView } from './views/MatrixView';
import { RulesView } from './views/RulesView';
import { TableView } from './views/TableView';

export interface ViewProps { view: DqView; locked: boolean }

/** Vistas implementadas. El orden de las pestañas es el de `VIEWS`. */
const RENDER: Record<ViewId, (p: ViewProps) => ReactNode> = {
  matrix: (p) => <MatrixView {...p} />, table: (p) => <TableView {...p} />, indicators: (p) => <IndicatorsView {...p} />, rules: (p) => <RulesView {...p} />,
};

/** Área de vistas bajo la banda de operación: cada capítulo abre la suya; en exploración se puede cambiar. */
export function ViewArea({ view, locked }: ViewProps) {
  const current = useDq((s) => s.view);
  const set = useDq((s) => s.set);
  const items = VIEWS.map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="lens" aria-label="Vistas de detalle">
      <Tabs items={items} value={current} onChange={(id) => set({ view: id })} label="Vista de detalle" panelId="dq-view" className="tabs lens-tabs" />
      <div id="dq-view" role="tabpanel" className="lens-body" data-view={current} tabIndex={0} aria-label={VIEWS.find((v) => v.id === current)?.hint}>
        {RENDER[current]({ view, locked })}
      </div>
    </section>
  );
}
