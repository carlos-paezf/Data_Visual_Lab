import { rootCauseFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_RECORD, ROOTCAUSE_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const TOTAL_CELL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;

/**
 * Dos variantes son UN incidente del catálogo activado solo sobre S0 (nunca una combinación) y una es el escenario E7 (reprocesamiento).
 * El incidente 3 (versión equivocada) NO se usa aquí: es un fallo de la consulta histórica y se enseña en el capítulo 10 (variante as-of).
 */
export const CH12_VARIANTS: readonly Variant[] = [
  { id: 'inc5', label: 'Incidente 5 · Cali muestra 550.000', scenario: 'INC5', graph: NODE, record: DEFAULT_RECORD, cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Cali', column: 'total_cop' }, analysis: { reference: 'previous' },
    note: 'Un error de captura en una fila de origen se propaga hasta Cali, el total y los dos consumidores; la referencia es la versión anterior del propio dataset.' },
  { id: 'inc4', label: 'Incidente 4 · Bogotá infla su total', scenario: 'INC4', graph: NODE, record: DEFAULT_RECORD, cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' }, analysis: { reference: 'clean' },
    note: 'La causa no está en un dato equivocado sino en una fila de CRM repetida: la venta aporta dos veces. La referencia es la ejecución limpia (S0).' },
  { id: 'e7', label: 'E7 · el total sube con un reprocesamiento', scenario: 'E7', graph: NODE, record: DEFAULT_RECORD, cell: TOTAL_CELL, analysis: { reference: 'previous' },
    note: 'Un reprocesamiento legítimo cambia el total: la causa raíz es la fila de Ventas modificada, hallada comparando con la versión anterior del indicador.' },
];

const byId = (id: string): Variant => CH12_VARIANTS.find((v) => v.id === id)!;
const inc5 = rootCauseFacts(byId('inc5'));
const inc4 = rootCauseFacts(byId('inc4'));
const e7 = rootCauseFacts(byId('e7'));
const main = (m: typeof inc5) => m.candidates.find((c) => c.explains)!;
const others = (m: typeof inc5) => m.candidates.filter((c) => !c.explains).map((c) => c.identity);

export const ch12: ChapterModule = {
  chapter: {
    id: 12, title: 'Causa raíz y propagación de errores', experience: 'trace', opens: 'end',
    objective: 'Seguir el linaje hacia arriba desde una celda anómala hasta las filas de origen candidatas y ver cómo la causa se propaga a los consumidores.',
    guide: 'Este valor está mal: ¿de qué fila de origen viene la diferencia y a quién más alcanza?',
    intro: 'Cuando un indicador sale mal, el linaje permite ir hacia arriba: de la celda anómala a las filas de Silver, Raw y las fuentes que la forman. Para saber cuál de esas filas es la causa hace falta una referencia: el valor esperado o la versión anterior de la misma celda. Una fila candidata «explica la diferencia» si su aportación la reconstruye exactamente. Después se sigue la causa hacia abajo, para ver qué otros nodos y qué consumidores recibieron el mismo error. Cada variante es un incidente del catálogo, activado por separado.',
    prerequisite: 'Capítulos 5 y 11: contribuciones a una celda y análisis de impacto.',
    variants: CH12_VARIANTS,
    stages: ['rootcause'],
    terms: { core: ['root-cause-analysis'], support: ['upstream-lineage', 'impact-analysis', 'data-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'inc4') return `Bogotá muestra ${inc4.observed} y debería mostrar ${inc4.expected}: diferencia de ${inc4.delta === null ? '—' : fmtInt(inc4.delta)}. Entre ${plural(inc4.candidates.length, 'fila candidata', 'filas candidatas')} solo ${main(inc4).identity} explica la diferencia (${others(inc4).length > 0 ? `${list(others(inc4))} no` : 'las demás no'}): aporta dos veces porque la dimensión de CRM repite a su cliente.`;
      if (variant.id === 'e7') return `El total pasó de ${e7.expected} a ${e7.observed}. La fila de origen ${main(e7).identity}, columna ${main(e7).column} (de ${main(e7).before} a ${main(e7).after}), explica exactamente la diferencia y la causa llega a ${plural(e7.propagatedNodes, 'nodo', 'nodos')}, entre ellos ${list(e7.consumers)}.`;
      return `Cali muestra ${inc5.observed} y debería mostrar ${inc5.expected}. La fila ${main(inc5).identity} (${main(inc5).column}: ${main(inc5).before} → ${main(inc5).after}) explica la diferencia; el error se propaga a ${plural(inc5.propagatedNodes, 'nodo', 'nodos')}, incluidos ${list(inc5.consumers)}.`;
    },
    limitations: [
      'La causa raíz se busca contra una referencia (valor esperado o versión anterior): sin ella el motor no adivina cuál valor es el correcto.',
      'Una fila candidata que explica la diferencia es la causa de la aportación, no necesariamente un dato equivocado: en el incidente 4 el dato es correcto y la causa es la multiplicidad del join.',
      'Cada variante activa un solo incidente; la simulación no combina incidentes incompatibles en una misma experiencia.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra el incidente 5: lea la celda anómala, el valor esperado y el recorrido ascendente hasta la fila de Ventas.',
      'Compare con el incidente 4: aquí la fila de origen es la misma que antes, pero aparece dos veces en el ascenso.',
      'En E7 la referencia es la versión anterior del total: la causa es una fila modificada por el reprocesamiento.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante del incidente 5 con el panel lateral abierto.', 'Pregunta de arranque: «el tablero dice una cifra que nadie reconoce, ¿por dónde empezamos?»'],
    steps: [
      'Pida leer el valor observado, el esperado y la diferencia antes de mirar el linaje.',
      'Recorra el ascenso nivel a nivel hasta las filas de origen y pida nombrar las candidatas.',
      'Compare las candidatas: cuál explica exactamente la diferencia y por qué las otras no.',
      'Siga la propagación hacia los consumidores y repita con el incidente 4 para ver una causa que no es un dato equivocado.',
    ],
    discuss: ['¿Qué referencia usaría en su organización para saber que un valor está mal?', '¿Qué pasa si hay dos filas que explican la diferencia?'],
    pitfalls: ['Corregir el síntoma (la celda) y no la fila de origen.', 'Creer que la fila candidata siempre tiene un dato equivocado.'],
    assess: ['Nombra la fila y la columna de origen que explican la diferencia.', 'Describe a qué consumidores llega el error.'],
  },
  questions: [
    q('q12-1', 12, 'En {{v:inc5}}, Cali muestra un valor inflado: ¿qué fila de origen y qué columna son la causa raíz?',
      'Ubicar la fila de origen que explica una celda anómala.', 'La causa raíz es la fila cuya aportación reconstruye la diferencia con la referencia.',
      'En {{v:inc5}}: lea la celda anómala y siga el recorrido ascendente hasta las fuentes.',
      `La fila ${main(inc5).identity}, columna ${main(inc5).column}: pasó de ${main(inc5).before} a ${main(inc5).after} y explica la diferencia de ${inc5.delta === null ? '—' : fmtInt(inc5.delta)}.`,
      'Con la referencia en mano, el linaje reduce el problema de «el tablero está mal» a una fila concreta de una fuente concreta.',
      ['Corregir la celda de Gold y no la fila de origen.', 'Creer que toda fila del ascenso es causa.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${main(inc5).before} a ${main(inc5).after}`]),
    q('q12-2', 12, 'En {{v:inc4}}, Bogotá suma de más: ¿qué fila de origen explica la diferencia y qué muestra el recorrido ascendente que lo aclara?',
      'Reconocer una causa que no es un dato equivocado sino una fila repetida.', 'Una fila puede aportar dos veces si la dimensión repite a su cliente.',
      'En {{v:inc4}}: lea el recorrido ascendente y busque qué se repite en CRM.',
      `${main(inc4).identity} explica la diferencia (${others(inc4).length > 0 ? `${list(others(inc4))} no` : 'las demás no'}); en el ascenso, la dimensión repite la misma clave de cliente y la venta aporta dos veces.`,
      'El dato de la venta es correcto; la causa está en el join con una dimensión que repite una clave. Por eso la causa raíz no siempre es un valor mal capturado.',
      ['Creer que la venta tiene un importe equivocado.', 'Buscar la causa solo en las tablas de Ventas.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['aporta dos veces']),
    q('q12-3', 12, 'En {{v:e7}}, el total cambió tras un reprocesamiento legítimo. Con el valor observado y el esperado (la versión 1), ¿cuánto subió y a cuántos pasos arriba del total está el ascenso hasta las fuentes? ¿Por qué sirve la versión anterior como referencia?',
      'Razonar sobre la diferencia de una celda con su versión anterior y leer la profundidad del ascenso.', 'La versión anterior del propio indicador sirve de referencia cuando no hay otro valor esperado: la diferencia con ella acota qué cambió.',
      'En {{v:e7}}: lea el valor observado, el esperado y el recorrido ascendente hasta las fuentes.',
      `Subió ${e7.delta === null ? '—' : fmtInt(e7.delta)} (de ${e7.expected} a ${e7.observed}) y el ascenso llega a ${e7.ascent.length - 1} pasos arriba de la celda. La versión 1 es la referencia porque es lo que se informó antes con los mismos procesos: si el valor cambia, lo que cambió fue una entrada, no la lógica.`,
      'Sin la versión anterior no habría referencia; el versionado por contenido (capítulo 10) es lo que permite buscar la causa de un cambio. Un reprocesamiento legítimo también mueve los indicadores: no todo cambio es un error.',
      ['Responder solo con la diferencia, sin justificar la referencia.', 'Creer que todo cambio de un indicador es un error.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      [e7.delta === null ? 'subió' : `subió ${fmtInt(e7.delta)}`]),
  ],
  elementKeys: ROOTCAUSE_KEYS,
};
