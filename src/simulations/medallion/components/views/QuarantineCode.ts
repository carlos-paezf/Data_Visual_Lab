import type { Operation } from '../../domain/types';

/**
 * Listado SQL del capítulo 8: libro de cuarentena, corrección versionada (Bronze no cambia) y revalidación. Es material
 * didáctico (SQL estándar genérico): la aplicación solo simula estos conceptos y no ejecuta este código.
 */

export interface QuarantineLine { readonly text: string; readonly key?: string }
export const QUARANTINE_SQL_FILE = 'cuarentena.sql';
export const QUARANTINE_SQL_DIALECT = 'SQL estándar genérico (ilustrativo; no se ejecuta)';
export const QUARANTINE_SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'CREATE', 'TABLE', 'VIEW', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'JOIN', 'ON', 'LEFT', 'EXISTS',
]);

export function quarantineSql(): QuarantineLine[] {
  const L = (text: string, key?: string): QuarantineLine => (key ? { text, key } : { text });
  return [
    L('-- Dialecto: SQL estándar genérico. Listado ilustrativo: la aplicación solo simula estos conceptos.'),
    L('-- 1. Libro de cuarentena: una entrada por incumplimiento, con dueño, estado e historial'),
    L('CREATE TABLE calidad.cuarentena (', 'ledger'),
    L('  entrada_id TEXT, record_id TEXT, fila_bronze TEXT, fuente TEXT, categoria TEXT,   -- categoria: rechazado | duplicado excedente', 'ledger'),
    L('  regla_id TEXT, regla_version TEXT, campo TEXT, observado TEXT, esperado TEXT,', 'ledger'),
    L("  severidad TEXT, motivo TEXT, estado TEXT DEFAULT 'abierta', responsable TEXT", 'ledger'),
    L(');', 'ledger'),
    L('CREATE TABLE calidad.cuarentena_historial (entrada_id TEXT, ejecucion TEXT, evento TEXT, nota TEXT);', 'ledger'),
    L(''),
    L('-- 2. Corrección versionada: un registro nuevo vinculado al original; la fila de Bronze no se modifica'),
    L('INSERT INTO bronze.correcciones (correction_id, target_record_id, field, value, evidence, authorized_by)', 'correct'),
    L("VALUES ('COR-001', :registro, 'fecha', :fecha_corregida, :evidencia, :autoriza);", 'correct'),
    L(''),
    L('-- 3. Revalidación: el reproceso evalúa de nuevo con la corrección y el catálogo vigentes; el registro solo avanza si ahora cumple todas las reglas'),
    L('CREATE VIEW silver.ventas_revalidadas AS', 'revalidate'),
    L('SELECT b.*, COALESCE(c.value, b.fecha) AS fecha_efectiva      -- la vista validada de medallion.sql vuelve a aplicar las reglas a fecha_efectiva', 'revalidate'),
    L("FROM bronze.ventas_raw b LEFT JOIN bronze.correcciones c ON c.target_record_id = b.record_id AND c.field = 'fecha';", 'revalidate'),
    L(''),
    L('-- 4. Resolución: la entrada se cierra con su historial; no se borra'),
    L("UPDATE calidad.cuarentena SET estado = 'resuelta'", 'resolve'),
    L('WHERE record_id IN (SELECT record_id FROM silver.ventas);   -- ya aceptado en Silver tras la revalidación', 'resolve'),
    L("INSERT INTO calidad.cuarentena_historial VALUES (:entrada, :ejecucion, 'resuelto', :nota);", 'resolve'),
  ];
}

/** Operación aplicada que corresponde a una línea del listado (mapeo operación → clave). */
export function quarantineKeyOf(op: Operation | null): string | null {
  if (!op) return null;
  switch (op.kind) {
    case 'quarantine': case 'dedupe': return 'ledger';
    case 'apply-correction': return 'correct';
    case 'validate': return 'revalidate';
    case 'promote-silver': return 'resolve';
    default: return null;
  }
}
