import { MATRIX, type Request, type ScenarioEvent } from '../../domain';
import { engineModel, type EngineModel } from '../../state/model';
import { policyReading } from '../../state/models/permissions';
import { defineScript, runScript } from '../../state/script';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT, ENGINE_LIMIT, q, type ChapterModule, type Variant } from './common';
import { ENGINE_REVEALS, REQUEST_EVIDENCE } from './ch02.shared';
import { list, plural } from '../format';

/**
 * Capítulo 5 · Políticas y estándares (agente D1, Incremento D). Casos M01, M12, M04 y M21 y una repetición de M01 bajo la versión 2
 * de la política (vigente desde t = 26). Todo se lee de la política y de la ejecución congelada.
 */
type RequestEvent = Extract<ScenarioEvent, { kind: 'request' }>;
const m01 = MATRIX.find((c) => c.id === 'M01')!.events[0] as RequestEvent;
const cloneAt = (ev: RequestEvent, id: string, t: number): ScenarioEvent => ({ kind: 'request', t, seq: 0, request: { ...ev.request, id, t, seq: 0 } as Request });

export const CH5_SCRIPT = defineScript({ cases: ['M01', 'M12', 'M04', 'M21'], extraEvents: [cloneAt(m01, 'M01-v2', 26)] });

export const CH5_VARIANTS: readonly Variant[] = [
  { id: 'm12', label: 'M12 · Un permiso y una prohibición estructural', scenario: 'ch5', request: 'M12',
    note: 'Aplica un permiso (P-PUBLISH-GOLD) y también una prohibición estructural (D-GOLD-RESTRINGIDO): enseña la precedencia, porque ningún permiso supera una denegación.' },
  { id: 'm04', label: 'M04 · Sin permiso aplicable', scenario: 'ch5', request: 'M04',
    note: 'No aplica ninguna regla de permiso: enseña la denegación por defecto, que es la política cuando nadie concede.' },
  { id: 'm21', label: 'M21 · Condición indeterminada', scenario: 'ch5', request: 'M21',
    note: 'A la regla le falta un atributo del sujeto: enseña que una condición indeterminada no concede y que se deniega.' },
  { id: 'm01', label: 'M01 · Lectura agregada bajo la versión 1', scenario: 'ch5', request: 'M01',
    note: 'Un permiso con obligaciones bajo la versión 1: la línea de base para comparar versiones.' },
  { id: 'm01-v2', label: 'M01 · La misma lectura bajo la versión 2', scenario: 'ch5', request: 'M01-v2',
    note: 'La misma petición bajo la versión 2: enseña que cambiar el estándar cambia lo que se entrega sin tocar la solicitud.' },
];

const run = runScript(CH5_SCRIPT);
const M = (id: string): EngineModel => engineModel(run, id);
const E = { m12: M('M12'), m04: M('M04'), m21: M('M21'), m01: M('M01'), v2: M('M01-v2') } as const;
const P1 = policyReading(run, 'v1');
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const codes = (m: EngineModel): string => list(m.decision.reasons.map((r) => r.code));

