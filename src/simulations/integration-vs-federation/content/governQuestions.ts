import { LAB_VARIANT_LABEL, bestFor, cacheKeyRows, DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO, HYBRID_CRITERIA, hybridOptions, labAccept, labExecute, lineageFor, optimizationRows, securityCache, securityFor } from '../state/govern';
import { fmt, plural } from './format';
import type { IvfQuestion } from './questions';

/**
 * Preguntas de los capítulos 13 a 16. Cada respuesta se compone con cifras que calcula el dominio (`secureExecute`,
 * `exposureOf`, `lineageOf`, `simulateCache`, `runLab`); nada se escribe a mano.
 */

const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;
const both = (t: { transacciones: number; ventas: number }): string => `${plural(t.transacciones, 'transacción', 'transacciones')} por ${fmt(t.ventas)}`;

/* ── 13. Seguridad ───────────────────────────────────────────────────────────────────────────────────────────────── */
const gestor = securityFor('gestor-bogota', 'ventas', 'federation', 'none');
const analistaVentas = securityFor('analista', 'ventas', 'federation', 'none');
const analistaClientes = securityFor('analista', 'clientes', 'federation', 'none');
const auditoriaClientes = securityFor('auditoria', 'clientes', 'federation', 'none');
const adminClientes = securityFor('administrador', 'clientes', 'federation', 'none');
const gestorRoutes = optimizationRows('gestor-bogota', 'ventas');
const keys = cacheKeyRows();
const cache = securityCache();
const cacheOf = (id: string) => cache.events.filter((e) => e.principal === id).map((e) => `t = ${secs(e.at)}: ${e.outcome}`).join(', ');
const exposeNone = securityFor('analista', 'ventas', 'federation', 'none').exposure;
const exposeFull = securityFor('analista', 'ventas', 'federation', 'full').exposure;
const firstMasked = auditoriaClientes.outcome.detail?.rows[0];

/* ── 14. Linaje ──────────────────────────────────────────────────────────────────────────────────────────────────── */
const bogotaFed = lineageFor('federation', 'left', 'base', 'Bogotá');
const bogotaFedMoved = lineageFor('federation', 'left', 'cambio', 'Bogotá');
const bogotaIntMoved = lineageFor('integration', 'left', 'cambio', 'Bogotá');
const orphan = lineageFor('federation', 'left', 'base', 'Sin correspondencia');
const keysOf = (l: typeof bogotaFed): string => l.lineage.provenance.map((c) => c.key).join(', ') || 'ninguno';
const versionsOf = (l: typeof bogotaFed): string => l.lineage.versions.map((v) => `${v.table} v${v.version} (leída en t = ${secs(v.readAt)})`).join('; ');

/* ── 15. Híbridas ────────────────────────────────────────────────────────────────────────────────────────────────── */
const options = hybridOptions();
const label = (id: string): string => options.find((o) => o.id === id)?.label ?? id;
const bestText = HYBRID_CRITERIA.map((c) => `${c.label}: ${bestFor(c.id, options).map(label).join(', ') || 'ninguna'}`).join('; ');
const partial = options.find((o) => o.id === 'mat-partial')!;
const complete = options.find((o) => o.id === 'mat-full')!;

/* ── 16. Laboratorio ─────────────────────────────────────────────────────────────────────────────────────────────── */
const base = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
const again = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
const other = labExecute({ ...DEFAULT_LAB_REQUEST, seed: 7 }, DEFAULT_LAB_SCENARIO);
const odd = labAccept({ ...DEFAULT_LAB_REQUEST, records: 50, selectivityPct: 250 });
const predicate = base.lab.variants.find((v) => v.id === 'predicate')!;
const none = base.lab.variants.find((v) => v.id === 'none')!;

