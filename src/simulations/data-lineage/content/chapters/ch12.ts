import { rootCauseFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_RECORD, ROOTCAUSE_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const TOTAL_CELL = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;

/**
 * Cada variante es UN incidente del catálogo activado solo sobre S0 (nunca una combinación): los incidentes 3, 4 y 5 no figuran entre los
 * ocho pares incompatibles y, aun así, aquí no se combinan. La clave de ejecución (`INC3`, `INC4`, `INC5`) la fija `state/runs.ts`.
 */
export const CH12_VARIANTS: readonly Variant[] = [
  { id: 'inc5', label: 'Incidente 5 · Cali muestra 550 000', scenario: 'INC5', graph: NODE, record: DEFAULT_RECORD, cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Cali', column: 'total_cop' }, analysis: { reference: 'previous' },
    note: 'Un error de captura en una fila de origen se propaga hasta Cali, el total y los dos consumidores; la referencia es la versión anterior del propio dataset.' },
  { id: 'inc4', label: 'Incidente 4 · Bogotá infla su total', scenario: 'INC4', graph: NODE, record: DEFAULT_RECORD, cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' }, analysis: { reference: 'clean' },
    note: 'La causa no está en un dato equivocado sino en una fila de CRM repetida: la venta aporta dos veces. La referencia es la ejecución limpia (S0).' },
  { id: 'inc3', label: 'Incidente 3 · el total sube con un reprocesamiento', scenario: 'INC3', graph: NODE, record: DEFAULT_RECORD, cell: TOTAL_CELL, analysis: { reference: 'previous' },
    note: 'Un reprocesamiento cambia el total: la causa raíz es la fila de Ventas modificada, hallada comparando con la versión anterior del indicador.' },
];

const byId = (id: string): Variant => CH12_VARIANTS.find((v) => v.id === id)!;
const inc5 = rootCauseFacts(byId('inc5'));
const inc4 = rootCauseFacts(byId('inc4'));
const inc3 = rootCauseFacts(byId('inc3'));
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
      if (variant.id === 'inc4') return `Bogotá muestra ${inc4.observed} y debería mostrar ${inc4.expected}: diferencia de ${inc4.delta === null ? '—' : inc4.delta.toLocaleString('es-CO')}. Entre ${plural(inc4.candidates.length, 'fila candidata', 'filas candidatas')} solo ${main(inc4).identity} explica la diferencia (${others(inc4).length > 0 ? `${list(others(inc4))} no` : 'las demás no'}): aporta dos veces porque la dimensión de CRM repite a su cliente.`;
      if (variant.id === 'inc3') return `El total pasó de ${inc3.expected} a ${inc3.observed}. La fila de origen ${main(inc3).identity} (${main(inc3).column}: ${main(inc3).before} → ${main(inc3).after}) explica exactamente la diferencia y la causa llega a ${plural(inc3.propagatedNodes, 'nodo', 'nodos')}, entre ellos ${list(inc3.consumers)}.`;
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
      'En el incidente 3 la referencia es la versión anterior del total: la causa es una fila modificada.',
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
    q('q12-1', 12, 'En el incidente 5, Cali muestra un valor inflado: ¿qué fila de origen y qué columna son la causa raíz?',
      'Ubicar la fila de origen que explica una celda anómala.', 'La causa raíz es la fila cuya aportación reconstruye la diferencia con la referencia.',
      'Variante Incidente 5: lea la celda anómala y siga el recorrido ascendente hasta las fuentes.',
      `La fila ${main(inc5).identity}, columna ${main(inc5).column}: pasó de ${main(inc5).before} a ${main(inc5).after} y explica la diferencia de ${inc5.delta === null ? '—' : inc5.delta.toLocaleString('es-CO')}.`,
      'Con la referencia en mano, el linaje reduce el problema de «el tablero está mal» a una fila concreta de una fuente concreta.',
      ['Corregir la celda de Gold y no la fila de origen.', 'Creer que toda fila del ascenso es causa.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${main(inc5).before} a ${main(inc5).after}`]),
    q('q12-2', 12, 'En el incidente 4, Bogotá suma de más: ¿qué fila de origen explica la diferencia y qué muestra el recorrido ascendente que lo aclara?',
      'Reconocer una causa que no es un dato equivocado sino una fila repetida.', 'Una fila puede aportar dos veces si la dimensión repite a su cliente.',
      'Variante Incidente 4: lea el recorrido ascendente y busque qué se repite en CRM.',
      `${main(inc4).identity} explica la diferencia (${others(inc4).length > 0 ? `${list(others(inc4))} no` : 'las demás no'}); en el ascenso, la dimensión repite la misma clave de cliente y la venta aporta dos veces.`,
      'El dato de la venta es correcto; la causa está en el join con una dimensión que repite una clave. Por eso la causa raíz no siempre es un valor mal capturado.',
      ['Creer que la venta tiene un importe equivocado.', 'Buscar la causa solo en las tablas de Ventas.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['aporta dos veces']),
    q('q12-3', 12, 'En el incidente 3, el total sube con un reprocesamiento: ¿qué fila de origen explica el aumento y a cuántos nodos llega?',
      'Hallar la causa de un cambio comparando una celda con su versión anterior.', 'La versión anterior del propio indicador sirve de referencia cuando no hay otro valor esperado.',
      'Variante Incidente 3: compare el valor observado con el esperado y siga el ascenso.',
      `La fila ${main(inc3).identity} (${main(inc3).column}: ${main(inc3).before} → ${main(inc3).after}) explica un aumento de ${inc3.delta === null ? '—' : inc3.delta.toLocaleString('es-CO')}; la causa llega a ${plural(inc3.propagatedNodes, 'nodo', 'nodos')}.`,
      'Sin la versión anterior no habría referencia; el versionado por contenido (capítulo 10) es lo que permite buscar la causa de un cambio.',
      ['Responder solo con la diferencia, sin nombrar la fila.', 'Confundir los nodos alcanzados con las filas de origen.'],
      ['rootcause:ascent'], ['rootcause:candidates', 'rootcause:summary', 'rootcause:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${main(inc3).before} → ${main(inc3).after}`]),
  ],
  elementKeys: ROOTCAUSE_KEYS,
};
