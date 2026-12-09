/** Incremento E · capítulo 15: el escenario E15-governance usa el motor real y publica la gobernanza en metadata.gov. */
import { describe, expect, it } from 'vitest';
import { stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain';
const st = (r: Parameters<typeof stateAt>[0], n: number) => { const x = stateAt(r, n); if (x.status !== 'ok') throw new Error(x.reason); return x.state; };
import { buildE15, E15_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e15';
import { govModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-gov';

const run = (variantId: string, extra: Record<string, unknown> = {}) => buildE15({ profile: 'lakehouse', variantId, ...extra } as never);
const model = (variantId: string) => {
  const r = run(variantId);
  if (r.status !== 'ok') throw new Error(r.reason);
  return { r, m: govModel(st(r.run, r.run.steps.length))! };
};

describe('E15-governance', () => {
  it('es determinista y cada paso declara los campos obligatorios', () => {
    for (const v of Object.keys(E15_VARIANTS)) {
      const a = run(v), b = run(v);
      expect(a.status).toBe('ok');
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      if (a.status !== 'ok') continue;
      for (const s of a.run.steps) {
        expect(s.explanation.length).toBeGreaterThan(10);
        expect(s.limitation.length).toBeGreaterThan(10);
      }
    }
  });
  it('rechaza opciones inválidas con motivo y sin lanzar', () => {
    const bad = run('no-existe');
    expect(bad.status).toBe('rejected');
    expect(buildE15({ profile: 'lakehouse', variantId: 'roles-y-acceso', seed: -5 } as never).status).toBeDefined();
  });
  it('roles: el Analista accede a publicado, se le rechaza el bruto y la consulta por cliente', () => {
    const { m } = model('roles-y-acceso');
    expect(m.matrix['analyst']['published'].allowed).toBe(true);
    expect(m.matrix['analyst']['raw'].allowed).toBe(false);
    expect(m.matrix['platform-admin']['catalog'].allowed).toBe(true);
    const city = m.reads.find((r) => r.id === 'analyst-city')!;
    expect(city.allowed).toBe(true);
    expect(city.verdict).toBe('equivalent');
    // R2-06: Medellín y Cali tienen una sola venta (< k = 2): se suprimen y la supresión es visible.
    expect(city.rowsShown!.map((r) => r['sum(importe)'])).toEqual([175000]);
    expect(city.suppressed).toMatchObject({ groups: 2, minGroupSize: 2 });
    expect(city.suppressed!.reason).toMatch(/suprimieron 2 grupo/);
    const client = m.reads.find((r) => r.id === 'analyst-client')!;
    expect(client.allowed).toBe(false);
    expect(client.rowsShown).toBeNull();
    expect(m.auditSummary.denied).toBeGreaterThan(0);
    expect(m.auditSummary.total).toBe(m.audit.length);
  });
  it('clasificación: máscara de cliente para el Data Scientist, claro para el Engineer, agregado para el Analista', () => {
    const { m } = model('clasificacion-y-mascaras');
    const ds = m.reads.find((r) => r.id === 'scientist-detail')!;
    expect(ds.masked).toContain('cliente');
    expect(ds.rowsClear![0]['cliente']).toBe('C01');
    expect(ds.rowsShown![0]['cliente']).not.toBe('C01');
    expect(ds.rowsShown![0]['importe']).toBe(100000);
    const eng = m.reads.find((r) => r.id === 'engineer-detail')!;
    expect(eng.masked).toEqual([]);
    expect(eng.rowsShown![0]['cliente']).toBe('C01');
    const an = m.reads.find((r) => r.id === 'analyst-minimized')!;
    expect(an.rowsShown!.every((r) => !('cliente' in r))).toBe(true);
    expect(an.verdict).toBe('equivalent');
    expect(m.classification.find((c) => c.attribute === 'cliente')!.level).toMatch(/estring/i);
  });
  it('auditoría: los rechazos quedan en la bitácora y la retención cambia con el reloj', () => {
    const { m } = model('auditoria-y-retencion');
    expect(m.auditSummary.denied).toBe(m.audit.filter((a) => a.decision === 'denied').length);
    expect(m.auditSummary.denied).toBeGreaterThanOrEqual(3);
    expect(m.audit.every((a) => a.reason.length > 0)).toBe(true);
    expect(m.retention.length).toBe(2);
    expect(m.retention[0].affected.length).toBe(0);
    expect(m.retention[1].affected.length).toBeGreaterThan(0);
    expect(m.retention[1].objects.some((o) => !o.affected)).toBe(true);
  });
  it('decisión: ganan Warehouse, Lake, Lakehouse, híbrida y ninguna (no «el Lakehouse siempre gana»)', () => {
    const { m } = model('decision-arquitectonica');
    const w = Object.fromEntries(m.decisions.map((d) => [d.id, d.winner]));
    expect(w).toEqual({ 'W-BI': 'warehouse', 'W-ARCH': 'lake', 'W-MIX': 'lakehouse', 'W-HYB': 'hybrid', 'W-NONE': 'none' });
    expect(Object.keys(m.tally!).length).toBe(5);
    const none = m.decisions.find((d) => d.id === 'W-NONE')!;
    expect(none.options.every((o) => !o.feasible)).toBe(true);
  });
  it('I19: reproducir hacia atrás reconstruye el mismo estado', () => {
    const { r } = model('auditoria-y-retencion');
    const n = r.run.steps.length;
    const mid = JSON.stringify(st(r.run, Math.floor(n / 2)));
    st(r.run, n);
    expect(JSON.stringify(st(r.run, Math.floor(n / 2)))).toBe(mid);
  });
});
