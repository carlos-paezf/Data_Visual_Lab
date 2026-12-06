import { isBlank } from './rules';
import type { DataType, PipelineState, Rec, Scenario, Strategy, Value } from './types';

export type TableId = 'source.web' | 'source.pos' | 'source.crm' | 'source.api' | 'landing' | 'work' | 'quarantine' | 'duplicates' | 'analytics';
export type RowStatus = 'original' | 'active' | 'transformed' | 'quarantined' | 'duplicate' | 'dropped' | 'published';

export interface Column { name: string; type: DataType | 'mixto'; pk: boolean; fk: string | null; required: boolean; nulls: number }
export interface TableRow { id: string; rid: string | null; status: RowStatus; cells: Readonly<Record<string, Value | undefined>> }
export interface TableView {
  id: TableId; name: string; source: string; schema: string;
  columns: readonly Column[]; rows: readonly TableRow[];
  meta: readonly (readonly [string, string])[];
}

const statusOf = (r: Rec): RowStatus => (r.status === 'active' ? (r.changes.length ? 'transformed' : 'active') : r.status);

function columns(rows: readonly TableRow[], names: readonly string[], spec: { pk?: string; fk?: Record<string, string>; required?: readonly string[]; types?: Record<string, DataType> } = {}): Column[] {
  return names.map((name) => {
    const values = rows.map((r) => r.cells[name]);
    const kinds = new Set(values.filter((v) => v !== undefined && v !== null).map((v) => (typeof v === 'number' ? 'entero' : 'texto')));
    const type = spec.types?.[name] ?? (kinds.size > 1 ? 'mixto' : kinds.size === 1 ? ([...kinds][0] as DataType) : 'nulo');
    return { name, type, pk: spec.pk === name, fk: spec.fk?.[name] ?? null, required: spec.required?.includes(name) ?? false, nulls: values.filter((v) => v !== undefined && isBlank(v)).length };
  });
}

const union = (rows: readonly TableRow[]): string[] => [...new Set(rows.flatMap((r) => Object.keys(r.cells)))];
const REQUIRED = ['transaction_id', 'customer_id', 'amount', 'date'];

/** Tablas que existen en un estado, con su número de filas. */
export function tablesOf(scenario: Scenario, strategy: Strategy, state: PipelineState): { id: TableId; name: string; count: number }[] {
  const n = (status: Rec['status']) => state.records.filter((r) => r.status === status).length;
  const landing = strategy === 'etl' ? 'Staging' : 'Raw';
  return [
    ...scenario.batches.map((b) => ({ id: `source.${b.sourceId}` as TableId, name: `Fuente ${b.sourceId === 'web' ? 'tienda web' : 'tiendas físicas'} (${b.format})`, count: b.records.length })),
    { id: 'source.crm' as TableId, name: 'Fuente CRM (SQL)', count: scenario.catalog.length },
    ...(scenario.segments.length ? [{ id: 'source.api' as TableId, name: 'Fuente API (REST simulada)', count: scenario.segments.length }] : []),
    { id: 'landing' as TableId, name: `${landing}: copias originales`, count: state.landing.rows },
    { id: 'work' as TableId, name: strategy === 'etl' ? 'Motor: tabla de trabajo' : 'Destino: tabla intermedia', count: state.records.filter((r) => Object.keys(r.values).length).length },
    { id: 'quarantine' as TableId, name: 'Cuarentena', count: n('quarantined') },
    { id: 'duplicates' as TableId, name: 'Duplicados apartados', count: n('duplicate') },
    { id: 'analytics' as TableId, name: 'Destino: ventas publicadas', count: state.target.length },
  ];
}

