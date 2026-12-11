import { cellFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { traceRunFor } from '../../state/runs';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, SYNTHETIC_LIMIT, list, q, rowName, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;

export const CH5_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · la celda de Bogotá y las filas de origen', scenario: 'S0', graph: NODE, cell: DEFAULT_CELL, record: { dataset: 'ventas.transacciones', ordinal: 4 },
    note: 'Una celda de Gold se explica con las filas de origen que la forman; las filas rechazadas y duplicadas que la rodean no la forman y se muestran aparte como evidencia.' },
  { id: 'e3', label: 'E3 · se elimina T003', scenario: 'E3', graph: NODE, cell: DEFAULT_CELL, record: { dataset: 'ventas.transacciones', ordinal: 1 },
    note: 'Si desaparece una fila de origen, pierden exactamente su aporte las celdas que la contenían (la de su ciudad y el total que las suma); las celdas que no la contenían no cambian: la contribución es específica de cada fila.' },
];

const bogota = cellFacts('S0', DEFAULT_CELL);
const bogotaE3 = cellFacts('E3', DEFAULT_CELL);
const TOTAL_CELL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const total = cellFacts('S0', TOTAL_CELL);
/** El total de E3 sale de la ejecución E3 (no de S0): sin T003 su valor y sus contribuyentes son otros. */
const totalE3 = cellFacts('E3', TOTAL_CELL);
const contributors = (f: typeof bogota) => list(f.items.map((i) => `${rowName(i.identity)} (${fmtInt(i.contribution)})`));
const relatedText = (f: typeof bogota) => list(f.related.map((r) => `${r.identity}: ${r.headline.toLowerCase()}, ${r.reason}`));
/** Importe de T004 (fila 4 de ventas.transacciones v1): sale de la tabla de la ejecución, no se escribe a mano. */
const t004 = (() => {
  const run = traceRunFor('S0').run;
  const v = run.versions.find((x) => x.dataset === 'ventas.transacciones' && x.version === 1);
  const col = v?.schema.indexOf('importe_cop') ?? -1;
  return col < 0 ? undefined : run.tables['ventas.transacciones@1']?.[3]?.[col];
})();

