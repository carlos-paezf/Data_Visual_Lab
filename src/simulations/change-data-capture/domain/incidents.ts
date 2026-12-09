import type { PipelineConfig } from './types';

/** Escenario ejecutable: identificador de guion (SCRIPTS) y configuración de la canalización (serializable a JSON). */
export interface IncidentScenario {
  scriptId: string;
  config: PipelineConfig;
}

export interface IncidentDef {
  id: number;
  key: string;
  title: string;
  /** Qué debe cumplirse para que el incidente se manifieste. */
  preconditions: string;
  /** Efecto esperado sobre el destino. */
  impact: string;
  /** Operaciones (`actor.kind`) y métricas donde se observa. */
  evidence: { operations: string[]; metrics: string[] };
  /** Cómo se recupera (texto). */
  recovery: string;
  /** Configuración que activa el incidente. */
  activation: IncidentScenario;
  /** Configuración corregida/recuperación; `null` si el pipeline se recupera solo con la configuración correcta. */
  recoveryScenario: IncidentScenario | null;
}

const cdc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'log-cdc', ...p }) as PipelineConfig;
const inc = (p: Record<string, unknown>): PipelineConfig => ({ strategy: 'incremental', ...p }) as PipelineConfig;

const MIDDLE_SNAPSHOT = { startAt: 9000, rowIntervalMs: 1000, interruptAfterRows: 2, restartDelayMs: 22000 };
const FUZZY_SNAPSHOT = { startAt: 19000, rowIntervalMs: 8000 };
const TIES_SCHEDULE = [500, 10600, 11000, 21000, 31000, 42500];
const RETENTION_GAP = { disconnect: { from: 15000, to: 45000 } };

