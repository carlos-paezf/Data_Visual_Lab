/**
 * B1 · motor: configuración (ajustes y motivos), emisión con evidencia, catálogo, brechas, versiones, reloj y eventos.
 */
import { describe, expect, it } from 'vitest';
import { parsePipelineConfig, runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { E4_RULE, SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { formatEdgeId, formatVersionKey, isRoleValidForKind, parseEdgeId, parseNodeId, ROW_ROLE } from '../src/simulations/data-lineage/domain';
import type { PipelineConfig, PipelineRun } from '../src/simulations/data-lineage/domain';
import { ok, runOf } from './dl-b1-util';

const clone = <T>(x: T): T => structuredClone(x);
const s0 = (): PipelineConfig => clone(SCENARIOS.S0) as PipelineConfig;

describe('parsePipelineConfig', () => {
  it('acepta S0 sin ajustes y devuelve una copia (no la misma referencia)', () => {
    const r = parsePipelineConfig(SCENARIOS.S0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.adjustments).toEqual([]);
    expect(r.config).toEqual(SCENARIOS.S0);
    expect(r.config).not.toBe(SCENARIOS.S0);
    expect(r.config.sources.ventas.rows[0]).not.toBe(SCENARIOS.S0.sources.ventas.rows[0]);
  });
  it('normaliza con ajustes explicados: options omitido, semilla fuera de rango, −0 y claves ajenas', () => {
    const input = { ...s0(), seed: -5, extra: 1 } as Record<string, unknown>;
    delete input.options;
    delete input.epochs;
    const rows = (input.sources as { ventas: { rows: Record<string, unknown>[] } }).ventas.rows;
    rows[0] = { ...rows[0], importe_cop: -0 };
    const r = parsePipelineConfig(input);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.config.seed).toBe(0);
    expect(r.config.options.dedupePolicy).toBe('keep-first');
    expect(r.config.epochs).toEqual([]);
    expect(Object.is(r.config.sources.ventas.rows[0].importe_cop, 0)).toBe(true);
    const text = r.adjustments.join('\n');
    expect(text).toMatch(/seed/);
    expect(text).toMatch(/options omitido/);
    expect(text).toMatch(/epochs omitido/);
    expect(text).toMatch(/−0/);
    expect(text).toMatch(/desconocida/);
  });
  it('rechaza con motivos que llevan la ruta y nunca el valor (I13)', () => {
    const bad = s0() as unknown as { sources: { clientes: { rows: Record<string, unknown>[] } } };
    bad.sources.clientes.rows[1].documento = 12345.5;
    const r = parsePipelineConfig(bad);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reasons[0]).toMatch(/\$\.sources\.clientes\.rows\[1\]\.documento/);
    expect(r.reasons.join(' ')).not.toContain('12345');
  });
  it('un selector inexistente rechaza al ejecutar (con ruta de la época y del cambio), sin eco del selector', () => {
    const cfg = s0();
    const bad = { ...cfg, epochs: [{ label: 'x', at: 10, reprocess: true, changes: [{ kind: 'delete-row', source: 'ventas', row: { key: 'T-SECRETA' } }] }] };
    const r = runPipeline(bad as PipelineConfig);
    expect(r.status).toBe('rejected');
    if (r.status === 'rejected') {
      expect(r.reasons[0]).toMatch(/\$\.epochs\[0\]\.changes\[0\]/);
      expect(r.reasons.join(' ')).not.toContain('SECRETA');
    }
  });
});

