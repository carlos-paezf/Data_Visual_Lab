import { hasOwn } from './safe';
import type { DataContract, FieldSpec, SourceFormat } from './types';

/**
 * Evolución de esquemas (Anexo D.2). `evaluateSchemaChange(contract, change, consumers)` decide si un cambio es `compatible`,
 * exige una `migration` o es `blocking`, según el modo de compatibilidad del contrato (`backward` | `forward` | `full` | `none`), el
 * formato de la fuente (CSV no admite anidamiento) y las columnas que usa cada consumidor (`strictSchema` rompe ante columnas nuevas).
 * Función pura: no modifica el contrato.
 */

export const SCHEMA_CHANGE_KINDS = ['optional-column', 'required-column', 'type-change', 'rename', 'drop', 'nested-field', 'incompatible-schema'] as const;
export type SchemaChangeKind = (typeof SCHEMA_CHANGE_KINDS)[number];
export type SchemaCompatibility = 'compatible' | 'migration' | 'blocking';

/** Tipos de destino de un cambio de tipo (incluye `decimal`, que el motor de validación aún no usa). */
export type SchemaType = FieldSpec['type'] | 'decimal';

export interface SchemaChange {
  readonly kind: SchemaChangeKind;
  /** Columna afectada (para `nested-field`, la ruta, p. ej. `cliente.direccion`). */
  readonly column: string;
  /** `rename`: nuevo nombre. */
  readonly to?: string;
  /** `type-change`: tipo nuevo. */
  readonly newType?: SchemaType;
  /** `required-column`: ¿trae valor por defecto? */
  readonly hasDefault?: boolean;
  /** `incompatible-schema`: esquema completo propuesto. */
  readonly newSchema?: readonly FieldSpec[];
  /** Formato de la fuente (por defecto JSON). */
  readonly format?: SourceFormat;
}

export interface SchemaConsumer {
  readonly id: string;
  /** Columnas que lee el consumidor. */
  readonly columns: readonly string[];
  /** Un consumidor con esquema estricto se rompe ante columnas nuevas. */
  readonly strictSchema?: boolean;
  /** Columnas que el consumidor lee a través de un alias o una vista (un renombramiento no lo rompe). */
  readonly aliasedColumns?: readonly string[];
}

export interface SchemaEvaluation {
  readonly compatibility: SchemaCompatibility;
  readonly reasons: readonly string[];
  readonly affectedConsumers: readonly string[];
  readonly migration?: { readonly steps: readonly string[]; readonly sql?: string };
}

/** Consumidores del caso: los dos productos de Gold leen las columnas de ventas sin alias ni esquema estricto. */
export const DEFAULT_CONSUMERS: readonly SchemaConsumer[] = Object.freeze([
  Object.freeze({ id: 'ventas_detalle', columns: Object.freeze(['txn', 'cliente', 'importe', 'fecha']) }),
  Object.freeze({ id: 'ventas_por_ciudad', columns: Object.freeze(['txn', 'cliente', 'importe']) }),
]);

/**
 * R1-01: Bronze es append-only e inmutable: una migración sobre un dataset `bronze.*` NUNCA emite `ALTER` ni `UPDATE` sobre él. Se define una vista
 * derivada que lee de Bronze y expone la columna corregida; el histórico crudo no cambia.
 */
const isBronze = (dataset: string): boolean => dataset.startsWith('bronze.');
const viewName = (dataset: string, suffix: string): string => `v_${dataset.replace(/\W/g, '_')}_${suffix}`;

const result = (compatibility: SchemaCompatibility, reasons: string[], affected: string[] = [], migration?: SchemaEvaluation['migration']): SchemaEvaluation =>
  ({ compatibility, reasons, affectedConsumers: affected, ...(migration ? { migration } : {}) });

