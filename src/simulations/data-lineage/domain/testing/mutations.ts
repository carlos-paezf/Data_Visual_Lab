/**
 * Mutación focalizada, LADO MOTOR (línea B1). Catálogo de los ganchos de `EngineHooks`: cada uno rompe UNA garantía del
 * motor y alguna prueba debe detectarlo (spec §19). En producción los ganchos son `undefined`.
 *
 * Los ganchos del lado consulta (`QueryHooks`) los interpretan B2/B3 y se catalogan aparte; este archivo no los toca.
 * Solo para pruebas: ningún archivo de producción lo importa.
 */
import type { EngineHooks } from '../types';

export interface EngineMutation {
  readonly id: keyof EngineHooks;
  readonly hooks: EngineHooks;
  /** Garantía que rompe. */
  readonly breaks: string;
}

export const ENGINE_MUTATIONS: readonly EngineMutation[] = [
  { id: 'skipDedupe', hooks: { skipDedupe: true }, breaks: 'A2/I2: los duplicados dejan de excluirse y inflan los agregados (S0: Bogotá 275 000)' },
  { id: 'dropFilterEdges', hooks: { dropFilterEdges: true }, breaks: 'I6/I15: se omiten las aristas `filter` y el bit de procedencia FILTER' },
];
