import { Tabs } from '../../../shared/ui/Tabs';
import type { StageId } from '../content/chapters';
import { useWll } from '../state/store';
import { ComparatorView } from './views/ComparatorView';
import { PruningView } from './views/PruningView';
import { QueryPlanView } from './views/QueryPlanView';
import type { StageViewProps } from './views/types';

interface StageDef { id: StageId; label: string; hint: string; Component: (p: StageViewProps) => React.ReactNode }

export const STAGE_VIEWS: readonly StageDef[] = [
  { id: 'comparator', label: 'Comparador de arquitecturas', hint: 'Los tres perfiles con los mismos datos, en cuatro estratos', Component: ComparatorView },
  { id: 'plan', label: 'Visor del plan', hint: 'Operadores de la ejecución con sus contadores', Component: QueryPlanView },
  { id: 'pruning', label: 'Inspector de poda', hint: 'Qué evita cada mecanismo y cuánto', Component: PruningView },
];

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
