/**
 * `runPipeline` (línea B1): ejecuta el pipeline de la spec §4.2 sobre una configuración y devuelve un `PipelineRun`
 * determinista y congelado, o `rejected` con motivos. NUNCA lanza.
 *
 * Reglas que aplica (todas del Apéndice A):
 *  - A2 disposición única (en las operaciones), E5: la validación falla y el resto queda `skipped: upstream-failed`.
 *  - A7 versionado por contenido: una versión nueva solo existe si cambia la huella (`VersionStore`).
 *  - A10 `events` con `seq` creciente; el prefijo `seq ≤ k` define el estado en el paso k.
 *  - E6 (arquitectura §3): una ejecución con `evidencePresent = false` NO emite aristas ni `RowProvenance`; sus
 *    `OpRecord` se conservan. `emissionGaps` suprime las aristas de un `kind` (y su bit de procedencia) y deja
 *    `readsComplete = false`.
 *  - I11: el reloj es simulado y entero; sin Date, Math.random ni performance. La huella es
 *    `fingerprintOf(canonicalStringify(run sin fingerprint))`.
 */
import { DATASET_IDS, ROW_ROLE } from '../contract';
import type { Classification, DatasetId, EdgeKind, PipelineConfig, RuleSpec, SourceId } from '../contract';
import { formatOpId, formatRunId, formatVersionKey } from '../ids';
import { canonicalStringify, CanonicalError } from '../util/canonical';
import { deepFreeze } from '../util/freeze';
import { fingerprintOf } from '../util/hash';
import type {
  EngineHooks,
  OpRecord,
  PipelineResult,
  PipelineRun,
  RowProvenance,
  RunId,
  RunReason,
  RunRecord,
  TraceEvent,
  VersionRef,
} from '../types';
import { runDuration, SimClock } from './clock';
import { failedOutcome, skippedOutcome } from './dispositions';
import type { JoinPairs, OpOutcome, ProvDraft, Table } from './dispositions';
import { applyChanges, initSources } from './epochs';
import type { SourceState } from './epochs';
import {
  buildCatalog,
  classificationOfSchema,
  classOf,
  EdgeStore,
  initialClasses,
  nodesOf,
  nominalEdges,
  nominalSchemaOf,
  opEdges,
  propagateClasses,
} from './emit';
import type { ClassMap, SchemaOf } from './emit';
import { runOp } from './ops';
import { parsePipelineConfig } from './parseConfig';
import { processSpecs, SOURCE_DATASET } from './specs';
import type { ProcessSpec } from './specs';
import { VersionStore } from './versions';

type Status = 'succeeded' | 'failed' | 'skipped';

class Reject extends Error {
  readonly reasons: readonly string[];
  constructor(reasons: readonly string[]) {
    super('rechazado');
    this.reasons = reasons;
  }
}

const SOURCES: readonly SourceId[] = ['clientes', 'ventas'];

/** Parámetros que, si cambian, obligan a reejecutar un proceso aunque sus entradas no cambien (p. ej. la regla E4). */
function paramsOf(proc: ProcessSpec, rule: RuleSpec, cfg: PipelineConfig): string {
  if (proc.id === 'validate') return canonicalStringify(rule);
  if (proc.id === 'dedupe' || proc.id === 'dedupe-clientes') return cfg.options.dedupePolicy;
  return '';
}

function maskBits(kinds: ReadonlySet<EdgeKind>): number {
  let bits = 0;
  if (kinds.has('value')) bits |= ROW_ROLE.VALUE;
  if (kinds.has('filter')) bits |= ROW_ROLE.FILTER;
  if (kinds.has('integration')) bits |= ROW_ROLE.JOIN_KEY | ROW_ROLE.GROUP_KEY;
  return bits;
}

