/**
 * Versionado por contenido (A7, I16). Un dataset cambia de versión SOLO si el contenido que se escribe (esquema + filas)
 * tiene una huella distinta de la versión vigente; si es igual, la ejecución referencia la versión existente.
 * Las versiones de cada dataset son estrictamente crecientes (enteros ≥ 1).
 */
import type { Classification, DatasetId, Scalar } from '../contract';
import { formatVersionKey } from '../ids';
import { canonicalStringify } from '../util/canonical';
import { fingerprintOf } from '../util/hash';
import type { DatasetVersion, RunId, VersionRef } from '../types';
import type { Table } from './dispositions';

export function contentHash(table: Table): string {
  return fingerprintOf(canonicalStringify({ schema: table.schema, rows: table.rows }));
}

interface Current {
  readonly ref: VersionRef;
  readonly hash: string;
  readonly table: Table;
}

export class VersionStore {
  readonly versions: DatasetVersion[] = [];
  readonly tables: Record<string, readonly (readonly Scalar[])[]> = {};
  private readonly cur = new Map<DatasetId, Current>();

  current(dataset: DatasetId): VersionRef | undefined {
    return this.cur.get(dataset)?.ref;
  }
  table(dataset: DatasetId): Table | undefined {
    return this.cur.get(dataset)?.table;
  }

  /**
   * Registra el contenido de `dataset`. Devuelve la versión (nueva o la vigente si el contenido es idéntico).
   * `firstVersion` fija el número de la primera versión (las fuentes traen el suyo; las derivadas empiezan en 1).
   */
  register(
    dataset: DatasetId,
    table: Table,
    createdAt: number,
    producedBy: RunId | 'source',
    classification: Readonly<Record<string, Classification>>,
    firstVersion = 1,
  ): { readonly ref: VersionRef; readonly created: boolean } {
    const hash = contentHash(table);
    const prev = this.cur.get(dataset);
    if (prev && prev.hash === hash) return { ref: prev.ref, created: false };
    const ref: VersionRef = { dataset, version: prev ? prev.ref.version + 1 : firstVersion };
    this.cur.set(dataset, { ref, hash, table });
    this.versions.push({
      dataset,
      version: ref.version,
      createdAt,
      producedBy,
      contentHash: hash,
      rowCount: table.rows.length,
      schema: [...table.schema],
      classification: { ...classification },
    });
    this.tables[formatVersionKey(ref)] = table.rows;
    return { ref, created: true };
  }
}
