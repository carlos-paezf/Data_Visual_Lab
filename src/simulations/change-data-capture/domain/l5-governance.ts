import type { Metric, MetricUnit, ReconStatus } from './types';

/**
 * Gobernanza de la reconciliación (capítulo 15). Dominio puro, sin estado: describe QUIÉN decide y QUÉ evidencia se exige ante cada
 * categoría de la reconciliación por clave, y qué significa cada métrica (definición, unidad y alcance). La categoría y la cifra las
 * calcula el motor (`reconcile`, `metricsAt`); aquí solo se les asigna responsabilidad y lenguaje.
 */

export type L5Category = ReconStatus | 'not-evaluable';
export type Role = 'source-owner' | 'platform' | 'steward';

export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  'source-owner': 'Propietario del origen',
  platform: 'Equipo de plataforma',
  steward: 'Data steward',
};

export const ROLE_DUTY: Readonly<Record<Role, string>> = {
  'source-owner': 'Responde por el sistema operacional: confirma qué es cierto en el origen y qué cambios son legítimos.',
  platform: 'Opera la canalización (conector, cola, consumidor, checkpoints): corrige el mecanismo y ejecuta la recuperación.',
  steward: 'Responde por la regla del dato en el destino: decide qué se acepta, qué se corrige y cómo se registra la excepción.',
};

export interface Responsibility {
  readonly category: L5Category;
  /** Qué significa la categoría, en una frase. */
  readonly meaning: string;
  /** Quién decide la acción; `null` si no hay decisión que tomar (se espera o no hay divergencia). */
  readonly decides: Role | null;
  /** Quién ejecuta la acción. */
  readonly executes: Role | null;
  /** Quién debe ser consultado antes de decidir. */
  readonly consulted: readonly Role[];
  readonly action: string;
  /** Evidencia que debe adjuntarse al registro de la divergencia. */
  readonly evidence: readonly string[];
}

export const RESPONSIBILITIES: Readonly<Record<L5Category, Responsibility>> = {
  match: {
    category: 'match', meaning: 'La clave existe una vez en el destino y su valor y su versión coinciden con el esperado.',
    decides: null, executes: null, consulted: [], action: 'Sin acción. La coincidencia no demuestra que el dato sea de buena calidad, solo que la copia es fiel.',
    evidence: ['Esperado del oráculo y valor del destino de la clave.'],
  },
  missing: {
    category: 'missing', meaning: 'La clave está en el origen confirmado y no aparece en el destino.',
    decides: 'platform', executes: 'platform', consulted: ['source-owner'],
    action: 'Localizar dónde se perdió el cambio (posición del log, retención, checkpoint adelantado) y reprocesar desde un punto válido o ejecutar un nuevo snapshot consistente.',
    evidence: ['Clave y valor esperado confirmados por el origen.', 'Posición del log y confirmación del cambio perdido.', 'Checkpoint y ventana de retención en ese momento.'],
  },
  extra: {
    category: 'extra', meaning: 'La clave está en el destino y el origen confirmado ya no la tiene.',
    decides: 'steward', executes: 'platform', consulted: ['source-owner'],
    action: 'Confirmar con el origen que la eliminación fue legítima, decidir si el destino debe propagarla o conservar historia, y corregir el mecanismo que no capturó el borrado.',
    evidence: ['Eliminación en el origen (transacción y momento).', 'Regla de borrado vigente para esa tabla.', 'Mecanismo de captura de eliminaciones de la estrategia.'],
  },
  different: {
    category: 'different', meaning: 'La clave existe una vez, pero su valor o su versión no coinciden con el esperado.',
    decides: 'source-owner', executes: 'platform', consulted: ['steward'],
    action: 'El origen es la fuente de verdad: confirmar el valor correcto, restaurar el destino con un snapshot consistente y registrar quién y por qué lo había cambiado.',
    evidence: ['Valor esperado frente al valor del destino y la diferencia en COP.', 'Auditoría de escrituras en el destino fuera de la canalización.', 'Versión de la fila en ambos lados.'],
  },
  duplicate: {
    category: 'duplicate', meaning: 'La clave aparece más de una vez en el destino, cuando debería tener una sola fila vigente.',
    decides: 'platform', executes: 'platform', consulted: ['steward'],
    action: 'Corregir la idempotencia del consumidor (escritura versionada o deduplicación por posición) y depurar las copias sobrantes; el steward mide cuánto distorsionaron los totales.',
    evidence: ['Número de copias y su diferencia en COP.', 'Política de escritura y de deduplicación del consumidor.', 'Eventos entregados más de una vez.'],
  },
  pending: {
    category: 'pending', meaning: 'La clave tiene cambios confirmados que el consumidor todavía no aplica dentro del corte.',
    decides: null, executes: 'platform', consulted: [],
    action: 'Esperar a que se apliquen: aún no es una divergencia. Si el retraso supera el umbral acordado, el equipo de plataforma investiga la cola y el consumidor.',
    evidence: ['Retraso sin aplicar y eventos pendientes.', 'Umbral de antigüedad aceptado por el steward.'],
  },
  'not-evaluable': {
    category: 'not-evaluable', meaning: 'No se emite veredicto: el destino está bloqueado o el conector exige un nuevo snapshot.',
    decides: 'platform', executes: 'platform', consulted: ['source-owner', 'steward'],
    action: 'Restablecer las condiciones de comparación (desplegar el esquema nuevo en el consumidor o resembrar) y recién entonces reconciliar; mientras tanto no se certifica el destino.',
    evidence: ['Motivo del bloqueo y eventos rechazados o pendientes.', 'Contrato de esquema acordado con el propietario del origen.', 'Aviso a los consumidores del destino de que no está certificado.'],
  },
};

