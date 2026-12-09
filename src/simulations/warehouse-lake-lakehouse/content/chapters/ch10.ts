import { stateOf } from '../../state/runs';
import { txModel } from '../../state/models-e-tx';
import { storageObjects } from '../../state/models-d';
import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';
import { ANSWER_SURFACES, endMetadata, endPosition, factsOf, money, queryLike, verdictWord } from './da-shared';

export const CH10_VARIANTS: readonly Variant[] = [
  { id: 'commit-atomico', label: 'Commit atómico: cuatro fases y un solo paso que publica', scenario: 'E10-transactions', focus: 'lakehouse', options: { variantId: 'commit-atomico' },
    note: 'Un escritor recorre las cuatro fases de la frontera de atomicidad mientras un lector consulta antes, durante y después. Enseña que escribir archivos no publica: solo el compare-and-swap del puntero lo hace.' },
  { id: 'fallo-antes-del-cas', label: 'Fallo antes del commit: huérfanos y versión intacta', scenario: 'E10-transactions', focus: 'lakehouse', options: { variantId: 'fallo-antes-del-cas' },
    note: 'La escritura falla después de dejar sus archivos candidatos y antes del CAS; luego se reintenta. Enseña que un fallo no altera la versión vigente, que los archivos escritos quedan huérfanos y que reintentar no los limpia.' },
  { id: 'lector-concurrente', label: 'Lector concurrente: aislamiento por snapshot', scenario: 'E10-transactions', focus: 'lakehouse', options: { variantId: 'lector-concurrente' },
    note: 'Un lector fija su snapshot, un escritor publica y el lector sigue leyendo su versión mientras un lector nuevo ve la publicada. Enseña que un lector nunca ve una escritura a medias ni cambia de versión a mitad de su lectura.' },
  { id: 'esquema-incompatible', label: 'Esquema incompatible rechazado', scenario: 'E10-transactions', focus: 'lakehouse', options: { variantId: 'esquema-incompatible' },
    note: 'Un cambio de tipo de texto a número se rechaza antes de escribir ningún archivo; un cambio compatible sí se publica. Enseña que las invariantes se validan antes del CAS y que un rechazo no deja rastro en el almacén.' },
];

const f = (v: string) => factsOf('E10-transactions', v, 'lakehouse');
const COM = f('commit-atomico');
const FLT = f('fallo-antes-del-cas');
const RDR = f('lector-concurrente');
const SCH = f('esquema-incompatible');

const endTx = (x: typeof COM) => txModel(stateOf(x.run, endPosition(x)));
const actor = (x: typeof COM, id: string) => endTx(x).actors.find((a) => a.id === id);
const statusAfter = (x: typeof COM, query: ReturnType<typeof queryLike>, status: string): number =>
  storageObjects(stateOf(x.run, query.query.last + 1), { includeRaw: true }).filter((o) => o.status === status).length;
const statusAtEnd = (x: typeof COM, status: string): number => storageObjects(stateOf(x.run, endPosition(x)), { includeRaw: true }).filter((o) => o.status === status).length;
const cur = (x: typeof COM): string => `V${fmtInt(Number(endMetadata(x, 'current')))}`;
const vname = (n: number | null | undefined): string => (n === null || n === undefined ? 'no disponible' : `V${fmtInt(n)}`);

