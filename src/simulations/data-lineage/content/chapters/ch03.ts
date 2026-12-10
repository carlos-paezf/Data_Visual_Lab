import { traceFacts, TOTAL_NODE } from '../../state/facts';
import { REASON_LABEL, STATUS_LABEL, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';
import type { StatusReason } from '../../domain';

const ALL = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'all' } as const;

export const CH3_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · cada arista nace de una ejecución', scenario: 'S0', graph: ALL, record: DEFAULT_RECORD, cell: DEFAULT_CELL,
    note: 'El pipeline completo con toda su evidencia: el grafo de tablas se arma operación por operación y cada arista queda confirmada por la ejecución que la emitió.' },
  { id: 'e6', label: 'E6 · se pierde la evidencia de la integración', scenario: 'E6', graph: ALL, record: DEFAULT_RECORD, cell: DEFAULT_CELL,
    note: 'La ejecución de la integración pierde su registro: el catálogo todavía afirma sus aristas, pero ya nada las respalda. Desmonta «si está en el grafo, está confirmado».' },
];

const S0 = traceFacts('S0');
const E6 = traceFacts('E6');
const declaredOf = (f: typeof S0): string[] => f.silver.intoEdges.filter((e) => e.status === 'declared').map((e) => `${e.from} → ${e.to}`);
const e6Status = [...new Set(E6.silver.intoEdges.map((e) => e.status))];
const e6Reason = [...new Set(E6.silver.intoEdges.map((e) => e.reason))];

