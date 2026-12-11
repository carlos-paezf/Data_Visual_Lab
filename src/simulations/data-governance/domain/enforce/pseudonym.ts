/**
 * Seudonimización (especificación §5.3, I15). Didáctica y NO criptográfica (`hash53`).
 *
 *  - `con-clave`: `fingerprintOf(clave + '|' + finalidad + '|' + valor)`. La clave es `PSEUDONYM_KEY` y las claves se
 *    derivan por finalidad: el mismo valor da seudónimos distintos para finalidades distintas. Sin la clave (y la
 *    finalidad) no se revierte dentro del modelo. Limitación declarada: la clave viaja en el paquete.
 *  - `sin-clave`: `fingerprintOf(valor)`. Es reversible por diccionario (se calcula el seudónimo de cada candidato y se
 *    compara); NO es anonimización y así se enseña.
 * Una finalidad ausente se toma como cadena vacía.
 */
import type { Purpose, PseudonymMode } from '../contract';
import { PSEUDONYM_KEY } from '../data/scenario';
import { fingerprintOf } from '../util/hash';
import type { Scalar } from '../types';

export function pseudonymize(mode: PseudonymMode, value: Scalar, purpose: Purpose | null): string {
  const text = String(value);
  return mode === 'con-clave' ? fingerprintOf(`${PSEUDONYM_KEY}|${purpose ?? ''}|${text}`) : fingerprintOf(text);
}
