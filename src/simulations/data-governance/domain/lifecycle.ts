/**
 * Ciclo de vida de los datos de un titular (B4, §5.6, A.3, A.13, I9, incidentes 7 y 8).
 *
 * Estados: `activo → baja → retenido → suprimido`, más `conservado` mientras una unidad espera por una conservación
 * justificada. El estado guarda las TABLAS vigentes, las conservaciones, las bajas y las UNIDADES de supresión; los
 * `LifecycleRecord` (por activo y titular) y la cuarentena se derivan de las unidades tras cada operación.
 *
 * Todas las funciones son puras: devuelven un estado nuevo, congelado, y los `LifecycleEvent` que la auditoría `lifecycle`
 * (I6) registrará. Aquí no se decide nada sobre permisos: `applyDeletion` aplica las `units` que B1 ya resolvió.
 *
 * Decisión de diseño — efecto de una unidad ejecutada (§5.6, A.13):
 * - `contacto`: pone `null` en `nombre`, `documento` y `correo` y CONSERVA la fila. Razón: el esquema y los tipos de las
 *   columnas no cambian (un contrato de datos sigue verificable) y el resto del titular, que puede estar diferido, sigue
 *   existiendo hasta que su unidad `resto` se ejecute.
 * - `resto` y `fila`: eliminan la fila del titular.
 */
import { deepFreeze, freezeAssembled, isSettled } from './util/freeze';
import { matchesAny } from './ids';
import { CONTACT_COLUMNS, HOLDS, RETENTION } from './data/scenario';
import type { Asset, AssetId, AssetPattern, ColumnId, DataSubjectId, Decision, DeletionUnit, HoldId, LegalHold, LifecycleAction, LifecycleCause, LifecycleEvent, LifecycleRecord, RequestId, RetentionRule, Row, Table, UnitKind } from './types';

// ── Tipos ────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** `programada`: planificada y aún sin ejecutar ni diferir (estado transitorio); `diferida`: espera una conservación. */
export type UnitStatus = 'programada' | 'diferida' | 'ejecutada';
export type UnitOrigin = 'solicitud' | 'retencion';

export interface UnitRecord {
  /** `asset:dataSubject:kind`, p. ej. `silver.ventas:C05:fila`. */
  readonly key: string;
  readonly asset: AssetId;
  readonly dataSubject: DataSubjectId;
  readonly kind: UnitKind;
  readonly columns: readonly ColumnId[] | 'row';
  readonly status: UnitStatus;
  readonly origin: UnitOrigin;
  /** Tick del último cambio de estado de la unidad. */
  readonly since: number;
  /** Conservación que difiere la unidad (razón de la espera). */
  readonly holdId?: HoldId;
  readonly requestId?: RequestId;
  readonly executedAt?: number;
}

export interface SubjectExit {
  readonly dataSubject: DataSubjectId;
  readonly t: number;
}

export interface LifecycleState {
  /** Tablas vigentes: lo que queda tras las supresiones ejecutadas. */
  readonly tables: readonly Table[];
  readonly assets: readonly Asset[];
  readonly holds: readonly LegalHold[];
  readonly retention: readonly RetentionRule[];
  readonly exits: readonly SubjectExit[];
  readonly units: readonly UnitRecord[];
  /** Un registro por activo con `dataSubjectColumn` y titular, en el orden del catálogo. */
  readonly records: readonly LifecycleRecord[];
  /** Titulares con alguna supresión pendiente (A.3), en el orden de los registros. */
  readonly quarantined: readonly DataSubjectId[];
}

/** Estos tipos viven en 	ypes.ts (propuesta de contrato aceptada en B5); se re-exportan aquí. */
export type { LifecycleAction, LifecycleCause, LifecycleEvent, UnitKind };

export interface LifecycleResult {
  readonly state: LifecycleState;
  readonly events: readonly LifecycleEvent[];
  /** Motivo cuando la operación no se aplicó (titular o conservación desconocidos, repetidos…). Nunca se lanza. */
  readonly rejected?: string;
}

export interface LifecycleConfig {
  readonly holds?: readonly LegalHold[];
  readonly retention?: readonly RetentionRule[];
}

