import { fmtDiff, fmtInt } from '../format';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts } from './common';

const STRATEGY = { id: 'origen', label: 'Origen y lectura de la carga completa', config: { strategy: 'full-load' as const } };

export const CH2_VARIANTS: readonly ChapterVariant[] = [
  { id: 'base', label: 'Base: cuatro transacciones confirmadas', scriptId: 'base', strategies: [STRATEGY],
    note: 'Muestra INSERT, UPDATE, DELETE y una transacción con dos sentencias (C104) cuyo efecto aparece de una sola vez.' },
  { id: 'aborted', label: 'Con A201: una transacción abortada', scriptId: 'aborted', strategies: [STRATEGY],
    note: 'Añade A201, que modifica T007 y termina en ROLLBACK: sus sentencias quedan en el log, pero el estado confirmado no cambia.' },
];

const BASE = runVariant(CH2_VARIANTS[0]);
const ABORT = runVariant(CH2_VARIANTS[1]);
const net = (f: Facts, tx: string): number => f.netByTx[tx] ?? 0;
const lsnOf = (tx: string, type: 'COMMIT' | 'ROLLBACK'): number => BASE.primary.run.log.concat(ABORT.primary.run.log).find((r) => r.txId === tx && r.type === type)?.lsn ?? 0;
const C104_COMMIT = lsnOf('C104', 'COMMIT');
const A201_ROLLBACK = ABORT.primary.run.log.find((r) => r.txId === 'A201' && r.type === 'ROLLBACK')?.lsn ?? 0;
const DELETE_REC = BASE.primary.run.log.find((r) => r.type === 'DELETE');

