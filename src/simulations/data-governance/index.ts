import type { SimulationModule } from '../../platform/contracts';

/** Punto de entrada del módulo: lo único que el shell importa de esta carpeta. */
export const dataGovernance: SimulationModule = {
  meta: {
    id: 'data-governance',
    title: 'Gobernanza de datos',
    term: 'Data Governance',
    summary: 'La gobernanza no es una lista de reglas: es una cadena verificable. Siga una solicitud de datos desde quién pide y con qué finalidad, por las políticas ficticias que aplican y la decisión del motor, hasta las obligaciones aplicadas antes de entregar y la evidencia que queda.',
    topics: ['Gobernanza frente a gestión', 'Políticas y decisión', 'Obligaciones antes de entregar', 'Evidencia de auditoría'],
  },
  load: () => import('./app/App').then((m) => ({ default: m.App })),
  manifest: () => import('./links').then((m) => m.linkManifest),
};
