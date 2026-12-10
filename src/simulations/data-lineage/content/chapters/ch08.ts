import { cellFacts, columnTrail } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { COUNT_COLUMN } from '../../state/model';
import { fmtInt, plural } from '../format';
import { COLUMN_KEYS, CONSTRUCTION_LIMIT, SYNTHETIC_LIMIT, list, q, rowName, type ChapterModule, type Variant } from './common';

const TOTAL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const COUNT = { dataset: 'gold.ventas_ciudad', column: COUNT_COLUMN } as const;
const CALI = { dataset: 'gold.ventas_ciudad', rowKey: 'Cali', column: 'total_cop' } as const;
const CALI_COUNT = { dataset: 'gold.ventas_ciudad', rowKey: 'Cali', column: COUNT_COLUMN } as const;
const BOGOTA_COUNT = { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: COUNT_COLUMN } as const;

export const CH8_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · el total de ventas y el número de ventas', scenario: 'S0', graph: NODE, record: { dataset: 'silver.ventas', ordinal: 1 }, cell: TOTAL, column: COUNT,
    note: 'El indicador total es la suma de las contribuciones de sus filas de origen (I1); el número de ventas cuenta filas. Dos agregados de la misma tabla que dependen de cosas distintas.' },
  { id: 'e8', label: 'E8 · error de captura: T007 = 550.000', scenario: 'E8', graph: NODE, record: { dataset: 'silver.ventas', ordinal: 1 }, cell: TOTAL, column: COUNT,
    note: 'Un solo importe cambia de valor: el total cambia porque depende del valor, el número de ventas no cambia porque depende solo de qué filas pertenecen al grupo.' },
];

const total = cellFacts('S0', TOTAL);
const totalE8 = cellFacts('E8', TOTAL);
const caliE8 = cellFacts('E8', CALI);
const caliCount = cellFacts('S0', CALI_COUNT);
const caliCountE8 = cellFacts('E8', CALI_COUNT);
const bogotaCount = cellFacts('S0', BOGOTA_COUNT);
const countTrail = columnTrail('S0', COUNT);
const countHops = countTrail.hops.filter((h) => h.depth === 1);
// Los papeles salen del motor: lo que transporta valor frente a lo que solo decide la pertenencia o controla (con el tipo de arista que el explorador muestra).
/** Cada columna de entrada con el tipo de arista que el explorador de columnas muestra (según el motor). */
const countInputs = list(countHops.map((h) => `${h.from} (${h.transformation}${h.bearsValue ? ', transporta valor' : ', no transporta valor'})`));
const names = (f: typeof total) => list(f.items.map((i) => `${rowName(i.identity)} (${fmtInt(i.contribution)})`));

