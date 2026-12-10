import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const integrationVsFederation: SimulationModule = {
  meta: {
    id: 'integration-vs-federation',
    title: 'Integración frente a federación',
    term: 'Data Integration vs. Data Federation',
    summary: 'Copiar los datos a un destino común o consultarlos en su origen: latencia, consistencia y carga.',
    topics: ['Consolidación', 'Virtualización', 'Consistencia'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
