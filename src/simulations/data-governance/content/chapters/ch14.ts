import { engineModel, type EngineModel } from '../../state/model';
import { auditModel } from '../../state/models/audit';
import { impactModel } from '../../state/models/impact';
import { defineScript, runScript } from '../../state/script';
import { recovery } from '../../domain';
import { list, plural } from '../format';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';

/**
 * Capítulo 14 · Incidentes y excepciones (agente D3, Incremento D). Casos de la matriz: M11 (revocación y caché del PEP, incidente 5),
 * M12b (excepción rechazada sobre una prohibición estructural), M13 (excepción con alcance y vigencia; copia local vencida, incidente 6)
 * y M15 (impacto de un cambio de política). Las cifras salen del guion. M11b no es variante: la entrega servida desde la caché no deja
 * registro de decisión (es justo la evidencia que el incidente 5 hace visible).
 */
export const CH14_SCRIPT = defineScript({
  cases: ['M11', 'M12b', 'M13', 'M15'],
  incidents: ['revocation-not-applied', 'expired-exception'],
  extraEvents: [recovery('revocation-not-applied', 6, 1), recovery('expired-exception', 16)],
});

export const CH14_VARIANTS: readonly Variant[] = [
  { id: 'm13a', label: 'M13 · Excepción vigente y dentro de su alcance', scenario: 'ch14', request: 'M13a',
    note: 'Una excepción aprobada con alcance y vigencia suple la ausencia de permiso: el acceso se permite sin cambiar la política.' },
  { id: 'm13c', label: 'M13 · Excepción vigente, fuera de su alcance', scenario: 'ch14', request: 'M13c',
    note: 'Pedir una columna que el alcance de la excepción no cubre: la excepción no aplica y se deniega. No hay incumplimiento, solo una excepción con límites.' },
  { id: 'm13b', label: 'M13 · Excepción vencida con una copia local (incidente 6)', scenario: 'ch14', request: 'M13b',
    note: 'El motor deniega porque la excepción venció; un PEP con una copia local desactualizada igual entrega. Eso es un incidente y un incumplimiento que la conciliación detecta.' },
  { id: 'm12b', label: 'M12b · Excepción rechazada sobre una prohibición estructural', scenario: 'ch14', request: 'M12b',
    note: 'Una excepción no puede levantar una prohibición estructural: el borrador se rechaza y queda registrado.' },
  { id: 'm11a', label: 'M11 · Antes de revocar el acceso', scenario: 'ch14', request: 'M11a',
    note: 'La solicitud anterior a la revocación se permite; la posterior (servida desde la caché, incidente 5) es el incumplimiento que el capítulo detecta en la auditoría.' },
];

const RUN = runScript(CH14_SCRIPT);
const E = (id: string): EngineModel => engineModel(RUN, id);
const A = (id: string) => auditModel(RUN, id);
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';

const EVIDENCE = ['request:card', 'audit:chain', 'audit:access', 'impact:consumers'];
const DECISION_KEYS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record'];
const KEYS = ['audit:outcome', 'audit:integrity', 'audit:gaps', 'audit:reconciliation', 'audit:incidents', 'audit:findings', 'audit:kinds', 'audit:reevaluation', 'impact:entries', 'impact:review', 'impact:past'];