export const ch05: ChapterModule = {
  script: CH5_SCRIPT,
  chapter: {
    id: 5, title: 'Políticas y estándares', opens: 'start',
    objective: 'Leer una política como reglas con precedencia, seguir al motor paso a paso y comparar dos versiones de la misma política.',
    guide: '¿Qué regla manda cuando varias aplican y qué cambia entre una versión de la política y otra?',
    intro: 'Una política de datos es un conjunto de reglas ordenadas por precedencia: primero las prohibiciones estructurales, después las denegaciones, después los permisos y, por último, la denegación por defecto. La vista muestra la política versionada (versión 1 y versión 2, esta última vigente desde un instante posterior), qué reglas apuntan a cada solicitud y qué cambia entre versiones. El motor combina las reglas con «la denegación prevalece» y una condición indeterminada no concede. El capítulo abre en el inicio de la ejecución para que se pueda seguir paso a paso. El motor y las políticas son didácticos y ficticios.',
    prerequisite: 'Capítulo 1 (el motor de decisión de acceso) y capítulo 4 (la clasificación decide qué reglas aplican).',
    variants: CH5_VARIANTS,
    stages: ['engine', 'permissions'],
    terms: { core: ['data-policy', 'deny-overrides'], support: ['default-deny', 'policy-obligation', 'data-classification'] },
    conclusion: ({ facts: m, variant }) => {
      const targeted = m.targeted.length;
      return `${m.request.id}: la política ${m.request.policyVersion} tiene ${plural(m.totalPolicies, 'regla', 'reglas')} y ${plural(targeted, 'regla apunta', 'reglas apuntan')} a la solicitud. El motor decidió «${m.decision.label}» (razones: ${codes(m)}). La precedencia ordena las reglas; la versión determina qué estándar se aplica. Variante: ${variant.label}.`;
    },
    limitations: [
      'La vista lee las reglas y los estados que ya calculó el motor; no vuelve a evaluar la política.',
      ENGINE_LIMIT,
      FICTITIOUS_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece en la pestaña de la política: lea los niveles de precedencia antes de abrir ninguna variante.',
      'M12 y M04 se deniegan por motivos distintos: en M12 hay un permiso, pero la prohibición estructural prevalece; en M04 no hay ningún permiso.',
      'M21: la condición no se puede evaluar; la política no adivina.',
      'M01 frente a M01 bajo la versión 2: una misma petición recibe un resultado distinto con otro estándar.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo en la pestaña «Política versionada y precedencia».', 'Use el selector de versión para comparar v1 y v2.', 'Recuerde que las políticas y el motor son ficticios y didácticos.'],
    steps: [
      'Pregunta inicial: «si dos reglas se contradicen, ¿cuál debería ganar?». Recoja respuestas.',
      'Lea los cuatro niveles de precedencia y la regla de combinación.',
      'Abra M12 y M04: pida explicar por qué ambas se deniegan y en qué se diferencian (en M12 sí hay un permiso que aplica).',
      'Abra M21: ¿qué falta y por qué no se concede?',
      'Compare M01 con su repetición bajo la versión 2 y lea el bloque de cambios entre versiones.',
    ],
    discuss: ['¿Por qué la denegación prevalece sobre el permiso?', '¿Quién debe aprobar un cambio de versión de la política?', '¿Qué evidencia necesita para saber con qué versión se decidió?'],
    pitfalls: ['Creer que un permiso anula una denegación.', 'Creer que lo indeterminado se resuelve a favor de quien pide.', 'Creer que una nueva versión reescribe decisiones pasadas.'],
    assess: ['El estudiante enumera el orden de precedencia.', 'Explica un cambio entre versiones con un ejemplo de la ejecución.'],
  },
  questions: [
    q('q5-1', 5, 'En {{v:m12}} aplican un permiso y una prohibición estructural. ¿Qué decide el motor y por qué el permiso no la supera?',
      'Aplicar «la denegación prevalece».',
      'La publicación cumple lo que pide un permiso, pero además aplica una prohibición estructural. La política tiene un orden de precedencia.',
      'Abra {{v:m12}} y compare las reglas que apuntan a la solicitud en la política.',
      `El motor decidió «${E.m12.decision.label}» (razones: ${codes(E.m12)}). La política ${E.m12.request.policyVersion} ordena ${P1.levels.map((l) => l.label).join(', ')}: la prohibición estructural (aquí D-GOLD-RESTRINGIDO) y las denegaciones se evalúan antes de cualquier permiso.`,
      'Cuando una denegación y un permiso aplican, gana la denegación. Es una decisión de seguridad por diseño.',
      ['Creer que el permiso más específico gana.', 'Creer que el orden de las reglas es irrelevante.'],
      [...REQUEST_EVIDENCE, 'perm:policy'],
      [...ENGINE_REVEALS, 'perm:outcome'],
      ['structural-deny', 'DENY']),
    q('q5-2', 5, 'En {{v:m04}} no aplica ninguna regla de permiso. ¿Qué decide el motor y con qué razón?',
      'Reconocer la denegación por defecto.',
      'Ninguna regla de la política concede esta lectura. La política necesita una regla de cierre para el caso en que nadie concede.',
      'Abra {{v:m04}} y mire cuántas reglas apuntan a la solicitud.',
      `El motor decidió «${E.m04.decision.label}» (razón principal: ${principal(E.m04)}); ${plural(E.m04.targeted.length, 'regla apunta', 'reglas apuntan')} a la solicitud.`,
      'Si nadie concede, se deniega: la denegación por defecto es el cierre de la política y evita accesos por omisión.',
      ['Creer que lo no prohibido está permitido.', 'Creer que la falta de regla equivale a un permiso.'],
      [...REQUEST_EVIDENCE, 'perm:policy'],
      [...ENGINE_REVEALS, 'perm:outcome'],
      ['default-deny', 'DENY']),
    q('q5-3', 5, 'En {{v:m21}} una regla no se puede evaluar. ¿Qué decide el motor y qué falta?',
      'Entender que una condición indeterminada no concede.',
      'La regla de permiso depende de un atributo del sujeto, y el sujeto no lo tiene registrado.',
      'Abra {{v:m21}} y lea el estado de la regla frente a la solicitud y la razón del motor.',
      `El motor decidió «${E.m21.decision.label}» (razones: ${codes(E.m21)}). ${E.m21.policies.filter((p) => p.truth === 'indeterminada').map((p) => `La regla ${p.id} queda indeterminada${p.missing ? ` por falta de ${p.missing}` : ''}.`).join(' ')}`,
      'Cuando falta información, la política no adivina: no concede. Es mejor negar por falta de atributo que conceder por suposición.',
      ['Creer que lo indeterminado se trata como verdadero.', 'Creer que el motor completa el atributo faltante.'],
      [...REQUEST_EVIDENCE, 'perm:policy'],
      [...ENGINE_REVEALS, 'perm:conditions', 'perm:outcome'],
      ['indeterminate', 'por falta de']),
    q('q5-4', 5, 'Compare {{v:m01}} con {{v:m01-v2}}: la petición es la misma. ¿Qué cambia al pasar a la versión 2 y por qué?',
      'Ver que cambiar la versión de la política cambia lo que se entrega.',
      'La segunda ejecución es idéntica en forma, pero se hace después de que entra en vigor otra versión de la política.',
      'Abra ambas variantes y compare los grupos suprimidos y las filas entregadas; luego lea el bloque de cambios entre versiones.',
      `Con la versión ${E.m01.request.policyVersion} se suprimen ${plural(E.m01.delivery.suppressedGroups, 'grupo', 'grupos')} y con la ${E.v2.request.policyVersion}, ${plural(E.v2.delivery.suppressedGroups, 'grupo', 'grupos')}; filas entregadas: ${E.m01.delivery.rowCount} frente a ${E.v2.delivery.rowCount}. Cambios en la política: ${list(policyReading(run, 'v2').changes.map((c) => `${c.rule} (${c.field}: ${c.from} a ${c.to})`))}.`,
      'Las políticas tienen versiones y cada decisión registra con cuál se tomó. Cambiar el estándar cambia la entrega sin tocar la solicitud.',
      ['Creer que una nueva versión reescribe decisiones pasadas.', 'Creer que la petición es el único factor del resultado.'],
      [...REQUEST_EVIDENCE, 'perm:policy'],
      [...ENGINE_REVEALS, 'perm:outcome'],
      ['suprimen', 'Cambios en la política']),
  ],
  elementKeys: {
    'perm:policy': 'Evidencia · política versionada con su precedencia y sus cambios entre versiones',
    'perm:conditions': 'Conclusión · verdad de la condición de cada regla frente a la solicitud',
    'perm:outcome': 'Conclusión · decisión del motor mostrada en la matriz de permisos',
  },
};




