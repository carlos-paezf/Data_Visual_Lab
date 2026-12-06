import type { CatalogEntry, SimulationModule } from '../../../src/platform/contracts';

/**
 * Fixture de segundo dominio: transformación tabular por pasos sobre el armazón compartido.
 * No está en el catálogo público ni en el build: solo lo cargan las pruebas.
 */
export const tabularModule: SimulationModule = {
  meta: {
    id: 'fixture-tabular',
    title: 'Transformación tabular (módulo de prueba)',
    term: 'Tabular transform fixture',
    summary: 'Fixture usado solo en las pruebas para verificar el armazón compartido con un dominio sin reloj simulado.',
    topics: ['Armazón', 'Reproducción por pasos'],
  },
  load: () => import('./TabularApp').then((m) => ({ default: m.TabularApp })),
};

export const tabularEntry: CatalogEntry = { status: 'available', module: tabularModule };
