import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const changeDataCapture: SimulationModule = {
  meta: {
    id: 'change-data-capture',
    title: 'Carga completa, carga incremental y CDC',
    term: 'Full Load, Incremental Load & Change Data Capture',
    summary: 'Tres formas de copiar los cambios de un origen operacional: volver a leer todo, leer lo que superó una marca o leer el registro de transacciones; qué destino converge y cuál diverge.',
    topics: ['Carga completa', 'Carga incremental y watermark', 'Log de transacciones', 'Reconciliación'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
