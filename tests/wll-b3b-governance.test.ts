/** B3b: clasificación única (D.10), autorización, minimización, auditoría, retención e I17. */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EMPTY_CATALOG, registerFromStore } from '../src/simulations/warehouse-lake-lakehouse/domain/catalog';
import {
  ATTRIBUTE_CLASSIFICATION, LEVEL_ORDER, OPAQUE_KIND_CLASSIFICATION, catalogClassification, classificationText, derivedPolicies, levelOfColumn, maskValue, retentionTicksOf,
} from '../src/simulations/warehouse-lake-lakehouse/domain/classification';
import {
  ROLE_IDS, auditedDecision, authorizer, createAuditLog, decideAccess, governanceSummary, maskRows, minimizeQuery, retentionImpact,
} from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { FACT_SCHEMA, Q_BY_CITY, S0_INITIAL_ROWS, S0_MASTER } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain/incidents';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

const DOMAIN = resolve(__dirname, '../src/simulations/warehouse-lake-lakehouse/domain');
const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

function world(): ExecContext {
  const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA });
  if (c.status !== 'ok') throw new Error(c.reason);
  const r = commitWrite(c.state, { tableId: 'fact_ventas', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  return { profile: 'lakehouse', store: r.state.store, reader: tableReader(r.state), dimensions: { dim_cliente: S0_MASTER } };
}
const BY_CLIENT: Query = { table: 'fact_ventas', select: ['cliente'], filters: [], groupBy: ['cliente'], aggregates: [{ fn: 'sum', column: 'importe' }] };

describe('clasificación única (D.10)', () => {
  it('cliente restringido, ciudad interno, importe confidencial de negocio, txn interno; documentos e imágenes restringidos', () => {
    const lv = (a: string) => levelOfColumn(a).label;
    expect(lv('cliente')).toBe('Restringido');
    expect(lv('ciudad')).toBe('Interno');
    expect(lv('importe')).toBe('Confidencial de negocio');
    expect(lv('txn')).toBe('Interno');
    expect(OPAQUE_KIND_CLASSIFICATION.document.label).toBe('Restringido');
    expect(OPAQUE_KIND_CLASSIFICATION.image.label).toBe('Restringido');
    expect(levelOfColumn('sum(importe)').label).toBe('Confidencial de negocio');
    expect(levelOfColumn('desconocida').label).toBe('Restringido'); // política segura
  });

  it('ningún otro archivo del dominio contiene literales de clasificación (ids ni etiquetas de niveles)', () => {
    const literals = LEVEL_ORDER.flatMap((l) => [l.id, l.label]).map((s) => s.toLowerCase());
    const bad: string[] = [];
    for (const f of walk(DOMAIN)) {
      if (f.endsWith('classification.ts')) continue;
      const src = readFileSync(f, 'utf8');
      for (const m of src.matchAll(/(['"`])((?:(?!\1)[^\\\n])*)\1/g)) {
        const text = (m[2] ?? '').trim().toLowerCase();
        if (literals.includes(text)) bad.push(`${f}: ${m[0]}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('políticas, máscaras, retención y textos derivan de la tabla', () => {
    expect(catalogClassification()).toEqual(Object.fromEntries(ATTRIBUTE_CLASSIFICATION.map((a) => [a.attribute, a.level.id])));
    expect(derivedPolicies()).toHaveLength(ATTRIBUTE_CLASSIFICATION.length);
    for (const a of ATTRIBUTE_CLASSIFICATION) {
      expect(classificationText(a.attribute)).toContain(a.level.label);
      expect(retentionTicksOf(a.attribute)).toBe(a.level.retentionTicks);
    }
    expect(maskValue('cliente', 'C01')).toMatch(/^h[0-9a-f]{8}$/);
    expect(maskValue('cliente', 'C01')).toBe(maskValue('cliente', 'C01'));
    expect(maskValue('importe', 100000)).toBe('***');
    expect(maskValue('ciudad', 'Cali')).toBe('Cali');
    expect(maskValue('cliente', null)).toBeNull();
    // El motivo de rechazo de gobernanza cita el texto derivado de la clasificación.
    const d = decideAccess({ role: 'analyst', zone: 'published', object: 't', columns: ['cliente'] });
    expect(d.allowed).toBe(false);
    expect(d.reason).toContain(classificationText('cliente'));
  });
});

describe('autorización y auditoría', () => {
  it('el analista recibe agregados por ciudad y nunca cliente', () => {
    const audit = createAuditLog();
    const ctx = { ...world(), authorize: authorizer({ role: 'analyst', zone: 'published', audit }) };
    const ok = runQuery(Q_BY_CITY, ctx);
    expect(ok.status).toBe('ok');
    if (ok.status === 'ok') {
      const by = Object.fromEntries(ok.rows.map((r) => [r['ciudad'], r['sum(importe)']]));
      // R2-06: el analista solo recibe celdas con al menos 2 filas; Medellín y Cali (1 venta cada una) se suprimen, de forma visible.
      expect(by).toEqual({ Bogotá: 175000 });
      expect(ok.suppressed).toMatchObject({ groups: 2, minGroupSize: 2 });
      expect(ok.columns).not.toContain('cliente');
    }
    const no = runQuery(BY_CLIENT, ctx);
    expect(no.status).toBe('error');
    if (no.status === 'error') expect(no.kind).toBe('unauthorized');
    const detail = runQuery({ ...BY_CLIENT, select: ['txn'], groupBy: [], aggregates: [] }, ctx);
    expect(detail.status === 'error' && detail.kind).toBe('unauthorized'); // tampoco filas por txn
  });

  it('los accesos rechazados quedan auditados con rol, objeto y motivo', () => {
    const audit = createAuditLog();
    const ctx = { ...world(), authorize: authorizer({ role: 'analyst', zone: 'published', audit }) };
    runQuery(Q_BY_CITY, ctx);
    runQuery(BY_CLIENT, ctx);
    const e = audit.entries();
    expect(e.map((x) => x.decision)).toEqual(['allowed', 'denied']);
    expect(e[1]).toMatchObject({ role: 'analyst', zone: 'published', object: 'fact_ventas', seq: 2 });
    expect(e[1]?.reason.length).toBeGreaterThan(10);
    expect(audit.summary()).toEqual({ allowed: 1, denied: 1, errors: 0, total: 2 });
    expect(() => { (e as unknown as unknown[]).push(1); }).toThrow(); // copia inmutable
  });

  it('matriz de roles y zonas', () => {
    const can = (role: (typeof ROLE_IDS)[number], zone: 'raw' | 'published' | 'catalog' | 'audit-log', columns: string[] = []) => decideAccess({ role, zone, object: 'o', columns }).allowed;
    expect(can('auditor', 'audit-log')).toBe(true);
    expect(can('analyst', 'audit-log')).toBe(false);
    expect(can('analyst', 'raw')).toBe(false);
    expect(can('data-engineer', 'raw', ['txn', 'cliente', 'importe'])).toBe(true);
    expect(can('data-owner', 'raw', ['cliente'])).toBe(true);
    expect(can('platform-admin', 'published', ['ciudad'])).toBe(false);
    expect(can('platform-admin', 'catalog')).toBe(true);
    expect(can('auditor', 'published', ['cliente'])).toBe(false);
    expect(can('auditor', 'published', ['ciudad', 'sum(importe)'])).toBe(true);
    expect(decideAccess({ role: 'nadie' as never, zone: 'raw', object: 'o', columns: [] }).allowed).toBe(false);
    expect(decideAccess({ role: 'data-engineer', zone: 'raw', object: 'docs', columns: [], opaqueKind: 'document' }).allowed).toBe(true);
    expect(decideAccess({ role: 'analyst', zone: 'published', object: 'docs', columns: [], opaqueKind: 'image' }).allowed).toBe(false);
  });

  it('el Data Scientist recibe el identificador seudonimizado', () => {
    const d = decideAccess({ role: 'data-scientist', zone: 'published', object: 'fact_ventas', columns: ['cliente', 'importe'] });
    expect(d).toMatchObject({ allowed: true, masked: ['cliente'] });
    const rows = maskRows([{ cliente: 'C01', importe: 5 }], d.masked);
    expect(rows[0]?.['cliente']).toMatch(/^h[0-9a-f]{8}$/);
    expect(rows[0]?.['importe']).toBe(5);
  });

  it('minimización: la consulta del analista se sustituye por el agregado por ciudad', () => {
    const m = minimizeQuery('analyst', { ...BY_CLIENT, filters: [{ column: 'cliente', op: '=', value: 'C01' }] });
    expect(m.minimized).toBe(true);
    expect(m.query.groupBy).toEqual(['ciudad']);
    expect(m.query.filters).toEqual([]);
    expect(decideAccess({ role: 'analyst', zone: 'published', object: 'fact_ventas', columns: ['ciudad', 'sum(importe)'] }).allowed).toBe(true);
    expect(minimizeQuery('analyst', Q_BY_CITY).minimized).toBe(false);
  });

  it('auditedDecision registra permitidos y rechazados y I17 (incidente 17) se cumple', () => {
    const audit = createAuditLog();
    auditedDecision({ role: 'auditor', zone: 'audit-log', object: 'audit-log', columns: [] }, audit);
    auditedDecision({ role: 'analyst', zone: 'raw', object: 'bruto', columns: [] }, audit);
    expect(audit.summary().denied).toBe(1);
    const inc = runIncident(17);
    expect(inc.status === 'ok' && inc.consistent).toBe(true);
  });

  it('retención derivada de la clasificación y resumen de gobernanza', () => {
    const w = world();
    const imp = retentionImpact(w.store, 10_000_000);
    if (imp.affected === null) throw new Error(imp.reason);
    expect(imp.affected.length).toBe(imp.examined); // todo es más antiguo que la ventana más corta
    expect(retentionImpact(w.store, 5).affected).toEqual([]);
    expect(Object.values(imp.windows!)[0]).toBe(retentionTicksOf('cliente'));
    expect(retentionImpact(w.store, 100, 10).affected?.length).toBe(imp.examined);
    const audit = createAuditLog();
    const cat = registerFromStore(EMPTY_CATALOG, w.store, { tableId: 'fact_ventas', location: 'fact_ventas/', schema: FACT_SCHEMA }, 1);
    const s = governanceSummary(cat, audit, imp);
    expect(s).toMatchObject({ objectsCataloged: 1, attributesClassified: ATTRIBUTE_CLASSIFICATION.length, accessAllowed: 0, accessDenied: 0 });
    expect(governanceSummary(cat, audit).retentionAffected).toBeNull();
    expect(governanceSummary(cat, audit).retentionReason).toBeTruthy();
  });
});
