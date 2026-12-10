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
  versions: { label: 'Comparador de versiones', hint: 'Dos versiones de un dataset: qué filas, celdas y aristas de ejecución cambian y qué versiones se reutilizan sin cambio' },
  impact: { label: 'Análisis de impacto', hint: 'Un cambio hipotético: lo que el linaje alcanza (potencial) frente a lo que cambia al reejecutar el pipeline (efectivo)' },
  rootcause: { label: 'Causa raíz', hint: 'Una celda anómala: recorrido ascendente hasta las filas de origen y reglas candidatas, y propagación a los consumidores' },
  catalog: { label: 'Catálogo frente a observado', hint: 'Aristas declaradas por el catálogo frente a las observadas por las ejecuciones, con las desconocidas, las inferidas y las discrepancias' },
  governance: { label: 'Gobierno y redacción', hint: 'Una fila y sus columnas clasificadas: qué recibe cada rol (valor, máscara u oculto) y hasta dónde se propaga una columna restringida' },
  export: { label: 'Exportación de eventos', hint: 'Los eventos de una ejecución (run, job, entradas, salidas y facetas de columna) como JSON legible, en un formato inspirado en OpenLineage' },
  lab: { label: 'Laboratorio', hint: 'Un caso con uno o dos incidentes sin identificar: investigue con las demás vistas y envíe su diagnóstico' },
  contributions: { label: 'Contribuciones', hint: 'Una celda de Gold o de un indicador y las filas de origen que la forman' },
} as const satisfies Record<string, StageMeta>;

/** Identificador de vista: derivado de las claves del registro (no se mantiene a mano en otro sitio). */
export type StageId = keyof typeof STAGE_REGISTRY;
export const STAGE_IDS = Object.keys(STAGE_REGISTRY) as readonly StageId[];
export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && Object.hasOwn(STAGE_REGISTRY, v);
