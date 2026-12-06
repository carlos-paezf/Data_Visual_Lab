import { incidentInfo } from './engine/incidents/catalog';
import { cop, sec } from './engine/processors/context';
import { MAX_AMOUNT, rawPayload, transformPayload } from './engine/processors/rules';
import type { Arch, Op, SimState, Trace } from './engine/types';

/**
 * Narrativa visual de una operación. Todo se deriva de la operación y del estado del motor:
 *  - transform: el registro antes y después.
 *  - decision:  cada condición evaluada, con su resultado.
 *  - waiting:   la condición que falta para que el trabajo continúe.
 *  - failure:   las consecuencias observables del fallo.
 */
export type Narrative =
  | { kind: 'transform'; rows: { field: string; before: string; after: string; changed: boolean }[] }
  | { kind: 'decision'; checks: { condition: string; values: string; ok: boolean }[]; outcome: string }
  | { kind: 'waiting'; condition: string; progress: string }
  | { kind: 'failure'; consequences: string[] };

const show = (v: string | number | null | undefined) => (v === undefined ? '(ausente)' : v === null ? 'null' : typeof v === 'string' ? `"${v}"` : String(v));

function validation(op: Op, trace: Trace): Narrative | null {
  const e = trace.byId[op.rec as string];
  if (!e) return null;
  const failed = op.type === 'validate' ? null : op.data?.rule ?? null;
  const dedup = trace.config.dedup;
  const order = ['structure', 'domain', ...(dedup ? ['duplicate'] : [])] as const;
  const checks: { condition: string; values: string; ok: boolean }[] = [];
  for (const rule of order) {
    const ok = rule !== failed;
    if (rule === 'structure') checks.push({ condition: 'amount está presente', values: `amount = ${show(e.value)}`, ok });
    if (rule === 'domain') checks.push({ condition: `0 < amount ≤ ${MAX_AMOUNT.toLocaleString('es-CO')}`, values: `amount = ${show(e.value)}`, ok });
    if (rule === 'duplicate') checks.push({ condition: 'tx_id no procesado antes', values: `tx_id = "${e.txId}"`, ok });
    // Las reglas se evalúan en orden y la primera que falla detiene la validación.
    if (!ok) break;
  }
  const outcome = failed === null
    ? 'Todas las reglas se cumplen: el registro continúa a la transformación.'
    : failed === 'duplicate'
      ? 'Duplicado: se descarta sin sumar al agregado. Queda contabilizado como duplicado.'
      : `Regla incumplida: el registro se rechaza${op.lane === 'stream' ? ' y se envía a la cola de errores (dead letter)' : ''}. No suma al agregado y queda contabilizado.`;
  return { kind: 'decision', checks, outcome };
}

