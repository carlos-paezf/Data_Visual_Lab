import { engineModel, type EngineModel } from '../../state/model';
import { grantsModel } from '../../state/models/grants';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { CAMPAIGN_REQUEST, campaignEvents } from './d2common';
import { list, plural } from '../format';

export const CH7_VARIANTS: readonly Variant[] = [
  { id: 'm01', label: 'M01 · Finalidad compatible: permitida con obligación', scenario: 'ch7', request: 'M01',
    note: 'La solicitud de referencia: el analista pide el agregado con una finalidad que la política admite. Es el punto de comparación de las demás variantes.' },
  { id: 'm02', label: 'M02 · Misma persona, finalidad incompatible', scenario: 'ch7', request: 'M02',
    note: 'Misma persona y mismo recurso que M01 con otra finalidad: enseña que un permiso sin finalidad compatible se deniega por defecto.' },
  { id: 'm03', label: 'M03 · Finalidad no admitida por la columna', scenario: 'ch7', request: 'M03',
    note: 'La columna pedida solo admite ciertas finalidades: enseña que la finalidad se compara con la de cada columna, no solo con la del rol.' },
  { id: 'm13a', label: 'M13a · Excepción con alcance y vigencia', scenario: 'ch7', request: 'M13a',
    note: 'Una excepción aprobada permite una lectura que la política no permitía: enseña que la excepción también tiene finalidad y vigencia, y que no cambia la política.' },
  { id: 'inc3', label: 'Incidente 3 · Uso distinto de la finalidad decidida', scenario: 'ch7', request: CAMPAIGN_REQUEST,
    note: 'La decisión fue para una finalidad y el uso registrado fue otro: enseña que la finalidad se decide al pedir pero también se cumple al usar.' },
];

/** Guion del capítulo 7: M01, M02, M03 y la excepción de M13, más el incidente 3 con la solicitud de la campaña. */
export const CH7_SCRIPT = defineScript({ cases: ['M01', 'M02', 'M03', 'M13'], extraEvents: campaignEvents() });

const MODEL = (request: string): EngineModel => engineModel(runScript(CH7_SCRIPT), request);
const M = { m01: MODEL('M01'), m02: MODEL('M02'), m03: MODEL('M03'), m13a: MODEL('M13a'), inc3: MODEL(CAMPAIGN_REQUEST) } as const;

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const deviation = () => runScript(CH7_SCRIPT).findings.purposeDeviations[0];
const exception = () => grantsModel(runScript(CH7_SCRIPT)).rows.find((r) => r.kind === 'excepcion');

/** Lo que el candado oculta: resultado, razones y obligaciones en el motor, las decisiones de la línea temporal y el comparador. */
const REVEALS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'grants:scope', 'grants:evaluations', 'grants:states', 'comparator:view', ...NARRATIVE_KEYS];

