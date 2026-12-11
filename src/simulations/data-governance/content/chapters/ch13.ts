import { engineModel, auditId, type EngineModel } from '../../state/model';
import { auditModel, reevaluate } from '../../state/models/audit';
import { defineScript, runScript } from '../../state/script';
import { recovery } from '../../domain';
import { list, plural } from '../format';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';

/**
 * Capítulo 13 · Linaje y auditoría (agente D3, Incremento D). Casos de la matriz: M01, M03, M05, M16 y M15 (para el linaje de versiones),
 * con el incidente 10 (se pierde en silencio cada segundo registro del PEP) y su recuperación en t = 3. Las cifras salen del guion.
 */
export const CH13_SCRIPT = defineScript({
  cases: ['M01', 'M03', 'M05', 'M16', 'M15'],
  incidents: ['missing-audit-evidence'],
  extraEvents: [recovery('missing-audit-evidence', 3)],
});

export const CH13_VARIANTS: readonly Variant[] = [
  { id: 'm01', label: 'M01 · Cadena íntegra tras la recuperación', scenario: 'ch13', request: 'M01',
    note: 'El primer registro de la cadena: cada entrada guarda el hash de la anterior, así que quitar o cambiar una se nota al verificar.' },
  { id: 'm03', label: 'M03 · Registro perdido y recuperado (incidente 10)', scenario: 'ch13', request: 'M03',
    note: 'El PEP perdió en silencio el registro de esta denegación: dejó un hueco en pepSeq y un acceso sin decisión. La recuperación lo reprocesó y lo añadió al final de la cadena.' },
  { id: 'm05', label: 'M05 · Hueco que solo la conciliación ve', scenario: 'ch13', request: 'M05',
    note: 'El último registro del PEP se pierde y no deja hueco visible en pepSeq: solo la conciliación de lo entregado contra lo registrado lo detecta.' },
  { id: 'm16', label: 'M16 · Reevaluar con lo guardado reproduce la decisión', scenario: 'ch13', request: 'M16',
    note: 'El registro guarda la forma de la solicitud, el hash de política y el digest del contexto: con eso se repite la decisión y da lo mismo, sin guardar literales.' },
];

const RUN = runScript(CH13_SCRIPT);
const E = (id: string): EngineModel => engineModel(RUN, id);
const A = (id: string) => auditModel(RUN, id);
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';

const EVIDENCE = ['request:card', 'audit:chain', 'audit:access'];
const DECISION_KEYS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record'];
const AUDIT_KEYS = ['audit:outcome', 'audit:integrity', 'audit:gaps', 'audit:reconciliation', 'audit:incidents', 'audit:findings', 'audit:kinds', 'audit:reevaluation', 'impact:entries', 'impact:review', 'impact:past'];

