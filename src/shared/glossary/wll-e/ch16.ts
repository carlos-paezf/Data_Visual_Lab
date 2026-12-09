import type { GlossaryTerm } from '../glossary';

const WLL = ['warehouse-lake-lakehouse'];

/** Términos núcleo del capítulo 16 del simulador Warehouse/Lake/Lakehouse (Incremento E). Los de apoyo (semilla, volumen experimental, archivos pequeños…) ya existen en el glosario. */
export const WLL_E16_TERMS: GlossaryTerm[] = [
  { id: 'lab-hypothesis', es: 'Hipótesis evaluable del laboratorio', en: 'Evaluable Lab Hypothesis', modules: WLL,
    definition: 'Afirmación sobre una métrica medida (por ejemplo, «con las optimizaciones se abren menos archivos») que se registra ANTES de ejecutar y se evalúa después con aritmética sobre dos ejecuciones reales: se confirma, se refuta o no es evaluable.',
    note: 'Una hipótesis confirmada vale para esos datos sintéticos y esa carga; no se generaliza. Si falta una de las dos medidas, el resultado es «no evaluable», nunca un cero inventado.' },
  { id: 'recovery-outcome', es: 'Resultado de la recuperación', en: 'Recovery Outcome', modules: WLL,
    definition: 'Lo que ocurre tras ejecutar la recuperación de un incidente, observado en el motor: converge (vuelve a un estado correcto), requiere recuperación externa (dentro del sistema no hay desde dónde restaurar) o sigue «no disponible» con su motivo.',
    note: 'Un resultado «no disponible» o «externo» no es un fallo del simulador: es la respuesta honesta cuando ninguna acción interna puede devolver lo que ya no existe.' },
];
