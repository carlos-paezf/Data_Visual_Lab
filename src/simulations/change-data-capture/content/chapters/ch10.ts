import type { PipelineConfig } from '../../domain';
import { orderingAt, verText } from '../../domain/l3-order';
import { summarize, type RunSummary } from '../../domain/l3-facts';
import { runVariant } from '../../state/scenario';
import { fmtDiff, fmtInt } from '../format';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategySpec } from './common';

const cdc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'log-cdc', ...p }) as PipelineConfig;
const VERSIONED = (vid: string): StrategySpec => ({ id: `${vid}:ver`, label: 'Aplicación versionada (compara versiones)', config: { strategy: 'log-cdc' } as PipelineConfig });
const BLIND = (vid: string, p: Record<string, unknown> = {}): StrategySpec => ({ id: `${vid}:blind`, label: 'Aplicación ciega (gana el último en llegar)', config: cdc({ ...p, consumer: { applyPolicy: 'blind-upsert' } }) });
const withVer = (p: Record<string, unknown>): PipelineConfig => cdc(p);

export const CH10_VARIANTS: readonly ChapterVariant[] = [
  { id: 'in-order', label: 'En orden: la llegada coincide con el orden lógico', scriptId: 'base',
    strategies: [VERSIONED('in-order'), BLIND('in-order')],
    note: 'Línea base sin incidentes: la cola entrega en el orden de emisión y las dos políticas coinciden con el origen. Sirve para ver qué aspecto tiene una llegada que respeta el orden lógico antes de romperlo.' },
  { id: 'duplicate', label: 'Entrega duplicada de un evento (incidente 6)', scriptId: 'base',
    strategies: [
      { ...VERSIONED('duplicate'), config: withVer({ queue: { duplicateOffsets: [5] } }) },
      BLIND('duplicate', { queue: { duplicateOffsets: [5] } }),
      { id: 'duplicate:append', label: 'Anexar cada evento (append)', config: cdc({ queue: { duplicateOffsets: [5] }, consumer: { applyPolicy: 'append' } }) },
    ],
    note: 'La cola entrega dos veces el offset 5 (T008). Compara tres políticas: la versionada descarta la repetición; la ciega la reescribe con el mismo valor (idempotente, aunque escribe de más); append añade otra fila. Enseña que repetir un evento no daña si aplicarlo es idempotente.' },
  { id: 'reorder', label: 'Desorden de dos eventos de la misma clave (incidente 7)', scriptId: 'hotkey',
    strategies: [
      { ...VERSIONED('reorder'), config: withVer({ queue: { reorderOffsets: [6, 7] } }) },
      BLIND('reorder', { queue: { reorderOffsets: [6, 7] } }),
    ],
    note: 'T002 recibe dos actualizaciones (C102 y C102b) que llegan invertidas. Es la variante que separa el tiempo de llegada del orden lógico: la política ciega retrocede el valor y la versionada lo conserva.' },
  { id: 'ties', label: 'Marca updated_at igual en transacciones distintas', scriptId: 'ties',
    strategies: [
      { ...VERSIONED('ties'), config: withVer({ queue: { reorderOffsets: [5, 6] } }) },
      BLIND('ties', { queue: { reorderOffsets: [5, 6] } }),
    ],
    note: 'C101 (T008) y C101b (T010) dejan el mismo updated_at porque el origen lo trunca a 1000 ms, y sus eventos llegan invertidos. Muestra que una marca de tiempo empatada no ordena y que, al ser claves distintas, el orden entre ellas no cambia el estado final: lo que importa es el orden por clave.' },
  { id: 'reinsert', label: 'Borrado, reinserción y evento tardío (incidente 17)', scriptId: 'reinsert',
    strategies: [
      { ...VERSIONED('reinsert'), config: withVer({ cut: { at: 45000 }, queue: { reorderOffsets: [5, 8] } }) },
      BLIND('reinsert', { cut: { at: 45000 }, queue: { reorderOffsets: [5, 8] } }),
    ],
    note: 'T003 se actualiza (C100) y se elimina (C103); el evento de la actualización llega después del borrado. Con corte a los 45 000 ms (antes de la reinserción de C105) muestra el efecto del marcador de borrado: sin él la clave reaparece con el valor antiguo.' },
];

