import { incidentInfo } from './engine/incidents/catalog';
import { cop, count, sec } from './engine/processors/context';
import { backlogOf } from './engine/simulate';
import type { Arch, Lane, Op, OpType, SimState, Trace } from './engine/types';

export interface Explanation {
  lane: Lane;
  title: string;
  what: string;
  why: string;
  component: string;
  data: string;
  next: string;
  contrast: string;
}

export const ARCH_NAME: Record<Arch, string> = { batch: 'Batch', micro: 'Microbatch', stream: 'Streaming' };
export const LANE_NAME: Record<Lane, string> = { ...ARCH_NAME, source: 'Fuente', win: 'Ventanas' };

/** Nombre corto de cada operación (historial, línea de tiempo y "qué sigue"). */
export const OP_LABEL: Record<OpType, string> = {
  generate: 'generar evento', ingest: 'ingerir registro', append: 'guardar en staging',
  trigger: 'activar lote', trigger_skip: 'scheduler sin ejecución', read_batch: 'leer lote',
  enqueue: 'encolar en el broker', dequeue: 'consumir (poll)', validate: 'validar', reject: 'rechazar',
  dedup: 'detectar duplicado', transform: 'transformar', aggregate: 'agregar', persist: 'escribir en el destino',
  publish: 'publicar resultado', ack: 'confirmar offset (commit)', retry: 'reintentar',
  crash: 'fallo del procesador', recover: 'recuperación', sink_down: 'destino caído', sink_up: 'destino disponible',
  capacity: 'cambio de capacidad', drop: 'evento perdido', backpressure: 'backpressure', release: 'reanudar productor',
  incident: 'incidente', arm: 'incidente armado', window_open: 'abrir ventana', window_assign: 'asignar a ventana',
  watermark: 'avanzar watermark', window_emit: 'cerrar y emitir ventana', window_update: 'corregir ventana',
  late_drop: 'descartar tardío', late_side: 'tardío a salida lateral',
  window_merge: 'fusionar sesiones', window_retract: 'retirar aporte no confirmado', rebalance: 'rebalancear particiones',
};

interface Parts { what: string; why: string; component: string }

const recLabel = (op: Op, trace: Trace) => {
  const ids = op.recs ?? (op.rec ? [op.rec] : []);
  if (!ids.length) return 'Ningún registro individual; afecta al componente.';
  const total = ids.reduce((a, id) => a + Math.max(0, trace.byId[id]?.value ?? 0), 0);
  if (ids.length === 1) {
    const e = trace.byId[ids[0]];
    return `${e.id} · ${e.value === null ? 'sin amount' : cop(e.value)} · event time ${sec(e.eventTime)} · llegada ${sec(e.arrival)}.`;
  }
  return `${ids.length} registros (${ids.slice(0, 6).join(', ')}${ids.length > 6 ? '…' : ''}) por ${cop(total)}.`;
};

