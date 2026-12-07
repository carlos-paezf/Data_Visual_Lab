import { BASE_CUSTOMERS, BASE_SALES } from './dataset';
import { show } from './evaluate';
import type { Row } from './table';
import type { Evaluation, Incident, Role } from './types';

/**
 * Causa raíz y propagación. Las cifras de la cadena se CALCULAN sobre los datos: un cliente duplicado en el CRM,
 * un JOIN uno a muchos que multiplica sus ventas y un indicador inflado. Solo se presenta como confirmado lo que
 * los datos o los metadatos demuestran; lo demás se rotula como hipótesis.
 */

export type CauseRole = 'causa raíz' | 'causa inmediata' | 'síntoma' | 'impacto' | 'hipótesis';
export type Layer = 'fuente' | 'transformación' | 'tabla' | 'indicador' | 'decisión';

export interface CauseNode {
  id: string;
  layer: Layer;
  label: string;
  /** Dato que lo sustenta, calculado. */
  detail: string;
  role: CauseRole;
  evidence: 'confirmada' | 'hipótesis';
  evidenceText: string;
  owner: Role;
  mitigation: string;
}

export interface Propagation {
  customers: readonly Row[];
  sales: readonly Row[];
  joined: readonly Row[];
  /** Ventas de Medellín: con el CRM correcto y tras el JOIN. */
  city: { name: string; expected: number; reported: number };
  total: { expected: number; reported: number; droppedByInner: number; inflatedByJoin: number };
  nodes: readonly CauseNode[];
  edges: readonly (readonly [string, string])[];
  /** Orden de la investigación: del síntoma visible hacia la causa. */
  steps: readonly string[];
}

const sum = (rows: readonly Row[]) => rows.reduce((s, r) => s + (typeof r.amount === 'number' ? r.amount : 0), 0);

/** CRM con el cliente C02 cargado dos veces (con y sin tilde). */
export const DUPLICATED_CRM: readonly Row[] = [...BASE_CUSTOMERS, { customer_id: 'C02', name: 'Luis Mejia', city: 'Medellín', segment: 'nuevo' }];

export function propagate(): Propagation {
  // Se parte de las ventas ya deduplicadas (sin R04) para aislar el efecto del CRM.
  const sales = BASE_SALES.filter((r) => r.record_id !== 'R04');
  const customers = DUPLICATED_CRM;
  const joined: Row[] = [];
  for (const s of sales) for (const c of customers) if (c.customer_id === s.customer_id) joined.push({ ...s, customer_name: c.name, customer_city: c.city });
  const city = 'Medellín';
  const expectedCity = sum(sales.filter((r) => r.city === city));
  const reportedCity = sum(joined.filter((r) => r.city === city));
  const known = new Set(BASE_CUSTOMERS.map((c) => c.customer_id));
  const dropped = sum(sales.filter((r) => !known.has(r.customer_id ?? null as never)));
  const expected = sum(sales);
  const reported = sum(joined);
  const extraRows = joined.length - (sales.length - sales.filter((r) => !known.has(r.customer_id as string)).length);
  const nodes: CauseNode[] = [
    { id: 'kpi', layer: 'indicador', label: `Ventas de ${city}`, detail: `${show(reportedCity)} reportadas frente a ${show(expectedCity)} de las ventas`, role: 'síntoma', evidence: 'confirmada', evidenceText: `Suma recalculada sobre ventas: ${show(expectedCity)}; sobre la tabla enriquecida: ${show(reportedCity)}.`, owner: 'analyst', mitigation: 'Conciliar el indicador con la tabla de ventas antes de publicarlo.' },
    { id: 'decision', layer: 'decisión', label: 'Reasignar presupuesto a Medellín', detail: 'Se basaría en un crecimiento que no existe', role: 'impacto', evidence: 'hipótesis', evidenceText: 'Consecuencia posible si el indicador se usa sin conciliar; no es un dato.', owner: 'business', mitigation: 'Revisar las decisiones tomadas con el indicador afectado.' },
    { id: 'table', layer: 'tabla', label: 'ventas_enriquecidas', detail: `${joined.length} filas para ${sales.length} ventas: el recuento cuadra por compensación`, role: 'síntoma', evidence: 'confirmada', evidenceText: `${extraRows} ${extraRows === 1 ? 'fila sobra' : 'filas sobran'} por ventas repetidas y ${sales.length - (joined.length - extraRows)} ${sales.length - (joined.length - extraRows) === 1 ? 'falta' : 'faltan'} por huérfanos que el INNER JOIN descarta: contar filas no detecta el problema; hay que comparar claves.`, owner: 'engineer', mitigation: 'Control de cardinalidad: filas de salida = filas de ventas.' },
    { id: 'join', layer: 'transformación', label: 'JOIN ventas–clientes', detail: 'Uno a muchos para C02', role: 'causa inmediata', evidence: 'confirmada', evidenceText: `C02 tiene ${customers.filter((c) => c.customer_id === 'C02').length} filas en el CRM; cada venta de C02 se repite.`, owner: 'engineer', mitigation: 'Validar unicidad de la clave del lado «uno» antes del JOIN.' },
    { id: 'inner', layer: 'transformación', label: 'INNER JOIN descarta huérfanos', detail: `${show(dropped)} de R05 desaparecen del total`, role: 'causa inmediata', evidence: 'confirmada', evidenceText: 'C99 no está en el CRM; el INNER JOIN lo elimina sin dejar rastro y compensa en parte la inflación.', owner: 'engineer', mitigation: 'Usar LEFT JOIN y contar los huérfanos.' },
    { id: 'crm', layer: 'fuente', label: 'CRM sin unicidad en customer_id', detail: 'C02 cargado como «Luis Mejía» y «Luis Mejia»', role: 'causa raíz', evidence: 'confirmada', evidenceText: 'Los metadatos del CRM no declaran clave única y los datos tienen dos filas para C02.', owner: 'owner', mitigation: 'Restricción de unicidad y proceso de emparejamiento de clientes (MDM).' },
    { id: 'migration', layer: 'fuente', label: 'Migración del 15 de noviembre', detail: 'Posible origen del duplicado', role: 'hipótesis', evidence: 'hipótesis', evidenceText: 'Nada en los datos demuestra cuándo se creó la segunda fila: hay que revisar el registro de cargas.', owner: 'custodian', mitigation: 'Consultar la bitácora de cargas del CRM antes de concluir.' },
  ];
  const edges: (readonly [string, string])[] = [['migration', 'crm'], ['crm', 'join'], ['join', 'table'], ['inner', 'table'], ['table', 'kpi'], ['kpi', 'decision']];
  return {
    customers, sales, joined, city: { name: city, expected: expectedCity, reported: reportedCity },
    total: { expected, reported, droppedByInner: dropped, inflatedByJoin: reported - expected + dropped },
    nodes, edges, steps: ['kpi', 'decision', 'table', 'join', 'inner', 'crm', 'migration'],
  };
}

