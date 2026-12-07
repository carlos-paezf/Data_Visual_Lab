import { totalsOf } from '../domain/summary';
import type { RunResult } from '../domain/types';
import {
  availabilityRun, cacheFor, CACHE_REQUESTS, costsFor, costSweep, DEFAULT_AVAIL, DEFAULT_COST_REQUEST, freshnessPair, incidentFor, materializationFor,
  MATERIALIZATIONS, routeMetrics, sanitizeCosts, semanticFor, type AvailParams, type FreshnessRoute,
} from '../state/operate';
import { runFor } from '../state/scenario';
import { fmt, fmtMoney, fmtMs, plural } from './format';
import type { IvfQuestion } from './questions';

/**
 * Preguntas de la variante semántica del capítulo 6 y de los capítulos 9 a 12. Cada respuesta se compone con cifras que
 * calcula el dominio (`run`, `runFreshness`, `simulateCache`, `compareCosts`, `runIncident`); nada se escribe a mano.
 */

const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;
const tot = (r: RunResult) => totalsOf(r.result);
const both = (n: number, v: number): string => `${plural(n, 'transacción', 'transacciones')} por ${fmt(v)}`;

/* ── 6. Semántica ────────────────────────────────────────────────────────────────────────────────────────────────── */
const safe = semanticFor('predicate');
const unsafe = semanticFor('unsafe');
const semDecision = runFor('federation', 'left', 'predicate', 'bogota').plan.decisions.find((d) => d.includes('se filtra en el motor federado')) ?? '';
const semOdd = unsafe.rows.filter((r) => r.state !== 'coincide');

/* ── 9. Vigencia ─────────────────────────────────────────────────────────────────────────────────────────────────── */
const old = freshnessPair('copia-vieja', 'left');
const mixed = freshnessPair('sin-coordinacion', 'left');
const readsText = (r: FreshnessRoute): string => r.report.reads.map((x) => `${x.table} v${x.versionRead} (vigente v${x.versionCurrent}, leída en t = ${secs(x.readAt)}, modificada en t = ${secs(x.modifiedAt)})`).join('; ');

/* ── 10. Caché ───────────────────────────────────────────────────────────────────────────────────────────────────── */
const ttl = cacheFor('ttl', 100);
const inv = cacheFor('ttl-invalidate', 100);
const timeline = (s: ReturnType<typeof cacheFor>): string => s.events.map((e) => `t = ${secs(e.at)} ${CACHE_REQUESTS.find((r) => r.at === e.at)?.principal.name ?? ''}: ${e.outcome}`).join('; ');
const matSummary = MATERIALIZATIONS.map((m) => {
  const ev = materializationFor(m.id);
  return `${m.label.toLowerCase()}: ${fmt(ev.reduce((a, x) => a + x.queryBytes, 0))} B en las consultas y ${plural(ev.filter((x) => x.stale).length, 'consulta con datos viejos', 'consultas con datos viejos')}`;
}).join('; ');
const gestor = ttl.events.find((e) => CACHE_REQUESTS.find((r) => r.at === e.at)?.principal.id === 'u-gestor');
const denied = ttl.events.filter((e) => e.outcome === 'denegada');

/* ── 11. Costos ──────────────────────────────────────────────────────────────────────────────────────────────────── */
const accepted = sanitizeCosts(DEFAULT_COST_REQUEST).accepted;
const costs = costsFor(accepted, 'none');
const sweep = costSweep(accepted, 'none');
const crossing = sweep.find((s) => s.federation > s.integration);
const metrics = routeMetrics('left', 'none');
const oversize = sanitizeCosts({ ...DEFAULT_COST_REQUEST, cacheHitPct: 150, queries: -5 });
const hitAdj = oversize.adjustments.find((a) => a.key === 'cacheHitPct')!;
const qAdj = oversize.adjustments.find((a) => a.key === 'queries')!;

