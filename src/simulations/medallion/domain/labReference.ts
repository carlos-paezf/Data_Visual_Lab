/**
 * Referencia independiente del laboratorio (capítulo 16).
 *
 * Reimplementa, con bucles simples y desde las CADENAS DE ORIGEN, lo que el motor hace con los datos del laboratorio: la
 * ingestión (idempotencia y entregas fallidas), el parseo del importe y de la fecha, las reglas, la deduplicación por clave de
 * negocio, la política de promoción, la escritura merge o append entre lotes, los gates silver→gold y gold→consumo, la
 * cobertura de fuentes, la publicación y la agregación por ciudad.
 *
 * No importa NADA: ni el motor ni sus tipos (los tipos de entrada son estructurales). Una prueba lo comprueba leyendo el
 * código fuente. Devuelve cifras (totales, válidas, rechazadas, duplicados, totales por ciudad y el resultado de cada ejecución)
 * que las pruebas comparan con las del motor.
 */

export type RefPolicy = 'reject-affected' | 'allow-warnings' | 'block-all' | 'require-review';
export type RefDecision = 'authorized' | 'partial' | 'blocked' | 'review-required';
export type RefOutcome = 'published' | 'blocked' | 'review-required' | 'failed';

export interface RefRecord { readonly recordId: string; readonly sourceId: string; readonly payload: Readonly<Record<string, string>> }
export interface RefDelivery { readonly eventId: string; readonly sourceId: string; readonly dataset: string; readonly records: readonly RefRecord[]; readonly failure?: string }
/** Fallos que el plan activa en una ejecución (el orden de evaluación lo fija la referencia: normalizar, escribir Silver, publicar). */
export interface RefFail { readonly normalize?: boolean; readonly silverWrite?: boolean; readonly publish?: boolean }
export interface RefRun { readonly kind: 'initial' | 'incremental' | 'reprocess' | 'retry'; readonly deliveries: readonly RefDelivery[]; readonly fail?: RefFail }
export interface RefConfig {
  readonly policy: RefPolicy;
  readonly idempotent: boolean;
  readonly writeMode: 'merge' | 'append';
  /** Importe mínimo de la regla de negocio (rules-v2); `null` = sin regla de importe mínimo. */
  readonly minAmount: number | null;
  readonly minRows: number;
  readonly maxRejectRate: number;
  /** `true` = la tasa de rechazo es una condición bloqueante del gate silver→gold. */
  readonly rejectRateBlocking: boolean;
  readonly minCoverage: number;
  readonly minSourceCoverage: number;
  /** `true` = una publicación incompleta puede reemplazar a una completa. */
  readonly confirmPartial: boolean;
}

export interface RefPublished {
  readonly transactions: number | null;
  readonly total: number | null;
  readonly byCity: Readonly<Record<string, { readonly n: number; readonly total: number }>>;
  readonly complete: boolean;
  readonly quality: 'ok' | 'warnings';
}
export interface RefRunFacts {
  readonly outcome: RefOutcome;
  /** Decisión del gate bronze→silver de la ejecución; `null` si la ejecución falló antes de escribir Silver. */
  readonly gate: RefDecision | null;
  readonly originals: number | null;
  readonly accepted: number | null;
  readonly rejected: number | null;
  readonly duplicates: number | null;
  readonly held: number | null;
}
export interface RefFacts {
  readonly runs: readonly RefRunFacts[];
  readonly last: RefRunFacts;
  /** Publicación vigente al terminar (`null` = nunca se publicó). */
  readonly published: RefPublished | null;
  readonly ingest: { readonly deliveries: number; readonly persisted: number; readonly duplicateDeliveries: number; readonly failed: number; readonly receivedRecords: number; readonly salesRows: number };
}

// ---------------------------------------------------------------------------------------------------------------
// Primitivas propias: importe, fecha y ciudad
// ---------------------------------------------------------------------------------------------------------------

const digits = (s: string): boolean => {
  if (s.length === 0) return false;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c < 48 || c > 57) return false; }
  return true;
};

