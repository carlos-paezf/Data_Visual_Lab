import { pseudonymize } from './classification';
import { decideGate, evaluateConditions, gateAdvances, isProblem } from './gate';
import { own } from './safe';
import { catalogByCustomer, evaluateRule, normalizeCity, parseAmount, parseCorrectionDate, parseStrictDate } from './rules';
import type {
  BronzeRow, CatalogVersion, CheckResult, CrossBatchDuplicate, Correction, DataContract, DraftOperation, ExceptionGrant, GateDecision, PromotionPolicy, QuarantineEntry, QuarantineViolation, RuleSet, Severity, SilverRow, SilverVersion,
} from './types';

/**
 * Operaciones observables Bronze → Silver: aplicar correcciones como información complementaria, deduplicar por clave de
 * negocio, validar, estandarizar, integrar con el catálogo, validar la referencia y mandar a cuarentena. Nunca modifica una `BronzeRow`.
 */

export const UNMATCHED_CITY = 'Sin correspondencia';
/** Comprobación técnica (no de negocio) que retiene un importe no interpretable aunque el conjunto de reglas no lo valide (R2-04). */
export const TECHNICAL_AMOUNT_RULE = 'T-IMPORTE-INTERPRETABLE';
const STEWARD = 'steward-ventas';
const SOURCE_RANK: Readonly<Record<string, number>> = { ecommerce: 0, stores: 1 };
const SEV_RANK: Readonly<Record<Severity, number>> = { blocking: 0, error: 1, warning: 2 };

export interface SilverInput {
  readonly rows: readonly BronzeRow[];
  readonly catalog: CatalogVersion | null;
  readonly corrections: readonly Correction[];
  readonly rules: RuleSet;
  /** Contrato `bronze→silver` (condiciones de promoción). */
  readonly contract: DataContract;
  readonly policy: PromotionPolicy;
  /** Concesiones de excepción vigentes (validadas). */
  readonly grants?: readonly ExceptionGrant[];
  /** Concesiones caducadas en `at` (solo dejan rastro en `reasons`). */
  readonly expiredGrants?: readonly ExceptionGrant[];
  readonly at?: number;
  /**
   * Base APPEND legítima (VB-12): resultados por registro ya conocidos del Silver acumulado. Los registros de `rows` (el delta) se validan
   * y deduplican solos; el gate bronze→silver se decide sobre el CONJUNTO acumulado (base + delta) con las mismas funciones que una ejecución desde cero.
   */
  readonly base?: SilverBase;
}

/** Resultados por registro de la base de un APPEND, derivados del Silver vigente y de Bronze (sin reevaluar reglas). */
export interface SilverBase {
  /** Comprobaciones por registro de la base (sin las de conjunto). */
  readonly checks: readonly CheckResult[];
  /** Registros de la base que sobrevivieron a la deduplicación (candidatos del gate). */
  readonly survivorIds: readonly string[];
  readonly unpromotable: ReadonlySet<string>;
  /** Registros de Bronze (ventas) ya evaluados en la base. */
  readonly originals: number;
  /** R4-01b: ganador de cada clave de negocio de la base (en cualquier categoría: aceptado, rechazado, retenido o duplicado). Vacío si no se deduplica. */
  readonly winnerByKey: ReadonlyMap<string, BronzeRow>;
}

export interface SilverBuild {
  readonly rows: readonly SilverRow[];
  readonly quarantine: readonly QuarantineEntry[];
  readonly checks: readonly CheckResult[];
  readonly gate: GateDecision;
  readonly operations: readonly DraftOperation[];
  readonly originals: number;
  readonly heldValid: number;
}

interface Prepared {
  readonly row: BronzeRow;
  readonly fields: Record<string, string | undefined>;
  readonly correctionIds: string[];
  readonly correctedFields: string[];
}

/** Correcciones por registro objetivo, en orden de llegada (N5: un índice en lugar de filtrar la lista completa por fila). */
const correctionsByTarget = (corrections: readonly Correction[]): Map<string, Correction[]> => {
  const m = new Map<string, Correction[]>();
  for (const c of corrections) { const g = m.get(c.targetRecordId); if (g) g.push(c); else m.set(c.targetRecordId, [c]); }
  return m;
};