export const ch07: ChapterModule = {
  script: CH7_SCRIPT,
  chapter: {
    id: 7, title: 'Privacidad y finalidad', opens: 'end',
    objective: 'Reconocer que la finalidad declarada es parte de la solicitud: un permiso sin finalidad compatible se deniega, y una finalidad decidida puede no ser la que luego se usa.',
    guide: '¿Para qué se pidió el dato, y para qué se usó?',
    intro: 'Tener permiso sobre un dato no basta: el permiso es para un propósito. El motor compara la finalidad de la solicitud con la que admite cada política y cada columna; si ninguna coincide, deniega por defecto. Una excepción aprobada también tiene finalidad y vigencia, y no cambia la política. Y la finalidad decidida al pedir puede no ser la que se usa después: el incidente 3 lo muestra con una campaña que lee con un propósito y usa el dato con otro. Compare las cinco variantes. Las políticas del simulador son ficticias y no afirman cumplimiento de ninguna norma.',
    prerequisite: 'Capítulo 1: la cadena solicitud, decisión, obligación y evidencia.',
    variants: CH7_VARIANTS,
    stages: ['engine', 'comparator', 'grants'],
    terms: { core: ['purpose-limitation', 'data-subject-consent'], support: ['data-subject', 'default-deny', 'policy-obligation', 'fitness-for-purpose'] },
    conclusion: ({ facts: m, variant }) => {
      if (variant.id === 'inc3') {
        const d = deviation();
        return d ? `${m.request.id}: la decisión fue «${m.decision.label}» para ${d.decided ?? 'ninguna finalidad'}, pero el registro de uso anotó ${d.used}. La política decidió una finalidad y el uso fue otro: autorizar una lectura no autoriza cualquier uso posterior. Detectarlo exige comparar el uso con la decisión.` : `${m.request.id}: el uso registrado coincide con la finalidad decidida.`;
      }
      if (variant.id === 'm13a') {
        const ex = exception();
        return `${m.request.id}: la decisión fue «${m.decision.label}» (razón principal: ${principal(m)}). La excepción ${ex?.id ?? ''} permite esta lectura solo para ${list(ex?.scope.purposes ?? [])}, entre t = ${ex?.from} y t = ${ex?.to}. La política no cambió: la excepción es un permiso acotado en alcance, finalidad y tiempo.`;
      }
      return `${m.request.id}: finalidad ${m.request.purpose ?? 'sin finalidad'}; ${plural(m.targeted.length, 'política apuntó', 'políticas apuntaron')} a la solicitud y la decisión fue «${m.decision.label}» (razón principal: ${principal(m)}). La finalidad forma parte de la solicitud: sin una finalidad compatible no hay permiso.`;
    },
    limitations: [
      'El simulador compara la finalidad declarada con la admitida; no verifica el uso real de los datos fuera de lo que registra el punto de aplicación.',
      'Las finalidades son una lista cerrada y ficticia. Una base legal real tiene matices que aquí no se modelan.',
      'Analogía pedagógica; no implementa la ley. La Ley 1581 de 2012 (art. 4) recoge, en el literal b, el principio de finalidad (el tratamiento obedece a una finalidad legítima, informada al Titular) y, en el literal f, el de acceso y circulación restringida. Fuente: http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir M02, pida predecir qué cambia respecto de M01 si es la misma persona.',
      'M03: la finalidad se compara también con la de cada columna. Pregunte qué columna lo impide.',
      'M13a: una excepción no es una política nueva. Marque su alcance, su finalidad y su vigencia en la vista de concesiones de acceso («Autorizaciones»).',
      'Incidente 3: la decisión fue correcta y el uso no. Pregunte qué control lo habría detectado.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Abra el capítulo en modo Exploración. Use la vista «Motor de políticas» para la decisión y «Autorizaciones» para las excepciones.', 'Recuerde que las políticas son ficticias y los datos, sintéticos.'],
    steps: [
      'Pregunta inicial: «si alguien tiene permiso para leer un dato, ¿puede usarlo para cualquier cosa?». Deje que el grupo la responda.',
      'Compare M01 y M02: misma persona, otra finalidad. Pida predecir la decisión.',
      'M03: la finalidad también se compara con la de cada columna.',
      'M13a: abra la vista de autorizaciones y lea el alcance de la excepción, su finalidad y su vigencia.',
      'Cierre con el incidente 3: la decisión no cambia, pero el uso registrado sí.',
    ],
    discuss: ['¿Quién verifica que el uso coincide con la finalidad declarada?', '¿Qué diferencia hay entre una excepción y una política nueva?'],
    pitfalls: ['Creer que el rol basta para leer con cualquier finalidad.', 'Creer que una excepción modifica la política, o que no caduca.'],
    assess: ['El estudiante explica por qué una misma persona recibe decisiones distintas según la finalidad.', 'Distingue la finalidad decidida de la finalidad usada.'],
  },
  questions: [
    q('q7-1', 7, '¿Por qué {{v:m02}} se deniega si lo pide la misma persona que en {{v:m01}} y sobre el mismo recurso?',
      'Reconocer que un permiso sin finalidad compatible se deniega.',
      'Dos solicitudes de la misma persona sobre el mismo recurso reciben decisiones opuestas. Cambia un solo dato de la solicitud.',
      'Abra {{v:m02}} y compare su tarjeta de solicitud con la de {{v:m01}}; después mire qué políticas apuntan a cada una.',
      `Cambió la finalidad (${M.m02.request.purpose}, frente a ${M.m01.request.purpose}). ${M.m02.targeted.length === 0 ? `Ninguna de las ${M.m02.totalPolicies} políticas` : 'Ninguna política'} admite esa finalidad para ese analista y, sin un permiso con finalidad compatible, el motor deniega por defecto (razón principal: ${principal(M.m02)}).`,
      'La finalidad es parte de la solicitud: el permiso se concede para un propósito, no para una persona en abstracto.',
      ['Creer que el rol del analista basta para cualquier lectura.', 'Creer que toda denegación necesita una regla que la prohíba.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['default-deny', 'denegación por defecto']),
    q('q7-2', 7, 'En {{v:m03}} el analista pide columnas de la tabla de clientes con una finalidad comercial. ¿Qué compara el motor además de la persona y la tabla?',
      'Entender que la finalidad se compara con la de cada columna pedida.',
      'La solicitud incluye una columna sensible entre las pedidas. Ningún permiso aplica a esta lectura con esa finalidad.',
      'Abra {{v:m03}} y compare las columnas pedidas con la política que aplica en la tarjeta de solicitud.',
      `Decide ${M.m03.targeted.find((p) => p.effect === 'deny')?.id ?? 'una política de denegación'}: la columna pedida solo admite ciertas finalidades y ${M.m03.request.purpose} no figura entre ellas. Ningún permiso aplica a la tabla con esta finalidad (el motor también deniega por defecto) y, aunque existiera uno, D-FINALIDAD prevalecería (razón principal: ${principal(M.m03)}). No se entrega nada.`,
      'La finalidad se compara con la de cada columna. Una columna que no admite la finalidad de la solicitud basta para negar toda la lectura.',
      ['Creer que un permiso sobre la tabla cubriría todas sus columnas.', 'Creer que se entregan las columnas permitidas y se omite la otra.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['rule-deny']),
    q('q7-3', 7, 'En {{v:m13a}} se permite una lectura que la política no permitía. ¿Qué acota esa excepción y cambió la política?',
      'Distinguir una excepción acotada de una política nueva.',
      'Una persona aprobó una excepción antes de la lectura. La política publicada sigue siendo la misma.',
      'Abra {{v:m13a}} y, en «Autorizaciones», lea el alcance y la vigencia de la excepción.',
      `La decisión fue «${M.m13a.decision.label}» (razón principal: ${principal(M.m13a)}). La excepción ${exception()?.id ?? ''} está acotada a ${list(exception()?.scope.purposes ?? [])} y a la vigencia entre t = ${exception()?.from} y t = ${exception()?.to}, y la aprobó ${exception()?.approvedBy ?? ''}. La política no cambió.`,
      'Una excepción tiene aprobador, alcance, finalidad y vigencia, y no modifica la política: cuando vence, la política vuelve a decidir sola.',
      ['Creer que una excepción reescribe la política.', 'Creer que una excepción no caduca.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['exception-permit']),
    q('q7-4', 7, 'En {{v:inc3}} la decisión se tomó para una finalidad. ¿Qué dice el registro de uso que no dice la decisión?',
      'Reconocer que una finalidad decidida puede no ser la finalidad usada.',
      'La solicitud viene del punto de aplicación de una campaña. Se decidió, se entregó y después se usó.',
      'Abra {{v:inc3}} y compare la finalidad de la solicitud con la que anota el registro de uso.',
      `La decisión se tomó para ${deviation()?.decided ?? 'una finalidad'} y el uso registrado fue ${deviation()?.used ?? 'otro'}. La entrega fue «${M.inc3.decision.label}» y nada en la decisión impide el cambio: hay que contrastar el uso con lo decidido.`,
      'La finalidad se declara al pedir, pero también se cumple al usar. Sin comparar uso y decisión, el cambio de finalidad pasa inadvertido.',
      ['Creer que la decisión correcta garantiza el uso correcto.', 'Creer que el registro de la decisión basta como evidencia del uso.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['uso registrado']),
  ],
  elementKeys: {
    'grants:scope': 'Conclusión · alcance de cada concesión de acceso y excepción: quién, qué, sobre qué y para qué finalidad',
    'grants:states': 'Conclusión · estado de cada concesión de acceso y excepción en cada instante',
    'grants:evaluations': 'Conclusión · decisión de las solicitudes que dependieron de una concesión de acceso o excepción',
    'comparator:view': 'Evidencia · vista del gobierno del dato: valores originales y protegidos',
  },
};
