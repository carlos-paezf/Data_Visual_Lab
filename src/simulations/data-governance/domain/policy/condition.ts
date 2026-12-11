/**
 * Condiciones de una regla en lógica de tres valores (§5.2): un atributo AUSENTE da `unknown` (indeterminada); un
 * atributo con otro valor, `false` (condición falsa). La conjunción sigue a Kleene: un `false` gana a un `unknown`.
 */
import type { Attribute, QualityState, ReasonCode } from '../contract';
import type { Condition, GrantId, Subject } from '../types';
import type { GrantCheck } from './grantStatus';

export type Tri = 'true' | 'false' | 'unknown';

/** Todo lo que una condición puede consultar. `grants` se pide solo si alguna condición lo necesita. */
export interface ConditionEnv {
  readonly subject: Subject;
  readonly grants: () => GrantCheck;
  /** `calidad` del activo de origen de una publicación. */
  readonly sourceQuality: QualityState | undefined;
  /** El sujeto es Owner de todos los activos alcanzados. */
  readonly ownsAll: boolean;
}

export interface ConditionResult {
  readonly value: Tri;
  /** Con `unknown`: atributo ausente. */
  readonly missing?: Attribute;
  /** Con `false`: razón concreta. */
  readonly failure?: { readonly code: ReasonCode; readonly grantId?: GrantId; readonly attribute?: Attribute; readonly outOfScope?: readonly GrantId[] };
  /** Con `true` y `grant-active`: autorización que respalda la condición. */
  readonly grantId?: GrantId;
}

const TRUE: ConditionResult = { value: 'true' };

export function evalCondition(c: Condition | undefined, env: ConditionEnv): ConditionResult {
  if (c === undefined) return TRUE;
  switch (c.kind) {
    case 'attr-eq': {
      const v = env.subject.attributes[c.attr];
      if (v === undefined || v === null) return { value: 'unknown', missing: c.attr };
      return v === c.value ? TRUE : { value: 'false', failure: { code: 'condition-false', attribute: c.attr } };
    }
    case 'grant-active': {
      const g = env.grants();
      if (g.active) return { value: 'true', grantId: g.active.id };
      const f: NonNullable<GrantCheck['failure']> = g.failure ?? { code: 'missing-grant' };
      return { value: 'false', failure: { code: f.code, ...(f.grantId !== undefined ? { grantId: f.grantId } : {}), ...(f.outOfScope !== undefined ? { outOfScope: f.outOfScope } : {}) } };
    }
    case 'source-quality':
      return env.sourceQuality === c.value ? TRUE : { value: 'false', failure: { code: 'condition-false' } };
    case 'is-asset-owner':
      return env.ownsAll ? TRUE : { value: 'false', failure: { code: 'condition-false' } };
    case 'all': {
      let unknown: ConditionResult | undefined;
      let grantId: GrantId | undefined;
      for (const sub of c.of) {
        const r = evalCondition(sub, env);
        if (r.value === 'false') return r;
        if (r.value === 'unknown') unknown ??= r;
        else if (r.grantId !== undefined) grantId ??= r.grantId;
      }
      if (unknown) return unknown;
      return grantId !== undefined ? { value: 'true', grantId } : TRUE;
    }
    default:
      // Condición desconocida (la validación la rechaza al cargar): se falla cerrado.
      return { value: 'false', failure: { code: 'condition-false' } };
  }
}
