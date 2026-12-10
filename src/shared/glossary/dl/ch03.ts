import type { GlossaryTerm } from '../glossary';

const DL = ['data-lineage'];

/** Términos del capítulo 3 del simulador Linaje de datos. */
export const DL_C3_TERMS: GlossaryTerm[] = [
  { id: 'lineage-graph', es: 'Grafo de linaje', en: 'Lineage Graph', modules: DL,
    definition: 'Conjunto de nodos (tablas, reglas) y aristas (dependencias) que representa el linaje. Cada arista dice que un activo se leyó o se produjo a partir de otro.',
    note: 'Un grafo de linaje se construye con lo que las ejecuciones declaran; no se dibuja a mano. Si ninguna ejecución ocurrió, el grafo está vacío.' },
  { id: 'lineage-confidence', es: 'Confianza del linaje', en: 'Lineage Confidence', modules: DL,
    definition: 'Estado de cada arista según la evidencia que la respalda: confirmada (una ejecución la emitió), declarada (solo la afirma el catálogo), inferida (salió de una heurística) o desconocida (no hay evidencia).',
    note: 'En este simulador «inferida» designa una heurística declarada del propio linaje; no es el «inferido» de Arquitectura Medallion, que reconstruye vínculos desde un manifiesto. Una arista no confirmada no debe presentarse como confirmada.' },
];
