import { datasetColumns, tableDeps } from '../../state/chapterFacts';
import { plural } from '../format';
import { COLUMN_KEYS, CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const VAL = 'tbl:val.transacciones';
const COL = { dataset: 'val.transacciones', column: 'importe_cop' } as const;
const NODE = { node: VAL, direction: 'upstream', depth: 1, scope: 'node' } as const;

export const CH6_VARIANTS: readonly Variant[] = [
  { id: 'validacion', label: 'S0 · val.transacciones: una regla y una columna', scenario: 'S0', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, column: COL,
    note: 'El mismo nodo recibe aristas de varios tipos: una de control (la regla), una de valor (la copia de importe_cop) y una de filtro (importe_cop como predicado). Sirve para separar lo que aporta valor de lo que solo decide.' },
  { id: 'e4', label: 'E4 · la regla pasa a ≥ 60.000 (versión 2)', scenario: 'E4', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, column: COL,
    note: 'Cambiar una regla de control no cambia ninguna arista de valor, pero cambia qué filas pasan: el grafo conserva las dos versiones de la regla porque ambas controlaron una versión de la tabla.' },
];

const val = datasetColumns('S0', 'val.transacciones').find((c) => c.column === 'importe_cop')?.incoming ?? [];
const valCarry = val.filter((e) => e.bearsValue);
const valFilter = val.filter((e) => e.kind === 'filter');
const deps = tableDeps('S0', 'val.transacciones');
const control = deps.filter((d) => d.kind === 'control');
const depsE4 = tableDeps('E4', 'val.transacciones');
const controlE4 = depsE4.filter((d) => d.kind === 'control');

export const ch06: ChapterModule = {
  chapter: {
    id: 6, title: 'Transformaciones y dependencias', experience: 'trace', opens: 'end',
    objective: 'Distinguir las dependencias que aportan valor de las que solo deciden qué pasa: la regla es control y la columna evaluada es filtro.',
    guide: '¿Qué hace la regla importe-positivo con val.transacciones y por qué no aporta ningún valor?',
    intro: 'Una tabla puede depender de otra por razones distintas. Una dependencia de valor (value) lleva el valor de una columna a otra. Una de control (control) viene de una regla: decide qué filas pasan, pero no aporta ningún valor a las que pasan. Una de filtro (filter) viene de la columna que la regla evalúa: determina si una fila pertenece al resultado. La misma columna importe_cop llega a la validación por dos aristas distintas: una de valor (su copia) y una de filtro (su uso como predicado). Seleccione la columna y lea el papel de cada arista; en el grafo, la leyenda lista los tipos de arista presentes.',
    prerequisite: 'Capítulos 3 y 4: aristas de tabla y de columna.',
    variants: CH6_VARIANTS,
    stages: ['graph', 'columns'],
    terms: { core: ['control-dependency', 'filter-dependency'], support: ['value-dependency', 'column-lineage', 'data-lineage'] },
    conclusion: ({ variant }) => {
      const c = variant.id === 'e4' ? controlE4 : control;
      return `A val.transacciones llegan ${plural(variant.id === 'e4' ? depsE4.length : deps.length, 'arista de tabla', 'aristas de tabla')}; ${plural(c.length, 'es de control', 'son de control')} (${list(c.map((d) => d.from))}) y ${c.length === 1 ? 'no aporta' : 'no aportan'} ningún valor: decide${c.length === 1 ? '' : 'n'} qué filas pasan. La columna importe_cop llega por ${plural(val.length, 'arista', 'aristas')}: ${plural(valCarry.length, 'de valor (la copia)', 'de valor (copias)')} y ${plural(valFilter.length, 'de filtro (el predicado)', 'de filtro (predicados)')}. El filtro decide la pertenencia de cada fila; tampoco transporta su valor.`;
    },
    limitations: [
      'El control se modela como una arista de la regla hacia la tabla: no dice qué condición evalúa ni qué filas apartó (eso lo cuenta la evidencia de registro, capítulo 5).',
      'La separación entre control y filtro es de este simulador: otras herramientas de linaje las llaman dependencias de control o de filtro con otros nombres.',
      'Las versiones de una regla son nodos distintos: el grafo muestra todas las que intervinieron en alguna versión de la tabla.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra la variante S0: en el grafo (profundidad 1) están la regla y raw.transacciones; en el explorador de columnas, importe_cop de val.transacciones.',
      'Pida clasificar cada arista: ¿aporta valor? ¿decide qué filas pasan? ¿cuál de las dos cosas?',
      'Compare la leyenda con las aristas visibles: control, filtro y valor tienen trazos y nombres distintos.',
      'Cambie a E4: la regla tiene ahora dos versiones; ninguna arista de valor cambió, pero sí qué filas pasan.',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante S0 con el grafo en val.transacciones, profundidad 1.', 'Tenga preparada la pestaña del explorador de columnas con importe_cop.'],
    steps: [
      'Pregunte qué pasaría con una fila si se apagara la regla y qué pasaría con su importe.',
      'Abra el grafo y nombre cada arista que llega a val.transacciones; use la leyenda.',
      'En el explorador, lea las dos aristas de importe_cop: copia y predicado.',
      'Cambie a E4 y observe que el grafo conserva las dos versiones de la regla.',
    ],
    discuss: ['¿Quién debe aprobar un cambio de regla, si no cambia ningún valor pero sí qué filas pasan?', '¿Qué dependencia de control convendría documentar aunque no aporte valor?'],
    pitfalls: ['Creer que la regla «produce» el valor de salida.', 'Creer que «filtro» y «control» son sinónimos: uno nace de la regla y el otro de la columna que evalúa.'],
    assess: ['Dice cuáles de las aristas que llegan a una tabla aportan valor.', 'Explica por qué un cambio de regla no aparece como cambio de valor.'],
  },
  questions: [
    q('q6-1', 6, 'Prediga qué pasaría con las filas de val.transacciones si se apagara la regla importe-positivo: ¿cambiarían los importes de las que pasan, o solo cuáles pasan? Compruébelo leyendo qué arista aporta el valor y qué papel cumple cada una de las otras.',
      'Separar valor, control y filtro en un mismo nodo.', 'Una dependencia puede aportar valor, decidir qué filas pasan o decidir su pertenencia.',
      'En {{v:validacion}}: en el grafo, lea las aristas que llegan a val.transacciones y, en el explorador de columnas, las de importe_cop.',
      `El valor lo aporta la copia de importe_cop. La regla (${list(control.map((d) => d.from))}) es una arista de control: decide qué filas pasan, pero no aporta ningún valor. Además importe_cop actúa como predicado (filtro): decide la pertenencia de la fila sin transportar su valor.`,
      'Quitar la regla no cambiaría los importes de las filas que pasan, pero sí cuáles pasan: el control y el filtro afectan al conjunto de filas, el valor afecta al contenido.',
      ['Creer que la regla es una entrada de valor.', 'Creer que el predicado y la copia son la misma arista.'],
      ['graph:canvas', 'columns:overview'], ['columns:roles', 'columns:summary', 'graph:edge', 'graph:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['no aporta valor alguno']),
    q('q6-2', 6, 'Compare las aristas que llegan a val.transacciones.importe_cop: ¿cuántas transportan valor y cuántas no? ¿En qué se distingue la pregunta que responde la copia de la que responde el predicado?',
      'Contar dependencias que aportan valor.', 'Solo las aristas de tipo valor llevan el valor de la entrada a la salida.',
      'En {{v:validacion}}: en el explorador de columnas, seleccione importe_cop de val.transacciones y cuente las filas de la tabla.',
      `${plural(valCarry.length, 'transporta valor', 'transportan valor')} de ${val.length} (${list(valCarry.map((e) => e.transformation))}); ${plural(val.length - valCarry.length, 'no lo transporta', 'no lo transportan')} (${list(val.filter((e) => !e.bearsValue).map((e) => e.transformation))}).`,
      'El predicado sale de la misma columna que la copia, pero responde a otra pregunta: no «qué valor», sino «si la fila pertenece».',
      ['Contar las columnas de origen en lugar de las aristas.', 'Suponer que toda arista que sale de una columna lleva su valor.'],
      ['columns:overview'], ['columns:roles', 'columns:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['no aporta valor alguno']),
    q('q6-3', 6, 'En {{v:e4}}, ¿cuántas aristas de control llegan a val.transacciones y de qué versiones de la regla?',
      'Leer las versiones de una regla en el grafo.', 'Cada versión de la regla que controló una versión de la tabla es un nodo propio.',
      'En {{v:e4}}: en el grafo (profundidad 1) lea los nodos de regla que llegan a val.transacciones.',
      `${plural(controlE4.length, 'arista de control', 'aristas de control')}: ${list(controlE4.map((d) => d.from))}. Cada versión controló una versión distinta de val.transacciones; ninguna aporta valor.`,
      'Un cambio de regla no sustituye a la anterior en el linaje: ambas versiones siguen explicando las versiones de la tabla que controlaron.',
      ['Creer que el grafo solo muestra la regla vigente.', 'Creer que la versión 2 de la regla cambia el valor de las filas.'],
      ['graph:canvas'], ['graph:summary', 'graph:edge', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['Cada versión controló una versión distinta de val.transacciones']),
  ],
  elementKeys: COLUMN_KEYS,
};
