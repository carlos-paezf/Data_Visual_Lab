import { batchVsStreaming } from '../simulations/batch-vs-streaming';
import { changeDataCapture } from '../simulations/change-data-capture';
import { dataGovernance } from '../simulations/data-governance';
import { dataLineage } from '../simulations/data-lineage';
import { dataQuality } from '../simulations/data-quality';
import { etlVsElt } from '../simulations/etl-vs-elt';
import { integrationVsFederation } from '../simulations/integration-vs-federation';
import { medallion } from '../simulations/medallion';
import { warehouseLakeLakehouse } from '../simulations/warehouse-lake-lakehouse';
import type { CatalogEntry, SimulationMeta, SimulationModule } from './contracts';

const planned = (id: string, title: string, term: string, summary: string, topics: string[]): CatalogEntry =>
  ({ status: 'planned', meta: { id, title, term, summary, topics } satisfies SimulationMeta });

/**
 * Catálogo de la biblioteca. `batch-vs-streaming`, `etl-vs-elt`, `data-quality` e `integration-vs-federation`, `medallion`, `change-data-capture`, `warehouse-lake-lakehouse` y `data-lineage` (capítulos 1 a 16 de la Fase 9) están implementados.
 * `data-governance` está disponible con sus 16 capítulos; su publicación definitiva se decide en el Incremento E (revisiones R1 a R4, docs/data-governance/especificacion.md A.18).
 * Las entradas `planned` reservan el tema y su alcance previsto; no tienen código.
 */
export const CATALOG: CatalogEntry[] = [
  { status: 'available', module: batchVsStreaming },
  { status: 'available', module: etlVsElt },
  { status: 'available', module: dataQuality },
  { status: 'available', module: integrationVsFederation },
  { status: 'available', module: medallion },
  { status: 'available', module: changeDataCapture },
  { status: 'available', module: warehouseLakeLakehouse },
  { status: 'available', module: dataLineage },
  { status: 'available', module: dataGovernance },
  planned('mdm', 'Gestión de datos maestros', 'Master Data Management (MDM)',
    'Emparejamiento, fusión y supervivencia de registros para obtener una versión única de una entidad.',
    ['Emparejamiento', 'Registro dorado', 'Supervivencia']),
  planned('dataops', 'DataOps y observabilidad', 'DataOps & Data Observability',
    'Señales de salud de un pipeline (frescura, volumen, esquema) y respuesta ante incidentes.',
    ['Frescura', 'Volumen', 'Esquema', 'Alertas']),
];

/** Módulo disponible con ese identificador dentro de un catálogo. */
export const findModule = (catalog: readonly CatalogEntry[], id: string): SimulationModule | undefined => {
  const entry = catalog.find((e) => e.status === 'available' && e.module.meta.id === id);
  return entry?.status === 'available' ? entry.module : undefined;
};

export const availableModule = (id: string): SimulationModule | undefined => findModule(CATALOG, id);
