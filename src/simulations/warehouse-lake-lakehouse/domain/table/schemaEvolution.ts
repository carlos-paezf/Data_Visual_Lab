/**
 * Evolución de esquemas por `fieldId`. Las versiones antiguas conservan sus archivos con su esquema; el lector
 * (`FileIO.read`) resuelve por identidad de campo, no por nombre.
 *  - añadir opcional: los archivos viejos leen `null`; añadir obligatoria: rechazada salvo `defaultValue`;
 *  - ampliación compatible int → long; cualquier otro cambio de tipo: `schema-incompatible`;
 *  - renombrar: por `fieldId`; eliminar columna: se oculta (los archivos la conservan hasta reescribirse).
 */
import type { Field, Schema } from '../contract';
import { Alloc, finish, reject } from './planning';
import type { PlanResult } from './planning';
import type { ConflictPolicy, SchemaChange, TableWriteRequest } from './types';

export function schemaChangeRequest(o: { tableId: string; writerId: string; baseVersion: number; change: SchemaChange; policy?: ConflictPolicy }): TableWriteRequest {
  return {
    tableId: o.tableId, writerId: o.writerId, baseVersion: o.baseVersion, kind: 'schema', mode: 'cow', changes: [],
    policy: o.policy ?? 'abort', schemaChange: o.change,
  };
}

/** Aplica un cambio a un esquema. Devuelve el esquema nuevo (sin `id` definitivo) o el motivo de rechazo. */
export function applySchemaChange(schema: Schema, allSchemas: readonly Schema[], partitionSpec: readonly string[], change: SchemaChange): { ok: true; fields: Field[] } | { ok: false; detail: string } {
  if (change === null || typeof change !== 'object') return { ok: false, detail: 'cambio de esquema ausente' };
  const fields = [...schema.fields];
  const find = (id: unknown): number => fields.findIndex((f) => f.id === id);
  switch (change.op) {
    case 'add-column': {
      if (typeof change.name !== 'string' || change.name === '') return { ok: false, detail: 'nombre de columna inválido' };
      if (!['string', 'int', 'long', 'date', 'bool'].includes(change.type)) return { ok: false, detail: `tipo desconocido «${String(change.type)}»` };
      if (fields.some((f) => f.name === change.name)) return { ok: false, detail: `la columna «${change.name}» ya existe` };
      const required = change.required === true;
      if (required && (change.defaultValue === undefined || change.defaultValue === null)) {
        return { ok: false, detail: `columna obligatoria «${change.name}» sin valor por defecto: las filas existentes no tendrían valor` };
      }
      const id = Math.max(-1, ...allSchemas.flatMap((s) => s.fields.map((f) => f.id))) + 1;
      fields.push({ id, name: change.name, type: change.type, required, ...(change.defaultValue !== undefined ? { defaultValue: change.defaultValue } : {}) });
      return { ok: true, fields };
    }
    case 'change-type': {
      const i = find(change.fieldId);
      if (i < 0) return { ok: false, detail: `campo ${String(change.fieldId)} inexistente` };
      const f = fields[i] as Field;
      if (f.type === 'int' && change.to === 'long') { fields[i] = { ...f, type: 'long' }; return { ok: true, fields }; }
      return { ok: false, detail: `cambio de tipo incompatible ${f.type} → ${String(change.to)} (solo int → long es una ampliación compatible)` };
    }
    case 'rename': {
      const i = find(change.fieldId);
      if (i < 0) return { ok: false, detail: `campo ${String(change.fieldId)} inexistente` };
      if (typeof change.to !== 'string' || change.to === '') return { ok: false, detail: 'nombre nuevo inválido' };
      if (fields.some((f) => f.name === change.to)) return { ok: false, detail: `la columna «${change.to}» ya existe` };
      const f = fields[i] as Field;
      if (partitionSpec.includes(f.name)) return { ok: false, detail: `«${f.name}» es columna de partición: no se renombra en este modelo` };
      fields[i] = { ...f, name: change.to };
      return { ok: true, fields };
    }
    case 'drop-column': {
      const i = find(change.fieldId);
      if (i < 0) return { ok: false, detail: `campo ${String(change.fieldId)} inexistente` };
      const f = fields[i] as Field;
      if (schema.keyIds.includes(f.id)) return { ok: false, detail: `«${f.name}» forma parte de la clave` };
      if (partitionSpec.includes(f.name)) return { ok: false, detail: `«${f.name}» es columna de partición` };
      fields.splice(i, 1);
      return { ok: true, fields };
    }
    default:
      return { ok: false, detail: `operación de esquema desconocida «${String((change as { op: unknown }).op)}»` };
  }
}

export function planSchemaChange(a: Alloc): PlanResult {
  const { req, schema, base, state } = a.ctx;
  const r = applySchemaChange(schema, state.meta.schemas, state.meta.partitionSpec, req.schemaChange as SchemaChange);
  if (!r.ok) return reject(r.detail, 'schema-incompatible');
  const id = state.meta.schemas.length;
  const next: Schema = { id, fields: r.fields, keyIds: schema.keyIds };
  return finish(a, {
    operation: 'schema', schemas: [...state.meta.schemas, next], schemaId: id,
    keepFiles: base.manifest, newFiles: [], keepDeletes: base.deleteFiles, newDeletes: [],
    footprint: { kind: 'schema', writeKeys: [], insertKeys: [], removedFiles: [], targetFiles: [], partitions: [], overwrite: false, schemaChange: true },
    totalRows: Number(base.summary['totalRows'] ?? 0), filesRemoved: 0,
  });
}
