/**
 * Lenguaje de la narrativa del estudiante (R3-02): rótulos en español del dominio y formateadores por tipo de dato.
 *
 * Los pasos de la ejecución llevan datos internos (claves camelCase, identificadores en inglés, booleanos, objetos anidados).
 * Nada de eso se muestra tal cual: `fmtValue` convierte cada valor según su tipo (entero con miles, sí/no, listas, costos en
 * «unidades de costo ilustrativas», «no aplica» cuando el dato no existe en ese paso) y `humanText` limpia los textos libres que
 * produce el dominio. El código JSON/SQL del panel lateral NO pasa por aquí: es código y sigue siendo técnico.
 */
import type { Json } from '../domain';

const fmtGroups = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Entero con «.» como separador de miles (COP): 280000 → «280.000». */
export const fmtN = (n: number): string => {
  const s = fmtGroups(String(Math.abs(Math.round(n))));
  return n < 0 ? `-${s}` : s;
};

/** Decimal en español (coma decimal, hasta `max` decimales sin ceros finales): 2206.6 → «2.206,6». */
export function fmtDec(n: number, max = 3): string {
  const fixed = Math.abs(n).toFixed(max).replace(/\.?0+$/, '');
  const [int, dec] = fixed.split('.');
  return `${n < 0 ? '-' : ''}${fmtGroups(int)}${dec ? `,${dec}` : ''}`;
}

/** Costo: las cifras del dominio están en milésimas de unidad (`milli`); se muestran en «unidades de costo ilustrativas». */
export const fmtCost = (milli: number): string => `${fmtDec(milli / 1000)} unidades de costo ilustrativas`;

export const NOT_APPLICABLE = 'no aplica';

