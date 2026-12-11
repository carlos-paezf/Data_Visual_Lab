import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const dataQuality: SimulationModule = {
  meta: {
    id: 'data-quality',
    title: 'Calidad e integridad de datos',
    term: 'Data Quality & Integrity',
    summary: 'Reglas de validación sobre un conjunto de datos: qué registro incumple qué regla, qué no se pudo evaluar y cómo se calculan los indicadores de calidad.',
    topics: ['Completitud', 'Validez', 'Unicidad', 'Integridad referencial', 'Exactitud', 'Cobertura'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
