import { depthBadges } from '../../state/chapterFacts';
import { traceFacts, CRM_NODE, TOTAL_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

export const CH1_VARIANTS: readonly Variant[] = [
  { id: 'ascendente', label: 'Ascendente · de «Total ventas» hacia las fuentes', scenario: 'S0', record: DEFAULT_RECORD, cell: DEFAULT_CELL,
    graph: { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' },
    note: 'Responde «¿de dónde sale este número?»: parte del indicador y sigue las aristas hacia atrás hasta llegar a las fuentes.' },
  { id: 'descendente', label: 'Descendente · de CRM hacia sus consumidores', scenario: 'S0', record: DEFAULT_RECORD, cell: DEFAULT_CELL,
    graph: { node: CRM_NODE, direction: 'downstream', depth: null, scope: 'node' },
    note: 'Responde «¿qué se afecta si esto cambia?»: parte de una fuente y sigue las aristas hacia adelante hasta los consumidores.' },
];

const S0 = traceFacts('S0');
const sourceNames = list(S0.up.sources);
const consumerNames = list(S0.down.consumers);
/** Insignias «+n» del recorrido ascendente con profundidad 1: lo que el estudiante lee en el lienzo (bajo el candado el contador de la lista está oculto). */
const badges = depthBadges('S0', { ...CH1_VARIANTS[0].graph, depth: 1 });
const badgeText = list(badges.map((b) => `${b.name} («+${b.hidden}»)`));
const badgeTotal = badges.reduce((n, b) => n + b.hidden, 0);

export const ch01: ChapterModule = {
  chapter: {
    id: 1, title: 'Fundamentos de Data Lineage', experience: 'trace', opens: 'start',
    objective: 'Distinguir el linaje ascendente del descendente y nombrar para qué sirve cada uno, recorriendo el mismo grafo desde «Total ventas» hacia sus fuentes y desde CRM hacia sus consumidores.',
    guide: '¿De dónde sale el total de ventas y qué se vería afectado si CRM cambiara?',
    intro: 'El linaje de datos es el registro de por dónde viaja un dato. Aquí no se dibuja a mano: el motor ejecuta un pipeline sintético y cada operación declara qué leyó y qué produjo; el grafo es esa evidencia. Se lee en dos sentidos: el ascendente va del dato hacia su origen y el descendente va del dato hacia quien lo consume. Elija un nodo, un sentido y una profundidad, y observe qué aparece y qué queda oculto (siempre contado). Avance hasta el final de la ejecución para leer el linaje completo. La pestaña «Contribuciones» se presenta aquí solo como adelanto y no se evalúa: su vocabulario se define en los capítulos 5 y 8.',
    prerequisite: 'Idea general de un pipeline de datos por capas (fuente, bruto, intermedio, Silver, Gold). ETL vs. ELT y Medallion ofrecen ese contexto; aquí solo se citan.',
    variants: CH1_VARIANTS,
    stages: ['graph', 'contributions'],
    terms: { core: ['upstream-lineage', 'downstream-lineage'], support: ['data-lineage', 'data-product'] },
    conclusion: ({ facts: f }) => {
      const regla = plural(f.up.rules, 'regla', 'reglas');
      return `Hacia atrás desde ind.total_ventas (${f.total === null ? 'sin valor' : `${fmtInt(f.total)} COP`}) el recorrido alcanza ${plural(f.up.tables.length, 'tabla', 'tablas')} y ${regla} por ${plural(f.up.edges, 'arista', 'aristas')}; ${plural(f.up.sources.length, 'tabla es una fuente', 'tablas son fuentes')} (${list(f.up.sources)}). Hacia adelante desde crm.clientes alcanza ${plural(f.down.tables.length, 'tabla', 'tablas')}, de las cuales ${plural(f.down.consumers.length, 'es un consumidor', 'son consumidores')} (${list(f.down.consumers)}). El mismo grafo responde dos preguntas según el sentido: de dónde viene un número y qué se afecta si cambia su origen.`;
    },
    limitations: [
      'El grafo de este capítulo es de tablas: dice qué tabla depende de cuál, no qué columnas ni qué filas intervienen (eso llega en los capítulos 4 y 5).',
      'La pestaña «Contribuciones» solo adelanta que el linaje llega hasta las filas de origen; el capítulo 5 lo desarrolla.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir la variante ascendente, pida predecir cuántas fuentes alimentan el total de ventas.',
      'Variante ascendente: reduzca la profundidad a 1 y luego amplíela; observe que lo que no se muestra se cuenta («n ocultos»).',
      'Variante descendente: pregunte qué consumidores sufrirían si CRM dejara de entregar datos.',
      'Pestaña «Contribuciones»: muestre que el linaje no termina en la tabla; llega a las filas que forman una cifra.',
      'Cierre: el mismo grafo sirve para auditar (hacia atrás) y para planificar un cambio (hacia adelante).',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo en modo Exploración y deje la reproducción al final: el linaje ya está emitido.', 'Tenga a mano la leyenda del grafo (tipos de nodo y estado de las aristas).'],
    steps: [
      'Pregunta inicial: «¿de dónde sale el total de ventas?». Deje que el grupo la responda a mano antes de abrir el grafo.',
      'Recorrido ascendente desde Total ventas con profundidad 1, 2, 3 y completa: el grupo anota qué se añade en cada salto.',
      'Cambie el sentido (o la variante) y pregunte «¿y si CRM cambia?». Compare los dos recorridos sobre el mismo grafo.',
      'Retroceda la reproducción: muestre que el grafo de linaje se construyó con las operaciones del motor, no se dibujó.',
    ],
    discuss: ['¿Para qué decisión profesional sirve cada sentido (auditoría frente a gestión del cambio)?', '¿Qué pasaría si una tabla intermedia no declarara sus entradas?'],
    pitfalls: ['Confundir el sentido de las flechas: aquí apuntan del origen al derivado.', 'Creer que el linaje de tablas basta para explicar una cifra: dice de qué tablas depende, no qué filas la forman.'],
    assess: ['El estudiante nombra las fuentes de un indicador a partir del grafo y los consumidores de una fuente.', 'Distingue «ascendente» de «descendente» por la pregunta que responde.'],
  },
  questions: [
    q('q1-1', 1, '¿Cuántas fuentes (sistemas de origen) alimentan «Total ventas» y cuáles son?',
      'Recorrer el linaje ascendente hasta las fuentes.', 'Todos los nodos tienen un tipo; las fuentes son las tablas que entran al pipeline desde un sistema externo.',
      'Abra {{v:ascendente}}, deje la profundidad completa y lea el tipo de cada nodo del extremo izquierdo.',
      `${plural(S0.up.sources.length, 'fuente', 'fuentes')}: ${sourceNames}. Son los nodos de tipo Fuente a los que llega el recorrido ascendente; el resto son pasos intermedios.`,
      'El linaje ascendente termina donde ya no hay un origen declarado: ahí están las fuentes. Saber cuáles son permite saber a quién preguntar por el dato.',
      ['Contar todas las tablas alcanzadas como si fueran fuentes.', 'Creer que solo el sistema más cercano al indicador interviene.'],
      ['graph:canvas'], ['graph:summary', 'graph:paths', 'narrative:result', 'history:results'],
      [`${plural(S0.up.sources.length, 'tabla es una fuente', 'tablas son fuentes')}`]),
    q('q1-2', 1, 'Si CRM dejara de entregar datos, ¿qué consumidores se quedarían sin su cifra?',
      'Recorrer el linaje descendente hasta los consumidores.', 'Los consumidores son las tablas que leen indicadores y no producen ninguna otra.',
      'Elija {{v:descendente}} (o cambie el sentido) desde crm.clientes con profundidad completa y busque los nodos de tipo Consumidor.',
      `${plural(S0.down.consumers.length, 'consumidor', 'consumidores')}: ${consumerNames}. Todos están aguas abajo de crm.clientes: es lo que muestra el recorrido descendente.`,
      'El linaje descendente responde «¿qué se afecta?» antes de cambiar nada. Es la base del análisis de impacto, que se trata más adelante.',
      ['Pensar que solo se afecta lo que lee la fuente directamente.', 'Confundir «alcanzable» con «cambia su cifra»: aquí solo se afirma la dependencia.'],
      ['graph:canvas'], ['graph:summary', 'graph:paths', 'narrative:result', 'history:results'],
      [`de las cuales ${plural(S0.down.consumers.length, 'es un consumidor', 'son consumidores')}`]),
    q('q1-3', 1, 'En el recorrido ascendente desde «Total ventas» con profundidad 1, ¿qué tabla aparece, qué indica la insignia «+n» de su nodo y significa que ahí termina el linaje?',
      'Observar el truncamiento del recorrido: lo que no se muestra se cuenta.', 'La profundidad limita cuántos saltos desde el nodo de partida se muestran; el resto no desaparece, se cuenta en la insignia del nodo que lo deja atrás.',
      '{{v:ascendente}}, profundidad 1. Lea la insignia «+n» del nodo extremo y compárela con lo que aparece al elegir la profundidad completa.',
      `Aparece ${list(S0.up.depth1)}; su insignia dice ${badgeText}: ${plural(badgeTotal, 'nodo queda', 'nodos quedan')} justo más allá del extremo dibujado, y en total la profundidad 1 deja fuera ${plural(S0.up.hiddenAtDepth1, 'nodo oculto', 'nodos ocultos')}. No termina ahí: el recorrido sigue hasta las fuentes y lo que no se dibuja se cuenta.`,
      'Un grafo grande no se dibuja entero: se expande desde un nodo, y lo que se deja fuera se cuenta para que nadie crea que el recorrido terminó donde se cortó.',
      ['Creer que con profundidad 1 el linaje «termina» en esa tabla.', 'Ignorar la insignia de nodos ocultos.'],
      ['graph:canvas'], ['graph:summary', 'graph:paths', 'narrative:result'],
      [`quedan ${plural(S0.up.hiddenAtDepth1, 'nodo oculto', 'nodos ocultos')}`, `${fmtInt(S0.up.hiddenAtDepth1)} ${S0.up.hiddenAtDepth1 === 1 ? 'oculto' : 'ocultos'} por la profundidad`]),
  ],
  elementKeys: {
    'graph:canvas': 'Evidencia · nodos y aristas del recorrido, con su tipo y estado',
    'graph:summary': 'Conclusión · recuento de lo alcanzado, lo mostrado y lo oculto',
    'graph:paths': 'Conclusión · lista textual de caminos hasta los extremos del recorrido',
  },
};