function failure(op: Op, s: SimState, trace: Trace): Narrative | null {
  const arch = op.lane as Arch;
  const cfg = trace.config;
  const out: string[] = [];
  if (op.type === 'crash') {
    if (op.lane === 'stream') {
      if (op.data?.fate === 'requeue') {
        out.push(`${op.rec} no estaba confirmado: se volverá a entregar al recuperarse o tras el rebalanceo.`);
        out.push(s.pipes.stream.sink.idempotent || cfg.stream.delivery === 'exactly-once'
          ? 'El destino absorbe la reescritura: no habrá fila duplicada.'
          : 'Si su fila ya se había escrito, la reentrega producirá una fila duplicada en el destino.');
      } else if (op.data?.fate === 'lost') {
        out.push(`${op.rec} se pierde: su offset se confirmó antes de procesarlo (at-most-once).`);
        out.push('Queda contabilizado como no completado; el total publicado no lo incluirá.');
      } else if (op.data?.fate === 'kept') {
        out.push(`La fila de ${op.rec} ya era durable: no se reprocesa.`);
      } else {
        out.push('No había evento en curso: no se pierde ni se repite trabajo.');
      }
      out.push('Los eventos que sigan llegando se acumulan en el broker: crece el consumer lag hasta que otro consumidor tome la partición.');
    } else {
      out.push(op.batch
        ? `${op.batch} se aborta completo: sus ${op.recs?.length ?? 0} registros vuelven a staging y nada parcial queda en el destino (escritura atómica).`
        : 'No había lote en curso: no se pierde trabajo.');
      out.push('Los registros esperan en staging hasta la siguiente ejecución tras la recuperación: su latencia aumenta.');
    }
  } else if (op.type === 'drop') {
    out.push(`${op.rec} no se procesa. Causa: ${op.data?.reason ?? 'descartado'}.`);
    out.push('No desaparece en silencio: queda contabilizado como «no completado» y el valor publicado no lo incluye.');
  } else if (op.type === 'sink_down') {
    out.push('El destino no acepta escrituras: lo ya procesado no puede publicarse.');
    out.push('Las escrituras se reintentan; mientras tanto el dashboard muestra datos atrasados.');
  } else if (op.type === 'retry') {
    out.push(`La escritura de ${op.rec ?? op.batch ?? 'este trabajo'} se reintenta.`);
    out.push(arch !== 'stream' ? 'El lote se escribe de forma atómica: el reintento sustituye lo que estaba en pre-commit y no duplica filas.'
      : s.pipes.stream.sink.idempotent ? 'El destino es idempotente: el reintento no duplica filas.' : 'Sin idempotencia, un reintento tras una confirmación perdida duplica la fila.');
  } else if (op.type === 'capacity') {
    out.push(`La capacidad de proceso se divide por ${op.data?.factor ?? s.pipes[arch]?.capFactor ?? '—'}: cada registro tarda más.`);
    out.push('Si la entrada supera la nueva capacidad, el trabajo pendiente crecerá hasta que la capacidad se recupere.');
  } else if (op.type === 'rebalance') {
    out.push('Las particiones se reasignan entre los consumidores activos.');
    out.push('Lo leído y no confirmado por el consumidor anterior se entrega de nuevo al nuevo dueño (reprocesamiento).');
  } else if (op.type === 'window_retract') {
    out.push(`El aporte de ${op.rec} a las ventanas se retira: el estado del operador vuelve a su último checkpoint.`);
    out.push('Cuando el evento se reentregue, volverá a asignarse; así no cuenta dos veces.');
  } else if (op.type === 'incident' && op.data?.incident) {
    const info = incidentInfo(op.data.incident);
    out.push(info.impact);
    out.push(`Mitigación: ${info.mitigation}`);
  } else if (op.type === 'late_drop') {
    out.push(op.data?.partial ? `${op.rec} pertenece a varias ventanas deslizantes: una ya había emitido y su resultado publicado no lo incluye; las que siguen abiertas sí lo suman.`
      : `${op.rec} llegó después de que su ventana emitiera: el resultado ya publicado no lo incluye.`);
  }
  return out.length ? { kind: 'failure', consequences: out } : null;
}

function waiting(op: Op, s: SimState, trace: Trace): Narrative | null {
  const cfg = trace.config;
  if (op.type === 'append' || op.type === 'ingest') {
    const arch = op.lane as Arch;
    if (arch === 'stream') return null;
    const P = s.pipes[arch];
    const left = Math.max(0, P.sched.nextRun - s.now);
    return {
      kind: 'waiting',
      condition: `El registro espera en staging hasta que el scheduler dispare: now() ≥ ${sec(P.sched.nextRun)}.`,
      progress: `Ahora ${sec(s.now)} · faltan ${sec(left)}. Mientras tanto no se valida ni se publica nada.`,
    };
  }
  if (op.type === 'backpressure') {
    const P = s.pipes.stream;
    return {
      kind: 'waiting',
      condition: `El productor espera a que el buffer tenga espacio: eventos en buffer < ${cfg.stream.bufferCapacity}.`,
      progress: `Buffer ${P.n.BUFFERED + P.n.QUEUED}/${cfg.stream.bufferCapacity} · retenidos aguas arriba ${P.held.length}. Los eventos no se pierden: esperan su turno.`,
    };
  }
  if (op.type === 'enqueue') {
    const P = s.pipes.stream;
    const owner = P.assign[op.data?.partition ?? 0];
    const consumer = P.consumers[owner];
    if (!consumer || consumer.status === 'idle') return null;
    return {
      kind: 'waiting',
      condition: consumer.status === 'down'
        ? `La partición ${op.data?.partition ?? 0} no tiene consumidor activo: el evento espera en el log.`
        : `El consumidor C${owner} está ocupado: el evento espera en la partición ${op.data?.partition ?? 0}.`,
      progress: `Mensajes pendientes en el grupo: ${P.parts.reduce((a, x) => a + x.log.length - x.committed, 0)} (consumer lag).`,
    };
  }
  if (op.type === 'window_assign' || op.type === 'window_open') {
    const w = s.win.wins.find((x) => x.id === op.data?.window);
    if (!w || w.status !== 'open') return null;
    const event = cfg.windows.timeMode === 'event';
    return {
      kind: 'waiting',
      condition: event
        ? `${w.id} emitirá cuando el watermark alcance su fin: watermark ≥ ${sec(w.end)}.`
        : `${w.id} emitirá cuando el reloj del operador alcance su fin: now() ≥ ${sec(w.end)}.`,
      progress: event
        ? `Watermark actual ${sec(s.win.watermark)} · faltan ${sec(Math.max(0, w.end - s.win.watermark))} de Event Time. Parcial: ${w.count} tx · ${cop(w.total)}.`
        : `Ahora ${sec(s.now)} · faltan ${sec(Math.max(0, w.end - s.now))}. Parcial: ${w.count} tx · ${cop(w.total)}.`,
    };
  }
  return null;
}

