import { cellFacts } from '../../state/chapterFacts';
import { SILVER_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, SYNTHETIC_LIMIT, list, q, rowName, type ChapterModule, type Variant } from './common';

const NODE = { node: SILVER_NODE, direction: 'upstream', depth: 1, scope: 'node' } as const;
const MEDELLIN = { dataset: 'gold.ventas_ciudad', rowKey: 'Medellín', column: 'total_cop' } as const;
const TOTAL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;

export const CH7_VARIANTS: readonly Variant[] = [
  { id: 'duplicada', label: 'Incidente 4 · C01 repetido en CRM', scenario: 'I4', graph: NODE, record: { dataset: 'crm.clientes', ordinal: 1 }, cell: DEFAULT_CELL,
    note: 'La clave C01 aparece dos veces en la dimensión de clientes: el join empareja T001 con las dos filas y la multiplica. Bogotá se infla sin que ninguna transacción cambie.' },
  { id: 'recuperada', label: 'Recuperación · dimensionDedupe', scenario: 'I4R', graph: NODE, record: { dataset: 'crm.clientes', ordinal: 1 }, cell: DEFAULT_CELL,
    note: 'Se deduplica la dimensión antes del join: aparece una tabla nueva (dedup.clientes) y cada transacción vuelve a emparejar con una sola fila de cliente.' },
  { id: 'contradictoria', label: 'Variante contradictoria · la fila repetida cambia de ciudad', scenario: 'I4C', graph: NODE, record: { dataset: 'crm.clientes', ordinal: 1 }, cell: MEDELLIN,
    note: 'La fila repetida de C01 trae otra ciudad: T001 aporta a dos grupos a la vez. No hay recuperación posible sin decidir cuál de las dos filas manda.' },
];

const dup = cellFacts('I4', DEFAULT_CELL);
const rec = cellFacts('I4R', DEFAULT_CELL);
const con = cellFacts('I4C', MEDELLIN);
const conBogota = cellFacts('I4C', DEFAULT_CELL);
const totalDup = cellFacts('I4', TOTAL);
const totalRec = cellFacts('I4R', TOTAL);
const totalCon = cellFacts('I4C', TOTAL);
const multiple = dup.items.find((i) => i.multiplicity > 1);
const multipleRec = rec.items.find((i) => i.identity === multiple?.identity);
const items = (f: typeof dup) => list(f.items.map((i) => `${rowName(i.identity)} ${i.multiplicity > 1 ? `×${i.multiplicity} ` : ''}(${fmtInt(i.contribution)})`));