const BY_ID = Object.fromEntries(CH10_VARIANTS.map((v) => [v.id, runVariant(v)]));
const sum = (vid: string, strat: string): RunSummary => summarize(BY_ID[vid].strategies.find((s) => s.spec.id === `${vid}:${strat}`)!.run);
const fact = (f: Facts, vid: string, strat: string) => f.strategies.find((s) => s.id === `${vid}:${strat}`);
const vidOf = (f: Facts): string => f.primary.id.split(':')[0];
const arrivalOf = (vid: string, key: string) => { const r = BY_ID[vid].primary.run; return orderingAt(r, r.operations.length).arrivals.find((a) => a.key === key); };
const cop = (n: number | undefined): string => (n === undefined ? 'sin fila' : `${fmtInt(n)} COP`);

const IN = { v: sum('in-order', 'ver'), b: sum('in-order', 'blind') };
const DU = { v: sum('duplicate', 'ver'), b: sum('duplicate', 'blind'), a: sum('duplicate', 'append') };
const RE = { v: sum('reorder', 'ver'), b: sum('reorder', 'blind') };
const TI = { v: sum('ties', 'ver'), b: sum('ties', 'blind') };
const RI = { v: sum('reinsert', 'ver'), b: sum('reinsert', 'blind') };
const diffOf = (vid: string, strat: string): number => fact(BY_ID[vid].facts, vid, strat)?.diffCOP ?? 0;
const T008_TIE = arrivalOf('ties', 'T008');
const T010_TIE = arrivalOf('ties', 'T010');
const RE_A = BY_ID.reorder.primary.run;
const reorderArrivals = orderingAt(RE_A, RE_A.operations.length).tracks.find((t) => t.key === 'T002')!;
const RI_ARR = orderingAt(BY_ID.reinsert.primary.run, BY_ID.reinsert.primary.run.operations.length).tracks.find((t) => t.key === 'T003')!.arrivals.filter((a) => a.operation !== 'r');
const RE_LATE = reorderArrivals.arrivals.find((a) => a.late);

