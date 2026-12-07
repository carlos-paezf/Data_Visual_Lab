import { runFor } from '../state/scenario';
import { aggregateRows, capabilityRows, delegableOf, joinCompareFor, joinFor, labFor, physicalSummary, reductionPct, schemaRows, transferRows } from '../state/explore';
import { fmt, joinStrategyLabel, plural, spanishStrategies } from './format';
import type { IvfQuestion } from './questions';

/**
 * Preguntas de los capítulos 2 y 5 a 8. Cada respuesta se compone con cifras que calcula el dominio (`plan`, `run`,
 * `runLab`, `planJoin`); si el dominio cambia, la respuesta cambia y las pruebas lo vigilan.
 */

const caps = capabilityRows();
const fedFull = runFor('federation', 'left', 'full');
const summary = physicalSummary(fedFull);
const plain = physicalSummary(runFor('federation', 'left', 'none'));
const erpDecision = fedFull.plan.decisions.find((d) => d.includes('no agrega')) ?? '';
const personal = ['crm', 'ecommerce', 'erp', 'segments'].flatMap((id) => schemaRows(id).filter((c) => c.classification === 'personal').map((c) => `${id}.${c.table}.${c.column}`));
const erpCanon = schemaRows('erp').filter((c) => c.canonical).map((c) => `${c.column} → ${c.canonical}`);

const pred = transferRows('left', 'predicate', 'filtered');
const sum = (rows: readonly { bytes: number; plainBytes: number; rows: number; plainRows: number }[]) => rows.reduce((a, r) => ({ b: a.b + r.bytes, pb: a.pb + r.plainBytes, r: a.r + r.rows, pr: a.pr + r.plainRows }), { b: 0, pb: 0, r: 0, pr: 0 });
const predSum = sum(pred);
const lab10 = labFor(10, 5);
const lab100 = labFor(100, 5);

const agg = aggregateRows();
const aggYes = agg.filter((a) => a.delegated).map((a) => a.fn.toUpperCase());
const aggNo = agg.filter((a) => !a.delegated);
const avgFull = transferRows('left', 'full', 'avg');
const avgProj = transferRows('left', 'projection', 'avg');
const erpFull = avgFull.find((r) => r.source === 'erp')!;
const erpProj = avgProj.find((r) => r.source === 'erp')!;
const totalFull = avgFull.reduce((a, r) => a + r.bytes, 0);
const totalProj = avgProj.reduce((a, r) => a + r.bytes, 0);

const nm = joinFor('N:M', 'left', 'centralized', 4).outcome!;
const nulls = joinFor('claves-nulas', 'inner', 'centralized', 4).outcome!;
const nullsLeft = joinFor('claves-nulas', 'left', 'centralized', 4).outcome!;
const sc = joinCompareFor('escenario', 'left', 4);
const scMin = sc.reduce((a, b) => (b.totals.externalBytes < a.totals.externalBytes ? b : a));
const scMax = sc.reduce((a, b) => (b.totals.externalBytes > a.totals.externalBytes ? b : a));
const scMins = sc.filter((c) => c.totals.externalBytes === scMin.totals.externalBytes);
const scDelegated =sc.find((c) => c.requested === 'delegated')!;
const scCentral = sc.find((c) => c.requested === 'centralized')!;
const dup = joinFor('escenario-duplicado', 'left', 'centralized', 4).outcome!;
const base = joinFor('escenario', 'left', 'centralized', 4).outcome!;