/** Importe con «.» como separador de miles: grupos de tres dígitos tras un primer grupo de uno a tres; sin puntos, solo dígitos. */
export function refAmount(text: string | undefined): number | null {
  if (text === undefined) return null;
  let t = text.trim();
  let negative = false;
  if (t.charAt(0) === '-') { negative = true; t = t.slice(1); }
  const groups = t.split('.');
  for (const g of groups) if (!digits(g)) return null;
  if (groups.length > 1) {
    if (groups[0].length > 3) return null;
    for (let i = 1; i < groups.length; i++) if (groups[i].length !== 3) return null;
  }
  const n = Number(groups.join(''));
  if (!Number.isSafeInteger(n)) return null;
  return negative ? -n : n;
}

/** Fecha dd/mm/aaaa existente en el calendario gregoriano (años 1900 a 2999). */
export function refDateOk(text: string | undefined): boolean {
  if (text === undefined) return false;
  const parts = text.trim().split('/');
  if (parts.length !== 3 || parts[0].length !== 2 || parts[1].length !== 2 || parts[2].length !== 4) return false;
  if (!digits(parts[0]) || !digits(parts[1]) || !digits(parts[2])) return false;
  const d = Number(parts[0]); const m = Number(parts[1]); const y = Number(parts[2]);
  if (y < 1900 || y > 2999 || m < 1 || m > 12 || d < 1) return false;
  let last = 31;
  if (m === 4 || m === 6 || m === 9 || m === 11) last = 30;
  else if (m === 2) last = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28;
  return d <= last;
}

/** Ciudad estandarizada: sin espacios en los extremos, en minúsculas y con la inicial de cada palabra en mayúscula. */
export function refCity(raw: string): string {
  const s = raw.trim().toLowerCase();
  let out = '';
  let startOfWord = true;
  for (const ch of s) {
    const space = ch.trim() === '';
    out += startOfWord && !space ? ch.toUpperCase() : ch;
    startOfWord = space;
  }
  return out;
}

/** Identidad del payload de un registro: pares ordenados por clave (N3: mismo recordId con otro payload = conflicto). */
const payloadText = (p: Readonly<Record<string, string>>): string => JSON.stringify(Object.keys(p).sort().map((k) => [k, p[k]]));
const blank = (v: string | undefined): boolean => v === undefined || v.trim() === '';
const fieldOf = (rec: RefRecord, name: string): string | undefined => (Object.prototype.hasOwnProperty.call(rec.payload, name) ? rec.payload[name] : undefined);
const sourceRank = (s: string): number => (s === 'ecommerce' ? 0 : s === 'stores' ? 1 : 9);

// ---------------------------------------------------------------------------------------------------------------
// Perfil de los datos generados (conteos efectivos)
// ---------------------------------------------------------------------------------------------------------------

export interface RefProfile {
  /** Registros de ventas distintos entregados (cada evento cuenta una vez, aunque se reenvíe). */
  readonly records: number;
  readonly events: number;
  /** Reenvíos de un evento ya entregado. */
  readonly redeliveries: number;
  readonly bySource: Readonly<Record<string, number>>;
  /** Registros con algún campo obligatorio vacío. */
  readonly nulls: number;
  readonly negatives: number;
  readonly badDates: number;
  /** Registros cuyo cliente no está en el primer catálogo entregado. */
  readonly unknownCustomers: number;
  /** Filas que repiten la clave de negocio de otra: Σ (tamaño del grupo − 1). */
  readonly businessDuplicates: number;
}

