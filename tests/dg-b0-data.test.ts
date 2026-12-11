/**
 * B0 · Integridad del contrato, del escenario canónico, de la política y de la matriz normativa (especificación §4, §6).
 * No ejecuta motor ni oráculo (llegan en B1–B3): comprueba que los DATOS son coherentes entre sí y con la especificación.
 */
import { describe, expect, it } from 'vitest';
import {
  ASSET_LIST,
  CLASSIFICATIONS,
  CLIENTES_ROWS,
  CONSUMERS,
  HOLDS,
  MATRIX,
  OBLIGATION_KINDS,
  OPERATIONS,
  OUTCOMES,
  POLICY_V1,
  POLICY_V2,
  PURPOSES,
  REASON_CODES,
  ROLES,
  SUBJECT_LIST,
  TABLES,
  VENTAS_ROWS,
  matchesAsset,
  type Request,
  type Rule,
} from '../src/simulations/data-governance/domain';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';

const assetIds = new Set(ASSET_LIST.map((a) => a.id));
const subjectIds = new Set(SUBJECT_LIST.map((s) => s.id));
const columnsOf = (asset: string): Set<string> => new Set(ASSET_LIST.find((a) => a.id === asset)?.columns.map((c) => c.id) ?? []);

describe('contrato', () => {
  it('vocabularios sin duplicados y congelados', () => {
    for (const v of [CLASSIFICATIONS, ROLES, PURPOSES, OPERATIONS, OBLIGATION_KINDS, OUTCOMES, REASON_CODES]) {
      expect(new Set(v).size).toBe(v.length);
      expect(Object.isFrozen(v)).toBe(true);
    }
  });
});

describe('escenario canónico (§4.1)', () => {
  it('8 titulares y 12 ventas; cada titular tiene al menos una venta', () => {
    expect(CLIENTES_ROWS).toHaveLength(8);
    expect(VENTAS_ROWS).toHaveLength(12);
    const buyers = new Set(VENTAS_ROWS.map((v) => v.cliente));
    for (const c of CLIENTES_ROWS) expect(buyers.has(c.cliente), String(c.cliente)).toBe(true);
  });

  it('totales de control por ciudad y total general', () => {
    const city = new Map(CLIENTES_ROWS.map((c) => [c.cliente, c.ciudad]));
    const by = new Map<string, { h: Set<unknown>; n: number; total: number }>();
    for (const v of VENTAS_ROWS) {
      const k = String(city.get(v.cliente));
      const a = by.get(k) ?? { h: new Set(), n: 0, total: 0 };
      a.h.add(v.cliente); a.n++; a.total += Number(v.importe);
      by.set(k, a);
    }
    expect([...by].map(([k, a]) => [k, a.h.size, a.n, a.total])).toEqual([
      ['Bogotá', 4, 6, 1_525_000], ['Medellín', 3, 3, 485_000], ['Cali', 1, 3, 600_000],
    ]);
    expect(VENTAS_ROWS.reduce((s, v) => s + Number(v.importe), 0)).toBe(2_610_000);
  });

  it('gold.ventas_ciudad coincide con los totales de control', () => {
    const gold = TABLES.find((t) => t.asset === 'gold.ventas_ciudad')!.rows;
    expect(gold.map((r) => [r.ciudad, r.n_clientes, r.n_ventas, r.total])).toEqual([
      ['Bogotá', 4, 6, 1_525_000], ['Medellín', 3, 3, 485_000], ['Cali', 1, 3, 600_000],
    ]);
  });

  it('cada tabla corresponde a un activo y sus filas tienen exactamente sus columnas', () => {
    expect(TABLES.map((t) => t.asset).sort()).toEqual([...assetIds].sort());
    for (const t of TABLES) {
      const cols = [...columnsOf(t.asset)].sort();
      for (const r of t.rows) expect(Object.keys(r).sort(), t.asset).toEqual(cols);
    }
  });

  it('clasificación y finalidades admitidas de la tabla §4.1', () => {
    const c = new Map(ASSET_LIST.find((a) => a.id === 'silver.clientes')!.columns.map((x) => [x.id, x]));
    expect(c.get('documento')!.classification).toBe('restringido');
    expect(c.get('correo')!.classification).toBe('confidencial');
    expect(c.get('consentimiento_marketing')!.purposes).toEqual(['marketing-directo', 'auditoria-cumplimiento', 'atencion-titular']);
    expect(c.get('ciudad')!.purposes).toContain('analisis-comercial');
    expect(c.get('segmento')!.purposes).toEqual([]);
  });

  it('sujetos: U-ANX no tiene `area`; U-MKT tiene formación `false` (no ausente)', () => {
    const s = new Map(SUBJECT_LIST.map((x) => [x.id, x]));
    expect('area' in s.get('U-ANX')!.attributes).toBe(false);
    expect(s.get('U-MKT')!.attributes.formacion_privacidad).toBe(false);
    expect(s.get('U-ANA')!.attributes.area).toBe('comercial');
  });

  it('H-01 cubre todas las copias de las ventas de C05 desde t = 18', () => {
    expect(HOLDS).toEqual([expect.objectContaining({ id: 'H-01', dataSubjects: ['C05'], from: 18 })]);
    for (const a of ['ventas.transacciones', 'bronze.ventas', 'silver.ventas']) expect(HOLDS[0].assets).toContain(a);
  });

  it('todo está congelado en profundidad', () => {
    for (const x of [SUBJECT_LIST, ASSET_LIST, TABLES, POLICY_V1, POLICY_V2, MATRIX, CONSUMERS]) expect(isDeepFrozen(x)).toBe(true);
  });
});

