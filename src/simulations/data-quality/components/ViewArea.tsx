import type { ReactNode } from 'react';
import { Tabs } from '../../../shared/ui/Tabs';
import { VIEWS, viewsOf, type ViewId } from '../content/chapters';
import { useDq } from '../state/store';
import type { DqView } from '../state/view';
import { CauseView } from './views/CauseView';
import { GovernanceView } from './views/GovernanceView';
import { RemediationView } from './views/RemediationView';
import { IndexView } from './views/IndexView';
import { IndicatorsView } from './views/IndicatorsView';
import { GeneratorView } from './views/GeneratorView';
import { IntegrityView } from './views/IntegrityView';
import { MatrixView } from './views/MatrixView';
import { MlView } from './views/MlView';
import { ProfileView } from './views/ProfileView';
import { RulesView } from './views/RulesView';
import { TableView } from './views/TableView';

export interface ViewProps { view: DqView; locked: boolean }

/** Vistas implementadas. El orden de las pestañas es el de `VIEWS`. */
const RENDER: Record<ViewId, (p: ViewProps) => ReactNode> = {
  matrix: (p) => <MatrixView {...p} />, table: (p) => <TableView {...p} />, indicators: (p) => <IndicatorsView {...p} />, rules: (p) => <RulesView {...p} />,
  profile: (p) => <ProfileView {...p} />, integrity: (p) => <IntegrityView {...p} />, index: (p) => <IndexView {...p} />,
  cause: (p) => <CauseView {...p} />, remediation: (p) => <RemediationView {...p} />, governance: (p) => <GovernanceView {...p} />,
  ml: (p) => <MlView {...p} />, generator: (p) => <GeneratorView {...p} />,
};

/** Área de vistas bajo la banda de operación: cada capítulo abre la suya; en exploración se puede cambiar. */
export function ViewArea({ view, locked }: ViewProps) {
  const stored = useDq((s) => s.view);
  const set = useDq((s) => s.set);
  const allowed = viewsOf(view.chapter);
  const current = allowed.includes(stored) ? stored : view.chapter.view;
  const items = VIEWS.filter((v) => allowed.includes(v.id)).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="lens" aria-label="Vistas de detalle">
      <Tabs items={items} value={current} onChange={(id) => set({ view: id })} label="Vista de detalle" panelId="dq-view" className="tabs lens-tabs" />
      <div id="dq-view" role="tabpanel" className="lens-body" data-view={current} tabIndex={0} aria-label={VIEWS.find((v) => v.id === current)?.hint}>
        {RENDER[current]({ view, locked })}
      </div>
    </section>
  );
}