export type Contradiction =
  /** `suprimido ∧ conservado`: la unidad se ejecutó mientras una conservación la cubría (incidente 8). */
  | { readonly kind: 'suppressed-and-held'; readonly unit: string; readonly asset: AssetId; readonly dataSubject: DataSubjectId; readonly holdId: HoldId; readonly executedAt: number }
  /** Supresión no ejecutada que no está `diferida` (I9). */
  | { readonly kind: 'unexecuted-not-deferred'; readonly unit: string; readonly status: UnitStatus }
  /** Unidad `diferida` sin razón válida: sin `holdId` o con una conservación inexistente (I9). */
  | { readonly kind: 'deferred-without-reason'; readonly unit: string };

export interface OverdueEntry {
  readonly asset: AssetId;
  readonly dataSubject: DataSubjectId;
  readonly ruleId: string;
  readonly exitAt: number;
  readonly dueAt: number;
  readonly overdueBy: number;
}

// ── Utilidades locales ───────────────────────────────────────────────────────────────────────────────────────────────

/** Quita las claves `undefined` (los campos opcionales se omiten, nunca valen `undefined`: ver `util/canonical`). */
function clean<T extends object>(o: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out as T;
}

const isContact = (c: ColumnId): boolean => CONTACT_COLUMNS.includes(c);

/**
 * Tipo de una unidad de supresión (A.13): `row` es `fila`; una lista de columnas de contacto es `contacto`; cualquier otra
 * lista es `resto`. Helper LOCAL: B1 escribe el suyo y el integrador comprueba que coinciden.
 */
export function unitKind(u: Pick<DeletionUnit, 'columns'>): UnitKind {
  if (u.columns === 'row') return 'fila';
  return u.columns.length > 0 && u.columns.every(isContact) ? 'contacto' : 'resto';
}

/** Notación `asset:C05:contacto|resto|fila` de la matriz (M14). */
export function unitKey(u: Pick<DeletionUnit, 'asset' | 'dataSubject' | 'columns'>): string {
  return `${u.asset}:${u.dataSubject}:${unitKind(u)}`;
}

/** Una conservación está en vigor en `t` si `from ≤ t` y todavía no se levantó (`t < liftedAt`). */
export function holdInForce(h: LegalHold, t: number): boolean {
  return h.from <= t && (h.liftedAt === undefined || t < h.liftedAt);
}

/** Activo de clientes (con columnas de contacto) frente a activo de ventas (solo fila). */
const hasContact = (a: Asset): boolean => a.columns.some((c) => isContact(c.id));

/**
 * Conservaciones en vigor en `t` que impiden ejecutar la unidad (A.13). `contacto` nunca se frena; `fila` lo frena una
 * conservación que cubre el activo y al titular; `resto` lo frena cualquier conservación en vigor sobre el titular, porque
 * los agregados de las ventas retenidas dependen de él.
 */
function blockers(holds: readonly LegalHold[], u: Pick<UnitRecord, 'kind' | 'asset' | 'dataSubject'>, t: number): readonly LegalHold[] {
  if (u.kind === 'contacto') return [];
  return holds.filter((h) => holdInForce(h, t) && h.dataSubjects.includes(u.dataSubject) && (u.kind === 'resto' || matchesAny(h.assets, u.asset)));
}

function execute(tables: readonly Table[], assets: readonly Asset[], u: Pick<UnitRecord, 'asset' | 'dataSubject' | 'kind' | 'columns'>): readonly Table[] {
  const col = assets.find((a) => a.id === u.asset)?.dataSubjectColumn;
  if (!col) return tables;
  return tables.map((tb) => {
    if (tb.asset !== u.asset) return tb;
    if (u.kind === 'contacto' && u.columns !== 'row') {
      const cols = u.columns;
      const rows = tb.rows.map((r): Row => {
        if (r[col] !== u.dataSubject) return r;
        const next: Record<string, Row[string]> = { ...r };
        for (const c of cols) if (c in next) next[c] = null;
        return next;
      });
      return { asset: tb.asset, rows };
    }
    return { asset: tb.asset, rows: tb.rows.filter((r) => r[col] !== u.dataSubject) };
  });
}

