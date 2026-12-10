import { runById, runRows } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, RUN_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;

export const CH9_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · ocho ejecuciones, una por proceso', scenario: 'S0', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, run: 'R5',
    note: 'Cada proceso se ejecuta una vez: lee versiones de datasets y produce otras. La ejecución es el eslabón que explica cada versión.' },
  { id: 'e7', label: 'E7 · reprocesamiento: dos ejecuciones por proceso', scenario: 'E7', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, run: 'R13',
    note: 'Tras un cambio en Ventas se vuelve a ejecutar el pipeline: el mismo proceso tiene dos ejecuciones, las versiones nuevas conviven con las viejas y la ingesta de CRM se omite porque su entrada no cambió.' },
  { id: 'e6', label: 'E6 · la integración pierde su evidencia', scenario: 'E6', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, run: 'R5',
    note: 'La ejecución existe y calculó igual, pero perdió su evidencia: sus aristas de ejecución siguen apareciendo, pero solo como declaradas, sin respaldo que las confirme.' },
];

const R5 = runById('S0', 'R5');
const R8 = runById('S0', 'R8');
const R13 = runById('E7', 'R13');
const R9 = runById('E7', 'R9');
const R5e6 = runById('E6', 'R5');
const e7Runs = runRows('E7');
const processesE7 = new Set(e7Runs.map((r) => r.process)).size;

