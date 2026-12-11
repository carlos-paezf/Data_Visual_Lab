import { ASSET_LIST } from '../../domain';
import { engineModel, type EngineModel } from '../../state/model';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { fmtInt, list, plural } from '../format';

export const CH1_VARIANTS: readonly Variant[] = [
  { id: 'm01', label: 'M01 · Agregado permitido, con supresión', scenario: 'ch1', request: 'M01',
    note: 'Una solicitud que la política permite con una obligación: enseña que permitir no es entregar todo lo pedido y que alguien distinto de quien decidió ejecuta la obligación.' },
  { id: 'm02', label: 'M02 · Misma persona, otra finalidad: denegada', scenario: 'ch1', request: 'M02',
    note: 'La misma persona y la misma consulta que M01, con otra finalidad: enseña que la finalidad es parte de la solicitud y que, sin política que la permita, el motor deniega.' },
  { id: 'm03', label: 'M03 · Denegación expresa de una columna', scenario: 'ch1', request: 'M03',
    note: 'Una política de denegación que aplica por la finalidad de una columna: enseña que la denegación prevalece aunque la persona tenga permisos en otras solicitudes.' },
  { id: 'm21', label: 'M21 · Atributo ausente: condición indeterminada', scenario: 'ch1', request: 'M21',
    note: 'La condición de la política no se puede evaluar porque falta un atributo: enseña los tres valores de la condición y que «no sé» nunca concede el acceso.' },
];

/** Guion del capítulo 1: los casos de la matriz que lo forman (los eventos salen de `MATRIX`). */
export const CH1_SCRIPT = defineScript({ cases: ['M01', 'M02', 'M03', 'M21'] });

const MODEL = (request: string): EngineModel => engineModel(runScript(CH1_SCRIPT), request);
const M = { m01: MODEL('M01'), m02: MODEL('M02'), m03: MODEL('M03'), m21: MODEL('M21') } as const;

/** Finalidades que admite exponer una columna de `silver.clientes` (dato del catálogo, no escrito a mano). */
const purposesOf = (column: string): readonly string[] => ASSET_LIST.find((a) => a.id === 'silver.clientes')!.columns.find((c) => c.id === column)!.purposes;

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const obligationList = (m: EngineModel): string => m.obligations.map((o) => o.text).join('; ');
const effectList = (m: EngineModel): string => m.delivery.effects.map((e) => e.kind).join(', ');

