/** Validación, perfiles, planificador y renderizado (D.4, D.8, K4). */
import { describe, expect, it } from 'vitest';
import { PROFILE_CAPABILITIES, resolveOptimizations } from '../src/simulations/warehouse-lake-lakehouse/domain/query/profiles';
import { planQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/planner';
import { renderPlanJson, renderSql } from '../src/simulations/warehouse-lake-lakehouse/domain/query/render';
import { outputColumns, validateQueryAgainstSchema, validateQueryShape } from '../src/simulations/warehouse-lake-lakehouse/domain/query/validate';
import { FACT_SCHEMA, Q_BY_CITY, S2_QUERY } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

describe('validación', () => {
  it('forma: rechaza basura con motivos, nunca lanza', () => {
    for (const bad of [undefined, 3, [], { table: '' }, { table: 't', select: 'a', filters: [], groupBy: [], aggregates: [] }]) {
      const r = validateQueryShape(bad);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.problems.length).toBeGreaterThan(0);
    }
    expect(validateQueryShape(S2_QUERY).ok).toBe(true);
  });
  it('esquema: columnas, tipos, agregados numéricos, filtros por dimensión y columnas de salida', () => {
    const base: Query = { table: 'fact_ventas', select: ['cliente'], filters: [], groupBy: ['cliente'], aggregates: [{ fn: 'sum', column: 'importe' }] };
    expect(validateQueryAgainstSchema(base, FACT_SCHEMA).ok).toBe(true);
    const probs = (q: Query) => {
      const r = validateQueryAgainstSchema(q, FACT_SCHEMA);
      return r.ok ? [] : r.problems.join(' | ');
    };
    expect(probs({ ...base, aggregates: [{ fn: 'avg', column: 'txn' }] })).toContain('numérica');
    expect(probs({ ...base, groupBy: [] })).toContain('groupBy');
    expect(probs({ ...base, select: ['ciudad'], groupBy: ['ciudad'] })).toContain('no existe'); // sin join no hay ciudad
    expect(probs({ ...Q_BY_CITY, filters: [{ column: 'ciudad', op: '=', value: 'Cali' }] })).toContain('dimensión');
    expect(probs({ ...base, orderBy: [{ column: 'zzz', direction: 'asc' }] })).toContain('orderBy');
    expect(probs({ ...base, aggregates: [{ fn: 'sum', column: 'importe' }, { fn: 'sum', column: 'importe' }] })).toContain('se repiten');
    expect(probs({ ...base, filters: [{ column: 'importe', op: 'in', value: ['a'] }] })).toContain('tipo');
    expect(outputColumns(Q_BY_CITY)).toEqual(['ciudad', 'sum(importe)']);
  });
});

describe('perfiles y optimizaciones', () => {
  it('capacidades de D.4: FileSkip solo con metadatos de tabla; pie en Lake', () => {
    expect(PROFILE_CAPABILITIES.lake.fileSkip).toBe(false);
    expect(PROFILE_CAPABILITIES.lakehouse.fileSkip).toBe(true);
    expect(PROFILE_CAPABILITIES.warehouse.statsSource).toBe('segment-catalog+footer');
    expect(PROFILE_CAPABILITIES.lake.history).toBe(false);
    expect(Object.isFrozen(PROFILE_CAPABILITIES.lake)).toBe(true);
  });
  it('formatos orientados a filas descartan proyección y skipping con motivo visible', () => {
    const r = resolveOptimizations('lake', 'csv', OPTIMIZATIONS_ALL);
    expect(r.effective).toMatchObject({ projectionPruning: false, dataSkipping: false, partitionPruning: true, predicatePushdown: true });
    expect(r.ignored.map((i) => i.optimization)).toEqual(['projectionPruning', 'dataSkipping']);
    expect(resolveOptimizations('lake', 'parquet', OPTIMIZATIONS_ALL).ignored).toHaveLength(0);
  });
});

describe('planificador', () => {
  it('lista de operadores por perfil; ids op1…; plan inmutable', () => {
    const lh = planQuery(S2_QUERY, { profile: 'lakehouse', source: 'table', optimizations: OPTIMIZATIONS_ALL });
    expect(lh.operators.map((o) => o.kind)).toEqual(['ResolveTable', 'ResolveMetadata', 'ListOrSelectFiles', 'PartitionPrune', 'FileSkip', 'OpenFile', 'RowGroupSkip', 'Scan', 'Filter', 'Aggregate', 'Result']);
    expect(lh.operators.map((o) => o.id)).toEqual(lh.operators.map((_, i) => `op${i + 1}`));
    const lake = planQuery(S2_QUERY, { profile: 'lake', source: 'lake-listing', optimizations: OPTIMIZATIONS_ALL });
    expect(lake.operators.map((o) => o.kind)).not.toContain('FileSkip');
    const none = planQuery(Q_BY_CITY, { profile: 'lake', source: 'lake-listing', optimizations: OPTIMIZATIONS_NONE });
    expect(none.operators.map((o) => o.kind)).toEqual(['ResolveTable', 'ResolveMetadata', 'ListOrSelectFiles', 'OpenFile', 'Scan', 'Join', 'Aggregate', 'Result']);
    expect(Object.isFrozen(lh)).toBe(true);
    expect(Object.isFrozen(lh.operators[0].params)).toBe(true);
    expect(() => { (lh as { source: string }).source = 'x'; }).toThrow();
  });
  it('SQL y JSON se generan del mismo Query/Plan, con escape de literales e identificadores', () => {
    const q: Query = { table: 'mi tabla', select: [], filters: [{ column: 'ciudad', op: 'in', value: ["O'Hara", 'Cali'] }], groupBy: [], aggregates: [{ fn: 'count', column: '*' }], version: 3 };
    const sql = renderSql(q);
    expect(sql).toContain('"mi tabla"');
    expect(sql).toContain("IN ('O''Hara', 'Cali')");
    expect(sql).toContain('COUNT(*)');
    expect(sql).toContain('versión 3');
    expect(renderSql(Q_BY_CITY)).toContain('JOIN dim_cliente USING (cliente)');
    const plan = planQuery(Q_BY_CITY, { profile: 'warehouse', source: 'table' });
    expect(JSON.parse(renderPlanJson(plan)).operators).toHaveLength(plan.operators.length);
  });
});