/** Rótulo de cada clave de dato de un paso (entrada, resultado, métrica). */
export const KEY_LABEL: Readonly<Record<string, string>> = {
  // ingesta y validación
  file: 'Archivo', source: 'Origen', records: 'Registros', rows: 'Filas', bytes: 'Bytes simulados', path: 'Ruta', record: 'Registro', txn: 'Transacción',
  cliente: 'Cliente', importe: 'Importe', fecha: 'Fecha', status: 'Estado', rule: 'Regla', reason: 'Motivo', detail: 'Detalle', query: 'Consulta',
  // escrituras, versiones y publicación
  write: 'Escritura', kind: 'Tipo', mode: 'Modo', policy: 'Política ante conflictos', operation: 'Operación', writer: 'Escritor', reader: 'Lector', read: 'Lectura',
  baseVersion: 'Versión base', candidateVersion: 'Versión candidata', published: 'Publicada', expected: 'Versión esperada', actual: 'Versión vigente', swapped: 'Intercambio realizado',
  versionId: 'Versión', retries: 'Reintentos', toVersion: 'Versión de destino', restoredFrom: 'Restaurada desde la versión', table: 'Tabla', tableId: 'Tabla', version: 'Versión',
  filesWritten: 'Archivos escritos', bytesWritten: 'Bytes escritos (simulados)', rowsWritten: 'Filas escritas', deleteFilesWritten: 'Archivos de borrado escritos',
  filesRemoved: 'Archivos quitados', filesRewritten: 'Archivos reescritos', segments: 'Segmentos', change: 'Cambio', fieldId: 'Identificador del campo', to: 'Hacia',
  schemaId: 'Identificador del esquema', columns: 'Columnas', name: 'Nombre', rowsOffered: 'Filas ofrecidas', versionBefore: 'Versión antes', versionAfter: 'Versión después',
  current: 'Versión vigente', orphans: 'Archivos huérfanos', orphansAfterClean: 'Huérfanos tras la limpieza', conflictKeys: 'Claves en conflicto', conflicts: 'Conflictos',
  interveningVersions: 'Versiones intermedias', baseIsCurrent: 'La base es la vigente', fault: 'Fallo inyectado', pinned: 'Versión fijada', snapshotVersion: 'Versión del snapshot',
  expired: 'Versiones expiradas', retained: 'Versiones retenidas', deleted: 'Archivos eliminados', keptReferenced: 'Archivos conservados por referencia', keepLast: 'Versiones a conservar',
  olderThanTicks: 'Antigüedad mínima (ticks)', versionsRetained: 'Versiones retenidas', protectedByThreshold: 'Archivos protegidos por el umbral', thresholdTicks: 'Umbral (ticks)',
  // consulta
  tablesResolved: 'Tablas resueltas', metadataObjects: 'Objetos de metadatos', deleteFilesDeclared: 'Archivos de borrado declarados', filesCandidates: 'Archivos candidatos',
  filesSkippedByPartition: 'Archivos descartados por partición', filesSkippedByStats: 'Archivos descartados por estadísticas', statsIgnoredStale: 'Estadísticas ignoradas (desactualizadas)',
  filesOpened: 'Archivos abiertos', footersRead: 'Pies leídos', groupsSkipped: 'Grupos descartados', groupsRead: 'Grupos leídos', columnsRead: 'Columnas leídas', rowsExamined: 'Filas examinadas',
  rowsAfterPushdown: 'Filas tras pushdown', deleteFilesRead: 'Archivos de borrado leídos', bytesSimulated: 'Bytes SIMULADOS', rowsIn: 'Filas de entrada', rowsOut: 'Filas de salida',
  groupsOut: 'Grupos de salida', rowsReturned: 'Filas devueltas', predicates: 'Condiciones de filtro', statsPolicy: 'Uso de estadísticas', projection: 'Columnas leídas',
  pushdown: 'Filtrado en el origen (pushdown)', groupBy: 'Agrupar por', aggregates: 'Agregaciones', dim: 'Dimensión', on: 'Clave de unión', operator: 'Operador', params: 'Parámetros',
  planMatchesTrace: 'El plan coincide con la traza', traceOperatorId: 'Operador de la traza', counters: 'Contadores', files: 'Archivos', opened: 'Abierto', decision: 'Decisión',
  mechanism: 'Mecanismo', statsIgnored: 'Estadísticas ignoradas', partition: 'Partición', architecture: 'Arquitectura', keys: 'Claves', failedAt: 'Falló en el operador',
  oracle: 'Oráculo', rowsExpected: 'Filas esperadas', rowsLoaded: 'Filas cargadas',
  // almacenamiento, formatos, partición y catálogo
  action: 'Acción', jobStep: 'Paso del trabajo', format: 'Formato', structure: 'Estructura', tabular: 'Tabular', sizeBytes: 'Tamaño (bytes simulados)', footerBytes: 'Bytes del pie',
  groups: 'Grupos de filas', columnar: 'Columnar', typed: 'Con tipos', fieldIds: 'Identificadores de campo', groupStats: 'Estadísticas por grupo', partitionBy: 'Particionar por',
  rowsPerFile: 'Filas por archivo', smallFileRows: 'Filas de un archivo pequeño', maxPartitions: 'Máximo de particiones', partitions: 'Particiones', smallFiles: 'Archivos pequeños',
  emptyPartitions: 'Particiones vacías', skew: 'Sesgo', exploded: 'Explosión de particiones', explosionReason: 'Motivo de la explosión', folders: 'Carpetas', question: 'Pregunta',
  exposedAsFiles: 'Visible como archivos', segmentsManagedByEngine: 'Segmentos gestionados por el motor', location: 'Ubicación', schemaDeclaredBy: 'Esquema declarado por',
  appliedAt: 'Aplicado en', activeFiles: 'Archivos activos', registeredAt: 'Registrada en', registeredVersion: 'Versión registrada', findings: 'Hallazgos', paths: 'Rutas',
  catalogVersion: 'Versión del catálogo', currentVersion: 'Versión vigente', id: 'Identificador',
  // cómputo y costo
  profile: 'Perfil', optimizations: 'Optimizaciones', metadataOps: 'Operaciones de metadatos', serviceMs: 'Tiempo de servicio simulado', clients: 'Clientes simultáneos', queueLimit: 'Límite de la cola',
  units: 'Unidades de cómputo', slotsPerUnit: 'Plazas por unidad', slots: 'Plazas', completed: 'Completadas', rejected: 'Rechazadas', maxQueueDepth: 'Profundidad máxima de la cola',
  maxWaitMs: 'Espera máxima simulada', maxResponseMs: 'Respuesta máxima simulada', makespanMs: 'Duración total simulada', overloaded: 'Sobrecarga', overloadReason: 'Motivo de la sobrecarga',
  requestedUnits: 'Unidades solicitadas', allowed: 'Permitido', accepted: 'Aceptada', storage: 'Almacenamiento', engines: 'Motores', unit: 'Unidad', parameters: 'Parámetros', formula: 'Fórmula',
  workload: 'Carga de trabajo', components: 'Componentes', options: 'Opciones', budgetMilli: 'Presupuesto', optionsEvaluated: 'Opciones evaluadas', feasibleOptions: 'Opciones factibles',
  model: 'Modelo', workloads: 'Cargas de trabajo', workloadId: 'Carga de trabajo', title: 'Título', winner: 'Ganadora', winnerTotalMilli: 'Costo total de la ganadora', totals: 'Totales',
  totalMilli: 'Costo total', feasible: 'Factible', parameter: 'Parámetro', from: 'Desde', label: 'Rótulo', changedWinners: 'Cargas cuyo ganador cambió', computeUnits: 'Unidades de cómputo',
  storagePricePct: 'Precio de almacenamiento (%)', readPricePct: 'Precio de lectura (%)', computePricePct: 'Precio de cómputo (%)', totalCostMilli: 'Costo total', lines: 'Conceptos',
  quantity: 'Cantidad', priceMilli: 'Precio unitario', milli: 'Costo', option: 'Opción', tally: 'Recuento de ganadoras', distinct: 'Ganadoras distintas', none: 'Ninguna',
  warehouse: 'Warehouse', lake: 'Lake', lakehouse: 'Lakehouse', hybrid: 'Híbrido', simulatedMs: 'Tiempo simulado',
  // gobernanza
  roles: 'Roles', role: 'Rol', zones: 'Zonas', decisions: 'Decisiones', catalog: 'Catálogo',
  zone: 'Zona', object: 'Objeto', masked: 'Columnas enmascaradas', suppressed: 'Grupos suprimidos', minGroupSize: 'Tamaño mínimo de grupo', verdict: 'Veredicto del oráculo',
  rol: 'Rol', consulta: 'Consulta', intento: 'Intento', atributos: 'Atributos', classification: 'Clasificación', attribute: 'Atributo', level: 'Nivel', rank: 'Rango', mask: 'Máscara',
  retentionTicks: 'Retención (ticks)', rationale: 'Justificación', policies: 'Políticas', entry: 'Entrada de la bitácora', seq: 'Número', entriesSeen: 'Entradas vistas',
  clock: 'Reloj simulado (ticks)', objects: 'Objetos', affected: 'Objetos afectados', windows: 'Ventanas de retención (ticks)', cargas: 'Cargas de trabajo', fórmula: 'Fórmula',
  criterios: 'Criterios', governanceDoesNotDiscriminate: 'La gobernanza no discrimina entre perfiles', carga: 'Carga de trabajo', titulo: 'Título',
  // laboratorio e incidentes
  requested: 'Solicitado', capacity: 'Capacidad', official: 'Oficial', experimental: 'Experimental', requestedParameters: 'Parámetros solicitados', adjustments: 'Ajustes', reasons: 'Motivos',
  estimatedMs: 'Tiempo estimado simulado', warn: 'Aviso', param: 'Parámetro', stage: 'Etapa', value: 'Valor', distribution: 'Distribución', seed: 'Semilla', partitioning: 'Partición',
  physicalFiles: 'Archivos físicos', statistics: 'Estadísticas', tableFormat: 'Formato de tabla', operators: 'Operadores', partitionPruning: 'Poda de particiones', projectionPruning: 'Poda de columnas',
  dataSkipping: 'Descarte por estadísticas', predicatePushdown: 'Filtrado en el origen', writes: 'Escrituras', versions: 'Versiones', concurrentWriters: 'Escritores concurrentes',
  writeStrategy: 'Estrategia de escritura', commits: 'Commits', aborts: 'Abortos', compaction: 'Compactación', enabled: 'Activada', retentionKeepLast: 'Versiones conservadas',
  timeTravelV1: 'Viaje en el tiempo a la versión 1', metric: 'Métrica', expect: 'Se espera', registered: 'Registrada', holds: 'Se cumple', text: 'Texto', baseline: 'Referencia',
  executed: 'Ejecutada', incident: 'Incidente', key: 'Clave', configuration: 'Configuración', config: 'Configuración', summary: 'Resumen', preconditions: 'Precondiciones', cause: 'Causa',
  evidence: 'Evidencia', currentUnchanged: 'La versión vigente no cambió', total: 'Total', checks: 'Comprobaciones', expectation: 'Expectativa', allHold: 'Todas se cumplen', impact: 'Impacto',
  outcome: 'Resultado', committed: 'Confirmada', observedOutcome: 'Resultado observado', declaredOutcome: 'Resultado declarado', consistent: 'Consistente',
  enginesCompared: 'Motores comparados', priceBefore: 'Precio antes', priceAfter: 'Precio después', parametersRequested: 'Parámetros solicitados', recordsGenerated: 'Registros generados', targetFileBytes: 'Tamaño objetivo del archivo (bytes simulados)',
  rowsPerPartition: 'Filas por partición', filesRegistered: 'Archivos registrados', filesColumns: 'Columnas de los archivos', fileVersion: 'versión del archivo', variant: 'Variante', note: 'Nota',
  // métricas del dominio
  recordsArrived: 'Registros llegados', validSoFar: 'Válidos hasta aquí', rejectedSoFar: 'Rechazados hasta aquí', duplicatesSoFar: 'Duplicados hasta aquí',
};