/** Mismo contenido y mismas claves en el mismo orden (por eso reutilizar el objeto anterior no cambia ninguna serialización). */
function sameRecord(a: LifecycleRecord, b: LifecycleRecord): boolean {
  if (a.asset !== b.asset || a.dataSubject !== b.dataSubject || a.state !== b.state || a.since !== b.since || a.quarantined !== b.quarantined || a.holdId !== b.holdId) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i]);
}

/** Recalcula los registros y la cuarentena a partir de las unidades. `t` fecha los cambios de estado. */
function settle(s: Omit<LifecycleState, 'records' | 'quarantined'> & { records: readonly LifecycleRecord[] }, t: number): LifecycleState {
  const pending = new Set(s.units.filter((u) => u.status !== 'ejecutada').map((u) => u.dataSubject));
  const exited = new Set(s.exits.map((e) => e.dataSubject));
  // Unidades por (activo, titular), en el orden de `units` (antes se filtraban todas por cada registro: O(registros × unidades)).
  const unitsOf = new Map<AssetId, Map<DataSubjectId, UnitRecord[]>>();
  for (const u of s.units) {
    let bySubject = unitsOf.get(u.asset);
    if (!bySubject) {
      bySubject = new Map();
      unitsOf.set(u.asset, bySubject);
    }
    const list = bySubject.get(u.dataSubject);
    if (list) list.push(u);
    else bySubject.set(u.dataSubject, [u]);
  }
  const noUnits: UnitRecord[] = [];
  const withUnits = new Set<DataSubjectId>(); // titulares con alguna unidad
  for (const u of s.units) withUnits.add(u.dataSubject);
  let changed = false;
  const fresh: LifecycleRecord[] = [];
  const mapped = s.records.map((r): LifecycleRecord => {
    // Sin ninguna unidad del titular, ni estado conservado, ni cuarentena que quitar: el registro no cambia (el caso de casi todos).
    if (!withUnits.has(r.dataSubject) && r.state !== 'conservado' && !r.quarantined && !('holdId' in r)) return r;
    const us = unitsOf.get(r.asset)?.get(r.dataSubject) ?? noUnits;
    const quarantined = pending.has(r.dataSubject);
    // Sin unidades y sin estado `conservado`, el registro solo cambia si cambia su cuarentena: el caso común (miles de registros).
    if (us === noUnits && r.state !== 'conservado' && r.quarantined === quarantined && !('holdId' in r)) return r;
    const deferred = us.find((u) => u.status === 'diferida');
    let next: LifecycleRecord;
    if (deferred) {
      const same = r.state === 'conservado' && r.holdId === deferred.holdId;
      next = clean({ asset: r.asset, dataSubject: r.dataSubject, state: 'conservado' as const, since: same ? r.since : t, quarantined, holdId: deferred.holdId });
    } else {
      const done = us.filter((u) => u.status === 'ejecutada' && u.kind !== 'contacto');
      if (done.length > 0) {
        const at = Math.max(...done.map((u) => u.executedAt ?? t));
        next = { asset: r.asset, dataSubject: r.dataSubject, state: 'suprimido', since: r.state === 'suprimido' ? r.since : at, quarantined };
      } else {
        const state = r.state === 'conservado' ? (exited.has(r.dataSubject) ? 'baja' : 'activo') : r.state;
        next = { asset: r.asset, dataSubject: r.dataSubject, state, since: r.state === state ? r.since : t, quarantined };
      }
    }
    // Un registro sin cambios se reutiliza (ya está congelado): el contenido y el orden de las claves son los mismos.
    if (sameRecord(r, next)) return r;
    changed = true;
    fresh.push(next);
    return next;
  });
  // Si ningún registro cambió se conserva el mismo arreglo (ya congelado): la congelación no vuelve a recorrerlo.
  // Con cambios, solo los registros nuevos se congelan: los demás vienen de un arreglo que ya estaba congelado a fondo.
  const records = changed ? (isSettled(s.records) ? freezeAssembled(mapped, fresh) : mapped) : s.records;
  const quarantined: DataSubjectId[] = [];
  const quarantinedSeen = new Set<DataSubjectId>();
  for (const r of records) {
    if (r.quarantined && !quarantinedSeen.has(r.dataSubject)) {
      quarantinedSeen.add(r.dataSubject);
      quarantined.push(r.dataSubject);
    }
  }
  return deepFreeze({ ...s, records, quarantined });
}

