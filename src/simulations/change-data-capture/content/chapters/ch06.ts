import { fmtDiff, fmtInt } from '../format';
import { stateAt, type PipelineConfig } from '../../domain';
import { logExplorerAt } from '../../domain/l2-log';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts } from './common';

/** Cada variante usa una estrategia con el mismo identificador que ella: así la conclusión reconoce de qué variante recibe las cifras. */
const spec = (id: string, config: Record<string, unknown>) => ({ id, label: 'CDC basado en log', config: { strategy: 'log-cdc', ...config } as PipelineConfig });

export const CH6_VARIANTS: readonly ChapterVariant[] = [
  { id: 'base', label: 'Base: cuatro transacciones confirmadas', scriptId: 'base', strategies: [spec('base', {})],
    note: 'Muestra el log más simple: cada transacción es BEGIN, sus operaciones y COMMIT. Sirve para ver que una posición no es un evento y que el offset y el checkpoint son contadores aparte.' },
  { id: 'aborted', label: 'Con A201: una transacción abortada', scriptId: 'aborted', strategies: [spec('aborted', {})],
    note: 'Añade A201, que termina en ROLLBACK: sus operaciones están en el log, pero el conector las retiene y las descarta. Distingue operación escrita de transacción confirmada.' },
  { id: 'as-read', label: 'Con A201, emitiendo sin esperar el COMMIT (as-read)', scriptId: 'aborted', strategies: [spec('as-read', { connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'per-event' } })],
    note: 'Incidente 8: el conector emite cada operación al leerla. El ROLLBACK de A201 llega tarde: el evento ya salió y el destino aplica un valor que el origen nunca confirmó.' },
];

const STATS = Object.fromEntries(CH6_VARIANTS.map((v) => {
  const cr = runVariant(v);
  const run = cr.primary.run;
  return [v.id, { cr, run, end: logExplorerAt(run, run.operations.length) }];
}));
const BASE = STATS.base;
const ABORT = STATS.aborted;
const ASREAD = STATS['as-read'];

const rec = (run: typeof BASE.run, tx: string, type: string) => run.log.find((r) => r.txId === tx && r.type === type);
const A201_UPDATE = rec(ABORT.run, 'A201', 'UPDATE')?.lsn ?? 0;
const A201_ROLLBACK = rec(ABORT.run, 'A201', 'ROLLBACK')?.lsn ?? 0;
const C104_BEGIN = rec(BASE.run, 'C104', 'BEGIN')?.lsn ?? 0;
const C104_COMMIT = rec(BASE.run, 'C104', 'COMMIT')?.lsn ?? 0;
const C104_DATA = BASE.run.log.filter((r) => r.txId === 'C104' && (r.type === 'UPDATE' || r.type === 'INSERT'));
const C104_EVENTS = BASE.end.groups.find((g) => g.txId === 'C104')?.emitted ?? 0;
const DELETE_REC = rec(BASE.run, 'C103', 'DELETE');
const DELETE_EMIT = BASE.run.operations.find((o) => o.actor === 'connector' && o.kind === 'emit' && o.refs.lsn === DELETE_REC?.lsn);
const DELETE_OFFSET = DELETE_EMIT?.refs.offset ?? 0;
/** Estado del checkpoint justo después de persistir el del evento del DELETE. */
const AFTER_DELETE = (() => {
  const op = BASE.run.operations.find((o) => o.actor === 'checkpoint' && o.kind === 'persist' && o.index > (DELETE_EMIT?.index ?? 0));
  return op ? stateAt(BASE.run, op.index) : null;
})();
const ASREAD_EMIT = ASREAD.run.operations.find((o) => o.actor === 'connector' && o.kind === 'emit' && o.refs.txId === 'A201');
const T007 = ASREAD.cr.facts.primary;

