import type { JoinOutcome } from '../domain/joins';
import type { LabRun } from '../domain/pushdownLab';
import type { RunResult } from '../domain/types';
import type { MaterializationEvent } from '../domain/cache';
import { totalsOf } from '../domain/summary';
import { aggregateRows, capabilityRows, delegableOf, physicalSummary, reductionPct, type CapabilityRow, type TransferRow } from '../state/explore';
import { CACHE_POLICIES, MATERIALIZATIONS, type AvailParams, type AvailRun, type CostComparison, type CostRequest, type CostSweepRow, type FreshnessPair, type SemanticComparison } from '../state/operate';
import type { CacheSimulation } from '../domain/cache';
import { bestFor, HYBRID_CRITERIA, LAB_VARIANT_LABEL, type HybridCriterion, type HybridOption, type LabExecution, type LineageResult, type OptimizationRow, type SecurityResult } from '../state/govern';
import { fmt, fmtMoney as money, fmtMs, joinStrategyLabel, plural, spanishStrategies, systemLabel } from './format';

/**
 * Textos de conclusión de los exploradores de los capítulos 2 y 5 a 8. Se calculan con cifras del dominio y son los que
 * el candado de evaluación oculta (claves `text:*`): los componentes y las pruebas usan estas mismas funciones.
 */

const names = (rows: readonly CapabilityRow[]): string => (rows.length ? rows.map((r) => r.name).join(', ') : 'ninguna');

/** Capítulo 2: qué puede delegar cada conector. */
export function delegableNote(): string {
  const rows = capabilityRows();
  const only = (f: (r: CapabilityRow) => boolean) => names(rows.filter(f));
  const eq = rows.filter((r) => r.predicate && r.ops.length === 1);
  return `Aceptan filtro: ${only((r) => r.predicate)}${eq.length ? ` (${names(eq)} solo con «${eq[0].ops[0]}»)` : ''}. Proyección: ${only((r) => r.projection)}. Agregación: ${only((r) => r.aggregation)}. Join en origen: ${only((r) => r.join)}. `
    + `Lo que un conector no declara se hace en el motor federado, después de transferir los datos.`;
}

export const delegableLines = (): string[] => capabilityRows().map((r) => `${r.name}: ${delegableOf(r).join(', ') || 'nada'}`);

/** Capítulo 5: cómo se reparte el plan físico entre fuentes y motor. */
export function physicalNote(run: RunResult): string {
  const s = physicalSummary(run);
  return `El plan físico tiene ${s.total} operadores: ${s.atSource} corren en las fuentes (${s.pushed} delegados), ${s.atEngine} en el motor federado y ${s.network} son transferencias por la red. `
    + `El plan lógico es el mismo con o sin delegación; solo cambia dónde corre cada operador.`;
}

/** Capítulo 6: efecto del filtro delegado en las filas y los bytes. */
export function predicateNote(rows: readonly TransferRow[], lab: LabRun): string {
  const facts = rows.filter((r) => r.pushed.length > 0 || r.plainRows !== r.rows);
  const plainRows = rows.reduce((a, r) => a + r.plainRows, 0);
  const nowRows = rows.reduce((a, r) => a + r.rows, 0);
  const plainBytes = rows.reduce((a, r) => a + r.plainBytes, 0);
  const nowBytes = rows.reduce((a, r) => a + r.bytes, 0);
  return `${facts.length ? `Con el filtro delegado cruzan ${plural(nowRows, 'fila', 'filas')} y ${fmt(nowBytes)} B en lugar de ${plural(plainRows, 'fila', 'filas')} y ${fmt(plainBytes)} B (${Math.abs(reductionPct(plainBytes, nowBytes))} % ${nowBytes <= plainBytes ? 'menos' : 'más'}).` : 'En esta variante no se delega ningún filtro: todas las filas cruzan la red.'} `
    + `En el laboratorio (${lab.accepted.selectivityPct} % de selectividad) delegar deja ${plural(lab.variants[1].transferred, 'fila', 'filas')} de ${fmt(lab.accepted.records)}. ${lab.insight}`;
}

/** Capítulo 7: qué agregados se delegan y por qué. */
export function aggregationNote(): string {
  const rows = aggregateRows();
  const yes = rows.filter((r) => r.delegated).map((r) => r.fn.toUpperCase());
  const no = rows.filter((r) => !r.delegated).map((r) => r.fn.toUpperCase());
  return `Se delegan como parciales: ${yes.join(', ')} (AVG se calcula como SUM/COUNT de los parciales). No se delegan: ${no.join(', ')}, porque sumar parciales contaría dos veces. `
    + `Además, un conector que no agrega (como el ERP) recibe la agregación parcial en el motor federado.`;
}

