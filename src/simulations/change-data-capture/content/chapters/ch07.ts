import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { stateAt, type PipelineConfig } from '../../domain';
import { snapshotAt, type SnapshotModel } from '../../domain/l2-snapshot';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts } from './common';

/** Lectura lenta para que haya transacciones confirmadas mientras se leen las filas (mismos tiempos que el incidente 2). */
const SLOW = { startAt: 19000, rowIntervalMs: 8000 };
/** Lectura interrumpida tras dos filas (mismos tiempos que el incidente 1). */
const INTERRUPTED = { startAt: 9000, rowIntervalMs: 1000, interruptAfterRows: 2, restartDelayMs: 22000 };
const cdc = (id: string, config: Record<string, unknown>) => ({ id, label: 'CDC basado en log', config: { strategy: 'log-cdc', ...config } as PipelineConfig });
const snap = (id: string, snapshot: Record<string, unknown>, consumer?: Record<string, unknown>) => cdc(id, { connector: { snapshot }, ...(consumer ? { consumer } : {}) });

/** Cada variante usa una estrategia con el mismo identificador que ella: así la conclusión reconoce de qué variante recibe las cifras. */
export const CH7_VARIANTS: readonly ChapterVariant[] = [
  { id: 'consistent-cut', label: 'Corte consistente (consistent-cut)', scriptId: 'base', strategies: [snap('consistent-cut', { mode: 'consistent-cut', ...SLOW })],
    note: 'Referencia correcta: todas las filas se leen en el estado de una posición L y el streaming continúa desde L + 1. Los cambios concurrentes llegan por el log, sin hueco ni solapamiento.' },
  { id: 'fuzzy-from-start', label: 'Lectura fuzzy, streaming desde el inicio', scriptId: 'base', strategies: [snap('fuzzy-from-start', { mode: 'fuzzy-from-start', ...SLOW })],
    note: 'Cada fila se lee en su instante y el streaming arranca en la posición registrada al inicio: no hay hueco, pero hay solapamiento. Aquí el consumidor versionado lo absorbe.' },
  { id: 'fuzzy-append', label: 'Lectura fuzzy desde el inicio, aplicada con append', scriptId: 'base', strategies: [snap('fuzzy-append', { mode: 'fuzzy-from-start', ...SLOW }, { applyPolicy: 'append' })],
    note: 'Misma lectura que la anterior, pero el consumidor no compara versiones: el solapamiento se vuelve duplicado efectivo. Permite comparar un solapamiento efectivo con uno absorbido.' },
  { id: 'fuzzy-from-end', label: 'Lectura fuzzy, streaming desde el final', scriptId: 'base', strategies: [snap('fuzzy-from-end', { mode: 'fuzzy-from-end', ...SLOW })],
    note: 'Incidente 2: el streaming arranca al terminar la lectura. Un cambio confirmado sobre una fila ya leída y una inserción durante la lectura no llegan por ningún camino: hueco.' },
  { id: 'restart', label: 'Interrumpido y reiniciado con corte nuevo', scriptId: 'base', strategies: [snap('restart', { ...INTERRUPTED, onInterrupt: 'restart' })],
    note: 'Incidente 1, recuperación: tras la interrupción el snapshot empieza de nuevo con un corte nuevo y converge sin huecos ni duplicados efectivos.' },
  { id: 'resume-without-cut', label: 'Interrumpido y reanudado sin registrar corte', scriptId: 'base', strategies: [snap('resume-without-cut', { ...INTERRUPTED, onInterrupt: 'resume-without-cut' })],
    note: 'Incidente 1: la lectura continúa en otro instante sin registrar un corte nuevo. Mezcla filas de cortes distintos y el destino diverge.' },
  { id: 'log-only', label: 'Solo log, sin snapshot (snapshot.mode none)', scriptId: 'base', strategies: [snap('log-only', { mode: 'none' })],
    note: 'Contraejemplo de «CDC reemplaza al snapshot»: el conector solo lee el log desde el inicio y no copia la tabla. Las filas que ya existían y no cambian (aquí T007) nunca llegan al destino.' },
];