function batchParts(op: Op, s: SimState, micro: boolean): Parts {
  const P = s.pipes[micro ? 'micro' : 'batch'];
  const every = sec(P.sched.interval);
  const proc = micro ? 'Microbatch Processor' : 'Batch Processor';
  switch (op.type) {
    case 'ingest': return {
      what: `La capa de ingesta recibe ${op.rec}, lo identifica y le asigna su timestamp de llegada.`,
      why: 'Todo registro debe quedar identificado y fechado antes de almacenarse: es la base de su trazabilidad.',
      component: 'Ingestion Layer',
    };
    case 'append': return {
      what: `${op.rec} se guarda en el almacenamiento temporal. Está disponible, pero no se procesa. Pendientes: ${P.n.BUFFERED}.`,
      why: `En ${micro ? 'Microbatch' : 'Batch'} la llegada de un dato no dispara cómputo: se espera la condición del scheduler (cada ${every}).`,
      component: 'Staging Area',
    };
    case 'trigger': return {
      what: `Se cumple la condición del scheduler. Se crea el lote ${op.batch} con ${count(op.recs?.length ?? 0, 'registro pendiente', 'registros pendientes')}.`,
      why: `El reloj alcanzó la ejecución programada (intervalo de ${every}). Lo que llegue después esperará al siguiente lote.`,
      component: 'Batch Scheduler',
    };
    case 'trigger_skip': return {
      what: `El scheduler se activa pero no inicia un lote: ${op.note}.`,
      why: 'Un lote solo arranca si hay registros pendientes y el procesador está libre y disponible.',
      component: 'Batch Scheduler',
    };
    case 'read_batch': return {
      what: `El procesador lee ${op.batch} completo desde staging: ${count(op.recs?.length ?? 0, 'registro pasa', 'registros pasan')} a procesamiento${(op.recs?.length ?? 0) === 1 ? '' : ' juntos'}.`,
      why: 'El arranque del job tiene un costo fijo que se reparte entre todos los registros del lote.',
      component: `${proc} · lectura`,
    };
    case 'validate': return {
      what: `${op.rec} supera las reglas de estructura y dominio.`,
      why: 'Validar antes de transformar evita propagar datos defectuosos al agregado.',
      component: 'Data Validation',
    };
    case 'reject': return {
      what: `${op.rec} es rechazado: ${op.data?.reason}.`,
      why: 'Incumple una regla de calidad. Se aparta y queda registrado; no participa del resultado.',
      component: 'Data Validation',
    };
    case 'dedup': return {
      what: `${op.rec} es un duplicado: su tx_id ya fue procesado. Se descarta.`,
      why: 'Sin esta verificación la misma venta se contaría dos veces.',
      component: 'Data Validation · duplicados',
    };
    case 'transform': return {
      what: `${op.rec} se normaliza: monto a entero en COP, canal en mayúsculas, fecha en ISO 8601.`,
      why: 'El destino exige un esquema uniforme sin importar el canal de origen.',
      component: 'Data Transformation',
    };
    case 'aggregate': return {
      what: `${op.rec} se suma al agregado del lote: ${P.agg.count} registros, ${cop(P.agg.total)}. Aún no es visible para el negocio.`,
      why: 'El agregado se calcula sobre el lote completo y se publica una sola vez al final.',
      component: 'Aggregation',
    };
    case 'persist': return {
      what: op.data?.again
        ? `Segunda escritura de ${op.batch}: ${op.note}.`
        : `${(op.recs?.length ?? 0) === 1 ? 'Se escribe' : 'Se escriben'} ${count(op.recs?.length ?? 0, 'fila', 'filas')} de ${op.batch} en el destino.`,
      why: 'El resultado debe ser durable antes de considerarse publicado.',
      component: 'Data Sink',
    };
    case 'publish': return {
      what: `${op.batch} finaliza. El dashboard pasa a ${P.dash.count} transacciones y ${cop(P.dash.total)}.`,
      why: `El lote se activó antes, pero su resultado es visible solo ahora: activación y finalización son instantes distintos.`,
      component: 'Analytics Dashboard',
    };
    case 'retry': return {
      what: `Reintento: ${op.note}.`,
      why: 'Un fallo transitorio se resuelve repitiendo la operación tras una espera, sin perder el lote.',
      component: op.data?.reason === 'ingest' ? 'Ingestion Layer' : 'Data Sink',
    };
    case 'crash': return {
      what: op.batch ? `El procesador falla durante ${op.batch}. El lote se aborta y sus registros vuelven a staging.` : 'El procesador se detiene. No había lote en curso.',
      why: 'Un lote es una unidad de trabajo: si no termina, se descarta lo hecho y se repite completo.',
      component: proc,
    };
    case 'recover': return {
      what: 'El procesador vuelve a estar disponible y retoma el trabajo pendiente.',
      why: 'Los registros siguen en staging: nada se perdió, solo se retrasó. Repetir el lote es seguro porque su escritura es atómica: lo no confirmado nunca fue visible.',
      component: proc,
    };
    case 'sink_down': return { what: 'El destino deja de aceptar escrituras.', why: 'Simula una caída del almacenamiento.', component: 'Data Sink' };
    case 'sink_up': return { what: 'El destino vuelve a aceptar escrituras.', why: 'Las escrituras en reintento podrán completarse.', component: 'Data Sink' };
    case 'capacity': return {
      what: `Cambia la capacidad: ${op.note}.`,
      why: 'El tiempo de servicio depende de los recursos disponibles.',
      component: proc,
    };
    case 'arm': return { what: `Incidente preparado: ${op.note}.`, why: 'Se manifestará en la próxima operación afectada.', component: 'Inyección de incidentes' };
    default: return { what: op.note ?? '', why: '', component: proc };
  }
}

