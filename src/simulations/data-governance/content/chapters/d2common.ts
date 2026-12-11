/**
 * Ayudantes de los capítulos 7 a 11 (agente D2): el incidente 3 (cambio de finalidad) como eventos propios del guion.
 * La solicitud de la campaña es la de M01 (la matriz no se copia: se lee) enviada por el punto de aplicación de la campaña.
 */
import { activation, MATRIX, PEPS, type ScenarioEvent } from '../../domain';

export const CAMPAIGN_REQUEST = 'M01-campana';

/** Activa el incidente 3 en t = 2 y lanza, en t = 3, la solicitud de M01 desde el punto de aplicación de la campaña. */
export function campaignEvents(): readonly ScenarioEvent[] {
  const m01 = MATRIX.find((c) => c.id === 'M01')!.events.find((e) => e.kind === 'request');
  if (!m01 || m01.kind !== 'request') throw new Error('La matriz no contiene la solicitud de M01.');
  return [activation('purpose-change', 2), { kind: 'request', t: 3, seq: 0, request: { ...m01.request, id: CAMPAIGN_REQUEST, t: 3, pep: PEPS.campaign } }];
}
