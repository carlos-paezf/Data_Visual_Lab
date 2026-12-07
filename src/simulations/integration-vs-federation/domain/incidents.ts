import { totalsOf } from './summary';
import { baseCatalog, salesByCity, T007_EVENT } from './catalog';
import { DEFAULT_COST, run } from './execute';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from './planner';
import { authorize, type Principal } from './security';
import { IvfError, type Catalog, type Query, type RunContext, type RunResult, type Source } from './types';

/**
 * Dieciocho incidentes deterministas con efectos reales en el motor y políticas explícitas.
 * Reglas: un parcial nunca se presenta como completo; una fuente caída no es «cero filas»; el indicador siempre lleva
 * su estado de completitud.
 */

export type Policy = 'fallar' | 'reintentar' | 'version-anterior' | 'parcial' | 'excluir' | 'cancelar' | 'reprocesar';
export const POLICY_LABEL: Record<Policy, string> = {
  fallar: 'Fallar la consulta', reintentar: 'Reintentar', 'version-anterior': 'Usar una versión anterior autorizada',
  parcial: 'Resultado parcial identificado', excluir: 'Excluir la fuente por política', cancelar: 'Cancelar', reprocesar: 'Reprocesar',
};

export type Completeness = 'completo' | 'parcial' | 'versión anterior' | 'excluida por política' | 'fallido' | 'cancelado' | 'denegado';

export interface IncidentOutcome {
  incident: number;
  policy: Policy | null;
  completeness: Completeness;
  /** Rótulo del indicador empresarial: cifra + estado. */
  indicator: string;
  total: { transacciones: number; ventas: number } | null;
  retries: number;
  latencyMs: number;
  excluded: readonly string[];
  explanation: string;
  runs: readonly RunResult[];
  /** Instante (ms) de los datos servidos cuando se publica una versión anterior: el indicador lo declara. */
  asOfMs?: number;
}

export interface IncidentDef { id: number; title: string; description: string; policies: readonly Policy[]; defaultPolicy: Policy | null }

const q0 = () => salesByCity('left');
const totalOf = (r: RunResult) => totalsOf(r.result);
const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Milisegundos con un decimal y coma decimal, como en la interfaz (641,504 → «641,5»). */
const fmtMs = (n: number) => { const [i, d] = (Math.round(n * 10) / 10).toFixed(1).split('.'); return `${fmt(Number(i))}${d === '0' ? '' : `,${d}`}`; };
const ctxOf = (catalog: Catalog, over: Partial<RunContext> = {}): RunContext => ({ catalog, queryAt: 0, syncAt: 0, cost: DEFAULT_COST, ...over });
const fed = (catalog: Catalog, over: Partial<RunContext> = {}, q: Query = q0(), pd = NO_PUSHDOWN) => run(plan(catalog, q, { strategy: 'federation', pushdown: pd }), ctxOf(catalog, over));
const integ = (catalog: Catalog, syncAt: number, queryAt: number, q: Query = q0()) => run(plan(catalog, q, { strategy: 'integration', pushdown: NO_PUSHDOWN }), ctxOf(catalog, { syncAt, queryAt }));

/** Catálogo con una fuente modificada (cambio de esquema, tipo, duplicado…). */
function withSource(catalog: Catalog, id: string, f: (s: Source) => Source): Catalog {
  return { ...catalog, sources: catalog.sources.map((s) => (s.id === id ? f(s) : s)) };
}

function outcome(incident: number, policy: Policy | null, r: RunResult | null, completeness: Completeness, explanation: string, extra: Partial<IncidentOutcome> = {}): IncidentOutcome {
  const total = r && r.status !== 'failed' ? totalOf(r) : null;
  const tag: Record<Completeness, string> = {
    completo: 'completo', parcial: 'PARCIAL', 'versión anterior': 'versión anterior', 'excluida por política': 'con exclusión por política',
    fallido: 'sin dato', cancelado: 'cancelado', denegado: 'denegado',
  };
  // R2-07: una versión anterior lleva en el propio indicador el instante de sus datos (no solo en la explicación).
  const asOf = completeness === 'versión anterior' && extra.asOfMs !== undefined ? `, datos de t = ${fmt(extra.asOfMs / 1000)} s` : '';
  const indicator = total ? `${total.transacciones} transacciones · $${fmt(total.ventas)} (${tag[completeness]}${asOf})` : `Sin cifra (${tag[completeness]})`;
  return { incident, policy, completeness, total, retries: 0, latencyMs: r?.metrics.estimated.latencyMs ?? 0, excluded: r?.missing ?? [], explanation, runs: r ? [r] : [], ...extra, indicator };
}