describe('política (§4.2)', () => {
  const ids = (p: { rules: readonly Rule[] }) => p.rules.map((r) => r.id);

  it('v1 y v2 tienen las mismas reglas, sin duplicados', () => {
    expect(new Set(ids(POLICY_V1)).size).toBe(POLICY_V1.rules.length);
    expect(ids(POLICY_V2)).toEqual(ids(POLICY_V1));
  });

  it('estructurales = no exceptuables; D-FINALIDAD es la única denegación exceptuable', () => {
    for (const r of POLICY_V1.rules) {
      if (r.effect === 'deny') expect(r.exceptionable, r.id).toBe(!r.structural);
      else expect(r.structural || r.exceptionable, r.id).toBe(false);
    }
    expect(POLICY_V1.rules.filter((r) => r.effect === 'deny' && r.exceptionable).map((r) => r.id)).toEqual(['D-FINALIDAD']);
  });

  it('v2: k = 5 en los agregados del analista, diferenciación activa y P-MKT exige formación', () => {
    const k = (p: typeof POLICY_V1, id: string) => {
      const r = p.rules.find((x) => x.id === id);
      return r?.effect === 'permit' ? r.obligations.find((o) => o.kind === 'suppress-small-groups') : undefined;
    };
    expect(k(POLICY_V1, 'P-ANA-AGG')).toEqual({ kind: 'suppress-small-groups', k: 3 });
    expect(k(POLICY_V2, 'P-ANA-AGG')).toEqual({ kind: 'suppress-small-groups', k: 5 });
    expect(k(POLICY_V2, 'P-ANA-AGG-SILVER')).toEqual({ kind: 'suppress-small-groups', k: 5 });
    expect(POLICY_V1.differencing.enabled).toBe(false);
    expect(POLICY_V2.differencing.enabled).toBe(true);
    const mkt = (p: typeof POLICY_V1) => p.rules.find((r) => r.id === 'P-MKT');
    expect(mkt(POLICY_V1)).not.toHaveProperty('condition');
    expect(mkt(POLICY_V2)).toHaveProperty('condition', { kind: 'attr-eq', attr: 'formacion_privacidad', value: true });
  });

  it('los objetivos nombran activos existentes y columnas existentes', () => {
    for (const r of POLICY_V1.rules) {
      if (r.effect !== 'permit') continue;
      for (const sel of r.target.resources) {
        for (const pattern of sel.assets) {
          const hits = [...assetIds].filter((a) => matchesAsset(pattern, a));
          expect(hits.length, `${r.id}: ${pattern}`).toBeGreaterThan(0);
          if (sel.columns !== '*') for (const a of hits) for (const c of sel.columns) expect(columnsOf(a).has(c), `${r.id}: ${a}.${c}`).toBe(true);
        }
      }
    }
  });
});