/* ── 12. Disponibilidad ──────────────────────────────────────────────────────────────────────────────────────────── */
const P = (over: Partial<AvailParams>): AvailParams => ({ ...DEFAULT_AVAIL, ...over });
const erpFail = availabilityRun(P({ down: ['erp'] }), 'left');
const erpPartial = availabilityRun(P({ down: ['erp'], policy: 'partial' }), 'left');
const crmPartial = availabilityRun(P({ down: ['crm'], policy: 'partial' }), 'left');
const crmTimeout = availabilityRun(P({ slow: 'crm', factor: 50, timeoutMs: 200 }), 'left');
const retry = incidentFor(17, '');
const partialTotal = tot(erpPartial.run);
const refTotal = tot(erpPartial.reference);

export const OPERATE_QUESTIONS: readonly IvfQuestion[] = [
  /* ── 6. Predicate Pushdown: semántica distinta ───────────────────────── */
  {
    id: 'q-ivf-semantica-bogota', chapter: 6,
    objective: 'Explicar por qué un filtro que el conector «admite» puede no ser seguro de delegar, a partir de la comparación con la referencia.',
    context: 'El CRM compara texto sin distinguir mayúsculas ni tildes y el cliente C03 quedó capturado como «bogota». La consulta pide las ventas de «Bogotá».',
    prompt: 'Compare «Semántica distinta: plan correcto» con «Semántica distinta: delegación insegura». ¿Qué grupos aparecen frente a la referencia y por qué el plan correcto no delega el filtro?',
    answer: `Plan correcto: ${both(safe.total.transacciones, safe.total.ventas)}, igual que la referencia (${both(safe.refTotal.transacciones, safe.refTotal.ventas)}); el filtro se aplica en el motor federado. `
      + `Delegación insegura: ${both(unsafe.total.transacciones, unsafe.total.ventas)}, con ${semOdd.map((r) => `el grupo «${r.city}» (${r.state}: ${plural(r.transacciones ?? 0, 'transacción', 'transacciones')}, ${fmt(r.ventas ?? 0)})`).join(' y ') || 'ninguna diferencia'}. `
      + `${semDecision}`,
    why: 'Que un conector admita el operador no basta: si su semántica de comparación difiere de la del motor, delegarlo cambia el resultado. El planificador comprueba la semántica además de la capacidad; la configuración insegura existe solo para mostrar el error.',
    misconceptions: [
      'Pensar que todo filtro que el conector admite se puede delegar sin cambiar el resultado.',
      'Creer que la diferencia es un error de los datos y no de la semántica de comparación.',
      'Suponer que la referencia independiente y el plan inseguro coinciden porque «filtran igual».',
    ],
    demo: 'Capítulo 6: elija la variante «Semántica distinta: delegación insegura», abra la pestaña «Transferencia» y lea la comparación con la referencia; repita con «plan correcto».',
    // Las decisiones del planificador explican por qué no se delega: son la conclusión, también en el plan y en el EXPLAIN.
    evidence: ['semantic:table'], reveals: ['text:semantic', 'plan:decisions', 'semantic:verdict'],
  },

  /* ── 9. Vigencia y consistencia ──────────────────────────────────────── */
  {
    id: 'q-ivf-vigencia-copia', chapter: 9,
    objective: 'Explicar la diferencia de cifras entre integración y federación por las versiones que cada una leyó.',
    context: 'El DWH se sincronizó en t = 0 s, T007 llegó a la tienda en t = 60 s y se consulta en t = 120 s.',
    prompt: 'En «Instantánea integrada anterior», ¿qué cifra entrega cada ruta, qué tabla lee la integración en una versión anterior y por qué no es un error?',
    answer: `Integración: ${both(old.integration.report.total.transacciones, old.integration.report.total.ventas)}; federación: ${both(old.federation.report.total.transacciones, old.federation.report.total.ventas)}. `
      + `Versiones de la integración: ${readsText(old.integration)}. Lee en versión anterior: ${old.staleIntegration.join(', ') || 'ninguna tabla'}. La diferencia viene de las versiones, no de la lógica de la consulta.`,
    why: 'La copia es tan vigente como su última sincronización. Dos rutas pueden ser correctas y dar cifras distintas a la misma hora si leyeron versiones distintas.',
    misconceptions: [
      'Tomar cualquier diferencia entre rutas por un defecto del motor.',
      'Creer que la copia integrada siempre está al día.',
      'Pensar que la federación devuelve siempre «el mismo dato» que el DWH.',
    ],
    demo: 'Capítulo 9, pestaña «Vigencia»: elija «Instantánea integrada anterior» y lea la tabla de versiones y la comparación de rutas.',
    evidence: ['freshness:table', 'freshness:routes'], reveals: ['text:freshness', 'fresh:verdict'],
  },
  {
    id: 'q-ivf-instantanea-global', chapter: 9,
    objective: 'Decidir si lecturas hechas en instantes distintos forman una instantánea consistente.',
    context: 'Cada fuente se lee cuando responde, sin coordinación global.',
    prompt: 'En «Sin coordinación global», ¿en qué instante se leyó cada tabla y forman las lecturas una instantánea global consistente?',
    answer: `${mixed.federation.report.reads.map((x) => `${x.table}: leída en t = ${secs(x.readAt)} (v${x.versionRead})`).join('; ')}. `
      + `${mixed.federation.report.consistentSnapshot ? 'Sí forman una instantánea consistente.' : 'No: las lecturas se hicieron en instantes distintos y sin coordinación, así que la combinación puede no haber existido nunca en la empresa.'} `
      + `El resultado es ${both(mixed.federation.report.total.transacciones, mixed.federation.report.total.ventas)}.`,
    why: 'Una instantánea global consistente exige coordinar la lectura de todas las fuentes en un mismo instante. Sin coordinación, cada tabla puede reflejar un momento distinto.',
    misconceptions: [
      'Creer que leer «a la vez» garantiza consistencia.',
      'Pensar que si cada fuente es consistente por sí sola, la combinación también lo es.',
      'Confundir la hora de la consulta con la hora de lectura de cada tabla.',
    ],
    demo: 'Capítulo 9, pestaña «Vigencia»: elija «Sin coordinación global» y compare las horas de lectura de cada tabla.',
    evidence: ['freshness:table'], reveals: ['text:freshness', 'fresh:verdict'],
  },

  /* ── 10. Caché y materialización ─────────────────────────────────────── */
  {
    id: 'q-ivf-cache-obsoleta', chapter: 10,
    objective: 'Predecir los resultados de una secuencia de consultas con TTL y con TTL más invalidación.',
    context: 'La tienda en línea recibe T007 en t = 60 s. Se consulta en seis instantes, con TTL de 100 s.',
    prompt: 'Con política «TTL» y TTL de 100 s, ¿qué ocurre en cada consulta y cuántas respuestas con datos viejos se sirven? ¿Cambia algo con invalidación?',
    answer: `TTL: ${timeline(ttl)}; ${plural(ttl.staleServed, 'respuesta con datos viejos', 'respuestas con datos viejos')}. TTL + invalidación: ${timeline(inv)}; ${plural(inv.staleServed, 'respuesta con datos viejos', 'respuestas con datos viejos')}.`,
    why: 'Con solo TTL, un acierto puede servir un dato que ya cambió en origen hasta que expire. La invalidación compara versiones y descarta la entrada, a cambio de más consultas a las fuentes.',
    misconceptions: [
      'Creer que un acierto de caché siempre devuelve el dato vigente.',
      'Pensar que el TTL protege de los datos viejos antes de que expire.',
      'Suponer que invalidar no tiene costo.',
    ],
    demo: 'Capítulo 10, pestaña «Caché»: deje TTL de 100 s, alterne «TTL» y «TTL + invalidación» y lea la línea de tiempo.',
    evidence: ['cache:timeline'], reveals: ['text:cache'],
  },
  {
    id: 'q-ivf-cache-autorizacion', chapter: 10,
    objective: 'Explicar por qué la clave de caché incluye el contexto de autorización.',
    context: 'El analista llena la caché y luego consulta el gestor regional; al final el analista pierde el acceso.',
    prompt: 'Con «TTL» y TTL de 100 s, ¿acierta la consulta del gestor regional con lo que guardó el analista? ¿Qué pasa con la consulta del analista tras la revocación?',
    answer: `La consulta del gestor regional (t = ${secs(gestor?.at ?? 0)}) da «${gestor?.outcome}»: la clave incluye el contexto de autorización, así que no reutiliza lo guardado por otro rol; su cifra es ${gestor?.total ? both(gestor.total.transacciones, gestor.total.ventas) : 'ninguna'}. `
      + `${denied.length ? `La consulta posterior a la revocación (t = ${secs(denied[0].at)}) queda «${denied[0].outcome}»: se vuelve a autorizar al leer y no se sirve ninguna copia.` : 'No hay consultas denegadas en esta secuencia.'}`,
    why: 'Una entrada guardada para un rol puede contener datos que otro no puede ver. Además, la autorización se evalúa al leer: una revocación vale aunque la entrada siga viva.',
    misconceptions: [
      'Suponer que la caché es neutra frente a los permisos.',
      'Creer que una entrada viva puede servirse a quien ya no tiene acceso.',
      'Pensar que la caché compartida entre roles es siempre segura.',
    ],
    demo: 'Capítulo 10, pestaña «Caché»: con «TTL» lea las filas del gestor regional y de la última solicitud.',
    evidence: ['cache:timeline'], reveals: ['text:cache'],
  },
  {
    id: 'q-ivf-materializacion', chapter: 10,
    objective: 'Comparar materialización ninguna, parcial y completa por bytes en la consulta y por vigencia.',
    context: 'Se refresca en t = 0 s y t = 80 s; se consulta en cuatro instantes.',
    prompt: '¿Cuántos bytes cruzan la red durante las consultas y cuántas respuestas sirven datos viejos con cada modo de materialización?',
    answer: `${matSummary}.`,
    why: 'Materializar mueve el costo del momento de la consulta al del refresco, pero la copia envejece entre refrescos. La parcial deja viva la dimensión.',
    misconceptions: [
      'Creer que materializar elimina el riesgo de datos viejos.',
      'Pensar que la materialización completa y la parcial transfieren lo mismo.',
      'Olvidar que el costo se paga en cada refresco.',
    ],
    demo: 'Capítulo 10, pestaña «Caché»: alterne la materialización y lea la tabla de consultas y el resumen por modo.',
    evidence: ['cache:materialization'], reveals: ['text:cache'],
  },

  /* ── 11. Rendimiento y costos ────────────────────────────────────────── */
  {
    id: 'q-ivf-observado-estimado', chapter: 11,
    objective: 'Clasificar una cifra como observada, estimada por el modelo o supuesta.',
    context: 'Un informe mezcla bytes transferidos, una latencia y un costo en unidades.',
    prompt: 'En la federación sin delegación, ¿cuántos bytes y filas se observan, qué latencia estima el modelo y por qué la suma de trabajo no es la latencia? ¿Qué cifras son supuestos?',
    answer: `Observado: ${fmt(metrics.federation.observed.bytesTransferred)} B y ${plural(metrics.federation.observed.rowsTransferred, 'fila transferida', 'filas transferidas')}. `
      + `Estimado por el modelo: latencia de ${fmtMs(metrics.federation.estimated.latencyMs)} ms por camino crítico, frente a ${fmtMs(metrics.federation.estimated.sumOfWorkMs)} ms de suma de trabajo (las ramas paralelas no se suman). `
      + `Supuestos: los precios unitarios, el número de consultas y de sincronizaciones y el horizonte.`,
    why: 'Los volúmenes los cuenta el motor; la latencia sale de un modelo con parámetros declarados; los precios los fija quien configura. Mezclarlos sin etiqueta hace pasar un supuesto por un hecho.',
    misconceptions: [
      'Tomar la latencia estimada por una medición.',
      'Creer que la suma de trabajo es el tiempo que espera el usuario.',
      'Pensar que los precios unitarios son tarifas reales.',
    ],
    demo: 'Capítulo 11, pestaña «Costos»: lea los tres bloques con sus etiquetas.',
    evidence: ['costs:observed', 'costs:estimated'], reveals: ['text:costs'],
  },
  {
    id: 'q-ivf-costo-consultas', chapter: 11,
    objective: 'Identificar cómo el número de consultas cambia el orden de costo entre integración y federación.',
    context: 'La integración paga la carga en cada sincronización; la federación paga en cada consulta.',
    prompt: 'Con los parámetros por defecto, ¿cuánto cuesta cada ruta y a partir de cuántas consultas (1, 10, 100, 1.000, 10.000) la federación cuesta más que la integración?',
    answer: `Con ${fmt(accepted.queries)} consultas: integración ${fmtMoney(costs.integration.total)} y federación ${fmtMoney(costs.federation.total)} unidades ilustrativas. `
      + `Por consultas (integración / federación): ${sweep.map((s) => `${fmt(s.queries)} → ${fmtMoney(s.integration)} / ${fmtMoney(s.federation)}`).join('; ')}. `
      + `${crossing ? `La federación supera a la integración desde ${fmt(crossing.queries)} consultas.` : 'La federación no supera a la integración en ese rango.'}`,
    why: 'El orden depende del volumen de consultas y de los precios supuestos: no hay una ruta «más barata» en abstracto.',
    misconceptions: [
      'Creer que una ruta es siempre más barata.',
      'Ignorar el costo de las sincronizaciones.',
      'Tomar las unidades ilustrativas por dinero real.',
    ],
    demo: 'Capítulo 11, pestaña «Costos»: lea la tabla de costo por número de consultas.',
    evidence: ['costs:table'], reveals: ['text:costs'],
  },
  {
    id: 'q-ivf-parametro-aceptado', chapter: 11,
    objective: 'Distinguir el valor solicitado del valor aceptado de un parámetro del modelo.',
    context: 'Alguien pide 150 % de aciertos de caché y −5 consultas.',
    prompt: '¿Qué valor acepta el modelo para esos dos parámetros y por qué?',
    answer: `Para «${hitAdj.label}» se pidió ${hitAdj.requested} y se acepta ${hitAdj.accepted}; para «${qAdj.label}» se pidió ${qAdj.requested} y se acepta ${qAdj.accepted}. El modelo nunca recibe un valor fuera de su rango: lo acota y lo muestra.`,
    why: 'Un parámetro fuera de rango no tiene sentido físico. Mostrar el valor pedido junto al aceptado evita que el modelo trabaje con un número distinto del que la persona cree haber usado.',
    misconceptions: [
      'Suponer que el modelo usa exactamente lo que se escribió.',
      'Creer que un porcentaje puede superar 100 %.',
      'Ignorar el ajuste porque «el resultado salió».',
    ],
    demo: 'Capítulo 11, pestaña «Costos»: escriba 150 en «Consultas servidas desde caché» y lea la tabla de parámetros.',
    evidence: ['costs:params'], reveals: ['text:costs'],
  },

  /* ── 12. Disponibilidad ──────────────────────────────────────────────── */
  {
    id: 'q-ivf-erp-caido', chapter: 12,
    objective: 'Distinguir fallar de entregar un resultado parcial identificado cuando una fuente cae.',
    context: 'El ERP de ventas en tienda no responde a la consulta.',
    prompt: 'Marque el ERP como caído. ¿Qué entrega la política «Fallar» y qué la «Parcial»? ¿Son cero ventas del ERP?',
    answer: `«Fallar»: ${erpFail.run.status === 'failed' ? 'la consulta falla y no entrega cifra' : erpFail.run.status}. «Parcial»: ${erpPartial.run.status === 'partial' ? `resultado PARCIAL con ${both(partialTotal.transacciones, partialTotal.ventas)} (${erpPartial.answered.length} de ${erpPartial.needed.length} fuentes), frente a ${both(refTotal.transacciones, refTotal.ventas)} sin el fallo` : erpPartial.run.status}. `
      + `No son cero ventas: faltan ${erpPartial.run.missing.join(', ')} y su dato es desconocido.`,
    why: 'Un total sin la fuente que falta es otro número. Publicarlo exige rotularlo como parcial e informar la completitud; de lo contrario parece un total completo.',
    misconceptions: [
      'Interpretar una fuente caída como «cero filas».',
      'Publicar un parcial sin marcarlo como tal.',
      'Creer que el parcial y el completo son comparables sin la lista de fuentes ausentes.',
    ],
    demo: 'Capítulo 12, pestaña «Disponibilidad»: marque el ERP como caído y alterne «Fallar» y «Parcial».',
    evidence: ['avail:sources', 'avail:result'], reveals: ['text:availability'],
  },
  {
    id: 'q-ivf-crm-caido', chapter: 12,
    objective: 'Reconocer que algunas fuentes son indispensables y no admiten resultado parcial.',
    context: 'El CRM aporta la dimensión de clientes del join.',
    prompt: 'Marque el CRM como caído con política «Parcial». ¿Hay resultado parcial?',
    answer: `${crmPartial.run.status === 'failed' ? `No: el estado es «failed». Sin ${crmPartial.run.missing.join(', ')} no se puede calcular el join, aunque la política permita parciales, y no se entrega cifra.` : `El estado es ${crmPartial.run.status}.`}`,
    why: 'La política parcial solo puede omitir una rama que se combina por unión. Una fuente sin la cual el resultado no se puede calcular hace fallar la consulta.',
    misconceptions: [
      'Creer que la política parcial siempre entrega algo.',
      'Pensar que todas las fuentes son intercambiables.',
      'Suponer que sin la dimensión se agrupa todo como «sin correspondencia».',
    ],
    demo: 'Capítulo 12, pestaña «Disponibilidad»: marque solo el CRM como caído, elija «Parcial» y lea el estado.',
    evidence: ['avail:sources', 'avail:result'], reveals: ['text:availability'],
  },
  {
    id: 'q-ivf-timeout-crm', chapter: 12,
    objective: 'Interpretar un timeout como un fallo y no como un resultado vacío.',
    context: 'El CRM responde 50 veces más lento y la consulta tiene un tiempo máximo de 200 ms por lectura.',
    prompt: 'Active «CRM» como fuente lenta con factor 50 y tiempo máximo de 200 ms. ¿Qué entrega la consulta y qué dice el estado del CRM?',
    answer: `${crmTimeout.run.status === 'failed' ? 'La consulta falla' : `La consulta termina como ${crmTimeout.run.status}`}; sin respuesta: ${crmTimeout.run.missing.join(', ') || 'ninguna fuente'}. El timeout no equivale a cero clientes: el dato es desconocido.`,
    why: 'Superar el tiempo máximo es un fallo de esa lectura. Tratarlo como «sin filas» cambiaría el resultado sin avisarlo.',
    misconceptions: [
      'Interpretar un timeout como «cero filas».',
      'Creer que esperar más siempre es mejor que fallar.',
      'Pensar que la latencia solo afecta al tiempo y no al resultado.',
    ],
    demo: 'Capítulo 12, pestaña «Disponibilidad»: elija el CRM como fuente lenta, factor 50 y tiempo máximo de 200 ms.',
    evidence: ['avail:sources', 'avail:result'], reveals: ['text:availability'],
  },
  {
    id: 'q-ivf-incidente-reintento', chapter: 12,
    objective: 'Leer el efecto de un reintento en el indicador y en la latencia.',
    context: 'El ERP falla en el primer intento y responde en el segundo.',
    prompt: 'En el incidente «Reintento» con la política predeterminada, ¿qué indicador se publica, cuántos reintentos hubo y cuánta latencia estimada se acumula?',
    answer: `Indicador: ${retry.indicator}. Estado: ${retry.completeness}; reintentos: ${retry.retries}; latencia estimada: ${fmtMs(retry.latencyMs)} ms.`,
    why: 'Reintentar cuesta tiempo (el intento fallido y la espera) pero puede devolver un resultado completo; el indicador debe llevar su estado de completitud.',
    misconceptions: [
      'Creer que un reintento no cambia la latencia.',
      'Pensar que un resultado tras un reintento es parcial.',
      'Olvidar que los reintentos deben tener un límite.',
    ],
    demo: 'Capítulo 12, pestaña «Disponibilidad»: elija el incidente «Reintento» con su política predeterminada.',
    evidence: ['avail:incident'], reveals: ['text:availability'],
  },
];
