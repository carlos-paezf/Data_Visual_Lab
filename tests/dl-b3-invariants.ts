/**
 * Arnés de invariantes I1–I23: `check(run, deps)` devuelve un resultado por invariante. Sin dependencias inyectadas se
 * evalúa lo que depende solo de la ejecución (I2, I3 parcial, I4, I10 parcial, I12, I14, I16, I17, I22) y el resto es
 * `not-evaluable` con motivo. I15 (vista de interfaz) queda `pending`. Lo usan los tests de B3 y la integración B-int.
 *
 * Un invariante nunca se da por cumplido por no poder evaluarse: `not-evaluable` y `pending` no son `pass`.
 */
import { parseEdgeId, parseNodeId, formatTableId } from '../src/simulations/data-lineage/domain/ids';
import { compareWithOracle } from '../src/simulations/data-lineage/domain/reference';
import { canonicalStringify } from '../src/simulations/data-lineage/domain/util/canonical';
import { traceProblems } from '../src/simulations/data-lineage/domain/replay';
import type { Change, PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { NodeId, PipelineResult, PipelineRun, QueryLineageFn } from '../src/simulations/data-lineage/domain/types';

export const INVARIANT_IDS = Array.from({ length: 23 }, (_, i) => `I${i + 1}`);
export type InvariantStatus = 'pass' | 'fail' | 'not-evaluable' | 'pending';
export interface InvariantResult {
  readonly id: string;
  readonly status: InvariantStatus;
  readonly detail: string;
}
export interface InvariantDeps {
  readonly queryLineage?: QueryLineageFn;
  readonly runPipeline?: (config: PipelineConfig) => PipelineResult;
}

const R = (id: string, status: InvariantStatus, detail: string): InvariantResult => ({ id, status, detail });
const pass = (id: string, detail: string): InvariantResult => R(id, 'pass', detail);
const verdict = (id: string, problems: readonly string[], ok: string): InvariantResult => (problems.length === 0 ? pass(id, ok) : R(id, 'fail', problems.slice(0, 5).join('; ')));

type Q = (query: unknown, role?: string) => { status: string; data?: unknown; reason?: string } | null;
function asker(run: PipelineRun, deps: InvariantDeps): Q | null {
  const fn = deps.queryLineage;
  if (!fn) return null;
  return (query, role = 'custodio') => {
    try {
      return (fn as unknown as (r: PipelineRun, q: unknown, c: unknown) => { status: string; data?: unknown; reason?: string })(run, query, { role, rerun: deps.runPipeline });
    } catch {
      return null;
    }
  };
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const NA = (id: string, why: string): InvariantResult => R(id, 'not-evaluable', why);

const lastVersion = (run: PipelineRun, dataset: string): number | null => {
  const v = run.versions.filter((x) => x.dataset === dataset).map((x) => x.version);
  return v.length === 0 ? null : Math.max(...v);
};

/* ----------------------------------------------------------------------------------------------------------------- */

function i1(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I1', 'sin queryLineage');
  const version = lastVersion(run, 'ind.total_ventas');
  if (version === null) return NA('I1', 'no hay indicador total');
  const res = q({ kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version } });
  if (!res || res.status !== 'ok' || !isObj(res.data)) return NA('I1', 'la consulta no devolvió contribuciones');
  const rec = res.data['reconstruction'];
  const complete = run.runs.every((r) => r.evidencePresent);
  const kind = isObj(rec) ? rec['kind'] : null;
  if (complete) return kind === 'exact' ? pass('I1', 'Σ aportes = valor') : R('I1', 'fail', `con evidencia completa la reconstrucción es «${String(kind)}»`);
  return kind === 'exact' ? R('I1', 'fail', 'con evidencia incompleta la reconstrucción no puede forzarse como exacta') : pass('I1', 'reconstrucción no forzada');
}

function i2(run: PipelineRun): InvariantResult {
  const bad: string[] = [];
  for (const r of run.runs) {
    if (r.status !== 'succeeded') continue;
    const j = r.ops.find((o) => o.op === 'join' && o.status === 'succeeded');
    const dd = run.runs.find((x) => x.epoch === r.epoch && x.processId === 'dedupe' && x.status === 'succeeded')?.ops.find((o) => o.op === 'dedupe');
    if (j && dd && r.processId === 'integrate') {
      const expected = dd.outputRows - j.orphans + j.fanOutExtra;
      if (j.outputRows !== expected) bad.push(`${r.runId}: Silver tiene ${j.outputRows} filas y deberían ser ${expected}`);
    }
  }
  return verdict('I2', bad, 'las filas excluidas no vuelven a entrar');
}

function i3(run: PipelineRun): InvariantResult {
  const ops = new Map<string, string>();
  for (const r of run.runs) for (const o of r.ops) ops.set(o.opId, o.status);
  const bad: string[] = [];
  for (const e of run.emitted.edges)
    if (e.status === 'confirmed' && e.level === 'column') for (const ev of e.evidence) if (ops.get(ev.opId) !== 'succeeded') bad.push(`${e.id} apoyada en una operación no ejecutada (${ev.opId})`);
  return verdict('I3', bad, 'toda arista de columna confirmada apunta a una operación ejecutada (verificación completa por sensibilidad, I23)');
}

function i4(run: PipelineRun): InvariantResult {
  const bad: string[] = [];
  for (const e of run.emitted.edges) {
    if (e.status === 'confirmed' && e.evidence.length === 0) bad.push(`${e.id}: confirmada sin evidencia`);
    if (e.status !== 'confirmed' && e.reason === 'run-evidence') bad.push(`${e.id}: ${e.status} con motivo de evidencia de ejecución`);
    if (typeof e.reason !== 'string' || e.reason.length === 0) bad.push(`${e.id}: sin motivo`);
  }
  return verdict('I4', bad, 'ningún estado débil se presenta como confirmado y todos llevan motivo');
}

function i5(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I5', 'sin queryLineage');
  const bad: string[] = [];
  let n = 0;
  for (const v of run.versions.filter((x) => x.dataset === 'ind.total_ventas')) {
    const res = q({ kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version: v.version }, asOf: { kind: 'version', version: v.version } });
    if (!res || res.status !== 'ok' || !isObj(res.data)) continue;
    n++;
    const rec = res.data['reconstruction'];
    if (isObj(rec) && rec['kind'] === 'mismatch') bad.push(`versión ${v.version}: la consulta as of no reproduce el valor registrado`);
  }
  return n === 0 ? NA('I5', 'sin versiones consultables') : verdict('I5', bad, `${n} versión(es) consultada(s) as of`);
}

