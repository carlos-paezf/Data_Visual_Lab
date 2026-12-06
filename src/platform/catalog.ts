import { batchVsStreaming } from '../simulations/batch-vs-streaming';
import type { CatalogEntry, SimulationMeta, SimulationModule } from './contracts';

const planned = (id: string, title: string, term: string, summary: string, topics: string[]): CatalogEntry =>
  ({ status: 'planned', meta: { id, title, term, summary, topics } satisfies SimulationMeta });

/**
 * Catálogo de la biblioteca. Solo `batch-vs-streaming` está implementado.
 * Las entradas `planned` reservan el tema y su alcance previsto; no tienen código.
 */
export const CATALOG: CatalogEntry[] = [
  { status: 'available', module: batchVsStreaming },
  planned('etl-vs-elt', 'ETL frente a ELT', 'ETL vs. ELT',
    'Dónde ocurre la transformación y qué implica para el costo, la trazabilidad y el reproceso.',
    ['Extracción', 'Transformación', 'Carga', 'Reproceso']),
  planned('data-quality', 'Calidad e integridad de datos', 'Data Quality & Integrity',
    'Reglas de validación, dimensiones de calidad y efecto de los datos defectuosos aguas abajo.',
    ['Completitud', 'Unicidad', 'Validez', 'Integridad referencial']),
  planned('integration-vs-federation', 'Integración frente a federación', 'Data Integration vs. Data Federation',
    'Copiar los datos a un destino común o consultarlos en su origen: latencia, consistencia y carga.',
    ['Consolidación', 'Virtualización', 'Consistencia']),
  planned('medallion', 'Arquitectura Medallion', 'Medallion Architecture',
    'Refinamiento por capas (bronce, plata, oro) y qué garantiza cada una.',
    ['Capas', 'Refinamiento', 'Contratos de datos']),
  planned('cdc', 'Captura de datos de cambio', 'Change Data Capture (CDC)',
    'Propagación de inserciones, actualizaciones y borrados desde el registro de transacciones.',
    ['Log de transacciones', 'Orden', 'Instantánea inicial']),
  planned('warehouse-lake-lakehouse', 'Data Warehouse, Data Lake y Lakehouse', 'Data Warehouse vs. Data Lake vs. Lakehouse',
    'Esquema en escritura o en lectura, formatos, gobierno y tipos de carga de trabajo.',
    ['Schema-on-write', 'Schema-on-read', 'Formatos de tabla']),
  planned('data-lineage', 'Linaje de datos', 'Data Lineage',
    'Recorrido de un dato desde su origen hasta su consumo y análisis de impacto de un cambio.',
    ['Trazabilidad', 'Análisis de impacto', 'Metadatos']),
  planned('data-governance', 'Gobernanza de datos', 'Data Governance',
    'Roles, políticas y controles aplicados a lo largo del ciclo de vida del dato.',
    ['Roles', 'Políticas', 'Clasificación', 'Retención']),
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
