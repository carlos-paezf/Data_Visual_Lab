import { INCIDENTS, INCOMPATIBLE_PAIRS, E2_CHANGE } from '../../domain';
import { HYPOTHESIS_PRESETS, LAB_CASES, PREDICTION_LABEL, labTruth, runHypothesis } from '../../state/lab';
import { TOTAL_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_COLUMN, DEFAULT_RECORD, DEFAULT_RUN, LAB_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;

/**
 * Un caso por configuración. Las etiquetas y las notas son neutras: ni el rótulo ni ningún atributo dice qué incidentes contiene un caso. Los casos
 * de dos incidentes (1 + 4, 5 + 9) no están entre los ocho pares incompatibles (`comboProblem` lo comprueba en las pruebas).
 */
export const CH16_VARIANTS: readonly Variant[] = LAB_CASES.map((c) => ({
  id: c.id, label: `Caso ${c.letter}`, scenario: c.key, graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, column: DEFAULT_COLUMN, run: DEFAULT_RUN, analysis: { change: E2_CHANGE, reference: 'clean' as const },
  note: 'Un caso del laboratorio: investíguelo con las vistas del grafo, las columnas, el registro, el impacto y la causa raíz, y envíe su diagnóstico.',
}));

const incident = (id: number) => INCIDENTS.find((i) => i.id === id)!;
const caseA = LAB_CASES[0];
const truthA = labTruth(caseA.key);
const pair = INCOMPATIBLE_PAIRS.find((p) => p.ids[0] === 11 && p.ids[1] === 12)!;
const borrar = runHypothesis('borrar', 'changes');
const borrarPreset = HYPOTHESIS_PRESETS.find((p) => p.id === 'borrar')!;

export const ch16: ChapterModule = {
  chapter: {
    id: 16, title: 'Laboratorio experimental', experience: 'trace', opens: 'end', variantNoun: 'Caso',
    objective: 'Diagnosticar un caso desconocido con las vistas del linaje y contrastar una predicción con un oráculo independiente.',
    guide: '¿Qué incidentes explican lo que muestran el grafo, las columnas, el impacto y la causa raíz de este caso?',
    intro: 'Cada caso es una ejecución del motor con uno o dos incidentes del catálogo activos, sin decir cuáles. Elija un caso, investíguelo con las vistas que ya conoce (grafo, columnas, registro, impacto, causa raíz) y marque en el diagnóstico los incidentes que cree activos. La evaluación es determinista: se compara su selección con el conjunto exacto de incidentes del caso, y solo al enviar se muestra la corrección. Algunos incidentes no se pueden combinar porque sus efectos se anulan o se enmascaran, y el formulario no deja marcarlos juntos. Además, un experimento de predicción reejecuta el motor con un cambio y lo contrasta con un oráculo independiente.',
    prerequisite: 'Capítulos 1 a 15: el grafo, las columnas, las ejecuciones, el impacto, la causa raíz y el linaje incompleto.',
    variants: CH16_VARIANTS,
    stages: ['lab', 'graph', 'columns', 'records', 'impact', 'rootcause'],
    terms: { core: ['incident-diagnosis'], support: ['root-cause-analysis', 'impact-analysis', 'incomplete-lineage'] },
    conclusion: () => 'La corrección aparece solo al enviar el diagnóstico: hasta entonces, ni el rótulo del caso ni la interfaz dicen qué incidentes contiene. Si se equivoca, revise la evidencia de cada vista y pruebe otro diagnóstico.',
    limitations: [
      'Los casos son configuraciones del motor sobre datos sintéticos: cada incidente se activa por construcción, no se descubre en un sistema real.',
      'El laboratorio de predicción usa datos escalados de semilla fija y cotas provisionales: no es una medición de rendimiento ni de capacidad.',
      'La evaluación compara conjuntos de incidentes: no valora la calidad del razonamiento que condujo al diagnóstico.',
      'La letra de cada caso es fija (A, B, C…): quien repita el laboratorio, o un grupo que haya visto el caso de otro, puede reconocerlo por la letra; para evaluar, asigne casos distintos a cada grupo o cambie el orden entre convocatorias.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Elija un caso y empiece por el grafo: ¿hay aristas sin confirmar o ejecuciones fallidas?',
      'Compare el impacto potencial con el efectivo y la causa raíz con la referencia limpia.',
      'Marque los incidentes que explican todo lo que ve y compruebe que el formulario no deja combinar los incompatibles.',
      'Pruebe el experimento de predicción antes de ver el resultado.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Cualquier caso con el panel lateral abierto.', 'Pregunta de arranque: «¿qué síntoma delataría que algo falla en este linaje?»'],
    steps: [
      'Asigne un caso distinto a cada grupo (la letra no revela el incidente).',
      'Pida investigar con al menos tres vistas y anotar la evidencia que sostiene cada incidente marcado.',
      'Pida enviar el diagnóstico y comparar con la corrección: aciertos, faltas y sobras.',
      'Cierre con el experimento de predicción: pida predecir antes de comprobar y explicar la diferencia con el oráculo.',
    ],
    discuss: ['¿Qué síntoma hizo dudar entre dos incidentes y qué lo resolvió?', '¿Por qué el formulario no deja combinar algunos pares de incidentes?'],
    pitfalls: ['Marcar incidentes por tanteo: el diagnóstico debe apoyarse en evidencia de una vista.', 'Asumir un solo incidente: dos casos tienen dos.'],
    assess: ['Justifica cada incidente diagnosticado con la evidencia de una vista.', 'Explica por qué dos incidentes concretos no se pueden combinar.'],
  },
  questions: [
    q('q16-1', 16, `En {{v:${caseA.id}}}, ¿qué incidente hay activo? Justifique con la evidencia de al menos dos vistas.`,
      'Diagnosticar un caso a partir de la evidencia de las vistas.', 'Un caso no dice qué contiene: se deduce de lo que el motor muestra.',
      `Abra {{v:${caseA.id}}}, investigue con el grafo, las columnas y la causa raíz, y envíe su diagnóstico.`,
      `${list(truthA.map((id) => `Incidente ${id} · ${incident(id).title}`))}. ${incident(truthA[0]).cause}`,
      'Cada incidente deja una firma observable en el linaje; el diagnóstico es leerla, no adivinarla.',
      ['Marcar varios incidentes por si acaso.', 'Diagnosticar por el síntoma sin comprobar la causa.'],
      ['lab:case', 'lab:choices'], ['lab:result', 'lab:experiment', 'narrative:result', 'narrative:explanation', 'history:results'],
      [incident(truthA[0]).cause]),
    q('q16-2', 16, '¿Se pueden marcar a la vez los incidentes 11 y 12 en el diagnóstico? ¿Por qué?',
      'Reconocer que algunos incidentes no se pueden combinar.', 'Dos incidentes pueden anularse o enmascararse: un caso con ambos no tendría una sola lectura.',
      'Marque el incidente 11 en el formulario y observe el 12.',
      `No: ${pair.reason}.`,
      `El catálogo declara ${plural(INCOMPATIBLE_PAIRS.length, 'par incompatible', 'pares incompatibles')}: el laboratorio no genera casos con ellos ni deja diagnosticarlos juntos.`,
      ['Creer que todos los incidentes se combinan.', 'Creer que el formulario solo avisa y deja marcar.'],
      ['lab:choices'], ['lab:result', 'lab:experiment', 'narrative:result', 'narrative:explanation', 'history:results'],
      [pair.reason]),
    q('q16-3', 16, 'En el experimento de predicción, elija el cambio «se elimina la primera venta» y decida usted, antes de comprobar, si el total cambia. Después compare su predicción con el oráculo y con el motor: ¿coinciden? ¿Qué diría una divergencia entre ellos?',
      'Contrastar una predicción propia con un oráculo independiente.', 'El oráculo recalcula desde los datos sin usar el linaje: es la verdad con la que se compara el motor.',
      'En el experimento elija el cambio «se elimina la primera venta», escoja su predicción y pulse Comprobar.',
      `${borrarPreset.label} El oráculo dice que ${PREDICTION_LABEL[borrar.oracle ?? ''] ?? '—'} y el motor que ${PREDICTION_LABEL[borrar.engine ?? ''] ?? '—'} (${borrar.agree ? 'coinciden' : 'divergen'}); el impacto potencial alcanza ${fmtInt(borrar.potential ?? 0)} nodos y el efectivo, ${fmtInt(borrar.effective ?? 0)}. Una divergencia entre motor y oráculo indicaría un fallo del motor, no un linaje incompleto.`,
      'El oráculo y el motor responden a la misma pregunta con métodos distintos: si divergen, hay un fallo del motor. El linaje incompleto es otra cosa y se ve en los falsos negativos del impacto (cambia algo que el potencial no alcanzó).',
      ['Confundir lo que el linaje alcanza con lo que cambia.', 'Creer que una divergencia entre motor y oráculo indica un linaje incompleto.'],
      ['lab:experiment'], ['lab:result', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`el efectivo, ${fmtInt(borrar.effective ?? 0)}`]),
  ],
  elementKeys: LAB_KEYS,
};