const STATS = Object.fromEntries(CH7_VARIANTS.map((v) => {
  const cr = runVariant(v);
  const run = cr.primary.run;
  return [v.id, { cr, run, model: snapshotAt(run, run.operations.length), facts: cr.facts }];
}));
const CONSISTENT = STATS['consistent-cut'];
const FSTART = STATS['fuzzy-from-start'];
const FAPPEND = STATS['fuzzy-append'];
const FEND = STATS['fuzzy-from-end'];
const RESTART = STATS.restart;
const RESUME = STATS['resume-without-cut'];
const LOGONLY = STATS['log-only'];

const keysOf = (f: Facts, st: 'missing' | 'extra' | 'different' | 'duplicate'): string => (f.primary.keysByStatus[st] ?? []).join(', ');
const diffParts = (f: Facts): string => (['missing', 'extra', 'different', 'duplicate'] as const).filter((s) => keysOf(f, s)).map((s) => `${RECON_LABEL[s]}: ${keysOf(f, s)}`).join('; ');
const outcome = (f: Facts): string => ((f.primary.diffCOP ?? 0) === 0
  ? `el destino coincide con el origen (${f.expectedRows} filas, ${fmtInt(f.expectedSum)} COP)`
  : `el destino tiene ${fmtInt(f.primary.rows)} filas y ${fmtInt(f.primary.sum)} COP frente a ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP del origen (${fmtDiff(f.primary.diffCOP ?? 0)} COP; ${diffParts(f)})`);
const readOf = (m: SnapshotModel, key: string) => m.reads.filter((r) => r.current).find((r) => r.key === key);
const changeOf = (m: SnapshotModel, tx: string, key: string) => m.changes.find((c) => c.txId === tx && c.key === key);
const copies = (s: typeof FAPPEND, key: string): number => stateAt(s.run, s.run.operations.length).target.rows[key]?.length ?? 0;

const T001_READ = readOf(FEND.model, 'T001');
const T001_C104 = changeOf(FEND.model, 'C104', 'T001');
const T002_READ = readOf(FSTART.model, 'T002');
const T002_C102 = changeOf(FSTART.model, 'C102', 'T002');
const T002_SKIP = FSTART.run.operations.find((o) => o.actor === 'consumer' && o.kind === 'skip-duplicate');

