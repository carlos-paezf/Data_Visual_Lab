import { fmtDiff, fmtInt } from '../format';
import type { PipelineConfig } from '../../domain';
import { emittedEvents, inspectEvent } from '../../domain/l2-event';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts } from './common';

/** Cada variante usa una estrategia con el mismo identificador que ella: así la conclusión reconoce de qué variante recibe las cifras. */
const spec = (id: string, config: Record<string, unknown>) => ({ id, label: 'CDC basado en log', config: { strategy: 'log-cdc', ...config } as PipelineConfig });

export const CH8_VARIANTS: readonly ChapterVariant[] = [
  { id: 'full', label: 'Imagen anterior completa', scriptId: 'base', strategies: [spec('full', {})],
    note: 'Referencia: el evento de un UPDATE o un DELETE trae la fila anterior completa (equivale a REPLICA IDENTITY FULL). Permite leer qué valor cambió y cuánto.' },
  { id: 'key-only', label: 'Imagen anterior solo con la clave', scriptId: 'base', strategies: [spec('key-only', { connector: { beforeImage: 'key-only' } })],
    note: 'Modelo de la identidad de réplica por defecto de PostgreSQL: before solo identifica la fila. El evento sigue siendo válido para el destino, pero no dice qué valor había antes.' },
];

const STATS = Object.fromEntries(CH8_VARIANTS.map((v) => {
  const cr = runVariant(v);
  const run = cr.primary.run;
  const n = run.operations.length;
  return [v.id, { cr, run, n, list: emittedEvents(run, n) }];
}));
const FULL = STATS.full;
const KEYONLY = STATS['key-only'];

const evOf = (s: typeof FULL, tx: string, key: string, op: 'c' | 'u' | 'd') => s.run.events.find((e) => e.transactionId === tx && e.businessKey === key && e.operation === op);
const UPDATE_FULL = evOf(FULL, 'C104', 'T001', 'u');
const UPDATE_KEY = evOf(KEYONLY, 'C104', 'T001', 'u');
const DELETE_FULL = evOf(FULL, 'C103', 'T003', 'd');
const DELETE_KEY = evOf(KEYONLY, 'C103', 'T003', 'd');
const UPD_INSPECT = UPDATE_FULL ? inspectEvent(FULL.run, FULL.n, UPDATE_FULL.offset) : null;
const countOp = (s: typeof FULL, op: string): number => s.list.filter((e) => e.operation === op).length;
const cols = (row: Readonly<Record<string, unknown>> | null | undefined): string => (row ? Object.keys(row).join(', ') : 'ninguna');

