import type { PipelineConfig } from '../../domain';
import { RESPONSIBILITIES, ROLE_LABEL } from '../../domain/l5-governance';
import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

const cdc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'log-cdc', ...p }) as PipelineConfig;
const MANUAL = { at: 45000, key: 'T002', importe: 1 };
const DUPLICATE = { queue: { duplicateOffsets: [5] } };
const SCHEMA = { schemaChanges: [{ atLsn: 10, kind: 'add-optional' }] };

export const CH15_VARIANTS: readonly ChapterVariant[] = [
  { id: 'inc-sin-borrados', label: 'Incremental sin borrados', scriptId: 'base', primary: 'incremental',
    note: 'Una eliminación que la consulta incremental no ve deja una clave de más en el destino: enseña la categoría de excedente («sobra») y su diferencia monetaria, con CDC al lado como referencia.',
    strategies: [
      { id: 'incremental', label: 'Incremental sin detección de borrados', lockedLabel: 'Estrategia incremental', config: { strategy: 'incremental', deleteHandling: 'none' } },
      { id: 'cdc', label: 'CDC basado en log', config: { strategy: 'log-cdc' } },
    ] },
  { id: 'edicion-manual', label: 'Edición manual en el destino', scriptId: 'base',
    note: 'Una escritura fuera de la canalización (incidente 18) deja una clave con un valor distinto que ningún evento corrige: enseña la categoría «distinta» y que el pipeline sano no se autorrepara.',
    strategies: [{ id: 'cdc', label: 'CDC con una edición manual en el destino', lockedLabel: 'CDC (configuración del destino)', config: cdc({ manualTargetEdit: MANUAL }) }] },
  { id: 'append-duplicado', label: 'Append con evento duplicado', scriptId: 'base', primary: 'append',
    note: 'El mismo evento entregado dos veces con escritura append duplica filas; con escritura versionada no: enseña la categoría «duplicada» y que la política de escritura la evita.',
    strategies: [
      { id: 'append', label: 'Escritura append', config: cdc({ ...DUPLICATE, consumer: { applyPolicy: 'append' } }) },
      { id: 'versioned', label: 'Escritura versionada', config: cdc({ ...DUPLICATE, consumer: { applyPolicy: 'versioned-upsert' } }) },
    ] },
  { id: 'bloqueo-esquema', label: 'Bloqueo por esquema', scriptId: 'base', primary: 'strict',
    note: 'Un consumidor estricto bloquea ante un esquema nuevo y la reconciliación no emite veredicto: enseña «no evaluable» y que la ausencia de veredicto no equivale a cero divergencias.',
    strategies: [
      { id: 'strict', label: 'Consumidor estricto', lockedLabel: 'Consumidor A', config: cdc({ ...SCHEMA, consumer: { schema: 'strict' } }) },
      { id: 'tolerant', label: 'Consumidor tolerante', lockedLabel: 'Consumidor B', config: cdc({ ...SCHEMA, consumer: { schema: 'tolerant' } }) },
    ] },
];

const R_INC = runVariant(CH15_VARIANTS[0]);
const R_MAN = runVariant(CH15_VARIANTS[1]);
const R_APP = runVariant(CH15_VARIANTS[2]);
const R_SCH = runVariant(CH15_VARIANTS[3]);
const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const keys = (s: StrategyFacts, status: 'missing' | 'extra' | 'different' | 'duplicate' | 'pending'): string => (s.keysByStatus[status] ?? []).join(', ') || '—';
const WHO = (c: keyof typeof RESPONSIBILITIES): string => ROLE_LABEL[RESPONSIBILITIES[c].decides ?? 'platform'];

/** Una frase por estrategia, derivada de sus conteos por categoría; sin veredicto nunca se informa como 0. */
function brief(s: StrategyFacts): string {
  if (s.counts === null) return `«${s.label}» no es evaluable: no hay veredicto ni diferencia (y eso no equivale a 0 divergencias)`;
  const cats = (['missing', 'extra', 'different', 'duplicate', 'pending'] as const).filter((c) => (s.counts as NonNullable<typeof s.counts>)[c] > 0)
    .map((c) => `${(s.counts as NonNullable<typeof s.counts>)[c]} ${RECON_LABEL[c]} (${keys(s, c)})`);
  return cats.length === 0 ? `«${s.label}»: todas las claves coinciden con el origen (diferencia 0 COP)` : `«${s.label}»: ${cats.join(', ')}, con una diferencia de ${fmtDiff(s.diffCOP ?? 0)} COP`;
}

