/**
 * Escritura en dos fases (D.6): `stage` escribe archivos candidatos visibles en el almacén SIN publicar (I5);
 * `publish` intercambia el puntero `current` con compare-and-swap sobre la versión base (I6: un fallo deja `current`
 * intacto y los archivos quedan huérfanos). Separarlas permite intercalar escritores y lectores.
 * Nada de aquí lanza: toda entrada inválida produce un resultado controlado con motivo (I15).
 */
import { checkBoundedInt } from '../../../../shared/numeric';
import type { CommitOutcome, FileIO, TraceEvent } from '../contract';
import { conflictsSince, overwriteConflictsSince, POLICIES } from './concurrency';
import { appendVersion, putObjects, tick, traceEvent, versionById } from './metadata';
import type { PlanOk } from './planning';
import { planWrite } from './writes';
import type { Candidate, Footprint, PublishResult, Rejection, StageHandle, StageResult, TableState, TableWriteRequest, Version } from './types';

const KINDS = ['append', 'overwrite', 'merge', 'update', 'delete', 'compact', 'schema'];
const NO_FOOTPRINT: Footprint = { kind: 'append', writeKeys: [], insertKeys: [], removedFiles: [], targetFiles: [], partitions: [], overwrite: false, schemaChange: false };

function validateRequest(state: TableState, req: unknown): string | null {
  if (req === null || typeof req !== 'object') return 'solicitud ausente';
  const r = req as Partial<TableWriteRequest>;
  if (r.tableId !== state.meta.tableId) return `la solicitud es para otra tabla («${String(r.tableId)}»)`;
  if (typeof r.writerId !== 'string' || r.writerId === '') return 'writerId inválido';
  const b = checkBoundedInt(r.baseVersion, 0, 1_000_000_000);
  if (!b.ok) return `baseVersion ${b.reason}`;
  if (typeof r.kind !== 'string' || !KINDS.includes(r.kind)) return `tipo de escritura desconocido «${String(r.kind)}»`;
  if (r.mode !== 'cow' && r.mode !== 'mor') return `modo desconocido «${String(r.mode)}»`;
  if (typeof r.policy !== 'string' || !POLICIES.includes(r.policy)) return `política desconocida «${String(r.policy)}»`;
  if (!Array.isArray(r.changes)) return 'changes debe ser una lista';
  if (r.fault !== undefined && r.fault !== 'before-cas' && r.fault !== 'during-write') return 'fault desconocido';
  if (r.faultAfterFiles !== undefined) {
    const c = checkBoundedInt(r.faultAfterFiles, 0, 1_000_000);
    if (!c.ok) return `faultAfterFiles ${c.reason}`;
  }
  return null;
}

/** Identificador determinista: tabla + tick de la escritura + escritor (sin contadores globales). */
const newHandleId = (tableId: string, at: number, writerId: unknown): string => `${tableId}#t${at}:${String(writerId)}`;

const rejectedHandle = (req: TableWriteRequest, io: FileIO, rejection: Rejection, at: number): StageHandle => ({
  id: newHandleId(String((req as { tableId?: unknown } | null)?.tableId ?? '?'), at, (req as { writerId?: unknown } | null)?.writerId), req, baseVersion: Number((req as { baseVersion?: unknown } | null)?.baseVersion ?? -1),
  io, status: 'rejected', rejection, candidate: null, stagedPaths: [], stagedAt: at, footprint: NO_FOOTPRINT,
});

/** Escribe los archivos de un plan en el almacén (visibles al listar). Devuelve el nuevo estado y las rutas escritas. */
function materialize(state: TableState, plan: PlanOk, limit: number | null): { state: TableState; paths: string[] } {
  const all = [...plan.newFiles.map((n) => n.file), ...plan.newDeletes.map((d) => d.file)];
  const written = limit === null ? all : all.slice(0, limit);
  return {
    state: { ...state, store: putObjects(state.store, written), nextFileSeq: plan.nextFileSeq },
    paths: written.map((f) => f.path),
  };
}