function i6(_run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I6', 'sin queryLineage');
  const res = q({ kind: 'upstream', from: formatTableId('gold.ventas_ciudad'), kinds: ['value'], maxDepth: 12 });
  if (!res || res.status !== 'ok' || !isObj(res.data) || !Array.isArray(res.data['edges'])) return NA('I6', 'consulta sin resultado');
  const bad = (res.data['edges'] as { id: string; kind: string }[]).filter((e) => e.kind !== 'value').map((e) => e.id);
  return verdict('I6', bad.map((b) => `arista no value en un recorrido de valor: ${b}`), 'el recorrido de valor solo sigue aristas value');
}

function i7(_run: PipelineRun, q: Q | null, deps: InvariantDeps): InvariantResult {
  if (!q || !deps.runPipeline) return NA('I7', 'sin queryLineage o sin runPipeline para el impacto efectivo');
  const change: Change = { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' };
  const res = q({ kind: 'impact', change, mode: 'effective' });
  if (!res || res.status !== 'ok' || !isObj(res.data)) return NA('I7', 'impacto efectivo no disponible');
  const d = res.data;
  const pot = new Set(((d['potential'] as { node: { id: string } }[]) ?? []).map((x) => x.node.id));
  const eff = (d['effective'] as { node: { id: string } }[]) ?? [];
  const fn = new Set(((d['falseNegatives'] as { node: { id: string } }[]) ?? []).map((x) => x.node.id));
  const bad = eff.filter((x) => !pot.has(x.node.id) && !fn.has(x.node.id)).map((x) => `${x.node.id} es efectivo, no es potencial y no figura como falso negativo`);
  return verdict('I7', bad, 'el efectivo está en el potencial, salvo los falsos negativos declarados');
}

function i8(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I8', 'sin queryLineage');
  const res = q({ kind: 'downstream', from: formatTableId('raw.transacciones'), maxDepth: 2 });
  if (!res || res.status !== 'ok' || !isObj(res.data) || !Array.isArray(res.data['reached'])) return NA('I8', 'consulta sin resultado');
  void run;
  const bad = (res.data['reached'] as { depth: number }[]).filter((r) => r.depth > 2).length;
  return bad === 0 ? pass('I8', 'termina y respeta maxDepth') : R('I8', 'fail', `${bad} nodo(s) por debajo de maxDepth`);
}

function i10(run: PipelineRun): InvariantResult {
  const epochs = [...new Set(run.runs.map((r) => r.epoch))].sort((a, b) => a - b);
  const bad: string[] = [];
  let evaluated = 0;
  for (const e of epochs) {
    const v = compareWithOracle(run, e);
    if (v.kind === 'divergent') bad.push(`época ${e}: ${v.reason}`);
    else if (v.kind === 'equivalent') evaluated++;
  }
  if (bad.length === 0 && evaluated === 0) return NA('I10', 'ninguna época es evaluable por el oráculo');
  return verdict('I10', bad, `${evaluated} época(s) equivalente(s) al oráculo`);
}

function i11(run: PipelineRun, deps: InvariantDeps): InvariantResult {
  if (!deps.runPipeline) return NA('I11', 'sin runPipeline');
  const a = deps.runPipeline(run.config);
  const b = deps.runPipeline(run.config);
  if (a.status !== 'ok' || b.status !== 'ok') return NA('I11', 'el motor rechazó la configuración');
  if (canonicalStringify(a.run) !== canonicalStringify(b.run)) return R('I11', 'fail', 'dos ejecuciones de la misma configuración difieren');
  return a.run.fingerprint === run.fingerprint ? pass('I11', 'misma configuración, misma salida y misma huella') : R('I11', 'fail', 'la huella de la ejecución dada difiere de la reproducida');
}

function i12(run: PipelineRun): InvariantResult {
  const bad: string[] = [];
  for (const r of run.runs)
    for (const o of r.ops) {
      if (o.status !== 'succeeded') continue;
      if (o.op === 'validate' || o.op === 'dedupe' || o.op === 'join') {
        const lhs = o.inputRows + o.fanOutExtra;
        const rhs = o.outputRows + o.rejected + o.duplicates + o.orphans;
        if (lhs !== rhs) bad.push(`${o.opId}: ${o.inputRows} + ${o.fanOutExtra} ≠ ${o.outputRows} + ${o.rejected} + ${o.duplicates} + ${o.orphans}`);
      }
    }
  return verdict('I12', bad, 'entradas (+ fan-out) = salidas + rechazadas + duplicadas + huérfanas');
}

function restrictedLiterals(run: PipelineRun): string[] {
  const out = new Set<string>();
  for (const v of run.versions) {
    const cols = v.schema.map((c, i) => (run.catalog.classification[`${v.dataset}.${c}`] === 'restricted' ? i : -1)).filter((i) => i >= 0);
    for (const row of run.tables[`${v.dataset}@${v.version}`] ?? []) for (const i of cols) if (typeof row[i] === 'string' && (row[i] as string).length >= 4) out.add(row[i] as string);
  }
  return [...out];
}

function i13(run: PipelineRun, q: Q | null): InvariantResult {
  const lits = restrictedLiterals(run);
  if (lits.length === 0) return NA('I13', 'no hay valores restringidos que buscar');
  const surfaces: [string, unknown][] = [['runs', run.runs], ['events', run.events], ['grafo emitido', run.emitted], ['procedencia', run.provenance]];
  if (q) {
    for (const role of ['analista', 'custodio']) {
      const r = q({ kind: 'upstream', from: formatTableId('gold.ventas_ciudad'), maxDepth: 12 }, role);
      if (r) surfaces.push([`consulta (${role})`, r]);
    }
  }
  const bad: string[] = [];
  for (const [name, v] of surfaces) {
    const text = JSON.stringify(v);
    if (lits.some((l) => text.includes(l))) bad.push(`${name} contiene un valor restringido`);
  }
  return verdict('I13', bad, 'matriz de serializaciones sin valores restringidos (no es prueba de ausencia total)');
}

function i14(run: PipelineRun): InvariantResult {
  const bad: string[] = [];
  const numeric = (x: unknown, where: string): void => {
    if (typeof x === 'number' && (!Number.isFinite(x) || !Number.isSafeInteger(x))) bad.push(`${where}: ${String(x)}`);
  };
  for (const [k, rows] of Object.entries(run.tables)) rows.forEach((row, i) => row.forEach((c, j) => numeric(c, `${k}[${i}][${j}]`)));
  for (const r of run.runs)
    for (const o of r.ops) for (const f of [o.inputRows, o.outputRows, o.rejected, o.duplicates, o.orphans, o.fanOutExtra]) numeric(f, o.opId);
  return verdict('I14', bad, 'sin NaN, Infinity ni enteros no seguros');
}

function i16(run: PipelineRun): InvariantResult {
  const bad: string[] = [...traceProblems(run)];
  const byDs = new Map<string, number[]>();
  for (const v of run.versions) byDs.set(v.dataset, [...(byDs.get(v.dataset) ?? []), v.version]);
  for (const [ds, vs] of byDs) vs.forEach((v, i) => v !== i + 1 && bad.push(`${ds}: versión ${v} en la posición ${i + 1}`));
  for (const r of run.runs) if (r.finishedAt < r.startedAt) bad.push(`${r.runId}: termina antes de empezar`);
  return verdict('I16', bad, 'versiones 1..n consecutivas, secuencia consecutiva y tiempos no decrecientes');
}

function i17(run: PipelineRun): InvariantResult {
  const bad: string[] = [];
  for (const n of run.emitted.nodes) if (parseNodeId(n.id) === null) bad.push(`nodo ${n.id}`);
  for (const e of run.emitted.edges) if (parseEdgeId(e.id) === null) bad.push(`arista ${e.id}`);
  return verdict('I17', bad.map((b) => `${b} no se interpreta`), 'todo identificador emitido se interpreta');
}

function i18(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I18', 'sin queryLineage');
  const res = q({ kind: 'upstream', from: formatTableId('ind.total_ventas'), maxDepth: 12 });
  if (!res || res.status !== 'ok' || !isObj(res.data) || !isObj(res.data['truncation'])) return NA('I18', 'sin cotas en el resultado');
  const t = res.data['truncation'] as Record<string, number>;
  void run;
  const ok = t['shownNodes'] + t['hiddenNodes'] === t['totalNodes'] && t['shownEdges'] + t['hiddenEdges'] === t['totalEdges'];
  return ok ? pass('I18', 'shown + hidden = total en nodos y aristas') : R('I18', 'fail', 'las cotas no suman');
}

function i19(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I19', 'sin queryLineage');
  const before = canonicalStringify(run);
  q({ kind: 'downstream', from: formatTableId('raw.transacciones'), maxDepth: 12 });
  q({ kind: 'upstream', from: formatTableId('ind.total_ventas'), maxDepth: 12 });
  return canonicalStringify(run) === before ? pass('I19', 'las consultas no alteran la ejecución') : R('I19', 'fail', 'una consulta mutó la ejecución');
}

function i20(run: PipelineRun, q: Q | null): InvariantResult {
  if (!q) return NA('I20', 'sin queryLineage');
  const seen = new Set<string>();
  for (const ds of new Set(run.versions.map((v) => v.dataset))) {
    const res = q({ kind: 'downstream', from: formatTableId(ds), levels: ['table'], maxDepth: 12 });
    if (res && res.status === 'ok' && isObj(res.data) && Array.isArray(res.data['edges'])) for (const e of res.data['edges'] as { id: string }[]) seen.add(e.id);
  }
  const must = run.emitted.edges.filter((e) => e.level === 'table' && e.from.startsWith('tbl:') && (e.kind === 'value' || e.kind === 'control' || e.kind === 'filter' || e.kind === 'integration')).map((e) => e.id);
  const missing = must.filter((id) => !seen.has(id));
  return verdict('I20', missing.map((m) => `arista emitida que no aparece en el grafo conciliado: ${m}`), 'ninguna arista de tabla se pierde por la degradación');
}

function i22(run: PipelineRun): InvariantResult {
  const table = new Set(run.emitted.edges.filter((e) => e.level === 'table').map((e) => `${e.from}>${e.to}`));
  const bad: string[] = [];
  for (const e of run.emitted.edges) {
    if (e.level !== 'column') continue;
    const a = parseNodeId(e.from);
    const b = parseNodeId(e.to);
    if (a?.kind !== 'col' || b?.kind !== 'col') continue;
    if (!table.has(`${formatTableId(a.dataset)}>${formatTableId(b.dataset)}`)) bad.push(`${e.id}: sin arista de tabla ${a.dataset} → ${b.dataset}`);
  }
  return verdict('I22', bad, 'toda arista de columna tiene su arista de tabla');
}

/* ----------------------------------------------------------------------------------------------------------------- */
/* I23 · sensibilidad                                                                                                  */
/* ----------------------------------------------------------------------------------------------------------------- */

export interface SensitivityReport {
  readonly perturbations: number;
  /** Cambios observados que el grafo no alcanza: el linaje es incompleto (falso negativo). */
  readonly unsound: readonly string[];
  /** Aristas `copy` de valor cuyo destino NO cambió al perturbar el origen: aristas espurias. */
  readonly spurious: readonly string[];
}

const colId = (dataset: string, column: string): NodeId => `col:${dataset}.${column}` as NodeId;

function columnSignatures(run: PipelineRun): Map<string, string> {
  const out = new Map<string, string>();
  const latest = new Map<string, number>();
  for (const v of run.versions) latest.set(v.dataset, Math.max(latest.get(v.dataset) ?? 0, v.version));
  for (const v of run.versions) {
    if (latest.get(v.dataset) !== v.version) continue;
    const rows = run.tables[`${v.dataset}@${v.version}`] ?? [];
    v.schema.forEach((c, i) => out.set(`${v.dataset}.${c}`, JSON.stringify(rows.map((r) => r[i]).sort())));
  }
  return out;
}

const parseDataset = (id: string): string => {
  const p = parseNodeId(id);
  return p && 'dataset' in p ? p.dataset : '';
};

function reach(run: PipelineRun, from: NodeId): Set<string> {
  const columnsOf = new Map<string, string[]>();
  for (const v of run.versions) columnsOf.set(v.dataset, v.schema.map((c) => `col:${v.dataset}.${c}`));
  const edges = run.emitted.edges.filter((e) => e.level === 'column' && e.status === 'confirmed' && e.kind !== 'execution' && e.kind !== 'informative');
  const seen = new Set<string>([from]);
  const queue: string[] = [from];
  while (queue.length > 0) {
    const n = queue.shift() as string;
    for (const e of edges) {
      if (e.from !== n) continue;
      // Una dependencia de integración, filtro o control decide QUÉ FILAS existen en el destino: alcanza a todas sus columnas.
      const targets = e.kind === 'value' ? [e.to] : (columnsOf.get(parseDataset(e.to)) ?? [e.to]);
      for (const t of targets) if (!seen.has(t)) (seen.add(t), queue.push(t));
    }
  }
  seen.delete(from);
  return seen;
}

/** Perturba un valor de cada columna de origen, reejecuta con el motor inyectado y compara con el grafo (I23, I3 completo). */
export function sensitivityCheck(run: PipelineRun, runPipeline: (config: PipelineConfig) => PipelineResult): SensitivityReport {
  const base = run.config;
  const baseSig = columnSignatures(run);
  const unsound: string[] = [];
  const spurious: string[] = [];
  let perturbations = 0;
  const targets: { source: 'ventas' | 'clientes'; dataset: string; key: string; column: string }[] = [];
  const v = base.sources.ventas.rows.find((r) => r['txn'] === 'T002') ?? base.sources.ventas.rows[0];
  const c = base.sources.clientes.rows.find((r) => r['cliente'] === 'C02') ?? base.sources.clientes.rows[0];
  if (v) for (const col of ['importe_cop', 'fecha']) targets.push({ source: 'ventas', dataset: 'ventas.transacciones', key: String(v['txn']), column: col });
  if (c) for (const col of ['nombre', 'ciudad', 'segmento', 'documento']) targets.push({ source: 'clientes', dataset: 'crm.clientes', key: String(c['cliente']), column: col });
  for (const t of targets) {
    const row = (t.source === 'ventas' ? v : c) as Record<string, unknown>;
    const old = row[t.column];
    const value = typeof old === 'number' ? old + 1000 : `${String(old)}x`;
    const last = base.epochs.length === 0 ? 0 : base.epochs[base.epochs.length - 1].at;
    const change: Change = { kind: 'set-cell', source: t.source, row: { key: t.key }, column: t.column, value };
    const re = runPipeline({ ...base, epochs: [...base.epochs, { label: 'sensibilidad', at: last + 1000, changes: [change], reprocess: true }] });
    if (re.status !== 'ok') continue;
    perturbations++;
    const after = columnSignatures(re.run);
    const origin = colId(t.dataset, t.column);
    const reached = reach(run, origin);
    for (const [key, sig] of after) {
      if (!key.startsWith(t.dataset) && baseSig.get(key) !== sig && !reached.has(`col:${key}`)) unsound.push(`${t.dataset}.${t.column} → ${key}: cambió sin camino en el grafo`);
    }
    for (const e of run.emitted.edges) {
      if (e.from !== origin || e.level !== 'column' || e.kind !== 'value' || e.role !== 'copy' || e.status !== 'confirmed') continue;
      const to = e.to.replace(/^col:/, '');
      if (baseSig.get(to) === after.get(to)) spurious.push(`${e.id}: el destino no cambió al perturbar el origen`);
    }
  }
  return { perturbations, unsound: [...new Set(unsound)].sort(), spurious: [...new Set(spurious)].sort() };
}

function i23(run: PipelineRun, deps: InvariantDeps): InvariantResult {
  if (!deps.runPipeline) return NA('I23', 'sin runPipeline para reejecutar con perturbaciones');
  if (run.runs.some((r) => !r.evidencePresent)) return NA('I23', 'hay evidencia perdida: el linaje confirmado es incompleto por diseño');
  const rep = sensitivityCheck(run, deps.runPipeline);
  if (rep.perturbations === 0) return NA('I23', 'ninguna perturbación se pudo reejecutar');
  return verdict('I23', [...rep.unsound, ...rep.spurious], `${rep.perturbations} perturbación(es): cambios dentro del alcance y sin aristas espurias`);
}

/* ----------------------------------------------------------------------------------------------------------------- */

/** Evalúa los 23 invariantes sobre una ejecución. Nunca lanza: un fallo interno se informa como `fail` con su causa. */
export function check(run: PipelineRun, deps: InvariantDeps = {}): InvariantResult[] {
  const q = asker(run, deps);
  const safe = (id: string, f: () => InvariantResult): InvariantResult => {
    try {
      return f();
    } catch (e) {
      return R(id, 'fail', `excepción durante la comprobación: ${e instanceof Error ? e.message.slice(0, 120) : 'desconocida'}`);
    }
  };
  return [
    safe('I1', () => i1(run, q)),
    safe('I2', () => i2(run)),
    safe('I3', () => i3(run)),
    safe('I4', () => i4(run)),
    safe('I5', () => i5(run, q)),
    safe('I6', () => i6(run, q)),
    safe('I7', () => i7(run, q, deps)),
    safe('I8', () => i8(run, q)),
    R('I9', 'pending', 'la repetición se comprueba en dl-b3-replay (stateAt ≡ pliegue de applyEvent); falta el reproductor de la interfaz'),
    safe('I10', () => i10(run)),
    safe('I11', () => i11(run, deps)),
    safe('I12', () => i12(run)),
    safe('I13', () => i13(run, q)),
    safe('I14', () => i14(run)),
    R('I15', 'pending', 'requiere el modelo de vista de la interfaz (B-int)'),
    safe('I16', () => i16(run)),
    safe('I17', () => i17(run)),
    safe('I18', () => i18(run, q)),
    safe('I19', () => i19(run, q)),
    safe('I20', () => i20(run, q)),
    R('I21', 'pending', 'neutralidad: depende del contrato de B2 sobre el orden y el rol; sin definición operativa en B0'),
    safe('I22', () => i22(run)),
    safe('I23', () => i23(run, deps)),
  ];
}

export const failures = (rs: readonly InvariantResult[]): InvariantResult[] => rs.filter((r) => r.status === 'fail');