const finish = (state: LifecycleState, events: readonly LifecycleEvent[], rejected?: string): LifecycleResult => deepFreeze(rejected === undefined ? { state, events } : { state, events, rejected });

// ── Estado inicial ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Todos los titulares de los activos con `dataSubjectColumn`, en estado `activo`. Las conservaciones y la retención
 * son las del escenario (H-01, RET-CLIENTES) salvo que `config` las sustituya.
 */
export function initialLifecycle(tables: readonly Table[], assets: readonly Asset[], config: LifecycleConfig = {}): LifecycleState {
  const records: LifecycleRecord[] = [];
  for (const a of assets) {
    if (!a.dataSubjectColumn) continue;
    const tb = tables.find((x) => x.asset === a.id);
    const seen = new Set<DataSubjectId>(); // conserva el orden de primera aparición
    for (const r of tb?.rows ?? []) seen.add(String(r[a.dataSubjectColumn]));
    for (const id of seen) records.push({ asset: a.id, dataSubject: id, state: 'activo', since: 0, quarantined: false });
  }
  return deepFreeze({ tables: tables.slice(), assets: assets.slice(), holds: (config.holds ?? HOLDS).slice(), retention: (config.retention ?? RETENTION).slice(), exits: [], units: [], records, quarantined: [] });
}

// ── Supresión ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Plan de referencia de una supresión (A.13), para probar sin B1 y para que el integrador lo compare con las `units` reales:
 * `contacto` se ejecuta; `resto` y `fila` se difieren si una conservación en vigor cubre al titular (y, en `fila`, al activo).
 * Orden del catálogo de activos.
 */
export function referenceDeletionPlan(state: LifecycleState, dataSubject: DataSubjectId, patterns: readonly AssetPattern[], t: number): readonly DeletionUnit[] {
  const out: DeletionUnit[] = [];
  for (const a of state.assets) {
    if (!a.dataSubjectColumn || !matchesAny(patterns, a.id)) continue;
    if (!state.records.some((r) => r.asset === a.id && r.dataSubject === dataSubject)) continue;
    const mk = (kind: UnitKind, columns: readonly ColumnId[] | 'row'): DeletionUnit => {
      const block = kind === 'contacto' ? [] : blockers(state.holds, { kind, asset: a.id, dataSubject }, t);
      return block.length > 0 ? { asset: a.id, dataSubject, columns, status: 'deferred', holdId: block[0].id } : { asset: a.id, dataSubject, columns, status: 'executed' };
    };
    if (hasContact(a)) {
      out.push(mk('contacto', a.columns.map((c) => c.id).filter(isContact)));
      out.push(mk('resto', a.columns.map((c) => c.id).filter((c) => !isContact(c))));
    } else out.push(mk('fila', 'row'));
  }
  return deepFreeze(out);
}

/**
 * Aplica las unidades de una decisión de `delete` (§5.6). Una unidad `executed` elimina los datos; una `deferred` queda
 * pendiente con su `holdId` y el titular entra en cuarentena. Devuelve un evento por unidad.
 *
 * `ignoreHolds` modela el incidente 8: toda unidad se ejecuta aunque estuviera diferida, y el evento lo marca con
 * `ignoredHold`. No hay verificación contra las conservaciones: de eso se ocupa `detectContradictions`.
 * Una decisión `DENY` o sin `units` no cambia el estado. Una unidad ya ejecutada no se vuelve a aplicar.
 */