export const ch10: ChapterModule = {
  chapter: {
    id: 10, title: 'Ordenamiento', status: 'available',
    objective: 'Predecir el estado del destino con reentrega, desorden y versiones en conflicto, y explicar por qué el tiempo de llegada de los eventos no basta para ordenarlos.',
    guide: '¿Qué valor queda en el destino si el último evento en llegar no es el último que ocurrió?',
    intro: 'Los eventos de cambio viajan por una cola que entrega al menos una vez: puede repetir un evento o entregar dos eventos de la misma clave en orden inverso. Si el consumidor escribe en el orden en que llegan, el destino puede quedar con un valor ya reemplazado. Cada cambio confirmado lleva una versión [commitLsn, seq]; el consumidor versionado solo aplica un evento si su versión supera a la última de esa clave. Compare las dos políticas con el mismo desorden y mire la decisión que toma cada una.',
    prerequisite: 'Capítulo 8 (Eventos de cambio): identidades del evento y versión [commitLsn, seq].',
    variants: CH10_VARIANTS,
    stage: 'order', stages: ['order', 'recovery', 'recon'],
    listings: ['l3-order'],
    conclusion: (f) => {
      const vid = vidOf(f);
      const head = `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP.`;
      if (vid === 'in-order') {
        return `${head} Con la llegada en orden (${IN.v.arrivalsLate} llegadas tardías, ${IN.v.repeatedDeliveries} repetidas) la aplicación versionada y la ciega dejan ${IN.v.rows} filas y ${fmtInt(IN.v.sum)} COP, sin divergencias: mientras la llegada respete el orden, comparar versiones no cambia el resultado; su utilidad aparece cuando la llegada se repite o se desordena.`;
      }
      if (vid === 'duplicate') {
        return `${head} El offset 5 llega ${DU.v.repeatedDeliveries + 1} veces. La política versionada descarta ${DU.v.discardedDuplicate} repetición y deja ${DU.v.rows} filas (${DU.v.repeatedEffects} efectos repetidos); la ciega reescribe el mismo valor (${DU.b.repeatedEffects} efecto repetido, ${DU.b.rows} filas, ${fmtDiff(diffOf('duplicate', 'blind'))} COP de diferencia): es idempotente, pero escribe de más; con append T008 queda con ${DU.a.copies.T008} filas y la reconciliación marca ${fact(BY_ID.duplicate.facts, 'duplicate', 'append')?.counts?.duplicate ?? 0} claves con más de una fila (T001 y T002 también, por sus actualizaciones). Repetir un evento no daña si aplicarlo es idempotente; deduplicar y ser idempotente son cosas distintas.`;
      }
      if (vid === 'reorder') {
        return `${head} Los dos eventos de T002 llegan invertidos (${RE.v.arrivalsLate} llegada posterior a una versión mayor). La versionada descarta el evento obsoleto (${RE.v.discardedStale} descartado) y deja T002 en ${cop(RE.v.value.T002)}, igual que el origen; la ciega aplica el último que llega y deja T002 en ${cop(RE.b.value.T002)}: ${fmtDiff(diffOf('reorder', 'blind'))} COP de diferencia y 1 clave distinta. El tiempo de llegada, por sí solo, puede dar un estado incorrecto.`;
      }
      if (vid === 'ties') {
        return `${head} T008 y T010 llevan el mismo updated_at (${fmtInt(T008_TIE?.updatedAt ?? 0)} ms) y llegan invertidos, pero sus versiones son ${T008_TIE ? verText(T008_TIE.version) : '—'} y ${T010_TIE ? verText(T010_TIE.version) : '—'}: la marca empatada no ordena, la versión sí. Como son claves distintas, ambas políticas convergen (${TI.v.rows} filas, ${fmtInt(TI.v.sum)} COP y ${TI.v.arrivalsLate} llegadas tardías dentro de una misma clave): el orden que importa es el de cada clave, no un orden global.`;
      }
      return `${head} El evento de la actualización de T003 (${RI_ARR.find((a) => a.operation === 'u') ? verText(RI_ARR.find((a) => a.operation === 'u')!.version) : '—'}) llega después del borrado (${RI_ARR.find((a) => a.operation === 'd') ? verText(RI_ARR.find((a) => a.operation === 'd')!.version) : '—'}). La versionada lo descarta con el marcador de borrado y el destino coincide con el origen (${RI.v.rows} filas); la ciega lo aplica y T003 reaparece con ${cop(RI.b.value.T003)}: 1 clave que sobra y ${fmtDiff(diffOf('reinsert', 'blind'))} COP de diferencia.`;
    },
    limitations: [
      'Principio general: la cola de un sistema real puede repartir los eventos en varias particiones; el orden se garantiza, como mucho, dentro de cada partición, y la entrega suele ser al menos una vez. Aquí hay una sola partición y el desorden y la repetición los provoca el escenario de forma determinista.',
      'Decisión del escenario: la versión [commitLsn, seq] es la de este simulador; otros sistemas usan otra identidad del cambio (posición del log, secuencia por clave, marca del productor). Las marcas de tiempo del origen no ordenan: una resolución gruesa produce empates, como en la variante de marcas iguales.',
      'Orden por clave, por partición y global son garantías distintas: el simulador solo ofrece orden por clave, y lo hace por la política de aplicación, no por el transporte. No se modela ninguna restricción entre filas que exigiera un orden global.',
      'Deduplicación, idempotencia, semántica de entrega y garantía de procesamiento son cuatro conceptos diferentes: descartar un evento ya visto no es lo mismo que aplicar un evento de forma que repetirlo no cambie nada, ni que cuántas veces entrega la cola.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir la variante de desorden, pida predecir el importe final de T002 con cada política y justificarlo con las versiones.',
      'En la vista Ordenamiento compare la fila de la secuencia de llegada con la secuencia lógica: la diferencia es el desorden.',
      'Muestre que el evento obsoleto no es un error: el consumidor versionado lo descarta con una decisión visible.',
      'Cambie a la variante de marcas iguales y pregunte si el orden entre T008 y T010 afecta al destino: separa orden por clave de orden global.',
      'Cierre con la variante de borrado y reinserción: sin marcador de borrado la clave resucita.',
    ],
  },
  elementKeys: {
    'order:arrival': 'Evidencia · orden de llegada de los eventos con versión, transacción, updated_at e importe',
    'order:logical': 'Conclusión · orden lógico por versión y marcas de llegada posterior a una versión mayor o de updated_at empatado',
    'order:decisions': 'Conclusión · decisión del consumidor por evento (aplicar o descartar)',
    'order:result': 'Conclusión · valor por clave si se aplicara por llegada o por versión, y valor del destino',
  },
  questions: [
    q('q10-1', 10, 'Dos actualizaciones de T002 llegan en orden inverso. ¿Qué importe queda en el destino con la aplicación ciega y cuál con la versionada?',
      'Predecir el destino de dos políticas de aplicación ante el mismo desorden.',
      'T002 se actualiza en C102 y de nuevo en C102b. La cola entrega primero el evento más reciente y después el anterior.',
      'Elija la variante de desorden, avance hasta el final y compare la llegada de T002 con su versión.',
      `Con la aplicación ciega T002 queda en ${cop(RE.b.value.T002)}, valor ya reemplazado (${fmtDiff(diffOf('reorder', 'blind'))} COP frente al origen); con la versionada queda en ${cop(RE.v.value.T002)}, igual que el origen, porque descarta el evento cuya versión ${RE_LATE ? verText(RE_LATE.version) : ''} no supera a la ya aplicada.`,
      'El consumidor ciego aplica lo último que llega; el versionado aplica lo último que ocurrió. Solo la versión distingue las dos cosas.',
      ['Creer que el último evento en llegar es el más reciente.', 'Creer que la cola garantiza el orden de los eventos de una clave.'],
      ['order:arrival', 'narrative:what'], ['order:result', 'order:logical', 'order:decisions', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['la llegada difiere de la versión', 'llegó después de una versión mayor']),
    q('q10-2', 10, 'La cola entrega dos veces el offset 5 (T008). ¿Cuántas filas de T008 quedan con append, con la aplicación ciega y con la versionada?',
      'Distinguir una entrega duplicada de un efecto duplicado según la política de aplicación.',
      'El evento de T008 llega repetido. Tres consumidores lo reciben: uno anexa, uno reescribe sin comparar y uno compara versiones.',
      'Elija la variante de entrega duplicada y compare la fila de T008 en las tres columnas al final.',
      `Con append T008 queda con ${DU.a.copies.T008} filas (el efecto se duplicó); con la ciega queda con ${DU.b.copies.T008} fila: la reescritura deja el mismo valor, aunque escribió ${DU.b.repeatedEffects} vez de más; con la versionada queda con ${DU.v.copies.T008} fila y descarta la repetición (${DU.v.discardedDuplicate} descartada).`,
      'Entrega duplicada y efecto duplicado no son lo mismo: lo segundo depende de si aplicar el evento es idempotente.',
      ['Creer que toda entrega duplicada duplica el efecto.', 'Creer que la política ciega es igual de segura que la versionada porque el valor final coincide.'],
      ['order:arrival', 'narrative:what'], ['order:decisions', 'order:result', 'order:logical', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['descartar: versión ya aplicada']),
    q('q10-3', 10, 'C100 actualiza T003, C103 la elimina y el evento de la actualización llega después del borrado. ¿Qué pasa con T003 en cada política?',
      'Explicar cómo el marcador de borrado evita que un evento antiguo resucite una clave.',
      'T003 pasa por una actualización y un borrado confirmados. La cola entrega el borrado antes que la actualización.',
      'Elija la variante de borrado y reinserción y avance hasta el final comparando el destino con el origen confirmado.',
      `Con la aplicación ciega T003 reaparece con ${cop(RI.b.value.T003)} (la reconciliación la marca como clave que sobra, ${fmtDiff(diffOf('reinsert', 'blind'))} COP); con la versionada queda eliminada, porque el marcador de borrado conserva la versión del DELETE y el evento más antiguo no la supera.`,
      'Un borrado también es un cambio con versión. Si el destino no recuerda la versión del borrado, no puede distinguir un evento antiguo de uno nuevo.',
      ['Creer que un evento de actualización puede aplicarse siempre que la clave exista.', 'Creer que borrar la fila basta para evitar su resurrección.'],
      ['order:arrival', 'narrative:what'], ['order:result', 'order:decisions', 'order:logical', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['la llegada difiere de la versión', 'descartar: llegó una versión posterior antes']),
    q('q10-4', 10, 'C101 y C101b dejan el mismo updated_at y sus eventos llegan invertidos. ¿Permite esa marca decidir cuál ocurrió primero y cambia el estado final?',
      'Explicar por qué una marca de tiempo empatada no ordena y qué orden necesita realmente el destino.',
      'Dos transacciones distintas escriben claves distintas con la misma marca updated_at (truncada a 1000 ms) y llegan en orden inverso.',
      'Elija la variante de marcas iguales y observe las columnas updated_at y versión de los dos eventos.',
      `No: la marca empatada (${fmtInt(T008_TIE?.updatedAt ?? 0)} ms) no distingue una transacción de otra; la versión sí (${T008_TIE ? verText(T008_TIE.version) : '—'} frente a ${T010_TIE ? verText(T010_TIE.version) : '—'}). El estado final no cambia (${TI.v.rows} filas, ${fmtInt(TI.v.sum)} COP con ambas políticas) porque son claves distintas: el orden que importa es el de cada clave.`,
      'La marca de tiempo es un dato del origen con resolución limitada; la versión es la identidad del cambio. El orden global entre claves no hace falta para el estado de esta tabla.',
      ['Creer que dos eventos con la misma marca son simultáneos y se pueden aplicar en cualquier orden para la misma clave.', 'Creer que hace falta un orden total de todos los eventos.'],
      ['order:arrival', 'narrative:what'], ['order:logical', 'order:result', 'order:decisions', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'narrative:next'],
      ['igual a otra transacción', 'llegó después de una versión mayor']),
  ],
};