/** Quita de la procedencia los bits de los `kind` omitidos; los pares que se quedan sin ningún papel desaparecen. */
function stripProvenance(d: ProvDraft, drop: number): ProvDraft {
  if (drop === 0) return d;
  const offsets: number[] = [0];
  const slots: number[] = [];
  const ordinals: number[] = [];
  const roleMasks: number[] = [];
  for (let i = 0; i + 1 < d.offsets.length; i++) {
    for (let j = d.offsets[i]; j < d.offsets[i + 1]; j++) {
      const m = d.roleMasks[j] & ~drop;
      if (m === 0) continue;
      slots.push(d.slots[j]);
      ordinals.push(d.ordinals[j]);
      roleMasks.push(m);
    }
    offsets.push(slots.length);
  }
  return { ...d, offsets, slots, ordinals, roleMasks };
}

function toOpRecord(o: OpOutcome, runId: RunId): OpRecord {
  return {
    opId: formatOpId(runId, o.name),
    op: o.op,
    status: o.status,
    ...(o.reason ? { reason: o.reason } : {}),
    ...(o.column !== undefined ? { column: o.column } : {}),
    inputRows: o.inputRows,
    outputRows: o.outputRows,
    rejected: o.rejected,
    duplicates: o.duplicates,
    orphans: o.orphans,
    fanOutExtra: o.fanOutExtra,
    ...(o.rule ? { rule: o.rule } : {}),
  };
}

