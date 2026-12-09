import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';
import { ANSWER_SURFACES, STORAGE_KEYS, counter, endMetadata, factsOf, money, verdictWord } from './da-shared';
import { CITY_QUERY_LABEL, D7_THRESHOLDS, MES_QUERY_LABEL, NO_OPT_LABEL } from '../../integration/scenarios-d-c';
import type { ProfileFacts } from '../../state/facts';

export const CH7_VARIANTS: readonly Variant[] = [
  { id: 'mes', label: 'Partición por mes', scenario: 'D7-partition', focus: 'lake', options: { variantId: 'mes' },
    note: 'Las mismas filas se guardan en carpetas por mes y se lanzan dos consultas distintas: una filtra por el atributo de la partición y otra por un atributo que no lo es.' },
  { id: 'ciudad', label: 'Partición por ciudad', scenario: 'D7-partition', focus: 'lake', options: { variantId: 'ciudad' },
    note: 'Mismos datos y mismas consultas con otra clave de partición: la poda cambia de consulta beneficiada. La clave se elige por cómo se consulta.' },
  { id: 'sin-particion', label: 'Sin partición', scenario: 'D7-partition', focus: 'lake', options: { variantId: 'sin-particion' },
    note: 'Línea base: una sola carpeta. Sirve para medir cuánto de lo que ahorra la partición es de la partición y cuánto de otras podas.' },
  { id: 'alta-cardinalidad', label: 'Partición por un atributo casi único (error)', scenario: 'D7-partition', focus: 'lake', options: { variantId: 'alta-cardinalidad' },
    note: 'Variante de error: particionar por un atributo con un valor distinto por fila crea una carpeta y un archivo por fila. Las filas no se pierden, pero el costo sube.' },
];

const F: Readonly<Record<string, ProfileFacts>> = {
  mes: factsOf('D7-partition', 'mes', 'lake'), ciudad: factsOf('D7-partition', 'ciudad', 'lake'),
  'sin-particion': factsOf('D7-partition', 'sin-particion', 'lake'), 'alta-cardinalidad': factsOf('D7-partition', 'alta-cardinalidad', 'lake'),
};
const Q = (v: string, label: string) => {
  const hit = F[v].final.find((x) => x.query.label === label);
  if (!hit) throw new Error(`consulta «${label}» no encontrada en D7 ${v}`);
  return hit;
};
const open = (v: string, label: string): string => `${counter(Q(v, label).query, 'filesOpened')} de ${counter(Q(v, label).query, 'filesCandidates')}`;
const bytes = (v: string, label: string): string => fmtInt(counter(Q(v, label).query, 'bytesSimulated'));
const byPart = (v: string, label: string): number => counter(Q(v, label).query, 'filesSkippedByPartition');
const pm = (v: string): Readonly<Record<string, unknown>> => (endMetadata(F[v], 'partitionMetrics') ?? {}) as Readonly<Record<string, unknown>>;
const num = (v: string, k: string): number => Number(pm(v)[k] ?? 0);
const same = (a: string, b: string, label: string): boolean => JSON.stringify(Q(a, label).rows) === JSON.stringify(Q(b, label).rows);
const allEquivalent = (v: string): boolean => F[v].final.every((x) => x.verdict.kind === 'equivalent');

