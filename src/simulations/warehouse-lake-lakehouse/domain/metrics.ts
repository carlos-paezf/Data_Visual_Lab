/**
 * Catálogo de métricas (D.13). Cada métrica lleva definición, unidad, alcance, fuente y limitación; «no disponible» es
 * `null` con motivo (nunca 0). Ningún valor simulado se presenta como bytes leídos por el navegador.
 */
import type { CommitOutcome, FileRef } from './contract';
import type { CostLine } from './cost';
import type { GovernanceSummary } from './governance';
import type { QueryResult } from './types';
import type { TableState } from './table';
import { classifyFiles } from './table';
import { deepFreeze } from './util';

export type MetricGroup = 'storage' | 'query' | 'transactions' | 'governance' | 'cost';

export interface MetricDef {
  readonly id: string;
  readonly group: MetricGroup;
  readonly label: string;
  readonly definition: string;
  readonly unit: string;
  readonly scope: string;
  /** Dónde se calcula (módulo o contador del dominio). */
  readonly source: string;
  readonly limitation: string;
}

const SIM = 'Valor simulado del modelo de tamaños (D.3); no son bytes leídos por el navegador.';
const m = (group: MetricGroup, id: string, label: string, definition: string, unit: string, scope: string, source: string, limitation: string): MetricDef => ({ id, group, label, definition, unit, scope, source, limitation });

