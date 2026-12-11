import { STAGE_REGISTRY } from '../../content/stages';
import '../../styles/views/comparator.css';
import type { StageViewProps } from './types';

/**
 * Vista $id (agente D2, Incremento D): marcador hasta que se implemente. Sustituya el cuerpo por la vista real, que lee
 * props.view (ejecución congelada), calcula con state/models/comparator.ts y respeta props.hidden y props.locked.
 */
export function ComparatorView(_props: StageViewProps) {
  const { label } = STAGE_REGISTRY.comparator;
  return (
    <div className="dg-pending" data-testid="view-pending-comparator">
      <h3>{label}</h3>
      <p>Vista en preparación.</p>
    </div>
  );
}