import { PATTERNS, validateRule } from './rules';
import { dayNumber, type Row, type Table, type Value } from './table';
import type { CellResult, Check, Condition, Dataset, DuplicateGroup, Evaluation, Incident, RuleDef } from './types';

/* ── Formato de evidencias (determinista, sin depender de la configuración regional) ── */

export function show(v: Value | undefined): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return v.trim() === '' ? '«» (cadena vacía)' : v;
  if (typeof v === 'number') return Number.isInteger(v) ? String(v).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : String(v).replace('.', ',');
  return String(v);
}

const isMissing = (v: Value | undefined, emptyIsMissing = true): boolean =>
  v === null || v === undefined || (emptyIsMissing && typeof v === 'string' && v.trim() === '');

export const normalizeText = (v: Value): string => String(v).normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

function applies(when: Condition | undefined, row: Row): boolean {
  if (!when) return true;
  const v = row[when.column];
  if (when.is === 'notNull') return !isMissing(v);
  if (when.is === 'null') return isMissing(v);
  return v !== null && v !== undefined && String(v) === when.value;
}

/* ── Preparación por regla: índices de referencia y grupos de duplicados ── */

type Prepared =
  | { kind: 'none' }
  | { kind: 'set'; values: ReadonlySet<string> }
  | { kind: 'lookup'; rows: ReadonlyMap<string, readonly Row[]>; refLabel: string }
  | { kind: 'groups'; byRecord: ReadonlyMap<string, DuplicateGroup>; incomplete: ReadonlySet<string>; groups: readonly DuplicateGroup[] };

const keyOf = (row: Row, columns: readonly string[]): string | null => {
  const parts = columns.map((c) => row[c]);
  return parts.some((p) => isMissing(p)) ? null : JSON.stringify(parts);
};

function duplicateGroups(table: Table, check: Extract<Check, { op: 'unique' }>, idOf: (r: Row) => string): Prepared {
  const buckets = new Map<string, Row[]>();
  const incomplete = new Set<string>();
  for (const row of table.rows) {
    const key = keyOf(row, check.columns);
    if (key === null) { incomplete.add(idOf(row)); continue; }
    const list = buckets.get(key);
    if (list) list.push(row); else buckets.set(key, [row]);
  }
  // Precedencia declarada: «first-ingested» = menor orden de llegada; «last-updated» = actualización más reciente.
  // Desempate estable por identificador técnico, para que el superviviente no dependa del orden de las filas.
  const rank = (r: Row): number => {
    const v = r[check.orderColumn];
    const n = check.precedence === 'last-updated' ? dayNumber(v) : typeof v === 'number' ? v : null;
    if (n === null) return Number.POSITIVE_INFINITY;
    return check.precedence === 'last-updated' ? -n : n;
  };
  const groups: DuplicateGroup[] = [];
  const byRecord = new Map<string, DuplicateGroup>();
  for (const [key, rows] of buckets) {
    if (rows.length < 2) continue;
    const ordered = [...rows].sort((a, b) => rank(a) - rank(b) || idOf(a).localeCompare(idOf(b)));
    const members = ordered.map(idOf);
    const group: DuplicateGroup = { id: `G${groups.length + 1}`, key, members, survivor: members[0], excess: members.slice(1) };
    groups.push(group);
    for (const m of members) byRecord.set(m, group);
  }
  return { kind: 'groups', byRecord, incomplete, groups };
}

function prepare(rule: RuleDef, dataset: Dataset, table: Table, idOf: (r: Row) => string): Prepared {
  const c = rule.check;
  if (c.op === 'unique') return duplicateGroups(table, c, idOf);
  if (c.op === 'exists') return { kind: 'set', values: new Set(dataset.tables[c.ref.table].rows.map((r) => r[c.ref.column]).filter((v) => !isMissing(v)).map(String)) };
  if (c.op === 'matchesReference' || c.op === 'consistentWith') {
    const ref = dataset.tables[c.ref.table];
    const rows = new Map<string, Row[]>();
    for (const r of ref.rows) {
      const k = r[c.ref.key];
      if (isMissing(k)) continue;
      const list = rows.get(String(k));
      if (list) list.push(r); else rows.set(String(k), [r]);
    }
    return { kind: 'lookup', rows, refLabel: ref.label };
  }
  return { kind: 'none' };
}

/* ── Evaluación de una celda (registro × regla) ── */

type Outcome = Pick<CellResult, 'state' | 'observed' | 'expected' | 'evidence' | 'group'>;