export const METRIC_CATALOG: readonly MetricDef[] = deepFreeze([
  // Almacenamiento
  m('storage', 'logicalRecords', 'Registros lógicos', 'Filas que expone la versión vigente tras aplicar archivos de borrado.', 'filas', 'tabla', 'readTable (B2)', 'No existe para el Lake sin formato de tabla: se lee por listado y puede incluir duplicados.'),
  m('storage', 'physicalFiles', 'Archivos físicos simulados', 'Objetos de la carpeta de la tabla en el almacén, de cualquier estado.', 'archivos', 'almacén', 'classifyFiles (B2)', 'Cuenta objetos simulados, no archivos reales.'),
  m('storage', 'activeFiles', 'Archivos activos', 'Archivos que referencia la versión vigente.', 'archivos', 'versión vigente', 'classifyFiles (B2)', 'El estado se deriva de quien consulta; no se almacena en el archivo.'),
  m('storage', 'obsoleteFiles', 'Archivos obsoletos', 'Archivos de versiones retenidas o expiradas que la vigente ya no usa.', 'archivos', 'almacén', 'classifyFiles (B2)', 'Un archivo retenido sigue siendo necesario para time travel.'),
  m('storage', 'orphanFiles', 'Archivos huérfanos', 'Archivos escritos que ninguna versión referencia (escrituras fallidas).', 'archivos', 'almacén', 'classifyFiles (B2)', 'Puede incluir una escritura en curso si aún no se publicó.'),
  m('storage', 'partitions', 'Particiones', 'Combinaciones distintas de valores de la clave de partición en los archivos activos.', 'particiones', 'versión vigente', 'partitionMetrics (B1)', 'Sin partición declarada vale 1.'),
  m('storage', 'bytesSimulated', 'Bytes simulados almacenados', 'Suma de tamaños simulados de los archivos de la versión vigente.', 'bytes simulados', 'versión vigente', 'FileRef.sizeBytes', SIM),
  m('storage', 'versions', 'Versiones retenidas', 'Versiones consultables por time travel.', 'versiones', 'tabla', 'TableMetadata.versions (B2)', 'Solo las retenidas: las expiradas no son consultables.'),
  // Consulta
  m('query', 'filesCandidates', 'Archivos candidatos', 'Archivos que la planificación considera antes de podar.', 'archivos', 'consulta', 'ExecTrace', 'En Lake por listado depende de lo que la carpeta contenga.'),
  m('query', 'filesSkipped', 'Archivos descartados', 'Archivos descartados por partición o por estadísticas, sin leer datos.', 'archivos', 'consulta', 'ExecTrace (filesSkippedByPartition + filesSkippedByStats)', 'Un archivo descartado por el pie de Parquet sí se abre (véase archivos abiertos).'),
  m('query', 'groupsExamined', 'Grupos examinados', 'Grupos de filas leídos por el lector.', 'grupos', 'consulta', 'ExecTrace.groupsRead', 'En CSV y JSON cada archivo es un único grupo.'),
  m('query', 'columnsRead', 'Columnas leídas', 'Columnas que el lector materializa.', 'columnas', 'consulta', 'ExecTrace.columnsRead', 'Sin poda de proyección se leen todas.'),
  m('query', 'rowsRead', 'Filas leídas', 'Filas examinadas por el lector antes del filtro superior.', 'filas', 'consulta', 'ExecTrace.rowsExamined', 'Con pushdown el lector entrega menos filas al operador superior.'),
  m('query', 'rowsReturned', 'Filas devueltas', 'Filas del resultado final.', 'filas', 'consulta', 'ExecTrace.rowsReturned', 'Un resultado con agregados devuelve una fila por grupo.'),
  m('query', 'bytesSimulatedRead', 'Bytes simulados leídos', 'Bytes que el modelo de tamaños asigna a lo que el lector abre.', 'bytes simulados', 'consulta', 'ExecTrace.bytesSimulated', SIM),
  m('query', 'operations', 'Operaciones del plan', 'Operadores del plan ejecutado (los mismos operadores que registra la traza de ejecución).', 'operadores', 'consulta', 'Plan.operators', 'Cuenta operadores, no instrucciones de CPU.'),
  m('query', 'simulatedMs', 'Tiempo simulado', 'costo fijo + archivos abiertos × apertura + ⌈bytes simulados ÷ ancho de banda⌉ (D.11).', 'ms simulados', 'consulta', 'simulatedLatencyMs (compute.ts)', 'No es tiempo medido ni se compara con ningún producto.'),
  // Transacciones
  m('transactions', 'commits', 'Commits', 'Escrituras que publicaron una versión.', 'commits', 'tabla', 'CommitOutcome (B2)', 'El Lake sin formato de tabla no tiene commits.'),
  m('transactions', 'aborts', 'Abortos', 'Escrituras que terminaron sin publicar.', 'abortos', 'tabla', 'CommitOutcome (B2)', 'Un aborto deja huérfanos hasta que se limpien.'),
  m('transactions', 'conflicts', 'Conflictos', 'Abortos cuya razón es `conflict` (CAS fallido o claves/archivos tocados).', 'conflictos', 'tabla', 'CommitOutcome.reason', 'La regla de conflicto es educativa; no se declara serializabilidad.'),
  m('transactions', 'retries', 'Reintentos', 'Confirmaciones tras un reintento (`retry`).', 'reintentos', 'tabla', 'CommitOutcome.retries', 'Solo cuenta reintentos con política `retry`.'),
  m('transactions', 'versionsPublished', 'Versiones publicadas', 'Versiones creadas desde el principio de la ejecución.', 'versiones', 'tabla', 'TableMetadata.lastVersionId', 'Incluye compactaciones y rollbacks.'),
  // Gobernanza
  m('governance', 'objectsCataloged', 'Objetos catalogados', 'Entradas del catálogo técnico.', 'objetos', 'catálogo', 'Catalog.entries', 'El catálogo técnico no es la gobernanza completa.'),
  m('governance', 'attributesClassified', 'Atributos clasificados', 'Atributos con nivel en la tabla única de clasificación.', 'atributos', 'clasificación', 'classification.ts', 'Un atributo sin clasificar se trata como el más sensible.'),
  m('governance', 'accessAllowed', 'Accesos permitidos', 'Decisiones de acceso con resultado permitido.', 'accesos', 'auditoría', 'AuditLog', 'Controles simulados.'),
  m('governance', 'accessDenied', 'Accesos rechazados', 'Decisiones de acceso rechazadas (quedan auditadas).', 'accesos', 'auditoría', 'AuditLog', 'Controles simulados.'),
  m('governance', 'retentionAffected', 'Elementos afectados por retención', 'Objetos cuya antigüedad lógica supera la retención de su clasificación.', 'objetos', 'almacén', 'retentionImpact (governance.ts)', 'Depende del reloj lógico, no de fechas reales.'),
  // Costos
  m('cost', 'costStorage', 'Costo de almacenamiento', 'kB almacenados × precio de almacenado.', 'milli-uc', 'período', 'cost.ts', 'Unidades de costo ilustrativas; ningún precio de proveedor.'),
  m('cost', 'costRead', 'Costo de lectura', 'kB leídos × precio de lectura.', 'milli-uc', 'período', 'cost.ts', 'Unidades de costo ilustrativas.'),
  m('cost', 'costWrite', 'Costo de escritura', 'kB escritos × precio de escritura.', 'milli-uc', 'período', 'cost.ts', 'Unidades de costo ilustrativas.'),
  m('cost', 'costCompute', 'Costo de cómputo', 'unidades × horas activas × precio.', 'milli-uc', 'período', 'cost.ts', 'Unidades de costo ilustrativas.'),
  m('cost', 'costMetadata', 'Costo de metadatos', 'operaciones de metadatos × precio.', 'milli-uc', 'período', 'cost.ts', 'Unidades de costo ilustrativas.'),
  m('cost', 'costTransfer', 'Costo de transferencia', 'kB movidos entre sistemas × precio.', 'milli-uc', 'período', 'cost.ts', 'Solo hay transferencia en la arquitectura híbrida.'),
] satisfies MetricDef[]);

