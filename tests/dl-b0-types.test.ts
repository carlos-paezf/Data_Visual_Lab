/** Línea B0 de Data Lineage: contratos congelados (ids, canónico, hash, tablas de vocabulario, redacción, deepFreeze). */
import { describe, expect, expectTypeOf, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import {
  canonicalize,
  canonicalStringify,
  CanonicalError,
  CLASSIFICATIONS,
  DATASET_IDS,
  DATASET_KIND_OF,
  DATASET_KINDS,
  deepFreeze,
  DEFAULT_QUERY_LIMITS,
  EDGE_KINDS,
  EDGE_ROLES,
  ENGINE_QUERY_LIMITS,
  fingerprintOf,
  formatColumnId,
  formatDecisionId,
  formatEdgeId,
  formatNodeId,
  formatOpId,
  formatRecordId,
  formatRowSel,
  formatRuleNodeId,
  formatRunId,
  formatRunNodeId,
  formatTableId,
  formatUnknownId,
  formatVersionKey,
  formatVersionNodeId,
  hash32,
  hash53,
  isDeepFrozen,
  isEdgeKind,
  isRole,
  isRoleValidForKind,
  kindOfRole,
  MAX_CANONICAL_DEPTH,
  OPERATION_KINDS,
  parseEdgeId,
  parseNodeId,
  parseOpId,
  parseRowSel,
  parseVersionKey,
  RECORD_VALUE_ROLE,
  REDACTION_MATRIX,
  resolveQueryLimits,
  resolveRowSel,
  ROLES,
  ROLES_BY_KIND,
  ROW_ROLE,
  ROW_ROLE_ALL,
  ROW_ROLE_EDGE,
  visibilityFor,
  VISIBILITIES,
} from '../src/simulations/data-lineage/domain';
import type {
  ContributionsResult,
  EdgeKind,
  EdgeRole,
  GraphResult,
  ImpactResult,
  LineageQuery,
  LineageResult,
  NodeId,
  ParsedNode,
  PathsResult,
  QueryLineageFn,
  ResultOf,
  RootCauseResult,
} from '../src/simulations/data-lineage/domain';
import { buildMiniRun, cell, miniRun, ordinalOf, recordIdOf, S0_EXPECTED, sel } from './dl-helpers';

/* ------------------------------------------------------------------------------------------------------------------ */
describe('ids: ida y vuelta (I17)', () => {
  const nodes: ParsedNode[] = [
    ...DATASET_IDS.flatMap((d): ParsedNode[] => [
      { kind: 'tbl', dataset: d },
      { kind: 'unk', dataset: d },
      { kind: 'ver', dataset: d, version: 1 },
      { kind: 'ver', dataset: d, version: 9007199254740991 },
      { kind: 'rec', dataset: d, version: 2, ordinal: 4 },
      { kind: 'col', dataset: d, column: 'ciudad' },
      { kind: 'col', dataset: d, column: '_x9' },
    ]),
    { kind: 'run', runId: 'R3' },
    { kind: 'run', runId: 'run_1-b' },
    { kind: 'rule', ruleId: 'importe-positivo', version: 2 },
    { kind: 'dec', opId: formatOpId('R3', 'validate'), ordinal: 4 },
    { kind: 'dec', opId: formatOpId('R8', 'consume-tablero'), ordinal: 1 },
  ];

  it('parse(format(x)) = x para todas las formas de nodo', () => {
    for (const n of nodes) {
      const id = formatNodeId(n);
      expect(parseNodeId(id)).toEqual(n);
      expect(formatNodeId(parseNodeId(id) as ParsedNode)).toBe(id);
    }
  });

  it('las formas textuales son las documentadas', () => {
    expect(formatTableId('silver.ventas')).toBe('tbl:silver.ventas');
    expect(formatColumnId('silver.ventas', 'ciudad')).toBe('col:silver.ventas.ciudad');
    expect(formatRecordId({ dataset: 'silver.ventas', version: 2, ordinal: 4 })).toBe('rec:silver.ventas@2#4');
    expect(formatVersionNodeId({ dataset: 'gold.ventas_ciudad', version: 2 })).toBe('ver:gold.ventas_ciudad@2');
    expect(formatRunNodeId(formatRunId(3))).toBe('run:R3');
    expect(formatRuleNodeId('importe-positivo', 2)).toBe('rule:importe-positivo@2');
    expect(formatDecisionId(formatOpId('R3', 'validate'), 4)).toBe('dec:R3/validate#4');
    expect(formatUnknownId('raw.clientes')).toBe('unk:raw.clientes');
    expect(formatVersionKey({ dataset: 'silver.ventas', version: 3 })).toBe('silver.ventas@3');
  });

  it('opId, clave de versión y selector de fila hacen ida y vuelta', () => {
    expect(parseOpId(formatOpId('R12', 'by-city'))).toEqual({ runId: 'R12', opName: 'by-city' });
    expect(parseVersionKey('gold.ventas_ciudad@7')).toEqual({ dataset: 'gold.ventas_ciudad', version: 7 });
    for (const text of ['T001#1', 'T001#2', 'C07#10', 'x#1']) expect(formatRowSel(parseRowSel(text)!)).toBe(text);
    expect(parseRowSel('T001')).toEqual({ key: 'T001', occurrence: 1 }); // abreviatura
    expect(formatRowSel({ key: 'T001' })).toBe('T001#1');
  });

  it('rechaza formas no canónicas (ceros a la izquierda, ordinal 0, separadores, dataset desconocido)', () => {
    const bad = [
      '',
      'tbl:',
      'tbl:no.existe',
      'tbl:silver.ventas ',
      'TBL:silver.ventas',
      'col:silver.ventas',
      'col:silver.ventas.',
      'col:silver.ventas.a.b',
      'col:silver.ventas.9x',
      'col:nope.ventas.x',
      'rec:silver.ventas@01#1',
      'rec:silver.ventas@1#0',
      'rec:silver.ventas@1#',
      'rec:silver.ventas#1@1',
      'rec:silver.ventas@-1#1',
      'rec:silver.ventas@1#1#1',
      'ver:silver.ventas@0',
      'ver:silver.ventas',
      'run:',
      'run:R 3',
      'run:R3/x',
      'rule:Importe@1',
      'rule:importe-positivo',
      'dec:R3#1',
      'dec:R3/validate',
      'dec:R3/Validate#1',
      'unk:',
      'rec:silver.ventas@9007199254740992#1',
    ];
    for (const s of bad) expect(parseNodeId(s), s).toBeNull();
  });

  it('los formateadores lanzan RangeError ante entradas inválidas, sin eco del valor', () => {
    expect(() => formatRecordId({ dataset: 'silver.ventas', version: 0, ordinal: 1 })).toThrow(RangeError);
    expect(() => formatRecordId({ dataset: 'silver.ventas', version: 1, ordinal: 1.5 })).toThrow(RangeError);
    expect(() => formatColumnId('silver.ventas', 'a.b')).toThrow(RangeError);
    expect(() => formatColumnId('silver.ventas', 'x'.repeat(65))).toThrow(RangeError);
    expect(() => formatRunId(0)).toThrow(RangeError);
    expect(() => formatOpId('R1', 'Bad Name')).toThrow(RangeError);
    expect(() => formatRowSel({ key: '' })).toThrow(RangeError);
    expect(() => formatRowSel({ key: 'a#b' })).toThrow(RangeError);
    try {
      formatColumnId('silver.ventas', 'SECRETO 900100001');
    } catch (e) {
      expect(String(e)).not.toContain('900100001');
    }
  });

  it('EdgeId: ida y vuelta para todo par (kind, rol) válido y rechazo de los inválidos', () => {
    const from = formatColumnId('silver.ventas', 'importe_cop');
    const to = formatColumnId('gold.ventas_ciudad', 'total_cop');
    let pairs = 0;
    for (const kind of EDGE_KINDS) {
      for (const role of EDGE_ROLES) {
        if (isRoleValidForKind(kind, role)) {
          const id = formatEdgeId({ from, kind, role, to });
          expect(parseEdgeId(id)).toEqual({ from, kind, role, to });
          expect(id).toBe(`${from}|${kind}|${role}|${to}`);
          pairs++;
        } else {
          expect(() => formatEdgeId({ from, kind, role, to })).toThrow(RangeError);
          expect(parseEdgeId(`${from}|${kind}|${role}|${to}`)).toBeNull();
        }
      }
    }
    expect(pairs).toBe(EDGE_ROLES.length); // cada rol es válido para exactamente un kind
    expect(parseEdgeId('a|value|copy|b')).toBeNull();
    expect(parseEdgeId(`${from}|value|copy`)).toBeNull();
    expect(parseEdgeId(`${from}|value|copy|${to}|x`)).toBeNull();
  });

  it('propiedad: toda cadena que el analizador acepta se reproduce exactamente (fuzz determinista)', () => {
    const rng = createRng(20261210);
    const pieces = ['tbl:', 'col:', 'rec:', 'ver:', 'run:', 'rule:', 'dec:', 'unk:', ...DATASET_IDS, '@', '#', '.', '/', '|', '0', '1', '12', '007', 'R3', 'validate', 'importe-positivo', 'ciudad', ' ', '-', '_'];
    let accepted = 0;
    for (let i = 0; i < 20000; i++) {
      const n = rng.int(1, 6);
      let s = '';
      for (let j = 0; j < n; j++) s += rng.pick(pieces);
      const p = parseNodeId(s);
      if (p !== null) {
        accepted++;
        expect(formatNodeId(p), s).toBe(s);
      }
      const e = parseEdgeId(s);
      if (e !== null) expect(formatEdgeId(e)).toBe(s);
    }
    // Fase 2: mutaciones de ids válidos (borrar, insertar o cambiar un carácter) para llegar a formas casi válidas.
    const alphabet = '@#./|:0123456789 -_aRT';
    const edgeIds = nodes.slice(0, 40).map((n, i) => `${formatNodeId(n)}|${EDGE_KINDS[i % 6]}|${ROLES_BY_KIND[EDGE_KINDS[i % 6]][0]}|${formatNodeId(nodes[(i * 7) % nodes.length])}`);
    for (const seed of [...nodes.map((n) => formatNodeId(n) as string), ...edgeIds]) {
      for (let i = 0; i < 60; i++) {
        const at = rng.int(0, seed.length);
        const ch = rng.pick([...alphabet]);
        const op = rng.int(0, 2);
        const s = op === 0 ? seed.slice(0, at) + seed.slice(at + 1) : op === 1 ? seed.slice(0, at) + ch + seed.slice(at) : seed.slice(0, at) + ch + seed.slice(at + 1);
        const p = parseNodeId(s);
        if (p !== null) {
          accepted++;
          expect(formatNodeId(p), s).toBe(s);
        }
        const e = parseEdgeId(s);
        if (e !== null) {
          accepted++;
          expect(formatEdgeId(e), s).toBe(s);
        }
      }
    }
    expect(accepted).toBeGreaterThan(200); // el fuzz realmente alcanza formas válidas
  });

  it('selector de fila: resuelve la n-ésima aparición y rechaza las inexistentes', () => {
    const keys = ['T001', 'T002', 'T003', 'T004', 'T001', 'T006', 'T007'];
    expect(resolveRowSel(keys, { key: 'T001' })).toBe(1);
    expect(resolveRowSel(keys, { key: 'T001', occurrence: 2 })).toBe(5);
    expect(resolveRowSel(keys, { key: 'T001', occurrence: 3 })).toBeNull();
    expect(resolveRowSel(keys, { key: 'T999' })).toBeNull();
    expect(resolveRowSel(keys, { key: 'T001', occurrence: 0 })).toBeNull();
    expect(resolveRowSel(keys, { key: 'T001', occurrence: 1.5 })).toBeNull();
    expect(parseRowSel('T001#0')).toBeNull();
    expect(parseRowSel('T001#x')).toBeNull();
    expect(parseRowSel('#1')).toBeNull();
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('serialización canónica (I11, I14)', () => {
  it('ordena las claves y es estable ante el orden de inserción', () => {
    const a = { b: 1, a: { y: 2, x: [3, { d: 1, c: 2 }] } };
    const b = { a: { x: [3, { c: 2, d: 1 }], y: 2 }, b: 1 };
    expect(canonicalStringify(a)).toBe('{"a":{"x":[3,{"c":2,"d":1}],"y":2},"b":1}');
    expect(canonicalStringify(a)).toBe(canonicalStringify(b));
  });

  it('ordena por unidad de código UTF-16 (no por configuración regional)', () => {
    expect(canonicalStringify({ b: 1, B: 2, a: 3, á: 4, '10': 5, '9': 6 })).toBe('{"10":5,"9":6,"B":2,"a":3,"b":1,"á":4}');
  });

  it('serializa primitivos y conserva el orden de los arreglos', () => {
    expect(canonicalStringify([3, 1, 2])).toBe('[3,1,2]');
    expect(canonicalStringify({ n: null, t: true, f: false, s: 'a"b\n', z: 0 })).toBe('{"f":false,"n":null,"s":"a\\"b\\n","t":true,"z":0}');
    expect(canonicalStringify(9007199254740991)).toBe('9007199254740991');
    expect(canonicalStringify(-9007199254740991)).toBe('-9007199254740991');
    expect(canonicalStringify(Object.create(null) as object)).toBe('{}');
  });

  it('rechaza explícitamente no enteros, NaN, Infinity, -0 y enteros no seguros, con la ruta', () => {
    const cases: [unknown, string][] = [
      [0.5, 'no entero'],
      [NaN, 'NaN'],
      [Infinity, 'no finito'],
      [-Infinity, 'no finito'],
      [-0, '−0'],
      [9007199254740992, 'rango seguro'],
      [1e21, 'rango seguro'],
    ];
    for (const [v, frag] of cases) {
      const r = canonicalize({ a: [1, { b: v }] });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        expect(r.reason).toContain(frag);
        expect(r.path).toBe('$.a[1].b');
      }
      expect(() => canonicalStringify(v)).toThrow(CanonicalError);
    }
  });

  it('rechaza undefined, bigint, símbolos, funciones, huecos, no planos y ciclos', () => {
    expect(canonicalize({ a: undefined })).toEqual({ ok: false, reason: 'undefined no permitido (omita la clave)', path: '$.a' });
    expect(canonicalize([1, undefined]).ok).toBe(false);
    // eslint-disable-next-line no-sparse-arrays
    expect(canonicalize([1, , 3]).ok).toBe(false);
    for (const v of [10n, Symbol('x'), () => 1, new Date(0), new Map(), new Set(), new (class K {})()]) expect(canonicalize({ v }).ok, String(typeof v)).toBe(false);
    const cyc: Record<string, unknown> = { a: 1 };
    cyc.self = cyc;
    const r = canonicalize(cyc);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe('referencia circular');
    // El mismo objeto referenciado dos veces (no circular) SÍ es válido.
    const shared = { k: 1 };
    expect(canonicalStringify({ a: shared, b: shared })).toBe('{"a":{"k":1},"b":{"k":1}}');
  });

  it('limita la profundidad sin desbordar la pila', () => {
    let deep: unknown = 1;
    for (let i = 0; i < MAX_CANONICAL_DEPTH + 5; i++) deep = [deep];
    const r = canonicalize(deep);
    expect(r.ok).toBe(false);
    let ok: unknown = 1;
    for (let i = 0; i < MAX_CANONICAL_DEPTH - 1; i++) ok = [ok];
    expect(canonicalize(ok).ok).toBe(true);
  });

  it('el fixture S0 completo se serializa y su huella coincide con la declarada', () => {
    const run = miniRun();
    const { fingerprint, ...rest } = run;
    expect(fingerprintOf(canonicalStringify(rest))).toBe(fingerprint);
    // Determinismo: construir dos veces da la misma serialización, byte a byte (I11).
    expect(canonicalStringify(buildMiniRun())).toBe(canonicalStringify(buildMiniRun()));
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('hash determinista', () => {
  it('FNV-1a de 32 bits coincide con los vectores publicados', () => {
    expect(hash32('')).toBe(0x811c9dc5);
    expect(hash32('a')).toBe(0xe40c292c);
    expect(hash32('foobar')).toBe(0xbf9cf968);
  });

  it('hash53: valores fijos (cualquier cambio de algoritmo rompe esta prueba a propósito)', () => {
    expect(hash53('')).toBe(601593940319685);
    expect(hash53('a')).toBe(8307965225085228);
    expect(hash53('foobar')).toBe(3802973417044328);
    expect(hash53('data-lineage')).toBe(4639721802159981);
    expect(hash53('{"a":1,"b":[1,2,3]}')).toBe(3307880249819551);
    expect(hash53('Bogotá')).toBe(8683119402616160); // UTF-8
    expect(hash53('😀')).toBe(7968883187291656); // par sustituto → 4 bytes UTF-8
    expect(fingerprintOf('foobar')).toBe('0d82c8bf9cf968');
    expect(fingerprintOf('')).toBe('022325811c9dc5');
  });

  it('hash53 es siempre un entero seguro y fingerprintOf siempre tiene 14 dígitos hex', () => {
    const rng = createRng(7);
    for (let i = 0; i < 2000; i++) {
      let s = '';
      for (let j = rng.int(0, 12); j > 0; j--) s += String.fromCharCode(rng.int(0, 0xffff));
      const h = hash53(s);
      expect(Number.isSafeInteger(h) && h >= 0).toBe(true);
      expect(fingerprintOf(s)).toMatch(/^[0-9a-f]{14}$/);
      expect(hash53(s)).toBe(h);
    }
  });

  it('distingue entradas cercanas y trata el sustituto aislado como U+FFFD', () => {
    expect(hash53('T001')).not.toBe(hash53('T002'));
    expect(hash53('ab')).not.toBe(hash53('ba'));
    expect(hash53('\ud800')).toBe(hash53('�'));
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('tablas de vocabulario', () => {
  it('ROLES_BY_KIND es exhaustivo sobre EdgeKind y los roles forman una partición', () => {
    expect(Object.keys(ROLES_BY_KIND).sort()).toEqual([...EDGE_KINDS].sort());
    const all = EDGE_KINDS.flatMap((k) => [...ROLES_BY_KIND[k]]);
    expect(new Set(all).size).toBe(all.length); // ningún rol en dos kinds
    expect([...EDGE_ROLES].sort()).toEqual([...all].sort());
    expect(all).toHaveLength(16);
    for (const k of EDGE_KINDS) expect(ROLES_BY_KIND[k].length).toBeGreaterThan(0);
  });

  it('contenido normativo de A4 (con `parameter` y las relaciones informativas bajo `role`)', () => {
    expect(ROLES_BY_KIND.value).toEqual(['copy', 'rename', 'compute', 'aggregate']);
    expect(ROLES_BY_KIND.control).toEqual(['rule', 'parameter']);
    expect(ROLES_BY_KIND.filter).toEqual(['predicate']);
    expect(ROLES_BY_KIND.integration).toEqual(['join-key', 'group-key']);
    expect(ROLES_BY_KIND.execution).toEqual(['consumed', 'produced']);
    expect(ROLES_BY_KIND.informative).toEqual(['rejected-by', 'duplicate-of', 'orphan-of', 'corrected-by', 'removed-in']);
  });

  it('isRoleValidForKind acepta solo pares de la tabla y no engaña con valores desconocidos', () => {
    for (const kind of EDGE_KINDS) {
      for (const role of EDGE_ROLES) expect(isRoleValidForKind(kind, role)).toBe(ROLES_BY_KIND[kind].includes(role));
    }
    expect(isRoleValidForKind('value', 'rule')).toBe(false);
    expect(isRoleValidForKind('control', 'parameter')).toBe(true);
    expect(isRoleValidForKind('informative', 'rejected-by')).toBe(true);
    for (const junk of [undefined, null, 3, {}, 'constructor', '__proto__', 'toString', '']) expect(isRoleValidForKind('value', junk)).toBe(false);
    expect(isEdgeKind('value')).toBe(true);
    expect(isEdgeKind('relation')).toBe(false);
    for (const role of EDGE_ROLES) expect(ROLES_BY_KIND[kindOfRole(role)]).toContain(role);
  });

  it('las tablas están congeladas (nadie puede alterarlas en tiempo de ejecución)', () => {
    expect(isDeepFrozen(ROLES_BY_KIND)).toBe(true);
    expect(isDeepFrozen(EDGE_ROLES)).toBe(true);
    expect(isDeepFrozen(REDACTION_MATRIX)).toBe(true);
    expect(isDeepFrozen(DATASET_KIND_OF)).toBe(true);
    expect(isDeepFrozen(RECORD_VALUE_ROLE)).toBe(true);
    expect(isDeepFrozen(ROW_ROLE_EDGE)).toBe(true);
    expect(isDeepFrozen(DEFAULT_QUERY_LIMITS)).toBe(true);
    expect(() => {
      (ROLES_BY_KIND.value as EdgeRole[]).push('rule');
    }).toThrow(TypeError);
  });

  it('matriz de redacción completa (Classification × Role) y valores de A6', () => {
    expect(Object.keys(REDACTION_MATRIX).sort()).toEqual([...CLASSIFICATIONS].sort());
    for (const c of CLASSIFICATIONS) {
      expect(Object.keys(REDACTION_MATRIX[c]).sort()).toEqual([...ROLES].sort());
      for (const r of ROLES) expect(VISIBILITIES).toContain(visibilityFor(c, r));
    }
    for (const r of ROLES) {
      expect(visibilityFor('public', r)).toBe('visible');
      expect(visibilityFor('internal', r)).toBe('visible');
    }
    expect(visibilityFor('restricted', 'analista')).toBe('hidden');
    expect(visibilityFor('restricted', 'auditor')).toBe('masked');
    expect(visibilityFor('restricted', 'custodio')).toBe('visible');
    expect(isRole('analista') && isRole('custodio') && isRole('auditor')).toBe(true);
    expect(isRole('admin')).toBe(false);
  });

  it('DATASET_KIND_OF es exhaustivo y usa solo tipos de dataset conocidos', () => {
    expect(Object.keys(DATASET_KIND_OF).sort()).toEqual([...DATASET_IDS].sort());
    for (const d of DATASET_IDS) expect(DATASET_KINDS).toContain(DATASET_KIND_OF[d]);
  });

  it('el rol de valor por operación apunta a roles `value` (o es null)', () => {
    expect(Object.keys(RECORD_VALUE_ROLE).sort()).toEqual([...OPERATION_KINDS].sort());
    for (const op of OPERATION_KINDS) {
      const r = RECORD_VALUE_ROLE[op];
      if (r !== null) expect(isRoleValidForKind('value', r)).toBe(true);
    }
  });

  it('máscara de roles de fila: bits disjuntos, completos y con arista asociada', () => {
    const bits = Object.values(ROW_ROLE);
    expect(bits.reduce((a, b) => a | b, 0)).toBe(ROW_ROLE_ALL);
    expect(new Set(bits).size).toBe(bits.length);
    for (const b of bits) expect(b & (b - 1)).toBe(0); // potencia de 2
    for (const { kind, role } of Object.values(ROW_ROLE_EDGE)) expect(isRoleValidForKind(kind, role)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('límites provisionales', () => {
  it('valores iniciales de O14 y coherencia entre UI y motor', () => {
    expect(DEFAULT_QUERY_LIMITS).toEqual({ maxDepth: 12, maxNodes: 400, maxEdges: 1200, maxPaths: 20, maxCycleReports: 5 });
    expect(ENGINE_QUERY_LIMITS.maxNodes).toBe(2000);
    expect(ENGINE_QUERY_LIMITS.maxEdges).toBe(DEFAULT_QUERY_LIMITS.maxEdges);
  });
  it('resolveQueryLimits ignora valores inválidos y respeta los válidos', () => {
    expect(resolveQueryLimits(undefined)).toEqual(DEFAULT_QUERY_LIMITS);
    expect(resolveQueryLimits({ maxDepth: 3, maxNodes: 0, maxEdges: 1.5, maxPaths: NaN, maxCycleReports: -1 })).toEqual({ ...DEFAULT_QUERY_LIMITS, maxDepth: 3 });
    expect(resolveQueryLimits({ maxNodes: 50 }, ENGINE_QUERY_LIMITS).maxNodes).toBe(50);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('deepFreeze', () => {
  it('congela en profundidad objetos y arreglos y devuelve el mismo objeto', () => {
    const o = { a: [{ b: 1 }, [2, { c: 3 }]], d: { e: { f: 'x' } } };
    expect(deepFreeze(o)).toBe(o);
    expect(isDeepFrozen(o)).toBe(true);
    expect(() => {
      (o.a[0] as { b: number }).b = 9;
    }).toThrow(TypeError);
    expect(() => {
      o.a.push([]);
    }).toThrow(TypeError);
  });
  it('isDeepFrozen detecta un hijo sin congelar bajo una raíz congelada', () => {
    const child = { x: 1 };
    const root = Object.freeze({ child });
    expect(isDeepFrozen(root)).toBe(false);
    deepFreeze(root);
    expect(isDeepFrozen(root)).toBe(true);
  });
  it('tolera ciclos y referencias compartidas, y no recorre en recursión (profundidad grande)', () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(() => deepFreeze(a)).not.toThrow();
    let deep: unknown = { leaf: true };
    for (let i = 0; i < 50000; i++) deep = { next: deep };
    expect(() => deepFreeze(deep)).not.toThrow();
  });
  it('rechaza Map, Set y buffers (no se pueden congelar de verdad)', () => {
    expect(() => deepFreeze({ m: new Map() })).toThrow(TypeError);
    expect(() => deepFreeze([new Set()])).toThrow(TypeError);
    expect(() => deepFreeze({ b: new Uint8Array(2) })).toThrow(TypeError);
  });
  it('el fixture congelado resiste mutaciones accidentales (I19) y la copia fresca no está congelada', () => {
    const run = miniRun();
    expect(isDeepFrozen(run)).toBe(true);
    expect(() => {
      (run.emitted.edges as unknown[]).push({});
    }).toThrow(TypeError);
    expect(isDeepFrozen(buildMiniRun())).toBe(false);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('fixture miniRun (S0 construido a mano)', () => {
  const run = miniRun();
  const v1 = (dataset: Parameters<typeof ordinalOf>[1]['dataset']) => ({ dataset, version: 1 });

  it('reproduce las cifras de la spec §4.3', () => {
    const gold = run.tables['gold.ventas_ciudad@1'];
    for (const [city, total] of Object.entries(S0_EXPECTED.cities)) expect(gold.find((r) => r[0] === city)?.[1]).toBe(total);
    expect(run.tables['ind.total_ventas@1'][0][0]).toBe(S0_EXPECTED.total);
    expect(S0_EXPECTED.cities.Bogotá + S0_EXPECTED.cities.Medellín + S0_EXPECTED.cities.Cali).toBe(S0_EXPECTED.total);
  });

  it('conservación de filas por operación (I12) con las métricas del fixture', () => {
    for (const r of run.runs) {
      for (const o of r.ops) {
        if (o.op === 'validate' || o.op === 'dedupe') expect(o.inputRows).toBe(o.outputRows + o.rejected + o.duplicates);
        if (o.op === 'join') expect(o.inputRows).toBe(o.outputRows - o.fanOutExtra + o.orphans);
      }
    }
    const c = S0_EXPECTED.conservation;
    expect(c.rowsIn).toBe(c.passed + c.rejected + c.duplicates + c.orphans);
  });

  it('los selectores resuelven filas y ocurrencias (T001#2 es el reenvío)', () => {
    expect(ordinalOf(run, v1('raw.transacciones'), 'T001#1')).toBe(1);
    expect(ordinalOf(run, v1('raw.transacciones'), 'T001#2')).toBe(5);
    expect(ordinalOf(run, v1('silver.ventas'), 'T007')).toBe(4);
    expect(() => ordinalOf(run, v1('silver.ventas'), 'T004')).toThrow();
    expect(recordIdOf(run, v1('raw.transacciones'), sel('T004#1'))).toBe('rec:raw.transacciones@1#4');
    expect(cell('gold.ventas_ciudad', 'Bogotá', 'total_cop')).toEqual({ dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' });
  });

  it('procedencia CSR bien formada: offsets, paralelismo, rangos y máscaras', () => {
    for (const p of run.provenance) {
      const rows = p.offsets.length - 1;
      expect(p.offsets[0]).toBe(0);
      expect(p.slots).toHaveLength(p.offsets[rows]);
      expect(p.ordinals).toHaveLength(p.offsets[rows]);
      expect(p.roleMasks).toHaveLength(p.offsets[rows]);
      for (let i = 0; i < rows; i++) expect(p.offsets[i + 1]).toBeGreaterThanOrEqual(p.offsets[i]);
      const outRows = run.tables[formatVersionKey(p.output)].length;
      expect(rows).toBe(outRows);
      p.slots.forEach((s, j) => {
        expect(s).toBeLessThan(p.inputs.length);
        expect(p.ordinals[j]).toBeGreaterThanOrEqual(1);
        expect(p.ordinals[j]).toBeLessThanOrEqual(p.dispositions[s].length);
        expect(p.roleMasks[j] & ROW_ROLE.VALUE).toBeTruthy();
        expect(p.roleMasks[j]).toBeLessThanOrEqual(ROW_ROLE_ALL);
      });
      p.inputs.forEach((ref, s) => expect(p.dispositions[s]).toHaveLength(run.tables[formatVersionKey(ref)].length));
    }
  });

  it('cada fila excluida tiene exactamente una disposición terminal y las filas que pasan alimentan la salida', () => {
    const validate = run.provenance.find((p) => p.op === 'validate')!;
    expect(validate.dispositions[0].filter((d) => d.kind === 'rejected')).toHaveLength(1);
    expect(validate.dispositions[0][3]).toEqual({ kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 1 });
    const dedupe = run.provenance.find((p) => p.op === 'dedupe')!;
    expect(dedupe.dispositions[0][3]).toEqual({ kind: 'duplicate', ofOrdinal: 1, exact: true });
    const join = run.provenance.find((p) => p.op === 'join')!;
    expect(join.dispositions[0][3]).toEqual({ kind: 'orphan', key: 'C99' });
    // Una fila `passed` aparece como fuente de alguna salida; una excluida no (I2).
    for (const p of run.provenance) {
      p.dispositions.forEach((dsp, s) => {
        const used = new Set(p.slots.map((sl, j) => (sl === s ? p.ordinals[j] : -1)));
        dsp.forEach((d, i) => expect(used.has(i + 1), `${p.opId} slot ${s} fila ${i + 1}`).toBe(d.kind === 'passed'));
      });
    }
  });

  it('versiones y tiempo monótonos (I16) y eventos con seq creciente', () => {
    const byDs = new Map<string, number[]>();
    for (const v of run.versions) byDs.set(v.dataset, [...(byDs.get(v.dataset) ?? []), v.version]);
    for (const vs of byDs.values()) expect(vs).toEqual([...vs].sort((a, b) => a - b));
    const created = new Map(run.versions.map((v) => [formatVersionKey(v), v.createdAt]));
    for (const r of run.runs) {
      expect(r.finishedAt).toBeGreaterThanOrEqual(r.startedAt);
      for (const i of r.inputs) expect(r.startedAt).toBeGreaterThanOrEqual(created.get(formatVersionKey(i))!);
    }
    run.events.forEach((e, i) => expect(e.seq).toBe(i + 1));
  });

  it('las aristas emitidas usan roles válidos, ids canónicos y evidencia coherente', () => {
    const ids = new Set<string>();
    for (const e of run.emitted.edges) {
      expect(isRoleValidForKind(e.kind, e.role)).toBe(true);
      expect(parseEdgeId(e.id)).toEqual({ from: e.from, kind: e.kind, role: e.role, to: e.to });
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
      expect(e.status).toBe('confirmed');
      expect(e.evidence.length).toBeGreaterThan(0);
    }
    const nodeIds = new Set(run.emitted.nodes.map((n) => n.id));
    for (const e of run.emitted.edges) expect(nodeIds.has(e.from) && nodeIds.has(e.to)).toBe(true);
    for (const n of run.emitted.nodes) expect(parseNodeId(n.id)).not.toBeNull();
    // `documento` restringido llega a Silver y no a Gold (A6).
    expect(run.emitted.nodes.find((n) => n.id === formatColumnId('silver.ventas', 'documento'))?.classification).toBe('restricted');
    expect(run.emitted.nodes.some((n) => n.id === formatColumnId('gold.ventas_ciudad', 'documento'))).toBe(false);
  });
});

/** Solo para el compilador: nunca se invoca (la firma se declara aquí como tipo, no se implementa). */
export function queryLineageTypeChecks(f: QueryLineageFn): void {
  const r = f(miniRun(), { kind: 'impact', change: { kind: 'drop-source', source: 'ventas' }, mode: 'potential' }, { role: 'analista' });
  expectTypeOf(r).toEqualTypeOf<LineageResult<ImpactResult>>();
  if (r.status === 'ok') expectTypeOf(r.data).toEqualTypeOf<ImpactResult>();
  const g = f(miniRun(), { kind: 'upstream', from: formatTableId('gold.ventas_ciudad') }, { role: 'auditor' });
  expectTypeOf(g).toEqualTypeOf<LineageResult<GraphResult>>();
}

/* ------------------------------------------------------------------------------------------------------------------ */
describe('tipos (comprobación estática: tsc falla si se rompen)', () => {
  it('ResultOf estrecha el resultado según la consulta', () => {
    expectTypeOf<ResultOf<{ kind: 'upstream'; from: NodeId }>>().toEqualTypeOf<GraphResult>();
    expectTypeOf<ResultOf<{ kind: 'downstream'; from: NodeId }>>().toEqualTypeOf<GraphResult>();
    expectTypeOf<ResultOf<{ kind: 'contributions'; cell: ReturnType<typeof cell> }>>().toEqualTypeOf<ContributionsResult>();
    expectTypeOf<ResultOf<Extract<LineageQuery, { kind: 'impact' }>>>().toEqualTypeOf<ImpactResult>();
    expectTypeOf<ResultOf<Extract<LineageQuery, { kind: 'rootCause' }>>>().toEqualTypeOf<RootCauseResult>();
    expectTypeOf<ResultOf<Extract<LineageQuery, { kind: 'explainPath' }>>>().toEqualTypeOf<PathsResult>();
    expectTypeOf<ResultOf<LineageQuery>>().toEqualTypeOf<GraphResult | ContributionsResult | ImpactResult | RootCauseResult | PathsResult>();
  });

  it('QueryLineageFn infiere el dato sin switch', () => {
    expect(typeof queryLineageTypeChecks).toBe('function'); // el cuerpo solo se comprueba en compilación
  });

  it('el vocabulario derivado coincide con las uniones', () => {
    expectTypeOf<EdgeKind>().toEqualTypeOf<'value' | 'control' | 'filter' | 'integration' | 'execution' | 'informative'>();
    expectTypeOf<EdgeRole>().toEqualTypeOf<
      | 'copy' | 'rename' | 'compute' | 'aggregate' | 'rule' | 'parameter' | 'predicate' | 'join-key' | 'group-key' | 'consumed' | 'produced'
      | 'rejected-by' | 'duplicate-of' | 'orphan-of' | 'corrected-by' | 'removed-in'
    >();
    expect(true).toBe(true);
  });
});
