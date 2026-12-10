import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const warehouseLakeLakehouse: SimulationModule = {
  meta: {
    id: 'warehouse-lake-lakehouse',
    title: 'Data Warehouse, Data Lake y Lakehouse',
    term: 'Data Warehouse vs. Data Lake vs. Lakehouse',
    summary: 'Tres perfiles arquitectónicos con los mismos datos y la misma consulta: qué cambia en lo que se guarda, quién declara el esquema, cómo se publica un cambio y cuánto trabajo evita cada optimización al leer.',
    topics: ['Perfiles de arquitectura', 'Formato de archivo y de tabla', 'Plan de consulta', 'Poda y estadísticas'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
