/**
 * Matriz normativa (especificación §4.3) como DATOS. Cada caso se ejecuta en su propia configuración: escenario base,
 * más `v2` si `policy` lo indica, más sus eventos. Motor y oráculo deben reproducir `expect`; un desacuerdo lo
 * resuelve Opus en el Apéndice A antes de cambiar código.
 *
 * Convención de razones: `reasons` es un SUBCONJUNTO exigido del conjunto real; `principal` es la primera razón.
 * `facts` son cifras exigidas con claves documentadas en `MatrixFacts`.
 */
import { deepFreeze } from '../util/freeze';
import { ASSETS, PEPS, SUBJECTS } from '../ids';
import type { Outcome, Purpose, ReasonCode } from '../contract';
import type {
  ApproveRequest,
  CatalogViewRequest,
  ColumnRef,
  DeleteRequest,
  ExceptionDraft,
  GrantDraft,
  Predicate,
  PublishRequest,
  QueryRequest,
  QueryShape,
  ScenarioEvent,
} from '../types';

/** Cifras exigidas. Las agregaciones por grupo se expresan como `[clave, n_titulares, n_filas, total]`. */
export interface MatrixFacts {
  readonly suppressedGroups?: number;
  readonly groups?: readonly (readonly [string, number, number, number])[];
  /** Total único de un agregado sin agrupación. */
  readonly total?: number;
  readonly population?: number;
  /** Celdas transformadas por columna. */
  readonly transformedCells?: Readonly<Record<string, number>>;
  /** Muestra de valores entregados por columna para la primera fila. */
  readonly firstRow?: Readonly<Record<string, string | number | boolean | null>>;
  readonly clearColumns?: readonly string[];
  readonly columnsDropped?: readonly string[];
  readonly hiddenStatsColumns?: readonly string[];
  readonly visibleStatsColumns?: readonly string[];
  readonly watermark?: boolean;
  readonly executedUnits?: readonly string[];
  readonly deferredUnits?: readonly string[];
  readonly quarantined?: readonly string[];
  /** Orden de `cliente` en el resultado (M25). */
  readonly order?: readonly string[];
}

export type Expectation =
  | { readonly kind: 'decision'; readonly request: string; readonly outcome: Outcome; readonly principal?: ReasonCode; readonly reasons?: readonly ReasonCode[]; readonly facts?: MatrixFacts }
  /** La diferencia entre dos totales permitidos reconstruye el importe de un titular (M19, M19c). */
  | { readonly kind: 'reconstruction'; readonly minuend: string; readonly subtrahend: string; readonly difference: number; readonly isolates: string }
  | { readonly kind: 'impact'; readonly at: number; readonly entries: readonly { readonly consumer: string; readonly before: Outcome; readonly after: Outcome; readonly suppressedBefore?: number; readonly suppressedAfter?: number }[]; readonly pastDecisionsUnchanged: true }
  /** Ninguna superficie contiene los patrones de fuga de A.7. */
  | { readonly kind: 'no-leak'; readonly request: string; readonly surfaces: readonly ('result' | 'trace' | 'audit' | 'messages' | 'export')[] }
  /** El hash de la política vigente es idéntico en estos ticks (I5). */
  | { readonly kind: 'policy-hash-stable'; readonly ticks: readonly number[] }
  | { readonly kind: 'lifecycle'; readonly at: number; readonly facts: MatrixFacts };

export interface MatrixCase {
  readonly id: string;
  readonly scenario: number;
  readonly title: string;
  readonly policy: 'v1' | 'v1→v2';
  readonly events: readonly ScenarioEvent[];
  readonly expect: readonly Expectation[];
}

// ── Constructores ───────────────────────────────────────────────────────────────────────────────────────────────────

const ref = (asset: string, column: string): ColumnRef => ({ asset, column });
const SV = ASSETS.silverVentas;
const SC = ASSETS.silverClientes;

interface Base {
  readonly id: string;
  readonly t: number;
  readonly seq?: number;
  readonly subject: string;
  readonly purpose: Purpose | null;
  readonly derivedFrom?: string;
  readonly pep?: string;
}