export function applyDeletion(state: LifecycleState, decision: Decision, t: number, opts: { readonly ignoreHolds?: boolean } = {}): LifecycleResult {
  if (decision.outcome === 'DENY' || !decision.units) return finish(state, []);
  let tables = state.tables;
  const units = state.units.slice();
  const events: LifecycleEvent[] = [];
  for (const u of decision.units) {
    const key = unitKey(u);
    const kind = unitKind(u);
    const idx = units.findIndex((x) => x.key === key);
    if (idx >= 0 && units[idx].status === 'ejecutada') continue;
    const forced = opts.ignoreHolds === true && u.status === 'deferred';
    const run = u.status === 'executed' || opts.ignoreHolds === true;
    const base = { key, asset: u.asset, dataSubject: u.dataSubject, kind, columns: u.columns, origin: 'solicitud' as const, since: t, requestId: decision.requestId };
    let rec: UnitRecord;
    if (run) {
      tables = execute(tables, state.assets, { asset: u.asset, dataSubject: u.dataSubject, kind, columns: u.columns });
      rec = clean({ ...base, status: 'ejecutada' as const, executedAt: t });
      events.push(clean({ t, action: 'executed' as const, cause: 'delete-request' as const, unit: key, asset: u.asset, dataSubject: u.dataSubject, kind, columns: u.columns, holdId: forced ? u.holdId : undefined, requestId: decision.requestId, ignoredHold: forced ? true : undefined }));
    } else {
      rec = clean({ ...base, status: 'diferida' as const, holdId: u.holdId });
      events.push(clean({ t, action: 'deferred' as const, cause: 'delete-request' as const, unit: key, asset: u.asset, dataSubject: u.dataSubject, kind, columns: u.columns, holdId: u.holdId, requestId: decision.requestId }));
    }
    if (idx >= 0) units[idx] = rec;
    else units.push(rec);
  }
  return finish(settle({ ...state, tables, units }, t), events);
}

// ── Bajas, conservaciones y ciclo ────────────────────────────────────────────────────────────────────────────────────

/** Marca la baja de un titular en `t`: sus registros `activo` pasan a `baja`. La primera baja se conserva. */
export function subjectExit(state: LifecycleState, dataSubject: DataSubjectId, t: number): LifecycleResult {
  if (!state.records.some((r) => r.dataSubject === dataSubject)) return finish(state, [], `titular desconocido: ${dataSubject}`);
  if (state.exits.some((e) => e.dataSubject === dataSubject)) return finish(state, [], `la baja de ${dataSubject} ya está registrada`);
  const events: LifecycleEvent[] = [];
  const records = state.records.map((r): LifecycleRecord => {
    if (r.dataSubject !== dataSubject || r.state !== 'activo') return r;
    events.push({ t, action: 'subject-exit', cause: 'subject-exit', asset: r.asset, dataSubject });
    return { ...r, state: 'baja', since: t };
  });
  return finish(settle({ ...state, exits: [...state.exits, { dataSubject, t }], records }, t), events);
}

/** Levanta una conservación en `t`. No ejecuta nada: lo diferido se ejecuta en el siguiente `runLifecycle` (M14: `lift-hold` y luego `lifecycle-run`). */
export function liftHold(state: LifecycleState, holdId: HoldId, t: number): LifecycleResult {
  const h = state.holds.find((x) => x.id === holdId);
  if (!h) return finish(state, [], `conservación desconocida: ${holdId}`);
  if (h.liftedAt !== undefined) return finish(state, [], `la conservación ${holdId} ya se levantó en t=${h.liftedAt}`);
  if (t < h.from) return finish(state, [], `la conservación ${holdId} empieza en t=${h.from}; no se levanta en t=${t}`);
  const holds = state.holds.map((x) => (x.id === holdId ? { ...x, liftedAt: t } : x));
  return finish(settle({ ...state, holds }, t), [{ t, action: 'hold-lifted', cause: 'hold-lifted', holdId }]);
}

const ruleFor = (state: LifecycleState, asset: AssetId): RetentionRule | undefined => state.retention.find((r) => matchesAny(r.assets, asset));

/**
 * Ciclo de vida en `t`: (1) los registros en `baja` con regla de retención pasan a `retenido`; (2) programa las supresiones
 * cuyo plazo `baja + ticksAfterExit` venció; (3) ejecuta las unidades pendientes que ninguna conservación en vigor frena y
 * difiere las demás; (4) saca de cuarentena al titular sin pendientes.
 *
 * `skip` modela el incidente 7: el ciclo no se ejecuta y el estado queda igual.
 */
