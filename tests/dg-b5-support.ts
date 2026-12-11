/** Soporte de las pruebas B5: constructores de eventos mínimos sobre el escenario canónico. */
import { ASSETS, G1, PEPS, SUBJECTS } from '../src/simulations/data-governance/domain';
import type { ColumnRef, Purpose, QueryShape, ScenarioEvent } from '../src/simulations/data-governance/domain';

export const SC = ASSETS.silverClientes;
export const ref = (asset: string, column: string): ColumnRef => ({ asset, column });
export const clientes = (...columns: string[]): ColumnRef[] => columns.map((c) => ref(SC, c));
export const shape = (source: string[], projection: ColumnRef[] | 'all', extra: Partial<QueryShape> = {}): QueryShape => ({ source, projection, predicates: [], ...extra });

export interface ReadOpts {
  readonly id: string;
  readonly t: number;
  readonly seq?: number;
  readonly subject: string;
  readonly purpose: Purpose | null;
  readonly pep?: string;
  readonly operation?: 'read' | 'read-aggregate' | 'export';
}

export function read(o: ReadOpts, s: QueryShape): ScenarioEvent {
  const seq = o.seq ?? 0;
  return { kind: 'request', t: o.t, seq, request: { id: o.id, t: o.t, seq, subject: o.subject, purpose: o.purpose, pep: o.pep ?? PEPS.app, operation: o.operation ?? 'read', shape: s } };
}

/** Lectura de clientes (cliente, ciudad, segmento) con la finalidad dada. */
export const readClientes = (o: ReadOpts): ScenarioEvent => read(o, shape([SC], clientes('cliente', 'ciudad', 'segmento')));
/** Agregado Gold por ciudad (el del tablero). */
export const readGold = (o: ReadOpts): ScenarioEvent => read({ ...o, operation: o.operation ?? 'read-aggregate' }, shape([ASSETS.goldVentasCiudad], 'all'));
/** Lectura del ingeniero sobre Bronze (G1). */
export const readBronze = (id: string, t: number, seq = 0): ScenarioEvent => read({ id, t, seq, subject: SUBJECTS.engineer, purpose: 'operacion-plataforma' }, shape([ASSETS.bronzeClientes], 'all'));

export const approveG1 = (t = 2): ScenarioEvent => ({ kind: 'request', t, seq: 0, request: { id: 'approve-G1', t, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'grant', draft: G1 } } });
export const revokeG1 = (t: number, seq = 0): ScenarioEvent => ({ kind: 'revoke-grant', t, seq, grantId: 'G1', by: SUBJECTS.owner });
