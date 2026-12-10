/**
 * Catálogo de incidentes (§4.4 y A8): 12 incidentes reproducibles y combinables de dos en dos o más. Cada uno declara
 * activación (una transformación de `PipelineConfig`, y a veces de la resolución de consultas), evidencia esperada,
 * detector y recuperación. Los detectores NO importan el motor ni las consultas: reciben `runPipeline` y `queryLineage` por
 * inyección (`IncidentDeps`), de modo que se prueban con dobles y se integran después con B1 y B2.
 *
 * Reglas de diseño:
 *  - Un detector devuelve `Evidence` (números, textos, booleanos o `null` = no disponible). La clave `present` es la firma
 *    del incidente y es la ÚNICA que se exige en combinaciones; las cifras (`standalone: true`) solo se exigen en solitario.
 *  - Los detectores miran la «última época sana» para las firmas de datos y la última época para las de fallo.
 *  - `runIncident` y `runIncidentCombo` nunca lanzan. Ningún mensaje contiene valores de celda (I13).
 */
import type { CatalogEdgeSpec, Change, EmissionGap, PipelineConfig, Role, RunSelector } from './contract';
import { formatColumnId, formatTableId } from './ids';
import { latestVersion, readCell, staleDatasets } from './metrics';
import { oracleApply } from './reference';
import type { LineageEdge, PipelineRun, QueryContext, QueryLineageFn, RunPipelineFn, RunRecord } from './types';
import { deepFreeze } from './util/freeze';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Tipos                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export type EvidenceValue = number | string | boolean | null;
export type Evidence = Readonly<Record<string, EvidenceValue>>;
export type Resolution = NonNullable<QueryContext['resolution']>;

/** Funciones del motor y de las consultas, inyectadas (el dominio de incidentes no depende todavía de B1 ni de B2). */
export interface IncidentDeps {
  readonly runPipeline: RunPipelineFn;
  readonly queryLineage: QueryLineageFn;
}

export interface EvidenceClaim {
  readonly key: string;
  readonly expectation: string;
  /** `true`: solo se exige al ejecutar el incidente en SOLITARIO (cifras absolutas); en combinaciones se omite. */
  readonly standalone: boolean;
  readonly holds: (value: EvidenceValue | undefined, all: Evidence) => boolean;
}

export interface DetectInput {
  readonly run: PipelineRun;
  readonly deps: IncidentDeps;
  readonly role: Role;
  readonly resolution: Resolution;
}

export interface IncidentStep {
  readonly summary: string;
  /** Resolución de las consultas del detector en este estado (solo el incidente 3 usa `naive-latest`). */
  readonly resolution?: Resolution;
  /** Transforma la configuración. `probe` es la ejecución de la configuración de entrada (o `null` si falló). Puede lanzar `IncidentInapplicable`. */
  readonly apply: (config: PipelineConfig, probe: PipelineRun | null) => PipelineConfig;
}

export interface IncidentDefinition {
  readonly id: number;
  readonly key: string;
  readonly title: string;
  readonly preconditions: string;
  readonly cause: string;
  readonly impact: string;
  readonly limits: string;
  /** Ids con los que no se puede combinar (sus efectos se anulan o enmascaran). */
  readonly conflictsWith: readonly number[];
  readonly activation: IncidentStep;
  readonly evidence: readonly EvidenceClaim[];
  readonly detect: (input: DetectInput) => Evidence;
  readonly recovery: IncidentStep;
  readonly recoveryEvidence: readonly EvidenceClaim[];
}

export interface ClaimCheck {
  readonly key: string;
  readonly expectation: string;
  readonly value: EvidenceValue | undefined;
  readonly holds: boolean;
}

export type IncidentExecution =
  | {
      readonly status: 'ok';
      readonly id: number;
      readonly key: string;
      readonly baseline: Evidence;
      readonly activation: Evidence;
      readonly recovery: Evidence;
      readonly activationChecks: readonly ClaimCheck[];
      readonly recoveryChecks: readonly ClaimCheck[];
      /** La firma no existe en la base, aparece al activar y desaparece al recuperar, y toda la evidencia declarada se observó. */
      readonly consistent: boolean;
    }
  | { readonly status: 'error' | 'inapplicable'; readonly id: number; readonly key: string; readonly reason: string };

export type ComboExecution =
  | {
      readonly status: 'ok';
      readonly ids: readonly number[];
      readonly perIncident: readonly { readonly id: number; readonly key: string; readonly activation: Evidence; readonly recovery: Evidence; readonly activationChecks: readonly ClaimCheck[]; readonly recoveryChecks: readonly ClaimCheck[] }[];
      readonly consistent: boolean;
    }
  | { readonly status: 'invalid' | 'error'; readonly ids: readonly number[]; readonly reason: string };

/** Un incidente que no se puede aplicar a la configuración dada (p. ej. falta la fila que debe alterar). */
export class IncidentInapplicable extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'IncidentInapplicable';
  }
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ayudas de configuración                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

const sameSpec = (a: CatalogEdgeSpec, b: CatalogEdgeSpec): boolean => a.from === b.from && a.to === b.to && a.level === b.level && a.kind === b.kind && a.role === b.role;

