import type { Operation } from '../domain';

/**
 * Enmascarado de veredictos bajo el candado de evaluación.
 *
 * Cada pregunta declara `reveals` (los elementos que contienen su respuesta) y `leaks` (textos que no pueden aparecer). Un rótulo o
 * un efecto de operación puede delatar el veredicto aunque el elemento que lo muestra no sea una vista del capítulo («Omitir obsoleto»,
 * «Rechaza ev-8…», «recovery-required», el nombre del modo de snapshot, un descarte por ROLLBACK). Toda superficie textual del módulo
 * (narrativa, explicación, historial, métricas, código, línea de progreso, diagrama) obtiene esos textos de las funciones de este archivo:
 *
 *  - `MASK_RULES` es la tabla de reglas. Una regla actúa sobre una operación (`test`) cuando alguna de sus `keys` está en
 *    `concealedKeys` del capítulo (es decir, es una `reveals` que ninguna pregunta del capítulo necesita como `evidence`).
 *  - La regla sustituye el rótulo por uno neutro («Decisión del consumidor») y el efecto por una frase que conserva la evidencia
 *    (identificadores, posiciones y offsets) sin el desenlace. También oculta la nota, el «por qué» y la línea de código activa.
 *  - Si ninguna regla coincide, el efecto solo se depura de los nombres del desenlace de una transacción (COMMIT, ROLLBACK) cuando
 *    `op:outcome` o `log:outcome` están ocultos.
 *
 * Para añadir un veredicto: agregue una regla con las claves de elemento que lo ocultan; la prueba de fugas comprueba que el texto original
 * no aparezca en ninguna superficie.
 */

export interface MaskRule {
  readonly id: string;
  /** Claves de elemento (véase `concealedKeys`): la regla actúa si alguna está oculta en el capítulo. */
  readonly keys: readonly string[];
  readonly test: (op: Operation) => boolean;
  /** Rótulo neutro; si falta se conserva el rótulo original. */
  readonly label?: string;
  /** Efecto neutro: conserva la evidencia (ids, posiciones, offsets) y omite el desenlace. */
  readonly effect: (op: Operation) => string;
}

const id = (op: Pick<Operation, 'actor' | 'kind'>): string => `${op.actor}.${op.kind}`;
const is = (...ids: string[]) => (op: Operation): boolean => ids.includes(id(op));
const eventOf = (op: Operation): string => (op.refs.eventId ? `${op.refs.eventId}${op.refs.offset !== undefined ? ` (offset ${op.refs.offset})` : ''}` : 'un evento');
const OUTCOME_WORDS = /\b(COMMIT|ROLLBACK)\b(?! en el destino)/g;
/** Sustituye el nombre del desenlace de una transacción por «FIN» (el log lo muestra igual con `log:outcome` oculto). */
export const scrubOutcome = (text: string): string => text.replace(OUTCOME_WORDS, 'FIN');

/** Elementos cuya ocultación implica que el desenlace de una transacción no se nombra. */
const OUTCOME_KEYS = ['op:outcome', 'log:outcome', 'log:disposition'] as const;
/** Elementos que contienen la decisión del consumidor ante un evento (aplicar, omitir, rechazar). */
const DECISION_KEYS = ['order:decisions', 'order:result', 'recovery:outcome', 'snapshot:verdict'] as const;
const RETENTION_KEYS = ['retention:verdict', 'retention:phases'] as const;
const SNAPSHOT_KEYS = ['snapshot:mode', 'snapshot:verdict'] as const;
const LOAD_KEYS = ['fullload:status'] as const;

