import { diagramView } from './DiagramView';
import { governanceView } from './GovernanceView';
import { lineageView } from './LineageView';
import { observabilityView } from './ObservabilityView';
import { schemaView } from './SchemaView';
import { incrementalViews } from './IncrementalViews';
import { versionViews } from './VersionViews';
import { backfillViews } from './BackfillViews';
import { productViews } from './ProductView';
import { contractView } from './ContractView';
import { gateView } from './GateView';
import { quarantineView } from './QuarantineView';
import { labView } from './LabView';
import type { StageViewDef } from './types';

export type { StageViewDef, StageViewProps } from './types';

/**
 * Registro de vistas del escenario. Para añadir una vista (E1–E4): cree `components/views/<Nombre>View.tsx` que exporte
 * un `StageViewDef` (id único, etiqueta, descripción y componente) y agregue aquí dos líneas, su import y su entrada. El
 * capítulo la nombra en `stage` o `stages` y `Stage` la muestra como pestaña. Una prueba comprueba que cada vista que declare
 * un capítulo exista y que el candado no filtre nada en ninguna.
 */
export const STAGE_VIEWS: readonly StageViewDef[] = [
  diagramView,
  schemaView,
  lineageView,
  governanceView,
  observabilityView,
  ...incrementalViews,
  ...versionViews,
  ...backfillViews,
  ...productViews,
  contractView,
  gateView,
  quarantineView,
  labView,
];

export const stageViewById = (id: string): StageViewDef | undefined => STAGE_VIEWS.find((v) => v.id === id);
