import { fmtDiff, fmtInt } from '../format';
import { runVariant } from '../../state/scenario';
import { peakLag, retentionSeries } from '../../domain/l4-derive';
import type { Run } from '../../domain';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

/** El conector se desconecta de 15.000 a 45.000 ms (ms virtuales) mientras el origen confirma C102, C103 y C104. */
const DISCONNECT = { from: 15000, to: 45000 };
const cfg = (keepLast: number, extra: Record<string, unknown> = {}) => ({ strategy: 'log-cdc' as const, disconnect: DISCONNECT, retention: { keepLast }, ...extra });

const WIDE = { id: 'wide', label: 'Ventana amplia (retiene 100 posiciones)', config: cfg(100) };
const NARROW = { id: 'narrow', label: 'Ventana corta (retiene 3 posiciones)', config: cfg(3) };

export const CH14_VARIANTS: readonly ChapterVariant[] = [
  { id: 'short', label: 'Desconexión corta (incidente 15)', scriptId: 'base', strategies: [WIDE],
    note: 'La retención conserva todo el log: al reconectar la posición necesaria sigue disponible. Enseña a medir el retraso (ms y posiciones) y a reconocer un retraso recuperable.' },
  { id: 'long', label: 'Desconexión larga con retención corta (incidente 16)', scriptId: 'base', primary: 'narrow', strategies: [NARROW, WIDE],
    note: 'Misma desconexión con una ventana de 3 posiciones: la posición necesaria desaparece y el conector no continúa en silencio. Se compara con la ventana amplia en el mismo instante para ver que lo único distinto es la retención.' },
  { id: 'recovery', label: 'Recuperación con nuevo snapshot', scriptId: 'base', primary: 'resnapshot',
    strategies: [{ id: 'resnapshot', label: 'Ventana corta + nuevo snapshot', lockedLabel: 'Ventana corta (segunda configuración)', config: cfg(3, { connector: { onRecoveryRequired: 'resnapshot' } }) }, { id: 'stop', label: 'Ventana corta, el conector se detiene', lockedLabel: 'Ventana corta (tercera configuración)', config: NARROW.config }],
    note: 'Tras el recovery-required se ejecuta un snapshot consistente, se reanuda desde su corte y se reconcilia. Se contrasta con quien se queda detenido, que nunca llega a un veredicto.' },
];

const pick = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const SHORT = runVariant(CH14_VARIANTS[0]);
const LONG = runVariant(CH14_VARIANTS[1]);
const REC = runVariant(CH14_VARIANTS[2]);
const detailOf = (run: Run, id: string): Record<string, unknown> => (run.operations.find((o) => `${o.actor}.${o.kind}` === id)?.detail ?? {}) as Record<string, unknown>;
const indexOf = (run: Run, id: string): number => run.operations.find((o) => `${o.actor}.${o.kind}` === id)?.index ?? 0;

const wideRun = SHORT.primary.run;
const reconnect = detailOf(wideRun, 'connector.reconnect');
const peak = peakLag(wideRun);
const wideSeries = retentionSeries(wideRun);
const peakPositionsClock = wideSeries[peak.atPositions]?.clock ?? 0;
const peakMsClock = wideSeries[peak.atMs]?.clock ?? 0;
const narrowRun = LONG.primary.run;
const rr = detailOf(narrowRun, 'connector.recovery-required');
const narrowEnd = retentionSeries(narrowRun)[narrowRun.operations.length];
const recRun = REC.primary.run;
const snap = (recRun.operations.find((o) => o.actor === 'snapshot' && o.kind === 'start' && o.detail?.recovery === true)?.detail ?? {}) as Record<string, unknown>;
const RECOVERY_OP = indexOf(recRun, 'connector.recovery-required');
const shortFinal = pick(SHORT.facts, 'wide');
const longNarrow = pick(LONG.facts, 'narrow');
const longWide = pick(LONG.facts, 'wide');
const recSnap = pick(REC.facts, 'resnapshot');
const recStop = pick(REC.facts, 'stop');
const same = (s: StrategyFacts): string => (s.counts === null ? 'no evaluable' : `${s.counts.match} de ${s.rows} claves coinciden, diferencia ${fmtDiff(s.diffCOP ?? 0)} COP`);