export const ch08: ChapterModule = {
  chapter: {
    id: 8, title: 'Agregaciones e indicadores', experience: 'trace', opens: 'end',
    objective: 'Leer un indicador como la suma de las contribuciones de sus filas de origen y distinguir un agregado que depende del valor (suma) de uno que depende de la pertenencia (cuenta).',
    guide: '¿Qué cambia en el total de ventas y qué no cambia en el número de ventas cuando se corrige un importe?',
    intro: 'Una agregación resume muchas filas en una celda. Cada fila de origen aporta una contribución a la celda: en una suma, su importe; en una cuenta, la unidad. La suma de las contribuciones reconstruye la celda (reconstrucción exacta): si falta o sobra una fila, no coincide. Por eso un indicador no es un número suelto, sino el resultado de un conjunto de filas con sus aportes. Un agregado de suma depende del valor de cada fila; un agregado de cuenta (COUNT) depende solo de que la fila pertenezca al grupo. La vista de contribuciones explica la celda; el explorador de columnas, de qué columnas de Silver sale cada agregado.',
    prerequisite: 'Capítulos 5 y 6: contribuciones de una celda y dependencias que no aportan valor.',
    variants: CH8_VARIANTS,
    stages: ['contributions', 'columns'],
    terms: { core: ['contribution'], support: ['value-dependency', 'column-lineage', 'record-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'e8') return `Con T007 = 550.000, el total pasa de ${fmtInt(total.value ?? 0)} a ${fmtInt(totalE8.value ?? 0)}: sigue teniendo ${plural(totalE8.distinct, 'contribuyente distinto', 'contribuyentes distintos')}, pero el aporte de T007 cambió (Cali suma ${fmtInt(caliE8.value ?? 0)}). El número de ventas de Cali no cambia (${fmtInt(caliCount.value ?? 0)} antes y ${fmtInt(caliCountE8.value ?? 0)} después): depende de qué filas pertenecen al grupo, no de su importe.`;
      return `El total de ventas vale ${fmtInt(total.value ?? 0)} y es la suma exacta de ${plural(total.distinct, 'contribuyente distinto', 'contribuyentes distintos')}: ${names(total)}. El número de ventas de Bogotá (${fmtInt(bogotaCount.value ?? 0)}) depende de ${countInputs}: cuenta filas y no depende de ningún importe.`;
    },
    limitations: [
      'Solo hay dos agregados (suma y cuenta) sobre una sola tabla: el simulador no cubre promedios, máximos ni agregados no aditivos.',
      'La contribución de una fila a una cuenta es siempre una unidad; no hay una noción de «peso» de la fila.',
      'La reconstrucción exacta comprueba que los aportes suman el valor de la celda, no que la celda sea la cifra que el negocio espera.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra la variante S0 en Contribuciones con el total de ventas: lea los contribuyentes y la reconstrucción.',
      'Cambie la celda a «Gold · Bogotá · número de ventas»: ahora cada aporte es una unidad.',
      'En el explorador de columnas, abra n_ventas: lea el tipo de cada arista de entrada (txn y ciudad): ninguna viene de importe_cop.',
      'Cambie a E8 y compare: el total cambia, el número de ventas no.',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante S0 en Contribuciones con el total de ventas, reproducción al final.', 'Prepare la celda «Gold · Cali · número de ventas» para la comparación con E8.'],
    steps: [
      'Pregunte de qué filas sale el total y compruebe con la lista de contribuyentes.',
      'Cambie a la celda de número de ventas y compare lo que aporta cada fila.',
      'Abra n_ventas en el explorador de columnas y nombre de qué columna depende.',
      'Cambie a E8: ¿qué celdas cambian y cuáles no? Pida justificarlo con las dependencias.',
    ],
    discuss: ['¿Qué indicadores de su organización son cuentas y cuáles son sumas? ¿Qué cambia al corregir un dato?', '¿Cómo se debería comunicar a los consumidores un cambio que afecta solo a los agregados de suma?'],
    pitfalls: ['Creer que todo agregado cambia cuando cambia una fila de origen.', 'Creer que la reconstrucción exacta valida el indicador: solo valida su construcción.'],
    assess: ['Reconstruye un indicador con sus contribuciones.', 'Predice si un cambio de importe altera un agregado de suma o de cuenta.'],
  },
  questions: [
    q('q8-1', 8, '¿Cuántos contribuyentes distintos tiene el total de ventas y cuánto aporta cada uno?',
      'Leer un indicador como suma de contribuciones.', 'El indicador es la suma de lo que aporta cada fila de origen (invariante I1).',
      'En {{v:s0}}: en Contribuciones, con «Indicador · total de ventas», lea la lista de contribuyentes.',
      `${plural(total.distinct, 'contribuyente distinto', 'contribuyentes distintos')}: ${names(total)}; suman ${fmtInt(total.value ?? 0)}.`,
      'El total no es un número independiente: se reconstruye con exactitud de sus filas de origen. Eso es lo que permite auditarlo.',
      ['Creer que el indicador guarda un valor sin filas detrás.', 'Contar las filas rechazadas o duplicadas como contribuyentes.'],
      ['contrib:list'], ['contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['se reconstruye con exactitud de sus filas de origen']),
    q('q8-2', 8, 'Prediga: si se corrige el importe de una venta, ¿cambia el número de ventas de Bogotá? Compruébelo con las aristas de gold.ventas_ciudad.n_ventas, diga de qué columnas de Silver depende y qué tipo de arista es cada una.',
      'Distinguir un agregado de cuenta de uno de suma por sus columnas de entrada.', 'Una cuenta depende de qué filas pertenecen al grupo, no del valor de ninguna de sus columnas de importe.',
      'En {{v:s0}}: en el explorador de columnas, abra gold.ventas_ciudad.n_ventas y lea sus aristas de entrada.',
      `No cambia. Depende de ${countInputs}. No depende de importe_cop: corregir un importe cambia el total, no el número de ventas, que solo cambia si una fila entra o sale del grupo.`,
      'Las columnas de entrada responden a «qué filas cuentan» y «a qué grupo pertenecen»; ninguna lleva un valor monetario.',
      ['Creer que todo agregado de Gold depende de importe_cop.', 'Creer que la columna que decide el grupo aporta valor a la cuenta.'],
      ['columns:overview'], ['columns:roles', 'columns:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['cuenta las ventas']),
    q('q8-3', 8, 'En {{v:e8}} cambia el importe de una venta de Cali. ¿Qué cambia: el total de ventas o el número de ventas de Cali? Justifique.',
      'Predecir el efecto de un cambio de valor sobre agregados de suma y de cuenta.', 'Un cambio de valor mueve los agregados de suma y no mueve los de cuenta.',
      'En {{v:e8}}: en Contribuciones compare el total, la celda de Cali y el número de ventas de Cali.',
      `Cambia el total (de ${fmtInt(total.value ?? 0)} a ${fmtInt(totalE8.value ?? 0)}), porque el aporte de T007 depende del valor. El número de ventas de Cali sigue en ${fmtInt(caliCountE8.value ?? 0)}: depende de la pertenencia de la fila, no de su importe.`,
      'La contribución de una fila a una suma es su valor y a una cuenta es la unidad; por eso el mismo cambio afecta a un agregado y al otro no.',
      ['Creer que un error de captura cambia todo lo que depende de la fila.', 'Creer que el número de ventas cambia porque cambia el importe.'],
      ['contrib:list'], ['contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['depende de la pertenencia de la fila, no de su importe']),
  ],
  elementKeys: COLUMN_KEYS,
};
