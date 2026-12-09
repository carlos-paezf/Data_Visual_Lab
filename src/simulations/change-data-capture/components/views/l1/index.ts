import type { StageViewDef } from '../types';
import { deletesView } from './DeletesView';
import { fullLoadView } from './FullLoadView';
import { incrementalView } from './IncrementalView';
import { mechanismsView } from './MechanismsView';

/** Vistas de la línea de trabajo L1: Full Load (cap. 3), Incremental (cap. 4), Mecanismos (cap. 5) y Eliminaciones (cap. 9). */
export const l1Views: readonly StageViewDef[] = [fullLoadView, incrementalView, mechanismsView, deletesView];
