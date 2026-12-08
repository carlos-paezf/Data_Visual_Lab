import { Tabs } from '../../../shared/ui/Tabs';
import { DIAGRAM_STAGE, stagesOf, type Chapter } from '../content/chapters';
import { useMed } from '../state/store';
import { stageViewById } from './views';
import type { StageViewProps } from './views/types';

/**
 * Escenario: la vista (o pestañas de vista) que ofrece el capítulo. Un capítulo con una sola vista (los capítulos 1 a 5:
 * el diagrama) no muestra pestañas. El registro está en `views/index.ts`; una vista desconocida cae a la primera del capítulo.
 */
/** Vistas registradas que ofrece un capítulo y la que se muestra: la elegida si el capítulo la ofrece; si no, la primera. */
export function resolveStages(chapter: Chapter, stored: string): { stages: readonly string[]; current: string } {
  const ids = stagesOf(chapter).filter((id) => stageViewById(id));
  const stages = ids.length > 0 ? ids : [DIAGRAM_STAGE];
  return { stages, current: stages.includes(stored) ? stored : stages[0] };
}

export function Stage(props: StageViewProps) {
  const stored = useMed((s) => s.stage);
  const set = useMed((s) => s.set);
  const { stages, current } = resolveStages(props.view.chapter, stored);
  const def = stageViewById(current);
  if (!def) return null;
  const View = def.Component;
  if (stages.length === 1) return <View {...props} />;
  const items = stages.map((id) => stageViewById(id)!).map((v) => ({ id: v.id, label: v.label, title: v.hint, testId: `view-${v.id}` }));
  return (
    <section className="med-views" aria-label="Vistas del escenario">
      <Tabs items={items} value={current} onChange={(id) => set({ stage: id })} label="Vista del escenario" panelId="med-view" className="tabs med-view-tabs" />
      <div id="med-view" role="tabpanel" className="med-view-body" data-view={current} tabIndex={0} aria-label={def.hint}><View {...props} /></div>
    </section>
  );
}
