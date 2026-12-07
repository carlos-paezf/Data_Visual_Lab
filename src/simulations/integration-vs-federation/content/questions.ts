import type { QuestionContent } from '../../../shared/evaluation/contracts';
import { totalsOf } from '../domain/summary';
import type { Relation, RunResult } from '../domain/types';
import { equivalenceFor, joinDifference, runFor } from '../state/scenario';
import { EXPLORER_QUESTIONS } from './explorerQuestions';
import { GOVERN_QUESTIONS } from './governQuestions';
import { OPERATE_QUESTIONS } from './operateQuestions';
import { fmt, fmtMs, plural } from './format';

/** Pregunta formativa del módulo: el contenido común más su encuadre pedagógico. */
export interface IvfQuestion extends QuestionContent {
  /** Capítulo (1–16) en el que se propone. */
  chapter: number;
  /** Objetivo de aprendizaje que evalúa, con verbo observable. */
  objective: string;
  /** Situación que da pie a la pregunta (no adelanta la respuesta). */
  context: string;
  /** Qué hacer en el simulador para comprobar la respuesta. */
  demo: string;
  /**
   * Política evidencia frente a respuesta (candado de evaluación). `evidence`: claves de elementos que la pregunta
   * necesita visibles. `reveals`: claves de elementos que contienen su conclusión y se ocultan con el candado.
   * Si otra pregunta del capítulo declara una clave como `evidence`, la evidencia gana (véase `concealedKeys`).
   */
  evidence: readonly string[];
  reveals: readonly string[];
}