const CMP: Record<Extract<Check, { op: 'compare' }>['cmp'], (a: number, b: number) => boolean> = {
  '<=': (a, b) => a <= b, '>=': (a, b) => a >= b, '=': (a, b) => a === b, '<': (a, b) => a < b, '>': (a, b) => a > b,
};

function evaluateCell(rule: RuleDef, row: Row, prepared: Prepared, rid: string, today: number, uncovered: ReadonlySet<string>): Outcome {
  const c = rule.check;
  const main = 'column' in c ? c.column : c.op === 'compare' ? c.left : c.columns.join(', ');
  const observed: Value = 'column' in c ? row[c.column] ?? null : c.op === 'compare' ? row[c.left] ?? null : c.columns.map((k) => show(row[k])).join(' · ');
  const out = (state: Outcome['state'], expected: string, evidence: string, group?: string): Outcome => ({ state, observed, expected, evidence, ...(group ? { group } : {}) });
  if (!applies(rule.when, row)) return out('NOT_APPLICABLE', 'no aplica', `La regla solo aplica cuando ${rule.when?.column} ${rule.when?.is === 'notNull' ? 'tiene valor' : rule.when?.is === 'null' ? 'no tiene valor' : `= ${rule.when?.value}`}.`);
  // Un valor ausente no lo juzgan las reglas de formato, rango, tipo o dominio: es asunto de la completitud.
  // DQ-06: si el campo es obligatorio y ninguna regla de completitud lo vigila, la ausencia no puede quedar invisible.
  const absentNA = () => uncovered.has(main)
    ? out('UNKNOWN', 'valor presente', `${main} = null en un campo obligatorio que ninguna regla de completitud evalúa: no se puede juzgar.`)
    : out('NOT_APPLICABLE', 'valor presente', `${main} = null: la ausencia la evalúa la regla de completitud, no esta.`);

  switch (c.op) {
    case 'notNull': {
      const v = row[c.column];
      if (v === null || v === undefined) return out('FAIL', 'valor presente', `${c.column} = null en un campo obligatorio.`);
      if (c.emptyIsMissing && typeof v === 'string' && v.trim() === '') return out('FAIL', 'valor presente', `${c.column} es una cadena vacía; la regla la trata como ausencia.`);
      return out('PASS', 'valor presente', `${c.column} = ${show(v)}.`);
    }
    case 'type': {
      const v = row[c.column];
      if (isMissing(v)) return absentNA();
      const ok = c.type === 'integer' ? typeof v === 'number' && Number.isInteger(v)
        : c.type === 'decimal' ? typeof v === 'number' && Number.isFinite(v)
          : c.type === 'date' ? dayNumber(v) !== null : c.type === 'boolean' ? typeof v === 'boolean' : typeof v === 'string';
      return out(ok ? 'PASS' : 'FAIL', `tipo ${c.type}`, `${c.column} = ${show(v)} (${typeof v}).`);
    }
    case 'pattern': {
      const v = row[c.column];
      if (isMissing(v)) return absentNA();
      const p = PATTERNS[c.pattern];
      const ok = typeof v === 'string' && p.regex.test(v);
      return out(ok ? 'PASS' : 'FAIL', p.label, `${c.column} = ${show(v)} ${ok ? 'cumple' : 'no cumple'} el patrón.`);
    }
    case 'range': {
      const v = row[c.column];
      if (isMissing(v)) return absentNA();
      const expected = c.min !== undefined && c.max !== undefined ? `entre ${show(c.min)} y ${show(c.max)}` : c.min !== undefined ? `≥ ${show(c.min)}` : `≤ ${show(c.max ?? 0)}`;
      if (typeof v !== 'number' || !Number.isFinite(v)) return out('FAIL', expected, `${c.column} = ${show(v)} no es un número.`);
      const ok = (c.min === undefined || v >= c.min) && (c.max === undefined || v <= c.max);
      return out(ok ? 'PASS' : 'FAIL', expected, `${c.column} = ${show(v)}.`);
    }
    case 'inSet': {
      const v = row[c.column];
      if (isMissing(v)) return absentNA();
      const ok = c.values.includes(String(v));
      return out(ok ? 'PASS' : 'FAIL', `uno de: ${c.values.join(', ')}`, `${c.column} = ${show(v)} ${ok ? 'pertenece' : 'no pertenece'} al dominio.`);
    }
    case 'unique': {
      if (prepared.kind !== 'groups') break;
      if (prepared.incomplete.has(rid)) return out('UNKNOWN', 'combinación única', `Falta algún atributo de la clave (${c.columns.join(', ')}): no se puede decidir si es duplicado.`);
      const g = prepared.byRecord.get(rid);
      if (!g) return out('PASS', 'combinación única', 'Ningún otro registro comparte los atributos de negocio.');
      const why = c.precedence === 'first-ingested' ? 'por llegar primero' : 'por ser el más reciente';
      if (g.survivor === rid) return out('PASS', 'combinación única', `Superviviente del grupo ${g.id} (${g.members.join(', ')}) ${why}.`, g.id);
      return out('FAIL', 'combinación única', `Duplicado excedente de ${g.survivor} en el grupo ${g.id}; sobrevive ${g.survivor} ${why}.`, g.id);
    }
    case 'exists': {
      if (prepared.kind !== 'set') break;
      const v = row[c.column];
      if (isMissing(v)) return absentNA();
      const ok = prepared.values.has(String(v));
      return out(ok ? 'PASS' : 'FAIL', `existe en ${c.ref.table}.${c.ref.column}`, `${show(v)} ${ok ? 'existe' : 'no existe'} en ${c.ref.table}.`);
    }
    case 'matchesReference': case 'consistentWith': {
      if (prepared.kind !== 'lookup') break;
      const key = row[c.key];
      const v = row[c.column];
      const expectedText = `igual a ${c.ref.table}.${c.ref.column}`;
      if (isMissing(key)) return out('UNKNOWN', expectedText, `Sin ${c.key}: no se puede buscar la referencia.`);
      const refs = prepared.rows.get(String(key)) ?? [];
      if (!refs.length) return out('UNKNOWN', expectedText, `${prepared.refLabel} no tiene ${c.ref.key} = ${show(key)}: no hay referencia con la que comparar.`);
      if (refs.length > 1) return out('UNKNOWN', expectedText, `${prepared.refLabel} tiene ${refs.length} filas para ${show(key)}: referencia ambigua.`);
      const ref = refs[0][c.ref.column];
      if (isMissing(v) || isMissing(ref)) return out('UNKNOWN', expectedText, `Falta el valor (${show(v)}) o la referencia (${show(ref)}).`);
      let ok: boolean;
      let gap = '';
      if (c.op === 'matchesReference' && typeof v === 'number' && typeof ref === 'number') {
        ok = Math.abs(v - ref) <= c.tolerance;
        if (!ok) gap = `; diferencia ${show(Math.abs(v - ref))}`;
      } else ok = c.op === 'consistentWith' && c.normalize ? normalizeText(v) === normalizeText(ref) : String(v) === String(ref);
      return out(ok ? 'PASS' : 'FAIL', `${show(ref)} (${prepared.refLabel})`, `${c.column} = ${show(v)}; referencia para ${show(key)} = ${show(ref)}${gap}.`);
    }
    case 'maxAge': {
      const v = row[c.column];
      if (isMissing(v)) return out('UNKNOWN', `≤ ${c.days} días`, `${c.column} = null: no se conoce la antigüedad.`);
      const d = dayNumber(v);
      if (d === null) return out('UNKNOWN', `≤ ${c.days} días`, `${c.column} = ${show(v)} no es una fecha interpretable.`);
      const age = today - d;
      if (age < 0) return out('UNKNOWN', `≤ ${c.days} días`, `${c.column} = ${show(v)} es posterior al instante de evaluación.`);
      return out(age <= c.days ? 'PASS' : 'FAIL', `≤ ${c.days} días`, `Actualizado hace ${age} ${age === 1 ? 'día' : 'días'} (${show(v)}).`);
    }
    case 'compare': {
      const a = row[c.left];
      const b = row[c.right];
      if (isMissing(a) || isMissing(b)) return out('NOT_APPLICABLE', `${c.left} ${c.cmp} ${c.right}`, 'Falta uno de los dos valores comparados.');
      const na = dayNumber(a) ?? (typeof a === 'number' ? a : null);
      const nb = dayNumber(b) ?? (typeof b === 'number' ? b : null);
      if (na === null || nb === null) return out('UNKNOWN', `${c.left} ${c.cmp} ${c.right}`, `No se pueden comparar ${show(a)} y ${show(b)}.`);
      return out(CMP[c.cmp](na, nb) ? 'PASS' : 'FAIL', `${c.left} ${c.cmp} ${c.right}`, `${c.left} = ${show(a)}; ${c.right} = ${show(b)}.`);
    }
  }
  return out('ERROR', '—', 'Regla sin preparación.');
}

