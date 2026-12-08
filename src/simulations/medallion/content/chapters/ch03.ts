import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

export const ch03: ChapterModule = {
  chapter: {
    id: 3, title: 'Bronze', status: 'available', node: 'bronze', segment: ['ingest'],
    objective: 'Comprobar que la capa Bronze conserva el texto de origen y solo agrega: comparar el valor original de un registro con lo que se calculará después.',
    guide: '¿Por qué Bronze guarda «100.000» como texto y no como número?',
    intro: 'Bronze es el archivo fiel del origen: la fila se guarda tal como llegó, con su fuente, lote, evento y fecha de ingestión. Es solo de agregación (append-only): el procesamiento posterior no modifica ni elimina sus filas, lo que permite reconstruir los productos con nuevas reglas. Bronze no interpreta ni corrige; exige únicamente la estructura técnica del esquema. La retención es una decisión de gobernanza registrada, distinta del procesamiento (capítulo 14).',
    conclusion: 'Bronze conserva el texto de origen tal como llegó, con su procedencia, y no interpreta ni corrige: R06 sigue siendo «31/11/2026» y R03 sigue guardado aunque Silver los aparte. Esa conservación permite auditar y reprocesar con reglas o evidencia nuevas sin volver a pedir los datos.',
    limitations: [
      'Principio general frente a este escenario: el procesamiento no modifica ni borra filas de Bronze y las correcciones son registros nuevos. Sí puede cambiar Bronze una decisión de gobernanza registrada: la retención elimina de forma controlada atributos restringidos (capítulo 14) y conserva la identidad y el hash de la fila. «Solo agregar» describe el procesamiento, no una inmutabilidad absoluta.',
      'Bronze exige estructura técnica (los campos del esquema) y no valida el contenido. Una entrega a la que le faltan campos obligatorios se rechaza en la ingestión y no llega a Bronze (capítulo 2).',
      'En una plataforma real, Bronze suele vivir en almacenamiento de objetos en la nube bajo tablas transaccionales. El simulador representa solo la capa lógica.',
      SYNTHETIC_LIMIT,
    ],
    prerequisite: 'Zona Raw y estrategias de carga: simulador «ETL frente a ELT».',
    notes: [
      'Seleccione R06 y lea su fecha original: sigue siendo «31/11/2026» aunque Silver la rechace.',
      'Subraye que Bronze conserva el duplicado R03: el origen no se “limpia”.',
      'Relacione con el reprocesamiento y el Backfill (capítulo 12): Bronze es la base para recalcular.',
      'Principio general: «no interpreta ni corrige» no significa «no se toca nunca». La retención de gobernanza puede eliminar atributos restringidos de forma registrada (capítulo 14).',
    ],
  },
  questions: [
  q('q3-1', 3, '¿Por qué Bronze conserva los datos originales?',
    'Justificar la conservación del texto de origen comparando el valor original de un registro con su valor transformado.',
    'Seleccione R06: su fecha de origen es «31/11/2026», una fecha que no existe, y Silver la rechazará.',
    'Abra el inspector de R06 y compare el valor original con lo que Silver calcula para los registros aceptados (por ejemplo R01).',
    'Porque Bronze es la evidencia fiel del origen: permite auditar qué llegó, reprocesar con reglas nuevas o con nueva evidencia sin volver a pedir los datos, y demostrar que una cifra proviene de ellos. Bronze no interpreta ni corrige: el procesamiento solo agrega filas, sin modificar las existentes, y la interpretación («100.000» → 100000) ocurre aguas abajo. Solo una retención de gobernanza, registrada, puede eliminar atributos restringidos.',
    'Si Bronze transformara, una regla mal escrita destruiría información que no se podría recuperar. Conservar el origen convierte cualquier error posterior en recalculable.',
    ['Creer que Bronze debe guardar números y fechas ya tipados.', 'Creer que corregir un dato significa editar su fila de Bronze.'],
    ['record:original', 'narrative:values', 'diagram:fichas'], ['record:transformed', ...ALL_CONCLUSIONS]),
  q('q3-2', 3, '¿Por qué Bronze guarda el duplicado R03 y el importe «-5.000» si son datos defectuosos?',
    'Explicar por qué un dato defectuoso o redundante igualmente se conserva en Bronze.',
    'R03 repite la transacción T002 que ya envió ecommerce, y R05 trae un importe negativo.',
    'Observe en el diagrama que ambos registros quedan como fichas conservadas en Bronze aunque Silver los bloquee.',
    'Porque Bronze registra lo que ocurrió en el origen, no lo que debería haber ocurrido. Decidir que R03 es un duplicado excedente o que R05 incumple una regla es trabajo de Silver, con regla y versión. Si esas reglas cambian, Bronze permite volver a evaluar.',
    'Bronze separa «lo que llegó» de «lo que se acepta». Esa separación es la que hace reproducible y auditable el resto del pipeline.',
    ['Creer que un duplicado no debería haberse guardado.', 'Creer que guardar un dato defectuoso lo hace parte de Gold.'],
    ['record:original', 'diagram:fichas'], ['record:transformed', ...ALL_CONCLUSIONS]),

  ],
};
