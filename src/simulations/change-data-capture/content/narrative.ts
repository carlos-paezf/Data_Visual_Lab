import type { LogRecord, LogType, Operation } from '../domain';
import { ACTOR_LABEL, fmtInt } from './format';
import { isMasked, maskedEffectText, maskedNoteText, maskRuleFor, outcomeHidden } from './mask';

export { isMasked } from './mask';

/** Etiqueta corta de cada tipo de operación (`actor.kind`). */
export const OP_LABEL: Readonly<Record<string, string>> = {
  'source.begin': 'Abrir transacción', 'source.insert': 'INSERT en el origen', 'source.update': 'UPDATE en el origen', 'source.delete': 'DELETE en el origen',
  'source.commit': 'COMMIT en el origen', 'source.rollback': 'ROLLBACK en el origen',
  'snapshot.start': 'Iniciar lectura inicial', 'snapshot.row': 'Leer una fila', 'snapshot.end': 'Terminar lectura inicial', 'snapshot.interrupt': 'Interrumpir snapshot', 'snapshot.resume': 'Reanudar snapshot', 'snapshot.fail': 'Fallo de la carga',
  'extractor.query': 'Consulta de extracción', 'connector.read': 'Leer el log', 'connector.emit': 'Emitir evento', 'connector.discard': 'Descartar transacción', 'connector.rollback-seen': 'Descartar transacción',
  'connector.disconnect': 'Conector desconectado', 'connector.reconnect': 'Reconectar conector', 'connector.restart': 'Reiniciar conector', 'connector.recovery-required': 'Recuperación requerida',
  'queue.deliver': 'Entregar evento', 'queue.duplicate': 'Entrega duplicada', 'queue.reorder': 'Entrega fuera de orden', 'queue.redeliver': 'Reentrega de eventos',
  'consumer.buffer': 'Retener en el búfer', 'consumer.apply': 'Decidir aplicar', 'consumer.skip-duplicate': 'Omitir duplicado', 'consumer.skip-stale': 'Omitir obsoleto', 'consumer.reject': 'Rechazar evento',
  'consumer.crash': 'Fallo del consumidor', 'consumer.retry': 'Reinicio del consumidor', 'consumer.supersede': 'Sustituir por nuevo snapshot',
  'target.commit': 'Confirmar la carga en el destino', 'target.truncate': 'Vaciar el destino', 'target.manual-edit': 'Edición manual en el destino', 'checkpoint.persist': 'Persistir checkpoint', 'retention.advance': 'Avanzar la retención',
};