/* ── Motor ── */

/**
 * Evalúa las reglas sobre la tabla principal. Función pura: la misma entrada da la misma evaluación. El orden es
 * regla a regla y, dentro de cada una, registro a registro; la reproducción solo decide cuántas celdas se muestran.
 */
export function evaluate(dataset: Dataset, input: readonly RuleDef[]): Evaluation {
  // Ver5-2: una entrada que no es una regla se descarta (no hay identificador al que atribuir celdas).
  const rules = (Array.isArray(input) ? input : []).filter((r): r is RuleDef => Boolean(r) && typeof r === 'object');
  const table = dataset.tables[dataset.main];
  const idColumn = table?.idColumn ?? 'record_id';
  const rows = table?.rows ?? [];
  const idOf = (r: Row): string => String(r[idColumn] ?? '');
  const records = rows.map(idOf);
  const today = dayNumber(dataset.evaluatedAt);
  const cells: CellResult[] = [];
  const ruleErrors: Record<string, string> = {};
  const groups: Record<string, readonly DuplicateGroup[]> = {};
  // DQ-06: columnas obligatorias sin regla notNull en este conjunto de reglas.
  const guarded = new Set(rules.filter((r) => r.check?.op === 'notNull').map((r) => (r.check as { column: string }).column));
  const uncovered = new Set((table?.columns ?? []).filter((c) => c.required && !guarded.has(c.name)).map((c) => c.name));
  // QA-13: identificadores de registro nulos o repetidos impiden atribuir resultados.
  const idProblem = records.some((r) => r === '') ? `Hay registros sin ${idColumn}.`
    : new Set(records).size !== records.length ? `Hay ${idColumn} repetidos en ${dataset.main}.` : null;

  for (const rule of rules) {
    const problems = rule.table !== dataset.main ? [`La regla evalúa ${rule.table}, no la tabla principal ${dataset.main}.`] : validateRule(rule, dataset);
    if (rule.check?.op === 'maxAge' && today === null) problems.push('El instante de evaluación no es una fecha válida.');
    // DQ-08: un identificador de regla repetido haría ambiguas las celdas y las incidencias.
    if (rules.filter((r) => r.id === rule.id).length > 1) problems.push(`El identificador ${rule.id} está repetido en el conjunto de reglas.`);
    if (idProblem) problems.push(idProblem);
    if (problems.length) ruleErrors[rule.id] = problems.join(' ');
    const prepared = problems.length || !table ? null : prepare(rule, dataset, table, idOf);
    if (prepared?.kind === 'groups') groups[rule.id] = prepared.groups;
    rows.forEach((row, i) => {
      const at = cells.length;
      const base = { at, recordId: records[i], ruleId: rule.id, ruleVersion: rule.version };
      if (!prepared) cells.push({ ...base, state: 'ERROR', observed: null, expected: '—', evidence: `La regla no se pudo ejecutar: ${problems.join(' ')}` });
      else cells.push({ ...base, ...evaluateCell(rule, row, prepared, records[i], today ?? 0, uncovered) });
    });
  }

  const failed = cells.filter((c) => c.state === 'FAIL');
  const width = Math.max(2, String(failed.length).length);
  const byId = new Map(rules.map((r) => [r.id, r]));
  const incidents: Incident[] = failed.map((c, i) => {
    const rule = byId.get(c.ruleId) as RuleDef;
    return {
      id: `INC-${String(i + 1).padStart(width, '0')}`, recordId: c.recordId, ruleId: c.ruleId, ruleVersion: rule.version, dimension: rule.dimension, severity: rule.severity,
      blocking: rule.blocking, observed: c.observed, expected: c.expected, evidence: c.evidence, at: c.at,
    };
  });
  return { dataset, rules, records, cells, incidents, groups, ruleErrors };
}

/** Celdas evaluadas por cada punto de parada: por regla (una columna de la matriz) o por celda. */
export function checkpoints(evaluation: Evaluation, granularity: 'rule' | 'cell'): number[] {
  const total = evaluation.cells.length;
  if (granularity === 'cell') return Array.from({ length: total + 1 }, (_, i) => i);
  const n = evaluation.records.length;
  return Array.from({ length: evaluation.rules.length + 1 }, (_, i) => Math.min(total, i * n));
}

/** Celda de un registro y una regla (búsqueda directa por posición: el orden es regla a regla). */
export function cellOf(evaluation: Evaluation, recordId: string, ruleId: string): CellResult | undefined {
  const r = evaluation.rules.findIndex((x) => x.id === ruleId);
  const i = evaluation.records.indexOf(recordId);
  return r < 0 || i < 0 ? undefined : evaluation.cells[r * evaluation.records.length + i];
}