function streamParts(op: Op, s: SimState, trace: Trace): Parts {
  const P = s.pipes.stream;
  const delivery = trace.config.stream.delivery;
  switch (op.type) {
    case 'enqueue': return {
      what: `El productor serializa ${op.rec} y lo publica en el topic "ventas", partición ${op.data?.partition}, offset ${op.data?.offset}.`,
      why: 'El broker desacopla a productores y consumidores: el evento queda en un log durable, ordenado dentro de su partición (no entre particiones).',
      component: 'Event Producer → Event Broker',
    };
    case 'dequeue': return {
      what: `El consumidor ${op.data?.consumer} obtiene ${op.rec} (offset ${op.data?.offset}) y lo deserializa.`,
      why: 'El consumidor está siempre activo: toma el siguiente offset disponible sin esperar un reloj.',
      component: 'Consumer',
    };
    case 'validate': return {
      what: `${op.rec} supera las reglas de estructura y dominio.`,
      why: 'Cada evento se valida individualmente en cuanto se consume.',
      component: 'Data Validation',
    };
    case 'reject': return {
      what: `${op.rec} es rechazado: ${op.data?.reason}. Se envía a la dead letter queue.`,
      why: 'Un evento inválido no debe detener el flujo: se aparta y el consumidor continúa.',
      component: 'Data Validation',
    };
    case 'dedup': return {
      what: `${op.rec} es un duplicado: su tx_id ya está en el estado. Se descarta.`,
      why: 'El procesador mantiene estado (tx_id vistos) para reconocer reentregas.',
      component: 'Data Validation · duplicados',
    };
    case 'transform': return {
      what: `${op.rec} se normaliza: monto a entero en COP, canal en mayúsculas, fecha en ISO 8601.`,
      why: 'La misma transformación que en Batch, aplicada evento por evento.',
      component: 'Stream Processor',
    };
    case 'aggregate': return {
      what: `El estado acumulado se actualiza con ${op.rec}: ${P.agg.count} transacciones, ${cop(P.agg.total)}.`,
      why: 'Agregación con estado: el resultado se mantiene en memoria y cambia con cada evento.',
      component: 'Stateful Aggregation',
    };
    case 'persist': return {
      what: op.data?.again ? `Segunda escritura de ${op.rec}: ${op.note}.`
        : op.data?.staged ? `${op.rec} se escribe dentro de una transacción; todavía no es visible.`
          : `La fila de ${op.rec} se escribe en el destino.`,
      why: op.data?.staged ? 'Exactly-once: la escritura y el offset se confirmarán juntos o no se confirmarán.' : 'El resultado debe ser durable antes de confirmar el evento.',
      component: 'Data Sink',
    };
    case 'publish': {
      const lat = op.rec ? op.t - trace.byId[op.rec].arrival : 0;
      return {
        what: `El dashboard se actualiza: ${P.dash.count} transacciones y ${cop(P.dash.total)}. Latencia de ${op.rec}: ${sec(lat)}.`,
        why: 'Cada evento procesado actualiza el indicador sin esperar a los demás.',
        component: 'Analytics Dashboard',
      };
    }
    case 'ack': return {
      what: op.data?.early
        ? `El offset ${op.data.offset} se confirma ANTES de procesar ${op.rec}.`
        : `El consumidor confirma el offset ${op.data?.offset}. El evento sigue en el log: consumir no lo elimina.`,
      why: op.data?.early
        ? 'At-most-once: si el consumidor falla ahora, el evento no se volverá a entregar.'
        : delivery === 'exactly-once'
          ? 'El offset se confirma en la misma transacción que la escritura.'
          : 'At-least-once: se confirma después de procesar; un fallo previo provoca reentrega.',
      component: 'Consumer · offsets',
    };
    case 'retry': return {
      what: `Reintento: ${op.note}.`,
      why: 'Un fallo transitorio se resuelve repitiendo la operación; el consumidor queda ocupado mientras tanto.',
      component: op.data?.reason === 'produce' ? 'Event Producer' : 'Data Sink',
    };
    case 'crash': return {
      what: `El consumidor ${op.data?.consumer} falla. ${op.note}.`,
      why: op.data?.fate === 'lost'
        ? 'At-most-once confirmó el offset antes de procesar: el sistema no lo reentregará. Solo una conciliación con el origen detectaría la falta.'
        : op.data?.fate === 'requeue'
          ? 'El offset no se confirmó: el estado vuelve al último checkpoint y el evento se entregará de nuevo.'
          : 'El estado en memoria se pierde y se restaura desde el último checkpoint.',
      component: 'Consumer / Stream Processor',
    };
    case 'recover': return {
      what: `El consumidor ${op.data?.consumer} se recupera: ${op.note}.`,
      why: 'El offset confirmado es el punto de reanudación; el log conserva todo lo posterior.',
      component: 'Consumer',
    };
    case 'drop': return {
      what: `${op.rec} se pierde: ${op.data?.reason}.`,
      why: 'La política vigente permite la pérdida a cambio de no bloquear ni reintentar.',
      component: 'Event Producer',
    };
    case 'backpressure': return {
      what: `La cola está llena. El productor retiene ${op.rec} : la espera se traslada al origen.`,
      why: 'Backpressure: la presión se propaga hacia atrás en lugar de acumular sin límite. Aquí se modela como un buffer acotado; en un log como Kafka el productor no se frena por un consumidor lento: crece el lag, y el backpressure actúa dentro del motor de procesamiento.',
      component: 'Event Producer ← Event Broker',
    };
    case 'release': return {
      what: `Se liberó espacio. El productor reanuda con ${op.rec}.`,
      why: 'El consumidor avanzó un offset, así que la cola admite un evento más.',
      component: 'Event Producer',
    };
    case 'rebalance': return {
      what: `El grupo de consumidores reasigna las particiones: ${(op.data?.assign ?? []).map((c, p) => `P${p} → ${c < 0 ? 'sin dueño' : `C${c}`}`).join(', ')}.`,
      why: 'Cada partición tiene un único consumidor dueño. Cuando un consumidor cae o vuelve, el grupo reparte de nuevo; el nuevo dueño reanuda desde el último offset confirmado, por lo que lo no confirmado se reprocesa. Modelo simplificado: no reproduce el protocolo de ninguna plataforma.',
      component: 'Consumer Group',
    };
    case 'sink_down': return { what: 'El destino deja de aceptar escrituras.', why: 'Simula una caída del almacenamiento.', component: 'Data Sink' };
    case 'sink_up': return { what: 'El destino vuelve a aceptar escrituras.', why: 'Las escrituras en reintento podrán completarse.', component: 'Data Sink' };
    case 'capacity': return { what: `Cambia la capacidad: ${op.note}.`, why: 'El tiempo de servicio depende de los recursos disponibles.', component: 'Stream Processor' };
    case 'arm': return { what: `Incidente preparado: ${op.note}.`, why: 'Se manifestará en la próxima operación afectada.', component: 'Inyección de incidentes' };
    default: return { what: op.note ?? '', why: '', component: 'Stream Processor' };
  }
}