export const INCIDENTS: readonly IncidentDef[] = [
  {
    id: 1,
    key: 'snapshot-interrumpido',
    title: 'Snapshot interrumpido',
    preconditions: 'El snapshot se interrumpe tras leer algunas filas y cambian filas ya leídas o se confirman transacciones durante la pausa.',
    impact: 'Con `resume-without-cut` las filas restantes se leen en otro corte sin registrarlo: el destino diverge (T002 con valor antiguo, T008 ausente).',
    evidence: { operations: ['snapshot.interrupt', 'snapshot.resume', 'snapshot.end'], metrics: ['reconcile.different', 'reconcile.missing'] },
    recovery: 'Reiniciar el snapshot con un corte nuevo (`restart`): converge sin huecos ni duplicados efectivos.',
    activation: { scriptId: 'base', config: cdc({ connector: { snapshot: { ...MIDDLE_SNAPSHOT, onInterrupt: 'resume-without-cut' } } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ connector: { snapshot: { ...MIDDLE_SNAPSHOT, onInterrupt: 'restart' } } }) },
  },
  {
    id: 2,
    key: 'cambio-concurrente-snapshot',
    title: 'Cambio concurrente durante el snapshot',
    preconditions: 'Hay transacciones confirmadas mientras se leen las filas y el streaming arranca desde el final del snapshot (`fuzzy-from-end`).',
    impact: 'Un cambio sobre una fila ya leída (T001) y una inserción (T009) confirmados durante la lectura se pierden: hueco.',
    evidence: { operations: ['snapshot.start', 'snapshot.row', 'snapshot.end'], metrics: ['reconcile.different', 'reconcile.missing'] },
    recovery: 'Usar `consistent-cut` (o `fuzzy-from-start` con aplicación versionada): el streaming parte de la posición del corte.',
    activation: { scriptId: 'base', config: cdc({ connector: { snapshot: { mode: 'fuzzy-from-end', ...FUZZY_SNAPSHOT } } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ connector: { snapshot: { mode: 'fuzzy-from-start', ...FUZZY_SNAPSHOT } } }) },
  },
  {
    id: 3,
    key: 'timestamp-identico-cursor',
    title: 'Timestamp idéntico al cursor',
    preconditions: 'Dos confirmaciones con el mismo `updated_at` truncado a la resolución del origen y comparación `strict`.',
    impact: 'La segunda fila (T010) no cumple `updated_at > watermark` y no se extrae nunca.',
    evidence: { operations: ['extractor.query'], metrics: ['reconcile.missing', 'transfer.rowsRead'] },
    recovery: 'Comparación `inclusive` (solapamiento): relee la fila del límite y el upsert la absorbe.',
    activation: { scriptId: 'ties', config: inc({ comparison: 'strict', deleteHandling: 'tombstone-table', schedule: TIES_SCHEDULE }) },
    recoveryScenario: { scriptId: 'ties', config: inc({ comparison: 'inclusive', deleteHandling: 'tombstone-table', schedule: TIES_SCHEDULE }) },
  },
  {
    id: 4,
    key: 'updated-at-no-actualizado',
    title: 'Timestamp de actualización incorrecto',
    preconditions: 'La aplicación no actualiza `updated_at` en una transacción (`appSkipsUpdatedAt`) y el cursor es temporal.',
    impact: 'La modificación de T002 (C102) no se extrae nunca: el destino conserva 50000.',
    evidence: { operations: ['extractor.query'], metrics: ['reconcile.different'] },
    recovery: 'Cursor por `change_seq` (se asigna a cada sentencia con independencia de `updated_at`) o CDC basado en log.',
    activation: { scriptId: 'base', config: inc({ source: { appSkipsUpdatedAt: ['C102'] }, deleteHandling: 'tombstone-table' }) },
    recoveryScenario: { scriptId: 'base', config: inc({ source: { appSkipsUpdatedAt: ['C102'] }, cursorKind: 'sequence', deleteHandling: 'tombstone-table' }) },
  },
  {
    id: 5,
    key: 'eliminacion-no-capturada',
    title: 'Eliminación física no capturada',
    preconditions: 'Incremental por cursor con `deleteHandling = none` y una eliminación física (C103).',
    impact: 'T003 permanece en el destino: 6 filas, 365000 COP, divergencia 75000 COP.',
    evidence: { operations: ['extractor.query', 'target.commit'], metrics: ['reconcile.extra', 'reconcile.diffCOP'] },
    recovery: 'Borrado lógico (`soft-delete`), tabla de tombstones, triggers o CDC basado en log.',
    activation: { scriptId: 'base', config: inc({ deleteHandling: 'none' }) },
    recoveryScenario: { scriptId: 'base', config: inc({ deleteHandling: 'soft-delete' }) },
  },
  {
    id: 6,
    key: 'evento-duplicado',
    title: 'Evento duplicado',
    preconditions: 'La cola entrega dos veces el mismo evento (mismo `eventId`) y el consumidor no es idempotente.',
    impact: 'La reentrega de T008 duplica su efecto (dos filas) y, además, `append` acumula una fila por cada UPDATE (T001, T002): el destino queda con 8 filas y T001, T002 y T008 duplicadas.',
    evidence: { operations: ['queue.duplicate', 'consumer.skip-duplicate'], metrics: ['events.duplicatesDiscarded', 'reconcile.duplicate'] },
    recovery: '`versioned-upsert` (o deduplicación por posición) descarta la reentrega.',
    activation: { scriptId: 'base', config: cdc({ queue: { duplicateOffsets: [5] }, consumer: { applyPolicy: 'append' } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ queue: { duplicateOffsets: [5] }, consumer: { applyPolicy: 'versioned-upsert' } }) },
  },
  {
    id: 7,
    key: 'evento-fuera-de-orden',
    title: 'Evento fuera de orden',
    preconditions: 'Dos eventos de la misma clave (C102 y C102b sobre T002) se entregan en orden inverso.',
    impact: 'Con `blind-upsert` el valor retrocede (T002 = 65000 en vez de 72000).',
    evidence: { operations: ['queue.reorder', 'consumer.skip-stale'], metrics: ['reconcile.different', 'events.duplicatesDiscarded'] },
    recovery: '`versioned-upsert` descarta el evento obsoleto.',
    activation: { scriptId: 'hotkey', config: cdc({ queue: { reorderOffsets: [6, 7] }, consumer: { applyPolicy: 'blind-upsert' } }) },
    recoveryScenario: { scriptId: 'hotkey', config: cdc({ queue: { reorderOffsets: [6, 7] }, consumer: { applyPolicy: 'versioned-upsert' } }) },
  },
  {
    id: 8,
    key: 'evento-transaccion-abortada',
    title: 'Evento de transacción abortada',
    preconditions: '`emitMode = as-read` con una transacción que termina en ROLLBACK (A201).',
    impact: 'El destino aplica 99000 en T007 aunque el origen nunca lo confirmó.',
    evidence: { operations: ['connector.emit', 'connector.rollback-seen'], metrics: ['events.uncommittedApplied', 'reconcile.different'] },
    recovery: '`commit-only`: el conector descarta lo leído al ver el ROLLBACK.',
    activation: { scriptId: 'aborted', config: cdc({ connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'per-event' } }) },
    recoveryScenario: { scriptId: 'aborted', config: cdc({ connector: { emitMode: 'commit-only' } }) },
  },
  {
    id: 9,
    key: 'fallo-antes-de-persistir',
    title: 'Fallo antes de persistir',
    preconditions: 'El consumidor falla antes del commit del destino con checkpoint `after-commit`.',
    impact: 'Reentrega desde el checkpoint; sin pérdida.',
    evidence: { operations: ['consumer.crash', 'queue.redeliver'], metrics: ['events.delivered', 'reconcile.divergences'] },
    recovery: 'Se recupera sola: el checkpoint no avanzó y la aplicación versionada absorbe la reentrega.',
    activation: { scriptId: 'base', config: cdc({ consumer: { crash: { at: 'before-target-commit', txId: 'C102' } } }) },
    recoveryScenario: null,
  },
  {
    id: 10,
    key: 'fallo-tras-persistir',
    title: 'Fallo tras persistir y antes del checkpoint',
    preconditions: 'El consumidor falla después del commit del destino y antes de persistir el checkpoint (`after-commit`).',
    impact: 'Reentrega de un evento ya aplicado: con `append` se duplica el efecto.',
    evidence: { operations: ['consumer.crash', 'queue.redeliver', 'target.commit'], metrics: ['reconcile.duplicate'] },
    recovery: '`versioned-upsert` o checkpoint en la misma transacción (`same-transaction`).',
    activation: { scriptId: 'base', config: cdc({ consumer: { applyPolicy: 'append', crash: { at: 'after-target-commit', txId: 'C102' } } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ consumer: { applyPolicy: 'versioned-upsert', crash: { at: 'after-target-commit', txId: 'C102' } } }) },
  },
  {
    id: 11,
    key: 'checkpoint-prematuro',
    title: 'Checkpoint prematuro',
    preconditions: '`checkpointPolicy = before-commit` y un fallo antes del commit del destino.',
    impact: 'El evento se pierde: el checkpoint ya lo acreditaba (T002 conserva 50000).',
    evidence: { operations: ['checkpoint.persist', 'consumer.crash'], metrics: ['reconcile.different', 'target.checkpoints'] },
    recovery: '`after-commit` (reentrega) o `same-transaction`; nuevo snapshot si ya hubo pérdida.',
    activation: { scriptId: 'base', config: cdc({ consumer: { checkpointPolicy: 'before-commit', crash: { at: 'before-target-commit', txId: 'C102' } } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ consumer: { checkpointPolicy: 'after-commit', crash: { at: 'before-target-commit', txId: 'C102' } } }) },
  },
  {
    id: 12,
    key: 'fallo-transaccion-varias-operaciones',
    title: 'Fallo en transacción de varias operaciones',
    preconditions: 'La transacción C104 tiene dos eventos y el consumidor falla entre ambos con `txBoundary = per-event`.',
    impact: 'Estado parcial visible en el destino (T001 actualizado, T009 ausente) hasta la reentrega.',
    evidence: { operations: ['consumer.crash', 'target.commit'], metrics: ['reconcile.missing'] },
    recovery: '`txBoundary = atomic`: ningún estado observable contiene parte de una transacción.',
    activation: { scriptId: 'base', config: cdc({ consumer: { txBoundary: 'per-event', crash: { at: 'between-events', txId: 'C104', eventIndex: 1, restartAfterMs: 5000 } } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ consumer: { txBoundary: 'atomic', crash: { at: 'between-events', txId: 'C104', eventIndex: 1, restartAfterMs: 5000 } } }) },
  },
  {
    id: 13,
    key: 'esquema-compatible',
    title: 'Cambio de esquema compatible',
    preconditions: 'El productor añade una columna opcional (`canal`) en la posición 10 del log.',
    impact: 'El consumidor `strict` no conoce la versión nueva: rechaza y bloquea la replicación; el `tolerant` la ignora.',
    evidence: { operations: ['consumer.reject'], metrics: ['events.rejected', 'events.pending'] },
    recovery: 'Consumidor `tolerant` o desplegar el esquema nuevo en el consumidor estricto.',
    activation: { scriptId: 'base', config: cdc({ schemaChanges: [{ atLsn: 10, kind: 'add-optional' }], consumer: { schema: 'strict' } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ schemaChanges: [{ atLsn: 10, kind: 'add-optional' }], consumer: { schema: 'tolerant' } }) },
  },
  {
    id: 14,
    key: 'esquema-incompatible',
    title: 'Cambio de esquema incompatible',
    preconditions: 'El productor renombra `cliente` → `customer_id` y el consumidor lee por el nombre antiguo (`naive-name`).',
    impact: 'Valores diferentes en el destino: `cliente` queda nulo (detectable por reconciliación).',
    evidence: { operations: ['target.commit'], metrics: ['reconcile.different'] },
    recovery: 'Consumidor `tolerant` con regla de renombramiento declarada, o contrato de esquema versionado.',
    activation: { scriptId: 'base', config: cdc({ schemaChanges: [{ atLsn: 10, kind: 'rename' }], consumer: { schema: 'naive-name' } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ schemaChanges: [{ atLsn: 10, kind: 'rename' }], consumer: { schema: 'tolerant' } }) },
  },
  {
    id: 15,
    key: 'consumidor-desconectado',
    title: 'Consumidor desconectado',
    preconditions: 'El conector pierde la conexión mientras el origen sigue escribiendo y la retención aún conserva la posición necesaria.',
    impact: 'El retraso crece durante la desconexión; es recuperable.',
    evidence: { operations: ['connector.disconnect', 'connector.reconnect'], metrics: ['lag.unappliedMs', 'distance.positions'] },
    recovery: 'Se recupera sola al reconectar: lee desde la posición retenida y converge.',
    activation: { scriptId: 'base', config: cdc({ ...RETENTION_GAP, retention: { keepLast: 100 } }) },
    recoveryScenario: null,
  },
  {
    id: 16,
    key: 'posicion-eliminada-retencion',
    title: 'Posición eliminada por retención',
    preconditions: 'La desconexión dura más que la ventana de retención (`keepLast` pequeño).',
    impact: '`recovery-required`: el conector se detiene con evidencia y no aplica eventos posteriores; la reconciliación es `not-evaluable`.',
    evidence: { operations: ['connector.recovery-required', 'retention.advance'], metrics: ['distance.positions'] },
    recovery: 'Nuevo snapshot consistente + reanudación desde su corte + reconciliación.',
    activation: { scriptId: 'base', config: cdc({ ...RETENTION_GAP, retention: { keepLast: 3 } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ ...RETENTION_GAP, retention: { keepLast: 3 }, connector: { onRecoveryRequired: 'resnapshot' } }) },
  },
  {
    id: 17,
    key: 'conflicto-entre-versiones',
    title: 'Conflicto entre versiones',
    preconditions: 'T003 se actualiza, se elimina y se reinserta; el evento de la actualización antigua llega después de la eliminación.',
    impact: 'Sin marcador de borrado (`blind-upsert`) la clave resucita con el valor antiguo (80000).',
    evidence: { operations: ['queue.reorder', 'consumer.skip-stale'], metrics: ['reconcile.extra'] },
    recovery: '`versioned-upsert`: el marcador de borrado evita la resurrección.',
    activation: { scriptId: 'reinsert', config: cdc({ cut: { at: 45000 }, queue: { reorderOffsets: [5, 8] }, consumer: { applyPolicy: 'blind-upsert' } }) },
    recoveryScenario: { scriptId: 'reinsert', config: cdc({ cut: { at: 45000 }, queue: { reorderOffsets: [5, 8] }, consumer: { applyPolicy: 'versioned-upsert' } }) },
  },
  {
    id: 18,
    key: 'divergencia-manual',
    title: 'Divergencia manual en el destino',
    preconditions: 'Alguien edita el destino fuera de la canalización.',
    impact: 'La reconciliación marca la clave como `different`; el CDC no la corrige porque no hay cambios nuevos en el origen.',
    evidence: { operations: ['target.manual-edit'], metrics: ['reconcile.different', 'reconcile.diffCOP'] },
    recovery: 'Nuevo snapshot consistente (reemplazo atómico) y reconciliación.',
    activation: { scriptId: 'base', config: cdc({ manualTargetEdit: { at: 45000, key: 'T002', importe: 1 } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ manualTargetEdit: { at: 45000, key: 'T002', importe: 1 }, connector: { resnapshotAt: 46000 } }) },
  },
  {
    id: 19,
    key: 'reinicio-conector-recaptura',
    title: 'Reinicio del conector con re-captura',
    preconditions: 'El conector se reinicia desde un checkpoint anterior y re-captura cambios ya entregados con `eventId` nuevos.',
    impact: '`dedupPolicy = event-id` no reconoce la re-captura (eventId nuevos): se re-aplican 3 eventos y T009 y T001 quedan con una fila de más. Aparte, `append` acumula una fila por cada UPDATE (T001, T002) aunque no haya reinicio. Resultado: 9 filas, T001, T002 y T009 duplicadas.',
    evidence: { operations: ['connector.restart', 'connector.emit'], metrics: ['events.captured', 'reconcile.duplicate'] },
    recovery: 'La deduplicación por posición reconoce la re-captura (misma posición, `eventId` distinto) y la aplicación `versioned-upsert` converge: el destino queda con 5 filas y sin diferencias.',
    activation: { scriptId: 'base', config: cdc({ connector: { restart: { at: 43000, rewindTransactions: 2 } }, consumer: { applyPolicy: 'append', dedupPolicy: 'event-id' } }) },
    recoveryScenario: { scriptId: 'base', config: cdc({ connector: { restart: { at: 43000, rewindTransactions: 2 } }, consumer: { applyPolicy: 'versioned-upsert', dedupPolicy: 'position' } }) },
  },
  {
    id: 20,
    key: 'fallo-mitad-carga-completa',
    title: 'Fallo a mitad de una carga completa',
    preconditions: 'Carga `truncate-insert` (no atómica) que falla tras `failAfterRows` filas.',
    impact: 'El destino queda publicado parcial (2 de 5 filas) y marcado como inconsistente.',
    evidence: { operations: ['snapshot.fail', 'target.truncate'], metrics: ['reconcile.missing'] },
    recovery: 'Reintentar la carga completa (o usar `atomic-replace`, que conserva el destino anterior).',
    activation: { scriptId: 'base', config: { strategy: 'full-load', writeMode: 'truncate-insert', failAfterRows: 2 } },
    recoveryScenario: { scriptId: 'base', config: { strategy: 'full-load', writeMode: 'truncate-insert', failAfterRows: 2, retryOnFail: true } },
  },
];

export function getIncident(id: number): IncidentDef | undefined {
  return INCIDENTS.find((i) => i.id === id);
}