/**
 * Elementos de la interfaz que una pregunta puede declarar. Evidencia (datos que el motor calcula y la persona debe
 * poder leer) y conclusión (texto o marca que ya interpreta esos datos).
 */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'plan:locations': 'Evidencia · diagrama del plan: operadores, ubicación, estado y delegación',
  'step:output': 'Evidencia · entrada, resultado intermedio, bytes y tiempos del operador activo',
  'result:table': 'Evidencia · tabla de resultado por ciudad',
  'routes:table': 'Evidencia · resultado y métricas observadas de las dos rutas en el comparador',
  'metrics:observed': 'Evidencia · métricas observadas (las cuenta el motor)',
  'metrics:estimated': 'Evidencia · métricas estimadas por el modelo',
  'routes:equivalence': 'Conclusión · marca de equivalencia entre integración y federación',
  'text:phases': 'Conclusión · pie del diagrama sobre fases de carga y consulta',
  'text:latency': 'Conclusión · aviso sobre cómo leer las latencias estimadas',
  'text:difference': 'Conclusión · explicación de la diferencia entre LEFT e INNER',
  'plan:decisions': 'Decisiones del planificador (qué se delega y por qué): conclusión en el capítulo 4, evidencia en el 5',
  'sources:caps': 'Evidencia · matriz de capacidades, esquemas y clasificación de las fuentes',
  'text:delegable': 'Conclusión · resumen de qué puede delegar cada conector',
  'text:physical': 'Conclusión · lectura del plan físico frente al lógico',
  'transfer:table': 'Evidencia · filas, columnas y bytes por fuente y laboratorio de delegación',
  'agg:table': 'Evidencia · funciones de agregación y si se delegan',
  'text:predicate': 'Conclusión · lectura del efecto del filtro delegado y de la selectividad',
  'text:aggregation': 'Conclusión · por qué algunos agregados no se delegan',
  'joins:transfers': 'Evidencia · transferencias del join y comparación de estrategias',
  'joins:stats': 'Evidencia · cardinalidades, claves, pares emparejados y resultado del join',
  'text:joins': 'Conclusión · lectura del join (estrategia aplicada, motivos y multiplicación)',
  'semantic:table': 'Evidencia · resultado por grupo frente a la referencia independiente (variante de semántica distinta)',
  'text:semantic': 'Conclusión · por qué el filtro no se delega o por qué el resultado difiere de la referencia',
  'semantic:verdict': 'Conclusión · «coincide / sobra / no coincide con la referencia» y la configuración insegura',
  'fresh:verdict': 'Conclusión · nombre del escenario, lecturas coordinadas, instantánea consistente y «desactualizada»',
  'freshness:table': 'Evidencia · versión, lectura y modificación de cada tabla',
  'freshness:routes': 'Evidencia · cifras de integración y federación con los mismos cambios',
  'text:freshness': 'Conclusión · por qué las dos rutas difieren y si la lectura es consistente',
  'cache:timeline': 'Evidencia · línea de tiempo de la caché: aciertos, expiraciones y datos viejos servidos',
  'cache:materialization': 'Evidencia · consultas sobre la materialización y resumen por modo',
  'text:cache': 'Conclusión · lectura de la caché y de la materialización',
  'costs:observed': 'Evidencia · volúmenes observados de cada ruta',
  'costs:estimated': 'Evidencia · latencia estimada por el modelo',
  'costs:params': 'Evidencia · parámetros solicitados y aceptados',
  'costs:table': 'Evidencia · costo ilustrativo por ruta y por número de consultas',
  'text:costs': 'Conclusión · lectura del costo y del orden entre rutas',
  'avail:sources': 'Evidencia · estado de cada fuente (responde, no responde, tiempo agotado)',
  'avail:result': 'Evidencia · estado y resultado de la consulta con la caída elegida',
  'avail:incident': 'Evidencia · indicador, completitud, reintentos y latencia del incidente',
  'text:availability': 'Conclusión · lectura de la caída y explicación del incidente',
  'sec:decision': 'Evidencia · rol, política aplicada y consulta efectiva',
  'sec:result': 'Evidencia · resultado entregado tras la política (agregado o detalle enmascarado)',
  'sec:exposure': 'Evidencia · columnas personales presentes en el motor fuera de la fuente',
  'sec:optimization': 'Evidencia · la misma solicitud con cada optimización',
  'sec:cache': 'Evidencia · caché con contexto de autorización: aciertos, fallos y denegaciones',
  'text:security': 'Conclusión · lectura de la política y motivos de una denegación',
  'lineage:value': 'Evidencia · cifra elegida y marca de reconstrucción',
  'lineage:provenance': 'Evidencia · registros de origen que contribuyen a la cifra',
  'lineage:execution': 'Evidencia · operadores que transformaron los registros y dónde corrieron',
  'lineage:versions': 'Evidencia · versión, lectura y modificación de cada tabla leída',
  'text:lineage': 'Conclusión · lectura del linaje de la cifra',
  'hybrid:table': 'Evidencia · cifras de cada combinación (bytes, datos viejos, latencia, costo, disponibilidad)',
  'hybrid:best': 'Conclusión · marca de la opción con la mejor cifra según el criterio',
  'text:hybrid': 'Conclusión · cuál es la mejor opción según el criterio elegido',
  'lab:params': 'Evidencia · parámetros solicitados y aceptados, y la predicción registrada',
  'lab:result': 'Evidencia · resultado del motor con los parámetros aceptados',
  'text:lab': 'Conclusión · comparación de la predicción con el resultado',
  'text:step': 'Conclusión · explicación pedagógica del operador (siempre oculta con el candado)',
};

// ── Cifras del motor ────────────────────────────────────────────────────────
const integ = runFor('integration', 'left', 'none');
const fedPlain = runFor('federation', 'left', 'none');
const fedFull = runFor('federation', 'left', 'full');
const eq = equivalenceFor('left', 'none');
const diff = joinDifference('federation', 'full');

const byCity = (r: RunResult) => r.result.rows.map((row) => `${row.city} ${row.transacciones}/${fmt(Number(row.ventas))}`).join('; ');
const stepOf = (r: RunResult, id: string) => r.steps.find((s) => s.node.id === id)!;
const names = (rel: Relation) => rel.columns.map((c) => c.name);
const pct = (from: number, to: number) => Math.round((1 - to / from) * 100);
const totals = totalsOf(integ.result);

