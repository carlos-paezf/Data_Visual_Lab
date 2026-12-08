import { incidentById, INCIDENTS } from '../../domain/incidents';
import { emptyLake } from '../../domain/ingest';
import { runPipeline } from '../../domain/pipeline';
import { EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001 } from '../../domain/scenario';
import { scenarioPublishFailure, scenarioV1, type ScenarioResult } from '../../domain/scenarios';
import type { LakeState, PromotionPolicy, RunRequest } from '../../domain/types';
import { ALL_CONCLUSIONS, q, type ChapterModule, type ChapterVariant, SYNTHETIC_LIMIT } from './common';

/**
 * Capítulo 15 · Observabilidad y resiliencia. Siete incidentes clave son variantes (los dieciocho se inyectan desde la vista) más un caso de advertencia. El efecto sale del motor: cada escenario `ch15-iNN` aplica `applyIncident` a la petición del
 * contexto del incidente y ejecuta `runPipeline`; `ch15-iNN-recup` ejecuta además la recuperación declarada por el incidente.
 *
 * Contexto de cada incidente (decisión de este capítulo, para que la consecuencia sea observable):
 *  - I10, I11, I12, I15, I16, I17 e I18 perturban un reproceso (v2) sobre una versión v1 ya publicada: así se observa que la publicación
 *    vigente permanece o cambia de versión.
 *  - I13 perturba un reintento tras el fallo de publicación (escenario `publish-failure`): hay un checkpoint que perder.
 *  - El resto (I01–I09, I14) perturba la ejecución inicial sobre un lago vacío.
 */

const REPROCESS: RunRequest = { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] };
const INITIAL: RunRequest = { kind: 'initial', deliveries: EVENTS_V1 };
const ON_V1: ReadonlySet<string> = new Set(['I10', 'I11', 'I12', 'I15', 'I16', 'I17', 'I18']);

interface Context { readonly from: LakeState; readonly base: RunRequest }
function contextOf(id: string): Context {
  if (id === 'I13') return { from: scenarioPublishFailure().state, base: { kind: 'retry' } };
  if (ON_V1.has(id)) return { from: scenarioV1().state, base: REPROCESS };
  return { from: emptyLake(), base: INITIAL };
}

interface Options { readonly policy?: PromotionPolicy }

function incidentRun(id: string, options: Options): ScenarioResult {
  const def = incidentById(id)!;
  const { from, base } = contextOf(id);
  return runPipeline(from, def.apply(base, options.policy ? { policy: options.policy } : {}));
}
/** Recuperación declarada por el incidente, aplicada sobre el lago que dejó la ejecución perturbada. */
function recoveryRun(id: string, options: Options): ScenarioResult {
  const def = incidentById(id)!;
  const failed = incidentRun(id, options);
  const { base } = contextOf(id);
  const request = (def.recover ?? ((b: RunRequest) => ({ ...b, kind: 'retry' as const })))(base);
  return runPipeline(failed.state, { ...request, policy: options.policy ?? def.defaultPolicy });
}

const lower = (id: string): string => id.toLowerCase();
const scenarios = Object.fromEntries(INCIDENTS.flatMap((d) => [
  [`ch15-${lower(d.id)}`, { label: `${d.id} · ${d.name}`, accepts: ['policy'] as const, run: (o: Options) => incidentRun(d.id, o) }],
  // I13 es en sí mismo el reintento que recupera: no hay una segunda ejecución de recuperación.
  ...(d.id === 'I13' ? [] : [[`ch15-${lower(d.id)}-recup`, { label: `${d.id} · recuperación`, accepts: ['policy'] as const, run: (o: Options) => recoveryRun(d.id, o) }]]),
])) as NonNullable<ChapterModule['scenarios']>;

/**
 * Incidentes que el capítulo ofrece como variante (el reproductor y el diagrama los ejecutan operación por operación). Los dieciocho
 * se pueden inyectar desde la vista, que ejecuta el escenario `ch15-iNN` correspondiente; se limita el número de variantes para que
 * recorrer todas las posiciones de todas las variantes siga siendo asequible (véase `tests/medallion-module.test.ts`).
 */