/** Precedencia de duplicados de negocio: ecommerce sobre stores; a igualdad, menor recordId; después, menor rowId. */
export function compareByPrecedence(a: BronzeRow, b: BronzeRow): number {
  const ra = own<number>(SOURCE_RANK, a.sourceId) ?? 9; const rb = own<number>(SOURCE_RANK, b.sourceId) ?? 9;
  if (ra !== rb) return ra - rb;
  if (a.recordId !== b.recordId) return a.recordId < b.recordId ? -1 : 1;
  return a.rowId < b.rowId ? -1 : a.rowId > b.rowId ? 1 : 0;
}

const op = (o: Partial<DraftOperation> & Pick<DraftOperation, 'kind' | 'result' | 'evidence' | 'state' | 'input' | 'output'>): DraftOperation => ({
  layer: 'silver', lineage: { from: [], to: [] }, effect: { recordIds: [], location: null, counters: {} }, ...o,
});

/** Información complementaria: el valor efectivo sustituye al de Bronze solo en el cálculo; la `BronzeRow` queda intacta. */
function prepare(row: BronzeRow, byTarget: ReadonlyMap<string, readonly Correction[]>): Prepared {
  const fields: Record<string, string | undefined> = { ...row.payload };
  const correctionIds: string[] = []; const correctedFields: string[] = [];
  for (const c of byTarget.get(row.recordId) ?? []) {
    fields[c.field] = c.value;
    correctionIds.push(c.correctionId);
    if (!correctedFields.includes(c.field)) correctedFields.push(c.field);
  }
  return { row, fields, correctionIds, correctedFields };
}

const present = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const worst = (cs: readonly CheckResult[]): CheckResult => [...cs].sort((a, b) => SEV_RANK[a.severity] - SEV_RANK[b.severity])[0];


/** Deduplicación por clave de negocio (txn): gana la precedencia habitual. Sin la regla, todos sobreviven. */
function splitDuplicates(prepared: readonly Prepared[], enabled: boolean): { survivors: Prepared[]; losers: { p: Prepared; winner: Prepared }[]; dupWinners: Set<string> } {
  const survivors: Prepared[] = []; const losers: { p: Prepared; winner: Prepared }[] = []; const dupWinners = new Set<string>();
  if (!enabled) return { survivors: [...prepared], losers, dupWinners };
  const groups = new Map<string, Prepared[]>();
  for (const p of prepared) {
    const key = (p.fields.txn ?? '').trim();
    if (key === '') { survivors.push(p); continue; }
    const g = groups.get(key);
    if (g) g.push(p); else groups.set(key, [p]);
  }
  for (const g of groups.values()) {
    const sorted = [...g].sort((a, b) => compareByPrecedence(a.row, b.row));
    survivors.push(sorted[0]);
    if (sorted.length > 1) dupWinners.add(sorted[0].row.rowId);
    for (const l of sorted.slice(1)) losers.push({ p: l, winner: sorted[0] });
  }
  survivors.sort((a, b) => (a.row.rowId < b.row.rowId ? -1 : 1));
  return { survivors, losers, dupWinners };
}

const isUnpromotable = (p: Prepared): boolean => parseAmount(p.fields.importe) === null || !(p.fields.txn ?? '').trim() || !(p.fields.cliente ?? '').trim();

/**
 * Deriva los resultados por registro de la base de un APPEND (VB-12) SIN reevaluar reglas: las comprobaciones por registro salen del Silver
 * vigente; los supervivientes y no promovibles, de los valores efectivos de las filas de Bronze ya procesadas.
 */
export function describeBase(baseRows: readonly BronzeRow[], corrections: readonly Correction[], rules: RuleSet, prevChecks: readonly CheckResult[]): SilverBase {
  const byTarget = correctionsByTarget(corrections);
  const prepared = baseRows.map((r) => prepare(r, byTarget));
  const dedupe = rules.rules.some((r) => r.kind === 'dedupe-business-key');
  const { survivors } = splitDuplicates(prepared, dedupe);
  const winnerByKey = new Map<string, BronzeRow>();
  if (dedupe) for (const p of survivors) { const k = (p.fields.txn ?? '').trim(); if (k !== '') winnerByKey.set(k, p.row); }
  return {
    checks: prevChecks.filter((c) => c.recordId !== undefined), survivorIds: survivors.map((p) => p.row.recordId),
    unpromotable: new Set(survivors.filter(isUnpromotable).map((p) => p.row.recordId)), originals: baseRows.length, winnerByKey,
  };
}

