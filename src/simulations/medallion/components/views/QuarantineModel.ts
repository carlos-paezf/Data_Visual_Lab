import { variantsOf } from '../../content/chapters';
import type { BronzeRow, Metric, Operation, QuarantineEntry, QuarantineHistory, SilverRow } from '../../domain/types';
import { runVariant, type MedRun } from '../../state/scenario';
import type { MedView } from '../../state/view';

/**
 * Modelo de la vista de cuarentena. El libro de cuarentena sale de `state.quarantine` (con su historial) y se reconstruye en la
 * posición actual de la reproducción: una entrada aparece cuando se aplica la operación que la abre y se cierra cuando se
 * aplica la que acepta el registro. Bronze nunca se modifica: las remediaciones agregan evidencia versionada y reprocesan.
 */

export interface LedgerEntry {
  readonly entry: QuarantineEntry;
  /** Estado en este instante (puede ser «abierta» antes de la operación que la cierra). */
  readonly status: 'open' | 'resolved' | 'excepted';
  readonly history: readonly QuarantineHistory[];
  readonly bronze: BronzeRow | undefined;
}

const touches = (o: Operation, recordId: string): boolean => o.effect.recordIds.includes(recordId);

export function ledgerAt(view: MedView): LedgerEntry[] {
  const run = view.mr.run;
  const applied = run.operations.slice(0, view.position);
  const out: LedgerEntry[] = [];
  for (const entry of view.mr.state.quarantine) {
    const openedHere = entry.history[0]?.runId === run.runId;
    if (openedHere && !applied.some((o) => (o.kind === 'quarantine' || o.kind === 'dedupe') && touches(o, entry.recordId))) continue;
    const closing = entry.history.find((h) => h.event === 'resuelto');
    const closedHere = closing?.runId === run.runId;
    const accepted = applied.some((o) => o.kind === 'promote-silver' && o.state === 'applied' && touches(o, entry.recordId));
    // R2-05: «exceptuada» = el registro avanzó por una excepción y el incumplimiento sigue vigente; no es una resolución.
    const status: 'open' | 'resolved' | 'excepted' = entry.status === 'excepted' ? (accepted || !openedHere ? 'excepted' : 'open') : entry.status === 'resolved' && (!closedHere || accepted) ? 'resolved' : 'open';
    const history = entry.history.filter((h) => h.event !== 'resuelto' || status === 'resolved');
    out.push({ entry, status, history, bronze: view.mr.state.bronze.find((b) => b.rowId === entry.rowId) });
  }
  return out.sort((a, b) => a.entry.recordId.localeCompare(b.entry.recordId));
}

/** Filas de Silver de la ejecución que avanzaron por una excepción autorizada y ya se promovieron en este instante. */
export function exceptionRowsAt(view: MedView): readonly SilverRow[] {
  const run = view.mr.run;
  if (run.silverVersion === null) return [];
  const sv = view.mr.state.silverVersions.find((s) => s.version === run.silverVersion);
  const applied = run.operations.slice(0, view.position);
  return (sv?.rows ?? []).filter((r) => r.exceptionRef && applied.some((o) => o.kind === 'promote-silver' && o.state === 'applied' && touches(o, r.recordId)));
}

export const CATEGORY_LABEL = { rejected: 'rechazado', 'duplicate-excess': 'duplicado excedente' } as const;
export const STATUS_LABEL = { open: 'abierta', resolved: 'resuelta', excepted: 'exceptuada' } as const;
/** Texto de estado de una entrada: las exceptuadas nombran la concesión y conservan visible el incumplimiento. */
export const statusText = (l: LedgerEntry): string => (l.status === 'excepted' ? `exceptuada por ${l.entry.exceptionRef ?? 'una concesión'} (el incumplimiento sigue vigente)` : STATUS_LABEL[l.status]);
export const SEVERITY_LABEL = { blocking: 'bloqueante', error: 'error', warning: 'aviso' } as const;
export const SEVERITY_GLYPH = { blocking: '⛔', error: '✕', warning: '△' } as const;

const SHORT: Readonly<Record<string, string>> = {
  'R-IMPORTE-NO-NEGATIVO': 'importe no negativo', 'R-FECHA-ESTRICTA': 'fecha estricta', 'R-REFERENCIAL-CLIENTE': 'referencial de cliente', 'R-DEDUP-TXN': 'duplicado por transacción',
  'R-IMPORTE-FORMATO': 'formato del importe', 'R-OBLIGATORIOS': 'obligatorios', 'R-CIUDAD-NORMALIZADA': 'ciudad normalizada', 'R-IMPORTE-MINIMO': 'importe mínimo',
};
/** Bajo el candado la regla se nombra por su significado, no por su identificador. */
export const ruleLabel = (id: string, locked: boolean): string => (locked ? (Object.hasOwn(SHORT, id) ? SHORT[id] : 'regla') : id);

