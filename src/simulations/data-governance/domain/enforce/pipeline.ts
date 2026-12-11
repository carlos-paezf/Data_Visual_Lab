/**
 * PEP: aplica las obligaciones de una decisión antes de entregar (especificación §5.2 fase 2, §5.3, §5.4, I3, I8, I14, I19).
 *
 * Orden de aplicación sobre una consulta (§5.3):
 *   cuarentena (A.3) → `row-filter` → `project-only` → `generalize` → `mask`/`pseudonymize`
 *   → [filtros, unión, orden y agrupación del usuario, sobre el valor YA protegido]
 *   → agregación → `suppress-small-groups` → diferenciación (v2) → `watermark`.
 *
 * `enforce` puede DEGRADAR una decisión a DENY (`phase: 'enforce'`) por `differencing-blocked`,
 * `obligation-unfulfillable` u `obligation-incompatible`; nunca la mejora. No importa `policy/`: la única dependencia
 * externa, `clearColumnsFor`, se inyecta. Toda línea de texto sale por `redact.ts`. Sin `Date`, `Math.random` ni `performance`.
 */
import { classificationRank, type Purpose, type ReasonCode } from '../contract';
import { measuredColumns, usesOf } from '../shape';
import { deepFreeze, freezeFlat } from '../util/freeze';
import { fingerprintOf } from '../util/hash';
import { isBlockedByDifferencing } from '../query/differencing';
import { lineageOf, unionHolders } from '../query/population';
import { aggregateRel, colKey, filterRel, joinRel, matchesPredicate, sortRel, type Cells, type Rel, type RelRow } from '../query/relation';
import type {
  Asset,
  AssetId,
  ColumnId,
  ColumnRef,
  Decision,
  DecisionContext,
  EnforcedResult,
  ObligationEffect,
  Obligation,
  QueryRequest,
  QueryShape,
  Reason,
  Request,
  Row,
  Scalar,
  SubjectId,
  Table,
} from '../types';
import { generalizeCompatible, generalizeValue } from './generalize';
import { maskCompatible, maskValue } from './mask';
import { catalogView, groupThreshold } from './metadata';
import { resolvePlan, winningK, type Plan } from './obligations';
import { pseudonymize } from './pseudonym';
import { createRedactor, secretBookOf, type Redactor, type SecretBook } from './redact';
import { stageIndex } from './strength';
import { suppressSmallGroups } from './suppress';
import type { EnforceHooks } from './hooks';

/** Dependencias inyectadas por el integrador (el PEP no importa el PDP). */
export interface EnforceDeps {
  /** Columnas de `asset` que `subject` recibe EN CLARO por algún permiso (M22, M22b). */
  clearColumnsFor(subject: SubjectId, asset: AssetId, purpose?: Purpose | null): readonly ColumnId[];
}

export interface EnforceOutcome {
  readonly decision: Decision;
  readonly result: EnforcedResult | null;
  /** Descripción de los pasos, ya redactada. */
  readonly trace: readonly string[];
}

/** Finalidades en las que los titulares en cuarentena quedan excluidos (A.3). */
const QUARANTINE_PURPOSES: readonly Purpose[] = ['analisis-comercial', 'modelado-analitico', 'marketing-directo'];

interface Fail {
  readonly ok: false;
  readonly code: ReasonCode;
  readonly detail: string;
  readonly column?: ColumnId;
}
interface Done {
  readonly ok: true;
  readonly result: EnforcedResult;
  /** Líneas de traza sin redactar: las redacta `enforce` con `redact.ts`. */
  readonly lines: readonly string[];
}
type Attempt = Done | Fail;

const fail = (code: ReasonCode, detail: string, column?: ColumnId): Fail => ({ ok: false, code, detail, ...(column !== undefined ? { column } : {}) });

const isQuery = (req: Request): req is QueryRequest => req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export';

function applied(decision: Decision, hooks: EnforceHooks | undefined): readonly Obligation[] {
  const skip = hooks?.skipObligation;
  return skip === undefined ? decision.obligations : decision.obligations.filter((o) => o.kind !== skip);
}