/**
 * R4-01b: ¿el delta de un APPEND disputa alguna clave de negocio de la base? Para cada fila del delta cuya clave coincide con la de un ganador de la base
 * (en cualquier categoría), la ejecución desde cero cambiaría la suerte de la base si ese ganador NO llegó a Silver (rechazado o retenido) o si la fila
 * del delta tiene MEJOR precedencia que él (el ganador pasaría a duplicado): `rebuild`. Si la base conserva el ganador y el delta queda como excedente,
 * la fila va a `excess` (rowId): solo ahí rige la excepción deliberada de APPEND, y solo si el excedente termina aceptado en Silver (lo comprueba el llamador).
 */
export function contestOfBase(delta: readonly BronzeRow[], base: SilverBase, inSilver: ReadonlySet<string>, corrections: readonly Correction[]): { rebuild: boolean; excess: readonly string[] } {
  const byTarget = correctionsByTarget(corrections);
  const excess: string[] = [];
  for (const d of delta) {
    const key = (prepare(d, byTarget).fields.txn ?? '').trim();
    const w = key === '' ? undefined : base.winnerByKey.get(key);
    if (!w) continue;
    if (!inSilver.has(w.recordId) || compareByPrecedence(d, w) < 0) return { rebuild: true, excess: [] };
    excess.push(d.rowId);
  }
  return { rebuild: false, excess };
}

/**
 * N1 (VB-13): pares de filas del Silver con la misma clave de negocio (txn) que la deduplicación NO unificó. Se derivan de las filas del Silver
 * acumulado (en orden de llegada), no de los supervivientes de una ejecución: en APPEND la deduplicación solo ve cada lote entregado, así que el
 * Silver (y el Gold que lo consume) conserva el duplicado hasta que una reconstrucción completa o un merge lo deduplique. Cada par es
 * (fila posterior, fila anterior); un grupo de k filas da k(k−1)/2 pares. Vacío si el conjunto de reglas no deduplica por clave de negocio.
 */
export function crossBatchDuplicatesOf(rows: readonly SilverRow[], bronze: readonly BronzeRow[], rules: RuleSet): CrossBatchDuplicate[] {
  const dedupe = rules.rules.find((r) => r.kind === 'dedupe-business-key');
  if (!dedupe) return [];
  const groups = new Map<string, SilverRow[]>();
  for (const r of rows) {
    if (r.txnId === '') continue;
    const g = groups.get(r.txnId);
    if (g) g.push(r); else groups.set(r.txnId, [r]);
  }
  const out: CrossBatchDuplicate[] = [];
  let byRowId: Map<string, BronzeRow> | undefined;
  for (const [txn, g] of groups) {
    if (g.length < 2) continue;
    byRowId ??= new Map(bronze.map((b) => [b.rowId, b] as const));
    const origin = (r: SilverRow): BronzeRow | undefined => byRowId!.get(r.sourceRowIds[0]);
    for (let j = 1; j < g.length; j++) {
      const later = origin(g[j]);
      for (let i = 0; i < j; i++) {
        const earlier = origin(g[i]);
        out.push({
          txn, recordId: g[j].recordId, rowId: later?.rowId ?? g[j].sourceRowIds[0], eventId: later?.eventId ?? '', batchId: later?.batchId ?? '',
          baseRecordId: g[i].recordId, baseRowId: earlier?.rowId ?? g[i].sourceRowIds[0], baseEventId: earlier?.eventId ?? '', baseBatchId: earlier?.batchId ?? '',
          ruleId: dedupe.id, ruleVersion: dedupe.version,
        });
      }
    }
  }
  return out;
}

