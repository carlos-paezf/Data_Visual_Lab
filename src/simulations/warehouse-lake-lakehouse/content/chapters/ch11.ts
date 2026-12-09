import { stateOf } from '../../state/runs';
import { txModel } from '../../state/models-e-tx';
import { storageObjects } from '../../state/models-d';
import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';
import { ANSWER_SURFACES, endMetadata, endPosition, factsOf, money, queryLike, verdictWord } from './da-shared';

const V = (id: string, label: string, note: string): Variant => ({ id, label, scenario: 'E11-concurrency', focus: 'lakehouse', options: { variantId: id }, note });
export const CH11_VARIANTS: readonly Variant[] = [
  V('abort-disjuntas', 'Abort con claves disjuntas', 'A actualiza T001 y B actualiza T003, con política abort para B. Enseña que abort rechaza a B aunque no haya conflicto lógico: basta con que la versión base haya cambiado.'),
  V('retry-disjuntas', 'Retry con claves disjuntas', 'Mismo caso con política retry: B revalida contra la versión nueva, no encuentra conflicto y publica tras un reintento. Enseña que reintentar es seguro cuando las escrituras no se tocan.'),
  V('fail-on-any-disjuntas', 'Fail-on-any con claves disjuntas', 'Mismo caso con fail-on-any: B falla ante cualquier cambio concurrente. Enseña el extremo conservador de las políticas y su coste en escrituras perdidas.'),
  V('retry-misma-clave', 'Retry con la misma clave', 'A y B actualizan T001: el reintento revalida y encuentra conflicto por clave y por archivo, así que B aborta. Enseña que reintentar no resuelve un conflicto real.'),
  V('retry-mismo-archivo', 'Retry con claves distintas en el mismo archivo', 'A actualiza T001 y B actualiza T002, ambas en el mismo archivo con Copy-on-Write: el conflicto es por archivo, no por clave. Enseña que la granularidad del conflicto depende de cómo se reescriben los archivos.'),
  V('retry-appends-misma-clave', 'Retry con dos inserciones de la misma clave', 'A y B insertan T008: el rebase revalida las invariantes y aborta por clave duplicada. Enseña que dos appends solo parecen independientes.'),
];

const f = (v: string) => factsOf('E11-concurrency', v, 'lakehouse');
const ABD = f('abort-disjuntas');
const RTD = f('retry-disjuntas');
const FOA = f('fail-on-any-disjuntas');
const RTK = f('retry-misma-clave');
const RTF = f('retry-mismo-archivo');
const RTA = f('retry-appends-misma-clave');
type F = typeof ABD;
const BY_ID: Record<string, F> = { 'abort-disjuntas': ABD, 'retry-disjuntas': RTD, 'fail-on-any-disjuntas': FOA, 'retry-misma-clave': RTK, 'retry-mismo-archivo': RTF, 'retry-appends-misma-clave': RTA };

const tx = (x: F) => txModel(stateOf(x.run, endPosition(x)));
const bOf = (x: F) => tx(x).actors.find((a) => a.id === 'B');
const orphansOf = (x: F): number => storageObjects(stateOf(x.run, endPosition(x)), { includeRaw: true }).filter((o) => o.status === 'orphan').length;
const cur = (x: F): string => `V${fmtInt(Number(endMetadata(x, 'current')))}`;
const final = (x: F) => queryLike(x, 'R2');
const pinned = (x: F) => queryLike(x, 'tras los intentos');
const status = (x: F): string => bOf(x)?.outcome?.status === 'committed' ? 'publicó' : bOf(x)?.outcome?.status === 'aborted' ? 'abortó' : 'sin resultado';
const reason = (x: F): string => bOf(x)?.outcome?.reason ?? (bOf(x)?.outcome?.status === 'committed' ? 'sin conflicto' : 'sin motivo informado');
const keys = (x: F): string => { const k = bOf(x)?.outcome?.conflictKeys ?? []; return k.length === 0 ? 'ninguna (la base cambió, pero nada colisiona)' : k.join('; '); };
const retries = (x: F): number => bOf(x)?.outcome?.retries ?? 0;
const detail = (x: F): string => bOf(x)?.outcome?.detail ?? 'no disponible';
const aborts = (x: F): number => tx(x).actors.filter((a) => a.outcome?.status === 'aborted').length;

