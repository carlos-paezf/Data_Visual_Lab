/**
 * Métricas propias de los capítulos 14 (costo y cómputo), 15 (gobernanza) y 16 (laboratorio) — R3-03.
 * Las métricas genéricas (almacenamiento, consulta, transacciones) casi nunca se aplican en esos capítulos; aquí se muestran las que sí:
 * costo total y por concepto, cola y latencia, decisiones de acceso permitidas y rechazadas, y lo medido en el laboratorio.
 * Todo sale del estado de la ejecución en la posición actual; lo que todavía no existe es «no disponible» con su motivo, nunca 0.
 */
import { fmtCost, fmtN } from '../content/narrative';
import { costModel, type OptionModel } from './models-e-cost';
import { govModel } from './models-e-gov';
import { asNum, asObject, asText } from './runs';
import type { Json } from '../domain/run';
import type { WllView } from './view';

export interface ChapterMetric {
  readonly id: string;
  readonly label: string;
  /** Valor ya formateado, o `null` si no está disponible. */
  readonly text: string | null;
  readonly reason: string | null;
  /** Definición breve (título de la celda). */
  readonly definition: string;
}

export interface ChapterMetricGroup { readonly id: string; readonly title: string; readonly metrics: readonly ChapterMetric[] }

const m = (id: string, label: string, text: string | null, reason: string | null, definition = ''): ChapterMetric => ({ id, label, text, reason: text === null ? reason : null, definition });
const count = (id: string, label: string, n: number | null, reason: string, definition = ''): ChapterMetric => m(id, label, n === null ? null : fmtN(n), reason, definition);
const ms = (id: string, label: string, n: number | null, reason: string, definition = ''): ChapterMetric => m(id, label, n === null ? null : `${fmtN(n)} ms simulados`, reason, definition);
const cost = (id: string, label: string, milli: number | null, reason: string, definition = ''): ChapterMetric => m(id, label, milli === null ? null : fmtCost(milli), reason, definition);

const CONCEPT_LABEL: Readonly<Record<string, string>> = {
  storage: 'Costo de almacenamiento', read: 'Costo de lectura', write: 'Costo de escritura', transfer: 'Costo de transferencia', filesOpened: 'Costo de archivos abiertos',
  compute: 'Costo de cómputo', metadata: 'Costo de metadatos', queryFixed: 'Costo fijo por consulta', retention: 'Costo de retención', compaction: 'Costo de compactación',
};

/** Qué métricas son aplicables en cada variante (`null` = todas): así el panel no muestra «no disponible» para lo que la variante nunca produce. */
const APPLICABLE: Readonly<Record<string, readonly string[]>> = {
  'roles': ['allowed', 'denied', 'total', 'roles'],
  'classification': ['classified', 'masked', 'allowed', 'denied'],
  'audit': ['allowed', 'denied', 'total', 'affected'],
  'decision': ['decisions'],
};
const only = (view: WllView, metrics: readonly ChapterMetric[]): readonly ChapterMetric[] => {
  const ids = APPLICABLE[view.variant.id];
  return ids ? metrics.filter((x) => ids.includes(x.id)) : metrics;
};

