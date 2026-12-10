import type { Classification, DatasetKind, EdgeKind, EdgeRole, LinkStatus, Role, StatusReason } from '../domain';

/** Entero con separador de miles español («280.000»). Solo para cifras que salen del motor. */
export const fmtInt = (n: number): string => {
  const s = String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `-${s}` : s;
};

export const plural = (n: number, one: string, many: string): string => `${fmtInt(n)} ${n === 1 ? one : many}`;

/** Tipo de nodo del grafo de tablas: los siete tipos de dataset más la regla. */
export type NodeTone = DatasetKind | 'rule';

export const NODE_TONE_LABEL: Readonly<Record<NodeTone, string>> = {
  source: 'Fuente', raw: 'Bruto', staging: 'Intermedio', silver: 'Silver', gold: 'Gold', indicator: 'Indicador', consumer: 'Consumidor', rule: 'Regla',
};
/** Glifo de una letra: segunda codificación del tipo de nodo (nunca solo color). */
export const NODE_TONE_GLYPH: Readonly<Record<NodeTone, string>> = {
  source: 'F', raw: 'B', staging: 'I', silver: 'S', gold: 'G', indicator: 'X', consumer: 'C', rule: 'R',
};
export const NODE_TONES: readonly NodeTone[] = ['source', 'raw', 'staging', 'silver', 'gold', 'indicator', 'consumer', 'rule'];

export const EDGE_KIND_LABEL: Readonly<Record<EdgeKind, string>> = {
  value: 'Valor', control: 'Control', filter: 'Filtro', integration: 'Integración', execution: 'Ejecución', informative: 'Informativa',
};
export const EDGE_KIND_HINT: Readonly<Record<EdgeKind, string>> = {
  value: 'El valor de salida se calcula a partir del de entrada',
  control: 'Una regla decide qué filas pasan, pero no aporta su valor',
  filter: 'Una columna determina si la fila pertenece', integration: 'Clave que asocia filas (join o grupo)',
  execution: 'La ejecución produjo la versión', informative: 'Relación documental o de evidencia',
};

export const EDGE_ROLE_LABEL: Readonly<Record<EdgeRole, string>> = {
  copy: 'copia', rename: 'renombre', compute: 'cálculo', aggregate: 'agregación', 'join-key': 'clave de join', 'group-key': 'clave de grupo',
  predicate: 'predicado', rule: 'regla', parameter: 'parámetro', consumed: 'consumida', produced: 'producida',
  'rejected-by': 'rechazada por', 'duplicate-of': 'duplicada de', 'orphan-of': 'huérfana de', 'corrected-by': 'corregida por', 'removed-in': 'retirada en',
};

export const STATUS_LABEL: Readonly<Record<LinkStatus, string>> = { confirmed: 'Confirmado', declared: 'Declarado', inferred: 'Inferido', unknown: 'Desconocido' };
export const STATUS_HINT: Readonly<Record<LinkStatus, string>> = {
  confirmed: 'Lo emitió una ejecución con evidencia vigente',
  declared: 'Solo aparece en el catálogo de metadatos',
  inferred: 'Se derivó con una heurística declarada',
  unknown: 'No hay ninguna evidencia',
};
/** Glifo del estado: segunda codificación junto al trazo (continuo, discontinuo largo, punteado, gris con «?»). */
export const STATUS_GLYPH: Readonly<Record<LinkStatus, string>> = { confirmed: '●', declared: '◐', inferred: '◌', unknown: '?' };
export const STATUSES: readonly LinkStatus[] = ['confirmed', 'declared', 'inferred', 'unknown'];

export const REASON_LABEL: Readonly<Record<StatusReason, string>> = {
  'run-evidence': 'la ejecución dejó evidencia', 'catalog-only': 'solo está en el catálogo', 'evidence-lost': 'se perdió la evidencia de la ejecución',
  'no-evidence': 'no hay evidencia', 'inference:name-type': 'coinciden nombre y tipo', 'inference:rename-position': 'coincide la posición tras un renombre', 'inference:containment': 'los valores se contienen',
};

export const ROLE_LABEL: Readonly<Record<Role, string>> = { analista: 'Analista', auditor: 'Auditor', custodio: 'Custodio' };
export const ROLE_HINT: Readonly<Record<Role, string>> = {
  analista: 'No ve los valores restringidos', auditor: 'Ve los valores restringidos enmascarados', custodio: 'Ve todos los valores',
};
export const CLASSIFICATION_LABEL: Readonly<Record<Classification, string>> = { public: 'público', internal: 'interno', restricted: 'restringido' };

/** Texto que sustituye a lo que el candado de evaluación oculta. */
export const MASKED_TEXT = 'Oculto en evaluación';
/** Texto de un valor restringido que el rol no puede ver. */
export const RESTRICTED_TEXT = 'restringido';
export const NOT_AVAILABLE = 'no disponible';

const VALUE_TRANSFORMATION: Readonly<Partial<Record<EdgeRole, string>>> = { copy: 'copia', rename: 'renombre', compute: 'cálculo', aggregate: 'agregado' };

/** Transformación que expresa una arista de columna: el rol dentro del tipo (copia, renombre, cálculo, agregado, clave, clave de grupo, filtro, control). */
export function transformationLabel(kind: EdgeKind, role: EdgeRole): string {
  if (kind === 'value') return VALUE_TRANSFORMATION[role] ?? EDGE_ROLE_LABEL[role];
  if (kind === 'integration') return role === 'join-key' ? 'clave' : 'clave de grupo';
  if (kind === 'filter') return 'filtro';
  if (kind === 'control') return role === 'rule' ? 'control (regla)' : 'control (parámetro)';
  return EDGE_ROLE_LABEL[role];
}
/** Solo las aristas `value` transportan el valor de la entrada a la salida; las demás deciden, filtran o asocian sin aportarlo. */
export const bearsValue = (kind: EdgeKind): boolean => kind === 'value';

export const DISCREPANCY_LABEL: Readonly<Record<string, string>> = {
  'not-in-catalog': 'la ejecución la emitió pero el catálogo no la declara',
  'contradicted-by-run': 'el catálogo la afirma y la ejecución la contradice',
  unverifiable: 'el catálogo la afirma y no hay evidencia para verificarla',
};

/** Nombre calificado de un nodo sin el prefijo de tipo: `tbl:raw.transacciones` → `raw.transacciones`. */
export const qual = (id: string): string => id.slice(id.indexOf(':') + 1);
export const shortName = (dataset: string): string => (dataset.includes('.') ? dataset.slice(dataset.indexOf('.') + 1) : dataset);