const KEYS_ALL = [...ANSWER_SURFACES, 'tx:outcomes', 'tx:current', 'tx:files', 'tx:reads', 'metrics:tx', 'metrics:storage'] as const;
const EVID = ['tx:boundary', 'tx:actors'];

const GUIDE: TeacherGuide = {
  minutes: 50,
  prepare: ['Repase el capítulo 10: las cuatro fases y el CAS.', 'Prepare el contraste entre conflicto por clave, por archivo y por invariante.'],
  steps: [
    'Empiece por las tres variantes de claves disjuntas: solo cambia la política de B; pida predecir el resultado de cada una.',
    'Siga con la misma clave y con el mismo archivo: pida distinguir qué colisiona en cada caso.',
    'Cierre con las dos inserciones de la misma clave: pida explicar por qué un append no es siempre independiente.',
  ],
  discuss: ['¿Cuándo es preferible abort a retry y cuándo fail-on-any?', '¿Qué cambiaría si la tabla reescribiera filas individuales en lugar de archivos completos?', '¿Qué coste tiene perder el CAS (huérfanos, trabajo repetido) frente a bloquear a los demás escritores?'],
  pitfalls: ['Creer que dos escrituras sobre claves distintas nunca entran en conflicto.', 'Creer que retry siempre termina publicando.', 'Creer que el escritor perdedor deja efectos parciales en la versión vigente.'],
  assess: ['Pida una tabla con política, qué tocan A y B, resultado de B y motivo, para las seis variantes.', 'Use las preguntas en modo Evaluación y exija citar la evidencia visible.'],
};

