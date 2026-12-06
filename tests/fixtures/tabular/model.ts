import type { QuestionContent } from '../../../src/shared/evaluation/contracts';

/**
 * Dominio del fixture: transformación tabular determinística, fila a fila.
 * No hay reloj simulado, eventos discretos ni núcleo de simulación: el estado en una posición es el
 * resultado de aplicar, en orden, los primeros N pasos. Retroceder es volver a calcular con N-1.
 */
export interface RawRow { id: string; pais: string | null; monto: number | null }

export type Stage = 'pendiente' | 'recibida' | 'válida' | 'normalizada' | 'publicada' | 'rechazada';
export type StepKind = 'receive' | 'validate' | 'reject' | 'normalize' | 'publish';

export interface Step { kind: StepKind; rowId: string; label: string; note: string; explain: string }
export interface RowState { id: string; stage: Stage; pais: string | null; monto: number | null; original: RawRow; reason: string | null }
export interface TableState { rows: RowState[]; published: string[]; rejected: string[]; last: Step | null }

export const ROWS: readonly RawRow[] = [
  { id: 'f1', pais: ' co ', monto: 120 },
  { id: 'f2', pais: 'MX', monto: null },
  { id: 'f3', pais: 'pe', monto: 80 },
];

const missing = (row: RawRow): string[] => (['pais', 'monto'] as const).filter((k) => row[k] === null || row[k] === '');
export const normalize = (pais: string): string => pais.trim().toUpperCase();

/** Plan de pasos: recibir, validar la estructura y, según el resultado, normalizar y publicar o rechazar. */
export function buildSteps(rows: readonly RawRow[]): Step[] {
  return rows.flatMap((row): Step[] => {
    const gaps = missing(row);
    const head: Step[] = [
      { kind: 'receive', rowId: row.id, label: 'Recibir registro', note: row.id, explain: `Se toma la fila ${row.id} de la entrada. Aún no se ha comprobado nada sobre ella.` },
      { kind: 'validate', rowId: row.id, label: 'Validar estructura', note: gaps.length ? `falta ${gaps.join(', ')}` : 'completa',
        explain: gaps.length ? `La fila ${row.id} no tiene valor en «${gaps.join('», «')}»: no cumple la estructura mínima.` : `La fila ${row.id} tiene todos los campos obligatorios.` },
    ];
    if (gaps.length) {
      return [...head, { kind: 'reject', rowId: row.id, label: 'Rechazar', note: `falta ${gaps.join(', ')}`, explain: `La fila ${row.id} se aparta con su motivo. No se normaliza ni se publica.` }];
    }
    const out = normalize(row.pais as string);
    return [...head,
      { kind: 'normalize', rowId: row.id, label: 'Normalizar campo', note: `pais: «${row.pais}» → «${out}»`, explain: `El país de ${row.id} se recorta y se pasa a mayúsculas: «${row.pais}» queda como «${out}».` },
      { kind: 'publish', rowId: row.id, label: 'Publicar', note: row.id, explain: `La fila ${row.id}, ya normalizada, se escribe en la salida.` },
    ];
  });
}

/** Estado de la tabla tras aplicar los primeros `position` pasos. Función pura. */
export function stateAt(rows: readonly RawRow[], steps: readonly Step[], position: number): TableState {
  const state: TableState = {
    rows: rows.map((r) => ({ id: r.id, stage: 'pendiente', pais: r.pais, monto: r.monto, original: r, reason: null })),
    published: [], rejected: [], last: null,
  };
  const n = Math.max(0, Math.min(steps.length, Math.floor(position)));
  for (let i = 0; i < n; i++) {
    const step = steps[i];
    const row = state.rows.find((r) => r.id === step.rowId) as RowState;
    if (step.kind === 'receive') row.stage = 'recibida';
    else if (step.kind === 'validate') { if (!missing(row.original).length) row.stage = 'válida'; }
    else if (step.kind === 'reject') { row.stage = 'rechazada'; row.reason = step.note; state.rejected.push(row.id); }
    else if (step.kind === 'normalize') { row.stage = 'normalizada'; row.pais = normalize(row.pais as string); }
    else { row.stage = 'publicada'; state.published.push(row.id); }
    state.last = step;
  }
  return state;
}

/** Listado de pseudocódigo y línea que corresponde a cada tipo de paso. */
export const CODE: readonly { text: string }[] = [
  { text: 'para cada fila en entrada:' },
  { text: '    si faltan_campos(fila):          # estructura mínima' },
  { text: '        rechazar(fila, motivo)' },
  { text: '        continuar' },
  { text: '    fila.pais = mayusculas(recortar(fila.pais))' },
  { text: '    publicar(fila)' },
];
export const LINE_OF: Record<StepKind, number> = { receive: 0, validate: 1, reject: 2, normalize: 4, publish: 5 };

export const QUESTIONS: readonly QuestionContent[] = [
  {
    id: 'q-orden', prompt: '¿Por qué se valida la estructura antes de normalizar el país?',
    answer: 'Porque normalizar un campo ausente no tiene sentido y ocultaría el defecto.',
    why: 'La validación decide si la fila puede continuar; la normalización supone que el campo existe.',
    misconceptions: ['Normalizar primero «arregla» las filas incompletas.', 'El orden de las etapas no cambia el resultado.'],
  },
  {
    id: 'q-rechazo', prompt: '¿Qué ocurre con una fila rechazada?',
    answer: 'Se aparta con su motivo y no llega a la salida.',
    why: 'Una fila que no cumple la estructura mínima no debe publicarse como si fuera válida.',
    misconceptions: ['La fila rechazada se publica con valores vacíos.'],
  },
];