function costGroups(view: WllView): readonly ChapterMetricGroup[] {
  const cm = costModel(view.focus.state);
  const queue = cm.burst ? (cm.burst.units.at(-1) ?? null) : (cm.engines.at(0) ?? null);
  const noBurst = 'todavía no se simuló la ráfaga de clientes';
  const queueMetrics: ChapterMetric[] = [
    count('clients', 'Clientes simultáneos', cm.burst ? cm.burst.clients : null, noBurst, 'Clientes que llegan a la vez en la ráfaga simulada.'),
    count('completed', 'Consultas completadas', queue ? queue.completed : null, noBurst),
    count('rejected', 'Consultas rechazadas', queue ? queue.rejected : null, noBurst, 'Rechazadas porque la cola llegó a su límite.'),
    count('queueDepth', 'Profundidad máxima de la cola', queue ? queue.maxQueueDepth : null, noBurst),
    ms('maxWait', 'Espera máxima', queue ? queue.maxWaitMs : null, queue ? 'ningún cliente llegó a esperar' : noBurst, 'Tiempo SIMULADO del cliente que más esperó.'),
    ms('maxResponse', 'Respuesta máxima (latencia)', queue ? queue.maxResponseMs : null, queue ? 'ninguna consulta terminó' : noBurst, 'Tiempo SIMULADO de la consulta que más tardó.'),
  ];
  // Costo de la última carga evaluada con una opción ganadora (si ninguna la tiene, de la última evaluada).
  const withWinner = cm.loads.filter((l) => l.options.some((o) => o.option === l.winner && o.feasible));
  const load = withWinner.at(-1) ?? cm.loads.at(-1) ?? null;
  const win: OptionModel | null = load ? (load.options.find((o) => o.option === load.winner) ?? null) : null;
  const noLoad = 'todavía no se evaluó ninguna carga de trabajo';
  const noWinner = load ? 'ninguna opción cumple las restricciones de la carga' : noLoad;
  const byConcept = new Map<string, number>();
  for (const c of win?.components ?? []) for (const l of c.lines) byConcept.set(l.id, (byConcept.get(l.id) ?? 0) + l.milli);
  const costMetrics: ChapterMetric[] = [
    count('loads', 'Cargas de trabajo evaluadas', cm.loads.length > 0 ? cm.loads.length : null, noLoad),
    cost('total', load ? `Costo total de la opción ganadora (${load.id})` : 'Costo total de la opción ganadora', win && win.feasible ? win.totalMilli : null, noWinner, load ? `Carga evaluada: ${load.title}.` : ''),
    ...[...byConcept.entries()].filter(([, v]) => v > 0).map(([id, v]) => cost(`concept-${id}`, CONCEPT_LABEL[id] ?? id, v, noWinner)),
    count('feasible', 'Opciones factibles', load ? load.options.filter((o) => o.feasible).length : null, noLoad, 'Opciones que cumplen todas las restricciones de la carga evaluada.'),
  ];
  const sens: ChapterMetric[] = cm.assumption || cm.before.length > 0
    ? [count('changed', 'Cargas cuyo ganador cambió', cm.assumption ? cm.changed.length : null, 'todavía no se alteró ningún supuesto', 'Cargas en las que cambia la opción ganadora al alterar un solo supuesto.')] : [];
  if (view.variant.id === 'sensibilidad-supuesto') {
    const row = cm.assumption ? (cm.after.find((r) => cm.changed.includes(r.workloadId)) ?? cm.after[0] ?? null) : null;
    const prev = row ? (cm.before.find((r) => r.workloadId === row.workloadId) ?? null) : null;
    const noAssumption = 'todavía no se alteró ningún supuesto';
    return [{ id: 'cost', title: 'Costo ilustrativo: sensibilidad a un supuesto', metrics: [
      count('loads', 'Cargas de trabajo comparadas', cm.after.length > 0 ? cm.after.length : null, noAssumption),
      count('changed', 'Cargas cuyo ganador cambió', cm.assumption ? cm.changed.length : null, noAssumption, 'Cargas en las que cambia la opción ganadora al alterar un solo supuesto.'),
      cost('before', row ? `Costo de la ganadora antes (${row.workloadId})` : 'Costo de la ganadora antes', prev ? prev.winnerTotalMilli : null, noAssumption),
      cost('after', row ? `Costo de la ganadora después (${row.workloadId})` : 'Costo de la ganadora después', row ? row.winnerTotalMilli : null, noAssumption),
    ] }];
  }
  const groups: ChapterMetricGroup[] = [];
  // «Separación de cómputo» no produce costos; las demás variantes no simulan colas: cada una muestra solo lo aplicable.
  if (view.variant.id !== 'cargas-de-trabajo' && view.variant.id !== 'sensibilidad-supuesto') groups.push({ id: 'queue', title: 'Cola y latencia (tiempos SIMULADOS)', metrics: queueMetrics });
  if (view.variant.id !== 'separacion-computo') groups.push({ id: 'cost', title: 'Costo ilustrativo', metrics: [...costMetrics, ...sens] });
  return groups;
}

