import type { CodeLine, Listing, ListingExtension } from '../code';
import type { CodeRef } from '../codeRefs';

/**
 * Listados de la línea de trabajo L3 (capítulos 10 a 12): consumidor con orden y versión, upsert versionado en SQL (dialecto PostgreSQL
 * declarado) y transacción del destino con el checkpoint. Son ilustrativos: no se ejecutan ni son una configuración real.
 * En el modo automático el panel muestra el primer listado que contiene el `codeRef`; estos se eligen desde la pestaña del listado.
 */
const DISCLAIMER = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';
const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

const ORDER: Listing = {
  kind: 'l3-order', label: 'Orden y versión', file: 'consumidor_orden_y_version.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('l3.ord.hdr', `# ${DISCLAIMER}`),
    L('l3.ord.q.h', '# La cola entrega al menos una vez, y puede duplicar o cambiar el orden'),
    L('l3.ord.dup', 'cola.entregar(evento)  # el mismo evento llega dos veces', 'pseudo.queue.duplicate'),
    L('l3.ord.reorder', 'cola.entregar(evento_posterior)  # antes que el anterior de la misma clave', 'pseudo.queue.reorder'),
    L('l3.ord.restart', 'conector.reiniciar(desde = checkpoint_anterior)  # re-captura con eventId nuevos', 'pseudo.connector.restart'),
    L('l3.ord.h', '# Aplicación versionada (orden por clave)'),
    L('l3.ord.ver', 'version = (evento.commit_lsn, evento.seq_en_tx)  # [commitLsn, seq]'),
    L('l3.ord.evid', 'si dedup == "event-id" y evento.id en vistos: omitir(evento)  # no reconoce la re-captura', 'pseudo.consumer.skip'),
    L('l3.ord.pos', 'si dedup == "posicion" y version en aplicadas: omitir(evento)', 'pseudo.consumer.skip'),
    L('l3.ord.cmp', 'si version <= ultima_version[evento.clave]: omitir(evento)  # duplicado u obsoleto', 'pseudo.consumer.skip'),
    L('l3.ord.del', 'si evento.op == "d": marcador_borrado[clave] = version; destino.borrar(clave)', 'pseudo.consumer.apply'),
    L('l3.ord.upsert', 'si no: destino.upsert(clave, evento.despues); ultima_version[clave] = version', 'pseudo.consumer.apply'),
    L('l3.ord.blind.h', '# Aplicación ciega (antipatrón didáctico): el último en llegar gana'),
    L('l3.ord.blind', 'destino.upsert(clave, evento.despues)  # sin comparar versiones', 'pseudo.consumer.apply'),
  ],
};

