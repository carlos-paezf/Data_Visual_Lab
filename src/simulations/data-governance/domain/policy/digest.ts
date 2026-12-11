/**
 * Huellas de evidencia (I5, I7): `policyHash` identifica la política vigente; `contextDigest` resume la parte del contexto
 * que la decisión LEYÓ. Reevaluar con esos datos reproduce la decisión.
 */
import { canonicalize } from '../util/canonical';
import { fingerprintOf } from '../util/hash';
import type { Asset, AssetId, DecisionContext, PolicySet, Request } from '../types';

const memo = new WeakMap<object, string>();

function digestOf(value: unknown): string {
  const c = canonicalize(value);
  return fingerprintOf(c.ok ? c.text : `no-canonico:${c.path}`);
}

/**
 * Memoria de `policyHashOf` para políticas SIN congelar, válida solo mientras dura una ejecución síncrona (`runScenario`): durante ella
 * nadie puede cambiar la política (el motor solo la lee), y fuera de ella se vuelve a calcular siempre, como antes (§18, A.17).
 */
let runScope: Map<object, string> | null = null;

/** Ejecuta `fn` con la memoria de `policyHashOf` activa para las políticas sin congelar. Se anida sin problema. */
export function withPolicyHashScope<T>(fn: () => T): T {
  const outer = runScope;
  runScope = new Map();
  try {
    return fn();
  } finally {
    runScope = outer;
  }
}

/** `fingerprintOf(canonicalStringify(policy))`. Se memoiza para políticas congeladas (no pueden cambiar) y, dentro de una ejecución, para las demás. */
export function policyHashOf(policy: PolicySet): string {
  const frozen = Object.isFrozen(policy);
  if (frozen) {
    const hit = memo.get(policy);
    if (hit !== undefined) return hit;
  } else if (runScope !== null) {
    const hit = runScope.get(policy);
    if (hit !== undefined) return hit;
  }
  const h = digestOf(policy);
  if (frozen) memo.set(policy, h);
  else if (runScope !== null) runScope.set(policy, h);
  return h;
}

const assetView = (a: Asset) => ({ id: a.id, quality: a.quality, columns: a.columns.map((c) => ({ id: c.id, classification: c.classification, purposes: c.purposes })) });

/**
 * Parte leída del contexto: el sujeto, sus autorizaciones y excepciones, las conservaciones (solo en una supresión), las
 * reglas desactivadas, la decisión de origen si hay `derivedFrom`, y el estado vigente de los activos que toca la solicitud
 * (clasificación y calidad, que un incidente puede cambiar). El historial y la cuarentena los lee el PEP, no esta fase.
 */
export function contextDigestOf(req: Request, ctx: DecisionContext, touched: readonly AssetId[]): string {
  const subjectId = typeof req?.subject === 'string' ? req.subject : '';
  const derived = req?.derivedFrom;
  return digestOf({
    subject: ctx.subjects.find((s) => s.id === subjectId) ?? null,
    grants: ctx.grants.filter((g) => g.scope.subjects.includes(subjectId)),
    exceptions: ctx.exceptions.filter((e) => e.scope.subjects.includes(subjectId)),
    holds: req?.operation === 'delete' ? ctx.holds : [],
    disabledRules: [...ctx.disabledRules].sort(),
    origin: derived !== undefined && Object.prototype.hasOwnProperty.call(ctx.decisions, derived) ? ctx.decisions[derived] : null,
    assets: ctx.assets.filter((a) => touched.includes(a.id)).map(assetView),
  });
}