export const metricDef = (id: string): MetricDef | undefined => METRIC_CATALOG.find((x) => x.id === id);

export interface MetricValue {
  readonly id: string;
  readonly value: number | null;
  /** Obligatorio cuando `value` es `null`. */
  readonly reason: string | null;
}

export interface MetricsInput {
  readonly table?: TableState;
  readonly query?: QueryResult;
  readonly outcomes?: readonly CommitOutcome[];
  readonly governance?: GovernanceSummary;
  readonly costLines?: readonly CostLine[];
  readonly simulatedMs?: number | null;
  readonly logicalRecords?: number | null;
  readonly partitions?: number | null;
}

const ok = (id: string, value: number): MetricValue => ({ id, value, reason: null });
const na = (id: string, reason: string): MetricValue => ({ id, value: null, reason });

/** Calcula todas las métricas del catálogo con los datos disponibles; las que faltan salen `null` con motivo. */
export function computeMetrics(input: MetricsInput): readonly MetricValue[] {
  const out: MetricValue[] = [];
  const t = input.table;
  const files = t ? classifyFiles(t) : null;
  const cur = t?.meta.versions.find((v) => v.id === t.meta.current);
  const manifest: readonly FileRef[] = cur?.manifest ?? [];
  const noTable = 'sin tabla en la ejecución';
  out.push(input.logicalRecords !== undefined && input.logicalRecords !== null ? ok('logicalRecords', input.logicalRecords) : na('logicalRecords', t ? 'no se leyó la versión vigente' : noTable));
  out.push(files ? ok('physicalFiles', files.length) : na('physicalFiles', noTable));
  out.push(files ? ok('activeFiles', files.filter((f) => f.status === 'active').length) : na('activeFiles', noTable));
  out.push(files ? ok('obsoleteFiles', files.filter((f) => f.status === 'obsolete' || f.status === 'retained').length) : na('obsoleteFiles', noTable));
  out.push(files ? ok('orphanFiles', files.filter((f) => f.status === 'orphan').length) : na('orphanFiles', noTable));
  out.push(input.partitions !== undefined && input.partitions !== null ? ok('partitions', input.partitions) : na('partitions', 'no se calcularon métricas de partición'));
  out.push(t ? ok('bytesSimulated', manifest.reduce((a, f) => a + f.sizeBytes, 0)) : na('bytesSimulated', noTable));
  out.push(t ? ok('versions', t.meta.versions.length) : na('versions', noTable));

  const q = input.query;
  const qWhy = q === undefined ? 'sin consulta en la ejecución' : q.status === 'ok' ? '' : `la consulta no produjo resultado (${q.status === 'error' ? q.kind : q.reason})`;
  const qm = (id: string, pick: (r: Extract<QueryResult, { status: 'ok' }>) => number): MetricValue => (q !== undefined && q.status === 'ok' ? ok(id, pick(q)) : na(id, qWhy));
  out.push(qm('filesCandidates', (r) => r.trace.totals.filesCandidates));
  out.push(qm('filesSkipped', (r) => r.trace.totals.filesSkippedByPartition + r.trace.totals.filesSkippedByStats));
  out.push(qm('groupsExamined', (r) => r.trace.totals.groupsRead));
  out.push(qm('columnsRead', (r) => r.trace.totals.columnsRead));
  out.push(qm('rowsRead', (r) => r.trace.totals.rowsExamined));
  out.push(qm('rowsReturned', (r) => r.trace.totals.rowsReturned));
  out.push(qm('bytesSimulatedRead', (r) => r.trace.totals.bytesSimulated));
  out.push(qm('operations', (r) => r.plan.operators.length));
  out.push(input.simulatedMs !== undefined && input.simulatedMs !== null ? ok('simulatedMs', input.simulatedMs) : na('simulatedMs', qWhy || 'no se calculó la latencia simulada'));

  const o = input.outcomes;
  const tx = (id: string, f: (xs: readonly CommitOutcome[]) => number): MetricValue => (o ? ok(id, f(o)) : na(id, 'sin escrituras registradas'));
  out.push(tx('commits', (xs) => xs.filter((x) => x.status === 'committed').length));
  out.push(tx('aborts', (xs) => xs.filter((x) => x.status === 'aborted').length));
  out.push(tx('conflicts', (xs) => xs.filter((x) => x.status === 'aborted' && x.reason === 'conflict').length));
  out.push(tx('retries', (xs) => xs.reduce((a, x) => a + (x.status === 'committed' ? x.retries : 0), 0)));
  out.push(t ? ok('versionsPublished', t.meta.lastVersionId) : na('versionsPublished', noTable));

  const g = input.governance;
  out.push(g ? ok('objectsCataloged', g.objectsCataloged) : na('objectsCataloged', 'sin resumen de gobernanza'));
  out.push(g ? ok('attributesClassified', g.attributesClassified) : na('attributesClassified', 'sin resumen de gobernanza'));
  out.push(g ? ok('accessAllowed', g.accessAllowed) : na('accessAllowed', 'sin resumen de gobernanza'));
  out.push(g ? ok('accessDenied', g.accessDenied) : na('accessDenied', 'sin resumen de gobernanza'));
  out.push(g && g.retentionAffected !== null ? ok('retentionAffected', g.retentionAffected) : na('retentionAffected', g?.retentionReason ?? 'sin resumen de gobernanza'));

  const lines = input.costLines;
  const cm = (id: string, line: string): MetricValue => (lines ? ok(id, lines.find((l) => l.id === line)?.milli ?? 0) : na(id, 'sin costos calculados'));
  out.push(cm('costStorage', 'storage'));
  out.push(cm('costRead', 'read'));
  out.push(cm('costWrite', 'write'));
  out.push(cm('costCompute', 'compute'));
  out.push(cm('costMetadata', 'metadata'));
  out.push(cm('costTransfer', 'transfer'));
  return deepFreeze(out);
}

/** Tabla Markdown del catálogo (insumo de `metricas.md`). */
export function renderMetricsMarkdown(): string {
  const esc = (s: string): string => s.replace(/\|/g, '\\|');
  const head = '| métrica | grupo | definición | unidad | alcance | fuente | limitación |\n|---|---|---|---|---|---|---|';
  return [head, ...METRIC_CATALOG.map((x) => `| ${esc(x.label)} | ${x.group} | ${esc(x.definition)} | ${x.unit} | ${x.scope} | ${esc(x.source)} | ${esc(x.limitation)} |`)].join('\n');
}
