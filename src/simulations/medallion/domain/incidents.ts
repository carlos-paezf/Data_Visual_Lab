import { PRODUCT_COLUMNS } from './governance';
import { CONTRACTS_V1 } from './contracts';
import { RULES_V2 } from './rules';
import { EVENTS_V1 } from './scenario';
import type { Delivery, LayerId, PromotionPolicy, RunRequest, SourceRecord } from './types';

/**
 * Catálogo declarativo de incidentes I01–I18 (Anexo D.3). Cada uno declara causa, capa, opciones de política, política por defecto y
 * recuperación, y un `apply` PURO que perturba la petición o las entregas. El efecto sale del motor (`runPipeline`), no de la vista:
 * `apply` solo cambia datos de entrada o interruptores declarativos de la petición.
 */

export interface IncidentOptions {
  /** Política de promoción elegida (debe estar en `policyOptions`). */
  readonly policy?: PromotionPolicy;
  /** Variante del incidente (p. ej. I13: `lost` | `inconsistent`). */
  readonly variant?: string;
}

export interface IncidentDef {
  readonly id: string;
  readonly name: string;
  readonly cause: string;
  readonly layer: LayerId;
  readonly policyOptions: readonly PromotionPolicy[];
  readonly defaultPolicy: PromotionPolicy;
  readonly recovery: string;
  /** Construye la petición de recuperación a partir de la petición base (sin perturbar). */
  readonly recover?: (base: RunRequest) => RunRequest;
  readonly apply: (request: RunRequest, options?: IncidentOptions) => RunRequest;
}

const DAY = 1440;
const ALL: readonly PromotionPolicy[] = ['reject-affected', 'allow-warnings', 'block-all', 'require-review', 'authorized-exception'];
const STRICT: readonly PromotionPolicy[] = ['reject-affected', 'block-all', 'require-review'];

const isSales = (d: Delivery) => d.dataset === 'bronze.ventas_raw';
const mapDeliveries = (req: RunRequest, f: (d: Delivery) => Delivery): RunRequest => ({ ...req, deliveries: (req.deliveries ?? []).map(f) });
const mapRecords = (req: RunRequest, f: (r: SourceRecord, d: Delivery) => SourceRecord): RunRequest =>
  mapDeliveries(req, (d) => (isSales(d) ? { ...d, records: d.records.map((r) => f(r, d)) } : d));
const addDelivery = (req: RunRequest, d: Delivery): RunRequest => ({ ...req, deliveries: [...(req.deliveries ?? []), d] });
const retryOf = (base: RunRequest): RunRequest => ({ ...base, kind: 'retry' });

const sale = (recordId: string, sourceId: 'ecommerce' | 'stores', txn: string, cliente: string, importe: string, fecha: string): SourceRecord =>
  ({ recordId, sourceId, format: sourceId === 'ecommerce' ? 'JSON' : 'CSV', payload: { txn, cliente, importe, fecha } });

type Change = (req: RunRequest, options: IncidentOptions) => RunRequest;
type Spec = Omit<IncidentDef, 'apply'> & { readonly change: Change };

function define(spec: Spec): IncidentDef {
  const { change, ...rest } = spec;
  return {
    ...rest,
    apply: (request, options = {}) => {
      if (options.policy !== undefined && !spec.policyOptions.includes(options.policy)) throw new Error(`La política ${options.policy} no está entre las opciones de ${spec.id}`);
      const changed = change(request, options);
      return { ...changed, policy: options.policy ?? request.policy ?? spec.defaultPolicy, incidents: [...(request.incidents ?? []), spec.id] };
    },
  };
}