// ── Texto (todo pasa por el redactor) ───────────────────────────────────────────────────────────────────────────────────

const refText = (c: ColumnRef): string => `${c.asset}.${c.column}`;

function reasonText(r: Reason): string {
  const parts = [r.ruleId, r.usage, r.column, r.attribute, r.grantId, r.exceptionId, r.holdId].filter((x): x is string => x !== undefined);
  return parts.length > 0 ? `${r.code}(${parts.join(', ')})` : r.code;
}

function shapeLines(shape: QueryShape, R: Redactor): string[] {
  const out = [`fuentes: ${shape.source.join(', ')}`, `proyección: ${shape.projection === 'all' ? 'todas' : shape.projection.map(refText).join(', ') || 'ninguna'}`];
  for (const p of shape.predicates) out.push(`filtro: ${refText(p.col)} ${p.op} ${R.literal(p.value)}`);
  if (shape.join) out.push(`unión: ${refText(shape.join.left)} = ${refText(shape.join.right)}`);
  if (shape.sort && shape.sort.length > 0) out.push(`orden: ${shape.sort.map(refText).join(', ')}`);
  if (shape.aggregate) {
    out.push(`agrupación: ${shape.aggregate.groupBy.map(refText).join(', ') || 'ninguna'}`);
    out.push(`medidas: ${shape.aggregate.measures.map((m) => `${m.fn}(${m.col ? refText(m.col) : '*'}) como ${m.as}`).join(', ')}`);
  }
  return out;
}

const effectText = (e: ObligationEffect): string => `${e.kind}${e.column !== undefined ? `(${e.column})` : ''}: ${e.count}${e.subsumed ? ' [subsumida]' : ''}`;

/**
 * Libros de secretos por columna sensible de cada fuente: se construyen una vez por arreglo de filas (las filas vigentes no cambian
 * mientras no haya una supresión, que crea un arreglo nuevo) y se reutilizan en todas las solicitudes (§18).
 */
const sensibleBooks = new WeakMap<readonly Row[], Map<string, SecretBook>>();

function sensibleBook(rows: readonly Row[], columns: readonly ColumnId[]): SecretBook {
  let byColumns = sensibleBooks.get(rows);
  if (!byColumns) {
    byColumns = new Map();
    sensibleBooks.set(rows, byColumns);
  }
  const key = columns.join('\u0000');
  let book = byColumns.get(key);
  if (!book) {
    book = secretBookOf(columns.flatMap((c) => rows.map((r) => r[c] ?? null)));
    byColumns.set(key, book);
  }
  return book;
}

const isSensible = (c: { readonly classification: Asset['columns'][number]['classification'] }): boolean => classificationRank(c.classification) >= classificationRank('confidencial');

/** Valores que no deben salir en ningún texto aunque un descuido los interpolara (defensa en profundidad). */
function protectInitial(R: Redactor, req: Request, tables: readonly Table[], ctx: DecisionContext): void {
  const literals: Scalar[] = [];
  const assets = new Set<AssetId>();
  if (isQuery(req)) {
    for (const id of req.shape.source) assets.add(id);
    for (const p of req.shape.predicates) literals.push(...(Array.isArray(p.value) ? (p.value as readonly Scalar[]) : [p.value as Scalar]));
  } else if (req.operation === 'catalog-view') assets.add(req.asset);
  else if (req.operation === 'publish') assets.add(req.from);
  R.protect(literals);
  for (const id of assets) {
    const spec = ctx.assets.find((a) => a.id === id);
    const rows = tables.find((t) => t.asset === id)?.rows ?? [];
    const columns = (spec?.columns ?? []).filter(isSensible).map((c) => c.id);
    if (columns.length > 0) R.protectBook(sensibleBook(rows, columns));
  }
}

// ── Consultas ───────────────────────────────────────────────────────────────────────────────────────────────────────────

