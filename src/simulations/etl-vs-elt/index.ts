import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const etlVsElt: SimulationModule = {
  meta: {
    id: 'etl-vs-elt',
    title: 'ETL frente a ELT',
    term: 'ETL vs. ELT',
    summary: 'Los mismos registros recorren dos tuberías con las mismas reglas: dónde se transforma, qué se conserva y qué ocurre con la calidad, el linaje y el reproceso.',
    topics: ['Extracción', 'Transformación', 'Carga', 'Calidad', 'Linaje', 'Reproceso'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
