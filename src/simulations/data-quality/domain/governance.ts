import { ruleById } from './rules';
import type { Snapshot } from './remediation';
import type { Role, TreatmentState } from './types';

/**
 * Gobernanza: quién hace qué con una incidencia y en qué etapa de su ciclo de vida está.
 * El ciclo se DERIVA de la bitácora de remediación; la interfaz no decide etapas.
 * Simplificación declarada: roles genéricos (no organigrama real) y un solo flujo por incidencia.
 */

export type Capability = 'define-rule' | 'approve-threshold' | 'operate-pipeline' | 'correct-data' | 'approve-exception' | 'analyze-root-cause' | 'consume' | 'audit';

export interface RoleInfo { id: Role; label: string; responsibility: string; can: readonly Capability[] }

export const ROLES: readonly RoleInfo[] = [
  { id: 'owner', label: 'Propietario de datos', responsibility: 'Responde por el dato ante el negocio; aprueba umbrales y excepciones.', can: ['approve-threshold', 'approve-exception', 'consume'] },
  { id: 'steward', label: 'Custodio funcional (data steward)', responsibility: 'Define reglas, prioriza incidencias y coordina su tratamiento.', can: ['define-rule', 'analyze-root-cause', 'correct-data'] },
  { id: 'custodian', label: 'Custodio técnico', responsibility: 'Opera la plataforma, los respaldos y los permisos.', can: ['operate-pipeline'] },
  { id: 'engineer', label: 'Ingeniería de datos', responsibility: 'Implementa controles y correcciones en el flujo.', can: ['operate-pipeline', 'correct-data', 'analyze-root-cause'] },
  { id: 'analyst', label: 'Analista', responsibility: 'Consume indicadores y reporta anomalías.', can: ['consume', 'analyze-root-cause'] },
  { id: 'scientist', label: 'Ciencia de datos', responsibility: 'Evalúa el impacto de la calidad en los modelos.', can: ['consume', 'analyze-root-cause'] },
  { id: 'auditor', label: 'Auditoría', responsibility: 'Verifica que cada cambio sea trazable; no modifica datos.', can: ['audit'] },
  { id: 'business', label: 'Negocio', responsibility: 'Decide si el dato sirve para su uso; puede aceptar riesgos.', can: ['approve-exception', 'consume'] },
];

export const roleInfo = (r: Role): RoleInfo => ROLES.find((x) => x.id === r) as RoleInfo;
export const can = (r: Role, c: Capability): boolean => roleInfo(r).can.includes(c);

export const STAGES = [
  'Definir la regla', 'Medir', 'Detectar', 'Registrar la incidencia', 'Priorizar', 'Asignar responsable',
  'Analizar la causa', 'Tratar', 'Revalidar', 'Cerrar y monitorear',
] as const;

export interface StageStatus { stage: string; done: boolean; actor: Role | null; detail: string }

export interface Lifecycle { recordId: string; ruleId: string; treatment: TreatmentState; stages: readonly StageStatus[]; current: number }

/** Ciclo de vida de una incidencia a partir del estado de remediación. Revalidar con FAIL no cierra. */
export function lifecycle(snap: Snapshot, recordId: string, ruleId: string): Lifecycle | null {
  const k = `${recordId}|${ruleId}`;
  const treatment = snap.treatments[k];
  if (!treatment) return null;
  const rule = ruleById(ruleId);
  const entries = snap.log.filter((e) => e.recordId === recordId && !e.rejected && (e.ruleId === ruleId || ['exclude', 'quarantine', 'deduplicate'].includes(e.strategy)));
  const last = entries[entries.length - 1];
  const treated = entries.length > 0;
  const revalidated = entries.some((e) => e.after !== '');
  const closed = treatment === 'CLOSED' || treatment === 'REMEDIATED' || treatment === 'ACCEPTED_EXCEPTION';
  const stages: StageStatus[] = [
    // DQ-12: la regla la define el custodio funcional; la etapa de cierre la ejecuta quien responde y la verifica auditoría.
    { stage: STAGES[0], done: true, actor: 'steward', detail: rule ? `${rule.id} v${rule.version}: ${rule.description}` : ruleId },
    { stage: STAGES[1], done: true, actor: 'engineer', detail: 'Evaluada en la corrida programada.' },
    { stage: STAGES[2], done: true, actor: 'engineer', detail: 'La celda dio FAIL.' },
    { stage: STAGES[3], done: true, actor: 'steward', detail: `Severidad ${rule?.severity ?? '—'}${rule?.blocking ? ', bloqueante' : ''}.` },
    { stage: STAGES[4], done: true, actor: 'steward', detail: rule?.blocking ? 'Prioridad alta: bloquea el uso.' : 'Según severidad y uso.' },
    { stage: STAGES[5], done: true, actor: rule?.owner ?? 'owner', detail: `Propietario: ${roleInfo(rule?.owner ?? 'owner').label}.` },
    { stage: STAGES[6], done: treated, actor: treated ? 'steward' : null, detail: treated ? last.reason : 'Pendiente.' },
    { stage: STAGES[7], done: treated, actor: last?.actor ?? null, detail: treated ? `${last.strategy}${last.approver ? `, aprobada por ${roleInfo(last.approver).label}` : ''}` : 'Pendiente.' },
    { stage: STAGES[8], done: revalidated, actor: revalidated ? 'engineer' : null, detail: revalidated ? `Antes ${last.before}, después ${last.after}.` : 'Pendiente.' },
    { stage: STAGES[9], done: closed, actor: closed ? (rule?.owner ?? 'owner') : null, detail: closed ? `Tratamiento ${treatment}; cierra ${roleInfo(rule?.owner ?? 'owner').label}, verifica Auditoría; el control sigue activo.` : `Tratamiento ${treatment}: no se cierra.` },
  ];
  const firstPending = stages.findIndex((s) => !s.done);
  return { recordId, ruleId, treatment, stages, current: firstPending === -1 ? stages.length - 1 : firstPending };
}