/** Capítulo 8: lectura del join elegido. */
export function joinsNote(o: JoinOutcome): string {
  const s = o.stats;
  const card = s.cardinality === 'none' ? 'sin claves en común' : `cardinalidad ${s.cardinality}`;
  return `Estrategia aplicada: «${joinStrategyLabel(o.used)}». `
    + `El join corre en ${systemLabel(o.joinSystem)} y entrega ${plural(s.resultRows, 'fila', 'filas')} de ${plural(s.leftRows, 'fila izquierda', 'filas izquierdas')} (${card}; factor de multiplicación ${String(Math.round(s.fanOut * 100) / 100).replace('.', ',')}). `
    + `${s.nullKeysLeft + s.nullKeysRight > 0 ? 'Las claves nulas no emparejan nunca. ' : ''}${s.duplicateKeysRight > 0 ? 'Hay claves repetidas en la derecha: el join multiplica sus filas. ' : ''}${spanishStrategies(o.notes.join(' '))}`;
}

const signed = (n: number): string => `${n < 0 ? '−' : '+'}${fmt(Math.abs(n))}`;

/** Capítulo 6, variante semántica: por qué el filtro no se delegó o por qué el resultado difiere de la referencia. */
export function semanticNote(c: SemanticComparison): string {
  const odd = c.rows.filter((r) => r.state !== 'coincide');
  const head = c.unsafe
    ? `Delegación insegura (configuración que ignora la semántica, solo para mostrar el error): el CRM compara «${c.crmCollation}» y el filtro se aplicó en origen.`
    : `El CRM compara «${c.crmCollation}» y el motor compara en binario: el planificador no delega el filtro de texto y lo aplica en el motor.`;
  const tail = c.matches
    ? `El resultado coincide con la referencia independiente: ${plural(c.total.transacciones, 'transacción', 'transacciones')} por ${fmt(c.total.ventas)}.`
    : `El resultado NO coincide con la referencia (${plural(c.total.transacciones, 'transacción', 'transacciones')} por ${fmt(c.total.ventas)} frente a ${c.refTotal.transacciones} por ${fmt(c.refTotal.ventas)}): ${odd.map((r) => `grupo «${r.city}» (${r.state})`).join(', ')}.`;
  return `${head} ${tail}`;
}

/** Capítulo 9: por qué dos rutas dan cifras distintas en un instante. */
export function freshnessNote(p: FreshnessPair): string {
  const i = p.integration.report.total;
  const f = p.federation.report.total;
  const stale = [
    p.staleIntegration.length ? `la integración usa versiones anteriores a las vigentes en ${p.staleIntegration.join(', ')}` : '',
    p.staleFederation.length ? `la federación usa versiones anteriores a las vigentes en ${p.staleFederation.join(', ')}` : '',
  ].filter(Boolean);
  const head = `Con los mismos cambios y la misma consulta, la integración entrega ${plural(i.transacciones, 'transacción', 'transacciones')} por ${fmt(i.ventas)} y la federación ${plural(f.transacciones, 'transacción', 'transacciones')} por ${fmt(f.ventas)}.`;
  const why = p.differ
    ? ` La diferencia (${signed(p.diff.transacciones)} transacciones, ${signed(p.diff.ventas)}) se explica por las versiones leídas${stale.length ? `: ${stale.join('; ')}` : ''}, no por un defecto del motor.`
    : ' Coinciden: las dos rutas leen las mismas versiones.';
  return `${head}${why} ${p.integration.variant === p.variant ? p.integration.report.note : p.federation.report.note}`;
}

