import { compareView } from './CompareView';
import { diagramView } from './DiagramView';
import { reconView } from './ReconView';
import { transactionsView } from './TransactionsView';
import { l1Views } from './l1';
import { l2Views } from './l2';
import { l3Views } from './l3';
import { l4Views } from './l4';
import { l5Views } from './l5';
import type { StageViewDef } from './types';

export type { StageViewDef, StageViewProps } from './types';

/**
 * Registro de vistas del escenario. Para añadir una vista: cree `components/views/<Nombre>View.tsx` que exporte un `StageViewDef`
 * (id único, etiqueta, descripción y componente) y agréguela aquí. El capítulo la nombra en `stage` o `stages` y `Stage` la muestra
 * como pestaña. Las líneas de trabajo L1 a L5 añaden vistas en `views/lN/index.ts` (que este archivo ya combina), sin editarlo. Una prueba comprueba que cada vista declarada exista y que el candado no filtre nada en ninguna.
 */
export const STAGE_VIEWS: readonly StageViewDef[] = [diagramView, compareView, reconView, transactionsView, ...l1Views, ...l2Views, ...l3Views, ...l4Views, ...l5Views];

export const stageViewById = (id: string): StageViewDef | undefined => STAGE_VIEWS.find((v) => v.id === id);
