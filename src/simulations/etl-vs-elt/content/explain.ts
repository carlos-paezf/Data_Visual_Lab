import { ruleById } from '../domain/rules';
import type { CellChange, Issue, OpKind, OpResult, Value } from '../domain/types';

/** Texto de un valor de celda: las cadenas entre comillas latinas, los nulos y ausentes con su nombre. */
export const show = (v: Value | undefined): string => (v === undefined ? '(ausente)' : v === null ? 'NULL' : typeof v === 'number' ? String(v) : `«${v}»`);

export const ISSUE_LABEL: Record<Issue['kind'], string> = {
  invalid: 'Inválido', incomplete: 'Incompleto', ambiguous: 'Ambiguo', 'pending-review': 'Pendiente de revisión', duplicate: 'Duplicado',
};
export const CATEGORY_LABEL: Record<CellChange['category'], string> = {
  formato: 'Cambio de formato', tipo: 'Conversión de tipo', contenido: 'Cambio de contenido',
};
export const FIELD_LABEL: Record<string, string> = {
  transaction_id: 'transacción', customer_id: 'cliente', amount: 'importe', date: 'fecha', city: 'ciudad', segment: 'segmento',
};

/** Por qué existe cada operación y qué consecuencia tiene para lo que viene después. */
const WHY: Record<Exclude<OpKind, 'retry'>, string> = {
  extract: 'Extraer es copiar, no interpretar: se comprueba que el lote llegó completo, pero aún no se juzga su contenido.',
  land: 'Guardar una copia fiel de lo extraído permite auditar y reprocesar sin volver a pedir los datos a la fuente.',
  standardize: 'Sin un esquema común no se pueden aplicar las mismas reglas a fuentes distintas.',
  'check-required': 'Un registro incompleto no puede evaluarse con las reglas siguientes. Decidir qué hacer con él es una política, no un tecnicismo.',
  'cast-amount': 'Sin tipo numérico no se puede sumar ni comparar: «100.000» como texto es menor que «50.000».',
  'check-amount': 'La regla pertenece al negocio. En otro escenario un importe negativo podría ser una devolución legítima.',
  'cast-date': 'Aceptar una fecha inexistente o «arreglarla» a ojo fabricaría un dato que nadie registró.',
  dedupe: 'Publicar dos veces la misma venta infla los indicadores. La precedencia debe ser una regla escrita, no el azar del orden de llegada.',
  'clean-catalog': 'Si « bogotá » y «Bogotá» fueran ciudades distintas, las ventas se repartirían en dos grupos.',
  'check-customer': 'Validar antes del JOIN convierte una pérdida silenciosa en un registro contabilizado y revisable.',
  enrich: 'El JOIN añade contexto. Su tipo y la unicidad de la clave deciden si se pierden o se multiplican filas.',
  'check-output': 'Es la última barrera: comprueba que lo que se va a publicar es coherente con lo que se adquirió.',
  load: 'Es el momento en que el resultado queda visible para quien consume los datos.',
  aggregate: 'Un indicador es tan fiable como los registros de los que sale; por eso debe poder rastrearse hasta ellos.',
  rerun: 'Los pipelines se repiten: por calendario, por un reintento o por un reproceso. El resultado no debería depender de cuántas veces corran.',
};

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export interface Explanation { input: string; operation: string; output: string; why: string }

/**
 * Explicación de una operación, generada a partir de su resultado: entrada, operación, salida y por qué.
 * Con candado (Evaluación) la salida se limita a lo observable: la nota del motor razona el resultado y no se muestra.
 */
export function explainOp(op: OpResult, locked = false): Explanation {
  const kind = (op.kind === 'retry' ? op.of : op.kind) as Exclude<OpKind, 'retry'>;
  const rule = op.ruleId ? ruleById(op.ruleId) : null;
  const first = op.changes[0];
  const changes = op.changes.length
    ? `${plural(op.changes.length, 'celda modificada', 'celdas modificadas')} (p. ej. ${first.rid}, ${first.field}: ${show(first.before)} → ${show(first.after)}).`
    : '';
  const issues = op.issues.length
    ? `${plural(op.issues.length, 'registro apartado', 'registros apartados')}: ${op.issues.slice(0, 4).map(({ rid, issue }) => `${rid} (${issue.field} = ${show(issue.found)})`).join(', ')}${op.issues.length > 4 ? '…' : ''}.`
    : '';
  const output = op.status === 'skipped' ? 'Sin efecto: la operación no se ejecuta.'
    : [changes, issues].filter(Boolean).join(' ') || (locked ? '' : op.note) || 'Ningún registro cambia ni se aparta.';
  return {
    input: kind === 'rerun' ? 'El lote ya transformado por la primera ejecución.'
      : kind === 'extract' ? `${op.facts.disponibles ?? op.inputCount} registros disponibles en las fuentes.`
      : kind === 'aggregate' ? 'Las filas publicadas en analytics.ventas.' : `${plural(op.inputCount, 'registro vigente', 'registros vigentes')}.`,
    operation: `${rule ? `${rule.statement} ` : ''}Dónde se ejecuta: ${op.where}.`,
    output,
    // La nota del motor ya figura en la salida cuando no hay cambios; aquí solo se repite si explica un fallo o una advertencia.
    why: `${(changes || issues) && (op.status === 'failed' || op.status === 'warning') ? `${op.note} ` : ''}${WHY[kind]}`.trim(),
  };
}

/** Frase breve para la franja inferior: qué acaba de ocurrir en cada tubería. */
export function captionOf(etl: OpResult | null, elt: OpResult | null): string {
  if (!etl || !elt) return 'Pulse «Siguiente operación» o «Reproducir»: las dos tuberías reciben los mismos datos y aplican las mismas reglas.';
  const same = etl.title === elt.title;
  const head = same ? etl.title : `ETL: ${etl.title.toLowerCase()} · ELT: ${elt.title.toLowerCase()}`;
  const where = etl.where === elt.where ? etl.where : `ETL: ${etl.where.toLowerCase()}; ELT: ${elt.where.toLowerCase()}`;
  // La nota es la de cada tubería: si difieren (un fallo, una carga distinta), se muestran las dos.
  const note = etl.note === elt.note ? etl.note : `ETL: ${etl.note} ELT: ${elt.note}`;
  return `${head}. ${where}. ${note}`;
}

export const STATUS_LABEL: Record<OpResult['status'], string> = { ok: 'Ejecutada', failed: 'Fallida', skipped: 'Omitida', warning: 'Con advertencia' };