export const ch07: ChapterModule = {
  chapter: {
    id: 7, title: 'Snapshot inicial', status: 'available',
    objective: 'Determinar si la transición del snapshot al log deja huecos o duplicados efectivos, a partir del corte, de las filas leídas con su instante y de las transacciones concurrentes.',
    guide: '¿Cada cambio confirmado mientras se lee la tabla llega al destino una sola vez?',
    intro: 'Antes de leer el log, un conector copia la tabla (snapshot inicial). Mientras lo hace, el origen sigue cambiando. El snapshot registra un corte, una posición L del log, y el streaming debe continuar justo desde ahí: si arranca antes, algunos cambios llegan dos veces (solapamiento); si arranca después, algunos no llegan nunca (hueco). El Snapshot Inspector muestra, para cada fila y cada transacción concurrente, en qué lado del corte quedó.',
    prerequisite: 'Capítulo 6 (Transaction Log): posiciones del log, operaciones y transacciones confirmadas.',
    variants: CH7_VARIANTS,
    stage: 'snapshot-inspector', stages: ['snapshot-inspector', 'recon', 'diagram'],
    listings: ['l2-snapshot'],
    conclusion: (f: Facts) => {
      const s = STATS[f.primary.id] ?? CONSISTENT;
      if (f.primary.id === 'log-only') return `No hay snapshot ni corte: el conector solo lee el log desde el inicio, así que las filas que ya existían y no cambian nunca llegan al destino. Al corte (${fmtInt(f.cutAt)} ms) ${outcome(f)}.`;
      const m = s.model;
      const t = m.tally;
      const from = m.streamFrom === null ? 'no llegó a arrancar' : `continúa desde la posición ${m.streamFrom}`;
      const tries = m.attempt > 1 ? ` El snapshot se reinició: ${m.attempt} intentos, el último con corte en la posición ${m.cutLsn}.` : '';
      // Sin corte registrado (reanudación sin corte) no existe «corte vigente»: no hay posición que citar, ni siquiera 0.
      const cut = m.mixedCuts ? `No se registró ningún corte: el snapshot reanudado mezcla filas de cortes distintos sin dejar constancia de a cuál corresponde cada una (las filas restantes se leyeron en otro instante), y el streaming ${from}.` : `El corte vigente quedó en la posición ${m.cutLsn} y el streaming ${from}.`;
      return `${cut}${tries} De los ${m.changes.length} cambios confirmados desde que empezó la lectura: ${t.gaps} hueco(s), ${t.overlaps} solapamiento(s) (${t.effective} efectivo(s), ${t.absorbed} absorbido(s) por la versión), ${t.covered} cubierto(s) por la fila leída y ${t.viaLog} que llega(n) solo por el log. Al corte (${fmtInt(f.cutAt)} ms) ${outcome(f)}.`;
    },
    limitations: [
      'Principio general: no todos los conectores usan el mismo protocolo de snapshot (bloqueos de tabla, snapshot exportado por el slot de replicación, snapshot incremental por marcas de agua tipo DBLog); el simulador no reproduce ninguno y solo modela sus resultados lógicos.',
      'Decisión del escenario: la lectura es deliberadamente lenta (varios segundos entre filas) para que haya transacciones confirmadas durante ella; un snapshot real puede tardar minutos u horas, con más oportunidades de solapamiento y de hueco.',
      'Decisión del escenario: el solapamiento solo es inocuo con aplicación versionada; con append o sin versión se vuelve duplicado efectivo.',
      'El SQL del listado «Snapshot consistente» es ilustrativo en dialecto PostgreSQL declarado (slot de replicación y snapshot exportado); nunca es la configuración real de un conector.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué cambios concurrentes (C102, C103, C104) llegarán por el log y cuáles ya están dentro de las filas leídas.',
      'Detenga la reproducción en la primera fila leída: pregunte en qué instante la leyó y qué cambios ocurren después de ese instante.',
      'Compare «Corte consistente» y «Lectura fuzzy, streaming desde el inicio»: en la segunda aparece un solapamiento y el consumidor lo absorbe por versión. Active «aplicada con append» y observe cómo el mismo solapamiento duplica filas.',
      'Pase a «streaming desde el final»: no hay solapamiento, pero T001 y T009 no llegan. Pregunte qué evidencia del inspector lo anticipaba antes de mirar la reconciliación.',
      'Interrumpa y compare reiniciar con corte nuevo con reanudar sin corte: en el segundo, las filas leídas después de la pausa están en otro instante que las anteriores.',
    ],
  },
  elementKeys: {
    'snapshot:cut': 'Evidencia · estado de la lectura, corte registrado y posición desde la que arranca el streaming',
    'snapshot:rows': 'Evidencia · filas leídas con su instante, valor, versión y valor actual del origen',
    'snapshot:concurrent': 'Evidencia · transacciones confirmadas durante la lectura y su posición respecto del corte',
    'snapshot:mode': 'Conclusión · protocolo de lectura del snapshot (nombre de la variante)',
    'snapshot:verdict': 'Conclusión · si cada cambio quedó en la fila, llega por el log, solapa o se pierde, y el resumen de huecos y solapamientos',
  },
  questions: [
    q('q7-1', 7, `En la variante «Lectura fuzzy, streaming desde el final», T001 se lee a los ${fmtInt(T001_READ?.at ?? 0)} ms con ${fmtInt(T001_READ?.importe ?? 0)} y C104 la actualiza y confirma en la posición ${T001_C104?.commitLsn ?? 0}, antes de que termine la lectura. ¿Llega ese cambio al destino? ¿Y la inserción de T009?`,
      'Determinar si una transición snapshot → log deja un hueco a partir del corte, del instante de lectura y del arranque del streaming.',
      'La lectura dura varios segundos y el origen confirma C102, C103 y C104 mientras tanto. El streaming arranca al terminar la lectura.',
      'Elija esa variante, avance hasta terminar la lectura y compare cada fila leída con las transacciones concurrentes.',
      `No llegan: hay un hueco. El streaming arranca en la posición ${FEND.model.streamFrom}, después de C104 (commit en la posición ${T001_C104?.commitLsn ?? 0}), así que el log no vuelve a entregarlo, y la fila de T001 se había leído antes del cambio. T009 no estaba cuando se eligieron las filas a leer. El destino queda con ${fmtInt(FEND.facts.primary.rows)} filas y ${fmtInt(FEND.facts.primary.sum)} COP frente a ${FEND.facts.expectedRows} filas y ${fmtInt(FEND.facts.expectedSum)} COP del origen (${fmtDiff(FEND.facts.primary.diffCOP ?? 0)} COP; ${diffParts(FEND.facts)}).`,
      'Un cambio solo llega si está dentro de la fila leída o si el log lo entrega después del corte. Si el streaming arranca después del cambio y la fila ya estaba leída, no hay camino.',
      ['Creer que el log «recuerda» lo que el snapshot no leyó.', 'Creer que solo se pierde lo que ocurre después del snapshot.'],
      ['snapshot:cut', 'snapshot:rows', 'snapshot:concurrent'], ['snapshot:verdict', 'snapshot:mode', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['hueco', 'Huecos', RECON_LABEL.missing, RECON_LABEL.different]),
    q('q7-2', 7, `En la variante «Lectura fuzzy, streaming desde el inicio», T002 se lee a los ${fmtInt(T002_READ?.at ?? 0)} ms con ${fmtInt(T002_READ?.importe ?? 0)} (ya incluye el UPDATE de C102, confirmado en la posición ${T002_C102?.commitLsn ?? 0}) y el log vuelve a entregar ese UPDATE. ¿Altera el destino ese solapamiento?`,
      'Distinguir un solapamiento absorbido por la versión de uno efectivo.',
      'El streaming arranca en la posición registrada al iniciar la lectura, así que repite cambios que algunas filas ya incluyen. El consumidor aplica con versión.',
      'Avance hasta que el consumidor reciba el evento repetido de T002 y lea su resultado en el inspector y en el historial.',
      `No: el solapamiento se absorbe. El evento repetido lleva la versión [${T002_C102?.commitLsn ?? 0}, 1], la misma que la fila ya aplicada, y el consumidor lo descarta (${T002_SKIP?.effect ?? 'versión ya aplicada'}). Hay ${FSTART.model.tally.overlaps} solapamientos y todos se absorben; el destino ${(FSTART.facts.primary.diffCOP ?? 0) === 0 ? 'coincide con el origen' : 'diverge'}.`,
      'El solapamiento es un duplicado potencial; solo es efectivo si el consumidor aplica el cambio dos veces. La versión por clave lo vuelve inocuo.',
      ['Creer que todo solapamiento es un error.', 'Creer que el consumidor no necesita versión si el snapshot es correcto.'],
      ['snapshot:cut', 'snapshot:rows', 'snapshot:concurrent'], ['snapshot:verdict', 'snapshot:mode', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['absorbido', 'Solapamientos', RECON_LABEL.duplicate]),
    q('q7-3', 7, 'Con la misma lectura fuzzy desde el inicio, pero aplicando con append (sin comparar versiones), ¿cuántas filas de T002 quedan en el destino y cuánto diverge el total?',
      'Reconocer que un solapamiento se vuelve duplicado efectivo cuando el consumidor no es idempotente.',
      'Mismo corte y mismas filas leídas que en la variante anterior; cambia solo la forma de aplicar los eventos.',
      'Elija la variante «aplicada con append», avance hasta el final y mire el destino en el Diagrama.',
      `T002 queda con ${copies(FAPPEND, 'T002')} filas (la leída y la del evento repetido) y T001 con ${copies(FAPPEND, 'T001')}. El destino suma ${fmtInt(FAPPEND.facts.primary.sum)} COP frente a ${fmtInt(FAPPEND.facts.expectedSum)} del origen (${fmtDiff(FAPPEND.facts.primary.diffCOP ?? 0)} COP; ${diffParts(FAPPEND.facts)}).`,
      'El mismo solapamiento es inocuo o dañino según el consumidor: la corrección de la transición depende del corte y de la idempotencia de la aplicación.',
      ['Creer que el solapamiento es un problema del snapshot y no del consumidor.'],
      ['snapshot:cut', 'snapshot:rows', 'snapshot:concurrent', 'diagram:tables'], ['snapshot:verdict', 'snapshot:mode', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['efectivo', 'efectivos', fmtDiff(FAPPEND.facts.primary.diffCOP ?? 0), RECON_LABEL.duplicate]),
    q('q7-4', 7, 'Tras interrumpirse el snapshot, ¿en qué difiere reiniciar con un corte nuevo de reanudar sin registrarlo, y qué filas divergen en el segundo caso?',
      'Explicar por qué reanudar una lectura sin registrar un corte nuevo mezcla filas de instantes distintos.',
      'El snapshot se interrumpe tras leer dos filas; mientras tanto el origen confirma transacciones.',
      'Compare las dos variantes de interrupción: el corte vigente, el instante de las filas leídas tras la pausa y la reconciliación final.',
      `Al reiniciar se registra un corte nuevo (posición ${RESTART.model.cutLsn}) y se vuelve a leer todo: ${outcome(RESTART.facts)}. Al reanudar sin corte, las filas posteriores a la pausa se leen en otro instante que las anteriores y el streaming arranca en la posición ${RESUME.model.streamFrom}: ${outcome(RESUME.facts)}.`,
      'Un snapshot solo es consistente si todas sus filas se ven en el mismo corte. Una interrupción rompe esa condición; reanudar sin registrar el corte nuevo oculta la rotura.',
      ['Creer que continuar donde se quedó es siempre más eficiente y seguro.', 'Creer que el log corrige las filas leídas en otro instante.'],
      ['snapshot:cut', 'snapshot:rows', 'snapshot:concurrent'], ['snapshot:verdict', 'snapshot:mode', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      ['hueco', 'Huecos', 'cortes distintos', RECON_LABEL.missing, RECON_LABEL.different]),
    q('q7-5', 7, 'Si el conector se configura sin snapshot inicial (solo lee el log desde el principio), ¿el destino coincide con el origen? ¿Qué filas faltan y por qué?',
      'Reconocer que el log solo entrega cambios posteriores y que, sin snapshot, las filas preexistentes sin cambios no llegan al destino.',
      'El conector empieza a leer el log en la posición inicial y no copia la tabla. Algunas filas del origen ya existían y ningún cambio posterior las toca.',
      'Elija la variante «Solo log, sin snapshot» y compare el destino con el origen en la reconciliación.',
      `No coincide: ${outcome(LOGONLY.facts)}. El log contiene cambios, no el estado inicial: una fila que ya existía y no se modifica no produce ningún evento, así que sin snapshot no llega.`,
      'Para sembrar el destino hace falta un snapshot, salvo que el log conserve toda la historia de la tabla, algo poco habitual en la práctica.',
      ['Creer que CDC basado en log reemplaza siempre al snapshot inicial.', 'Creer que el log contiene el estado completo de la tabla.'],
      ['snapshot:cut', 'snapshot:rows', 'snapshot:concurrent'], ['snapshot:verdict', 'snapshot:mode', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:what', 'narrative:why', 'narrative:next', 'history:results'],
      [RECON_LABEL.missing]),
  ],
};