export const GOVERN_QUESTIONS: readonly IvfQuestion[] = [
  /* ── 13. Seguridad y privacidad ─────────────────────────────────────── */
  {
    id: 'q-ivf-politica-gestor', chapter: 13,
    objective: 'Explicar qué añade la política del gestor regional a la consulta y por qué el resultado sigue coincidiendo con la referencia.',
    context: 'El gestor regional pide el mismo informe de ventas por ciudad que el analista, pero solo está autorizado para su región.',
    prompt: 'Con el rol «Gestor regional (Bogotá)» y la solicitud de ventas, ¿qué filtro y qué tipo de join añade la política, qué recibe el gestor y dónde se aplica?',
    answer: `La política añade el filtro ${gestor.effectiveFilter} y un ${gestor.effectiveJoin} JOIN antes de planificar (políticas: ${gestor.outcome.decision.policies.join('; ')}). El gestor recibe ${both(gestor.total!)}, y el resultado ${gestor.matchesReference ? 'coincide' : 'no coincide'} con la referencia independiente evaluada con la consulta efectiva. El analista, con la misma solicitud, recibe ${both(analistaVentas.total!)}.`,
    why: 'El INNER JOIN evita que las ventas sin cliente se cuenten como «Sin correspondencia» dentro de la región del gestor. La política se inyecta antes de planificar, de modo que ninguna ruta puede ejecutar la consulta sin ella.',
    misconceptions: [
      'Creer que el filtro por región se aplica al mostrar el resultado y no antes de planificar.',
      'Pensar que un LEFT JOIN daría lo mismo porque «solo se ve Bogotá».',
      'Suponer que el gestor consulta una copia distinta de los datos.',
    ],
    demo: 'Capítulo 13, pestaña «Seguridad»: elija el rol del gestor con la solicitud de ventas y lea la consulta efectiva y el resultado.',
    evidence: ['sec:decision', 'sec:result'], reveals: ['text:security'],
  },
  {
    id: 'q-ivf-enmascaramiento', chapter: 13,
    objective: 'Distinguir quién puede ver datos personales individuales, quién los ve enmascarados y por qué el enmascaramiento ocurre antes de salir de la frontera.',
    context: 'El CRM guarda nombre y correo de cada cliente, clasificados como datos personales.',
    prompt: 'Pida «Clientes con nombre y correo (detalle)» con los roles de analista, auditoría y administración. ¿Qué entrega cada uno y qué columnas se enmascaran?',
    answer: `Analista: ${analistaClientes.outcome.decision.allowed ? 'autorizado' : 'denegado'}. Auditoría: ${auditoriaClientes.outcome.decision.allowed ? 'autorizado' : 'denegado'} ${auditoriaClientes.outcome.decision.masked.length ? `con ${auditoriaClientes.outcome.decision.masked.join(' y ')} enmascaradas` : 'sin columnas enmascaradas'}${firstMasked ? ` (por ejemplo ${String(firstMasked.name)} y ${String(firstMasked.email)})` : ''}. Administración: ${adminClientes.outcome.decision.allowed ? 'autorizado' : 'denegado'} ${adminClientes.outcome.decision.masked.length ? `con ${adminClientes.outcome.decision.masked.join(' y ')} enmascaradas` : 'sin columnas enmascaradas'}.`,
    why: 'El enmascaramiento se aplica antes de que el dato salga de la frontera de la fuente o del motor: lo que no sale enmascarado no se puede desenmascarar después en una capa superior. Quien solo necesita agregados no recibe individuos.',
    misconceptions: [
      'Pensar que enmascarar es una decisión de la pantalla y no del motor.',
      'Creer que auditoría ve los datos completos porque «audita».',
      'Suponer que si el analista no ve el correo, tampoco puede inferirlo de un agregado fino.',
    ],
    demo: 'Capítulo 13: elija la solicitud de detalle de clientes y recorra los cuatro roles.',
    evidence: ['sec:decision', 'sec:result'], reveals: ['text:security'],
  },
  {
    id: 'q-ivf-optimizacion-permisos', chapter: 13,
    objective: 'Demostrar con las cifras que ni la delegación ni la caché saltan los permisos.',
    context: 'El gestor regional ejecuta su consulta con la copia, con federación sin delegación, con el filtro delegado y con delegación completa; además la caché ya fue llenada por el analista.',
    prompt: 'Compare las cuatro rutas para el gestor y la línea de tiempo de la caché. ¿Cambia la cifra? ¿Por qué el gestor no recibe lo que guardó el analista?',
    answer: `Las cuatro rutas entregan ${gestorRoutes.map((o) => both(o.result.total!)).filter((v, i, a) => a.indexOf(v) === i).join(' / ')} (${gestorRoutes.filter((o) => o.result.total?.ventas === gestor.total!.ventas).length} de ${gestorRoutes.length} iguales). La clave de caché incluye el contexto de autorización (${keys.map((k) => k.authContext).join(' frente a ')}) y la consulta efectiva (${keys.map((k) => k.effectiveQuery).join(' frente a ')}). En la línea de tiempo, gestor: ${cacheOf('u-gestor')}; analista: ${cacheOf('u-analista')}.`,
    why: 'La política se evalúa antes de planificar y la clave de caché la incluye; además se vuelve a autorizar al leer. Por eso una entrada guardada para un rol no se sirve a otro y un acceso revocado se deniega aunque haya un acierto posible.',
    misconceptions: [
      'Creer que un acierto de caché «ya fue autorizado» para cualquiera.',
      'Pensar que delegar el filtro a la fuente permite saltar la política del motor.',
      'Suponer que la copia integrada es un lugar fuera del alcance de las políticas.',
    ],
    demo: 'Capítulo 13: con el rol del gestor, lea la tabla de optimizaciones y la tabla de la caché.',
    evidence: ['sec:optimization', 'sec:cache'], reveals: ['text:security'],
  },
  {
    id: 'q-ivf-exposicion-motor', chapter: 13,
    objective: 'Identificar cuándo el motor federado llega a tener datos personales en memoria aunque el resultado no los muestre.',
    context: 'La consulta de ventas por ciudad no necesita nombres ni correos, pero el CRM los tiene.',
    prompt: 'Con el rol de analista y la solicitud de ventas, compare «Federación sin delegación» con «Federación con delegación completa». ¿Qué columnas personales hay en el motor en cada caso?',
    answer: `Sin delegación: ${exposeNone.length ? exposeNone.map((x) => `${x.columns.join(' y ')} en ${x.node} (${x.location})`).join('; ') : 'ninguna columna personal en el motor'}. Con delegación completa: ${exposeFull.length ? exposeFull.map((x) => `${x.columns.join(' y ')} en ${x.node}`).join('; ') : 'ninguna columna personal en el motor'}.`,
    why: 'Sin minimización (proyección), el motor federado recibe filas completas de la fuente y puede convertirse en un punto de exposición. Delegar la proyección es una medida de privacidad además de rendimiento.',
    misconceptions: [
      'Creer que si el resultado final no muestra datos personales, el motor nunca los tuvo.',
      'Pensar que la proyección solo sirve para ahorrar bytes.',
      'Suponer que el motor federado es un lugar «neutro».',
    ],
    demo: 'Capítulo 13: lea la tabla «Exposición en el motor» con la variante sin delegación y con delegación.',
    evidence: ['sec:exposure'], reveals: ['text:security'],
  },

  /* ── 14. Gobernanza y linaje ────────────────────────────────────────── */
  {
    id: 'q-ivf-linaje-bogota', chapter: 14,
    objective: 'Rastrear una cifra del resultado hasta sus registros, sus operadores y las versiones leídas.',
    context: 'El informe dice que Bogotá vendió una cifra concreta y un auditor quiere saber de dónde sale.',
    prompt: 'Elija «Bogotá» y «Ventas». ¿Qué registros contribuyen, con qué fila de la dimensión se emparejan, qué versión de cada tabla se leyó y se reconstruye la celda?',
    answer: `Contribuyen ${keysOf(bogotaFed)} emparejados con la fila ${bogotaFed.lineage.dimensionRows.map((d) => d.key).join(', ')} del CRM. Versiones leídas: ${versionsOf(bogotaFed)}. Los importes suman ${fmt(bogotaFed.sum)} y la celda ${bogotaFed.lineage.reconstructs ? 'se reconstruye exactamente' : 'NO se reconstruye'} (${plural(bogotaFed.lineage.provenance.length, 'registro', 'registros')}).`,
    why: 'El linaje distingue procedencia, ejecución y versión. Que la suma reconstruya la celda es la comprobación de que no falta ni sobra ningún registro.',
    misconceptions: [
      'Confundir el linaje con la lista de tablas de la consulta.',
      'Creer que el linaje se obtiene del estado actual de las fuentes.',
      'Pensar que basta saber la fuente sin la versión.',
    ],
    demo: 'Capítulo 14, pestaña «Linaje»: elija el grupo y la columna y lea las tablas de procedencia y versiones.',
    evidence: ['lineage:value', 'lineage:provenance', 'lineage:execution', 'lineage:versions'], reveals: ['text:lineage'],
  },
  {
    id: 'q-ivf-linaje-version', chapter: 14,
    objective: 'Explicar por qué dos rutas dan una cifra distinta para el mismo grupo cuando una de ellas leyó una versión anterior.',
    context: 'C02 se muda a Bogotá en t = 10 s y la consulta ocurre en t = 20 s; la copia integrada se sincronizó en t = 0 s.',
    prompt: 'Active el cambio del CRM y compare «Bogotá» en federación y en integración. ¿Qué registros contribuyen y qué versión del CRM leyó cada ruta?',
    answer: `Federación: ${keysOf(bogotaFedMoved)} con ${versionsOf(bogotaFedMoved)}. Integración: ${keysOf(bogotaIntMoved)} con ${versionsOf(bogotaIntMoved)}. El linaje conserva la versión leída, no la vigente.`,
    why: 'Se reconstruye desde las versiones registradas en la ejecución: así se puede explicar una cifra aunque el origen ya haya cambiado.',
    misconceptions: [
      'Creer que la diferencia entre rutas es un error de cálculo.',
      'Pensar que el linaje siempre muestra la última versión.',
      'Olvidar que la copia solo conoce el instante de su sincronización.',
    ],
    demo: 'Capítulo 14: elija «C02 se muda a Bogotá», cambie de variante entre federación e integración y compare la tabla de versiones.',
    evidence: ['lineage:value', 'lineage:provenance', 'lineage:execution', 'lineage:versions'], reveals: ['text:lineage'],
  },
  {
    id: 'q-ivf-linaje-sin-correspondencia', chapter: 14,
    objective: 'Explicar el origen de las ventas del grupo «Sin correspondencia».',
    context: 'El informe incluye un grupo que no es una ciudad.',
    prompt: 'Elija «Sin correspondencia». ¿Qué registro lo forma y qué fila de la dimensión tiene?',
    answer: `${plural(orphan.lineage.provenance.length, 'registro lo forma', 'registros lo forman')}: ${orphan.lineage.provenance.map((c) => `${c.key} (cliente ${String(c.customer)}, ${fmt(Number(c.amount))}, fila de la dimensión: ${c.dimKey ?? 'ninguna'})`).join('; ')}.`,
    why: 'Un LEFT JOIN conserva lo que no tiene pareja: el linaje lo muestra con la fila de la dimensión vacía, que es exactamente lo que significa «sin correspondencia».',
    misconceptions: [
      'Pensar que el grupo es un dato basura que debería descartarse.',
      'Creer que el cliente existe en el CRM con otra ortografía.',
      'Confundir «sin correspondencia» con «importe cero».',
    ],
    demo: 'Capítulo 14: elija el grupo «Sin correspondencia» y lea la columna «Fila de la dimensión».',
    evidence: ['lineage:value', 'lineage:provenance', 'lineage:execution', 'lineage:versions'], reveals: ['text:lineage'],
  },

  /* ── 15. Arquitecturas híbridas ─────────────────────────────────────── */
  {
    id: 'q-ivf-hibrido-criterio', chapter: 15,
    objective: 'Justificar una combinación con las cifras de la tabla y reconocer que cambia según el criterio.',
    context: 'Un equipo debe decidir cómo servir el informe con los datos de las tres fuentes.',
    prompt: 'Recorra los cuatro criterios. ¿Qué opción tiene la mejor cifra con cada uno y por qué no hay una recomendación para todos los casos?',
    answer: `${bestText}. La opción cambia con el criterio, y varias cifras no se evalúan para todas las opciones. La disponibilidad con una fuente caída no se compara porque cada fila se probó con otro incidente.`,
    why: 'Cada combinación mueve el costo de un lugar a otro: la copia consulta sin leer las fuentes pero paga una carga aparte y envejece; la federación está al día pero depende de las fuentes; la caché y la materialización intercambian vigencia por bytes.',
    misconceptions: [
      'Buscar «la» mejor arquitectura sin fijar un criterio.',
      'Comparar cifras de secuencias distintas sin fijarse en cuántas consultas tiene cada una.',
      'Tomar «—» como si fuera cero.',
    ],
    demo: 'Capítulo 15, pestaña «Híbridas»: cambie el criterio y observe qué fila se marca.',
    evidence: ['hybrid:table'], reveals: ['text:hybrid', 'hybrid:best'],
  },
  {
    id: 'q-ivf-hibrido-parcial', chapter: 15,
    objective: 'Evaluar una materialización parcial según qué datos cambian.',
    context: 'En el escenario cambian los hechos (T007 llega a la tienda en línea) y el CRM no cambia.',
    prompt: 'Compare «Materialización parcial» con «Materialización completa del resultado». ¿Qué bytes mueve y cuántas consultas sirven datos viejos? ¿Es una buena idea materializar los hechos aquí?',
    answer: `Parcial: ${fmt(partial.bytesPerQuery ?? 0)} B por consulta y ${partial.staleQueries} de ${partial.queries} consultas con datos viejos. Completa: ${fmt(complete.bytesPerQuery ?? 0)} B por consulta y ${complete.staleQueries} de ${complete.queries} con datos viejos. La parcial materializa los hechos y lee el CRM en vivo; si lo volátil son los hechos, materializarlos no evita servir datos viejos.`,
    why: 'Integrar lo estable y federar lo volátil solo funciona si se acierta qué es estable. Con otra volatilidad, la misma combinación sirve datos viejos.',
    misconceptions: [
      'Creer que «parcial» es siempre un punto medio entre las dos opciones.',
      'Suponer que leer la dimensión en vivo hace actual todo el resultado.',
      'Olvidar que la volatilidad depende de la fuente.',
    ],
    demo: 'Capítulo 15: compare las dos filas de materialización con el criterio «Menos datos viejos».',
    evidence: ['hybrid:table'], reveals: ['text:hybrid', 'hybrid:best'],
  },

  /* ── 16. Laboratorio ────────────────────────────────────────────────── */
  {
    id: 'q-ivf-lab-prediccion', chapter: 16,
    objective: 'Formular una predicción con los parámetros aceptados y compararla con el resultado del motor.',
    context: `El laboratorio genera ${fmt(base.accepted.params.records)} registros con una selectividad de ${base.accepted.params.selectivityPct} % y una semilla fija.`,
    prompt: 'Con los parámetros por defecto, ¿cuántas filas cruzan la red con el filtro delegado y qué variante transfiere menos bytes? Registre su predicción y ejecute.',
    answer: `Con el filtro delegado cruzan ${fmt(predicate.transferred)} filas (sin delegar cruzan ${fmt(none.transferred)}) y la variante con menos bytes es «${LAB_VARIANT_LABEL[base.lab.fewestBytes]}», con ${fmt(predicate.bytes)} B frente a ${fmt(none.bytes)} B sin delegación.`,
    why: 'Con selectividad s, el filtro delegado deja pasar exactamente round(N × s) filas; la predicción es aritmética que el motor confirma o corrige.',
    misconceptions: [
      'Creer que la delegación siempre transfiere menos filas sin mirar la selectividad.',
      'Predecir con los valores solicitados en lugar de los aceptados.',
      'Pensar que «menos filas» implica siempre «menos latencia».',
    ],
    demo: 'Capítulo 16: escriba su predicción, regístrela y pulse «Ejecutar»; después lea la comparación.',
    evidence: ['lab:params'], reveals: ['lab:result', 'text:lab'],
  },
  {
    id: 'q-ivf-lab-determinismo', chapter: 16,
    objective: 'Comprobar que los mismos parámetros y la misma semilla dan el mismo resultado.',
    context: 'El generador de datos del laboratorio es determinista a partir de la semilla.',
    prompt: 'Ejecute dos veces con los mismos parámetros y luego cambie solo la semilla. ¿Qué se repite y qué cambia?',
    answer: `Con los mismos parámetros el resultado se repite (${fmt(again.predicateTransferred)} filas transferidas con el filtro delegado, mismas cifras de muestra: ${again.generated.sample.map(fmt).join(', ')}). Con otra semilla (7) cambian los importes generados (${other.generated.sample.map(fmt).join(', ')}) pero no el número de filas que cumplen el filtro (${fmt(other.generated.passing)} frente a ${fmt(base.generated.passing)}).`,
    why: 'La selectividad fija cuántas filas cumplen; la semilla solo decide cuáles y con qué importes. Un experimento reproducible exige registrar la semilla.',
    misconceptions: [
      'Pensar que otra semilla cambia las filas que cruzan la red.',
      'Creer que ejecutar dos veces puede dar cifras distintas por azar.',
      'Olvidar anotar la semilla al comparar experimentos.',
    ],
    demo: 'Capítulo 16: ejecute, reinicie, vuelva a ejecutar y luego cambie la semilla.',
    evidence: ['lab:params'], reveals: ['lab:result', 'text:lab'],
  },
  {
    id: 'q-ivf-lab-saneado', chapter: 16,
    objective: 'Distinguir el valor solicitado del aceptado cuando el parámetro está fuera de rango.',
    context: 'El laboratorio acepta registros entre 100 y 10.000 y una selectividad entre 1 y 100 %.',
    prompt: 'Pida 50 registros y una selectividad de 250 %. ¿Qué valores acepta el motor y qué se informa?',
    answer: `${odd.rows.filter((r) => r.adjusted).map((r) => `${r.label}: solicitado ${fmt(r.requested)}, aceptado ${fmt(r.accepted)}`).join('; ')}. ${odd.lab.adjustments.join(' ')}`,
    why: 'El modelo nunca recibe un valor fuera de rango: se acota, se informa y se muestra la diferencia, de modo que quien configura sabe qué se ejecutó realmente.',
    misconceptions: [
      'Suponer que el motor ejecutó exactamente lo que se pidió.',
      'Creer que un valor fuera de rango produce un error o un resultado extraño.',
      'No leer la columna «Aceptado» al interpretar el resultado.',
    ],
    demo: 'Capítulo 16: escriba 50 y 250 en los campos y lea las columnas solicitado y aceptado.',
    evidence: ['lab:params'], reveals: ['lab:result', 'text:lab'],
  },
];