/** Valores internos (identificadores en inglés o abreviados) con su texto en español. Aplica a valores de texto completos. */
export const VALUE_LABEL: Readonly<Record<string, string>> = {
  // tipos de escritura, modo y política
  append: 'añadir (append)', update: 'actualizar', delete: 'borrar', merge: 'fusionar (merge)', schema: 'cambio de esquema', overwrite: 'sobrescribir', compact: 'compactar',
  cow: 'Copy-on-Write', mor: 'Merge-on-Read', abort: 'abortar', retry: 'reintentar', 'fail-on-any': 'fallar ante cualquier cambio concurrente',
  // operaciones
  'write-candidate-files': 'escribir los archivos candidatos', 'build-candidate-version': 'construir la versión candidata', 'cas-current': 'publicar con compare-and-swap sobre la versión vigente',
  'rebase-and-rewrite': 'rebasar sobre la versión vigente y reescribir', rollback: 'restaurar una versión anterior', 'create-table': 'crear la tabla', 'expire-versions': 'expirar versiones',
  'delete-expired-files': 'eliminar los archivos de versiones expiradas', 'clean-orphans': 'limpiar archivos huérfanos', 'clean-orphans-then-retry': 'limpiar los huérfanos y reintentar',
  // consulta
  table: 'metadatos de tabla', 'lake-listing': 'listado de la carpeta', 'lake-catalog': 'catálogo técnico', manifest: 'manifiesto', listing: 'listado de la carpeta', catalog: 'catálogo',
  safe: 'solo estadísticas vigentes (seguro)', partition: 'partición', stats: 'estadísticas', none: 'ninguno', read: 'leído', discarded: 'descartado', current: 'vigente',
  // formatos y estructura
  csv: 'CSV', json: 'JSON', parquet: 'Parquet', avro: 'Avro', opaque: 'opaco', segment: 'segmento gestionado',
  // estados y motivos
  aborted: 'abortada', rejected: 'rechazada', committed: 'confirmada', unavailable: 'no disponible', error: 'error', ok: 'correcta', normalized: 'normalizada', accepted: 'aceptado', effective: 'efectivo',
  conflict: 'conflicto', invariant: 'regla de integridad', 'schema-incompatible': 'esquema incompatible', 'failure-before-cas': 'fallo antes del CAS', 'before-cas': 'antes del CAS',
  'versioning-not-supported': 'el perfil no conserva versiones', expired: 'expirada', 'store-lost': 'almacén perdido', 'insufficient-metadata': 'metadatos insuficientes', cataloged: 'catalogada',
  'stale-catalog': 'catálogo desactualizado', 'file-outside-publication': 'archivo fuera de la publicación', identifier: 'identificador', dimension: 'dimensión', measure: 'medida',
  'invalid-query': 'consulta inválida', unauthorized: 'no autorizada', converges: 'converge', lower: 'menor', equivalent: 'equivalente', divergent: 'divergente', 'not-evaluable': 'no evaluable',
  denied: 'rechazado', allowed: 'permitido', complete: 'completas', uniform: 'uniforme', generation: 'generación de datos', physical: 'organización física', metadata: 'metadatos y estadísticas',
  planning: 'planificación', execution: 'ejecución de la consulta', oracle: 'comparación con el oráculo', valid: 'válido',
  // perfiles y ganadoras
  warehouse: 'Warehouse', lake: 'Lake', lakehouse: 'Lakehouse', hybrid: 'híbrido (Lake para los brutos, Warehouse para la capa servida)',
  // roles y zonas
  'data-owner': 'Data Owner', 'data-steward': 'Data Steward', 'platform-admin': 'Administrador de plataforma', 'data-engineer': 'Data Engineer', analyst: 'Analista', 'data-scientist': 'Data Scientist',
  auditor: 'Auditor', raw: 'bruto', published: 'publicado', 'audit-log': 'registro de auditoría',
  // conceptos de costo y etapas del laboratorio
  storage: 'almacenado', write: 'escrito', transfer: 'transferencia', filesOpened: 'archivos abiertos', compute: 'cómputo', queryFixed: 'costo fijo por consulta', retention: 'retención', compaction: 'compactación',
  transactions: 'transacciones', versioning: 'versionado y retención',
};