/** Presupuesto de latencia del incidente 12. Con la tienda 20× más lenta la estimación lo supera, así que la política actúa (R2-01). */
export const LATENCY_BUDGET_MS = 500;

export const INCIDENTS: readonly IncidentDef[] = [
  { id: 1, title: 'Fuente indisponible', description: 'El ERP no responde.', policies: ['fallar', 'reintentar', 'version-anterior', 'parcial', 'excluir'], defaultPolicy: 'fallar' },
  { id: 2, title: 'Timeout', description: 'El CRM tarda más que el tiempo máximo de 200 ms.', policies: ['fallar', 'reintentar', 'cancelar'], defaultPolicy: 'fallar' },
  { id: 3, title: 'Conector sin capacidad de filtrado', description: 'El ERP deja de aceptar filtros: el filtro corre en el motor federado.', policies: [], defaultPolicy: null },
  { id: 4, title: 'Cambio de esquema', description: 'El ERP renombra «valor» a «importe».', policies: ['fallar', 'version-anterior', 'reprocesar'], defaultPolicy: 'fallar' },
  { id: 5, title: 'Columna ausente', description: 'El CRM deja de exponer «city».', policies: ['fallar', 'version-anterior'], defaultPolicy: 'fallar' },
  { id: 6, title: 'Tipo incompatible', description: 'El CRM devuelve la clave de cliente como número.', policies: ['fallar', 'reprocesar'], defaultPolicy: 'fallar' },
  { id: 7, title: 'Clave duplicada', description: 'El CRM tiene dos filas para C01.', policies: ['fallar', 'reprocesar'], defaultPolicy: 'fallar' },
  { id: 8, title: 'Registro sin correspondencia', description: 'T005 apunta a C99, que el CRM no conoce.', policies: [], defaultPolicy: null },
  { id: 9, title: 'Fuente desactualizada', description: 'El DWH se cargó en t = 0 s; T007 llegó en t = 60 s; se consulta en t = 120 s (máximo aceptado: 60 s).', policies: ['fallar', 'version-anterior', 'reprocesar'], defaultPolicy: 'version-anterior' },
  { id: 10, title: 'Réplica atrasada', description: 'La tienda se lee de una réplica con 90 s de retraso.', policies: ['fallar', 'version-anterior', 'reintentar'], defaultPolicy: 'reintentar' },
  { id: 11, title: 'Caché expirada', description: 'El resultado se guardó en t = 0 s con TTL de 30 s; se consulta en t = 120 s.', policies: ['fallar', 'version-anterior', 'reprocesar'], defaultPolicy: 'reprocesar' },
  { id: 12, title: 'Aumento de latencia', description: `La tienda responde 20 veces más lento (presupuesto de la consulta: ${LATENCY_BUDGET_MS} ms).`, policies: ['cancelar', 'fallar'], defaultPolicy: 'cancelar' },
  { id: 13, title: 'Reducción de ancho de banda', description: 'La red pasa de 100 MB/s a 0,01 MB/s.', policies: [], defaultPolicy: null },
  { id: 14, title: 'Fallo de sincronización', description: 'La carga de t = 180 s falla; el DWH conserva la de t = 0 s.', policies: ['fallar', 'version-anterior', 'reprocesar'], defaultPolicy: 'version-anterior' },
  { id: 15, title: 'Revocación de permisos', description: 'Se revoca el acceso del analista en t = 100 s; consulta en t = 120 s.', policies: ['fallar'], defaultPolicy: 'fallar' },
  { id: 16, title: 'Actualización durante la consulta', description: 'T007 llega en t = 60 s mientras la consulta lee la tienda en t = 70 s y el ERP y el CRM en t = 50 s.', policies: ['version-anterior', 'reintentar', 'fallar'], defaultPolicy: 'version-anterior' },
  { id: 17, title: 'Reintento', description: 'El ERP falla en el primer intento y responde en el segundo.', policies: ['reintentar', 'fallar'], defaultPolicy: 'reintentar' },
  { id: 18, title: 'Fallo de publicación de una materialización', description: 'La carga de t = 180 s se calcula pero no se publica; sigue publicada la de t = 0 s.', policies: ['fallar', 'version-anterior', 'reprocesar'], defaultPolicy: 'version-anterior' },
];

