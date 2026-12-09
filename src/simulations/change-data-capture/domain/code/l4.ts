import type { CodeLine, ListingExtension } from '../code';
import type { CodeRef } from '../codeRefs';

/**
 * Listados de la línea de trabajo L4 (capítulos 13 y 14). Todos son ilustrativos: SQL en dialecto PostgreSQL declarado, pseudocódigo
 * y un JSON de evento; ninguno se ejecuta. Los identificadores de línea llevan el prefijo `l4.`.
 */
/** Mismo aviso que `DISCLAIMER` de `domain/code.ts` (se repite aquí para no crear una importación circular con ese archivo). */
const DISCLAIMER = 'Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium';
const L = (id: string, text: string, ...refs: CodeRef[]): CodeLine => ({ id, text, ...(refs.length ? { refs } : {}) });

export const l4Code: ListingExtension = {
  listings: [
    {
      kind: 'ddl', label: 'DDL', file: 'evolucion_de_esquema.sql', dialect: 'SQL (PostgreSQL declarado)', lang: 'sql', comment: '--',
      lines: [
        L('l4.ddl.hdr', `-- ${DISCLAIMER}`),
        L('l4.ddl.h', '-- Cambios de esquema del productor, uno por variante del capítulo 13'),
        L('l4.ddl.optional', 'ALTER TABLE ventas ADD COLUMN canal text;  -- opcional: admite nulos'),
        L('l4.ddl.required', "ALTER TABLE ventas ADD COLUMN canal text NOT NULL DEFAULT 'web';  -- obligatoria con valor por defecto"),
        L('l4.ddl.type', 'ALTER TABLE ventas ALTER COLUMN importe TYPE numeric(12,2);  -- importe viaja como "110000.00"'),
        L('l4.ddl.rename', 'ALTER TABLE ventas RENAME COLUMN cliente TO customer_id;  -- incompatible para quien lee por nombre'),
        L('l4.ddl.drop', 'ALTER TABLE ventas DROP COLUMN cliente;  -- incompatible para quien lee por posición'),
        L('l4.ddl.note', '-- La DDL no viaja como cambio de datos: el productor anuncia la relación nueva antes del primer evento con el esquema nuevo.'),
        L('l4.ddl.note2', '-- El simulador no incluye un Schema Registry: cada consumidor declara qué versión conoce.'),
      ],
    },
    {
      kind: 'schema-event', label: 'Evento con esquema', file: 'evento_con_esquema.json', dialect: 'JSON ilustrativo', lang: 'json', comment: '#',
      lines: [
        L('l4.evt.hdr', `# ${DISCLAIMER}`),
        L('l4.evt.open', '{'),
        L('l4.evt.id', '  "eventId": "ev-8",'),
        L('l4.evt.op', '  "op": "u",'),
        L('l4.evt.version', '  "schemaVersion": 2,  # el consumidor estricto conoce solo 1 y lo rechaza', 'pseudo.consumer.reject'),
        L('l4.evt.key', '  "businessKey": "T001",'),
        L('l4.evt.after', '  "after": { "txn": "T001", "customer_id": "C01", "importe": 110000, "row_version": 2 },'),
        L('l4.evt.note', '  # tras RENAME: "cliente" ya no existe; quien lee after["cliente"] obtiene nulo'),
        L('l4.evt.position', '  "source": { "table": "ventas", "txId": "C104", "logPosition": 11 }'),
        L('l4.evt.close', '}'),
      ],
    },
    {
      kind: 'retention', label: 'Retención', file: 'comprobacion_de_retencion.pseudo', dialect: 'Pseudocódigo', lang: 'pseudo', comment: '#',
      lines: [
        L('l4.ret.hdr', `# ${DISCLAIMER}`),
        L('l4.ret.disconnect', 'si se pierde la conexion: estado = "desconectado"  # el origen sigue escribiendo', 'pseudo.connector.disconnect'),
        L('l4.ret.advance', 'retenido_desde = max(1, ultima_posicion - ventana + 1)  # avanza con cada escritura', 'pseudo.retention.advance'),
        L('l4.ret.needed', 'necesaria = restart_lsn  # menor posicion de inicio de las transacciones sin confirmar'),
        L('l4.ret.check', 'si necesaria >= retenido_desde: leer_desde(necesaria)  # retraso recuperable', 'pseudo.connector.reconnect'),
        L('l4.ret.stop', 'si no: detener("recovery-required", necesaria, retenido_desde)  # nunca continua en silencio', 'pseudo.connector.recovery'),
        L('l4.ret.snapshot', 'recuperacion: nuevo_snapshot_consistente(posicion = ultima_posicion)', 'pseudo.snapshot.start'),
        L('l4.ret.swap', 'reemplazar_destino(snapshot); checkpoint = (offset, commit_lsn = posicion)', 'pseudo.checkpoint.persist'),
        L('l4.ret.resume', 'continuar_log_desde(posicion + 1); reconciliar_con_el_origen()'),
      ],
    },
  ],
  append: {
    consumer: [
      L('l4.cns.strict', 'politica "estricta": si evento.version_esquema != version_conocida: rechazar(evento); bloquear()  # el evento original se conserva'),
      L('l4.cns.tolerant', 'politica "tolerante": ignorar_columnas_desconocidas(); aplicar_regla_declarada(renombre, tipo)'),
      L('l4.cns.name', 'politica "ingenua por nombre": cliente = evento.after["cliente"]  # nulo si la columna se renombro'),
      L('l4.cns.position', 'politica "ingenua por posicion": cliente, importe = evento.after.valores()[1], [2]  # se desplazan si se elimina una columna'),
    ],
  },
};