export const ch07: ChapterModule = {
  chapter: {
    id: 7, title: 'Joins y cardinalidad', experience: 'trace', opens: 'end',
    objective: 'Entender cómo un join puede multiplicar filas por su cardinalidad, distinguir contribuyentes distintos de aportes y comprobar la recuperación con dimensionDedupe.',
    guide: '¿Por qué Bogotá suma más cuando una clave se repite en la dimensión, si ninguna transacción cambió?',
    intro: 'Un join asocia cada fila de una tabla con las filas de otra que comparten una clave. La cardinalidad de esa relación decide cuántas filas salen: si cada transacción empareja con un solo cliente (muchos a uno), cada una aparece una vez; si la clave del cliente está repetida, la transacción empareja con dos filas y aparece dos veces. Las aristas de integración (integration) registran esa clave. En la vista de contribuciones hay dos números distintos: los contribuyentes distintos (filas de origen) y los aportes (cuántas veces aportan, contando la multiplicidad). Cuando difieren, algo se está contando más de una vez.',
    prerequisite: 'Capítulos 4 y 5: aristas de columna y contribuciones de una celda.',
    variants: CH7_VARIANTS,
    stages: ['contributions', 'graph'],
    terms: { core: ['integration-dependency', 'cardinality'], support: ['deduplication', 'record-lineage', 'data-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'recuperada') return `Con la dimensión deduplicada, Bogotá vuelve a valer ${fmtInt(rec.value ?? 0)}: ${plural(rec.distinct, 'contribuyente distinto', 'contribuyentes distintos')} y ${plural(rec.contributions, 'aporte', 'aportes')}, sin multiplicidades. El total vuelve a ${fmtInt(totalRec.value ?? 0)}. La corrección no tocó ninguna transacción: se hizo antes del join.`;
      if (variant.id === 'contradictoria') return `La fila repetida de C01 trae otra ciudad y ${rowName(multiple?.identity ?? 'T001')} aporta a dos grupos: Medellín vale ${fmtInt(con.value ?? 0)}, con ${items(con)}, y Bogotá ${fmtInt(conBogota.value ?? 0)}. El total (${fmtInt(totalCon.value ?? 0)}) supera al canónico (${fmtInt(totalRec.value ?? 0)}) y ninguna deduplicación mecánica lo arregla: hay que decidir cuál de las dos filas de cliente es la verdadera.`;
      return `Bogotá vale ${fmtInt(dup.value ?? 0)} con ${plural(dup.distinct, 'contribuyente distinto', 'contribuyentes distintos')} pero ${plural(dup.contributions, 'aporte', 'aportes')}: ${items(dup)}. La multiplicidad sale de la cardinalidad del join, no de las ventas. El total del indicador sube a ${fmtInt(totalDup.value ?? 0)}.`;
    },
    limitations: [
      'La multiplicidad se declara en el join del motor; el simulador no detecta cardinalidades en consultas arbitrarias.',
      'La recuperación con dimensionDedupe supone que las filas repetidas son idénticas; con la fila contradictoria no basta.',
      'Los contribuyentes distintos y los aportes se calculan sobre la ejecución en curso: otra versión de CRM puede dar otros números.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra la variante «C01 repetido» y la celda de Bogotá: compare contribuyentes distintos y aportes antes de leer la tabla.',
      'Pida predecir qué otra celda se infla y confirme con el total del indicador.',
      'Cambie a la recuperación: en el grafo aparece dedup.clientes entre raw.clientes y silver.ventas.',
      'Cierre con la contradictoria: elija la celda de Medellín y observe que T001 aporta a dos ciudades.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante «C01 repetido» en Contribuciones, celda de Bogotá, reproducción al final.', 'Prepare la pregunta: «¿qué cifra se movió sin que nadie tocara las ventas?»'],
    steps: [
      'Muestre el valor de Bogotá y pida estimarlo a mano con las ventas de la ciudad.',
      'Lea contribuyentes distintos frente a aportes y busque la fila con multiplicidad.',
      'Abra el grafo de Silver en profundidad 1 y localice la arista de integración con la clave de cliente.',
      'Cambie a la recuperación y compare el grafo y las cifras; termine con la variante contradictoria.',
    ],
    discuss: ['¿Dónde conviene detectar una clave duplicada: en la fuente, antes del join o en el indicador?', '¿Qué evidencia necesita un auditor para aceptar la cifra recuperada?'],
    pitfalls: ['Buscar el error en las transacciones, que no cambiaron.', 'Creer que deduplicar siempre arregla un join: depende de si las filas repetidas coinciden.'],
    assess: ['Explica la diferencia entre contribuyentes distintos y aportes.', 'Identifica la tabla que introduce la recuperación y por qué va antes del join.'],
  },
  questions: [
    q('q7-1', 7, 'En {{v:duplicada}} Bogotá se infla. ¿Cuántos contribuyentes distintos y cuántos aportes tiene, y por qué difieren?',
      'Distinguir contribuyentes distintos de aportes y relacionarlos con la cardinalidad.', 'Cuando una fila de origen empareja con varias filas de la dimensión, aporta varias veces.',
      'En {{v:duplicada}}: en Contribuciones, con la celda de Bogotá, lea la tabla y su multiplicidad.',
      `${plural(dup.distinct, 'contribuyente distinto', 'contribuyentes distintos')} y ${plural(dup.contributions, 'aporte', 'aportes')}: ${rowName(multiple?.identity ?? 'T001')} aporta ${multiple?.multiplicity ?? 2} veces porque la clave del cliente C01 está repetida en CRM. Por eso Bogotá suma ${fmtInt(dup.value ?? 0)} en lugar de ${fmtInt(rec.value ?? 0)}.`,
      'El join multiplicó la fila por la cardinalidad de la relación; la multiplicidad está declarada en la arista, y por eso la reconstrucción de la celda sigue siendo exacta aunque el valor sea incorrecto.',
      ['Buscar el error en el importe de la transacción.', 'Creer que una reconstrucción exacta prueba que el valor es correcto.'],
      ['contrib:list'], ['contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['porque la clave del cliente C01 está repetida en CRM']),
    q('q7-2', 7, 'En {{v:recuperada}}, ¿qué tabla nueva aparece antes del join y cuántas veces aporta ahora la transacción repetida a Bogotá?',
      'Leer en el grafo y en la tabla el efecto de la recuperación.', 'Una corrección aplicada antes del join cambia lo que cada fila aporta.',
      'En {{v:recuperada}}: en el grafo (Silver, profundidad 1) busque la tabla nueva y, en Contribuciones, la multiplicidad.',
      `Aparece dedup.clientes entre raw.clientes y silver.ventas. ${rowName(multiple?.identity ?? 'T001')} aporta ${multipleRec?.multiplicity ?? 1} vez y Bogotá vuelve a ${fmtInt(rec.value ?? 0)}.`,
      'Corregir antes del join evita que la fila se multiplique; corregir después (en Gold o en el indicador) taparía el síntoma sin quitar la causa.',
      ['Creer que la recuperación cambia las ventas.', 'Creer que la tabla nueva está después de Silver.'],
      ['graph:canvas', 'contrib:list'], ['graph:summary', 'graph:edge', 'contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${rowName(multiple?.identity ?? 'T001')} aporta ${multipleRec?.multiplicity ?? 1} vez`]),
    q('q7-3', 7, 'En {{v:contradictoria}}, ¿a cuántos grupos aporta la misma transacción y cuánto suma Medellín?',
      'Reconocer una multiplicidad que cruza grupos.', 'Si la fila repetida trae otra ciudad, la transacción cae en dos grupos a la vez.',
      'En {{v:contradictoria}}: en Contribuciones, lea la celda de Medellín y compárela con la de Bogotá.',
      `${rowName(multiple?.identity ?? 'T001')} aporta a ${plural(2, 'grupo', 'grupos')} (Bogotá y Medellín): Medellín suma ${fmtInt(con.value ?? 0)} con ${items(con)}, y Bogotá ${fmtInt(conBogota.value ?? 0)}. El total (${fmtInt(totalCon.value ?? 0)}) deja de coincidir con las ventas válidas únicas (${fmtInt(totalRec.value ?? 0)}).`,
      'La misma venta cuenta dos veces en dos ciudades distintas: no es un error de suma sino una clave que identifica dos hechos incompatibles.',
      ['Creer que dimensionDedupe lo arregla sin más.', 'Creer que Medellín solo tiene las ventas de Medellín.'],
      ['contrib:list'], ['contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['deja de coincidir con las ventas válidas únicas']),
  ],
  elementKeys: {},
};