export function buildSilver(input: SilverInput): SilverBuild {
  const { catalog, rules, contract, policy } = input;
  const ops: DraftOperation[] = [];
  const byTarget = correctionsByTarget(input.corrections);
  const prepared = input.rows.map((r) => prepare(r, byTarget));
  const correctionById = new Map<string, Correction>();
  for (const c of input.corrections) if (!correctionById.has(c.correctionId)) correctionById.set(c.correctionId, c);

  // 1. Correcciones aplicadas como información complementaria vinculada.
  for (const p of prepared) for (const id of p.correctionIds) {
    const c = correctionById.get(id)!;
    ops.push(op({
      kind: 'apply-correction', input: { recordId: p.row.recordId, field: c.field, bronzeValue: p.row.payload[c.field] ?? null }, output: { effectiveValue: c.value },
      result: `Corrección ${id} vinculada`, evidence: `${c.evidence} (autoriza ${c.authorizedBy}); la fila de Bronze ${p.row.rowId} no se modifica`, state: 'applied',
      lineage: { from: [p.row.rowId], to: [id] },
    }));
  }

  // 2. Deduplicación por clave de negocio (si el conjunto de reglas la incluye).
  const dedupe = rules.rules.find((r) => r.kind === 'dedupe-business-key');
  const { survivors, losers, dupWinners } = splitDuplicates(prepared, dedupe !== undefined);
  if (dedupe) {
    for (const { p, winner } of losers) ops.push(op({
      kind: 'dedupe', ruleId: dedupe.id, ruleVersion: dedupe.version, input: { recordId: p.row.recordId, txn: p.fields.txn ?? null, source: p.row.sourceId },
      output: { keptRecordId: winner.row.recordId }, result: 'duplicate-excess',
      evidence: `Clave de negocio ${p.fields.txn}: gana ${winner.row.recordId} (${winner.row.sourceId}); precedencia ecommerce > stores y luego menor recordId`, state: 'held',
      lineage: { from: [p.row.rowId], to: [winner.row.rowId] }, effect: { recordIds: [p.row.recordId], location: 'quarantine', counters: { duplicates: 1 } },
    }));
  }

  // 3. Validación por registro (cada regla produce un CheckResult).
  const recordChecks: CheckResult[] = [];
  const byRecord = new Map<string, CheckResult[]>();
  for (const p of survivors) {
    const cs = rules.rules.map((r) => evaluateRule(r, { recordId: p.row.recordId, fields: p.fields, catalog, correctedFields: p.correctedFields })).filter((c): c is CheckResult => c !== null);
    // R2-04: un importe no interpretable no puede entrar a Silver con NINGÚN conjunto de reglas (ni siquiera uno que no lo valide o que solo lo avise):
    // retención técnica, independiente de las reglas de negocio. Si una regla ya lo incumple con severidad error o bloqueante, esa comprobación basta.
    if (parseAmount(p.fields.importe) === null && !cs.some((c) => isProblem(c) && c.severity !== 'warning')) {
      cs.push({
        checkId: `${TECHNICAL_AMOUNT_RULE}:${p.row.recordId}`, ruleId: TECHNICAL_AMOUNT_RULE, ruleVersion: '1', recordId: p.row.recordId, field: 'importe', observed: p.fields.importe ?? null,
        expected: 'importe interpretable (entero con «.» como separador de miles): retención técnica independiente de las reglas', severity: 'error', status: 'fail',
      });
    }
    recordChecks.push(...cs); byRecord.set(p.row.recordId, cs);
    const bad = cs.filter(isProblem);
    ops.push(op({
      kind: 'validate', input: { recordId: p.row.recordId, importe: p.fields.importe ?? null, fecha: p.fields.fecha ?? null, cliente: p.fields.cliente ?? null },
      output: { failed: bad.map((c) => c.ruleId).join(',') || null }, ruleId: bad.length ? worst(bad).ruleId : undefined, ruleVersion: bad.length ? worst(bad).ruleVersion : undefined,
      result: bad.length ? 'fail' : 'pass', evidence: bad.length ? bad.map((c) => `${c.ruleId}: observado ${c.observed ?? '—'}, esperado ${c.expected} (${c.status})`).join('; ') : `${cs.length} reglas cumplidas`,
      state: bad.length ? 'held' : 'applied', lineage: { from: [p.row.rowId], to: [] }, effect: { recordIds: [p.row.recordId], location: null, counters: {} },
    }));
  }

  // 4. Gate bronze→silver: comprobaciones por registro + condiciones del contrato.
  const catalogRows = catalog ? catalog.rows.length : null;
  const base = input.base;
  const setChecks = evaluateConditions(contract.promotionCondition, contract, { catalogRowCount: catalogRows, originals: (base?.originals ?? 0) + input.rows.length, accepted: 0, rejected: 0, duplicates: 0, held: 0 });
  const unpromotable = new Set([...(base?.unpromotable ?? []), ...survivors.filter(isUnpromotable).map((p) => p.row.recordId)]);
  const gate = decideGate('bronze→silver', policy, [...(base?.checks ?? []), ...recordChecks, ...setChecks], [...(base?.survivorIds ?? []), ...survivors.map((p) => p.row.recordId)], {
    unpromotable, grants: input.grants, expiredGrants: input.expiredGrants, at: input.at,
    // Las devoluciones (importes negativos) están fuera del caso: la regla no-negativo nunca se exceptúa.
    nonExceptableRules: new Set(rules.rules.filter((r) => r.kind === 'non-negative').map((r) => r.id)),
  });

  // 5. Promoción a Silver, cuarentena y retenidos.
  const rows: SilverRow[] = []; const quarantine: QuarantineEntry[] = []; let heldValid = 0;
  const usedEntryIds = new Set<string>();
  const advances = gateAdvances(gate);
  // N5: índices del resultado del gate y del catálogo, en lugar de `includes`, `filter` y `find` por registro.
  const promotedIds = new Set(gate.promoted); const exceptionIds = new Set(gate.exceptions);
  const refsByRecord = new Map<string, Set<string>>();
  for (const c of gate.checks) {
    if (c.recordId === undefined || !c.exceptionRef) continue;
    const g = refsByRecord.get(c.recordId);
    if (g) g.add(c.exceptionRef); else refsByRecord.set(c.recordId, new Set([c.exceptionRef]));
  }
  const customers = catalog ? catalogByCustomer(catalog) : null;
  for (const p of survivors) {
    const id = p.row.recordId;
    const cs = byRecord.get(id) ?? [];
    const bad = cs.filter(isProblem);
    if (advances && promotedIds.has(id)) {
      const cityRaw = customers?.get((p.fields.cliente ?? '').trim())?.cityRaw ?? null;
      const norm = cityRaw === null ? '' : normalizeCity(cityRaw);
      const refs = [...(refsByRecord.get(id) ?? [])];
      const exception = exceptionIds.has(id);
      const row: SilverRow = {
        silverRowId: `S-${p.row.rowId}`, txnId: (p.fields.txn ?? '').trim(), recordId: id, customerId: (p.fields.cliente ?? '').trim(), amountCop: parseAmount(p.fields.importe)!,
        saleDate: p.correctedFields.includes('fecha') ? parseCorrectionDate(p.fields.fecha) : parseStrictDate(p.fields.fecha), city: norm === '' ? UNMATCHED_CITY : norm, cityRaw,
        appliedRules: [...cs.filter((c) => c.status === 'pass').map((c) => c.ruleId), ...(dedupe && dupWinners.has(p.row.rowId) ? [dedupe.id] : [])],
        // Minimización (D.1): email y documento nunca llegan a Silver; el cliente se seudonimiza (simulado). La columna opcional `canal` se propaga (I14).
        customerToken: pseudonymize((p.fields.cliente ?? '').trim()), ...(present(own(p.fields, 'canal')) ? { canal: String(own(p.fields, 'canal')).trim() } : {}),
        correctionIds: p.correctionIds, sourceRowIds: [p.row.rowId], ...(exception ? { exceptionRef: refs.join(',') } : {}),
      };
      rows.push(row);
      ops.push(op({
        kind: 'promote-silver', input: { recordId: id, cityRaw, amountText: p.fields.importe ?? null }, output: { silverRowId: row.silverRowId, amountCop: row.amountCop, saleDate: row.saleDate, city: row.city },
        result: exception ? 'promovido por excepción' : 'aceptado', evidence: exception ? `Excepción autorizada ${row.exceptionRef}: conserva ${bad.map((c) => c.ruleId).join(', ')}` : `Estandarizado: importe ${row.amountCop}, ciudad ${row.city}, fecha ${row.saleDate}`,
        state: 'applied', lineage: { from: [p.row.rowId], to: [row.silverRowId] }, effect: { recordIds: [id], location: 'silver', counters: { accepted: 1 } },
      }));
    } else if (bad.length) {
      const c = worst(bad);
      const entryId = uniqueEntryId(`Q-${id}-${c.ruleId}`, p.row.rowId, usedEntryIds);
      const violations: QuarantineViolation[] = bad.map((b) => ({ ruleId: b.ruleId, ruleVersion: b.ruleVersion, field: b.field ?? '', observed: b.observed, expected: b.expected, severity: b.severity, status: b.status }));
      const reason = c.status === 'insufficient-evidence' ? `Evidencia insuficiente para ${c.ruleId}: no equivale a cumplimiento` : `${c.ruleId}: observado ${c.observed ?? '—'}, esperado ${c.expected}`;
      quarantine.push({
        entryId, recordId: id, rowId: p.row.rowId, sourceId: p.row.sourceId, category: 'rejected', ruleId: c.ruleId, ruleVersion: c.ruleVersion, field: c.field ?? '',
        observed: c.observed, expected: c.expected, severity: c.severity, reason, violations, status: 'open', owner: STEWARD, history: [],
      });
      ops.push(op({
        kind: 'quarantine', ruleId: c.ruleId, ruleVersion: c.ruleVersion, input: { recordId: id, field: c.field ?? null, observed: c.observed }, output: { category: 'rejected' },
        result: 'rejected', evidence: reason, state: 'held', lineage: { from: [p.row.rowId], to: [entryId] }, effect: { recordIds: [id], location: 'quarantine', counters: { rejected: 1 } },
      }));
    } else {
      heldValid++;
      ops.push(op({
        kind: 'promote-silver', input: { recordId: id }, output: { promoted: false }, result: 'retenido', state: 'blocked',
        evidence: `El gate bronze→silver (${gate.decision}) no autorizó la promoción: ${gate.reasons[0] ?? 'sin motivo'}`, lineage: { from: [p.row.rowId], to: [] },
        effect: { recordIds: [id], location: 'held', counters: {} },
      }));
    }
  }
  for (const { p, winner } of losers) quarantine.push({
    entryId: uniqueEntryId(`Q-${p.row.recordId}-${dedupe!.id}`, p.row.rowId, usedEntryIds), recordId: p.row.recordId, rowId: p.row.rowId, sourceId: p.row.sourceId, category: 'duplicate-excess', ruleId: dedupe!.id, ruleVersion: dedupe!.version,
    field: 'txn', observed: p.fields.txn ?? null, expected: 'una fila por clave de negocio', severity: dedupe!.severity,
    reason: `Duplicado excedente de ${winner.row.recordId}: gana ${winner.row.sourceId} y, a igualdad, el menor recordId`,
    violations: [{ ruleId: dedupe!.id, ruleVersion: dedupe!.version, field: 'txn', observed: p.fields.txn ?? null, expected: 'una fila por clave de negocio', severity: dedupe!.severity, status: 'fail' }], duplicateOf: winner.row.recordId, status: 'open', owner: STEWARD, history: [],
  });
  ops.push(op({
    kind: 'gate-decision', input: { gate: gate.gate, policy, candidates: (base?.survivorIds.length ?? 0) + survivors.length }, output: { decision: gate.decision, promoted: gate.promoted.length, held: gate.held.length },
    result: gate.decision, evidence: gate.reasons.join(' | ') || 'Sin incumplimientos', state: gateAdvances(gate) ? 'applied' : 'blocked',
  }));
  return { rows, quarantine, checks: gate.checks, gate, operations: ops, originals: input.rows.length, heldValid };
}

