import { MATRIX, CONSUMERS, type Request, type ScenarioEvent } from '../../domain';
import { engineModel, type EngineModel } from '../../state/model';
import { permissionsModel } from '../../state/models/permissions';
import { defineScript, runScript } from '../../state/script';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT, ENGINE_LIMIT, q, type ChapterModule, type Variant } from './common';
import { ENGINE_REVEALS, REQUEST_EVIDENCE } from './ch02.shared';
import { list, plural } from '../format';

/**
 * Capítulo 6 · RBAC y ABAC (agente D1, Incremento D). Casos M01, M02, M05 y M21 más la petición de la campaña de marketing bajo
 * la versión 1 y bajo la versión 2. La matriz sujeto × recurso × finalidad se proyecta de la ejecución.
 */
type RequestEvent = Extract<ScenarioEvent, { kind: 'request' }>;
const m01 = MATRIX.find((c) => c.id === 'M01')!.events[0] as RequestEvent;
void m01;
const campana = CONSUMERS.find((c) => c.id === 'campana-marketing')!.event as RequestEvent;
const cloneAt = (ev: RequestEvent, id: string, t: number, seq = 0): ScenarioEvent => ({ kind: 'request', t, seq, request: { ...ev.request, id, t, seq } as Request });

export const CH6_SCRIPT = defineScript({ cases: ['M01', 'M02', 'M05', 'M21'], extraEvents: [cloneAt(campana, 'MKT-v1', 1, 5), cloneAt(campana, 'MKT-v2', 26)] });

export const CH6_VARIANTS: readonly Variant[] = [
  { id: 'm01', label: 'M01 · Analista con atributos completos', scenario: 'ch6', request: 'M01',
    note: 'La analista lee un agregado con su finalidad y sus atributos registrados: enseña que el rol abre la puerta y los atributos terminan de decidir.' },
  { id: 'm21', label: 'M21 · Mismo rol, atributo sin registrar', scenario: 'ch6', request: 'M21',
    note: 'Otro sujeto con el mismo rol de analista pero sin un atributo: enseña la diferencia central entre RBAC (el rol coincide) y ABAC (la condición no se puede evaluar).' },
  { id: 'm05', label: 'M05 · Auditoría con un permiso propio', scenario: 'ch6', request: 'M05',
    note: 'Un permiso pensado para la auditoría: enseña que un rol distinto con su propia finalidad se concede por una regla específica.' },
  { id: 'mkt-v2', label: 'Campaña de marketing bajo la versión 2', scenario: 'ch6', request: 'MKT-v2',
    note: 'La misma petición tras endurecer la condición de atributo: enseña que con ABAC un atributo del sujeto que el rol no recoge (la formación en privacidad) puede cambiar el resultado sin cambiar el rol.' },
];

const run = runScript(CH6_SCRIPT);
const M = (id: string): EngineModel => engineModel(run, id);
const E = { m01: M('M01'), m21: M('M21'), m05: M('M05'), v1: M('MKT-v1'), v2: M('MKT-v2') } as const;
const PM = permissionsModel(run);
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const codes = (m: EngineModel): string => list(m.decision.reasons.map((r) => r.code));
const shared = PM.sharedRoles.map((s) => `${s.role}: ${s.subjects.join(' y ')}`);