export const ch09: ChapterModule = {
  chapter: {
    id: 9, title: 'Linaje de procesos y ejecuciones', experience: 'trace', opens: 'end',
    objective: 'Leer el linaje desde las ejecuciones: qué proceso corrió, qué versiones leyó y cuáles produjo, y qué evidencia dejó.',
    guide: '¿Qué ejecución produjo silver.ventas, qué versiones leyó y qué dejó registrado?',
    intro: 'Hasta aquí el grafo unía datos con datos. El linaje de procesos añade el eslabón intermedio: la ejecución (execution) de un proceso en un momento dado. Cada ejecución consume versiones de entrada y produce versiones de salida; esas versiones son nodos propios (ver:) y las aristas de ejecución las unen: «consumida» de la versión a la ejecución y «producida» de la ejecución a la versión. La ejecución también guarda su estado final y si dejó evidencia. Una versión nueva solo existe si el contenido cambió; si no cambió, la ejecución se omite y la versión anterior sigue siendo la vigente. Elija una ejecución en la línea de tiempo y siga sus aristas.',
    prerequisite: 'Capítulos 2 y 3: procedencia y grafo de tablas.',
    variants: CH9_VARIANTS,
    stages: ['runs'],
    terms: { core: ['process-execution'], support: ['dataset-version', 'provenance', 'data-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'e7') return `El reprocesamiento deja ${plural(e7Runs.length, 'ejecución', 'ejecuciones')} de ${plural(processesE7, 'proceso', 'procesos')}: la ejecución ${R13.runId} (${R13.process}) leyó ${list(R13.inputs)} y produjo ${list(R13.outputs)}, mientras que ${R9.runId} (${R9.process}) quedó ${R9.status}${R9.reason ? ` (${R9.reason})` : ''}. Las versiones nuevas conviven con las anteriores y cada una apunta a la ejecución que la produjo.`;
      if (variant.id === 'e6') return `La ejecución ${R5e6.runId} (${R5e6.process}) leyó ${list(R5e6.inputs)} y produjo ${list(R5e6.outputs)}, pero perdió su evidencia: sus 3 aristas de ejecución quedan solo declaradas, sin respaldo. Las demás ejecuciones siguen confirmadas; esta no debe presentarse como linaje confirmado.`;
      return `La ejecución ${R5.runId} (${R5.process}) leyó ${list(R5.inputs)} y produjo ${list(R5.outputs)}; quedó ${R5.status} y dejó evidencia. ${R8.runId} (${R8.process}) consumió ${list(R8.inputs)} y no produjo ninguna versión: aparece en el linaje solo por sus aristas de consumo.`;
    },
    limitations: [
      'Las ejecuciones son simuladas: sus instantes son milisegundos simulados, no tiempos de un planificador real.',
      'El linaje de procesos dice qué versiones leyó y produjo cada ejecución, no cómo se programó ni quién la lanzó.',
      'Una ejecución sin evidencia sigue existiendo en el registro (sus operaciones se conservan) pero sus aristas solo pueden declararse, no confirmarse.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra S0 con R5 seleccionada y lea sus aristas de ejecución: dos consumidas y una producida.',
      'Avance la reproducción desde el inicio y observe cómo pasan las ejecuciones de pendiente a terminada y aparecen sus aristas.',
      'Cambie a E7: dos ejecuciones por proceso; compare R13 con R5 y observe qué ejecución se omitió.',
      'Cambie a E6: las aristas de la ejecución de la integración aparecen como declaradas, no confirmadas, aunque su registro sigue ahí.',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante S0, línea de tiempo con R5 seleccionada, reproducción al final.', 'Prepare la pregunta: «¿qué ejecución produjo la versión que consume el tablero?»'],
    steps: [
      'Pregunte qué ejecución produjo Silver y pida leer, en la línea de tiempo, su proceso y sus versiones.',
      'Abra las aristas de ejecución de R5 y nombre qué versión es nodo y qué ejecución es nodo.',
      'Cambie a E7 y busque la ejecución omitida; pregunte por qué no produjo una versión nueva.',
      'Cierre con E6: qué se pierde cuando una ejecución no deja evidencia: sus aristas dejan de estar confirmadas.',
    ],
    discuss: ['¿Qué información de una ejecución necesita un auditor que no está en el dato final?', '¿Cómo se debería marcar en un catálogo una ejecución sin evidencia?'],
    pitfalls: ['Confundir la versión de un dataset con la ejecución que la produjo.', 'Creer que una ejecución omitida es un error: significa que su entrada no cambió.'],
    assess: ['Nombra la ejecución, el proceso y las versiones de entrada y de salida de una versión.', 'Explica por qué las aristas de una ejecución sin evidencia son declaradas y no confirmadas.'],
  },
  questions: [
    q('q9-1', 9, '¿Qué ejecución produjo silver.ventas, qué versiones leyó y qué aristas de ejecución quedan registradas?',
      'Leer una ejecución con sus versiones de entrada y de salida.', 'Cada ejecución consume versiones y produce versiones; esas relaciones son aristas de ejecución.',
      'En {{v:s0}}: en la línea de tiempo, elija la ejecución que produce silver.ventas y lea sus aristas.',
      `La ejecución ${R5.runId} (${R5.process}) leyó ${list(R5.inputs)} y produjo ${list(R5.outputs)}: ${R5.inputs.length} aristas «consumida» y ${R5.outputs.length} «producida».`,
      'La ejecución es el eslabón que ata una versión a las versiones exactas que leyó; sin ella, solo se sabría que Silver «viene de» tablas, no de qué versiones.',
      ['Responder con las tablas de origen sin la versión.', 'Creer que la ejecución es lo mismo que la versión que produce.'],
      ['runs:timeline', 'runs:edges'], ['runs:detail', 'runs:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${R5.inputs.length} aristas «consumida»`]),
    q('q9-2', 9, 'En {{v:e7}}, ¿qué estado tiene la ejecución de la ingesta de CRM y qué versión de raw.clientes lee la nueva integración?',
      'Leer qué ejecuciones se omiten y qué versiones sobreviven a un reprocesamiento.', 'Cada ejecución del escenario tiene un estado y lee versiones concretas.',
      'En {{v:e7}}: en la línea de tiempo, compare las ejecuciones de ingest-crm e integrate de la segunda ronda.',
      `${R9.runId} (${R9.process}) queda ${R9.status}${R9.reason ? ` (${R9.reason})` : ''}. La nueva integración ${R13.runId} lee ${list(R13.inputs)}: la versión de raw.clientes sigue siendo la anterior.`,
      'Omitir una ejecución no es un fallo: es la prueba de que no hubo cambio. El linaje lo registra para que la versión antigua siga explicándose.',
      ['Creer que una ejecución omitida falló.', 'Creer que todo reprocesamiento crea versiones nuevas de todos los datasets.'],
      ['runs:timeline'], ['runs:detail', 'runs:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['la versión de raw.clientes sigue siendo la anterior']),
    q('q9-3', 9, 'En {{v:e6}}, ¿qué ejecución perdió su evidencia y con qué estado aparecen sus aristas de ejecución?',
      'Reconocer qué estado tienen las aristas de una ejecución sin evidencia.', 'Sin evidencia vigente, las aristas de la ejecución solo pueden declararse, aunque su registro se conserve.',
      'En {{v:e6}}: seleccione la ejecución de la integración y lea sus aristas de ejecución.',
      `${R5e6.runId} (${R5e6.process}): sus ${plural(R5e6.inputs.length + R5e6.outputs.length, 'arista', 'aristas')} de ejecución aparecen como declaradas, no confirmadas, aunque sus operaciones siguen registradas; las demás ejecuciones conservan las suyas confirmadas.`,
      'Declarar es más honesto que confirmar sin respaldo: el linaje confirma solo lo que una ejecución con evidencia emitió.',
      ['Creer que la ejecución no ocurrió.', 'Creer que el catálogo puede presentar como confirmadas aristas que solo están declaradas.'],
      ['runs:timeline', 'runs:edges'], ['runs:detail', 'runs:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['declaradas, no confirmadas']),
  ],
  elementKeys: RUN_KEYS,
};
