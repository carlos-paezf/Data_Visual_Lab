import type { CodeRef } from '../codeRefs';
import type { CodeLine, Listing, ListingExtension } from '../code';

/**
 * Listados de la línea de trabajo L2 (capítulos 6 a 8): lector del log, SQL de un snapshot consistente (PostgreSQL declarado) y JSON del
 * evento de cambio. Todos son ilustrativos: no se ejecutan y no son la configuración de PostgreSQL ni de Debezium.
 * El aviso se repite aquí (en lugar de importarlo de `../code`) para no crear una importación circular; una prueba comprueba que coincide.
 */
export const L2_DISCLAIMER = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';

const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

/** Capítulo 6: lector del log (confirmar antes de emitir) y los tres contadores que no se deben confundir. */
const LOG_READER: Listing = {
  kind: 'l2-log', label: 'Lector del log', file: 'lector_de_log.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('l2log.hdr', `# ${L2_DISCLAIMER}`),
    L('l2log.h1', '# Lector del log (emite al confirmar): el log guarda operaciones, el evento nace de una transacción confirmada'),
    L('l2log.loop', 'mientras haya registros desde restart_lsn:'),
    L('l2log.read', '  registro = log.leer(restart_lsn)   # posición: contador de registros del log', 'pseudo.connector.read'),
    L('l2log.begin', '  si registro es BEGIN: pendientes[registro.tx] = []'),
    L('l2log.data', '  si registro es INSERT, UPDATE o DELETE: pendientes[registro.tx].agregar(registro)   # operación escrita, aún no confirmada'),
    L('l2log.commit', '  si registro es COMMIT: para cada cambio de pendientes[registro.tx]: cola.publicar(evento(cambio))', 'pseudo.connector.emit'),
    L('l2log.rollback', '  si registro es ROLLBACK: descartar(pendientes[registro.tx])   # nunca se emite', 'pseudo.connector.discard'),
    L('l2log.next', '  restart_lsn = min(BEGIN de las transacciones aún sin confirmar por el consumidor) o, si no hay, registro.lsn + 1   # posiciones consecutivas en el simulador; no se restan para contar eventos'),
    L('l2log.h2', '# Tres contadores distintos'),
    L('l2log.offset', 'offset = cola.publicar(evento)   # el offset cuenta eventos de la cola, no registros del log', 'pseudo.queue.deliver'),
    L('l2log.checkpoint', 'checkpoint.persistir(offset, commit_lsn, restart_lsn)   # hasta dónde se confirmó el efecto en el destino', 'pseudo.checkpoint.persist'),
    L('l2log.h3', '# Variante as-read (antipatrón): emite sin esperar el desenlace'),
    L('l2log.asread', 'si registro es INSERT, UPDATE o DELETE: cola.publicar(evento(registro))   # un ROLLBACK posterior no retira lo emitido'),
  ],
};

/** Capítulo 7: SQL de un snapshot consistente con el corte del slot de replicación (PostgreSQL declarado). */
const SNAPSHOT_SQL: Listing = {
  kind: 'l2-snapshot', label: 'Snapshot consistente', file: 'snapshot_consistente.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('l2snap.hdr', `-- ${L2_DISCLAIMER}`),
    L('l2snap.h1', '-- 1. El slot de replicación fija el corte L y exporta un snapshot (comando del protocolo de replicación, no SQL)'),
    L('l2snap.slot', "-- CREATE_REPLICATION_SLOT cdc_slot LOGICAL pgoutput EXPORT_SNAPSHOT;  -- devuelve consistent_point (= L) y snapshot_name", 'pseudo.snapshot.start'),
    L('l2snap.h2', '-- 2. Lectura de todas las filas en ese mismo corte'),
    L('l2snap.begin', 'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ;'),
    L('l2snap.set', "SET TRANSACTION SNAPSHOT '00000003-0000001B-1';  -- el snapshot exportado por el slot"),
    L('l2snap.select', 'SELECT * FROM ventas ORDER BY txn;  -- cada fila se lee tal como estaba en L', 'pseudo.snapshot.row'),
    L('l2snap.commit', 'COMMIT;  -- fin de la lectura', 'pseudo.snapshot.end'),
    L('l2snap.h3', '-- 3. El streaming continúa desde L + 1: sin hueco (nada queda sin leer) ni duplicado efectivo (nada se aplica dos veces)'),
    L('l2snap.stream', '-- START_REPLICATION SLOT cdc_slot LOGICAL <L>;  -- protocolo de replicación'),
    L('l2snap.h4', '-- Interrupción: el corte se registra al iniciar la lectura y cada fila se ve en el estado de ese corte'),
    L('l2snap.restart', '-- (reiniciar) vuelve a crear el corte y a leer todas las filas; reanudar continúa la lectura en otro instante', 'pseudo.snapshot.interrupt', 'pseudo.snapshot.resume'),
    L('l2snap.fuzzy', 'SELECT * FROM ventas WHERE txn > :ultima ORDER BY txn LIMIT 1000;  -- por lotes en READ COMMITTED: cada lote ve otro estado (lectura fuzzy, con solapamiento o hueco)'),
  ],
};

/** Capítulo 8: evento de cambio ilustrativo (el JSON de las líneas `l2evt.*` es válido y coincide con el evento ev-8 del guion base). */
const EVENT_JSON: Listing = {
  kind: 'l2-event', label: 'Evento (before/after)', file: 'evento_before_after.json', dialect: 'JSON ilustrativo', lang: 'json', comment: '#',
  lines: [
    L('l2evt.hdr', `# ${L2_DISCLAIMER}`),
    L('l2evt.open', '{'),
    L('l2evt.id', '  "eventId": "ev-8",', 'pseudo.queue.deliver'),
    L('l2evt.op', '  "op": "u",', 'pseudo.connector.emit', 'pseudo.snapshot.row'),
    L('l2evt.key', '  "businessKey": "T001",'),
    L('l2evt.before', '  "before": { "txn": "T001", "cliente": "C01", "importe": 100000, "row_version": 1 },'),
    L('l2evt.after', '  "after": { "txn": "T001", "cliente": "C01", "importe": 110000, "row_version": 2 },'),
    L('l2evt.source', '  "source": { "table": "ventas", "transactionId": "C104", "logPosition": 11, "snapshotLsn": null },'),
    L('l2evt.seq', '  "transactionSequence": 1,'),
    L('l2evt.size', '  "transactionSize": 2,'),
    L('l2evt.version', '  "version": [13, 1],'),
    L('l2evt.schema', '  "schemaVersion": 1,'),
    L('l2evt.modified', '  "modifiedAt": 40000,'),
    L('l2evt.commit', '  "commitTime": 42000,'),
    L('l2evt.captured', '  "capturedAt": 42100'),
    L('l2evt.close', '}'),
    L('l2evt.n1', '# Identidad de réplica por defecto de PostgreSQL (solo la clave): "before": { "txn": "T001" } (modelo: con identidad DEFAULT real el UPDATE sin cambio de clave omite before)'),
    L('l2evt.n2', '# appliedAt no viaja en el evento: lo registra el destino al aplicarlo'),
    L('l2evt.n3', '# eventId identifica la emisión; (logPosition, transactionSequence) identifica el cambio; transactionId, la transacción; businessKey, la fila'),
  ],
};

export const l2Code: ListingExtension = { listings: [LOG_READER, SNAPSHOT_SQL, EVENT_JSON] };
