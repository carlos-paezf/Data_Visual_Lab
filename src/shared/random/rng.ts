/**
 * PRNG determinista con semilla (mulberry32). Misma semilla → misma secuencia, sin `Math.random` ni reloj.
 * Lógica pura y sin dominio: la usan los generadores sintéticos de todos los simuladores.
 * Cada llamada a `mulberry32` / `createRng` devuelve un generador independiente con su propio estado.
 */

/** Núcleo: devuelve una función que produce uniformes en [0, 1). La semilla se sanea a entero de 32 bits sin signo (no finito → 0). */
export function mulberry32(seed: number): () => number {
  let state = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Rng {
  /** Uniforme en [0, 1). */
  random(): number;
  /** Entero uniforme en [lo, hi], ambos inclusive. Argumentos no finitos se sustituyen por 0. */
  int(lo: number, hi: number): number;
  /** Elemento uniforme. Lanza `RangeError` si la lista está vacía. */
  pick<T>(items: readonly T[]): T;
  /** Fisher–Yates; devuelve una copia y no muta la entrada. */
  shuffle<T>(items: readonly T[]): T[];
  /** Normal estándar N(0, 1) por Box–Muller (descarta la segunda variable para mantener el flujo simple y determinista). */
  normal(): number;
}

export function createRng(seed: number): Rng {
  const random = mulberry32(seed);

  const int = (lo: number, hi: number): number => {
    let a = Number.isFinite(lo) ? Math.ceil(lo) : 0;
    let b = Number.isFinite(hi) ? Math.floor(hi) : 0;
    if (b < a) [a, b] = [b, a];
    return a + Math.floor(random() * (b - a + 1));
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) throw new RangeError('pick: lista vacía');
    return items[int(0, items.length - 1)];
  };

  const shuffle = <T>(items: readonly T[]): T[] => {
    const out = items.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = int(0, i);
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };

  const normal = (): number => {
    const u1 = 1 - random(); // en (0, 1]: evita log(0)
    const u2 = random();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };

  return { random, int, pick, shuffle, normal };
}

/** Deriva una semilla independiente a partir de una semilla base y una etiqueta numérica (para flujos separados). */
export function deriveSeed(seed: number, tag: number): number {
  const s = (Number.isFinite(seed) ? Math.trunc(seed) : 0) >>> 0;
  return (Math.imul(s ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(tag + 1, 0xc2b2ae35)) >>> 0;
}
