import { CODE_REFS, type CodeRef } from './codeRefs';
import { l1Code } from './code/l1';
import { l2Code } from './code/l2';
import { l3Code } from './code/l3';
import { l4Code } from './code/l4';
import { l5Code } from './code/l5';

/**
 * Listados ilustrativos sincronizados con la operación activa (Apéndice B.5). Cada línea tiene un identificador estable y,
 * si procede, los `codeRef` del motor que la resaltan. Los listados no se ejecutan: SQL en dialecto PostgreSQL declarado,
 * pseudocódigo del conector y del consumidor, JSON de evento y SQL de reconciliación.
 */
export const DISCLAIMER = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';

/** Identificador de un listado. Los cinco base son `sql`, `connector`, `consumer`, `event` y `reconcile`; las líneas de trabajo pueden añadir otros. */
export type CodeKind = string;
export const BASE_KINDS: readonly CodeKind[] = ['sql', 'connector', 'consumer', 'event', 'reconcile'];

/** Lenguaje de un listado. */
export type CodeLang = 'sql' | 'pseudo' | 'json';

export interface CodeLine {
  readonly id: string;
  readonly text: string;
  /** `codeRef` del motor que resalta esta línea. */
  readonly refs?: readonly CodeRef[];
}

export interface Listing {
  readonly kind: CodeKind;
  readonly label: string;
  readonly file: string;
  readonly dialect: string;
  /** Lenguaje del listado: determina el resaltado (SQL, pseudocódigo o JSON), con independencia del `kind`. */
  readonly lang: CodeLang;
  readonly comment: '--' | '#';
  readonly lines: readonly CodeLine[];
}

const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

const SQL: Listing = {
  kind: 'sql', label: 'SQL', file: 'origen_y_cargas.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('sql.hdr', `-- ${DISCLAIMER}`),
    L('sql.origin.h', '-- Origen operacional: tabla ventas'),
    L('sql.begin', 'BEGIN;', 'sql.source.begin'),
    L('sql.insert', 'INSERT INTO ventas (txn, cliente, importe, updated_at) VALUES (:txn, :cliente, :importe, clock_timestamp());  -- now() es el inicio de la transacción; clock_timestamp(), el de la sentencia', 'sql.source.insert'),
    L('sql.update', 'UPDATE ventas SET importe = :importe, updated_at = clock_timestamp(), row_version = row_version + 1 WHERE txn = :key;', 'sql.source.update'),
    L('sql.delete', 'DELETE FROM ventas WHERE txn = :key;', 'sql.source.delete'),
    L('sql.commit', 'COMMIT;  -- los cambios pasan al estado confirmado', 'sql.source.commit'),
    L('sql.rollback', 'ROLLBACK;  -- se descartan los cambios de la transacción', 'sql.source.rollback'),
    L('sql.full.h', '-- Carga completa'),
    L('sql.full.select', 'SELECT * FROM ventas;  -- lectura consistente al corte', 'sql.fullload.select'),
    L('sql.full.truncate', 'TRUNCATE ventas_replica;  -- con commits separados (autocommit) no es atómico', 'sql.fullload.truncate'),
    L('sql.full.insert', 'INSERT INTO ventas_replica SELECT * FROM ventas_tmp;', 'sql.fullload.insert'),
    L('sql.full.swap', 'CREATE TABLE ventas_tmp (LIKE ventas_replica); /* carga */ BEGIN; ALTER TABLE ventas_replica RENAME TO ventas_old; ALTER TABLE ventas_tmp RENAME TO ventas_replica; COMMIT; DROP TABLE ventas_old;  -- publicación en un solo paso', 'sql.fullload.swap'),
    L('sql.inc.h', '-- Carga incremental por cursor'),
    L('sql.inc.where', 'SELECT * FROM ventas WHERE updated_at > :watermark;', 'sql.incremental.where'),
    L('sql.inc.watermark', 'UPDATE etl_control SET watermark = :nuevo_watermark;', 'sql.incremental.watermark'),
    L('sql.inc.tombstone', 'SELECT * FROM ventas_deleted WHERE deleted_at > :watermark;', 'sql.incremental.tombstone'),
    L('sql.trg.h', '-- Captura con triggers (tabla de cambios en la misma transacción)'),
    L('sql.trg.create', 'CREATE TRIGGER ventas_cambios AFTER INSERT OR UPDATE OR DELETE ON ventas FOR EACH ROW EXECUTE FUNCTION registrar_cambio();', 'sql.trigger.insert'),
    L('sql.trg.select', 'SELECT * FROM ventas_changes WHERE change_seq > :watermark ORDER BY change_seq;  -- change_seq se asigna al escribir, no al confirmar', 'sql.trigger.select'),
    L('sql.tgt.h', '-- Destino'),
    L('sql.tgt.commit', 'COMMIT;  -- en ventas_replica', 'sql.target.commit'),
    L('sql.tgt.manual', "UPDATE ventas_replica SET importe = :importe WHERE txn = :key;  -- edición manual", 'sql.target.manual'),
  ],
};