export const ch06: ChapterModule = {
  script: CH6_SCRIPT,
  chapter: {
    id: 6, title: 'RBAC y ABAC', opens: 'end',
    objective: 'Distinguir el control por roles (RBAC) del control por atributos (ABAC) y leer una matriz sujeto × recurso × finalidad con las dos lentes.',
    guide: '¿Basta con saber el rol del sujeto, o importan también sus atributos y la finalidad?',
    intro: 'El control de acceso basado en roles (RBAC) pregunta quién eres: si tu rol tiene el permiso, pasas. El control basado en atributos (ABAC) pregunta además cómo eres y para qué: la regla compara atributos del sujeto, del recurso y la finalidad. La vista tiene una matriz con una fila por sujeto y una columna por recurso y finalidad; con la lente RBAC solo se ve si el rol alcanza el permiso, y con la lente ABAC se ve la condición y la decisión del motor. Dos analistas con el mismo rol pueden recibir resultados distintos. Los sujetos, las políticas y los datos son ficticios y sintéticos.',
    prerequisite: 'Capítulo 5 (políticas y precedencia) y capítulo 2 (roles y matriz RACI).',
    variants: CH6_VARIANTS,
    stages: ['permissions', 'engine'],
    terms: { core: ['rbac', 'abac'], support: ['data-policy', 'default-deny', 'policy-obligation'] },
    conclusion: ({ facts: m, variant }) => `${m.request.id}: el motor decidió «${m.decision.label}» (razones: ${codes(m)}) con ${plural(m.totalPolicies, 'regla', 'reglas')} en la política ${m.request.policyVersion}. ${shared.length > 0 ? `Comparten rol ${list(shared)}, y aun así no reciben lo mismo: el rol es solo una parte de la decisión.` : ''} Variante: ${variant.label}.`,
    limitations: [
      'La lente RBAC se calcula con los roles del sujeto y los permisos que mencionan ese rol; la decisión sigue siendo la del motor, que combina atributos y finalidad.',
      'La matriz solo contiene las solicitudes del guion del capítulo; una celda vacía no significa denegación.',
      ENGINE_LIMIT,
      FICTITIOUS_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece con la lente RBAC: pregunte qué decidirían solo con el rol y compárelo después con la lente ABAC.',
      'M01 frente a M21: mismo rol, resultado distinto por un atributo.',
      'Marketing v1 frente a v2: el rol no cambia; cambia la política.',
      'Cierre: el rol es una forma de agrupar permisos; los atributos y la finalidad son lo que acota la decisión.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo con la matriz en la lente RBAC.', 'Alterne a la lente ABAC y a la pestaña de política para ver las reglas.', 'Recuerde que las políticas y los sujetos son ficticios.'],
    steps: [
      'Pregunta inicial: «si dos personas tienen el mismo rol, ¿deben recibir lo mismo?».',
      'Recorra la matriz con las flechas en la lente RBAC y pida predecir cada celda.',
      'Cambie a la lente ABAC y compare con la predicción.',
      'Abra M21 y señale el atributo sin registrar.',
      'Compare marketing bajo v1 y v2.',
    ],
    discuss: ['¿Qué ventaja da el RBAC y cuándo se queda corto?', '¿Qué atributos de un sujeto deberían ser obligatorios?', '¿Qué coste tiene ABAC en administración?'],
    pitfalls: ['Creer que el mismo rol implica el mismo acceso.', 'Creer que ABAC elimina los roles.', 'Creer que una celda vacía es una denegación.'],
    assess: ['El estudiante predice un resultado con la lente RBAC y explica la diferencia con ABAC.', 'Señala el atributo que cambia una decisión.'],
  },
  questions: [
    q('q6-1', 6, 'En {{v:m01}} la analista lee con su finalidad. ¿Qué decide el motor y qué parte la explica: el rol o las condiciones?',
      'Ver que el rol abre la puerta y la condición decide.',
      'La analista tiene un rol que aparece en la política y atributos registrados.',
      'Abra {{v:m01}} y compare la lente RBAC con la lente ABAC en la matriz.',
      `El motor decidió «${E.m01.decision.label}» (razón principal: ${principal(E.m01)}). El rol alcanza el permiso y, además, las condiciones del permiso se cumplen para sus atributos.`,
      'RBAC responde «tu rol tiene el permiso»; ABAC añade «tus atributos y la finalidad cumplen la condición».',
      ['Creer que el rol por sí solo concede.', 'Creer que los atributos no importan si el rol coincide.'],
      [...REQUEST_EVIDENCE, 'perm:matrix'],
      [...ENGINE_REVEALS, 'perm:conditions', 'perm:outcome'],
      ['rule-permit', 'PERMIT+O']),
    q('q6-2', 6, '{{v:m21}} es otro sujeto con el mismo rol que en {{v:m01}}. ¿Por qué no recibe lo mismo?',
      'Contrastar RBAC y ABAC con dos sujetos del mismo rol.',
      'Los dos sujetos tienen el mismo rol de analista, pero a uno le falta un atributo de su ficha.',
      'Abra {{v:m21}}, compare los atributos de ambos sujetos en la matriz y lea la razón en el motor.',
      `El motor decidió «${E.m21.decision.label}» (razones: ${codes(E.m21)}) frente a «${E.m01.decision.label}» de la otra analista. ${shared.length > 0 ? `Comparten rol ${list(shared)}. ` : ''}Con la lente RBAC la celda es igual; con la lente ABAC, a uno le falta un atributo y la condición no se puede evaluar.`,
      'El rol es igual, pero el atributo no está: ABAC no concede por rol cuando la condición es indeterminada.',
      ['Creer que el mismo rol garantiza el mismo acceso.', 'Creer que el sistema supone el atributo faltante.'],
      [...REQUEST_EVIDENCE, 'perm:matrix'],
      [...ENGINE_REVEALS, 'perm:conditions', 'perm:outcome'],
      ['indeterminate', 'default-deny']),
    q('q6-3', 6, 'En {{v:m05}} otro rol lee con una finalidad distinta. ¿Qué decide el motor y qué regla lo concede?',
      'Reconocer un permiso específico de otro rol y finalidad.',
      'Un rol distinto tiene una regla propia para una finalidad de verificación.',
      'Abra {{v:m05}} y lea la regla que apunta a la solicitud en la política.',
      `El motor decidió «${E.m05.decision.label}» (razón principal: ${principal(E.m05)}) con ${plural(E.m05.obligations.length, 'obligación', 'obligaciones')}: ${E.m05.obligations.map((o) => o.text).join('; ')}.`,
      'Cada rol y finalidad pueden tener su regla; la política se lee regla por regla, no solo por rol.',
      ['Creer que un único permiso general cubre todos los roles.', 'Creer que la finalidad no distingue reglas.'],
      [...REQUEST_EVIDENCE, 'perm:matrix'],
      [...ENGINE_REVEALS, 'perm:conditions', 'perm:outcome'],
      ['rule-permit', 'PERMIT+O']),
    q('q6-4', 6, 'En {{v:mkt-v2}} la campaña de marketing se repite bajo la versión 2, después de haber sido concedida bajo la 1. El rol del consumidor es el mismo. ¿Qué atributo del sujeto decide el resultado y qué enseña?',
      'Ver que con ABAC decide un atributo del sujeto (aquí, la formación en privacidad) que el rol no recoge.',
      'La misma petición se repite después de que cambia la versión de la política; el sujeto y su rol no cambian, pero la versión 2 exige un atributo de su ficha.',
      'Abra {{v:mkt-v2}}, mire en la matriz las dos versiones de la misma celda y lea la condición de la regla de marketing y el atributo del sujeto.',
      `Con la versión ${E.v1.request.policyVersion} el motor decidió «${E.v1.decision.label}» (razón principal: ${principal(E.v1)}); con la ${E.v2.request.policyVersion}, «${E.v2.decision.label}» (razón principal: ${principal(E.v2)}). El rol es el mismo: lo que cambia el resultado es la condición sobre el atributo del sujeto «formación en privacidad», que la versión 2 exige y que el rol de marketing no garantiza (el sujeto no la tiene).`,
      'El rol agrupa permisos, pero no recoge atributos individuales como la formación en privacidad. ABAC evalúa ese atributo del sujeto además del rol: al exigirlo la política, quien no lo tiene queda fuera aunque conserve el rol.',
      ['Creer que solo cambiar el rol cambia el acceso.', 'Creer que el rol recoge todo lo que la política necesita saber del sujeto.'],
      [...REQUEST_EVIDENCE, 'perm:matrix'],
      [...ENGINE_REVEALS, 'perm:conditions', 'perm:outcome'],
      ['condition-false', 'DENY']),
  ],
  elementKeys: {
    'perm:matrix': 'Evidencia · matriz sujeto × recurso × finalidad con la lente RBAC',
  },
};