describe('matriz normativa (§4.3)', () => {
  const requestsOf = (events: (typeof MATRIX)[number]['events']): Request[] => events.flatMap((e) => (e.kind === 'request' ? [e.request] : []));

  it('identificadores únicos y las 32 filas de la especificación', () => {
    const ids = MATRIX.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(['M01', 'M02', 'M03', 'M04', 'M05', 'M06', 'M07', 'M08', 'M09', 'M10', 'M11', 'M12', 'M12b', 'M13', 'M14', 'M15', 'M16', 'M17a', 'M17b', 'M18', 'M19', 'M19c', 'M20', 'M21', 'M22', 'M22b', 'M23', 'M24', 'M25', 'M26', 'M27', 'M28']);
  });

  it('eventos en orden (t, seq) estricto y con t/seq coherentes con su solicitud', () => {
    for (const m of MATRIX) {
      for (let i = 1; i < m.events.length; i++) {
        const a = m.events[i - 1]; const b = m.events[i];
        expect(a.t < b.t || (a.t === b.t && a.seq < b.seq), `${m.id} evento ${i}`).toBe(true);
      }
      for (const e of m.events) if (e.kind === 'request') expect([e.request.t, e.request.seq], m.id).toEqual([e.t, e.seq]);
    }
  });

  it('cada expectativa referencia solicitudes del propio caso; ids de solicitud únicos por caso', () => {
    for (const m of MATRIX) {
      const ids = requestsOf(m.events).map((r) => r.id);
      expect(new Set(ids).size, m.id).toBe(ids.length);
      for (const x of m.expect) {
        const refs = x.kind === 'decision' || x.kind === 'no-leak' ? [x.request] : x.kind === 'reconstruction' ? [x.minuend, x.subtrahend] : [];
        for (const r of refs) expect(ids, `${m.id} → ${r}`).toContain(r);
      }
    }
  });

  it('sujetos, activos y columnas de las solicitudes existen; v2 solo en casos «v1→v2»', () => {
    for (const m of MATRIX) {
      for (const r of requestsOf(m.events)) {
        expect(subjectIds.has(r.subject), `${m.id}: ${r.subject}`).toBe(true);
        if (r.operation === 'read' || r.operation === 'read-aggregate' || r.operation === 'export') {
          for (const a of r.shape.source) expect(assetIds.has(a), `${m.id}: ${a}`).toBe(true);
          const refs = [...(r.shape.projection === 'all' ? [] : r.shape.projection), ...r.shape.predicates.map((p) => p.col), ...(r.shape.sort ?? []), ...(r.shape.join ? [r.shape.join.left, r.shape.join.right] : [])];
          for (const c of refs) expect(columnsOf(c.asset).has(c.column), `${m.id}: ${c.asset}.${c.column}`).toBe(true);
        }
        if (r.t >= POLICY_V2.validFrom) expect(m.policy, `${m.id}: ${r.id} en t=${r.t}`).toBe('v1→v2');
      }
    }
  });

  it('resultados y razones pertenecen al vocabulario; la razón principal está entre las exigidas o sola', () => {
    for (const m of MATRIX) {
      for (const x of m.expect) {
        if (x.kind !== 'decision') continue;
        expect(OUTCOMES).toContain(x.outcome);
        for (const r of [...(x.reasons ?? []), ...(x.principal ? [x.principal] : [])]) expect(REASON_CODES, `${m.id}: ${r}`).toContain(r);
        if (x.principal && x.reasons) expect(x.reasons, m.id).toContain(x.principal);
      }
    }
  });

  it('reconstrucciones: la diferencia exigida es el importe del titular aislado', () => {
    const byHolder = new Map<string, number>();
    for (const v of VENTAS_ROWS) byHolder.set(String(v.cliente), (byHolder.get(String(v.cliente)) ?? 0) + Number(v.importe));
    for (const m of MATRIX) for (const x of m.expect) if (x.kind === 'reconstruction') expect(x.difference, m.id).toBe(byHolder.get(x.isolates));
  });

  it('consumidores de M15 referencian sujetos y activos existentes', () => {
    expect(CONSUMERS.map((c) => c.id)).toEqual(['tablero-comercial', 'campana-marketing', 'modelo-segmentos']);
    for (const c of CONSUMERS) expect(c.event.kind === 'request' && subjectIds.has(c.event.request.subject)).toBe(true);
  });
});