export const INCIDENTS: readonly IncidentDef[] = Object.freeze([
  define({
    id: 'I01', name: 'Entrega truncada', layer: 'ingest', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La última entrega de ventas llega con el último registro truncado (le falta la fecha)',
    recovery: 'Reentrega íntegra del mismo evento: la entrega fallida no persistió nada y la reentrega se persiste',
    recover: retryOf,
    change: (req) => {
      const idx = [...(req.deliveries ?? [])].map((d, i) => [d, i] as const).filter(([d]) => isSales(d)).map(([, i]) => i).pop();
      return mapDeliveries(req, (d) => {
        if ((req.deliveries ?? []).indexOf(d) !== idx) return d;
        const last = d.records[d.records.length - 1];
        const { fecha: _truncated, ...rest } = last.payload;
        return { ...d, records: [...d.records.slice(0, -1), { ...last, payload: rest }] };
      });
    },
  }),
  define({
    id: 'I02', name: 'Fuente stores indisponible', layer: 'ingest', policyOptions: STRICT, defaultPolicy: 'reject-affected',
    cause: 'La fuente de tiendas físicas no responde: sus entregas terminan en error de transporte',
    recovery: 'Reintentar la entrega de stores cuando la fuente vuelva; la publicación incompleta queda rotulada y se sustituye al completarse',
    recover: retryOf,
    change: (req) => mapDeliveries(req, (d) => (isSales(d) && d.sourceId === 'stores' ? { ...d, failure: 'transport-error' as const } : d)),
  }),
  define({
    id: 'I03', name: 'Venta sin identificador de cliente', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'R08 llega sin customer_id (campo vacío)',
    recovery: 'Corregir en la fuente y reentregar; el rechazo estructural no se exceptúa',
    change: (req) => mapRecords(req, (r) => (r.recordId === 'R08' ? { ...r, payload: { ...r.payload, cliente: '' } } : r)),
  }),
  define({
    id: 'I04', name: 'Importe no numérico', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'R04 trae el importe en letras («cien mil»)',
    recovery: 'Corrección autorizada del importe como información complementaria vinculada',
    change: (req) => mapRecords(req, (r) => (r.recordId === 'R04' ? { ...r, payload: { ...r.payload, importe: 'cien mil' } } : r)),
  }),
  define({
    id: 'I05', name: 'Reentrega de un evento', layer: 'ingest', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La fuente reenvía un evento ya persistido (mismo eventId)',
    recovery: 'Ninguna: la idempotencia por eventId lo absorbe y el resultado es idéntico',
    change: (req) => {
      const src = (req.deliveries ?? []).find(isSales) ?? EVENTS_V1[0];
      return addDelivery(req, { ...src, receivedAt: src.receivedAt + 30 });
    },
  }),
  define({
    id: 'I06', name: 'Misma transacción por dos fuentes', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'Tiendas registra T003, que ya envió el comercio electrónico (R04)',
    recovery: 'Ninguna: la precedencia ecommerce > stores deja el excedente en cuarentena',
    change: (req) => addDelivery(req, { eventId: 'EV-0101', sourceId: 'stores', batchId: 'B-2026-12-02', dataset: 'bronze.ventas_raw', receivedAt: DAY + 700, records: [sale('R10', 'stores', 'T003', 'C01', '75.000', '02/12/2026')] }),
  }),
  define({
    id: 'I07', name: 'Cliente inexistente', layer: 'silver', policyOptions: STRICT, defaultPolicy: 'reject-affected',
    cause: 'Llega una venta del cliente C77, que no está en el catálogo',
    recovery: 'Ingerir una versión de catálogo que incluya a C77 y reprocesar',
    change: (req) => addDelivery(req, { eventId: 'EV-0102', sourceId: 'ecommerce', batchId: 'B-2026-12-03', dataset: 'bronze.ventas_raw', receivedAt: 2 * DAY + 800, records: [sale('R11', 'ecommerce', 'T009', 'C77', '30.000', '03/12/2026')] }),
  }),
  define({
    id: 'I08', name: 'Tasa de rechazo sobre el umbral', layer: 'gold', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'En la variante, SG-RECHAZO se eleva a bloqueante y su umbral baja a 0,25 (v1 rechaza 3 de 8)',
    recovery: 'Resolver la cuarentena (correcciones, catálogo) hasta que la tasa baje del umbral, o revisar el umbral con el Data Owner',
    change: (req) => ({
      ...req,
      contracts: (Array.isArray(req.contracts) ? req.contracts : CONTRACTS_V1).map((c: { id: string; thresholds: object; promotionCondition: readonly { id: string }[] }) => (c.id === 'C-SILVER-GOLD'
        ? { ...c, thresholds: { ...c.thresholds, maxRejectRate: 0.25 }, promotionCondition: c.promotionCondition.map((x) => (x.id === 'SG-RECHAZO' ? { ...x, severity: 'blocking' } : x)) } : c)),
    }),
  }),
  define({
    id: 'I09', name: 'Contrato incompatible del productor', layer: 'ingest', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'El productor del comercio electrónico renombra `cliente` a `client_id` sin versionar el contrato',
    recovery: 'Alias o migración del contrato (ver evaluateSchemaChange) y reentrega de los eventos rechazados',
    recover: retryOf,
    change: (req) => mapDeliveries(req, (d) => (isSales(d) && d.sourceId === 'ecommerce'
      ? { ...d, records: d.records.map((r) => { const { cliente, ...rest } = r.payload; return { ...r, payload: { ...rest, client_id: cliente } }; }) } : d)),
  }),
  define({
    id: 'I10', name: 'Error técnico en la normalización', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La operación de normalización de Silver lanza un error técnico',
    recovery: 'Reintento: el checkpoint de Bronze es válido y la publicación vigente no cambió',
    recover: retryOf,
    change: (req) => ({ ...req, failOperation: 'normalize' as const }),
  }),
  define({
    id: 'I11', name: 'Fallo de escritura de Silver', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La escritura de la versión de Silver falla',
    recovery: 'Reintento: reanuda desde el checkpoint de Bronze; el Silver anterior y Gold vigentes siguen intactos',
    recover: retryOf,
    change: (req) => ({ ...req, failSilverWrite: true }),
  }),
  define({
    id: 'I12', name: 'Fallo de publicación de Gold', layer: 'publish', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La escritura atómica de Gold falla',
    recovery: 'Reintento: reanuda desde el último checkpoint válido; la publicación anterior sigue intacta',
    recover: retryOf,
    change: (req) => ({ ...req, failPublish: true }),
  }),
  define({
    id: 'I13', name: 'Checkpoint perdido o inconsistente', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'El checkpoint de Silver desaparece o no concuerda con su contenido',
    recovery: 'Se descarta el checkpoint y se reprocesa desde Bronze; la idempotencia garantiza el mismo resultado',
    recover: retryOf,
    change: (req, o) => ({ ...req, checkpointFault: o.variant === 'inconsistent' ? ('inconsistent' as const) : ('lost' as const) }),
  }),
  define({
    id: 'I14', name: 'Columna opcional nueva (canal)', layer: 'bronze', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'El productor añade la columna opcional `canal` a las ventas',
    recovery: 'Ninguna: cambio compatible; Bronze la persiste y Silver la propaga; Gold no cambia',
    change: (req) => mapRecords(req, (r) => ({ ...r, payload: { ...r.payload, canal: r.sourceId === 'ecommerce' ? 'web' : 'tienda' } })),
  }),
  define({
    id: 'I15', name: 'Cambio de regla de negocio (rules-v2)', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'La regla de negocio exige un importe mínimo de 50.000 (rules-v2)',
    recovery: 'Reprocesar con la versión nueva y revisar el diff de indicadores con el Data Owner; la versión anterior sigue consultable',
    change: (req) => ({ ...req, rules: RULES_V2 }),
  }),
  define({
    id: 'I16', name: 'Catálogo desactualizado', layer: 'silver', policyOptions: STRICT, defaultPolicy: 'reject-affected',
    cause: 'Se procesa con cat-v1 aunque las ventas más recientes incluyen clientes que solo están en cat-v2 (C99)',
    recovery: 'Reprocesar con cat-v2',
    recover: (base) => ({ ...base, kind: 'reprocess', catalogVersion: 'cat-v2' }),
    change: (req) => ({ ...req, catalogVersion: 'cat-v1' }),
  }),
  define({
    id: 'I17', name: 'Reproceso del lote B-2026-12-02', layer: 'silver', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'Hay que reprocesar solo el lote B-2026-12-02 sin recalcular todo Bronze',
    recovery: 'Backfill acotado: candidato sobre el Silver completo y publicación atómica',
    change: (req) => ({ ...req, kind: 'backfill' as const, interval: { batches: ['B-2026-12-02'] }, writePolicy: req.writePolicy ?? ('replace-partition' as const) }),
  }),
  define({
    id: 'I18', name: 'Exposición de un atributo restringido', layer: 'publish', policyOptions: ALL, defaultPolicy: 'reject-affected',
    cause: 'ventas_detalle se configura para exponer `email` (restringido) a un consumidor sin autorización',
    recovery: 'Quitar `email` de las columnas del producto: GC-CLASIFICACION bloquea la publicación hasta entonces',
    recover: (base) => base,
    change: (req) => ({ ...req, productColumns: { ...req.productColumns, ventas_detalle: [...PRODUCT_COLUMNS.ventas_detalle, 'email'] } }),
  }),
]);

export const incidentById = (id: string): IncidentDef | undefined => INCIDENTS.find((i) => i.id === id);

/** Aplica un incidente a una petición. Función pura: devuelve una petición nueva. */
export function applyIncident(id: string, request: RunRequest, options: IncidentOptions = {}): RunRequest {
  const def = incidentById(id);
  if (!def) throw new Error(`Incidente desconocido: ${id}`);
  return def.apply(request, options);
}

/** Aplica varios incidentes en orden (combinaciones). */
export const applyIncidents = (ids: readonly string[], request: RunRequest, options: IncidentOptions = {}): RunRequest =>
  ids.reduce((req, id) => applyIncident(id, req, options.policy !== undefined && !incidentById(id)?.policyOptions.includes(options.policy) ? { ...options, policy: undefined } : options), request);