export function runLifecycle(state: LifecycleState, t: number, opts: { readonly skip?: boolean } = {}): LifecycleResult {
  if (opts.skip === true) return finish(state, []);
  const events: LifecycleEvent[] = [];
  const records = state.records.map((r): LifecycleRecord => (r.state === 'baja' && ruleFor(state, r.asset) ? { ...r, state: 'retenido', since: t } : r));
  const units = state.units.slice();

  // (2) Programar por retención vencida.
  for (const ex of state.exits) {
    for (const r of records) {
      if (r.dataSubject !== ex.dataSubject) continue;
      const rule = ruleFor(state, r.asset);
      const asset = state.assets.find((a) => a.id === r.asset);
      if (!rule || !asset || t < ex.t + rule.ticksAfterExit) continue;
      const plan: [UnitKind, readonly ColumnId[] | 'row'][] = hasContact(asset)
        ? [['contacto', asset.columns.map((c) => c.id).filter(isContact)], ['resto', asset.columns.map((c) => c.id).filter((c) => !isContact(c))]]
        : [['fila', 'row']];
      for (const [kind, columns] of plan) {
        const key = `${r.asset}:${r.dataSubject}:${kind}`;
        if (units.some((u) => u.key === key)) continue;
        units.push({ key, asset: r.asset, dataSubject: r.dataSubject, kind, columns, status: 'programada', origin: 'retencion', since: t });
        events.push({ t, action: 'scheduled', cause: 'retention', unit: key, asset: r.asset, dataSubject: r.dataSubject, kind, columns });
      }
    }
  }

  // (3) Ejecutar o diferir.
  let tables = state.tables;
  for (let i = 0; i < units.length; i++) {
    const u = units[i];
    if (u.status === 'ejecutada') continue;
    const block = blockers(state.holds, u, t);
    if (block.length === 0) {
      tables = execute(tables, state.assets, u);
      const cause: LifecycleCause = u.status === 'diferida' ? 'hold-lifted' : u.origin === 'retencion' ? 'retention' : 'delete-request';
      units[i] = clean({ ...u, status: 'ejecutada' as const, since: t, executedAt: t, holdId: undefined });
      events.push(clean({ t, action: 'executed' as const, cause, unit: u.key, asset: u.asset, dataSubject: u.dataSubject, kind: u.kind, columns: u.columns, holdId: u.holdId, requestId: u.requestId }));
    } else if (u.status === 'programada') {
      units[i] = { ...u, status: 'diferida', since: t, holdId: block[0].id };
      events.push({ t, action: 'deferred', cause: 'retention', unit: u.key, asset: u.asset, dataSubject: u.dataSubject, kind: u.kind, columns: u.columns, holdId: block[0].id });
    } else if (u.holdId !== block[0].id) units[i] = { ...u, holdId: block[0].id };
  }
  return finish(settle({ ...state, tables, units, records }, t), events);
}

// ── Restauración (recuperación del incidente 8) ─────────────────────────────────────────────────────────────────────

/** Copia de conservación de una unidad: las filas del activo justo ANTES de que la unidad se ejecutara ignorando la conservación. */
export interface SavedUnit {
  readonly key: string;
  readonly rows: readonly Row[];
}

/** Devuelve las filas del titular desde la copia, en su posición original, y deja las de los demás titulares como están. */
function mergeHolder(snapshot: readonly Row[], current: readonly Row[], column: ColumnId, holder: DataSubjectId): readonly Row[] {
  const out: Row[] = [];
  let ci = 0;
  for (const original of snapshot) {
    const id = String(original[column]);
    if (id === holder) {
      out.push(original);
      continue;
    }
    while (ci < current.length && String(current[ci][column]) === holder) ci++;
    if (ci < current.length && String(current[ci][column]) === id) out.push(current[ci++]);
  }
  return out;
}

