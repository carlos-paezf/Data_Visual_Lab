import { emptyLake, EVENTS_V1, runPipeline } from '../../domain';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/** Escenario propio del capítulo 7: las ocho ventas sin la entrega del catálogo (la condición bloqueante de catálogo queda sin evidencia). */
export const CH07_SIN_EVIDENCIA = 'ch07-sin-evidencia';
/** Identificador de la vista del capítulo (registro en `components/views/index.ts`). */
export const GATE_VIEW = 'gate';

export const ch07: ChapterModule = {
  chapter: {
    id: 7, title: 'Quality Gates', status: 'available', node: 'silver', segment: ['silver', 'gold', 'publish'],
    objective: 'Distinguir el resultado de cada validación de la decisión agregada de un Quality Gate según la política de promoción, y demostrar que una condición bloqueante sin evidencia no equivale a una cumplida.',
    guide: '¿Qué decide el gate cuando algunas validaciones fallan, y qué pasa si falta la evidencia para validar?',
    intro: 'Un Quality Gate evalúa las validaciones de un tramo y decide qué avanza. Cada validación tiene su resultado (cumplido, incumplido, no aplicable, sin evidencia suficiente, error técnico o pendiente); la decisión agregada (autorizada, parcial, bloqueada o revisión requerida) depende de la severidad de lo que falla y de la política de promoción. Un producto de Gold pasa por tres estados distintos: calculado, candidato y publicado. Cambie de variante para comparar políticas, una excepción autorizada y la falta de evidencia.',
    variants: [
      { id: 'base', label: 'Por registro (reject-affected)', scenarioId: 'v1', options: { policy: 'reject-affected' }, note: 'Configuración: política reject-affected sobre el escenario base.' },
      { id: 'strict', label: 'Estricta (block-all)', scenarioId: 'strict', note: 'Configuración: política block-all sobre el escenario base.' },
      { id: 'review', label: 'Con revisión (require-review)', scenarioId: 'v1', options: { policy: 'require-review' }, note: 'Configuración: política require-review sobre el escenario base.' },
      { id: 'warnings', label: 'Con avisos permitidos (allow-warnings)', scenarioId: 'v1', options: { policy: 'allow-warnings' }, note: 'Configuración: política allow-warnings sobre el escenario base.' },
      { id: 'exception', label: 'Con excepción autorizada (GR-001)', scenarioId: 'exception', note: 'Configuración: política authorized-exception con la concesión GR-001 del Data Steward sobre un registro.' },
      { id: 'sin-evidencia', label: 'Catálogo ausente', scenarioId: CH07_SIN_EVIDENCIA, note: 'Configuración: la entrega del catálogo de clientes no llega a Bronze; política reject-affected.' },
    ],
    stage: GATE_VIEW, stages: [GATE_VIEW],
    conclusion: 'El resultado de cada validación y la decisión del gate son cosas distintas: la decisión combina la severidad, el nivel (registro o conjunto) y la política de promoción. La ausencia de evidencia nunca equivale a cumplimiento, y una excepción autorizada deja avanzar al registro conservando su incumplimiento. Calculado, candidato y publicado son tres estados distintos de un producto.',
    limitations: [
      'Declarado pero no producido: el modelo define los resultados «error técnico» y «pendiente», pero el motor no los genera en ninguna validación. Un error técnico detiene la ejecución y se registra como fallo de la ejecución, no como resultado de una regla. Tampoco se usa el tipo de condición «regla de negocio». Se mantienen en el vocabulario para que ninguno cuente como cumplido.',
      'Decisión del escenario: ningún registro tiene solo avisos, porque el duplicado se aparta antes de validar. Por eso allow-warnings coincide aquí con la política por registro; con datos que tuvieran solo avisos la diferencia sería visible.',
      'El contrafactual de «sin evidencia como cumplida» se calcula en memoria con la función de decisión del motor; no es una ejecución real.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Principio general: el resultado de una validación y la decisión del gate son cosas distintas. La decisión combina la severidad de lo que falla, su nivel (registro o conjunto) y la política de promoción.',
      'Principio general: sin evidencia suficiente, error técnico y pendiente nunca cuentan como cumplido. Una condición bloqueante sin evidencia bloquea (o pide revisión) aunque la política sea por registro.',
      'Decisión del escenario: la regla referencial de cliente es bloqueante a nivel de registro y las demás reglas por registro son errores; el catálogo disponible es una condición bloqueante de conjunto. Con block-all y require-review esa regla referencial detiene todo el conjunto.',
      'Decisión del escenario: la concesión GR-001 exceptúa solo la fecha estricta de R06 en Bronze → Silver. No se pueden exceptuar los problemas estructurales ni el importe negativo (las devoluciones quedan fuera del caso).',
      'Limitación: allow-warnings se parece a la política por registro en este escenario porque ningún registro tiene solo avisos (el duplicado se aparta antes de validar); en datos con avisos la diferencia sería visible.',
      'Limitación: el contrafactual de «sin evidencia como cumplida» se calcula en memoria con la función de decisión del motor; no es una ejecución real. El SQL es un listado ilustrativo y la aplicación solo simula estos conceptos.',
    ],
  },
  elementKeys: {
    'gate:checks': 'Evidencia · definición de cada validación, severidad y valores de origen de los registros',
    'gate:results': 'Conclusión · resultado de cada validación (cumplido, incumplido, no aplicable, sin evidencia, error técnico, pendiente)',
    'gate:decision': 'Conclusión · decisión agregada del gate, registros promovidos y retenidos, y razones',
    'gate:publication': 'Conclusión · estado del producto: calculado, candidato y publicado',
    'gate:contrast': 'Conclusión · decisión si la ausencia de evidencia se contara como cumplimiento frente a la decisión real',
  },
  scenarios: {
    [CH07_SIN_EVIDENCIA]: {
      label: 'v1 sin la entrega del catálogo: la condición bloqueante de catálogo queda sin evidencia',
      accepts: [],
      run: () => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1.filter((d) => d.dataset !== 'bronze.clientes_raw'), policy: 'reject-affected' }),
    },
  },
  questions: [
    q('q7-1', 7, 'Con la política por registro hay tres validaciones incumplidas. ¿Qué decide el gate y qué ocurre con R01?',
      'Distinguir el resultado de cada validación de la decisión agregada y explicar qué avanza con la política por registro.',
      'Bronze → Silver evalúa ocho ventas: R05 incumple el importe no negativo, R06 la fecha estricta y R07 la referencia al catálogo (bloqueante a nivel de registro).',
      'Elija la variante «Por registro (reject-affected)», avance hasta la decisión del gate y compare la matriz de validaciones con la pestaña «Decisión del gate».',
      'La decisión es parcial: el gate promueve los cuatro registros sin problemas (R01, R02, R04 y R08) y retiene R05, R06 y R07. Hay validaciones incumplidas pero ninguna condición bloqueante de conjunto, así que el gate no bloquea todo; R01 avanza porque sus validaciones se cumplen, no por estar «cerca» de las que fallan.',
      'La decisión no es la suma de los resultados: depende de la severidad, del nivel (registro o conjunto) y de la política. Con esta política cada registro responde por sí mismo.',
      ['Creer que una sola validación incumplida bloquea siempre todo el conjunto.', 'Creer que la decisión del gate es la misma cosa que el resultado de una validación.'],
      ['gate:checks'], ['gate:results', 'gate:decision', ...ALL_CONCLUSIONS]),
    q('q7-2', 7, 'Con la política block-all, ¿qué decide el gate y qué se calcula, qué queda como candidato y qué se publica?',
      'Predecir la decisión de una política estricta y distinguir calculado, candidato y publicado.',
      'Es el mismo conjunto de ocho ventas con una política que bloquea ante cualquier condición bloqueante, sea de registro o de conjunto.',
      'Elija la variante «Estricta (block-all)», avance hasta el final y revise las pestañas «Decisión del gate» y «Calculado · candidato · publicado».',
      'El gate Bronze → Silver queda bloqueado porque la regla referencial de R07 es bloqueante: ningún registro avanza (los siete candidatos quedan retenidos; los tres que incumplen entran además a la cuarentena), los gates siguientes no llegan a evaluarse, Gold no se calcula, no hay candidato ni versión publicada, y los indicadores quedan «no disponibles» (no en cero).',
      'Calculado, candidato y publicado son tres estados distintos: un producto bloqueado en el primer gate no llega a calcularse, y una cifra que no se calculó no es cero.',
      ['Creer que con block-all se publica un Gold vacío con indicadores en cero.', 'Creer que Gold se calcula y solo se oculta a los consumidores.'],
      ['gate:checks'], ['gate:decision', 'gate:publication', 'metrics:gold', ...ALL_CONCLUSIONS]),
    q('q7-3', 7, 'El catálogo de clientes no llegó. ¿Puede el gate Bronze → Silver tratar esa condición como cumplida?',
      'Demostrar que una condición bloqueante sin evidencia suficiente no equivale a una cumplida.',
      'La condición bloqueante de catálogo exige que exista evidencia del catálogo de clientes. La entrega del catálogo no llegó a Bronze y la política es la de excluir solo a los afectados.',
      'Elija la variante «Catálogo ausente», avance hasta la decisión del gate y compare, en la pestaña «Sin evidencia ≠ cumplido», la decisión real con el contrafactual.',
      'No. La condición queda en «sin evidencia suficiente», que no es un cumplimiento, y como es bloqueante de conjunto el gate decide bloqueada aunque la política sea por registro: ningún registro avanza. Si la ausencia de evidencia se contara como cumplida, el gate promovería cinco registros, incluido R07, cuyo cliente C99 ni siquiera se puede verificar sin catálogo.',
      '«No hay evidencia de que falle» no es «hay evidencia de que cumple». Tratar la ausencia como éxito dejaría pasar datos que nadie validó.',
      ['Creer que lo que no se pudo comprobar se da por cumplido.', 'Creer que la política por registro evita siempre el bloqueo del conjunto.'],
      ['gate:checks'], ['gate:results', 'gate:decision', 'gate:contrast', ...ALL_CONCLUSIONS]),
    q('q7-4', 7, 'El Data Steward autoriza la excepción GR-001 para R06. ¿Cómo se rotula R06 y qué cifra publica Gold?',
      'Explicar qué conserva y qué cambia una excepción autorizada frente a una validación cumplida.',
      'La concesión GR-001 exceptúa la fecha estricta de R06 (31/11/2026) en Bronze → Silver; R05 y R07 no tienen concesión.',
      'Elija la variante «Con excepción autorizada (GR-001)», avance hasta el final y mire el resultado de R06 en la matriz, la decisión del gate y el producto publicado.',
      'R06 avanza, pero conserva su incumplimiento original y se rotula «por excepción» (referencia GR-001): no se vuelve «cumplido». R05 (no exceptuable) y R07 siguen retenidos, la decisión es parcial y Gold publica 320.000 con calidad «con excepciones», no «sin observaciones».',
      'Una excepción autoriza a avanzar, no borra el hallazgo: el incumplimiento queda visible y el producto lo declara, de modo que el consumidor sabe que parte de su cifra salió de una excepción.',
      ['Creer que la excepción corrige el dato o marca la validación como cumplida.', 'Creer que una concesión permite exceptuar cualquier regla o registro.'],
      ['gate:checks'], ['gate:results', 'gate:decision', 'gate:publication', 'metrics:gold', ...ALL_CONCLUSIONS]),
  ],
};
