/**
 * ÚNICA fuente de verdad de la clasificación de atributos (D.10; lección Medallion). Toda política, máscara, vista,
 * retención y texto de gobernanza del dominio se DERIVA de las tablas de este archivo: ningún otro archivo del
 * dominio escribe un nivel de clasificación como literal (lo comprueba una prueba que busca esos literales).
 *
 * Los controles son SIMULADOS y declarados como tales: clasificar aquí no cifra ni protege nada en el navegador.
 */
import type { ResultRow } from './types';
import { deepFreeze } from './util';

/* ───────────── Niveles ───────────── */

/** Niveles de sensibilidad, de menor a mayor. `rank` ordena; el identificador es estable. */
export interface ClassificationLevel {
  readonly id: string;
  readonly label: string;
  readonly rank: number;
  readonly description: string;
  /** Retención máxima simulada, en ticks del reloj lógico (A6): lo más sensible se conserva menos tiempo. */
  readonly retentionTicks: number;
  /** Cómo se presenta el valor a quien no tiene autorización plena. */
  readonly mask: 'none' | 'pseudonym-hash' | 'redact';
}

const LEVEL_TABLE = {
  internal: {
    id: 'interno',
    label: 'Interno',
    rank: 1,
    description: 'Dato de uso interno de la organización; no se publica fuera de ella.',
    retentionTicks: 100_000,
    mask: 'none',
  },
  business: {
    id: 'confidencial-negocio',
    label: 'Confidencial de negocio',
    rank: 2,
    description: 'Dato cuya revelación afecta al negocio (montos, márgenes); acceso por necesidad de uso.',
    retentionTicks: 50_000,
    mask: 'redact',
  },
  restricted: {
    id: 'restringido',
    label: 'Restringido',
    rank: 3,
    description: 'Identifica o puede identificar a una persona (incluso seudónimo): mínimo acceso y mínima retención.',
    retentionTicks: 10_000,
    mask: 'pseudonym-hash',
  },
} as const satisfies Record<string, ClassificationLevel>;

export type LevelKey = keyof typeof LEVEL_TABLE;
export const LEVELS: Readonly<Record<LevelKey, ClassificationLevel>> = deepFreeze({ ...LEVEL_TABLE });
/** Niveles ordenados de menor a mayor sensibilidad. */
export const LEVEL_ORDER: readonly ClassificationLevel[] = deepFreeze(Object.values(LEVELS).slice().sort((a, b) => a.rank - b.rank));

export const levelById = (id: string): ClassificationLevel | undefined => LEVEL_ORDER.find((l) => l.id === id);

/* ───────────── Atributos (D.10) ───────────── */

export type AttributeKind = 'identifier' | 'dimension' | 'measure';

export interface AttributeClassification {
  readonly attribute: string;
  readonly level: ClassificationLevel;
  /** Papel analítico: un rol que solo recibe agregados puede ver dimensiones (agrupar), no identificadores. */
  readonly kind: AttributeKind;
  /** Explicación del porqué (texto de gobernanza derivado). */
  readonly rationale: string;
}

const attr = (attribute: string, level: ClassificationLevel, kind: AttributeKind, rationale: string): AttributeClassification => ({ attribute, level, kind, rationale });

/** `cliente` = identificador seudónimo (restringido); `ciudad` = interno; `importe` = confidencial de negocio; `txn` = interno. */
export const ATTRIBUTE_CLASSIFICATION: readonly AttributeClassification[] = deepFreeze([
  attr('cliente', LEVELS.restricted, 'identifier', 'identificador seudónimo de una persona: permite reidentificar al cruzarlo con otras fuentes'),
  attr('ciudad', LEVELS.internal, 'dimension', 'atributo geográfico agregado: no identifica a una persona por sí solo'),
  attr('importe', LEVELS.business, 'measure', 'monto de la venta: dato confidencial de negocio'),
  attr('txn', LEVELS.internal, 'identifier', 'identificador técnico de la transacción: uso interno'),
  // Ampliación sobre D.10: columnas de calendario de S1/S2, necesarias para que ninguna columna conocida quede sin clasificar.
  attr('fecha', LEVELS.internal, 'dimension', 'fecha de la venta: dimensión temporal sin identificación personal'),
  attr('mes', LEVELS.internal, 'dimension', 'mes de partición derivado de la fecha: dimensión temporal'),
]);

/** Objetos no estructurados sintéticos del Lake (documentos e imágenes): restringidos. */
export const OPAQUE_KIND_CLASSIFICATION: Readonly<Record<'document' | 'image', ClassificationLevel>> = deepFreeze({
  document: LEVELS.restricted,
  image: LEVELS.restricted,
});

/** Atributo sin clasificar: se trata como el nivel MÁS sensible (política segura por defecto). */
export const UNCLASSIFIED_DEFAULT: ClassificationLevel = LEVELS.restricted;

export function classificationOf(attribute: string): AttributeClassification | undefined {
  return ATTRIBUTE_CLASSIFICATION.find((a) => a.attribute === attribute);
}

