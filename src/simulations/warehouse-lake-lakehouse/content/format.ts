import type { ProfileId, TraceLocation } from '../domain';

/** Entero con «.» como separador de miles (COP): 280000 → «280.000». */
export const fmtInt = (n: number): string => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
};

export const NOT_AVAILABLE = 'no disponible';

export const PROFILE_LABEL: Readonly<Record<ProfileId, string>> = { warehouse: 'Warehouse', lake: 'Lake', lakehouse: 'Lakehouse' };
export const PROFILE_GLYPH: Readonly<Record<ProfileId, string>> = { warehouse: 'W', lake: 'L', lakehouse: 'LH' };

export const LOCATION_LABEL: Readonly<Record<TraceLocation, string>> = {
  storage: 'Almacenamiento', metadata: 'Metadatos de tabla', catalog: 'Catálogo', engine: 'Motor', compute: 'Cómputo',
};

export const COUNTER_LABEL: Readonly<Record<string, string>> = {
  tablesResolved: 'Tablas resueltas', metadataObjects: 'Objetos de metadatos', deleteFilesDeclared: 'Archivos de borrado declarados',
  filesCandidates: 'Archivos candidatos', filesSkippedByPartition: 'Archivos descartados por partición', filesSkippedByStats: 'Archivos descartados por estadísticas',
  statsIgnoredStale: 'Estadísticas ignoradas (desactualizadas)', filesOpened: 'Archivos abiertos', footersRead: 'Pies leídos',
  groupsSkipped: 'Grupos descartados', groupsRead: 'Grupos leídos', columnsRead: 'Columnas leídas', rowsExamined: 'Filas examinadas',
  rowsAfterPushdown: 'Filas tras pushdown', deleteFilesRead: 'Archivos de borrado leídos', bytesSimulated: 'Bytes SIMULADOS',
  rowsIn: 'Filas de entrada', rowsOut: 'Filas de salida', groupsOut: 'Grupos de salida', rowsReturned: 'Filas devueltas',
  recordsArrived: 'Registros llegados', bytesWritten: 'Bytes escritos (simulados)', validSoFar: 'Válidos hasta aquí', rejectedSoFar: 'Rechazados hasta aquí',
  duplicatesSoFar: 'Duplicados hasta aquí', filesWritten: 'Archivos escritos', rowsWritten: 'Filas escritas', deleteFilesWritten: 'Archivos de borrado escritos',
  filesRemoved: 'Archivos quitados', baseVersion: 'Versión base', candidateVersion: 'Versión candidata', published: 'Publicada (1 = sí)',
  expected: 'Versión esperada', actual: 'Versión vigente', swapped: 'Intercambio realizado (1 = sí)', versionId: 'Versión', retries: 'Reintentos',
  expired: 'Versiones expiradas', retained: 'Versiones retenidas', deleted: 'Archivos eliminados', keptReferenced: 'Archivos conservados por referencia', restoredFrom: 'Restaurada desde la versión',
};

export const OPERATOR_LABEL: Readonly<Record<string, string>> = {
  ResolveTable: 'Resolver tabla', ResolveMetadata: 'Resolver metadatos', ListOrSelectFiles: 'Listar o seleccionar archivos',
  PartitionPrune: 'Poda de particiones (partition pruning)', FileSkip: 'Descarte de archivos por estadísticas (data skipping)',
  OpenFile: 'Abrir archivos', RowGroupSkip: 'Descarte de grupos de filas (data skipping)', Scan: 'Leer (scan, con pushdown)', Filter: 'Filtrar',
  Join: 'Unir con la dimensión', Aggregate: 'Agregar', Sort: 'Ordenar', Result: 'Resultado',
};

export const STEP_KIND_LABEL: Readonly<Record<string, string>> = {
  ingest: 'Llega el archivo bruto', validate: 'Validar un registro', 'create-table': 'Crear la tabla', 'write-files': 'Escribir archivos candidatos',
  'build-version': 'Construir la versión candidata', 'cas-publish': 'Publicar (compare-and-swap sobre current)', 'cas-failed': 'Publicación rechazada (CAS fallido)',
  'lake-put': 'Poner un objeto en el almacén', 'lake-remove': 'Quitar un objeto del almacén', maintenance: 'Mantenimiento', 'query-operator': 'Operador de la consulta',
  'query-unavailable': 'Consulta no disponible', 'query-error': 'Consulta con error', verdict: 'Comparación con el oráculo',
  inspect: 'Inspeccionar un objeto', catalog: 'Operación del catálogo', 'schema-reject': 'Intentar escribir un lote en la tabla', 'schema-change': 'Cambio de esquema',
  compute: 'Simular el cómputo', cost: 'Calcular el costo ilustrativo', access: 'Decisión de acceso', 'lab-stage': 'Etapa del laboratorio', incident: 'Incidente simulado',
};

export const VERDICT_LABEL: Readonly<Record<string, string>> = { equivalent: 'equivalente al oráculo', divergent: 'DIVERGENTE del oráculo', 'not-evaluable': 'no evaluable' };
export const VERDICT_GLYPH: Readonly<Record<string, string>> = { equivalent: '✓', divergent: '⚠', 'not-evaluable': '?' };

/** Texto de un valor de métrica: `null` se muestra siempre como «no disponible», nunca como 0. */
export const metricText = (v: number | null, format: (n: number) => string = fmtInt): string => (v === null ? NOT_AVAILABLE : format(v));

/** Política de esquema de cada perfil (D.4), en palabras del módulo. */
export const SCHEMA_POLICY_LABEL: Readonly<Record<string, string>> = {
  'on-write': 'esquema declarado al escribir (schema-on-write)',
  'on-read-or-contract': 'esquema aplicado al leer, con esquema de lectura declarado y reglas previas (schema-on-read)',
  'table-metadata': 'esquema de tabla en los metadatos más esquema de cada archivo',
};
export const TRANSACTIONS_LABEL: Readonly<Record<string, string>> = {
  'engine-acid': 'ACID del motor sobre tablas gestionadas',
  none: 'ninguna a nivel de tabla: escribir un objeto lo hace visible al listar',
  'atomic-pointer-swap': 'commit atómico por intercambio del puntero de versión',
};
export const STATS_SOURCE_LABEL: Readonly<Record<string, string>> = {
  'segment-catalog+footer': 'metadatos de segmento en el catálogo gestionado',
  footer: 'pie del archivo (hay que abrirlo)',
  'manifest+footer': 'manifiesto de tabla más pie del archivo',
};
export const STORAGE_LABEL: Readonly<Record<string, string>> = { segments: 'segmentos gestionados por el motor', objects: 'objetos y archivos en un almacén' };
