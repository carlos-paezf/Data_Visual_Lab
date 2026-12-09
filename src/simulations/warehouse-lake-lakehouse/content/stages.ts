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
  comparator: { label: 'Comparador de arquitecturas', hint: 'Los tres perfiles con los mismos datos, en cuatro estratos' },
  plan: { label: 'Visor del plan', hint: 'Operadores de la ejecución con sus contadores' },
  pruning: { label: 'Inspector de poda', hint: 'Qué evita cada mecanismo y cuánto' },
  storage: { label: 'Explorador de almacenamiento', hint: 'Objetos, rutas, tamaños simulados y particiones del almacén' },
  formats: { label: 'Explorador de formatos de archivo', hint: 'El mismo contenido en CSV, JSON, Avro y Parquet' },
  parquet: { label: 'Inspector de Parquet', hint: 'Pie, grupos de filas, columnas y estadísticas de un archivo Parquet simulado' },
  metadata: { label: 'Explorador de metadatos', hint: 'Catálogo, esquema, manifiesto, versiones y estadísticas' },
  transactions: { label: 'Visor de transacciones', hint: 'Archivos candidatos, puntero de versión, commits, abortos, huérfanos y lectores' },
  snapshots: { label: 'Explorador de snapshots', hint: 'Versiones retenidas, lectura por versión, rollback y expiración' },
  compaction: { label: 'Visor de compactación', hint: 'Archivos de datos y de borrado, tamaños, compactación y limpieza' },
  cost: { label: 'Comparador de cargas y costos', hint: 'Separación de almacenamiento y cómputo, cargas de trabajo y costos ilustrativos' },
  governance: { label: 'Inspector de gobernanza', hint: 'Roles, clasificación, enmascaramiento, auditoría, retención y decisión' },
} as const satisfies Record<string, StageMeta>;

/** Identificador de vista: derivado de las claves del registro (no se mantiene a mano en otro sitio). */
export type StageId = keyof typeof STAGE_REGISTRY;
export const STAGE_IDS = Object.keys(STAGE_REGISTRY) as readonly StageId[];
export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && Object.hasOwn(STAGE_REGISTRY, v);