const snapshot = Object.entries(integ.snapshot.versions).map(([k, v]) => `${k} v${v}`).join(', ');
const querySourceTouches = integ.steps.filter((s) => s.node.phase === 'query' && s.node.location === 'source').length;

/** Operadores delegados por fuente (nombre corto del operador), tal como los marca el planificador. */
const pushedBySource = (() => {
  const by = new Map<string, string[]>();
  for (const s of fedFull.steps) if (s.node.pushed) by.set(s.node.system, [...(by.get(s.node.system) ?? []), s.node.id.split(':')[0]]);
  return [...by].map(([sys, ops]) => `${sys}: ${ops.join(', ')}`).join('; ');
})();
const engineSideAgg = fedFull.steps.find((s) => s.node.op === 'aggregate' && s.node.location === 'federation-engine' && s.node.id.startsWith('pagg:'));
const pushedCount = fedFull.steps.filter((s) => s.node.pushed).length;

const erpIn = stepOf(integ, 'load:project:erp');
const union = stepOf(integ, 'load:union');
const bytes = {
  plain: fedPlain.metrics.observed.bytesTransferred, full: fedFull.metrics.observed.bytesTransferred,
};

/**
 * Banco de preguntas de esta vertical (capítulos 1, 3 y 4). Cada respuesta se compone con cifras de las ejecuciones del
 * motor (`runFor`), nunca escritas a mano: si el dominio cambia, la respuesta cambia (y las pruebas lo vigilan).
 */
