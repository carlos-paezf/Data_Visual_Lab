import type { PipelineConfig } from '../../domain';
import { summarize, type RunSummary } from '../../domain/l3-facts';
import { runVariant } from '../../state/scenario';
import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategySpec } from './common';

const cdc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'log-cdc', ...p }) as PipelineConfig;
const S = (id: string, label: string, p: Record<string, unknown>): StrategySpec => ({ id, label, config: cdc(p) });
const BETWEEN = { at: 'between-events', txId: 'C104', eventIndex: 1, restartAfterMs: 5000 };
const AFTER = { at: 'after-target-commit', txId: 'C104' };
const BEFORE = { at: 'before-target-commit', txId: 'C104' };

export const CH12_VARIANTS: readonly ChapterVariant[] = [
  { id: 'atomic', label: 'Sin fallos: un commit por transacción o por evento', scriptId: 'base',
    strategies: [
      S('atomic:atomic', 'Un commit por transacción (atomic)', { consumer: { txBoundary: 'atomic' } }),
      S('atomic:per-event', 'Un commit por evento (per-event)', { consumer: { txBoundary: 'per-event' } }),
    ],
    note: 'Sin ningún fallo, compara el límite transaccional del destino. C104 tiene dos operaciones: con un commit por transacción aparecen juntas; con un commit por evento hay un instante en que el destino ya tiene una y no la otra. Reúne las variantes «atomic» y «per-event» porque lo que enseña es el contraste entre ambas.' },
  { id: 'crash-between', label: 'Fallo entre las sentencias de C104 (incidente 12)', scriptId: 'base',
    strategies: [
      S('crash-between:per-event', 'Un commit por evento (per-event)', { consumer: { txBoundary: 'per-event', crash: BETWEEN } }),
      S('crash-between:atomic', 'Un commit por transacción (atomic)', { consumer: { txBoundary: 'atomic', crash: BETWEEN } }),
    ],
    note: 'El consumidor falla entre las dos operaciones de C104. Con un commit por evento el destino queda con la transacción a medias hasta la reentrega; con atomic lo que estaba en memoria se descarta y ningún estado intermedio llegó a ser visible.' },
  { id: 'same-transaction', label: 'Commit del destino correcto y checkpoint que falla', scriptId: 'base',
    strategies: [
      S('same-transaction:same', 'Checkpoint en el mismo commit del destino', { consumer: { checkpointPolicy: 'same-transaction', crash: AFTER } }),
      S('same-transaction:after', 'Checkpoint tras el commit del destino', { consumer: { checkpointPolicy: 'after-commit', crash: AFTER } }),
    ],
    primary: 'same-transaction:same',
    note: 'El destino confirma C104 completa y el consumidor falla en ese instante. Con el checkpoint en el mismo commit no queda nada por repetir; con el checkpoint aparte, la cola reentrega la transacción entera y la aplicación versionada la descarta. Muestra que el límite de la transacción de destino puede incluir también el checkpoint.' },
  { id: 'checkpoint-early', label: 'Checkpoint confirmado antes de persistir C104', scriptId: 'base',
    strategies: [
      S('checkpoint-early:early', 'Checkpoint antes del commit del destino', { consumer: { checkpointPolicy: 'before-commit', crash: BEFORE } }),
      S('checkpoint-early:late', 'Checkpoint después del commit del destino', { consumer: { checkpointPolicy: 'after-commit', crash: BEFORE } }),
    ],
    primary: 'checkpoint-early:early',
    note: 'El checkpoint acredita las dos operaciones de C104 y el consumidor falla antes de su commit: el destino pierde la transacción completa. Contrasta una pérdida con las inconsistencias temporales de las variantes anteriores, que se corrigen solas.' },
];