export const ch08: ChapterModule = {
  chapter: {
    id: 8, title: 'Eventos de cambio', status: 'available',
    objective: 'Leer en un evento de cambio la operación, las imágenes before y after, las cuatro identidades, la versión y los cuatro tiempos, y decir qué campos faltan según la imagen anterior configurada.',
    guide: '¿Qué dice un evento de cambio sobre el valor anterior, quién lo originó y cuándo ocurrió cada paso?',
    intro: 'Un evento de cambio es el mensaje que el conector entrega por cada fila que cambió: su operación (c, u, d o r), las imágenes anterior y posterior de la fila, la transacción y la posición del log de donde sale, y una versión para ordenar su aplicación. No dice cuándo se aplicó: eso lo registra el destino. Elija un evento en el Change Event Inspector y compare el que trae la imagen anterior completa con el que solo trae la clave.',
    prerequisite: 'Capítulo 6 (Transaction Log): posiciones del log y transacciones confirmadas.',
    variants: CH8_VARIANTS,
    stage: 'event-inspector', stages: ['event-inspector', 'diagram'],
    listings: ['l2-event'],
    conclusion: (f: Facts) => {
      const s = STATS[f.primary.id] ?? FULL;
      const upd = s === KEYONLY ? UPDATE_KEY : UPDATE_FULL;
      const t = UPD_INSPECT?.times;
      const before = upd?.before ? cols(upd.before) : 'ninguna';
      const lag = t && t.commitTime !== null && t.appliedAt !== null ? t.appliedAt - t.commitTime : null;
      const times = t ? `En el UPDATE de T001 los cuatro tiempos son modifiedAt ${fmtInt(t.modifiedAt)} ms, commitTime ${t.commitTime === null ? '—' : fmtInt(t.commitTime)} ms, capturedAt ${fmtInt(t.capturedAt)} ms y appliedAt ${t.appliedAt === null ? '—' : fmtInt(t.appliedAt)} ms${lag === null ? '' : ` (${fmtInt(lag)} ms del COMMIT a la aplicación)`}` : '';
      return `El guion produce ${s.list.length} eventos: ${countOp(s, 'r')} lecturas de snapshot (r), ${countOp(s, 'c')} creaciones (c), ${countOp(s, 'u')} actualizaciones (u) y ${countOp(s, 'd')} eliminaciones (d). Con la imagen anterior ${s === KEYONLY ? 'solo con la clave' : 'completa'}, el before del UPDATE de T001 trae ${before}${s === KEYONLY ? ': no se puede reconstruir el importe anterior' : ''}, y el after trae ${cols(upd?.after)}. ${times}. El destino ${(f.primary.diffCOP ?? 0) === 0 ? `coincide con el origen (${f.expectedRows} filas, ${fmtInt(f.expectedSum)} COP)` : `difiere del origen en ${fmtDiff(f.primary.diffCOP ?? 0)} COP`}: la imagen anterior no cambia el estado final, cambia lo que el evento permite explicar.`;
    },
    limitations: [
      'Principio general: el formato real del evento depende del producto (Debezium, decodificación lógica de PostgreSQL, etc.). Este JSON es ilustrativo, inspirado en la idea de un sobre con before, after, operación y origen; no es el formato de ninguno.',
      'Decisión del escenario: la identidad de réplica por defecto de PostgreSQL solo entrega la clave de la fila anterior (y solo si la clave cambia); aquí se modela como «solo la clave» en cada UPDATE y DELETE. Con REPLICA IDENTITY FULL el log trae la fila completa.',
      'Decisión del escenario: appliedAt no viaja en el evento; se muestra junto a los otros tiempos porque el destino lo registra al aplicarlo. El «tiempo del evento» de negocio (la fecha de la venta) no se modela.',
      'eventId identifica la emisión: una re-captura del mismo registro del log produce otro eventId, pero la misma posición del log y la misma secuencia dentro de la transacción.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida elegir en la lista el evento del UPDATE de T001 y leer en voz alta cuatro cosas: la operación, qué trae before, quién lo originó (transacción) y a qué fila se refiere.',
      'Cambie a «solo la clave» y repita: ¿qué dejó de poder responder el evento? Pregunte si eso cambia el estado final del destino.',
      'Pida ordenar los cuatro tiempos de un evento y explicar cada intervalo: modificación a COMMIT (la transacción estuvo abierta), COMMIT a captura (latencia del conector), captura a aplicación (cola y consumidor).',
      'Compare un evento r (snapshot) con uno c: qué campos no aplican a cada uno y por qué.',
      'Cierre con las cuatro identidades: eventId, (posición, secuencia), transacción y clave. Pregunte cuál cambiaría si el conector releyera el mismo registro del log.',
    ],
  },
  elementKeys: {
    'event:identities': 'Evidencia · eventId, posición y secuencia, transacción, clave y versión del evento seleccionado',
    'event:times': 'Evidencia · modifiedAt, commitTime, capturedAt y appliedAt del evento seleccionado',
    'event:absent': 'Conclusión · campos ausentes o que no aplican del evento seleccionado, con su motivo',
    'event:capability': 'Conclusión · imagen anterior configurada (completa o solo la clave)',
  },
  questions: [
    q('q8-1', 8, 'En la variante «Imagen anterior solo con la clave», el UPDATE de T001 (C104) llega como un evento. ¿Qué trae before y qué no se puede reconstruir a partir de él?',
      'Leer before y after de un evento y reconocer qué información falta cuando la imagen anterior solo trae la clave.',
      'C104 cambia el importe de T001. Con la identidad de réplica por defecto, el log solo identifica la fila anterior por su clave.',
      'Elija esa variante, avance hasta el COMMIT de C104 y seleccione el evento del UPDATE de T001 en el Inspector.',
      `before trae solo ${cols(UPDATE_KEY?.before)}; after trae ${cols(UPDATE_KEY?.after)}. El importe anterior (${fmtInt(UPDATE_FULL?.before?.importe as number ?? 0)} COP) no consta en el evento: se sabe que la fila T001 cambió y cuál es su valor nuevo (${fmtInt(UPDATE_KEY?.after?.importe as number ?? 0)} COP), pero no cuánto cambió ni desde qué valor.`,
      'La imagen anterior es una capacidad del origen y del conector, no del evento: sin ella el destino puede aplicar el cambio, pero una auditoría o una métrica de diferencia no puede calcularse del evento.',
      ['Creer que before siempre trae la fila completa.', 'Creer que sin imagen anterior el destino no puede aplicar el UPDATE.'],
      ['event:json', 'event:identities', 'event:times'], ['event:absent', 'event:capability', 'narrative:why', 'narrative:next', 'history:results'],
      ['solo la clave', '∅ ausente']),
    q('q8-2', 8, `El evento ${UPDATE_FULL?.eventId ?? ''} (UPDATE de T001) lleva cuatro identificadores distintos. ¿Qué identifica cada uno y cuál cambiaría si el conector volviera a leer el mismo registro del log?`,
      'Distinguir la identidad de la emisión, del cambio, de la transacción y de la fila.',
      `El evento sale del registro de la posición ${UPDATE_FULL?.logPosition ?? 0} del log, dentro de la transacción ${UPDATE_FULL?.transactionId ?? ''}.`,
      'Seleccione el evento en el Inspector y lea el recuadro «Identidades».',
      `eventId (${UPDATE_FULL?.eventId ?? ''}) identifica la emisión; (posición ${UPDATE_FULL?.logPosition ?? 0}, secuencia ${UPDATE_FULL?.transactionSequence ?? 0}) identifica el cambio; ${UPDATE_FULL?.transactionId ?? ''} identifica la transacción y ${UPDATE_FULL?.businessKey ?? ''} la fila. Al releer el mismo registro cambiaría el eventId; la posición, la secuencia, la transacción y la clave seguirían iguales.`,
      'Deduplicar por eventId no detecta una re-captura (otro eventId para el mismo cambio); la identidad lógica del cambio es la posición del log con su secuencia, y la versión ordena su aplicación.',
      ['Creer que el eventId identifica el cambio.', 'Creer que la clave de negocio identifica el evento.'],
      ['event:json', 'event:identities'], ['narrative:why', 'narrative:next', 'history:results'], []),
    q('q8-3', 8, `Ordene modifiedAt, commitTime, capturedAt y appliedAt del evento ${UPDATE_FULL?.eventId ?? ''} (UPDATE de T001) y explique qué mide cada intervalo.`,
      'Diferenciar los cuatro tiempos de un evento y relacionar cada intervalo con una etapa del flujo.',
      'La sentencia se ejecuta, la transacción se confirma, el conector captura el evento y el consumidor lo aplica: cuatro instantes distintos.',
      'Seleccione el evento, avance hasta que se aplique en el destino y lea el recuadro «Cuatro tiempos distintos».',
      `Orden: modifiedAt ${fmtInt(UPD_INSPECT?.times.modifiedAt ?? 0)} ms → commitTime ${fmtInt(UPD_INSPECT?.times.commitTime ?? 0)} ms → capturedAt ${fmtInt(UPD_INSPECT?.times.capturedAt ?? 0)} ms → appliedAt ${fmtInt(UPD_INSPECT?.times.appliedAt ?? 0)} ms. La transacción estuvo abierta ${fmtInt((UPD_INSPECT?.times.commitTime ?? 0) - (UPD_INSPECT?.times.modifiedAt ?? 0))} ms entre la sentencia y el COMMIT; el conector tardó ${fmtInt((UPD_INSPECT?.times.capturedAt ?? 0) - (UPD_INSPECT?.times.commitTime ?? 0))} ms en capturarlo y el destino ${fmtInt((UPD_INSPECT?.times.appliedAt ?? 0) - (UPD_INSPECT?.times.capturedAt ?? 0))} ms en aplicarlo.`,
      'El retraso de la réplica se mide desde el COMMIT (cuando el cambio es visible en el origen) hasta la aplicación, no desde la sentencia; y appliedAt no viaja en el evento: lo conoce el destino.',
      ['Creer que modifiedAt y commitTime son el mismo instante.', 'Creer que el evento trae el instante en que se aplicó.'],
      ['event:json', 'event:times'], ['narrative:why', 'narrative:next', 'history:results'], []),
    q('q8-4', 8, `¿Qué operación tiene el evento de la eliminación de T003 y qué trae en before y en after, con la imagen anterior completa y con solo la clave?`,
      'Reconocer la operación d y qué campos no aplican a una eliminación.',
      'C103 elimina T003. El evento nace al leer el COMMIT de C103.',
      'Seleccione el evento d en cada variante y compare before y after.',
      `Operación d. after es null (un DELETE no tiene imagen posterior). before trae ${cols(DELETE_FULL?.before)} con la imagen completa y solo ${cols(DELETE_KEY?.before)} con la clave; en ambos casos la clave basta para retirar la fila del destino.`,
      'El DELETE solo existe como evento: la tabla ya no tiene la fila. Su imagen anterior es la única huella del valor eliminado, y depende de la configuración.',
      ['Creer que el evento de un DELETE trae la fila posterior.', 'Creer que sin before completo no se puede propagar la eliminación.'],
      ['event:json', 'event:identities'], ['event:absent', 'event:capability', 'narrative:why', 'narrative:next', 'history:results'],
      ['∅ ausente', '– no aplica']),
  ],
};

