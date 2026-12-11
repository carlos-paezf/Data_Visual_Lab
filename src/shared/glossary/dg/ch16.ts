import type { GlossaryTerm } from '../glossary';

const DG = ['data-governance'];

/** Términos del capítulo 16 (laboratorio) del simulador Gobernanza de datos. Las políticas del simulador son ficticias. */
export const DG_C16_TERMS: GlossaryTerm[] = [
  { id: 'reference-oracle', es: 'Oráculo de referencia', en: 'Reference Oracle', modules: DG,
    definition: 'Segunda implementación, escrita de forma independiente, que decide las mismas solicitudes que el motor. Si las dos coinciden, la decisión es más creíble; si difieren, una de las dos tiene un defecto.',
    note: 'En el laboratorio se contrasta cada caso con el oráculo y, cuando difieren, la diferencia se muestra en lugar de ocultarse.' },
  { id: 'differential-testing', es: 'Prueba diferencial', en: 'Differential Testing', modules: DG,
    definition: 'Técnica que ejecuta la misma entrada en dos implementaciones del mismo comportamiento y compara las salidas para encontrar discrepancias sin conocer la respuesta correcta de antemano.',
    note: 'Una coincidencia no demuestra que ambas sean correctas: pueden compartir el mismo error. Por eso el oráculo no reutiliza el código del motor.' },
  { id: 'synthetic-workload', es: 'Carga sintética', en: 'Synthetic Workload', modules: DG,
    definition: 'Conjunto de datos y solicitudes generado por un algoritmo con una semilla, para probar un sistema sin usar datos de personas reales. Con la misma semilla se obtiene siempre la misma carga.',
    note: 'El laboratorio genera titulares, ventas y solicitudes sintéticos; ninguno corresponde a una persona.' },
];
