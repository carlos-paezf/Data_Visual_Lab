import type { SimEvent } from '../types';

/** Dominio de negocio: una venta debe estar entre $1 y $5.000.000 COP. */
export const MAX_AMOUNT = 5_000_000;

export type Rule = 'structure' | 'domain' | 'duplicate';

export const RULE_LABEL: Record<Rule, string> = {
  structure: 'Estructura: campos obligatorios presentes',
  domain: `Dominio: 0 < amount ≤ ${MAX_AMOUNT.toLocaleString('es-CO')}`,
  duplicate: 'Unicidad: tx_id no procesado antes',
};

/** Devuelve la primera regla incumplida, en orden de ejecución, o null si el registro es válido. */
export function failingRule(e: SimEvent, seen: Record<string, true>, dedup: boolean): Rule | null {
  if (e.value === null) return 'structure';
  if (e.value <= 0 || e.value > MAX_AMOUNT) return 'domain';
  if (dedup && seen[e.txId]) return 'duplicate';
  return null;
}

const iso = (ms: number) => `2026-03-02T10:00:${(ms / 1000).toFixed(1).padStart(4, '0')}Z`;

/** Payload tal como lo emite el canal (sin normalizar). */
export function rawPayload(e: SimEvent): Record<string, string | number | null> {
  const p: Record<string, string | number | null> = { tx_id: e.txId, ts: e.eventTime, channel: ` ${e.channel} ` };
  if (e.value !== null) p.amount = String(e.value);
  return p;
}

/** Normalización y transformación aplicadas por ambos paradigmas. */
export function transformPayload(e: SimEvent): Record<string, string | number> {
  return {
    tx_id: e.txId,
    event_time: iso(e.eventTime),
    amount_cop: e.value ?? 0,
    channel: e.channel.toUpperCase(),
    currency: 'COP',
  };
}