function runQuery(decision: Decision, req: QueryRequest, tables: readonly Table[], ctx: DecisionContext, hooks: EnforceHooks | undefined, R: Redactor): Attempt {
  const shape = req.shape;

  // 1. Forma válida
  const sources: Asset[] = [];
  for (const id of shape.source) {
    const a = ctx.assets.find((x) => x.id === id);
    if (!a) return fail('invalid-request', 'activo de origen desconocido');
    sources.push(a);
  }
  if (sources.length < 1 || sources.length > 2) return fail('invalid-request', 'número de orígenes inválido');
  if ((sources.length === 2) !== (shape.join !== undefined)) return fail('invalid-request', 'la unión no corresponde a los orígenes');
  const specOf = (ref: ColumnRef): Asset['columns'][number] | undefined => sources.find((s) => s.id === ref.asset)?.columns.find((c) => c.id === ref.column);
  const used: ColumnRef[] = [...usesOf(shape).map((u) => u.col), ...measuredColumns(shape)];
  const projectionRefs = shape.projection === 'all' ? [] : shape.projection;
  for (const ref of [...projectionRefs, ...used]) if (!specOf(ref)) return fail('invalid-request', 'columna fuera de los orígenes');
  if (shape.join && shape.join.left.asset === shape.join.right.asset) return fail('invalid-request', 'unión de un activo consigo mismo');
  const measures = shape.aggregate?.measures ?? [];
  for (const m of measures) {
    if (m.fn === 'sum' && (m.col === undefined || specOf(m.col)?.type !== 'integer')) return fail('invalid-request', 'sum exige una columna entera');
    if (m.fn === 'count-distinct' && m.col === undefined) return fail('invalid-request', 'count-distinct exige una columna');
  }
  if (new Set(measures.map((m) => m.as)).size !== measures.length) return fail('invalid-request', 'alias de medida repetido');

  // 2. Plan de obligaciones
  const planned = resolvePlan(applied(decision, hooks));
  if (!planned.ok) return fail(planned.code, planned.detail, planned.column);
  const plan: Plan = planned.plan;
  if (plan.noExport && req.operation === 'export') return fail('obligation-incompatible', 'no-export no admite una exportación');
  const aggregated = shape.aggregate !== undefined;
  const rowLevel = !aggregated && (req.operation === 'read' || sources.some((s) => s.dataSubjectColumn !== null));
  if (plan.k !== null && rowLevel) return fail('obligation-unfulfillable', 'suppress-small-groups sobre una lectura por filas');
  for (const rf of plan.rowFilters) if (!sources.some((s) => s.columns.some((c) => c.id === rf.column))) return fail('obligation-unfulfillable', 'row-filter sobre una columna que ningún origen tiene', rf.column);

  // 3. Columnas expuestas y usadas frente a la proyección
  const dropped = (column: ColumnId): boolean => plan.projection !== null && !plan.projection.has(column);
  const columnsDropped: ColumnRef[] = [];
  let exposure: ColumnRef[];
  if (shape.aggregate) exposure = [...shape.aggregate.groupBy];
  else if (shape.projection !== 'all') exposure = [...shape.projection];
  else {
    exposure = [];
    for (const s of sources) for (const c of s.columns) (dropped(c.id) ? columnsDropped : exposure).push({ asset: s.id, column: c.id });
  }
  for (const ref of exposure) if (dropped(ref.column)) return fail('obligation-unfulfillable', 'project-only deja fuera una columna solicitada', ref.column);
  // A.16: el project-only sintético de D-FINALIDAD no limita los usos; solo cuentan los que vienen de reglas o excepciones.
  let useProjection = plan.projection;
  if (decision.derivedProjection !== undefined) {
    const derived = [...decision.derivedProjection].sort().join('\u0001');
    const rest = applied(decision, hooks).filter((o) => !(o.kind === 'project-only' && [...o.columns].sort().join('\u0001') === derived));
    const restPlan = resolvePlan(rest);
    useProjection = restPlan.ok ? restPlan.plan.projection : plan.projection;
  }
  for (const ref of used) if (useProjection !== null && !useProjection.has(ref.column)) return fail('obligation-unfulfillable', 'uso de una columna eliminada por project-only', ref.column);
  const needed: ColumnRef[] = [];
  const seenKeys = new Set<string>();
  for (const ref of [...exposure, ...used]) {
    if (seenKeys.has(colKey(ref))) continue;
    seenKeys.add(colKey(ref));
    needed.push(ref);
  }

  // 4. Transformación por columna (la más fuerte; las demás quedan subsumidas)
  const apply = new Map<string, { readonly fn: (v: Scalar) => Scalar; readonly index: number; readonly column: ColumnId }>();
  for (const ref of needed) {
    const type = specOf(ref)?.type ?? 'string';
    const candidates = plan.columns.get(ref.column);
    if (!candidates) continue;
    for (const c of candidates) {
      const o = c.obligation;
      const ok = o.kind === 'mask' ? maskCompatible(o.method, type) : o.kind === 'generalize' ? generalizeCompatible(ref.column, type, o.level) : true;
      if (!ok) return fail('obligation-unfulfillable', `${o.kind} incompatible con la columna`, ref.column);
    }
    const w = candidates[0].obligation;
    const fn = w.kind === 'mask' ? (v: Scalar): Scalar => maskValue(w.method, v) : w.kind === 'pseudonymize' ? (v: Scalar): Scalar => pseudonymize(w.mode, v, req.purpose) : (v: Scalar): Scalar => generalizeValue(ref.column, w.kind === 'generalize' ? w.level : 1, v);
    apply.set(colKey(ref), { fn, index: candidates[0].index, column: ref.column });
  }

  // 5. Cuarentena, filtros de fila y relaciones protegidas
  const quarantineActive = ctx.quarantined.length > 0 && req.purpose !== null && QUARANTINE_PURPOSES.includes(req.purpose);
  const excluded = new Set<string>(quarantineActive ? ctx.quarantined : []);
  const counts = new Map<number, number>();
  const filterCounts = new Map<number, number>();
  const rels = new Map<string, Rel>();
  for (const src of sources) {
    const all = tables.find((t) => t.asset === src.id)?.rows ?? [];
    const subjectColumn = src.dataSubjectColumn;
    let entries: { row: Row; holders: readonly string[] }[];
    let derivedRows = false; // filas recalculadas por linaje (no son filas de la tabla)
    if (subjectColumn !== null) {
      entries = [];
      for (const row of all) {
        const holder = String(row[subjectColumn]);
        if (!excluded.has(holder)) entries.push({ row, holders: [holder] });
      }
    } else {
      const lineage = lineageOf(src, all, ctx.assets, tables, excluded);
      derivedRows = lineage !== null;
      entries = lineage ? lineage.rows.map((row, i) => ({ row, holders: lineage.holders[i] })) : all.map((row) => ({ row, holders: [] }));
    }
    for (const rf of plan.rowFilters) {
      if (!src.columns.some((c) => c.id === rf.column)) continue;
      const before = entries.length;
      entries = entries.filter((e) => e.row[rf.column] === rf.equals);
      filterCounts.set(rf.index, (filterCounts.get(rf.index) ?? 0) + before - entries.length);
    }
    const columns = needed.filter((r) => r.asset === src.id);
    // Las columnas sensibles de filas de la tabla ya están protegidas por protectInitial (todas sus filas): no se vuelven a recorrer.
    R.protect(columns.flatMap((ref) => (apply.has(colKey(ref)) && (derivedRows || !isSensible(specOf(ref) ?? { classification: 'publico' as const })) ? entries.map((e) => e.row[ref.column] ?? null) : [])));
    // Por columna, una sola vez: su clave cualificada y su transformación (antes se recalculaban por cada celda).
    const colInfo = columns.map((ref) => {
      const key = colKey(ref);
      return { column: ref.column, key, p: apply.get(key) };
    });
    // Las celdas transformadas se cuentan sobre TODAS las filas (también las que un filtro del usuario descartará después).
    for (const ci of colInfo) {
      if (!ci.p) continue;
      let done = 0;
      for (const e of entries) if ((e.row[ci.column] ?? null) !== null) done += 1;
      if (done > 0) counts.set(ci.p.index, (counts.get(ci.p.index) ?? 0) + done);
    }
    // Los filtros del usuario sobre esta fuente se evalúan sobre el valor ya protegido de SU columna antes de armar las demás celdas: solo
    // las filas que pasan llegan a la relación (el paso 6 aplicaría el mismo filtro sobre ellas sin cambiar nada).
    const pushed = shape.predicates
      .filter((pr) => pr.col.asset === src.id)
      .map((pr) => ({ ci: colInfo.find((c) => c.key === colKey(pr.col)), op: pr.op, value: pr.value }));
    const keepRaw = hooks?.sortOriginal === true;
    const rows: RelRow[] = [];
    for (const { row, holders } of entries) {
      let pass = true;
      for (const pr of pushed) {
        if (pr.ci === undefined) continue;
        const v = row[pr.ci.column] ?? null;
        if (!matchesPredicate(pr.op, (pr.ci.p && v !== null ? pr.ci.p.fn(v) : v) ?? null, pr.value)) {
          pass = false;
          break;
        }
      }
      if (!pass) continue;
      const cells: Record<string, Scalar> = {};
      const raw: Record<string, Scalar> = {};
      for (const ci of colInfo) {
        const value = row[ci.column] ?? null;
        cells[ci.key] = ci.p && value !== null ? ci.p.fn(value) : value;
        if (keepRaw) raw[ci.key] = value;
      }
      rows.push(keepRaw ? { cells, holders, raw } : { cells, holders });
    }    rels.set(src.id, { keys: columns.map(colKey), rows });
  }

  // 6. Filtro, unión y orden del usuario: sobre el valor ya protegido (S-11, I19)
  const relOf = (asset: AssetId): Rel => rels.get(asset) as Rel;
  for (const p of shape.predicates) rels.set(p.col.asset, filterRel(relOf(p.col.asset), colKey(p.col), p.op, p.value));
  let rel: Rel = shape.join ? joinRel(relOf(shape.join.left.asset), relOf(shape.join.right.asset), colKey(shape.join.left), colKey(shape.join.right)) : relOf(sources[0].id);
  if (shape.sort && shape.sort.length > 0) rel = sortRel(rel, shape.sort.map(colKey), hooks?.sortOriginal ? 'raw' : 'cells');

  // 7. Agregación y supresión de grupos pequeños
  let groups: readonly { readonly cells: Cells; readonly holders: readonly string[] }[] = rel.rows;
  if (shape.aggregate) {
    const agg = aggregateRel(
      rel,
      shape.aggregate.groupBy.map(colKey),
      measures.map((m) => ({ fn: m.fn, ...(m.col ? { key: colKey(m.col) } : {}), as: m.as })),
    );
    if (!agg.ok) return fail('obligation-unfulfillable', 'medida no calculable sobre el valor protegido');
    groups = agg.groups;
  }
  const { kept, suppressed } = plan.k !== null ? suppressSmallGroups(groups, plan.k) : { kept: groups, suppressed: 0 };
  const population = freezeFlat(unionHolders(kept.map((g) => g.holders))); // identificadores: sin hijos que congelar

  // 8. Diferenciación (v2)
  const diff = ctx.policy.differencing;
  if (diff.enabled && plan.k !== null && isBlockedByDifferencing({ requestId: req.id, subject: req.subject, purpose: req.purpose, t: req.t, seq: req.seq, population, k: plan.k, history: ctx.history, windowTicks: diff.windowTicks, maxHistory: diff.maxHistory })) {
    return fail('differencing-blocked', 'la población difiere de una respuesta previa en menos de k titulares');
  }

  // 9. Resultado
  const duplicated = new Set(exposure.map((r) => r.column).filter((c, i, all) => all.indexOf(c) !== i));
  const label = (ref: ColumnRef): string => (duplicated.has(ref.column) ? refText(ref) : ref.column);
  const columnLabels = [...exposure.map(label), ...(shape.aggregate ? measures.map((m) => m.as) : [])];
  const rows: Row[] = kept.map((g) => {
    const row: Record<string, Scalar> = {};
    for (const ref of exposure) row[label(ref)] = g.cells[colKey(ref)] ?? null;
    if (shape.aggregate) for (const m of measures) row[m.as] = g.cells[m.as] ?? null;
    return row;
  });

  const effects: ObligationEffect[] = [];
  for (const rf of plan.rowFilters) effects.push({ kind: 'row-filter', column: rf.column, count: filterCounts.get(rf.index) ?? 0 });
  plan.projectIndices.forEach((_, i) => effects.push(i === 0 ? { kind: 'project-only', count: columnsDropped.length } : { kind: 'project-only', count: 0, subsumed: true }));
  const transforms = [...plan.columns.values()].flat().sort((a, b) => stageIndex(a.obligation.kind) - stageIndex(b.obligation.kind) || a.index - b.index);
  for (const c of transforms) {
    const column = c.obligation.column;
    const subsumed = dropped(column) || plan.columns.get(column)?.[0] !== c;
    effects.push({ kind: c.obligation.kind, column, count: subsumed ? 0 : (counts.get(c.index) ?? 0), ...(subsumed ? { subsumed: true } : {}) });
  }
  const winner = winningK(plan);
  for (const x of plan.kIndices) effects.push(x.index === winner ? { kind: 'suppress-small-groups', count: suppressed } : { kind: 'suppress-small-groups', count: 0, subsumed: true });
  plan.watermarkIndices.forEach((_, i) => effects.push(i === 0 ? { kind: 'watermark', count: 1 } : { kind: 'watermark', count: 0, subsumed: true }));

  const result: EnforcedResult = {
    requestId: req.id,
    columns: columnLabels,
    rows,
    suppressedGroups: suppressed,
    columnsDropped,
    effects,
    ...(plan.watermarkIndices.length > 0 ? { watermark: `dg:${fingerprintOf(req.id + decision.policyHash)}` } : {}),
    population,
  };

  const lines: string[] = [];
  if (excluded.size > 0) lines.push(`cuarentena: ${excluded.size} titulares excluidos antes de agregar`);
  lines.push(`obligaciones aplicadas: ${effects.length}`);
  for (const e of effects) lines.push(effectText(e));
  lines.push(`filas entregadas: ${rows.length}`, `grupos suprimidos: ${suppressed}`, `columnas eliminadas: ${columnsDropped.map((c) => c.column).join(', ') || 'ninguna'}`, `población: ${population.length} titulares`);
  return { ok: true, result, lines };
}