/** Nivel efectivo de un atributo (los desconocidos, p. ej. columnas de agregados, no se infieren aquí: ver `levelOfColumn`). */
export function levelOfAttribute(attribute: string): ClassificationLevel {
  return classificationOf(attribute)?.level ?? UNCLASSIFIED_DEFAULT;
}

/**
 * Nivel de una columna de salida: `cliente` → su nivel; `sum(importe)` → el del atributo agregado (un agregado de un
 * atributo confidencial sigue siendo confidencial). Etiquetas desconocidas → política segura por defecto.
 */
export function levelOfColumn(column: string): ClassificationLevel {
  const base = baseAttribute(column);
  return base === '*' ? LEVELS.internal : levelOfAttribute(base);
}

/** Papel analítico de una columna (`fn(col)` → el del atributo base); lo desconocido se trata como identificador. */
export function kindOfColumn(column: string): AttributeKind {
  return classificationOf(baseAttribute(column))?.kind ?? 'identifier';
}

/** `fn(col)` → `col`; cualquier otro texto se devuelve igual. */
export function baseAttribute(column: string): string {
  const m = /^[a-z]+\(([^()]*)\)$/.exec(column);
  if (!m) return column;
  return m[1] === '*' ? '*' : m[1];
}

export const isRestrictedAttribute = (attribute: string): boolean => levelOfColumn(attribute).rank >= LEVELS.restricted.rank;

/** Atributos del nivel dado o superior (derivado de la tabla). */
export function attributesAtOrAbove(level: ClassificationLevel): readonly string[] {
  return ATTRIBUTE_CLASSIFICATION.filter((a) => a.level.rank >= level.rank).map((a) => a.attribute);
}

/** Atributos de un nivel exacto. */
export function attributesOfLevel(level: ClassificationLevel): readonly string[] {
  return ATTRIBUTE_CLASSIFICATION.filter((a) => a.level.id === level.id).map((a) => a.attribute);
}

/* ───────────── Máscaras y textos derivados ───────────── */

/** Hash FNV-1a de 32 bits (determinista; solo ilustrativo: NO es un control criptográfico). */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Aplica la máscara del nivel del atributo. `none` conserva el valor. Determinista. */
export function maskValue(attribute: string, value: string | number | boolean | null): string | number | boolean | null {
  if (value === null) return null;
  const level = levelOfAttribute(attribute);
  switch (level.mask) {
    case 'none':
      return value;
    case 'redact':
      return '***';
    case 'pseudonym-hash':
      return `h${fnv1a(`${attribute}:${String(value)}`).toString(16).padStart(8, '0')}`;
  }
}

/** Aplica las máscaras de una decisión a las filas de un resultado (el ejecutor la usa al entregar el resultado: R2-05). */
export function maskRows(rows: readonly ResultRow[], masked: readonly string[]): readonly ResultRow[] {
  if (masked.length === 0) return rows;
  return rows.map((r) => {
    const out: Record<string, ResultRow[string]> = { ...r };
    for (const c of masked) {
      const v = out[c];
      if (v !== undefined && (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' || v === null)) out[c] = maskValue(baseAttribute(c), v);
    }
    return out;
  });
}

/** Clasificación para la entrada del catálogo técnico (`CatalogEntry.classification`): atributo → id de nivel. */
export function catalogClassification(): Readonly<Record<string, string>> {
  return Object.fromEntries(ATTRIBUTE_CLASSIFICATION.map((a) => [a.attribute, a.level.id]));
}

/** Políticas textuales derivadas de la clasificación (se guardan en `CatalogEntry.policies`). */
export function derivedPolicies(): readonly string[] {
  return ATTRIBUTE_CLASSIFICATION.map(
    (a) => `${a.attribute}: ${a.level.label}; presentación ${maskDescription(a.level)}; retención máxima ${a.level.retentionTicks} ticks lógicos`,
  );
}

export function maskDescription(level: ClassificationLevel): string {
  return level.mask === 'none' ? 'sin máscara' : level.mask === 'redact' ? 'ocultada (***) a quien no tiene acceso por necesidad de uso' : 'seudonimizada con hash a quien no tiene acceso pleno';
}

/** Texto explicativo de un atributo (UI, métricas, motivos de rechazo). */
export function classificationText(attribute: string): string {
  const c = classificationOf(attribute);
  if (!c) return `${attribute}: sin clasificar; se trata como ${UNCLASSIFIED_DEFAULT.label} (política segura)`;
  return `${attribute}: ${c.level.label} — ${c.rationale}`;
}

/** Retención máxima simulada (ticks lógicos) aplicable a un atributo. */
export const retentionTicksOf = (attribute: string): number => levelOfAttribute(attribute).retentionTicks;

/** Retención de un objeto no estructurado del Lake. */
export const opaqueRetentionTicks = (kind: 'document' | 'image'): number => OPAQUE_KIND_CLASSIFICATION[kind].retentionTicks;

/** Retención de una tabla = la del atributo MÁS sensible de sus columnas (la más corta). */
export function retentionTicksOfColumns(columns: readonly string[]): number {
  let min = Number.POSITIVE_INFINITY;
  for (const c of columns) min = Math.min(min, levelOfColumn(c).retentionTicks);
  return Number.isFinite(min) ? min : UNCLASSIFIED_DEFAULT.retentionTicks;
}