/** Un par (modo, cambio) es seguro sin migrar solo si el modo lo permite explícitamente. */
export function evaluateSchemaChange(contract: DataContract, change: SchemaChange, consumers: readonly SchemaConsumer[] = []): SchemaEvaluation {
  const mode = contract.compatibility;
  const column = change.column;
  const uses = consumers.filter((c) => c.columns.includes(column));
  const unaliased = uses.filter((c) => !(c.aliasedColumns ?? []).includes(column));
  const strict = consumers.filter((c) => c.strictSchema === true);
  const spec = contract.schema.find((f) => f.name === column);
  const isKey = contract.keys.includes(column);
  const ids = (cs: readonly SchemaConsumer[]) => cs.map((c) => c.id);

  switch (change.kind) {
    case 'optional-column': {
      if (spec) return result('blocking', [`La columna ${column} ya existe en ${contract.id}`]);
      const r: string[] = [`Columna opcional nueva ${column}: los datos anteriores siguen siendo válidos (modo ${mode})`];
      if (mode === 'none') return result('migration', [...r, 'El contrato no declara compatibilidad (none): hay que coordinar la publicación con los consumidores'], ids(consumers), { steps: ['Versionar el contrato', 'Avisar a los consumidores'] });
      if (strict.length) return result('migration', [...r, `Los consumidores con esquema estricto (${ids(strict).join(', ')}) se rompen ante columnas nuevas`], ids(strict), { steps: ['Actualizar el esquema esperado de los consumidores estrictos', 'Desplegar en orden: consumidores, luego productor'] });
      return result('compatible', r);
    }
    case 'required-column': {
      if (spec) return result('blocking', [`La columna ${column} ya existe en ${contract.id}`]);
      // Un consumidor estricto se rompe con cualquier columna nueva, tenga o no valor por defecto.
      if (change.hasDefault && mode !== 'none' && strict.length === 0) return result('compatible', [`Columna obligatoria ${column} con valor por defecto: las filas anteriores la reciben rellenada (modo ${mode})`]);
      const reasons = [change.hasDefault ? `Columna obligatoria ${column} con valor por defecto, pero ${mode === 'none' ? 'el contrato no garantiza compatibilidad' : `hay consumidores estrictos (${ids(strict).join(', ')})`}`
        : `Columna obligatoria ${column} sin valor por defecto: los datos anteriores no la traen (modo ${mode})`];
      if (mode === 'forward' && strict.length === 0 && !change.hasDefault) reasons.push('En modo forward los lectores antiguos la ignoran, pero el histórico sigue sin valor: hace falta rellenarlo');
      if (isBronze(contract.dataset)) return result('migration', reasons, ids(strict.length ? strict : consumers), {
        steps: [`Bronze es append-only: no se altera ${contract.dataset}`, `Rellenar el histórico (backfill de ${column}) en una vista derivada, con el valor por defecto`, `Exigir ${column} en la vista derivada y en las entregas nuevas`],
        sql: `CREATE VIEW ${viewName(contract.dataset, column)} AS SELECT *, COALESCE(NULL, '<valor-por-defecto>') AS ${column} FROM ${contract.dataset};`,
      });
      return result('migration', reasons, ids(strict.length ? strict : consumers), {
        steps: [`Añadir ${column} como opcional`, `Rellenar el histórico (backfill de ${column})`, `Marcar ${column} como obligatoria`],
        sql: `ALTER TABLE ${contract.dataset} ADD COLUMN ${column} STRING; UPDATE ${contract.dataset} SET ${column} = '<valor-por-defecto>' WHERE ${column} IS NULL;`,
      });
    }
    case 'type-change': {
      if (!spec) return result('blocking', [`La columna ${column} no existe en ${contract.id}`]);
      const to = change.newType;
      if (!to) return result('blocking', ['El cambio de tipo no indica el tipo nuevo']);
      if (spec.type === to) return result('compatible', [`${column} ya es ${to}: sin cambio efectivo`]);
      const cast = `CAST(${column} AS ${to === 'decimal' ? 'DECIMAL(18,2)' : to === 'integer' ? 'BIGINT' : to === 'date' ? 'DATE' : to === 'boolean' ? 'BOOLEAN' : 'STRING'})`;
      if (mode === 'full' && uses.length) return result('blocking', [`Modo full: ${column} (${spec.type} → ${to}) debe poder leerse en ambos sentidos y lo usan ${ids(uses).join(', ')}`], ids(uses));
      const typeReasons = [`${column}: ${spec.type} → ${to} no se lee igual: migrar con ${cast}${uses.length ? ` (lo usan ${ids(uses).join(', ')})` : ''}`];
      if (isBronze(contract.dataset)) return result('migration', typeReasons, ids(uses), {
        steps: [`Bronze es append-only: no se altera ${contract.dataset}`, `Exponer ${column}_nuevo en una vista derivada con ${cast}`, 'Verificar filas no convertibles (cuarentena)', `Migrar los consumidores a ${column}_nuevo`],
        sql: `CREATE VIEW ${viewName(contract.dataset, column + '_nuevo')} AS SELECT *, ${cast} AS ${column}_nuevo FROM ${contract.dataset};`,
      });
      return result('migration', typeReasons, ids(uses), {
        steps: [`Añadir ${column}_nuevo`, `Poblar con ${cast}`, 'Verificar filas no convertibles (cuarentena)', `Sustituir ${column}`],
        sql: `ALTER TABLE ${contract.dataset} ADD COLUMN ${column}_nuevo ${to === 'decimal' ? 'DECIMAL(18,2)' : to}; UPDATE ${contract.dataset} SET ${column}_nuevo = ${cast};`,
      });
    }
    case 'rename': {
      if (!spec) return result('blocking', [`La columna ${column} no existe en ${contract.id}`]);
      if (!change.to) return result('blocking', ['El renombramiento no indica el nombre nuevo']);
      if (change.to === column) return result('compatible', ['El nombre no cambia']);
      if (isKey) return result('blocking', [`${column} es clave del contrato: renombrarla rompe la idempotencia y el MERGE por clave de negocio`], ids(uses));
      if (unaliased.length) return result('blocking', [`${column} → ${change.to}: ${ids(unaliased).join(', ')} la usan sin alias y se romperían`], ids(unaliased));
      return result('migration', [`${column} → ${change.to}: se mantiene un alias durante la transición${uses.length ? ` (los consumidores ${ids(uses).join(', ')} ya leen con alias)` : ' (ningún consumidor la usa)'}`], ids(uses), {
        steps: [`Crear la vista/alias ${column} → ${change.to}`, 'Migrar los consumidores al nombre nuevo', `Retirar el alias de ${column}`],
        sql: `CREATE VIEW v_${contract.dataset.replace(/\W/g, '_')} AS SELECT *, ${change.to} AS ${column} FROM ${contract.dataset};`,
      });
    }
    case 'drop': {
      if (!spec) return result('blocking', [`La columna ${column} no existe en ${contract.id}`]);
      if (isKey) return result('blocking', [`${column} es clave del contrato: eliminarla no es admisible`], ids(uses));
      if (uses.length) return result('blocking', [`${column} la usan ${ids(uses).join(', ')}: eliminarla rompe a los consumidores`], ids(uses));
      if (mode === 'none') return result('migration', [`Sin garantías de compatibilidad: eliminar ${column} exige coordinar`], ids(consumers), { steps: ['Versionar el contrato', 'Avisar a los consumidores'] });
      if (!spec.required || mode === 'backward') return result('compatible', [`Ningún consumidor usa ${column}; eliminar ${spec.required ? 'una columna obligatoria' : 'una opcional'} es admisible en modo ${mode}`]);
      return result('migration', [`En modo ${mode} solo se eliminan sin migrar las columnas opcionales; ${column} es obligatoria`], [], { steps: [`Marcar ${column} como opcional`, 'Esperar una versión', `Eliminar ${column}`] });
    }
    case 'nested-field': {
      const fmt = change.format ?? 'JSON';
      if (fmt === 'CSV') return result('blocking', [`El formato CSV no admite campos anidados (${column})`]);
      if (fmt === 'SQL') return result('migration', [`Un campo anidado (${column}) en una fuente SQL exige aplanarlo o crear una tabla hija`], ids(strict), { steps: [`Aplanar ${column} en columnas planas o tabla hija`], sql: `-- aplanar ${column}` });
      if (mode === 'none' || strict.length) return result('migration', [`Campo anidado ${column}: ${mode === 'none' ? 'sin garantías de compatibilidad' : `los consumidores estrictos (${ids(strict).join(', ')}) no lo esperan`}`], ids(strict), { steps: [`Aplanar ${column} para los consumidores tabulares`] });
      return result('compatible', [`Campo anidado opcional ${column} en ${fmt}: los lectores antiguos lo ignoran`]);
    }
    case 'incompatible-schema': {
      const next = change.newSchema ?? [];
      const names = new Set(next.map((f) => f.name));
      const removedKeys = contract.keys.filter((k) => !names.has(k));
      const removedUsed = consumers.filter((c) => c.columns.some((col) => !names.has(col) && !(c.aliasedColumns ?? []).includes(col)));
      if (removedKeys.length) return result('blocking', [`El esquema nuevo elimina la clave ${removedKeys.join(', ')}`], ids(consumers));
      if (removedUsed.length) return result('blocking', [`El esquema nuevo elimina columnas que usan ${ids(removedUsed).join(', ')}`], ids(removedUsed));
      const changedTypes = next.filter((f) => { const o = contract.schema.find((x) => x.name === f.name); return o !== undefined && o.type !== f.type; });
      const newRequired = next.filter((f) => f.required && !hasOwnSpec(contract.schema, f.name));
      const dropped = contract.schema.filter((f) => !names.has(f.name));
      if (!changedTypes.length && !newRequired.length && !dropped.length) return result('compatible', ['El esquema propuesto es equivalente al actual']);
      const r = [
        ...changedTypes.map((f) => `Cambia el tipo de ${f.name}`), ...newRequired.map((f) => `Nueva columna obligatoria ${f.name}`), ...dropped.map((f) => `Se elimina ${f.name}`),
      ];
      return result('migration', r, ids(consumers), { steps: ['Publicar el esquema nuevo como versión mayor del contrato', 'Migrar el histórico', 'Cambiar los consumidores'] });
    }
  }
}

const hasOwnSpec = (schema: readonly FieldSpec[], name: string): boolean => schema.some((f) => hasOwn(f, 'name') && f.name === name);
