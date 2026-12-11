/**
 * Auditoría encadenada (B5, §5.4, §8: I6, I7, I8, I17). Cada registro lleva `prevHash` y `hash = fingerprintOf(prev + canonical(registro))`:
 * alterar un registro rompe la cadena (`verifyChain`). `pepSeq` lo numera cada PEP por su cuenta, de modo que un registro perdido
 * en silencio deja un hueco visible (`pepSeqGaps`).
 *
 * Ningún registro guarda literales: la forma de la solicitud se escribe con el redactor de B2 (`literalClass`: `literal:str`) y
 * nunca con el valor ni su hash.
 *
 * Este módulo es puro salvo el constructor mutable `createAuditLog`, que usa `runScenario` internamente y entrega registros
 * congelados.
 */
import type { Outcome } from './contract';
import { createRedactor } from './enforce/redact';
import { canonicalStringify } from './util/canonical';
import { deepFreeze } from './util/freeze';
import { fingerprintOf } from './util/hash';
import type { AccessLogEntry, AuditRecord, ColumnRef, PepId, Predicate, Request, RequestId } from './types';

/** Hash previo del primer registro. */
export const GENESIS_HASH = '00000000000000';

/** Campos que el llamador aporta; `seq`, `pepSeq`, `prevHash` y `hash` los pone la cadena. */
export type AuditDraft = Omit<AuditRecord, 'seq' | 'pepSeq' | 'prevHash' | 'hash'>;

/** Quita las claves `undefined`: los campos opcionales se omiten (la serialización canónica no admite `undefined`). */
function clean<T extends object>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}

/** Huella de un registro: `hash(prev + canonical(registro sin hash))`. */
export function hashRecord(prevHash: string, record: Omit<AuditRecord, 'hash'>): string {
  return fingerprintOf(prevHash + canonicalStringify(record));
}

// ── Forma de la solicitud sin literales ──────────────────────────────────────────────────────────────────────────────────

const ref = (c: ColumnRef): string => `${c.asset}.${c.column}`;

/**
 * Forma de la solicitud con los literales sustituidos por su clase (§5.4). Todo texto pasa por el redactor de B2: ni los valores
 * de los predicados ni los identificadores de titular llegan a la auditoría.
 */
export function requestShapeOf(req: Request): string {
  const R = createRedactor();
  const pred = (p: Predicate): string => `${ref(p.col)} ${p.op} ${R.literal(p.value)}`;
  let text: string;
  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export': {
      const s = req.shape;
      text = [
        `${req.operation} ${s.source.join('+')}`,
        `proj=${s.projection === 'all' ? '*' : s.projection.map(ref).join(',')}`,
        s.predicates.length > 0 ? `where=${s.predicates.map(pred).join(' and ')}` : '',
        s.join ? `join=${ref(s.join.left)}=${ref(s.join.right)}` : '',
        s.sort && s.sort.length > 0 ? `sort=${s.sort.map(ref).join(',')}` : '',
        s.aggregate ? `agg=${s.aggregate.groupBy.map(ref).join(',')}|${s.aggregate.measures.map((m) => `${m.fn}(${m.col ? ref(m.col) : '*'})`).join(',')}` : '',
        req.derivedFrom !== undefined ? 'derived=literal:str' : '',
      ]
        .filter((x) => x !== '')
        .join(' ');
      break;
    }
    case 'catalog-view':
      text = `catalog-view ${req.asset}`;
      break;
    case 'publish':
      text = `publish ${req.from}(${req.columns.join(',')}) -> ${req.to}`;
      break;
    case 'delete':
      text = `delete titular=${R.literal(req.dataSubject)} ${req.assets.join(',')}`;
      break;
    case 'grant-approve':
      text = `grant-approve ${req.target.kind} ${req.target.draft.id}`;
      break;
    default:
      text = 'desconocida';
  }
  return R.line(text);
}

// ── Cadena ────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ChainVerification {
  readonly ok: boolean;
  readonly length: number;
  /** Primer índice cuyo registro no encaja (hash, enlace o `seq`). */
  readonly brokenAt?: number;
  readonly reason?: 'seq' | 'prevHash' | 'hash';
}

/** Registros que createAuditLog selló con su hash (objetos congelados a fondo: no cambian). */
const sealed = new WeakSet<object>();

/** Recorre la cadena y comprueba `seq`, el enlace con el registro previo y el hash de cada registro. */
export function verifyChain(records: readonly AuditRecord[]): ChainVerification {
  let prev = GENESIS_HASH;
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    if (r.seq !== i) return { ok: false, length: records.length, brokenAt: i, reason: 'seq' };
    if (r.prevHash !== prev) return { ok: false, length: records.length, brokenAt: i, reason: 'prevHash' };
    // Un registro que ppend selló (congelado a fondo) ya tiene hash = hashRecord(prevHash, cuerpo) y no puede haber cambiado: se
    // comprobó arriba que su prevHash es el previo. Cualquier otro objeto (una copia alterada) se recalcula como siempre.
    if (sealed.has(r)) {
      prev = r.hash;
      continue;
    }
    const { hash, ...rest } = r;
    let expected: string;
    try {
      expected = hashRecord(prev, rest);
    } catch {
      return { ok: false, length: records.length, brokenAt: i, reason: 'hash' };
    }
    if (hash !== expected) return { ok: false, length: records.length, brokenAt: i, reason: 'hash' };
    prev = r.hash;
  }
  return { ok: true, length: records.length };
}

export interface PepSeqGap {
  readonly pep: PepId;
  /** Valores de `pepSeq` que faltan entre el primero y el último observado, en orden. */
  readonly missing: readonly number[];
}