describe('emisión con evidencia (aristas de tabla, columna y ejecución)', () => {
  const run = runOf('S0');
  const edge = (from: string, kind: string, role: string, to: string) => run.emitted.edges.find((e) => e.id === `${from}|${kind}|${role}|${to}`);

  it('toda arista es confirmada, con rol válido para su kind, id canónico y evidencia no vacía (I4)', () => {
    const ids = new Set<string>();
    for (const e of run.emitted.edges) {
      expect(e.status).toBe('confirmed');
      expect(e.reason).toBe('run-evidence');
      expect(e.evidence.length).toBeGreaterThan(0);
      expect(isRoleValidForKind(e.kind, e.role)).toBe(true);
      expect(formatEdgeId(e)).toBe(e.id);
      expect(parseEdgeId(e.id)).toMatchObject({ from: e.from, to: e.to, kind: e.kind, role: e.role });
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
    }
  });
  it('cada evidencia nombra una operación realmente ejecutada de una ejecución con evidencia (I3)', () => {
    const ops = new Map(run.runs.flatMap((r) => r.ops.map((o) => [o.opId, r] as const)));
    for (const e of run.emitted.edges) {
      for (const ev of e.evidence) {
        const r = ops.get(ev.opId);
        expect(r, `${e.id}`).toBeDefined();
        expect(r?.runId).toBe(ev.runId);
        expect(r?.evidencePresent).toBe(true);
        expect(r?.status).toBe('succeeded');
      }
    }
  });
  it('los nodos cubren los extremos de las aristas, son canónicos y están ordenados', () => {
    const nodeIds = run.emitted.nodes.map((n) => n.id);
    expect(nodeIds).toEqual([...nodeIds].sort());
    expect(new Set(nodeIds).size).toBe(nodeIds.length);
    for (const id of nodeIds) expect(parseNodeId(id), id).not.toBeNull();
    const set = new Set(nodeIds);
    for (const e of run.emitted.edges) {
      expect(set.has(e.from)).toBe(true);
      expect(set.has(e.to)).toBe(true);
    }
  });
  it('semántica por rol: copia, renombre, cálculo, agregado, clave de join, clave de grupo, predicado, regla', () => {
    expect(edge('col:dedup.transacciones.importe_cop', 'value', 'copy', 'col:silver.ventas.importe_cop')).toBeDefined();
    expect(edge('col:dedup.transacciones.cliente', 'value', 'rename', 'col:silver.ventas.cliente_id')).toBeDefined();
    expect(edge('col:dedup.transacciones.fecha', 'value', 'compute', 'col:silver.ventas.mes')).toBeDefined();
    expect(edge('col:raw.clientes.documento', 'value', 'copy', 'col:silver.ventas.documento')).toBeDefined();
    expect(edge('col:silver.ventas.importe_cop', 'value', 'aggregate', 'col:gold.ventas_ciudad.total_cop')).toBeDefined();
    expect(edge('col:silver.ventas.txn', 'value', 'aggregate', 'col:gold.ventas_ciudad.n_ventas')).toBeDefined();
    expect(edge('col:silver.ventas.ciudad', 'integration', 'group-key', 'col:gold.ventas_ciudad.ciudad')).toBeDefined();
    expect(edge('col:raw.clientes.cliente', 'integration', 'join-key', 'col:silver.ventas.cliente_id')).toBeDefined();
    expect(edge('col:raw.transacciones.importe_cop', 'filter', 'predicate', 'col:val.transacciones.importe_cop')).toBeDefined();
    const rule = edge('rule:importe-positivo@1', 'control', 'rule', 'tbl:val.transacciones');
    expect(rule?.evidence[0]).toMatchObject({ ruleId: 'importe-positivo', ruleVersion: 1 });
  });
  it('documento llega a Silver y no a Gold; la clasificación restringida se propaga por aristas value', () => {
    const cols = run.emitted.edges.filter((e) => e.to.startsWith('col:gold.')).map((e) => e.from);
    expect(cols.some((c) => c.endsWith('.documento'))).toBe(false);
    for (const d of ['crm.clientes', 'raw.clientes', 'silver.ventas']) expect(run.catalog.classification[`${d}.documento`], d).toBe('restricted');
    expect(run.catalog.classification['gold.ventas_ciudad.total_cop']).toBe('internal');
    const node = run.emitted.nodes.find((n) => n.id === 'col:silver.ventas.documento');
    expect(node?.classification).toBe('restricted');
  });
  it('aristas de ejecución: consumed (ver → run) y produced (run → ver) con versiones exactas', () => {
    expect(edge('ver:raw.transacciones@1', 'execution', 'consumed', 'run:R3')).toBeDefined();
    expect(edge('run:R3', 'execution', 'produced', 'ver:val.transacciones@1')).toBeDefined();
    expect(edge('ver:dedup.transacciones@1', 'execution', 'consumed', 'run:R5')).toBeDefined();
    expect(edge('ver:raw.clientes@1', 'execution', 'consumed', 'run:R5')).toBeDefined();
    expect(run.runs[7].outputs).toEqual([]);
  });
  it('el catálogo del pipeline nominal declara exactamente las aristas de tabla y columna emitidas (sin ejecución, ni informativas)', () => {
    const emitted = new Set(run.emitted.edges.filter((e) => e.level === 'table' || e.level === 'column').map((e) => e.id));
    const declared = new Set(run.catalog.edges.map((e) => `${e.from}|${e.kind}|${e.role}|${e.to}`));
    expect(declared).toEqual(emitted);
  });
  it('la deriva del catálogo añade y retira aristas declaradas (incidentes 1, 2 y 8)', () => {
    const cfg = s0();
    const extra = { from: 'tbl:gold.ventas_ciudad', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' } as const;
    const remove = { from: 'tbl:raw.clientes', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' } as const;
    const run = ok({ ...cfg, options: { ...cfg.options, catalog: { extra: [extra], remove: [remove] } } });
    const ids = run.catalog.edges.map((e) => `${e.from}|${e.to}`);
    expect(ids).toContain('tbl:gold.ventas_ciudad|tbl:silver.ventas');
    expect(ids).not.toContain('tbl:raw.clientes|tbl:silver.ventas');
    expect(run.emitted.edges.some((e) => e.id === formatEdgeId({ from: remove.from, to: remove.to, kind: 'value', role: 'copy' } as never))).toBe(true);
  });
});

describe('brechas de emisión y evidencia perdida', () => {
  it('una brecha de `filter` en validate omite las aristas filter y el bit FILTER, y deja readsComplete = false', () => {
    const cfg = s0();
    const gap = ok({ ...cfg, options: { ...cfg.options, emissionGaps: [{ processId: 'validate', epoch: 0, kind: 'filter' }] } });
    const base = runOf('S0');
    expect(gap.emitted.edges.some((e) => e.kind === 'filter')).toBe(false);
    expect(base.emitted.edges.some((e) => e.kind === 'filter')).toBe(true);
    const v = gap.runs.find((r) => r.processId === 'validate');
    expect(v?.readsComplete).toBe(false);
    expect(gap.runs.filter((r) => r.processId !== 'validate').every((r) => r.readsComplete)).toBe(true);
    const prov = gap.provenance.find((p) => p.opId === v?.ops[0].opId);
    expect(prov?.roleMasks.every((m) => (m & ROW_ROLE.FILTER) === 0 && (m & ROW_ROLE.VALUE) !== 0)).toBe(true);
    // el cálculo es idéntico
    expect(gap.tables).toEqual(base.tables);
  });
  it('una brecha de `value` en el join elimina la procedencia de valor de esa operación y sus aristas de valor', () => {
    const cfg = s0();
    const gap = ok({ ...cfg, options: { ...cfg.options, emissionGaps: [{ processId: 'integrate', epoch: 0, kind: 'value' }] } });
    const join = gap.runs.find((r) => r.processId === 'integrate')?.ops[0];
    const prov = gap.provenance.find((p) => p.opId === join?.opId);
    expect(prov?.roleMasks.every((m) => (m & ROW_ROLE.VALUE) === 0 && (m & ROW_ROLE.JOIN_KEY) !== 0)).toBe(true);
    expect(gap.emitted.edges.some((e) => e.kind === 'value' && e.to.includes('silver.ventas'))).toBe(false);
  });
  it('evidenceLoss: sin aristas, sin procedencia, con OpRecord y datos intactos', () => {
    const lost = runOf('E6');
    const base = runOf('S0');
    expect(lost.tables).toEqual(base.tables);
    expect(lost.runs.map((r) => r.ops)).toEqual(base.runs.map((r) => r.ops));
    expect(lost.provenance.length).toBeLessThan(base.provenance.length);
    expect(lost.emitted.edges.length).toBeLessThan(base.emitted.edges.length);
    expect(lost.runs.filter((r) => !r.evidencePresent).map((r) => r.processId)).toEqual(['integrate']);
  });
});

describe('versiones (A7), reloj e hilo de eventos (A10)', () => {
  const runs = (['S0', 'E1', 'E4', 'E5', 'E7', 'E8'] as const).map((id) => [id, runOf(id)] as const);
  it('versiones consecutivas por dataset y tiempos no decrecientes (I16)', () => {
    for (const [id, run] of runs) {
      const byDs = new Map<string, number[]>();
      for (const v of run.versions) byDs.set(v.dataset, [...(byDs.get(v.dataset) ?? []), v.version]);
      for (const [ds, vs] of byDs) expect(vs, `${id} ${ds}`).toEqual(vs.map((_, i) => vs[0] + i));
      for (const ds of byDs.keys()) {
        const times = run.versions.filter((v) => v.dataset === ds).map((v) => v.createdAt);
        expect(times, `${id} ${ds}`).toEqual([...times].sort((a, b) => a - b));
      }
    }
  });
  it('relojes enteros; ejecuciones ordenadas y sin solapes; cada ejecución empieza después de crear lo que lee', () => {
    for (const [id, run] of runs) {
      const created = new Map(run.versions.map((v) => [formatVersionKey(v), v.createdAt]));
      let prevEnd = -1;
      for (const r of run.runs) {
        expect(Number.isSafeInteger(r.startedAt) && Number.isSafeInteger(r.finishedAt), id).toBe(true);
        expect(r.finishedAt).toBeGreaterThanOrEqual(r.startedAt);
        expect(r.startedAt).toBeGreaterThan(prevEnd);
        prevEnd = r.finishedAt;
        for (const i of r.inputs) expect(created.get(formatVersionKey(i)) as number, `${id} ${r.runId}`).toBeLessThan(r.startedAt);
        for (const o of r.outputs) expect(created.get(formatVersionKey(o)) as number).toBeLessThanOrEqual(r.finishedAt);
      }
    }
  });
  it('una versión nueva solo nace si cambia el contenido: `producedBy` es una ejecución cuyo `outputs` la incluye', () => {
    for (const [id, run] of runs) {
      for (const v of run.versions) {
        if (v.producedBy === 'source') continue;
        const producer = run.runs.find((r) => r.runId === v.producedBy);
        expect(producer?.outputs.some((o) => o.dataset === v.dataset && o.version === v.version), `${id} ${v.dataset}@${v.version}`).toBe(true);
        expect(v.createdAt).toBe(producer?.finishedAt);
      }
      const hashes = new Map<string, string>();
      for (const v of run.versions) {
        const prev = hashes.get(v.dataset);
        if (v.version > 1 && prev !== undefined) expect(v.contentHash, `${id} ${v.dataset}@${v.version}`).not.toBe(prev);
        hashes.set(v.dataset, v.contentHash);
      }
    }
  });
  it('si el contenido no cambia, la ejecución referencia la versión existente (no hay versión nueva)', () => {
    const run = runOf('E2'); // solo cambia CRM: validate/dedupe se omiten; silver, gold e indicadores cambian de contenido
    expect(run.versions.filter((v) => v.dataset === 'val.transacciones')).toHaveLength(1);
    const e4 = runOf('E4'); // sube la regla: dedupe recibe menos filas, pero val v2 cambia
    expect(e4.versions.filter((v) => v.dataset === 'val.transacciones')).toHaveLength(2);
    // contenido idéntico con regla distinta: min 0 inclusive:false → min -1 inclusive:false rechaza lo mismo
    const cfg = s0();
    const same = ok({ ...cfg, epochs: [{ label: 'regla equivalente', at: 100000, reprocess: true, changes: [{ kind: 'set-rule', rule: { ...cfg.rule, version: 2, min: -1 } }] }] });
    expect(same.versions.filter((v) => v.dataset === 'val.transacciones')).toHaveLength(1);
    const validate = same.runs.filter((r) => r.processId === 'validate');
    expect(validate[1].status).toBe('succeeded');
    expect(validate[1].outputs).toEqual(validate[0].outputs);
    // …y las ejecuciones posteriores se omiten sin cambios
    expect(same.runs.find((r) => r.epoch === 1 && r.processId === 'dedupe')).toMatchObject({ status: 'skipped', reason: 'no-change' });
  });
  it('eventos: seq = 1..n contiguo, `at` no decreciente y un hilo run-start → op* → version* → run-end por ejecución', () => {
    for (const [id, run] of runs) {
      expect(run.events.map((e) => e.seq), id).toEqual(run.events.map((_, i) => i + 1));
      for (let i = 1; i < run.events.length; i++) expect(run.events[i].at).toBeGreaterThanOrEqual(run.events[i - 1].at);
      const sym = { 'run-start': 'S', op: 'o', version: 'v', 'run-end': 'E' } as const;
      const shape = run.events.map((e) => sym[e.kind]).join('');
      expect(shape).toMatch(/^(So+v*E)+$/);
      const opsInEvents = run.events.filter((e) => e.kind === 'op').map((e) => (e.kind === 'op' ? e.opId : ''));
      expect(opsInEvents).toEqual(run.runs.flatMap((r) => r.ops.map((o) => o.opId)));
      const created = run.events.filter((e) => e.kind === 'version').map((e) => (e.kind === 'version' ? formatVersionKey(e.ref) : ''));
      expect(created).toEqual(run.versions.filter((v) => v.producedBy !== 'source').map((v) => formatVersionKey(v)));
    }
  });
  it('el id de ejecución es secuencial (R1…Rn) y los opId usan etiquetas de instancia', () => {
    const run = runOf('E5');
    expect(run.runs.map((r) => r.runId)).toEqual(run.runs.map((_, i) => `R${i + 1}`));
    expect(run.runs[0].ops[0].opId).toBe('R1/ingest');
    expect(runOf('S0').runs[6].ops.map((o) => o.opId)).toEqual(['R7/total', 'R7/by-city']);
  });
});

describe('procedencia CSR y disposición única', () => {
  const run: PipelineRun = runOf('S0');
  it('cada RowProvenance es un CSR bien formado y sus ordinales caen dentro de la entrada', () => {
    for (const p of run.provenance) {
      expect(p.offsets[0]).toBe(0);
      for (let i = 1; i < p.offsets.length; i++) expect(p.offsets[i]).toBeGreaterThanOrEqual(p.offsets[i - 1]);
      expect(p.offsets.at(-1)).toBe(p.slots.length);
      expect(p.ordinals).toHaveLength(p.slots.length);
      expect(p.roleMasks).toHaveLength(p.slots.length);
      expect(p.offsets.length - 1).toBe(run.tables[formatVersionKey(p.output)].length);
      for (let j = 0; j < p.slots.length; j++) {
        expect(p.roleMasks[j]).toBeGreaterThan(0);
        expect(p.roleMasks[j]).toBeLessThanOrEqual(15);
        expect(p.ordinals[j]).toBeGreaterThanOrEqual(1);
        expect(p.ordinals[j]).toBeLessThanOrEqual(p.dispositions[p.slots[j]].length);
      }
      expect(p.dispositions).toHaveLength(p.inputs.length);
      p.inputs.forEach((ref, s) => expect(p.dispositions[s]).toHaveLength(run.tables[formatVersionKey(ref)].length));
    }
  });
  it('destinos de S0: T004 rechazada por la regla, 2.ª T001 duplicada de la 1.ª, T006 huérfana (C99)', () => {
    const find = (name: string) => run.provenance.find((p) => p.opId.endsWith(`/${name}`));
    expect(find('validate')?.dispositions[0][3]).toEqual({ kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 1 });
    expect(find('dedupe')?.dispositions[0][3]).toEqual({ kind: 'duplicate', ofOrdinal: 1, exact: true });
    expect(find('join')?.dispositions[0][3]).toEqual({ kind: 'orphan', key: 'C99' });
  });
  it('disposición única: una fila rechazada nunca aparece luego como duplicada ni huérfana (primera operación que excluye)', () => {
    // La copia con importe negativo es `rejected` (validación), no `duplicate`.
    const cfg = s0();
    const r = ok({ ...cfg, epochs: [{ label: 'reenvío inválido', at: 100000, reprocess: true, changes: [{ kind: 'duplicate-row', source: 'ventas', row: { key: 'T003' }, override: { importe_cop: -5 } }] }] });
    const validate = r.provenance.filter((p) => p.opId.endsWith('/validate')).at(-1);
    expect(validate?.dispositions[0].at(-1)).toMatchObject({ kind: 'rejected' });
    const dedupe = r.provenance.filter((p) => p.opId.endsWith('/dedupe')).at(-1);
    expect(dedupe?.dispositions[0].every((d) => d.kind === 'passed' || d.kind === 'duplicate')).toBe(true);
  });
  it('dedupe: keep-first conserva la de menor ordinal y keep-last la de mayor; el duplicado contradictorio queda con exact = false', () => {
    const cfg = s0();
    const withConflict = ok({ ...cfg, epochs: [{ label: 'conflicto', at: 100000, reprocess: true, changes: [{ kind: 'duplicate-row', source: 'ventas', row: { key: 'T002' }, override: { importe_cop: 99000 } }] }] });
    const first = withConflict.provenance.filter((p) => p.opId.endsWith('/dedupe')).at(-1);
    expect(first?.dispositions[0].at(-1)).toEqual({ kind: 'duplicate', ofOrdinal: 2, exact: false });
    const last = ok({ ...cfg, options: { ...cfg.options, dedupePolicy: 'keep-last' }, epochs: [{ label: 'conflicto', at: 100000, reprocess: true, changes: [{ kind: 'duplicate-row', source: 'ventas', row: { key: 'T002' }, override: { importe_cop: 99000 } }] }] });
    const dd = last.provenance.filter((p) => p.opId.endsWith('/dedupe')).at(-1);
    expect(dd?.dispositions[0][1]).toEqual({ kind: 'duplicate', ofOrdinal: 7, exact: false }); // la T002 original (ordinal 2) pierde frente a la copia (ordinal 7 en val)
  });
});

describe('reglas del E4 como datos', () => {
  it('E4_RULE es la versión 2 con ≥ 60000', () => {
    expect(E4_RULE).toMatchObject({ version: 2, min: 60000, inclusive: true });
  });
});