/** Conservación de la entrada de Silver: originales = aceptados + rechazados + duplicados excedentes (+ válidos retenidos por un gate). */
export function conservation(sv: Pick<SilverVersion, 'originals' | 'rows' | 'quarantine' | 'heldValid'>): { originals: number; accepted: number; rejected: number; duplicates: number; held: number; ok: boolean } {
  const rejected = sv.quarantine.filter((q) => q.category === 'rejected').length;
  const duplicates = sv.quarantine.filter((q) => q.category === 'duplicate-excess').length;
  return { originals: sv.originals, accepted: sv.rows.length, rejected, duplicates, held: sv.heldValid, ok: sv.originals === sv.rows.length + rejected + duplicates + sv.heldValid };
}

export const silverTotal = (rows: readonly SilverRow[]): number => rows.reduce((s, r) => s + r.amountCop, 0);

/**
 * Concilia el libro de cuarentena: los incumplimientos se cierran con historial, nunca se borran. `scope` limita qué
 * registros pueden cerrarse (en modo append solo los procesados en esta escritura).
 */
/** R4-10: identificador de entrada único y estable. `Q-<registro>-<regla>`; si ya existe (mismo registro y regla en otra fila de Bronze) se añade la fila de Bronze. */
export function uniqueEntryId(base: string, rowId: string, used: Set<string>): string {
  const id = used.has(base) ? `${base}@${rowId}` : base;
  used.add(id);
  return id;
}

