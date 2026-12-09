import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

/** Dos cargas completas: la primera al inicio y la segunda al corte. Con `failAfterRows` la segunda falla a mitad (la primera tiene menos filas). */
const LOAD_ATS = [500, 42_000];
const FAIL_AFTER = 5;
const JUSTIFY_SCRIPT = 'Usa el guion con T010 (una fila más) para que la segunda carga tenga seis filas y el fallo ocurra a mitad de ella.';

const cfg = (writeMode: 'atomic-replace' | 'append' | 'truncate-insert', fail: boolean) =>
  ({ strategy: 'full-load' as const, writeMode, loadAts: LOAD_ATS, ...(fail ? { failAfterRows: FAIL_AFTER } : {}) });

export const CH3_VARIANTS: readonly ChapterVariant[] = [
  {
    id: 'atomic', label: 'Reemplazo atómico', scriptId: 'ties', primary: 'atomic',
    note: `Línea base correcta: cada carga se escribe en una tabla temporal y se publica de una vez. ${JUSTIFY_SCRIPT}`,
    strategies: [{ id: 'atomic', label: 'Reemplazo atómico (tabla temporal)', config: cfg('atomic-replace', false) }],
  },
  {
    id: 'append', label: 'Añadir el snapshot al destino', scriptId: 'ties', primary: 'append',
    note: 'Cambia solo la forma de escribir: la segunda carga se añade a lo ya publicado. Enseña claves duplicadas y la eliminación que no se retira, que el reemplazo atómico evita.',
    strategies: [{ id: 'append', label: 'Añadir al destino (append)', config: cfg('append', false) }],
  },
  {
    id: 'fail', label: 'Fallo a mitad de la segunda carga', scriptId: 'ties', primary: 'truncate',
    note: 'Compara dos formas de escribir ante el mismo fallo (incidente 20): vaciar e insertar deja publicado un estado parcial y el reemplazo atómico descarta la tabla temporal. Sin esta variante no se vería por qué importa publicar en un solo paso.',
    strategies: [
      { id: 'truncate', label: 'Vaciar e insertar (sin tabla temporal)', config: cfg('truncate-insert', true) },
      { id: 'atomic-fail', label: 'Reemplazo atómico (tabla temporal)', config: cfg('atomic-replace', true) },
    ],
  },
];

const F = Object.fromEntries(CH3_VARIANTS.map((v) => [v.id, runVariant(v)])) as Record<string, ReturnType<typeof runVariant>>;
const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const keys = (s: StrategyFacts, st: 'missing' | 'extra' | 'different' | 'duplicate'): string => (s.keysByStatus[st] ?? []).join(', ') || '—';
const cop = (n: number | null): string => fmtDiff(n ?? 0);
const APPEND = pick(F.append.facts, 'append');
const TRUNC = pick(F.fail.facts, 'truncate');
const ATOM_FAIL = pick(F.fail.facts, 'atomic-fail');
const EXP = F.atomic.facts;

