import type { ReactNode } from 'react';
import { Tabs } from '../../../shared/ui/Tabs';
import { LENSES, type LensId } from '../content/chapters';
import { useEtl } from '../state/store';
import type { View } from '../state/view';
import { FlowLens } from './lenses/FlowLens';

export interface LensProps { view: View; locked: boolean }

/** Vistas implementadas. El orden de las pestañas es el de `LENSES`. */
const RENDER: Partial<Record<LensId, (p: LensProps) => ReactNode>> = {
  flow: (p) => <FlowLens {...p} />,
};

/** Área de vistas bajo el diagrama: cada capítulo abre la suya; en exploración se puede cambiar. */
export function LensArea({ view, locked }: LensProps) {
  const lens = useEtl((s) => s.lens);
  const set = useEtl((s) => s.set);
  const items = LENSES.filter((l) => RENDER[l.id]).map((l) => ({ id: l.id, label: l.label, title: l.hint, testId: `lens-${l.id}` }));
  const current: LensId = RENDER[lens] ? lens : 'flow';
  return (
    <section className="lens" aria-label="Vistas de detalle">
      <Tabs items={items} value={current} onChange={(id) => set({ lens: id })} label="Vista de detalle" panelId="etl-lens" className="tabs lens-tabs" />
      <div id="etl-lens" role="tabpanel" className="lens-body" data-lens={current} tabIndex={0} aria-label={LENSES.find((l) => l.id === current)?.hint}>
        {RENDER[current]?.({ view, locked })}
      </div>
    </section>
  );
}
