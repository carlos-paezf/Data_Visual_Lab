import { STAGE_REGISTRY } from '../../content/stages';
import '../../styles/views/impact.css';
import type { StageViewProps } from './types';

/**
 * Vista $id (agente D3, Incremento D): marcador hasta que se implemente. Sustituya el cuerpo por la vista real, que lee
 * props.view (ejecución congelada), calcula con state/models/impact.ts y respeta props.hidden y props.locked.
 */
export function ImpactView(_props: StageViewProps) {
  const { label } = STAGE_REGISTRY.impact;
  return (
    <div className="dg-pending" data-testid="view-pending-impact">
      <h3>{label}</h3>
      <p>Vista en preparación.</p>
    </div>
  );
}