export const ch01: ChapterModule = {
  script: CH1_SCRIPT,
  chapter: {
    id: 1, title: 'Fundamentos de gobernanza', opens: 'end',
    objective: 'Separar la gobernanza (quién define, aprueba, versiona y responde por la política) de la gestión (el motor que decide aplicando esa política y el punto de aplicación que ejecuta lo exigido), siguiendo una solicitud de datos desde que llega hasta la evidencia que deja.',
    guide: '¿Quién decidió lo que recibió el analista y quién hizo que lo recibiera así?',
    intro: 'La gobernanza no es una lista de reglas: es una cadena que se puede verificar. Una persona pide un dato con una finalidad; el motor de políticas busca qué políticas apuntan a esa solicitud, evalúa sus condiciones con tres valores (verdadera, falsa, indeterminada) y combina el resultado en una decisión. Ese motor (el punto de decisión) es gestión: aplica una política que la gobernanza definió, aprobó y versionó, y de la que responde. Después, el punto de aplicación ejecuta lo que la política exigió antes de entregar (otra tarea de gestión), y el registro de auditoría deja la evidencia. Todo lo que ve en pantalla sale de una ejecución del motor. Avance fase a fase, o retroceda al inicio, y compare las cuatro solicitudes. Las políticas del simulador son ficticias.',
    prerequisite: 'Idea general de las capas Bronze, Silver y Gold (Medallion), de la adecuación de un dato a su propósito (Data Quality) y de la procedencia de un dato (Data Lineage); aquí solo se citan.',
    variants: CH1_VARIANTS,
    stages: ['engine'],
    terms: { core: ['data-governance', 'data-management'], support: ['policy-decision-point', 'policy-enforcement-point', 'default-deny', 'deny-overrides', 'policy-obligation'] },
    conclusion: ({ facts: m }) => {
      const n = m.targeted.length;
      const policies = n === 0 ? 'ninguna política apuntó a la solicitud' : `${plural(n, 'política apuntó', 'políticas apuntaron')} a la solicitud (${list(m.targeted.map((p) => p.id))})`;
      const execution = m.obligations.length > 0
        ? `El punto de aplicación ejecutó ${plural(m.obligations.length, 'obligación', 'obligaciones')} antes de entregar (${list(m.obligations.map((o) => o.text))}) y entregó ${plural(m.delivery.rowCount, 'fila', 'filas')}.`
        : m.delivery.delivered ? 'No había obligaciones que ejecutar: el punto de aplicación entregó el resultado.' : 'No había nada que ejecutar: el punto de aplicación no entregó ningún dato.';
      return `${m.request.id}: ${policies}; el motor, aplicando la política vigente, decidió «${m.decision.label}» (razón principal: ${principal(m)}). ${execution} El registro ${m.evidence.id} deja la evidencia. La gobernanza define la política, la gestión la aplica (decisión y aplicación) y el registro permite comprobar las dos cosas.`;
    },
    limitations: [
      'La cadena de este capítulo es de una sola solicitud: las demás vistas (roles, catálogo, comparador, auditoría, indicadores) llegan en los capítulos siguientes.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir M01, pida predecir si el analista recibe el agregado completo.',
      'M01: recorra las seis fases y marque en voz alta el paso de la decisión del motor a la aplicación por el punto de aplicación; ambas son gestión de una política que la gobernanza definió.',
      'M02: la misma persona y la misma consulta con otra finalidad. Pregunte qué cambió en la solicitud antes de mirar la política.',
      'M21: una condición indeterminada no es una condición falsa; ambas dejan sin acceso, por razones distintas.',
      'Cierre: la gobernanza define y responde por la política, la gestión la aplica y la evidencia permite comprobarlo.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo en modo Exploración: la cadena aparece completa. Use «Volver al inicio» para recorrerla fase a fase.', 'Tenga presente que las políticas del simulador son ficticias y los datos, sintéticos.'],
    steps: [
      'Pregunta inicial: «si un analista pide ventas por ciudad, ¿quién decide que las reciba y quién las prepara?». Deje que el grupo la responda antes de abrir la cadena.',
      'Recorra M01 fase a fase. Las primeras fases son la decisión (el motor aplica la política) y las dos siguientes la aplicación (el punto de aplicación ejecuta la obligación); la última deja la evidencia. La gobernanza no aparece en la ejecución: está en la política que se aplica.',
      'Cambie a M02: misma persona y misma consulta, otra finalidad. Pida predecir la decisión y luego compare.',
      'Cierre con M21 (condición indeterminada) y M03 (denegación expresa): en ambas la política protege aunque nadie ejecute nada.',
    ],
    discuss: ['¿Qué parte de la cadena pertenece a quien define la política y cuál a quien opera la plataforma?', '¿Qué pasaría si el punto de aplicación no consultara al motor de políticas?'],
    pitfalls: ['Creer que una política «filtra» los datos: solo decide y declara obligaciones.', 'Creer que permitir es entregar todo lo pedido, o que un atributo ausente es lo mismo que un atributo falso.'],
    assess: ['El estudiante nombra qué decidió la política y qué ejecutó el punto de aplicación en una solicitud.', 'Explica por qué la finalidad cambia la decisión y qué significa «indeterminada».'],
  },
  questions: [
    q('q1-1', 1, 'En {{v:m01}}, ¿qué decidió la política y qué ejecutó el punto de aplicación antes de entregar?',
      'Separar la decisión del motor de la aplicación de la obligación en una misma solicitud, ambas como gestión de una política definida por la gobernanza.',
      'Un analista comercial pide el agregado de ventas por ciudad declarando su finalidad. Entre la solicitud y el resultado hay dos papeles distintos: el motor que decide y el punto de aplicación que ejecuta.',
      'Abra {{v:m01}} y recorra las fases: las primeras son la decisión y la cuarta y la quinta, la aplicación. Anote qué produce cada una.',
      `La política decidió «${M.m01.decision.label}» (razón principal: ${principal(M.m01)}) y declaró ${plural(M.m01.obligations.length, 'obligación', 'obligaciones')}: ${obligationList(M.m01)}. El punto de aplicación ejecutó ${effectList(M.m01)} y entregó ${plural(M.m01.delivery.rowCount, 'fila', 'filas')}; ${plural(M.m01.delivery.suppressedGroups, 'grupo no llegó', 'grupos no llegaron')} al resultado. Quien decide no es quien ejecuta.`,
      'La gobernanza define, aprueba y versiona la regla, y responde por ella; la gestión (el motor y el punto de aplicación) la cumple. Una política sin un punto de aplicación que la ejecute no protege nada, y un punto de aplicación sin política no sabe qué proteger.',
      ['Creer que la política «filtra» los datos: solo decide y declara la obligación; la aplica el punto de aplicación.', 'Creer que permitir significa entregar todo lo pedido.'],
      ['request:card', 'request:policies'],
      ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', ...NARRATIVE_KEYS],
      ['PERMIT+O', 'suppress-small-groups', 'Suprimir grupos']),
    q('q1-2', 1, '¿Por qué {{v:m02}} se deniega si pide lo mismo que {{v:m01}} y lo pide la misma persona?',
      'Reconocer la finalidad como parte de la solicitud y la denegación por defecto.',
      'Las dos solicitudes piden el mismo recurso con la misma persona. Solo cambia un dato de la solicitud.',
      'Abra {{v:m02}} y compare su tarjeta de solicitud con la de {{v:m01}}; después mire cuántas políticas apuntan a cada una.',
      `Cambió la finalidad (${M.m02.request.purpose}). ${M.m02.targeted.length === 0 ? `Ninguna de las ${fmtInt(M.m02.totalPolicies)} políticas` : 'Ninguna política que lo permita'} cubre a ese analista con esa finalidad y, sin una política que lo permita, el motor deniega por defecto. No hay obligaciones ni entrega: no hay nada que ejecutar.`,
      'La finalidad es parte de la solicitud: una misma persona y un mismo recurso reciben decisiones distintas según el propósito declarado. Lo que ninguna política permite expresamente se deniega.',
      ['Creer que el rol del analista basta para permitir cualquier lectura.', 'Creer que una denegación necesita una regla de denegación: aquí no aplicó ninguna regla.'],
      ['request:card', 'request:policies'],
      ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', ...NARRATIVE_KEYS],
      ['default-deny', 'denegación por defecto', 'DENY']),
    q('q1-3', 1, 'En {{v:m21}} se pide el mismo agregado, pero al analista no le consta el área que exige la política. ¿La política lo permite, lo niega o no puede decidir, y qué hace el motor?',
      'Distinguir una condición indeterminada de una condición falsa.',
      'La política que cubre esta lectura exige un atributo del analista. En esta solicitud el atributo no está registrado.',
      'Abra {{v:m21}}, lea el estado de la política en la tarjeta de solicitud y después la fase de condición.',
      `La política no puede decidir: su condición es indeterminada porque falta el atributo ${M.m21.targeted[0]?.missing ?? 'del analista'}. Una condición indeterminada no concede el acceso, así que el motor deniega (razón principal: ${principal(M.m21)}). No hay obligaciones ni entrega.`,
      'Con tres valores, «no sé» es distinto de «falso»: ambos dejan sin acceso, pero por razones diferentes y con consecuencias distintas para quien corrige el dato que falta.',
      ['Creer que un atributo ausente equivale a «falso».', 'Creer que ante la duda el motor concede.'],
      ['request:card', 'request:policies'],
      ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', ...NARRATIVE_KEYS],
      ['indeterminate(area)', 'DENY']),
    q('q1-4', 1, 'En {{v:m03}} el analista pide el correo de los clientes con la finalidad de análisis comercial. ¿Qué política decide y por qué columna?',
      'Reconocer una política de denegación que prevalece por la finalidad de una columna.',
      'Entre las columnas pedidas hay una cuya clasificación solo admite ciertas finalidades.',
      'Abra {{v:m03}} y compare las columnas pedidas con la política que aplica en la tarjeta de solicitud.',
      `Decide ${M.m03.targeted.find((p) => p.effect === 'deny')?.id ?? 'una política de denegación'}, una política de denegación: el correo es una columna confidencial que solo admite exponerse para ${list(purposesOf('correo'))}, no para ${M.m03.request.purpose}. La denegación prevalece y el motor deniega (razón principal: ${principal(M.m03)}).`,
      'Una política de denegación aplica por la finalidad de la columna y prevalece sobre cualquier permiso: el mismo analista recibe un agregado en otra solicitud, pero no esta columna con esta finalidad.',
      ['Creer que un permiso sobre una tabla cubre todas sus columnas.', 'Creer que la finalidad solo es una etiqueta y no cambia la decisión.'],
      ['request:card', 'request:policies'],
      ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', ...NARRATIVE_KEYS],
      ['rule-deny', 'DENY']),
  ],
  elementKeys: {
    'request:card': 'Evidencia · tarjeta de solicitud: sujeto, recurso, finalidad y contexto',
    'request:policies': 'Evidencia · políticas que aplican a la solicitud con su estado de tres valores',
    'engine:target': 'Evidencia · fase objetivo: qué políticas apuntan a la solicitud',
    'engine:condition': 'Evidencia · fase condición: valor de verdad de cada condición',
    'engine:combine': 'Conclusión · fase combinación: la decisión y sus razones',
    'engine:obligations': 'Conclusión · fase obligaciones: lo que se exige antes de entregar',
    'engine:delivery': 'Conclusión · fase entrega: lo que recibió quien pidió el dato',
    'engine:evidence': 'Evidencia · fase evidencia: el identificador del registro de auditoría',
    'audit:record': 'Conclusión · resultado y razones guardados en el registro de auditoría',
    'card:decision': 'Conclusión · decisión en la tarjeta de solicitud',
    'card:reasons': 'Conclusión · razones de la decisión en la tarjeta de solicitud',
    'card:obligations': 'Conclusión · obligaciones en la tarjeta de solicitud',
  },
};