/** Orden de presentación de las categorías. */
export const CATEGORY_ORDER: readonly L5Category[] = ['missing', 'extra', 'different', 'duplicate', 'pending', 'not-evaluable', 'match'];

export const QUALITY_NOTICE = 'CDC y la reconciliación no sustituyen las validaciones de calidad: comprueban que el destino es una copia fiel del origen, no que el dato sea válido. Un importe negativo o un cliente inexistente en el origen coincide con su copia y se verá como «coincide»; esas reglas se validan aparte, en la capa de calidad.';

/** Categorías distintas de `match` presentes en una reconciliación (en orden de presentación); `null` si no es evaluable. */
export function categoriesPresent(counts: Readonly<Record<ReconStatus, number>> | null): readonly L5Category[] {
  if (counts === null) return ['not-evaluable'];
  return CATEGORY_ORDER.filter((c) => c !== 'match' && c !== 'not-evaluable' && counts[c as ReconStatus] > 0);
}

// ───────────────────────── Métricas: definición, unidad y alcance ─────────────────────────

export interface MetricDoc {
  readonly id: string;
  readonly label: string;
  /** Qué mide, con qué se cuenta y qué no incluye. */
  readonly definition: string;
}

export const UNIT_NAME: Readonly<Record<MetricUnit, string>> = {
  events: 'eventos', keys: 'claves vigentes', effects: 'efectos persistidos', lsn: 'posición del log', positions: 'posiciones', ms: 'milisegundos', COP: 'pesos (COP)', rows: 'filas', transactions: 'transacciones', checkpoints: 'checkpoints',
};
export const SCOPE_NAME: Readonly<Record<Metric['scope'], string>> = {
  source: 'origen', transfer: 'transferencia', target: 'destino', events: 'eventos', time: 'tiempo', reconciliation: 'reconciliación',
};