/** Identificadores internos con guion que se traducen cuando aparecen dentro de un texto (se excluyen los términos del módulo: schema-on-write/read). */
const HYPHEN_IDS: ReadonlySet<string> = new Set(['fail-on-any', 'invalid-query', 'store-lost', 'versioning-not-supported', 'failure-before-cas', 'before-cas', 'schema-incompatible', 'insufficient-metadata', 'stale-catalog', 'file-outside-publication', 'not-evaluable', 'write-candidate-files', 'build-candidate-version', 'cas-current', 'rebase-and-rewrite', 'expire-versions', 'delete-expired-files', 'clean-orphans', 'clean-orphans-then-retry', 'create-table', 'lake-listing', 'lake-catalog']);

/** Texto de un identificador de plan «opN» de la traza. */
const OPERATOR_ID = /^op(\d+)$/;

/** Rótulo de un componente de la ejecución (R3-08: «Oracle» → «Oráculo»; nada de nombres de código). */
export const COMPONENT_LABEL: Readonly<Record<string, string>> = {
  landing: 'Zona de aterrizaje', rules: 'Reglas de validación', writer: 'Escritor', 'table-format': 'Formato de tabla', Oracle: 'Oráculo', 'object-store': 'Almacén de objetos',
  QueryEngine: 'Motor de consultas', 'managed-storage': 'Almacenamiento gestionado', 'schema-on-write': 'Validación del esquema de la tabla', 'managed-segments': 'Segmentos gestionados',
  'schema-on-read': 'Aplicación del esquema de lectura', 'technical-catalog': 'Catálogo técnico', 'file-reader': 'Lector de archivos', 'partition-metrics': 'Métricas de partición', 'read-schema': 'Esquema de lectura',
  'conflict-check': 'Verificación de conflictos', 'snapshot-reader': 'Lector de snapshot', 'schema-check': 'Verificación de esquema', DemandProbe: 'Sonda de demanda',
  QueueSimulator: 'Simulador de cola', ManualScaling: 'Escalado manual', SharedStorageEngines: 'Motores sobre almacenamiento compartido', CostModel: 'Modelo de costo',
  WorkloadEvaluator: 'Evaluador de cargas de trabajo', AssumptionChange: 'Cambio de supuesto', 'role-policies': 'Políticas de rol', 'access-decision': 'Decisión de acceso',
  'governed-read': 'Lectura gobernada', classification: 'Clasificación de atributos', 'audit-trail': 'Bitácora de auditoría', 'audit-review': 'Revisión de la bitácora',
  'retention-impact': 'Impacto de la retención', 'decision-criteria': 'Criterios de decisión', 'decision-by-criteria': 'Decisión por criterios', 'decision-summary': 'Resumen de decisiones',
};

