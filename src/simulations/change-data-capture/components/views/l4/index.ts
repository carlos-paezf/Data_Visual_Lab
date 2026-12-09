import type { StageViewDef } from '../types';
import { retentionView } from './RetentionView';
import { schemasView } from './SchemasView';
import { windowView } from './WindowView';

/** Vistas de la línea de trabajo L4: Esquemas (cap. 13), Retención y recuperación y Checkpoint y retención (cap. 14). */
export const l4Views: readonly StageViewDef[] = [schemasView, retentionView, windowView];