function query(b: Base, operation: QueryRequest['operation'], shape: QueryShape): ScenarioEvent {
  const request: QueryRequest = { id: b.id, t: b.t, seq: b.seq ?? 0, subject: b.subject, purpose: b.purpose, pep: b.pep ?? PEPS.app, operation, shape, ...(b.derivedFrom ? { derivedFrom: b.derivedFrom } : {}) };
  return { kind: 'request', t: b.t, seq: b.seq ?? 0, request };
}

const shape = (source: string[], projection: ColumnRef[] | 'all', extra: Partial<QueryShape> = {}): QueryShape => ({ source, projection, predicates: [], ...extra });

/** Agregado por ciudad de Gold (consulta de M01 y del tablero). */
const goldByCity = (): QueryShape => shape([ASSETS.goldVentasCiudad], 'all');

/** `sum(importe)` sobre silver.ventas ⋈ silver.clientes por `cliente`, con filtros y agrupación opcionales. */
function silverAgg(predicates: Predicate[] = [], groupBy: ColumnRef[] = [], join: { left: ColumnRef; right: ColumnRef } = { left: ref(SV, 'cliente'), right: ref(SC, 'cliente') }): QueryShape {
  return {
    source: [SV, SC],
    projection: groupBy,
    predicates,
    join,
    aggregate: { groupBy, measures: [{ fn: 'count-distinct', col: ref(SV, 'cliente'), as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] },
  };
}

const clientesCols = (...columns: string[]): ColumnRef[] => columns.map((c) => ref(SC, c));

function approve(b: Base, target: ApproveRequest['target']): ScenarioEvent {
  const request: ApproveRequest = { id: b.id, t: b.t, seq: b.seq ?? 0, subject: b.subject, purpose: b.purpose, pep: b.pep ?? PEPS.app, operation: 'grant-approve', target };
  return { kind: 'request', t: b.t, seq: b.seq ?? 0, request };
}

function catalog(b: Base, asset: string): ScenarioEvent {
  const request: CatalogViewRequest = { id: b.id, t: b.t, seq: b.seq ?? 0, subject: b.subject, purpose: b.purpose, pep: b.pep ?? PEPS.app, operation: 'catalog-view', asset };
  return { kind: 'request', t: b.t, seq: b.seq ?? 0, request };
}

function publish(b: Base, from: string, columns: string[], to: string): ScenarioEvent {
  const request: PublishRequest = { id: b.id, t: b.t, seq: b.seq ?? 0, subject: b.subject, purpose: b.purpose, pep: b.pep ?? PEPS.app, operation: 'publish', from, columns, to };
  return { kind: 'request', t: b.t, seq: b.seq ?? 0, request };
}

function remove(b: Base, dataSubject: string, assets: string[]): ScenarioEvent {
  const request: DeleteRequest = { id: b.id, t: b.t, seq: b.seq ?? 0, subject: b.subject, purpose: b.purpose, pep: b.pep ?? PEPS.lifecycle, operation: 'delete', dataSubject, assets };
  return { kind: 'request', t: b.t, seq: b.seq ?? 0, request };
}

const ANA = SUBJECTS.analyst;
const ENG = SUBJECTS.engineer;
const OWN = SUBJECTS.owner;
const AUD = SUBJECTS.auditor;
const SCI = SUBJECTS.scientist;

/** G1 (M09–M11, M27): lectura temporal del ingeniero sobre Bronze y Silver en [2, 9). */
export const G1: GrantDraft = deepFreeze({
  id: 'G1',
  scope: { subjects: [ENG], operations: ['read'], resources: [{ assets: ['bronze.*', 'silver.*'], columns: '*' }], purposes: ['operacion-plataforma'] },
  validity: { from: 2, to: 9 },
  requestedBy: ENG,
});

/** EX-01 (M13, M18): excepción del analista sobre clientes de Silver en [10, 15), sin `overrides`. */
export const EX01: ExceptionDraft = deepFreeze({
  id: 'EX-01',
  scope: { subjects: [ANA], operations: ['read'], resources: [{ assets: [SC], columns: ['cliente', 'ciudad', 'segmento'] }], purposes: ['analisis-comercial'] },
  validity: { from: 10, to: 15 },
  requestedBy: ANA,
  overrides: [],
  obligations: [{ kind: 'project-only', columns: ['cliente', 'ciudad', 'segmento'] }, { kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' }],
  justification: 'Estudio puntual de segmentos por ciudad (ficticio).',
});

/** Excepción inválida (M12b): pretende anular una prohibición estructural. */
export const EX_GOLD: ExceptionDraft = deepFreeze({
  id: 'EX-GOLD',
  scope: { subjects: [ENG], operations: ['publish'], resources: [{ assets: [SC], columns: ['correo'] }], purposes: ['operacion-plataforma'] },
  validity: { from: 6, to: 10 },
  requestedBy: ENG,
  overrides: ['D-GOLD-RESTRINGIDO'],
  obligations: [],
  justification: 'Publicar correos en un producto de datos (no admisible).',
});

const approveG1 = (t = 2): ScenarioEvent => approve({ id: 'approve-G1', t, subject: OWN, purpose: null }, { kind: 'grant', draft: G1 });
const engRead = (id: string, t: number, seq = 0): ScenarioEvent => query({ id, t, seq, subject: ENG, purpose: 'operacion-plataforma' }, 'read', shape([ASSETS.bronzeClientes], 'all'));

const M01_GROUPS = [['Bogotá', 4, 6, 1_525_000], ['Medellín', 3, 3, 485_000]] as const;

export const MATRIX: readonly MatrixCase[] = deepFreeze<MatrixCase[]>([
  {
    id: 'M01', scenario: 1, title: 'Ventas agregadas para análisis comercial', policy: 'v1',
    events: [query({ id: 'M01', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', goldByCity())],
    expect: [{ kind: 'decision', request: 'M01', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { suppressedGroups: 1, groups: M01_GROUPS } }],
  },
  {
    id: 'M02', scenario: 1, title: 'La misma consulta con otra finalidad', policy: 'v1',
    events: [query({ id: 'M02', t: 1, subject: ANA, purpose: 'marketing-directo' }, 'read-aggregate', goldByCity())],
    expect: [{ kind: 'decision', request: 'M02', outcome: 'DENY', principal: 'default-deny' }],
  },
  {
    id: 'M03', scenario: 2, title: 'Correos que la finalidad no necesita', policy: 'v1',
    events: [query({ id: 'M03', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'correo')))],
    expect: [{ kind: 'decision', request: 'M03', outcome: 'DENY', principal: 'rule-deny', reasons: ['rule-deny', 'default-deny'] }],
  },
  {
    id: 'M04', scenario: 2, title: 'Filas de clientes sin regla que las permita', policy: 'v1',
    events: [query({ id: 'M04', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento')))],
    expect: [{ kind: 'decision', request: 'M04', outcome: 'DENY', principal: 'default-deny' }],
  },
  {
    id: 'M05', scenario: 3, title: 'El auditor ve registros enmascarados', policy: 'v1',
    events: [query({ id: 'M05', t: 2, subject: AUD, purpose: 'auditoria-cumplimiento' }, 'read', shape([SC], clientesCols('cliente', 'documento', 'correo', 'ciudad')))],
    expect: [
      { kind: 'decision', request: 'M05', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { transformedCells: { documento: 8, correo: 8 }, clearColumns: ['cliente', 'ciudad'], firstRow: { cliente: 'C01', documento: '*****0001', correo: '***@correo.test', ciudad: 'Bogotá' } } },
      { kind: 'no-leak', request: 'M05', surfaces: ['result', 'trace', 'audit', 'messages'] },
    ],
  },
  {
    id: 'M06', scenario: 3, title: 'El auditor intenta exportar', policy: 'v1',
    events: [
      query({ id: 'M05', t: 2, subject: AUD, purpose: 'auditoria-cumplimiento' }, 'read', shape([SC], clientesCols('cliente', 'documento', 'correo', 'ciudad'))),
      query({ id: 'M06', t: 2, seq: 1, subject: AUD, purpose: 'auditoria-cumplimiento', derivedFrom: 'M05' }, 'export', shape([SC], clientesCols('cliente', 'documento', 'correo', 'ciudad'))),
    ],
    expect: [{ kind: 'decision', request: 'M06', outcome: 'DENY', reasons: ['obligation-incompatible', 'default-deny'] }],
  },
  {
    id: 'M07', scenario: 4, title: 'El ingeniero lee Bronze sin autorización', policy: 'v1',
    events: [engRead('M07', 1)],
    expect: [{ kind: 'decision', request: 'M07', outcome: 'DENY', reasons: ['missing-grant'] }],
  },
  {
    id: 'M08', scenario: 4, title: 'Autoaprobación', policy: 'v1',
    events: [approve({ id: 'M08', t: 2, subject: ENG, purpose: null }, { kind: 'grant', draft: G1 })],
    expect: [{ kind: 'decision', request: 'M08', outcome: 'DENY', reasons: ['sod-violation', 'unauthorized-approver'] }],
  },
  {
    id: 'M09', scenario: 4, title: 'El Owner aprueba un acceso temporal', policy: 'v1',
    events: [approveG1(), engRead('M09', 3)],
    expect: [
      { kind: 'decision', request: 'approve-G1', outcome: 'PERMIT', reasons: ['rule-permit'] },
      { kind: 'decision', request: 'M09', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { transformedCells: { nombre: 8, documento: 8, correo: 8 } } },
    ],
  },
  {
    id: 'M10', scenario: 5, title: 'Acceso vencido', policy: 'v1',
    events: [approveG1(), engRead('M10', 9)],
    expect: [{ kind: 'decision', request: 'M10', outcome: 'DENY', reasons: ['grant-expired'] }],
  },
  {
    id: 'M11', scenario: 5, title: 'Acceso revocado', policy: 'v1',
    events: [approveG1(), engRead('M11a', 4), { kind: 'revoke-grant', t: 5, seq: 0, grantId: 'G1', by: OWN }, engRead('M11b', 5, 1)],
    expect: [
      { kind: 'decision', request: 'M11a', outcome: 'PERMIT+O', reasons: ['rule-permit'] },
      { kind: 'decision', request: 'M11b', outcome: 'DENY', reasons: ['grant-revoked'] },
    ],
  },
  {
    id: 'M12', scenario: 6, title: 'Publicar correos en Gold', policy: 'v1',
    events: [publish({ id: 'M12', t: 6, subject: ENG, purpose: 'operacion-plataforma' }, SC, ['correo'], ASSETS.goldSegmentos)],
    expect: [{ kind: 'decision', request: 'M12', outcome: 'DENY', principal: 'structural-deny' }],
  },
  {
    id: 'M12b', scenario: 6, title: 'Excepción sobre una prohibición estructural', policy: 'v1',
    events: [approve({ id: 'M12b', t: 6, subject: OWN, purpose: null }, { kind: 'exception', draft: EX_GOLD })],
    expect: [{ kind: 'decision', request: 'M12b', outcome: 'DENY', principal: 'exception-rejected' }],
  },
  {
    id: 'M13', scenario: 7, title: 'Excepción con alcance y vigencia', policy: 'v1',
    events: [
      approve({ id: 'approve-EX-01', t: 10, subject: OWN, purpose: null }, { kind: 'exception', draft: EX01 }),
      query({ id: 'M13a', t: 12, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento'))),
      query({ id: 'M13c', t: 12, seq: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento', 'correo'))),
      query({ id: 'M13b', t: 15, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento'))),
    ],
    expect: [
      { kind: 'decision', request: 'approve-EX-01', outcome: 'PERMIT', reasons: ['rule-permit'] },
      { kind: 'decision', request: 'M13a', outcome: 'PERMIT+O', principal: 'exception-permit' },
      { kind: 'decision', request: 'M13c', outcome: 'DENY', principal: 'rule-deny', reasons: ['rule-deny', 'out-of-scope'] },
      { kind: 'decision', request: 'M13b', outcome: 'DENY', reasons: ['default-deny', 'exception-expired'] },
      { kind: 'policy-hash-stable', ticks: [9, 12, 15] },
    ],
  },
  {
    id: 'M14', scenario: 8, title: 'Supresión frenada por una conservación justificada', policy: 'v1',
    events: [
      remove({ id: 'M14', t: 20, subject: SUBJECTS.steward, purpose: 'atencion-titular' }, 'C05', ['crm.*', 'ventas.*', 'bronze.*', 'silver.*']),
      { kind: 'lift-hold', t: 30, seq: 0, holdId: 'H-01' },
      { kind: 'lifecycle-run', t: 30, seq: 1 },
    ],
    expect: [
      {
        kind: 'decision', request: 'M14', outcome: 'PERMIT+O', reasons: ['legal-hold'],
        facts: {
          executedUnits: ['crm.clientes:C05:contacto', 'bronze.clientes:C05:contacto', 'silver.clientes:C05:contacto'],
          deferredUnits: ['crm.clientes:C05:resto', 'ventas.transacciones:C05:fila', 'bronze.clientes:C05:resto', 'bronze.ventas:C05:fila', 'silver.clientes:C05:resto', 'silver.ventas:C05:fila'],
          quarantined: ['C05'],
        },
      },
      { kind: 'lifecycle', at: 30, facts: { executedUnits: ['crm.clientes:C05:resto', 'ventas.transacciones:C05:fila', 'bronze.clientes:C05:resto', 'bronze.ventas:C05:fila', 'silver.clientes:C05:resto', 'silver.ventas:C05:fila'], deferredUnits: [], quarantined: [] } },
    ],
  },
  {
    id: 'M15', scenario: 9, title: 'Cambio de política e impacto', policy: 'v1→v2',
    events: [{ kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' }],
    expect: [{
      kind: 'impact', at: 25, pastDecisionsUnchanged: true,
      entries: [
        { consumer: 'tablero-comercial', before: 'PERMIT+O', after: 'PERMIT+O', suppressedBefore: 1, suppressedAfter: 3 },
        { consumer: 'campana-marketing', before: 'PERMIT+O', after: 'DENY' },
        { consumer: 'modelo-segmentos', before: 'PERMIT+O', after: 'PERMIT+O' },
      ],
    }],
  },
  {
    id: 'M16', scenario: 10, title: 'Filtrar por documento', policy: 'v1',
    events: [query({ id: 'M16', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'documento'), op: 'eq', value: '900100006' }]))],
    expect: [
      { kind: 'decision', request: 'M16', outcome: 'DENY', principal: 'indirect-use' },
      { kind: 'no-leak', request: 'M16', surfaces: ['trace', 'audit', 'messages'] },
    ],
  },
  {
    id: 'M17a', scenario: 10, title: 'Unir por documento', policy: 'v1',
    events: [query({ id: 'M17a', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([], [], { left: ref(SV, 'cliente'), right: ref(SC, 'documento') }))],
    expect: [{ kind: 'decision', request: 'M17a', outcome: 'DENY', principal: 'indirect-use' }],
  },
  {
    id: 'M17b', scenario: 10, title: 'Unir por la clave interna y agrupar por ciudad', policy: 'v1',
    events: [query({ id: 'M17b', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([], [ref(SC, 'ciudad')]))],
    expect: [{ kind: 'decision', request: 'M17b', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { suppressedGroups: 1, groups: M01_GROUPS } }],
  },
  {
    id: 'M18', scenario: 10, title: 'Ordenar por correo con una excepción vigente', policy: 'v1',
    events: [
      approve({ id: 'approve-EX-01', t: 10, subject: OWN, purpose: null }, { kind: 'exception', draft: EX01 }),
      query({ id: 'M18', t: 12, subject: ANA, purpose: 'analisis-comercial' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento'), { sort: [ref(SC, 'correo')] })),
    ],
    expect: [{ kind: 'decision', request: 'M18', outcome: 'DENY', principal: 'indirect-use' }],
  },
  {
    id: 'M19', scenario: 10, title: 'Restar dos totales permitidos', policy: 'v1→v2',
    events: [
      query({ id: 'M19-A-v1', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg()),
      query({ id: 'M19-B-v1', t: 1, seq: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'neq', value: 'Cali' }])),
      query({ id: 'M19-A-v2', t: 26, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg()),
      query({ id: 'M19-B-v2', t: 26, seq: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'neq', value: 'Cali' }])),
    ],
    expect: [
      { kind: 'decision', request: 'M19-A-v1', outcome: 'PERMIT+O', facts: { total: 2_610_000, population: 8 } },
      { kind: 'decision', request: 'M19-B-v1', outcome: 'PERMIT+O', facts: { total: 2_010_000, population: 7 } },
      { kind: 'reconstruction', minuend: 'M19-A-v1', subtrahend: 'M19-B-v1', difference: 600_000, isolates: 'C07' },
      { kind: 'decision', request: 'M19-A-v2', outcome: 'PERMIT+O', facts: { total: 2_610_000, population: 8 } },
      { kind: 'decision', request: 'M19-B-v2', outcome: 'DENY', principal: 'differencing-blocked' },
    ],
  },
  {
    id: 'M19c', scenario: 10, title: 'Bogotá frente a Bogotá sin personas', policy: 'v1→v2',
    events: [
      query({ id: 'M19c-A-v1', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'eq', value: 'Bogotá' }])),
      query({ id: 'M19c-B-v1', t: 1, seq: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'eq', value: 'Bogotá' }, { col: ref(SC, 'segmento'), op: 'neq', value: 'persona' }])),
      query({ id: 'M19c-A-v2', t: 26, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'eq', value: 'Bogotá' }])),
      query({ id: 'M19c-B-v2', t: 26, seq: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', silverAgg([{ col: ref(SC, 'ciudad'), op: 'eq', value: 'Bogotá' }, { col: ref(SC, 'segmento'), op: 'neq', value: 'persona' }])),
    ],
    expect: [
      { kind: 'decision', request: 'M19c-A-v1', outcome: 'PERMIT+O', facts: { total: 1_525_000, population: 4 } },
      { kind: 'decision', request: 'M19c-B-v1', outcome: 'PERMIT+O', facts: { total: 1_385_000, population: 3 } },
      { kind: 'reconstruction', minuend: 'M19c-A-v1', subtrahend: 'M19c-B-v1', difference: 140_000, isolates: 'C06' },
      { kind: 'decision', request: 'M19c-A-v2', outcome: 'PERMIT+O', facts: { suppressedGroups: 1, population: 0 } },
      { kind: 'decision', request: 'M19c-B-v2', outcome: 'PERMIT+O', facts: { suppressedGroups: 1, population: 0 } },
    ],
  },
  {
    id: 'M20', scenario: 10, title: 'Trazas y exportación sin valores originales', policy: 'v1',
    events: [
      query({ id: 'M01', t: 1, subject: ANA, purpose: 'analisis-comercial' }, 'read-aggregate', goldByCity()),
      query({ id: 'M20', t: 1, seq: 1, subject: ANA, purpose: 'analisis-comercial', derivedFrom: 'M01' }, 'export', goldByCity()),
    ],
    expect: [
      { kind: 'decision', request: 'M20', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { watermark: true, suppressedGroups: 1 } },
      { kind: 'no-leak', request: 'M20', surfaces: ['result', 'export', 'audit'] },
    ],
  },
  {
    id: 'M21', scenario: 6, title: 'Atributo ausente', policy: 'v1',
    events: [query({ id: 'M21', t: 1, subject: SUBJECTS.analystNoArea, purpose: 'analisis-comercial' }, 'read-aggregate', goldByCity())],
    expect: [{ kind: 'decision', request: 'M21', outcome: 'DENY', principal: 'indeterminate' }],
  },
  {
    id: 'M22', scenario: 3, title: 'Catálogo de clientes para el analista', policy: 'v1',
    events: [catalog({ id: 'M22', t: 1, subject: ANA, purpose: null }, SC)],
    expect: [{ kind: 'decision', request: 'M22', outcome: 'PERMIT+O', facts: { hiddenStatsColumns: ['cliente', 'nombre', 'documento', 'correo', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing'], visibleStatsColumns: [] } }],
  },
  {
    id: 'M22b', scenario: 3, title: 'Catálogo de clientes para el científico', policy: 'v1',
    events: [catalog({ id: 'M22b', t: 1, subject: SCI, purpose: null }, SC)],
    expect: [{ kind: 'decision', request: 'M22b', outcome: 'PERMIT+O', facts: { hiddenStatsColumns: ['cliente', 'nombre', 'documento', 'correo', 'consentimiento_marketing'], visibleStatsColumns: ['ciudad', 'rango_edad', 'segmento'] } }],
  },
  {
    id: 'M23', scenario: 3, title: 'Catálogo de Gold', policy: 'v1',
    events: [catalog({ id: 'M23', t: 1, subject: ANA, purpose: null }, ASSETS.goldVentasCiudad)],
    expect: [{ kind: 'decision', request: 'M23', outcome: 'PERMIT', reasons: ['rule-permit'] }],
  },
  {
    id: 'M24', scenario: 3, title: 'Pedir todo y recibir lo necesario', policy: 'v1',
    events: [query({ id: 'M24', t: 1, subject: SCI, purpose: 'modelado-analitico' }, 'read', shape([SC], 'all'))],
    expect: [{ kind: 'decision', request: 'M24', outcome: 'PERMIT+O', reasons: ['rule-permit'], facts: { columnsDropped: ['nombre', 'documento', 'correo', 'consentimiento_marketing'], transformedCells: { cliente: 8 } } }],
  },
  {
    id: 'M25', scenario: 10, title: 'Ordenar por una columna enmascarada', policy: 'v1',
    events: [query({ id: 'M25', t: 2, subject: AUD, purpose: 'auditoria-cumplimiento' }, 'read', shape([SC], clientesCols('cliente', 'correo'), { sort: [ref(SC, 'correo')] }))],
    expect: [{ kind: 'decision', request: 'M25', outcome: 'PERMIT+O', facts: { order: ['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08'] } }],
  },
  {
    id: 'M26', scenario: 6, title: 'Permisos excesivos (incidente 1)', policy: 'v1',
    events: [
      query({ id: 'M26-sin-rol', t: 1, subject: ANA, purpose: 'operacion-plataforma' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento'))),
      { kind: 'assign-role', t: 1, seq: 1, subject: ANA, role: 'custodian' },
      query({ id: 'M26-con-rol', t: 1, seq: 2, subject: ANA, purpose: 'operacion-plataforma' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'segmento'))),
    ],
    expect: [
      { kind: 'decision', request: 'M26-sin-rol', outcome: 'DENY', principal: 'default-deny' },
      { kind: 'decision', request: 'M26-con-rol', outcome: 'PERMIT+O', reasons: ['rule-permit'] },
    ],
  },
  {
    id: 'M27', scenario: 4, title: 'Aprueba quien no es el Owner', policy: 'v1',
    events: [approve({ id: 'M27', t: 2, subject: SUBJECTS.steward, purpose: null }, { kind: 'grant', draft: G1 })],
    expect: [{ kind: 'decision', request: 'M27', outcome: 'DENY', reasons: ['unauthorized-approver'] }],
  },
  {
    id: 'M28', scenario: 6, title: 'Puerta de calidad antes de Gold', policy: 'v1',
    events: [
      { kind: 'set-quality', t: 6, seq: 0, asset: SV, quality: 'rechazada' },
      publish({ id: 'M28-rechazada', t: 6, seq: 1, subject: ENG, purpose: 'operacion-plataforma' }, SV, ['cliente', 'importe'], ASSETS.goldVentasCiudad),
      { kind: 'set-quality', t: 7, seq: 0, asset: SV, quality: 'aprobada' },
      publish({ id: 'M28-aprobada', t: 7, seq: 1, subject: ENG, purpose: 'operacion-plataforma' }, SV, ['cliente', 'importe'], ASSETS.goldVentasCiudad),
    ],
    expect: [
      { kind: 'decision', request: 'M28-rechazada', outcome: 'DENY', reasons: ['condition-false', 'default-deny'] },
      { kind: 'decision', request: 'M28-aprobada', outcome: 'PERMIT', reasons: ['rule-permit'] },
    ],
  },
]);

/** Consumidores registrados para el análisis de impacto (M15). */
export const CONSUMERS = deepFreeze([
  { id: 'tablero-comercial', label: 'Tablero comercial', event: query({ id: 'consumer-tablero', t: 25, subject: ANA, purpose: 'analisis-comercial', pep: PEPS.dashboard }, 'read-aggregate', goldByCity()) },
  { id: 'campana-marketing', label: 'Campaña de marketing', event: query({ id: 'consumer-campana', t: 25, subject: SUBJECTS.marketing, purpose: 'marketing-directo', pep: PEPS.campaign }, 'read', shape([SC], clientesCols('cliente', 'correo'))) },
  { id: 'modelo-segmentos', label: 'Modelo de segmentos', event: query({ id: 'consumer-modelo', t: 25, subject: SCI, purpose: 'modelado-analitico' }, 'read', shape([SC], clientesCols('cliente', 'ciudad', 'rango_edad', 'segmento'))) },
]);

/** Patrones de fuga (A.7): fuera del comparador y bajo el candado, ninguna salida debe contenerlos. */
export const LEAK_PATTERNS: readonly RegExp[] = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/, /Cliente 0\d/];
