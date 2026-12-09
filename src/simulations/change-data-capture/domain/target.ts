import type { DeleteMarker, Delta, TargetRow, Ver } from './types';

/**
 * Destino mutable interno del motor (tabla `ventas_replica` como multiconjunto, A8), con metadatos por clave
 * (última versión y marcador de borrado) y conjuntos de identificadores vistos (persistidos en el commit del destino).
 * Acumula las claves modificadas para emitir parches (`Delta.tgt`) sin copiar el destino completo.
 */
export class TargetModel {
  readonly rows = new Map<string, TargetRow[]>();
  readonly lastVer = new Map<string, Ver>();
  readonly markers = new Map<string, DeleteMarker>();
  readonly seenIds = new Set<string>();
  readonly seenPos = new Set<string>();
  inconsistent = false;
  private dirtyRows = new Set<string>();
  private dirtyMarkers = new Set<string>();
  private cleared = false;

  setRows(key: string, rows: TargetRow[] | null): void {
    if (rows === null || rows.length === 0) this.rows.delete(key);
    else this.rows.set(key, rows);
    this.dirtyRows.add(key);
  }

  setMarker(key: string, m: DeleteMarker | null): void {
    if (m === null) {
      if (!this.markers.delete(key)) return;
    } else this.markers.set(key, m);
    this.dirtyMarkers.add(key);
  }

  /** Vacía el destino (TRUNCATE / reemplazo atómico) y reinicia metadatos y marcadores. */
  clear(): void {
    this.rows.clear();
    this.lastVer.clear();
    this.markers.clear();
    this.dirtyRows.clear();
    this.dirtyMarkers.clear();
    this.cleared = true;
  }

  keyCount(): number {
    return this.rows.size;
  }

  /** Parche con lo modificado desde el último parche. */
  takePatch(): NonNullable<Delta['tgt']> {
    const patch: NonNullable<Delta['tgt']> = {};
    if (this.cleared) patch.clear = true;
    patch.rows = [...this.dirtyRows].sort().map((k) => [k, this.rows.get(k) ?? null] as [string, TargetRow[] | null]);
    if (this.dirtyMarkers.size > 0 || this.cleared) {
      // Tras un clear los marcadores vigentes se reponen explícitamente.
      const keys = this.cleared ? [...this.markers.keys()] : [...this.dirtyMarkers];
      patch.markers = keys.sort().map((k) => [k, this.markers.get(k) ?? null] as [string, DeleteMarker | null]);
    }
    patch.inconsistent = this.inconsistent;
    this.dirtyRows = new Set();
    this.dirtyMarkers = new Set();
    this.cleared = false;
    return patch;
  }
}

export function sumImporte(rows: readonly TargetRow[]): number {
  let s = 0;
  for (const r of rows) {
    const n = typeof r.importe === 'number' ? r.importe : typeof r.importe === 'string' ? Number(r.importe) : 0;
    if (Number.isFinite(n)) s += n;
  }
  return s;
}
