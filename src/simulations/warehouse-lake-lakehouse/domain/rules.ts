/**
 * Reglas de calidad del escenario S0 (D.1): R-FEC, R-IMP, R-CLI sobre cada registro y después R-DUP solo entre los
 * válidos (gana el primero en orden de llegada). Implementación propia del módulo. Cada rechazo conserva evidencia (I14).
 */
import { checkBoundedInt } from '../../../shared/numeric';
import { MAX_AMOUNT_COP } from './contract';
import type { Row, Scalar } from './contract';
import type { ClientMaster, RawRecord, RuleEvidence, RuleId, RuleOutcome, ValidRecord } from './types';
import { deepFreeze, pad2 } from './util';

const DATE_RE = /^(\d{2})\/(\d{2})\/(\d{4})$/;

function daysIn(month: number, year: number): number {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** `dd/mm/aaaa` de calendario válido → ISO `aaaa-mm-dd`; si no, el motivo. */
export function parseBrutoDate(text: unknown): { ok: true; iso: string } | { ok: false; reason: string } {
  if (typeof text !== 'string') return { ok: false, reason: 'la fecha no es texto' };
  const m = DATE_RE.exec(text);
  if (!m) return { ok: false, reason: `«${text}» no tiene el formato dd/mm/aaaa` };
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = Number(m[3]);
  if (mo < 1 || mo > 12) return { ok: false, reason: `el mes ${pad2(mo)} no existe` };
  if (d < 1 || d > daysIn(mo, y)) return { ok: false, reason: `el día ${pad2(d)} no existe en ${pad2(mo)}/${y}` };
  return { ok: true, iso: `${m[3]}-${m[2]}-${m[1]}` };
}

/** Aplica las reglas a los registros brutos. Nunca lanza; los registros mal formados se rechazan con motivo. */
export function applyRules(records: readonly RawRecord[], master: ClientMaster): RuleOutcome {
  const known = new Set(master.map((c) => c.cliente));
  const valid: ValidRecord[] = [];
  const rejected: RuleEvidence[] = [];
  const duplicates: RuleEvidence[] = [];
  const firstByTxn = new Map<string, string>();

  for (const rec of records) {
    const failures: { rule: RuleId; field: string; value: Scalar; reason: string }[] = [];
    const date = parseBrutoDate(rec.fecha);
    if (!date.ok) failures.push({ rule: 'R-FEC', field: 'fecha', value: typeof rec.fecha === 'string' ? rec.fecha : null, reason: date.reason });
    const imp = checkBoundedInt(rec.importe, 0, MAX_AMOUNT_COP);
    if (!imp.ok) failures.push({ rule: 'R-IMP', field: 'importe', value: rec.importe, reason: `importe ${imp.reason}` });
    if (typeof rec.cliente !== 'string' || !known.has(rec.cliente)) {
      failures.push({ rule: 'R-CLI', field: 'cliente', value: typeof rec.cliente === 'string' ? rec.cliente : null, reason: `el cliente «${String(rec.cliente)}» no existe en el maestro` });
    }
    const txn = String(rec.txn);
    if (failures.length > 0) {
      const f = failures[0];
      rejected.push({ recordId: rec.id, txn, rule: f.rule, failedRules: failures.map((x) => x.rule), field: f.field, value: f.value, reason: f.reason });
      continue;
    }
    const winner = firstByTxn.get(txn);
    if (winner !== undefined) {
      duplicates.push({ recordId: rec.id, txn, rule: 'R-DUP', failedRules: ['R-DUP'], field: 'txn', value: txn, reason: `la transacción ${txn} ya llegó en ${winner}` });
      continue;
    }
    firstByTxn.set(txn, rec.id);
    const row: Row = { txn, cliente: rec.cliente, importe: imp.ok ? imp.value : null, fecha: date.ok ? date.iso : null };
    valid.push({ recordId: rec.id, row });
  }
  return deepFreeze({ total: records.length, valid, rejected, duplicates });
}