function winParts(op: Op, s: SimState, trace: Trace): Parts {
  const w = trace.config.windows;
  const mode = w.timeMode === 'event' ? 'Event Time' : 'Processing Time';
  switch (op.type) {
    case 'window_open': return {
      what: `Se abre la ventana ${op.data?.window}: [${sec(op.data?.start ?? 0)}, ${sec(op.data?.end ?? 0)}).`,
      why: `Llegó el primer evento cuyo ${mode} cae en ese intervalo.`,
      component: 'Window Assigner',
    };
    case 'window_assign': return {
      what: `${op.rec} se asigna a ${op.data?.window} y actualiza su agregado.`,
      why: `La asignación usa el ${mode} del evento${w.type === 'sliding' ? '; en ventanas deslizantes puede pertenecer a varias' : ''}.`,
      component: 'Window Assigner · estado por ventana',
    };
    case 'watermark': return {
      what: `El watermark avanza a ${sec(op.data?.watermark ?? 0)}.`,
      why: 'Es una estimación: "no espero eventos con Event Time anterior". No es una garantía; pueden llegar tardíos.',
      component: 'Watermark Generator',
    };
    case 'window_emit': return {
      what: `Se cierra ${op.data?.window} y se publica su resultado: ${op.data?.count} transacciones, ${cop(op.data?.total ?? 0)}.`,
      why: w.timeMode === 'event' ? 'El watermark alcanzó el fin de la ventana.' : 'El reloj del sistema alcanzó el fin de la ventana.',
      component: 'Window Trigger',
    };
    case 'window_update': return {
      what: `${op.rec} llegó tarde, pero dentro del allowed lateness. Se corrige el resultado ya publicado de ${op.data?.window}.`,
      why: 'El resultado anterior era provisional: los consumidores deben aceptar correcciones.',
      component: 'Late Data Handling',
    };
    case 'late_drop': return {
      what: op.data?.partial ? `${op.note}.` : `${op.rec} llegó tarde y se descarta. Su ventana ya emitió.`,
      why: 'Se privilegia un resultado estable sobre la completitud.',
      component: 'Late Data Handling',
    };
    case 'late_side': return {
      what: op.data?.partial ? `${op.note}.` : `${op.rec} llegó tarde y se deriva a una salida lateral.`,
      why: 'No altera el resultado publicado; un proceso posterior (a menudo batch) lo reprocesa.',
      component: 'Late Data Handling · side output',
    };
    case 'window_merge': return {
      what: `El evento queda a distancia ≤ gap de dos sesiones abiertas: ${op.data?.from} se fusiona con ${op.data?.window}.`,
      why: 'Una sesión agrupa actividad sin pausas mayores al gap. Si un evento (a menudo fuera de orden) llena el hueco entre dos sesiones, en realidad eran una sola.',
      component: 'Window Operator',
    };
    case 'window_retract': return {
      what: `El aporte de ${op.rec} se retira de sus ventanas.`,
      why: 'El consumidor falló antes de confirmar el evento. El estado del operador retrocede al último checkpoint junto con el offset; al reprocesarse, el evento se asignará de nuevo. Así no se cuenta dos veces.',
      component: 'Window Operator · checkpoint',
    };
    case 'reject': return { what: `${op.rec} es inválido y no entra a ninguna ventana.`, why: 'Solo los registros válidos se agregan.', component: 'Data Validation' };
    default: return { what: op.note ?? '', why: `Watermark actual: ${sec(s.win.watermark)}.`, component: 'Ventanas' };
  }
}

