import { fmtInt, PROFILE_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';
import { ANSWER_SURFACES, STORAGE_KEYS, counter, endMetadata, endObjects, factsOf, money, outText, queryLike, verdictWord } from './da-shared';

export const CH2_VARIANTS: readonly Variant[] = [
  { id: 'objetos', label: 'Objetos en un almacén', scenario: 'D2-storage', focus: 'lake', options: { variantId: 'objetos' },
    note: 'Cinco objetos conviven en un mismo almacén de objetos (CSV, JSON, Parquet, un documento y una imagen sintéticos): todos tienen ruta y tamaño, pero solo los tabulares los puede leer un motor. Una consulta sobre la carpeta de opacos y otra sobre la carpeta curada lo comprueban con el motor real.' },
  { id: 'tabla-gestionada', label: 'Tabla gestionada por el motor', scenario: 'D2-storage', focus: 'warehouse', options: { variantId: 'tabla-gestionada' },
    note: 'En el Warehouse el motor administra los segmentos y no los expone como archivos; un lote con una columna que el esquema no define se rechaza completo y la tabla queda como estaba. Contrasta quién conoce las rutas en cada perfil.' },
];

const OBJ = factsOf('D2-storage', 'objetos', 'lake');
const GES = factsOf('D2-storage', 'tabla-gestionada', 'warehouse');
const NOEST = queryLike(OBJ, 'no estructurados');
const CUR = queryLike(OBJ, 'curada');
const CTRL = queryLike(GES, 'control');
const OBJS = endObjects(OBJ);
const OPAQUE = OBJS.filter((o) => !o.tabular);
const TABULAR = OBJS.filter((o) => o.tabular);
const CLASSES = OBJS.map((o) => `${o.name} (${o.structure}${o.tabular ? ', tabular' : ', opaco'})`).join('; ');
const SEGMENTS = Number(GES.run.steps.find((s) => s.kind === 'inspect')?.output['segmentsManagedByEngine'] ?? 0);
const REJECT_DETAIL = outText(GES, 'schema-reject', 'detail');
const GES_CURRENT = Number(endMetadata(GES, 'current'));
const GES_VERSIONS = (endMetadata(GES, 'versions') as readonly number[]).length;
const GES_ROWS = (CTRL.rows[0] ? Object.values(CTRL.rows[0])[0] : null) as number | null;

export const ch02: ChapterModule = {
  chapter: {
    id: 2, title: 'Tipos de datos y almacenamiento', experience: 'run',
    objective: 'Clasificar lo que guarda un almacén (datos estructurados, semiestructurados y no estructurados), distinguir «guardado» de «consultable» con una consulta real, y reconocer qué almacén expone sus archivos (objetos con ruta) y cuál no (segmentos administrados por el motor).',
    guide: '¿Todo lo que está guardado en un almacén se puede consultar con un motor, y quién conoce la ruta de lo que se guarda?',
    intro: 'Un almacén de objetos guarda cualquier cosa con una ruta y un tamaño: un CSV, un JSON, un Parquet, un documento o una imagen. Que un objeto sea «estructurado» (columnas fijas), «semiestructurado» (se describe a sí mismo) o «no estructurado» (sin columnas ni filas que un motor lea) no cambia cómo se guarda, pero sí lo que un motor de consulta puede hacer con él. En la variante de objetos, dos consultas reales recorren una carpeta de opacos y la carpeta curada; en la de tabla gestionada, el motor guarda segmentos que no se exponen como archivos y rechaza un lote que no cumple el esquema.',
    prerequisite: 'Capítulo 1 (los tres perfiles y los cuatro estratos). Conceptos: formato de archivo, esquema y consulta.',
    variants: CH2_VARIANTS,
    stages: ['storage'],
    terms: { core: ['object-storage', 'unstructured-data'], support: ['file-format', 'query-engine', 'schema-on-write', 'data-warehouse', 'data-lake'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta consultas.';
      if (f.variant.id === 'objetos') {
        const n = r.final.find((x) => x.query.label.includes('no estructurados'));
        const c = r.final.find((x) => x.query.label.includes('curada'));
        if (!n || !c) return 'Sin cifras: faltan las consultas del escenario.';
        const objs = endObjects(r);
        return `El almacén guarda ${objs.length} objetos (${objs.filter((o) => o.tabular).length} tabulares y ${objs.filter((o) => !o.tabular).length} opacos). La consulta sobre la carpeta de objetos no estructurados encontró ${counter(n.query, 'filesCandidates')} archivos candidatos y devolvió ${money(n.total)}; la consulta sobre la carpeta curada abrió ${counter(c.query, 'filesOpened')} archivo y devolvió ${money(c.total)} COP, ${verdictWord(c.verdict)}. Guardar un objeto no lo vuelve consultable.`;
      }
      const c = r.final[0];
      const rej = outText(r, 'schema-reject', 'reason');
      const detail = outText(r, 'schema-reject', 'detail');
      return `${PROFILE_LABEL.warehouse}: los segmentos los administra el motor y no se exponen como archivos. El lote con una columna que el esquema no define se rechazó completo (${rej}: ${detail}); la tabla sigue en la versión ${endMetadata(r, 'current')} y la consulta de control devuelve ${money(c?.total ?? null)} COP, ${c ? verdictWord(c.verdict) : 'sin veredicto'}.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: los objetos opacos (un documento y una imagen) son sintéticos y solo tienen ruta, tamaño y fecha de escritura; no se interpreta su contenido. Un motor real puede extraer texto o metadatos de ellos con otras herramientas que esta simulación no modela.',
      'La clasificación estructurado / semiestructurado / no estructurado es la del módulo (CSV y Parquet con columnas fijas, JSON autodescrito, opacos sin filas); otras clasificaciones del sector son válidas.',
      'El Warehouse de esta simulación no expone sus segmentos como archivos por diseño del perfil; un producto real puede exponer más o menos detalle.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida clasificar cada objeto y predecir cuáles devolverán filas a una consulta.',
      'Recorra los cinco objetos del almacén: todos tienen ruta y tamaño SIMULADO; solo los tabulares tienen filas, y la tabla marca los opacos con «objeto opaco: el motor de consulta no lo lee».',
      'En la consulta sobre la carpeta de opacos, pida explicar por qué el resultado no es un error ni un cero: no había nada tabular que leer.',
      'Cambie a la tabla gestionada y contraste quién conoce las rutas: en el Warehouse el usuario ve tablas, no segmentos.',
      'Pregunte qué diferencia hay entre «el lote falló» y «la tabla quedó a medias»: la primera ocurre, la segunda no.',
    ],
  },
  questions: [
    q('q2-1', 2, 'Clasifique los cinco objetos del almacén por su estructura (estructurado, semiestructurado o no estructurado) e indique cuáles son tabulares.',
      'Distinguir la clase de estructura de un objeto de su ubicación y de su tamaño.',
      'El almacén guarda tres archivos con las mismas cuatro ventas (CSV, JSON y Parquet) y dos objetos sintéticos: un documento y una imagen.',
      'Elija la variante de objetos y recorra los cinco primeros pasos; observe la tabla de objetos y su columna «¿Tabular?».',
      `${CLASSES}. Los ${TABULAR.length} primeros tienen filas que un motor puede leer; los ${OPAQUE.length} opacos no (objeto opaco: el motor de consulta no lo lee).`,
      'La estructura depende del contenido (columnas fijas, contenido autodescrito o ninguno), no de la carpeta ni del tamaño: el almacén los guarda con el mismo mecanismo.',
      ['Creer que JSON es «no estructurado» porque no es una tabla.', 'Creer que un objeto es más «estructurado» cuanto más pequeño es.', 'Creer que la carpeta decide la estructura.'],
      ['storage:objects', 'storage:tree'], [], ['opacos no (objeto', 'no la carpeta ni el tamaño']),
    q('q2-2', 2, 'Una consulta de suma de importes sobre la carpeta de objetos no estructurados: ¿cuántos archivos candidatos encuentra y qué valor devuelve?',
      'Entender que un objeto opaco está guardado pero no es consultable por un motor de consulta.',
      'La carpeta contiene un documento y una imagen; ningún archivo tiene columnas.',
      'Avance hasta la primera consulta y mire el operador que lista los archivos candidatos y el resultado.',
      `${counter(NOEST.query, 'filesCandidates')} archivos candidatos y ${money(NOEST.total)}; el veredicto del oráculo es «${verdictWord(NOEST.verdict)}» (esperaba una carpeta sin filas). Los objetos siguen guardados, pero el motor no los lee.`,
      'El motor solo planifica sobre archivos que entiende; los opacos no aportan filas, ni como error ni como cero: simplemente no hay nada que sumar.',
      ['Creer que «guardado» significa «consultable».', 'Creer que el resultado vacío es un error del motor.', 'Creer que la suma de nada es cero.'],
      ['storage:objects'], [...ANSWER_SURFACES, 'storage:decisions'], ['sin valor (no hay filas que sumar)']),
    q('q2-3', 2, 'La misma consulta sobre la carpeta curada: ¿qué devuelve, cuántos archivos abre y qué dice el oráculo?',
      'Comparar una carpeta consultable con una no consultable usando la misma consulta.',
      'La carpeta curada tiene un único archivo Parquet con las mismas cuatro ventas.',
      'Avance hasta la segunda consulta; compare el resultado y los archivos abiertos con la consulta anterior y mire la marca de la última consulta en la tabla de objetos.',
      `${money(CUR.total)} COP con ${counter(CUR.query, 'filesOpened')} archivo abierto (${fmtInt(counter(CUR.query, 'bytesSimulated'))} bytes SIMULADOS leídos), ${verdictWord(CUR.verdict)}.`,
      'Cambia la carpeta, no la consulta: en la carpeta curada hay un archivo tabular con el esquema que el lector espera.',
      ['Creer que el resultado depende de la sintaxis de la consulta y no del contenido de la carpeta.', 'Creer que el oráculo solo valida las consultas con datos.'],
      ['storage:objects'], [...ANSWER_SURFACES, 'storage:decisions'], [fmtInt(CUR.total ?? 0)]),
    q('q2-4', 2, 'En la tabla gestionada del Warehouse, ¿qué rutas de archivo puede listar quien consulta y qué ocurre con un lote que trae una columna que el esquema no define?',
      'Reconocer que el Warehouse administra los segmentos y que valida el esquema al escribir.',
      'El motor guarda la tabla en segmentos propios; el lote ofrece dos filas con una columna extra.',
      'Elija la variante de tabla gestionada, avance hasta el intento de escritura y compare la tabla de tablas gestionadas antes y después.',
      `Ninguna: el motor administra ${SEGMENTS} segmentos internos y no se exponen como archivos (solo se ve el total por tabla). El lote se rechaza completo (${REJECT_DETAIL}); la tabla sigue en la versión ${GES_CURRENT} (${GES_VERSIONS} ${GES_VERSIONS === 1 ? 'versión retenida' : 'versiones retenidas'}) y la consulta de control devuelve ${money(GES_ROWS)} COP, ${verdictWord(CTRL.verdict)}.`,
      'El esquema se exige al escribir y el rechazo es atómico: el motor no deja segmentos a medias ni una versión nueva.',
      ['Creer que un Warehouse guarda archivos que el usuario puede abrir.', 'Creer que un lote con una fila inválida publica las filas buenas y descarta la mala.', 'Creer que el rechazo deja basura que hay que limpiar.'],
      ['storage:objects'], [...ANSWER_SURFACES, 'storage:decisions'], ['columna desconocida', fmtInt(GES_ROWS ?? 0)]),
    q('q2-5', 2, 'Un documento y un Parquet están en el mismo almacén de objetos. ¿Qué tienen en común y qué los distingue para un motor de consulta?',
      'Separar el almacenamiento (ruta, tamaño, bytes) de la capacidad de consulta (formato, esquema, filas).',
      'Ambos objetos tienen ruta y bytes SIMULADOS en la tabla de objetos.',
      'Compare la fila del documento con la del archivo Parquet: estructura, formato, ¿tabular?, filas y estado.',
      `En común: una ruta, un tamaño en bytes SIMULADOS y la forma de listarlos. Los distingue el contenido: el Parquet tiene esquema, filas (${fmtInt(TABULAR.find((o) => o.format === 'parquet')?.rows ?? 0)}) y estadísticas; el documento es un objeto opaco y ${fmtInt(OPAQUE.length)} de los ${fmtInt(OBJS.length)} objetos del almacén ${OPAQUE.length === 1 ? 'es' : 'son'} así.`,
      'El almacén de objetos ofrece persistencia; la capacidad de consulta la da el formato que el motor entiende, no el hecho de estar guardado.',
      ['Creer que un almacén de objetos es una base de datos.', 'Creer que el tamaño en bytes indica cuánta información útil hay.'],
      ['storage:objects', 'storage:tree'], [], ['la forma de listarlos']),
  ],
  elementKeys: { ...STORAGE_KEYS },
};

