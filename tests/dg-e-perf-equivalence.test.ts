/**
 * Equivalencia de las optimizaciones de rendimiento (§18, A.17): cada una se compara contra una referencia simple y directa (la
 * implementación anterior, reescrita aquí) sobre entradas aleatorias deterministas (`createRng`). El hash de ejecución completo está
 * fijado aparte (`dg-e-fingerprints.test.ts`); estas pruebas localizan DÓNDE se rompería una equivalencia.
 */
import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import { canonicalize, canonicalStringify, CanonicalError } from '../src/simulations/data-governance/domain/util/canonical';
import { deepFreeze, isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';
import { fingerprintOf, hash32, hash53 } from '../src/simulations/data-governance/domain/util/hash';
import { REDACTED, createRedactor, secretBookOf } from '../src/simulations/data-governance/domain/enforce/redact';
import { createAuditLog, verifyChain, type AuditDraft } from '../src/simulations/data-governance/domain/audit';
import { uniqueSorted, unionHolders } from '../src/simulations/data-governance/domain/query/population';
import { compareIds } from '../src/simulations/data-governance/domain/ids';
import { policyHashOf, withPolicyHashScope } from '../src/simulations/data-governance/domain/policy';
import { POLICY_V1 } from '../src/simulations/data-governance/domain';

// ── hash53 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
function refFold(text: string, basis: number): number {
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const d = text.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else if (c < 0x10000) bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    else bytes.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  let h = basis >>> 0;
  for (const b of bytes) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h >>> 0;
}
const refHash53 = (text: string): number => (refFold(text, 0x84222325) & 0x1fffff) * 4294967296 + refFold(text, 0x811c9dc5);

describe('hash53 en una pasada', () => {
  it('coincide con los dos carriles FNV-1a por separado en ASCII, multibyte, pares sustitutos y sustitutos aislados', () => {
    const rng = createRng(11);
    const pool = ['a', 'Z', '0', ' ', '{', 'ñ', 'é', 'ü', '€', '—', '字', '\u{1F600}', '\u{10FFFF}', '\ud800', '\udc00', '\udbff', '\udfff', '\u0000', '\u007f', '\u0080', '߿', 'ࠀ', '￿'];
    const samples = ['', 'a', 'foobar', 'dg:00000000000000'];
    for (let i = 0; i < 400; i++) samples.push(Array.from({ length: rng.int(0, 40) }, () => rng.pick(pool)).join(''));
    for (const s of samples) {
      expect(hash53(s), JSON.stringify(s)).toBe(refHash53(s));
      expect(hash32(s)).toBe(refFold(s, 0x811c9dc5));
      expect(fingerprintOf(s)).toBe(refHash53(s).toString(16).padStart(14, '0'));
    }
  });
});

// ── canonicalización ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Referencia: JSON con claves ordenadas (solo para valores válidos). */
function refCanonical(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return `[${v.map(refCanonical).join(',')}]`;
  if (typeof v === 'object') return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${refCanonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

function randomValue(rng: ReturnType<typeof createRng>, depth: number): unknown {
  const roll = rng.int(0, depth > 4 ? 4 : 7);
  switch (roll) {
    case 0: return rng.int(-1000, 1000);
    case 1: return rng.pick(['', 'a', 'ñandú', 'x"y', 'línea\nnueva', '\u{1F600}', '\ud800']);
    case 2: return rng.random() < 0.5;
    case 3: return null;
    case 4: return rng.int(0, 9) * 1_000_000;
    case 5: case 6: return Array.from({ length: rng.int(0, 4) }, () => randomValue(rng, depth + 1));
    default: return Object.fromEntries(Array.from({ length: rng.int(0, 4) }, () => [rng.pick(['b', 'a', 'ñ', 'Z', 'k1', 'k10', 'k2', '']), randomValue(rng, depth + 1)]));
  }
}

describe('canonicalización: camino rápido', () => {
  it('produce el mismo texto que la referencia en valores válidos', () => {
    const rng = createRng(21);
    for (let i = 0; i < 500; i++) {
      const v = randomValue(rng, 0);
      expect(canonicalStringify(v)).toBe(refCanonical(v));
      expect(canonicalize(v)).toEqual({ ok: true, text: refCanonical(v) });
    }
  });
  it('los defectos se informan con el mismo motivo y la misma ruta de siempre', () => {
    const circular: Record<string, unknown> = { a: 1 };
    circular.self = { back: circular };
    const deep = (n: number): unknown => (n === 0 ? 1 : { d: deep(n - 1) });
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [1, , 3];
    const cases: [unknown, string, string][] = [
      [{ a: Number.NaN }, 'número NaN no permitido', '$.a'],
      [{ a: [1, Infinity] }, 'número no finito (±Infinity) no permitido', '$.a[1]'],
      [{ a: 1.5 }, 'número no entero no permitido', '$.a'],
      [{ a: -0 }, 'número −0 no permitido', '$.a'],
      [{ a: 2 ** 60 }, 'entero fuera del rango seguro (±(2^53 − 1)) no permitido', '$.a'],
      [{ a: undefined }, 'undefined no permitido (omita la clave)', '$.a'],
      [{ a: 1n }, 'tipo bigint no permitido', '$.a'],
      [{ a: () => 1 }, 'tipo function no permitido', '$.a'],
      [{ a: Symbol('x') }, 'tipo symbol no permitido', '$.a'],
      [{ z: { when: new Date(0) } }, 'solo se admiten objetos planos (no fechas, mapas, conjuntos ni instancias de clase)', '$.z.when'],
      [{ m: new Map() }, 'solo se admiten objetos planos (no fechas, mapas, conjuntos ni instancias de clase)', '$.m'],
      [sparse, 'hueco en arreglo ralo no permitido', '$[1]'],
      [circular, 'referencia circular', '$.self.back'],
      [deep(70), 'profundidad máxima (64) superada', `$${'.d'.repeat(64)}`],
    ];
    for (const [value, reason, path] of cases) {
      expect(canonicalize(value), reason).toEqual({ ok: false, reason, path });
      let thrown: unknown;
      try {
        canonicalStringify(value);
      } catch (e) {
        thrown = e;
      }
      expect(thrown).toBeInstanceOf(CanonicalError);
      expect((thrown as CanonicalError).path).toBe(path);
    }
    expect(canonicalStringify(deep(63)).length).toBeGreaterThan(0);
  });
});

// ── deepFreeze ─────────────────────────────────────────────────────────────────────────────────────────────────────────
describe('deepFreeze con corte en lo ya congelado a fondo', () => {
  it('congela todo, también lo alcanzable desde objetos que antes se congelaron solo en superficie', () => {
    const inner = { n: { deep: [1, { x: 2 }] } };
    const shallow = Object.freeze({ inner }); // congelado, pero `inner` no
    expect(Object.isFrozen(inner)).toBe(false);
    const root = { shallow, list: [shallow, { y: 1 }] };
    deepFreeze(root);
    expect(isDeepFrozen(root)).toBe(true);
    expect(Object.isFrozen(inner.n.deep[1])).toBe(true);
  });
  it('una estructura nueva que cuelga de otra ya congelada se congela entera, y la ya congelada no se vuelve a recorrer', () => {
    const base = deepFreeze({ rows: [{ a: 1 }, { a: 2 }] });
    const next = { base, extra: { fresh: [{ z: 1 }] } };
    deepFreeze(next);
    expect(isDeepFrozen(next)).toBe(true);
    // La semántica no cambia: un Map sigue rechazándose, sea cual sea el estado previo del resto.
    expect(() => deepFreeze({ base, bad: new Map() })).toThrow(TypeError);
  });
  it('un objeto congelado de forma superficial por otra vía no se da por congelado a fondo', () => {
    const child = { v: 1 };
    const parent = Object.freeze({ child });
    deepFreeze({ parent });
    expect(Object.isFrozen(child)).toBe(true);
  });
  it('devuelve valores primitivos y repeticiones sin cambios', () => {
    expect(deepFreeze(5)).toBe(5);
    expect(deepFreeze(null)).toBe(null);
    const o = deepFreeze({ a: [1] });
    expect(deepFreeze(o)).toBe(o);
  });
});

// ── redactor ───────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Referencia: el barrido original (todos los secretos, ordenados, uno tras otro). */
function refRedact(secretsIn: readonly string[], text: string): string {
  const ordered = [...new Set(secretsIn)].filter((s) => s.length >= 3).sort((a, b) => b.length - a.length || (a < b ? -1 : a > b ? 1 : 0));
  let out = text;
  for (const s of ordered) if (out.includes(s)) out = out.split(s).join(REDACTED);
  return out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, REDACTED).replace(/\d{9,}/g, REDACTED);
}

describe('redactor con libros de secretos', () => {
  const rng = createRng(31);
  const alphabet = ['a', 'b', 'c', 'd', 'e', 'r', 'o', ' ', '[', ']', '@', '.', '1', '2', '3', 'ñ'];
  const word = (min: number, max: number): string => Array.from({ length: rng.int(min, max) }, () => rng.pick(alphabet)).join('');
  it('barre igual que el barrido original, con secretos en libros, sueltos y repetidos, y textos que los contienen o los forman al sustituir', () => {
    for (let round = 0; round < 300; round++) {
      const secrets = Array.from({ length: rng.int(0, 12) }, () => word(1, 6));
      // Secretos que pueden formarse con el propio marcador `[redactado]` al sustituir otro.
      if (rng.int(0, 3) === 0) secrets.push('red', 'ado]', 'ctad', '[re');
      const split = rng.int(0, secrets.length);
      const R = createRedactor();
      R.protectBook(secretBookOf(secrets.slice(0, split)));
      R.protect(secrets.slice(split));
      if (rng.int(0, 4) === 0) R.protectBook(secretBookOf(secrets)); // repetidos entre libro y sueltos
      for (let i = 0; i < 6; i++) {
        const text = Array.from({ length: rng.int(0, 5) }, () => (rng.int(0, 2) === 0 && secrets.length > 0 ? rng.pick(secrets) : word(0, 8))).join(rng.pick(['', ' ', '-']));
        expect(R.line(text), JSON.stringify({ secrets, text })).toBe(refRedact(secrets, text));
      }
    }
  });
  it('protege después de haber barrido (los secretos nuevos se aplican a las líneas siguientes)', () => {
    const R = createRedactor();
    expect(R.line('el valor Bogotá aparece')).toBe('el valor Bogotá aparece');
    R.protect(['Bogotá']);
    expect(R.line('el valor Bogotá aparece')).toBe(`el valor ${REDACTED} aparece`);
    R.protectBook(secretBookOf(['valor']));
    expect(R.line('el valor Bogotá aparece')).toBe(`el ${REDACTED} ${REDACTED} aparece`);
  });
  it('ignora nulos, booleanos y valores cortos, y con `leak` no toca el texto', () => {
    const R = createRedactor();
    R.protect([null, true, false, 'ab', 12]);
    R.protectBook(secretBookOf([null, true, 'xy', 7]));
    expect(R.line('ab 12 xy 7 true')).toBe('ab 12 xy 7 true');
    const L = createRedactor({ leak: true });
    L.protect(['secreto']);
    expect(L.line('secreto@correo.com')).toBe('secreto@correo.com');
  });
});

// ── titulares, auditoría, política ─────────────────────────────────────────────────────────────────────────────────────
describe('ordenación de titulares', () => {
  it('uniqueSorted y unionHolders ordenan por unidad de código, como compareIds', () => {
    const rng = createRng(41);
    const ids = ['C10', 'C2', 'C1', 'S00010', 'S00002', 'Ñ1', 'a', 'B', '', '\u{1F600}x', 'zz'];
    for (let i = 0; i < 100; i++) {
      const a = Array.from({ length: rng.int(0, 12) }, () => rng.pick(ids));
      const b = Array.from({ length: rng.int(0, 12) }, () => rng.pick(ids));
      expect(uniqueSorted(a)).toEqual([...new Set(a)].sort(compareIds));
      expect(unionHolders([a, b])).toEqual([...new Set([...a, ...b])].sort(compareIds));
    }
  });
});

describe('cadena de auditoría', () => {
  const draft = (i: number): AuditDraft => ({
    pep: 'pep.app', kind: 'decision', t: i, requestId: `R${i}`, requestShape: 'read x', policyVersion: 'v1', policyHash: 'h', rules: [], outcome: 'PERMIT', reasons: [], effects: [], contextDigest: `d${i}`,
  });
  it('detecta una copia alterada aunque los registros originales no se vuelvan a hashear', () => {
    const log = createAuditLog();
    for (let i = 0; i < 5; i++) log.write(draft(i));
    const records = [...log.records];
    expect(verifyChain(records)).toEqual({ ok: true, length: 5 });
    const forged = records.map((r, i) => (i === 2 ? { ...r, outcome: 'DENY' as const } : r));
    expect(verifyChain(forged)).toMatchObject({ ok: false, brokenAt: 2, reason: 'hash' });
    const relinked = records.map((r, i) => (i === 3 ? { ...r, prevHash: 'x' } : r));
    expect(verifyChain(relinked)).toMatchObject({ ok: false, brokenAt: 3, reason: 'prevHash' });
    expect(verifyChain([records[1], records[0]])).toMatchObject({ ok: false, brokenAt: 0, reason: 'seq' });
  });
});

describe('policyHashOf con memoria por ejecución', () => {
  it('la memoria vale solo dentro del alcance: fuera de él un cambio en la política cambia la huella', () => {
    const policy = { ...POLICY_V1, rules: [...POLICY_V1.rules] };
    expect(Object.isFrozen(policy)).toBe(false);
    const before = policyHashOf(policy);
    withPolicyHashScope(() => {
      expect(policyHashOf(policy)).toBe(before);
      expect(policyHashOf(policy)).toBe(before);
    });
    (policy as { version: string }).version = 'v-otra';
    expect(policyHashOf(policy)).not.toBe(before);
    // Y el alcance anterior no dejó nada guardado.
    expect(withPolicyHashScope(() => policyHashOf(policy))).toBe(policyHashOf(policy));
  });
});
