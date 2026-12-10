/**
 * `queryLineage`: punto de entrada de las consultas. NUNCA lanza: toda entrada inválida, ejecución inconsistente o error
 * inesperado se convierte en `invalid` / `not-evaluable` con un motivo sin valores. Todo resultado sale por `redactResult`.
 */
import type { LineageData, LineageQuery, LineageResult, PipelineRun, QueryContext, QueryLineageFn } from '../types';
import { runContributions } from './contributions';
import { runExplainPath, runGraphQuery } from './graphQueries';
import { runImpact } from './impact';
import { resolveContext } from './policy';
import { redactResult } from './redaction';
import { runRootCause } from './rootCause';

function dispatch(run: PipelineRun, q: LineageQuery, ctx: ReturnType<typeof okCtx>): LineageResult {
  switch (q.kind) {
    case 'upstream':
    case 'downstream':
      return runGraphQuery(run, q, ctx);
    case 'contributions':
      return runContributions(run, q, ctx);
    case 'impact':
      return runImpact(run, q, ctx);
    case 'rootCause':
      return runRootCause(run, q, ctx);
    case 'explainPath':
      return runExplainPath(run, q, ctx);
    default:
      return { status: 'invalid', reason: 'el tipo de consulta no es válido' };
  }
}
const okCtx = (c: ReturnType<typeof resolveContext>) => {
  if (!c.ok) throw new Error('contexto');
  return c.value;
};

export const queryLineage: QueryLineageFn = <Q extends LineageQuery>(run: PipelineRun, query: Q, ctx: QueryContext) => {
  type R = LineageResult<never>;
  try {
    if (typeof run !== 'object' || run === null || typeof query !== 'object' || query === null) return { status: 'invalid', reason: 'ejecución o consulta ausente' } as R;
    const rc = resolveContext(ctx);
    if (!rc.ok) return { status: 'invalid', reason: rc.reason } as R;
    const result = dispatch(run, query, rc.value);
    return redactResult(result as LineageResult<LineageData>, run, rc.value.role, rc.value.hooks) as unknown as R;
  } catch {
    return { status: 'invalid', reason: 'error interno inesperado al resolver la consulta' } as R;
  }
};
