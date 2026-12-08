import type { Condition, DataContract, RuleSet } from '../../domain/types';
import { ruleLabel, SEVERITY_LABEL, TYPE_LABEL } from './ContractModel';

/**
 * Listados de código de la vista de contratos. Se generan desde el contrato inspeccionado (no se escriben a mano), así que el
 * listado siempre coincide con lo que muestran las tablas. Son material didáctico: la aplicación solo simula estos conceptos.
 */

export interface ContractLine { readonly text: string; readonly key?: string }

export const YAML_FILE = (c: DataContract): string => `${c.id.toLowerCase()}-${c.version}.yaml`;
export const YAML_DIALECT = 'YAML ilustrativo (formato propio del simulador; no corresponde a una herramienta concreta)';
export const SQL_DIALECT = 'SQL estándar genérico (ilustrativo; no se ejecuta)';

export interface YamlOptions {
  /** Bajo el candado las reglas se nombran por su significado, no por su identificador. */
  readonly locked: boolean;
  /** Oculta el tipo de cada condición (conclusión bajo el candado). */
  readonly hideTypes: boolean;
}

/** YAML del contrato con una línea clave por esquema, regla, umbral y condición (`key` = `schema:campo`, `rule:id`, `threshold:nombre`, `cond:id`). */
export function contractYaml(c: DataContract, rules: RuleSet, o: YamlOptions): ContractLine[] {
  const out: ContractLine[] = [];
  const push = (text: string, key?: string) => out.push(key ? { text, key } : { text });
  push('# Contrato de datos del tramo (generado desde el contrato inspeccionado)');
  push('contract:');
  push(`  id: ${c.id}`);
  push(`  version: "${c.version}"`);
  push(`  gate: ${c.gate}`);
  push(`  producer: ${c.producer}`);
  push(`  consumer: ${c.consumer}`);
  push(`  owner: ${c.owner}`);
  push(`  dataset: ${c.dataset}`);
  push(`  validity: { from: ${c.validFrom}, to: ${c.validTo ?? 'null'} }`);
  push(`  frequency: ${c.frequency}`);
  push(`  compatibility: ${c.compatibility}`);
  push(`  classification: ${c.classification}`);
  push(`  keys: [${c.keys.join(', ')}]`);
  push('  schema:');
  for (const f of c.schema) push(`    - { name: ${f.name}, type: ${f.type}, required: ${f.required}${f.nullable ? ', nullable: true' : ''} }`, `schema:${f.name}`);
  push(c.rules.length ? '  rules:' : '  rules: []');
  for (const id of c.rules) {
    const def = rules.rules.find((r) => r.id === id);
    push(`    - ${ruleLabel(id, o.locked)}${def ? `   # severidad: ${SEVERITY_LABEL[def.severity]}` : ''}`, `rule:${id}`);
  }
  const t = Object.entries(c.thresholds);
  push(t.length ? '  thresholds:' : '  thresholds: {}');
  for (const [k, v] of t) push(`    ${k}: ${v}`, `threshold:${k}`);
  for (const [name, list] of [['promotion', c.promotionCondition], ['publication', c.publicationCondition]] as const) {
    push(list.length ? `  ${name}:` : `  ${name}: []`);
    for (const cd of list) {
      push(`    - id: ${cd.id}`, `cond:${cd.id}`);
      push(`      check: ${cd.check}${cd.threshold ? `   # umbral: ${cd.threshold}` : ''}`, `cond:${cd.id}`);
      if (!o.hideTypes) push(`      type: ${cd.type}   # ${TYPE_LABEL[cd.type]}`, `cond:${cd.id}`);
      push(`      severity: ${cd.severity}   # ${SEVERITY_LABEL[cd.severity]}`, `cond:${cd.id}`);
    }
  }
  push(`  treatment: "${c.treatment}"`);
  return out;
}

const SQL_TYPE: Readonly<Record<string, string>> = { string: 'STRING', integer: 'BIGINT', date: 'DATE', boolean: 'BOOLEAN' };

/** SQL de la tabla que gobierna el contrato (R1-08): una tabla por contrato, generada desde su esquema. */
export function contractTableSql(c: DataContract): ContractLine[] {
  const cols = c.schema.map((f, i) => `  ${f.name} ${SQL_TYPE[f.type] ?? 'STRING'}${f.required && !f.nullable ? ' NOT NULL' : ''}${i < c.schema.length - 1 ? ',' : ''}`);
  return [{ text: `-- Tabla del contrato ${c.id} v${c.version} (generada desde su esquema)` }, { text: `CREATE TABLE IF NOT EXISTS ${c.dataset} (` }, ...cols.map((text) => ({ text })), { text: ');' }, { text: '' }];
}

const num = (c: DataContract, cond: Condition, fallback: number): number => {
  const v = cond.threshold ? Object.entries(c.thresholds).find(([k]) => k === cond.threshold)?.[1] : undefined;
  return typeof v === 'number' ? v : fallback;
};

/** SQL equivalente de una condición de conjunto (la comprobación que declara el contrato), con su umbral sustituido. */
export function conditionSql(c: DataContract, cond: Condition): ContractLine[] {
  const L = (text: string, key?: string): ContractLine => (key ? { text, key } : { text });
  const head = [
    L(`-- Condición ${cond.id} del contrato ${c.id} v${c.version}`),
    L(`-- Comprobación declarada: ${cond.check}${cond.threshold ? ` (umbral ${cond.threshold} = ${num(c, cond, 0)})` : ''}`),
    L('-- Las vistas de control (resumen_ejecucion, recepciones_resumen…) son ilustrativas: las llena la ejecución con sus contadores.'),
  ];
  const label = (ok: string) => `CASE WHEN ${ok} THEN 'cumplido' ELSE 'incumplido' END`;
  let body: string[];
  switch (cond.check) {
    case 'catalog-evidence':
      body = ["SELECT CASE WHEN COUNT(*) = 0 THEN 'sin evidencia suficiente' ELSE 'cumplido' END AS resultado", 'FROM bronze.clientes_raw;'];
      break;
    case 'min-rows':
      body = [`SELECT ${label(`COUNT(*) >= ${num(c, cond, 1)}`)} AS resultado`, 'FROM silver.ventas;'];
      break;
    case 'conservation':
      body = [`SELECT ${label('originales = aceptados + rechazados + duplicados + retenidos')} AS resultado`, 'FROM silver.resumen_ejecucion;'];
      break;
    case 'max-reject-rate':
      body = [`SELECT ${label(`rechazados * 1.0 / NULLIF(originales, 0) <= ${num(c, cond, 1)}`)} AS resultado`, 'FROM silver.resumen_ejecucion;'];
      break;
    case 'reconciliation':
      body = [`SELECT ${label('(SELECT SUM(total) FROM gold.ventas_por_ciudad) = (SELECT SUM(importe_cop) FROM silver.ventas)')} AS resultado;`];
      break;
    case 'schema-valid':
      body = [`SELECT ${label('violaciones = 0')} AS resultado`, 'FROM gold.validacion_esquema;'];
      break;
    case 'min-coverage':
      body = [`SELECT ${label(`aceptados * 1.0 / NULLIF(originales, 0) >= ${num(c, cond, 0)}`)} AS resultado`, 'FROM silver.resumen_ejecucion;'];
      break;
    case 'source-coverage':
      body = [`SELECT ${label(`fuentes_que_entregaron * 1.0 / fuentes_esperadas >= ${num(c, cond, 1)}`)} AS resultado`, 'FROM bronze.recepciones_resumen;'];
      break;
    case 'classification':
      body = [`SELECT ${label(`MAX(rango_clasificacion) <= rango('${c.classification}')`)} AS resultado   -- rango(): public < internal < restricted`, 'FROM gold.columnas_expuestas;'];
      break;
  }
  return [...contractTableSql(c), ...head, ...body.map((text, i) => L(text, i === 0 ? 'check' : undefined))];
}
