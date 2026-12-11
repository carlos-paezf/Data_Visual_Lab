/**
 * Registro de vistas del escenario (las 12 de la especificación §9–17). StageId se deriva de aquí. El Incremento D NO añade
 * entradas: cada agente rellena su componente (components/views/<Nombre>View.tsx), su modelo (state/models/<vista>.ts) y
 * sus estilos (styles/views/<vista>.css), y ofrece el id en Chapter.stages. Las vistas aún sin contenido muestran «Vista en preparación».
 */
export const STAGE_REGISTRY = {
  engine: { label: 'Motor de políticas', hint: 'La solicitud, las políticas que aplican con su estado de tres valores, la decisión, las obligaciones, la entrega y la evidencia.' },
  raci: { label: 'Matriz RACI', hint: 'Quién es Responsable, Aprobador, Consultado e Informado de cada actividad sobre el dato, y dónde se rompe la separación de funciones.' },
  catalog: { label: 'Catálogo y clasificación', hint: 'La ficha de cada activo con sus metadatos técnicos, de negocio y operativos, y la retícula de clasificación como pestaña.' },
  permissions: { label: 'Matriz de permisos', hint: 'Sujeto por recurso por finalidad: qué cambia la decisión cuando cambia un atributo de un mismo rol.' },
  comparator: { label: 'Comparador', hint: 'El dato original frente al protegido, con los límites de cada técnica (vista del gobierno del dato).' },
  lifecycle: { label: 'Ciclo de vida', hint: 'Retención, supresión, conservaciones justificadas y unidades diferidas de cada titular.' },
  grants: { label: 'Autorizaciones y excepciones', hint: 'Autorizaciones vigentes, vencidas y revocadas, y excepciones con su alcance y su revisión.' },
  audit: { label: 'Auditoría', hint: 'La cadena de registros encadenados y su conciliación con los accesos.' },
  impact: { label: 'Análisis de impacto', hint: 'Qué consumidores alcanza un cambio (p. ej. una reclasificación) y qué decisión cambiaría.' },
  contract: { label: 'Contrato de datos', hint: 'Lo prometido por el contrato frente a lo entregado, y dónde se viola.' },
  indicators: { label: 'Indicadores', hint: 'Métricas derivadas de la ejecución, con su motivo cuando no hay datos y sus límites de lectura.' },
  lab: { label: 'Laboratorio', hint: 'Formular una hipótesis, ejecutar el caso y contrastar con el oráculo.' },
} as const;

export type StageId = keyof typeof STAGE_REGISTRY;
export const STAGE_IDS = Object.keys(STAGE_REGISTRY) as StageId[];
export const isStageId = (v: unknown): v is StageId => typeof v === 'string' && Object.hasOwn(STAGE_REGISTRY, v);