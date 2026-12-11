/**
 * Módulo NEUTRO (ni motor ni consultas): lo importan `engine/epochs` y `query/physicalAlign` para que la resolución de selectores clave#ocurrencia sea la misma.
 * Épocas: estado de las fuentes y aplicación ACUMULATIVA de los `Change` de cada época (spec §4.3, arquitectura §6).
 * Un cambio que no se puede aplicar (selector inexistente, columna inexistente, tamaño fuera de cota) devuelve un motivo
 * con la RUTA del cambio; nunca el valor (I13). No lanza.
 */
import type { Change, DatasetId, RuleSpec, Scalar, SourceId, SourceSet } from './contract';
import { SOURCE_IDS } from './contract';
import { isValidColumnName, resolveRowSel, rowKeyText } from './ids';
import { MAX_COLUMNS, MAX_SOURCE_ROWS_EXPERIMENTAL } from './limits';

/** Columna clave y dataset de cada fuente (para resolver `RowSel`). Las usan el motor y las consultas. */
export const SOURCE_KEY_COLUMN = { ventas: 'txn', clientes: 'cliente' } as const;
export const SOURCE_DATASET = { ventas: 'ventas.transacciones', clientes: 'crm.clientes' } as const satisfies Record<string, DatasetId>;

export interface SourceState {
  readonly id: SourceId;
  readonly dataset: DatasetId;
  keyColumn: string;
  schema: string[];
  rows: Scalar[][];
  available: boolean;
}

export function initSources(sources: SourceSet): Record<SourceId, SourceState> {
  const make = (id: SourceId): SourceState => {
    const s = sources[id];
    return {
      id,
      dataset: SOURCE_DATASET[id],
      keyColumn: SOURCE_KEY_COLUMN[id],
      schema: [...s.schema],
      rows: s.rows.map((r) => s.schema.map((c): Scalar => (Object.prototype.hasOwnProperty.call(r, c) ? r[c] : null))),
      available: true,
    };
  };
  return { ventas: make('ventas'), clientes: make('clientes') };
}

export interface ApplyResult {
  readonly rule: RuleSpec;
  readonly reasons: readonly string[];
  /** Renombres aplicados (para trasladar la clasificación de la columna antigua a la nueva). */
  readonly renames: readonly { readonly source: SourceId; readonly from: string; readonly to: string }[];
}

function keysOf(s: SourceState): string[] {
  const k = s.schema.indexOf(s.keyColumn);
  return k < 0 ? [] : s.rows.map((r) => rowKeyText(r[k]));
}

/** Aplica `changes` (en orden) sobre `state`, que se MUTA. `pathPrefix` identifica la época en los motivos. */
export function applyChanges(
  state: Record<SourceId, SourceState>,
  rule: RuleSpec,
  changes: readonly Change[],
  pathPrefix: string,
): ApplyResult {
  const reasons: string[] = [];
  const renames: { source: SourceId; from: string; to: string }[] = [];
  let current = rule;
  changes.forEach((ch, i) => {
    const at = `${pathPrefix}.changes[${i}]`;
    const fail = (msg: string): void => {
      reasons.push(`${at}: ${msg}`);
    };
    if (ch.kind === 'set-rule') {
      current = { ...ch.rule };
      return;
    }
    if (!(SOURCE_IDS as readonly string[]).includes(ch.source)) return fail('fuente desconocida');
    const s = state[ch.source];
    if (ch.kind === 'drop-source') {
      s.available = false;
      return;
    }
    if (!s.available) return fail('la fuente está retirada');
    if (ch.kind === 'rename-column') {
      const fi = s.schema.indexOf(ch.from);
      if (fi < 0) return fail('la columna origen del renombre no existe');
      if (!isValidColumnName(ch.to) || s.schema.includes(ch.to)) return fail('el nombre nuevo no es válido o ya existe');
      s.schema[fi] = ch.to;
      if (s.keyColumn === ch.from) s.keyColumn = ch.to;
      renames.push({ source: ch.source, from: ch.from, to: ch.to });
      return;
    }
    const ordinal = resolveRowSel(keysOf(s), ch.row);
    if (ordinal === null) return fail('el selector de fila no existe en la fuente');
    const idx = ordinal - 1;
    if (ch.kind === 'set-cell') {
      const ci = s.schema.indexOf(ch.column);
      if (ci < 0) return fail('la columna no existe en la fuente');
      s.rows[idx] = s.rows[idx].map((v, j) => (j === ci ? ch.value : v));
      return;
    }
    if (ch.kind === 'delete-row') {
      s.rows.splice(idx, 1);
      return;
    }
    // duplicate-row: la copia (con `override` opcional) se añade AL FINAL, como un reenvío.
    if (s.rows.length + 1 > MAX_SOURCE_ROWS_EXPERIMENTAL) return fail('se superaría el máximo de filas de la fuente');
    const copy = [...s.rows[idx]];
    if (ch.override) {
      for (const name of Object.keys(ch.override)) {
        const ci = s.schema.indexOf(name);
        if (ci < 0 || s.schema.length > MAX_COLUMNS) return fail('el override nombra una columna inexistente');
        copy[ci] = ch.override[name];
      }
    }
    s.rows.push(copy);
  });
  return { rule: current, reasons, renames };
}

