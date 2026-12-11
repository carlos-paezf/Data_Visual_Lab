import { engineModel, type EngineModel } from '../../state/model';
import { indicatorsModel, type IndicatorsModel } from '../../state/models/indicators';
import { runScript } from '../../state/script';
import { list, plural } from '../format';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { CH15_BASELINE, CH15_SCRIPT } from './ch15.script';

export { CH15_SCRIPT, CH15_BASELINE };

/**
 * Capítulo 15 · Indicadores y madurez (agente D3, Incremento D). Casos de la matriz: M01, M03, M05, M09 y M26 (el incidente 1,
 * permisos excesivos). Las cifras salen del panel de métricas; el índice de mínimo privilegio se compara con una ejecución de referencia
 * sin el rol de más (`CH15_BASELINE`). Los modelos de madurez se citan solo como concepto.
 */
export const CH15_VARIANTS: readonly Variant[] = [
  { id: 'm26sin', label: 'M26 · Sin el rol de más', scenario: 'ch15', request: 'M26-sin-rol',
    note: 'La solicitud previa de M26: sin el rol de más se deniega. Es el punto de partida del índice de mínimo privilegio.' },
  { id: 'm26con', label: 'M26 · Con el rol de más (incidente 1)', scenario: 'ch15', request: 'M26-con-rol',
    note: 'Con un rol asignado de más la solicitud se permite: crece lo alcanzable y se ejerce una parte, y el índice de mínimo privilegio se mueve. Compare cuánto crece cada término y no solo el cociente.' },
  { id: 'm01', label: 'M01 · Una decisión que se cuenta', scenario: 'ch15', request: 'M01',
    note: 'Cada decisión alimenta contadores del panel: los indicadores se derivan de la ejecución, no se escriben a mano.' },
  { id: 'm03', label: 'M03 · Una denegación que se cuenta', scenario: 'ch15', request: 'M03',
    note: 'Las denegaciones se cuentan por razón: un número alto no dice si el control funciona bien o mal sin leer su definición y límites.' },
];

const RUN = runScript(CH15_SCRIPT);
const BASE = runScript(CH15_BASELINE);
const I = (): IndicatorsModel => indicatorsModel(RUN, BASE);
const E = (id: string): EngineModel => engineModel(RUN, id);
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const metric = (id: string) => I().groups.flatMap((g) => g.metrics).find((m) => m.id === id);
const val = (id: string): string => metric(id)?.display ?? 'sin dato';

const EVIDENCE = ['request:card'];
const DECISION_KEYS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record'];
const GROUPS = ['indicators:catalog', 'indicators:requests', 'indicators:authorizations', 'indicators:lifecycle', 'indicators:privilege', 'indicators:maturity', 'quality:gate', 'quality:fitness'];

