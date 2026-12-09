import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { runVariant } from '../../state/scenario';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

/** Las tres estrategias observan el mismo guion y el mismo corte; CDC conduce la reproducción (sus operaciones incluyen las del origen). */
export const CH1_VARIANT: ChapterVariant = {
  id: 'base', label: 'Base: las tres estrategias', scriptId: 'base', primary: 'cdc',
  note: 'Única variante: lo que se compara es la estrategia, no el guion. Las tres leen el mismo origen y se evalúan al mismo corte.',
  strategies: [
    { id: 'full', label: 'Carga completa', config: { strategy: 'full-load' } },
    { id: 'incremental', label: 'Incremental por marca temporal', config: { strategy: 'incremental' } },
    { id: 'cdc', label: 'CDC basado en log', config: { strategy: 'log-cdc' } },
  ],
};

const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const keysOf = (s: StrategyFacts, status: 'extra' | 'missing' | 'different'): string => (s.keysByStatus[status] ?? []).join(', ') || '—';

const F = runVariant(CH1_VARIANT);
const FULL = pick(F.facts, 'full');
const INC = pick(F.facts, 'incremental');
const CDC = pick(F.facts, 'cdc');
const DELETE_LSN = F.primary.run.log.find((r) => r.type === 'DELETE')?.lsn ?? 0;
const DELETE_KEY = F.primary.run.log.find((r) => r.type === 'DELETE')?.key ?? '';

