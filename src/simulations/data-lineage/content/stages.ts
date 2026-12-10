/**
 * Registro de vistas del escenario (solo datos: sin React). `StageId` se DERIVA de este registro: añadir una vista = añadir su entrada
 * aquí y su componente en `components/Stage.tsx` (`STAGE_COMPONENTS`, un `Record<StageId, …>` que el compilador obliga a completar).
 */
export interface StageMeta {
  /** Etiqueta de la pestaña. */
  readonly label: string;
  /** Descripción breve (título de la pestaña y nombre accesible del panel). */
  readonly hint: string;
}

export const STAGE_REGISTRY = {
  graph: { label: 'Grafo de linaje', hint: 'Grafo de tablas con recorrido ascendente o descendente y estado de confirmación de cada arista' },
  records: { label: 'Inspector de registros', hint: 'Una fila: valores según el rol, disposición y evidencia de la ejecución' },
  columns: { label: 'Explorador de columnas', hint: 'Una columna, las columnas de las que sale y la transformación de cada arista: copia, renombre, cálculo, clave, filtro, agregado' },
  runs: { label: 'Línea de tiempo de ejecuciones', hint: 'Ejecuciones de los procesos, sus versiones de entrada y de salida y las aristas de ejecución' },
  contributions: { label: 'Contribuciones', hint: 'Una celda de Gold o de un indicador y las filas de origen que la forman' },
} as const satisfies Record<string, StageMeta>;

/** Identificador de vista: derivado de las claves del registro (no se mantiene a mano en otro sitio). */
export type StageId = keyof typeof STAGE_REGISTRY;
export const STAGE_IDS = Object.keys(STAGE_REGISTRY) as readonly StageId[];
export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && Object.hasOwn(STAGE_REGISTRY, v);
