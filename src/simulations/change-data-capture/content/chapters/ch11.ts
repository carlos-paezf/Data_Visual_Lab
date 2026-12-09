import type { PipelineConfig } from '../../domain';
import { summarize, type RunSummary } from '../../domain/l3-facts';
import { runVariant } from '../../state/scenario';
import { fmtDiff, fmtInt } from '../format';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategySpec } from './common';

const cdc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'log-cdc', ...p }) as PipelineConfig;
const crash = (at: 'before-target-commit' | 'after-target-commit', txId = 'C102') => ({ at, txId });
const S = (id: string, label: string, p: Record<string, unknown>): StrategySpec => ({ id, label, config: cdc(p) });

export const CH11_VARIANTS: readonly ChapterVariant[] = [
  { id: 'after-persist', label: 'Fallo tras persistir y antes del checkpoint (incidente 10)', scriptId: 'base',
    strategies: [
      S('after-persist:ver', 'Aplicación versionada · checkpoint tras el commit', { consumer: { crash: crash('after-target-commit') } }),
      S('after-persist:append', 'Append · checkpoint tras el commit', { consumer: { applyPolicy: 'append', crash: crash('after-target-commit') } }),
      S('after-persist:same', 'Append · checkpoint en el mismo commit', { consumer: { applyPolicy: 'append', checkpointPolicy: 'same-transaction', crash: crash('after-target-commit') } }),
    ],
    note: 'El consumidor falla después de confirmar C102 en el destino y antes de persistir el checkpoint. La cola reentrega: con append el efecto se repite, con la aplicación versionada se descarta y con el checkpoint en el mismo commit ni siquiera hay reentrega. Es la variante que separa "el offset no avanzó" de "el efecto se duplicó".' },
  { id: 'before-commit', label: 'Checkpoint antes del commit (incidente 11)', scriptId: 'base',
    strategies: [
      S('before-commit:early', 'Checkpoint antes del commit del destino', { consumer: { checkpointPolicy: 'before-commit', crash: crash('before-target-commit') } }),
      S('before-commit:late', 'Checkpoint después del commit del destino', { consumer: { checkpointPolicy: 'after-commit', crash: crash('before-target-commit') } }),
    ],
    primary: 'before-commit:early',
    note: 'Mismo fallo, distinto orden entre checkpoint y commit. Con el checkpoint primero, el offset acredita un evento que nunca llegó al destino y la reentrega no lo recupera; con el checkpoint después, el evento se reentrega. Enseña que el orden de esas dos escrituras decide si se pierde algo.' },
  { id: 'before-persist', label: 'Fallo antes de persistir (incidente 9)', scriptId: 'base',
    strategies: [
      S('before-persist:late', 'Checkpoint después del commit del destino', { consumer: { checkpointPolicy: 'after-commit', crash: crash('before-target-commit') } }),
      S('before-persist:same', 'Checkpoint en el mismo commit del destino', { consumer: { checkpointPolicy: 'same-transaction', crash: crash('before-target-commit') } }),
    ],
    note: 'El consumidor falla antes del commit del destino. Como el checkpoint no avanzó, el evento se reentrega y no se pierde nada, con las dos políticas correctas. Es el contraste con la variante anterior: la reentrega es la consecuencia deseada de un checkpoint tardío, no un defecto.' },
  { id: 'restart', label: 'Reinicio del conector con re-captura (incidente 19)', scriptId: 'base',
    strategies: [
      S('restart:event-id', 'Append · deduplicación por eventId', { connector: { restart: { at: 43000, rewindTransactions: 2 } }, consumer: { applyPolicy: 'append', dedupPolicy: 'event-id' } }),
      S('restart:position', 'Append · deduplicación por posición', { connector: { restart: { at: 43000, rewindTransactions: 2 } }, consumer: { applyPolicy: 'append', dedupPolicy: 'position' } }),
      S('restart:ver', 'Aplicación versionada · deduplicación por eventId', { connector: { restart: { at: 43000, rewindTransactions: 2 }, }, consumer: { dedupPolicy: 'event-id' } }),
    ],
    note: 'El conector se reinicia desde un checkpoint anterior y vuelve a capturar cambios ya entregados con eventId nuevos. A diferencia de la reentrega de la cola, es otro mecanismo de repetición: la deduplicación por eventId no lo reconoce, la de posición sí y la aplicación versionada lo absorbe aunque la deduplicación falle.' },
];