export function tableOf(scenario: Scenario, strategy: Strategy, state: PipelineState, id: TableId): TableView {
  const etl = strategy === 'etl';
  if (id === 'source.web' || id === 'source.pos') {
    const b = scenario.batches.find((x) => `source.${x.sourceId}` === id);
    const rows: TableRow[] = (b?.records ?? []).map((r) => ({ id: r.rid, rid: r.rid, status: 'original', cells: r.native }));
    return {
      id, name: id === 'source.web' ? 'pedidos' : 'ventas_tienda', source: id === 'source.web' ? 'Comercio electrónico (JSON)' : 'Tiendas físicas (CSV)',
      schema: 'origen', rows, columns: columns(rows, union(rows), { pk: b?.fieldMap.transaction_id }),
      meta: [['Lote', b?.batchId ?? '—'], ['Total de control', String(b?.declared ?? 0)], ['Registros recibidos', String(rows.length)]],
    };
  }
  if (id === 'source.crm') {
    const rows: TableRow[] = scenario.catalog.map((c) => ({ id: c.key, rid: null, status: 'original', cells: { customer_id: c.customer_id, city: c.city, email: c.email } }));
    return {
      id, name: 'clientes', source: 'CRM (SQL)', schema: 'origen', rows,
      columns: columns(rows, ['customer_id', 'city', 'email'], { pk: 'customer_id', required: ['customer_id', 'city'] }),
      meta: [['Clasificación', 'email: dato personal (ficticio)']],
    };
  }
  if (id === 'source.api') {
    const rows: TableRow[] = scenario.segments.map((s) => ({ id: `S-${s.customer_id}`, rid: null, status: 'original', cells: { customer_id: s.customer_id, segment: s.segment } }));
    return {
      id, name: 'segmentos', source: 'Servicios comerciales (API REST simulada, local)', schema: 'origen', rows,
      columns: columns(rows, ['customer_id', 'segment'], { pk: 'customer_id' }),
      meta: [['Cobertura', 'No todos los clientes tienen segmento']],
    };
  }
  if (id === 'landing') {
    const rows: TableRow[] = state.landing.rows ? state.records.map((r) => ({ id: r.rid, rid: r.rid, status: 'original', cells: { _fuente: r.sourceId, _lote: r.batchId, ...r.native } })) : [];
    return {
      id, name: etl ? 'stg_ventas' : 'raw.ventas', source: etl ? 'Área de staging (fuera del destino)' : 'Destino analítico: zona Raw', schema: etl ? 'staging' : 'raw',
      rows, columns: columns(rows, union(rows)),
      meta: [
        ['Persistencia', state.landing.zone === 'none' ? 'no existe' : state.landing.persistent ? 'se conserva' : 'temporal: se purga tras la carga'],
        ['Correo del cliente', state.landing.pii === 'clear' ? 'en claro' : state.landing.pii === 'masked' ? 'enmascarado' : 'no se almacena'],
      ],
    };
  }
  if (id === 'analytics') {
    const rows: TableRow[] = state.target.map((t) => ({
      id: t.targetId, rid: t.rid, status: 'published',
      cells: { venta_id: t.targetId, transaction_id: t.transaction_id, customer_id: t.customer_id, amount: t.amount, date: t.date, city: t.city, segment: t.segment, _origen: t.rid, _ejecucion: t.runId },
    }));
    return {
      id, name: 'analytics.ventas', source: 'Destino analítico', schema: 'analytics', rows,
      columns: columns(rows, ['venta_id', 'transaction_id', 'customer_id', 'amount', 'date', 'city', 'segment', '_origen', '_ejecucion'], {
        pk: 'venta_id', fk: { customer_id: 'clientes.customer_id' }, required: [...REQUIRED, 'venta_id'], types: { date: 'fecha' },
      }),
      meta: [['Ejecuciones', String(state.runs)], ['Claves de negocio distintas', String(new Set(state.target.map((t) => t.transaction_id)).size)]],
    };
  }
  const wanted = id === 'quarantine' ? ['quarantined'] : id === 'duplicates' ? ['duplicate'] : ['active', 'quarantined', 'duplicate', 'dropped', 'published'];
  const recs = state.records.filter((r) => wanted.includes(r.status) && (id !== 'work' || Object.keys(r.values).length));
  const rows: TableRow[] = recs.map((r) => ({ id: r.rid, rid: r.rid, status: statusOf(r), cells: { _rid: r.rid, ...r.values } }));
  const names = ['_rid', ...REQUIRED, ...(recs.some((r) => 'city' in r.values) ? ['city', 'segment'] : [])];
  const types: Record<string, DataType> = {};
  for (const name of names) {
    const t = recs.find((r) => r.types[name] && r.types[name] !== 'nulo')?.types[name];
    if (t) types[name] = t;
  }
  return {
    id, name: id === 'work' ? (etl ? 'df_ventas' : 'int_ventas') : id === 'quarantine' ? 'cuarentena' : 'duplicados',
    source: id === 'work' ? (etl ? 'Motor de transformación externo' : 'Destino analítico: tabla intermedia') : 'Registros apartados, conservados para auditoría',
    schema: id === 'work' ? (etl ? 'memoria' : 'intermediate') : 'auditoría',
    rows, columns: columns(rows, names, { pk: '_rid', fk: { customer_id: 'clientes.customer_id' }, required: REQUIRED, types }),
    meta: [['Estrategia', etl ? 'ETL' : 'ELT']],
  };
}