function govGroups(view: WllView): readonly ChapterMetricGroup[] {
  const g = govModel(view.focus.state);
  const none = 'todavía no se registró ninguna decisión de acceso';
  const hasAudit = g !== null && g.auditSummary.total > 0;
  // Sin bitácora (capítulo de roles) las decisiones salen de la matriz de roles y zonas.
  const cells = g ? Object.values(g.matrix).flatMap((row) => Object.values(row)) : [];
  const allowed = hasAudit ? g.auditSummary.allowed : cells.length > 0 ? cells.filter((c) => c.allowed).length : null;
  const denied = hasAudit ? g.auditSummary.denied : cells.length > 0 ? cells.filter((c) => !c.allowed).length : null;
  const access: ChapterMetric[] = [
    count('allowed', 'Decisiones de acceso permitidas', allowed, none, 'Accesos permitidos (bitácora de auditoría o matriz de roles y zonas).'),
    count('denied', 'Decisiones de acceso rechazadas', denied, none, 'Accesos rechazados: también quedan registrados.'),
    count('total', 'Decisiones registradas en la bitácora', hasAudit ? g.auditSummary.total : null, none),
    count('masked', 'Lecturas con columnas enmascaradas', g && g.reads.length > 0 ? g.reads.filter((r) => r.masked.length > 0).length : null, 'todavía no hubo ninguna lectura gobernada'),
    count('roles', 'Roles definidos', g && g.roles.length > 0 ? g.roles.length : null, 'todavía no se definieron los roles'),
    count('classified', 'Atributos clasificados', g && g.classification.length > 0 ? g.classification.length : null, 'todavía no se clasificaron los atributos'),
    count('affected', 'Objetos que vence la retención', g && g.retention.length > 0 ? g.retention[g.retention.length - 1].affected.length : null, 'todavía no se simuló la retención'),
    count('decisions', 'Decisiones por criterios', g && g.decisions.length > 0 ? g.decisions.length : null, 'todavía no se evaluó ninguna carga'),
  ];
  return [{ id: 'governance', title: 'Gobernanza: acceso, auditoría y políticas', metrics: only(view, access) }];
}
const MEASURED: readonly (readonly [string, string, 'n' | 'ms' | 'cost'])[] = [
  ['filesCandidates', 'Archivos candidatos', 'n'], ['filesOpened', 'Archivos abiertos', 'n'], ['bytesSimulated', 'Bytes leídos (simulados)', 'n'], ['rowsReturned', 'Filas devueltas', 'n'],
  ['simulatedMs', 'Tiempo de la consulta', 'ms'], ['physicalFiles', 'Archivos físicos', 'n'], ['commits', 'Commits', 'n'], ['aborts', 'Abortos', 'n'], ['conflicts', 'Conflictos', 'n'],
  ['totalCostMilli', 'Costo ilustrativo total', 'cost'],
];

function incidentGroup(view: WllView): readonly ChapterMetricGroup[] {
  const inc = asObject(view.focus.state.analytic['incident']);
  const phase = (k: string) => asObject(inc[k]);
  const checks = (k: string) => (Array.isArray(phase(k)['checks']) ? (phase(k)['checks'] as readonly Json[]).map((x) => asObject(x)) : []);
  const ev = (k: string) => asObject(phase(k)['evidence']);
  const none = 'todavía no se activó el incidente';
  const act = checks('activation'), rec = checks('recovery');
  const held = (c: readonly ReturnType<typeof asObject>[]): number | null => (c.length > 0 ? c.filter((x) => x['holds'] === true).length : null);
  const outOf = (c: readonly unknown[], n: number | null): string | null => (n === null ? null : `${fmtN(n)} de ${fmtN(c.length)}`);
  return [{ id: 'incident', title: 'Incidente: activación y recuperación', metrics: [
    m('act-checks', 'Comprobaciones de la activación que se cumplen', outOf(act, held(act)), none),
    m('rec-checks', 'Comprobaciones de la recuperación que se cumplen', outOf(rec, held(rec)), 'todavía no se recuperó el incidente'),
    count('orphans', 'Archivos huérfanos tras la falla', asNum(ev('activation')['orphans']), none),
    count('orphans-after', 'Archivos huérfanos tras la limpieza', asNum(ev('recovery')['orphansAfterClean']), 'todavía no se limpió'),
    m('consistent', 'Resultado observado coincide con el declarado', phase('recovery')['consistent'] === undefined ? null : phase('recovery')['consistent'] === true ? 'sí' : 'no', 'todavía no se recuperó el incidente'),
  ] }];
}

function labGroups(view: WllView): readonly ChapterMetricGroup[] {
  if (view.focus.state.metadata['incident'] !== undefined) return incidentGroup(view);
  const lab = asObject(view.focus.state.analytic['lab']);
  const measured = asObject(lab['measured']);
  const done = Object.keys(measured).length > 0;
  const outcome = asText(lab['outcome']);
  const pending = outcome === 'rejected' || outcome === 'error' ? `no se ejecutó: ${asText(lab['reason'])}` : 'el experimento todavía no terminó';
  const metrics = MEASURED.map(([k, label, type]): ChapterMetric => {
    const v = done ? asNum(measured[k]) : null;
    const why = done ? (k === 'simulatedMs' ? asText(measured['simulatedMsReason']) : k === 'totalCostMilli' ? asText(measured['costReason']) : 'el valor no existe en este perfil') : pending;
    return type === 'cost' ? cost(k, label, v, why || pending) : type === 'ms' ? ms(k, label, v, why || pending) : count(k, label, v, why || pending);
  });
  return [{ id: 'measured', title: 'Medido en el experimento (bytes y tiempos SIMULADOS)', metrics }];
}

/** Grupos de métricas propias del capítulo en la posición actual, o `null` si el capítulo usa las métricas genéricas. */
export function chapterMetricGroups(view: WllView): readonly ChapterMetricGroup[] | null {
  if (view.chapter.id === 14) return costGroups(view);
  if (view.chapter.id === 15) return govGroups(view);
  if (view.chapter.id === 16) return labGroups(view);
  return null;
}