function contrast(lane: Lane, s: SimState, trace: Trace): string {
  const b = s.pipes.batch;
  const st = s.pipes.stream;
  if (lane === 'batch' || lane === 'micro') {
    const me = s.pipes[lane];
    return `Streaming ya publicó ${st.dash.count} transacciones (${cop(st.dash.total)}); ${ARCH_NAME[lane]} publicó ${me.dash.count} (${cop(me.dash.total)}) y tiene ${backlogOf(me)} en espera.`;
  }
  if (lane === 'stream') {
    return `Batch tiene ${backlogOf(b)} registros acumulados y ha publicado ${b.dash.count} (${cop(b.dash.total)}); su próxima ejecución es en t = ${sec(b.sched.nextRun)}.`;
  }
  if (lane === 'win') {
    return trace.config.windows.timeMode === 'event'
      ? 'Con Processing Time el mismo evento se asignaría según su hora de llegada: más simple, pero el resultado depende de los retrasos de la red.'
      : 'Con Event Time el evento se asignaría según cuándo ocurrió: resultado reproducible para los eventos que llegan antes del watermark, a costa de esperarlo.';
  }
  return `Batch lo almacenará a la espera del scheduler (t = ${sec(b.sched.nextRun)}); Streaming lo encola y su consumidor lo toma en cuanto esté libre.`;
}

function nextText(op: Op, trace: Trace): string {
  for (let j = op.i + 1; j < trace.ops.length; j++) {
    const n = trace.ops[j];
    if (n.lane !== op.lane) continue;
    const target = n.batch ?? n.rec ?? n.data?.window ?? '';
    return `En t = ${sec(n.t)}: ${OP_LABEL[n.type]}${target ? ` (${target})` : ''}.`;
  }
  return 'No quedan operaciones para esta arquitectura en el escenario.';
}

/** Explicación contextual derivada de la operación en curso y del estado real de la simulación. */
export function explain(op: Op, s: SimState, trace: Trace): Explanation {
  let parts: Parts;
  if (op.lane === 'source') {
    if (op.type === 'incident' && op.data?.incident) {
      const info = incidentInfo(op.data.incident);
      parts = { what: `Incidente inyectado: ${info.label}. ${info.cause}`, why: `${info.impact} Mitigación: ${info.mitigation}`, component: info.component };
    } else {
      const e = trace.byId[op.rec as string];
      const disorder = e.eventTime < e.arrival ? ` Ocurrió en t = ${sec(e.eventTime)}, pero llega en t = ${sec(e.arrival)}.` : '';
      parts = {
        what: `La fuente genera ${e.id}: una compra por ${e.value === null ? '(sin monto)' : cop(e.value)} en el canal ${e.channel}.${disorder}`,
        why: 'Los canales digitales emiten transacciones a medida que ocurren; la fuente entrega una copia lógica idéntica a cada arquitectura.',
        component: 'Data Source',
      };
    }
  } else if (op.lane === 'win') parts = winParts(op, s, trace);
  else if (op.lane === 'stream') parts = streamParts(op, s, trace);
  else parts = batchParts(op, s, op.lane === 'micro');

  return {
    lane: op.lane,
    title: `${LANE_NAME[op.lane]} · ${OP_LABEL[op.type]}`,
    ...parts,
    data: recLabel(op, trace),
    next: nextText(op, trace),
    contrast: contrast(op.lane, s, trace),
  };
}