/** Mide los datos tal como se entregan, sin consultar cómo se generaron. El primer catálogo (`bronze.clientes_raw`) fija los clientes conocidos. */
export function refProfile(deliveries: readonly RefDelivery[]): RefProfile {
  const known = new Set<string>();
  const firstCatalog = deliveries.find((d) => d.dataset === 'bronze.clientes_raw');
  if (firstCatalog) for (const r of firstCatalog.records) known.add((fieldOf(r, 'customerId') ?? '').trim());
  const seen = new Set<string>();
  const bySource: Record<string, number> = {};
  const txnCount = new Map<string, number>();
  let records = 0; let events = 0; let redeliveries = 0; let nulls = 0; let negatives = 0; let badDates = 0; let unknownCustomers = 0;
  for (const d of deliveries) {
    if (d.dataset !== 'bronze.ventas_raw') continue;
    if (seen.has(d.eventId)) { redeliveries++; continue; }
    seen.add(d.eventId); events++;
    for (const r of d.records) {
      records++;
      bySource[r.sourceId] = (bySource[r.sourceId] ?? 0) + 1;
      const cliente = fieldOf(r, 'cliente') ?? fieldOf(r, 'client_id');
      const txn = fieldOf(r, 'txn'); const importe = fieldOf(r, 'importe'); const fecha = fieldOf(r, 'fecha');
      if (blank(txn) || blank(cliente) || blank(importe) || blank(fecha)) nulls++;
      const amount = blank(importe) ? null : refAmount(importe);
      if (amount !== null && amount < 0) negatives++;
      if (!blank(fecha) && !refDateOk(fecha)) badDates++;
      if (!blank(cliente) && known.size > 0 && !known.has((cliente ?? '').trim())) unknownCustomers++;
      if (!blank(txn)) txnCount.set((txn ?? '').trim(), (txnCount.get((txn ?? '').trim()) ?? 0) + 1);
    }
  }
  let businessDuplicates = 0;
  for (const n of txnCount.values()) if (n > 1) businessDuplicates += n - 1;
  return { records, events, redeliveries, bySource, nulls, negatives, badDates, unknownCustomers, businessDuplicates };
}

// ---------------------------------------------------------------------------------------------------------------
// Silver: reglas, deduplicación y gate bronze→silver
// ---------------------------------------------------------------------------------------------------------------

interface Row { readonly no: number; readonly rec: RefRecord }
interface Surv { readonly row: Row; readonly issues: readonly string[]; readonly amount: number | null; readonly city: string }
interface SilverState {
  readonly writeMode: 'merge' | 'append';
  readonly advances: boolean;
  readonly decision: RefDecision;
  readonly catalog: string | null;
  /** Filas de ventas de Bronze ya procesadas. */
  readonly processed: number;
  readonly originals: number;
  readonly accepted: readonly Surv[];
  readonly rejected: number;
  readonly duplicates: number;
  readonly held: number;
  readonly survivors: readonly Surv[];
}
interface Catalog { readonly version: string; readonly cities: ReadonlyMap<string, string> }

const REFERENCIAL = 'R-REFERENCIAL-CLIENTE';

function evaluate(row: Row, catalog: Catalog | null, minAmount: number | null): Surv {
  const rec = row.rec;
  const txn = fieldOf(rec, 'txn'); const cliente = fieldOf(rec, 'cliente'); const importe = fieldOf(rec, 'importe'); const fecha = fieldOf(rec, 'fecha');
  const amount = refAmount(importe);
  const issues: string[] = [];
  if (blank(txn) || blank(cliente) || blank(importe) || blank(fecha)) issues.push('R-OBLIGATORIOS');
  if (!blank(importe) && amount === null) issues.push('R-IMPORTE-FORMATO');
  if (amount !== null && amount < 0) issues.push('R-IMPORTE-NO-NEGATIVO');
  if (minAmount !== null && amount !== null && amount >= 0 && amount < minAmount) issues.push('R-IMPORTE-MINIMO');
  if (!blank(fecha) && !refDateOk(fecha)) issues.push('R-FECHA-ESTRICTA');
  let city = '';
  if (!blank(cliente)) {
    const id = (cliente ?? '').trim();
    const evidence = catalog !== null && catalog.cities.size > 0;
    if (!evidence) issues.push(REFERENCIAL, 'R-CIUDAD-NORMALIZADA');
    else if (!catalog.cities.has(id)) issues.push(REFERENCIAL);
    else {
      city = refCity(catalog.cities.get(id) ?? '');
      if (city === '') issues.push('R-CIUDAD-NORMALIZADA');
    }
  }
  return { row, issues, amount, city: city === '' ? 'Sin correspondencia' : city };
}

