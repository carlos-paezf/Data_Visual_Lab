/**
 * Modelo puro de la vista `indicators` (agente D3, Incremento D): el panel de métricas de §9–17. Sin React. Proyección de `run.metrics`:
 * cada indicador conserva el valor que calculó el dominio y lleva su DEFINICIÓN y sus LÍMITES de lectura; si vale `null`, explica el motivo.
 * Los textos no contienen cifras: las cifras salen de la ejecución (I16).
 *
 * Índice de mínimo privilegio: el dominio cuenta CUÁDRUPLAS (sujeto, activo, operación, finalidad) y no triplas (decisión de B5): con triplas
 * sin sujeto, dar un rol a una persona no cambia lo alcanzable y el incidente 1 no sería observable. Aquí se desglosa en alcanzables y
 * usadas con las funciones del dominio (`leastPrivilege`) y se comprueba que su cociente es el valor de la métrica.
 *
 * DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se citan solo como conceptos: ningún texto afirma alineación formal.
 */
import { leastPrivilege, type Metric, type RunResult } from '../../domain';
import type { MetricsInput } from '../../domain/metrics';

export type GroupId = 'catalog' | 'requests' | 'authorizations' | 'lifecycle' | 'privilege';

export interface MetricText {
  readonly definition: string;
  readonly limits: string;
}

const REQUEST_LIMIT = 'Cuenta solo las solicitudes del guion del capítulo: no es una tasa de acceso real ni mide lo que ocurre fuera de los puntos de aplicación.';

/** Definición y límites de cada indicador (clave: el identificador de la métrica; las denegaciones comparten texto). */
export const METRIC_TEXT: Readonly<Record<string, MetricText>> = {
  'assets-with-owner': { definition: 'Activos del catálogo que tienen un Owner asignado.', limits: 'Mide que exista un responsable, no que ejerza el cargo ni que decida bien. Con pocos activos, uno solo mueve mucho el valor.' },
  'columns-classified': { definition: 'Columnas de todos los activos que tienen una clasificación de la retícula (de público a restringido).', limits: 'Cuenta columnas clasificadas, no que la clasificación sea correcta: una clasificación incorrecta es el incidente 4 y este conteo no la ve.' },
  'personal-columns-without-purpose': { definition: 'Columnas etiquetadas como dato personal que no admiten ninguna finalidad.', limits: 'Una lista de finalidades vacía en una columna confidencial o restringida no admite ninguna (falla cerrado): el conteo señala una revisión pendiente, no una infracción.' },
  'requests-permit': { definition: 'Solicitudes decididas como «permitir» sin obligaciones.', limits: REQUEST_LIMIT },
  'requests-permit-o': { definition: 'Solicitudes decididas como «permitir con obligaciones».', limits: `${REQUEST_LIMIT} Permitir con obligaciones no significa que el dato entregado sea anónimo.` },
  'requests-deny': { definition: 'Solicitudes decididas como «denegar».', limits: `${REQUEST_LIMIT} Muchas denegaciones pueden indicar protección o una política demasiado cerrada: el número solo no lo distingue.` },
  denials: { definition: 'Denegaciones agrupadas por su razón principal.', limits: 'Una decisión puede llevar varias razones y aquí cuenta solo la principal: no es el conjunto completo de causas.' },
  'obligations-applied': { definition: 'Obligaciones ejecutadas en solicitudes que entregaron datos, sin contar las absorbidas por otra más fuerte sobre la misma columna.', limits: 'Cuenta aplicaciones, no su suficiencia: aplicar una obligación no garantiza el anonimato (p. ej. frente a la diferenciación).' },
  'suppressed-groups': { definition: 'Grupos pequeños que el punto de aplicación no entregó por el umbral de supresión.', limits: 'La supresión por tamaño no impide reconstruir un valor restando dos totales permitidos (diferenciación): un valor alto no equivale a protección completa.' },
  'grants-active': { definition: 'Autorizaciones temporales aprobadas que rigen en el instante final de la ejecución.', limits: 'El estado depende del instante de evaluación (el del último evento): la misma autorización cambia de estado al avanzar el reloj.' },
  'grants-expired': { definition: 'Autorizaciones temporales aprobadas cuya vigencia terminó en el instante final.', limits: 'Una autorización vencida no es un incidente: es el comportamiento previsto. El problema sería que el punto de aplicación la siguiera honrando.' },
  'grants-revoked': { definition: 'Autorizaciones temporales aprobadas que se revocaron antes de vencer.', limits: 'Cuenta revocaciones aplicadas por el motor; no dice si todos los puntos de aplicación las respetaron (incidente 5).' },
  'grants-used': { definition: 'Autorizaciones que respaldaron al menos una decisión que permitió.', limits: 'Una autorización sin uso sugiere acceso de sobra, pero también una necesidad que aún no ocurrió en una ejecución corta.' },
  'exceptions-active': { definition: 'Excepciones aprobadas que rigen en el instante final de la ejecución.', limits: 'Una excepción no modifica la política: el conteo mide vigencia, no si la excepción estaba justificada.' },
  'exceptions-expired': { definition: 'Excepciones aprobadas cuya vigencia terminó en el instante final.', limits: 'Vencer es lo previsto; el riesgo es una copia local que siga aplicándola (incidente 6).' },
  'exceptions-to-review': { definition: 'Excepciones vivas que se crearon con una versión de política distinta de la vigente.', limits: 'Marca una revisión pendiente, no un problema. El informe de impacto señala aparte solo las que cancelan reglas que cambian entre versiones.' },
  'exceptions-used': { definition: 'Excepciones que respaldaron al menos una decisión que permitió.', limits: 'Una excepción sin uso puede ser alcance de sobra o una necesidad que aún no ocurrió en una ejecución corta.' },
  'deferred-units': { definition: 'Unidades de supresión diferidas por una conservación justificada.', limits: 'Una unidad diferida es correcta mientras exista la conservación; el indicador no dice si la conservación sigue justificada.' },
  'out-of-retention': { definition: 'Registros que superan su plazo de retención sin haberse suprimido.', limits: 'Depende de que el ciclo de vida se haya ejecutado dentro de la ejecución: sin ejecutarlo (incidente 7) el conteo crece.' },
  'audit-coverage': { definition: 'Accesos de los puntos de aplicación que tienen un registro de decisión propio, sobre el total de accesos observados.', limits: 'Un registro perdido no se ve si el acceso tampoco se registró: por eso se concilia además con el registro de accesos. Sin accesos observados vale nulo.' },
  'least-privilege-index': { definition: 'Cuádruplas (sujeto, activo, operación, finalidad) ejercidas en una decisión que permitió, sobre las alcanzables por reglas, autorizaciones y excepciones vigentes.', limits: 'Depende de la longitud de la ejecución: una ejecución corta deja sin usar muchas cuádruplas sin que haya exceso real. No es una medida de seguridad ni de cumplimiento.' },
};