const candidateOf = (plan: PlanOk): Candidate => ({
  versionId: plan.versionId, schemas: plan.schemas, schemaId: plan.schemaId,
  manifest: [...plan.keepFiles, ...plan.newFiles.map((n) => n.ref)], deleteFiles: [...plan.keepDeletes, ...plan.newDeletes.map((d) => d.ref)],
  operation: plan.operation, summary: plan.summary,
});

export function stage(state: TableState, req: TableWriteRequest, io: FileIO): StageResult {
  const at = state.clock + 1;
  const s1 = tick(state);
  try {
    if (state.storeLost) return { state: s1, handle: rejectedHandle(req, io, { reason: 'failure-before-cas', detail: 'el almacén se perdió: no hay dónde escribir' }, at), trace: [] };
    const bad = validateRequest(state, req);
    if (bad !== null) return { state: s1, handle: rejectedHandle(req, io, { reason: 'invariant', detail: `solicitud inválida: ${bad}` }, at), trace: [] };
    const base = versionById(state.meta, req.baseVersion);
    if (base === null) {
      const why = state.meta.expiredVersionIds.includes(req.baseVersion) ? 'expiró' : 'no existe';
      return { state: s1, handle: rejectedHandle(req, io, { reason: 'invariant', detail: `la versión base ${req.baseVersion} ${why}` }, at), trace: [] };
    }
    const plan = planWrite(s1, req, base, io, s1.clock);
    if (!plan.ok) return { state: s1, handle: rejectedHandle(req, io, plan.rejection, at), trace: [] };
    const limit = req.fault === 'during-write' ? (req.faultAfterFiles ?? 0) : null;
    const m = materialize(s1, plan, limit);
    const failed = req.fault !== undefined;
    const handle: StageHandle = {
      id: newHandleId(state.meta.tableId, at, req.writerId), req, baseVersion: req.baseVersion, io, status: failed ? 'failed' : 'staged', rejection: null,
      candidate: candidateOf(plan), stagedPaths: m.paths, stagedAt: at, footprint: plan.footprint,
    };
    const trace: TraceEvent[] = [
      traceEvent('writer', 'storage', 'write-candidate-files', [`manifest@V${req.baseVersion}`], {
        filesWritten: m.paths.length, bytesWritten: plan.summary['bytesWritten'] ?? 0, rowsWritten: plan.summary['rowsWritten'] ?? 0,
        deleteFilesWritten: plan.newDeletes.length,
      }),
      traceEvent('table-format', 'metadata', 'build-candidate-version', [`manifest@V${req.baseVersion}`], {
        baseVersion: req.baseVersion, candidateVersion: plan.versionId, published: 0,
      }),
    ];
    return { state: m.state, handle, trace };
  } catch (e) {
    return { state: s1, handle: rejectedHandle(req, io, { reason: 'failure-before-cas', detail: `error inesperado: ${e instanceof Error ? e.message : String(e)}` }, at), trace: [] };
  }
}

const aborted = (state: TableState, reason: Rejection['reason'], detail: string, conflictKeys: string[], orphans: readonly string[], trace: TraceEvent[] = []): PublishResult => ({
  state, outcome: { status: 'aborted', reason, detail, conflictKeys, orphans }, trace,
});

/**
 * ootprint es la de la escritura que REALMENTE se confirma: tras un rebase por etry es la del plan rebasado, no la de la etapa
 * original (R2-02: guardar la antigua dejaba a los escritores siguientes comparar contra una huella obsoleta).
 */
function versionFromCandidate(state: TableState, c: Candidate, handle: StageHandle, parent: number | null, footprint: Footprint = handle.footprint): Version {
  return {
    id: c.versionId, parent, schemaId: c.schemaId, manifest: c.manifest, deleteFiles: c.deleteFiles, committedAt: state.clock,
    operation: c.operation, summary: c.summary, footprint, writerId: handle.req.writerId,
  };
}

/** Registra el handle como publicado (R2-07). */
const markPublished = (s: TableState, handle: StageHandle): TableState => ({ ...s, publishedHandles: [...(s.publishedHandles ?? []), handle.id] });

