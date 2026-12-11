import { STAGE_REGISTRY } from '../../content/stages';
import '../../styles/views/permissions.css';
import type { StageViewProps } from './types';

/**
 * Vista $id (agente D1, Incremento D): marcador hasta que se implemente. Sustituya el cuerpo por la vista real, que lee
 * props.view (ejecución congelada), calcula con state/models/permissions.ts y respeta props.hidden y props.locked.
 */
export function PermissionsView(_props: StageViewProps) {
  const { label } = STAGE_REGISTRY.permissions;
  return (
    <div className="dg-pending" data-testid="view-pending-permissions">
      <h3>{label}</h3>
      <p>Vista en preparación.</p>
    </div>
  );
}