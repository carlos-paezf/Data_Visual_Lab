/**
 * Registro de vistas del escenario. `StageId` se deriva de aquí: una vista nueva = una entrada en este registro, su modelo
 * en `state/model.ts`, su componente en `components/views/` y su línea en `STAGE_COMPONENTS` de `components/Stage.tsx`.
 * El Incremento D añadirá las demás vistas de la especificación (§9–17): raci, catalog, permissions, comparator, lifecycle,
 * grants, audit, impact, contract, indicators y lab.
 */
export const STAGE_REGISTRY = {
  engine: { label: 'Motor de políticas', hint: 'La solicitud, las políticas que aplican con su estado de tres valores, la decisión, las obligaciones, la entrega y la evidencia.' },
} as const;

export type StageId = keyof typeof STAGE_REGISTRY;
export const STAGE_IDS = Object.keys(STAGE_REGISTRY) as StageId[];
export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && Object.hasOwn(STAGE_REGISTRY, v);
