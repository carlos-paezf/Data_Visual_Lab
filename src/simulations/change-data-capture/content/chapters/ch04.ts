import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { SCRIPTS } from '../../domain';
import { queryTraces } from '../../domain/l1-incremental';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

/** Extracciones de los guiones con empate: justo después de cada confirmación, para que T008 y T010 se lean en consultas distintas. */
const TIES_SCHEDULE = [500, 10_600, 11_000, 21_000, 31_000, 42_500];
const LOOKBACK_MS = 40_000;
const L001 = SCRIPTS['long-tx'].transactions.find((t) => t.txId === 'L001')!;
const L001_AT = L001.statements[0].at;
const TIES_RES = SCRIPTS.ties.resolutionMs;
const BASE_RES = SCRIPTS.base.resolutionMs;
const C102_SET = SCRIPTS.base.transactions.find((t) => t.txId === 'C102')!.statements[0];
const T002_NOW = (C102_SET as { set: { importe: number } }).set.importe;
const T002_WAS = SCRIPTS.base.initial.find((r) => r.txn === 'T002')!.importe;

/** Todas las variantes tratan el DELETE con borrado lógico: el borrado se lee como una fila más y el capítulo se centra en el cursor (el capítulo 9 compara tratamientos). */
const inc = (extra: Record<string, unknown>) => ({ strategy: 'incremental' as const, deleteHandling: 'soft-delete' as const, ...extra });

export const CH4_VARIANTS: readonly ChapterVariant[] = [
  {
    id: 'strict', label: 'Marca temporal, comparación estricta (>)', scriptId: 'base', primary: 'strict',
    note: 'Línea base: muestra la mecánica del watermark (qué lee cada consulta y cómo avanza) sin ningún fallo, para tener con qué comparar las demás variantes.',
    strategies: [{ id: 'strict', label: `Estricta (>), marca de ${BASE_RES} ms`, config: inc({}) }],
  },
  {
    id: 'ties', label: 'Dos confirmaciones con la misma marca', scriptId: 'ties', primary: 'strict-ties',
    note: `Resolución gruesa (incidente 3, marca truncada a ${fmtInt(TIES_RES)} ms): T008 y T010 reciben la misma marca. Reúne la comparación estricta, la inclusiva y el cursor compuesto sobre el mismo guion porque solo con empates las tres se distinguen: una pierde la fila, otra la relee y la tercera la ordena.`,
    strategies: [
      { id: 'strict-ties', label: 'Estricta (>)', config: inc({ schedule: TIES_SCHEDULE }) },
      { id: 'inclusive', label: 'Inclusiva (>=)', config: inc({ schedule: TIES_SCHEDULE, comparison: 'inclusive' }) },
      { id: 'composite', label: 'Cursor compuesto (marca, clave)', config: inc({ schedule: TIES_SCHEDULE, cursorKind: 'composite' }) },
    ],
  },
  {
    id: 'skip', label: 'La aplicación no actualiza updated_at', scriptId: 'base', primary: 'timestamp-skip',
    note: 'Incidente 4: C102 modifica T002 sin tocar updated_at. Compara el cursor temporal con el cursor por secuencia, que no depende de que la aplicación escriba la marca.',
    strategies: [
      { id: 'timestamp-skip', label: 'Cursor por marca temporal', config: inc({ source: { appSkipsUpdatedAt: ['C102'] } }) },
      { id: 'sequence', label: 'Cursor por secuencia (change_seq)', config: inc({ source: { appSkipsUpdatedAt: ['C102'] }, cursorKind: 'sequence' }) },
    ],
  },
  {
    id: 'long-tx', label: 'Una transacción larga confirma tarde', scriptId: 'long-tx', primary: 'max-seen',
    note: `L001 modifica T007 a los ${fmtInt(L001_AT)} ms y confirma a los ${fmtInt(L001.endAt)}: su marca queda por debajo del watermark. Muestra que la ventana hacia atrás lo recupera a cambio de releer filas y que el cursor compuesto no lo resuelve.`,
    strategies: [
      { id: 'max-seen', label: 'Watermark = mayor valor leído', config: inc({}) },
      { id: 'lookback', label: `Con ventana de ${fmtInt(LOOKBACK_MS)} ms`, config: inc({ lookbackMs: LOOKBACK_MS }) },
      { id: 'composite-long', label: 'Cursor compuesto (marca, clave)', config: inc({ cursorKind: 'composite' }) },
    ],
  },
];

const R = Object.fromEntries(CH4_VARIANTS.map((v) => [v.id, runVariant(v)])) as Record<string, ReturnType<typeof runVariant>>;
const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const keys = (s: StrategyFacts, st: 'missing' | 'extra' | 'different' | 'duplicate'): string => (s.keysByStatus[st] ?? []).join(', ') || '—';
const cop = (n: number | null): string => fmtDiff(n ?? 0);
const read = (s: StrategyFacts): number => s.rowsRead ?? 0;
const fmtWm = (w: number | string | null): string => (w === null ? 'null' : typeof w === 'number' ? fmtInt(w) : String(w).replace('|', ' · '));

