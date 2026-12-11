/**
 * Congelación profunda de estructuras de datos planas (objetos y arreglos).
 *
 * Uso: las pruebas de pureza (I19) congelan un resultado de ejecución y comprueban que las consultas no lo mutan; el motor puede
 * congelar su resultado antes de entregarlo. Es iterativa (sin recursión) para no desbordar la pila con grafos grandes.
 *
 * Alcance deliberado: solo objetos planos y arreglos. `Map`, `Set` y las vistas de `ArrayBuffer` NO se admiten, porque
 * `Object.freeze` no impide mutarlos (o lanza): se rechazan con `TypeError` para que el dominio no los use por descuido.
 * Determinista y sin dependencias: no importa nada.
 *
 * Rendimiento (§18): `deepFreeze` recuerda los objetos que ella misma congeló EN PROFUNDIDAD (`settled`). Un objeto congelado no puede
 * cambiar sus propiedades, y todo lo alcanzable desde él ya estaba congelado cuando se registró, así que una segunda congelación de ese
 * subárbol no tiene nada que hacer y se corta. Se corta SOLO en los objetos registrados, nunca en cualquier `Object.isFrozen`: un
 * objeto congelado a medias (`Object.freeze` superficial) seguirá recorriéndose hasta el fondo, como antes.
 */

function assertSupported(o: object): void {
  if (o instanceof Map || o instanceof Set || o instanceof WeakMap || o instanceof WeakSet || ArrayBuffer.isView(o) || o instanceof ArrayBuffer) {
    throw new TypeError('deepFreeze: Map, Set y buffers no se admiten en el dominio de gobernanza (no se pueden congelar de verdad)');
  }
}

/** Objetos que `deepFreeze` ya dejó congelados con todo lo alcanzable desde ellos. */
const settled = new WeakSet<object>();

/** Congela `value` y todo lo alcanzable por sus propiedades propias enumerables. Devuelve el mismo objeto. */
export function deepFreeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || settled.has(value)) return value;
  // Cada objeto se registra en `settled` al visitarlo (eso también corta los ciclos y los alias). Si algo lanza, se anulan los registros de
  // esta pasada: lo que quedó congelado a medias no se da por congelado a fondo.
  const visited: object[] = [];
  const stack: object[] = [value];
  try {
    while (stack.length > 0) {
      const cur = stack.pop() as object;
      if (settled.has(cur)) continue; // alias ya visitado en esta pasada
      assertSupported(cur);
      settled.add(cur);
      visited.push(cur);
      Object.freeze(cur);
      for (const child of Object.values(cur)) if (typeof child === 'object' && child !== null && !settled.has(child)) stack.push(child);
    }
  } catch (e) {
    for (const o of visited) settled.delete(o);
    throw e;
  }
  return value;
}

/** `true` si `deepFreeze` ya dejó `value` congelado a fondo. */
export const isSettled = (value: unknown): boolean => typeof value === 'object' && value !== null && settled.has(value);

/**
 * Congela y da por congelado a fondo un arreglo de PRIMITIVOS (identificadores, textos) sin recorrerlo: no tiene hijos que congelar.
 * Quien llama garantiza que todos los elementos son primitivos; con cualquier otra cosa dentro habría que usar `deepFreeze`.
 */
export function freezeFlat<T extends readonly (string | number | boolean | null)[]>(values: T): T {
  Object.freeze(values);
  settled.add(values);
  return values;
}

/**
 * Congela un arreglo ya armado cuyos elementos, salvo los `fresh`, estaban congelados a fondo (`isSettled`) antes: solo se recorren los
 * `fresh`. Evita volver a mirar miles de registros intactos cada vez que unos pocos cambian. Quien llama garantiza esa condición; si algún
 * elemento no `fresh` no estuviera congelado a fondo, habría que usar `deepFreeze` sobre el arreglo entero.
 */
export function freezeAssembled<T extends object>(items: readonly T[], fresh: readonly T[]): readonly T[] {
  for (const f of fresh) deepFreeze(f);
  Object.freeze(items);
  settled.add(items);
  return items;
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
