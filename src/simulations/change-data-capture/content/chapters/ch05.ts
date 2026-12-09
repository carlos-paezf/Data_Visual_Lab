import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { metricsAt } from '../../domain';
import { deleteRecords } from '../../domain/l1-mechanisms';
import { expectedAt, runVariant, type CdcRun } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

const POLLING = { id: 'polling', label: 'Polling por cursor', config: { strategy: 'incremental' as const } };
const TRIGGERS = { id: 'triggers', label: 'Triggers y tabla de cambios', config: { strategy: 'trigger' as const } };
const LOG = { id: 'log', label: 'Lectura del log', config: { strategy: 'log-cdc' as const } };
const ALL = [POLLING, TRIGGERS, LOG];
const NOTE_COMMON = 'Los tres mecanismos se evalúan sobre el mismo guion (con la transacción abortada A201 y el DELETE de C103) y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción.';

export const CH5_VARIANTS: readonly ChapterVariant[] = [
  { id: 'polling', label: 'Seguir el polling', scriptId: 'aborted', primary: 'polling', strategies: ALL,
    note: `${NOTE_COMMON} Seguir el polling muestra las consultas por cursor y por qué el DELETE no deja nada que leer.` },
  { id: 'triggers', label: 'Seguir los triggers', scriptId: 'aborted', primary: 'triggers', strategies: ALL,
    note: `${NOTE_COMMON} Seguir los triggers muestra la escritura adicional en el origen (también en la transacción que aborta) y la lectura por change_seq.` },
  { id: 'log', label: 'Seguir la lectura del log', scriptId: 'aborted', primary: 'log', strategies: ALL,
    note: `${NOTE_COMMON} Seguir el log muestra que el conector lee la sentencia de A201, la retiene y la descarta al leer el ROLLBACK.` },
];

const R: CdcRun = runVariant(CH5_VARIANTS[0]);
const run = (id: string) => (R.strategies.find((s) => s.spec.id === id) as CdcRun['strategies'][number]).run;
const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const metric = (id: string, mid: string): number | null => {
  const r = run(id);
  return metricsAt(r, r.operations.length, expectedAt(R.script, r.cut.at)).find((m) => m.id === mid)?.value ?? null;
};
const cop = (n: number | null): string => fmtDiff(n ?? 0);
const keys = (s: StrategyFacts, st: 'missing' | 'extra' | 'different' | 'duplicate'): string => (s.keysByStatus[st] ?? []).join(', ') || '—';
const DEL = deleteRecords(run('log'))[0];
const ABORT = run('log').log.find((r) => r.type === 'ROLLBACK');
const ABORT_UPD = run('log').log.find((r) => r.txId === ABORT?.txId && r.type === 'UPDATE');
const POLL = pick(R.facts, 'polling'); const TRIG = pick(R.facts, 'triggers'); const LGF = pick(R.facts, 'log');
const TRIGGER_WRITES = metric('triggers', 'source.triggerWrites');
const LOG_DISCARDS = run('log').operations.filter((o) => o.actor === 'connector' && o.kind === 'discard' && o.refs.txId === ABORT?.txId).length;

