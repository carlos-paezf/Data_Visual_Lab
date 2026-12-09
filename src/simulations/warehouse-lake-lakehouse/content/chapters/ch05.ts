import { stateOf } from '../../state/runs';
import { storageObjects } from '../../state/models-d';
import { fmtInt, PROFILE_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';
import { META_KEYS, RESULT_SURFACES, STORAGE_KEYS, counter, endMetadata, endMetric, endStatusCount, factsOf, money, stepOfKind, verdictWord } from './da-shared';

export const CH5_VARIANTS: readonly Variant[] = [
  { id: 'commit', label: 'Commit: preparar y publicar', scenario: 'D5-lakehouse', focus: 'lakehouse', options: { variantId: 'commit' },
    note: 'Un escritor deja archivos candidatos en el almacén y solo después publica la versión: un lector que consulta entre ambos momentos sigue viendo la versión anterior. Enseña que los archivos y la versión son cosas distintas.' },
  { id: 'cas', label: 'Dos escritores y un solo puntero', scenario: 'D5-lakehouse', focus: 'lakehouse', options: { variantId: 'cas' },
    note: 'Dos escritores parten de la misma versión y publican uno tras otro: el segundo pierde la comparación del puntero y su escritura aborta, deja archivos huérfanos y no mueve la versión vigente. Enseña qué protege el CAS y qué cuesta perderlo.' },
];

const COM = factsOf('D5-lakehouse', 'commit', 'lakehouse');
const CAS = factsOf('D5-lakehouse', 'cas', 'lakehouse');
const DURING = COM.final.find((x) => x.query.label.includes('durante la escritura'))!;
const AFTER = COM.final.find((x) => x.query.label.includes('tras la publicación'))!;
const RACE = CAS.final[0];
const midObjects = storageObjects(stateOf(COM.run, DURING.query.last + 1), { includeRaw: true });
const MID_CANDIDATES = midObjects.filter((o) => o.status === 'candidate').length;
const MID_ACTIVE = midObjects.filter((o) => o.status === 'active').length;
const CAS_FAIL = stepOfKind(CAS, 'cas-failed');
const ORPHANS = endStatusCount(CAS, 'orphan');
const COM_VERSION = Number(endMetadata(COM, 'current'));
const CAS_VERSION = Number(endMetadata(CAS, 'current'));

export const ch05: ChapterModule = {
  chapter: {
    id: 5, title: 'Lakehouse', experience: 'run',
    objective: 'Describir un Lakehouse por sus mecanismos y comprobarlos en el motor: un formato de tabla sobre archivos en un almacén de objetos, con versiones, un puntero a la versión vigente que se cambia con una comparación atómica (CAS) y archivos candidatos que no son visibles hasta publicarse.',
    guide: '¿Qué ve un lector mientras un escritor prepara una escritura, y qué le pasa a un segundo escritor que parte de una versión que ya cambió?',
    intro: 'Un Lakehouse conserva los archivos abiertos de un Lake (aquí Parquet en un almacén de objetos) y añade un formato de tabla: metadatos con esquemas, un manifiesto de archivos y versiones. Una escritura primero deja archivos candidatos en el almacén; recién cuando se publica, un cambio atómico del puntero de la versión vigente (comparar e intercambiar, CAS) los hace parte de la tabla. Un lector solo ve la versión vigente. Si dos escritores parten de la misma versión, el que publica segundo pierde el CAS: su escritura aborta, sus archivos quedan huérfanos y la versión vigente no cambia.',
    prerequisite: 'Capítulos 1 a 4. Conceptos: versión, manifiesto y oráculo independiente.',
    variants: CH5_VARIANTS,
    stages: ['metadata', 'storage'],
    terms: { core: ['lakehouse', 'compare-and-swap'], support: ['table-format', 'table-metadata', 'orphan-file', 'technical-catalog', 'file-format'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta consultas.';
      if (f.variant.id === 'commit') {
        const a = r.final.find((x) => x.query.label.includes('durante la escritura'));
        const b = r.final.find((x) => x.query.label.includes('tras la publicación'));
        if (!a || !b) return 'Sin cifras: faltan las consultas del escenario.';
        return `${PROFILE_LABEL.lakehouse}: mientras los archivos candidatos estaban en el almacén, el lector vio ${money(a.total)} COP (${verdictWord(a.verdict)}), la versión anterior; tras publicar vio ${money(b.total)} COP (${verdictWord(b.verdict)}), la versión ${endMetadata(r, 'current')}. Escribir archivos y publicar una versión son pasos distintos.`;
      }
      const c = r.final[0];
      if (!c) return 'Sin cifras: falta la consulta del escenario.';
      return `Dos escritores partieron de la misma versión: el primero publicó y el segundo perdió el CAS (aborto). Los archivos del segundo quedaron huérfanos (${endStatusCount(r, 'orphan')}), la versión vigente es la ${endMetadata(r, 'current')} y la consulta devuelve ${money(c.total)} COP, ${verdictWord(c.verdict)}.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Formato de tabla educativo: no emula Iceberg, Delta Lake ni Hudi. Modela solo versiones, manifiesto, un puntero vigente con CAS y archivos de datos; el protocolo real de cada producto tiene más piezas.',
      'Comparación CONCEPTUAL, no emulada: Iceberg registra cada versión en un árbol de metadatos (archivo de metadatos, listas de manifiestos y manifiestos) y publica cambiando de forma atómica el puntero que guarda el catálogo; Delta Lake registra las versiones en un log ordenado de transacciones junto a la tabla; Hudi lleva una línea de tiempo de instantes y ofrece tablas Copy-on-Write y Merge-on-Read. Los tres usan concurrencia optimista: cada escritor prepara sus archivos y, al confirmar, se comprueba que ningún cambio concurrente entre en conflicto con el suyo. Este módulo solo emula la versión con manifiesto, el puntero con CAS y las dos estrategias de escritura (CoW y MoR).',
      'Decisión del escenario: las dos escrituras concurrentes se intercalan en un orden fijo (las dos se preparan antes de que la primera se publique) y la política del segundo escritor es abortar; con la política de reintento el resultado podría ser otro.',
      'Los archivos huérfanos permanecen en el almacén hasta una limpieza explícita, que este capítulo no ejecuta.',
      'Bytes y tiempos son SIMULADOS.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué total verá el lector mientras la escritura está preparada pero no publicada.',
      'Commit: pida distinguir «los archivos ya están en el almacén» de «los archivos ya forman parte de la tabla».',
      'CAS: pida explicar por qué el segundo escritor aborta aunque haya tocado otra clave y otro archivo.',
      'Pregunte qué se pierde y qué no se pierde con un aborto: los datos vigentes no se tocan; ocupan espacio los archivos huérfanos.',
      'Cierre contrastando con el Lake del capítulo 4: allí no existe este puntero y la lectura intermedia es posible.',
    ],
  },
  questions: [
    q('q5-1', 5, 'Mientras el escritor ya dejó sus archivos candidatos pero todavía no publicó, ¿qué total devuelve la consulta de un lector y cuántos archivos candidatos hay en el almacén?',
      'Distinguir un archivo escrito de un archivo publicado.',
      'La escritura preparó un archivo nuevo; el almacén ya lo lista.',
      'Elija «Commit» y avance hasta la primera consulta; mire los archivos candidatos en el explorador.',
      `${money(DURING.total)} COP (${verdictWord(DURING.verdict)}): el lector sigue en la versión anterior. En el almacén hay ${fmtInt(MID_CANDIDATES)} ${MID_CANDIDATES === 1 ? 'archivo candidato' : 'archivos candidatos'} junto a ${fmtInt(MID_ACTIVE)} archivos activos, y la consulta abrió ${counter(DURING.query, 'filesOpened')} (solo los de la versión vigente).`,
      'El lector resuelve la versión vigente y lee solo los archivos de su manifiesto; los candidatos no están en ningún manifiesto.',
      ['Creer que todo archivo que aparece en el almacén forma parte de la tabla.', 'Creer que el lector ve la escritura a medias.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(DURING.total ?? 0)]),
    q('q5-2', 5, 'Tras publicar, ¿qué total devuelve la consulta, qué versión es la vigente y cuántos archivos abre?',
      'Reconocer el instante de la publicación como el cambio del puntero de la versión vigente.',
      'La publicación cambió la versión vigente de la tabla sin mover ningún archivo.',
      'Avance hasta la segunda consulta y compare con la primera.',
      `${money(AFTER.total)} COP (${verdictWord(AFTER.verdict)}) con ${counter(AFTER.query, 'filesOpened')} archivos abiertos; la versión vigente es la ${COM_VERSION}.`,
      'Publicar no copia datos: cambia el puntero para que el manifiesto de la nueva versión incluya el archivo candidato.',
      ['Creer que publicar mueve o reescribe los archivos.', 'Creer que el lector tiene que reiniciarse para ver la versión nueva.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(AFTER.total ?? 0)]),
    q('q5-3', 5, 'Con dos escritores que parten de la misma versión, ¿cuál publica, cuál pierde el CAS y qué total ve después un lector?',
      'Aplicar el CAS: solo gana quien compara contra la versión que sigue vigente.',
      'Los dos prepararon su escritura sobre la misma versión; el primero publicó antes.',
      'Elija «Dos escritores y un solo puntero» y avance hasta el paso de comparación fallida.',
      `Publica el escritor A y pierde el B (esperaba la versión ${CAS_FAIL?.metrics['expected'] ?? '—'} y la vigente ya era la ${CAS_FAIL?.metrics['actual'] ?? '—'}). Un lector ve ${money(RACE?.total ?? null)} COP, ${RACE ? verdictWord(RACE.verdict) : 'sin veredicto'}.`,
      'El intercambio solo ocurre si el puntero sigue donde el escritor lo leyó; si otro lo movió antes, la escritura aborta en lugar de pisarlo.',
      ['Creer que gana el escritor que empezó primero.', 'Creer que las dos escrituras se combinan solas.', 'Creer que el aborto deja una versión a medias.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(RACE?.total ?? 0)]),
    q('q5-4', 5, 'Tras el aborto, ¿qué pasa con los archivos que había preparado el escritor B y qué versión sigue vigente?',
      'Identificar los archivos huérfanos y comprobar que la versión vigente no se movió por el aborto.',
      'El escritor B ya había dejado sus archivos candidatos en el almacén.',
      'Mire los estados de los archivos en el explorador y el contador de abortos.',
      `Quedan ${fmtInt(ORPHANS)} archivos huérfanos en el almacén (ninguna versión los referencia) y la versión vigente sigue siendo la ${CAS_VERSION}, la de A; hay ${fmtInt(endMetric(CAS, 'aborts') ?? 0)} aborto registrado.`,
      'Abortar protege la versión vigente, pero lo ya escrito no se deshace solo: los huérfanos ocupan espacio hasta que una limpieza los elimine.',
      ['Creer que un aborto borra lo que el escritor había escrito.', 'Creer que los huérfanos aparecen en las consultas.'],
      ['storage:tree'], [...RESULT_SURFACES], [`${fmtInt(ORPHANS)} archivos huérfanos`, 'ninguna versión los referencia']),
    q('q5-5', 5, 'El escritor B tocó otra clave y otro archivo que A. ¿Por qué aborta igualmente?',
      'Entender que la política «abortar» reacciona al cambio de la base, no solo a un conflicto lógico.',
      'Las claves y archivos de A y B no se solapan.',
      'Compare las versiones esperada y vigente en el paso de comparación fallida.',
      `Porque con la política de abortar basta que la versión vigente (${CAS_FAIL?.metrics['actual'] ?? '—'}) ya no sea la base de B (${CAS_FAIL?.metrics['expected'] ?? '—'}); no hace falta un conflicto lógico. Otras políticas (reintentar) revalidarían el cambio sobre la versión nueva.`,
      'El CAS compara versiones, no contenidos; reconocer que dos cambios no chocan es un trabajo adicional que solo hacen otras políticas.',
      ['Creer que abortar solo ocurre si se tocan los mismos datos.', 'Creer que el CAS analiza el contenido de las escrituras.'],
      ['storage:objects'], [...RESULT_SURFACES], ['ya no sea la base de B', 'no hace falta un conflicto lógico']),
    q('q5-6', 5, '¿Qué mecanismo tiene aquí el Lakehouse que le faltaba al Lake del capítulo anterior para que un lector no vea una escritura a medias?',
      'Ubicar la diferencia en el formato de tabla (versiones y puntero) y no en el formato de archivo.',
      'Los archivos de ambos perfiles son Parquet en un almacén de objetos.',
      'Compare la consulta durante la escritura de este capítulo con la lectura intermedia del capítulo 4.',
      'Una versión vigente que se cambia con una comparación atómica del puntero: el lector lee solo el manifiesto de esa versión, así que los archivos candidatos no cuentan hasta publicarse. El Lake lista la carpeta y lee todo lo que encuentra.',
      'La atomicidad no la da Parquet sino el protocolo de tabla que decide qué archivos forman cada versión.',
      ['Creer que Parquet es una tabla transaccional.', 'Creer que el Lakehouse reemplaza el almacén de objetos.'],
      ['storage:tree'], [...RESULT_SURFACES], ['comparación atómica del puntero', 'lee solo el manifiesto de esa versión']),
  ],
  elementKeys: { ...STORAGE_KEYS, ...META_KEYS },
};