/* ── Rastreo de una incidencia del escenario base ── */

const IMPACT: Readonly<Record<string, string>> = {
  amount: 'Ingresos del mes, ticket promedio, conciliación contable',
  email: 'Campañas y notificaciones al cliente',
  customer_id: 'Segmentación y ventas por cliente',
  city: 'Ventas por ciudad',
  updated_at: 'Frescura de los tableros diarios',
  'customer_id, order_date, amount, channel': 'Cualquier suma o conteo de ventas',
};

export interface Trace {
  incident: Incident;
  source: string;
  table: string;
  columns: string;
  reference: string | null;
  indicators: string;
  owner: Role;
  steward: Role;
  mitigation: string;
}

export function traceIncident(evaluation: Evaluation, incident: Incident): Trace {
  const rule = evaluation.rules.find((r) => r.id === incident.ruleId);
  const main = evaluation.dataset.tables[evaluation.dataset.main];
  const row = main?.rows.find((r) => String(r[main.idColumn ?? 'record_id']) === incident.recordId);
  const channel = row?.channel === 'web' ? 'Plataforma digital' : row?.channel === 'tienda' ? 'Tiendas físicas' : main?.source ?? '—';
  const columns = rule?.columns.join(', ') ?? '—';
  const MIT: Record<string, string> = {
    'request-source': 'Pedir la corrección a la fuente y validar en la captura.', quarantine: 'Apartar el registro hasta resolverlo.',
    'evidence-correction': 'Corregir con la referencia autorizada y dejar constancia.', deduplicate: 'Deduplicar con la regla de precedencia y evitar el reintento doble.',
    review: 'Investigar cuál de las dos fuentes tiene razón.', 'exception-allowed': 'Decidir si el uso tolera el dato o se pide actualizarlo.',
  };
  return {
    incident, source: channel, table: main?.label ?? '—', columns, reference: rule?.reference ?? null,
    indicators: IMPACT[columns] ?? 'Indicadores que usan la columna', owner: rule?.owner ?? 'owner', steward: rule?.steward ?? 'steward',
    mitigation: rule ? MIT[rule.policy] ?? '—' : '—',
  };
}
