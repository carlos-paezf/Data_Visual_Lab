import type { CodeRef } from '../codeRefs';
import type { CodeLine, Listing, ListingExtension } from '../code';

/**
 * Listados de la línea de trabajo L1 (capítulos 3, 4, 5 y 9): SQL en dialecto PostgreSQL declarado. Son ilustrativos: no se ejecutan.
 * El aviso se repite aquí como texto (importar `DISCLAIMER` de `../code` crearía una dependencia circular al evaluar los módulos).
 */
const NOTICE = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';
const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

const CARGAS: Listing = {
  kind: 'l1-cargas', label: 'Cargas (cap. 3 y 4)', file: 'carga_completa_e_incremental.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('l1c.hdr', `-- ${NOTICE}`),
    L('l1c.full.h', '-- Capítulo 3 · Carga completa con reemplazo atómico'),
    L('l1c.full.begin', 'BEGIN ISOLATION LEVEL REPEATABLE READ;  -- lectura consistente: todas las filas al mismo corte'),
    L('l1c.full.select', 'INSERT INTO ventas_tmp SELECT * FROM ventas;  -- tabla temporal; la publicada no se toca', 'sql.fullload.select'),
    L('l1c.full.swap', 'ALTER TABLE ventas_replica RENAME TO ventas_old; ALTER TABLE ventas_tmp RENAME TO ventas_replica; COMMIT; DROP TABLE ventas_old;  -- publicación en un solo paso', 'sql.fullload.swap'),
    L('l1c.full.fail', '-- si la carga falla: ROLLBACK; DROP TABLE ventas_tmp;  -- la publicada conserva lo anterior'),
    L('l1c.full.trunc.h', '-- Alternativa no atómica con commits separados (autocommit): vaciar e insertar'),
    L('l1c.full.truncate', 'TRUNCATE ventas_replica;  -- con commits separados (autocommit), desde aquí quien consulte ve una tabla vacía; en PostgreSQL TRUNCATE + INSERT dentro de una transacción es atómico, a costa de bloquear a los lectores (ACCESS EXCLUSIVE)', 'sql.fullload.truncate'),
    L('l1c.full.insert', 'INSERT INTO ventas_replica SELECT * FROM ventas;  -- con append no hay TRUNCATE: se suma a lo ya cargado', 'sql.fullload.insert'),
    L('l1c.inc.h', '-- Capítulo 4 · Carga incremental por cursor'),
    L('l1c.inc.where', 'SELECT * FROM ventas WHERE updated_at > :watermark;  -- >= para solapar la fila del límite', 'sql.incremental.where'),
    L('l1c.inc.window', "SELECT * FROM ventas WHERE updated_at > :watermark - interval '40 seconds';  -- ventana de solapamiento"),
    L('l1c.inc.composite', 'SELECT * FROM ventas WHERE (updated_at, txn) > (:wm_ts, :wm_txn) ORDER BY updated_at, txn;  -- cursor compuesto'),
    L('l1c.inc.sequence', 'SELECT * FROM ventas WHERE change_seq > :watermark ORDER BY change_seq;  -- cursor por secuencia'),
    L('l1c.inc.watermark', 'UPDATE etl_control SET watermark = :nuevo_watermark;  -- el mayor valor leído, o el instante de la consulta', 'sql.incremental.watermark'),
    L('l1c.inc.upsert', 'INSERT INTO ventas_replica (txn, cliente, importe) VALUES (:txn, :cliente, :importe) ON CONFLICT (txn) DO UPDATE SET cliente = EXCLUDED.cliente, importe = EXCLUDED.importe;  -- upsert idempotente', 'sql.target.commit'),
  ],
};

const CAPTURA: Listing = {
  kind: 'l1-captura', label: 'Captura (cap. 5 y 9)', file: 'mecanismos_y_eliminaciones.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
  lines: [
    L('l1k.hdr', `-- ${NOTICE}`),
    L('l1k.src.h', '-- Origen: sentencias de la transacción (now() es el inicio de la transacción; clock_timestamp(), el instante de la sentencia)'),
    L('l1k.begin', 'BEGIN;', 'sql.source.begin'),
    L('l1k.insert', 'INSERT INTO ventas (txn, cliente, importe, updated_at) VALUES (:txn, :cliente, :importe, clock_timestamp());', 'sql.source.insert'),
    L('l1k.update', 'UPDATE ventas SET importe = :importe, updated_at = clock_timestamp() WHERE txn = :key;', 'sql.source.update'),
    L('l1k.delete', 'DELETE FROM ventas WHERE txn = :key;  -- eliminación física: no queda fila con marca que el cursor pueda leer', 'sql.source.delete'),
    L('l1k.commit', 'COMMIT;', 'sql.source.commit'),
    L('l1k.rollback', 'ROLLBACK;  -- las filas de ventas_changes escritas por el trigger también se descartan', 'sql.source.rollback'),
    L('l1k.trg.h', '-- Triggers: tabla de cambios dentro de la misma transacción'),
    L('l1k.trg.table', 'CREATE TABLE ventas_changes (change_seq bigserial PRIMARY KEY, op char(1), txn text, antes jsonb, despues jsonb);'),
    L('l1k.trg.fn', "INSERT INTO ventas_changes (op, txn, antes, despues) VALUES (left(TG_OP, 1), COALESCE(NEW.txn, OLD.txn), to_jsonb(OLD), to_jsonb(NEW));  -- cuerpo de registrar_cambio(); OLD en un INSERT requiere PostgreSQL 11+", 'sql.trigger.insert'),
    L('l1k.trg.create', 'CREATE TRIGGER ventas_cambios AFTER INSERT OR UPDATE OR DELETE ON ventas FOR EACH ROW EXECUTE FUNCTION registrar_cambio();'),
    L('l1k.trg.select', 'SELECT * FROM ventas_changes WHERE change_seq > :watermark ORDER BY change_seq;', 'sql.trigger.select'),
    L('l1k.del.h', '-- Eliminaciones en un cursor: dos formas de dejar una marca'),
    L('l1k.del.soft', 'UPDATE ventas SET deleted = true, updated_at = clock_timestamp() WHERE txn = :key;  -- borrado lógico en lugar de DELETE'),
    L('l1k.del.tomb', 'INSERT INTO ventas_deleted (txn, deleted_at) VALUES (OLD.txn, clock_timestamp());  -- tabla de eliminados (tombstone), p. ej. desde un trigger AFTER DELETE'),
    L('l1k.del.select', 'SELECT * FROM ventas_deleted WHERE deleted_at > :watermark;', 'sql.incremental.tombstone'),
    L('l1k.log.h', '-- Log lógico: el decodificador entrega solo transacciones confirmadas'),
    L('l1k.log.read', "SELECT * FROM pg_logical_slot_peek_changes('cdc_slot', NULL, NULL);  -- lee desde la posición del slot; slot creado con el plugin test_decoding (con pgoutput habría que usar pg_logical_slot_peek_binary_changes y sus opciones)", 'pseudo.connector.read'),
  ],
};

/** Los listados de L1 no se resaltan en modo automático (el primero que contiene el `codeRef` es el base): se eligen en el selector. */
export const l1Code: ListingExtension = { listings: [CARGAS, CAPTURA] };
