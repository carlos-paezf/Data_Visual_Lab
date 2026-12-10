import { exportFacts } from '../../state/chapterFacts';
import { EXPORT_NOTICE } from '../../state/lineageExport';
import { TOTAL_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, EXPORT_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const base = { graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, run: 'R5' } as const;

export const CH15_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · la integración con su evidencia', scenario: 'S0', ...base,
    note: 'La ejecución R5 integra ventas y clientes: sus eventos llevan entradas, salida y las facetas de columna de lo que produjo.' },
  { id: 'e6', label: 'E6 · la misma ejecución sin evidencia', scenario: 'E6', ...base,
    note: 'La ejecución existe pero perdió su evidencia: el evento lo declara en la faceta de la ejecución y las aristas de columna dejan de ser confirmadas.' },
];

const byId = (id: string): Variant => CH15_VARIANTS.find((v) => v.id === id)!;
const s0 = exportFacts(byId('s0'), 'R5');
const e6 = exportFacts(byId('e6'), 'R5');
const names = (xs: readonly { readonly name: string }[]) => list(xs.map((x) => x.name));
const end = s0.end!;
const docRow = end.outputs.map((o) => o.facets.sampleRow).find((r) => r !== undefined && 'documento' in r);

export const ch15: ChapterModule = {
  chapter: {
    id: 15, title: 'Linaje automatizado y estándares', experience: 'trace', opens: 'end',
    objective: 'Leer los eventos de una ejecución en un formato de intercambio: ejecución, proceso, entradas, salidas y facetas de columna.',
    guide: '¿Qué tendría que decir una ejecución para que otra herramienta reconstruyera su linaje sin conocer el simulador?',
    intro: `Cuando el linaje se captura de forma automática, cada ejecución emite eventos: uno al empezar y otro al terminar. Cada evento nombra la ejecución (run), el proceso (job), los datasets que leyó (entradas) y los que produjo (salidas); las salidas pueden llevar facetas, información adicional como, para cada columna, de qué columnas sale y con qué transformación. Un formato común hace que herramientas distintas intercambien linaje. Aquí se genera, desde las ejecuciones del motor, un JSON legible. ${EXPORT_NOTICE} Además, pasa por la misma redacción que el resto de las vistas: cambie de rol y compare la fila de muestra.`,
    prerequisite: 'Capítulos 4, 9 y 14: linaje de columna, ejecuciones y redacción por rol.',
    variants: CH15_VARIANTS,
    stages: ['export'],
    terms: { core: ['lineage-event', 'column-lineage-facet'], support: ['process-execution', 'column-lineage', 'data-masking'] },
    conclusion: ({ variant }) => {
      const m = variant.id === 'e6' ? e6 : s0;
      const ev = m.end!;
      return `La ejecución ${m.runId} (${ev.job.name}) emite ${plural(m.counts.events, 'evento', 'eventos')} (${m.events.map((e) => e.eventType).join(' y ')}); lee ${names(ev.inputs)} y produce ${names(ev.outputs)}. Sus facetas de columna recogen ${plural(m.counts.columnFields, 'arista', 'aristas')}${m.counts.declaredFields > 0 ? ` (${fmtInt(m.counts.declaredFields)} sin confirmar)` : ''} y la faceta de evidencia dice «${ev.run.facets.evidence.present ? 'con evidencia' : 'sin evidencia'}».`;
    },
    limitations: [
      EXPORT_NOTICE,
      'Los nombres y la estructura de los campos siguen la idea de OpenLineage (run, job, inputs, outputs, facetas) pero no su contrato: no hay esquema, versiones de especificación ni transporte.',
      'La fila de muestra es una extensión propia del simulador para mostrar la redacción; un evento real no lleva valores de datos.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra R5 y localice el run, el job, las entradas y la salida de cada evento.',
      'Busque la faceta de linaje de columna de la salida y lea una columna con sus columnas de entrada.',
      'Cambie a E6 y compare la faceta de evidencia de la ejecución.',
      'Cambie de rol y mire qué recibe «documento» en la fila de muestra.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante S0, ejecución R5, panel lateral abierto.', 'Pregunta de arranque: «si otra herramienta recibiera solo estos eventos, ¿qué sabría de lo que ocurrió?»'],
    steps: [
      'Pida identificar, en el evento de fin, la ejecución, el proceso, las entradas y las salidas.',
      'Pida leer la faceta de columnas de la salida y relacionarla con el explorador de columnas del capítulo 4.',
      'Pase a E6: qué cambia en el evento cuando la ejecución pierde su evidencia.',
      'Cambie de rol y compruebe que el JSON pasa por la misma redacción que la interfaz.',
    ],
    discuss: ['¿Qué ganaría y qué perdería su organización al adoptar un formato común de eventos?', '¿Qué información de un evento real no debería viajar entre herramientas?'],
    pitfalls: ['Creer que este JSON es válido para OpenLineage o que se puede enviar a un servidor de linaje.', 'Pensar que el evento contiene datos: solo contiene identificadores, esquemas y relaciones.'],
    assess: ['Nombra los elementos de un evento de linaje: run, job, entradas, salidas y facetas.', 'Explica por qué la exportación debe pasar por la misma redacción que la interfaz.'],
  },
  questions: [
    q('q15-1', 15, '¿Qué proceso ejecuta R5 y qué datasets lee y produce, según su evento de fin?',
      'Reconocer job, entradas y salidas en un evento.', 'El evento nombra el proceso y los datasets que tocó: es la unidad mínima de linaje de ejecución.',
      'En {{v:s0}}: lea el evento COMPLETE del JSON.',
      `Es el proceso ${end.job.name}: lee ${names(end.inputs)} y produce ${names(end.outputs)}.`,
      'Con eso otra herramienta puede dibujar la arista de ejecución sin conocer cómo funciona el proceso.',
      ['Confundir el proceso (job) con la ejecución (run).', 'Creer que el evento incluye las filas leídas.'],
      ['export:json'], ['export:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`produce ${names(end.outputs)}`]),
    q('q15-2', 15, 'Compare la faceta de evidencia de R5 en {{v:s0}} y en {{v:e6}}: ¿qué dice cada una y qué debería hacer un consumidor con las aristas de la ejecución de {{v:e6}}?',
      'Leer en el evento la situación de evidencia de la ejecución.', 'Un evento puede declarar que la ejecución no dejó evidencia: el consumidor no debe tratar sus aristas como confirmadas.',
      'En {{v:s0}} y en {{v:e6}}: compare la faceta de evidencia de la ejecución.',
      `En la primera la evidencia está ${s0.end!.run.facets.evidence.present ? 'presente' : 'ausente'} y en la segunda está ${e6.end!.run.facets.evidence.present ? 'presente' : 'ausente'}; en la segunda las aristas de columna sin confirmar son ${fmtInt(e6.counts.declaredFields)} (en la primera, ${fmtInt(s0.counts.declaredFields)}).`,
      'La exportación no maquilla la incertidumbre: lleva al evento lo que el linaje sabe y lo que no.',
      ['Creer que un evento siempre implica evidencia.', 'Creer que la pérdida de evidencia borra el evento.'],
      ['export:json'], ['export:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`en la segunda está ${e6.end!.run.facets.evidence.present ? 'presente' : 'ausente'}`]),
    q('q15-3', 15, 'En el JSON que ve el analista, ¿qué recibe la columna documento de la fila de muestra?',
      'Comprobar que la exportación pasa por la redacción del rol.', 'Un formato de intercambio es otra salida por la que el valor protegido podría escapar.',
      'En {{v:s0}} con el rol Analista: lea la fila de muestra de la salida.',
      `Recibe «${docRow?.documento ?? '—'}»: el JSON se genera con la misma redacción que las vistas, así que el valor no sale de ahí para quien no tiene permiso.`,
      'Quien exporta linaje debe asumir que el archivo viaja: se redacta antes de generarlo, no después.',
      ['Creer que la redacción es solo cosa de la interfaz.', 'Creer que el JSON es una vista distinta con otras reglas.'],
      ['export:json'], ['export:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`Recibe «${docRow?.documento ?? '—'}»`]),
  ],
  elementKeys: EXPORT_KEYS,
};