export const ch15: ChapterModule = {
  chapter: {
    id: 15, title: 'Reconciliación y gobernanza', status: 'available',
    objective: 'Clasificar las divergencias por clave entre el destino y el estado esperado del oráculo y asignar a cada categoría su responsable de decisión, su acción y la evidencia que debe adjuntarse.',
    guide: '¿Qué categoría tiene cada clave que no coincide, cuánto dinero difiere y quién debe decidir qué hacer?',
    intro: 'La reconciliación compara, clave por clave, lo que el destino contiene con lo que el origen confirmado debería haber producido, calculado por un oráculo independiente de la canalización. Cada clave cae en una categoría (coincide, falta, sobra, valor distinto, duplicada, pendiente o no evaluable) y la diferencia monetaria resume el efecto en COP. La categoría no repara nada: dice qué ocurrió y a quién le corresponde decidir. Recorra las cuatro variantes y, en la vista Gobernanza, relacione cada categoría con su responsable, su acción y su evidencia.',
    prerequisite: 'Capítulos 1 a 14; simulador Medallion (gobernanza).',
    variants: CH15_VARIANTS, stage: 'recon-matrix', stages: ['recon-matrix', 'recon-governance'],
    listings: ['recon-key'],
    conclusion: (f) => `Al corte ${fmtInt(f.cutAt)} ms el origen confirmado tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP. ${f.strategies.map(brief).join('. ')}. La categoría dice qué ocurrió, no por qué: cada una tiene quien decide, quien ejecuta y una evidencia que adjuntar, y una reconciliación sin divergencias solo prueba que la copia es fiel, no que el dato sea de buena calidad.`,
    limitations: [
      'Principio general: la reconciliación verifica la fidelidad de la copia frente al origen; no sustituye las validaciones de calidad (validez, unicidad de negocio, completitud), que se hacen aparte.',
      'Decisión del escenario: el reparto de responsabilidades (propietario del origen, equipo de plataforma, data steward) es una asignación ilustrativa y razonada; en una organización real los roles y los umbrales los fija su política de gobierno de datos.',
      'Decisión del escenario: el estado esperado lo calcula un oráculo que aplica las transacciones confirmadas del guion; en producción el esperado sale de una lectura consistente del origen o de sumas de control, con sus propios costos y retrasos.',
      'Decisión del escenario: «pendiente» se muestra a mitad de la reproducción (cambios confirmados aún no aplicados); en el corte final de estas variantes no hay claves pendientes, y «no evaluable» exige un destino bloqueado o un conector en recovery-required.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece por la variante «Incremental sin borrados» y pida predecir la categoría y la diferencia en COP antes de abrir la matriz.',
      'Avance a mitad de la reproducción de una variante con CDC: algunas claves aparecen como pendientes (todavía no aplicadas) y no son una divergencia.',
      'En «Edición manual» pregunte por qué un CDC sano no corrige la clave: no hay cambios nuevos en el origen que lo obliguen.',
      'En «Append con evento duplicado» compare las dos escrituras: la política de escritura decide si el duplicado se vuelve una fila.',
      'En «Bloqueo por esquema» insista en que sin veredicto no hay cifras: ni 0 divergencias ni coincidencia.',
      'Abra la vista Gobernanza en cada variante y pida justificar quién decide y qué evidencia adjuntaría antes de leer la tabla.',
    ],
  },
  elementKeys: {
    'governance:table': 'Conclusión · responsabilidad y acción por categoría en la vista Gobernanza',
  },
  questions: [
    q('q15-1', 15, '¿Qué categoría tiene la clave divergente de la carga incremental sin detección de borrados, cuántos COP difiere y quién decide la acción?',
      'Clasificar una divergencia por clave, medir su diferencia monetaria y asignar quién decide.',
      'La carga incremental y CDC copian el mismo origen, en el que una fila fue eliminada. Antes de abrir la matriz, decida qué ve la reconciliación en cada destino.',
      'Lleve la reproducción al final, abra la Matriz y mire la clave marcada en la estrategia incremental; luego abra Gobernanza.',
      `La clave ${keys(pick(R_INC.facts, 'incremental'), 'extra')} está en el destino y el origen ya no la tiene: categoría «${RECON_LABEL.extra}», con una diferencia de ${fmtDiff(pick(R_INC.facts, 'incremental').diffCOP ?? 0)} COP; CDC no diverge (${pick(R_INC.facts, 'cdc').counts?.extra ?? 0} excedentes). Decide ${WHO('extra')} (si la eliminación debe propagarse), con consulta al propietario del origen, y la plataforma corrige la captura de borrados.`,
      'La categoría no es solo una etiqueta: determina quién tiene la autoridad (aquí, una regla de borrado) y qué evidencia debe adjuntarse (la eliminación en el origen y el mecanismo que no la capturó).',
      ['Creer que el destino tiene un error de cálculo.', 'Creer que lo decide solo el equipo técnico que mantiene el pipeline.'],
      ['metrics:volume'], ['recon:verdict', 'governance:table', 'metrics:reconcile', 'narrative:why'],
      [fmtDiff(pick(R_INC.facts, 'incremental').diffCOP ?? 0), RECON_LABEL.extra]),
    q('q15-2', 15, 'Alguien edita T002 directamente en el destino y el pipeline CDC sigue sano. ¿Qué categoría muestra la reconciliación, por qué el CDC no la corrige y quién decide el valor correcto?',
      'Distinguir una divergencia manual de un fallo del pipeline y asignar quién decide el valor correcto.',
      'A mitad de la ejecución una persona cambia el importe de una fila del destino fuera de la canalización. El origen no vuelve a tocar esa clave.',
      'Elija la variante «Edición manual», lleve la reproducción al final y compare el valor esperado con el del destino en la Matriz.',
      `La clave ${keys(pick(R_MAN.facts, 'cdc'), 'different')} aparece como «${RECON_LABEL.different}»: el destino tiene un valor que el origen no confirmó, con una diferencia de ${fmtDiff(pick(R_MAN.facts, 'cdc').diffCOP ?? 0)} COP. El CDC no la repara porque no hay un cambio nuevo en el origen que genere un evento. Decide ${WHO('different')} (el origen es la fuente de verdad); la plataforma restaura con un snapshot consistente.`,
      'Un pipeline correcto solo propaga cambios del origen: lo que alguien escribe por fuera queda divergente hasta que alguien lo detecte, y el mecanismo que aquí se modela para detectarlo es la reconciliación.',
      ['Creer que CDC mantiene el destino igual al origen pase lo que pase.', 'Creer que el valor del destino debe prevalecer porque es más reciente.'],
      ['metrics:volume'], ['recon:verdict', 'governance:table', 'metrics:reconcile', 'narrative:why'],
      [fmtDiff(pick(R_MAN.facts, 'cdc').diffCOP ?? 0), RECON_LABEL.different]),
    q('q15-3', 15, 'El mismo evento llega dos veces a un consumidor con escritura append y a otro con escritura versionada. ¿Qué categoría aparece en cada uno y cuánto suma la diferencia?',
      'Relacionar la categoría «duplicada» con la política de escritura del consumidor y con su efecto monetario.',
      'La cola entrega por duplicado un evento. Dos consumidores, uno que agrega filas y otro que aplica por versión, procesan la misma cola.',
      'Elija «Append con evento duplicado», lleve la reproducción al final y compare las dos columnas de la Matriz.',
      `Con append quedan ${pick(R_APP.facts, 'append').counts?.duplicate ?? 0} claves duplicadas (${keys(pick(R_APP.facts, 'append'), 'duplicate')}) y la diferencia es ${fmtDiff(pick(R_APP.facts, 'append').diffCOP ?? 0)} COP; con escritura versionada todas coinciden (${fmtDiff(pick(R_APP.facts, 'versioned').diffCOP ?? 0)} COP). Decide ${WHO('duplicate')}, porque la idempotencia es del consumidor, y el steward mide cuánto distorsionó los totales.`,
      'La duplicación no es un defecto del dato sino del mecanismo de escritura: la misma entrega repetida es inocua con una escritura idempotente y se vuelve dinero de más con append.',
      ['Creer que la cola nunca entrega dos veces.', 'Creer que el duplicado se arregla borrando filas sin cambiar la escritura.'],
      ['metrics:volume', 'metrics:events'], ['recon:verdict', 'governance:table', 'metrics:reconcile', 'narrative:why'],
      [fmtDiff(pick(R_APP.facts, 'append').diffCOP ?? 0), keys(pick(R_APP.facts, 'append'), 'duplicate')]),
    q('q15-4', 15, 'Un consumidor estricto bloquea ante un esquema nuevo. ¿Qué devuelve la reconciliación y por qué no equivale a «0 divergencias»?',
      'Interpretar «no evaluable» y no confundir la ausencia de veredicto con la ausencia de divergencias.',
      'El productor cambia el esquema a mitad del log. Dos consumidores lo leen: uno estricto y otro tolerante.',
      'Elija «Bloqueo por esquema», lleve la reproducción al final y compare las dos columnas de la Matriz y de las métricas.',
      `El destino del consumidor estricto queda ${RECON_LABEL['not-evaluable']}: no hay veredicto, ni conteo por categoría, ni diferencia (las métricas de reconciliación muestran su motivo, no 0). El tolerante sí es evaluable: ${pick(R_SCH.facts, 'tolerant').counts ? `${(pick(R_SCH.facts, 'tolerant').counts?.missing ?? 0) + (pick(R_SCH.facts, 'tolerant').counts?.different ?? 0)} claves divergentes` : 'sin veredicto'} y ${fmtDiff(pick(R_SCH.facts, 'tolerant').diffCOP ?? 0)} COP. Decide ${WHO('not-evaluable')}, que restablece las condiciones, con consulta al propietario del origen sobre el contrato de esquema.`,
      'Sin comparación posible no hay evidencia a favor ni en contra: declarar «0 divergencias» certificaría un destino que nadie verificó.',
      ['Creer que bloqueado significa sin errores.', 'Creer que la ausencia de veredicto se puede mostrar como 0.'],
      ['metrics:events'], ['recon:verdict', 'governance:table', 'metrics:reconcile', 'narrative:why'],
      [RECON_LABEL['not-evaluable'], 'sin veredicto']),
  ],
};