export const ch07: ChapterModule = {
  chapter: {
    id: 7, title: 'Particionamiento', experience: 'run',
    objective: 'Reconocer que particionar es elegir una clave para agrupar archivos en carpetas, comprobar con consultas reales qué consulta se beneficia de la poda por partición y cuál no, y detectar cuándo una clave de alta cardinalidad produce archivos pequeños y una explosión de carpetas.',
    guide: '¿Qué ahorra exactamente la partición, a quién, y cuándo deja de servir?',
    intro: 'Particionar es guardar los archivos en carpetas según el valor de un atributo (por ejemplo mes=2026-12). Si una consulta filtra por ese atributo, el motor descarta carpetas enteras mirando solo las rutas, sin abrir ningún archivo. Si filtra por otro, la partición no ayuda. Las mismas 24 filas se escriben con cuatro disposiciones y se consultan con el motor real, dos veces con todas las optimizaciones y una sin ninguna; el explorador de almacenamiento agrupa los archivos por carpeta, marca los pequeños y, con cada consulta terminada, muestra qué hizo con cada archivo (abierto o descartado y por qué mecanismo). Elegir una clave de casi un valor distinto por fila es un error: las filas no se pierden, pero hay una carpeta y un archivo por fila.',
    prerequisite: 'Capítulos 4 (Lake) y 6 (formatos). Conceptos: archivo, carpeta y consulta con filtro.',
    variants: CH7_VARIANTS,
    stages: ['storage'],
    terms: { core: ['partitioning', 'small-files'], support: ['partition-pruning', 'data-skipping', 'file-format', 'independent-reference'] },
    conclusion: (f) => {
      const v = f.variant.id;
      if (!F[v]) return 'Sin cifras: la variante no ejecuta un escenario.';
      const nm = (k: string): number => num(v, k);
      const head = `Con esta disposición hay ${nm('partitions')} carpetas, ${nm('files')} archivos y ${nm('smallFiles')} archivos pequeños (menos de ${D7_THRESHOLDS.smallFileRows} filas).`;
      const line = (label: string, text: string): string => `${text}: abre ${open(v, label)} archivos (${byPart(v, label)} descartados por la ruta) y lee ${bytes(v, label)} bytes SIMULADOS, ${verdictWord(Q(v, label).verdict)}`;
      return `${head} ${line(MES_QUERY_LABEL, 'La consulta por mes')}; ${line(CITY_QUERY_LABEL, 'la consulta por ciudad')}; ${line(NO_OPT_LABEL, 'la consulta por mes sin optimizaciones')}. ${pm(v)['exploded'] === true ? `Se detecta explosión de particiones: ${String(pm(v)['explosionReason'])}.` : 'No hay explosión de particiones.'} La partición no cambia el resultado: cambia cuánto se abre.`;
    },
    limitations: [
      PROFILE_LIMIT,
      `Decisión del escenario: 24 filas, archivos de hasta 4 filas, un solo atributo de partición por variante y umbrales declarados (archivo pequeño: menos de ${D7_THRESHOLDS.smallFileRows} filas; explosión: más de ${D7_THRESHOLDS.maxPartitions} carpetas); no son valores universales.`,
      'Bytes y tiempos son SIMULADOS con anchos fijos: la comparación entre disposiciones es cualitativa, no una medición de rendimiento.',
      'Las dos consultas son tipadas (sin SQL arbitrario). El escenario no reparte la partición por columnas calculadas ni modela archivos que se compactan con el tiempo.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir cuántos archivos abrirá cada consulta con la partición por mes.',
      'Recorra la variante «Partición por mes» y compare la consulta por mes con la consulta por ciudad: la misma partición ayuda a una y no a la otra.',
      'Cambie a «Partición por ciudad» y repita: la consulta beneficiada es otra. Pregunte cómo elegir la clave.',
      'Muestre «Sin partición» como línea base y compare los bytes con la consulta sin optimizaciones.',
      'Cierre con la variante de error: mire el árbol de carpetas y los archivos marcados como pequeños, y recuerde que el resultado sigue siendo correcto.',
    ],
  },
  questions: [
    q('q7-1', 7, 'Con la partición por mes, ¿cuántos archivos abre la consulta filtrada por mes y cuántos se descartan mirando solo la ruta? ¿Y sin ninguna optimización?',
      'Cuantificar el efecto de la poda por partición sobre una consulta que filtra por la clave de partición.',
      'La consulta filtra por mes; la mitad de las carpetas corresponde a otro mes.',
      'Elija la variante «Partición por mes» y compare las decisiones por archivo de la consulta con y sin optimizaciones.',
      `Abre ${open('mes', MES_QUERY_LABEL)} archivos y descarta ${byPart('mes', MES_QUERY_LABEL)} por la ruta (${bytes('mes', MES_QUERY_LABEL)} bytes SIMULADOS). Sin optimizaciones abre ${open('mes', NO_OPT_LABEL)} y lee ${bytes('mes', NO_OPT_LABEL)} bytes SIMULADOS; el resultado es el mismo (${verdictWord(Q('mes', MES_QUERY_LABEL).verdict)}).`,
      'La clave de partición está en la ruta: el motor decide qué carpetas descartar sin abrir ningún archivo, y por eso baja lo que se abre pero no el resultado.',
      ['Creer que la poda por partición cambia el resultado.', 'Creer que sin optimizaciones el motor solo abre los archivos necesarios.'],
      ['storage:tree'], [...ANSWER_SURFACES, 'storage:decisions'],
      [`${bytes('mes', MES_QUERY_LABEL)} bytes`]),
    q('q7-2', 7, 'Con la misma partición por mes, ¿ayuda la poda por partición a la consulta filtrada por ciudad?',
      'Entender que la partición solo sirve a las consultas que filtran por su clave.',
      'La consulta por ciudad no filtra por mes; las carpetas se llaman mes=…',
      'En la variante «Partición por mes», avance hasta la consulta filtrada por ciudad y mire cuántos archivos descarta la partición.',
      `No: abre ${open('mes', CITY_QUERY_LABEL)} archivos, ${byPart('mes', CITY_QUERY_LABEL)} descartados por la ruta, y lee ${bytes('mes', CITY_QUERY_LABEL)} bytes SIMULADOS. El resultado es correcto (${verdictWord(Q('mes', CITY_QUERY_LABEL).verdict)}); la partición simplemente no tiene nada que podar para esa consulta.`,
      'La ruta solo informa de la clave de partición; para otro atributo el motor tiene que abrir los archivos (y quizá descartar grupos por estadísticas).',
      ['Creer que cualquier partición acelera cualquier consulta.', 'Creer que una consulta que no se beneficia devuelve un resultado distinto.'],
      ['storage:tree'], [...ANSWER_SURFACES, 'storage:decisions'],
      [`${bytes('mes', CITY_QUERY_LABEL)} bytes`]),
    q('q7-3', 7, 'Si la partición es por ciudad, ¿qué consulta se beneficia ahora y cuántos archivos abre?',
      'Ver que la clave de partición se elige según cómo se consulta, no por costumbre.',
      'Los mismos datos y las mismas dos consultas, con otra clave.',
      'Cambie a «Partición por ciudad» y compare los archivos abiertos de la consulta por ciudad y de la consulta por mes.',
      `La consulta por ciudad abre ${open('ciudad', CITY_QUERY_LABEL)} archivos (${byPart('ciudad', CITY_QUERY_LABEL)} descartados por la ruta, ${bytes('ciudad', CITY_QUERY_LABEL)} bytes SIMULADOS) y la consulta por mes abre ${open('ciudad', MES_QUERY_LABEL)} (${byPart('ciudad', MES_QUERY_LABEL)} descartados). Los resultados son ${same('mes', 'ciudad', MES_QUERY_LABEL) ? 'idénticos' : 'distintos'} a los de la partición por mes.`,
      'Cada clave de partición beneficia a las consultas que filtran por ella; las demás pagan lo mismo que sin partición.',
      ['Creer que existe una clave de partición ideal independiente de las consultas.', 'Creer que cambiar la clave cambia los datos.'],
      ['storage:tree'], [...ANSWER_SURFACES, 'storage:decisions'],
      [`${bytes('ciudad', CITY_QUERY_LABEL)} bytes`, `${bytes('ciudad', MES_QUERY_LABEL)} bytes`]),
    q('q7-4', 7, 'Si se particiona por un atributo casi único, ¿cuántas carpetas y archivos hay, cuántos son pequeños y se pierde alguna fila?',
      'Detectar la explosión de particiones por alta cardinalidad y relacionarla con los archivos pequeños.',
      'El atributo toma un valor distinto en cada fila.',
      'Elija «Partición por un atributo casi único», avance hasta el paso de métricas de partición y mire el árbol de carpetas.',
      `Hay ${num('alta-cardinalidad', 'partitions')} carpetas y ${num('alta-cardinalidad', 'files')} archivos, ${num('alta-cardinalidad', 'smallFiles')} de ellos pequeños; se cargaron ${num('alta-cardinalidad', 'rowsLoaded')} filas: no se pierde ninguna. Explosión detectada: ${String(pm('alta-cardinalidad')['explosionReason'])}.`,
      'Particionar no pierde ni duplica filas (cada una cae en una carpeta), pero con un valor por fila cada carpeta tiene un archivo de una fila y los metadatos pesan más que los datos.',
      ['Creer que más particiones siempre significa más poda.', 'Creer que una explosión de particiones pierde filas.'],
      ['storage:tree'], [...ANSWER_SURFACES, 'storage:objects', 'storage:decisions'],
      [`${num('alta-cardinalidad', 'partitions')} carpetas`, `${num('alta-cardinalidad', 'smallFiles')} de ellos`]),
    q('q7-5', 7, 'Con la partición casi única, ¿cuántos archivos abre la consulta filtrada por mes y qué resultado devuelve respecto de la partición por mes?',
      'Mostrar que el costo de una mala clave está en los archivos abiertos, no en el resultado.',
      'Ninguna de las dos consultas filtra por el atributo casi único.',
      'En la variante de error, avance hasta las consultas y compare la decisión por archivo con la de «Partición por mes».',
      `Abre ${open('alta-cardinalidad', MES_QUERY_LABEL)} archivos y lee ${bytes('alta-cardinalidad', MES_QUERY_LABEL)} bytes SIMULADOS (con la partición por mes eran ${open('mes', MES_QUERY_LABEL)} y ${bytes('mes', MES_QUERY_LABEL)}). El resultado es ${same('mes', 'alta-cardinalidad', MES_QUERY_LABEL) ? 'el mismo' : 'distinto'} (${money(Q('alta-cardinalidad', MES_QUERY_LABEL).total)} en el total mostrado) y el veredicto es ${verdictWord(Q('alta-cardinalidad', MES_QUERY_LABEL).verdict)}${allEquivalent('alta-cardinalidad') ? '' : ' en alguna consulta'}.`,
      'Con una carpeta por fila ninguna consulta puede descartar carpetas útiles y cada archivo cuesta una apertura: es más caro que no particionar.',
      ['Creer que una mala partición produce resultados incorrectos.', 'Creer que los archivos pequeños no cuestan nada porque tienen pocas filas.'],
      ['storage:tree'], [...ANSWER_SURFACES, 'storage:decisions'],
      [`${bytes('alta-cardinalidad', MES_QUERY_LABEL)} bytes`]),
  ],
  elementKeys: {
    ...STORAGE_KEYS,
  },
};
