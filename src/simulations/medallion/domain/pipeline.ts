import { CONTRACTS_V1, GOLD_CITY_SCHEMA, contractFor, contractVersions, validateContractSet, validateExceptionGrants, validateRows } from './contracts';
import { deepFreeze } from './freeze';
import { decideGate, evaluateConditions, gateAdvances } from './gate';
import { PRODUCT_IDS, buildCandidate, cityRowsOf, nonPublishable, publishVersion, supersede } from './gold';
import { ingestDelivery, salesRows } from './ingest';
import { RULES_V1, validateRuleSet } from './rules';
import { buildSilver, reconcileQuarantine, silverTotal } from './silver';
import { catalogAt, goldAt, publishedOf, silverAt } from './versions';
import type {
  BronzeRow, BronzeVersion, CatalogVersion, Checkpoint, ConfigError, Counters, CounterKey, DataContract, DraftOperation, GateDecision, GoldRow, LakeState, Operation, PipelineRun,
  ProductId, ProductVersion, PromotionPolicy, RunIncident, RunOutcome, RunRequest, RunView, RuleSet, SilverVersion, SilverWriteMode,
} from './types';

/**
 * Orquestación: `runPipeline(state, request) → { state, run }`. Función pura; el estado de entrada no se modifica.
 * Publicación atómica: Gold se calcula como candidato en un área separada y la publicación vigente solo cambia si el
 * gate `gold→consumo` autoriza y la escritura termina. Cualquier fallo deja la publicación anterior intacta.
 */

const pad = (n: number, w: number) => String(n).padStart(w, '0');
const nextVersion = (xs: readonly { readonly version: number }[]) => Math.max(0, ...xs.map((x) => x.version)) + 1;

const gateOp = (g: GateDecision, layer: Operation['layer']): DraftOperation => ({
  layer, kind: 'gate-decision', input: { gate: g.gate, policy: g.policy, checks: g.checks.length }, output: { decision: g.decision, promoted: g.promoted.length, held: g.held.length, exceptions: g.exceptions.length },
  result: g.decision, evidence: g.reasons.join(' | ') || `${g.checks.length} comprobaciones sin incumplimientos`, state: gateAdvances(g) ? 'applied' : 'blocked',
  lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
});