export const ch02: ChapterModule = {
  chapter: {
    id: 2, title: 'Cambios operacionales', status: 'available',
    objective: 'Identificar en el origen el efecto confirmado de INSERT, UPDATE y DELETE, y de una transacción con dos sentencias, distinguiendo lo escrito en el log de lo confirmado.',
    guide: '¿Cuándo cambia la tabla confirmada: al ejecutar la sentencia o al terminar la transacción?',
    intro: 'El origen es una base de datos operacional con una tabla de ventas. Cada sentencia se escribe en el log de transacciones con una posición, pero el estado confirmado solo cambia cuando la transacción termina con COMMIT; un ROLLBACK la descarta. Siga las transacciones una por una y observe la tabla del origen y el log.',
    variants: CH2_VARIANTS, stage: 'diagram', stages: ['diagram', 'transactions'],
    conclusion: (f) => {
      const txs = f.committed.map((t) => `${t} ${fmtDiff(net(f, t))}`).join(', ');
      const ab = f.aborted.length ? ` ${f.aborted.join(', ')} termina abortada y no cambia el total (${fmtDiff(net(f, f.aborted[0]))}), aunque sus sentencias constan en el log.` : '';
      return `Las ${f.committed.length} transacciones confirmadas llevan el total confirmado de ${fmtInt(f.initialSum)} a ${fmtInt(f.expectedSum)} COP (${f.initialRows} → ${f.expectedRows} filas); el cambio de cada una es ${txs}.${ab} Una sentencia no es visible hasta el COMMIT: las dos sentencias de C104 se hacen visibles juntas, en el mismo paso.`;
    },
    limitations: [
      'Principio general: en un motor real el desenlace de una transacción se registra en el log con un registro propio y la visibilidad depende del nivel de aislamiento; aquí se modela solo lectura confirmada (read committed).',
      'Decisión del escenario: BEGIN se muestra como un registro del log por claridad; en PostgreSQL el WAL no tiene un registro BEGIN propio (lo emite el plugin de salida). Las sentencias de transacciones abortadas sí aparecen en el log, seguidas de ROLLBACK.',
      'La carga completa solo se usa aquí para leer el estado confirmado al final; el capítulo trata del origen, no de las estrategias.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Avance sentencia por sentencia: la tabla confirmada del origen no cambia hasta el COMMIT.',
      'Detenga la reproducción dentro de C104 (tras el UPDATE y antes del COMMIT) y pregunte cuál es hoy el valor confirmado de T001.',
      'Cambie a la variante con A201 y compare el log con la tabla: hay sentencias en el log que no cambiaron nada.',
      'En la vista Transacciones compare el efecto neto de cada transacción con el total confirmado.',
    ],
  },
  questions: [
    q('q2-1', 2, 'C104 actualiza T001 e inserta T009 en una sola transacción. ¿En qué momento pasan a ser visibles esos dos cambios en el estado confirmado?',
      'Predecir cuándo cambia el estado confirmado del origen ante una transacción de dos sentencias.',
      'La transacción C104 ejecuta un UPDATE y un INSERT con un segundo de diferencia. Antes de avanzar, decida cuándo cambia la tabla confirmada.',
      'Avance una operación a la vez durante C104 y observe la tabla de origen y el log.',
      `Ambos cambios se hacen visibles a la vez, al terminar la transacción (posición ${C104_COMMIT} del log): hasta entonces las dos sentencias están en el log, pero la tabla confirmada no cambia. Al terminar, el total confirmado pasa de ${fmtInt(BASE.facts.expectedSum - net(BASE.facts, 'C104'))} a ${fmtInt(BASE.facts.expectedSum)} COP (${fmtDiff(net(BASE.facts, 'C104'))}).`,
      'La unidad de visibilidad es la transacción, no la sentencia: nadie puede ver el UPDATE sin el INSERT.',
      ['Creer que cada sentencia es visible al ejecutarse.', 'Creer que el log contiene solo lo confirmado.'],
      ['source:table', 'source:statements', 'diagram:log'], ['op:outcome', 'log:outcome', 'narrative:why', 'narrative:next', 'transactions:outcome', 'transactions:effect'],
      ['COMMIT', 'ROLLBACK']),
    q('q2-2', 2, 'A201 cambia T007 de 55.000 a 99.000 y termina mal. ¿Qué valor tiene T007 en el estado confirmado y qué consta de A201 en el log?',
      'Distinguir lo escrito en el log de lo confirmado ante una transacción abortada.',
      'La variante con A201 intercala una transacción entre C102 y C103. Observe qué le ocurre al estado confirmado.',
      'Elija la variante «Con A201», avance hasta el final de A201 y compare la tabla de origen con el log.',
      `T007 conserva 55.000: A201 se descarta con ROLLBACK (posición ${A201_ROLLBACK}) y el total confirmado no cambia (${fmtDiff(net(ABORT.facts, 'A201'))}). Sus sentencias sí constan en el log, seguidas del registro de ROLLBACK: un lector del log debe esperar el desenlace antes de actuar.`,
      'El log registra lo que se intentó; el estado confirmado, lo que se consolidó. Un conector que emita sentencias sin esperar el COMMIT propagaría un cambio que nunca existió.',
      ['Creer que el ROLLBACK borra las sentencias del log.', 'Creer que el 99.000 llegó a ser visible en la tabla confirmada.'],
      ['source:table', 'source:statements'], ['op:outcome', 'log:outcome', 'narrative:why', 'transactions:outcome', 'transactions:effect', 'narrative:next'],
      ['COMMIT', 'ROLLBACK']),
    q('q2-3', 2, `¿Qué queda del DELETE de ${DELETE_REC?.key ?? ''} una vez confirmado: en la tabla y en el log?`,
      'Reconocer que una eliminación desaparece de la tabla pero permanece en el log con su imagen anterior.',
      'La transacción C103 elimina una fila del origen. Observe las dos fuentes de verdad: la tabla y el registro de transacciones.',
      'Avance hasta el COMMIT de C103 y compare la tabla de origen con el registro DELETE del log.',
      `La fila ya no está en la tabla confirmada, pero el log conserva el registro DELETE (posición ${DELETE_REC?.lsn ?? 0}) con la imagen anterior (${fmtInt(DELETE_REC?.before?.importe ?? 0)} COP). Esa huella es lo único que permite a CDC propagar la eliminación.`,
      'La tabla describe el estado; el log describe los cambios. Una eliminación solo es observable en el segundo.',
      ['Creer que una fila eliminada deja una marca en la tabla.'],
      ['source:table', 'diagram:log'], ['narrative:why', 'op:outcome', 'log:outcome', 'transactions:outcome', 'transactions:effect']),
  ],
};