const STRICT_Q = queryTraces(R.strict.primary.run, R.strict.primary.run.operations.length);
const TIES = R.ties.facts;
const SKIP = R.skip.facts;
const LONG = R['long-tx'].facts;
const TIES_STRICT = pick(TIES, 'strict-ties'); const TIES_INC = pick(TIES, 'inclusive'); const TIES_COMP = pick(TIES, 'composite');
const SKIP_TS = pick(SKIP, 'timestamp-skip'); const SKIP_SEQ = pick(SKIP, 'sequence');
const LONG_MAX = pick(LONG, 'max-seen'); const LONG_LOOK = pick(LONG, 'lookback'); const LONG_COMP = pick(LONG, 'composite-long');
const LONG_LAST = queryTraces(R['long-tx'].primary.run, R['long-tx'].primary.run.operations.length).slice(-1)[0];
const LONG_TX_STMT = R['long-tx'].primary.run.log.find((r) => r.txId === 'L001' && r.type === 'UPDATE');
const LONG_COMMIT = R['long-tx'].primary.run.log.find((r) => r.txId === 'L001' && r.type === 'COMMIT');
const Q2 = STRICT_Q[1];
const TIES_RUN = R.ties.primary.run;
const TIES_Q = queryTraces(TIES_RUN, TIES_RUN.operations.length);