export const ch06: ChapterModule = {
  chapter: {
    id: 6, title: 'Transaction Log', status: 'available',
    objective: 'Relacionar posiciones, operaciones y transacciones del log y distinguir una operación escrita de una transacción confirmada, separando la posición del log del offset de la cola y del checkpoint.',
    guide: '¿Cuándo una operación del log se convierte en un evento: al escribirse o al confirmarse su transacción?',
    intro: 'El log de transacciones guarda cada operación del origen con una posición y, alrededor de ella, los registros que abren (BEGIN) y cierran (COMMIT o ROLLBACK) su transacción. Un conector lee el log en orden: retiene las operaciones de cada transacción y solo emite eventos cuando lee su COMMIT. La cola numera esos eventos con su propio offset y el consumidor guarda un checkpoint: tres contadores distintos que conviene no confundir.',
    prerequisite: 'Capítulo 2 (Cambios operacionales): qué cambia el estado confirmado y qué solo queda escrito en el log.',
    variants: CH6_VARIANTS,
    stage: 'log-explorer', stages: ['log-explorer', 'diagram'],
    listings: ['l2-log'],
    conclusion: (f: Facts) => {
      const s = STATS[f.primary.id] ?? BASE;
      const c = s.end.counts;
      const p = s.end.positions;
      const ck = p.checkpoint;
      const aborted = f.aborted[0];
      const head = `El log termina con ${c.records} registros: ${c.dataRecords} operaciones de datos y ${c.controlRecords} de control (BEGIN, COMMIT, ROLLBACK), repartidos en ${c.committed} transacciones confirmadas y ${c.aborted} abortadas. El conector emitió ${c.events} eventos.`;
      const body = c.eventsUncommitted > 0
        ? ` ${c.eventsUncommitted} de ellos salió de ${aborted}, que terminó abortada: el evento se emitió antes de conocer el desenlace y el destino quedó con ${fmtInt(f.primary.rows)} filas y ${fmtInt(f.primary.sum)} COP frente a ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP del origen (${fmtDiff(f.primary.diffCOP ?? 0)} COP).`
        : c.aborted > 0
          ? ` Las operaciones de ${aborted} constan en el log, pero ningún evento salió de ella: el conector las retuvo y las descartó al leer su ROLLBACK. El destino coincide con el origen (${f.expectedRows} filas, ${fmtInt(f.expectedSum)} COP).`
          : ` Cada evento nació al leer un COMMIT, no al escribirse la operación: el destino coincide con el origen (${f.expectedRows} filas, ${fmtInt(f.expectedSum)} COP).`;
      return `${head}${body} La última posición escrita es la ${p.written}, el último offset emitido el ${p.lastOffset} y el checkpoint final es (offset ${ck?.offset ?? '—'}, commitLsn ${ck?.commitLsn ?? '—'}): contadores distintos que no se restan para contar eventos.`;
    },
    limitations: [
      'Principio general: el log de un motor real es físico (en PostgreSQL, el WAL, cuyo LSN es un desplazamiento en bytes); un conector lee una decodificación lógica que entrega los cambios agrupados por transacción. Aquí solo se modela esa vista lógica.',
      'Decisión del escenario: BEGIN se muestra como un registro del log por claridad; en PostgreSQL el WAL no tiene un registro BEGIN propio (lo emite el plugin de salida de la decodificación lógica).',
      'Decisión del escenario: las posiciones son enteros sintéticos y consecutivos por convención declarada; en un motor real son opacas y no se pueden restar para contar registros ni eventos. Por eso la vista cuenta registros y eventos.',
      'La variante as-read es un caso didáctico (incidente 8): algunos motores pueden entregar cambios de transacciones todavía abiertas, pero el consumidor tendría que conocer su desenlace; aquí el consumidor no lo espera.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      `Antes de reproducir, pida predecir cuántos eventos saldrán del log completo del guion base, que tiene ${BASE.end.counts.records} registros.`,
      'Detenga la reproducción entre el BEGIN y el COMMIT de una transacción: las operaciones ya están en el log (están escritas) pero el conector las muestra «retenidas». Pregunte si ese cambio ya es visible en el destino.',
      'En la variante con A201 avance hasta la posición del ROLLBACK y compare lo que hace el conector con A201 y con C102.',
      'Compare tres números tras C103: la posición de su DELETE, el offset de su evento y el checkpoint. Insista en que cuentan cosas distintas.',
      'Cambie a la variante as-read y repita A201: el evento ya salió cuando llega el ROLLBACK. Abra la pestaña Diagrama y observe la divergencia del destino.',
    ],
  },
  elementKeys: {
    'log:records': 'Evidencia · registros del log por posición (tipo, clave y valores), agrupados por transacción en el Log Explorer',
    'log:positions': 'Evidencia · posición escrita y leída del log, último offset de la cola y checkpoint del consumidor',
    'log:disposition': 'Conclusión · qué hizo el conector con cada registro de datos (retenido, emitido, descartado)',
    'log:counts': 'Conclusión · conteo de operaciones, transacciones confirmadas y abortadas, y eventos emitidos',
  },
  questions: [
    q('q6-1', 6, `En la variante «Con A201», la operación UPDATE de A201 está en la posición ${A201_UPDATE} del log y la transacción termina mal. ¿Cuántos eventos emite el conector por A201 y qué hace al leer la posición ${A201_ROLLBACK}?`,
      'Distinguir una operación escrita en el log de una transacción confirmada y predecir cuándo el conector emite.',
      'A201 intenta cambiar T007 de 55.000 a 99.000. Sus registros están en el log entre los de C102 y C103.',
      'Elija la variante «Con A201», avance hasta la posición del ROLLBACK de A201 y observe qué hizo el conector con su UPDATE.',
      `Ninguno (0 eventos): el conector lee el UPDATE de la posición ${A201_UPDATE} y lo retiene sin emitirlo; al leer el ROLLBACK de la posición ${A201_ROLLBACK} descarta lo retenido. Solo emite al leer el COMMIT de una transacción. El log de esta variante tiene ${ABORT.end.counts.dataRecords} operaciones de datos pero el conector emitió ${ABORT.end.counts.events} eventos.`,
      'Estar en el log no hace confirmado un cambio: el log guarda operaciones; la transacción termina con COMMIT o ROLLBACK, y solo las confirmadas producen eventos.',
      ['Creer que todo registro de datos del log termina en un evento.', 'Creer que el ROLLBACK borra las operaciones del log: quedan escritas, seguidas del ROLLBACK.'],
      ['log:records'], ['log:outcome', 'log:disposition', 'log:counts', 'op:outcome', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['COMMIT', 'ROLLBACK', 'descartado']),
    q('q6-2', 6, `La transacción C104 ocupa las posiciones ${C104_BEGIN} a ${C104_COMMIT} del log. ¿Cuántos eventos emite el conector por C104 y por qué no es ${C104_COMMIT} − ${C104_BEGIN}?`,
      'Contar eventos a partir de las operaciones de datos de una transacción confirmada, sin restar posiciones.',
      `C104 actualiza T001 e inserta T009 en una sola transacción. Ocupa ${C104_COMMIT - C104_BEGIN + 1} posiciones consecutivas del log.`,
      'Avance hasta que el conector lea el COMMIT de C104 y cuente los registros de datos de la transacción y los eventos emitidos.',
      `${C104_EVENTS} eventos: uno por cada operación de datos (${C104_DATA.map((r) => `${r.type} ${r.key}`).join(' y ')}). Las posiciones ${C104_BEGIN} a ${C104_COMMIT} son ${C104_COMMIT - C104_BEGIN + 1} registros, pero BEGIN y COMMIT son de control y no producen evento; además, por convención las posiciones del simulador son consecutivas y en un motor real son opacas.`,
      'Los eventos se cuentan a partir de las operaciones confirmadas, no restando posiciones: la resta mezclaría registros de control, de otras transacciones y huecos de numeración.',
      [`Creer que el número de eventos es la última posición menos la primera (${C104_COMMIT - C104_BEGIN}).`, 'Creer que BEGIN y COMMIT también generan eventos.'],
      ['log:records'], ['log:counts', 'log:disposition', 'log:outcome', 'op:outcome', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['COMMIT', 'ROLLBACK']),
    q('q6-3', 6, `Tras confirmar C103 (DELETE de T003) y emitir su evento, ¿coinciden la posición del DELETE en el log, el offset de su evento y el checkpoint del consumidor?`,
      'Diferenciar la posición del log, el offset de la cola y el checkpoint como contadores distintos.',
      'El DELETE de T003 es el único registro de datos de C103. La cola y el consumidor llevan su propia numeración.',
      'Avance hasta persistir el checkpoint del evento del DELETE y compare los tres valores en el Log Explorer.',
      `No coinciden: el DELETE está en la posición ${DELETE_REC?.lsn ?? 0} del log, su evento tiene el offset ${DELETE_OFFSET} y el checkpoint guarda (offset ${AFTER_DELETE?.consumer.checkpoint?.offset ?? '—'}, commitLsn ${AFTER_DELETE?.consumer.checkpoint?.commitLsn ?? '—'}) con restartLsn ${AFTER_DELETE?.connector.restartLsn ?? '—'}.`,
      'La posición numera registros del log (incluidos BEGIN y COMMIT); el offset numera eventos de la cola; el checkpoint guarda los dos para reanudar sin perder ni repetir.',
      ['Creer que el offset de la cola es la posición del log.', 'Creer que el checkpoint solo guarda un número.'],
      ['log:records', 'log:positions'], ['narrative:why', 'narrative:next', 'history:results'], []),
    q('q6-4', 6, 'En la variante «Con A201, emitiendo sin esperar el COMMIT», ¿qué ocurre con el evento de A201 cuando el conector lee el ROLLBACK, y cómo termina T007 en el destino?',
      'Explicar por qué emitir una operación antes de conocer el desenlace de su transacción propaga un cambio que nunca existió.',
      'En esta variante el conector emite cada operación en cuanto la lee, sin esperar el COMMIT. A201 termina mal.',
      'Elija la variante as-read, avance hasta el ROLLBACK de A201 y abra el Diagrama para ver el destino.',
      `El evento ${ASREAD_EMIT?.refs.eventId ?? ''} de A201 ya se emitió cuando llega el ROLLBACK (posición ${ASREAD.run.log.find((r) => r.type === 'ROLLBACK')?.lsn ?? 0}) y no se retira: el destino aplica el valor de la operación abortada. Al corte tiene ${fmtInt(T007.rows)} filas y ${fmtInt(T007.sum)} COP frente a ${ASREAD.cr.facts.expectedRows} filas y ${fmtInt(ASREAD.cr.facts.expectedSum)} COP del origen (${fmtDiff(T007.diffCOP ?? 0)} COP).`,
      'El desenlace de una transacción solo se conoce al final: quien emite antes de leer el COMMIT puede propagar cambios que el origen descartó, y el ROLLBACK posterior no deshace lo ya emitido.',
      ['Creer que el ROLLBACK retira del destino lo ya aplicado.', 'Creer que as-read solo adelanta la entrega sin cambiar el resultado.'],
      ['log:records', 'diagram:tables'], ['log:disposition', 'log:counts', 'log:outcome', 'op:outcome', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      [fmtDiff(T007.diffCOP ?? 0)]),
  ],
};