function withOptions(config: PipelineConfig, patch: Partial<PipelineConfig['options']>): PipelineConfig {
  return { ...config, options: { ...config.options, ...patch } };
}
function addCatalog(config: PipelineConfig, side: 'extra' | 'remove', spec: CatalogEdgeSpec): PipelineConfig {
  const cur = config.options.catalog;
  return withOptions(config, { catalog: { ...cur, [side]: [...cur[side].filter((s) => !sameSpec(s, spec)), spec] } });
}
function dropCatalog(config: PipelineConfig, side: 'extra' | 'remove', spec: CatalogEdgeSpec): PipelineConfig {
  const cur = config.options.catalog;
  return withOptions(config, { catalog: { ...cur, [side]: cur[side].filter((s) => !sameSpec(s, spec)) } });
}
function appendEpoch(config: PipelineConfig, label: string, changes: readonly Change[]): PipelineConfig {
  const last = config.epochs.length === 0 ? 0 : config.epochs[config.epochs.length - 1].at;
  return { ...config, epochs: [...config.epochs, { label, at: last + 1000, changes, reprocess: true }] };
}
function applySource(config: PipelineConfig, change: Change): PipelineConfig {
  return { ...config, sources: oracleApply(config.sources, change) };
}

/** Ejecuciones (proceso, época) de la sonda que contienen una operación del tipo dado. */
function runsWithOp(probe: PipelineRun | null, ops: readonly string[]): RunSelector[] {
  if (!probe) throw new IncidentInapplicable('no hay ejecución base para localizar los procesos');
  const out: RunSelector[] = [];
  for (const r of probe.runs) if (r.ops.some((o) => ops.includes(o.op))) out.push({ processId: r.processId, epoch: r.epoch });
  if (out.length === 0) throw new IncidentInapplicable(`la ejecución base no tiene operaciones ${ops.join(' ni ')}`);
  return out;
}
const selKey = (s: RunSelector): string => `${s.processId}@${s.epoch}`;

const hasKeyRow = (config: PipelineConfig, source: 'ventas' | 'clientes', key: string): boolean => {
  const col = source === 'ventas' ? 'txn' : 'cliente';
  return config.sources[source].rows.some((r) => r[col] === key);
};

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ayudas de detección (solo leen la ejecución y llaman a las funciones inyectadas)                                   */
/* ------------------------------------------------------------------------------------------------------------------ */

const epochsOf = (run: PipelineRun): number[] => [...new Set(run.runs.map((r) => r.epoch))].sort((a, b) => a - b);
const failedIn = (rs: readonly RunRecord[]): boolean => rs.some((r) => r.status === 'failed' || r.ops.some((o) => o.status === 'failed'));

/** Última época sin fallos (las firmas de datos se miden ahí); si todas fallan, la última. `null` sin ejecuciones. */
export function lastOkEpoch(run: PipelineRun): number | null {
  const es = epochsOf(run);
  for (let i = es.length - 1; i >= 0; i--) if (!failedIn(run.runs.filter((r) => r.epoch === es[i]))) return es[i];
  return es.length === 0 ? null : es[es.length - 1];
}
const lastEpoch = (run: PipelineRun): number | null => {
  const es = epochsOf(run);
  return es.length === 0 ? null : es[es.length - 1];
};

function opSum(run: PipelineRun, epoch: number | null, op: string, field: 'duplicates' | 'fanOutExtra'): number | null {
  if (epoch === null) return null;
  const ops = run.runs.filter((r) => r.epoch === epoch).flatMap((r) => r.ops).filter((o) => o.op === op && o.status === 'succeeded');
  return ops.length === 0 ? null : ops.reduce((a, o) => a + o[field], 0);
}