export const ch14: ChapterModule = {
  script: CH14_SCRIPT,
  chapter: {
    id: 14, title: 'Incidentes y excepciones', opens: 'end',
    objective: 'Distinguir un incidente (falla de un control), un incumplimiento (actuación, sea acceso, uso, conservación o supresión, contraria a la política sin una excepción que la ampare) y una excepción a la política (permiso excepcional con alcance, vigencia y aprobador), y ver cómo se detectan y se recuperan.',
    guide: '¿Qué diferencia un incidente, un incumplimiento y una excepción a la política?',
    intro: 'Tres cosas que se confunden y no son lo mismo. Una excepción a la política es un permiso excepcional con alcance, vigencia y aprobador: el acceso está respaldado. Un incumplimiento es una actuación (acceso, uso, conservación o supresión) contraria a la política sin una excepción que la ampare. Un incidente es la falla de un control y puede causar incumplimientos: aquí, una revocación que el punto de aplicación no aplica (incidente 5) y una excepción vencida que una copia local sigue usando (incidente 6). Cada caso del capítulo cae en una de las tres categorías. Las políticas son ficticias.',
    prerequisite: 'La política y el motor, y el ciclo de vida de las autorizaciones y sus revocaciones; aquí solo se citan.',
    variants: CH14_VARIANTS,
    stages: ['engine', 'audit', 'impact'],
    terms: { core: ['data-incident', 'policy-exception'], support: ['policy-enforcement-point'] },
    conclusion: ({ facts: m }) => {
      const k = A(m.requestId).kinds;
      return `${m.request.id}: ${m.decision.label} (${principal(m)}). En la ejecución hay ${plural(k.exceptions.length, 'excepción aprobada', 'excepciones aprobadas')}, ${plural(k.rejected.length, 'borrador rechazado', 'borradores rechazados')}, ${plural(k.breaches.length, 'incumplimiento detectado', 'incumplimientos detectados')} y ${plural(k.incidents.length, 'incidente', 'incidentes')} (${list(k.incidents.map((i) => `n.º ${i.number}`))}). La excepción respalda un acceso; el incumplimiento es la actuación contraria a la política sin excepción que la ampare; el incidente es la falla de un control y puede causarlo.`;
    },
    limitations: [
      'Las excepciones canónicas no cancelan reglas; el motor permite cancelar denegaciones exceptuables nombradas en `overrides`, nunca las estructurales. Por eso el informe de impacto no señala ninguna con los datos canónicos.',
      'El detector de incidentes del simulador se apoya en la conciliación: un incidente que no deja rastro entre lo entregado y lo registrado no se detecta.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida clasificar cada variante: excepción, incumplimiento o incidente, antes de abrir la vista de auditoría.',
      'M13b: es el caso que mezcla las tres; sirve para cerrar la discusión.',
      'M12b: una excepción no levanta una prohibición estructural.',
      'La vista de impacto cierra con las excepciones por revisar tras un cambio de política.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Abra el capítulo: la auditoría completa aparece al cargar.', 'Prepare en la pizarra tres columnas: excepción, incumplimiento e incidente.'],
    steps: [
      'Pregunta inicial: «un acceso fuera de la política, ¿es una excepción o un incidente?».',
      'Recorra M13a y M13c: la excepción respalda y tiene límites.',
      'Abra M13b y M11a: la falla del control (incidente) produce un incumplimiento; la conciliación lo detecta.',
      'Cierre con M12b: una excepción no puede levantar una prohibición estructural.',
    ],
    discuss: ['¿Quién aprueba una excepción y cómo se revisa que venza?', '¿Qué cambia si la caché del PEP dura más tiempo?'],
    pitfalls: ['Llamar «excepción» a un acceso sin aprobador ni vigencia.', 'Creer que el incidente y el incumplimiento son lo mismo.'],
    assess: ['El estudiante clasifica cada caso con su justificación.', 'Explica por qué la excepción vencida deja de respaldar el acceso.'],
  },
  questions: [
    q('q14-1', 14, 'En {{v:m13a}} se permite el acceso. ¿Qué lo respalda, y por qué no es un incumplimiento?',
      'Reconocer la excepción a la política como respaldo de un acceso.',
      'No hay un permiso general para este acceso, pero hay una excepción aprobada.',
      'Abra {{v:m13a}} y mire la excepción aprobada: aprobador, alcance y vigencia.',
      `El motor decide «${E('M13a').decision.label}» (${principal(E('M13a'))}). Lo respalda ${list(A('M13a').kinds.exceptions.map((x) => `${x.id} (aprobada por ${x.approvedBy}, vigencia ${x.validity})`))}: tiene alcance, vigencia y aprobador, y el acceso queda dentro de ellos.`,
      'Una excepción a la política es un permiso excepcional y explícito: el acceso está respaldado, así que no es un incumplimiento.',
      ['Creer que cualquier acceso fuera de la regla general es un incumplimiento.'],
      EVIDENCE, [...KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['exception-permit']),
    q('q14-2', 14, 'En {{v:m13c}} la excepción está vigente y aun así se deniega. ¿Por qué?',
      'Entender que una excepción tiene alcance.',
      'La solicitud es del mismo sujeto y finalidad que la excepción, con una columna más.',
      'Abra {{v:m13c}} y compare las columnas pedidas con el alcance de la excepción.',
      `El motor decide «${E('M13c').decision.label}» (${principal(E('M13c'))}). El alcance de la excepción es ${A('M13c').kinds.exceptions[0]?.scope ?? 'sin excepción'}: la columna adicional queda fuera, así que la excepción no aplica.`,
      'La excepción respalda solo lo que cubre su alcance. Lo demás sigue regido por la política.',
      ['Creer que una excepción vigente abre todo el activo.'],
      EVIDENCE, [...KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['default-deny']),
    q('q14-3', 14, 'En {{v:m13b}} el motor deniega y, sin embargo, el PEP entregó. ¿Es una excepción, un incumplimiento o un incidente?',
      'Separar la falla del control (incidente) de su efecto posible (incumplimiento) y de la excepción.',
      'La excepción venció antes de la solicitud, y un PEP conservaba una copia local desactualizada.',
      'Abra {{v:m13b}} y mire la conciliación y el registro de incidentes.',
      `Es un incumplimiento (${list(A('M13b').kinds.breaches.filter((b) => b.requestId === 'M13b').map((b) => b.label.toLowerCase()))}) causado en este caso por el incidente n.º 6, excepción vencida. No es una excepción: ya no hay vigencia. El motor decidió «${E('M13b').decision.label}»; el PEP no lo aplicó.`,
      'El incidente es la falla del control y puede causar el incumplimiento, que es la actuación contraria a la política sin excepción que la ampare; la excepción vencida deja de respaldar.',
      ['Creer que la excepción seguía valiendo porque el PEP entregó.'],
      EVIDENCE, [...KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['delivered-after-deny', 'exception-expired']),
    q('q14-4', 14, 'En {{v:m12b}} se intenta una excepción sobre la publicación de columnas prohibidas en Gold. ¿Qué ocurre con el borrador?',
      'Reconocer que una prohibición estructural no se exceptúa.',
      'La regla D-GOLD-RESTRINGIDO, que prohíbe publicar esas columnas en Gold, es estructural.',
      'Abra {{v:m12b}} y mire el borrador rechazado y la regla que lo impide.',
      `El motor decide «${E('M12b').decision.label}» (${principal(E('M12b'))}). Se rechazó ${list(A('M12b').kinds.rejected.map((r) => `${r.draft} (regla ${r.rule})`))}.`,
      'Las prohibiciones estructurales no admiten excepción: proteger el límite es el propósito de la regla.',
      ['Creer que aprobar una excepción siempre la hace efectiva.'],
      EVIDENCE, [...KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['exception-rejected', 'structural-deny']),
    q('q14-5', 14, 'Con {{v:m11a}} mire el incidente n.º 5. ¿Qué acceso quedó sin respaldo y cómo se detecta?',
      'Detectar un incumplimiento causado por una revocación no aplicada.',
      'La caché del PEP sirve decisiones anteriores durante un tiempo.',
      'Abra {{v:m11a}} y mire la conciliación: accesos sin decisión y entregas que un PDP sano denegaría.',
      `Se detectan ${plural(A('M11a').kinds.breaches.filter((b) => b.cause === 5).length, 'hallazgo', 'hallazgos')} atribuibles al incidente n.º 5 (${list(A('M11a').kinds.breaches.filter((b) => b.cause === 5).map((b) => b.label.toLowerCase()))}): la solicitud posterior a la revocación se sirvió de la caché y no dejó registro.`,
      'La revocación existe en la política, pero el control que debía aplicarla falló: la conciliación lo ve porque compara lo entregado con lo decidido.',
      ['Creer que la revocación basta si el PEP no la aplica.'],
      EVIDENCE, [...KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['no-decision', 'recomputed-deny']),
  ],
  elementKeys: {
    'impact:consumers': 'Evidencia · consumidores registrados',
    'impact:entries': 'Conclusión · efecto del cambio de política en cada consumidor',
    'impact:review': 'Conclusión · excepciones por revisar tras el cambio',
    'impact:past': 'Conclusión · decisiones pasadas sin cambio',
  },
};

/** Cifra para pruebas: cuántos informes de impacto trae la ejecución. */
export const ch14ImpactReports = (): number => impactModel(RUN).reports.length;