export const incidentById = (id: number): IncidentDef => {
  const d = INCIDENTS.find((x) => x.id === id);
  if (!d) throw new IvfError('unknown-incident', `Incidente desconocido: ${id}`);
  return d;
};

const ANALYST: Principal = { id: 'u-analista', role: 'analista', name: 'Analista comercial' };
const BACKOFF_MS = 100;
const MAX_ATTEMPTS = 3;

export function runIncident(id: number, requested?: Policy): IncidentOutcome {
  const def = incidentById(id);
  const policy: Policy | null = requested && def.policies.includes(requested) ? requested : def.defaultPolicy;
  const base = baseCatalog();
  const fresh = baseCatalog([T007_EVENT]);
  const tryAll = (attempt: (n: number) => RunResult): { r: RunResult; retries: number; latency: number } => {
    let latency = 0;
    for (let n = 1; ; n++) {
      const r = attempt(n);
      // Un intento fallido consume el tiempo hasta detectar el fallo, más la espera antes de reintentar.
      latency += r.status === 'failed' ? Math.max(0, ...r.steps.map((s) => s.end)) : r.metrics.estimated.latencyMs;
      if (r.status !== 'failed' || n === MAX_ATTEMPTS) return { r, retries: n - 1, latency };
      latency += BACKOFF_MS;
    }
  };

  switch (id) {
    case 1: {
      const down = new Set(['erp']);
      if (policy === 'parcial' || policy === 'excluir') {
        const r = fed(base, { unavailable: down, onUnavailable: 'partial' });
        return policy === 'parcial'
          ? outcome(id, policy, r, 'parcial', 'Falta el ERP: el indicador lleva la marca PARCIAL y la lista de fuentes ausentes. No son cero ventas del ERP: son desconocidas.')
          : outcome(id, policy, r, 'excluida por política', 'Una política definida de antemano permite publicar sin el ERP; la exclusión se declara en el indicador.');
      }
      // R2-07: con T007 en la tienda (t = 60 s), la copia de t = 0 s es de verdad anterior a lo vigente.
      if (policy === 'version-anterior') return outcome(id, policy, integ(fresh, 0, 120_000), 'versión anterior', 'Se sirve la última copia autorizada del DWH (t = 0 s), con su fecha: no incluye T007.', { asOfMs: 0 });
      if (policy === 'reintentar') {
        const { r, retries, latency } = tryAll(() => fed(base, { unavailable: down }));
        return outcome(id, policy, r, 'fallido', `Tras ${MAX_ATTEMPTS} intentos el ERP sigue sin responder: la consulta falla.`, { retries, latencyMs: latency });
      }
      return outcome(id, policy, fed(base, { unavailable: down }), 'fallido', 'La consulta falla y lo dice: sin el ERP el total sería incorrecto.');
    }
    case 2: {
      const slow = { latencyFactor: { crm: 50 }, timeoutMs: 200 };
      if (policy === 'reintentar') {
        const { r, retries, latency } = tryAll((n) => fed(base, n === 1 ? slow : { timeoutMs: 200 }));
        return outcome(id, policy, r, r.status === 'complete' ? 'completo' : 'fallido', 'El segundo intento responde a tiempo: resultado completo, con el reintento contabilizado.', { retries, latencyMs: latency });
      }
      const r = fed(base, slow);
      if (policy === 'cancelar') return outcome(id, policy, null, 'cancelado', 'La consulta se cancela al vencer el plazo; no se publica ninguna cifra.', { excluded: ['crm'], runs: [r], latencyMs: 200 });
      return outcome(id, policy, r, 'fallido', 'Timeout: el CRM no respondió en 200 ms. No equivale a cero clientes.');
    }
    case 3: {
      const noFilter = withSource(base, 'erp', (s) => ({ ...s, capabilities: { ...s.capabilities, predicate: false } }));
      const q: Query = { ...q0(), filter: { column: 'amount', op: '>=', value: 55_000 } };
      const before = fed(base, {}, q, FULL_PUSHDOWN);
      const r = fed(noFilter, {}, q, FULL_PUSHDOWN);
      return outcome(id, null, r, 'completo', `Mismo resultado; el filtro del ERP corre en el motor federado y se transfieren ${fmt(r.metrics.observed.queryBytes)} B en lugar de ${fmt(before.metrics.observed.queryBytes)} B.`, { runs: [before, r] });
    }
    case 4: {
      const renamed = withSource(base, 'erp', (s) => ({ ...s, tables: s.tables.map((t) => ({ ...t, columns: t.columns.map((c) => (c.name === 'valor' ? { ...c, name: 'importe' } : c)), rows: t.rows.map(({ valor, ...rest }) => ({ ...rest, importe: valor })) })) }));
      if (policy === 'version-anterior') return outcome(id, policy, integ(base, 0, 120_000), 'versión anterior', 'Se sirve la copia del DWH cargada antes del cambio de esquema.', { asOfMs: 0 });
      if (policy === 'reprocesar') {
        const q: Query = { ...q0(), facts: q0().facts.map((f) => (f.source === 'erp' ? { ...f, map: { ...f.map, amount: 'importe' } } : f)) };
        return outcome(id, policy, fed(renamed, {}, q), 'completo', 'Se actualiza el adaptador (amount ← importe) y se reprocesa.');
      }
      return failWith(id, policy, () => fed(renamed), 'El plan no se puede construir: el ERP ya no tiene «valor». Fallar es mejor que sumar ceros.');
    }
    case 5: {
      const noCity = withSource(base, 'crm', (s) => ({ ...s, tables: s.tables.map((t) => ({ ...t, columns: t.columns.filter((c) => c.name !== 'city'), rows: t.rows.map(({ city: _c, ...rest }) => rest) })) }));
      if (policy === 'version-anterior') return outcome(id, policy, integ(base, 0, 120_000), 'versión anterior', 'Se sirve la copia del DWH que aún tiene la ciudad.', { asOfMs: 0 });
      return failWith(id, policy, () => fed(noCity), 'Sin «city» no se puede agrupar por ciudad: la consulta falla en lugar de agrupar todo como «sin correspondencia».');
    }
    case 6: {
      const numeric = withSource(base, 'crm', (s) => ({ ...s, tables: s.tables.map((t) => ({ ...t, columns: t.columns.map((c) => (c.name === 'customer_id' ? { ...c, type: 'number' as const } : c)), rows: t.rows.map((r) => ({ ...r, customer_id: Number(String(r.customer_id).slice(1)) })) })) }));
      if (policy === 'reprocesar') return outcome(id, policy, fed(base), 'completo', 'El adaptador convierte explícitamente 1 → «C01» y se reprocesa: la conversión queda documentada, no implícita.');
      return failWith(id, policy, () => fed(numeric), 'Tipos incompatibles en la clave del join (texto frente a número): no se convierten en silencio.');
    }
    case 7: {
      const dup = withSource(base, 'crm', (s) => ({ ...s, tables: s.tables.map((t) => ({ ...t, rows: [...t.rows, { customer_id: 'C01', city: 'Bogotá', name: 'Ana Rojas (duplicado)', email: 'ana2@ejemplo.test' }] })) }));
      const inflated = fed(dup);
      const crm = dup.sources.find((s) => s.id === 'crm')!.tables[0];
      const seen = new Map<string, number>();
      for (const r of crm.rows) seen.set(String(r[crm.key]), (seen.get(String(r[crm.key])) ?? 0) + 1);
      const dups = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
      if (policy === 'reprocesar') {
        const kept = new Set<string>();
        const dedup = withSource(dup, 'crm', (s) => ({ ...s, tables: s.tables.map((t) => ({ ...t, rows: t.rows.filter((r) => !kept.has(String(r[t.key])) && !!kept.add(String(r[t.key]))) })) }));
        const r = fed(dedup);
        return outcome(id, policy, r, 'completo', `Se deduplica el CRM por clave (${dups.join(', ')}: se conserva el primer registro) y se reprocesa.`, { runs: [inflated, r] });
      }
      return outcome(id, policy, null, 'fallido', `La validación previa detecta claves duplicadas en el CRM (${dups.join(', ')}). Sin ella, Bogotá pasaría a 4 transacciones / 350.000 y el total a ${totalOf(inflated).transacciones} / ${fmt(totalOf(inflated).ventas)}.`, { runs: [inflated] });
    }
    case 8: {
      const left = fed(base);
      const inner = fed(base, {}, salesByCity('inner'));
      return outcome(id, null, left, 'completo', 'LEFT JOIN conserva T005 como «Sin correspondencia» (80.000); INNER JOIN la descarta (5 / 320.000). No es un error de ejecución: son preguntas distintas.', { runs: [left, inner] });
    }
    case 9: {
      const old = integ(fresh, 0, 120_000);
      if (policy === 'reprocesar') return outcome(id, policy, integ(fresh, 120_000, 130_000), 'completo', 'Se vuelve a sincronizar en t = 120 s: la copia incluye T007.');
      if (policy === 'fallar') return outcome(id, policy, null, 'fallido', 'La copia tiene 120 s y el máximo aceptado es 60 s: no se publica.', { runs: [old] });
      return outcome(id, policy, old, 'versión anterior', 'Se publica la copia de t = 0 s, rotulada con su antigüedad (120 s): no incluye T007.', { asOfMs: 0 });
    }
    case 10: {
      const replica = fed(fresh, { queryAt: 120_000, readAt: { ecommerce: 30_000 } });
      if (policy === 'reintentar') {
        const primary = fed(fresh, { queryAt: 120_000 });
        // R2-08: la latencia suma el intento sobre la réplica, la espera y el segundo intento.
        return outcome(id, policy, primary, 'completo', `Se redirige la lectura a la fuente primaria: incluye T007. La latencia suma ambos intentos y ${BACKOFF_MS} ms de espera.`, { retries: 1, runs: [replica, primary], latencyMs: replica.metrics.estimated.latencyMs + BACKOFF_MS + primary.metrics.estimated.latencyMs });
      }
      if (policy === 'fallar') return outcome(id, policy, null, 'fallido', 'El retraso de la réplica (90 s) supera el máximo aceptado (60 s).', { runs: [replica] });
      return outcome(id, policy, replica, 'versión anterior', 'Se acepta la réplica, rotulada con su retraso de 90 s: no incluye T007.', { asOfMs: 30_000 });
    }
    case 11: {
      const stored = fed(fresh, { queryAt: 0 });
      if (policy === 'version-anterior') return outcome(id, policy, stored, 'versión anterior', 'Se sirve la entrada expirada, rotulada como tal (guardada en t = 0 s): no incluye T007.', { asOfMs: 0 });
      if (policy === 'fallar') return outcome(id, policy, null, 'fallido', 'La entrada expiró y la política no permite recalcular.', { runs: [stored] });
      return outcome(id, policy, fed(fresh, { queryAt: 120_000 }), 'completo', 'La entrada expiró (TTL 30 s): se recalcula en origen y se vuelve a guardar.');
    }
    case 12: {
      const r = fed(base, { latencyFactor: { ecommerce: 20 } });
      // «Supera» es estrictamente mayor, como el timeout del ejecutor: una estimación igual al presupuesto se completa.
      // `runs` conserva la ejecución que se habría completado, solo para inspeccionar el plan y la latencia: la cifra
      // publicada es `total`, que aquí es null.
      if (r.metrics.estimated.latencyMs > LATENCY_BUDGET_MS && (policy === 'cancelar' || policy === 'fallar')) {
        const why = `La latencia estimada (${fmtMs(r.metrics.estimated.latencyMs)} ms) supera el presupuesto de ${LATENCY_BUDGET_MS} ms`;
        return outcome(id, policy, null, policy === 'cancelar' ? 'cancelado' : 'fallido', policy === 'cancelar'
          ? `${why}: la consulta se cancela al agotarlo y no se publica cifra.`
          : `${why}: al agotarlo la consulta termina con error (no se espera a que acabe) y no se publica cifra.`, { runs: [r], latencyMs: LATENCY_BUDGET_MS });
      }
      return outcome(id, policy, r, 'completo', `Mismo resultado, más lento: ${fmtMs(r.metrics.estimated.latencyMs)} ms frente a ${fmtMs(fed(base).metrics.estimated.latencyMs)} ms.`);
    }
    case 13: {
      const slowNet = fed(base, { cost: { ...DEFAULT_COST, bytesPerMs: 10 } });
      const pushed = run(plan(base, q0(), { strategy: 'federation', pushdown: FULL_PUSHDOWN }), ctxOf(base, { cost: { ...DEFAULT_COST, bytesPerMs: 10 } }));
      return outcome(id, null, slowNet, 'completo', `Mismo resultado. Con poco ancho de banda la delegación pesa más: ${slowNet.metrics.estimated.latencyMs} ms sin delegar frente a ${pushed.metrics.estimated.latencyMs} ms delegando.`, { runs: [slowNet, pushed] });
    }
    case 14: case 18: {
      const kept = integ(fresh, 0, 200_000);
      const what = id === 14 ? 'La sincronización de t = 180 s falló' : 'La materialización de t = 180 s no se publicó';
      if (policy === 'reprocesar') return outcome(id, policy, integ(fresh, 240_000, 250_000), 'completo', `${what}; se reprocesa en t = 240 s y se publica: incluye T007.`);
      if (policy === 'fallar') return outcome(id, policy, null, 'fallido', `${what}: no se publica ninguna cifra.`, { runs: [kept] });
      return outcome(id, policy, kept, 'versión anterior', `${what}: sigue publicada la versión de t = 0 s, rotulada como anterior.`, { asOfMs: 0 });
    }
    case 15: {
      const revoked: Principal = { ...ANALYST, revokedAt: 100_000 };
      const d = authorize(revoked, { kind: 'aggregate', query: q0() }, 120_000);
      return outcome(id, 'fallar', null, 'denegado', `${d.reasons.join(' ')} Ninguna copia (caché, DWH, materialización) se le sirve.`);
    }
    case 16: {
      const mixed = fed(fresh, { queryAt: 70_000, readAt: { ecommerce: 70_000, erp: 50_000, crm: 50_000 } });
      if (policy === 'reintentar') {
        const again = fed(fresh, { queryAt: 70_000 });
        return outcome(id, policy, again, 'completo', `Se repite la consulta con lecturas coordinadas en t = 70 s: incluye T007. La latencia suma ambos intentos y ${BACKOFF_MS} ms de espera.`, { retries: 1, runs: [mixed, again], latencyMs: mixed.metrics.estimated.latencyMs + BACKOFF_MS + again.metrics.estimated.latencyMs });
      }
      if (policy === 'fallar') return outcome(id, policy, null, 'fallido', 'Las versiones leídas no forman una instantánea consistente: se rechaza.', { runs: [mixed] });
      return outcome(id, policy, fed(fresh, { queryAt: 50_000 }), 'versión anterior', 'Se sirve la instantánea consistente del inicio de la consulta (t = 50 s): sin T007, pero coherente.', { runs: [mixed, fed(fresh, { queryAt: 50_000 })], asOfMs: 50_000 });
    }
    case 17: {
      if (policy === 'fallar') return outcome(id, policy, fed(base, { unavailable: new Set(['erp']) }), 'fallido', 'Sin reintentos, el fallo transitorio del ERP hace fallar la consulta.');
      const { r, retries, latency } = tryAll((n) => fed(base, n === 1 ? { unavailable: new Set(['erp']) } : {}));
      return outcome(id, policy, r, 'completo', `El segundo intento responde: resultado completo; ${retries} reintento, ${BACKOFF_MS} ms de espera incluidos en la latencia.`, { retries, latencyMs: latency });
    }
    default:
      throw new IvfError('unknown-incident', `Incidente desconocido: ${id}`);
  }
}

function failWith(id: number, policy: Policy | null, attempt: () => RunResult, explanation: string): IncidentOutcome {
  try {
    const r = attempt();
    return outcome(id, policy, r, r.status === 'complete' ? 'completo' : 'fallido', explanation);
  } catch (e) {
    const msg = e instanceof IvfError ? e.message : String(e);
    return outcome(id, policy, null, 'fallido', `${explanation} (${msg})`);
  }
}
