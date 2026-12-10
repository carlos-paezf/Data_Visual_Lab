import { traceFacts, SILVER_NODE, TOTAL_NODE } from '../../state/facts';
import { plural } from '../format';
import { BUSINESS_METADATA } from '../metadata';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, REDACTION_LIMIT, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

export const CH2_VARIANTS: readonly Variant[] = [
  { id: 'silver', label: 'Silver · una tabla con dos entradas y una columna restringida', scenario: 'S0', cell: DEFAULT_CELL,
    graph: { node: SILVER_NODE, direction: 'upstream', depth: 1, scope: 'node' }, record: { dataset: 'silver.ventas', ordinal: 1 },
    note: 'Silver nace de dos entradas en una sola operación de integración y arrastra una columna restringida: sirve para ver los tres tipos de metadatos y la ejecución que lo produjo.' },
  { id: 'indicador', label: 'Indicador · una cifra calculada a partir de Gold', scenario: 'S0', cell: DEFAULT_CELL,
    graph: { node: TOTAL_NODE, direction: 'upstream', depth: 1, scope: 'node' }, record: { dataset: 'silver.ventas', ordinal: 1 },
    note: 'Un indicador tiene una sola entrada y lo produce un proceso distinto del de su entrada: la procedencia cambia de ejecución al subir por el pipeline.' },
];

const S0 = traceFacts('S0');
const S = S0.silver;
const stewardOfSilver = BUSINESS_METADATA['silver.ventas'].owner;

