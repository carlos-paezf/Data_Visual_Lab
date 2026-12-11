/**
 * Generalización (especificación §5.3): ciudad → región; edad → rango más ancho.
 *
 * Solo hay jerarquía definida para `ciudad` y `rango_edad`; cualquier otra columna, o una que no sea de texto, es
 * incumplible (`obligation-unfulfillable`).
 *  - `ciudad`: nivel 1 → región (Bogotá y Medellín: «Región Andina»; Cali: «Región Pacífica»; otra: «Otra región»);
 *    nivel ≥ 2 → «Colombia».
 *  - `rango_edad`: sea `[a, b]` el rango y `m = (a + b) / 2`. Con ancho `W = 10 · (nivel + 1)`, el resultado es
 *    `[⌊m / W⌋ · W, ⌊m / W⌋ · W + W − 1]` (nivel 1 → rangos de 20 años). Un rango ilegible da «Todas las edades».
 */
import type { ColumnSpec, Scalar } from '../types';

const REGION: Readonly<Record<string, string>> = { Bogotá: 'Región Andina', Medellín: 'Región Andina', Cali: 'Región Pacífica' };

export function generalizeCompatible(column: string, type: ColumnSpec['type'], level: number): boolean {
  return type === 'string' && Number.isInteger(level) && level >= 1 && (column === 'ciudad' || column === 'rango_edad');
}

export function generalizeValue(column: string, level: number, value: Scalar): string {
  const text = String(value);
  if (column === 'ciudad') return level >= 2 ? 'Colombia' : (REGION[text] ?? 'Otra región');
  const m = /^(\d+)-(\d+)$/.exec(text);
  if (!m) return 'Todas las edades';
  const width = 10 * (level + 1);
  const lo = Math.floor((Number(m[1]) + Number(m[2])) / 2 / width) * width;
  return `${lo}-${lo + width - 1}`;
}