function decision(op: Op, s: SimState, trace: Trace): Narrative | null {
  const cfg = trace.config;
  if (op.type === 'validate' || op.type === 'reject' || op.type === 'dedup') return validation(op, trace);
  if (op.type === 'trigger' || op.type === 'trigger_skip') {
    const n = op.recs?.length ?? 0;
    return {
      kind: 'decision',
      checks: [
        { condition: 'now() ≥ next_run', values: `now() = ${sec(op.t)}`, ok: true },
        { condition: 'hay registros pendientes en staging', values: `pendientes = ${n}`, ok: n > 0 },
      ],
      outcome: n > 0 ? `Se crea ${op.batch} con ${n} registro(s) y empieza su procesamiento.` : 'No hay nada que procesar: la ejecución termina sin crear lote.',
    };
  }
  if (op.type === 'watermark') {
    const wm = op.data?.watermark ?? s.win.watermark;
    const checks = s.win.wins.filter((w) => w.status === 'open' || w.emittedAt === op.t).slice(0, 4)
      .map((w) => ({ condition: `fin de ${w.id} ≤ watermark`, values: `${sec(w.end)} ≤ ${sec(wm)}`, ok: w.end <= wm }));
    if (!checks.length) return null;
    return { kind: 'decision', checks, outcome: checks.some((c) => c.ok) ? 'Las ventanas cuyo fin quedó atrás emiten su resultado.' : 'Ninguna ventana alcanza su fin todavía: siguen abiertas.' };
  }
  if (op.type === 'late_drop' || op.type === 'late_side' || op.type === 'window_update') {
    const e = trace.byId[op.rec as string];
    if (!e) return null;
    const w = cfg.windows;
    const ts = w.timeMode === 'event' ? e.eventTime : op.t;
    const checks = [{ condition: 'la ventana del evento ya emitió', values: `t del evento = ${sec(ts)} · watermark = ${sec(s.win.watermark)}`, ok: true }];
    if (w.latePolicy === 'update') checks.push({ condition: 'watermark < fin de la ventana + allowed lateness', values: `allowed lateness = ${sec(w.allowedLateness)}`, ok: op.type === 'window_update' });
    const outcome = op.type === 'window_update' ? 'Tardío dentro del margen: el resultado ya emitido se corrige y se vuelve a publicar.'
      : op.type === 'late_side' ? 'Tardío: se deriva a una salida lateral para reprocesarlo aparte. El resultado emitido no cambia.'
        : 'Tardío fuera de margen (o política de descarte): no modifica el resultado. Queda contabilizado como descartado.';
    if (op.data?.partial) return { kind: 'decision', checks, outcome: 'Tardío solo para una de sus ventanas deslizantes: el resultado ya emitido no cambia; las ventanas abiertas sí lo incluyen.' };
    return { kind: 'decision', checks, outcome };
  }
  return null;
}

export function narrate(op: Op, s: SimState, trace: Trace): Narrative | null {
  if (op.type === 'transform' && op.rec) {
    const e = trace.byId[op.rec];
    const before = rawPayload(e);
    const after = transformPayload(e);
    const pairs: [string, string, string][] = [
      ['tx_id', 'tx_id', 'tx_id'], ['ts', 'event_time', 'ts → event_time'], ['amount', 'amount_cop', 'amount → amount_cop'],
      ['channel', 'channel', 'channel'], ['', 'currency', 'currency'],
    ];
    return {
      kind: 'transform',
      rows: pairs.map(([b, a, field]) => {
        const bv = b ? show(before[b]) : '(no existe)';
        const av = show(after[a]);
        return { field, before: bv, after: av, changed: bv !== av };
      }),
    };
  }
  return decision(op, s, trace) ?? failure(op, s, trace) ?? waiting(op, s, trace);
}
