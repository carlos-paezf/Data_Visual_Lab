import type { PromotionPolicy } from '../../domain/types';

/**
 * Listado SQL del capítulo 7: resultado por validación, decisión agregada según la política de la variante y paso de
 * calculado a candidato y a publicado. Se genera según la política de la ejecución, así que el listado coincide con la variante.
 * Es material didáctico (SQL estándar genérico): la aplicación solo simula estos conceptos y no ejecuta este código.
 */

export interface GateLine { readonly text: string; readonly key?: string }
export const GATE_SQL_FILE = 'quality_gate.sql';
export const GATE_SQL_DIALECT = 'SQL estándar genérico (ilustrativo; no se ejecuta)';
export const GATE_SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'EXISTS', 'AND', 'OR', 'NOT', 'IN', 'IS', 'NULL', 'CREATE', 'VIEW', 'INSERT', 'INTO', 'JOIN', 'USING', 'GROUP', 'BY', 'SUM', 'COUNT',
]);

const DECISION_HEAD: Readonly<Record<PromotionPolicy, string>> = {
  'reject-affected': 'excluye cada registro con un problema; solo una condición bloqueante de conjunto bloquea',
  'block-all': 'cualquier condición bloqueante, de registro o de conjunto, bloquea todo',
  'allow-warnings': 'los avisos pasan y quedan registrados; los errores excluyen al registro',
  'require-review': 'como block-all, pero la decisión es «revisión requerida»',
  'authorized-exception': 'como reject-affected, salvo los pares (registro, regla) con concesión',
};

export function gateSql(policy: PromotionPolicy): GateLine[] {
  const L = (text: string, key?: string): GateLine => (key ? { text, key } : { text });
  const strict = policy === 'block-all' || policy === 'require-review';
  // Con authorized-exception el par (registro, regla) con concesión del mismo gate no cuenta como problema; el incumplimiento original sigue en calidad.resultados.
  const src = policy === 'authorized-exception' ? 'calidad.problemas' : 'calidad.resultados';
  // allow-warnings: los avisos pasan y quedan registrados; solo los errores y los bloqueantes excluyen al registro.
  const partial = policy === 'allow-warnings' ? " AND severidad <> 'aviso'" : '';
  const blocked = policy === 'require-review' ? "'revisión requerida'" : "'bloqueada'";
  return [
    L('-- Dialecto: SQL estándar genérico. Listado ilustrativo: la aplicación solo simula estos conceptos.'),
    L('-- 1. Resultado de cada validación (una fila por regla y registro; nunca se cuenta la ausencia de evidencia como cumplimiento)'),
    L('CREATE VIEW calidad.resultados AS', 'results'),
    L('SELECT v.record_id, v.regla_id, v.severidad, v.ambito,', 'results'),
    L('       CASE', 'results'),
    L("         WHEN v.no_aplica THEN 'no aplicable'", 'results'),
    L("         WHEN v.evidencia IS NULL THEN 'sin evidencia suficiente'", 'results'),
    L("         WHEN v.error_tecnico THEN 'error técnico'", 'results'),
    L("         WHEN v.cumple THEN 'cumplido' ELSE 'incumplido'", 'results'),
    L('       END AS resultado', 'results'),
    L('FROM calidad.validaciones v;', 'results'),
    ...(policy === 'authorized-exception' ? [
      L('CREATE VIEW calidad.problemas AS SELECT r.* FROM calidad.resultados r', 'results'),
      L("WHERE r.resultado NOT IN ('cumplido', 'no aplicable') AND NOT EXISTS (SELECT 1 FROM calidad.concesiones g", 'results'),
      L("  WHERE g.gate = 'bronze→silver' AND g.regla_id = r.regla_id AND g.record_id = r.record_id);   -- GR-001 y similares", 'results'),
    ] : []),
    L(''),
    L(`-- 2. Decisión agregada del gate con la política ${policy}: ${DECISION_HEAD[policy]}`),
    L('SELECT CASE', 'decision'),
    L(`  WHEN EXISTS (SELECT 1 FROM ${src} WHERE ambito = 'conjunto' AND severidad = 'bloqueante' AND resultado <> 'cumplido' AND resultado <> 'no aplicable') THEN ${blocked}`, 'decision'),
    ...(strict ? [L(`  WHEN EXISTS (SELECT 1 FROM ${src} WHERE ambito = 'registro' AND severidad = 'bloqueante' AND resultado <> 'cumplido' AND resultado <> 'no aplicable') THEN ${blocked}`, 'decision')] : []),
    L(`  WHEN EXISTS (SELECT 1 FROM ${src} WHERE ambito = 'registro' AND resultado IN ('incumplido', 'sin evidencia suficiente', 'error técnico')${partial}) THEN 'parcial'`, 'decision'),
    L("  ELSE 'autorizada'", 'decision'),
    L('END AS decision;', 'decision'),
    L(''),
    L('-- 3. Promoción: solo avanzan los registros que el gate autoriza'),
    L('INSERT INTO silver.ventas', 'promote'),
    L('SELECT txn_id, record_id, customer_id, importe_cop, fecha_venta, ciudad FROM evaluado WHERE record_id IN (SELECT record_id FROM calidad.promovidos);', 'promote'),
    L('-- calidad.promovidos: los registros que la decisión anterior autoriza; email y documento no llegan a Silver.'),
    L(''),
    L('-- 4. Gold: calculado → candidato → publicado'),
    L('CREATE TABLE gold.ventas_por_ciudad_calculado AS   -- calculado', 'calc'),
    L('SELECT ciudad, COUNT(*) AS transacciones, SUM(importe_cop) AS total FROM silver.ventas GROUP BY ciudad;', 'calc'),
    L("UPDATE gold.versiones SET estado = 'candidato' WHERE producto = 'ventas_por_ciudad' AND version = :n;   -- espera el gate", 'candidate'),
    L("UPDATE gold.versiones SET estado = 'publicado' WHERE producto = 'ventas_por_ciudad' AND version = :n;   -- solo si el gate autoriza", 'publish'),
  ];
}