export const ch15: ChapterModule = {
  script: CH15_SCRIPT,
  chapter: {
    id: 15, title: 'Indicadores y madurez', opens: 'end',
    objective: 'Leer un panel de indicadores de gobernanza de datos con su definición y sus límites, ver cómo un incidente (permisos excesivos) mueve el índice de mínimo privilegio, y situar la madurez como concepto sin puntuarla.',
    guide: '¿Qué dice un indicador y qué no dice?',
    intro: 'Un panel de indicadores resume la operación de la gobernanza de datos: activos con Owner, decisiones por resultado, concesiones de acceso, cobertura de auditoría. Cada indicador viene con su definición y sus límites: un número sin ellos engaña. Cuando falta el dato para calcularlo, vale nulo y explica por qué; un nulo no es un cero. El incidente 1 (un rol asignado de más) permite ver un indicador moverse: el índice de mínimo privilegio cambia porque crece lo alcanzable y lo ejercido, y puede incluso subir porque el privilegio de más se ejerce; el exceso lo detecta la revisión de accesos, no el índice. Conviene leer los dos términos del cociente y no solo el resultado. La madurez se cita como concepto: el simulador no la puntúa ni afirma alineación formal con ningún marco. Las políticas son ficticias.',
    prerequisite: 'La auditoría y las autorizaciones de los capítulos anteriores; aquí solo se citan.',
    variants: CH15_VARIANTS,
    stages: ['indicators', 'engine'],
    terms: { core: ['governance-metric', 'least-privilege'], support: ['maturity-model', 'default-deny'] },
    conclusion: ({ facts: m, variant }) => {
      const i = I();
      const p = i.privilege;
      const index = variant.id === 'm26sin' && p.baseline
        ? `El índice de mínimo privilegio es ${p.baseline.display} (línea base, sin el incidente 1; con el incidente puede subir porque el privilegio se ejerce, y el exceso lo detecta la revisión de accesos)`
        : `El índice de mínimo privilegio es ${p.current.display}${p.baseline ? ` (sin el incidente 1: ${p.baseline.display})` : ''}`;
      return `${m.request.id}: ${m.decision.label}. ${index}; ${plural(i.nulls.length, 'indicador no tiene valor', 'indicadores no tienen valor')} y cada uno explica por qué. Un indicador es una señal para revisar, no un veredicto, y la madurez no se puntúa aquí.`;
    },
    limitations: [
      'El índice de mínimo privilegio depende de la longitud de la ejecución: pocas solicitudes dan un índice bajo sin que haya un problema.',
      'DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez se citan solo como conceptos: el simulador no afirma alineación formal con ninguno.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida primero un pronóstico: ¿sube o baja el índice si se asigna un rol de más y se ejerce? Puede subir, porque el privilegio se ejerce; el exceso lo detecta la revisión de accesos, no el índice.',
      'M26: compare las dos variantes y el desglose de cuádruplas alcanzables y usadas.',
      'Recorra los nulos y lea la razón de cada uno.',
      'Cierre con la nota de madurez: concepto, no puntuación.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Abra el panel de indicadores: aparece la ejecución completa.', 'Tenga a mano la comparación con y sin el incidente 1.'],
    steps: [
      'Pregunta inicial: «si todos los indicadores están verdes, ¿la gobernanza de datos funciona?».',
      'Recorra los grupos del panel y lea la definición y los límites de cada indicador.',
      'Compare M26 sin rol y con rol de más: el índice de mínimo privilegio y sus dos términos.',
      'Lea los nulos y la nota de madurez.',
    ],
    discuss: ['¿Qué indicador agregaría su organización y qué no mediría?', '¿Qué decisión tomaría con un índice de mínimo privilegio bajo?'],
    pitfalls: ['Tomar un indicador como veredicto.', 'Confundir un nulo con un cero.', 'Creer que el simulador evalúa madurez.'],
    assess: ['El estudiante explica qué crece con el rol de más, hacia dónde se mueve el índice y qué no prueba.', 'Distingue un nulo de un cero.'],
  },
  questions: [
    q('q15-1', 15, 'En {{v:m26sin}} aún no se asignó el rol de más. ¿Cuál es el índice de mínimo privilegio y qué significa?',
      'Leer el índice de mínimo privilegio como cociente de cuádruplas usadas y alcanzables.',
      'El índice relaciona lo que se ejerció con lo que era posible ejercer.',
      'Abra {{v:m26sin}}, vaya al bloque de mínimo privilegio y lea la ejecución de referencia.',
      `El valor actual en esta solicitud, antes del incidente 1 (línea base), es ${I().privilege.baseline ? `${I().privilege.baseline!.display}, con ${plural(I().privilege.baseline!.reachable, 'cuádrupla alcanzable', 'cuádruplas alcanzables')} y ${plural(I().privilege.baseline!.used, 'usada', 'usadas')}` : 'sin referencia'}. Dice cuánto de lo posible se usa; un valor bajo pide revisar, no prueba una falla.`,
      'El índice es un cociente: depende de lo alcanzable y de lo ejercido.',
      ['Creer que un índice bajo es siempre una falla.'],
      EVIDENCE, [...GROUPS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['línea base']),
    q('q15-2', 15, 'En {{v:m26con}} se asignó el rol de más. ¿Cómo cambia el índice de mínimo privilegio y qué crece más, lo alcanzable o lo ejercido?',
      'Ver el efecto del incidente 1 sobre el indicador.',
      'El rol añade lo que ese sujeto puede alcanzar, y la solicitud ejerce una parte.',
      'Abra {{v:m26con}} y compare el bloque de mínimo privilegio con y sin el incidente.',
      `El índice pasa de ${I().privilege.baseline?.display ?? 'sin referencia'} a ${I().privilege.current.display}: el incidente añade ${plural(I().privilege.addedReachable ?? 0, 'cuádrupla alcanzable', 'cuádruplas alcanzables')} y ${plural(I().privilege.addedUsed ?? 0, 'usada', 'usadas')}. La revisión de accesos señala ${list(I().privilege.excess.map((x) => `${x.subject} con ${x.role}`))}. El motor decide «${E('M26-con-rol').decision.label}» (${principal(E('M26-con-rol'))}).`,
      'El indicador cambia porque crece lo alcanzable y lo ejercido, y puede subir porque el privilegio se ejerce; no dice si hubo un uso indebido. El exceso lo detecta la revisión de accesos.',
      ['Creer que el índice siempre baja con permisos excesivos: depende de si el rol de más también se ejerce.', 'Creer que el índice prueba un acceso indebido.'],
      EVIDENCE, [...GROUPS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['custodian']),
    q('q15-3', 15, 'Con {{v:m01}} mire los indicadores sin valor. ¿Qué hay que leer antes de interpretar un nulo?',
      'No confundir un indicador nulo con un cero.',
      'Un indicador sin datos suficientes se muestra como nulo con su motivo.',
      'Abra {{v:m01}} y recorra los grupos del panel en busca de indicadores sin valor.',
      `${plural(I().nulls.length, 'indicador no tiene valor', 'indicadores no tienen valor')}${I().nulls.length ? `: ${list(I().nulls.map((n) => n.label))}` : ''}. Se lee la razón que cada uno explica: sin datos, el valor no es cero, es desconocido.`,
      'Un nulo declara que no hay base para calcular; un cero es una medición.',
      ['Creer que nulo significa cero.'],
      EVIDENCE, [...GROUPS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['desconocido']),
    q('q15-4', 15, 'Con {{v:m03}} se cuenta una denegación por regla. ¿Cuántas denegaciones hay y qué no dice ese número?',
      'Leer un contador con su definición y sus límites.',
      'Las denegaciones se cuentan por razón principal.',
      'Abra {{v:m03}} y lea el indicador de solicitudes denegadas con su definición y sus límites.',
      `Hay ${val('requests-deny')} solicitudes denegadas en la ejecución. Un número de denegaciones no distingue si el control funciona bien (bloquea lo que debe) o mal (bloquea de más); eso lo dicen los límites del indicador. M03 se denegó por ${principal(E('M03'))}.`,
      'Un contador no es un veredicto: sin su definición y límites, el mismo número sirve para decir cosas opuestas.',
      ['Creer que menos denegaciones es mejor gobernanza.'],
      EVIDENCE, [...GROUPS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['sin veredicto', 'rule-deny']),
    q('q15-5', 15, '¿Qué puntuación de madurez da el panel y qué marcos cita?',
      'Distinguir concepto de madurez de puntuación.',
      'La madurez es un marco para ubicar capacidades, no un indicador del panel.',
      'Abra {{v:m01}} y lea la nota de madurez del panel.',
      'Ninguna: el panel no puntúa madurez. Cita DAMA-DMBOK, ISO/IEC 38505 y los modelos de madurez solo como conceptos y declara que no hay alineación formal.',
      'Citar un marco como concepto no es evaluarlo: el simulador no certifica ni puntúa.',
      ['Creer que el simulador alinea la gobernanza con un estándar.'],
      EVIDENCE, [...GROUPS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['sin alineación formal', 'no puntúa']),
  ],
  elementKeys: {
    'indicators:catalog': 'Conclusión · indicadores del catálogo: activos con Owner y columnas clasificadas',
    'indicators:requests': 'Conclusión · indicadores de solicitudes: resultados, denegaciones y obligaciones',
    'indicators:authorizations': 'Conclusión · indicadores de autorizaciones y excepciones',
    'indicators:lifecycle': 'Conclusión · indicadores del ciclo de vida: retención y diferidos',
    'indicators:privilege': 'Conclusión · índice de mínimo privilegio y su desglose',
    'indicators:maturity': 'Conclusión · nota sobre madurez',
  },
};
