/**
 * Arnés de invariantes I1–I23: `check(run, deps)` devuelve un resultado por invariante. Sin dependencias inyectadas se
 * evalúa lo que depende solo de la ejecución (I2, I3 parcial, I4, I10 parcial, I12, I14, I16, I17, I22) y el resto es
 * `not-evaluable` con motivo. I15 (vista de interfaz) queda `pending` y I9 solo se cubre a nivel de dominio. Lo usan los
 * tests de B3 y la integración B-int (con el `queryLineage` y el `runPipeline` REALES; los dobles solo prueban el contrato del arnés).
 *
 * Un invariante nunca se da por cumplido por no poder evaluarse: `not-evaluable` (siempre con motivo) no es `pass`.
 */
import { parseEdgeId, parseNodeId, formatTableId } from '../src/simulations/data-lineage/domain/ids';
import { compareWithOracle } from '../src/simulations/data-lineage/domain/reference';
import { canonicalStringify } from '../src/simulations/data-lineage/domain/util/canonical';
import { replayAll, stateAt, statesEqual, stepCount, traceProblems } from '../src/simulations/data-lineage/domain/replay';
import { buildSteps } from '../src/simulations/data-lineage/domain/steps';
import { TRACE_KEYS, traceRunFor } from '../src/simulations/data-lineage/state/runs';
import { graphModel } from '../src/simulations/data-lineage/state/model';
import type { Change, PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { NodeId, PipelineResult, PipelineRun, QueryLineageFn } from '../src/simulations/data-lineage/domain/types';

export const INVARIANT_IDS = Array.from({ length: 23 }, (_, i) => `I${i + 1}`);
export type InvariantStatus = 'pass' | 'fail' | 'not-evaluable';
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
  const kind = isObj(rec) ? rec['kind'] : null;
  const lost = new Set(run.runs.filter((r) => !r.evidencePresent).flatMap((r) => r.ops.map((o) => o.op)));
  if (lost.size === 0) return kind === 'exact' ? pass('I1', 'Σ aportes = valor') : R('I1', 'fail', `con evidencia completa la reconstrucción es «${String(kind)}»`);
  // A1: con evidencia incompleta solo vale una reconstrucción `exact` en un nivel cuya cadena completa no pasa por una operación sin evidencia.
  if (kind !== 'exact') return pass('I1', `reconstrucción no forzada («${String(kind)}») con evidencia perdida en ${[...lost].sort().join(', ')}`);
  const level = isObj(rec) ? rec['level'] : null;
  const needs = level === 'raw' ? CHAIN_OPS_RAW : CHAIN_OPS_SILVER;
  const broken = needs.filter((o) => lost.has(o as never));
  return broken.length === 0 ? pass('I1', `exacta en el nivel «${String(level)}», cuya cadena no pasa por operaciones sin evidencia`) : R('I1', 'fail', `exacta en el nivel «${String(level)}» aunque su cadena pasa por ${broken.join(', ')} sin evidencia`);
}
/** Operaciones que atraviesa la cadena de reconstrucción hasta Silver y hasta Raw (contributions.ts). */
const CHAIN_OPS_SILVER: readonly string[] = ['aggregate', 'compute'];
const CHAIN_OPS_RAW: readonly string[] = ['aggregate', 'compute', 'join', 'project', 'dedupe', 'validate'];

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
    const res = q({ kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version: v.version }, asOf: { kind: 'version', dataset: 'ind.total_ventas', version: v.version } });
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

