/**
 * Identificadores estables de líneas de código ilustrativo (SQL en dialecto PostgreSQL declarado o pseudocódigo).
 * El listado de código se redacta en el Incremento C; aquí solo se fijan los identificadores y su significado.
 */
export const CODE_REFS = {
  // Origen
  'sql.source.begin': 'BEGIN: abre una transacción en el origen',
  'sql.source.insert': 'INSERT INTO ventas …',
  'sql.source.update': 'UPDATE ventas SET … WHERE txn = :key',
  'sql.source.delete': 'DELETE FROM ventas WHERE txn = :key',
  'sql.source.commit': 'COMMIT: los cambios pasan al estado confirmado',
  'sql.source.rollback': 'ROLLBACK: se descartan los cambios',
  'sql.trigger.insert': 'Trigger AFTER INSERT/UPDATE/DELETE → INSERT INTO ventas_changes …',
  // Carga completa
  'sql.fullload.select': 'SELECT * FROM ventas (lectura consistente al corte)',
  'sql.fullload.truncate': 'TRUNCATE ventas_replica',
  'sql.fullload.swap': 'Publicación atómica de la tabla temporal (RENAME / swap)',
  'sql.fullload.insert': 'INSERT INTO ventas_replica …',
  // Incremental
  'sql.incremental.where': 'SELECT * FROM ventas WHERE <cursor> > :watermark',
  'sql.incremental.watermark': 'Actualización del watermark tras la extracción',
  'sql.incremental.tombstone': 'SELECT * FROM ventas_deleted WHERE <cursor> > :watermark',
  'sql.trigger.select': 'SELECT * FROM ventas_changes WHERE change_seq > :watermark ORDER BY change_seq',
  // Snapshot
  'pseudo.snapshot.start': 'Inicio del snapshot: registra la posición del log',
  'pseudo.snapshot.row': 'Lectura de una fila del snapshot y emisión de un evento r',
  'pseudo.snapshot.interrupt': 'Interrupción del snapshot',
  'pseudo.snapshot.resume': 'Reanudación del snapshot',
  'pseudo.snapshot.end': 'Fin del snapshot y transición al log',
  // Conector
  'pseudo.connector.read': 'Lectura del siguiente registro del log desde restartLsn',
  'pseudo.connector.emit': 'Emisión de un evento de cambio a la cola',
  'pseudo.connector.discard': 'Descarte de los cambios de una transacción abortada o ya incluida',
  'pseudo.connector.disconnect': 'Pérdida de conexión del conector',
  'pseudo.connector.reconnect': 'Reconexión y comprobación de retención',
  'pseudo.connector.restart': 'Reinicio del conector desde un checkpoint anterior',
  'pseudo.connector.recovery': 'recovery-required: la posición necesaria ya no existe',
  // Cola
  'pseudo.queue.deliver': 'Entrega de un evento al consumidor',
  'pseudo.queue.duplicate': 'Entrega duplicada del mismo evento',
  'pseudo.queue.reorder': 'Entrega fuera de orden',
  'pseudo.queue.redeliver': 'Reentrega desde el último checkpoint tras un fallo',
  // Consumidor
  'pseudo.consumer.apply': 'Decisión de aplicar el evento (o la transacción completa)',
  'pseudo.consumer.skip': 'Descarte de un evento duplicado u obsoleto',
  'pseudo.consumer.buffer': 'Evento en búfer hasta completar su transacción',
  'pseudo.consumer.reject': 'Rechazo por esquema incompatible: bloquea la replicación',
  'pseudo.consumer.crash': 'Fallo del consumidor',
  'pseudo.consumer.retry': 'Reinicio del consumidor y reentrega',
  // Destino y checkpoint
  'sql.target.commit': 'COMMIT en el destino (ventas_replica)',
  'sql.target.manual': 'Edición manual en el destino',
  'pseudo.checkpoint.persist': 'Persistencia del checkpoint del consumidor y del conector',
  // Retención y reconciliación
  'pseudo.retention.advance': 'Avance de retainedFrom por la política de retención',
  'sql.reconcile.compare': 'Comparación por clave entre esperado y destino',
} as const;

export type CodeRef = keyof typeof CODE_REFS;
