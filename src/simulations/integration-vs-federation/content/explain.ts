import type { PlanNode, Strategy, TraceStep } from '../domain/types';

/**
 * Texto pedagógico de la interfaz. Es contenido del módulo: explica POR QUÉ ocurre lo que el motor calcula, pero no
 * contiene cifras (las cifras salen siempre de la traza). Con el candado de evaluación este texto no se muestra.
 */

/** Explicación de un operador según su tipo, su ubicación, su fase y si fue delegado. */
export function pedagogyOf(step: TraceStep, strategy: Strategy): string {
  const n: PlanNode = step.node;
  const p = n.params as { mode?: string; type?: string };
  if (step.status === 'failed') return 'La fuente no respondió. Un fallo no es «cero filas»: el dato es desconocido y el plan debe decidir qué hacer.';
  if (step.status === 'skipped') return 'Este operador depende de una rama que falló y la política del plan lo excluye.';
  switch (n.op) {
    case 'scan':
      if (n.location === 'warehouse') return 'La consulta integrada lee la copia del DWH, no las fuentes: sus datos son los de la última sincronización.';
      if (n.pushed) return 'Lectura con proyección delegada: el conector entrega solo las columnas que la consulta necesita, así que cada fila pesa menos en la red.';
      return n.phase === 'load'
        ? 'Extracción completa: la carga copia todas las columnas de la tabla, aunque la consulta final no las use todas.'
        : 'Lectura completa en origen: sin delegación, todas las columnas viajarán por la red.';
    case 'filter':
      return n.pushed ? 'Filtro delegado: la fuente descarta filas antes de enviarlas.' : 'Filtro en el motor: llegó todo y aquí se descarta lo que no cumple.';
    case 'project':
      if (n.pushed) return 'Proyección delegada: la fuente renombra y envía solo las columnas necesarias, con nombres canónicos.';
      return n.location === 'warehouse'
        ? 'Modelo canónico: se renombran y unifican los esquemas heterogéneos (el ERP nombra distinto las mismas columnas) antes de unir.'
        : 'Proyección en el motor federado: la fuente ya envió todas sus columnas y aquí se dejan las necesarias.';
    case 'aggregate':
      if (p.mode === 'partial') {
        return n.pushed
          ? 'Agregación parcial delegada: la fuente envía grupos, no filas. El motor federado combinará los parciales (SUM y COUNT se pueden combinar).'
          : 'La fuente no agrega, así que la agregación parcial corre en el motor federado después de transferir.';
      }
      if (p.mode === 'final') return 'Agregación final: combina las sumas y los conteos parciales de cada fuente.';
      return 'Agrupa por ciudad y calcula el conteo y la suma de ventas.';
    case 'transfer':
      return n.phase === 'load'
        ? 'Carga: los datos cruzan la red una sola vez, al sincronizar. Estos bytes se pagan en la carga, no en cada consulta.'
        : 'Los datos cruzan la red durante la consulta: la federación también transfiere datos, y lo hace en cada consulta.';
    case 'union_all':
      return 'UNION ALL apila las transacciones de las dos fuentes con el mismo esquema canónico y conserva los duplicados.';
    case 'join':
      return p.type === 'inner'
        ? 'INNER JOIN conserva solo las filas con pareja en la dimensión: lo que no la tiene desaparece.'
        : 'LEFT JOIN conserva todas las transacciones: la que no tiene cliente queda en el grupo «Sin correspondencia».';
    case 'sort':
      return 'Ordena el resultado; no cambia ninguna cifra.';
    case 'materialize':
      return 'Materializar es guardar una copia física en el DWH. Desde aquí la consulta depende de esa copia, no de las fuentes.';
    default:
      return strategy === 'integration' ? 'Operador de la consulta sobre la copia.' : 'Operador de la consulta federada.';
  }
}

/** Pie del diagrama (clave `text:phases`): qué distingue a cada estrategia. */
export const PHASE_CAPTION: Record<Strategy, string> = {
  integration: 'Dos fases separadas: la carga copia los datos al DWH al sincronizar; la consulta solo lee esa copia, sin tocar las fuentes.',
  federation: 'Una sola fase: la consulta se descompone y se ejecuta en cada fuente; los datos viajan por la red en cada consulta.',
};

/** Aviso sobre las latencias (clave `text:latency`). */
export const LATENCY_NOTE = 'Estimado por el modelo, no medido: es el camino crítico del plan (las ramas paralelas no se suman). En integración la latencia de consulta no incluye la carga previa, que se muestra aparte.';

/** Texto de la marca de equivalencia (clave `routes:equivalence`). */
export const EQUIVALENCE_OK = 'Equivalentes: misma instantánea, mismo resultado en las dos rutas y coincidencia con la referencia independiente.';
export const EQUIVALENCE_FAIL = 'No equivalentes: las rutas difieren de la referencia independiente o leyeron instantáneas distintas.';

/** Conceptos del capítulo 1 (tabla del panel de explicación). */
export const CONCEPTS: readonly { term: string; en: string; text: string }[] = [
  { term: 'Integración física', en: 'Physical integration', text: 'Copiar y unificar los datos en un repositorio propio (el DWH) y consultar la copia.' },
  { term: 'Integración lógica', en: 'Logical integration', text: 'Una vista unificada sobre las fuentes, sin copiar necesariamente los datos.' },
  { term: 'Federación', en: 'Data federation', text: 'Una consulta que se descompone y se ejecuta en las fuentes; el motor federado combina los resultados.' },
  { term: 'Virtualización', en: 'Data virtualization', text: 'Capa que expone vistas sobre las fuentes; puede apoyarse en federación, caché o réplicas.' },
];

/** Avisos fijos del panel de código. No se afirma que se ejecute ningún motor real. */
export const CODE_FOOT = 'Ilustrativo: ningún motor real ejecuta este código; el simulador calcula con funciones del dominio.';