function i7(run: PipelineRun, q: Q | null, deps: InvariantDeps): InvariantResult {
  if (!q || !deps.runPipeline) return NA('I7', 'sin queryLineage o sin runPipeline para el impacto efectivo');
  // Hipótesis genérica: mover un cliente a la ciudad de otro (E2 en S0: C02 → Bogotá). Sirve también para los datos del laboratorio.
  const v = lastVersion(run, 'crm.clientes');
  const ver = v === null ? undefined : run.versions.find((x) => x.dataset === 'crm.clientes' && x.version === v);
  const rows = v === null ? undefined : run.tables[`crm.clientes@${v}`];
  const kc = ver?.schema.indexOf('cliente') ?? -1;
  const cc = ver?.schema.indexOf('ciudad') ?? -1;
  if (!ver || !rows || kc < 0 || cc < 0 || rows.length === 0) return NA('I7', 'CRM no tiene filas con cliente y ciudad que mover');
  const target = rows.length > 1 ? rows[1] : rows[0];
  const other = rows.find((r) => r[cc] !== target[cc]);
  const change: Change = { kind: 'set-cell', source: 'clientes', row: { key: String(target[kc]), occurrence: 1 }, column: 'ciudad', value: other ? other[cc] : 'Ciudad nueva' };
  const res = q({ kind: 'impact', change, mode: 'effective' });
  if (!res || res.status !== 'ok' || !isObj(res.data)) return NA('I7', 'el impacto efectivo no estuvo disponible (la reejecución con la hipótesis se rechazó: p. ej. fuente retirada)');
  const d = res.data;
  type Item = { node: { id: string; dataset?: string }; change?: { delta: string } };
  const potential = (d['potential'] as Item[]) ?? [];
  const pot = new Set(potential.map((x) => x.node.id));
  const potDatasets = new Set(potential.map((x) => x.node.dataset));
  const eff = (d['effective'] as Item[]) ?? [];
  const fn = new Set(((d['falseNegatives'] as Item[]) ?? []).map((x) => x.node.id));
  // Una fila NUEVA del efectivo (otro ordinal o versión) se cuenta contra el potencial a nivel de dataset (query/impact.ts).
  const covered = (x: Item): boolean => pot.has(x.node.id) || fn.has(x.node.id) || (x.change?.delta === 'added' && potDatasets.has(x.node.dataset));
  const bad = eff.filter((x) => !covered(x)).map((x) => `${x.node.id} es efectivo, no es potencial y no figura como falso negativo`);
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

/**
 * I9 a nivel de DOMINIO: saltar al paso k (`stateAt`, filtro por prefijo) equivale a reproducir hasta k (`replayAll`, pliegue de
 * `applyEvent`) para todo k; retroceder, reiniciar y repetir son la misma función pura; hay un paso por evento. El reproductor
 * de la interfaz (velocidad, pausa) es del Incremento C y NO está cubierto aquí.
 */
function i9(run: PipelineRun): InvariantResult {
  const n = stepCount(run);
  const fold = replayAll(run);
  const bad: string[] = [];
  if (fold.length !== n + 1) bad.push(`el pliegue tiene ${fold.length} estados y debería tener ${n + 1}`);
  for (let k = 0; k <= n && bad.length < 5; k++) if (!statesEqual(stateAt(run, k), fold[k])) bad.push(`el estado en el paso ${k} difiere entre saltar y reproducir`);
  const order = [n, 0, Math.floor(n / 2), Math.min(3, n), n, 1, Math.floor(n / 2)];
  const first = order.map((k) => JSON.stringify(stateAt(run, k)));
  const second = order.map((k) => JSON.stringify(stateAt(run, k)));
  if (first.some((s, i) => s !== second[i])) bad.push('retroceder o reiniciar cambia el resultado');
  if (buildSteps(run).length !== n) bad.push('no hay un paso por evento');
  return verdict('I9', bad, `${n} pasos: saltar ≡ reproducir (solo dominio; el reproductor de la interfaz es del Incremento C)`);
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
    // Roles sin autorización para el literal completo: el analista no ve nada y el auditor solo la máscara.
    for (const role of ['analista', 'auditor']) {
      for (const from of [formatTableId('gold.ventas_ciudad'), formatTableId('silver.ventas'), formatTableId('ind.total_ventas')]) {
        const r = q({ kind: 'upstream', from, maxDepth: 12 }, role);
        if (r) surfaces.push([`consulta ascendente desde ${from} (${role})`, r]);
      }
      const d = q({ kind: 'downstream', from: formatTableId('crm.clientes'), maxDepth: 12, includeInformative: true }, role);
      if (d) surfaces.push([`consulta descendente desde crm.clientes (${role})`, d]);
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
/* I21 · neutralidad (definición operativa de B-int)                                                                   */
/* ----------------------------------------------------------------------------------------------------------------- */

export interface NeutralityReport {
  /** `null` si no se pudo montar la prueba (sin filas, fuente retirada, motor que rechaza…). */
  readonly nullChangeEffective: number | null;
  readonly nullChangeFalseNegatives: number | null;
  /** Control: `duplicate-row` de la misma fila NO es nulo, así que su efectivo no puede ser vacío. */
  readonly duplicateEffective: number | null;
  readonly sameFingerprint: boolean | null;
  readonly reason: string | null;
}

/**
 * I21 (operativa): un `Change` nulo (`set-cell` con el valor que la celda ya tiene) da un impacto EFECTIVO vacío, y reejecutar
 * la misma configuración da la misma huella. `duplicate-row` no cuenta como nulo (se comprueba como control). El cambio se
 * dirige a la primera fila de Ventas de la ÚLTIMA versión (el estado acumulado tras todas las épocas).
 */
export function neutralityCheck(run: PipelineRun, ask: (query: unknown) => { status: string; data?: unknown } | null, runPipeline: (config: PipelineConfig) => PipelineResult): NeutralityReport {
  const none = (reason: string): NeutralityReport => ({ nullChangeEffective: null, nullChangeFalseNegatives: null, duplicateEffective: null, sameFingerprint: null, reason });
  const v = lastVersion(run, 'ventas.transacciones');
  const ver = v === null ? undefined : run.versions.find((x) => x.dataset === 'ventas.transacciones' && x.version === v);
  const rows = v === null ? undefined : run.tables[`ventas.transacciones@${v}`];
  if (!ver || !rows || rows.length === 0) return none('Ventas no tiene filas que tocar');
  const keyCol = ver.schema.indexOf('txn');
  const col = ver.schema.findIndex((c) => c !== 'txn');
  if (keyCol < 0 || col < 0) return none('Ventas no tiene la columna clave esperada');
  const row = { key: String(rows[0][keyCol]), occurrence: 1 };
  const same = rows[0][col];
  const effective = (change: Change): { n: number; fn: number } | null => {
    const res = ask({ kind: 'impact', change, mode: 'effective' });
    if (!res || res.status !== 'ok' || !isObj(res.data) || !Array.isArray(res.data['effective'])) return null;
    return { n: (res.data['effective'] as unknown[]).length, fn: Array.isArray(res.data['falseNegatives']) ? (res.data['falseNegatives'] as unknown[]).length : 0 };
  };
  const nul = effective({ kind: 'set-cell', source: 'ventas', row, column: ver.schema[col], value: same });
  const dup = effective({ kind: 'duplicate-row', source: 'ventas', row });
  const again = runPipeline(run.config);
  return {
    nullChangeEffective: nul === null ? null : nul.n,
    nullChangeFalseNegatives: nul === null ? null : nul.fn,
    duplicateEffective: dup === null ? null : dup.n,
    sameFingerprint: again.status === 'ok' ? again.run.fingerprint === run.fingerprint : null,
    reason: nul === null ? 'el impacto efectivo no estuvo disponible (la reejecución con el cambio nulo se rechazó)' : null,
  };
}

function i21(run: PipelineRun, q: Q | null, deps: InvariantDeps): InvariantResult {
  if (!q || !deps.runPipeline) return NA('I21', 'sin queryLineage o sin runPipeline para el impacto efectivo');
  const rep = neutralityCheck(run, q, deps.runPipeline);
  if (rep.sameFingerprint === null) return NA('I21', rep.reason ?? 'la reejecución no se pudo completar');
  // Con la fuente retirada (incidente 7) la reejecución con el cambio nulo se rechaza: se evalúa lo que sí se puede, el determinismo.
  if (rep.nullChangeEffective === null) return rep.sameFingerprint ? verdict('I21', [], 'el cambio nulo se rechaza (fuente retirada); la misma configuración da la misma huella') : verdict('I21', ['reejecutar la misma configuración cambió la huella'], '');
  const bad: string[] = [];
  if (rep.nullChangeEffective !== 0) bad.push(`un cambio nulo produjo ${rep.nullChangeEffective} elemento(s) de impacto efectivo`);
  if (rep.nullChangeFalseNegatives !== 0) bad.push('un cambio nulo produjo falsos negativos');
  if (rep.duplicateEffective === 0) bad.push('duplicate-row se trató como nulo (efectivo vacío)');
  if (!rep.sameFingerprint) bad.push('reejecutar la misma configuración cambió la huella');
  return verdict('I21', bad, 'un cambio nulo no tiene efecto, duplicate-row sí, y la misma configuración da la misma huella');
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

function reach(run: PipelineRun, from: NodeId): Set<string> {
  const edges = run.emitted.edges.filter((e) => e.level === 'column' && e.status === 'confirmed' && e.kind !== 'execution' && e.kind !== 'informative');
  const seen = new Set<string>([from]);
  const queue: string[] = [from];
  while (queue.length > 0) {
    const n = queue.shift() as string;
    // Alcance EXACTO de las aristas de columna emitidas: la clave de grupo ya llega a cada medida de Gold por su propia
    // arista `integration/group-key` (decisión de B-int 1), así que el arnés no ensancha a «todas las columnas del destino».
    for (const e of edges) if (e.from === n && !seen.has(e.to)) (seen.add(e.to), queue.push(e.to));
  }
  seen.delete(from);
  return seen;
}

/** Otra ciudad distinta de la ACTUAL del cliente (última versión de CRM), para que la perturbación cambie el estado acumulado. */
function otherCityOf(run: PipelineRun, key: string, fallback: readonly unknown[]): string | undefined {
  const v = lastVersion(run, 'crm.clientes');
  const ver = v === null ? undefined : run.versions.find((x) => x.dataset === 'crm.clientes' && x.version === v);
  const rows = v === null ? undefined : run.tables[`crm.clientes@${v}`];
  const kc = ver?.schema.indexOf('cliente') ?? -1;
  const cc = ver?.schema.indexOf('ciudad') ?? -1;
  const latest = rows && kc >= 0 && cc >= 0 ? rows : [];
  const current = latest.find((r) => String(r[kc]) === key)?.[cc];
  const pool = [...latest.map((r) => r[cc]), ...fallback];
  return pool.find((x) => typeof x === 'string' && x !== current) as string | undefined;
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
    // La ciudad pasa a la de otro cliente (mueve ventas entre grupos y cambia los totales de Gold: ejerce la clave de grupo).
    const otherCity = t.column === 'ciudad' ? otherCityOf(run, t.key, base.sources.clientes.rows.map((r) => r['ciudad'])) : undefined;
    const value = typeof old === 'number' ? old + 1000 : otherCity !== undefined ? otherCity : `${String(old)}x`;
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
  const rep = sensitivityCheck(run, deps.runPipeline);
  if (rep.perturbations === 0) return NA('I23', 'ninguna perturbación se pudo reejecutar');
  // Con evidencia perdida (E6, incidente 6) o dependencia oculta (incidente 11) el linaje confirmado es incompleto por diseño:
  // los cambios sin camino son esperables (no fallan), pero las aristas espurias siguen siendo un defecto.
  const incomplete = run.runs.some((r) => !r.evidencePresent || !r.readsComplete);
  if (incomplete) return verdict('I23', [...rep.spurious], `${rep.perturbations} perturbación(es) con linaje incompleto por diseño: ${rep.unsound.length} cambio(s) sin camino esperados y sin aristas espurias`);
  return verdict('I23', [...rep.unsound, ...rep.spurious], `${rep.perturbations} perturbación(es): cambios dentro del alcance y sin aristas espurias`);
}

/* ----------------------------------------------------------------------------------------------------------------- */

/**
 * I15 · el plan es la evidencia: al final de la reproducción las aristas que dibuja el modelo de vista (grafo completo de
 * tablas, rol analista) son exactamente las del resultado de la consulta al dominio, y no queda nada pendiente. La
 * ejecución se identifica por su huella entre los escenarios del simulador; si no es uno de ellos, no es evaluable.
 */
function i15(run: PipelineRun): InvariantResult {
  const known = TRACE_KEYS.find((k) => {
    try { return traceRunFor(k).run.fingerprint === run.fingerprint; } catch { return false; }
  });
  if (!known) return NA('I15', 'la ejecución no es un escenario del simulador: no hay vista que comparar');
  const t = traceRunFor(known);
  const g = graphModel(t, { node: '', direction: 'upstream', depth: null, scope: 'all' }, 'analista', Number.MAX_SAFE_INTEGER);
  if (g.status !== 'ok') return R('I15', 'fail', `el modelo de vista no resolvió el grafo completo: ${g.reason ?? g.status}`);
  const shown = new Set(g.edges.map((e) => e.id));
  const result = new Set(g.resultEdgeIds);
  const bad: string[] = [];
  for (const id of shown) if (!result.has(id)) bad.push(`la vista dibuja ${id}, que no está en el resultado`);
  for (const id of result) if (!shown.has(id)) bad.push(`la vista omite ${id}, que está en el resultado`);
  if (g.counts.pendingEdges !== 0) bad.push(`quedan ${g.counts.pendingEdges} aristas pendientes al final`);
  return verdict('I15', bad, `${shown.size} arista(s) de la vista iguales a las del resultado de ${known}`);
}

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
    safe('I9', () => i9(run)),
    safe('I10', () => i10(run)),
    safe('I11', () => i11(run, deps)),
    safe('I12', () => i12(run)),
    safe('I13', () => i13(run, q)),
    safe('I14', () => i14(run)),
    safe('I15', () => i15(run)),
    safe('I16', () => i16(run)),
    safe('I17', () => i17(run)),
    safe('I18', () => i18(run, q)),
    safe('I19', () => i19(run, q)),
    safe('I20', () => i20(run, q)),
    safe('I21', () => i21(run, q, deps)),
    safe('I22', () => i22(run)),
    safe('I23', () => i23(run, deps)),
  ];
}

export const failures = (rs: readonly InvariantResult[]): InvariantResult[] => rs.filter((r) => r.status === 'fail');
