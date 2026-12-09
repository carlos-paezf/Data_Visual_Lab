/**
 * R5 · textos de estudiante sin identificadores internos en el dominio que alimenta los capítulos 8, 15 y 16:
 * métricas (tooltips), catálogo de incidentes (causa, evidencia, impacto, límites) e hipótesis del laboratorio.
 * El recorrido de la vista renderizada (.wll-scroll) está en e2e/wll-r5.spec.ts.
 */
import { describe, expect, it } from 'vitest';
import { evaluateHypothesis, evidenceLabel, evidenceValueText, INCIDENTS, METRIC_CATALOG } from '../src/simulations/warehouse-lake-lakehouse/domain';

const CAMEL_ALLOWED = new Set(['pushdown', 'iceberg', 'DuckDB', 'PostgreSQL', 'JavaScript', 'TypeScript', 'MinIO', 'BigQuery', 'ClickHouse', 'SQLite', 'LinkedIn', 'GitHub', 'MapReduce', 'OpenLineage', 'DataFrame', 'PySpark', 'DeltaLake', 'kB', 'MB', 'GB']);
function leaksIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b[a-z]+[A-Z][A-Za-z]*\b/g)) if (!CAMEL_ALLOWED.has(m[0])) out.push(`camelCase «${m[0]}»`);
  for (const m of text.matchAll(/[=:]\s*(true|false|null|undefined)\b/g)) out.push(`valor crudo «${m[0]}»`);
  for (const m of text.matchAll(/\bI\d{1,2}\b/g)) out.push(`id de invariante «${m[0]}»`);
  for (const m of text.matchAll(/\b[a-z][A-Za-z]*\s*[<>]\s*\d/g)) out.push(`comparación interna «${m[0]}»`);
  for (const m of text.matchAll(/failure-before-cas|external-recovery-required/g)) out.push(`código interno «${m[0]}»`);
  return out;
}

describe('R5 · métricas: rótulo, definición y limitación sin ids de invariantes', () => {
  for (const d of METRIC_CATALOG) {
    it(`${d.id}`, () => {
      expect(leaksIn(`${d.label}. ${d.definition}. ${d.limitation}`)).toEqual([]);
    });
  }
});

describe('R5 · incidentes: textos visibles sin identificadores internos', () => {
  for (const i of INCIDENTS) {
    it(`incidente ${i.id}`, () => {
      const texts = [i.title, i.preconditions, i.cause, i.impact, i.outcome, i.limits, i.activation.summary, i.recovery.summary, ...i.evidence.map((c) => c.expectation), ...i.recoveryEvidence.map((c) => c.expectation)];
      const bad = texts.flatMap((t) => leaksIn(t).map((l) => `${l} en «${t.slice(0, 90)}»`));
      for (const c of [...i.evidence, ...i.recoveryEvidence]) if (evidenceLabel(c.key) === c.key) bad.push(`sin rótulo: ${c.key}`);
      expect(bad).toEqual([]);
    });
  }
  it('los códigos internos de valores se traducen', () => {
    expect(evidenceValueText('failure-before-cas')).toBe('falla antes de confirmar');
    expect(evidenceValueText('external-recovery-required')).toBe('requiere recuperación externa');
    expect(evidenceValueText('texto libre')).toBe('texto libre');
  });
});

describe('R5 · hipótesis del laboratorio', () => {
  it('el texto del resultado usa «archivos abiertos», no filesOpened', () => {
    const base = { filesOpened: 9, bytesSimulated: 1, simulatedMs: 1, totalCostMilli: 1 } as never;
    const run = { filesOpened: 4, bytesSimulated: 1, simulatedMs: 1, totalCostMilli: 1 } as never;
    const out = evaluateHypothesis({ metric: 'filesOpened', expect: 'lower' }, base, run);
    expect(out.holds).toBe(true);
    expect(out.text).toContain('archivos abiertos');
    expect(leaksIn(out.text)).toEqual([]);
  });
});
