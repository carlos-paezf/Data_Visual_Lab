/**
 * Resolución de obligaciones (especificación §5.3): de la lista de la decisión a un plan de aplicación.
 *
 *  - Por columna gana la transformación más fuerte (`strength.ts`); el resto queda `subsumed`. Empates: gana la de
 *    mayor nivel de `generalize` y, después, la primera de la lista.
 *  - Entre varios `k`, gana el mayor. Los `row-filter` se combinan con AND. Las proyecciones se intersectan.
 *  - Una obligación desconocida o con parámetros inválidos hace el plan incumplible (I3): el PEP deniega.
 * Las obligaciones nombran columnas por identificador, sin activo: se aplican a esa columna en cada origen que la tenga.
 */
import { MASK_METHODS, PSEUDONYM_MODES, type ReasonCode } from '../contract';
import type { ColumnId, Obligation, Scalar } from '../types';
import { STRENGTH, strengthOf, type StrengthName } from './strength';

export type ColumnObligation = Extract<Obligation, { kind: 'generalize' | 'mask' | 'pseudonymize' }>;

export interface ColumnCandidate {
  /** Posición en la lista de obligaciones de la decisión. */
  readonly index: number;
  readonly obligation: ColumnObligation;
  readonly strength: StrengthName;
}

export interface Plan {
  readonly rowFilters: readonly { readonly index: number; readonly column: ColumnId; readonly equals: Scalar }[];
  /** Intersección de las proyecciones, o `null` si ninguna obligación proyecta. */
  readonly projection: ReadonlySet<ColumnId> | null;
  readonly projectIndices: readonly number[];
  /** Candidatas por columna, de la más fuerte a la más débil: la primera es la que se aplica. */
  readonly columns: ReadonlyMap<ColumnId, readonly ColumnCandidate[]>;
  /** Umbral efectivo (el mayor), o `null`. */
  readonly k: number | null;
  readonly kIndices: readonly { readonly index: number; readonly k: number }[];
  readonly noExport: boolean;
  readonly watermarkIndices: readonly number[];
  readonly redactMetadata: boolean;
}

export type PlanResult = { readonly ok: true; readonly plan: Plan } | { readonly ok: false; readonly code: ReasonCode; readonly detail: string; readonly column?: ColumnId };

const bad = (detail: string, column?: ColumnId): PlanResult => ({ ok: false, code: 'obligation-unfulfillable', detail, ...(column !== undefined ? { column } : {}) });

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

export function resolvePlan(obligations: readonly Obligation[]): PlanResult {
  const rowFilters: { index: number; column: ColumnId; equals: Scalar }[] = [];
  /** Intersección acumulada tras cada `project-only`; la última es la efectiva. */
  const projections: Set<ColumnId>[] = [];
  const projectIndices: number[] = [];
  const columns = new Map<ColumnId, ColumnCandidate[]>();
  const kIndices: { index: number; k: number }[] = [];
  const watermarkIndices: number[] = [];
  let noExport = false;
  let redactMetadata = false;

  for (let index = 0; index < obligations.length; index++) {
    const o = obligations[index];
    switch (o.kind) {
      case 'project-only': {
        const listed: unknown = o.columns;
        if (!Array.isArray(listed) || !listed.every(isId)) return bad('project-only con columnas inválidas');
        const next: Set<ColumnId> = new Set(listed as readonly ColumnId[]);
        const prev = projections.length > 0 ? projections[projections.length - 1] : null;
        projections.push(prev === null ? next : new Set([...prev].filter((c) => next.has(c))));
        projectIndices.push(index);
        break;
      }
      case 'row-filter':
        if (!isId(o.column)) return bad('row-filter con columna inválida');
        rowFilters.push({ index, column: o.column, equals: o.equals });
        break;
      case 'mask':
      case 'pseudonymize':
      case 'generalize': {
        if (!isId(o.column)) return bad(`${o.kind} con columna inválida`);
        if (o.kind === 'mask' && !(MASK_METHODS as readonly string[]).includes(o.method)) return bad('mask con método desconocido', o.column);
        if (o.kind === 'pseudonymize' && !(PSEUDONYM_MODES as readonly string[]).includes(o.mode)) return bad('pseudonymize con modo desconocido', o.column);
        if (o.kind === 'generalize' && !(Number.isInteger(o.level) && o.level >= 1)) return bad('generalize con nivel inválido', o.column);
        const strength = strengthOf(o);
        if (strength === null) return bad(`${o.kind} sin fuerza definida`, o.column);
        const list = columns.get(o.column) ?? [];
        list.push({ index, obligation: o, strength });
        columns.set(o.column, list);
        break;
      }
      case 'suppress-small-groups':
        if (!Number.isInteger(o.k) || o.k < 1) return bad('suppress-small-groups con k inválido');
        kIndices.push({ index, k: o.k });
        break;
      case 'no-export':
        noExport = true;
        break;
      case 'watermark':
        watermarkIndices.push(index);
        break;
      case 'redact-metadata':
        redactMetadata = true;
        break;
      default:
        return bad('obligación desconocida');
    }
  }

  const level = (c: ColumnCandidate): number => (c.obligation.kind === 'generalize' ? c.obligation.level : 0);
  for (const list of columns.values()) list.sort((a, b) => STRENGTH[b.strength] - STRENGTH[a.strength] || level(b) - level(a) || a.index - b.index);

  const k = kIndices.length === 0 ? null : Math.max(...kIndices.map((x) => x.k));
  const projection = projections.length > 0 ? projections[projections.length - 1] : null;
  return { ok: true, plan: { rowFilters, projection, projectIndices, columns, k, kIndices, noExport, watermarkIndices, redactMetadata } };
}

/** Índice de la obligación `k` que gana: la de mayor umbral y, en empate, la primera. */
export function winningK(plan: Plan): number | null {
  if (plan.k === null) return null;
  return plan.kIndices.find((x) => x.k === plan.k)?.index ?? null;
}