export const QUALITY_LABEL: Readonly<Record<string, string>> = { ok: 'sin observaciones', warnings: 'con avisos', 'with-exceptions': 'con excepciones', blocked: 'bloqueada', failed: 'fallida' };
export const PUBLICATION_LABEL: Readonly<Record<string, string>> = {
  computed: 'calculada', candidate: 'candidata', published: 'publicada', blocked: 'bloqueada', failed: 'fallida', superseded: 'superada',
};

const PRODUCT = 'ventas_por_ciudad';

export interface VariantCompare {
  readonly id: string;
  readonly label: string;
  /** Registros que esta variante promueve a Silver y la carga inicial no promovió. */
  readonly recovered: readonly string[];
  readonly open: number;
  readonly resolved: number;
  readonly goldTotal: Metric;
  readonly quality: string | null;
  /** Cada fila de Bronze de la carga inicial sigue presente y con el mismo payload. */
  readonly bronzeIntact: boolean;
  readonly bronzeRows: number;
}

/** Comparativa derivada del motor: una fila por variante del capítulo (no se escribe ninguna cifra a mano). */
export function compareVariants(view: MedView): VariantCompare[] {
  const variants = variantsOf(view.chapter);
  const baseRun = runVariant(variants[0]);
  const silverIds = (mr: MedRun): Set<string> => {
    const v = mr.run.silverVersion;
    return new Set((mr.state.silverVersions.find((s) => s.version === v)?.rows ?? []).map((r) => r.recordId));
  };
  const baseIds = silverIds(baseRun);
  return variants.map((v): VariantCompare => {
    const mr = runVariant(v);
    const ids = [...silverIds(mr)].filter((id) => !baseIds.has(id)).sort();
    const now = new Map(mr.state.bronze.map((b) => [b.rowId, JSON.stringify(b.payload)] as const));
    const pv = mr.state.goldVersions.find((g) => g.productId === PRODUCT && g.version === mr.run.goldVersions.ventas_por_ciudad);
    return {
      id: v.id, label: v.label, recovered: ids, open: mr.state.quarantine.filter((e) => e.status === 'open').length, resolved: mr.state.quarantine.filter((e) => e.status === 'resolved').length,
      goldTotal: mr.metrics.goldTotal, quality: pv ? pv.qualityStatus : null,
      bronzeIntact: baseRun.state.bronze.every((b) => now.get(b.rowId) === JSON.stringify(b.payload)), bronzeRows: mr.state.bronze.length,
    };
  });
}

export interface VersionsInfo {
  readonly bronze: readonly { readonly version: number; readonly rows: number }[];
  readonly catalogs: readonly string[];
  readonly corrections: readonly { readonly id: string; readonly target: string; readonly field: string }[];
  readonly silver: readonly { readonly version: number; readonly rows: number; readonly catalog: string | null; readonly rules: string; readonly current: boolean }[];
  readonly gold: readonly { readonly version: number; readonly publication: string; readonly quality: string; readonly total: number | null; readonly published: boolean }[];
}

/** Versiones que dejó la variante: Bronze solo crece, y cada reproceso produce nuevas versiones de Silver y de Gold. */
export function versionsOf(view: MedView): VersionsInfo {
  const st = view.mr.state;
  const lastSilver = Math.max(0, ...st.silverVersions.map((s) => s.version));
  return {
    bronze: st.bronzeVersions.map((b) => ({ version: b.version, rows: b.rowCount })),
    catalogs: st.catalogs.map((c) => c.version),
    corrections: st.corrections.map((c) => ({ id: c.correctionId, target: c.targetRecordId, field: c.field })),
    silver: st.silverVersions.map((s) => ({ version: s.version, rows: s.rows.length, catalog: s.catalogVersion, rules: s.rulesVersion, current: s.version === lastSilver })),
    gold: st.goldVersions.filter((g) => g.productId === PRODUCT).map((g) => ({
      version: g.version, publication: g.publication, quality: g.qualityStatus, total: g.summary ? g.summary.total : null, published: st.published[PRODUCT] === g.version,
    })),
  };
}

/** Acciones de remediación que respalda el motor (cada una es una variante del capítulo) y las que son registros de flujo de trabajo. */
export type RemediationKind = 'correction' | 'catalog' | 'exception' | 'source-request' | 'exclude';
export const ENGINE_ACTIONS: Readonly<Record<'correction' | 'catalog' | 'exception', string>> = { correction: 'correccion', catalog: 'catalogo', exception: 'excepcion' };

/** Qué remediaciones del motor corresponden a un registro de la cuarentena (decisión del escenario). */
export function actionsFor(recordId: string, category: QuarantineEntry['category']): readonly RemediationKind[] {
  if (category === 'duplicate-excess') return [];
  if (recordId === 'R06') return ['correction', 'exception', 'source-request', 'exclude'];
  if (recordId === 'R07') return ['catalog', 'source-request', 'exclude'];
  return ['source-request', 'exclude'];
}
