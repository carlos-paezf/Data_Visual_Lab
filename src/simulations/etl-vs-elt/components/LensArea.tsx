import type { ReactNode } from 'react';
import { Tabs } from '../../../shared/ui/Tabs';
import { LENSES, type LensId } from '../content/chapters';
import { useEtl } from '../state/store';
import type { View } from '../state/view';
import { RecordLens, SourcesLens, TablesLens } from './lenses/DataLenses';
import { FlowLens } from './lenses/FlowLens';
import { CostLens, ExtractionLens, LayersLens, QuarantineLens, ZonesLens } from './lenses/GovernanceLenses';
import { AggregateLens, JoinLens, LineageLens, LoadLens } from './lenses/IntegrationLenses';

export interface LensProps { view: View; locked: boolean; lab: boolean }

/** Vistas implementadas. El orden de las pestañas es el de `LENSES`. */
const RENDER: Record<LensId, (p: LensProps) => ReactNode> = {
  flow: (p) => <FlowLens {...p} />, tables: (p) => <TablesLens {...p} />, record: (p) => <RecordLens {...p} />, join: (p) => <JoinLens {...p} />,
  aggregate: (p) => <AggregateLens {...p} />, load: (p) => <LoadLens {...p} />, lineage: (p) => <LineageLens {...p} />, quarantine: (p) => <QuarantineLens {...p} />,
  zones: (p) => <ZonesLens {...p} />, layers: (p) => <LayersLens {...p} />, cost: (p) => <CostLens {...p} />, sources: (p) => <SourcesLens {...p} />,
  extraction: (p) => <ExtractionLens {...p} />,
};

/** Área de vistas bajo el diagrama: cada capítulo abre la suya; en exploración se puede cambiar. */
export function LensArea({ view, locked, lab }: LensProps) {
  const lens = useEtl((s) => s.lens);
  const set = useEtl((s) => s.set);
  // El capítulo de extracción tiene su propio modelo por pasos: solo ofrece su vista, y los demás no la ofrecen.
  const script = Boolean(view.chapter.script);
  const items = LENSES.filter((l) => (l.id === 'extraction') === script).map((l) => ({ id: l.id, label: l.label, title: l.hint, testId: `lens-${l.id}` }));
  const current: LensId = items.some((l) => l.id === lens) ? lens : items[0].id;
  return (
    <section className="lens" aria-label="Vistas de detalle">
      <Tabs items={items} value={current} onChange={(id) => set({ lens: id })} label="Vista de detalle" panelId="etl-lens" className="tabs lens-tabs" />
      <div id="etl-lens" role="tabpanel" className="lens-body" data-lens={current} tabIndex={0} aria-label={LENSES.find((l) => l.id === current)?.hint}>
        {RENDER[current]({ view, locked, lab })}
      </div>
    </section>
  );
}