export const ch01: ChapterModule = {
  chapter: {
    id: 1, title: 'Fundamentos', status: 'available',
    objective: 'Comparar el destino de la carga completa (Full Load), la carga incremental y la captura de cambios (CDC) al mismo corte y explicar por qué una de las tres diverge del origen.',
    guide: '¿Qué destino difiere del origen cuando se eliminó una fila, y por qué?',
    intro: 'Una tabla operacional de ventas cambia con inserciones, actualizaciones y una eliminación. Tres estrategias copian esos cambios a una tabla réplica: la carga completa vuelve a leer toda la tabla, la incremental lee solo lo que superó una marca temporal y CDC lee el registro de transacciones. Todas observan el mismo origen y se evalúan al mismo corte, contra un estado esperado que calcula un oráculo independiente del motor.',
    prerequisite: 'Simuladores Batch vs. Streaming (tiempo de evento y de procesamiento) y ETL vs. ELT (extracción y carga). Este caso usa otros importes que el de ETL vs. ELT.',
    variants: [CH1_VARIANT],
    stage: 'compare', stages: ['compare', 'diagram', 'recon'],
    conclusion: (f) => {
      const full = pick(f, 'full'); const inc = pick(f, 'incremental'); const cdc = pick(f, 'cdc');
      return `Al mismo corte (${fmtInt(f.cutAt)} ms) el origen confirmado tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP. La carga completa deja ${full.rows} filas y ${fmtInt(full.sum)} COP y CDC deja ${cdc.rows} filas y ${fmtInt(cdc.sum)} COP: ambas coinciden con el origen. La incremental por marca temporal deja ${inc.rows} filas y ${fmtInt(inc.sum)} COP: la clave ${keysOf(inc, 'extra')} se eliminó en el origen y el destino la conserva, una divergencia de ${fmtInt(inc.diffCOP ?? 0)} COP, porque un DELETE no deja una fila con marca temporal que la consulta pueda leer. Volumen leído de la tabla: ${fmtInt(full.rowsRead ?? 0)} filas la carga completa, ${fmtInt(inc.rowsRead ?? 0)} la incremental y ${fmtInt(cdc.rowsRead ?? 0)} CDC (el snapshot inicial; después lee el log) y aplica ${fmtInt(cdc.eventsApplied ?? 0)} eventos.`;
    },
    limitations: [
      'Principio general: las tres estrategias no son rivales absolutos. La carga completa es simple y correcta pero costosa; la incremental ahorra volumen y exige un cursor fiable; CDC captura también eliminaciones y exige acceso al log y más operación.',
      'Decisión del escenario: la incremental usa la configuración base (cursor por marca temporal, comparación estricta, sin detección de eliminaciones) para mostrar su límite más conocido; otras configuraciones corrigen esa divergencia a cambio de más mecanismo (capítulos 4 y 9).',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir cuántas filas y cuántos COP tendrá cada destino al final.',
      'Abra el Comparador de estrategias en la última operación: las tres tablas están al mismo corte y la divergencia se mide contra el oráculo.',
      'Retroceda hasta la operación del DELETE (C103) y siga qué hace cada estrategia con ella.',
      'Abra la Matriz de reconciliación: la categoría de cada clave se muestra con texto e icono, no solo con color.',
    ],
  },
  questions: [
    q('q1-1', 1, 'Al mismo corte, ¿cuál de las tres estrategias deja un destino distinto del origen y por cuántos COP?',
      'Predecir el estado de los tres destinos y cuantificar la divergencia respecto del origen confirmado.',
      'Las tres estrategias copian la misma tabla de ventas, con inserciones, actualizaciones y una eliminación. Antes de reproducir, estime el total de cada destino.',
      'Lleve la reproducción al final y compare las tres tablas del Comparador de estrategias.',
      `La incremental por marca temporal: deja ${INC.rows} filas y ${fmtInt(INC.sum)} COP frente a ${F.facts.expectedRows} filas y ${fmtInt(F.facts.expectedSum)} COP del origen, una divergencia de ${fmtDiff(INC.diffCOP ?? 0)} COP (clave ${keysOf(INC, 'extra')}, categoría «${RECON_LABEL.extra}»). La carga completa (${FULL.rows} filas, ${fmtInt(FULL.sum)} COP) y CDC (${CDC.rows} filas, ${fmtInt(CDC.sum)} COP) coinciden con el origen.`,
      'La divergencia se mide contra un estado esperado independiente del motor. La carga completa y CDC reflejan la eliminación; la consulta incremental no, y el destino conserva una fila que el origen ya no tiene.',
      ['Creer que todas las estrategias convergen siempre al mismo estado.', 'Creer que la diferencia es un error de cálculo y no de la estrategia.'],
      ['compare:tables', 'metrics:volume'], ['compare:divergence', 'recon:verdict', 'diagram:divergence', 'metrics:reconcile', 'narrative:why'],
      [fmtDiff(INC.diffCOP ?? 0), RECON_LABEL.extra]),
    q('q1-2', 1, `¿Por qué la carga incremental no retira ${DELETE_KEY} del destino aunque su consulta se ejecute sin errores?`,
      'Explicar por qué una consulta por cursor no ve una eliminación física y qué fuente sí la registra.',
      'La consulta incremental lee las filas cuya marca temporal supera al último valor leído. Una de las filas del origen se eliminó con un DELETE.',
      'Avance hasta la operación del DELETE y observe qué lee la consulta siguiente; luego mire el log.',
      `Un DELETE físico quita la fila: no queda ninguna fila con marca temporal que una consulta por cursor simple pueda devolver, así que ese mecanismo no se entera. El log sí conserva el borrado (posición ${DELETE_LSN}, con la imagen anterior de la fila), y el mecanismo que aquí se modela lo lee y retira la clave del destino.`,
      'La consulta por cursor observa el estado actual de la tabla, no los cambios. Una eliminación solo se propaga si hay una fuente que registre el cambio (el log, un trigger o una tabla de borrados).',
      ['Creer que la marca temporal también se actualiza al eliminar.', 'Creer que la incremental falla con un error visible: la divergencia es silenciosa.'],
      ['compare:tables', 'diagram:log'], ['narrative:why', 'compare:divergence', 'recon:verdict', 'log:outcome'],
      [RECON_LABEL.extra]),
    q('q1-3', 1, '¿Cuántas filas lee cada estrategia de la tabla de origen y qué lee CDC en su lugar?',
      'Comparar el volumen transferido por cada estrategia y relacionarlo con su mecanismo.',
      'El costo de una extracción depende de lo que lee. Compare el volumen de cada estrategia al terminar.',
      'Lleve la reproducción al final y lea las filas leídas de cada estrategia en el panel de métricas.',
      `La carga completa lee ${fmtInt(FULL.rowsRead ?? 0)} filas (una vez, el estado completo al corte), la incremental ${fmtInt(INC.rowsRead ?? 0)} (la carga inicial y las filas que superaron cada watermark) y CDC ${fmtInt(CDC.rowsRead ?? 0)}: lee la tabla una sola vez (el snapshot inicial) y después solo el log, que entrega ${fmtInt(CDC.eventsApplied ?? 0)} eventos de cambio.`,
      'El volumen no es lo único que importa: la incremental lee menos que la carga completa en cada ciclo, pero a cambio no ve las eliminaciones; tras el snapshot inicial, CDC solo lee el log y ve los cambios confirmados que este registra.',
      ['Creer que menos filas leídas implica un destino más correcto.'],
      ['metrics:volume', 'metrics:events'], ['narrative:why']),
  ],
};