export const METRIC_DOCS: readonly MetricDoc[] = [
  { id: 'source.keys', label: 'Claves en el origen', definition: 'Claves vigentes en el estado confirmado del origen en este instante.' },
  { id: 'source.lastLsn', label: 'Última posición del log', definition: 'Posición del último registro escrito en el log del origen (entero sintético y consecutivo).' },
  { id: 'source.transactionsCommitted', label: 'Transacciones confirmadas', definition: 'Transacciones del origen que terminaron con COMMIT hasta este instante.' },
  { id: 'source.transactionsAborted', label: 'Transacciones abortadas', definition: 'Transacciones del origen que terminaron con ROLLBACK; no cambian el estado confirmado.' },
  { id: 'source.triggerWrites', label: 'Escrituras del trigger', definition: 'Filas escritas por los triggers en la tabla de cambios; solo existe con captura por triggers.' },
  { id: 'transfer.rowsRead', label: 'Filas leídas de la tabla', definition: 'Filas que la estrategia leyó de la tabla del origen (volumen transferido). En CDC basado en log solo cuenta las filas del snapshot; los cambios posteriores se leen del log y no se contabilizan aquí.' },
  { id: 'target.keys', label: 'Claves en el destino', definition: 'Claves distintas con al menos una fila en el destino.' },
  { id: 'target.rows', label: 'Filas en el destino', definition: 'Filas totales del destino; supera a las claves si hay claves duplicadas.' },
  { id: 'target.inserted', label: 'Insertadas en el destino', definition: 'Efectos persistidos de inserción en el destino (no cuenta eventos descartados).' },
  { id: 'target.updated', label: 'Actualizadas en el destino', definition: 'Efectos persistidos de actualización en el destino.' },
  { id: 'target.deleted', label: 'Eliminadas en el destino', definition: 'Efectos persistidos de eliminación en el destino.' },
  { id: 'target.checkpoints', label: 'Checkpoints persistidos', definition: 'Checkpoints del consumidor guardados hasta este instante.' },
  { id: 'events.captured', label: 'Eventos capturados', definition: 'Eventos de cambio que el conector emitió desde el log (se cuentan, nunca se restan posiciones).' },
  { id: 'events.delivered', label: 'Eventos entregados', definition: 'Entregas de la cola al consumidor, incluidas reentregas y duplicados.' },
  { id: 'events.applied', label: 'Eventos aplicados', definition: 'Eventos cuyo efecto quedó persistido en el destino.' },
  { id: 'events.duplicatesDiscarded', label: 'Descartados (duplicado u obsoleto)', definition: 'Eventos que el consumidor omitió por ser repetidos o por traer una versión menor que la ya aplicada.' },
  { id: 'events.pending', label: 'Eventos pendientes', definition: 'Eventos en la cola que el consumidor todavía no procesa.' },
  { id: 'events.rejected', label: 'Eventos rechazados', definition: 'Eventos que el consumidor rechazó por esquema incompatible; el primero bloquea la replicación.' },
  { id: 'events.buffered', label: 'Eventos en búfer', definition: 'Eventos retenidos hasta completar su transacción cuando el consumidor aplica por transacción.' },
  { id: 'events.uncommittedApplied', label: 'Aplicados sin confirmar', definition: 'Eventos aplicados al destino que pertenecen a una transacción abortada.' },
  { id: 'distance.positions', label: 'Distancia de posiciones', definition: 'Posiciones entre el final del log y la última leída; válida solo por la convención de posiciones consecutivas del simulador.' },
  { id: 'lag.ms', label: 'Retraso', definition: 'Milisegundos entre la confirmación del último cambio en el origen y su aplicación en el destino.' },
  { id: 'lag.unappliedMs', label: 'Retraso sin aplicar', definition: 'Milisegundos transcurridos desde la última confirmación del origen que el destino aún no refleja; es 0 si está al día.' },
  { id: 'reconcile.divergences', label: 'Claves divergentes', definition: 'Claves que faltan, sobran, son distintas o están duplicadas frente al estado esperado del oráculo; no cuenta las pendientes.' },
  { id: 'reconcile.missing', label: 'Faltantes', definition: 'Claves esperadas que no están en el destino.' },
  { id: 'reconcile.extra', label: 'Excedentes', definition: 'Claves del destino que el origen confirmado ya no tiene.' },
  { id: 'reconcile.different', label: 'Distintas', definition: 'Claves con una sola fila cuyo valor o versión no coincide con el esperado.' },
  { id: 'reconcile.duplicate', label: 'Duplicadas', definition: 'Claves con más de una fila en el destino.' },
  { id: 'reconcile.diffCOP', label: 'Diferencia monetaria (COP)', definition: 'Suma de importes del destino menos suma de importes esperados; positiva si el destino suma de más.' },
];

export const metricDoc = (id: string): MetricDoc | undefined => METRIC_DOCS.find((m) => m.id === id);

/** Identificadores que se muestran en el capítulo 15 (los que sirven para decidir ante una divergencia). */
export const GOVERNANCE_METRICS: readonly string[] = [
  'reconcile.divergences', 'reconcile.missing', 'reconcile.extra', 'reconcile.different', 'reconcile.duplicate', 'reconcile.diffCOP',
  'target.rows', 'events.applied', 'events.pending', 'events.rejected', 'lag.unappliedMs', 'distance.positions',
];

/** Una métrica descrita: la cifra del motor con su definición. `value === null` siempre lleva su motivo. */
export interface DescribedMetric {
  readonly id: string;
  readonly label: string;
  readonly definition: string;
  readonly unit: MetricUnit;
  readonly unitName: string;
  readonly scope: Metric['scope'];
  readonly scopeName: string;
  readonly value: number | null;
  readonly reason: string | null;
}

export function describeMetric(m: Metric): DescribedMetric {
  const doc = metricDoc(m.id);
  return {
    id: m.id, label: doc?.label ?? m.id, definition: doc?.definition ?? 'Sin definición registrada.', unit: m.unit, unitName: UNIT_NAME[m.unit],
    scope: m.scope, scopeName: SCOPE_NAME[m.scope], value: m.value, reason: m.value === null ? (m.reason ?? 'no calculable') : null,
  };
}