function simulate(cfg: PipelineConfig, hooks: EngineHooks | undefined): Omit<PipelineRun, 'fingerprint'> {
  const specs = processSpecs(cfg.options.dimensionDedupe);
  const store = new VersionStore();
  const edges = new EdgeStore();
  const classes: ClassMap = initialClasses();
  const runs: RunRecord[] = [];
  const events: TraceEvent[] = [];
  const provenance: RowProvenance[] = [];
  const last = new Map<string, { inputs: string; params: string }>();
  const clock = new SimClock(Math.max(cfg.sources.ventas.loadedAt, cfg.sources.clientes.loadedAt));
  let seq = 0;
  let runCounter = 0;

  // Catálogo declarado: el pipeline nominal de la época 0 (y su clasificación), antes de ejecutar nada.
  const nominal = nominalEdges(cfg.sources.ventas.schema, cfg.sources.clientes.schema, cfg.options.dimensionDedupe, cfg.rule, cfg.options.restrictedToGold);
  propagateClasses(classes, nominal);
  const nominalSchema = nominalSchemaOf(cfg.sources.ventas.schema, cfg.sources.clientes.schema, cfg.options.restrictedToGold);
  const nominalDatasets = DATASET_IDS.flatMap((dataset) => {
    const schema = nominalSchema(dataset);
    return schema ? [{ dataset, schema }] : [];
  });
  const catalog = buildCatalog(nominal, cfg.options.catalog.extra, cfg.options.catalog.remove, classes, nominalDatasets);

  const state = initSources(cfg.sources);
  const registerSource = (id: SourceId, createdAt: number, first: number): void => {
    const s = state[id];
    const table: Table = { schema: [...s.schema], rows: s.rows.map((r) => [...r]) };
    store.register(s.dataset, table, createdAt, 'source', classificationOfSchema(classes, s.dataset, table.schema), first);
  };
  registerSource('clientes', cfg.sources.clientes.loadedAt, cfg.sources.clientes.version);
  registerSource('ventas', cfg.sources.ventas.loadedAt, cfg.sources.ventas.version);

  const ingestSource = (proc: ProcessSpec): SourceState | undefined => SOURCES.map((id) => state[id]).find((s) => s.dataset === proc.inputs[0]);

  const executeProcess = (proc: ProcessSpec, epoch: number, rule: RuleSpec, blocked: Set<DatasetId>): void => {
    const runId = formatRunId(++runCounter);
    const gapKinds = new Set<EdgeKind>();
    let hasGap = false;
    for (const g of cfg.options.emissionGaps) {
      if (g.processId === proc.id && g.epoch === epoch) {
        gapKinds.add(g.kind);
        hasGap = true;
      }
    }
    const evidencePresent = !cfg.options.evidenceLoss.some((s) => s.processId === proc.id && s.epoch === epoch);
    const skipKinds = new Set<EdgeKind>(gapKinds);
    if (hooks?.dropFilterEdges === true) skipKinds.add('filter');

    let status: Status = 'succeeded';
    let reason: RunReason | undefined;
    let outcomes: OpOutcome[] = [];
    const inputKey = proc.inputs.map((d) => (store.current(d) ? formatVersionKey(store.current(d) as VersionRef) : '-')).join(',');
    const params = paramsOf(proc, rule, cfg);
    const source = proc.id.startsWith('ingest-') ? ingestSource(proc) : undefined;

    if (proc.inputs.some((d) => blocked.has(d))) {
      status = 'skipped';
      reason = 'upstream-failed';
    } else if (source && !source.available) {
      status = 'failed';
      reason = 'source-unavailable';
    } else if (proc.inputs.some((d) => store.current(d) === undefined)) {
      status = 'failed';
      reason = 'source-unavailable';
    } else if (last.get(proc.id)?.inputs === inputKey && last.get(proc.id)?.params === params) {
      status = 'skipped';
      reason = 'no-change';
    }

    if (status === 'succeeded') {
      const scratch: { pairs?: JoinPairs } = {};
      const env = { table: (d: DatasetId): Table | undefined => store.table(d), rule, policy: cfg.options.dedupePolicy, hooks, restrictedToGold: cfg.options.restrictedToGold };
      for (const op of proc.ops) {
        const o = runOp(proc, op, env, scratch);
        outcomes.push(o);
      }
      const bad = outcomes.find((o) => o.status === 'failed');
      if (bad) {
        status = 'failed';
        reason = bad.reason;
      }
    } else if (status === 'failed') {
      outcomes = proc.ops.map((op, i) => (i === 0 ? failedOutcome(op, 'source-unavailable', 0) : skippedOutcome(op, 'upstream-failed')));
    } else {
      outcomes = proc.ops.map((op) => skippedOutcome(op, reason as RunReason));
    }
    if (status === 'failed' || (status === 'skipped' && reason === 'upstream-failed')) for (const d of proc.outputs) blocked.add(d);

    const work = outcomes.reduce((a, o) => a + o.inputRows + o.outputRows, 0);
    const { startedAt, finishedAt } = clock.reserve(runDuration(work, status));

    // Entradas realmente leídas: solo las ejecuciones que llegaron a leerlas.
    const read = status === 'succeeded' || (status === 'failed' && reason !== 'source-unavailable');
    const inputRefs = new Map<DatasetId, VersionRef>();
    if (read) for (const d of proc.inputs) inputRefs.set(d, store.current(d) as VersionRef);

    const outRefs = new Map<DatasetId, VersionRef>();
    const created: VersionRef[] = [];
    if (status === 'succeeded') {
      const local = new Map<DatasetId, Table>();
      for (const o of outcomes) for (const out of o.outputs) local.set(out.dataset, out.table);
      const schemaOf: SchemaOf = (d) => (local.get(d) ?? store.table(d))?.schema;
      for (const op of proc.ops) propagateClasses(classes, opEdges(proc, op, schemaOf, rule));
      for (const d of proc.outputs) {
        const table = local.get(d);
        if (!table) continue;
        const r = store.register(d, table, finishedAt, runId, classificationOfSchema(classes, d, table.schema));
        outRefs.set(d, r.ref);
        if (r.created) created.push(r.ref);
      }
      if (evidencePresent) {
        const opIdOf = (name: string) => formatOpId(runId, name);
        for (const op of proc.ops) {
          for (const e of opEdges(proc, op, schemaOf, rule)) {
            if (skipKinds.has(e.kind)) continue;
            edges.addStruct(e, runId, opIdOf(op.name), rule);
          }
        }
        for (const o of outcomes) {
          for (const d of o.prov) {
            const output = outRefs.get(d.output);
            if (!output) continue;
            const kept = stripProvenance(d, maskBits(skipKinds));
            provenance.push({
              opId: opIdOf(o.name),
              op: d.op,
              output,
              inputs: d.inputs.map((x) => inputRefs.get(x) as VersionRef),
              offsets: kept.offsets,
              slots: kept.slots,
              ordinals: kept.ordinals,
              roleMasks: kept.roleMasks,
              dispositions: kept.dispositions,
            });
          }
        }
      }
      last.set(proc.id, { inputs: inputKey, params });
    }
    if (evidencePresent && read && !skipKinds.has('execution')) {
      edges.addExecution([...inputRefs.values()], [...outRefs.values()], runId, formatOpId(runId, proc.ops[0].name));
    }

    const ops = outcomes.map((o) => toOpRecord(o, runId));
    events.push({ seq: ++seq, kind: 'run-start', runId, at: startedAt });
    for (const o of ops) events.push({ seq: ++seq, kind: 'op', opId: o.opId, at: startedAt });
    for (const ref of created) events.push({ seq: ++seq, kind: 'version', ref, at: finishedAt });
    events.push({ seq: ++seq, kind: 'run-end', runId, at: finishedAt });
    runs.push({
      runId,
      processId: proc.id,
      epoch,
      startedAt,
      finishedAt,
      status,
      ...(reason ? { reason } : {}),
      inputs: [...inputRefs.values()],
      outputs: proc.outputs.flatMap((d) => (outRefs.has(d) ? [outRefs.get(d) as VersionRef] : [])),
      ops,
      evidencePresent,
      readsComplete: !hasGap,
    });
  };

  const executeEpoch = (epoch: number, rule: RuleSpec): void => {
    const blocked = new Set<DatasetId>();
    for (const proc of specs) executeProcess(proc, epoch, rule, blocked);
  };

  let rule = cfg.rule;
  executeEpoch(0, rule);
  cfg.epochs.forEach((ep, i) => {
    const at = clock.advanceTo(ep.at);
    const applied = applyChanges(state, rule, ep.changes, `$.epochs[${i}]`);
    if (applied.reasons.length > 0) throw new Reject(applied.reasons);
    rule = applied.rule;
    for (const r of applied.renames) {
      // La columna renombrada hereda la clasificación de la antigua (si no, un `documento` renombrado dejaría de ser restringido).
      const ds = SOURCE_DATASET[r.source];
      const cls: Classification = classOf(classes, ds, r.from);
      if (classOf(classes, ds, r.to) !== cls) classes.set(`${ds}.${r.to}`, cls);
    }
    for (const id of SOURCES) {
      const s = state[id];
      if (!s.available) continue;
      const cur = store.current(s.dataset);
      registerSource(id, at, (cur?.version ?? 0) + 1);
    }
    if (ep.reprocess) executeEpoch(i + 1, rule);
  });

  const emittedEdges = edges.toEdges();
  const nodeEdges = [...emittedEdges, ...catalog.edges];
  return {
    config: cfg,
    versions: store.versions,
    runs,
    provenance,
    emitted: { nodes: nodesOf(nodeEdges, classes), edges: emittedEdges },
    catalog,
    events,
    tables: store.tables,
  };
}