/** Deduplica por clave de negocio (gana ecommerce, después stores y, a igualdad, el menor recordId y la fila más antigua) y evalúa a los supervivientes. */
function build(rows: readonly Row[], catalog: Catalog | null, minAmount: number | null): { survivors: Surv[]; duplicates: number } {
  const groups = new Map<string, Row[]>();
  const keep: Row[] = [];
  for (const r of rows) {
    const key = (fieldOf(r.rec, 'txn') ?? '').trim();
    if (key === '') { keep.push(r); continue; }
    const g = groups.get(key);
    if (g) g.push(r); else groups.set(key, [r]);
  }
  let duplicates = 0;
  for (const g of groups.values()) {
    let best = g[0];
    for (let i = 1; i < g.length; i++) {
      const c = g[i];
      const rc = sourceRank(c.rec.sourceId); const rb = sourceRank(best.rec.sourceId);
      const better = rc !== rb ? rc < rb : c.rec.recordId !== best.rec.recordId ? c.rec.recordId < best.rec.recordId : c.no < best.no;
      if (better) best = c;
    }
    keep.push(best);
    duplicates += g.length - 1;
  }
  keep.sort((a, b) => a.no - b.no);
  return { survivors: keep.map((r) => evaluate(r, catalog, minAmount)), duplicates };
}

/** Gate bronze→silver sobre el conjunto de supervivientes. `promoted[i]` es el destino del superviviente i. */
function decide(policy: RefPolicy, survivors: readonly Surv[], catalogOk: boolean): { decision: RefDecision; promoted: boolean[] } {
  const strict = policy === 'block-all' || policy === 'require-review';
  const blockedLabel: RefDecision = policy === 'require-review' ? 'review-required' : 'blocked';
  const none = survivors.map(() => false);
  if (!catalogOk) return { decision: blockedLabel, promoted: none };
  if (strict && survivors.some((s) => s.issues.includes(REFERENCIAL))) return { decision: blockedLabel, promoted: none };
  const promoted = survivors.map((s) => s.issues.length === 0);
  const held = promoted.filter((p) => !p).length;
  const count = promoted.length - held;
  return { decision: held === 0 ? 'authorized' : count === 0 ? 'blocked' : 'partial', promoted };
}
const advances = (d: RefDecision): boolean => d === 'authorized' || d === 'partial';

function tally(survivors: readonly Surv[], promoted: readonly boolean[], advance: boolean): { accepted: Surv[]; rejected: number; held: number } {
  const accepted: Surv[] = []; let rejected = 0; let held = 0;
  survivors.forEach((s, i) => {
    if (advance && promoted[i]) accepted.push(s);
    else if (s.issues.length > 0) rejected++;
    else held++;
  });
  return { accepted, rejected, held };
}

