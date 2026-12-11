import { MATRIX, activation } from '../../domain';
import { defineScript } from '../../state/script';

/**
 * Guiones del capítulo 15 (agente D3). Viven aparte de `ch15.ts` para que el modelo de la vista `indicators` pueda leerlos sin crear
 * un ciclo de importaciones (el capítulo importa el modelo para sus cifras).
 *
 * `CH15_SCRIPT`: el incidente 1 (M26) dentro de una ejecución con otras solicitudes, para que los indicadores tengan con qué compararse.
 * `CH15_BASELINE`: la MISMA ejecución sin el rol de más (solo la solicitud previa de M26, que sale de la matriz). Se ejecuta una vez
 * (`runScript`) y solo sirve para mostrar el efecto del incidente en el índice de mínimo privilegio (en qué sentido se mueve lo dice el modelo, no esta nota).
 */
const COMMON = ['M01', 'M03', 'M05', 'M09'];

export const CH15_SCRIPT = defineScript({
  cases: [...COMMON, 'M26'],
  // M26 ya asigna el rol `custodian` a U-ANA; esta activación solo deja constancia del incidente 1 en el registro de incidentes.
  extraEvents: [activation('excessive-permissions', 1, 1)],
});

const BEFORE_ROLE = MATRIX.find((c) => c.id === 'M26')!.events.filter((e) => e.kind === 'request' && e.request.id === 'M26-sin-rol');

export const CH15_BASELINE = defineScript({ cases: COMMON, extraEvents: BEFORE_ROLE });
