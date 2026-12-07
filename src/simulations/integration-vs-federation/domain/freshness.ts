import { totalsOf } from './summary';
import { baseCatalog, salesByCity, stateAt, T007_EVENT } from './catalog';
import { DEFAULT_COST, run } from './execute';
import { NO_PUSHDOWN, plan } from './planner';
import type { Catalog, ChangeEvent, RunContext, RunResult, Strategy } from './types';

/**
 * Vigencia y consistencia. Distingue, para cada tabla leída: hora de modificación en origen, hora de lectura
 * (extracción o consulta), versión leída frente a la vigente al consultar y antigüedad del dato.
 * Una instantánea global consistente exige coordinación: leer cada fuente «a la vez» sin coordinarse no la garantiza.
 */

export interface TableRead {
  table: string;
  versionRead: number;
  versionCurrent: number;
  modifiedAt: number;
  readAt: number;
  /** Tiempo entre la lectura y la consulta (antigüedad de la copia usada). */
  ageMs: number;
  /** Hay una versión más nueva en origen al momento de consultar. */
  stale: boolean;
}

export interface FreshnessReport {
  strategy: Strategy;
  queryAt: number;
  syncAt: number | null;
  materializedAt: number | null;
  reads: TableRead[];
  /** Instantánea global consistente: lecturas coordinadas en un único instante. */
  consistentSnapshot: boolean;
  coordinated: boolean;
  total: { transacciones: number; ventas: number };
  note: string;
}

export function freshnessOf(catalog: Catalog, r: RunResult, queryAt: number, coordinated: boolean, syncAt: number | null = null): FreshnessReport {
  const now = stateAt(catalog, queryAt);
  const reads: TableRead[] = Object.entries(r.snapshot.versions).map(([key, versionRead]) => {
    const [sid, tname] = key.split('.');
    const current = now.find((s) => s.id === sid)!.tables.find((t) => t.name === tname)!.version;
    const readAt = r.snapshot.readAt[key];
    return { table: key, versionRead, versionCurrent: current, modifiedAt: r.snapshot.modifiedAt[key], readAt, ageMs: queryAt - readAt, stale: versionRead < current };
  });
  const sameInstant = new Set(reads.map((x) => x.readAt)).size <= 1;
  const consistentSnapshot = coordinated && sameInstant;
  const total = totalsOf(r.result);
  const stale = reads.filter((x) => x.stale).map((x) => x.table);
  const note = [
    stale.length ? `Lee versiones anteriores a las vigentes en ${stale.join(', ')}: la diferencia se explica por las versiones, no por un defecto.` : 'Lee las versiones vigentes al consultar.',
    consistentSnapshot ? 'Las lecturas forman una instantánea global consistente (coordinada).'
      : sameInstant && !coordinated ? 'Las lecturas coinciden en el tiempo pero sin coordinación global: la consistencia no está garantizada.'
        : 'Las lecturas se hicieron en instantes distintos: la combinación puede no haber existido nunca en la empresa.',
  ].join(' ');
  return { strategy: r.plan.strategy, queryAt, syncAt, materializedAt: syncAt, reads, consistentSnapshot, coordinated, total, note };
}

export const T008_EVENT: ChangeEvent = {
  at: 90_000, source: 'erp', table: 'facturas', note: 'Nueva factura T008 (C03, 30.000) en el ERP',
  insert: [{ id_txn: 'T008', cliente: 'C03', valor: 30_000, sucursal: 'S2', fecha: 8 }],
};
export const T008_SIMULTANEOUS: ChangeEvent = { ...T008_EVENT, at: T007_EVENT.at };

export interface FreshnessVariant {
  id: string;
  title: string;
  description: string;
  events: readonly ChangeEvent[];
  strategy: Strategy;
  queryAt: number;
  syncAt: number;
  readAt?: Readonly<Record<string, number>>;
  coordinated: boolean;
}

/** Variantes del §15. Los instantes son de reloj simulado (ms), nunca del reloj real. */
export const FRESHNESS_VARIANTS: readonly FreshnessVariant[] = [
  { id: 'copia-vieja', title: 'Instantánea integrada anterior', description: 'El DWH se sincronizó en t = 0 s; T007 llegó en t = 60 s; se consulta en t = 120 s.', events: [T007_EVENT], strategy: 'integration', syncAt: 0, queryAt: 120_000, coordinated: true },
  { id: 'federada', title: 'Federada sin caché', description: 'Se consulta en origen en t = 120 s: ve T007.', events: [T007_EVENT], strategy: 'federation', syncAt: 0, queryAt: 120_000, coordinated: true },
  { id: 'sincronizada', title: 'Integrada tras sincronizar', description: 'El DWH se vuelve a sincronizar en t = 180 s.', events: [T007_EVENT], strategy: 'integration', syncAt: 180_000, queryAt: 200_000, coordinated: true },
  { id: 'simultanea', title: 'Actualización simultánea', description: 'T007 (tienda) y T008 (ERP) llegan a la vez en t = 60 s; la carga de t = 75 s ve ambas.', events: [T007_EVENT, T008_SIMULTANEOUS], strategy: 'integration', syncAt: 75_000, queryAt: 120_000, coordinated: true },
  { id: 'desfasada', title: 'Actualización desfasada', description: 'T007 llega en t = 60 s y T008 en t = 90 s; la carga de t = 75 s ve solo T007.', events: [T007_EVENT, T008_EVENT], strategy: 'integration', syncAt: 75_000, queryAt: 120_000, coordinated: true },
  { id: 'versiones-distintas', title: 'Lecturas de versiones diferentes', description: 'La federación lee la tienda en t = 50 s (antes de T007) y el ERP en t = 100 s (después de T008).', events: [T007_EVENT, T008_EVENT], strategy: 'federation', syncAt: 0, queryAt: 100_000, readAt: { ecommerce: 50_000, erp: 100_000, crm: 100_000 }, coordinated: false },
  { id: 'replica', title: 'Réplica atrasada', description: 'La tienda se lee de una réplica con 90 s de retraso: en t = 120 s la réplica refleja t = 30 s.', events: [T007_EVENT], strategy: 'federation', syncAt: 0, queryAt: 120_000, readAt: { ecommerce: 30_000 }, coordinated: false },
  { id: 'consistente', title: 'Instantánea consistente', description: 'Lecturas coordinadas de todas las fuentes en t = 120 s.', events: [T007_EVENT, T008_EVENT], strategy: 'federation', syncAt: 0, queryAt: 120_000, coordinated: true },
  { id: 'sin-coordinacion', title: 'Sin coordinación global', description: 'Cada fuente se lee cuando responde (t = 85, 95 y 110 s), sin coordinación.', events: [T007_EVENT, T008_EVENT], strategy: 'federation', syncAt: 0, queryAt: 110_000, readAt: { ecommerce: 85_000, erp: 95_000, crm: 110_000 }, coordinated: false },
];

export function runFreshness(v: FreshnessVariant, join: 'left' | 'inner' = 'left'): { run: RunResult; report: FreshnessReport; catalog: Catalog } {
  const catalog = baseCatalog(v.events);
  const ctx: RunContext = { catalog, queryAt: v.queryAt, syncAt: v.syncAt, cost: DEFAULT_COST, ...(v.readAt ? { readAt: v.readAt } : {}) };
  const r = run(plan(catalog, salesByCity(join), { strategy: v.strategy, pushdown: NO_PUSHDOWN }), ctx);
  return { run: r, report: freshnessOf(catalog, r, v.queryAt, v.coordinated, v.strategy === 'integration' ? v.syncAt : null), catalog };
}
