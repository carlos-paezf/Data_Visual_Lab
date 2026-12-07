/** El PRNG vive en `shared/random`; este módulo conserva la ruta histórica para los consumidores de Data Quality. */
export { createRng, deriveSeed } from '../../../shared/random/rng';
export type { Rng } from '../../../shared/random/rng';