export const ch02: ChapterModule = {
  chapter: {
    id: 2, title: 'Metadatos y procedencia', experience: 'trace', opens: 'start',
    objective: 'Separar los metadatos técnicos, de negocio y operativos de un nodo del grafo e identificar la ejecución que lo produjo (procedencia).',
    guide: '¿Qué se puede saber de una tabla sin abrir sus datos, y qué parte de eso lo escribe una persona?',
    intro: 'Los metadatos describen un dato sin ser el dato. Los técnicos salen de su estructura (columnas, tipos, clasificación, filas); los operativos salen de lo que ocurrió (versión, instante, ejecución); los de negocio los escribe una persona en el catálogo (qué significa y quién responde). La procedencia es la pieza que conecta: qué ejecución, con qué entradas, produjo esta versión. Seleccione un nodo y revise sus tres familias; luego inspeccione una fila y vea de qué filas de origen procede. Avance hasta el final de la ejecución: antes, los nodos que aún no se produjeron no tienen metadatos.',
    prerequisite: 'Capítulo 1: grafo de linaje, sentido ascendente y descendente.',
    variants: CH2_VARIANTS,
    stages: ['graph', 'records'], inspector: true,
    terms: { core: ['metadata', 'provenance'], support: ['metadata-catalog', 'data-classification', 'data-masking'] },
    conclusion: ({ facts: f }) => {
      const s = f.silver;
      const r = s.restricted.length === 0 ? 'ninguna columna restringida' : plural(s.restricted.length, `columna restringida (${list(s.restricted)})`, `columnas restringidas (${list(s.restricted)})`);
      return `silver.ventas v${s.version} tiene ${plural(s.columns, 'columna', 'columnas')} y ${r}: eso es metadato técnico. La produjo la ejecución ${s.runId} (${s.process}) en el instante simulado ${s.createdAt} ms a partir de ${list(s.inputs)}, con ${plural(s.rowsIn, 'fila', 'filas')} de entrada y ${plural(s.rowsOut, 'fila', 'filas')} de salida en la integración: eso es metadato operativo y procedencia. Su descripción y su responsable (${stewardOfSilver}) no los calcula el motor: los declara el catálogo.`;
    },
    limitations: [
      'Los metadatos de negocio de este simulador son textos sintéticos escritos para el ejemplo: el motor no los deriva ni los verifica.',
      'La procedencia es de tabla y de fila (por justificación): qué entradas intervinieron, no la fórmula algebraica que las combina.',
      REDACTION_LIMIT,
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra la variante Silver con el grafo en profundidad 1: pregunte qué tablas entran y quién las produce.',
      'Lea el inspector del nodo familia por familia y pida clasificar cada dato (técnico, de negocio, operativo).',
      'Cambie el rol (analista, auditor, custodio) en el inspector de registros y observe qué cambia en la columna restringida.',
      'Retroceda la reproducción hasta antes de la integración: el nodo todavía no existe y sus metadatos tampoco.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Elija la variante Silver y deje la reproducción al final.', 'Prepare una pregunta de cierre: «¿qué metadato dejaría de ser verdad si cambia la ejecución?»'],
    steps: [
      'Pida al grupo que liste, antes de abrir nada, qué sabe de una tabla sin ver sus filas.',
      'Abra el inspector del nodo y clasifique cada campo en técnico, de negocio u operativo.',
      'Siga la procedencia: ejecución, proceso, entradas y operaciones, con filas de entrada y de salida.',
      'En el inspector de registros, elija una fila de Silver y recorra las filas de origen de las que procede; cambie el rol para ver la redacción.',
    ],
    discuss: ['¿Quién es responsable de mantener cada familia de metadatos?', '¿Qué se pierde si el catálogo solo guarda metadatos de negocio?'],
    pitfalls: ['Llamar «linaje» a cualquier metadato: el linaje es la relación entre activos, no sus atributos.', 'Creer que ocultar un valor lo vuelve no clasificado: la clasificación sigue siendo metadato técnico visible.'],
    assess: ['Clasifica correctamente un campo nuevo en una de las tres familias.', 'Nombra la ejecución y las entradas que produjeron una versión concreta.'],
  },
  questions: [
    q('q2-1', 2, '¿Qué ejecución produjo silver.ventas y con qué versiones de entrada?',
      'Leer la procedencia de un nodo.', 'La procedencia identifica la ejecución, el proceso y las versiones de entrada que dieron origen a una versión.',
      'En {{v:silver}}: seleccione silver.ventas en el grafo y lea la sección «Procedencia» del inspector del nodo.',
      `La ejecución ${S.runId} (proceso ${S.process}), con ${list(S.inputs)}.`,
      'La procedencia ata una versión a la ejecución que la creó y a las versiones exactas que leyó; sin eso, «de dónde viene» no se puede responder con evidencia.',
      ['Responder con la tabla de origen sin indicar la versión.', 'Confundir el proceso con el instante en que se ejecutó.'],
      ['graph:canvas', 'graph:inspector'], ['narrative:result', 'history:results'],
      [`la ejecución ${S.runId} (${S.process})`]),
    q('q2-2', 2, 'Suponga que se reejecuta la integración y su contenido cambia. De los datos de silver.ventas (número de filas, versión y responsable), ¿cuáles se actualizarían solos con la ejecución y cuál quedaría desactualizado sin que nada lo detecte? Justifique.',
      'Separar metadatos derivados de la ejecución de los declarados por personas.', 'Los metadatos de negocio los escribe una persona en el catálogo; los técnicos y operativos salen de lo que el motor ejecutó.',
      'Inspeccione el nodo y compare la sección «De negocio» con las de «Técnicos» y «Operativos»: pregúntese de dónde sale cada dato.',
      `Se actualizarían las filas y la versión, porque las deriva la ejecución; el responsable (${stewardOfSilver}) es un metadato de negocio que declara el catálogo y no cambia aunque cambie el contenido.`,
      'Lo que se declara puede quedar desactualizado sin que nada lo detecte; lo que se deriva de la ejecución cambia con ella. Por eso se distinguen.',
      ['Creer que el catálogo se actualiza solo con la ejecución.', 'Creer que todo metadato es verificable.'],
      ['graph:inspector'], ['narrative:explanation', 'history:results'],
      ['los declara el catálogo', 'metadato de negocio que declara']),
    q('q2-3', 2, '¿Qué columnas de silver.ventas están clasificadas como restringidas y a qué familia de metadatos pertenece esa clasificación? ¿Qué cambiaría si la columna se clasificara como pública?',
      'Reconocer la clasificación como metadato técnico.', 'La clasificación de una columna es un dato sobre su estructura: forma parte de los metadatos técnicos del nodo.',
      'Inspector de metadatos del nodo: lea la lista de columnas con su clasificación en la familia «Técnicos».',
      `${S.restricted.length === 0 ? 'Ninguna' : list(S.restricted)}. Es un metadato técnico: está en la lista de columnas de la familia «Técnicos». Si fuera pública cambiaría esa marca de la columna, no los valores ni la procedencia del nodo.`,
      'La clasificación describe la columna, no cambia lo que la ejecución hizo: es un metadato técnico visible para quien consulte el nodo.',
      ['Confundir la clasificación con un metadato de negocio.', 'Creer que clasificar una columna cambia su procedencia.'],
      ['graph:inspector'], ['narrative:result', 'history:results'],
      [`columna restringida (${list(S.restricted)})`, 'Es un metadato técnico']),
  ],
  elementKeys: {
    'graph:canvas': 'Evidencia · nodos y aristas del recorrido, con su tipo y estado',
    'graph:inspector': 'Evidencia · metadatos técnicos, de negocio y operativos y procedencia del nodo seleccionado',
    'rec:values': 'Evidencia · columnas de la fila con su clasificación y su valor según el rol',
  },
};
