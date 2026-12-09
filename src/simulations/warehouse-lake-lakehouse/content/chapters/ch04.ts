import { cityTotals } from '../../state/facts';
import { fmtInt, PROFILE_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';
import { META_KEYS, RESULT_SURFACES, STORAGE_KEYS, counter, factsOf, money, queryLike, stepOfKind, verdictWord } from './da-shared';

export const CH4_VARIANTS: readonly Variant[] = [
  { id: 'sin-catalogo', label: 'Sin catálogo: el lector lista la carpeta', scenario: 'D4-lake', focus: 'lake', options: { variantId: 'sin-catalogo' },
    note: 'El bruto se guarda sin transformar, el lector declara el esquema al leer y un trabajo de escritura que reemplaza un archivo y añade otro se ejecuta paso a paso: a mitad del trabajo, quien lista la carpeta ve un estado que nunca fue una versión.' },
  { id: 'catalogo-carpeta', label: 'Con catálogo de carpeta', scenario: 'D4-lake', focus: 'lake', options: { variantId: 'catalogo-carpeta' },
    note: 'Se registra la carpeta en un catálogo técnico y alguien deja un archivo sin registrarlo: dos lectores sobre la misma carpeta (uno que lista y otro que consulta con catálogo) devuelven resultados distintos y el oráculo señala cuál diverge.' },
];

const SIN = factsOf('D4-lake', 'sin-catalogo', 'lake');
const CAT = factsOf('D4-lake', 'catalogo-carpeta', 'lake');
const LOAD = queryLike(SIN, 'carga inicial');
const END = queryLike(SIN, 'al terminar el trabajo');
const CITY = queryLike(SIN, 'por ciudad');
const MID = SIN.intermediate.find((x) => x.verdict.kind === 'divergent');
const CITY_TEXT = Object.entries(cityTotals(CITY.rows)).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([c, n]) => `${c} ${fmtInt(n)}`).join(', ');
const LISTED = queryLike(CAT, 'lista la carpeta');
const CATALOGED = queryLike(CAT, 'con catálogo');
const INGEST_RECORDS = Number(stepOfKind(SIN, 'ingest')?.output['records'] ?? 0);
const FINDING = (stepOfKind(CAT, 'catalog', 1)?.output['findings'] as readonly { kind: string; paths: readonly string[] }[] | undefined)?.[0];
const STRAY = (FINDING?.paths[0] ?? '').split('/').slice(-1)[0];