function computeSilver(sales: readonly Row[], prev: SilverState | null, kind: RefRun['kind'], catalog: Catalog | null, cfg: RefConfig): SilverState {
  const catalogOk = catalog !== null && catalog.cities.size > 0;
  const minAmount = cfg.minAmount;
  // R4-01 / R4-01b: si el delta disputa una clave de negocio ya conocida en la base (en cualquier categoría), se reconstruye cuando la ejecución desde cero
  // cambiaría la suerte de la base: el ganador de la base NO llegó a Silver, o una fila del delta tiene mejor precedencia que él. Si la base conserva el
  // ganador y el delta queda como excedente rige la excepción deliberada de APPEND, y solo si el excedente termina aceptado (se comprueba tras el gate).
  const keyOf = (r: Row): string => (fieldOf(r.rec, 'txn') ?? '').trim();
  const precedes = (c: Row, w: Row): boolean => { const rc = sourceRank(c.rec.sourceId); const rw = sourceRank(w.rec.sourceId); return rc !== rw ? rc < rw : c.rec.recordId !== w.rec.recordId ? c.rec.recordId < w.rec.recordId : c.no < w.no; };
  let contested = false; const excess = new Set<number>();
  if (prev !== null) {
    const inSilver = new Set(prev.accepted.map((a) => a.row.no));
    const winner = new Map<string, Row>();
    for (const r of sales.slice(0, prev.processed)) { const k = keyOf(r); if (k === '') continue; const w = winner.get(k); if (!w || precedes(r, w)) winner.set(k, r); }
    for (const d of sales.slice(prev.processed)) {
      const w = winner.get(keyOf(d));
      if (!w) continue;
      if (!inSilver.has(w.no) || precedes(d, w)) { contested = true; break; }
      excess.add(d.no);
    }
  }
  const legit = cfg.writeMode === 'append' && (kind === 'incremental' || kind === 'retry') && prev !== null && prev.writeMode === 'append' && prev.advances
    && prev.catalog === (catalog?.version ?? null) && !contested;
  if (legit && prev) {
    const delta = sales.slice(prev.processed);
    const b = build(delta, catalog, minAmount);
    const all = [...prev.survivors, ...b.survivors];
    const g = decide(cfg.policy, all, catalogOk);
    const t = advances(g.decision) ? tally(b.survivors, g.promoted.slice(prev.survivors.length), true) : null;
    const survivorNos = new Set(b.survivors.map((x) => x.row.no));
    const landed = t === null ? new Set<number>() : new Set([...t.accepted.map((a) => a.row.no), ...delta.filter((r) => !survivorNos.has(r.no)).map((r) => r.no)]);
    // Misma comprobación que el motor: el conjunto acumulado no puede cambiar la suerte de ningún registro de la base.
    const accNos = new Set(prev.accepted.map((a) => a.row.no));
    const baseStable = prev.survivors.every((sv, i) => g.promoted[i] === accNos.has(sv.row.no));
    if (t !== null && baseStable && [...excess].every((no) => landed.has(no))) {
      return {
        writeMode: 'append', advances: true, decision: g.decision, catalog: catalog?.version ?? null, processed: sales.length, originals: prev.originals + delta.length,
        accepted: [...prev.accepted, ...t.accepted], rejected: prev.rejected + t.rejected, duplicates: prev.duplicates + b.duplicates, held: prev.held + t.held, survivors: all,
      };
    }
  }
  const b = build(sales, catalog, minAmount);
  const g = decide(cfg.policy, b.survivors, catalogOk);
  const adv = advances(g.decision);
  const t = tally(b.survivors, g.promoted, adv);
  return {
    writeMode: cfg.writeMode, advances: adv, decision: g.decision, catalog: catalog?.version ?? null, processed: sales.length, originals: sales.length,
    accepted: t.accepted, rejected: t.rejected, duplicates: b.duplicates, held: t.held, survivors: b.survivors,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Ejecución completa
// ---------------------------------------------------------------------------------------------------------------

const SALES = 'bronze.ventas_raw';
const CRM = 'bronze.clientes_raw';
const SALES_REQUIRED = ['txn', 'cliente', 'importe', 'fecha'];
const CRM_REQUIRED = ['customerId', 'cityRaw', 'catalogVersion'];

/**
 * `rejected`: la ingestión rechazó todas las filas por `record-id-conflict`. `rows`: filas que de hecho se persistieron.
 * D2: una fuente cuenta como entregada solo si alguna de sus filas persiste; si todas se rechazan (o la entrega llega vacía) es ausencia de evidencia.
 */
interface Receipt { readonly eventId: string; readonly sourceId: string; readonly dataset: string; readonly outcome: 'persisted' | 'duplicate' | 'failed' | 'rejected'; readonly rows: number }

export function labReference(runs: readonly RefRun[], cfg: RefConfig): RefFacts {
  const sales: Row[] = [];
  const catalogs: Catalog[] = [];
  const receipts: Receipt[] = [];
  const persisted = new Set<string>();
  const delivered = new Set<string>();
  // R2-01: las fuentes de ventas esperadas son las que el experimento declara (todas las que entregan ventas en alguna ejecución), no solo las ya vistas.
  const declared = new Set<string>();
  for (const run of runs) for (const d of run.deliveries) if (d.dataset === SALES) declared.add(d.sourceId);
  const salesPayloads = new Map<string, string>(); const crmPayloads = new Map<string, string>();
  let prev: SilverState | null = null;
  let pointer: RefPublished | null = null;
  let receivedRecords = 0;
  const facts: RefRunFacts[] = [];

  for (const run of runs) {
    // 1. Ingestión.
    for (const d of run.deliveries) {
      if (d.dataset === SALES) receivedRecords += d.records.length;
      const note = (outcome: Receipt['outcome'], rows = 0) => receipts.push({ eventId: d.eventId, sourceId: d.sourceId, dataset: d.dataset, outcome, rows });
      if (d.failure) { note('failed'); continue; }
      if (cfg.idempotent && persisted.has(d.eventId)) { note('duplicate'); continue; }
      const required = d.dataset === SALES ? SALES_REQUIRED : d.dataset === CRM ? CRM_REQUIRED : null;
      if (required === null) { note('failed'); continue; }
      const incomplete = d.records.some((r) => required.some((f) => !Object.prototype.hasOwnProperty.call(r.payload, f)));
      if (incomplete) { note('failed'); continue; }
      // N3 / D3-b: una fila cuyo recordId ya existe (en este dataset) con OTRO payload es un rechazo técnico: no entra; si todas se rechazan, la entrega falla.
      const seen = d.dataset === SALES ? salesPayloads : crmPayloads;
      const fresh: RefRecord[] = [];
      for (const r of d.records) {
        // D3-b: una fila de otra fuente que la de su entrega es un rechazo técnico: no entra ni acredita la recepción.
        if (r.sourceId !== d.sourceId) continue;
        const text = payloadText(r.payload);
        const prior = seen.get(r.recordId);
        if (prior === undefined) seen.set(r.recordId, text);
        else if (prior !== text) continue;
        fresh.push(r);
      }
      if (fresh.length === 0 && d.records.length > 0) { note('rejected'); continue; }
      note('persisted', fresh.length); persisted.add(d.eventId); if (fresh.length > 0) delivered.add(d.eventId);
      if (d.dataset === SALES) for (const r of fresh) sales.push({ no: sales.length + 1, rec: r });
      else {
        const versions = [...new Set(fresh.map((r) => fieldOf(r, 'catalogVersion') ?? ''))];
        for (const v of versions) {
          if (catalogs.some((c) => c.version === v)) continue;
          const cities = new Map<string, string>();
          for (const r of fresh) if ((fieldOf(r, 'catalogVersion') ?? '') === v) cities.set(fieldOf(r, 'customerId') ?? '', fieldOf(r, 'cityRaw') ?? '');
          catalogs.push({ version: v, cities });
        }
      }
    }
    const catalog = catalogs.length > 0 ? catalogs[catalogs.length - 1] : null;
    const fail = run.fail ?? {};
    const failed = (gate: RefDecision | null): RefRunFacts => ({ outcome: 'failed', gate, originals: null, accepted: null, rejected: null, duplicates: null, held: null });

    // 2. Silver (I10: error técnico antes de calcular).
    if (fail.normalize) { facts.push(failed(null)); continue; }
    const reuse = prev !== null && sales.length === prev.processed && prev.catalog === (catalog?.version ?? null);
    let silver: SilverState;
    if (reuse && prev) silver = prev;
    else {
      silver = computeSilver(sales, prev, run.kind, catalog, cfg);
      if (fail.silverWrite) { facts.push(failed(null)); continue; }
      prev = silver;
    }
    const numbers = (outcome: RefOutcome): RefRunFacts => (outcome === 'published'
      ? { outcome, gate: silver.decision, originals: silver.originals, accepted: silver.accepted.length, rejected: silver.rejected, duplicates: silver.duplicates, held: silver.held }
      : { outcome, gate: silver.decision, originals: null, accepted: null, rejected: null, duplicates: null, held: null });
    const blocked = (d: RefDecision): RefRunFacts => numbers(d === 'review-required' ? 'review-required' : 'blocked');

    if (!silver.advances) { facts.push(blocked(silver.decision)); continue; }

    // 3. Gate silver→gold.
    const strict = cfg.policy === 'block-all' || cfg.policy === 'require-review';
    const blockedLabel: RefDecision = cfg.policy === 'require-review' ? 'review-required' : 'blocked';
    const accepted = silver.accepted.length;
    let setBlocked = accepted < cfg.minRows;
    if (cfg.rejectRateBlocking) setBlocked = setBlocked || silver.originals === 0 || silver.rejected / silver.originals > cfg.maxRejectRate;
    if (setBlocked) { facts.push(blocked(blockedLabel)); continue; }

    // 4. Cobertura de fuentes y gate gold→consumo.
    const salesReceipts = receipts.filter((r) => r.dataset === SALES);
    const expected = [...declared];
    const inconclusive = (r: Receipt) => r.outcome === 'rejected' || (r.outcome === 'persisted' && r.rows === 0);
    const missing = expected.filter((src) => !salesReceipts.some((r) => r.sourceId === src && r.rows > 0)
      || salesReceipts.some((r) => r.sourceId === src && !delivered.has(r.eventId) && !inconclusive(r)));
    const sourceCoverage = expected.length === 0 ? 1 : (expected.length - missing.length) / expected.length;
    const complete = missing.length === 0;
    if (strict && sourceCoverage < cfg.minSourceCoverage) { facts.push(blocked(blockedLabel)); continue; }
    const coverageWarn = silver.originals === 0 || accepted / silver.originals < cfg.minCoverage;
    // R2-03: el rótulo de calidad recoge los avisos de los tres gates; aquí, la tasa de rechazo sobre el umbral (aviso de silver→gold), la cobertura y las fuentes.
    const rejectWarn = silver.originals === 0 || silver.rejected / silver.originals > cfg.maxRejectRate;
    const quality: 'ok' | 'warnings' = coverageWarn || rejectWarn || sourceCoverage < cfg.minSourceCoverage ? 'warnings' : 'ok';

    // 5. Una publicación incompleta no reemplaza a una completa sin confirmación.
    if (!complete && pointer !== null && pointer.complete && !cfg.confirmPartial) { facts.push(blocked('review-required')); continue; }
    if (fail.publish) { facts.push(failed(silver.decision)); continue; }

    // 6. Agregación por ciudad y publicación.
    const byCity: Record<string, { n: number; total: number }> = Object.create(null); // R4-09
    let n = 0; let total = 0;
    for (const s of silver.accepted) {
      const cell = byCity[s.city] ?? (byCity[s.city] = { n: 0, total: 0 });
      cell.n++; cell.total += s.amount ?? 0; n++; total += s.amount ?? 0;
    }
    pointer = { transactions: n > 0 ? n : null, total: n > 0 ? total : null, byCity, complete, quality };
    facts.push(numbers('published'));
  }

  const salesReceipts = receipts.filter((r) => r.dataset === SALES);
  return {
    runs: facts, last: facts[facts.length - 1], published: pointer,
    ingest: {
      deliveries: salesReceipts.length, persisted: salesReceipts.filter((r) => r.outcome === 'persisted').length, duplicateDeliveries: salesReceipts.filter((r) => r.outcome === 'duplicate').length,
      failed: salesReceipts.filter((r) => r.outcome === 'failed' || r.outcome === 'rejected').length, receivedRecords, salesRows: sales.length,
    },
  };
}