export const ch05: ChapterModule = {
  chapter: {
    id: 5, title: 'Linaje de registros y celdas', experience: 'trace', opens: 'end',
    objective: 'Explicar una celda por las filas de origen que la forman y separar de ellas las filas rechazadas, duplicadas o huérfanas, que son evidencia y no contribuyentes.',
    guide: '¿Qué filas de Ventas forman la celda de Bogotá y por qué otras filas relacionadas con ella no la forman?',
    intro: 'El linaje de registro baja hasta las filas: de una celda de Gold se llega a las filas de origen que la producen, con cuánto aporta cada una. No todo lo que toca a la celda la forma. Una fila rechazada por una regla, una fila duplicada o una fila sin cliente quedaron fuera por una razón que la ejecución dejó registrada; esa razón es evidencia informativa (informative): documenta qué pasó, pero no aporta valor. En la vista de contribuciones, los contribuyentes van en una lista y las filas relacionadas que no aportan, en otra, con su motivo. El inspector de registros sigue una fila concreta de principio a fin.',
    prerequisite: 'Capítulos 3 y 4: aristas de tabla y de columna.',
    variants: CH5_VARIANTS,
    stages: ['contributions', 'records'],
    terms: { core: ['informative-evidence'], support: ['record-lineage', 'provenance', 'data-lineage'] },
    conclusion: ({ variant }) => {
      const f = variant.id === 'e3' ? bogotaE3 : bogota;
      const t = variant.id === 'e3' ? totalE3 : total;
      return `La celda de Bogotá vale ${fmtInt(f.value ?? 0)} y la forman ${plural(f.distinct, 'fila de origen distinta', 'filas de origen distintas')}: ${contributors(f)}. Además ${plural(f.related.length, 'fila relacionada no aporta', 'filas relacionadas no aportan')} y ${f.related.length === 1 ? 'queda' : 'quedan'} como evidencia aparte: ${relatedText(f)}. El total de ventas (${fmtInt(t.value ?? 0)}) tiene ${plural(t.distinct, 'contribuyente distinto', 'contribuyentes distintos')}.`;
    },
    limitations: [
      'La contribución se calcula por justificación: qué filas de origen intervinieron y con qué multiplicidad, no una fórmula algebraica por celda.',
      'La evidencia informativa documenta lo que ocurrió en una ejecución concreta: si cambia la regla o la fuente, cambia con ella.',
      'Las filas relacionadas se muestran por su clave y su aparición (T001#2 es la segunda fila con la clave T001), nunca por su contenido restringido.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra la variante S0 en Contribuciones con la celda de Bogotá: cuente contribuyentes y compare con las filas apartadas.',
      'Pida predecir, antes de mirar, cuántas filas de Ventas «tocan» Bogotá y cuántas la forman.',
      'En el inspector de registros, abra T004 y la segunda T001 y lea su disposición; después abra una fila de Silver y recorra de dónde procede.',
      'Cambie a la variante E3 y repita: desaparece un contribuyente de Bogotá y del total; las celdas que no lo contenían no cambian.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante S0, Contribuciones, celda de Bogotá, reproducción al final.', 'Deje a mano la pestaña de Inspector de registros con T004 seleccionada.'],
    steps: [
      'Pregunte cuántas transacciones tienen cliente en Bogotá y cuántas aparecen en la celda.',
      'Abra la lista de contribuyentes y la de filas relacionadas: la diferencia son las filas apartadas.',
      'Abra T004 en el inspector y lea por qué no llega a Silver; abra la segunda T001 y lea con cuál se queda el pipeline.',
      'Cambie a E3: ¿qué contribuyente desaparece y qué hace la evidencia con las filas apartadas?',
    ],
    discuss: ['¿Qué pasaría con una auditoría si las filas rechazadas contaran como contribuyentes?', '¿Quién necesita ver las filas apartadas: el analista, el auditor, el custodio?'],
    pitfalls: ['Creer que toda fila relacionada con la celda la forma.', 'Confundir «duplicado» (misma clave, conserva la primera) con «rechazado» (no cumple una regla).'],
    assess: ['Lista las filas que forman una celda y su aporte.', 'Explica con la evidencia por qué una fila relacionada no aporta.'],
  },
  questions: [
    q('q5-1', 5, '¿Qué filas de origen forman la celda de Bogotá y cuánto aporta cada una?',
      'Leer los contribuyentes de una celda.', 'Cada contribuyente es una fila de origen que llegó a Silver y entró en el grupo de la ciudad.',
      'En {{v:s0}}: en Contribuciones, con la celda de Bogotá, lea la lista de contribuyentes.',
      `${contributors(bogota)}; en total ${fmtInt(bogota.value ?? 0)}.`,
      'La celda es la suma exacta de los aportes de sus contribuyentes; si falta o sobra una fila, la reconstrucción no coincide.',
      ['Incluir las filas rechazadas o duplicadas entre los contribuyentes.', 'Creer que la celda guarda las filas en lugar de poder reconstruirlas.'],
      ['contrib:list'], ['contrib:reconstruction', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`; en total ${fmtInt(bogota.value ?? 0)}`]),
    q('q5-2', 5, 'Dos filas de Ventas están relacionadas con Bogotá pero no la forman. ¿Cuáles son y por qué queda cada una fuera?',
      'Separar la evidencia informativa de los contribuyentes.', 'Las filas rechazadas, duplicadas y huérfanas quedan como evidencia con su motivo; no aportan valor.',
      'En {{v:s0}}: en Contribuciones, tome la lista de contribuyentes de la celda de Bogotá; en el «Inspector de registros», abra ventas.transacciones y busque las filas de la misma ciudad que no figuran entre ellos y compare sus valores con la regla de validación que el inspector muestra.',
      `${relatedText(bogota)}.`,
      'Una arista informativa dice «esta fila existió y se apartó por esta razón»; no transporta valor, pero es lo que permite explicar por qué un total no incluye todas las transacciones.',
      ['Creer que una fila apartada desapareció del linaje.', 'Creer que la fila duplicada se descarta sin dejar rastro.'],
      ['rec:values', 'rec:rule', 'contrib:list'], ['contrib:reconstruction', 'rec:disposition', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['repite a T001#1', 'no cumple la regla']),
    q('q5-3', 5, 'Abra T004 en el inspector de registros. ¿Qué valor de la fila decide que se aparte y por qué ese valor la deja fuera de toda celda de Gold?',
      'Seguir una fila concreta hasta el valor que decide su disposición.', 'La disposición de una fila la decide una regla aplicada a sus valores; el inspector muestra la definición de la regla (su condición) y el valor de la fila; decidir si la cumple es el razonamiento.',
      'En {{v:s0}}: pestaña «Inspector de registros»; el dataset ventas.transacciones abre en T004 (fila 4). Lea sus valores y compárelos con la regla de validación que el inspector muestra sobre la disposición.',
      `El importe de T004 es ${t004 === undefined ? '—' : fmtInt(Number(t004))}: es negativo y la regla pide importe positivo, así que la fila se aparta antes de Silver y ninguna celda de Gold la tiene como contribuyente; solo queda como evidencia informativa.`,
      'La regla se aplica al valor de la fila: un importe negativo la deja fuera, y lo que decide es la disposición registrada por la ejecución, no una interpretación del valor.',
      ['Creer que una fila rechazada llega a Silver y se filtra después.', 'Creer que la evidencia informativa cuenta en la suma.'],
      ['rec:values', 'rec:rule'], ['rec:disposition', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['es negativo y la regla pide importe positivo']),  ],
  elementKeys: {
    'rec:rule': 'Evidencia · definición de la regla de validación vigente (su condición, sin decir qué filas rechaza)',
  },
};
