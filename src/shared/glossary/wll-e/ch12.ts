import type { GlossaryTerm } from '../glossary';

/**
 * Capítulo 12 (Versionado y time travel). Los términos núcleo son «Instantánea de versión» y «Consulta de versiones anteriores», que ya existen en el glosario
 * (ahora también para este módulo); aquí se añaden los dos de apoyo que este módulo define distinto de Medallion.
 */
export const WLL_E12_TERMS: GlossaryTerm[] = [
  { id: 'table-rollback', es: 'Rollback de tabla', en: 'Table Rollback', modules: ['warehouse-lake-lakehouse'],
    definition: 'Publicar una versión nueva cuyo manifiesto es el de una versión anterior retenida; el puntero avanza y el historial no se borra.',
    note: 'En este módulo crea una versión nueva (padre = la vigente), igual que la «restauración» de Medallion; solo es posible mientras la versión de origen siga retenida y sus archivos existan.' },
  { id: 'version-expiration', es: 'Expiración de versiones', en: 'Version Expiration', modules: ['warehouse-lake-lakehouse'],
    definition: 'Retirar de los metadatos las versiones fuera de la ventana de retención; una versión expirada ya no se puede consultar y sus archivos quedan pendientes de eliminar.',
    note: 'Expirar no borra archivos por sí solo: la limpieza elimina únicamente los que ninguna versión retenida referencia. La consulta a una versión expirada informa «no disponible», nunca 0 ni el estado vigente.' },
];
