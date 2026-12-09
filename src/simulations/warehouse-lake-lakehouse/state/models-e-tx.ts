/**
 * Modelo tipado que lee el Visor de transacciones (capítulos 10 y 11) del estado reproducible: `metadata.tx` lo publica el arnés de
 * `integration/scenarios-e10.ts` con lo que el motor REALMENTE tiene (puntero `current`, escritores, lectores, resultado de cada escritura).
 * Función pura de lo publicado: ninguna regla se recalcula aquí.
 */
import type { Json, RunState, Step } from '../domain';
import { asNum, asObject, asText } from './runs';

export type TxResultKind = 'idle' | 'pending' | 'reading' | 'committed' | 'aborted' | 'rejected';
export interface TxOutcomeModel {
  readonly status: string;
  readonly versionId: number | null;
  readonly reason: string | null;
  readonly detail: string;
  readonly conflictKeys: readonly string[];
  readonly retries: number;
  readonly orphans: number;
}
export interface TxActorModel {
  readonly id: string;
  readonly label: string;
  readonly role: 'writer' | 'reader';
  readonly policy: string | null;
  readonly what: string;
  readonly base: number | null;
  readonly reached: number;
  readonly result: TxResultKind;
  readonly failedStep: number | null;
  readonly staged: readonly string[];
  readonly outcome: TxOutcomeModel | null;
}
export interface TxModel {
  readonly present: boolean;
  readonly current: number | null;
  readonly actors: readonly TxActorModel[];
  readonly conflicts: number;
  readonly retries: number;
}

const list = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);

function outcomeOf(v: Json | undefined): TxOutcomeModel | null {
  const o = asObject(v);
  if (Object.keys(o).length === 0) return null;
  return {
    status: asText(o['status']), versionId: asNum(o['versionId']), reason: typeof o['reason'] === 'string' ? o['reason'] : null, detail: asText(o['detail']),
    conflictKeys: list(o['conflictKeys']).map(asText), retries: asNum(o['retries']) ?? 0, orphans: asNum(o['orphans']) ?? 0,
  };
}

export function txModel(state: RunState): TxModel {
  const tx = asObject(state.metadata['tx']);
  if (Object.keys(tx).length === 0) return { present: false, current: asNum(state.metadata['current']), actors: [], conflicts: 0, retries: 0 };
  return {
    present: true, current: asNum(tx['current']), conflicts: asNum(tx['conflicts']) ?? 0, retries: asNum(tx['retries']) ?? 0,
    actors: list(tx['actors']).map((a): TxActorModel => {
      const x = asObject(a);
      return {
        id: asText(x['id']), label: asText(x['label']), role: x['role'] === 'reader' ? 'reader' : 'writer', policy: typeof x['policy'] === 'string' ? x['policy'] : null, what: asText(x['what']),
        base: asNum(x['base']), reached: asNum(x['reached']) ?? 0, result: asText(x['result']) as TxResultKind, failedStep: asNum(x['failedStep']),
        staged: list(x['staged']).map(asText), outcome: outcomeOf(x['outcome']),
      };
    }),
  };
}

/** Escritor al que se refiere el paso (los pasos de escritura llevan `input.writer`; los de lectura, `input.reader`). */
export const actorOfStep = (step: Step | null): string | null => {
  if (!step) return null;
  const w = asText(step.input['writer']) || asText(step.input['reader']);
  return w === '' ? null : w;
};