export const EXPLORER_QUESTIONS: readonly IvfQuestion[] = [
  /* ── 2. Sistemas heterogéneos ────────────────────────────────────────── */
  {
    id: 'q-ivf-delegar-conector', chapter: 2,
    objective: 'Deducir de la matriz de capacidades qué puede delegar cada conector.',
    context: 'El planificador solo delega lo que el conector declara. Las cuatro fuentes no declaran lo mismo.',
    prompt: 'Lea la matriz de capacidades: ¿qué operaciones puede recibir delegadas cada fuente? ¿Cuáles no agregan y cuáles solo filtran por igualdad?',
    answer: `${caps.map((c) => `${c.name}: ${delegableOf(c).join(', ') || 'nada'}`).join('. ')}. No agregan: ${caps.filter((c) => !c.aggregation).map((c) => c.name).join(', ')}. Solo filtran por «=»: ${caps.filter((c) => c.predicate && c.ops.length === 1).map((c) => c.name).join(', ')}. ${caps.some((c) => c.join) ? `Hacen joins en origen: ${caps.filter((c) => c.join).map((c) => c.name).join(', ')}.` : 'Ninguna de las fuentes hace joins en origen.'}`,
    why: 'Cada conector es un sistema distinto con su propio lenguaje. Lo que no declara se hace en el motor federado después de transferir los datos; por eso las capacidades fijan cuánto se puede ahorrar con la delegación.',
    misconceptions: [
      'Suponer que todas las fuentes ejecutan SQL completo.',
      'Creer que una API que filtra por igualdad también filtra por rango.',
      'Pensar que la capacidad de agregar es igual en todos los conectores.',
    ],
    demo: 'Capítulo 2, pestaña «Fuentes»: lea la matriz de capacidades y recorra las cuatro fuentes.',
    evidence: ['sources:caps'], reveals: ['text:delegable', 'plan:decisions'],
  },
  {
    id: 'q-ivf-esquema-erp', chapter: 2,
    objective: 'Relacionar los nombres de columna de una fuente con el modelo canónico e identificar los datos personales.',
    context: 'El ERP nombra distinto las mismas columnas que la tienda en línea. El CRM guarda datos de personas.',
    prompt: 'En el esquema del ERP, ¿cómo se llaman las columnas que la consulta llama amount y customer_id? ¿Qué columnas están marcadas como datos personales?',
    answer: `En el ERP: ${erpCanon.join('; ')}. Datos personales marcados: ${personal.join(', ')}. El nombre canónico es el de la consulta; el del conector es el que ese sistema usa.`,
    why: 'Sin una correspondencia de nombres no se puede apilar fuentes distintas. Marcar los datos personales desde el inicio permite que la seguridad y la gobernanza (capítulos 13 y 14) decidan qué puede ver cada rol.',
    misconceptions: [
      'Suponer que las mismas columnas se llaman igual en todos los sistemas.',
      'Creer que la clasificación de un dato solo importa al final.',
      'Confundir el nombre canónico con el nombre físico de la fuente.',
    ],
    demo: 'Capítulo 2, pestaña «Fuentes»: elija «ERP de ventas en tienda» y lea la tabla de esquema (nombre canónico y clasificación).',
    evidence: ['sources:caps'], reveals: ['text:delegable', 'plan:decisions'],
  },

  /* ── 5. Plan de ejecución ────────────────────────────────────────────── */
  {
    id: 'q-ivf-plan-fisico', chapter: 5,
    objective: 'Contar los operadores del plan físico y ubicar cuáles se delegan a las fuentes.',
    context: 'La consulta lógica es la misma con y sin delegación; el plan físico no lo es.',
    prompt: 'En «Con delegación», ¿cuántos operadores tiene el plan físico, cuántos corren en las fuentes y cuántos están delegados?',
    answer: `${summary.total} operadores: ${summary.atSource} corren en las fuentes, de los cuales ${summary.pushed} están marcados como delegados; ${summary.atEngine} corren en el motor federado y ${summary.network} son transferencias por la red. Sin delegación el plan tiene ${plain.total} operadores: ${plain.pushed} delegados y ${plain.atSource} que corren en la fuente (los Scan).`,
    why: 'El plan lógico solo dice qué se quiere. El plan físico decide dónde corre cada operador y qué se transfiere; esa decisión se apoya en las capacidades de cada fuente.',
    misconceptions: [
      'Pensar que el plan físico es el mismo con y sin delegación.',
      'Creer que el Scan en la fuente cuenta como un operador delegado.',
      'Olvidar que las transferencias también son operadores del plan.',
    ],
    demo: 'Capítulo 5: cambie entre «Con delegación» y «Sin delegación» y cuente los operadores por ubicación en la tabla del plan físico.',
    evidence: ['plan:locations', 'plan:decisions'], reveals: ['text:physical'],
  },
  {
    id: 'q-ivf-decision-erp', chapter: 5,
    objective: 'Justificar una decisión del planificador a partir de la capacidad que falta.',
    context: 'Con delegación completa, la agregación parcial del ERP no se delega.',
    prompt: 'Lea las decisiones del planificador: ¿por qué la agregación parcial del ERP corre en el motor federado?',
    answer: `${erpDecision} Con delegación completa el planificador registra ${plural(fedFull.plan.decisions.length, 'decisión', 'decisiones')}: ${fedFull.plan.decisions.join(' ')}`,
    why: 'Una decisión registrada permite explicar el plan: cita la fuente y la capacidad que falta. Delegar lo que el conector no puede hacer daría un plan inválido; el planificador conserva ese trabajo en el motor federado.',
    misconceptions: [
      'Creer que el planificador ignora las capacidades de los conectores.',
      'Suponer que una agregación siempre se delega si el plan lo pide.',
      'Pensar que las decisiones del planificador son opcionales o no se pueden leer.',
    ],
    demo: 'Capítulo 5: en «Con delegación» abra la lista de decisiones y busque el nodo de agregación parcial del ERP en el plan físico.',
    evidence: ['plan:decisions', 'plan:locations'], reveals: ['text:physical'],
  },

  /* ── 6. Predicate Pushdown ───────────────────────────────────────────── */
  {
    id: 'q-ivf-filtro-bytes', chapter: 6,
    objective: 'Calcular la reducción de filas y bytes al delegar el filtro de la consulta.',
    context: 'La consulta pide solo las ventas con importe de al menos 60.000.',
    prompt: 'Compare «Sin delegación» y «Filtro delegado»: ¿cuántas filas y bytes cruzan la red en total y por fuente?',
    answer: `Sin delegar cruzan ${plural(predSum.pr, 'fila', 'filas')} y ${fmt(predSum.pb)} B; con el filtro delegado, ${plural(predSum.r, 'fila', 'filas')} y ${fmt(predSum.b)} B (${reductionPct(predSum.pb, predSum.b)} % menos). ${pred.map((r) => `${r.name}: ${r.plainRows} → ${plural(r.rows, 'fila', 'filas')}`).join('; ')}. La fuente que no recibe el filtro, el CRM, transfiere lo mismo.`,
    why: 'El filtro delegado descarta filas en la fuente, antes de la red. Solo ahorra en las tablas a las que se aplica y siempre que el conector lo admita.',
    misconceptions: [
      'Creer que el filtro delegado cambia el resultado.',
      'Suponer que el ahorro afecta a todas las fuentes por igual.',
      'Olvidar que la dimensión del CRM no se filtra.',
    ],
    demo: 'Capítulo 6, pestaña «Transferencia»: alterne las dos variantes y lea la tabla por fuente.',
    evidence: ['transfer:table'], reveals: ['text:predicate'],
  },
  {
    id: 'q-ivf-selectividad', chapter: 6,
    objective: 'Relacionar el ahorro de la delegación con la selectividad del filtro.',
    context: `El laboratorio genera ${fmt(lab10.accepted.records)} registros sintéticos y delega el mismo filtro con distinta selectividad.`,
    prompt: 'Compare 10 % y 100 % de selectividad: ¿cuántas filas transfiere el plan con filtro delegado y cuánto ahorra?',
    answer: `Con 10 % transfiere ${plural(lab10.variants[1].transferred, 'fila', 'filas')} de ${fmt(lab10.accepted.records)} y ahorra ${lab10.variants[1].reductionPct} % de los bytes; con 100 % transfiere ${plural(lab100.variants[1].transferred, 'fila', 'filas')} y ahorra ${lab100.variants[1].reductionPct} %. Cuanta más fracción cumple el filtro, menos descarta la fuente.`,
    why: 'El ahorro de la delegación es proporcional a lo que el filtro descarta. Con una selectividad del 100 % no hay nada que descartar: delegar no reduce nada (y puede cargar a la fuente).',
    misconceptions: [
      '«Delegar el filtro siempre reduce la transferencia».',
      'Olvidar que la selectividad es la fracción de filas que cumple el filtro, no la que se descarta.',
      'Suponer que el ahorro no depende de los datos.',
    ],
    demo: 'Capítulo 6, laboratorio: mueva la selectividad del 10 % al 100 % y observe las filas transferidas del plan con filtro delegado.',
    evidence: ['transfer:table'], reveals: ['text:predicate'],
  },

  /* ── 7. Projection y Aggregation Pushdown ────────────────────────────── */
  {
    id: 'q-ivf-avg-parciales', chapter: 7,
    objective: 'Distinguir los agregados que se pueden combinar a partir de parciales de los que no.',
    context: 'El planificador pregunta, para cada función, si sus parciales se pueden combinar sin cambiar el resultado.',
    prompt: 'Lea la tabla de agregados: ¿cuáles se delegan como parciales y cuáles no? ¿Qué ocurre con AVG y con COUNT DISTINCT?',
    answer: `Se delegan: ${aggYes.join(', ')}; AVG se descompone en SUM y COUNT. No se delegan: ${aggNo.map((a) => a.fn.toUpperCase()).join(', ')}${aggNo[0]?.reason ? ` (${aggNo[0].reason})` : ''}.`,
    why: 'Un parcial por fuente solo es válido si combinarlos da el resultado global. SUM, COUNT, MIN y MAX lo cumplen; el promedio también si se transportan suma y conteo; los conteos distintos no, porque el mismo valor puede aparecer en dos fuentes.',
    misconceptions: [
      'Promediar los promedios parciales (da un resultado incorrecto si los grupos tienen tamaños distintos).',
      'Sumar los conteos distintos de cada fuente.',
      'Creer que toda función de agregación se puede delegar.',
    ],
    demo: 'Capítulo 7, pestaña «Transferencia»: lea la tabla de agregados y compare las variantes «Agregación delegada (con AVG)» y «Con COUNT DISTINCT».',
    evidence: ['agg:table', 'transfer:table'], reveals: ['text:aggregation', 'plan:decisions'],
  },
  {
    id: 'q-ivf-erp-no-agrega', chapter: 7,
    objective: 'Explicar qué ocurre con una fuente que no puede agregar cuando se pide agregación delegada.',
    context: 'El ERP filtra y proyecta, pero no agrega.',
    prompt: 'En «Agregación delegada (con AVG)», compare con «Proyección delegada» los bytes del ERP. ¿Se delega su agregación?',
    answer: `No: la agregación parcial del ERP corre en el motor federado. Sus bytes son ${fmt(erpFull.bytes)} B con agregación delegada y ${fmt(erpProj.bytes)} B con solo proyección (operadores delegados al ERP: ${erpFull.pushed.join(', ') || 'ninguno'}).`,
    why: 'El planificador delega solo lo que el conector declara. Un conector que no agrega transfiere filas proyectadas y el motor federado hace el resto.',
    misconceptions: [
      'Suponer que la agregación delegada afecta a todas las fuentes.',
      'Creer que la proyección delegada implica agregación.',
      'Ignorar las decisiones del planificador al interpretar los bytes.',
    ],
    demo: 'Capítulo 7: alterne las variantes y compare, en la tabla por fuente, la fila del ERP.',
    evidence: ['transfer:table'], reveals: ['text:aggregation', 'plan:decisions'],
  },
  {
    id: 'q-ivf-agregar-no-siempre', chapter: 7,
    objective: 'Comprobar con cifras que delegar la agregación no siempre reduce los bytes.',
    context: 'Los parciales de un promedio llevan más de una columna (suma y conteo).',
    prompt: 'Compare el total de bytes de «Proyección delegada» y «Agregación delegada (con AVG)». ¿Cuál transfiere menos?',
    answer: `«Proyección delegada» transfiere ${fmt(totalProj)} B y «Agregación delegada (con AVG)» ${fmt(totalFull)} B en total: ${totalFull < totalProj ? 'la agregación reduce más' : totalFull === totalProj ? 'transfieren lo mismo' : 'la agregación transfiere más'}. Con tablas tan pequeñas, los parciales (suma y conteo por cliente) casi no reducen filas y añaden columnas.`,
    why: 'La agregación delegada reduce filas si hay muchas filas por grupo; con pocas filas por clave y varias columnas de parciales puede transferir más. Se decide con cifras, no por principio.',
    misconceptions: [
      '«Agregar en origen siempre reduce lo que viaja».',
      'Ignorar el tamaño de los datos al elegir qué delegar.',
      'Medir solo filas y olvidar las columnas de los parciales.',
    ],
    demo: 'Capítulo 7, pestaña «Transferencia»: compare la fila «Total» de las variantes «Proyección delegada» y «Agregación delegada (con AVG)».',
    evidence: ['transfer:table'], reveals: ['text:aggregation', 'plan:decisions'],
  },

  /* ── 8. Joins distribuidos ───────────────────────────────────────────── */
  {
    id: 'q-ivf-cardinalidad-nm', chapter: 8,
    objective: 'Predecir cuántas filas devuelve un join con claves repetidas en ambos lados.',
    context: 'En el caso «Muchos a muchos», la clave C1 aparece varias veces en cada lado.',
    prompt: 'Con LEFT JOIN en ese caso, ¿cuántas filas devuelve y cuántas tenía la izquierda? ¿Por qué hay más?',
    answer: `Devuelve ${plural(nm.stats.resultRows, 'fila', 'filas')} frente a ${plural(nm.stats.leftRows, 'fila izquierda', 'filas izquierdas')} (multiplicación ${String(Math.round(nm.stats.fanOut * 100) / 100).replace('.', ',')}): cardinalidad ${nm.stats.cardinality}, con una clave que se repite hasta ${nm.stats.maxLeftPerKey} veces a la izquierda y ${nm.stats.maxRightPerKey} a la derecha. Cada fila izquierda se empareja con todas las derechas de su clave.`,
    why: 'En un join, las filas por clave son el producto de las filas izquierdas y derechas con esa clave. Si ambos lados repiten la clave, el resultado crece y cualquier suma posterior se infla.',
    misconceptions: [
      'Esperar que un join devuelva siempre tantas filas como la izquierda.',
      'Ignorar las claves repetidas de la dimensión (el caso del cliente duplicado).',
      'Creer que el tipo de estrategia cambia el número de filas.',
    ],
    demo: 'Capítulo 8, pestaña «Joins»: elija «Muchos a muchos», LEFT y lea las cardinalidades y los pares emparejados.',
    evidence: ['joins:stats'], reveals: ['text:joins'],
  },
  {
    id: 'q-ivf-claves-nulas', chapter: 8,
    objective: 'Explicar por qué una clave nula no empareja ni siquiera con otra clave nula.',
    context: 'En el caso «Claves nulas», ambos lados tienen filas con clave NULL.',
    prompt: 'Compare INNER y LEFT en ese caso: ¿cuántas filas devuelve cada uno y cuántas claves nulas hay?',
    answer: `INNER devuelve ${plural(nulls.stats.resultRows, 'fila', 'filas')} y LEFT ${plural(nullsLeft.stats.resultRows, 'fila', 'filas')}. Hay ${nulls.stats.nullKeysLeft} claves nulas a la izquierda y ${nulls.stats.nullKeysRight} a la derecha, y ${plural(nulls.stats.matchedLeft, 'fila izquierda', 'filas izquierdas')} con pareja: NULL no es igual a NULL, así que esas filas no emparejan; LEFT las conserva con valores vacíos.`,
    why: 'La comparación con NULL no da verdadero. Por eso una clave nula nunca encuentra pareja: en INNER desaparece la fila y en LEFT se conserva sin datos de la derecha.',
    misconceptions: [
      'Creer que NULL = NULL empareja las filas.',
      'No contar las filas con clave nula al validar un join.',
      'Suponer que LEFT y INNER dan lo mismo si hay claves nulas.',
    ],
    demo: 'Capítulo 8: elija «Claves nulas», alterne INNER y LEFT y lea la fila «NULL (no empareja)» de la tabla de claves.',
    evidence: ['joins:stats'], reveals: ['text:joins'],
  },
  {
    id: 'q-ivf-estrategia-crm', chapter: 8,
    objective: 'Elegir la estrategia de join que menos transfiere y explicar por qué otra no es posible.',
    context: 'En el escenario, los hechos ya están en el motor federado y la dimensión vive en el CRM, que no hace joins.',
    prompt: 'Compare las seis estrategias en «Escenario: hechos y CRM»: ¿cuál mueve menos bytes por la red? ¿Qué ocurre con «Delegado»?',
    answer: `${scMins.length === 1 ? `Mueve menos bytes «${joinStrategyLabel(scMins[0].requested)}»` : `Mueven lo mínimo (${scMins.map((c) => `«${joinStrategyLabel(c.requested)}»`).join(', ')})`}: ${fmt(scMin.totals.externalBytes)} B por la red, frente a ${fmt(scMax.totals.externalBytes)} B de la que más mueve («${joinStrategyLabel(scMax.requested)}»). La estrategia centralizada mueve ${fmt(scCentral.totals.externalBytes)} B. «Delegado» ${scDelegated.fallback ? `no es posible (${spanishStrategies(scDelegated.fallback.reason).replace(/[.\s]+$/, '')}) y se aplica «${joinStrategyLabel(scDelegated.used)}»` : 'se aplica'}. Con el cliente C01 duplicado el mismo join devuelve ${plural(dup.stats.resultRows, 'fila', 'filas')} en lugar de ${base.stats.resultRows}.`,
    why: 'Delegar un join exige que ambas relaciones vivan en la misma fuente y que esta lo declare. Si no, el planificador vuelve a la estrategia centralizada y lo registra.',
    misconceptions: [
      'Suponer que cualquier fuente puede ejecutar un join.',
      'Creer que la estrategia que mueve menos bytes es siempre la más rápida.',
      'Ignorar que una clave duplicada en la dimensión cambia el resultado.',
    ],
    demo: 'Capítulo 8: en «Escenario: hechos y CRM» pulse las seis estrategias y lea la tabla comparativa.',
    evidence: ['joins:transfers'], reveals: ['text:joins'],
  },
];