/** Serialización canónica de una ejecución (I11): lo que se compara byte a byte. Lanza `CanonicalError` si la ejecución no es canónica. */
export function canonicalJson(run: PipelineRun): string {
  return canonicalStringify(run);
}

/**
 * Ejecuta el pipeline. Nunca lanza: configuración inválida, cambios inaplicables, serialización no canónica o cualquier
 * error interno devuelven `rejected` con motivos (sin valores de celda, I13).
 */
export function runPipeline(config: PipelineConfig, hooks?: EngineHooks): PipelineResult {
  try {
    const parsed = parsePipelineConfig(config);
    if (!parsed.ok) return { status: 'rejected', reasons: parsed.reasons };
    const body = simulate(parsed.config, hooks);
    const fingerprint = fingerprintOf(canonicalStringify(body));
    return { status: 'ok', run: deepFreeze({ ...body, fingerprint }) };
  } catch (e) {
    if (e instanceof Reject) return { status: 'rejected', reasons: e.reasons };
    if (e instanceof CanonicalError) return { status: 'rejected', reasons: [`la ejecución no es serializable de forma canónica: ${e.reason} en ${e.path}`] };
    return { status: 'rejected', reasons: ['error interno del motor (la configuración no produjo una ejecución válida)'] };
  }
}