export const ch13: ChapterModule = {
  script: CH13_SCRIPT,
  chapter: {
    id: 13, title: 'Linaje y auditoría', opens: 'end',
    objective: 'Leer una cadena de auditoría con hash, verificar su integridad, detectar y recuperar una evidencia perdida con la conciliación, y comprobar que reevaluar con lo guardado reproduce la decisión.',
    guide: '¿Cómo se prueba que el registro de decisiones está completo y no fue alterado?',
    intro: 'Cada decisión deja un registro encadenado: guarda el hash del anterior, así que quitar o cambiar una entrada rompe la cadena. Pero una cadena íntegra no prueba que esté completa: si un punto de aplicación deja de registrar, la cadena sigue válida. Para eso están los huecos en la numeración propia de cada punto y la conciliación de lo entregado contra lo registrado. En este capítulo el incidente 10 pierde en silencio registros, se detecta y se recupera. Al final, reevaluar una decisión con lo guardado debe dar lo mismo. Las políticas son ficticias y el hash es didáctico.',
    prerequisite: 'Los capítulos de la política y el motor (decisión y razones) y el ciclo de vida de las autorizaciones; aquí solo se citan.',
    variants: CH13_VARIANTS,
    stages: ['audit', 'impact'],
    terms: { core: ['tamper-evident-log', 'audit-reconciliation'], support: ['data-lineage', 'impact-analysis', 'policy-enforcement-point'] },
    conclusion: ({ facts: m }) => {
      const a = A(m.requestId);
      const ev = reevaluate(RUN, m.requestId);
      const det = a.detected;
      const lost = det ? det.findings.length : 0;
      return `La cadena final tiene ${plural(a.final.rows.length, 'registro', 'registros')} y ${a.final.verification.ok ? 'se verifica íntegra' : 'NO se verifica'}; tras la recuperación quedan ${plural(a.final.gaps.length, 'hueco', 'huecos')} y ${plural(a.final.findings.length, 'hallazgo', 'hallazgos')} de conciliación. Al detectarlo había ${plural(lost, 'acceso sin registro', 'accesos sin registro')}. ${m.request.id}: ${m.decision.label}${ev ? `; reevaluar con lo guardado ${ev.reproduces ? 'reproduce' : 'NO reproduce'} la decisión` : ''}. La cadena hace visible la alteración; la completitud la verifican los huecos y la conciliación.`;
    },
    limitations: [
      'El hash de la cadena es didáctico y no criptográfico: enseña el encadenamiento, no ofrece resistencia real a un atacante.',
      'La cadena detecta alteración o quita de entradas, no un registro que nunca se escribió: eso lo detectan los huecos de pepSeq y la conciliación.',
      'Reevaluar repite el motor sobre el contexto congelado de la solicitud; en el simulador es una demostración del invariante de reproducibilidad, no un procedimiento forense.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra en M03: compare el estado al detectar con el final y pida señalar qué cambió con la recuperación.',
      'M05: pregunte por qué no hay hueco visible y cómo se encontró igual.',
      'M16: pulse reevaluar y compare ambos resultados; ningún literal aparece en el registro.',
      'La vista de impacto muestra el linaje de versiones: lo decidido con v1 sigue decidido con v1.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Abra el capítulo: la cadena completa aparece al cargar (la reproducción abre al final).', 'Tenga a mano la vista de auditoría para comparar el estado al detectar y el final.'],
    steps: [
      'Pregunta inicial: «si la cadena se verifica, ¿está completo el registro?». Anote las respuestas.',
      'Recorra la cadena en M01: cada entrada y el hash que la une a la anterior.',
      'Abra M03 y M05: el estado al detectar frente al final; qué ve cada control (huecos, conciliación).',
      'Cierre con M16: reevaluar con lo guardado y la revisión de que el registro no guarda literales.',
    ],
    discuss: ['¿Qué controles harían falta si el PEP fallara también al enviar el registro?', '¿Quién debería poder reprocesar registros y cómo se audita ese reproceso?'],
    pitfalls: ['Creer que una cadena válida prueba un registro completo.', 'Creer que un hueco siempre es visible: el último registro perdido no deja hueco.', 'Creer que el hash didáctico protege contra un atacante real.'],
    assess: ['El estudiante distingue qué detecta la cadena, qué detectan los huecos y qué detecta la conciliación.', 'Explica por qué reevaluar con lo guardado reproduce la decisión.'],
  },
  questions: [
    q('q13-1', 13, 'En {{v:m01}}, ¿la cadena final se verifica y qué prueba exactamente esa verificación?',
      'Entender qué garantiza una cadena de hash y qué no.',
      'Cada registro guarda el hash del anterior; la verificación recorre la cadena comprobando esos vínculos.',
      'Abra {{v:m01}} y lea la integridad y el número de registros de la cadena final.',
      `La cadena final tiene ${plural(A('M01').final.rows.length, 'registro', 'registros')} y ${A('M01').final.verification.ok ? 'se verifica íntegra' : 'no se verifica'}. Prueba que ninguna entrada fue alterada ni quitada del medio; no prueba que estén todos los registros que debieron escribirse.`,
      'Un registro a prueba de alteración hace visible la modificación, no garantiza completitud: para eso hay otros controles.',
      ['Creer que cadena válida significa registro completo.', 'Creer que la cadena impide alterar: solo lo hace visible.'],
      EVIDENCE, [...AUDIT_KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['estén todos los registros']),
    q('q13-2', 13, 'En {{v:m03}} el PEP perdió registros en silencio. ¿Qué huecos de pepSeq y qué hallazgos de conciliación había al detectarlo?',
      'Detectar una evidencia perdida con la numeración propia del PEP y la conciliación.',
      'El PEP numera sus registros; el incidente 10 descarta cada segundo registro y la recuperación llega en t = 3.',
      'Abra {{v:m03}} y mire el estado al detectar: huecos de pepSeq, conciliación y accesos del PEP.',
      `Al detectar, ${A('M03').detected ? `faltaba${A('M03').detected!.gaps.flatMap((g) => g.missing).length === 1 ? '' : 'n'} pepSeq ${list(A('M03').detected!.gaps.flatMap((g) => g.missing).map(String))} y la conciliación informaba ${plural(A('M03').detected!.findings.length, 'hallazgo', 'hallazgos')} (${list(A('M03').detected!.findings.map((f) => f.requestId))})` : 'no había estado previo'}. Tras la recuperación: ${plural(A('M03').final.gaps.length, 'hueco', 'huecos')} y ${plural(A('M03').final.findings.length, 'hallazgo', 'hallazgos')}.`,
      'Los huecos de pepSeq y la conciliación son controles independientes de la cadena y se complementan.',
      ['Creer que la cadena habría delatado la pérdida: seguía íntegra.', 'Creer que la recuperación borra el rastro del incidente: queda en el registro de incidentes.'],
      EVIDENCE, [...AUDIT_KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['no-decision']),
    q('q13-3', 13, 'En {{v:m05}} el último registro del PEP se perdió. ¿Por qué no hay hueco visible en pepSeq y qué control lo encuentra?',
      'Reconocer los límites de los huecos de numeración.',
      'Un hueco se ve solo cuando existe un registro posterior con número mayor.',
      'Abra {{v:m05}}, compare los huecos y la conciliación al detectar.',
      `${A('M05').detected ? `Al detectar, ${plural(A('M05').detected!.gaps.length, 'hueco', 'huecos')} de pepSeq y ${plural(A('M05').detected!.findings.length, 'hallazgo', 'hallazgos')} de conciliación` : 'Sin estado previo'}. Un registro final perdido no deja número faltante entre otros; la conciliación sí lo ve porque compara lo entregado con lo registrado: ${E('M05').decision.label}, ${principal(E('M05'))}.`,
      'Cada control cubre lo que el otro no ve: la numeración detecta pérdidas internas, la conciliación detecta accesos sin decisión incluso al final.',
      ['Creer que la numeración de pepSeq detecta toda pérdida.'],
      EVIDENCE, [...AUDIT_KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['rule-permit(P-AUD)']),
    q('q13-4', 13, 'En {{v:m16}}, ¿reevaluar con lo guardado en el registro reproduce la decisión, y qué no guarda el registro?',
      'Comprobar que el registro basta para reproducir la decisión sin guardar literales.',
      'El registro guarda la forma de la solicitud, el hash de la política y el digest del contexto.',
      'Abra {{v:m16}}, pulse reevaluar y compare ambos resultados.',
      `Reevaluar ${reevaluate(RUN, 'M16')?.reproduces ? 'reproduce' : 'no reproduce'} la decisión (${E('M16').decision.label}, ${principal(E('M16'))}). El registro guarda la forma de la solicitud (qué columnas y operaciones), no los literales de los filtros.`,
      'Decisiones reproducibles con datos mínimos: mismo contexto, misma política, misma decisión.',
      ['Creer que el registro guarda los valores de los filtros.', 'Creer que reevaluar cambia la decisión original: no la toca.'],
      EVIDENCE, [...AUDIT_KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['indirect-use']),
    q('q13-5', 13, 'Tras la recuperación del incidente 10, ¿dónde quedan los registros reprocesados y qué conserva cada uno?',
      'Entender cómo se recupera una evidencia perdida sin reescribir el pasado.',
      'La recuperación no reescribe la cadena: añade lo perdido.',
      'Abra {{v:m03}} y mire la cadena final: posición de los registros reprocesados y su pepSeq.',
      `Los registros reprocesados son ${list(A('M03').reprocessed.map((s) => auditId(s)))}: van al final de la cadena y conservan su pepSeq original, así los huecos se cierran sin tocar lo anterior.`,
      'Se repara añadiendo, no modificando: la cadena sigue válida y la numeración propia queda completa.',
      ['Creer que se reescribe la cadena para insertar lo perdido en su lugar.'],
      EVIDENCE, [...AUDIT_KEYS, ...DECISION_KEYS, ...NARRATIVE_KEYS],
      ['ocupan los huecos']),
  ],
  elementKeys: {
    'audit:chain': 'Evidencia · cadena de auditoría: entradas con su hash y el vínculo a la anterior',
    'audit:access': 'Evidencia · accesos entregados por cada punto de aplicación',
    'audit:outcome': 'Conclusión · resultado y razones de cada entrada de la cadena',
    'audit:integrity': 'Conclusión · verificación de integridad de la cadena',
    'audit:gaps': 'Conclusión · huecos de pepSeq por punto de aplicación',
    'audit:reconciliation': 'Conclusión · conciliación de lo entregado contra lo registrado',
    'audit:incidents': 'Conclusión · incidentes activos, detección y recuperación',
    'audit:findings': 'Conclusión · hallazgos de la revisión de accesos',
    'audit:kinds': 'Conclusión · excepciones, incumplimientos e incidentes',
    'audit:reevaluation': 'Conclusión · reevaluación de la decisión con lo guardado',
    'impact:consumers': 'Evidencia · consumidores registrados',
    'impact:entries': 'Conclusión · efecto del cambio de política en cada consumidor',
    'impact:review': 'Conclusión · excepciones por revisar tras el cambio',
    'impact:past': 'Conclusión · decisiones pasadas sin cambio',
  },
};