/** Capítulo 10: aciertos, expiraciones y datos viejos servidos, más la materialización elegida. */
export function cacheNote(sim: CacheSimulation, policy: string, ttl: number, mat: readonly MaterializationEvent[], mode: string): string {
  const label = CACHE_POLICIES.find((x) => x.id === policy)?.label ?? policy;
  const matLabel = MATERIALIZATIONS.find((x) => x.id === mode)?.label.toLowerCase() ?? mode;
  const staleMat = mat.filter((m) => m.stale).length;
  return `Con «${label}»${policy === 'none' ? '' : ` y TTL de ${ttl} s`}: ${plural(sim.hits, 'acierto', 'aciertos')}, ${plural(sim.misses, 'consulta a las fuentes', 'consultas a las fuentes')}, ${plural(sim.denied, 'denegada', 'denegadas')} y ${plural(sim.staleServed, 'respuesta con datos viejos', 'respuestas con datos viejos')}. `
    + `La clave incluye el contexto de autorización: lo guardado para un rol no se sirve a otro ni a quien perdió el acceso. `
    + `Materialización ${matLabel}: ${plural(staleMat, 'consulta', 'consultas')} de ${mat.length} sirven datos anteriores a los vigentes.`;
}

/** Capítulo 11: costo de cada ruta y número de consultas a partir del cual cambia el orden. */
export function costsNote(a: CostRequest, c: CostComparison, sweep: readonly CostSweepRow[]): string {
  const cheaper = c.integration.total === c.federation.total ? 'cuestan lo mismo' : `cuesta menos la ${c.integration.total < c.federation.total ? 'integración' : 'federación'}`;
  const over = sweep.find((s) => s.federation > s.integration);
  const first = sweep[0];
  const order = first.federation <= first.integration ? (over ? `la federación cuesta más que la integración desde ${fmt(over.queries)} consultas` : 'la federación no supera a la integración en ese rango') : 'la federación ya cuesta más con una sola consulta';
  return `Con ${fmt(a.queries)} consultas, ${fmt(a.syncs)} sincronizaciones y ${fmt(a.hours)} h: integración ${money(c.integration.total)} y federación ${money(c.federation.total)} unidades ilustrativas (${cheaper}). `
    + `En la secuencia de ${sweep.map((s) => fmt(s.queries)).join(', ')} consultas, ${order}. Los volúmenes son observados; los precios, supuestos.`;
}

/** Capítulo 12: qué entregó la consulta con la caída elegida. */
export function availabilityNote(a: AvailRun, p: AvailParams): string {
  const r = a.run;
  const missing = r.missing.join(', ');
  if (r.status === 'failed') {
    return `La consulta falló${missing ? `: no respondió ${missing}` : ''} y no entrega cifra. Un fallo no es «cero filas»: el dato es desconocido. `
      + (p.policy === 'partial' && missing ? 'Aun con política parcial no hay resultado posible: esa fuente es necesaria para calcular el resultado.' : 'Fallar es mejor que publicar un total incorrecto.');
  }
  if (r.status === 'partial') {
    const t = totalsOf(r.result);
    const ref = totalsOf(a.reference.result);
    return `Resultado PARCIAL: faltan ${missing} (${a.answered.length} de ${a.needed.length} fuentes respondieron). Entrega ${plural(t.transacciones, 'transacción', 'transacciones')} por ${fmt(t.ventas)}; sin el fallo serían ${ref.transacciones} por ${fmt(ref.ventas)} (${Math.round((t.transacciones / Math.max(1, ref.transacciones)) * 100)} % de las transacciones). Lo que falta es desconocido, no cero.`;
  }
  return `Resultado completo: respondieron las ${a.needed.length} fuentes. Latencia estimada ${fmtMs(r.metrics.estimated.latencyMs)} ms frente a ${fmtMs(a.reference.metrics.estimated.latencyMs)} ms sin lentitud.`;
}

/** Capítulo 13: lo que la política decidió para el rol y la solicitud elegidos, y si una optimización la cambia. */
export function securityNote(roleName: string, res: SecurityResult, optimizations: readonly OptimizationRow[]): string {
  const d = res.outcome.decision;
  if (!d.allowed) return `Solicitud denegada a ${roleName}: ${d.reasons.join(' ')} La denegación queda registrada en la auditoría y no se devuelve ninguna fila.`;
  const parts: string[] = [];
  if (res.effectiveFilter) parts.push(`la política añadió el filtro ${res.effectiveFilter} y ${res.effectiveJoin} JOIN, antes de planificar`);
  if (d.masked.length) parts.push(`se enmascararon ${d.masked.join(' y ')} antes de salir de la frontera`);
  if (!parts.length) parts.push('la política no cambió la consulta');
  const same = optimizations.filter((o) => o.result.total && res.total && o.result.total.transacciones === res.total.transacciones && o.result.total.ventas === res.total.ventas).length;
  const tail = res.total
    ? ` Con las ${optimizations.length} rutas (copia, federación sin delegación, con filtro delegado y con delegación completa), ${same === optimizations.length ? 'todas entregan la misma cifra: ninguna optimización salta el permiso' : `${same} entregan la misma cifra y las demás difieren: hay que revisar qué optimización cambia lo que se entrega`}.`
    : '';
  return `Autorizada para ${roleName}: ${parts.join('; ')}.${tail}`;
}

