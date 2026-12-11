/**
 * Texto de cada fase de la cadena, compuesto SOLO con lo que contiene el modelo de la ejecución (`state/model.ts`).
 * Bajo el candado (`hidden`) la conclusión de la fase no se redacta: las claves `narrative:result` y `narrative:explanation`
 * ocultan lo que la fase produjo y por qué.
 */
import { MASKED_TEXT, fmtInt, list, plural } from './format';
import { ACTOR_LABEL, PHASES, PHASE_COUNT, type EngineModel, type PhaseId } from '../state/model';

export { MASKED_TEXT };

export interface PresentedPhase {
  readonly index: number;
  readonly id: PhaseId;
  readonly label: string;
  readonly actor: string;
  readonly question: string;
  /** Qué ocurrió en la fase; `null` si el candado lo oculta. */
  readonly what: string | null;
  /** Por qué ocurre así; `null` si el candado lo oculta. */
  readonly why: string | null;
  readonly next: string;
}

/** Lo que ocurrió en una fase, derivado del modelo. */
export function phaseWhat(m: EngineModel, id: PhaseId): string {
  switch (id) {
    case 'target': {
      const n = m.targeted.length;
      return n === 0
        ? `Ninguna de las ${plural(m.totalPolicies, 'política', 'políticas')} apunta a esta solicitud.`
        : `${n === 1 ? 'Una política apunta' : `${fmtInt(n)} políticas apuntan`} a esta solicitud (de ${fmtInt(m.totalPolicies)}): ${m.targeted.map((p) => p.id).join(', ')}.`;
    }
    case 'condition': {
      if (m.targeted.length === 0) return 'No hay ninguna condición que evaluar.';
      return m.targeted.map((p) => {
        const truth = p.truth === 'verdadera' ? (p.unconditional ? 'verdadera (sin condición)' : 'verdadera') : p.truth === 'falsa' ? 'falsa' : `indeterminada${p.missing ? ` (falta el atributo ${p.missing})` : ''}`;
        return `${p.id}: ${truth}`;
      }).join('; ') + '.';
    }
    case 'combine': {
      const main = m.decision.reasons[0];
      return `Decisión: ${m.decision.label}${main ? ` (razón principal: ${main.code})` : ''}.`;
    }
    case 'obligations': {
      return m.obligations.length === 0
        ? 'La decisión no impone obligaciones.'
        : `${plural(m.obligations.length, 'obligación', 'obligaciones')}: ${m.obligations.map((o) => o.text).join('; ')}.`;
    }
    case 'delivery': {
      const d = m.delivery;
      if (!d.delivered) return 'No se entregó ningún dato.';
      const parts = [`${plural(d.rowCount, 'fila', 'filas')} en ${plural(d.columns.length, 'columna', 'columnas')}`];
      if (d.catalogColumns !== null) parts.push(`${plural(d.catalogColumns, 'columna descrita', 'columnas descritas')}`);
      if (d.suppressedGroups > 0) parts.push(`${plural(d.suppressedGroups, 'grupo suprimido', 'grupos suprimidos')}`);
      if (d.dropped.length > 0) parts.push(`columnas eliminadas: ${list(d.dropped)}`);
      return `Se entregó: ${parts.join('; ')}.`;
    }
    case 'evidence': {
      const e = m.evidence;
      return `Registro ${e.id}, enlazado al anterior (hash ${e.hash}); guarda la versión ${e.policyVersion} de la política (${e.policyHash}) y el resultado.`;
    }
  }
}

/** Por qué ocurre la fase así: explicación general ajustada al caso con el contenido del modelo. */
export function phaseWhy(m: EngineModel, id: PhaseId): string {
  switch (id) {
    case 'target':
      return 'El objetivo de una política dice a quién, sobre qué recurso, con qué operación y con qué finalidad se aplica. Si no coincide, la política no interviene. Las políticas de este simulador son ficticias.';
    case 'condition': {
      const unknown = m.targeted.some((p) => p.truth === 'indeterminada');
      return unknown
        ? 'La condición se evalúa con tres valores: verdadera, falsa o indeterminada. Un atributo que no existe no vale «falso»: deja la condición indeterminada, y una condición indeterminada no concede el acceso.'
        : 'La condición se evalúa con tres valores: verdadera, falsa o indeterminada. Solo una condición verdadera deja que la política aplique.';
    }
    case 'combine':
      return 'Esta fase es la decisión: el motor aplica la política que la gobernanza definió y aprobó (el motor es gestión, no gobernanza). Si una política de denegación aplica, prevalece; si ninguna política concede la solicitud, se deniega por defecto. Nadie ejecuta nada todavía.';
    case 'obligations':
      return 'Esta fase es la aplicación (gestión): se ejecuta lo que la política exige. La política declara qué hay que hacer con el dato; el punto de aplicación lo hace antes de entregar, no después.';
    case 'delivery':
      return m.delivery.delivered
        ? 'El punto de aplicación entrega solo lo que queda tras aplicar las obligaciones. Lo que se muestra aquí es lo entregado; el dato original protegido no sale por esta vía.'
        : 'El punto de aplicación obedece la decisión: sin permiso no entrega nada.';
    case 'evidence':
      return 'Cada decisión deja un registro encadenado con la versión y el hash de la política vigente: con ese registro se puede reconstruir quién pidió qué, qué se decidió y por qué.';
  }
}

export function presentPhase(model: EngineModel, position: number, hidden: ReadonlySet<string>): PresentedPhase | null {
  if (position < 1) return null;
  const p = PHASES[Math.min(position, PHASE_COUNT) - 1];
  const next = position < PHASE_COUNT ? PHASES[position].title : 'Fin de la cadena';
  return {
    index: position, id: p.id, label: p.title, actor: ACTOR_LABEL[p.actor], question: p.question,
    what: hidden.has('narrative:result') ? null : phaseWhat(model, p.id),
    why: hidden.has('narrative:explanation') ? null : phaseWhy(model, p.id),
    next,
  };
}

/** Línea de progreso y anuncio: bajo el candado solo el número y el nombre de la fase, sin su resultado. */
export function stepLine(model: EngineModel, position: number, hidden: ReadonlySet<string>): string {
  if (position < 1) return 'Sin fases aplicadas: la solicitud espera su primera fase.';
  const p = presentPhase(model, position, hidden)!;
  const head = `Fase ${p.index} de ${PHASE_COUNT} · ${p.label} (${p.actor})`;
  return p.what === null ? head : `${head}: ${p.what}`;
}