export function publish(state: TableState, handle: StageHandle): PublishResult {
  const s1 = tick(state);
  try {
    if (handle === null || typeof handle !== 'object' || handle.stagedPaths === undefined) return aborted(s1, 'invariant', 'handle inválido', [], []);
    const orphans = handle.stagedPaths;
    // R2-07: el handle debe ser de ESTA tabla y no haberse publicado ya (publicar dos veces duplicaría la versión).
    if (handle.req === null || typeof handle.req !== 'object' || handle.req.tableId !== state.meta.tableId) {
      return aborted(s1, 'invariant', `el handle es de otra tabla («${String((handle.req as { tableId?: unknown } | null)?.tableId)}») y no se publica en «${state.meta.tableId}»`, [], orphans);
    }
    if ((state.publishedHandles ?? []).includes(handle.id)) {
      return aborted(s1, 'invariant', `el handle ${handle.id} ya se publicó: no se publica dos veces`, [], orphans);
    }
    if (state.storeLost) return aborted(s1, 'failure-before-cas', 'el almacén se perdió', [], orphans);
    if (handle.status === 'rejected' || handle.candidate === null) {
      return aborted(s1, handle.rejection?.reason ?? 'invariant', handle.rejection?.detail ?? 'escritura rechazada', [], orphans);
    }
    const cand = handle.candidate;
    const unsafe = state.hooks.publishBeforeCas === true;
    if (handle.status === 'failed' && !unsafe) {
      return aborted(s1, 'failure-before-cas', 'la escritura falló antes del CAS: los archivos candidatos quedan huérfanos', [], orphans,
        [traceEvent('table-format', 'metadata', 'cas-current', [], { expected: handle.baseVersion, actual: s1.meta.current, swapped: 0 })]);
    }
    if (unsafe) {
      // MUTACIÓN (solo pruebas): publica el candidato sin comparar la base ni validar fallos → viola I6/I9.
      const v = versionFromCandidate(s1, { ...cand, versionId: s1.meta.lastVersionId + 1 }, handle, s1.meta.current);
      return { state: markPublished(appendVersion(s1, v, cand.schemas), handle), outcome: { status: 'committed', versionId: v.id, retries: 0 }, trace: [] };
    }
    const cas = (s: TableState, c: Candidate, retries: number, extra: TraceEvent[], footprint: Footprint = handle.footprint, rebased: readonly string[] = []): PublishResult => {
      const missing = [...c.manifest.map((f) => f.path), ...c.deleteFiles.map((d) => d.path)].find((p) => !s.store.objects.has(p));
      if (missing !== undefined) {
        return aborted(s, 'failure-before-cas', `el archivo ${missing} ya no existe (limpiado antes de publicar)`, [], [...handle.stagedPaths, ...rebased], extra); // R2-11: incluye lo escrito por el rebase
      }
      const v = versionFromCandidate(s, c, handle, s.meta.current, footprint);
      const outcome: CommitOutcome = retries > 0
        ? { status: 'committed', versionId: v.id, retries, orphans: handle.stagedPaths }
        : { status: 'committed', versionId: v.id, retries };
      return {
        state: markPublished(appendVersion(s, v, c.schemas), handle), outcome,
        trace: [...extra, traceEvent('table-format', 'metadata', 'cas-current', [`manifest@V${handle.baseVersion}`], { expected: handle.baseVersion, actual: s.meta.current, swapped: 1, versionId: v.id, retries })],
      };
    };
    if (s1.meta.current === handle.baseVersion) return cas(s1, cand, 0, []);

    // CAS fallido: otra escritura publicó desde la base.
    const intervening = s1.meta.versions.filter((v) => v.id > handle.baseVersion);
    const gap = intervening.length !== (s1.meta.current ?? 0) - handle.baseVersion;
    const keys = gap ? [] : conflictsSince(handle.footprint, intervening);
    const casFail = traceEvent('table-format', 'metadata', 'cas-current', [`manifest@V${handle.baseVersion}`], { expected: handle.baseVersion, actual: s1.meta.current, swapped: 0 });
    const policy = handle.req.policy;
    if (policy === 'abort') {
      return aborted(s1, 'conflict', `la versión vigente (${s1.meta.current}) ya no es la base (${handle.baseVersion}); política abort${keys.length === 0 ? ' (sin conflicto lógico: la base cambió)' : ''}`, keys, orphans, [casFail]);
    }
    if (policy === 'fail-on-any') {
      // Evidencia propia de fail-on-any: TODAS las claves y archivos de los commits concurrentes, haya o no conflicto lógico.
      const touched = [...new Set(intervening.flatMap((v) => [
        ...v.footprint.writeKeys.map((k) => `clave ${k}`), ...v.footprint.insertKeys.map((k) => `clave ${k}`),
        ...v.footprint.removedFiles.map((p) => `archivo ${p}`), ...v.footprint.targetFiles.map((p) => `archivo ${p}`),
        ...v.manifest.filter((f) => f.addedInVersion === v.id).map((f) => `archivo ${f.path}`),
      ]))];
      return aborted(s1, 'conflict', `cambio concurrente (${s1.meta.current} ≠ ${handle.baseVersion}); fail-on-any aborta ante cualquier cambio`, touched, orphans, [casFail]);
    }
    // retry: relee la vigente, aplica la regla de conflicto, revalida y reintenta.
    if (keys.length > 0 || gap || s1.meta.current === null) {
      return aborted(s1, 'conflict', `conflicto con ${intervening.map((v) => `V${v.id}`).join(', ')}: ${keys.join('; ') || 'historial intermedio no disponible'}`, keys, orphans, [casFail]);
    }
    const cur = versionById(s1.meta, s1.meta.current);
    if (cur === null) return aborted(s1, 'conflict', 'la versión vigente no está disponible', [], orphans, [casFail]);
    const plan = planWrite(s1, handle.req, cur, handle.io, s1.clock);
    if (!plan.ok) {
      return aborted(s1, plan.rejection.reason, `revalidación tras el rebase: ${plan.rejection.detail}`, [], orphans, [casFail]);
    }
    // N3: la regla de conflicto se reevalúa con la huella REBASADA (calculada contra la versión vigente), no solo con la original:
    // un borrado por igualdad puede tocar particiones distintas en el snapshot nuevo. Si hay conflicto, se aborta (el rebase
    // automático solo es válido cuando las escrituras intercaladas no tocan lo mismo; fusionar semánticamente no se intenta).
    const rebasedKeys = overwriteConflictsSince(plan.footprint, intervening);
    if (rebasedKeys.length > 0) {
      return aborted(s1, 'conflict', `conflicto con ${intervening.map((v) => `V${v.id}`).join(', ')} tras el rebase: ${rebasedKeys.join('; ')}`, rebasedKeys, orphans, [casFail]);
    }
    // G01-D1 (defensa en profundidad): tras el rebase, el plan no puede afectar claves que el escritor no pidió/vio en su base. La huella
    // original ya incluye las claves pedidas ausentes; si el plan rebasado toca otra clave existente, se aborta con esa evidencia.
    const seenKeys = new Set([...handle.footprint.writeKeys, ...handle.footprint.insertKeys]);
    const unseen = plan.footprint.writeKeys.filter((k) => !seenKeys.has(k));
    if (unseen.length > 0) {
      const ck = unseen.map((k) => `clave ${k}`);
      return aborted(s1, 'conflict', `conflicto con ${intervening.map((v) => `V${v.id}`).join(', ')} tras el rebase: el plan afectaría filas que el escritor no vio en su base (${ck.join('; ')})`, ck, orphans, [casFail]);
    }
    const m = materialize(s1, plan, null);
    return cas({ ...m.state }, candidateOf(plan), 1, [casFail, traceEvent('writer', 'storage', 'rebase-and-rewrite', [`manifest@V${cur.id}`], { filesWritten: m.paths.length, bytesWritten: plan.summary['bytesWritten'] ?? 0 })], s1.hooks.keepStaleFootprintOnRebase === true ? handle.footprint : plan.footprint, m.paths);
  } catch (e) {
    return aborted(s1, 'failure-before-cas', `error inesperado: ${e instanceof Error ? e.message : String(e)}`, [], []);
  }
}

/** Atajo: stage + publish seguidos (un escritor sin intercalado). */
export function commitWrite(state: TableState, req: TableWriteRequest, io: FileIO): PublishResult & { readonly handle: StageHandle } {
  const s = stage(state, req, io);
  const p = publish(s.state, s.handle);
  return { ...p, trace: [...s.trace, ...p.trace], handle: s.handle };
}
