import { CATALOG_V1_RECORDS, CATALOG_V2_RECORDS, COR_001, SALES_V1, SALE_R09 } from './scenario';
import type { PromotionPolicy, SourceRecord } from './types';

/**
 * Oráculo independiente. Reimplementa parseo, fecha, reglas, deduplicación, política y agregación DESDE LAS CADENAS DE
 * ORIGEN con bucles simples. Importa únicamente `types` (solo tipos) y `scenario` (solo datos): ningún archivo del motor.
 * Una prueba comprueba esta restricción leyendo el código fuente.
 */

export interface OracleInput {
  readonly sales: readonly SourceRecord[];
  /** Filas del catálogo; vacío = sin evidencia. */
  readonly catalog: readonly { readonly customerId: string; readonly cityRaw: string }[];
  readonly corrections: readonly { readonly targetRecordId: string; readonly field: string; readonly value: string }[];
  readonly policy: PromotionPolicy;
  /** Concesiones de excepción del gate bronze→silver (recordId ausente = condición de conjunto). */
  readonly grants?: readonly { readonly grantId: string; readonly ruleId: string; readonly recordId?: string }[];
  /** `rules-v2`: importe mínimo de negocio (inclusive). Ausente = `rules-v1` (sin mínimo). Los negativos no se evalúan aquí. */
  readonly minAmount?: number;
}
export interface OracleOutput {
  readonly decision: 'authorized' | 'partial' | 'blocked' | 'review-required';
  readonly accepted: readonly string[];
  readonly rejected: readonly string[];
  readonly duplicates: readonly string[];
  readonly byCity: Readonly<Record<string, { n: number; total: number }>>;
  readonly published: boolean;
  readonly transactions: number | null;
  readonly total: number | null;
  readonly average: number | null;
}

/** Importe: elimina los puntos de miles carácter a carácter y exige grupos de tres dígitos. */
function amountOf(text: string | undefined): number | null {
  if (text === undefined) return null;
  let t = text.trim();
  let sign = 1;
  if (t.startsWith('-')) { sign = -1; t = t.slice(1); }
  if (t === '') return null;
  const parts = t.split('.');
  if (parts.some((p) => p === '' || !/^[0-9]+$/.test(p))) return null;
  if (parts.length > 1 && (parts[0].length > 3 || parts.slice(1).some((p) => p.length !== 3))) return null;
  return sign * Number(parts.join(''));
}

/** Fecha existente según el calendario de JavaScript (ida y vuelta por UTC). */
function realDate(y: number, m: number, d: number): boolean {
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}
function dateOk(text: string | undefined, corrected: boolean): boolean {
  if (text === undefined) return false;
  const dmy = text.trim().split('/');
  if (dmy.length === 3 && /^\d\d$/.test(dmy[0]) && /^\d\d$/.test(dmy[1]) && /^\d{4}$/.test(dmy[2])) return realDate(Number(dmy[2]), Number(dmy[1]), Number(dmy[0]));
  const iso = text.trim().split('-');
  if (corrected && iso.length === 3 && /^\d{4}$/.test(iso[0]) && /^\d\d$/.test(iso[1]) && /^\d\d$/.test(iso[2])) return realDate(Number(iso[0]), Number(iso[1]), Number(iso[2]));
  return false;
}

function cityOf(raw: string): string {
  return raw.trim().toLowerCase().replace(/(^|\s)(\S)/g, (_m, sp: string, ch: string) => sp + ch.toUpperCase());
}

interface Eff { rec: SourceRecord; idx: number; f: Record<string, string | undefined>; corrected: string[] }

/** Identidad del payload: pares ordenados por clave. */
const payloadText = (p: Readonly<Record<string, string>>): string => JSON.stringify(Object.keys(p).sort().map((k) => [k, p[k]]));