export const ch03: ChapterModule = {
  chapter: {
    id: 3, title: 'Full Load', status: 'available',
    objective: 'Predecir el estado del destino de una carga completa con reemplazo atómico, con append del snapshot y ante un fallo a mitad de la carga, y explicar qué ve quien consulta la tabla publicada.',
    guide: '¿Qué contiene la tabla publicada mientras la carga está en curso y cuando la carga falla?',
    prerequisite: 'Capítulo 2 (Cambios operacionales): INSERT, UPDATE y DELETE sobre la tabla de origen.',
    intro: 'La carga completa lee toda la tabla de origen con una lectura consistente (todas las filas al mismo corte) y la escribe en el destino. Hay tres formas de escribir: reemplazar la tabla con una tabla temporal publicada en un solo paso, añadir el snapshot a lo ya cargado o vaciar el destino e insertar fila a fila. Aquí se hacen dos cargas (a los 500 ms y al corte) para ver qué conserva cada forma de lo anterior.',
    variants: CH3_VARIANTS,
    stage: 'fullload', stages: ['fullload', 'diagram', 'compare', 'recon'],
    listings: ['l1-cargas'],
    conclusion: (f) => {
      const cut = `${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP`;
      if (f.strategies.some((s) => s.id === 'append')) {
        const s = pick(f, 'append');
        return `Con append la segunda carga se añade a la primera: el destino deja ${s.rows} filas y ${fmtInt(s.sum)} COP frente a ${cut} del origen al corte (${fmtInt(f.cutAt)} ms), una diferencia de ${cop(s.diffCOP)} COP. Las claves ${keys(s, 'duplicate')} están repetidas y ${keys(s, 'extra')} se eliminó en el origen pero la primera carga la dejó y nadie la retira. Se leyeron ${s.rowsRead ?? 0} filas entre las dos cargas y ninguna de ellas corrigió a la anterior.`;
      }
      if (f.strategies.some((s) => s.id === 'truncate')) {
        const t = pick(f, 'truncate'); const a = pick(f, 'atomic-fail');
        return `La segunda carga falla tras leer ${FAIL_AFTER} de las ${f.expectedRows} filas; el origen tiene ${cut} al corte. Con vaciar e insertar el destino ya estaba vaciado y queda publicado con ${t.rows} filas y ${fmtInt(t.sum)} COP (falta ${keys(t, 'missing')}; diferencia ${cop(t.diffCOP)} COP): un estado intermedio que nadie decidió publicar. Con reemplazo atómico la tabla temporal se descarta y el destino conserva la primera carga: ${a.rows} filas y ${fmtInt(a.sum)} COP, ${cop(a.diffCOP)} COP respecto del origen, un estado antiguo pero que existió completo (claves desactualizadas: ${keys(a, 'different')}; ${keys(a, 'extra')} sobra; ${keys(a, 'missing')} faltan).`;
      }
      const s = pick(f, 'atomic');
      return `Con reemplazo atómico cada carga se escribe en una tabla temporal y se publica de una vez: tras la segunda el destino tiene ${s.rows} filas y ${fmtInt(s.sum)} COP, igual que el origen al corte (${cut}, diferencia ${cop(s.diffCOP)} COP). Mientras se lee, la tabla publicada no cambia. El precio es leer la tabla completa en cada carga: ${s.rowsRead ?? 0} filas leídas en total (${f.expectedRows} en la segunda).`;
    },
    limitations: [
      'Principio general: en PostgreSQL el intercambio de tablas se hace con RENAME dentro de una transacción (o con particiones o vistas); los lectores concurrentes se bloquean un instante. Aquí se modela la publicación como un solo paso, sin bloqueos.',
      'Decisión del escenario: la carga es una lectura consistente al corte (equivalente a REPEATABLE READ); no se simulan cargas concurrentes con escrituras del origen ni particiones.',
      'Decisión del escenario: el fallo se produce tras un número fijo de filas leídas (sin reintento); el estado publicado tras un fallo real depende de la herramienta de carga.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir cuántas filas tendrá la tabla publicada tras la segunda carga con cada forma de escribir.',
      'Variante de reemplazo atómico: siga las operaciones de lectura; la tabla publicada no cambia hasta la operación de publicación.',
      'Variante de append: compare la tabla publicada con el origen clave por clave (claves repetidas y la eliminada que sigue).',
      'Variante de fallo: avance fila a fila y detenga la reproducción tras la tercera inserción; pregunte qué ve hoy quien consulte la tabla publicada en cada estrategia.',
      'En la matriz de reconciliación compare la categoría de cada clave; la categoría se muestra con texto e icono, no solo con color.',
    ],
  },
  questions: [
    q('q3-1', 3, `Con la carga que añade el snapshot (append), ¿cuántas filas tiene el destino tras la segunda carga y qué claves están repetidas?`,
      'Predecir el destino de una carga con append que no reemplaza lo anterior.',
      'Se hacen dos cargas completas, a los 500 ms y al corte, y la segunda se añade a la tabla ya cargada. Antes de reproducir, estime las filas y las claves repetidas.',
      'Elija la variante de append y lleve la reproducción hasta el final; cuente las filas de la tabla publicada.',
      `El destino queda con ${APPEND.rows} filas y ${fmtInt(APPEND.sum)} COP, frente a ${EXP.expectedRows} filas y ${fmtInt(EXP.expectedSum)} COP del origen (${cop(APPEND.diffCOP)} COP). Las claves ${keys(APPEND, 'duplicate')} aparecen dos veces y ${keys(APPEND, 'extra')} sigue presente aunque se eliminó en el origen.`,
      'Append no reemplaza lo anterior: la segunda carga se suma a la primera. Cada clave que ya existía se repite y la que desapareció del origen no se retira.',
      ['Creer que la segunda carga corrige la primera.', 'Creer que una carga completa siempre deja el destino igual al origen.'],
      ['fullload:tables', 'compare:tables', 'metrics:volume'], ['fullload:status', 'narrative:what', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence', 'narrative:why'],
      [cop(APPEND.diffCOP), RECON_LABEL.duplicate]),
    q('q3-2', 3, 'Con vaciar e insertar, ¿qué contiene la tabla publicada justo después de la operación de vaciado y a mitad de la segunda carga?',
      'Observar qué ve un lector durante una carga no atómica y explicar por qué la publicación debe ser un solo paso.',
      'La segunda carga vacía la tabla publicada y luego inserta las filas una a una, cada una con su propio commit. Observe la tabla publicada operación a operación.',
      'En la variante de fallo siga la reproducción desde el final de la primera carga y mire la tabla publicada tras cada inserción.',
      'Tras el vaciado la tabla publicada tiene cero filas y después va ganando una fila por inserción: durante toda la carga cualquier consulta ve un estado intermedio (vacío, luego parcial). Con reemplazo atómico la tabla publicada conserva la carga anterior hasta el intercambio.',
      'La visibilidad de cada paso es lo que distingue las formas de escribir: la que publica fila a fila expone estados que nunca existieron en el origen.',
      ['Creer que el destino solo cambia cuando termina la carga.', 'Creer que vaciar e insertar es equivalente al reemplazo atómico porque el resultado final es el mismo.'],
      ['fullload:tables'], ['fullload:status', 'narrative:what', 'narrative:why', 'compare:divergence', 'recon:verdict', 'metrics:reconcile'],
      ['quien consulte ahora']),
    q('q3-3', 3, `La segunda carga falla tras leer ${FAIL_AFTER} de ${EXP.expectedRows} filas. ¿Qué queda publicado con vaciar e insertar y qué con reemplazo atómico?`,
      'Predecir el destino tras un fallo a mitad de la carga con cada forma de escribir (incidente 20).',
      `La segunda carga falla tras leer ${FAIL_AFTER} filas. Compare las dos tablas publicadas antes de reproducir.`,
      'Elija la variante del fallo y avance hasta la operación de fallo; compare la tabla publicada de las dos estrategias.',
      `Con vaciar e insertar quedan ${TRUNC.rows} filas y ${fmtInt(TRUNC.sum)} COP: ${keys(TRUNC, 'missing')} no llegó a insertarse (${cop(TRUNC.diffCOP)} COP) y nadie lo avisó. Con reemplazo atómico se descarta la tabla temporal y el destino conserva la primera carga: ${ATOM_FAIL.rows} filas y ${fmtInt(ATOM_FAIL.sum)} COP (${cop(ATOM_FAIL.diffCOP)} COP), coherente pero antigua.`,
      'El reemplazo atómico no evita el fallo, evita publicarlo: el destino sigue siendo un estado que existió completo. Vaciar e insertar publica el estado parcial.',
      ['Creer que un fallo siempre deja el destino vacío.', 'Creer que el reemplazo atómico deja el destino igual al origen aunque la carga falle.'],
      ['fullload:tables', 'compare:tables'], ['fullload:status', 'narrative:what', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'narrative:why', 'diagram:divergence'],
      [cop(TRUNC.diffCOP), cop(ATOM_FAIL.diffCOP)]),
  ],
  elementKeys: {
    'fullload:tables': 'Evidencia · lectura consistente, tabla temporal y tabla publicada de la vista Full Load',
    'fullload:status': 'Conclusión · estado de la publicación (parcial, completa, repetida o fallida) y resultado de cada carga',
  },
};