const BASE_QUESTIONS: readonly IvfQuestion[] = [
  /* ── 1. Fundamentos ──────────────────────────────────────────────────── */
  {
    id: 'q-ivf-misma-cifra', chapter: 1,
    objective: 'Verificar que integración y federación dan el mismo resultado lógico sobre la misma instantánea.',
    context: 'Dos equipos entregan el informe de ventas por ciudad: uno consulta la copia del almacén y el otro consulta las fuentes en el momento.',
    prompt: 'Compare las dos rutas en el comparador: ¿qué total de transacciones y de ventas entrega cada una y por qué coinciden?',
    answer: `Las dos rutas entregan ${totals.transacciones} transacciones por ${fmt(totals.ventas)} (${byCity(integ)}). Coinciden porque leen la misma instantánea (${snapshot}) y aplican la misma consulta; la referencia independiente, calculada con bucles simples y sin planificador, da el mismo resultado${eq.equal ? '' : ' (¡atención: el motor ya no verifica la equivalencia!)'}.`,
    why: 'Integración y federación solo difieren en dónde y cuándo se mueven los datos, no en lo que significa la consulta. Si entre la carga y la consulta cambiara una fuente, las cifras podrían diferir: eso es un problema de vigencia, no de lógica.',
    misconceptions: [
      'Creer que la federación devuelve cifras distintas, «más actuales», aunque lea la misma instantánea.',
      'Suponer que la copia introduce errores por sí misma.',
      'Tomar cualquier diferencia entre rutas por un error del motor: puede ser vigencia (capítulo 9).',
    ],
    demo: 'Capítulo 1, pestaña «Comparador»: compare la tabla por ciudad de cada ruta y lea la marca de equivalencia. Después recorra las dos variantes en el plan hasta el último operador.',
    evidence: ['routes:table', 'result:table'], reveals: ['routes:equivalence'],
  },
  {
    id: 'q-ivf-federar-copia', chapter: 1,
    objective: 'Explicar cuándo se paga el movimiento de datos en cada ruta.',
    context: 'Alguien afirma que la federación «no copia datos» y que por eso no mueve nada.',
    prompt: 'Compare los bytes que cruzan la red en cada ruta, separando carga y consulta. ¿Qué ruta evita transferir datos?',
    answer: `Ninguna. La integración mueve ${plural(integ.metrics.observed.rowsTransferred, 'fila', 'filas')} y ${fmt(integ.metrics.observed.loadBytes)} B en la carga y ${fmt(integ.metrics.observed.queryBytes)} B durante la consulta; la federación, sin delegación, mueve ${plural(fedPlain.metrics.observed.rowsTransferred, 'fila', 'filas')} y ${fmt(fedPlain.metrics.observed.queryBytes)} B en la consulta. Cambia cuándo se paga: una vez al sincronizar frente a cada consulta.`,
    why: 'Federar evita mantener una copia, no el movimiento de datos. Reducir lo que viaja exige delegar operadores a la fuente (capítulos 6 y 7); en este capítulo no hay delegación.',
    misconceptions: [
      'Confundir «sin copia persistente» con «sin transferencia».',
      'Mirar solo los bytes de la consulta y olvidar los de la carga.',
      'Creer que la integración tiene costo de red en cada consulta.',
    ],
    demo: 'Capítulo 1: en «Comparador» lea los bytes de carga y de consulta de cada ruta; abra Métricas (M) en cada variante del plan.',
    evidence: ['routes:table', 'metrics:observed'], reveals: ['text:phases'],
  },
  {
    id: 'q-ivf-latencia-comparable', chapter: 1,
    objective: 'Interpretar una latencia estimada sin atribuirle más de lo que mide.',
    context: `El modelo estima la consulta integrada en ${fmtMs(integ.metrics.estimated.latencyMs)} ms y la consulta federada, sin delegación, en ${fmtMs(fedPlain.metrics.estimated.latencyMs)} ms.`,
    prompt: '¿Se puede concluir que integrar es más rápido? ¿Qué falta en la comparación?',
    answer: `No. La latencia de consulta integrada (${fmtMs(integ.metrics.estimated.latencyMs)} ms) no incluye la carga previa, estimada en ${fmtMs(integ.metrics.estimated.loadLatencyMs)} ms; la federada (${fmtMs(fedPlain.metrics.estimated.latencyMs)} ms) lo hace todo en la consulta. Qué ruta conviene depende de cuántas consultas atiende cada sincronización y de cuán vigente debe ser el dato. Además son estimaciones del modelo, no mediciones.`,
    why: 'La integración traslada el costo a la carga; la federación lo paga en cada consulta. Comparar solo la fase de consulta esconde la mitad del costo. Y toda latencia de este simulador sale de un modelo con supuestos declarados.',
    misconceptions: [
      '«Integrar siempre es más rápido» (o «federar siempre es más rápido»).',
      'Leer una latencia estimada como si fuera una medición.',
      'Sumar el trabajo de todas las ramas en lugar de seguir el camino crítico.',
    ],
    demo: 'Capítulo 1: en Métricas (M) compare, para cada variante, la latencia de consulta, la de carga y la suma de trabajo.',
    evidence: ['routes:table', 'metrics:estimated'], reveals: ['text:latency'],
  },

  /* ── 3. Integración materializada ────────────────────────────────────── */
  {
    id: 'q-ivf-fases', chapter: 3,
    objective: 'Distinguir lo que ocurre en la fase de carga y en la de consulta de una integración.',
    context: 'El diagrama de la integración separa dos fases. La consulta de ventas por ciudad ya terminó una vez.',
    prompt: '¿Qué cruza la red en la carga y qué cruza en la consulta? ¿Cuántas fuentes toca la fase de consulta?',
    answer: `En la carga cruzan la red ${plural(integ.metrics.observed.rowsTransferred, 'fila', 'filas')} (${fmt(integ.metrics.observed.loadBytes)} B) y se materializan fact_sales (${plural(stepOf(integ, 'load:mat:fact').output.rows.length, 'fila', 'filas')}) y dim_customer (${plural(stepOf(integ, 'load:mat:dim').output.rows.length, 'fila', 'filas')}). La consulta mueve ${fmt(integ.metrics.observed.queryBytes)} B y toca ${querySourceTouches} fuentes: solo lee la copia del DWH.`,
    why: 'En la integración materializada el trabajo con las fuentes ocurre al sincronizar. La consulta es rápida y estable, pero tan vigente como la última carga.',
    misconceptions: [
      'Creer que la consulta integrada vuelve a leer las fuentes.',
      'Olvidar que la copia solo se actualiza al sincronizar.',
      'Confundir materializar con consultar: materializar es guardar la copia física.',
    ],
    demo: 'Capítulo 3: avance hasta el último operador de carga (Materialize dim_customer) y después hasta el final. Compare los bytes de carga y de consulta en Métricas (M).',
    evidence: ['plan:locations', 'metrics:observed'], reveals: ['text:phases'],
  },
  {
    id: 'q-ivf-canonico', chapter: 3,
    objective: 'Explicar por qué se unifica el esquema antes de apilar las fuentes.',
    context: 'El ERP nombra distinto las mismas columnas que la tienda en línea y trae columnas que la consulta no necesita.',
    prompt: 'Observe el operador «Modelo canónico» del ERP: ¿cuántas columnas entran y cuántas salen? ¿Cuántas filas entrega después el UNION ALL?',
    answer: `La factura del ERP entra con ${erpIn.input[0].columns.length} columnas (${names(erpIn.input[0]).join(', ')}) y sale con ${erpIn.output.columns.length} (${names(erpIn.output).join(', ')}). Con el mismo esquema, el UNION ALL de las dos fuentes entrega ${plural(union.output.rows.length, 'fila', 'filas')} (${union.input.map((r) => r.rows.length).join(' + ')}).`,
    why: 'Sin un esquema común no se puede apilar: la proyección al modelo canónico renombra y descarta lo que sobra. Es el trabajo de integración que la federación repite en cada consulta.',
    misconceptions: [
      'Pensar que UNION ALL «adivina» la correspondencia entre columnas con distinto nombre.',
      'Creer que el modelo canónico copia todas las columnas de origen.',
      'Suponer que UNION ALL elimina duplicados (los conserva).',
    ],
    demo: 'Capítulo 3: seleccione el operador «Modelo canónico de ERP de ventas en tienda» y lea la entrada, el resultado intermedio y las columnas.',
    evidence: ['step:output', 'plan:locations'], reveals: ['text:step'],
  },

  /* ── 4. Federación y virtualización ──────────────────────────────────── */
  {
    id: 'q-ivf-delegado', chapter: 4,
    objective: 'Identificar qué operadores se delegan a cada fuente y cuáles corre el motor federado.',
    context: 'La variante «Con delegación» pide a cada conector que haga lo que su motor admite.',
    prompt: '¿Qué operadores se delegan? ¿Qué agregación parcial corre en el motor federado y por qué? ¿Cuántos bytes viajan?',
    answer: `Se delegan ${pushedCount} operadores (${pushedBySource}). ${engineSideAgg ? `La agregación parcial de ${engineSideAgg.node.id.split(':')[1]} corre en el motor federado porque ese conector no agrega.` : ''} Viajan ${fmt(bytes.full)} B frente a ${fmt(bytes.plain)} B sin delegación (−${pct(bytes.plain, bytes.full)} %).`,
    why: 'Cada conector declara sus capacidades; el planificador delega solo lo que admiten y registra cada decisión. Delegar reduce lo que viaja, pero lo que el conector no sabe hacer se hace después de transferir.',
    misconceptions: [
      'Suponer que todas las fuentes pueden agregar.',
      'Creer que delegar cambia el resultado (solo cambia dónde se calcula).',
      'Ignorar las columnas que la proyección delegada deja fuera de la red.',
    ],
    demo: 'Capítulo 4, variante «Con delegación»: recorra los operadores marcados «delegado» y compárelos con los del motor federado; abra las decisiones del planificador.',
    evidence: ['plan:locations', 'step:output'], reveals: ['plan:decisions'],
  },
  {
    id: 'q-ivf-sin-delegar', chapter: 4,
    objective: 'Contrastar bytes y latencia estimada con y sin delegación.',
    context: 'La variante «Sin delegación» transfiere cada tabla completa al motor federado.',
    prompt: 'Cambie entre «Con delegación» y «Sin delegación» y compare bytes y latencia estimada de consulta. ¿Delegar reduce ambos?',
    answer: `Los bytes pasan de ${fmt(bytes.plain)} B sin delegación a ${fmt(bytes.full)} B con ella (−${pct(bytes.plain, bytes.full)} %), pero la latencia estimada de consulta es ${fmtMs(fedPlain.metrics.estimated.latencyMs)} ms sin delegar y ${fmtMs(fedFull.metrics.estimated.latencyMs)} ms delegando: delegar reduce lo que viaja, no necesariamente el tiempo. El camino crítico lo marca la fuente más lenta, y el trabajo delegado corre con el costo por fila de cada conector.`,
    why: 'La latencia sigue el camino crítico del plan, no la suma de bytes. Una optimización que reduce la transferencia puede dejar intacta la latencia si la rama más lenta no cambia.',
    misconceptions: [
      '«Delegar el filtro siempre reduce la latencia».',
      'Equiparar menos bytes con menos tiempo.',
      'Leer la latencia estimada como una medición.',
    ],
    demo: 'Capítulo 4: use el selector de variante y observe Métricas (M): bytes observados y latencia estimada de cada variante.',
    evidence: ['metrics:observed', 'metrics:estimated'], reveals: ['text:latency'],
  },
  {
    id: 'q-ivf-inner-diferencia', chapter: 4,
    objective: 'Explicar la diferencia entre LEFT JOIN e INNER JOIN en el resultado.',
    context: 'El informe por ciudad usa LEFT JOIN con la dimensión de clientes del CRM.',
    prompt: 'Cambie el conmutador a INNER JOIN. ¿Qué cambia en el resultado y es un error?',
    answer: `INNER devuelve ${diff.inner.transacciones} transacciones por ${fmt(diff.inner.ventas)} frente a ${diff.left.transacciones} por ${fmt(diff.left.ventas)} con LEFT: desaparece el grupo «${diff.unmatchedLabel}» (${plural(diff.dropped.transacciones, 'transacción', 'transacciones')}, ${fmt(diff.dropped.ventas)}), la de ${diff.unmatchedCustomers.join(', ')}, que no tiene cliente en el CRM. No es un error: LEFT conserva lo que no tiene pareja e INNER solo lo que la tiene.`,
    why: 'Los dos joins responden preguntas distintas. Con LEFT el total del informe coincide con el de las transacciones; con INNER se descartan, sin avisar, las que no se pueden clasificar.',
    misconceptions: [
      '«LEFT JOIN e INNER JOIN deberían coincidir; si no, hay un error».',
      'Creer que INNER «pierde» datos por un fallo del motor.',
      'Olvidar que la diferencia es un cliente sin correspondencia.',
    ],
    demo: 'Capítulo 4: en el panel «Resultado» alterne LEFT e INNER con el motor ya terminado y lea el aviso de diferencia.',
    evidence: ['result:table'], reveals: ['text:difference'],
  },
];

/** Todas las preguntas del módulo: capítulos 1, 3 y 4 (este archivo) y 2, 5 a 8 (exploradores). */
export const QUESTIONS: readonly IvfQuestion[] = [...BASE_QUESTIONS, ...EXPLORER_QUESTIONS, ...OPERATE_QUESTIONS, ...GOVERN_QUESTIONS];

/** Preguntas de un capítulo. */
export const questionsOf = (chapterId: number): readonly IvfQuestion[] => QUESTIONS.filter((q) => q.chapter === chapterId);

/**
 * Claves de elementos que hay que ocultar con el candado: la unión de lo que revelan las preguntas del capítulo menos la
 * evidencia que cualquiera de ellas necesita (si dos preguntas chocan, la evidencia gana: ocultar lo que una pregunta
 * necesita para responder la vuelve imposible). Sin candado no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly IvfQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((q) => q.chapter === chapterId);
  const evidence = new Set(own.flatMap((q) => q.evidence));
  return new Set(own.flatMap((q) => q.reveals).filter((k) => !evidence.has(k)));
}

