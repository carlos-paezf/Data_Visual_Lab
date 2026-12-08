import { applyIncident } from '../../domain/incidents';
import { emptyLake } from '../../domain/ingest';
import { runPipeline } from '../../domain/pipeline';
import { EVENTS_V1 } from '../../domain/scenario';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/**
 * Capítulo 10 · Evolución de esquemas (Schema Evolution). La vista `schema` evalúa los siete cambios del anexo D.2 con
 * `evaluateSchemaChange` contra la versión del contrato ANTERIOR al cambio (decisión de la dirección técnica: la base no incluye
 * `canal`). Los siete cambios se eligen en la tabla de casos de la vista; las variantes del capítulo son los tres que tienen una ejecución o una base propia en el motor.
 *
 * Los escenarios `ch10-…` son los que sí tienen contraparte en el motor: `ch10-canal` (I14: el productor añade `canal`) y
 * `ch10-renombre` (I09: el productor renombra `cliente` sin versionar el contrato). El resto de los casos se evalúa sin ejecución
 * propia y se apoya en la base v1.
 */

const initial = { kind: 'initial' as const, deliveries: EVENTS_V1 };

export const ch10: ChapterModule = {
  chapter: {
    id: 10, title: 'Evolución de esquemas', status: 'available', node: 'ingest', segment: ['ingest', 'bronze'],
    objective: 'Evaluar un cambio de esquema (Schema Evolution) contra la versión anterior del contrato y los consumidores, y decidir si es compatible, exige una migración o es bloqueante.',
    guide: '¿Contra qué versión del contrato se evalúa el cambio y a quién rompe?',
    intro: 'Un esquema cambia aunque nadie lo planee: el productor añade, renombra o elimina columnas. Esta vista evalúa cada cambio contra la versión del contrato anterior al cambio (aquí, C-INGESTA-BRONZE sin la columna canal), su modo de compatibilidad, el formato de la fuente y las columnas que lee cada consumidor. El modo del contrato y el consumidor estricto son perillas: muévalas y observe cuándo la misma propuesta cambia de decisión.',
    variants: [
      { id: 'opcional', label: 'Añadir la columna opcional canal', note: 'El productor añade canal (texto, opcional). El motor ejecuta v1 con la columna presente en las ventas.', scenarioId: 'ch10-canal' },
      { id: 'obligatoria', label: 'Añadir canal como columna obligatoria, sin valor por defecto', note: 'Propuesta de contrato: canal obligatoria. Sin ejecución propia en el motor (base v1).', scenarioId: 'v1' },
      { id: 'renombre-sin-alias', label: 'Renombrar cliente a client_id (un consumidor la lee sin alias)', note: 'Propuesta de contrato: cliente → client_id; el productor lo envía sin versionar y el motor lo recibe.', scenarioId: 'ch10-renombre' },
    ],
    stage: 'schema', stages: ['schema', 'diagram'],
    conclusion: 'Un cambio de esquema se evalúa contra la versión anterior del contrato, su modo de compatibilidad, el formato de la fuente y los consumidores que lo leen: la misma propuesta puede ser compatible, exigir una migración o ser bloqueante. Añadir una columna opcional no es compatible por definición.',
    limitations: [
      'Decisión del escenario: la base contra la que se evalúa no incluye la columna canal, aunque C-INGESTA-BRONZE v1.0 la conserva como opcional por el incidente I14. Es una decisión de la dirección técnica para poder evaluar su alta.',
      'Solo el alta de canal y el renombramiento de cliente tienen una ejecución propia en el motor; los demás casos parten de la base v1 y se evalúan con la función de compatibilidad, sin ejecutar la migración. El código de migración es ilustrativo.',
      'Decisión del escenario: una entrega con el contrato incompatible (I09) se rechaza en la ingestión y su contenido no se conserva (capítulo 2). La recuperación exige un alias o una migración y la reentrega.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece por «Añadir la columna opcional canal» y active el consumidor estricto: la misma propuesta cambia de decisión. Añadir una columna no es compatible por definición, depende del contrato y de quién la lee.',
      'La evaluación siempre es contra la versión anterior al cambio: la interfaz muestra la versión evaluada. C-INGESTA-BRONZE v1.0 conserva canal como opcional porque lo necesita el incidente I14; para evaluar su alta se parte del esquema sin canal.',
      'El renombramiento de cliente tiene dos variantes: con alias (migración) y con un consumidor que la usa sin alias (bloqueante). El tercer caso (incompatible) combina varios cambios.',
      'CSV no admite anidamiento: el mismo campo anidado cambia de decisión al cambiar el formato de la fuente.',
      'La migración SQL es una ilustración del dialecto SQL genérico (cercano a Spark SQL / Delta Lake); la aplicación solo simula estos conceptos y no ejecuta SQL.',
    ],
  },
  scenarios: {
    'ch10-canal': { label: 'v1 con la columna opcional canal añadida por el productor (I14)', accepts: [], run: () => runPipeline(emptyLake(), applyIncident('I14', initial)) },
    'ch10-renombre': { label: 'v1 con cliente renombrado a client_id por el productor, sin versionar el contrato (I09)', accepts: [], run: () => runPipeline(emptyLake(), applyIncident('I09', initial)) },
  },
  elementKeys: {
    'schema:versions': 'Evidencia · contrato y versión evaluados, esquema anterior y esquema propuesto',
    'schema:consumers': 'Evidencia · consumidores del contrato y columnas que cada uno lee (con o sin alias, estrictos o no)',
    'schema:decision': 'Conclusión · compatibilidad del cambio (compatible, migración, bloqueante), sus razones y los consumidores afectados',
    'schema:migration': 'Conclusión · transformaciones necesarias y código de migración',
    'schema:matrix': 'Conclusión · tabla comparativa de las decisiones de todos los casos',
  },
  questions: [
    q('q10-1', 10, 'El productor añade la columna opcional canal. ¿Basta con que sea opcional para decir que el cambio es compatible?',
      'Justificar la decisión sobre una columna nueva a partir del modo del contrato y de los consumidores, sin darla por compatible por defecto.',
      'El contrato C-INGESTA-BRONZE declara compatibilidad backward y hay dos consumidores. Un tercero, el tablero, valida el esquema columna por columna.',
      'Abra «Añadir la columna opcional canal». Compare la decisión sin y con el consumidor estricto, y cambie el modo del contrato a «none».',
      'No siempre. Una columna opcional nueva es compatible con el histórico y con los consumidores tolerantes cuando el contrato garantiza compatibilidad (backward). Si el contrato no declara garantías (none) o algún consumidor valida el esquema de forma estricta, la misma columna exige migración y coordinar el despliegue. La decisión depende del contrato, del consumidor y del formato, no de la forma del cambio.',
      'Evaluar contra la versión anterior del contrato y los consumidores reales evita enseñar la regla falsa «añadir columnas siempre es seguro»: el consumidor estricto es el que la contradice.',
      ['Creer que añadir una columna es compatible siempre.', 'Evaluar el cambio contra la versión nueva del contrato en vez de la anterior.'],
      ['schema:versions', 'schema:consumers'], ['schema:decision', 'schema:matrix', 'schema:migration', ...ALL_CONCLUSIONS]),
    q('q10-2', 10, 'Se propone que canal sea obligatoria, sin valor por defecto. ¿Qué hay que hacer antes de publicarla?',
      'Describir la secuencia de migración que evita romper el histórico cuando una columna nueva es obligatoria.',
      'Las filas ya almacenadas en Bronze no traen canal; los consumidores existentes no la esperan.',
      'Abra «Añadir canal como columna obligatoria» y lea las transformaciones necesarias y el código de migración.',
      'Migrar en pasos: añadir canal como opcional, rellenar el histórico (backfill) con un valor acordado y solo entonces marcarla obligatoria. Hacerla obligatoria de inmediato dejaría el histórico fuera del contrato y rompería a los consumidores que no la envían.',
      'Obligatoria significa que toda fila debe traerla; el histórico no la trae. La migración convierte el cambio en una secuencia de cambios compatibles.',
      ['Creer que bastaría con editar el contrato.', 'Rellenar el histórico después de marcarla obligatoria.'],
      ['schema:versions', 'schema:consumers'], ['schema:decision', 'schema:migration', 'schema:matrix', ...ALL_CONCLUSIONS]),
    q('q10-3', 10, 'importe pasa de texto a decimal. ¿Qué decisión corresponde y qué transformación exige?',
      'Distinguir un cambio de tipo que se resuelve con una migración de uno bloqueante y nombrar la transformación necesaria.',
      'Bronze conserva el importe como texto de origen («100.000»); Silver lo convierte con una regla de formato.',
      'Abra «Cambiar el tipo de importe de texto a decimal», lea la transformación y vuelva a evaluar con el modo «full».',
      'Es una migración: se añade una columna nueva, se puebla con un CAST desde el texto, se revisan las filas no convertibles (cuarentena) y se sustituye la columna. Con un contrato en modo «full», que exige poder leer en ambos sentidos, el mismo cambio pasa a ser bloqueante para los consumidores que usan la columna.',
      'Un cambio de tipo no se lee igual antes y después: hace falta convertir y validar. El modo del contrato decide si se tolera una transición o se bloquea.',
      ['Creer que el cambio es compatible porque «un número se parece al texto».', 'Olvidar las filas que no se pueden convertir.'],
      ['schema:versions', 'schema:consumers'], ['schema:decision', 'schema:migration', 'schema:matrix', ...ALL_CONCLUSIONS]),
    q('q10-4', 10, 'El productor renombra cliente como client_id. ¿Qué decisión corresponde si un consumidor la lee con alias y cuál si otro la lee sin alias?',
      'Decidir sobre un renombramiento a partir de las columnas que usa cada consumidor y de si las lee con alias.',
      'ventas_detalle y ventas_por_ciudad leen cliente. En un caso ambos la leen a través de un alias; en el otro, la leen directamente.',
      'Compare las variantes «con alias» y «un consumidor la lee sin alias»; observe la lista de consumidores afectados.',
      'Con alias, es una migración: se mantiene el alias mientras los consumidores migran al nombre nuevo y luego se retira. Si algún consumidor la lee sin alias, el cambio es bloqueante hasta que migre: se rompería. Es el mismo renombramiento con dos decisiones distintas; lo que cambia es el consumidor, no el cambio.',
      'La evaluación depende de quién usa la columna y cómo. El alias compra tiempo; no leerla con alias convierte el cambio en una ruptura.',
      ['Creer que un renombramiento siempre es bloqueante o siempre migrable.', 'Revisar solo el contrato y no a los consumidores.'],
      ['schema:versions', 'schema:consumers'], ['schema:decision', 'schema:migration', 'schema:matrix', ...ALL_CONCLUSIONS]),
    q('q10-5', 10, 'Se propone añadir un campo anidado, cliente.direccion. ¿Qué cambia si la fuente es CSV?',
      'Explicar por qué el formato de la fuente condiciona un cambio de esquema anidado.',
      'La fuente de comercio electrónico envía JSON y la de tiendas físicas envía CSV.',
      'Abra «Añadir el campo anidado cliente.direccion» y alterne el formato de la fuente entre JSON y CSV.',
      'CSV es plano: no admite campos anidados, así que el cambio es bloqueante en esa fuente. En JSON, un campo anidado opcional se ignora en los lectores antiguos y puede ser compatible; con un consumidor estricto o sin garantías de compatibilidad exige migración (aplanar la estructura).',
      'El esquema no es independiente del formato: lo que un formato no puede representar no se arregla con un contrato.',
      ['Creer que cualquier fuente admite estructuras anidadas.', 'Evaluar el cambio sin conocer el formato.'],
      ['schema:versions', 'schema:consumers'], ['schema:decision', 'schema:migration', 'schema:matrix', ...ALL_CONCLUSIONS]),
  ],
};
