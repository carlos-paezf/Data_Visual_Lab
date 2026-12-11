import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const dataLineage: SimulationModule = {
  meta: {
    id: 'data-lineage',
    title: 'Linaje de datos',
    term: 'Data Lineage',
    summary: 'El linaje no se dibuja: se deriva de lo que el motor ejecutó. Recorra un pipeline sintético hacia sus fuentes y hacia sus consumidores, separe metadatos de procedencia y vea cómo se arma el grafo operación por operación.',
    topics: ['Linaje ascendente y descendente', 'Metadatos y procedencia', 'Grafo de linaje', 'Estado de confirmación'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