// ── Catálogo y operaciones sin filas ────────────────────────────────────────────────────────────────────────────────────

function runCatalog(decision: Decision, req: Extract<Request, { operation: 'catalog-view' }>, tables: readonly Table[], ctx: DecisionContext, deps: EnforceDeps, hooks: EnforceHooks | undefined): Attempt {
  const asset = ctx.assets.find((a) => a.id === req.asset);
  if (!asset) return fail('invalid-request', 'activo desconocido');
  const planned = resolvePlan(applied(decision, hooks));
  if (!planned.ok) return fail(planned.code, planned.detail, planned.column);
  const redact = planned.plan.redactMetadata;
  // A.18 (R1-7): además de lo que no recibe en claro, se oculta lo que D-FINALIDAD veta para la finalidad de la solicitud.
  const clear = new Set<ColumnId>(redact ? deps.clearColumnsFor(req.subject, asset.id, req.purpose) : []);
  const stored = tables.find((t) => t.asset === asset.id)?.rows ?? [];
  // A.18 (R1-5, A.17): las estadísticas de un activo agregado salen del linaje sobre las tablas vigentes (no del valor almacenado) y solo de
  // los grupos con al menos k titulares distintos; la cuarentena excluye a los titulares igual que en una consulta.
  let rows: readonly Row[] = stored;
  if (asset.dataSubjectColumn === null) {
    const excluded = new Set<string>(ctx.quarantined.length > 0 && req.purpose !== null && QUARANTINE_PURPOSES.includes(req.purpose) ? ctx.quarantined : []);
    const lineage = lineageOf(asset, stored, ctx.assets, tables, excluded);
    if (lineage !== null) {
      const k = groupThreshold(ctx.policy, asset.id);
      rows = lineage.rows.filter((_, i) => lineage.holders[i].length >= k);
    }
  }
  const catalog = catalogView(asset, rows, (c) => !redact || clear.has(c));
  const hidden = catalog.filter((c) => c.stats === null).length;
  const effects: ObligationEffect[] = redact ? [{ kind: 'redact-metadata', count: hidden }] : [];
  const result: EnforcedResult = { requestId: req.id, columns: asset.columns.map((c) => c.id), rows: [], suppressedGroups: 0, columnsDropped: [], effects, population: [], catalog };
  const lines = [`catálogo de ${asset.id}: ${catalog.length} columnas, ${hidden} con estadísticas ocultas`];
  for (const e of effects) lines.push(effectText(e));
  return { ok: true, result, lines };
}

