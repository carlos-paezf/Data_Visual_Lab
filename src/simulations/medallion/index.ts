import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const medallion: SimulationModule = {
  meta: {
    id: 'medallion',
    title: 'Arquitectura Medallion',
    term: 'Medallion Architecture',
    summary: 'Datos que ganan calidad por capas: Bronze conserva el origen, Silver valida y Gold publica indicadores.',
    topics: ['Bronze, Silver y Gold', 'Quality Gates', 'Linaje'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