const CONNECTOR: Listing = {
  kind: 'connector', label: 'Conector', file: 'conector_y_cola.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('con.hdr', `# ${DISCLAIMER}`),
    L('con.snap.h', '# Snapshot inicial'),
    L('con.snap.start', 'snapshot.iniciar(posicion = ultima_posicion_del_log)', 'pseudo.snapshot.start'),
    L('con.snap.row', 'para fila en lectura_consistente(ventas, posicion): emitir(evento("r", fila))', 'pseudo.snapshot.row'),
    L('con.snap.interrupt', 'si falla la lectura: snapshot.interrumpir()', 'pseudo.snapshot.interrupt'),
    L('con.snap.resume', 'snapshot.reanudar()  # con corte nuevo, o sin corte (incorrecto)', 'pseudo.snapshot.resume'),
    L('con.snap.end', 'snapshot.terminar(); continuar_log_desde(posicion + 1)', 'pseudo.snapshot.end'),
    L('con.log.h', '# Lector del log'),
    L('con.read', 'registro = log.leer_desde(restart_lsn)', 'pseudo.connector.read'),
    L('con.emit', 'si registro es COMMIT: cola.publicar(eventos_de(registro.tx))', 'pseudo.connector.emit'),
    L('con.discard', 'si registro es ROLLBACK: descartar(registro.tx)', 'pseudo.connector.discard'),
    L('con.disconnect', 'si se pierde la conexion: estado = "desconectado"', 'pseudo.connector.disconnect'),
    L('con.reconnect', 'al reconectar: comprobar restart_lsn >= retenido_desde', 'pseudo.connector.reconnect'),
    L('con.restart', 'reiniciar desde un connectorCheckpoint anterior (re-captura)', 'pseudo.connector.restart'),
    L('con.recovery', 'si restart_lsn < retenido_desde: detener("recovery-required")', 'pseudo.connector.recovery'),
    L('con.retention', 'retenido_desde = politica_de_retencion(log)', 'pseudo.retention.advance'),
    L('con.queue.h', '# Cola (una sola particion)'),
    L('con.deliver', 'cola.entregar(evento, offset)', 'pseudo.queue.deliver'),
    L('con.duplicate', 'cola.entregar(evento, offset)  # entrega duplicada del mismo evento', 'pseudo.queue.duplicate'),
    L('con.reorder', 'cola.entregar(evento_posterior)  # antes que el anterior', 'pseudo.queue.reorder'),
    L('con.redeliver', 'cola.reentregar_desde(ultimo_checkpoint)', 'pseudo.queue.redeliver'),
  ],
};

const CONSUMER: Listing = {
  kind: 'consumer', label: 'Consumidor', file: 'consumidor_y_checkpoint.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('cns.hdr', `# ${DISCLAIMER}`),
    L('cns.buffer', 'si politica == "atomic": buffer[evento.tx].agregar(evento)', 'pseudo.consumer.buffer'),
    L('cns.apply', 'destino.aplicar(eventos)  # una transaccion del destino', 'pseudo.consumer.apply'),
    L('cns.skip', 'si evento.version <= ultima_version[clave]: omitir(evento)', 'pseudo.consumer.skip'),
    L('cns.reject', 'si esquema_incompatible(evento): rechazar(evento); bloquear()', 'pseudo.consumer.reject'),
    L('cns.crash', 'fallo del consumidor (antes o despues del commit del destino)', 'pseudo.consumer.crash'),
    L('cns.retry', 'reiniciar consumidor; la cola reentrega desde el checkpoint', 'pseudo.consumer.retry'),
    L('cns.commit', 'destino.commit()', 'sql.target.commit'),
    L('cns.checkpoint', 'checkpoint.persistir(offset, commit_lsn, restart_lsn)', 'pseudo.checkpoint.persist'),
  ],
};