export const ch14: ChapterModule = {
  chapter: {
    id: 14, title: 'Retención y recuperación', status: 'available',
    objective: 'Distinguir un retraso recuperable de la pérdida de la ventana de recuperación, medir el retraso en milisegundos y en posiciones, y ejecutar la recuperación con un nuevo snapshot y reconciliación.',
    guide: 'Cuando el conector vuelve de una desconexión, ¿sigue disponible la posición que necesita?',
    intro: 'El conector pierde la conexión de 15.000 a 45.000 ms mientras el origen confirma tres transacciones más. Al reconectar necesita leer desde su restartLsn; si el log ya no conserva esa posición (retainedFrom la dejó atrás), no puede continuar sin perder cambios. Compare una ventana de retención amplia con una corta, observe cómo crece el retraso y ejecute la recuperación con un nuevo snapshot consistente.',
    prerequisite: 'Capítulo 11 (Checkpoints e idempotencia)',
    variants: CH14_VARIANTS, stage: 'l4-retention', stages: ['l4-retention', 'l4-window', 'diagram', 'recon'],
    listings: ['retention'],
    conclusion: (f) => {
      const ids = f.strategies.map((s) => s.id);
      const head = `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP.`;
      if (ids.includes('resnapshot')) {
        return `${head} Con la ventana corta el conector llegó a recovery-required (posición necesaria ${rr.needed}, primera disponible ${rr.firstAvailable}); quien se queda detenido aplica solo ${recStop.eventsApplied} eventos y su reconciliación es ${same(recStop)}. El nuevo snapshot consistente en la posición ${snap.position} (${snap.rows} filas) reemplaza el destino, reinicia el checkpoint y reanuda desde su corte: ${same(recSnap)}.`;
      }
      if (ids.includes('narrow')) {
        return `${head} Con 3 posiciones retenidas, al reconectar a los ${fmtInt(DISCONNECT.to)} ms la posición necesaria ${rr.needed} ya no existe (primera disponible ${rr.firstAvailable}): el conector se detiene y aplica solo ${longNarrow.eventsApplied} eventos; su reconciliación es ${same(longNarrow)}. Con 100 posiciones retenidas la misma desconexión converge: ${same(longWide)}.`;
      }
      return `${head} La desconexión de ${fmtInt(DISCONNECT.to - DISCONNECT.from)} ms deja al conector hasta ${peak.positions} posiciones atrás (a los ${fmtInt(peakPositionsClock)} ms) y el cambio pendiente más antiguo espera hasta ${fmtInt(peak.ms)} ms (a los ${fmtInt(peakMsClock)} ms): son dos medidas distintas. Como la posición necesaria ${reconnect.needed} sigue retenida (primera disponible ${reconnect.firstAvailable}), el conector se pone al día: ${same(pick(f, 'wide'))}.`;
    },
    limitations: [
      'Principio general: en un motor real la retención del log (o de los segmentos de WAL que un slot de replicación obliga a conservar) es una decisión de capacidad: conservar más protege la recuperación y consume disco. Perder la posición necesaria obliga a rehacer el destino desde un snapshot.',
      'Decisión del escenario: la ventana fija (keepLast) modela motores cuya retención no depende del consumidor. En PostgreSQL con slot de replicación el riesgo por defecto es otro: un consumidor detenido hace que el origen conserve WAL sin límite y llene su disco; solo si se configura max_slot_wal_keep_size el slot puede pasar a estado lost, lo que se parece al escenario aquí modelado.',
      'Decisión del escenario: la retención se define por el número de posiciones recientes (keepLast), el conector solo comprueba la retención al reconectar y el retraso en milisegundos es tiempo virtual del simulador, no un tiempo real.',
      'Decisión del escenario: la recuperación es un nuevo snapshot consistente que reemplaza el destino en un solo paso y reinicia el checkpoint; no se modela la recuperación parcial ni el reenvío manual desde otra fuente.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida estimar cuántas posiciones se acumulan durante la desconexión y si el conector podrá continuar.',
      'En la vista «Checkpoint y retención» compare restartLsn con retainedFrom en el mismo instante: la comparación decide todo.',
      'Cambie entre la ventana amplia y la corta con la variante «Desconexión larga»: ambas se ven al mismo tiempo virtual.',
      'Pida distinguir las dos columnas de retraso: posiciones del log y milisegundos virtuales no se pueden convertir entre sí.',
    ],
  },
  elementKeys: {
    'retention:positions': 'Evidencia · posiciones del log, restartLsn, retainedFrom y ventana retenida',
    'retention:lag': 'Evidencia · retraso en milisegundos y en posiciones, por separado',
    'retention:verdict': 'Conclusión · veredicto de la comprobación de retención y estado del conector',
    'retention:phases': 'Conclusión · hitos de la desconexión, la reconexión y la recuperación',
  },
  questions: [
    q('q14-1', 14, `El conector estuvo desconectado de ${fmtInt(DISCONNECT.from)} a ${fmtInt(DISCONNECT.to)} ms con la ventana amplia. ¿Cuántas posiciones llegó a tener pendientes, cuánto esperó el cambio más antiguo y por qué es recuperable?`,
      'Medir el retraso en sus dos unidades y justificar la recuperabilidad comparando restartLsn con retainedFrom.',
      'Mientras el conector está desconectado el origen sigue confirmando transacciones. La ventana amplia retiene 100 posiciones.',
      'Elija la variante «Desconexión corta» y avance hasta justo antes de que el conector reconecte; luego lea la comprobación en la vista «Checkpoint y retención».',
      `Llegó a ${peak.positions} posiciones pendientes (a los ${fmtInt(peakPositionsClock)} ms) y el cambio confirmado más antiguo esperó hasta ${fmtInt(peak.ms)} ms (a los ${fmtInt(peakMsClock)} ms): son medidas distintas y no se convierten entre sí. Es recuperable porque restartLsn (${reconnect.needed}) ≥ retainedFrom (${reconnect.firstAvailable}): la posición necesaria sigue retenida, el conector lee desde ella y el destino converge (${same(shortFinal)}).`,
      'Lo que decide si hay recuperación no es cuánto dure la desconexión sino si la primera posición que el conector necesita sigue en el log. El retraso en ms mide tiempo; el retraso en posiciones mide trabajo pendiente.',
      ['Creer que una desconexión larga siempre pierde datos.', 'Creer que el retraso en milisegundos y en posiciones son la misma medida.'],
      ['retention:positions', 'retention:lag'], ['retention:verdict', 'retention:phases', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['Retraso recuperable', 'sí: recuperable']),
    q('q14-2', 14, 'Con la ventana de solo 3 posiciones, ¿qué hace el conector al reconectar a los 45.000 ms y qué dice la reconciliación del destino?',
      'Reconocer la pérdida de la ventana de recuperación y que el conector no continúa en silencio.',
      'La misma desconexión de 30.000 ms, pero el origen solo conserva las últimas 3 posiciones del log.',
      'Elija la variante «Desconexión larga», lleve la reproducción al final y compare la ventana corta con la amplia en la vista «Checkpoint y retención».',
      `El conector pasa a recovery-required y se detiene: la posición necesaria ${rr.needed} ya no existe (la primera disponible es ${rr.firstAvailable}, ${Number(rr.firstAvailable) - Number(rr.needed)} posiciones más tarde). No aplica los eventos posteriores: solo ${longNarrow.eventsApplied} eventos aplicados, ${narrowEnd.positionsBehind === null ? 'la distancia en posiciones no está disponible porque el conector está detenido' : `${narrowEnd.positionsBehind} posiciones de distancia`}, y la reconciliación es ${same(longNarrow)}. Con la ventana amplia la misma desconexión converge (${same(longWide)}).`,
      'Si la posición necesaria desapareció, continuar desde la primera disponible dejaría un hueco silencioso. El conector se detiene con evidencia (posición necesaria y primera disponible) y la reconciliación no emite un veredicto sobre un destino detenido.',
      ['Creer que el conector salta al principio de lo retenido y sigue.', 'Creer que un destino detenido puede reconciliarse como si estuviera al día.'],
      ['retention:positions', 'retention:lag'], ['retention:verdict', 'retention:phases', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['Ventana de recuperación perdida', 'no: ventana perdida']),
    q('q14-3', 14, `Tras el recovery-required, ¿qué pasos devuelven un destino consistente y qué cifras lo demuestran?`,
      'Ejecutar la recuperación con un nuevo snapshot consistente, reanudar desde su corte y confirmarla con la reconciliación.',
      'El conector está detenido y el destino se quedó en el estado anterior a la desconexión. Se compara quien se queda detenido con quien recupera.',
      `Elija la variante «Recuperación con nuevo snapshot» y avance desde la operación ${RECOVERY_OP} hasta el final.`,
      `Un nuevo snapshot consistente en la posición ${snap.position} lee ${snap.rows} filas, reemplaza el destino y reinicia el checkpoint; el streaming continúa desde la posición ${Number(snap.position) + 1}. Resultado: ${same(recSnap)}. Quien se queda detenido sigue con ${recStop.eventsApplied} eventos aplicados y su reconciliación es ${same(recStop)}.`,
      'La recuperación reconstruye el estado completo desde un corte consistente, no reaplica lo perdido. Solo la reconciliación contra el oráculo demuestra que el destino volvió a coincidir con el origen.',
      ['Creer que basta reiniciar el conector.', 'Creer que el snapshot recupera los eventos perdidos uno a uno.'],
      ['retention:positions', 'retention:lag'], ['retention:verdict', 'retention:phases', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['Recuperado con un nuevo snapshot']),
  ],
};