export const ch03: ChapterModule = {
  chapter: {
    id: 3, title: 'Linaje de tablas', experience: 'trace', opens: 'start',
    objective: 'Construir el linaje de tablas a partir de las ejecuciones: cada operación del motor añade las aristas que leyó y produjo, y cada arista lleva su estado de confirmación.',
    guide: '¿Qué hace que una arista del grafo sea confirmada y no solo afirmada?',
    intro: 'Un grafo de linaje (lineage graph) es el conjunto de tablas y de dependencias entre ellas. Aquí se arma paso a paso: avance la reproducción y vea aparecer cada arista cuando la operación que la emite se ejecuta. Cada arista tiene un estado de confianza (lineage confidence): confirmada si una ejecución la respalda, declarada si solo la afirma el catálogo, inferida si salió de una heurística y desconocida si no hay ninguna evidencia. El trazo y el símbolo lo muestran sin depender del color.',
    prerequisite: 'Capítulos 1 y 2: sentidos del linaje, metadatos y procedencia.',
    variants: CH3_VARIANTS,
    stages: ['graph'],
    terms: { core: ['lineage-graph', 'lineage-confidence'], support: ['data-lineage', 'metadata-catalog', 'data-product'] },
    conclusion: ({ facts: f }) => {
      const base = `El grafo de tablas termina con ${plural(f.tables, 'tabla', 'tablas')} y ${plural(f.tableEdges, 'arista', 'aristas')} emitidas a lo largo de ${plural(f.runs, 'ejecución', 'ejecuciones')}: ${plural(f.byStatus.confirmed, 'confirmada', 'confirmadas')} por la evidencia de una ejecución`;
      const declared = declaredOf(f);
      const unknown = f.byStatus.inferred + f.byStatus.unknown;
      if (declared.length === 0 && unknown === 0) return `${base}. Ninguna queda sin respaldo: el linaje es exactamente lo que el motor ejecutó.`;
      return `${base}, ${plural(f.byStatus.declared, 'declarada', 'declaradas')} (${list(declared)}) y ${plural(unknown, 'inferida o desconocida', 'inferidas o desconocidas')}. El catálogo las sigue afirmando, pero ninguna ejecución vigente las respalda; no deben presentarse como confirmadas.`;
    },
    limitations: [
      'Es linaje de tablas: no distingue columnas ni filas (capítulos 4 y 5). Una arista de tabla no dice qué valor pasa por ella.',
      'La confianza «inferida» existe en el modelo del dominio, pero estos escenarios no la producen: aquí solo se ven aristas confirmadas y declaradas.',
      'El «inferido» de este simulador es una heurística declarada; no es el «inferido» de Arquitectura Medallion (reconstruido de un manifiesto).',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Con la variante S0 en el paso 0, pregunte qué tablas existen antes de ejecutar nada y por qué el grafo está vacío.',
      'Avance operación por operación: cada arista resaltada es la que emite el paso activo.',
      'En la integración aparece Silver con dos entradas a la vez; pida identificar qué proceso las emite.',
      'Cambie a la variante E6 y vuelva a recorrer: dos aristas ya existen desde el paso 0 (el catálogo las declara) pero ninguna ejecución las emite.',
      'Cierre con la leyenda: trazo continuo, discontinuo largo, punteado y gris con «?».',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante S0 en el paso 0 (el capítulo abre al inicio para ver el grafo crecer).', 'Deje visible la leyenda de estados.'],
    steps: [
      'Pregunta inicial: «si no hay ejecuciones, ¿hay linaje?». El grafo vacío del paso 0 es la respuesta.',
      'Avance de operación en operación y pida predecir qué arista aparece en el siguiente paso.',
      'Seleccione una arista y lea su evidencia: operación, ejecución y estado.',
      'Cambie a la variante E6 y compare con S0 en el mismo paso: las aristas declaradas ya están dibujadas pero no tienen evidencia.',
    ],
    discuss: ['¿Qué riesgo corre un auditor que trata una arista declarada como confirmada?', '¿Quién debería mantener el catálogo declarado y cómo se detecta que quedó desactualizado?'],
    pitfalls: ['Pensar que el color indica el estado: el estado va en el trazo y en el símbolo.', 'Creer que «declarado» es un estado intermedio entre confirmado y falso: es una afirmación sin respaldo, no un error.'],
    assess: ['Predice qué arista emite la siguiente operación.', 'Explica por qué dos aristas pasan de confirmadas a declaradas en E6.'],
  },
  questions: [
    q('q3-1', 3, `Avance hasta que aparezca silver.ventas. ¿Qué tablas lo alimentan y qué proceso emite esas aristas?`,
      'Relacionar las aristas con la operación que las emite.', 'Cada arista de este grafo la emite una operación del motor; al avanzar, la aparición de silver.ventas coincide con una sola operación.',
      'En {{v:s0}}: avance paso a paso hasta que silver.ventas y sus dos entradas se dibujen; seleccione una de las aristas y lea su evidencia.',
      `${list(S0.silver.intoEdges.map((e) => e.from))}. Las emite el proceso ${S0.silver.process} (ejecución ${S0.silver.runId}), en una sola operación de integración.`,
      'Silver no existe antes de la integración: es lo que enseña que el linaje deriva de lo ejecutado y no de un diagrama previo.',
      ['Creer que las aristas existían antes de ejecutarse.', 'Atribuirlas a la agregación, que es la operación siguiente.'],
      ['graph:canvas'], ['graph:edge', 'graph:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`proceso ${S0.silver.process} (ejecución ${S0.silver.runId})`, `${S0.silver.runId}/join`, S0.silver.process]),
    q('q3-2', 3, 'En {{v:e6}}, ¿qué estado tienen las aristas que entran a silver.ventas y por qué?',
      'Distinguir una arista confirmada de una declarada y explicar el motivo.', 'En esa variante la ejecución de la integración pierde su registro; el catálogo conserva la declaración.',
      'En {{v:e6}}: seleccione cada arista que entra a silver.ventas y lea su estado y su motivo; compárelas con las demás.',
      `${list(e6Status.map((s) => STATUS_LABEL[s].toLowerCase()))}: ${list(e6Reason.map((r) => REASON_LABEL[r as StatusReason]))}. El catálogo las afirma, pero ninguna ejecución las respalda.`,
      'Una dependencia sin evidencia no desaparece: se degrada y se muestra con su motivo, sin presentarla como confirmada.',
      ['Creer que el grafo omite lo que no puede confirmar.', 'Creer que declarado significa falso.'],
      ['graph:canvas', 'graph:legend'], ['graph:edge', 'graph:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`se perdió la evidencia de la ejecución`]),
    q('q3-3', 3, 'Compare el final de la ejecución en {{v:s0}} y en {{v:e6}}: ¿cambia el número total de aristas de tabla? ¿Y el de confirmadas? Justifique qué mide esa diferencia.',
      'Comparar dos escenarios y distinguir el linaje confirmado del total.', 'El recuento sale de las aristas del grafo, no de una cifra escrita.',
      'Avance al final en {{v:s0}} y en {{v:e6}} y cuente, en cada una, las aristas según su trazo.',
      `${S0.tableEdges === E6.tableEdges ? `El total no cambia (${plural(S0.tableEdges, 'arista', 'aristas')} en las dos)` : `El total cambia (${S0.tableEdges} frente a ${E6.tableEdges})`}, pero las confirmadas pasan de ${S0.byStatus.confirmed} a ${E6.byStatus.confirmed} (${E6.byStatus.declared} declaradas). La diferencia mide cuánto del linaje se puede afirmar con evidencia.`,
      'El total de aristas no cambia entre S0 y E6; cambia cuántas se pueden afirmar con evidencia. Esa diferencia es la medida de la calidad del linaje.',
      ['Creer que menos aristas confirmadas significa menos dependencias.', 'Sumar confirmadas y declaradas como si fueran lo mismo.'],
      ['graph:canvas', 'graph:legend'], ['graph:summary', 'narrative:result', 'history:results'],
      [`${E6.byStatus.confirmed} confirmadas (${E6.byStatus.declared} declaradas)`]),
  ],
  elementKeys: {
    'graph:canvas': 'Evidencia · nodos y aristas ya emitidas, con su tipo y su trazo',
    'graph:legend': 'Evidencia · leyenda de tipos de nodo, de arista y de estado de confirmación',
    'graph:edge': 'Conclusión · detalle de una arista: operación, ejecución, estado y motivo',
    'graph:summary': 'Conclusión · recuento de aristas por estado y de lo aún no emitido',
  },
};