export function reference(input: OracleInput): OracleOutput {
  // 0. N3: una fila cuyo recordId ya apareció (antes) con OTRO payload es un rechazo técnico de la ingestión: no entra al conjunto. Gana la original;
  // una repetición con el mismo payload sigue siendo una fila más (la deduplicación por clave de negocio decide).
  const firstSeen = new Map<string, string>();
  const sales = input.sales.filter((rec) => {
    const text = payloadText(rec.payload);
    const prior = firstSeen.get(rec.recordId);
    if (prior === undefined) { firstSeen.set(rec.recordId, text); return true; }
    return prior === text;
  });
  // 1. Valores efectivos (información complementaria, sin tocar el origen).
  const eff: Eff[] = sales.map((rec, idx) => {
    const f: Record<string, string | undefined> = { ...rec.payload };
    const corrected: string[] = [];
    for (const c of input.corrections) if (c.targetRecordId === rec.recordId) { f[c.field] = c.value; corrected.push(c.field); }
    return { rec, idx, f, corrected };
  });
  // 2. Deduplicación por txn: ecommerce > resto, menor recordId, orden de llegada.
  const better = (a: Eff, b: Eff): boolean => {
    const ra = a.rec.sourceId === 'ecommerce' ? 0 : a.rec.sourceId === 'stores' ? 1 : 2;
    const rb = b.rec.sourceId === 'ecommerce' ? 0 : b.rec.sourceId === 'stores' ? 1 : 2;
    if (ra !== rb) return ra < rb;
    if (a.rec.recordId !== b.rec.recordId) return a.rec.recordId < b.rec.recordId;
    return a.idx < b.idx;
  };
  const survivors: Eff[] = []; const duplicates: string[] = [];
  const best = new Map<string, Eff>();
  for (const e of eff) {
    const key = (e.f.txn ?? '').trim();
    if (key === '') { survivors.push(e); continue; }
    const cur = best.get(key);
    if (!cur) best.set(key, e);
    else if (better(e, cur)) { duplicates.push(cur.rec.recordId); best.set(key, e); } else duplicates.push(e.rec.recordId);
  }
  survivors.push(...best.values());
  survivors.sort((a, b) => a.idx - b.idx);

  // 3. Incumplimientos por registro (identificados por el id de la regla que los detecta).
  const noEvidence = input.catalog.length === 0;
  const issues = new Map<number, string[]>();
  const unpromotable = new Set<number>();
  for (const e of survivors) {
    const list: string[] = [];
    const amount = amountOf(e.f.importe);
    if (['txn', 'cliente', 'importe', 'fecha'].some((k) => (e.f[k] ?? '').trim() === '')) list.push('R-OBLIGATORIOS');
    if (e.f.importe !== undefined && e.f.importe.trim() !== '') {
      if (amount === null) list.push('R-IMPORTE-FORMATO'); else if (amount < 0) list.push('R-IMPORTE-NO-NEGATIVO');
    }
    if (input.minAmount !== undefined && amount !== null && amount >= 0 && amount < input.minAmount) list.push('R-IMPORTE-MINIMO');
    if ((e.f.fecha ?? '').trim() !== '' && !dateOk(e.f.fecha, e.corrected.includes('fecha'))) list.push('R-FECHA-ESTRICTA');
    const cli = (e.f.cliente ?? '').trim();
    const row = input.catalog.find((c) => c.customerId === cli);
    if (cli !== '') {
      if (noEvidence) list.push('R-REFERENCIAL-CLIENTE', 'R-CIUDAD-NORMALIZADA'); // sin evidencia: referencia y ciudad no verificables
      else if (!row) list.push('R-REFERENCIAL-CLIENTE');
      else if (cityOf(row.cityRaw) === '') list.push('R-CIUDAD-NORMALIZADA');
    }
    issues.set(e.idx, list);
    if (amount === null || (e.f.txn ?? '').trim() === '' || cli === '') unpromotable.add(e.idx);
  }

  // 4. Política.
  const ids = survivors.map((e) => e.idx);
  const isBlocking = (r: string) => r === 'R-REFERENCIAL-CLIENTE';
  const hasBlockingRecord = ids.some((i) => issues.get(i)!.some(isBlocking));
  const grants = input.grants ?? [];
  const granted = (recordId: string, rule: string) => rule !== 'R-IMPORTE-NO-NEGATIVO' && grants.some((g) => g.recordId === recordId && g.ruleId === rule);
  const setGranted = grants.some((g) => g.recordId === undefined && g.ruleId === 'BS-CATALOGO');
  const exceptedIdx = new Set<number>();
  if (input.policy === 'authorized-exception') {
    for (const e of survivors) {
      const list = issues.get(e.idx)!;
      if (list.length > 0 && !unpromotable.has(e.idx) && list.every((r) => granted(e.rec.recordId, r))) exceptedIdx.add(e.idx);
    }
  }
  let decision: OracleOutput['decision'];
  let promoted: number[];
  if (noEvidence && !(input.policy === 'authorized-exception' && setGranted)) {
    decision = input.policy === 'require-review' ? 'review-required' : 'blocked'; promoted = [];
  } else if ((input.policy === 'block-all' || input.policy === 'require-review') && hasBlockingRecord) {
    decision = input.policy === 'require-review' ? 'review-required' : 'blocked'; promoted = [];
  } else {
    // reject-affected, allow-warnings (sin avisos de registro en estas reglas) y authorized-exception sin concesión coinciden.
    promoted = ids.filter((i) => issues.get(i)!.length === 0 || exceptedIdx.has(i));
    decision = promoted.length === ids.length ? 'authorized' : promoted.length === 0 && ids.length > 0 ? 'blocked' : 'partial';
  }
  const accepted = survivors.filter((e) => promoted.includes(e.idx));
  const rejected = survivors.filter((e) => !promoted.includes(e.idx) && issues.get(e.idx)!.length > 0).map((e) => e.rec.recordId);

  // 5. Agregación por ciudad.
  const byCity: Record<string, { n: number; total: number }> = {};
  for (const e of accepted) {
    const row = input.catalog.find((c) => c.customerId === (e.f.cliente ?? '').trim());
    const c = row && cityOf(row.cityRaw) !== '' ? cityOf(row.cityRaw) : 'Sin correspondencia';
    byCity[c] = { n: (byCity[c]?.n ?? 0) + 1, total: (byCity[c]?.total ?? 0) + (amountOf(e.f.importe) ?? 0) };
  }
  const published = accepted.length >= 1 && (decision === 'authorized' || decision === 'partial');
  let n = 0; let total = 0;
  for (const v of Object.values(byCity)) { n += v.n; total += v.total; }
  return {
    decision, accepted: accepted.map((e) => e.rec.recordId), rejected, duplicates, byCity: published ? byCity : {}, published,
    transactions: published ? n : null, total: published ? total : null, average: published ? total / n : null,
  };
}

const catalogRows = (records: readonly SourceRecord[]) => records.map((r) => ({ customerId: r.payload.customerId, cityRaw: r.payload.cityRaw }));
const cor = { targetRecordId: COR_001.targetRecordId, field: COR_001.field, value: COR_001.value };

/** Oráculo de v1, v2 y v3 a partir de las cadenas de origen. */
export function referenceScenario(version: 'v1' | 'v2' | 'v3', policy: PromotionPolicy = 'reject-affected', grants: OracleInput['grants'] = [], rules: 'rules-v1' | 'rules-v2' = 'rules-v1'): OracleOutput {
  return reference({
    sales: version === 'v3' ? [...SALES_V1, SALE_R09] : SALES_V1,
    catalog: catalogRows(version === 'v1' ? CATALOG_V1_RECORDS : CATALOG_V2_RECORDS),
    corrections: version === 'v1' ? [] : [cor], policy, grants, ...(rules === 'rules-v2' ? { minAmount: 50_000 } : {}),
  });
}