const BY_ID = Object.fromEntries(CH12_VARIANTS.map((v) => [v.id, runVariant(v)]));
const sum = (vid: string, strat: string): RunSummary => summarize(BY_ID[vid].strategies.find((s) => s.spec.id === `${vid}:${strat}`)!.run);
const fact = (vid: string, strat: string) => BY_ID[vid].facts.strategies.find((s) => s.id === `${vid}:${strat}`);
const vidOf = (f: Facts): string => f.primary.id.split(':')[0];
const diff = (vid: string, strat: string): number => fact(vid, strat)?.diffCOP ?? 0;
const cop = (n: number | undefined): string => (n === undefined ? 'ausente' : `${fmtInt(n)} COP`);

const AT = { a: sum('atomic', 'atomic'), p: sum('atomic', 'per-event') };
const CB = { p: sum('crash-between', 'per-event'), a: sum('crash-between', 'atomic') };
const SA = { s: sum('same-transaction', 'same'), a: sum('same-transaction', 'after') };
const CE = { e: sum('checkpoint-early', 'early'), l: sum('checkpoint-early', 'late') };

export const ch12: ChapterModule = {
  chapter: {
    id: 12, title: 'Atomicidad', status: 'available',
    objective: 'Detectar un estado intermedio inconsistente del destino y relacionarlo con el límite de commit y con el momento del checkpoint.',
    guide: '¿Puede alguien consultar el destino entre las dos operaciones de una misma transacción de origen?',
    intro: 'Una transacción de origen confirma todas sus operaciones a la vez. El consumidor puede reproducirla en el destino con un solo commit (atomic) o con un commit por evento (per-event). En el segundo caso, entre dos commits el destino muestra una combinación que el origen nunca tuvo; si además el consumidor falla en medio, esa condición dura hasta la reentrega. Compare los límites y observe cuándo el checkpoint se guarda respecto del commit.',
    prerequisite: 'Capítulo 6 (Transaction Log): operaciones y transacción confirmada.',
    variants: CH12_VARIANTS,
    stage: 'boundary', stages: ['boundary', 'recovery', 'recon'],
    listings: ['l3-tx', 'l3-order'],
    conclusion: (f) => {
      const vid = vidOf(f);
      const head = `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP.`;
      if (vid === 'atomic') {
        return `${head} Sin fallos, el destino con un commit por transacción hace ${AT.a.targetCommits} commits y deja ${AT.a.partialCommits} estados a medias; con un commit por evento hace ${AT.p.targetCommits} y deja ${AT.p.partialCommits} (${AT.p.partialLabels.join(', ') || 'ninguno'}): entre ambos commits el destino tuvo T001 actualizada y T009 ausente, un estado que el origen nunca tuvo. Las dos terminan con ${AT.a.rows} filas y ${fmtDiff(diff('atomic', 'atomic'))} COP de diferencia: la inconsistencia es temporal.`;
      }
      if (vid === 'crash-between') {
        return `${head} Con un commit por evento y un fallo entre las dos operaciones de C104, el destino quedó con ${CB.p.partialLabels.join(', ') || 'ninguna transacción a medias'} hasta la reentrega (${CB.p.redeliveries}): T001 en ${cop(CB.p.value.T001)} y T009 presente solo después. Con un commit por transacción hubo ${CB.a.partialCommits} estados a medias y se reentregaron ${CB.a.redeliveries} eventos. Ambas terminan sin divergencias (${fmtDiff(diff('crash-between', 'per-event'))} y ${fmtDiff(diff('crash-between', 'atomic'))} COP): lo que difiere es lo que alguien pudo leer mientras tanto.`;
      }
      if (vid === 'same-transaction') {
        return `${head} El destino confirma C104 y el consumidor falla de inmediato. Con el checkpoint en el mismo commit hay ${SA.s.redeliveries} reentregas (${SA.s.repeatedEffects} efectos repetidos); con el checkpoint después del commit se reentregan ${SA.a.redeliveries} eventos y se descartan ${SA.a.discardedDuplicate} (${SA.a.repeatedEffects} efectos repetidos). Ambos destinos coinciden con el origen (${fmtDiff(diff('same-transaction', 'same'))} y ${fmtDiff(diff('same-transaction', 'after'))} COP) y ninguno tuvo estados a medias (${SA.s.partialCommits} y ${SA.a.partialCommits}): el checkpoint no cambia el resultado, cambia cuánto se repite.`;
      }
      return `${head} Con el checkpoint antes del commit, el consumidor falla y los offsets ${CE.e.creditedWithoutEffect.join(' y ')} quedan acreditados sin efecto: el destino no recibe C104, T001 se queda en ${cop(CE.e.value.T001)} y T009 falta (${fmtDiff(diff('checkpoint-early', 'early'))} COP, ${fact('checkpoint-early', 'early')?.counts?.missing ?? 0} falta y ${fact('checkpoint-early', 'early')?.counts?.different ?? 0} distinta). Con el checkpoint después del commit se reentregan ${CE.l.redeliveries} eventos y el destino coincide con el origen (${fmtDiff(diff('checkpoint-early', 'late'))} COP). A diferencia de un estado a medias, esta pérdida no se corrige sola.`;
    },
    limitations: [
      'Principio general: no todo sistema CDC conserva los límites transaccionales en el consumidor. Muchos entregan eventos por fila, sin el tamaño de la transacción, y entonces el destino no puede aplicar de forma atómica; el simulador lo refleja rechazando «atomic» con eventos emitidos sin esperar el COMMIT.',
      'Decisión del escenario: «atomic» acumula los eventos de una transacción hasta tener su tamaño y los aplica en un solo commit del destino. Un estado intermedio solo se llama temporalmente inconsistente aquí cuando alguna transacción de origen aparece a medias; el simulador no modela lectores concurrentes ni niveles de aislamiento del destino.',
      'Un offset confirmado no garantiza por sí mismo un efecto único: que el checkpoint comparta el commit con los datos es lo que evita repetir, no el offset.',
      'Terminología: atomicidad (todo o nada en un commit), idempotencia (repetir no cambia el estado), deduplicación y semántica de entrega son conceptos distintos; se habla de efecto «efectivamente una vez», no «exactamente una vez».',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué valores tendrán T001 y T009 en el destino entre los dos commits de C104 con un commit por evento.',
      'En el Transaction Boundary Viewer seleccione la última operación del primer commit de C104: es el estado temporalmente inconsistente.',
      'Con la variante de fallo entre sentencias, compare cuánto dura esa condición con un commit por evento y que con atomic no llega a existir.',
      'Con la variante del checkpoint en el mismo commit, muestre que desaparece la reentrega.',
      'Cierre con la pérdida del checkpoint previo al commit: no es una inconsistencia temporal, es un destino que ya no converge.',
    ],
  },
  elementKeys: {
    'boundary:commits': 'Evidencia · commits del destino, eventos de cada transacción y estado de cada operación',
    'boundary:consistency': 'Conclusión · marca de estado temporalmente inconsistente, transacciones parciales y estado tras cada commit',
  },
  questions: [
    q('q12-1', 12, 'El consumidor falla entre las dos operaciones de C104. Con un commit por evento, ¿qué ve quien consulta el destino mientras tanto, y qué ve con un commit por transacción?',
      'Detectar el estado intermedio inconsistente de una transacción de varias operaciones.',
      'C104 actualiza T001 e inserta T009. El consumidor falla justo después de la primera operación.',
      'Elija la variante de fallo entre sentencias y avance hasta el commit de la primera operación y hasta el fallo.',
      `Con un commit por evento el destino tiene T001 en ${cop(CB.p.value.T001)} y T009 ausente (${CB.p.partialLabels.join(', ')}), un estado que el origen nunca tuvo, hasta la reentrega. Con un commit por transacción no se llega a ver ninguna de las dos operaciones hasta que se reentregan juntas (${CB.a.partialCommits} estados a medias).`,
      'La visibilidad del destino la define su commit, no la transacción de origen. Dos commits dejan una ventana en la que la combinación es inconsistente.',
      ['Creer que el destino siempre refleja transacciones completas.', 'Creer que el estado final correcto implica que nunca hubo un estado intermedio incorrecto.'],
      ['boundary:commits', 'narrative:what'], ['boundary:consistency', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['temporalmente inconsistente', 'parcial:']),
    q('q12-2', 12, 'Sin ningún fallo, ¿hay un momento en que el destino muestre T001 actualizada sin T009 con un commit por evento? ¿Y con un commit por transacción?',
      'Distinguir un commit por transacción de un commit por evento aunque el estado final sea el mismo.',
      'C104 llega al destino completa en una variante y en dos commits en la otra, sin fallos.',
      'Elija la variante sin fallos y compare, tras cada commit, las dos columnas del Transaction Boundary Viewer.',
      `Con un commit por evento sí: tras el primer commit de C104 el destino tiene T001 actualizada y T009 ausente (${AT.p.partialLabels.join(', ')}), ${AT.p.partialCommits} estado a medias; con un commit por transacción no (${AT.a.partialCommits}). Los dos terminan igual (${AT.a.rows} filas, ${fmtDiff(diff('atomic', 'atomic'))} COP).`,
      'Una consulta que ocurra entre los dos commits ve una combinación inexistente en el origen aunque después todo converja.',
      ['Creer que si el destino final coincide, nadie pudo leer un estado incorrecto.'],
      ['boundary:commits', 'narrative:what'], ['boundary:consistency', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['temporalmente inconsistente', 'parcial:']),
    q('q12-3', 12, 'El destino confirma C104 completa y el consumidor falla antes de guardar el checkpoint. ¿Qué se reentrega con el checkpoint aparte y qué con el checkpoint en el mismo commit?',
      'Relacionar el límite del commit del destino con la repetición tras un fallo.',
      'El efecto de C104 ya está en el destino. La diferencia está en dónde vive el checkpoint.',
      'Elija la variante del checkpoint en el mismo commit y compare la línea de tiempo de recuperación de las dos columnas.',
      `Con el checkpoint aparte se reentregan ${SA.a.redeliveries} eventos (toda C104) y la aplicación versionada descarta ${SA.a.discardedDuplicate}; con el checkpoint en el mismo commit no se reentrega nada (${SA.s.redeliveries}), porque datos y checkpoint se confirmaron juntos. Ambos destinos coinciden con el origen.`,
      'Si datos y checkpoint están en la misma transacción del destino, o ambos existen o ninguno: no hay ventana entre los dos.',
      ['Creer que el checkpoint aparte siempre es incorrecto: con aplicación idempotente la repetición es inofensiva.'],
      ['boundary:commits', 'recovery:steps', 'narrative:what'], ['recovery:outcome', 'boundary:consistency', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['Recuperación: descartado', 'parcial:']),
    q('q12-4', 12, 'El checkpoint acredita las dos operaciones de C104 y el consumidor falla antes del commit del destino. ¿Qué queda en el destino y por qué no se corrige solo?',
      'Distinguir una pérdida por checkpoint prematuro de una inconsistencia temporal.',
      'El checkpoint avanza hasta el offset 9 y el consumidor falla antes de aplicar C104.',
      'Elija la variante de checkpoint antes de persistir y compare el destino con el origen confirmado.',
      `El destino no recibe C104: T001 queda en ${cop(CE.e.value.T001)} (en vez de ${cop(CE.l.value.T001)}) y T009 falta (${fmtDiff(diff('checkpoint-early', 'early'))} COP; ${fact('checkpoint-early', 'early')?.counts?.missing ?? 0} falta y ${fact('checkpoint-early', 'early')?.counts?.different ?? 0} distinta). No se reentrega porque el checkpoint ya acredita los offsets ${CE.e.creditedWithoutEffect.join(' y ')}.`,
      'Una inconsistencia temporal se corrige al aplicar el resto de la transacción; una pérdida no, porque nada vuelve a entregar lo acreditado.',
      ['Creer que cualquier divergencia del destino es transitoria.'],
      ['boundary:commits', 'recovery:steps', 'narrative:what'], ['boundary:consistency', 'recovery:outcome', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      [RECON_LABEL.missing, 'parcial:']),
  ],
};
