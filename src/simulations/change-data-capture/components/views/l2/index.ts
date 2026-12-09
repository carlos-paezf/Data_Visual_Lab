import type { StageViewDef } from '../types';
import { changeEventInspectorView } from './ChangeEventInspectorView';
import { logExplorerView } from './LogExplorerView';
import { snapshotInspectorView } from './SnapshotInspectorView';

/** Vistas de la línea de trabajo L2 (capítulos 6 a 8): cada una es un `StageViewDef` en su propio archivo de esta carpeta. */
export const l2Views: readonly StageViewDef[] = [logExplorerView, snapshotInspectorView, changeEventInspectorView];
