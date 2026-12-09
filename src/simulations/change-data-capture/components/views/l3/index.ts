import type { StageViewDef } from '../types';
import { boundaryView } from './BoundaryView';
import { checkpointView } from './CheckpointView';
import { orderView } from './OrderView';
import { recoveryView } from './RecoveryView';

/** Vistas de la línea de trabajo L3 (capítulos 10 a 12): cada una es un `StageViewDef` en su propio archivo de esta carpeta. */
export const l3Views: readonly StageViewDef[] = [orderView, checkpointView, recoveryView, boundaryView];
