import type { StageViewDef } from '../types';
import { lab16View } from './LabView';
import { governanceView } from './GovernanceView';
import { reconMatrixView } from './ReconMatrixView';

/** Vistas de la línea de trabajo L5: capítulo 15 (matriz y gobernanza) y capítulo 16 (laboratorio). */
export const l5Views: readonly StageViewDef[] = [reconMatrixView, governanceView, lab16View];