const textOf = (id: string): MetricText => METRIC_TEXT[id] ?? METRIC_TEXT[id.split(':')[0]] ?? { definition: 'Indicador derivado de la ejecución.', limits: 'Sin límites documentados para este indicador.' };

const GROUP_OF = (id: string): GroupId => {
  if (id === 'assets-with-owner' || id === 'columns-classified' || id === 'personal-columns-without-purpose') return 'catalog';
  if (id.startsWith('requests-') || id.startsWith('denials:') || id === 'obligations-applied' || id === 'suppressed-groups') return 'requests';
  if (id.startsWith('grants-') || id.startsWith('exceptions-')) return 'authorizations';
  if (id === 'deferred-units' || id === 'out-of-retention') return 'lifecycle';
  return 'privilege';
};

export const GROUP_TITLE: Readonly<Record<GroupId, string>> = {
  catalog: 'Catálogo y clasificación',
  requests: 'Solicitudes, denegaciones y obligaciones',
  authorizations: 'Autorizaciones y excepciones',
  lifecycle: 'Ciclo de vida',
  privilege: 'Auditoría y mínimo privilegio',
};

/** Clave de elemento del candado de cada grupo. */
export const GROUP_KEY: Readonly<Record<GroupId, string>> = {
  catalog: 'indicators:catalog',
  requests: 'indicators:requests',
  authorizations: 'indicators:authorizations',
  lifecycle: 'indicators:lifecycle',
  privilege: 'indicators:privilege',
};