// Variante `commit-atomico`
const C_DURING = queryLike(COM, 'mientras A tiene candidatos');
const C_AFTER = queryLike(COM, 'después del CAS');
const C_CANDIDATES = statusAfter(COM, C_DURING, 'candidate');
// Variante `fallo-antes-del-cas`
const F_AFTER = queryLike(FLT, 'tras el fallo');
const F_RETRY = queryLike(FLT, 'tras el reintento');
const F_A = actor(FLT, 'A');
const F_A2 = actor(FLT, 'A2');
const F_ORPHANS_AFTER_FAIL = statusAfter(FLT, F_AFTER, 'orphan');
const F_ORPHANS_END = statusAtEnd(FLT, 'orphan');
const F_REASON = F_A?.outcome?.reason ?? 'no disponible';
// Variante `lector-concurrente`
const R_DURING = queryLike(RDR, 'snapshot fijo · mientras');
const R_AFTER = queryLike(RDR, 'snapshot fijo · después');
const R_NEW = queryLike(RDR, 'R2');
const R_SNAP = actor(RDR, 'R')?.base ?? null;
// Variante `esquema-incompatible`
const S_REJECT = actor(SCH, 'A');
const S_OK = actor(SCH, 'B');
const S_AFTER_BAD = queryLike(SCH, 'tras el rechazo');
const S_AFTER_OK = queryLike(SCH, 'tras el cambio compatible');
const S_ORPHANS = statusAtEnd(SCH, 'orphan');
const S_SCHEMAS = Number(endMetadata(SCH, 'currentSchemaId'));

const KEYS_ALL = [...ANSWER_SURFACES, 'tx:outcomes', 'tx:current', 'tx:files', 'tx:reads', 'metrics:tx', 'metrics:storage'] as const;
const EVID = ['tx:boundary', 'tx:actors'];

const GUIDE: TeacherGuide = {
  minutes: 50,
  prepare: ['Repase el capítulo 5 (Lakehouse): versión, manifiesto y puntero current.', 'Tenga a mano la distinción entre archivo escrito, archivo referenciado y archivo huérfano.'],
  steps: [
    'Variante «commit atómico»: avance fase por fase y pida señalar cuál fase publica antes de llegar al CAS.',
    'Variante «fallo antes del commit»: pida predecir la versión vigente y el estado de los archivos tras el fallo, y luego tras el reintento.',
    'Variante «lector concurrente»: pida explicar por qué el lector que empezó antes sigue leyendo su versión.',
    'Variante «esquema incompatible»: contraste el rechazo (sin archivos) con el cambio compatible (nueva versión de esquema).',
  ],
  discuss: ['¿Qué garantiza el CAS y qué no garantiza (limpieza, orden entre escritores, durabilidad física)?', '¿Quién debería limpiar los huérfanos y cuándo es seguro hacerlo?', '¿Qué cambia para un lector si la escritura fuera visible al listar, como en un Lake sin formato de tabla?'],
  pitfalls: ['Creer que escribir los archivos es publicar.', 'Creer que un fallo deja la tabla «a medias».', 'Creer que reintentar limpia los archivos del intento fallido.', 'Confundir aislamiento por snapshot con bloqueo de los lectores.'],
  assess: ['Pida al estudiante dibujar la línea de tiempo de una escritura fallida con el estado del almacén en cada fase.', 'Use las preguntas del capítulo en modo Evaluación y verifique que justifiquen con la evidencia visible.'],
};