const UPSERT: Listing = {
  kind: 'l3-upsert', label: 'Upsert versionado', file: 'upsert_versionado.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('l3.sql.hdr', `-- ${DISCLAIMER}`),
    L('l3.sql.t1', 'CREATE TABLE ventas_replica (txn text PRIMARY KEY, cliente text, importe bigint, ver_commit_lsn bigint NOT NULL, ver_seq int NOT NULL);'),
    L('l3.sql.t2', 'CREATE TABLE ventas_marcador (txn text PRIMARY KEY, ver_commit_lsn bigint NOT NULL, ver_seq int NOT NULL, deleted_at timestamptz);'),
    L('l3.sql.begin', 'BEGIN;', 'pseudo.consumer.apply'),
    L('l3.sql.up.h', '-- Evento c, u o r: la fila cambia solo si la versión del evento es mayor'),
    L('l3.sql.up1', 'INSERT INTO ventas_replica AS v (txn, cliente, importe, ver_commit_lsn, ver_seq)'),
    L('l3.sql.up2', 'SELECT :txn, :cliente, :importe, :commit_lsn, :seq'),
    L('l3.sql.up3', 'WHERE NOT EXISTS (SELECT 1 FROM ventas_marcador m WHERE m.txn = :txn AND (m.ver_commit_lsn, m.ver_seq) >= (:commit_lsn, :seq))', 'pseudo.consumer.skip'),
    L('l3.sql.up4', 'ON CONFLICT (txn) DO UPDATE', 'pseudo.consumer.apply'),
    L('l3.sql.up5', '  SET cliente = EXCLUDED.cliente, importe = EXCLUDED.importe, ver_commit_lsn = EXCLUDED.ver_commit_lsn, ver_seq = EXCLUDED.ver_seq'),
    L('l3.sql.up6', '  WHERE (EXCLUDED.ver_commit_lsn, EXCLUDED.ver_seq) > (v.ver_commit_lsn, v.ver_seq);  -- versión igual o menor: no cambia nada', 'pseudo.consumer.skip'),
    L('l3.sql.del.h', '-- Evento d: borrar y dejar un marcador de borrado con su versión'),
    L('l3.sql.del1', 'DELETE FROM ventas_replica WHERE txn = :txn AND (ver_commit_lsn, ver_seq) < (:commit_lsn, :seq);'),
    L('l3.sql.del2', 'INSERT INTO ventas_marcador AS m (txn, ver_commit_lsn, ver_seq, deleted_at) VALUES (:txn, :commit_lsn, :seq, now())'),
    L('l3.sql.del3', '  ON CONFLICT (txn) DO UPDATE SET ver_commit_lsn = EXCLUDED.ver_commit_lsn, ver_seq = EXCLUDED.ver_seq, deleted_at = EXCLUDED.deleted_at'),
    L('l3.sql.del4', '  WHERE (EXCLUDED.ver_commit_lsn, EXCLUDED.ver_seq) > (m.ver_commit_lsn, m.ver_seq);'),
    L('l3.sql.ck.h', '-- Checkpoint en la misma transacción del destino (política same-transaction)'),
    L('l3.sql.ck', 'UPDATE consumidor_checkpoint SET offset_consumidor = :offset, commit_lsn = :commit_lsn;', 'pseudo.checkpoint.persist'),
    L('l3.sql.commit', 'COMMIT;  -- datos y checkpoint se confirman juntos o ninguno', 'sql.target.commit'),
  ],
};

const TX: Listing = {
  kind: 'l3-tx', label: 'Transacción y checkpoint', file: 'transaccion_destino_y_checkpoint.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
  lines: [
    L('l3.tx.hdr', `# ${DISCLAIMER}`),
    L('l3.tx.buf.h', '# Límite transaccional atómico: una transacción de origen = un commit del destino'),
    L('l3.tx.buf', 'buffer[evento.tx].agregar(evento); si buffer[tx].completo(): aplicar(buffer[tx])', 'pseudo.consumer.buffer'),
    L('l3.tx.per.h', '# Un commit por evento: entre dos commits el destino muestra la transacción a medias'),
    L('l3.tx.per', 'para evento en transaccion: destino.aplicar(evento); destino.commit()', 'sql.target.commit'),
    L('l3.tx.ac.h', '# Checkpoint después del commit (after-commit): al menos una vez'),
    L('l3.tx.ac1', 'destino.aplicar(eventos); destino.commit()', 'pseudo.consumer.apply', 'sql.target.commit'),
    L('l3.tx.ac2', 'checkpoint.persistir(offset, commit_lsn, restart_lsn)  # un fallo antes de esta línea provoca reentrega', 'pseudo.checkpoint.persist'),
    L('l3.tx.st.h', '# Checkpoint en la misma transacción (same-transaction): efecto y offset juntos'),
    L('l3.tx.st', 'destino.aplicar(eventos); destino.guardar_checkpoint(offset); destino.commit()', 'sql.target.commit'),
    L('l3.tx.bc.h', '# Checkpoint antes del commit (before-commit, incorrecto): como máximo una vez'),
    L('l3.tx.bc1', 'checkpoint.persistir(offset, commit_lsn, restart_lsn)', 'pseudo.checkpoint.persist'),
    L('l3.tx.bc2', 'destino.aplicar(eventos); destino.commit()  # un fallo antes: el offset ya acredita eventos sin efecto', 'pseudo.consumer.crash'),
    L('l3.tx.fail.h', '# Fallo y recuperación'),
    L('l3.tx.crash', 'fallo del consumidor (antes o después del commit del destino)', 'pseudo.consumer.crash'),
    L('l3.tx.retry', 'al reiniciar: leer checkpoint.offset', 'pseudo.consumer.retry'),
    L('l3.tx.redeliver', 'cola.reentregar_desde(checkpoint.offset + 1)  # entrega al menos una vez', 'pseudo.queue.redeliver'),
  ],
};

export const l3Code: ListingExtension = { listings: [ORDER, UPSERT, TX] };
