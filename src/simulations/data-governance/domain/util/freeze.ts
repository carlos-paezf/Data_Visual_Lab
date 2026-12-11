/**
 * Congelación profunda de estructuras de datos planas (objetos y arreglos).
 *
 * Uso: las pruebas de pureza (I19) congelan un resultado de ejecución y comprueban que las consultas no lo mutan; el motor puede
 * congelar su resultado antes de entregarlo. Es iterativa (sin recursión) para no desbordar la pila con grafos grandes.
 *
 * Alcance deliberado: solo objetos planos y arreglos. `Map`, `Set` y las vistas de `ArrayBuffer` NO se admiten, porque
 * `Object.freeze` no impide mutarlos (o lanza): se rechazan con `TypeError` para que el dominio no los use por descuido.
 * Determinista y sin dependencias: no importa nada.
 */

function assertSupported(o: object): void {
  if (o instanceof Map || o instanceof Set || o instanceof WeakMap || o instanceof WeakSet || ArrayBuffer.isView(o) || o instanceof ArrayBuffer) {
    throw new TypeError('deepFreeze: Map, Set y buffers no se admiten en el dominio de gobernanza (no se pueden congelar de verdad)');
  }
}

/** Congela `value` y todo lo alcanzable por sus propiedades propias enumerables. Devuelve el mismo objeto. */
export function deepFreeze<T>(value: T): T {
  const seen = new WeakSet<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (typeof cur !== 'object' || cur === null || seen.has(cur)) continue;
    seen.add(cur);
    assertSupported(cur);
    Object.freeze(cur);
    for (const child of Object.values(cur)) stack.push(child);
  }
  return value;
}

/** `true` si `value` y todo lo alcanzable están congelados (no basta con que la raíz lo esté). */
export function isDeepFrozen(value: unknown): boolean {
  const seen = new WeakSet<object>();
  const stack: unknown[] = [value];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (typeof cur !== 'object' || cur === null || seen.has(cur)) continue;
    seen.add(cur);
    if (!Object.isFrozen(cur)) return false;
    for (const child of Object.values(cur)) stack.push(child);
  }
  return true;
}