/** Metadatos usados por un paso (D.13): rótulo en español. */
export function metadataLabel(m: string): string {
  const manifest = /^manifest@V(\d+)$/.exec(m);
  if (manifest) return `manifiesto de la versión ${manifest[1]}`;
  const master = /^master:(.+)$/.exec(m);
  if (master) return `tabla maestra ${master[1]}`;
  const fixed: Record<string, string> = {
    snapshot: 'snapshot de la versión', manifest: 'manifiesto de tabla', 'table-metadata': 'metadatos de tabla', schema: 'esquema', 'schema-lectura': 'esquema de lectura', catalog: 'catálogo técnico',
  };
  return fixed[m] ?? m;
}

const lcFirst = (s: string): string => (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

/** Rótulo de una clave: las claves de datos (rutas, nombres de columna, expresiones) se conservan; las internas se traducen. */
export function labelKey(k: string, depth = 0, parent = ''): string {
  // Las claves de `decisions` son zonas (bruto, publicado, catálogo, registro de auditoría), no datos de un paso.
  const label = parent === 'decisions' ? (VALUE_LABEL[k] ?? k) : (KEY_LABEL[k] ?? VALUE_LABEL[k] ?? k);
  return depth > 0 ? lcFirst(label) : label;
}

const COST_KEY = /(?:Milli|^milli)$/;
const MS_KEY = /Ms$/;
const PCT_KEY = /Pct$/;
const BOOL_NUMBER_KEYS: ReadonlySet<string> = new Set(['published', 'swapped']);
const RAW_NUMBER_KEYS: ReadonlySet<string> = new Set(['seed', 'fieldId', 'schemaId', 'rank']);

/** Sustituye en un texto libre del dominio lo que no debe verse crudo: costos en milli-uc, claves camelCase, identificadores y booleanos. */
export function humanText(text: string): string {
  let t = text.replace(/(\d+(?:\.\d+)?)\s*milli-uc/g, (_m, n: string) => fmtCost(Number(n)));
  // Listas JSON dentro de un texto del dominio: ["T001","T002"] → T001, T002.
  t = t.replace(/\[((?:\s*"[^"]*"\s*,?)+)\]/g, (_m, inner: string) => inner.split(',').map((x) => x.trim().replace(/^"|"$/g, '')).filter(Boolean).join(', '));
  t = t.replace(/= null\b/g, '= no disponible');
  t = t.replace(/milli-uc \(milésimas de unidad de costo ilustrativa\)/g, 'unidades de costo ilustrativas');
  t = t.replace(/milli-uc enteras, milésimas de unidad de costo/g, 'unidades de costo, calculadas en milésimas enteras');
  t = t.replace(/\(milli-uc\)/g, '(unidades de costo ilustrativas)').replace(/en milli-uc/g, 'en unidades de costo ilustrativas').replace(/milli-uc/g, 'unidades de costo ilustrativas');
  // Identificadores de invariantes (I12, I21…): son de la guía docente, no de la narrativa del estudiante (R3-08).
  t = t.replace(/\s*\((?:invariantes?\s+)?I\d{1,2}(?:\s*(?:,|y)\s*I\d{1,2})*\)/g, '').replace(/\binvariantes?\s+I\d{1,2}\b/g, 'la regla de integridad').replace(/\bI\d{1,2}\b/g, 'la regla de integridad');
  // Identificadores internos con guion que aparecen dentro de un texto del dominio.
  t = t.replace(/(?<![\w-])([a-z]+(?:-[a-z]+)+)(?![\w-])/g, (m) => (HYPHEN_IDS.has(m) ? VALUE_LABEL[m] : m));
  t = t.replace(/\b([a-z]+(?:[A-Z][a-z0-9]*)+)\b/g, (m) => (KEY_LABEL[m] ? lcFirst(KEY_LABEL[m]) : m));
  t = t.replace(/\b(?:true|false)\b/g, (m) => (m === 'true' ? 'sí' : 'no'));
  t = t.replace(/`([^`]+)`/g, (_m, inner: string) => VALUE_LABEL[inner] ?? inner);
  return t;
}

/** Formatea un valor de dato según su tipo (y la clave que lo contiene). */
export function fmtValue(v: Json | undefined, key = '', depth = 0): string {
  if (v === null || v === undefined) return NOT_APPLICABLE;
  if (typeof v === 'boolean') return v ? 'sí' : 'no';
  if (typeof v === 'number') {
    if (BOOL_NUMBER_KEYS.has(key)) return v === 1 ? 'sí' : 'no';
    if (COST_KEY.test(key)) return fmtCost(v);
    if (RAW_NUMBER_KEYS.has(key)) return String(v);
    if (MS_KEY.test(key) || key === 'simulatedMs') return `${fmtN(v)} ms simulados`;
    if (PCT_KEY.test(key)) return `${fmtN(v)} %`;
    return fmtN(v);
  }
  if (typeof v === 'string') {
    if (key === 'key' || key === 'metric' || key === 'param' || key === 'parameter') return KEY_LABEL[v] ? lcFirst(KEY_LABEL[v]) : (VALUE_LABEL[v] ?? v);
    const op = OPERATOR_ID.exec(v);
    if (op) return `operador ${op[1]}`;
    const direct = VALUE_LABEL[v];
    if (direct !== undefined && key !== 'path' && key !== 'name') return direct;
    return humanText(v);
  }
  if (Array.isArray(v)) {
    if (v.length === 0) return 'ninguno';
    const items = (v as Json[]).map((x) => fmtValue(x, key, depth + 1));
    const nested = (v as Json[]).some((x) => x !== null && typeof x === 'object');
    return nested ? items.join(' | ') : items.join(', ');
  }
  const entries = Object.entries(v);
  if (entries.length === 0) return 'ninguno';
  const body = entries.map(([k, x]) => `${labelKey(k, depth + 1, key)}: ${fmtValue(x, key === 'decisions' ? '' : k, depth + 1)}`).join(' · ');
  return depth > 0 || entries.length > 1 ? `(${body})` : body;
}

/** Un par «rótulo: valor» de un dato de paso, en el nivel superior de la narrativa. */
export const fmtPair = (k: string, v: Json | undefined): string => `${labelKey(k)}: ${fmtValue(v, k)}`;