export const fmtRatio = (v: number): string => `${(v * 100).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const fmtCount = (v: number): string => v.toLocaleString('es-CO');

export interface MetricModel {
  readonly id: string;
  readonly label: string;
  readonly unit: 'count' | 'ratio';
  readonly value: number | null;
  readonly display: string;
  readonly group: GroupId;
  readonly definition: string;
  readonly limits: string;
  /** Motivo del dominio cuando el valor es nulo. */
  readonly reason: string | null;
  /** Explicación al estudiante de un valor nulo: no es cero, es ausencia de base de cálculo. */
  readonly nullExplanation: string | null;
}

export interface MetricGroupModel { readonly id: GroupId; readonly title: string; readonly key: string; readonly metrics: readonly MetricModel[] }

export interface PrivilegePoint {
  readonly reachable: number;
  readonly used: number;
  readonly index: number | null;
  readonly display: string;
}

export interface PrivilegeModel {
  readonly current: PrivilegePoint;
  /** La misma ejecución sin el incidente 1, si el capítulo la aporta. */
  readonly baseline: PrivilegePoint | null;
  readonly addedReachable: number | null;
  readonly addedUsed: number | null;
  /** Roles que la revisión de accesos encontró fuera de la base. */
  readonly excess: readonly { readonly subject: string; readonly role: string }[];
  /** El cociente de las dos cifras coincide con la métrica del dominio. */
  readonly coherent: boolean;
}

export interface IndicatorsModel {
  readonly metrics: readonly MetricModel[];
  readonly groups: readonly MetricGroupModel[];
  readonly nulls: readonly MetricModel[];
  readonly privilege: PrivilegeModel;
  /** Límites generales del panel. */
  readonly limits: readonly string[];
}

export const GENERAL_LIMITS: readonly string[] = [
  'Los indicadores se derivan de una ejecución sintética del guion del capítulo: no describen a ninguna organización real.',
  'Un indicador es una señal para revisar, no un veredicto: ni mide seguridad real ni cumplimiento de ninguna norma.',
  'El índice de mínimo privilegio depende de la longitud de la ejecución y se calcula sobre cuádruplas con sujeto.',
];

/** Sobre madurez: DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez solo son conceptos; el panel no puntúa un nivel. */
export const MATURITY_NOTE = 'DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se citan aquí solo como conceptos de referencia. Este panel no mide un nivel de madurez, no puntúa a la organización y no afirma alineación formal con ninguno de ellos.';

function metricModel(m: Metric): MetricModel {
  const t = textOf(m.id);
  return {
    id: m.id, label: m.label, unit: m.unit, value: m.value, group: GROUP_OF(m.id), definition: t.definition, limits: t.limits,
    display: m.value === null ? 'Sin valor' : m.unit === 'ratio' ? fmtRatio(m.value) : fmtCount(m.value),
    reason: m.value === null ? (m.reason ?? 'sin motivo declarado') : null,
    nullExplanation: m.value === null ? `Sin valor, no cero: ${m.reason ?? 'no hay base de cálculo'}. Un cociente sin denominador no se puede interpretar como 0 %.` : null,
  };
}

function privilegePoint(run: RunResult): PrivilegePoint {
  const ctx = run.state.context;
  const input: MetricsInput = {
    assets: ctx.assets, subjects: ctx.subjects, policy: ctx.policy, grants: ctx.grants, exceptions: ctx.exceptions, lifecycle: run.state.lifecycle,
    accessLog: run.accessLog, auditRecords: run.audit.records, t: run.state.t,
    requests: run.order.map((id) => ({
      request: run.evidence[id].request, decision: run.requests[id].decision, effects: run.requests[id].delivered?.effects ?? [],
      suppressedGroups: run.requests[id].delivered?.suppressedGroups ?? 0, delivered: run.requests[id].delivered !== null,
    })),
  };
  const lp = leastPrivilege(input);
  const index = lp.reachable === 0 ? null : lp.used / lp.reachable;
  return { reachable: lp.reachable, used: lp.used, index, display: index === null ? 'Sin valor' : fmtRatio(index) };
}

/** `baseline`: la misma ejecución sin el incidente (opcional, solo el capítulo 15 la aporta). */
export function indicatorsModel(run: RunResult, baseline: RunResult | null = null): IndicatorsModel {
  const metrics = run.metrics.map(metricModel);
  const groups = (Object.keys(GROUP_TITLE) as GroupId[]).map((id) => ({ id, title: GROUP_TITLE[id], key: GROUP_KEY[id], metrics: metrics.filter((m) => m.group === id) })).filter((g) => g.metrics.length > 0);
  const current = privilegePoint(run);
  const base = baseline ? privilegePoint(baseline) : null;
  const metric = run.metrics.find((m) => m.id === 'least-privilege-index');
  return {
    metrics, groups, nulls: metrics.filter((m) => m.value === null),
    privilege: {
      current, baseline: base,
      addedReachable: base ? current.reachable - base.reachable : null, addedUsed: base ? current.used - base.used : null,
      excess: run.findings.accessReview.map((x) => ({ subject: x.subject, role: x.role })),
      coherent: (metric?.value ?? null) === current.index,
    },
    limits: GENERAL_LIMITS,
  };
}