export function reconcileQuarantine(
  ledger: readonly QuarantineEntry[], current: readonly QuarantineEntry[],
  ctx: { runId: string; at: number; corrections: readonly Correction[]; catalogVersion: string | null; scope: ReadonlySet<string>; excepted?: ReadonlyMap<string, string> },
): QuarantineEntry[] {
  const out = new Map(ledger.map((e) => [e.entryId, e]));
  const seenIds: string[] = [];
  let byTarget: Map<string, Correction[]> | undefined;
  const h = (event: string, note: string) => ({ runId: ctx.runId, at: ctx.at, event, note });
  for (const e0 of current) {
    // R4-10: si el libro ya tiene ese id para OTRA fila de Bronze, la entrada nueva toma un id distinto (no se fusionan dos incumplimientos).
    const clash = out.get(e0.entryId);
    const e = clash && clash.rowId !== e0.rowId ? { ...e0, entryId: `${e0.entryId}@${e0.rowId}` } : e0;
    seenIds.push(e.entryId);
    const prev = out.get(e.entryId);
    if (!prev) out.set(e.entryId, { ...e, history: [h('abierto', e.reason)] });
    else if (prev.status === 'resolved' || prev.status === 'excepted') {
      const { exceptionRef: _closed, ...rest } = prev;
      out.set(e.entryId, { ...rest, ...e, status: 'open', history: [...prev.history, h('reabierto', prev.status === 'excepted' ? `${e.reason} (ya no avanza por excepción)` : e.reason)] });
    }
  }
  const currentIds = new Set(seenIds);
  for (const e of ledger) {
    if (e.status === 'resolved' || currentIds.has(e.entryId) || !ctx.scope.has(e.recordId)) continue;
    // R2-05: si el registro AVANZÓ por una excepción autorizada, el incumplimiento sigue vigente: se exceptúa (con el grantId), no se resuelve.
    const ref = ctx.excepted?.get(e.recordId);
    if (ref !== undefined) {
      if (e.status === 'excepted' && e.exceptionRef === ref) continue;
      out.set(e.entryId, { ...e, status: 'excepted', exceptionRef: ref, history: [...e.history, h('exceptuado', `Promovido por excepción ${ref}: el incumplimiento de ${e.ruleId} sigue vigente (conserva el fail original); no se resuelve`)] });
      continue;
    }
    byTarget ??= correctionsByTarget(ctx.corrections);
    const cors = (byTarget.get(e.recordId) ?? []).map((c) => c.correctionId);
    const note = cors.length ? `Corregido por ${cors.join(', ')} (información complementaria vinculada; la fila de Bronze no cambia)` : `Ya no incumple con la nueva evidencia (catálogo ${ctx.catalogVersion ?? '—'})`;
    out.set(e.entryId, { ...e, status: 'resolved', history: [...e.history, h('resuelto', note)] });
  }
  return [...out.values()];
}