export const ch04: ChapterModule = {
  chapter: {
    id: 4, title: 'Incremental Load', status: 'available',
    objective: 'Explicar qué filas lee una consulta incremental con watermark y por qué algunas se pierden o se repiten según la comparación, la resolución de la marca, la ventana y el cursor.',
    guide: '¿Qué filas deja pasar el watermark y cuáles se quedan por debajo sin que nadie las lea?',
    intro: 'La carga incremental guarda un watermark (el mayor valor de cursor ya leído) y en cada ciclo consulta solo las filas cuyo cursor lo supera. Ahorra lectura, pero depende de que el cursor sea fiable: una marca sin actualizar, un empate o una transacción que confirma tarde dejan filas por debajo del watermark que ninguna consulta vuelve a leer. Aquí el borrado se trata como borrado lógico para centrar el capítulo en el cursor; los tratamientos del DELETE se comparan en el capítulo 9.',
    prerequisite: 'Capítulo 3 (Full Load): la carga completa lee toda la tabla; aquí se lee solo lo que superó al watermark.',
    variants: CH4_VARIANTS,
    stage: 'incremental', stages: ['incremental', 'diagram', 'compare', 'recon'],
    listings: ['l1-cargas'],
    conclusion: (f) => {
      const cut = `${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP`;
      if (f.strategies.some((s) => s.id === 'strict-ties')) {
        return `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${cut}. La comparación estricta deja ${TIES_STRICT.rows} filas y ${fmtInt(TIES_STRICT.sum)} COP (${cop(TIES_STRICT.diffCOP)} COP): ${keys(TIES_STRICT, 'missing')} tiene la misma marca que la última fila leída y no cumple «marca > watermark». La inclusiva relee la fila del límite en cada consulta y converge (${TIES_INC.rows} filas, ${cop(TIES_INC.diffCOP)} COP) a costa de ${read(TIES_INC)} filas leídas contra ${read(TIES_STRICT)}. El cursor compuesto (marca, clave) desempata y también converge (${TIES_COMP.rows} filas, ${cop(TIES_COMP.diffCOP)} COP) leyendo ${read(TIES_COMP)}.`;
      }
      if (f.strategies.some((s) => s.id === 'timestamp-skip')) {
        return `Al corte el origen tiene ${cut}. Con el cursor por marca temporal el destino deja ${SKIP_TS.rows} filas y ${fmtInt(SKIP_TS.sum)} COP (${cop(SKIP_TS.diffCOP)} COP): la actualización de ${keys(SKIP_TS, 'different')} no tocó updated_at, quedó por debajo del watermark y no se extrajo nunca. Con el cursor por secuencia (change_seq, asignada por el origen a cada sentencia) converge: ${SKIP_SEQ.rows} filas y ${cop(SKIP_SEQ.diffCOP)} COP, leyendo ${read(SKIP_SEQ)} filas.`;
      }
      if (f.strategies.some((s) => s.id === 'max-seen')) {
        return `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${cut}. L001 modificó ${LONG_TX_STMT?.key} a los ${fmtInt(LONG_TX_STMT?.at ?? 0)} ms y confirmó a los ${fmtInt(LONG_COMMIT?.at ?? 0)} ms, cuando el watermark ya estaba en ${fmtWm(LONG_LAST?.watermarkAfter ?? null)}: con el mayor valor leído como watermark el destino deja ${LONG_MAX.rows} filas y ${fmtInt(LONG_MAX.sum)} COP (${cop(LONG_MAX.diffCOP)} COP; ${keys(LONG_MAX, 'different')} sin actualizar). Una ventana de ${fmtInt(LOOKBACK_MS)} ms hacia atrás lo recupera (${cop(LONG_LOOK.diffCOP)} COP) pero lee ${read(LONG_LOOK)} filas contra ${read(LONG_MAX)}. El cursor compuesto sigue perdiéndolo (${cop(LONG_COMP.diffCOP)} COP): ordena empates, no cierra el hueco de las filas que confirman tarde.`;
      }
      const s = pick(f, 'strict');
      return `Con el cursor por marca temporal, comparación estricta y marcas de ${BASE_RES} ms, el destino converge: ${s.rows} filas y ${fmtInt(s.sum)} COP, igual que el origen al corte (${cut}, diferencia ${cop(s.diffCOP)} COP). Tras la carga inicial (que lee ${STRICT_Q[0]?.rowsRead ?? 0} filas) cada consulta lee solo lo que superó al watermark: ${read(s)} filas leídas en total en ${STRICT_Q.length} consultas, frente a leer la tabla completa cada vez.`;
    },
    limitations: [
      'Principio general: el cursor compuesto (marca, clave) solo da un orden total y una paginación determinista entre empates; no cierra la pérdida de las filas que confirman tarde con una marca anterior al watermark (variante de la transacción larga).',
      'Principio general: ningún cursor de la tabla detecta las eliminaciones físicas. Aquí se usa borrado lógico para aislar el efecto del cursor; no se generaliza a sistemas incrementales que sí gestionan eliminaciones por otros medios (tabla de eliminados, triggers o log), que el capítulo 9 compara.',
      `Decisión del escenario: la ventana hacia atrás de ${fmtInt(LOOKBACK_MS)} ms se eligió para cubrir la transacción larga del guion; en un sistema real el tamaño de la ventana es una apuesta sobre la duración máxima de las transacciones, y las filas que se relean deben absorberse con un upsert idempotente.`,
      'Decisión del escenario: las extracciones se programan justo después de cada confirmación; con otra frecuencia cambiaría cuántas filas lee cada consulta, no los hallazgos.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué lee la segunda consulta y cuál será el watermark después.',
      'Variante base: siga cada consulta; observe la línea del watermark en la tabla ordenada por cursor: lo que queda a su derecha se lee.',
      'Variante de marcas iguales: compare la fila T010 en las tres tarjetas; pregunte por qué la estricta no la lee y qué cuesta la inclusiva.',
      'Variante de la marca sin actualizar: la fila queda a la izquierda del watermark en el cursor temporal; con la secuencia sigue a su derecha.',
      'Variante de la transacción larga: deténgase en la confirmación de L001 y pregunte qué consulta la leerá; después active la ventana y compare las filas leídas.',
    ],
  },
  questions: [
    q('q4-1', 4, 'En la segunda consulta incremental, ¿cuántas filas lee, cuáles y cuál es el watermark después?',
      'Predecir qué filas lee una consulta con watermark y cómo avanza el watermark.',
      'La primera consulta (watermark nulo) carga toda la tabla. Después de que C101 confirma, se ejecuta la segunda consulta.',
      'Elija la variante base, avance hasta la segunda consulta y lea el watermark antes y después.',
      `Lee ${Q2?.rowsRead ?? 0} fila (${Q2?.keys.join(', ')}) porque es la única con marca mayor que el watermark ${fmtWm(Q2?.watermarkBefore ?? null)}; el watermark pasa a ${fmtWm(Q2?.watermarkAfter ?? null)}, el mayor valor leído. La carga inicial leyó ${STRICT_Q[0]?.rowsRead ?? 0} filas.`,
      'El watermark avanza al mayor cursor leído; la consulta siguiente solo ve lo que lo supere. Por eso lee pocas filas, pero todo depende de que ninguna fila nueva reciba una marca menor o igual.',
      ['Creer que cada consulta relee la tabla completa.', 'Creer que el watermark es el instante de la consulta.'],
      ['incremental:queries', 'incremental:strip'], ['incremental:verdict', 'narrative:why', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence']),
    q('q4-2', 4, `Dos confirmaciones reciben la misma marca temporal (marca truncada a ${fmtInt(TIES_RES)} ms). ¿Qué fila no llega al destino con la comparación estricta y qué resuelve la comparación inclusiva o el cursor compuesto?`,
      'Explicar por qué un empate con el watermark pierde una fila y comparar el costo de las dos soluciones.',
      `T008 y T010 se confirman con la misma marca (${fmtInt(TIES_Q[1]?.watermarkAfter as number ?? 0)} ms). La consulta estricta exige marca > watermark.`,
      'Elija la variante de marcas iguales y compare la fila T010 en las tres tarjetas; después compare las filas leídas.',
      `No llega ${keys(TIES_STRICT, 'missing')}: tras leer T008 el watermark es ${fmtWm(TIES_Q[1]?.watermarkAfter ?? null)} y T010 tiene la misma marca, que no es mayor (${cop(TIES_STRICT.diffCOP)} COP). La comparación inclusiva la relee (${read(TIES_INC)} filas leídas contra ${read(TIES_STRICT)}) y el cursor compuesto la ordena después de T008 y la lee (${read(TIES_COMP)} filas).`,
      'Con marca de baja resolución el orden entre filas empatadas es indeterminado para un cursor simple. Solapar (>=) lo arregla releyendo; ordenar por (marca, clave) lo arregla sin releer.',
      ['Creer que la comparación estricta siempre es la correcta.', 'Creer que el cursor compuesto relee filas.'],
      ['incremental:queries', 'incremental:strip'], ['incremental:verdict', 'narrative:why', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence'],
      [cop(TIES_STRICT.diffCOP), RECON_LABEL.missing]),
    q('q4-3', 4, `La aplicación no actualiza updated_at en C102. ¿Qué pasa con la modificación de T002 con un cursor por marca temporal y con uno por secuencia?`,
      'Predecir el efecto de una marca temporal no actualizada y de un cursor independiente de la aplicación (incidente 4).',
      `C102 cambia T002 de ${fmtInt(T002_WAS)} a ${fmtInt(T002_NOW)}, pero la aplicación no actualiza updated_at en esa transacción.`,
      'Elija la variante de la marca sin actualizar y compare T002 en las dos tarjetas.',
      `Con el cursor temporal el destino conserva ${fmtInt(T002_WAS)} en T002 (${cop(SKIP_TS.diffCOP)} COP): su marca no cambió, quedó por debajo del watermark y no se extrajo. Con el cursor por secuencia converge (${cop(SKIP_SEQ.diffCOP)} COP) porque change_seq se asigna a cada sentencia.`,
      'Un cursor temporal confía en que la aplicación escriba la marca; uno por secuencia la asigna el origen y no depende de ella.',
      ['Creer que cualquier UPDATE mueve la marca temporal.'],
      ['incremental:queries', 'incremental:strip'], ['incremental:verdict', 'narrative:why', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence'],
      [cop(SKIP_TS.diffCOP)]),
    q('q4-4', 4, `L001 modifica T007 a los ${fmtInt(LONG_TX_STMT?.at ?? 0)} ms y confirma a los ${fmtInt(LONG_COMMIT?.at ?? 0)} ms. ¿Se extrae esa modificación con el watermark del mayor valor leído, con una ventana de ${fmtInt(LOOKBACK_MS)} ms y con el cursor compuesto?`,
      'Explicar por qué una transacción larga queda por debajo del watermark y qué la recupera.',
      'La marca la fija la sentencia, no el COMMIT: cuando L001 confirma, el watermark ya superó a su marca.',
      'Elija la variante de la transacción larga, avance hasta la confirmación de L001 y mire la fila T007 respecto de la línea del watermark.',
      `Con el mayor valor leído como watermark no se extrae (${cop(LONG_MAX.diffCOP)} COP). La ventana de ${fmtInt(LOOKBACK_MS)} ms la recupera (${cop(LONG_LOOK.diffCOP)} COP) a costa de ${read(LONG_LOOK)} filas leídas contra ${read(LONG_MAX)}; el cursor compuesto no la recupera (${cop(LONG_COMP.diffCOP)} COP).`,
      'La visibilidad de una fila empieza en el COMMIT, pero su cursor es anterior: ningún cursor de la tabla conoce esa diferencia. Releer hacia atrás (con costo) o capturar por el log la cierra; un trigger con tabla de cambios leída por secuencia tampoco la cierra, porque la secuencia se asigna al escribir y no al confirmar.',
      ['Creer que el cursor compuesto resuelve las filas que confirman tarde.', 'Creer que la ventana no tiene costo.'],
      ['incremental:queries', 'incremental:strip'], ['incremental:verdict', 'narrative:why', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence'],
      [cop(LONG_MAX.diffCOP)]),
  ],
  elementKeys: {
    'incremental:queries': 'Evidencia · consulta con watermark antes y después, filas leídas y acumuladas e historial de consultas',
    'incremental:strip': 'Evidencia · filas del origen ordenadas por cursor, con la línea del watermark y qué lee la siguiente consulta',
    'incremental:verdict': 'Conclusión · filas del destino que difieren del origen y veredicto de cada estrategia en la vista Incremental',
  },
};
