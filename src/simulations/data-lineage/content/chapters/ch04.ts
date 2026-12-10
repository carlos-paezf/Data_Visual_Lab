import { columnTrail, datasetColumns } from '../../state/chapterFacts';
import { SILVER_NODE } from '../../state/facts';
import { plural } from '../format';
import { COLUMN_KEYS, CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const SILVER_COL = { dataset: 'silver.ventas', column: 'cliente_id' } as const;
const GOLD_COL = { dataset: 'gold.ventas_ciudad', column: 'total_cop' } as const;
const NODE = { node: SILVER_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;

export const CH4_VARIANTS: readonly Variant[] = [
  { id: 'silver', label: 'Silver · renombre y cálculo', scenario: 'S0', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, column: SILVER_COL,
    note: 'Silver es la tabla donde las columnas cambian de forma: una se renombra, otra se calcula, la clave de cliente aparece también como clave de integración y el resto se copia.' },
  { id: 'gold', label: 'Gold · agregado', scenario: 'S0', graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL, column: GOLD_COL,
    note: 'La columna total_cop de Gold resume muchas filas: recibe un agregado de los importes y una clave de grupo que decide en qué fila cae cada venta. Seguirla hasta las fuentes muestra qué columnas importan de verdad.' },
];

const silver = datasetColumns('S0', 'silver.ventas');
const into = (column: string) => silver.find((c) => c.column === column)?.incoming ?? [];
const renamed = silver.flatMap((c) => c.incoming.filter((e) => e.role === 'rename').map((e) => ({ column: c.column, from: e.from })));
const computed = silver.flatMap((c) => c.incoming.filter((e) => e.role === 'compute').map((e) => ({ column: c.column, from: e.from })));
const copies = silver.filter((c) => c.incoming.length > 0 && c.incoming.every((e) => e.role === 'copy')).map((c) => c.column);
const idEdges = into('cliente_id');
const idKeys = idEdges.filter((e) => e.kind === 'integration');
const idCarry = idEdges.filter((e) => e.bearsValue);
const idOrigins = [...new Set(idEdges.map((e) => e.from))];
const goldTrail = columnTrail('S0', GOLD_COL);
const groupKeys = goldTrail.hops.filter((h) => h.role === 'group-key').map((h) => h.from);
const renameText = list(renamed.map((r) => `${r.column} se obtiene por renombre de ${r.from}`));
const computeText = list(computed.map((r) => `${r.column} se calcula a partir de ${r.from}`));

export const ch04: ChapterModule = {
  chapter: {
    id: 4, title: 'Linaje de columnas', experience: 'trace', opens: 'end',
    objective: 'Seguir una columna hasta las columnas de las que sale e identificar la transformación de cada arista: copia, renombre, cálculo, clave, filtro o agregado.',
    guide: '¿De qué columnas sale cada columna de Silver y cuáles de esas aristas transportan valor?',
    intro: 'El linaje de columna (column-level lineage) baja un nivel respecto del de tablas: cada arista une una columna de entrada con una de salida y dice qué hace el proceso entre ambas. Las aristas de valor (value) llevan el valor de la entrada a la salida y tienen cuatro papeles: copia (el mismo valor), renombre (el mismo valor con otro nombre), cálculo (un valor nuevo derivado de otro) y agregado (un valor que resume muchas filas). Las demás aristas no transportan valor: la clave de integración asocia filas, el filtro decide qué filas pertenecen. Elija una columna y lea de dónde sale; la tabla muestra también la columna de entrada y el estado de cada arista.',
    prerequisite: 'Capítulo 3: grafo de tablas y estado de confirmación de las aristas.',
    variants: CH4_VARIANTS,
    stages: ['columns'],
    terms: { core: ['column-lineage', 'value-dependency'], support: ['lineage-graph', 'lineage-confidence', 'data-lineage'] },
    conclusion: () => `En silver.ventas, ${plural(copies.length, 'columna es una copia directa', 'columnas son copias directas')} de ${silver.length} (${list(copies)}); ${renameText}; ${computeText}. La columna cliente_id recibe además ${plural(idKeys.length, 'arista de clave', 'aristas de clave')} (${list(idKeys.map((e) => e.from))}) que asocian filas pero no aportan valor: solo ${plural(idCarry.length, 'arista', 'aristas')} de las ${idEdges.length} que llegan a ella transporta valor. Siguiendo total_cop de Gold hacia las fuentes, el recorrido termina en ${list(goldTrail.upEnds)}.`,
    limitations: [
      'El linaje de columna dice de qué columnas sale otra y con qué papel, pero no la expresión que las combina: una arista de cálculo no revela la fórmula.',
      'Una columna sin aristas de entrada es una columna de origen del escenario; que no tenga linaje no significa que no tenga procedencia fuera del pipeline.',
      'Las aristas de columna se emiten operación por operación, igual que las de tabla: antes de que la operación se ejecute, la columna no tiene entradas visibles.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece con la variante Silver y pida predecir, sin mirar, qué columnas se copian y cuáles cambian.',
      'Seleccione cliente_id: recibe un renombre y dos claves de integración desde columnas distintas; pregunte cuál de las tres transporta valor.',
      'Cambie a la variante Gold y siga total_cop hacia las fuentes; observe que ciudad llega como clave de grupo, no como valor.',
      'Retroceda la reproducción: antes de la proyección, las columnas de Silver no tienen entradas.',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante Silver con la reproducción al final.', 'Deje abierta la tabla «Cómo se obtiene cada columna» y la columna cliente_id seleccionada.'],
    steps: [
      'Pida al grupo clasificar a mano las siete columnas de Silver antes de abrir la tabla: copia, renombre o cálculo.',
      'Abra la tabla y compare; detenga la discusión en cliente_id, que recibe tres aristas.',
      'Pregunte qué diferencia hay entre «de dónde sale el valor» y «qué columna se usó para unir filas».',
      'Cambie a la variante Gold y recorra total_cop hacia las fuentes; cierre pidiendo nombrar las columnas de origen.',
    ],
    discuss: ['¿Qué riesgo tiene tratar una clave de integración como si aportara valor?', '¿Qué cambia para un consumidor si una columna se renombra pero no se calcula de otra forma?'],
    pitfalls: ['Creer que un renombre crea un dato nuevo.', 'Creer que toda arista de columna transporta valor: las claves y los filtros no lo hacen.'],
    assess: ['Clasifica correctamente una columna de Silver en copia, renombre o cálculo.', 'Distingue, en una columna con varias aristas, la que transporta valor.'],
  },
  questions: [
    q('q4-1', 4, 'Prediga, antes de abrir el detalle, qué columnas de silver.ventas conservan el valor de su entrada y cuáles lo producen nuevo; luego compruébelo y diga qué columna sale por renombre y cuál por cálculo, y de qué columna sale cada una.',
      'Distinguir la transformación que expresa cada arista de columna.', 'Cada arista de columna lleva su papel: la copia conserva el valor, el renombre cambia solo el nombre y el cálculo produce un valor nuevo.',
      'En {{v:silver}}: en la tabla «Cómo se obtiene cada columna de silver.ventas», compare la columna de entrada con la de salida.',
      `${renameText}; ${computeText}.`,
      'En el renombre cambia el nombre y en el cálculo cambia el valor: ambas son aristas de valor, pero el linaje las distingue para que un cambio de nombre no se confunda con un cambio de significado.',
      ['Creer que un renombre crea un dato nuevo.', 'Creer que todas las columnas de Silver son copias.'],
      ['columns:overview'], ['columns:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['renombra una', 'calcula el mes']),
    q('q4-2', 4, 'Compare las aristas que llegan a silver.ventas.cliente_id: ¿cuántas hay, cuántas transportan el valor de su entrada y en qué se distinguen las demás de ellas?',
      'Separar las aristas que transportan valor de las que no.', 'Una arista de columna puede transportar el valor de su entrada o solo relacionar filas sin aportarlo; la tabla de transformaciones indica cuál es cuál.',
      'En {{v:silver}}: seleccione cliente_id y cuente sus filas en la tabla de transformaciones.',
      `${plural(idEdges.length, 'arista', 'aristas')} desde ${plural(idOrigins.length, 'columna', 'columnas')} (${list(idOrigins)}); solo ${plural(idCarry.length, 'transporta valor', 'transportan valor')} (${list(idCarry.map((e) => e.transformation))}). Las otras ${idKeys.length} no transportan valor: relacionan cada transacción con su cliente, pero su valor no pasa a la columna.`,
      'La misma columna puede ser a la vez el valor que viaja y la clave que une; el linaje de columna las separa en aristas distintas con papeles distintos.',
      ['Creer que cada arista de columna significa «de aquí sale el valor».', 'Contar las columnas de origen en lugar de las aristas.'],
      ['columns:overview'], ['columns:roles', 'columns:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['por la clave de cliente']),
    q('q4-3', 4, 'Siguiendo gold.ventas_ciudad.total_cop hacia las fuentes, ¿en qué columnas de origen termina el recorrido y cuál de ellas no aporta su valor a la suma? Justifique cómo lo comprobó.',
      'Leer un recorrido ascendente de columna y reconocer lo que no aporta valor.', 'Un agregado recibe el valor de una columna y otra columna que solo decide en qué fila cae cada venta.',
      'En {{v:gold}}: lea el recorrido «Hacia las fuentes desde total_cop» hasta su último salto.',
      `Termina en ${list(goldTrail.upEnds)}. ${list(groupKeys)} no aporta su valor a la suma: decide en qué fila de Gold cae cada venta.`,
      'El recorrido llega a dos columnas de fuentes distintas: una aporta el importe y la otra solo decide el grupo. Quien cambie cualquiera de las dos afecta a la cifra, por razones diferentes.',
      ['Creer que el recorrido termina en Silver.', 'Creer que toda columna de origen aporta su valor a la suma.'],
      ['columns:chain'], ['columns:summary', 'columns:roles', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['decide en qué fila de Gold cae cada venta']),
  ],
  elementKeys: COLUMN_KEYS,
};