export const ch04: ChapterModule = {
  chapter: {
    id: 4, title: 'Data Lake', experience: 'run',
    objective: 'Describir un Data Lake por sus mecanismos y comprobarlos en el motor: el bruto se guarda tal cual, el esquema lo declara quien lee (schema-on-read), una escritura de varios pasos NO es atómica y el catálogo de carpeta decide qué archivos cuentan como publicados.',
    guide: '¿Qué ve un lector que lista una carpeta mientras otro la está escribiendo, y qué cambia cuando un catálogo dice qué archivos forman la tabla?',
    intro: 'Un Lake guarda archivos en un almacén de objetos sin un protocolo de tabla encima: no hay versión vigente, ni puntero, ni publicación atómica. Quien consulta declara el esquema al leer (schema-on-read) y lee lo que encuentre al listar la carpeta. Por eso un trabajo que reemplaza un archivo y añade otro deja, entre ambos pasos, un estado que ninguna versión describió. Un catálogo técnico de carpeta puede registrar qué archivos forman la tabla, de modo que un motor que consulta con catálogo no lea los archivos que alguien dejó sin registrar.',
    prerequisite: 'Capítulos 1 a 3. Conceptos: esquema, formato de archivo y oráculo independiente.',
    variants: CH4_VARIANTS,
    stages: ['storage', 'metadata'],
    terms: { core: ['data-lake', 'schema-on-read'], support: ['technical-catalog', 'file-format', 'table-format', 'query-engine', 'lakehouse'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta consultas.';
      if (f.variant.id === 'sin-catalogo') {
        const end = r.final.find((x) => x.query.label.includes('al terminar el trabajo'));
        const city = r.final.find((x) => x.query.label.includes('por ciudad'));
        const mid = r.intermediate.find((x) => x.verdict.kind === 'divergent');
        if (!end || !city) return 'Sin cifras: faltan las consultas del escenario.';
        const cities = Object.entries(cityTotals(city.rows)).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([k, n]) => `${k} ${fmtInt(n)}`).join(', ');
        return `${PROFILE_LABEL.lake}: a mitad del trabajo, un lector que lista la carpeta ve ${money(mid?.total ?? null)} COP (${mid ? verdictWord(mid.verdict) : 'sin lectura intermedia'}); al terminar ve ${money(end.total)} COP, ${verdictWord(end.verdict)} (${cities}). Sin publicación atómica, el estado intermedio existe y es visible.`;
      }
      const a = r.final.find((x) => x.query.label.includes('lista la carpeta'));
      const b = r.final.find((x) => x.query.label.includes('con catálogo'));
      if (!a || !b) return 'Sin cifras: faltan las consultas del escenario.';
      return `Sobre la misma carpeta, el lector que lista devuelve ${money(a.total)} COP (${verdictWord(a.verdict)}) porque incluye un archivo que nadie registró; el motor con catálogo devuelve ${money(b.total)} COP (${verdictWord(b.verdict)}). El catálogo define qué archivos cuentan como publicados.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: el trabajo de escritura (actualizar T001 e insertar T009) es el cambio E4 de S1, ejecutado por pasos; el estado intermedio es observable por diseño de la simulación y no describe a todo Lake (con un formato de tabla encima el perfil sería otro).',
      'Pérdida de actualización (lost update): sin formato de tabla el Lake no tiene CAS ni detección de conflictos, así que dos trabajos concurrentes que reescriben los mismos datos no se avisan: el último en escribir pisa al otro sin error. No es un fallo de este escenario sino la lección: los formatos de tabla (capítulos 10 y 11) existen para detectarlo.',
      'El catálogo del escenario es técnico (ruta, formato, esquema, archivos activos): no modela dueños, políticas ni linaje, que son gobernanza y no están en el perfil.',
      'Lo que el oráculo considera «publicado» es la tabla antes del archivo suelto; que ese archivo deba o no publicarse es una decisión de quien opera la carpeta, no del motor.',
      'Bytes y tiempos son SIMULADOS.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué total verá un lector que consulta a mitad del trabajo.',
      'Sin catálogo: pida distinguir tres cosas: el bruto guardado sin validar, el esquema que declara el lector y la escritura que no es atómica.',
      'Insista en que la lectura intermedia no es un error del motor: es consecuencia de no tener un protocolo de publicación.',
      'Con catálogo: pida explicar por qué dos motores sobre la misma carpeta pueden devolver cifras distintas y cuál de las dos es la «correcta» según el oráculo.',
      'Cierre con el capítulo 5: un formato de tabla resuelve la publicación atómica que aquí falta.',
    ],
  },
  questions: [
    q('q4-1', 4, 'A mitad del trabajo de escritura, un lector que lista la carpeta consulta el total: ¿qué valor ve y qué dice el oráculo?',
      'Reconocer que, sin publicación atómica, existe un estado intermedio visible que ninguna versión describió.',
      'El trabajo reemplaza el archivo de T001 y después añade el de T009; entre ambos pasos la carpeta ya cambió.',
      'Elija «Sin catálogo» y avance hasta la lectura marcada como intermedia (después del primer paso del trabajo).',
      `${money(MID?.total ?? null)} COP, ${MID ? verdictWord(MID.verdict) : 'sin veredicto'}: ya está el importe nuevo de T001, pero todavía no se añadió T009. Al terminar el trabajo el total es ${money(END.total)} COP.`,
      'Cada paso es visible al listar apenas termina; sin versión ni puntero, no hay un instante en que «todo el cambio» se publique de una vez.',
      ['Creer que un archivo Parquet es una tabla transaccional.', 'Creer que el lector vio un error del motor.', 'Creer que el estado intermedio coincide con la versión anterior o con la nueva.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(MID?.total ?? 0)]),
    q('q4-2', 4, 'Al terminar el trabajo, ¿qué total y qué reparto por ciudad devuelve la consulta, y cuántos archivos abre?',
      'Comprobar que el estado final es consistente aunque el intermedio no lo fuera.',
      'El trabajo ya puso los dos archivos; la carpeta tiene tres archivos de datos.',
      'Avance hasta las dos últimas consultas y compare con la lectura intermedia.',
      `${money(END.total)} COP (${verdictWord(END.verdict)}) con ${counter(END.query, 'filesOpened')} archivos abiertos; por ciudad: ${CITY_TEXT}. Antes del trabajo el total era ${money(LOAD.total)} COP.`,
      'Cuando todos los pasos terminan, lo que se lista coincide con el estado esperado; la inconsistencia solo existe mientras el trabajo está a medias.',
      ['Creer que el Lake pierde datos al reescribir archivos.', 'Creer que el estado final también puede ser intermedio.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(END.total ?? 0)]),
    q('q4-3', 4, `El archivo bruto llegó con ${INGEST_RECORDS} registros. ¿Qué valida el almacén al guardarlo y quién declara el esquema al consultar?`,
      'Distinguir guardar el bruto de validarlo y ubicar el esquema en el lector (schema-on-read).',
      'El bruto contiene registros con fechas imposibles, importes negativos y un cliente que no existe.',
      'Mire el primer paso del escenario y el paso que declara el esquema de lectura.',
      `Nada: el almacén guarda los ${INGEST_RECORDS} registros tal como llegaron. El esquema lo declara quien lee y se aplica al leer cada archivo; si el lector declara otro, lee otra cosa de los mismos archivos.`,
      'Schema-on-read mueve la validación a la lectura: no significa «sin esquema», significa que el esquema se aplica después.',
      ['Creer que un Lake no tiene esquema.', 'Creer que guardar un archivo lo valida.', 'Creer que el esquema está escrito en la carpeta.'],
      ['storage:objects'], [...RESULT_SURFACES], ['tal como llegaron', 'se aplica al leer cada archivo']),
    q('q4-4', 4, 'Sobre la misma carpeta, ¿qué total devuelve el lector que lista y cuál el motor que consulta con catálogo?',
      'Ver que el catálogo define qué archivos cuentan como publicados.',
      'Alguien dejó en la carpeta un archivo con una venta que nunca se registró en el catálogo.',
      'Elija «Con catálogo» y avance hasta las dos consultas finales; compare los archivos candidatos y el veredicto.',
      `El que lista: ${money(LISTED.total)} COP con ${counter(LISTED.query, 'filesCandidates')} archivos candidatos, ${verdictWord(LISTED.verdict)}. El motor con catálogo: ${money(CATALOGED.total)} COP con ${counter(CATALOGED.query, 'filesCandidates')} archivos candidatos, ${verdictWord(CATALOGED.verdict)}.`,
      'Quien lista lee todo lo que hay en la carpeta; el motor con catálogo lee solo lo registrado como activo.',
      ['Creer que dos motores sobre los mismos archivos siempre devuelven lo mismo.', 'Creer que el catálogo copia los datos.'],
      ['storage:objects'], [...RESULT_SURFACES], [fmtInt(LISTED.total ?? 0)]),
    q('q4-5', 4, '¿Qué archivo hace diferir a los dos lectores y qué encuentra el catálogo al compararse con la carpeta?',
      'Reconocer un archivo presente en el almacén pero fuera de la publicación.',
      'La carpeta tiene tres archivos de datos y el catálogo registró dos.',
      'Mire el estado de cada archivo en la tabla de objetos y la inspección del catálogo.',
      `El archivo ${STRAY}, que está en la carpeta pero fuera del catálogo. La inspección lo informa como «${FINDING?.kind ?? 'sin hallazgos'}».`,
      'Comparar lo registrado con lo que hay en la carpeta es la forma de detectar archivos que ningún mecanismo de publicación registró.',
      ['Creer que todo archivo en la carpeta forma parte de la tabla.', 'Creer que el catálogo se actualiza solo al poner un archivo.'],
      ['storage:objects'], [...RESULT_SURFACES, 'meta:findings', 'meta:catalog'], ['file-outside-publication']),
    q('q4-6', 4, '¿Por qué la lectura intermedia no es un fallo del motor de consulta?',
      'Atribuir la causa a la falta de publicación atómica y no al lector.',
      'El motor ejecutó su plan correctamente sobre lo que había en la carpeta.',
      'Compare el plan de la lectura intermedia con el de la consulta final: ambos son correctos sobre su carpeta.',
      'Porque el motor lee lo que hay en la carpeta en ese instante; el problema es que la escritura del trabajo no se publica de una vez. El oráculo marca la divergencia respecto del estado esperado, no un error del plan.',
      'La causa está en la escritura (varios pasos visibles) y no en la lectura: hace falta un protocolo de publicación para que el cambio sea atómico.',
      ['Creer que el motor debería «esperar» a que termine el trabajo.', 'Creer que reintentar la consulta arregla el estado intermedio.'],
      ['storage:tree'], [...RESULT_SURFACES], ['no se publica de una vez', 'estado esperado']),
  ],
  elementKeys: { ...STORAGE_KEYS, ...META_KEYS },
};