export const MASK_RULES: readonly MaskRule[] = [
  { id: 'outcome', keys: ['op:outcome', 'log:outcome'], test: is('source.commit', 'source.rollback'), label: 'Fin de la transacción en el origen',
    effect: (op) => `Termina la transacción ${op.refs.txId ?? ''}`.trim() },
  { id: 'log-disposition', keys: OUTCOME_KEYS, test: is('connector.discard', 'connector.rollback-seen'), label: 'Fin de la transacción en el log',
    effect: (op) => `Fin de la transacción ${op.refs.txId ?? ''} en el log: el conector resuelve sus cambios`.replace('  ', ' ') },
  { id: 'emit-timing', keys: OUTCOME_KEYS, test: (op) => id(op) === 'connector.emit' && /sin esperar/.test(op.effect), label: 'Emitir evento',
    effect: (op) => op.effect.replace(/\s+sin esperar al \w+/, '') },
  { id: 'consumer-decision', keys: DECISION_KEYS, test: is('consumer.skip-duplicate', 'consumer.skip-stale'), label: 'Decisión del consumidor',
    effect: (op) => `El consumidor decide qué hacer con ${eventOf(op)}` },
  { id: 'consumer-apply', keys: ['order:decisions'], test: is('consumer.apply'), label: 'Decisión del consumidor',
    effect: (op) => `El consumidor decide qué hacer con ${op.refs.txId ? `los eventos de ${op.refs.txId}` : 'los eventos pendientes'}` },
  { id: 'consumer-reject', keys: ['schemas:decision', 'schemas:detect', 'recon:verdict'], test: is('consumer.reject'), label: 'Decisión del consumidor',
    effect: (op) => `El consumidor evalúa ${eventOf(op)}` },
  { id: 'snapshot-mode', keys: SNAPSHOT_KEYS, test: is('snapshot.start'), label: 'Iniciar lectura inicial',
    effect: (op) => op.effect.replace(/snapshot (consistent-cut|fuzzy-from-start|fuzzy-from-end|fuzzy-append|restart|resume-without-cut)/, 'snapshot') },
  { id: 'snapshot-resume', keys: SNAPSHOT_KEYS, test: is('snapshot.resume'), label: 'Continuar el snapshot',
    effect: () => 'Continúa la lectura del snapshot' },
  { id: 'retention-check', keys: RETENTION_KEYS, test: is('connector.reconnect', 'connector.recovery-required'), label: 'Comprobar la posición de reinicio',
    effect: (op) => {
      const first = /primera disponible: (\d+)/.exec(op.effect)?.[1];
      return `El conector comprueba la posición necesaria ${op.refs.lsn ?? ''}${first ? ` frente a la primera disponible (${first})` : ''}`.replace('  ', ' ');
    } },
  { id: 'checkpoint-timing', keys: ['ckpt:effect', 'recovery:outcome'], test: is('checkpoint.persist'),
    effect: (op) => op.effect.replace(/\s*\(PREMATURO[^)]*\)/, '') },
  { id: 'load-mode', keys: LOAD_KEYS, test: is('snapshot.start', 'snapshot.fail', 'target.truncate'), label: 'Carga completa',
    effect: (op) => (id(op) === 'snapshot.start' ? op.effect.replace(/\((atomic-replace|append|truncate-insert)\),?\s*/, '') : id(op) === 'snapshot.fail' ? 'La carga se detiene' : 'Escritura en el destino') },
  { id: 'load-write', keys: LOAD_KEYS, test: (op) => id(op) === 'target.commit' && /^(Publica la tabla temporal|Añade|INSERT \S+ en el destino)/.test(op.effect), label: 'Escritura en el destino',
    effect: (op) => `Escribe en el destino${/(\d+) fila/.exec(op.effect)?.[1] ? ` (${/(\d+) fila/.exec(op.effect)?.[1]} fila(s))` : ''}` },
];

/** Regla activa para una operación bajo las claves ocultas, o `null` si su rótulo y efecto se muestran tal cual. */
export function maskRuleFor(op: Operation, hidden: ReadonlySet<string>): MaskRule | null {
  if (hidden.size === 0) return null;
  return MASK_RULES.find((r) => r.keys.some((k) => hidden.has(k)) && r.test(op)) ?? null;
}

/** `true` si la operación es de tipo veredicto bajo el candado: su línea de código, su nota y su «por qué» tampoco se muestran. */
export const isMasked = (op: Operation, hidden: ReadonlySet<string>): boolean => maskRuleFor(op, hidden) !== null;

export const outcomeHidden = (hidden: ReadonlySet<string>): boolean => hidden.has('op:outcome') || hidden.has('log:outcome');

/** Efecto mostrado de una operación: el neutro de la regla o, si no hay regla, el efecto sin el nombre del desenlace cuando este se oculta. */
export function maskedEffectText(op: Operation, hidden: ReadonlySet<string>): string {
  const rule = maskRuleFor(op, hidden);
  if (rule) return rule.effect(op);
  return outcomeHidden(hidden) ? scrubOutcome(op.effect) : op.effect;
}

/** Nota de la operación: se omite si la operación es de tipo veredicto (la nota suele nombrar el desenlace). */
export function maskedNoteText(op: Operation, hidden: ReadonlySet<string>): string | null {
  if (isMasked(op, hidden)) return null;
  return op.note ? (outcomeHidden(hidden) ? scrubOutcome(op.note) : op.note) : null;
}

/** Estado de un nodo del diagrama: neutro cuando el estado delata el veredicto del capítulo (bloqueo, recuperación requerida). */
export function maskedNodeStatus(node: 'connector' | 'consumer', status: string, text: string, hidden: ReadonlySet<string>): string {
  const concealed = node === 'connector' ? RETENTION_KEYS.some((k) => hidden.has(k)) : hidden.has('schemas:decision') || hidden.has('schemas:detect');
  const verdict = node === 'connector' ? status === 'recovery-required' || status === 'disconnected' : status === 'blocked';
  return concealed && verdict ? 'estado no mostrado' : text;
}

/** Claves cuya ocultación implica que el número de copias de una fila en el destino (×n) es parte de la respuesta. */
const COPIES_KEYS = ['ckpt:effect', 'recovery:outcome', 'order:result', 'boundary:consistency', 'fullload:status'] as const;

/** Valor «después» de un cambio: sin el marcador de copias «(×n)» cuando el capítulo oculta el efecto sobre el destino. */
export function maskedChangeValue(after: string, hidden: ReadonlySet<string>): string {
  return COPIES_KEYS.some((k) => hidden.has(k)) ? after.replace(/\s*\(×\d+\)/, '') : after;
}