const KEY_INCIDENTS: readonly string[] = ['I12', 'I11', 'I13'];
const incidentVariants: readonly ChapterVariant[] = KEY_INCIDENTS.flatMap((id) => {
  const d = incidentById(id)!;
  const base: ChapterVariant = { id: lower(d.id), label: `${d.id} · ${d.name}`, note: `Se inyecta ${d.id} (${d.layer}): ${d.cause}.`, scenarioId: `ch15-${lower(d.id)}` };
  return d.id === 'I02'
    ? [base, { id: 'i02-block', label: 'I02 · Fuente stores indisponible, con la política block-all', note: 'Misma perturbación que I02, pero con política block-all en lugar de reject-affected.', scenarioId: 'ch15-i02', options: { policy: 'block-all' as const } }]
    : [base];
});

export const ch15: ChapterModule = {
  chapter: {
    id: 15, title: 'Observabilidad y resiliencia', status: 'available', node: 'consumption', segment: ['silver', 'gold', 'publish'],
    objective: 'Inyectar un incidente (I01–I18), diagnosticarlo con las métricas, los incidentes registrados y los checkpoints, y comprobar que la publicación atómica deja intacta la versión vigente y que el reintento reanuda desde un checkpoint.',
    guide: '¿Qué ve el consumidor cuando una ejecución falla y cómo se recupera el pipeline?',
    intro: 'Observar es poder responder qué pasó y qué quedó publicado. Esta vista deriva sus indicadores del motor (no de números escritos a mano), separa las medidas reales de las estimaciones pedagógicas y deja inyectar cada uno de los dieciocho incidentes del catálogo con su causa, capa, política, consecuencia, evidencia, recuperación e impacto en la publicación y el linaje. Una advertencia no es un fallo: registra evidencia sin cambiar el resultado. No es un simulador de DataOps completo.',
    variants: [
      ...incidentVariants,
      { id: 'sin-idempotencia', label: 'v3 sin protecciones de idempotencia (registro de advertencias)', note: 'Reentrega de EV-0009 sin idempotencia en la ingestión y con escritura append.', scenarioId: 'non-idempotent' },
    ],
    stage: 'observability', stages: ['observability', 'diagram'],
    conclusion: 'Observar es poder responder qué pasó y qué quedó publicado: una ejecución fallida deja intacta la versión vigente, sus indicadores aparecen «no disponibles» (nunca en cero) y el reintento reanuda desde un punto de control válido o, si este es dudoso, reprocesa desde Bronze con el mismo resultado. Una advertencia deja evidencia sin cambiar el resultado, y un total plausible puede esconder un duplicado.',
    limitations: [
      'Decisión del escenario: ante un rechazo técnico en la ingestión (I09) el contenido rechazado no se conserva; solo queda la recepción con su motivo. Una zona de rechazo permitiría reprocesarlo sin pedir la reentrega a la fuente.',
      'Decisión del escenario: cada incidente se inyecta en un contexto fijo (I10, I11, I12 y de I15 a I18 sobre un reproceso v2; I13 sobre un reintento; el resto sobre la carga inicial). Otro contexto podría dar otra consecuencia.',
      'Es una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas ni paneles de infraestructura, y las estimaciones (antigüedad en minutos simulados) no son medidas reales.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece por I12: la versión vigente permanece y el reintento reanuda desde el checkpoint de Silver, sin recalcularlo. Compare con I10 e I11, que fallan antes (Silver) y reprocesan Silver desde el checkpoint de Bronze.',
      'I13 es el reintento con el checkpoint perdido: el motor lo descarta y reprocesa desde Bronze; la idempotencia da el mismo resultado.',
      'Las métricas de una ejecución fallida o bloqueada se muestran «no disponible», nunca 0: un 0 se leería como «sin ventas». Las estimaciones (antigüedad en minutos simulados) se rotulan como estimadas.',
      'Una advertencia (severity warning, por ejemplo duplicado de negocio entre lotes) no cambia el resultado ni la compuerta; un incidente sí. Compárelo con la variante sin idempotencia.',
      'La política elegida cambia la consecuencia: compare I02 con reject-affected (publicación incompleta rotulada) y con block-all (ejecución bloqueada).',
      'Los dieciocho incidentes se inyectan desde el catálogo de la vista; siete son además variantes del capítulo para recorrerlos operación por operación en el reproductor y el diagrama.',
      'Es una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas ni paneles de infraestructura.',
    ],
  },
  scenarios,
  elementKeys: {
    'obs:incident': 'Evidencia · causa, capa afectada y política del incidente inyectado',
    'obs:metrics': 'Evidencia · indicadores del motor de la ejecución y del lago (medidos y estimados)',
    'obs:checkpoints': 'Evidencia · checkpoints de la ejecución (capa, versión y validez)',
    'obs:state': 'Conclusión · estado de la ejecución, consecuencia, evidencia registrada y resultado de cada operación',
    'obs:publication': 'Conclusión · impacto en la publicación (versión vigente antes y después, candidato)',
    'obs:lineage': 'Conclusión · impacto en el linaje de la versión vigente y de los candidatos',
    'obs:recovery': 'Conclusión · recuperación y resultado de la ejecución de recuperación',
    'obs:severity': 'Conclusión · clasificación de cada registro de la ejecución como advertencia o incidente',
  },
  questions: [
    q('q15-1', 15, 'La escritura de Gold falla al publicar la versión nueva (I12). ¿Qué versión ven los consumidores y qué hace el reintento?',
      'Predecir el efecto de un fallo de publicación sobre la versión vigente y describir cómo el reintento reanuda desde un checkpoint.',
      'El reproceso v2 calcula el candidato de Gold sin errores, pero la escritura atómica falla justo al publicar.',
      'Con I12 inyectado, lea el impacto en la publicación; luego observe la recuperación y los checkpoints.',
      'Los consumidores siguen viendo la versión vigente anterior (@1, 280.000): la publicación es atómica, así que el candidato fallido no reemplaza a nada. La ejecución queda «fallida» y el candidato, en estado fallido. El reintento no recalcula Silver: reanuda desde el checkpoint válido de Silver y publica el candidato como una versión nueva (@3, 400.000), porque el candidato fallido consumió el número @2.',
      'La publicación atómica separa calcular de publicar: un fallo al escribir deja intacto lo que ya estaba publicado, y los checkpoints evitan rehacer lo que ya terminó bien.',
      ['Creer que un fallo deja a medias la versión publicada.', 'Creer que el reintento reproceso todo desde cero.', 'Creer que el número de versión del candidato fallido se reutiliza.'],
      ['obs:incident', 'obs:checkpoints', 'obs:metrics'], ['obs:publication', 'obs:state', 'obs:recovery', ...ALL_CONCLUSIONS]),
    q('q15-2', 15, 'Falla la escritura de Silver (I11). ¿Se ve afectada la publicación vigente y desde dónde se reanuda?',
      'Distinguir qué permanece intacto y desde qué checkpoint se reanuda cuando falla una capa intermedia.',
      'El reproceso v2 limpia y valida los registros, pero la escritura de la versión de Silver falla.',
      'Inyecte I11 y compare con I12: lea la consecuencia y los checkpoints disponibles.',
      'No: el Silver anterior y la publicación vigente no cambian, porque nada llegó a Gold ni se publicó. La ejecución queda fallida con el checkpoint de Bronze válido, y el reintento reanuda desde Bronze (la capa que sí terminó). En I12, en cambio, ya existe el checkpoint de Silver y el reintento reanuda desde él, sin recalcular Silver.',
      'Cada capa deja un checkpoint al terminar; el reintento reanuda desde el último válido, así que dónde falla decide cuánto se rehace.',
      ['Creer que el fallo de Silver deja Gold a medias.', 'Creer que siempre se reanuda desde la misma capa.'],
      ['obs:incident', 'obs:checkpoints'], ['obs:publication', 'obs:state', 'obs:recovery', ...ALL_CONCLUSIONS]),
    q('q15-3', 15, 'Se pierde o es inconsistente el checkpoint antes de un reintento (I13). ¿Qué hace el pipeline y qué cifra publica?',
      'Explicar por qué descartar un checkpoint dudoso y reprocesar desde Bronze da el mismo resultado.',
      'Antes del reintento tras el fallo de publicación, el registro del checkpoint desaparece.',
      'Inyecte I13: lea la primera operación del reintento y la cifra publicada.',
      'Descarta el checkpoint (operación «checkpoint descartado») y reprocesa desde Bronze, que es append-only y sigue íntegro. Como la ingesta es idempotente y las reglas son las mismas, el resultado es el mismo que habría dado el reintento con checkpoint: se publica la versión nueva con 400.000. Un checkpoint no es una fuente de verdad, solo un atajo.',
      'Bronze es la única base de reproducción confiable; los checkpoints aceleran, no sustituyen. Que el reproceso dé la misma cifra es la prueba de la idempotencia.',
      ['Creer que sin checkpoint no se puede recuperar.', 'Creer que reprocesar desde Bronze cambia la cifra.'],
      ['obs:incident', 'obs:checkpoints', 'obs:metrics'], ['obs:state', 'obs:publication', 'obs:recovery', ...ALL_CONCLUSIONS]),
    q('q15-4', 15, 'El motor registra un duplicado de negocio entre lotes como advertencia y la ejecución se publica. ¿Por qué no es un fallo y por qué importa?',
      'Diferenciar una advertencia (evidencia que no cambia el resultado) de un incidente que sí cambia la ejecución.',
      'Con la escritura append y sin idempotencia, la reentrega de EV-0009 se cuenta dos veces.',
      'Abra la variante sin protecciones de idempotencia y lea cómo se clasifica cada registro de la ejecución.',
      'Es una advertencia (severity «warning»): deja evidencia de que un registro del lote nuevo repite la clave de negocio de la base, pero no cambia el resultado ni la decisión de la compuerta, así que la ejecución se publica. Importa porque la cifra publicada (440.000) es incorrecta y solo esa advertencia la delata: una advertencia ignorada puede ser un error sin detectar.',
      'No toda señal detiene el pipeline: las advertencias informan y los incidentes cambian el resultado. Ambas deben registrarse y alguien debe revisar las advertencias.',
      ['Creer que una advertencia es un incidente que detiene la ejecución.', 'Creer que una ejecución publicada es una ejecución correcta.'],
      ['obs:incident', 'obs:metrics'], ['obs:severity', 'obs:state', ...ALL_CONCLUSIONS]),
    q('q15-5', 15, 'Una ejecución falla antes de producir resultado. ¿Por qué el panel muestra «no disponible» en aceptados y total en lugar de 0?',
      'Justificar que una métrica de una ejecución fallida o bloqueada no se representa como cero.',
      'Un operador ve el tablero de una ejecución que falló al escribir Silver y pregunta por qué no dice «0».',
      'Inyecte I11 o I12 y compare los indicadores de la ejecución (recibidos, aceptados, total) con los del lago (recepciones, ejecuciones fallidas, checkpoints).',
      'Porque cero es un valor: diría «hubo cero ventas aceptadas». La ejecución no produjo resultado, así que el valor no existe y se muestra «no disponible» con su motivo. Las medidas reales del lago (recepciones, ejecuciones fallidas, checkpoints) sí se muestran porque ocurrieron.',
      'Confundir «sin dato» con «cero» lleva a decisiones equivocadas; el motor lo representa como nulo con motivo y la interfaz respeta esa distinción.',
      ['Creer que una ejecución fallida produce métricas en cero.', 'Creer que una estimación pedagógica es una medida real.'],
      ['obs:incident', 'obs:checkpoints', 'obs:metrics'], ['obs:state', ...ALL_CONCLUSIONS]),
    q('q15-6', 15, 'El productor renombra cliente a client_id sin versionar el contrato (I09). ¿Qué ocurre con las entregas y con la publicación?',
      'Predecir la consecuencia de un contrato incompatible en la ingestión sobre la cobertura y la rotulación de la publicación.',
      'Las entregas del comercio electrónico llegan con un campo no declarado y sin cliente.',
      'Inyecte I09 y lea la consecuencia, la evidencia y la cobertura.',
      'El contrato ingest→bronze rechaza las entregas incompatibles (rechazo técnico) y registra la recepción; no se persiste nada de ellas. Es una decisión del escenario: el registro de recepciones guarda el evento y el motivo, pero no el contenido rechazado, que la fuente debe reenviar. Con lo que sí llegó se publica una versión rotulada INCOMPLETA, con la cobertura de fuentes a la vista. La recuperación es alias o migración del contrato y reentrega de los eventos rechazados.',
      'Rechazar en la frontera protege a Bronze, pero lo que no llega deja un producto parcial: debe rotularse incompleto en vez de presentarse como completo.',
      ['Creer que Bronze guarda lo incompatible «por si acaso».', 'Creer que una publicación parcial es indistinguible de una completa.'],
      ['obs:incident'], ['obs:state', 'obs:publication', 'obs:recovery', ...ALL_CONCLUSIONS]),
  ],
};