export const ch10: ChapterModule = {
  chapter: {
    id: 10, title: 'Transacciones', experience: 'run',
    objective: 'Explicar la frontera de atomicidad de una escritura en un formato de tabla (escribir candidatos, construir la versión, validar y comparar-e-intercambiar el puntero) y comprobar en el motor qué ocurre cuando falla antes del CAS, qué ve un lector concurrente y cuándo se rechaza una escritura antes de tocar el almacén.',
    guide: '¿En qué instante exacto se publica una escritura, qué queda en el almacén si falla antes de ese instante y qué ve un lector mientras tanto?',
    intro: 'Una escritura en un formato de tabla ocurre en cuatro fases: (1) deja archivos candidatos en el almacén, visibles al listar pero sin ninguna versión que los referencie; (2) construye la versión candidata; (3) valida invariantes y la versión base contra la vigente; (4) intercambia el puntero current con un compare-and-swap. Solo la fase 4 publica. Un fallo en las fases 1 a 3 deja current intacto y los archivos escritos como huérfanos. Los lectores fijan una versión al empezar (aislamiento por snapshot) y por eso no ven una escritura en curso. El visor muestra cada fase, el estado de cada archivo y la lectura de cada actor; el oráculo verifica cada resultado.',
    prerequisite: 'Capítulo 5 (Lakehouse) y capítulo 8 (esquemas por identificador de campo). Conceptos: versión, manifiesto, puntero current y oráculo independiente.',
    variants: CH10_VARIANTS,
    stages: ['transactions'],
    terms: { core: ['compare-and-swap', 'snapshot-isolation'], support: ['orphan-file', 'table-format', 'table-metadata', 'independent-reference', 'snapshot'] },
    conclusion: (x) => {
      const r = x.run;
      if (!r) return 'Sin cifras: la variante no ejecuta un escenario.';
      if (x.variant.id === 'commit-atomico') {
        return `Con los archivos candidatos en el almacén (${fmtInt(C_CANDIDATES)}) y la versión candidata construida, el lector aún vio ${money(C_DURING.total)} COP (${verdictWord(C_DURING.verdict)}); tras el CAS vio ${money(C_AFTER.total)} COP (${verdictWord(C_AFTER.verdict)}) y la versión vigente pasó a ${cur(COM)}. Solo la fase 4 publica.`;
      }
      if (x.variant.id === 'fallo-antes-del-cas') {
        return `La escritura falló antes del CAS (${F_REASON}): la versión vigente siguió igual y el lector vio ${money(F_AFTER.total)} COP (${verdictWord(F_AFTER.verdict)}); los archivos candidatos quedaron huérfanos (${fmtInt(F_ORPHANS_AFTER_FAIL)}). El reintento publicó ${cur(FLT)} (${money(F_RETRY.total)} COP, ${verdictWord(F_RETRY.verdict)}) y los huérfanos del primer intento siguen ahí (${fmtInt(F_ORPHANS_END)}) hasta una limpieza explícita.`;
      }
      if (x.variant.id === 'lector-concurrente') {
        return `El lector con snapshot en ${vname(R_SNAP)} vio ${money(R_DURING.total)} COP mientras A escribía y ${money(R_AFTER.total)} COP después del commit de A (${verdictWord(R_AFTER.verdict)}); un lector que empezó después vio ${money(R_NEW.total)} COP en la versión ${cur(RDR)}. Ningún lector vio una escritura a medias.`;
      }
      return `El cambio de tipo incompatible se rechazó antes de escribir (${S_REJECT?.outcome?.reason ?? 'no disponible'}): ${fmtInt(S_ORPHANS)} huérfanos y el lector siguió viendo ${money(S_AFTER_BAD.total)} COP (${verdictWord(S_AFTER_BAD.verdict)}). El cambio compatible sí se publicó: esquema vigente ${fmtInt(S_SCHEMAS)} y ${money(S_AFTER_OK.total)} COP (${verdictWord(S_AFTER_OK.verdict)}).`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Formato de tabla educativo: modela versiones, manifiesto, un puntero vigente con CAS y archivos de datos; no emula el protocolo de Iceberg, Delta Lake ni Hudi.',
      'ACID observable en este simulador: atomicidad del puntero, invariantes declaradas, aislamiento por snapshot y durabilidad solo del estado simulado (la aplicación en memoria no ofrece durabilidad física).',
      'Decisión del escenario: el fallo se inyecta con una opción del motor (antes del CAS) y los actores se intercalan en un orden fijo; no se modelan relojes reales, bloqueos ni niveles de aislamiento adicionales.',
      'Un rechazo previo al CAS (esquema) no suma al contador de abortos del CAS: el contador cuenta CAS fallidos.',
      'Bytes y tiempos son SIMULADOS.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué verá un lector que consulta justo después de que el escritor deja sus archivos y antes del CAS.',
      'Avance fase por fase: pida nombrar la fase que publica y por qué las otras tres no cambian lo que ve un lector.',
      'En el fallo antes del commit, compare la versión vigente y el estado de los archivos antes y después del fallo, y luego tras el reintento.',
      'Con el lector concurrente, pregunte qué pasaría si el lector listara la carpeta en lugar de leer una versión (conecte con el Lake del capítulo 4).',
      'Con el esquema incompatible, contraste «rechazada» con «abortada»: aquí nunca se escribió nada y nunca se llegó al CAS.',
      'Cierre recordando lo que el CAS NO hace: no limpia archivos, no ordena escritores y no ofrece durabilidad física.',
    ],
  },
  guide: GUIDE,
  questions: [
    q('q10-1', 10, 'Mientras el escritor A ya escribió sus archivos candidatos y construyó su versión candidata pero todavía no hizo el CAS, ¿cuántos COP suma el lector R y qué versión sigue siendo la vigente?',
      'Distinguir «los archivos están en el almacén» de «la escritura está publicada»: solo la fase 4 publica.',
      'A inserta una venta; el lector R consulta el total con el oráculo como juez.',
      'Elija «Commit atómico», avance hasta la segunda consulta de R (con A en la fase 2) y compare con la consulta posterior al CAS.',
      `Suma ${money(C_DURING.total)} COP (${verdictWord(C_DURING.verdict)}) y sigue vigente la versión anterior: hay ${fmtInt(C_CANDIDATES)} archivo(s) candidato(s) en el almacén, pero ninguna versión los referencia. Tras el CAS suma ${money(C_AFTER.total)} COP y la vigente es ${cur(COM)}.`,
      'Los archivos candidatos son visibles al listar pero no forman parte de la tabla hasta que el CAS intercambia el puntero; por eso el lector no cambia.',
      ['Creer que escribir los archivos publica la escritura.', 'Creer que el lector ve una versión intermedia (a medias).'],
      EVID, [...KEYS_ALL], [fmtInt(C_DURING.total ?? 0), fmtInt(C_AFTER.total ?? 0)]),
    q('q10-2', 10, 'Si la escritura falla después de dejar sus archivos y antes del CAS, ¿qué versión sigue vigente, cuántos archivos huérfanos quedan y cuánto suma el lector?',
      'Aplicar la regla de atomicidad del commit: un fallo antes del CAS deja current intacto y los archivos escritos como huérfanos.',
      'La escritura de A se inyecta con un fallo antes del CAS.',
      'Elija «Fallo antes del commit», avance hasta el CAS fallido y lea el estado de los archivos y la consulta posterior del lector.',
      `La vigente sigue siendo la misma de antes de empezar (el CAS no intercambió el puntero, motivo «${F_REASON}»), quedan ${fmtInt(F_ORPHANS_AFTER_FAIL)} archivo(s) huérfano(s) y el lector suma ${money(F_AFTER.total)} COP (${verdictWord(F_AFTER.verdict)}).`,
      'La atomicidad está en el puntero: sin CAS no hay versión nueva; los archivos que no referencia ninguna versión son huérfanos, no parte de la tabla.',
      ['Creer que un fallo deja la tabla a medias o corrupta.', 'Creer que los archivos escritos desaparecen solos.'],
      EVID, [...KEYS_ALL], [`${fmtInt(F_ORPHANS_AFTER_FAIL)} archivo(s) huérfano(s)`, 'failure-before-cas']),
    q('q10-3', 10, 'Después de reintentar la misma escritura con éxito, ¿cuántos archivos huérfanos hay y cuál es la versión vigente?',
      'Comprobar que reintentar publica una versión nueva pero no limpia los archivos del intento fallido.',
      'El reintento es una escritura nueva que parte de la versión vigente.',
      'En «Fallo antes del commit» avance hasta el final y compare los archivos y las versiones antes y después del reintento.',
      `Quedan ${fmtInt(F_ORPHANS_END)} archivo(s) huérfano(s) del primer intento y la vigente es ${cur(FLT)}; el lector suma ${money(F_RETRY.total)} COP (${verdictWord(F_RETRY.verdict)}). El reintento ${F_A2?.outcome?.status === 'committed' ? 'publicó' : 'no publicó'} con su propio CAS.`,
      'Reintentar escribe archivos nuevos y publica con otro CAS; los huérfanos del intento fallido solo desaparecen con una limpieza explícita con umbral de antigüedad.',
      ['Creer que el reintento reutiliza los archivos del primer intento.', 'Creer que la limpieza de huérfanos es automática.'],
      EVID, [...KEYS_ALL], [`vigente es ${cur(FLT)}`]),
    q('q10-4', 10, 'El lector R fijó su snapshot antes de que A publicara. Después del commit de A, ¿cuánto suma R con su snapshot y cuánto suma un lector que empieza ahora?',
      'Explicar el aislamiento por snapshot: un lector conserva la versión con la que empezó.',
      'R consulta con la versión fijada; R2 empieza después del commit de A.',
      'Elija «Lector concurrente» y compare las tres lecturas de la tabla de lecturas.',
      `R suma ${money(R_AFTER.total)} COP (${verdictWord(R_AFTER.verdict)}) con su snapshot ${vname(R_SNAP)}, igual que mientras A escribía (${money(R_DURING.total)} COP); R2 suma ${money(R_NEW.total)} COP en la versión ${cur(RDR)}.`,
      'La versión se fija al empezar: las publicaciones posteriores no cambian lo que lee quien ya empezó, y quien empieza después ve la versión vigente.',
      ['Creer que un lector ve siempre lo último publicado.', 'Creer que un escritor bloquea a los lectores.'],
      EVID, [...KEYS_ALL], [fmtInt(R_NEW.total ?? 0), fmtInt(R_AFTER.total ?? 0)]),
    q('q10-5', 10, '¿Qué ocurre con un cambio de tipo de texto a número en la columna «cliente»: se publica una versión, cuántos archivos candidatos deja y qué dice el motor?',
      'Reconocer que las invariantes de esquema se validan antes de escribir y que un rechazo no deja rastro en el almacén.',
      'Un escritor pide cambiar el tipo; otro pide añadir una columna opcional.',
      'Elija «Esquema incompatible», avance hasta el rechazo y luego hasta la publicación del cambio compatible.',
      `No se publica nada y no se escribe ningún archivo (${fmtInt(S_ORPHANS)} huérfanos): el motor lo rechaza con el motivo «${S_REJECT?.outcome?.reason ?? 'no disponible'}» y el lector sigue sumando ${money(S_AFTER_BAD.total)} COP. El cambio compatible sí se publica (${S_OK?.outcome?.status === 'committed' ? 'confirmado' : 'no confirmado'}) y el esquema vigente pasa a ${fmtInt(S_SCHEMAS)}.`,
      'La validación del esquema ocurre al planificar la escritura, antes de tocar el almacén; por eso el rechazo no deja candidatos y nunca llega al CAS.',
      ['Creer que el rechazo deja archivos huérfanos.', 'Creer que cualquier cambio de tipo es compatible.'],
      EVID, [...KEYS_ALL], ['schema-incompatible', 'cambio de tipo incompatible']),
  ],
  elementKeys: {
    'tx:boundary': 'Evidencia · las cuatro fases de la frontera de atomicidad del escritor activo (escribir, construir, validar, CAS)',
    'tx:actors': 'Evidencia · escritores y lectores (qué hacen, versión base o snapshot y fases cumplidas)',
    'tx:outcomes': 'Conclusión · resultado y detalle de cada escritura (publicada, abortada o rechazada), commits, abortos, conflictos y reintentos',
    'tx:current': 'Conclusión · versión vigente (puntero current) y versiones publicadas',
    'tx:files': 'Conclusión · archivos de la tabla con su estado (candidato, activo, retenido, huérfano) y conteos',
    'tx:reads': 'Conclusión · resultado y veredicto de cada consulta de los lectores',
  },
};