/**
 * Restaura desde la copia de conservación las unidades que se ejecutaron mientras una conservación en vigor las cubría (incidente 8).
 * Cada unidad vuelve a `diferida` con su `holdId` (I9) y el titular vuelve a la cuarentena. No toca las unidades que se ejecutaron
 * legítimamente ni las que la copia no conoce. Genera un evento `deferred` por unidad restaurada.
 */
export function restoreUnits(state: LifecycleState, saved: readonly SavedUnit[], t: number): LifecycleResult {
  let tables = state.tables;
  const units = state.units.slice();
  const events: LifecycleEvent[] = [];
  for (const s of saved) {
    const idx = units.findIndex((x) => x.key === s.key);
    if (idx < 0 || units[idx].status !== 'ejecutada') continue;
    const u = units[idx];
    const block = blockers(state.holds, u, u.executedAt ?? u.since);
    const column = state.assets.find((a) => a.id === u.asset)?.dataSubjectColumn;
    if (block.length === 0 || !column) continue;
    tables = tables.map((tb) => (tb.asset === u.asset ? { asset: tb.asset, rows: mergeHolder(s.rows, tb.rows, column, u.dataSubject) } : tb));
    units[idx] = clean({ ...u, status: 'diferida' as const, since: t, holdId: block[0].id, executedAt: undefined });
    events.push(clean({ t, action: 'deferred' as const, cause: 'delete-request' as const, unit: u.key, asset: u.asset, dataSubject: u.dataSubject, kind: u.kind, columns: u.columns, holdId: block[0].id, requestId: u.requestId }));
  }
  return finish(settle({ ...state, tables, units }, t), events);
}
// ── Consultas ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Claves de las unidades con un estado dado, en el orden de registro (catálogo de activos). */
export function unitKeys(state: LifecycleState, status: UnitStatus): readonly string[] {
  return deepFreeze(state.units.filter((u) => u.status === status).map((u) => u.key));
}

export const isQuarantined = (state: LifecycleState, dataSubject: DataSubjectId): boolean => state.quarantined.includes(dataSubject);

/**
 * Registros fuera de retención en `t` (métrica «registros fuera de retención», incidente 7): activo con baja y regla de
 * retención cuyo plazo venció y que sigue sin suprimirse. Lo que espera por una conservación (`conservado`) no cuenta.
 */
export function overdueRetention(state: LifecycleState, t: number): readonly OverdueEntry[] {
  const out: OverdueEntry[] = [];
  for (const ex of state.exits) {
    for (const r of state.records) {
      if (r.dataSubject !== ex.dataSubject || r.state === 'suprimido' || r.state === 'conservado') continue;
      const rule = ruleFor(state, r.asset);
      if (!rule) continue;
      const dueAt = ex.t + rule.ticksAfterExit;
      if (t >= dueAt) out.push({ asset: r.asset, dataSubject: r.dataSubject, ruleId: rule.id, exitAt: ex.t, dueAt, overdueBy: t - dueAt });
    }
  }
  return deepFreeze(out);
}

/**
 * Detector de I9. Informa (1) las unidades `suprimido ∧ conservado`: ejecutadas mientras una conservación en vigor las
 * cubría (se evalúa en el tick de ejecución, así lo ejecutado legítimamente tras levantar la conservación no cuenta);
 * (2) las supresiones no ejecutadas que no están `diferida`; (3) las diferidas sin razón válida. Con el motor sano devuelve vacío.
 */
export function detectContradictions(state: LifecycleState): readonly Contradiction[] {
  const out: Contradiction[] = [];
  for (const u of state.units) {
    if (u.status === 'ejecutada') {
      const at = u.executedAt ?? u.since;
      const block = blockers(state.holds, u, at);
      if (block.length > 0) out.push({ kind: 'suppressed-and-held', unit: u.key, asset: u.asset, dataSubject: u.dataSubject, holdId: block[0].id, executedAt: at });
    } else if (u.status === 'programada') out.push({ kind: 'unexecuted-not-deferred', unit: u.key, status: u.status });
    else if (!u.holdId || !state.holds.some((h) => h.id === u.holdId)) out.push({ kind: 'deferred-without-reason', unit: u.key });
  }
  return deepFreeze(out);
}
