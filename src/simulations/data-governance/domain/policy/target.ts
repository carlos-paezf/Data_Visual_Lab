/**
 * Objetivo de una regla, una autorización o una excepción (§5.2). Convierte la solicitud en un PERFIL neutro (orígenes,
 * columnas, usos) y comprueba si un objetivo o un alcance lo cubren. No sabe de efectos ni de condiciones.
 */
import type { Operation, Purpose } from '../contract';
import { matchesAny } from '../ids';
import { measuredColumns, requestedColumns, usesOf } from '../shape';
import type {
  Asset,
  AssetId,
  AssetPattern,
  ColumnId,
  ColumnRef,
  ColumnUse,
  DecisionContext,
  Request,
  ResourceSelector,
  RuleTarget,
  Scope,
  Subject,
} from '../types';

/** Lo que la decisión necesita saber de la solicitud, sea cual sea su operación. */
export interface Profile {
  readonly operation: Operation;
  readonly subject: Subject;
  readonly purpose: Purpose | null;
  readonly t: number;
  /** Activos que el selector de recursos debe cubrir (uno por origen). */
  readonly origins: readonly AssetId[];
  /** Columnas expuestas al solicitante; con comodín, todas las de cada origen (se resuelven a «columnas efectivas»). */
  readonly exposed: readonly ColumnRef[];
  /** Columnas que deben caer en el alcance (exposición explícita más columnas medidas). */
  readonly explicit: readonly ColumnRef[];
  readonly wildcard: boolean;
  readonly uses: readonly ColumnUse[];
  /** Solo `publish`: destino. */
  readonly publishTo?: AssetId;
}

/** Alcance de columnas de un activo bajo un conjunto de selectores: `'all'`, un conjunto, o `null` si ninguno cubre el activo. */
export type ColumnScope = 'all' | ReadonlySet<ColumnId> | null;

export function scopeOf(selectors: readonly ResourceSelector[], assetId: AssetId): ColumnScope {
  let any = false;
  let all = false;
  const set = new Set<ColumnId>();
  for (const s of selectors) {
    if (!matchesAny(s.assets, assetId)) continue;
    any = true;
    if (s.columns === '*') all = true;
    else for (const c of s.columns) set.add(c);
  }
  if (!any) return null;
  return all ? 'all' : set;
}

export function inScope(scope: ColumnScope, column: ColumnId): boolean {
  return scope === 'all' || (scope !== null && scope.has(column));
}

export function assetsMatching(patterns: readonly AssetPattern[], assets: readonly Asset[]): AssetId[] {
  return assets.filter((a) => matchesAny(patterns, a.id)).map((a) => a.id);
}

const dedupeRefs = (refs: readonly ColumnRef[]): ColumnRef[] => {
  const seen = new Set<string>();
  const out: ColumnRef[] = [];
  for (const r of refs) {
    const k = `${r.asset}|${r.column}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(r);
  }
  return out;
};

/** Construye el perfil de una solicitud YA validada (`validateRequest`). */
export function buildProfile(req: Request, subject: Subject, ctx: DecisionContext): Profile {
  const base = { operation: req.operation, subject, purpose: req.purpose, t: req.t };
  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export': {
      const rc = requestedColumns(req.shape, ctx.assets);
      let exposed: readonly ColumnRef[] = rc.columns;
      let wildcard = rc.wildcard;
      // A.18 (R1-2): en una agregación la exposición es la proyección MÁS la agrupación (las medidas no exponen valores de fila).
      // Con comodín solo cuenta la agrupación. Las columnas de `groupBy` son explícitas para D-FINALIDAD y `project-only`.
      if (req.shape.aggregate) {
        exposed = wildcard ? req.shape.aggregate.groupBy : [...rc.columns, ...req.shape.aggregate.groupBy];
        wildcard = false;
      }
      const explicit = dedupeRefs([...(wildcard ? [] : exposed), ...measuredColumns(req.shape)]);
      return { ...base, origins: req.shape.source, exposed: dedupeRefs(exposed), explicit, wildcard, uses: usesOf(req.shape) };
    }
    case 'publish': {
      const cols = req.columns.map((column) => ({ asset: req.from, column }));
      return { ...base, origins: [req.from], exposed: cols, explicit: cols, wildcard: false, uses: [], publishTo: req.to };
    }
    case 'delete':
      return { ...base, origins: ctx.assets.filter((a) => a.dataSubjectColumn !== null && matchesAny(req.assets, a.id)).map((a) => a.id), exposed: [], explicit: [], wildcard: false, uses: [] };
    case 'grant-approve': {
      const patterns = req.target.draft.scope.resources.flatMap((s) => s.assets);
      return { ...base, origins: assetsMatching(patterns, ctx.assets), exposed: [], explicit: [], wildcard: false, uses: [] };
    }
    case 'catalog-view': {
      const a = ctx.assets.find((x) => x.id === req.asset);
      const cols = (a?.columns ?? []).map((c) => ({ asset: req.asset, column: c.id }));
      return { ...base, origins: [req.asset], exposed: cols, explicit: [], wildcard: true, uses: [] };
    }
  }
}

export interface ResourceFit {
  /** Cada origen está cubierto por algún selector. */
  readonly origins: boolean;
  /** Las columnas explícitas están en el alcance (con comodín: queda al menos una columna efectiva). */
  readonly columns: boolean;
  /** Columnas efectivas bajo estos selectores. */
  readonly effective: readonly ColumnRef[];
}

export function fitResources(selectors: readonly ResourceSelector[], p: Profile): ResourceFit {
  const covered = p.origins.length > 0 && p.origins.every((o) => scopeOf(selectors, o) !== null);
  if (!covered) return { origins: false, columns: false, effective: [] };
  const explicitOk = p.explicit.every((c) => inScope(scopeOf(selectors, c.asset), c.column));
  if (!p.wildcard) return { origins: true, columns: explicitOk, effective: explicitOk ? p.exposed : [] };
  const effective = p.exposed.filter((c) => inScope(scopeOf(selectors, c.asset), c.column));
  return { origins: true, columns: explicitOk && effective.length > 0, effective };
}

export interface TargetFit {
  /** Rol (o sujeto), operación, finalidad, destino y recursos coinciden; las columnas no se miran. */
  readonly base: boolean;
  /** Además, las columnas caen en el alcance. */
  readonly columns: boolean;
  readonly effective: readonly ColumnRef[];
}

const purposeOk = (allowed: readonly Purpose[] | '*', purpose: Purpose | null): boolean => allowed === '*' || (purpose !== null && allowed.includes(purpose));

export function fitTarget(target: RuleTarget, p: Profile): TargetFit {
  const role = target.roles === '*' || p.subject.roles.some((r) => target.roles.includes(r));
  const destination = p.operation !== 'publish' || target.publishTo === undefined || (p.publishTo !== undefined && matchesAny(target.publishTo, p.publishTo));
  const res = fitResources(target.resources, p);
  const base = role && target.operations.includes(p.operation) && purposeOk(target.purposes, p.purpose) && destination && res.origins;
  return { base, columns: base && res.columns, effective: base ? res.effective : [] };
}

/** Alcance de una autorización o excepción: sujetos en lugar de roles, finalidades siempre explícitas. */
export function fitScope(scope: Scope, p: Profile): TargetFit {
  const res = fitResources(scope.resources, p);
  const base = scope.subjects.includes(p.subject.id) && scope.operations.includes(p.operation) && purposeOk(scope.purposes, p.purpose) && res.origins;
  return { base, columns: base && res.columns, effective: base ? res.effective : [] };
}
