import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { deleteRecords } from '../../domain/l1-mechanisms';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts, type StrategySpec } from './common';

const NONE: StrategySpec = { id: 'none', label: 'Sin tratamiento (DELETE físico)', config: { strategy: 'incremental', deleteHandling: 'none' } };
const SOFT: StrategySpec = { id: 'soft', label: 'Borrado lógico (deleted + updated_at)', config: { strategy: 'incremental', deleteHandling: 'soft-delete' } };
const TOMB: StrategySpec = { id: 'tombstone', label: 'Tabla de eliminados (tombstone)', config: { strategy: 'incremental', deleteHandling: 'tombstone-table' } };
const CDC: StrategySpec = { id: 'cdc', label: 'CDC basado en log', config: { strategy: 'log-cdc' } };
/** El borrado lógico solo sirve si la aplicación actualiza `updated_at`: C103 no lo hace. */
const SOFT_SKIP: StrategySpec = { id: 'soft-skip', label: 'Borrado lógico sin actualizar updated_at', lockedLabel: 'Borrado lógico (segunda configuración)', config: { strategy: 'incremental', deleteHandling: 'soft-delete', source: { appSkipsUpdatedAt: ['C103'] } } };
const FOUR = [NONE, SOFT, TOMB, CDC];
const NOTE_COMMON = 'Los cuatro tratamientos del DELETE de C103 se evalúan sobre el mismo guion y se comparan en la misma vista; lo que cambia es cuál conduce la reproducción.';

export const CH9_VARIANTS: readonly ChapterVariant[] = [
  { id: 'none', label: 'Seguir el DELETE sin tratamiento', scriptId: 'base', primary: 'none', strategies: FOUR,
    note: `${NOTE_COMMON} Seguir el polling sin tratamiento (incidente 5) muestra que ninguna consulta devuelve la fila eliminada.` },
  { id: 'soft', label: 'Seguir el borrado lógico', scriptId: 'base', primary: 'soft', strategies: [NONE, SOFT, SOFT_SKIP, TOMB, CDC],
    note: `${NOTE_COMMON} Añade una quinta tarjeta con el borrado lógico en el que la aplicación no actualiza updated_at, porque es la condición de la que depende esta técnica y sin ella falla igual que el DELETE físico.` },
  { id: 'tombstone', label: 'Seguir la tabla de eliminados', scriptId: 'base', primary: 'tombstone', strategies: FOUR,
    note: `${NOTE_COMMON} Seguir la tabla de eliminados muestra que la clave sale de la tabla de negocio pero queda registrada en otra, que se consulta con el mismo cursor.` },
  { id: 'cdc', label: 'Seguir la captura mediante el log', scriptId: 'base', primary: 'cdc', strategies: FOUR,
    note: `${NOTE_COMMON} Seguir el log muestra el evento de borrado con la imagen anterior: la eliminación no necesita una marca en la tabla.` },
];

const R = Object.fromEntries(CH9_VARIANTS.map((v) => [v.id, runVariant(v)])) as Record<string, ReturnType<typeof runVariant>>;
const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const cop = (n: number | null): string => fmtDiff(n ?? 0);
const keys = (s: StrategyFacts, st: 'missing' | 'extra' | 'different' | 'duplicate'): string => (s.keysByStatus[st] ?? []).join(', ') || '—';
const read = (s: StrategyFacts): number => s.rowsRead ?? 0;
const SOFT_F = R.soft.facts;
const N = pick(SOFT_F, 'none'); const S = pick(SOFT_F, 'soft'); const SK = pick(SOFT_F, 'soft-skip'); const T = pick(SOFT_F, 'tombstone'); const C = pick(SOFT_F, 'cdc');
const DEL = deleteRecords(R.cdc.primary.run)[0];
const SKIP_UPDATED_AT = ((SOFT_SKIP.config as { source?: { appSkipsUpdatedAt?: string[] } }).source?.appSkipsUpdatedAt ?? [])[0];

