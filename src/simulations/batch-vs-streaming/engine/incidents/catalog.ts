import type { IncidentType } from '../types';

export interface IncidentInfo {
  type: IncidentType;
  label: string;
  /** Duración por defecto en ms (solo incidentes con ventana temporal). */
  duration?: number;
  cause: string;
  component: string;
  impact: string;
  mitigation: string;
  governance: string;
}

/** Catálogo de incidentes inyectables. Cada uno altera la lógica del motor (ver simulate.ts). */
export const INCIDENTS: IncidentInfo[] = [
  {
    type: 'duplicate', label: 'Evento duplicado',
    cause: 'El canal reenvía una transacción ya emitida (reintento del cliente o del productor).',
    component: 'Validación / deduplicación en ambos procesadores.',
    impact: 'Sin deduplicación la venta se contabiliza dos veces y el agregado queda inflado.',
    mitigation: 'Clave de idempotencia (tx_id), deduplicación con estado, escrituras upsert en el destino.',
    governance: 'Integridad: afecta la exactitud y unicidad. Requiere reglas de calidad y trazabilidad por tx_id.',
  },
  {
    type: 'invalid', label: 'Estructura inválida',
    cause: 'El payload llega sin el campo amount (cambio de esquema o error del canal).',
    component: 'Data Validation (regla de estructura).',
    impact: 'El registro se rechaza y se desvía; no participa del agregado.',
    mitigation: 'Contratos de datos, schema registry, dead letter queue y alertas de calidad.',
    governance: 'Calidad: completitud y validez. El rechazo debe quedar registrado para auditoría.',
  },
  {
    type: 'domain', label: 'Valor fuera de dominio',
    cause: 'Monto negativo: error de captura o regla de negocio mal aplicada en el origen.',
    component: 'Data Validation (regla de negocio).',
    impact: 'Se rechaza; si pasara, distorsionaría total y promedio.',
    mitigation: 'Reglas de dominio versionadas, cuarentena y revisión por el dueño del dato.',
    governance: 'Calidad: validez y consistencia. Define quién corrige y con qué SLA.',
  },
  {
    type: 'late', label: 'Evento tardío',
    cause: 'El evento ocurrió hace 6 s pero llega ahora (dispositivo sin conexión, reintento lento).',
    component: 'Ventanas temporales y agregados por Event Time.',
    impact: 'Su ventana puede haber emitido ya: se descarta, corrige o deriva según la política.',
    mitigation: 'Watermarks, allowed lateness, salidas laterales y reprocesamiento batch.',
    governance: 'Oportunidad y exactitud: hay que declarar hasta cuándo un resultado es provisional.',
  },
  {
    type: 'out_of_order', label: 'Evento fuera de orden',
    cause: 'Latencias de red distintas alteran el orden de llegada respecto del orden real.',
    component: 'Stream Processor (asignación a ventanas por Event Time).',
    impact: 'Procesar por orden de llegada asignaría el evento al periodo equivocado.',
    mitigation: 'Procesar por Event Time con watermark que tolere el desorden esperado.',
    governance: 'Exactitud temporal: el contrato del dato debe declarar qué marca de tiempo es la oficial (Event Time) y cuánto desorden se tolera; sin eso, dos reportes del mismo periodo no concilian.',
  },
  {
    type: 'outage', label: 'Interrupción del procesador', duration: 2500,
    cause: 'El proceso de cómputo se cae (fallo de nodo, despliegue, falta de memoria).',
    component: 'Batch Processor y consumidores del Stream Processor.',
    impact: 'Lo no confirmado se reprocesa o se pierde según la garantía de entrega; crece el backlog.',
    mitigation: 'Checkpoints, offsets confirmados, reintentos de lote y destinos idempotentes.',
    governance: 'Disponibilidad e integridad: la garantía de entrega es una decisión de diseño explícita.',
  },
  {
    type: 'saturation', label: 'Saturación de la cola',
    cause: 'Ráfaga de 8 eventos casi simultáneos (campaña, reintento masivo).',
    component: 'Staging Area y Event Broker.',
    impact: 'Crecen el backlog y el consumer lag; con buffer acotado actúa el backpressure.',
    mitigation: 'Buffers dimensionados, backpressure, autoescalado y particionamiento.',
    governance: 'Oportunidad: el SLA de frescura debe decir qué pasa bajo saturación (degradar, retrasar o descartar) y quién recibe la alerta. Descartar es una decisión del dueño del dato, no del operador.',
  },
  {
    type: 'capacity', label: 'Reducción de capacidad', duration: 6000,
    cause: 'El procesador opera 3 veces más lento (contención de recursos, vecino ruidoso).',
    component: 'Batch Processor y Stream Processor.',
    impact: 'Aumenta el tiempo de servicio; si la entrada supera la capacidad, la latencia crece sin límite.',
    mitigation: 'Monitoreo de lag, escalado horizontal, límites de recursos.',
    governance: 'Oportunidad: riesgo de incumplir el SLA de actualización.',
  },
  {
    type: 'sink_down', label: 'Fallo del destino', duration: 2000,
    cause: 'El almacenamiento de destino rechaza escrituras temporalmente.',
    component: 'Data Sink.',
    impact: 'Las escrituras fallan y se reintentan con espera; el procesador queda bloqueado.',
    mitigation: 'Reintentos con backoff, circuit breaker, buffer intermedio.',
    governance: 'Disponibilidad; ningún dato se pierde mientras la fuente lo retenga.',
  },
  {
    type: 'publish_retry', label: 'Reintento de publicación',
    cause: 'La escritura sí se aplicó, pero su confirmación se perdió (timeout).',
    component: 'Data Sink y lógica de reintento.',
    impact: 'El reintento escribe otra vez. En Streaming, si el destino no es idempotente, duplica la fila. El lote no duplica: su escritura es atómica y el reintento sustituye lo que estaba en pre-commit.',
    mitigation: 'Escrituras idempotentes (upsert por clave, sobrescritura por partición de lote) o transacciones.',
    governance: 'Integridad: at-least-once + idempotencia produce un resultado efectivamente único.',
  },
  {
    type: 'loss', label: 'Pérdida de un evento',
    cause: 'Falla la entrega del próximo evento entre el origen y la capa de entrada.',
    component: 'Event Producer / Ingestion Layer.',
    impact: 'Simplificación: bajo at-most-once el productor no espera confirmación del broker (en Kafka, acks=0) y el evento se pierde sin aviso; con las demás garantías reintenta.',
    mitigation: 'Confirmaciones del broker, reintentos del productor, conciliación con el origen.',
    governance: 'Integridad y completitud: la pérdida solo es aceptable si la política lo declara.',
  },
  {
    type: 'consumer_restart', label: 'Reinicio de un consumidor', duration: 800,
    cause: 'Un consumidor se reinicia (rebalanceo, despliegue).',
    component: 'Un consumidor del grupo (por defecto C0; el índice se ajusta al último consumidor si no existe).',
    impact: 'Reanuda desde el último offset confirmado; el evento en curso se reprocesa o se pierde.',
    mitigation: 'Confirmar offsets después de procesar y usar destinos idempotentes.',
    governance: 'Integridad: el offset confirmado define qué se reprocesa.',
  },
];

export const incidentInfo = (type: IncidentType): IncidentInfo =>
  INCIDENTS.find((x) => x.type === type) as IncidentInfo;
