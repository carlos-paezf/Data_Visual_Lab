/**
 * Capacidades por perfil arquitectónico (D.4) y resolución de optimizaciones. Los perfiles son definiciones
 * explícitas «en este perfil simulado»; no describen productos.
 */
import type { FileFormat, ProfileId } from '../contract';
import { traitsOf } from '../storage/formats';
import type { Optimizations, PlanSource } from '../types';
import { deepFreeze } from '../util';

export interface ProfileCapabilities {
  readonly id: ProfileId;
  readonly storage: 'segments' | 'objects';
  readonly schemaPolicy: 'on-write' | 'on-read-or-contract' | 'table-metadata';
  readonly formats: readonly FileFormat[];
  readonly transactions: 'engine-acid' | 'none' | 'atomic-pointer-swap';
  readonly history: boolean;
  readonly independentEngine: boolean;
  readonly statsSource: 'segment-catalog+footer' | 'footer' | 'manifest+footer';
  readonly sources: readonly PlanSource[];
  readonly partitionPruning: boolean;
  readonly projectionPruning: boolean;
  /** FileSkip: descarte de archivos por estadísticas de metadatos de tabla, sin abrirlos. */
  readonly fileSkip: boolean;
  /** RowGroupSkip: descarte de grupos por las estadísticas del pie (requiere abrir el archivo). */
  readonly groupSkip: boolean;
  readonly predicatePushdown: boolean;
}

export const PROFILE_CAPABILITIES: Readonly<Record<ProfileId, ProfileCapabilities>> = deepFreeze({
  warehouse: {
    id: 'warehouse',
    storage: 'segments',
    schemaPolicy: 'on-write',
    formats: ['segment'],
    transactions: 'engine-acid',
    history: true,
    independentEngine: false,
    statsSource: 'segment-catalog+footer',
    sources: ['table'],
    partitionPruning: true,
    projectionPruning: true,
    fileSkip: true,
    groupSkip: true,
    predicatePushdown: true,
  },
  lake: {
    id: 'lake',
    storage: 'objects',
    schemaPolicy: 'on-read-or-contract',
    formats: ['csv', 'json', 'avro', 'parquet'],
    transactions: 'none',
    history: false,
    independentEngine: true,
    statsSource: 'footer',
    sources: ['lake-listing', 'lake-catalog'],
    partitionPruning: true,
    projectionPruning: true,
    fileSkip: false,
    groupSkip: true,
    predicatePushdown: true,
  },
  lakehouse: {
    id: 'lakehouse',
    storage: 'objects',
    schemaPolicy: 'table-metadata',
    formats: ['parquet'],
    transactions: 'atomic-pointer-swap',
    history: true,
    independentEngine: true,
    statsSource: 'manifest+footer',
    sources: ['table'],
    partitionPruning: true,
    projectionPruning: true,
    fileSkip: true,
    groupSkip: true,
    predicatePushdown: true,
  },
});

export function capabilitiesOf(profile: ProfileId): ProfileCapabilities {
  return PROFILE_CAPABILITIES[profile];
}

export function sourceFitsProfile(profile: ProfileId, source: PlanSource): boolean {
  return capabilitiesOf(profile).sources.includes(source);
}

export interface ResolvedOptimizations {
  readonly effective: Optimizations;
  readonly ignored: readonly { readonly optimization: string; readonly reason: string }[];
}

/**
 * Optimizaciones efectivas = solicitadas ∩ capacidad del perfil ∩ capacidad del formato (si se conoce). Cada una
 * descartada queda registrada con su motivo (se muestra; no se ignora en silencio).
 */
export function resolveOptimizations(profile: ProfileId, format: FileFormat | null, requested: Optimizations): ResolvedOptimizations {
  const cap = capabilitiesOf(profile);
  const t = format ? traitsOf(format) : null;
  const ignored: { optimization: string; reason: string }[] = [];
  const decide = (name: string, want: boolean, ok: boolean, reason: string): boolean => {
    if (want && !ok) ignored.push({ optimization: name, reason });
    return want && ok;
  };
  const dataSkippingCap = (cap.fileSkip || cap.groupSkip) && (t === null || t.groupStats);
  const effective: Optimizations = {
    partitionPruning: decide('partitionPruning', requested.partitionPruning, cap.partitionPruning, 'el perfil no particiona por ruta'),
    projectionPruning: decide('projectionPruning', requested.projectionPruning, cap.projectionPruning && (t === null || t.columnar), `el formato ${format ?? ''} es orientado a filas: leer menos columnas no reduce bytes`),
    dataSkipping: decide('dataSkipping', requested.dataSkipping, dataSkippingCap, `el formato ${format ?? ''} no tiene estadísticas por grupo`),
    predicatePushdown: decide('predicatePushdown', requested.predicatePushdown, cap.predicatePushdown, 'el lector del perfil no evalúa filtros'),
    statsPolicy: requested.statsPolicy,
  };
  return { effective, ignored };
}