/** Capítulo 14: lo que dice el linaje de la cifra elegida. */
export function lineageNote(l: LineageResult, column: string, scenario: string): string {
  const x = l.lineage;
  if (!x.value) return `El grupo «${String(x.group)}» no aparece en el resultado de esta ejecución.`;
  const cell = column === 'ventas' ? fmt(Number(x.value.ventas)) : fmt(Number(x.value.transacciones));
  const keys = x.provenance.map((c) => c.key).join(', ');
  const tables = [...new Set(x.versions.map((v) => `${v.table} v${v.version}`))].join(', ');
  return `La cifra ${cell} (${column}) del grupo «${String(x.group)}» sale de ${plural(x.provenance.length, 'registro', 'registros')} de origen (${keys || 'ninguno'}) y se lee de ${tables || 'ninguna tabla'}. `
    + (x.reconstructs ? 'La suma y el conteo de las contribuciones reconstruyen la celda exacta. ' : 'Las contribuciones NO reconstruyen la celda: hay una inconsistencia que investigar. ')
    + (scenario === 'cambio' ? 'Las versiones son las que se leyeron en la ejecución, no las vigentes hoy: por eso la ruta que leyó antes del cambio conserva la versión anterior.' : 'El linaje se reconstruye desde las versiones registradas, no desde el estado actual de las fuentes.');
}

/** Capítulo 15: la opción con la mejor cifra según el criterio, sin decir cuál es mejor en general. */
export function hybridNote(criterion: HybridCriterion, options: readonly HybridOption[]): string {
  const crit = HYBRID_CRITERIA.find((c) => c.id === criterion) ?? HYBRID_CRITERIA[0];
  const best = bestFor(criterion, options).map((id) => options.find((o) => o.id === id)?.label ?? id);
  const none = options.filter((o) => (criterion === 'cost' ? o.cost === null : criterion === 'latency' ? o.latencyMs === null || o.loadLatencyMs !== null : false)).length;
  return `Con el criterio «${crit.label}» (${crit.rule}) la cifra mejor es la de: ${best.join(', ') || 'ninguna opción'}. Con otro criterio la opción cambia: no hay una combinación mejor en general. `
    + (none ? `Para este criterio ${plural(none, 'opción queda', 'opciones quedan')} fuera de la comparación (sin cifra o con la carga aparte) y se muestran con «—» o por separado.` : 'Todas las opciones tienen cifra para este criterio.')
    + ' La disponibilidad con una fuente caída no se compara: cada fila se probó con otro incidente y otra política.';
}

/** Capítulo 16: la predicción frente al resultado del motor. */
export function labNote(e: LabExecution, predictedRows: number, predictedBest: string): string {
  const actual = e.predicateTransferred;
  const diff = predictedRows - actual;
  const rowsText = diff === 0 ? `Acertó las filas transferidas con el filtro delegado (${fmt(actual)}).` : `Predijo ${fmt(predictedRows)} filas transferidas con el filtro delegado y el motor transfirió ${fmt(actual)} (${diff > 0 ? '+' : ''}${fmt(diff)}).`;
  // Un empate en bytes mínimos tiene varios ganadores: acierta quien nombre cualquiera de ellos.
  const min = Math.min(...e.lab.variants.map((v) => v.bytes));
  const winners = e.lab.variants.filter((v) => v.bytes === min).map((v) => v.id);
  const names = winners.map((id) => `«${LAB_VARIANT_LABEL[id]}»`).join(' y ');
  const bestText = winners.includes(predictedBest as typeof winners[number])
    ? `Acertó la variante con menos bytes: ${names}${winners.length > 1 ? ' (empatan)' : ''}.`
    : `Predijo «${LAB_VARIANT_LABEL[predictedBest as keyof typeof LAB_VARIANT_LABEL] ?? predictedBest}» y la de menos bytes ${winners.length > 1 ? 'fueron' : 'fue'} ${names}.`;
  return `${rowsText} ${bestText} Con los mismos parámetros y la misma semilla el resultado se repite.`;
}