const EVENT: Listing = {
  kind: 'event', label: 'Evento', file: 'evento_de_cambio.json', dialect: 'JSON ilustrativo', lang: 'json', comment: '#',
  lines: [
    L('evt.hdr', `# ${DISCLAIMER}`),
    L('evt.open', '{'),
    L('evt.id', '  "eventId": "ev-<n>",', 'pseudo.queue.deliver'),
    L('evt.op', '  "op": "c | u | d | r",', 'pseudo.connector.emit', 'pseudo.snapshot.row'),
    L('evt.key', '  "businessKey": "T001",'),
    L('evt.before', '  "before": { "txn": "T001", "importe": 100000 },'),
    L('evt.after', '  "after":  { "txn": "T001", "importe": 110000 },'),
    L('evt.source', '  "source": { "table": "ventas", "txId": "C104", "logPosition": 11 },'),
    L('evt.version', '  "version": [13, 1],'),
    L('evt.close', '}'),
  ],
};

const RECONCILE: Listing = {
  kind: 'reconcile', label: 'Conciliación', file: 'reconciliacion.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('rec.hdr', `-- ${DISCLAIMER}`),
    L('rec.select', 'SELECT COALESCE(e.txn, r.txn) AS txn, e.importe AS esperado, r.importe AS destino,', 'sql.reconcile.compare'),
    L('rec.case', "  CASE WHEN r.txn IS NULL THEN 'falta' WHEN e.txn IS NULL THEN 'sobra'"),
    L('rec.case2', "       WHEN e.importe <> r.importe THEN 'distinto' ELSE 'coincide' END AS categoria"),
    L('rec.from', 'FROM esperado e FULL OUTER JOIN ventas_replica r ON r.txn = e.txn;'),
  ],
};

/**
 * Extensión de listados que aporta una línea de trabajo (`domain/code/lN.ts`) sin editar este archivo:
 *  - `append`: líneas que se añaden al final de un listado existente (los `id` de línea deben ser únicos en el listado).
 *  - `listings`: listados nuevos (`kind` distinto de los existentes). Cada uno abre con el aviso `DISCLAIMER` en su primera línea.
 * Todo `codeRef` de `CODE_REFS` debe quedar resaltable en algún listado (lo comprueba `tests/cdc-module.test.ts`).
 */
export interface ListingExtension {
  readonly append?: Readonly<Record<CodeKind, readonly CodeLine[]>>;
  readonly listings?: readonly Listing[];
}

const BASE: readonly Listing[] = [SQL, CONNECTOR, CONSUMER, EVENT, RECONCILE];
const EXTENSIONS: readonly ListingExtension[] = [l1Code, l2Code, l3Code, l4Code, l5Code];

function combine(): Record<CodeKind, Listing> {
  const out: Record<CodeKind, Listing> = {};
  for (const l of BASE) out[l.kind] = l;
  for (const e of EXTENSIONS) for (const l of e.listings ?? []) { if (out[l.kind]) throw new Error(`Listado duplicado: ${l.kind}`); out[l.kind] = l; }
  for (const e of EXTENSIONS) for (const [kind, lines] of Object.entries(e.append ?? {})) {
    if (!out[kind]) throw new Error(`Listado inexistente: ${kind}`);
    out[kind] = { ...out[kind], lines: [...out[kind].lines, ...lines] };
  }
  return out;
}

export const LISTINGS: Readonly<Record<CodeKind, Listing>> = combine();
export const CODE_KINDS: readonly CodeKind[] = Object.keys(LISTINGS);

/** Índices de las líneas que resalta un `codeRef` en un listado. */
export function activeLines(kind: CodeKind, codeRef: string | null | undefined): number[] {
  if (!codeRef) return [];
  const out: number[] = [];
  LISTINGS[kind].lines.forEach((l, i) => { if (l.refs?.includes(codeRef as CodeRef)) out.push(i); });
  return out;
}

/**
 * Listado que se muestra en modo automático: el primero de `preferred` (listados del capítulo o de la variante, por orden) que
 * contiene el `codeRef` y, si ninguno lo contiene, el primero de todos los listados que lo contenga.
 */
export function listingOf(codeRef: string | null | undefined, preferred: readonly CodeKind[] = []): CodeKind | null {
  if (!codeRef) return null;
  return preferred.find((k) => LISTINGS[k] !== undefined && activeLines(k, codeRef).length > 0) ?? CODE_KINDS.find((k) => activeLines(k, codeRef).length > 0) ?? null;
}

/** Todos los `codeRef` cubiertos por algún listado. */
export function coveredRefs(): ReadonlySet<string> {
  return new Set(CODE_KINDS.flatMap((k) => LISTINGS[k].lines.flatMap((l) => l.refs ?? [])));
}

export const ALL_CODE_REFS: readonly string[] = Object.keys(CODE_REFS);