type Q = Parameters<QueryLineageFn>[1];
/** Ejecuta una consulta y devuelve su `data` si salió `ok`; `null` si no (nunca lanza). */
function ask<R>(input: DetectInput, query: Q, pick: (data: unknown) => R | null): R | null {
  try {
    const r = input.deps.queryLineage(input.run, query, { role: input.role, resolution: input.resolution, rerun: input.deps.runPipeline });
    return r.status === 'ok' ? pick(r.data) : null;
  } catch {
    return null;
  }
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const edgesOfData = (d: unknown): readonly LineageEdge[] | null => (isObj(d) && Array.isArray(d['edges']) ? (d['edges'] as LineageEdge[]) : null);

const TOTAL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const totalOf = (run: PipelineRun, version?: number): number | null => {
  const c = readCell(run, version === undefined ? TOTAL : { ...TOTAL, version });
  return c.kind === 'value' ? c.value : null;
};

/** Restos de la ejecución con sus propios literales restringidos (para la prueba de fuga, sin valores en mensajes). */
function restrictedLiterals(run: PipelineRun): string[] {
  const v = latestVersion(run, 'raw.clientes');
  const ver = v === null ? undefined : run.versions.find((x) => x.dataset === 'raw.clientes' && x.version === v);
  const rows = v === null ? undefined : run.tables[`raw.clientes@${v}`];
  if (!ver || !rows) return [];
  const i = ver.schema.indexOf('documento');
  return i < 0 ? [] : rows.map((r) => String(r[i])).filter((s) => s.length >= 6);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Definiciones                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------ */

const claim = (key: string, expectation: string, holds: EvidenceClaim['holds'], standalone = false): EvidenceClaim => ({ key, expectation, standalone, holds });
const isTrue = (v: EvidenceValue | undefined): boolean => v === true;
const isFalse = (v: EvidenceValue | undefined): boolean => v === false;
const eq = (n: EvidenceValue): ((v: EvidenceValue | undefined) => boolean) => (v) => v === n;
const atLeast = (n: number): ((v: EvidenceValue | undefined) => boolean) => (v) => typeof v === 'number' && v >= n;
const PRESENT = claim('present', 'la firma del incidente es observable', isTrue);
const ABSENT = claim('present', 'la firma del incidente ya no es observable', isFalse);

const S1: CatalogEdgeSpec = { from: 'tbl:silver.ventas', to: 'tbl:gold.ventas_ciudad', level: 'table', kind: 'value', role: 'aggregate' };
const S2: CatalogEdgeSpec = { from: 'tbl:ventas.transacciones', to: 'tbl:gold.ventas_ciudad', level: 'table', kind: 'value', role: 'copy' };
const S8: CatalogEdgeSpec = { from: 'tbl:gold.ventas_ciudad', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' };
const S10: CatalogEdgeSpec = { from: 'col:silver.ventas.documento', to: 'col:gold.ventas_ciudad.n_ventas', level: 'column', kind: 'value', role: 'copy' };

const L_STALE_EPOCH = 'reproceso con T002 = 65 000';
const L_ERROR_EPOCH = 'error de captura en T007';
const L_FIX_EPOCH = 'corrección de T007';
const L_DROP_EPOCH = 'retiro de Ventas';
const L_DRIFT_EPOCH = 'renombre de importe_cop a monto_cop';
const L_ALIAS_EPOCH = 'alias: monto_cop vuelve a importe_cop';

const T002_TO_65K: Change = { kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'importe_cop', value: 65000 };
const T007_TO_550K: Change = { kind: 'set-cell', source: 'ventas', row: { key: 'T007' }, column: 'importe_cop', value: 550000 };
const T007_TO_55K: Change = { kind: 'set-cell', source: 'ventas', row: { key: 'T007' }, column: 'importe_cop', value: 55000 };
const DUP_C01: Change = { kind: 'duplicate-row', source: 'clientes', row: { key: 'C01' } };
const DUP_T001_CONFLICT: Change = { kind: 'duplicate-row', source: 'ventas', row: { key: 'T001' }, override: { importe_cop: 90000 } };
const HYPOTHESIS_C02: Change = { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' };

const incident1: IncidentDefinition = {
  id: 1,
  key: 'missing-dependency',
  title: 'Dependencia ausente del catálogo',
  preconditions: 'El catálogo declara las dependencias del pipeline.',
  cause: 'Un proceso lee una tabla que el catálogo no declara.',
  impact: 'El catálogo subestima las dependencias: un análisis de impacto basado solo en él omitiría ese camino.',
  limits: 'Se simula retirando una arista del catálogo; no se analiza SQL (A13).',
  conflictsWith: [],
  activation: { summary: 'Se retira del catálogo la arista silver → gold, que la ejecución sí confirma.', apply: (c) => addCatalog(c, 'remove', S1) },
  evidence: [PRESENT, claim('notInCatalog', 'al menos una arista confirmada por la ejecución y ausente del catálogo, con aviso de discrepancia', atLeast(1))],
  detect: (input) => {
    const edges = ask(input, { kind: 'upstream', from: formatTableId('gold.ventas_ciudad'), levels: ['table'], maxDepth: 1 }, edgesOfData);
    const n = edges === null ? null : edges.filter((e) => e.discrepancy === 'not-in-catalog' && e.status === 'confirmed').length;
    return { present: n !== null && n >= 1, notInCatalog: n };
  },
  recovery: { summary: 'Se declara la dependencia: el catálogo concuerda con la ejecución.', apply: (c) => dropCatalog(c, 'remove', S1) },
  recoveryEvidence: [ABSENT, claim('notInCatalog', 'ninguna arista queda ausente del catálogo', eq(0))],
};

const incident2: IncidentDefinition = {
  id: 2,
  key: 'stale-lineage',
  title: 'Linaje desactualizado',
  preconditions: 'El catálogo declara una dependencia que el proceso ya no usa.',
  cause: 'Nadie retiró del catálogo una dependencia vieja.',
  impact: 'Un análisis de impacto sobreestima el alcance: avisa de efectos que no existen.',
  limits: 'La contradicción se mide con la última ejecución exitosa con evidencia completa.',
  conflictsWith: [6],
  activation: { summary: 'El catálogo declara que Gold lee directamente de Ventas, algo que ninguna ejecución hace.', apply: (c) => addCatalog(c, 'extra', S2) },
  evidence: [PRESENT, claim('contradicted', 'una arista declarada sin respaldo de ninguna ejecución reciente', atLeast(1)), claim('provingRun', 'se muestra la ejecución que lo demuestra', (v) => typeof v === 'string' && v.length > 0)],
  detect: (input) => {
    const edges = ask(input, { kind: 'upstream', from: formatTableId('gold.ventas_ciudad'), levels: ['table'], maxDepth: 1 }, edgesOfData);
    const n = edges === null ? null : edges.filter((e) => e.discrepancy === 'contradicted-by-run' && e.status === 'declared').length;
    const joins = input.run.runs.filter((r) => r.status === 'succeeded' && r.evidencePresent && r.ops.some((o) => o.op === 'aggregate'));
    return { present: n !== null && n >= 1, contradicted: n, provingRun: joins.length === 0 ? null : joins[joins.length - 1].runId };
  },
  recovery: { summary: 'Se retira la dependencia vieja del catálogo.', apply: (c) => dropCatalog(c, 'extra', S2) },
  recoveryEvidence: [ABSENT, claim('contradicted', 'ninguna arista declarada queda contradicha', eq(0))],
};

const incident3: IncidentDefinition = {
  id: 3,
  key: 'wrong-version',
  title: 'Versión equivocada en la consulta histórica',
  preconditions: 'Existe más de una versión de Silver y de Gold.',
  cause: 'La consulta histórica resuelve «la última versión» de cada tabla en lugar de las versiones que registró la ejecución.',
  impact: 'Las contribuciones no reconstruyen el valor histórico (I5 lo detecta).',
  limits: 'El modo `naive-latest` existe solo para reproducir este incidente.',
  conflictsWith: [6],
  activation: {
    summary: 'Se reprocesa con T002 = 65 000 y la consulta histórica resuelve con la última versión (naive-latest).',
    resolution: 'naive-latest',
    apply: (c) => appendEpoch(c, L_STALE_EPOCH, [T002_TO_65K]),
  },
  evidence: [
    PRESENT,
    claim('reconstruction', 'la reconstrucción de la versión histórica no coincide con su valor', eq('mismatch')),
    claim('historicTotal', 'el total registrado de la versión 1 es 280 000', eq(280000), true),
    claim('reconstructedSum', 'la suma reconstruida con la versión equivocada es 295 000', eq(295000), true),
  ],
  detect: (input) => {
    const cell = { ...TOTAL, version: 1 };
    const rec = ask(
      input,
      { kind: 'contributions', cell, asOf: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } },
      (d) => (isObj(d) && isObj(d['reconstruction']) ? (d['reconstruction'] as { kind: string; sum?: number }) : null),
    );
    return { present: rec?.kind === 'mismatch', reconstruction: rec?.kind ?? null, historicTotal: totalOf(input.run, 1), reconstructedSum: typeof rec?.sum === 'number' ? rec.sum : null };
  },
  recovery: { summary: 'La consulta resuelve con las versiones registradas por la ejecución (run-recorded).', resolution: 'run-recorded', apply: (c) => c },
  recoveryEvidence: [ABSENT, claim('reconstruction', 'la reconstrucción coincide con el valor histórico', eq('exact')), claim('reconstructedSum', 'la suma reconstruida es 280 000', eq(280000), true)],
};

const incident4: IncidentDefinition = {
  id: 4,
  key: 'join-duplication',
  title: 'Duplicación por join',
  preconditions: 'La dimensión de clientes se une a las ventas por la clave `cliente`.',
  cause: 'C01 aparece dos veces en CRM: el join multiplica sus ventas (fan-out).',
  impact: 'Bogotá 275 000 y Total 380 000; T001 contribuye dos veces, por dos caminos.',
  limits: 'La multiplicidad es declarada (I2): el motor la informa, no la oculta.',
  conflictsWith: [12],
  activation: {
    summary: 'C01 se duplica en la dimensión de clientes.',
    apply: (c) => {
      if (!hasKeyRow(c, 'clientes', 'C01')) throw new IncidentInapplicable('la dimensión no tiene la fila C01 que duplicar');
      return applySource(c, DUP_C01);
    },
  },
  evidence: [
    PRESENT,
    claim('fanOutExtra', 'el join declara filas adicionales por multiplicidad', atLeast(1)),
    claim('maxMultiplicity', 'alguna fuente contribuye más de una vez', atLeast(2)),
    claim('total', 'el total vigente es 380 000', eq(380000), true),
    claim('t001Aportes', 'T001 aporta dos veces al total', eq(2), true),
    claim('distinctSources', 'los contribuyentes distintos siguen siendo 4', eq(4), true),
  ],
  detect: (input) => {
    const epoch = lastOkEpoch(input.run);
    const fan = opSum(input.run, epoch, 'join', 'fanOutExtra');
    const contrib = ask(input, { kind: 'contributions', cell: TOTAL }, (d) => (isObj(d) && Array.isArray(d['contributions']) ? (d as unknown as { contributions: { source: { key: string }; multiplicity: number }[]; distinctSources: number }) : null));
    const maxMult = contrib === null ? null : contrib.contributions.reduce((a, c) => Math.max(a, c.multiplicity), 0);
    const t001 = contrib === null ? null : contrib.contributions.filter((c) => c.source.key === 'T001').reduce((a, c) => a + c.multiplicity, 0);
    return { present: fan !== null && fan >= 1 && maxMult !== null && maxMult >= 2, fanOutExtra: fan, maxMultiplicity: maxMult, total: totalOf(input.run), t001Aportes: t001, distinctSources: contrib?.distinctSources ?? null };
  },
  recovery: { summary: 'Se deduplica la dimensión antes del join.', apply: (c) => withOptions(c, { dimensionDedupe: true }) },
  recoveryEvidence: [ABSENT, claim('fanOutExtra', 'ya no hay filas por multiplicidad', eq(0)), claim('total', 'el total vuelve a 280 000', eq(280000), true)],
};

const incident5: IncidentDefinition = {
  id: 5,
  key: 'propagated-error',
  title: 'Error propagado desde el origen',
  preconditions: 'Una versión anterior del indicador sirve de referencia.',
  cause: 'Error de captura: T007 = 550 000 en lugar de 55 000.',
  impact: 'Cali, el Total, el Tablero y el Reporte quedan mal: la causa está dos pasos más arriba.',
  limits: 'La causa raíz se busca contra el valor de la versión base; sin referencia el motor no adivina.',
  conflictsWith: [],
  activation: { summary: 'Una época posterior captura T007 con 550 000 y reprocesa.', apply: (c) => appendEpoch(c, L_ERROR_EPOCH, [T007_TO_550K]) },
  evidence: [
    PRESENT,
    claim('rootCauseKey', 'la causa raíz es la fila T007', eq('T007')),
    claim('propagatedTo', 'el error se propaga a algún nodo aguas abajo', atLeast(1)),
    claim('observedTotal', 'el total observado es 775 000', eq(775000), true),
    claim('expectedTotal', 'el total esperado es 280 000', eq(280000), true),
    claim('explainsDelta', 'T007 explica exactamente la diferencia', isTrue, true),
  ],
  detect: (input) => {
    const expected = totalOf(input.run, 1);
    const observed = totalOf(input.run);
    type Cand = { source: { key: string }; column: string; after: number; explainsDelta: boolean; propagatedTo: readonly unknown[] };
    const cands = ask(
      input,
      { kind: 'rootCause', cell: TOTAL, ...(expected === null ? {} : { expected }) },
      (d) => (isObj(d) && Array.isArray(d['candidates']) ? (d['candidates'] as Cand[]) : null),
    );
    const hit = cands?.find((x) => x.source.key === 'T007' && x.column === 'importe_cop' && x.after === 550000) ?? null;
    return {
      present: hit !== null && hit.propagatedTo.length >= 1,
      rootCauseKey: hit ? hit.source.key : null,
      propagatedTo: hit ? hit.propagatedTo.length : null,
      observedTotal: observed,
      expectedTotal: expected,
      explainsDelta: hit ? hit.explainsDelta : null,
    };
  },
  recovery: { summary: 'Se corrige T007 en una época posterior y se reprocesa.', apply: (c) => appendEpoch(c, L_FIX_EPOCH, [T007_TO_55K]) },
  recoveryEvidence: [ABSENT, claim('observedTotal', 'el total vuelve a 280 000', eq(280000), true)],
};

const incident6: IncidentDefinition = {
  id: 6,
  key: 'evidence-loss',
  title: 'Pérdida de evidencia de ejecución',
  preconditions: 'Las ejecuciones de integración emiten evidencia.',
  cause: 'Se pierde el registro de las ejecuciones de integración.',
  impact: 'Las aristas que solo respaldaba esa evidencia pasan de confirmadas a declaradas o desconocidas, con su motivo.',
  limits: 'Los valores no cambian: cambia cuánto se puede afirmar (I20: no se pierde ninguna arista).',
  conflictsWith: [],
  activation: {
    summary: 'Se pierde la evidencia de todas las ejecuciones de integración.',
    apply: (c, probe) => {
      const sels = runsWithOp(probe, ['join']);
      const have = new Set(c.options.evidenceLoss.map(selKey));
      return withOptions(c, { evidenceLoss: [...c.options.evidenceLoss, ...sels.filter((s) => !have.has(selKey(s)))] });
    },
  },
  evidence: [
    PRESENT,
    claim('degraded', 'hay aristas degradadas (declaradas o desconocidas) por evidencia perdida', atLeast(1)),
    claim('withoutReason', 'ninguna arista degradada queda sin motivo', eq(0)),
  ],
  detect: (input) => {
    const edges = ask(input, { kind: 'upstream', from: formatTableId('silver.ventas'), levels: ['table', 'column'], maxDepth: 2 }, edgesOfData);
    if (edges === null) return { present: false, degraded: null, unknown: null, withoutReason: null };
    const degraded = edges.filter((e) => e.status === 'unknown' || (e.status === 'declared' && e.reason === 'evidence-lost'));
    const withoutReason = edges.filter((e) => e.status !== 'confirmed' && e.reason === 'run-evidence').length;
    return { present: degraded.length >= 1, degraded: degraded.length, unknown: edges.filter((e) => e.status === 'unknown').length, withoutReason };
  },
  recovery: {
    summary: 'Se restaura el registro de las ejecuciones de integración.',
    apply: (c, probe) => {
      const sels = new Set(runsWithOp(probe, ['join']).map((s) => s.processId));
      return withOptions(c, { evidenceLoss: c.options.evidenceLoss.filter((s) => !sels.has(s.processId)) });
    },
  },
  recoveryEvidence: [ABSENT, claim('degraded', 'ninguna arista queda degradada', eq(0))],
};

const incident7: IncidentDefinition = {
  id: 7,
  key: 'source-removed',
  title: 'Fuente retirada',
  preconditions: 'Ventas alimenta la ingesta.',
  cause: 'Se retira la fuente Ventas.',
  impact: 'La ingesta falla y el impacto descendente lista todo lo que depende de Ventas, hasta los consumidores.',
  limits: 'No se propagan borrados: es una falla de ingesta, no una eliminación de datos.',
  conflictsWith: [11, 12],
  activation: { summary: 'Una época posterior retira la fuente Ventas y reprocesa.', apply: (c) => appendEpoch(c, L_DROP_EPOCH, [{ kind: 'drop-source', source: 'ventas' }]) },
  evidence: [
    PRESENT,
    claim('failedIngest', 'la ejecución de ingesta falla', atLeast(1)),
    claim('consumersReached', 'el impacto descendente alcanza a los dos consumidores', atLeast(2)),
  ],
  detect: (input) => {
    const e = lastEpoch(input.run);
    const rs = e === null ? [] : input.run.runs.filter((r) => r.epoch === e);
    const failed = rs.filter((r) => r.ops.some((o) => o.op === 'ingest' && o.status === 'failed' && o.reason === 'source-unavailable') || (r.status === 'failed' && r.reason === 'source-unavailable')).length;
    const reached = ask(
      input,
      { kind: 'downstream', from: formatTableId('ventas.transacciones'), levels: ['table'], maxDepth: 12 },
      (d) => (isObj(d) && Array.isArray(d['reached']) ? (d['reached'] as { node: { dataset?: string } }[]) : null),
    );
    const consumers = reached === null ? null : new Set(reached.map((x) => x.node.dataset).filter((x): x is string => typeof x === 'string' && x.startsWith('consumer.'))).size;
    return { present: failed >= 1 && consumers !== null && consumers >= 2, failedIngest: failed, consumersReached: consumers };
  },
  recovery: { summary: 'Se restaura la fuente Ventas (se retira el retiro).', apply: (c) => ({ ...c, epochs: c.epochs.filter((e) => e.label !== L_DROP_EPOCH) }) },
  recoveryEvidence: [ABSENT, claim('failedIngest', 'la ingesta ya no falla', eq(0))],
};

const incident8: IncidentDefinition = {
  id: 8,
  key: 'cyclic-dependency',
  title: 'Dependencia cíclica declarada',
  preconditions: 'El catálogo admite dependencias declaradas.',
  cause: 'El catálogo declara que Silver depende de Gold, que depende de Silver.',
  impact: 'Los recorridos deben terminar y el ciclo se informa con su camino (I8).',
  limits: 'El motor ejecutado es un DAG; el ciclo vive en los metadatos declarados.',
  conflictsWith: [],
  activation: { summary: 'Se declara la arista gold → silver, que cierra un ciclo.', apply: (c) => addCatalog(c, 'extra', S8) },
  evidence: [
    PRESENT,
    claim('terminated', 'el recorrido termina', isTrue),
    claim('cycles', 'se informa al menos un ciclo', atLeast(1)),
    claim('witnessLength', 'el ciclo viene con su camino testigo', atLeast(2)),
    claim('depthRespected', 'el recorrido respeta maxDepth', isTrue),
  ],
  detect: (input) => {
    type G = { cycles: { witness: readonly unknown[] }[]; reached: { depth: number }[] };
    const g = ask(input, { kind: 'downstream', from: formatTableId('silver.ventas'), levels: ['table'], maxDepth: 12 }, (d) => (isObj(d) && Array.isArray(d['cycles']) && Array.isArray(d['reached']) ? (d as unknown as G) : null));
    if (g === null) return { present: false, terminated: false, cycles: null, witnessLength: null, depthRespected: null };
    return { present: g.cycles.length >= 1, terminated: true, cycles: g.cycles.length, witnessLength: g.cycles.length === 0 ? 0 : g.cycles[0].witness.length, depthRespected: g.reached.every((x) => x.depth <= 12) };
  },
  recovery: { summary: 'Se corrige la declaración: se retira la arista cíclica.', apply: (c) => dropCatalog(c, 'extra', S8) },
  recoveryEvidence: [ABSENT, claim('cycles', 'ya no hay ciclos informados', eq(0))],
};

const incident9: IncidentDefinition = {
  id: 9,
  key: 'conflicting-duplicate',
  title: 'Duplicado contradictorio',
  preconditions: 'La deduplicación usa la política keep-first.',
  cause: 'Llega un reenvío de T001 con un importe distinto.',
  impact: 'Solo una copia contribuye; la otra queda como evidencia `duplicate-of` con conflicto, y nada se descarta en silencio.',
  limits: 'La política (keep-first o keep-last) decide qué valor contribuye; el agregado cambia si el contenido difiere.',
  conflictsWith: [12],
  activation: {
    summary: 'Se añade un reenvío de T001 con 90 000.',
    apply: (c) => {
      if (!hasKeyRow(c, 'ventas', 'T001')) throw new IncidentInapplicable('Ventas no tiene la fila T001 que reenviar');
      return applySource(c, DUP_T001_CONFLICT);
    },
  },
  evidence: [
    PRESENT,
    claim('conflictingDuplicates', 'al menos un duplicado difiere en contenido', atLeast(1)),
    claim('t001Contributors', 'solo una copia de T001 contribuye', eq(1), true),
  ],
  detect: (input) => {
    const epoch = lastOkEpoch(input.run);
    const runIds = new Set(input.run.runs.filter((r) => r.epoch === epoch).map((r) => r.runId));
    const prov = input.run.provenance.filter((p) => p.op === 'dedupe' && p.output.dataset === 'dedup.transacciones' && runIds.has(p.opId.slice(0, p.opId.indexOf('/'))));
    const conflicting = prov.length === 0 ? null : prov.reduce((a, p) => a + (p.dispositions[0] ?? []).filter((d) => d.kind === 'duplicate' && !d.exact).length, 0);
    const contrib = ask(input, { kind: 'contributions', cell: TOTAL }, (d) => (isObj(d) && Array.isArray(d['contributions']) ? (d['contributions'] as { source: { key: string }; multiplicity: number }[]) : null));
    const t001 = contrib === null ? null : contrib.filter((c) => c.source.key === 'T001').reduce((a, c) => a + c.multiplicity, 0);
    return { present: conflicting !== null && conflicting >= 1, conflictingDuplicates: conflicting, t001Contributors: t001 };
  },
  recovery: {
    summary: 'Se corrige la fuente: se retira el reenvío contradictorio.',
    apply: (c) => {
      const rows = c.sources.ventas.rows.filter((r) => r['txn'] === 'T001');
      if (rows.length < 2) throw new IncidentInapplicable('no hay un reenvío de T001 que retirar');
      return applySource(c, { kind: 'delete-row', source: 'ventas', row: { key: 'T001', occurrence: rows.length } });
    },
  },
  recoveryEvidence: [ABSENT, claim('conflictingDuplicates', 'ya no hay duplicados contradictorios', eq(0))],
};

const incident10: IncidentDefinition = {
  id: 10,
  key: 'restricted-propagation',
  title: 'Propagación de un atributo restringido',
  preconditions: '`documento` está clasificado como restringido y llega a Silver.',
  cause: 'Se declara que `documento` se copia hasta Gold.',
  impact: 'La clasificación se propaga por aristas `value`: Gold queda restringido; el rol analista ve «columna restringida» y nunca el valor.',
  limits: 'La redacción es pedagógica, no una medida de seguridad (A6). Se declara con una arista de catálogo hacia una columna de Gold existente.',
  conflictsWith: [],
  activation: { summary: 'El catálogo declara una copia de `documento` hacia una columna de Gold.', apply: (c) => addCatalog(c, 'extra', S10) },
  evidence: [
    PRESENT,
    claim('restrictedInGold', 'hay nodos restringidos aguas abajo, en Gold', atLeast(1)),
    claim('leakToAnalista', 'el rol analista nunca ve un valor restringido', isFalse),
  ],
  detect: (input) => {
    const q: Q = { kind: 'downstream', from: formatColumnId('silver.ventas', 'documento'), levels: ['column'], kinds: ['value'], maxDepth: 4 };
    const asCustodian = ask(input, q, (d) => (isObj(d) && Array.isArray(d['reached']) ? (d['reached'] as { node: { dataset?: string; classification?: string } }[]) : null));
    const restricted = asCustodian === null ? null : asCustodian.filter((x) => x.node.dataset?.startsWith('gold.') === true && x.node.classification === 'restricted').length;
    let leak: boolean | null = null;
    try {
      const r = input.deps.queryLineage(input.run, q, { role: 'analista', resolution: input.resolution });
      const text = JSON.stringify(r);
      leak = restrictedLiterals(input.run).some((lit) => text.includes(lit));
    } catch {
      leak = null;
    }
    return { present: restricted !== null && restricted >= 1, restrictedInGold: restricted, leakToAnalista: leak };
  },
  recovery: { summary: 'Se retira la columna declarada en Gold.', apply: (c) => dropCatalog(c, 'extra', S10) },
  recoveryEvidence: [ABSENT, claim('restrictedInGold', 'ya no hay nodos restringidos en Gold', eq(0)), claim('leakToAnalista', 'sin fuga', isFalse)],
};

const incident11: IncidentDefinition = {
  id: 11,
  key: 'hidden-dependency',
  title: 'Dependencia oculta',
  preconditions: 'Las ejecuciones declaran exhaustivamente lo que leen.',
  cause: 'Un proceso lee sin emitir las aristas de integración (dependencia dinámica).',
  impact: 'El impacto efectivo supera al potencial: `falseNegatives ≠ ∅` indica linaje incompleto.',
  limits: 'La brecha se simula con `emissionGaps`; el cálculo es el mismo, solo se deja de emitir.',
  conflictsWith: [7, 12],
  activation: {
    summary: 'La integración y la agregación calculan igual pero no emiten sus aristas de integración.',
    apply: (c, probe) => {
      const sels = runsWithOp(probe, ['join', 'aggregate']);
      const have = new Set(c.options.emissionGaps.map((g) => `${selKey(g)}/${g.kind}`));
      const gaps: EmissionGap[] = sels.map((s) => ({ ...s, kind: 'integration' as const })).filter((g) => !have.has(`${selKey(g)}/${g.kind}`));
      return withOptions(c, { emissionGaps: [...c.options.emissionGaps, ...gaps] });
    },
  },
  evidence: [PRESENT, claim('falseNegatives', 'el impacto efectivo contiene celdas que el potencial no alcanzó', atLeast(1)), claim('incompleteReadRuns', 'hay ejecuciones con lecturas no declaradas', atLeast(1))],
  detect: (input) => {
    const impact = ask(input, { kind: 'impact', change: HYPOTHESIS_C02, mode: 'effective' }, (d) => (isObj(d) && Array.isArray(d['falseNegatives']) ? (d['falseNegatives'] as unknown[]) : null));
    const incomplete = input.run.runs.filter((r) => !r.readsComplete).length;
    return { present: impact !== null && impact.length >= 1 && incomplete >= 1, falseNegatives: impact === null ? null : impact.length, incompleteReadRuns: incomplete };
  },
  recovery: {
    summary: 'Se emite la lectura: se retiran las brechas de emisión.',
    apply: (c, probe) => {
      const sels = new Set(runsWithOp(probe, ['join', 'aggregate']).map((s) => s.processId));
      return withOptions(c, { emissionGaps: c.options.emissionGaps.filter((g) => !sels.has(g.processId)) });
    },
  },
  recoveryEvidence: [ABSENT, claim('falseNegatives', 'ya no hay falsos negativos', eq(0))],
};

const incident12: IncidentDefinition = {
  id: 12,
  key: 'schema-drift',
  title: 'Deriva de esquema',
  preconditions: 'La regla de validación nombra su columna.',
  cause: 'La fuente renombra `importe_cop` a `monto_cop` (E5).',
  impact: 'La validación falla con `column-not-found`; el resto queda omitido y Gold e indicadores quedan desactualizados. El motor no adivina el renombre.',
  limits: 'La inferencia `rename-position` solo sugiere; nunca se aplica al motor.',
  conflictsWith: [4, 7, 9, 11],
  activation: {
    summary: 'Una época posterior renombra la columna de importe y se activa la inferencia.',
    apply: (c) => withOptions(appendEpoch(c, L_DRIFT_EPOCH, [{ kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' }]), { inference: true }),
  },
  evidence: [
    PRESENT,
    claim('failedColumnNotFound', 'una operación falla con column-not-found sobre importe_cop', atLeast(1)),
    claim('skippedUpstream', 'las operaciones siguientes quedan omitidas', atLeast(1)),
    claim('staleDatasets', 'hay productos desactualizados', atLeast(1)),
    claim('rawSchemaChanged', 'raw.transacciones tiene una versión nueva con esquema distinto', isTrue, true),
  ],
  detect: (input) => {
    const e = lastEpoch(input.run);
    const rs = e === null ? [] : input.run.runs.filter((r) => r.epoch === e);
    const failed = rs.flatMap((r) => r.ops).filter((o) => o.status === 'failed' && o.reason === 'column-not-found' && o.column === 'importe_cop').length;
    const skipped = rs.flatMap((r) => r.ops).filter((o) => o.status === 'skipped' && o.reason === 'upstream-failed').length;
    return { present: failed >= 1 && skipped >= 1, failedColumnNotFound: failed, skippedUpstream: skipped, staleDatasets: staleDatasets(input.run).length, inferredRename: input.run.emitted.edges.filter((x) => x.reason === 'inference:rename-position').length, rawSchemaChanged: new Set(input.run.versions.filter((v) => v.dataset === 'raw.transacciones').map((v) => v.schema.join(','))).size > 1 };
  },
  recovery: { summary: 'Se declara el alias: una época posterior devuelve el nombre original.', apply: (c) => appendEpoch(c, L_ALIAS_EPOCH, [{ kind: 'rename-column', source: 'ventas', from: 'monto_cop', to: 'importe_cop' }]) },
  recoveryEvidence: [ABSENT, claim('failedColumnNotFound', 'ya no hay fallos por columna inexistente', eq(0))],
};

export const INCIDENTS: readonly IncidentDefinition[] = deepFreeze([incident1, incident2, incident3, incident4, incident5, incident6, incident7, incident8, incident9, incident10, incident11, incident12]);
export const INCIDENT_IDS: readonly number[] = INCIDENTS.map((i) => i.id);
export const INCIDENT_KEYS: readonly string[] = INCIDENTS.map((i) => i.key);

export function incidentById(id: number): IncidentDefinition | undefined {
  return INCIDENTS.find((i) => i.id === id);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ejecución                                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

const errText = (e: unknown): string => (e instanceof Error ? e.message : 'fallo no identificado');

function check(claims: readonly EvidenceClaim[], evidence: Evidence, standalone: boolean): ClaimCheck[] {
  return claims.filter((c) => standalone || !c.standalone).map((c) => ({ key: c.key, expectation: c.expectation, value: evidence[c.key], holds: c.holds(evidence[c.key], evidence) }));
}

function runOk(deps: IncidentDeps, config: PipelineConfig): PipelineRun {
  const r = deps.runPipeline(config);
  if (r.status !== 'ok') throw new Error(`el motor rechazó la configuración (${r.reasons.length} motivo(s))`);
  return r.run;
}

function detect(def: IncidentDefinition, run: PipelineRun, deps: IncidentDeps, resolution: Resolution): Evidence {
  return def.detect({ run, deps, role: 'custodio', resolution });
}

/**
 * Ejecuta UN incidente: base (la firma no debe existir) → activación (debe aparecer) → recuperación (debe desaparecer).
 * Nunca lanza: un incidente inaplicable o un fallo del motor son resultados con motivo.
 */
export function runIncident(def: IncidentDefinition, deps: IncidentDeps, base: PipelineConfig): IncidentExecution {
  try {
    const baseRun = runOk(deps, base);
    const baseline = detect(def, baseRun, deps, 'run-recorded');
    const activated = def.activation.apply(base, baseRun);
    const run1 = runOk(deps, activated);
    const activation = detect(def, run1, deps, def.activation.resolution ?? 'run-recorded');
    const recovered = def.recovery.apply(activated, run1);
    const run2 = runOk(deps, recovered);
    const recovery = detect(def, run2, deps, def.recovery.resolution ?? 'run-recorded');
    const activationChecks = check(def.evidence, activation, true);
    const recoveryChecks = check(def.recoveryEvidence, recovery, true);
    const consistent = baseline['present'] === false && activationChecks.every((c) => c.holds) && recoveryChecks.every((c) => c.holds);
    return { status: 'ok', id: def.id, key: def.key, baseline, activation, recovery, activationChecks, recoveryChecks, consistent };
  } catch (e) {
    return { status: e instanceof IncidentInapplicable ? 'inapplicable' : 'error', id: def.id, key: def.key, reason: errText(e) };
  }
}

/** Valida una combinación: ids conocidos, sin repetir y sin pares que se enmascaran entre sí. Devuelve el motivo o `null`. */
export function comboProblem(ids: readonly number[]): string | null {
  if (!Array.isArray(ids) || ids.length === 0) return 'la combinación está vacía';
  if (ids.length > INCIDENTS.length) return 'hay más incidentes que los definidos';
  const seen = new Set<number>();
  for (const id of ids) {
    if (!Number.isSafeInteger(id) || incidentById(id) === undefined) return `el incidente ${String(id)} no existe (válidos: 1–${INCIDENTS.length})`;
    if (seen.has(id)) return `el incidente ${id} está repetido`;
    seen.add(id);
  }
  for (const id of ids) {
    const clash = (incidentById(id) as IncidentDefinition).conflictsWith.find((o) => seen.has(o));
    if (clash !== undefined) return `los incidentes ${id} y ${clash} se enmascaran entre sí y no se combinan`;
  }
  return null;
}

/**
 * Combina ≥ 1 incidentes: activa en orden de id (cada activación con la ejecución resultante de las anteriores como
 * sonda), comprueba la firma `present` de cada uno y luego recupera en orden inverso comprobando que desaparece.
 * Solo se exigen las afirmaciones no `standalone`. Nunca lanza.
 */
export function runIncidentCombo(ids: readonly number[], deps: IncidentDeps, base: PipelineConfig): ComboExecution {
  const problem = comboProblem(ids);
  if (problem !== null) return { status: 'invalid', ids: [...ids], reason: problem };
  try {
    const order = [...ids].sort((a, b) => a - b);
    const defs = order.map((id) => incidentById(id) as IncidentDefinition);
    let config = base;
    let probe = runOk(deps, config);
    for (const d of defs) {
      config = d.activation.apply(config, probe);
      probe = runOk(deps, config);
    }
    const activatedRun = probe;
    const activations = defs.map((d) => detect(d, activatedRun, deps, d.activation.resolution ?? 'run-recorded'));
    for (const d of [...defs].reverse()) {
      config = d.recovery.apply(config, probe);
      probe = runOk(deps, config);
    }
    const recoveredRun = probe;
    const perIncident = defs.map((d, i) => {
      const recovery = detect(d, recoveredRun, deps, d.recovery.resolution ?? 'run-recorded');
      return {
        id: d.id,
        key: d.key,
        activation: activations[i],
        recovery,
        activationChecks: check(d.evidence, activations[i], false),
        recoveryChecks: check(d.recoveryEvidence, recovery, false),
      };
    });
    return { status: 'ok', ids: order, perIncident, consistent: perIncident.every((p) => p.activationChecks.every((c) => c.holds) && p.recoveryChecks.every((c) => c.holds)) };
  } catch (e) {
    return { status: 'error', ids: [...ids], reason: errText(e) };
  }
}