function runWithoutRows(decision: Decision, req: Request, hooks: EnforceHooks | undefined): Attempt {
  const planned = resolvePlan(applied(decision, hooks));
  if (!planned.ok) return fail(planned.code, planned.detail, planned.column);
  const lines = [`${req.operation}: no entrega filas`];
  if (decision.units) lines.push(`unidades: ${decision.units.filter((u) => u.status === 'executed').length} ejecutadas, ${decision.units.filter((u) => u.status === 'deferred').length} diferidas`);
  const result: EnforcedResult = { requestId: req.id, columns: [], rows: [], suppressedGroups: 0, columnsDropped: [], effects: [], population: [] };
  return { ok: true, result, lines };
}

// ── Entrada pública ─────────────────────────────────────────────────────────────────────────────────────────────────────

function seal(decision: Decision, result: EnforcedResult | null, trace: string[]): EnforceOutcome {
  return Object.freeze({ decision, result: result === null ? null : deepFreeze(result), trace: deepFreeze(trace) });
}

/**
 * Aplica `decision` a `req` sobre `tables`. Si la decisión es DENY devuelve `result: null` y la traza redactada.
 * Para `publish`, `delete` y `grant-approve` no entrega filas (la supresión la aplica el ciclo de vida).
 */
export function enforce(decision: Decision, req: Request, tables: readonly Table[], ctx: DecisionContext, deps: EnforceDeps, hooks?: EnforceHooks): EnforceOutcome {
  const R = createRedactor({ leak: hooks?.leakTrace === true });
  protectInitial(R, req, tables, ctx);
  const trace: string[] = [];
  const say = (text: string): void => {
    trace.push(R.line(text));
  };
  say(`solicitud ${req.id}: ${req.operation} de ${req.subject} con finalidad ${req.purpose ?? 'ninguna'} en t=${req.t}`);
  if (isQuery(req)) for (const l of shapeLines(req.shape, R)) say(l);
  say(`decisión recibida: ${decision.outcome}; razones: ${decision.reasons.map(reasonText).join('; ') || 'ninguna'}`);

  if (decision.outcome === 'DENY') {
    say('denegada: no se entrega ningún dato');
    return seal(decision, null, trace);
  }

  const attempt = isQuery(req) ? runQuery(decision, req, tables, ctx, hooks, R) : req.operation === 'catalog-view' ? runCatalog(decision, req, tables, ctx, deps, hooks) : runWithoutRows(decision, req, hooks);
  if (!attempt.ok) {
    say(`degradada a DENY en la fase enforce: ${attempt.code} (${attempt.detail})`);
    const reason: Reason = { code: attempt.code, ...(attempt.column !== undefined ? { column: attempt.column } : {}) };
    const degraded: Decision = Object.freeze({ ...decision, outcome: 'DENY' as const, phase: 'enforce' as const, reasons: Object.freeze([reason, ...decision.reasons]) });
    return seal(degraded, null, trace);
  }
  for (const l of attempt.lines) say(l);
  return seal(decision, attempt.result, trace);
}
