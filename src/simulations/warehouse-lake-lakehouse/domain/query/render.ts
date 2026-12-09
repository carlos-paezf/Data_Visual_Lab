/**
 * Renderizado de código generado desde `Query` y `Plan` (K4): SQL genérico ANSI rotulado y JSON del plan. Los
 * listados nunca se escriben a mano: salen del mismo objeto que ejecuta el motor.
 */
import type { ExecTrace, Plan, Predicate, Query } from '../types';
import { aggregateLabel } from './validate';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ident = (s: string): string => (IDENT.test(s) ? s : `"${s.replace(/"/g, '""')}"`);
const lit = (v: unknown): string => {
  if (v === null) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  return `'${String(v).replace(/'/g, "''")}'`;
};

const OP_SQL: Readonly<Record<Predicate['op'], string>> = { '=': '=', '!=': '<>', '<': '<', '<=': '<=', '>': '>', '>=': '>=', in: 'IN' };

export const SQL_HEADER = '-- SQL genérico (ANSI), ilustrativo: se genera desde el objeto Query; no es el dialecto de un producto.';

export function renderSql(q: Query): string {
  const lines: string[] = [SQL_HEADER];
  if (q.version !== undefined && q.version !== 'current') lines.push(`-- Viaje en el tiempo: versión ${q.version} (extensión de los formatos de tabla; no es ANSI).`);
  const grouped = q.groupBy.length > 0 || q.aggregates.length > 0;
  const cols: string[] = grouped ? q.groupBy.map(ident) : q.select.map(ident);
  for (const a of q.aggregates) {
    const arg = a.column === '*' ? '*' : ident(a.column);
    cols.push(`${a.fn.toUpperCase()}(${arg})${a.alias ? ` AS ${ident(a.alias)}` : ` AS ${ident(aggregateLabel(a))}`}`);
  }
  lines.push(`SELECT ${cols.join(', ')}`);
  lines.push(`FROM ${ident(q.table)}${q.join ? ` JOIN ${ident(q.join.dim)} USING (${ident(q.join.on)})` : ''}`);
  if (q.filters.length > 0) {
    lines.push(
      'WHERE ' +
        q.filters
          .map((f) => (f.op === 'in' ? `${ident(f.column)} IN (${(f.value as readonly unknown[]).map(lit).join(', ')})` : `${ident(f.column)} ${OP_SQL[f.op]} ${lit(f.value)}`))
          .join('\n  AND '),
    );
  }
  if (q.groupBy.length > 0) lines.push(`GROUP BY ${q.groupBy.map(ident).join(', ')}`);
  if (q.orderBy && q.orderBy.length > 0) lines.push(`ORDER BY ${q.orderBy.map((o) => `${ident(o.column)} ${o.direction.toUpperCase()}`).join(', ')}`);
  return lines.join('\n');
}

/**
 * JSON del plan. Si se pasa la traza, cada operador lleva los contadores EJECUTADOS (mismos ids, I22); sin traza el
 * JSON no contiene ningún contador (el plan no los tiene).
 */
export function renderPlanJson(plan: Plan, trace?: ExecTrace): string {
  const byId = new Map((trace?.operators ?? []).map((o) => [o.id, o.counters]));
  const sameIds = trace !== undefined && trace.operators.length === plan.operators.length && trace.operators.every((o, i) => o.id === plan.operators[i].id);
  const body = {
    profile: plan.profile,
    source: plan.source,
    optimizations: { requested: plan.requested, effective: plan.effective, ignored: plan.ignored },
    operators: plan.operators.map((o) => ({
      id: o.id,
      kind: o.kind,
      description: o.description,
      params: o.params,
      ...(sameIds ? { counters: byId.get(o.id) } : {}),
    })),
  };
  return JSON.stringify(body, null, 2);
}
