import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const batchVsStreaming: SimulationModule = {
  meta: {
    id: 'batch-vs-streaming',
    title: 'Procesamiento por lotes frente a procesamiento de flujos',
    term: 'Batch vs. Stream Processing',
    summary: 'La misma secuencia de eventos recorre tres arquitecturas sobre un reloj común: latencia, throughput, contrapresión, ventanas y garantías de entrega.',
    topics: ['Batch', 'Microbatch', 'Streaming', 'Backpressure', 'Ventanas', 'Semánticas de entrega'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