const BY_ID = Object.fromEntries(CH11_VARIANTS.map((v) => [v.id, runVariant(v)]));
const sum = (vid: string, strat: string): RunSummary => summarize(BY_ID[vid].strategies.find((s) => s.spec.id === `${vid}:${strat}`)!.run);
const fact = (vid: string, strat: string) => BY_ID[vid].facts.strategies.find((s) => s.id === `${vid}:${strat}`);
const vidOf = (f: Facts): string => f.primary.id.split(':')[0];
const cop = (n: number | undefined): string => (n === undefined ? 'sin fila' : `${fmtInt(n)} COP`);

const AP = { v: sum('after-persist', 'ver'), a: sum('after-persist', 'append'), s: sum('after-persist', 'same') };
const BC = { e: sum('before-commit', 'early'), l: sum('before-commit', 'late') };
const BP = { l: sum('before-persist', 'late'), s: sum('before-persist', 'same') };
const RS = { e: sum('restart', 'event-id'), p: sum('restart', 'position'), v: sum('restart', 'ver') };
const diff = (vid: string, strat: string): number => fact(vid, strat)?.diffCOP ?? 0;

export const ch11: ChapterModule = {
  chapter: {
    id: 11, title: 'Checkpoints e idempotencia', status: 'available',
    objective: 'Explicar por qué un offset confirmado no garantiza un efecto único y determinar, para cada orden entre commit y checkpoint, si un fallo pierde eventos o los repite.',
    guide: '¿Qué ocurre con un evento si el consumidor falla justo antes o justo después de confirmar su efecto?',
    intro: 'El consumidor guarda un checkpoint para saber desde dónde reanudar y el destino tiene su propio commit: son dos escrituras que no ocurren a la vez. Si el checkpoint se guarda después del commit, un fallo entre ambos provoca una reentrega (al menos una vez); si se guarda antes, un fallo pierde el evento (como máximo una vez). El efecto único se obtiene aplicando de forma idempotente o confirmando datos y checkpoint en la misma transacción. Compare las políticas con el mismo fallo.',
    prerequisite: 'Capítulo 10 (Ordenamiento) y el simulador Medallion (idempotencia por lote).',
    variants: CH11_VARIANTS,
    stage: 'checkpoint', stages: ['checkpoint', 'recovery', 'recon'],
    listings: ['l3-upsert', 'l3-order'],
    conclusion: (f) => {
      const vid = vidOf(f);
      const head = `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP.`;
      if (vid === 'after-persist') {
        return `${head} Tras el fallo, la cola reentrega ${AP.v.redeliveries} evento (offset 6). Con la aplicación versionada se descarta (${AP.v.discardedDuplicate} descartado, ${AP.v.repeatedEffects} efectos repetidos, ${AP.v.rows} filas, 0 divergencias); con append el mismo cambio se aplica ${AP.a.repeatedEffects + 1} veces (${AP.a.repeatedEffects} repetido) y T002 queda con ${AP.a.copies.T002} filas; con el checkpoint en el mismo commit no hay reentrega (${AP.s.redeliveries}) y el cambio se aplica una sola vez (${AP.s.repeatedEffects} repetidos). El offset no avanzó en ninguno de los tres: lo que cambia es si aplicar de nuevo es inofensivo.`;
      }
      if (vid === 'before-commit') {
        return `${head} Con el checkpoint antes del commit, el consumidor falla y el offset ${BC.e.creditedWithoutEffect.join(', ')} queda acreditado sin efecto en el destino: T002 se queda en ${cop(BC.e.value.T002)} en vez de ${cop(BC.l.value.T002)} (${fmtDiff(diff('before-commit', 'early'))} COP, ${fact('before-commit', 'early')?.counts?.different ?? 0} clave distinta) y no hay reentrega porque el checkpoint dice que ya se procesó. Con el checkpoint después del commit se reentrega ${BC.l.redeliveries} evento y el destino coincide con el origen (${fmtDiff(diff('before-commit', 'late'))} COP).`;
      }
      if (vid === 'before-persist') {
        return `${head} El consumidor falla antes del commit del destino (${BP.l.interrupted} entrega interrumpida). Como el checkpoint no había avanzado, el evento se reentrega (${BP.l.redeliveries}) y se aplica una sola vez: ${BP.l.rows} filas y ${fmtInt(BP.l.sum)} COP, ${fmtDiff(diff('before-persist', 'late'))} COP de diferencia. Con el checkpoint en el mismo commit el resultado es el mismo (${BP.s.rows} filas, ${fmtDiff(diff('before-persist', 'same'))} COP). La reentrega no es un error: es el costo de no perder eventos.`;
      }
      return `${head} El conector se reinicia y re-captura ${RS.e.applied - RS.p.applied} cambios ya entregados con eventId nuevos. La deduplicación por eventId no los reconoce: se aplican ${RS.e.repeatedEffects} efectos repetidos y el destino queda con ${RS.e.rows} filas. La deduplicación por posición descarta ${RS.p.discardedDuplicate} (${RS.p.repeatedEffects} repetidos, ${RS.p.rows} filas). La aplicación versionada descarta ${RS.v.discardedDuplicate} aunque la deduplicación sea por eventId y deja ${RS.v.rows} filas, ${fmtDiff(diff('restart', 'ver'))} COP de diferencia. Con append, las filas extra de T001 y T002 son su historial, no repetición.`;
    },
    limitations: [
      'Principio general: un offset o checkpoint confirmado no garantiza por sí mismo un efecto único. Lo que garantiza que repetir sea inofensivo es la idempotencia de la aplicación (o confirmar datos y checkpoint en la misma transacción), no el checkpoint.',
      'Terminología: deduplicación (descartar lo ya visto), idempotencia (repetir no cambia el estado), semántica de entrega (al menos una vez, como máximo una vez) y garantía de procesamiento (qué efecto queda en el destino) son conceptos distintos. Se usa «efectivamente una vez» para el efecto, no «exactamente una vez», que el simulador no afirma ni promete.',
      'Decisión del escenario: before-commit equivale aquí a como máximo una vez; after-commit, a al menos una vez; aplicación versionada o checkpoint en la misma transacción, a efecto efectivamente una vez. En sistemas reales eso depende de que el destino admita transacciones que incluyan el checkpoint, lo cual no siempre ocurre.',
      'Hay dos mecanismos de repetición distintos: la reentrega de la cola (mismo eventId) y el reinicio del conector desde un checkpoint anterior (eventId nuevos). El simulador conserva el conjunto de eventId vistos en el mismo commit del destino.',
      'Con append cada cambio es una fila (una tabla de historial), de modo que la reconciliación marca como duplicadas claves con actualizaciones legítimas; el efecto repetido se mide aparte, contando aplicaciones del mismo cambio.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida predecir, antes de reproducir la primera variante, cuántas veces se aplica el cambio del offset 6 con cada política.',
      'En el Checkpoint Explorer compare la columna «Checkpoint» con la de efecto: un offset acreditado sin efecto es la evidencia del checkpoint prematuro.',
      'En el Recovery Timeline siga el orden fallo, reintento, reentrega, aplicación o descarte y confirmación.',
      'Contraste las dos variantes de fallo antes del commit: lo único que cambia es si el checkpoint se persistió primero.',
      'Cierre con el reinicio del conector: explique que la deduplicación por eventId no sirve cuando la re-captura genera eventId nuevos.',
    ],
  },
  elementKeys: {
    'ckpt:positions': 'Evidencia · posición leída, aplicada y confirmada, restartLsn, confirmedCommitLsn y offset del consumidor',
    'ckpt:effect': 'Conclusión · efecto de cada offset en el destino, evidencia del checkpoint prematuro y aplicaciones repetidas',
    'recovery:steps': 'Evidencia · fallo, reintento, reentrega y reinicio ocurridos',
    'recovery:outcome': 'Conclusión · efecto aplicado, descarte y confirmación tras la recuperación',
  },
  questions: [
    q('q11-1', 11, 'El consumidor falla después de confirmar C102 en el destino y antes de guardar el checkpoint. ¿Cuántas veces se aplica el cambio de T002 con append, con la aplicación versionada y con el checkpoint en el mismo commit?',
      'Predecir cuántas veces se aplica un cambio tras un fallo entre el commit del destino y el checkpoint.',
      'El efecto de C102 ya está en el destino, pero el checkpoint sigue en el offset 5. La cola reentrega desde allí.',
      'Elija la variante de fallo tras persistir y compare las tres columnas del Checkpoint Explorer al final.',
      `Con append se aplica ${AP.a.repeatedEffects + 1} veces (${AP.a.repeatedEffects} repetida) y T002 queda con ${AP.a.copies.T002} filas; con la versionada una sola vez: la reentrega se descarta (${AP.v.discardedDuplicate} descartada); con el checkpoint en el mismo commit una sola vez, porque no hay reentrega (${AP.s.redeliveries}).`,
      'La reentrega es consecuencia de que el checkpoint se guarda después del commit. Que repetir el evento duplique el efecto depende de la política de aplicación.',
      ['Creer que la reentrega siempre duplica el efecto.', 'Creer que el checkpoint garantiza que cada evento se aplica una sola vez.'],
      ['ckpt:positions', 'recovery:steps', 'narrative:what'], ['ckpt:effect', 'recovery:outcome', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['×2', 'Checkpoint prematuro']),
    q('q11-2', 11, 'Con el checkpoint guardado antes del commit, el consumidor falla antes de confirmar C102. ¿Qué evento se pierde y por qué la reentrega no lo recupera?',
      'Identificar un checkpoint prematuro con su evidencia y explicar la pérdida de un evento.',
      'El checkpoint avanza al offset 6 y luego el consumidor falla antes del commit del destino.',
      'Elija la variante de checkpoint antes del commit y mire qué offsets acredita el checkpoint y cuáles tienen efecto.',
      `Se pierde el offset ${BC.e.creditedWithoutEffect.join(', ')} (T002 pasa a ${cop(BC.l.value.T002)}): queda acreditado por el checkpoint pero sin efecto en el destino, que conserva ${cop(BC.e.value.T002)} (${fmtDiff(diff('before-commit', 'early'))} COP frente al origen). La reentrega parte del checkpoint, que ya dice que ese offset se procesó; con el checkpoint tras el commit se reentrega y el destino converge.`,
      'El checkpoint solo es una promesa de que lo anterior ya tiene efecto. Si se escribe antes que el efecto, puede prometer algo que no ocurrió.',
      ['Creer que cualquier fallo se corrige reentregando.', 'Creer que un checkpoint más avanzado es siempre mejor.'],
      ['ckpt:positions', 'recovery:steps', 'narrative:what'], ['ckpt:effect', 'recovery:outcome', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['Checkpoint prematuro', 'sin efecto en el destino']),
    q('q11-3', 11, 'El consumidor falla antes del commit del destino y el checkpoint se guarda después del commit. ¿Se pierde algún evento? ¿Cuántas veces se aplica el afectado?',
      'Explicar por qué un fallo antes de persistir no pierde eventos con un checkpoint tardío.',
      'El fallo ocurre con el evento del offset 6 en memoria, antes de su commit en el destino.',
      'Elija la variante de fallo antes de persistir y siga la línea de tiempo hasta la confirmación.',
      `No se pierde ninguno: el checkpoint seguía en el offset 5, la cola reentrega el offset 6 (${BP.l.redeliveries} reentrega) y se aplica una vez; el destino queda con ${BP.l.rows} filas y ${fmtDiff(diff('before-persist', 'late'))} COP de diferencia. Con el checkpoint en el mismo commit el resultado es el mismo.`,
      'Un checkpoint tardío convierte el fallo en una reentrega: entrega al menos una vez a cambio de no perder nada.',
      ['Creer que todo fallo antes del commit deja el destino incorrecto.'],
      ['ckpt:positions', 'recovery:steps', 'narrative:what'], ['recovery:outcome', 'ckpt:effect', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['Recuperación: efecto aplicado']),
    q('q11-4', 11, 'El conector se reinicia y re-captura cambios con eventId nuevos. ¿Qué deduplicación los reconoce y cuál no?',
      'Distinguir deduplicación por identidad de la emisión (eventId) y por identidad del cambio (posición o versión).',
      'La re-captura repite cambios de C103 y C104 con eventId distintos de los originales.',
      'Elija la variante de reinicio del conector y compare las tres columnas al final.',
      `La deduplicación por eventId no los reconoce: aplica ${RS.e.repeatedEffects} efectos repetidos. La de posición descarta ${RS.p.discardedDuplicate} y deja ${RS.p.repeatedEffects} repetidos. La aplicación versionada también los descarta (${RS.v.discardedDuplicate}) aunque su deduplicación sea por eventId, porque la versión identifica el cambio.`,
      'El eventId identifica la emisión; la posición o la versión identifican el cambio. Una re-captura cambia la primera y conserva las segundas.',
      ['Creer que el eventId identifica el cambio.', 'Creer que reiniciar el conector equivale a una reentrega de la cola.'],
      ['ckpt:positions', 'recovery:steps', 'narrative:what'], ['ckpt:effect', 'recovery:outcome', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['×2', 'Recuperación: descartado']),
  ],
};