/** Por qué ocurre cada tipo de operación (texto didáctico fijo; las cifras de la operación están en `effect`). */
export const OP_WHY: Readonly<Record<string, string>> = {
  'source.begin': 'Una transacción agrupa sentencias: ninguna es visible para otras sesiones hasta su desenlace.',
  'source.insert': 'La sentencia agrega la fila dentro de la transacción abierta y queda escrita en el log; el estado confirmado todavía no cambia (lectura confirmada).',
  'source.update': 'La sentencia modifica la fila dentro de la transacción abierta; el log registra la imagen anterior y la posterior, pero el estado confirmado aún no cambia.',
  'source.delete': 'La sentencia elimina la fila dentro de la transacción abierta. La fila desaparece de la tabla, pero el log conserva la imagen anterior: es la única huella del borrado.',
  'source.commit': 'El COMMIT hace visibles todos los cambios de la transacción a la vez: el estado confirmado cambia en un solo paso.',
  'source.rollback': 'El ROLLBACK descarta los cambios de la transacción: el estado confirmado no cambia, aunque sus sentencias quedaron escritas en el log.',
  'snapshot.start': 'Una lectura consistente fija el estado de la tabla en una posición del log para sembrar o reemplazar el destino.',
  'snapshot.row': 'Cada fila leída viaja hacia el destino con la versión que tenía en el corte.',
  'snapshot.end': 'Terminada la lectura, el destino refleja el estado confirmado del corte.',
  'extractor.query': 'La extracción por cursor solo ve las filas cuya marca supera al watermark: lo que no deja marca (un DELETE) no se ve.',
  'connector.read': 'El conector lee el log en orden de posición; retiene las sentencias hasta conocer el desenlace de su transacción.',
  'connector.emit': 'Al leer el COMMIT, el conector emite un evento por cada cambio de la transacción, con imagen anterior y posterior.',
  'connector.discard': 'Al leer el ROLLBACK, el conector descarta lo que retuvo de esa transacción: nunca se emite.',
  'queue.deliver': 'La cola entrega el evento con un offset propio (distinto de la posición del log).',
  'consumer.buffer': 'Con límite transaccional atómico, el consumidor espera todos los eventos de la transacción antes de aplicarla.',
  'consumer.apply': 'El consumidor decide aplicar los eventos en un solo commit del destino.',
  'target.commit': 'El destino confirma sus propios cambios; solo entonces son visibles en la tabla réplica.',
  'checkpoint.persist': 'Tras confirmar el efecto en el destino se persiste el checkpoint: hasta aquí no hay que repetir nada.',
  'connector.restart': 'El conector vuelve a leer desde su restartLsn: el menor inicio de las transacciones que el consumidor aún no confirmó, o la posición siguiente a la última leída; por eso puede re-capturar cambios ya entregados.',
  'connector.recovery-required': 'La posición necesaria ya no está retenida: el conector se detiene en lugar de continuar con huecos. Si un nuevo snapshot no recupera la posición, el estado final sigue siendo de recuperación requerida.',
  'consumer.supersede': 'Lo que el consumidor tenía pendiente (en cola, en vuelo o retenido) queda sustituido y sin efecto: se vuelve a entregar o lo reemplaza un nuevo snapshot.',
  'retention.advance': 'La política de retención avanza la primera posición disponible; el historial original no cambia.',
};

export const opId = (op: Pick<Operation, 'actor' | 'kind'>): string => `${op.actor}.${op.kind}`;
export const opLabel = (op: Pick<Operation, 'actor' | 'kind'>): string => OP_LABEL[opId(op)] ?? `${ACTOR_LABEL[op.actor] ?? op.actor}: ${op.kind}`;

/**
 * Rótulo, efecto, nota y «por qué» de una operación bajo el candado. Todas las superficies textuales los toman de aquí
 * (véase `content/mask.ts`): sustituyen los rótulos de tipo veredicto por rótulos neutros cuando su clave está oculta.
 */
export function maskedLabel(op: Operation, hidden: ReadonlySet<string>): string {
  return maskRuleFor(op, hidden)?.label ?? opLabel(op);
}
export function maskedEffect(op: Operation, hidden: ReadonlySet<string>): string {
  return maskedEffectText(op, hidden);
}
export function maskedNote(op: Operation, hidden: ReadonlySet<string>): string | null {
  return hidden.has('narrative:why') ? null : maskedNoteText(op, hidden);
}
export function maskedWhy(op: Operation, hidden: ReadonlySet<string>): string | null {
  if (hidden.has('narrative:why') || isMasked(op, hidden)) return null;
  return OP_WHY[opId(op)] ?? null;
}

/** Tipo de registro del log; con `log:outcome` oculto, COMMIT y ROLLBACK se muestran como «FIN». */
export const maskedType = (type: LogType, hidden: ReadonlySet<string>): string => (outcomeHidden(hidden) && (type === 'COMMIT' || type === 'ROLLBACK') ? 'FIN' : type);

export function recordText(r: LogRecord, hidden: ReadonlySet<string>): string {
  const t = maskedType(r.type, hidden);
  if (r.type === 'INSERT') return `${t} ${r.key} · ${r.after?.cliente} · ${fmtInt(r.after?.importe ?? 0)}`;
  if (r.type === 'UPDATE') return `${t} ${r.key} · ${fmtInt(r.before?.importe ?? 0)} → ${fmtInt(r.after?.importe ?? 0)}`;
  if (r.type === 'DELETE') return `${t} ${r.key} · ${fmtInt(r.before?.importe ?? 0)}`;
  return `${t} ${r.txId}`;
}