/** Huecos de `pepSeq` por PEP: cada PEP numera sus registros desde 1 y un valor ausente es un registro perdido. */
export function pepSeqGaps(records: readonly AuditRecord[]): readonly PepSeqGap[] {
  const seen = new Map<PepId, Set<number>>();
  for (const r of records) {
    const set = seen.get(r.pep) ?? new Set<number>();
    set.add(r.pepSeq);
    seen.set(r.pep, set);
  }
  const out: PepSeqGap[] = [];
  for (const [pep, set] of [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const max = Math.max(...set);
    const missing: number[] = [];
    for (let n = 1; n <= max; n++) if (!set.has(n)) missing.push(n);
    if (missing.length > 0) out.push({ pep, missing });
  }
  return deepFreeze(out);
}

/**
 * `pepSeq` es monótono por PEP en el orden de la cadena. Los registros reprocesados (recuperación del incidente 10) llegan tarde
 * con su `pepSeq` original: se excluyen y se verifica aparte que ocupan los huecos.
 */
export function pepSeqMonotone(records: readonly AuditRecord[], reprocessed: readonly number[] = []): boolean {
  const skip = new Set(reprocessed);
  const last = new Map<PepId, number>();
  for (const r of records) {
    if (skip.has(r.seq)) continue;
    const prev = last.get(r.pep) ?? 0;
    if (r.pepSeq <= prev) return false;
    last.set(r.pep, r.pepSeq);
  }
  return true;
}

// ── Registro mutable (uso interno de runScenario) ─────────────────────────────────────────────────────────────────────

export interface AuditLog {
  /** Añade un registro a la cadena y devuelve su `seq`. */
  write(draft: AuditDraft): AuditRecord;
  /** Incidente 10: el PEP consume un `pepSeq` pero el registro no llega a la cadena. Devuelve ese `pepSeq`. */
  drop(draft: AuditDraft, tag: string): number;
  /** Recuperación del incidente 10: reprocesa lo perdido, en su orden original, y devuelve los `seq` nuevos por etiqueta. */
  reprocess(): ReadonlyMap<string, number>;
  readonly records: readonly AuditRecord[];
  readonly reprocessed: readonly number[];
  readonly pending: number;
}

export function createAuditLog(): AuditLog {
  const records: AuditRecord[] = [];
  const reprocessed: number[] = [];
  const spool: { draft: AuditDraft; pepSeq: number; tag: string }[] = [];
  const counters = new Map<PepId, number>();
  const next = (pep: PepId): number => {
    const n = (counters.get(pep) ?? 0) + 1;
    counters.set(pep, n);
    return n;
  };
  const append = (draft: AuditDraft, pepSeq: number): AuditRecord => {
    const prevHash = records.length === 0 ? GENESIS_HASH : records[records.length - 1].hash;
    const body = clean({ ...draft, seq: records.length, pepSeq, prevHash });
    const record = deepFreeze({ ...body, hash: hashRecord(prevHash, body) });
    sealed.add(record);
    records.push(record);
    return record;
  };
  return {
    write: (draft) => append(draft, next(draft.pep)),
    drop(draft, tag) {
      const pepSeq = next(draft.pep);
      spool.push({ draft, pepSeq, tag });
      return pepSeq;
    },
    reprocess() {
      const out = new Map<string, number>();
      for (const s of spool.splice(0)) {
        const r = append(s.draft, s.pepSeq);
        reprocessed.push(r.seq);
        out.set(s.tag, r.seq);
      }
      return out;
    },
    get records() {
      return records;
    },
    get reprocessed() {
      return reprocessed;
    },
    get pending() {
      return spool.length;
    },
  };
}

// ── Conciliación (I17) ───────────────────────────────────────────────────────────────────────────────────────────────────

export type FindingKind =
  /** Acceso sin registro `decision` propio: el PEP no consultó al PDP, usó una decisión en caché o perdió el registro. */
  | 'no-decision'
  /** El registro dice DENY y el PEP entregó. */
  | 'delivered-after-deny'
  /** Recalculada por un PDP sano, la solicitud es DENY y el PEP entregó. */
  | 'recomputed-deny';

export interface ReconciliationFinding {
  readonly kind: FindingKind;
  readonly pep: PepId;
  readonly t: number;
  readonly requestId: RequestId;
  /** Registro de auditoría que respaldaba la entrega (la decisión en caché), si lo había. */
  readonly auditSeq?: number;
}

/**
 * Conciliación de los accesos de los PEP con la auditoría (I17): detecta todo acceso sin decisión y toda entrega que un PDP sano
 * (`truth`, el resultado recalculado por solicitud) denegaría o que el propio registro denegó.
 */
export function reconcile(records: readonly AuditRecord[], accessLog: readonly AccessLogEntry[], truth: Readonly<Record<RequestId, Outcome>>): readonly ReconciliationFinding[] {
  const decisionOf = new Map<RequestId, AuditRecord>();
  for (const r of records) if (r.kind === 'decision') decisionOf.set(r.requestId, r);
  const out: ReconciliationFinding[] = [];
  for (const a of accessLog) {
    const rec = decisionOf.get(a.requestId);
    const base = { pep: a.pep, t: a.t, requestId: a.requestId, ...(a.auditSeq !== undefined ? { auditSeq: a.auditSeq } : {}) };
    if (!rec) out.push({ kind: 'no-decision', ...base });
    else if (a.delivered && rec.outcome === 'DENY') out.push({ kind: 'delivered-after-deny', ...base });
    if (a.delivered && truth[a.requestId] === 'DENY' && !(rec && rec.outcome === 'DENY')) out.push({ kind: 'recomputed-deny', ...base });
  }
  return deepFreeze(out);
}