export const ch11: ChapterModule = {
  chapter: {
    id: 11, title: 'Concurrencia', experience: 'run',
    objective: 'Predecir y comprobar en el motor qué ocurre cuando dos escritores parten de la misma versión según su política de conflicto (abort, retry, fail-on-any) y lo que tocan (claves disjuntas, misma clave, mismo archivo, inserciones de la misma clave), y verificar que el resultado final coincide siempre con el oráculo.',
    guide: '¿Qué escritor gana, qué le pasa al perdedor y qué ve cada lector cuando dos escrituras parten de la misma versión?',
    intro: 'La concurrencia es optimista: los escritores no se bloquean, cada uno prepara sus archivos sobre la versión que leyó y solo al publicar se comprueba si otra escritura se adelantó. El primero en llegar al CAS gana. Para el segundo decide su política: abort rechaza si la versión base cambió; retry revalida contra la versión nueva y reintenta si no hay conflicto; fail-on-any aborta ante cualquier cambio. El conflicto se evalúa por claves, por archivos reescritos (Copy-on-Write) y por invariantes. El visor muestra a cada escritor, el conflicto concreto, los reintentos, los huérfanos y las lecturas; el oráculo verifica el resultado final.',
    prerequisite: 'Capítulo 10 (Transacciones). Conceptos: CAS, versión base, archivo huérfano y oráculo independiente.',
    variants: CH11_VARIANTS,
    stages: ['transactions'],
    terms: { core: ['optimistic-concurrency', 'conflict-policy'], support: ['compare-and-swap', 'orphan-file', 'snapshot-isolation', 'table-format', 'independent-reference'] },
    conclusion: (x) => {
      if (!x.run) return 'Sin cifras: la variante no ejecuta un escenario.';
      const t = (y: F) => `A publicó primero. B ${status(y)} (${reason(y)}${retries(y) > 0 ? `, ${fmtInt(retries(y))} reintento` : ''}); conflicto: ${keys(y)}. La versión vigente es ${cur(y)}, el lector final suma ${money(final(y).total)} COP (${verdictWord(final(y).verdict)}), el lector con snapshot fijo sigue en ${money(pinned(y).total)} COP y quedan ${fmtInt(orphansOf(y))} huérfanos.`;
      const y = BY_ID[x.variant.id] ?? ABD;
      return t(y);
    },
    limitations: [
      PROFILE_LIMIT,
      'Formato de tabla educativo: la regla de conflicto (claves, archivos reescritos, particiones, esquema e invariantes) es una simplificación de los productos reales y no declara serializabilidad.',
      'Decisión del escenario: A y B se preparan antes de que A publique y A siempre gana; no se exploran todos los órdenes posibles ni se modelan relojes o reintentos con espera.',
      'El mismo archivo implica conflicto solo porque la tabla reescribe archivos completos (Copy-on-Write); con otra estrategia de escritura el resultado cambiaría.',
      'Las métricas de commits y abortos salen de los contadores del motor y cuentan CAS; los conflictos y reintentos salen del resultado de cada escritura.',
      'Bytes y tiempos son SIMULADOS.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir cada variante, pida predecir si B publica y con cuántos reintentos.',
      'Compare las tres variantes de claves disjuntas: cambian solo la política y el resultado de B.',
      'Con la misma clave, pregunte por qué retry no ayuda y qué tendría que hacer la aplicación.',
      'Con el mismo archivo, pregunte qué cambiaría si la tabla usara Merge-on-Read (conecte con el capítulo 9).',
      'Con las inserciones de la misma clave, haga notar que la invariante se comprueba al reintentar.',
      'En todas las variantes, verifique que el lector con snapshot fijo no cambia y que el veredicto final es equivalente al oráculo.',
    ],
  },
  guide: GUIDE,
  questions: [
    q('q11-1', 11, 'Con claves disjuntas y política abort, ¿B publica? ¿Qué motivo informa el motor y cuántos COP suma el lector final?',
      'Reconocer que abort rechaza por la versión base cambiada aunque no haya conflicto lógico.',
      'A actualiza T001 y B actualiza T003; A publica primero.',
      'Elija «Abort con claves disjuntas» y lea el resultado de B y el conflicto-check.',
      `B ${status(ABD)} (motivo «${reason(ABD)}»; conflicto: ${keys(ABD)}). La vigente es ${cur(ABD)} y el lector final suma ${money(final(ABD).total)} COP (${verdictWord(final(ABD).verdict)}).`,
      'La política abort no revalida: la base cambió y eso basta; la escritura de B se pierde aunque no colisionara con A.',
      ['Creer que abort solo aborta ante conflictos reales.', 'Creer que B publica porque toca otra clave.'],
      EVID, [...KEYS_ALL], [detail(ABD), fmtInt(final(ABD).total ?? 0)]),
    q('q11-2', 11, 'Con las mismas escrituras y política retry, ¿cuántos reintentos hace B y cuánto suma el lector final?',
      'Comprobar que retry revalida contra la versión nueva y publica si no hay conflicto.',
      'A actualiza T001 y B actualiza T003; B reintenta.',
      'Elija «Retry con claves disjuntas» y compare con la variante abort.',
      `B ${status(RTD)} con ${fmtInt(retries(RTD))} reintento(s); la vigente es ${cur(RTD)} y el lector final suma ${money(final(RTD).total)} COP (${verdictWord(final(RTD).verdict)}), frente a ${money(final(ABD).total)} COP con abort.`,
      'El reintento rehace la preparación sobre la versión nueva y publica con otro CAS; ambas actualizaciones quedan en la tabla.',
      ['Creer que retry repite la escritura sin revalidar.', 'Creer que el reintento no deja archivos huérfanos del primer intento.'],
      EVID, [...KEYS_ALL], [fmtInt(final(RTD).total ?? 0), `${fmtInt(retries(RTD))} reintento`]),
    q('q11-3', 11, 'Con fail-on-any, ¿qué conflicto informa el motor y cuántos abortos hay frente a las otras dos políticas?',
      'Contrastar el extremo conservador: aborta ante cualquier cambio concurrente.',
      'Mismas escrituras disjuntas con fail-on-any.',
      'Elija «Fail-on-any con claves disjuntas» y compare el detalle del aborto con el de abort.',
      `B ${status(FOA)} (${reason(FOA)}): ${detail(FOA)}. Abortos de escritores: ${fmtInt(aborts(FOA))} (abort: ${fmtInt(aborts(ABD))}, retry: ${fmtInt(aborts(RTD))}). El lector final suma ${money(final(FOA).total)} COP (${verdictWord(final(FOA).verdict)}).`,
      'fail-on-any no mira qué tocó cada escritura: cualquier versión intermedia basta para abortar, por eso ve conflictos donde otras políticas no.',
      ['Creer que fail-on-any coincide con abort.', 'Creer que fail-on-any publica si no hay solape.'],
      EVID, [...KEYS_ALL], [detail(FOA)]),
    q('q11-4', 11, 'Si A y B actualizan T001 con política retry, ¿publica B? ¿Qué clave y qué archivo entran en conflicto?',
      'Distinguir un conflicto real (misma clave) de uno que se resuelve reintentando.',
      'Ambos actualizan T001; B reintenta.',
      'Elija «Retry con la misma clave» y lea el detalle del conflicto de B.',
      `B ${status(RTK)}; conflicto: ${keys(RTK)}. Reintentos: ${fmtInt(retries(RTK))}. La vigente es ${cur(RTK)} y el lector final suma ${money(final(RTK).total)} COP (${verdictWord(final(RTK).verdict)}).`,
      'Reintentar solo revalida: si la misma clave cambió, el conflicto persiste y la escritura se pierde; la aplicación debe releer y decidir.',
      ['Creer que retry resuelve cualquier conflicto.', 'Creer que gana la última escritura.'],
      EVID, [...KEYS_ALL], [keys(RTK), fmtInt(final(RTK).total ?? 0)]),
    q('q11-5', 11, 'A actualiza T001 y B actualiza T002, claves distintas del mismo archivo. ¿Hay conflicto y de qué tipo?',
      'Entender que en Copy-on-Write el conflicto puede ser por archivo aunque las claves difieran.',
      'Las dos claves viven en el mismo archivo de datos.',
      'Elija «Retry con claves distintas en el mismo archivo» y lea el conflicto.',
      `B ${status(RTF)}; conflicto: ${keys(RTF)}. La vigente es ${cur(RTF)} y el lector final suma ${money(final(RTF).total)} COP (${verdictWord(final(RTF).verdict)}).`,
      'Al reescribir el archivo completo, ambas escrituras reemplazan el mismo archivo: solo una puede hacerlo sobre la misma base.',
      ['Creer que claves distintas implican escrituras independientes.', 'Creer que retry ayuda cuando el conflicto es por archivo.'],
      EVID, [...KEYS_ALL], [keys(RTF), fmtInt(final(RTF).total ?? 0)]),
    q('q11-6', 11, 'Dos escritores insertan T008 con política retry. ¿Publica B y qué motivo da el motor?',
      'Reconocer que el reintento revalida invariantes y que dos appends de la misma clave no son independientes.',
      'A inserta T008 y B inserta también T008.',
      'Elija «Retry con dos inserciones de la misma clave» y lea el motivo del aborto.',
      `B ${status(RTA)} (${reason(RTA)}): ${detail(RTA)}. La vigente es ${cur(RTA)} y el lector final suma ${money(final(RTA).total)} COP (${verdictWord(final(RTA).verdict)}).`,
      'El append no choca por archivo ni por clave existente al planificar, pero al reintentar la clave ya existe y la invariante de unicidad lo impide.',
      ['Creer que un append nunca entra en conflicto.', 'Creer que la clave duplicada se acepta con la última escritura.'],
      EVID, [...KEYS_ALL], [detail(RTA)]),
  ],
  elementKeys: {
    'tx:boundary': 'Evidencia · las cuatro fases de la frontera de atomicidad del escritor activo',
    'tx:actors': 'Evidencia · escritores y lectores (política, versión base o snapshot y fases cumplidas)',
    'tx:outcomes': 'Conclusión · resultado de cada escritor, conflicto, reintentos, commits y abortos',
    'tx:current': 'Conclusión · versión vigente y versiones publicadas',
    'tx:files': 'Conclusión · archivos de la tabla con su estado (candidato, activo, huérfano) y conteos',
    'tx:reads': 'Conclusión · resultado y veredicto de cada consulta de los lectores',
  },
};