export const ch05: ChapterModule = {
  chapter: {
    id: 5, title: 'Mecanismos de CDC', status: 'available',
    objective: 'Comparar el polling por cursor, los triggers con tabla de cambios y la lectura del log ante un DELETE y una transacción que termina en ROLLBACK, e identificar el costo que cada mecanismo agrega.',
    guide: '¿Qué mecanismo se entera de un DELETE y cuál deja huella de una transacción abortada?',
    intro: 'Capturar cambios admite tres mecanismos. El polling consulta la tabla por un cursor. Los triggers escriben cada cambio en una tabla auxiliar dentro de la misma transacción. La lectura del log decodifica el registro de transacciones que el motor ya escribe. Se comparan sobre el mismo guion: un DELETE confirmado, una transacción abortada y las demás sentencias.',
    prerequisite: 'Capítulo 4 (Incremental Load): el polling es la consulta con watermark.',
    variants: CH5_VARIANTS,
    stage: 'mechanisms', stages: ['mechanisms', 'diagram', 'compare', 'recon'],
    listings: ['l1-captura'],
    conclusion: (f) => {
      const p = pick(f, 'polling'); const t = pick(f, 'triggers'); const l = pick(f, 'log');
      return `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP. El polling deja ${p.rows} filas y ${fmtInt(p.sum)} COP (${cop(p.diffCOP)} COP): ${keys(p, 'extra')} se eliminó en el origen y la consulta no la ve. Los triggers (${t.rows} filas, ${cop(t.diffCOP)} COP) y el log (${l.rows} filas, ${cop(l.diffCOP)} COP) retiran la clave. Ninguno propaga la transacción ${ABORT?.txId} abortada, pero por razones distintas: el trigger escribe en la misma transacción y el ROLLBACK descarta su fila, el log conserva la sentencia y el conector la descarta al leer el ROLLBACK (${LOG_DISCARDS} cambio descartado). Costo: el trigger agrega ${TRIGGER_WRITES ?? 0} escrituras al origen, también por la sentencia de ${ABORT?.txId}, y el polling lee ${p.rowsRead ?? 0} filas de la tabla frente a ${t.rowsRead ?? 0} los triggers y ${l.rowsRead ?? 0} el log (el snapshot inicial; después solo el registro).`;
    },
    limitations: [
      'Principio general: en un motor real el trigger y la transacción comparten el mismo desenlace y el log lógico entrega solo transacciones confirmadas; el modo del conector que emite cada sentencia al leerla (as-read) se trata en el capítulo 6 como antipatrón.',
      'Principio general: un trigger cuya tabla de cambios se lee por secuencia también puede perder una transacción larga: la secuencia (change_seq) se asigna al escribir la fila de cambios, no al confirmar, de modo que una transacción que confirma tarde queda por debajo del watermark; el log, ordenado por posición de confirmación, no tiene ese problema. Los triggers también agregan escritura y contención en el origen.',
      'Decisión del escenario: el polling usa el cursor por marca temporal sin tratamiento de eliminaciones, para mostrar su límite; no se generaliza a sistemas incrementales que sí gestionan eliminaciones (capítulo 9).',
      'Decisión del escenario: los tres mecanismos entregan al mismo destino con aplicación idempotente; no se compara la latencia ni la contención de escritura que los triggers introducen en una carga real.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué hará cada mecanismo con el DELETE y con la transacción abortada.',
      'Seguir el polling: observe en la matriz que ninguna consulta devuelve T003; el DELETE no deja una fila que leer.',
      'Seguir los triggers: compare las escrituras adicionales del origen con las sentencias del guion; incluyen la de la transacción abortada.',
      'Seguir el log: avance hasta el ROLLBACK de A201 y observe que el conector había leído la sentencia y ahora la descarta.',
      'En la matriz de captura pregunte qué dato ve cada mecanismo y cuál es el costo que paga por verlo.',
    ],
  },
  questions: [
    q('q5-1', 5, `La transacción C103 elimina ${DEL?.key} con un DELETE confirmado. ¿Qué mecanismos lo propagan al destino y cuál no?`,
      'Predecir qué mecanismos capturan una eliminación física y explicar por qué.',
      'Los tres mecanismos observan el mismo origen. C103 ejecuta un DELETE físico y confirma.',
      'Avance hasta después del DELETE y compare la fila de C103 en la matriz de captura y la tabla del destino de cada mecanismo.',
      `El polling no lo propaga: el destino conserva ${DEL?.key} (${fmtInt(DEL?.beforeImporte ?? 0)} COP, ${cop(POLL.diffCOP)} COP de diferencia) porque ninguna consulta devuelve una fila que ya no existe. Los triggers lo capturan (el trigger registra el DELETE en la tabla de cambios) y el log lo emite como evento de borrado; ambos retiran la clave.`,
      'Para enterarse de una eliminación hace falta una fuente que registre el cambio, no el estado: una tabla de cambios o el log. Un cursor sobre la tabla solo ve filas que existen.',
      ['Creer que el polling ve el DELETE porque consulta la tabla completa.', 'Creer que el log solo registra INSERT y UPDATE.'],
      ['mechanisms:sources', 'compare:tables'], ['mechanisms:capture', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence', 'narrative:why'],
      [cop(POLL.diffCOP), RECON_LABEL.extra]),
    q('q5-2', 5, `${ABORT?.txId} cambia ${ABORT_UPD?.key} y termina en ROLLBACK. ¿Qué huella deja en el polling, en los triggers y en el log?`,
      'Distinguir cómo cada mecanismo trata una transacción abortada y sus sentencias.',
      'La transacción abortada ejecutó una sentencia que quedó escrita en el log y disparó el trigger antes del ROLLBACK.',
      'Avance hasta el ROLLBACK y mire la fila de la transacción abortada en la matriz de captura de cada mecanismo.',
      `Ninguna llega al destino. En el polling la tabla confirmada no cambió: no hay nada que leer. En los triggers la fila de la tabla de cambios pertenece a la transacción y el ROLLBACK la descarta. En el log la sentencia consta y el conector la retiene hasta leer el ROLLBACK, momento en que la descarta (${LOG_DISCARDS} cambio descartado).`,
      'Que ningún destino reciba el cambio no significa que el mecanismo trabaje igual: el log lee lo que se intentó y decide por el desenlace; el trigger y el cursor nunca ven lo no confirmado. Aun así, un trigger leído por secuencia puede perder una transacción larga que confirma tarde, porque la secuencia se asigna al escribir y no al confirmar.',
      ['Creer que el log solo contiene transacciones confirmadas.', 'Creer que los triggers capturan la sentencia aunque la transacción aborte.'],
      ['mechanisms:sources', 'source:statements', 'diagram:log'], ['mechanisms:capture', 'narrative:what', 'op:outcome', 'log:outcome', 'compare:divergence', 'recon:verdict', 'narrative:why'],
      ['leído y descartado']),
    q('q5-3', 5, '¿Qué mecanismo agrega escrituras al origen y cuántas, y cuántas filas lee cada uno de la tabla de origen?',
      'Comparar el costo en el origen y el volumen de lectura de cada mecanismo.',
      'La captura no es gratis: cada mecanismo desplaza trabajo a un lugar distinto.',
      'Lleve la reproducción al final y compare las métricas de las tres tarjetas del capítulo.',
      `Los triggers agregan ${TRIGGER_WRITES ?? 0} escrituras en el origen (una por sentencia, también la de ${ABORT?.txId}). El polling lee ${POLL.rowsRead ?? 0} filas de la tabla (incluida la carga inicial), los triggers ${TRIG.rowsRead ?? 0} (de la tabla de cambios, más la carga inicial) y el log ${LGF.rowsRead ?? 0} (el snapshot inicial de la tabla; después lee el log, no la tabla).`,
      'El polling paga lecturas sobre la tabla de negocio; los triggers pagan escrituras en cada transacción; el log paga acceso y retención del registro que el motor ya escribe.',
      ['Creer que los triggers no cuestan en el origen.', 'Creer que el log vuelve a leer la tabla de ventas en cada ciclo.'],
      ['mechanisms:sources', 'metrics:volume', 'metrics:events'], ['mechanisms:capture', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'narrative:why']),
  ],
  elementKeys: {
    'mechanisms:sources': 'Evidencia · fuente, escritura adicional en el origen y requisitos de cada mecanismo, con sus métricas de costo',
    'mechanisms:capture': 'Conclusión · resultado de cada mecanismo ante cada cambio del origen en la matriz de captura',
  },
};