export function runPipeline(state: LakeState, request: RunRequest): { state: LakeState; run: PipelineRun } {
  const runId = `RUN-${pad(state.runs.length + 1, 3)}`;
  const deliveries = request.deliveries ?? [];
  const at = request.at ?? Math.max(state.clock, ...deliveries.map((d) => d.receivedAt + 1));
  const policy: PromotionPolicy = request.policy ?? 'reject-affected';
  const writeMode: SilverWriteMode = request.silverWriteMode ?? 'merge';
  const ops: DraftOperation[] = [];
  const checkpoints: Checkpoint[] = [];
  const incidents: RunIncident[] = [];
  const gates: GateDecision[] = [];
  const goldVersions: Partial<Record<ProductId, number>> = {};
  let s = state;
  let bronzeVersion: number | null = null; let silverVersion: number | null = null;

  const finish = (outcome: RunOutcome, extra: { publishedVersion?: number; configErrors?: readonly ConfigError[] } = {}): { state: LakeState; run: PipelineRun } => {
    const operations = ops.map((o, i): Operation => deepFreeze({ ...o, opId: `${runId}-OP${pad(i + 1, 3)}` }));
    const run: PipelineRun = deepFreeze({
      runId, kind: request.kind, request, at, operations, checkpoints, outcome, incidents, gates, bronzeVersion, silverVersion, goldVersions,
      ...(extra.publishedVersion !== undefined ? { publishedVersion: extra.publishedVersion } : {}), ...(extra.configErrors ? { configErrors: extra.configErrors } : {}),
    });
    return { state: { ...s, runs: [...s.runs, run], checkpoints: [...s.checkpoints, ...checkpoints], clock: Math.max(s.clock, at) + 1 }, run };
  };
  const fail = (code: string, layer: RunIncident['layer'], message: string, errors?: readonly ConfigError[]) => {
    incidents.push({ code, layer, message });
    ops.push({ layer, kind: 'noop', input: { runId }, output: {}, result: 'failed', evidence: message, state: 'failed', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} } });
    return finish('failed', errors ? { configErrors: errors } : {});
  };

  // 0. Configuración: se valida como dato (nunca se ejecuta). Una configuración inválida se rechaza sin tocar nada.
  const rv = request.rules === undefined ? ({ ok: true, value: RULES_V1 } as const) : validateRuleSet(request.rules);
  if (!rv.ok) return fail('invalid-config', 'bronze', `Conjunto de reglas inválido: ${rv.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`, rv.errors);
  const rules: RuleSet = rv.value;
  const cv = request.contracts === undefined ? ({ ok: true, value: CONTRACTS_V1 } as const) : validateContractSet(request.contracts, rules);
  if (!cv.ok) return fail('invalid-config', 'bronze', `Contratos inválidos: ${cv.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`, cv.errors);
  const contracts: readonly DataContract[] = cv.value;
  const gv0 = request.exceptions === undefined ? ({ ok: true, value: [] } as const) : validateExceptionGrants(request.exceptions, rules, contracts);
  if (!gv0.ok) return fail('invalid-config', 'bronze', `Concesiones inválidas: ${gv0.errors.map((e) => `${e.path} ${e.message}`).join('; ')}`, gv0.errors);
  const grants = gv0.value.filter((g) => g.expires === undefined || g.expires >= at);
  const versionsOfContracts = contractVersions(contracts);

  // 1. Ingestión (idempotente por eventId salvo que se desactive).
  for (const d of deliveries) {
    const r = ingestDelivery(s, d, { idempotent: request.idempotentIngest !== false });
    s = r.state;
    const sales = d.dataset === 'bronze.ventas_raw';
    const persisted = r.event.outcome === 'persisted';
    if (!persisted && r.event.outcome !== 'duplicate-delivery') incidents.push({ code: `ingest-${r.event.outcome}`, layer: 'ingest', message: r.event.detail });
    ops.push({
      layer: 'ingest', kind: 'ingest-event', input: { eventId: d.eventId, source: d.sourceId, batchId: d.batchId, dataset: d.dataset, attempt: r.event.attempt, records: d.records.length },
      output: { outcome: r.event.outcome, rows: r.rows.length }, ruleId: 'C-INGESTA-BRONZE', ruleVersion: contractFor(contracts, 'ingest→bronze').version, result: r.event.outcome, evidence: r.event.detail,
      state: persisted ? 'applied' : r.event.outcome === 'duplicate-delivery' ? 'skipped' : 'failed',
      lineage: { from: d.records.map((x) => x.recordId), to: r.rows.map((x) => x.rowId) },
      effect: { recordIds: persisted && sales ? r.rows.map((x) => x.recordId) : [], location: persisted && sales ? 'bronze' : null, counters: sales ? { received: d.records.length, persisted: r.rows.length } : {} },
    });
  }

  // 2. Versión de Bronze (prefijo de filas; sin filas nuevas se reutiliza la anterior).
  const lastB = s.bronzeVersions[s.bronzeVersions.length - 1];
  if (!lastB || lastB.rowCount !== s.bronze.length) {
    const bv: BronzeVersion = { version: (lastB?.version ?? 0) + 1, rowCount: s.bronze.length, receiptCount: s.receipts.length, takenAt: at };
    s = { ...s, bronzeVersions: [...s.bronzeVersions, bv] };
    bronzeVersion = bv.version;
  } else bronzeVersion = lastB.version;
  checkpoints.push({ runId, layer: 'bronze', version: bronzeVersion, at, valid: true });

  // 3. Silver: reanuda desde el último checkpoint válido tras un fallo, o calcula.
  const prevRun = s.runs[s.runs.length - 1];
  const resumable = request.kind === 'retry' && prevRun?.outcome === 'failed' && prevRun.silverVersion !== null && prevRun.bronzeVersion === bronzeVersion
    && s.checkpoints.some((c) => c.runId === prevRun.runId && c.layer === 'silver' && c.valid);
  let silver: SilverVersion;
  if (resumable) {
    silver = silverAt(s, prevRun!.silverVersion!)!;
    ops.push({
      layer: 'silver', kind: 'resume-checkpoint', input: { fromRun: prevRun!.runId, layer: 'silver' }, output: { silverVersion: silver.version }, result: 'reanudado',
      evidence: `Reanuda desde el checkpoint válido de Silver@${silver.version} de ${prevRun!.runId}; no se recalcula Silver`, state: 'applied', lineage: { from: [], to: [] },
      effect: { recordIds: [], location: null, counters: {} },
    });
  } else {
    let catalog: CatalogVersion | null = null;
    if (request.catalogVersion !== undefined) {
      catalog = catalogAt(s, request.catalogVersion) ?? null;
      if (!catalog) return fail('unknown-catalog', 'bronze', `La versión de catálogo ${request.catalogVersion} no existe`);
    } else catalog = s.catalogs[s.catalogs.length - 1] ?? null;
    const corrections = request.applyCorrections === false ? [] : s.corrections;
    const prev = s.silverVersions[s.silverVersions.length - 1];
    const incremental = writeMode === 'append' && (request.kind === 'incremental' || request.kind === 'retry') && prev !== undefined;
    const sales = salesRows(s);
    const rowsIn: readonly BronzeRow[] = incremental ? sales.filter((r) => !prev.processedRowIds.includes(r.rowId)) : sales;
    const b = buildSilver({ rows: rowsIn, catalog, corrections, rules, contract: contractFor(contracts, 'bronze→silver'), policy, grants });
    ops.push(...b.operations);
    gates.push(b.gate);
    const rows = incremental ? [...prev.rows, ...b.rows] : b.rows;
    const quarantine = incremental ? [...prev.quarantine, ...b.quarantine] : b.quarantine;
    const processedRowIds = sales.map((r) => r.rowId);
    const contentKey = JSON.stringify([processedRowIds, catalog?.version ?? null, rules.version, corrections.map((c) => c.correctionId), policy, writeMode, rows, quarantine.map((q) => q.entryId), b.gate.decision]);
    const latest = s.silverVersions[s.silverVersions.length - 1];
    if (latest && latest.contentKey === contentKey && !latest.purged) silver = latest;
    else {
      silver = deepFreeze({
        version: nextVersion(s.silverVersions), runId, bronzeVersion, catalogVersion: catalog?.version ?? null, rulesVersion: rules.version, policy, writeMode, rows, quarantine,
        checks: incremental ? [...prev.checks, ...b.checks] : b.checks, gate: b.gate, originals: (incremental ? prev.originals : 0) + b.originals,
        heldValid: (incremental ? prev.heldValid : 0) + b.heldValid, processedRowIds, purged: false, contentKey,
      } satisfies SilverVersion);
      s = {
        ...s, silverVersions: [...s.silverVersions, silver],
        quarantine: reconcileQuarantine(s.quarantine, b.quarantine, { runId, at, corrections, catalogVersion: catalog?.version ?? null, scope: new Set(rowsIn.map((r) => r.recordId)) }),
      };
    }
  }
  silverVersion = silver.version;
  checkpoints.push({ runId, layer: 'silver', version: silver.version, at, valid: true });

  // 4. Gold como candidato (área separada). Cada producto consume un número de versión, también si queda bloqueado o falla.
  const bsDecision = silver.gate;
  const verOf = (p: ProductId) => nextVersion(s.goldVersions.filter((g) => g.productId === p));
  const base = (p: ProductId) => ({ productId: p, version: verOf(p), runId, silver, contractVersions: versionsOfContracts, publication: 'candidate' as const });
  const store = (versions: readonly ProductVersion[]) => {
    s = { ...s, goldVersions: [...s.goldVersions, ...versions] };
    for (const v of versions) goldVersions[v.productId] = v.version;
  };
  const blockedAll = (decision: GateDecision, why: string): { state: LakeState; run: PipelineRun } => {
    store(PRODUCT_IDS.map((p) => nonPublishable(base(p), 'blocked', why)));
    return finish(decision.decision === 'review-required' ? 'review-required' : 'blocked');
  };
  if (!gateAdvances(bsDecision)) return blockedAll(bsDecision, `Silver no promovido (${bsDecision.decision}): ${bsDecision.reasons[0] ?? 'gate bronze→silver'}`);

  const cG = contractFor(contracts, 'silver→gold');
  const qRej = silver.quarantine.filter((q) => q.category === 'rejected').length;
  const qDup = silver.quarantine.filter((q) => q.category === 'duplicate-excess').length;
  const sg = decideGate('silver→gold', policy, evaluateConditions(cG.promotionCondition, cG, {
    originals: silver.originals, accepted: silver.rows.length, rejected: qRej, duplicates: qDup, held: silver.heldValid, catalogRowCount: silver.catalogVersion ? catalogAt(s, silver.catalogVersion)?.rows.length ?? null : null,
  }), silver.rows.map((r) => r.recordId), { grants });
  gates.push(sg);
  ops.push(gateOp(sg, 'gold'));
  if (!gateAdvances(sg)) return blockedAll(sg, `Gold no calculado (${sg.decision}): ${sg.reasons[0] ?? 'gate silver→gold'}`);

  const candidates = PRODUCT_IDS.map((p) => buildCandidate(base(p)));
  const city = candidates.find((c) => c.productId === 'ventas_por_ciudad')!;
  for (const r of cityRowsOf(city)) ops.push({
    layer: 'gold', kind: 'aggregate', input: { city: r.city, silverRows: r.contributingSilverRowIds.length }, output: { transactions: r.transactions, total: r.total },
    ruleId: 'C-GOLD-CONSUMO', ruleVersion: cG.version, result: 'fila de ciudad', evidence: `Σ importes de ${r.contributingRecordIds.join(', ')} = ${r.total}`, state: 'applied',
    lineage: { from: r.contributingSilverRowIds, to: [`gold:ventas_por_ciudad@${city.version}:${r.city}`] }, effect: { recordIds: r.contributingRecordIds, location: 'gold', counters: { goldRows: 1 } },
  });
  for (const i of city.indicators) ops.push({
    layer: 'gold', kind: 'compute-indicator', input: { indicator: i.id }, output: { value: i.value, reason: i.reason ?? null }, result: i.value === null ? 'no calculable' : 'calculado',
    evidence: i.value === null ? i.reason ?? 'sin valor' : `Indicador ${i.id} = ${i.value} sobre ${i.contributingRecordIds.length} registros`, state: i.value === null ? 'held' : 'applied',
    lineage: { from: i.contributingRecordIds, to: [`indicator:ventas_por_ciudad@${city.version}:${i.id}`] }, effect: { recordIds: [], location: null, counters: {} },
  });
  const detail = candidates.find((c) => c.productId === 'ventas_detalle')!;
  ops.push({
    layer: 'gold', kind: 'build-detail', input: { product: 'ventas_detalle', consumer: 'analista-autorizado' }, output: { rows: detail.rows.length }, result: 'detalle por transacción',
    evidence: 'Detalle restringido a un consumidor autorizado', state: 'applied', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
  });
  checkpoints.push({ runId, layer: 'gold', version: city.version, at, valid: true });

  // 5. Gate gold→consumo.
  const cC = contractFor(contracts, 'gold→consumo');
  const cityRows = cityRowsOf(city);
  const gc = decideGate('gold→consumo', policy, evaluateConditions(cC.publicationCondition, cC, {
    originals: silver.originals, accepted: silver.rows.length, rejected: qRej, duplicates: qDup, held: silver.heldValid, silverTotal: silverTotal(silver.rows),
    goldTotal: cityRows.reduce((t, r) => t + r.total, 0), schemaViolations: validateRows(GOLD_CITY_SCHEMA, cityRows).length, coverage: city.coverage,
  }), silver.rows.map((r) => r.recordId), { grants });
  gates.push(gc);
  ops.push(gateOp(gc, 'gold'));
  if (!gateAdvances(gc)) {
    store(PRODUCT_IDS.map((p) => nonPublishable(base(p), 'blocked', `Publicación no autorizada (${gc.decision}): ${gc.reasons[0] ?? 'gate gold→consumo'}`)));
    return finish(gc.decision === 'review-required' ? 'review-required' : 'blocked');
  }
  const warned = gc.checks.some((c) => c.status !== 'pass' && c.status !== 'not-applicable');
  const withExceptions = silver.rows.some((r) => r.exceptionRef !== undefined) || sg.exceptions.length > 0 || gc.checks.some((c) => c.exceptionRef !== undefined);
  const withQuality = (v: ProductVersion): ProductVersion => (withExceptions ? deepFreeze({ ...v, qualityStatus: 'with-exceptions' as const }) : warned ? deepFreeze({ ...v, qualityStatus: 'warnings' as const }) : v);

  // 6. Publicación atómica.
  if (request.failPublish) {
    incidents.push({ code: 'publish-failure', layer: 'publish', message: 'Error simulado al escribir Gold: la publicación vigente no cambia' });
    store(PRODUCT_IDS.map((p) => nonPublishable(base(p), 'failed', 'Fallo al escribir Gold; la publicación vigente sigue intacta')));
    ops.push({
      layer: 'publish', kind: 'publish-failed', input: { products: PRODUCT_IDS.join(',') }, output: { published: false }, result: 'failed',
      evidence: 'Error de escritura: el candidato no reemplaza a la versión vigente (publicación atómica)', state: 'failed', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
    return finish('failed');
  }
  const current = publishedOf(s, 'ventas_por_ciudad');
  const currentDetail = publishedOf(s, 'ventas_detalle');
  if (current && currentDetail && current.contentKey === city.contentKey && currentDetail.contentKey === detail.contentKey) {
    ops.push({
      layer: 'publish', kind: 'noop', input: { candidate: city.version }, output: { publishedVersion: current.version }, result: 'sin cambios',
      evidence: `El candidato es idéntico a ventas_por_ciudad@${current.version}: no se crea una versión nueva`, state: 'skipped', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} },
    });
    for (const p of PRODUCT_IDS) goldVersions[p] = publishedOf(s, p)!.version;
    const gi = checkpoints.findIndex((c) => c.layer === 'gold');
    checkpoints[gi] = { ...checkpoints[gi], version: current.version };
    checkpoints.push({ runId, layer: 'publish', version: current.version, at, valid: true });
    return finish('unchanged', { publishedVersion: current.version });
  }
  const published = candidates.map((c) => publishVersion(withQuality(c), at));
  let gv: readonly ProductVersion[] = s.goldVersions;
  const pointers: Record<ProductId, number | null> = { ...s.published };
  for (const p of published) {
    const old = pointers[p.productId];
    if (old !== null) gv = gv.map((g) => (g.productId === p.productId && g.version === old ? supersede(g) : g));
    pointers[p.productId] = p.version;
    goldVersions[p.productId] = p.version;
    ops.push({
      layer: 'publish', kind: 'publish', input: { product: p.productId, candidate: p.version }, output: { published: p.version, previous: old }, ruleId: 'C-GOLD-CONSUMO', ruleVersion: cC.version, result: 'published',
      evidence: `${p.productId}@${p.version} publicado de forma atómica${old !== null ? `; @${old} queda superseded y consultable` : ''}`, state: 'applied',
      lineage: { from: [`silver@${silver.version}`], to: [`gold:${p.productId}@${p.version}`] }, effect: { recordIds: [], location: null, counters: { published: 1 } },
    });
  }
  s = { ...s, goldVersions: [...gv, ...published], published: pointers };
  const pv = published.find((p) => p.productId === 'ventas_por_ciudad')!.version;
  checkpoints.push({ runId, layer: 'publish', version: pv, at, valid: true });
  return finish('published', { publishedVersion: pv });
}

// ---------------------------------------------------------------------------------------------------------------
// Reproducción: la posición lógica es el número de operaciones aplicadas.
// ---------------------------------------------------------------------------------------------------------------

const ZERO: Counters = { received: 0, persisted: 0, accepted: 0, rejected: 0, duplicates: 0, goldRows: 0, published: 0 };

/** Reconstruye la vista tras aplicar `position` operaciones. Función pura: ir y volver da el mismo resultado. */
export function stateAt(run: Pick<PipelineRun, 'operations'>, position: number): RunView {
  const k = Math.max(0, Math.min(run.operations.length, Math.trunc(position)));
  const locations: Record<string, RunView['locations'][string]> = {};
  const counters: Record<CounterKey, number> = { ...ZERO };
  for (const o of run.operations.slice(0, k)) {
    if (o.effect.location) for (const id of o.effect.recordIds) locations[id] = o.effect.location;
    for (const [key, d] of Object.entries(o.effect.counters)) counters[key as CounterKey] += d ?? 0;
  }
  return { position: k, total: run.operations.length, locations, counters, lastOperation: k > 0 ? run.operations[k - 1] : null };
}

// Re-exportaciones de utilidades de consulta usadas por los escenarios y las pruebas.
export { goldAt };
export type { GoldRow };
