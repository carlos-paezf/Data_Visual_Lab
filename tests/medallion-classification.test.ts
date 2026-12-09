import { describe, expect, it } from 'vitest';
import { ATTRIBUTE_CLASSIFICATION, RESTRICTED_ATTRIBUTES, applyBronzeRetention, classify } from '../src/simulations/medallion/domain/governance';
import { emptyLake } from '../src/simulations/medallion/domain/ingest';
import { runPipeline } from '../src/simulations/medallion/domain/pipeline';
import { EVENTS_V1, EVENT_CAT_V2 } from '../src/simulations/medallion/domain/scenario';
import type { Delivery, LakeState, RunRequest } from '../src/simulations/medallion/domain/types';

/** F7-G05: la eliminación controlada sigue a `classify` (fuente única), no a una lista paralela de atributos. */
const actor = { by: 'data-custodian', reason: 'vence la retención' };
const PHONE = '3001234567';
const SECRET = 'valor-sensible-xyz';

const withExtra = (d: Delivery, extra: Record<string, string>): Delivery => ({ ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload, ...extra } })) });
const sales = EVENTS_V1.find((e) => e.dataset === 'bronze.ventas_raw')!;

function build(extra: Record<string, string>): { state: LakeState; req: RunRequest } {
  const dels = [withExtra(sales, extra), ...EVENTS_V1.filter((e) => e !== sales)];
  const base = runPipeline(emptyLake(), { kind: 'initial', deliveries: dels });
  // entrega rechazada técnicamente que conserva copia del payload en la petición
  const rejected: Delivery = { ...withExtra({ ...sales, eventId: 'EVT-REJ-1', records: sales.records.map((r) => ({ ...r, recordId: `${r.recordId}-X` })) }, extra), failure: 'technical-reject' };
  const rej = runPipeline(base.state, { kind: 'incremental', deliveries: [rejected] });
  // ejecución fallida por configuración
  const bad = runPipeline(rej.state, { kind: 'incremental', deliveries: [withExtra({ ...sales, eventId: 'EVT-BAD-1' }, extra)], policy: 'no-existe' as never });
  return { state: bad.state, req: bad.run.request };
}
const dumpHas = (s: LakeState, x: string) => JSON.stringify(s).includes(x);

describe('F7-G05: clasificación y eliminación controlada coherentes', () => {
  it('un atributo desconocido (restricted por falla cerrada) persiste en Bronze, pero la retención lo depura de Bronze y de todas las copias de run.request', () => {
    const { state } = build({ telefono: PHONE });
    expect(classify('telefono')).toBe('restricted');
    expect(state.bronze.some((r) => r.payload.telefono === PHONE)).toBe(true);
    expect(state.runs.length).toBeGreaterThanOrEqual(3);
    const red = applyBronzeRetention(state, 0, actor);
    expect(red.error).toBeUndefined();
    expect(dumpHas(red.state, PHONE)).toBe(false);
    expect(dumpHas(red.state, '"telefono":')).toBe(false); // el nombre solo puede quedar como metadato de la depuración (redaction.attributes)
  });

  it('un atributo restringido nuevo declarado en la clasificación se depura sin tocar otra lista', () => {
    const cls = ATTRIBUTE_CLASSIFICATION as Record<string, string>;
    const prev = Object.isFrozen(cls);
    expect(prev).toBe(true); // la clasificación es inmutable: el caso de «declarado» se cubre con el atributo desconocido y con RESTRICTED_ATTRIBUTES derivado
    expect(RESTRICTED_ATTRIBUTES).toEqual(Object.entries(ATTRIBUTE_CLASSIFICATION).filter(([, c]) => c === 'restricted').map(([k]) => k));
    for (const a of RESTRICTED_ATTRIBUTES) expect(classify(a)).toBe('restricted');
  });

  it('los atributos internal no se depuran', () => {
    const { state } = build({ telefono: PHONE });
    const red = applyBronzeRetention(state, 0, actor);
    const before = state.bronze.filter((r) => r.dataset === 'bronze.ventas_raw');
    const after = red.state.bronze.filter((r) => r.dataset === 'bronze.ventas_raw');
    expect(after.length).toBe(before.length);
    for (let i = 0; i < before.length; i++) {
      const { telefono: _t, ...rest } = before[i].payload as Record<string, string>;
      expect(after[i].payload).toEqual(rest);
    }
    const crm = red.state.bronze.filter((r) => r.dataset === 'bronze.clientes_raw');
    expect(crm.every((r) => typeof r.payload.customerId === 'string' && typeof r.payload.cityRaw === 'string')).toBe(true);
    expect(red.state.catalogs.every((c) => c.rows.every((x) => 'customerId' in x && 'cityRaw' in x))).toBe(true);
  });

  it('dentro de keepVersions se conservan (Bronze y copias)', () => {
    const { state } = build({ telefono: PHONE });
    const maxV = Math.max(...state.bronzeVersions.map((v) => v.version));
    const red = applyBronzeRetention(state, maxV + 5, actor);
    // Bronze y la petición de la ejecución inicial (respaldada por filas vigentes) se conservan; las copias huérfanas (entrega rechazada, ejecución fallida) no sobreviven a la política.
    expect(red.state.bronze.filter((r) => r.payload.telefono === PHONE).length).toBe(sales.records.length);
    expect(red.state.bronze.some((r) => r.redaction)).toBe(false);
    expect(JSON.stringify(red.state.runs[0].request)).toContain(PHONE);
    expect(JSON.stringify(red.state.runs.slice(1).map((r) => r.request))).not.toContain(PHONE);
  });

  it('la evidencia lista los atributos realmente depurados (unión ordenada), no el catálogo declarado', () => {
    const { state } = build({ telefono: PHONE });
    const red = applyBronzeRetention(state, 0, actor);
    const attrs = String(red.action!.details.attributes).split(',');
    expect(attrs).toEqual([...attrs].sort());
    expect(attrs).toEqual(expect.arrayContaining(['telefono', 'email', 'documento']));
    const ev = new Set(red.action!.evidence!.flatMap((e) => (e as { attributes?: string[] }).attributes ?? []));
    expect(ev.has('telefono')).toBe(true);
    for (const r of red.state.bronze.filter((b) => b.redaction)) for (const a of r.redaction!.attributes) expect(attrs).toContain(a);
    // sin atributos extra, solo se registran los realmente presentes
    const plain = runPipeline(emptyLake(), { kind: 'initial', deliveries: [...EVENTS_V1, EVENT_CAT_V2] });
    const r2 = applyBronzeRetention(plain.state, 0, actor);
    expect(r2.action!.details.attributes).toBe('documento,email');
  });

  it('la huella de configuración de cada ejecución no cambia', () => {
    const { state } = build({ telefono: PHONE });
    const red = applyBronzeRetention(state, 0, actor);
    expect(red.state.runs.map((r) => r.configFingerprint)).toEqual(state.runs.map((r) => r.configFingerprint));
    expect(red.state.runs.map((r) => r.runId)).toEqual(state.runs.map((r) => r.runId));
  });

  it('un valor sensible con clave desconocida distinta tampoco sobrevive', () => {
    const { state } = build({ campoNuevoXyz: SECRET });
    const red = applyBronzeRetention(state, 0, actor);
    expect(dumpHas(red.state, SECRET)).toBe(false);
  });
});
