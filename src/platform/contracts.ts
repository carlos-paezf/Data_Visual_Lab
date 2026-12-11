import type { ComponentType } from 'react';
import type { LinkManifest } from '../shared/links/links';

/**
 * Contratos entre el Application Shell y los módulos de simulación.
 *
 * El shell solo conoce estos tipos: no sabe cómo simula cada módulo. Un módulo puede
 * usar el núcleo de eventos discretos de `shared/simulation`, otro modelo (flujo de
 * grafos, tablas por etapas, máquinas de estado…) o ninguno. No se impone un modelo único.
 */

/** Ficha de catálogo: lo único que la biblioteca muestra de una simulación. */
export interface SimulationMeta {
  /** Identificador estable; forma parte de la ruta `#/sim/<id>`. */
  id: string;
  /** Título en español. */
  title: string;
  /** Término técnico en inglés, tal como aparece en la literatura. */
  term: string;
  /** Una o dos frases: qué permite observar. */
  summary: string;
  /** Conceptos que cubre. */
  topics: string[];
}

/** Propiedades que el shell entrega al componente raíz de un módulo. */
export interface SimulationProps {
  /** Enlace de regreso a la biblioteca. */
  libraryHref: string;
  /** Ficha del propio módulo (identificador, título, término): evita repetirlos dentro del módulo. */
  meta: SimulationMeta;
}

/** Módulo implementado y verificado: se puede abrir. */
export interface SimulationModule {
  meta: SimulationMeta;
  /** Carga diferida del componente raíz: la biblioteca no descarga el código de la simulación. */
  load: () => Promise<{ default: ComponentType<SimulationProps> }>;
  /**
   * Manifiesto de enlaces (capítulos, objetivos, variantes y modos) derivado del contenido canónico del módulo.
   * Diferido como `load`: la biblioteca no lo descarga. Lo usan el generador de `catalog.json` y las pruebas.
   */
  manifest?: () => Promise<LinkManifest>;
}

/**
 * Entrada del catálogo. `planned` significa que la simulación NO existe todavía:
 * no tiene componente ni ruta, y la biblioteca la muestra como no disponible.
 */
export type CatalogEntry =
  | { status: 'available'; module: SimulationModule }
  | { status: 'planned'; meta: SimulationMeta };

export const metaOf = (e: CatalogEntry): SimulationMeta => (e.status === 'available' ? e.module.meta : e.meta);