export const ch09: ChapterModule = {
  chapter: {
    id: 9, title: 'Eliminaciones', status: 'available',
    objective: 'Comparar el DELETE físico, el borrado lógico, la tabla de eliminados (tombstone) y la captura mediante el log, y explicar qué huella deja cada uno y cuál lectura la detecta.',
    guide: '¿Qué deja un DELETE para que alguien pueda enterarse de que la fila ya no existe?',
    intro: 'Un cursor por marca temporal solo ve filas que existen: un DELETE físico no deja ninguna. Para propagar eliminaciones hay que dejar una huella: marcar la fila como borrada y actualizar su marca (borrado lógico), anotar la clave en una tabla de eliminados (tombstone) o leer el log, que registra el borrado con la imagen anterior. Se comparan los cuatro tratamientos sobre el mismo DELETE.',
    prerequisite: 'Capítulo 4 (Incremental Load) y capítulo 8 (Eventos de cambio): el cursor lee filas; un evento de cambio puede describir un borrado.',
    variants: CH9_VARIANTS,
    stage: 'deletes', stages: ['deletes', 'diagram', 'compare', 'recon'],
    listings: ['l1-captura'],
    conclusion: (f) => {
      const n = pick(f, 'none'); const s = pick(f, 'soft'); const t = pick(f, 'tombstone'); const c = pick(f, 'cdc');
      const sk = f.strategies.find((x) => x.id === 'soft-skip');
      return `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP. El DELETE físico sin tratamiento deja ${n.rows} filas y ${fmtInt(n.sum)} COP (${cop(n.diffCOP)} COP): ${keys(n, 'extra')} sigue en el destino y la divergencia es silenciosa. El borrado lógico (${s.rows} filas, ${cop(s.diffCOP)} COP), la tabla de eliminados (${t.rows} filas, ${cop(t.diffCOP)} COP) y el log (${c.rows} filas, ${cop(c.diffCOP)} COP) la retiran.${sk ? ` El borrado lógico solo funciona si la aplicación actualiza updated_at: sin eso deja ${sk.rows} filas (${cop(sk.diffCOP)} COP), igual que sin tratamiento.` : ''} Volumen leído: ${read(n)} filas la consulta sin tratamiento, ${read(s)} el borrado lógico, ${read(t)} la tabla de eliminados y ${read(c)} el log, que no consulta la tabla.`;
    },
    limitations: [
      'Principio general: no se generaliza a sistemas incrementales que sí gestionan eliminaciones por otros medios (por ejemplo, herramientas de integración que comparan claves o vigilan una columna de estado); aquí el cursor es una consulta simple por marca temporal.',
      'Principio general: la tabla de eliminados y el borrado lógico requieren cambios en la aplicación o en el origen y crecen con el tiempo; una política de purga debe garantizar que ya se propagaron antes de borrar la huella.',
      'Decisión del escenario: el mismo DELETE (C103) se evalúa con los cuatro tratamientos; no se simulan reinserciones de la clave eliminada ni eliminaciones en cascada. El cursor compuesto no cambia el resultado, porque el problema no es el orden sino la ausencia de la fila.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué quedará del DELETE de C103 en cada destino.',
      'Seguir el DELETE sin tratamiento: observe que la consulta tras C103 no devuelve nada y el destino conserva la clave.',
      'Seguir el borrado lógico: el DELETE llega como una fila más con deleted = true; compare con la tarjeta en que la aplicación no actualiza updated_at.',
      'Seguir la tabla de eliminados y el log: compare qué lectura detecta la clave y cuánto cuesta cada una.',
      'En la matriz de reconciliación compare la categoría de la clave eliminada en los cuatro destinos.',
    ],
  },
  questions: [
    q('q9-1', 9, `C103 elimina ${DEL?.key} con un DELETE físico y la consulta por cursor no tiene tratamiento de borrados. ¿Qué queda de ${DEL?.key} en el destino y por cuánto se desvía?`,
      'Predecir el destino de un polling sin tratamiento de eliminaciones (incidente 5).',
      'La consulta lee las filas con marca temporal mayor que el watermark. Una fila eliminada ya no está en la tabla.',
      'Elija la variante sin tratamiento, avance hasta después de la consulta posterior a C103 y compare el destino con el origen.',
      `El destino conserva ${DEL?.key} (${fmtInt(DEL?.beforeImporte ?? 0)} COP): ${N.rows} filas y ${fmtInt(N.sum)} COP frente a ${SOFT_F.expectedRows} y ${fmtInt(SOFT_F.expectedSum)} del origen, una divergencia de ${cop(N.diffCOP)} COP, categoría «${RECON_LABEL.extra}». Ninguna consulta la devuelve y el error no se anuncia.`,
      'La consulta observa el estado actual de la tabla; una fila que ya no existe no puede aparecer en ningún resultado. La eliminación necesita una huella.',
      ['Creer que la consulta falla con un error visible.', 'Creer que el cursor compuesto o la ventana hacia atrás encuentran la fila.'],
      ['deletes:artifact', 'compare:tables'], ['deletes:result', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence', 'narrative:why'],
      [cop(N.diffCOP), RECON_LABEL.extra]),
    q('q9-2', 9, `Con borrado lógico, ¿qué debe hacer la aplicación al eliminar ${DEL?.key} para que la consulta la detecte y qué pasa si ${SKIP_UPDATED_AT} no actualiza updated_at?`,
      'Explicar la condición de la que depende el borrado lógico.',
      'El borrado lógico convierte el DELETE en un UPDATE que marca deleted = true. La consulta sigue buscando marcas mayores que el watermark.',
      'Elija la variante del borrado lógico y compare las tarjetas con y sin actualización de updated_at.',
      `Debe marcar la fila (deleted = true) y actualizar updated_at para que supere al watermark: así la consulta la devuelve y el destino retira la clave (${S.rows} filas, ${cop(S.diffCOP)} COP). Si la aplicación no actualiza updated_at, la fila marcada queda por debajo del watermark y el destino la conserva (${SK.rows} filas, ${cop(SK.diffCOP)} COP).`,
      'El borrado lógico no es una propiedad de la base: es una convención de la aplicación. Si falla en un solo camino de código, la eliminación se pierde sin avisar.',
      ['Creer que basta con la columna deleted.', 'Creer que el borrado lógico siempre funciona.'],
      ['deletes:artifact', 'compare:tables'], ['deletes:result', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'diagram:divergence', 'narrative:why'],
      [cop(SK.diffCOP)]),
    q('q9-3', 9, '¿Qué lectura detecta la eliminación con la tabla de eliminados y con el log, y cuántas filas lee cada uno de la tabla de ventas?',
      'Comparar la lectura que detecta la eliminación y el volumen de cada tratamiento.',
      'Los cuatro tratamientos corrigen (o no) la divergencia con costos distintos.',
      'Lleve la reproducción al final y compare las filas leídas y la lectura que detecta la clave en cada tarjeta.',
      `Con la tabla de eliminados la consulta por cursor devuelve la fila de ventas_deleted (${read(T)} filas leídas en total). Con el log, el conector emite un evento de borrado con la imagen anterior (${read(C)} filas leídas: las del snapshot inicial; después lee el log). El borrado lógico lee ${read(S)} y el DELETE sin tratamiento ${read(N)} filas.`,
      'La tabla de eliminados es otra fuente que se consulta con el mismo cursor; el log no necesita ninguna marca en las tablas de negocio.',
      ['Creer que el log relee la tabla de ventas para encontrar lo eliminado.'],
      ['deletes:artifact', 'metrics:volume'], ['deletes:result', 'compare:divergence', 'recon:verdict', 'metrics:reconcile', 'narrative:why']),
  ],
  elementKeys: {
    'deletes:artifact': 'Evidencia · huella que deja el DELETE en el origen según el tratamiento',
    'deletes:result': 'Conclusión · lectura que detecta la eliminación y veredicto de cada tratamiento',
  },
};
