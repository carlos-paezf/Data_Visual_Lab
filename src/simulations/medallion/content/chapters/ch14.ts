import { applyBronzeRetention, applyLayerRetention } from '../../domain/governance';
import { applyIncident } from '../../domain/incidents';
import { runPipeline } from '../../domain/pipeline';
import { EVENT_CAT_V2, EVENT_COR_001 } from '../../domain/scenario';
import { scenarioV1, scenarioV2 } from '../../domain/scenarios';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/**
 * Capítulo 14 · Gobernanza y seguridad. La vista `governance` consume `canAccess`, `maskValue`, `minimize`, `classify`,
 * `applyBronzeRetention` y `applyLayerRetention` del dominio. No implementa seguridad real: simula la decisión de acceso, el
 * enmascaramiento y la retención sobre datos ficticios (`cliente01@ejemplo.test`, `CC-0000001`).
 *
 * Decisión del escenario (dirección técnica): `cliente` es `internal` porque es un código opaco ficticio (C01); los atributos personales
 * (`email`, `documento`) son `restricted`. No es un principio general: en una organización real la clasificación la decide el Data Owner.
 */
export const ch14: ChapterModule = {
  chapter: {
    id: 14, title: 'Gobernanza y seguridad', status: 'available', node: 'gold', segment: ['bronze', 'silver', 'gold'],
    objective: 'Verificar qué rol puede leer qué capa y qué atributos, comprobar cómo Silver minimiza y Gold muestra solo lo necesario, y justificar por qué el acceso a Gold no concede acceso a Bronze.',
    guide: '¿Quién puede leer el correo de un cliente y en qué capa?',
    intro: 'La gobernanza decide quién puede ver qué y por cuánto tiempo, y esa decisión sigue al atributo, no a la capa: copiar un dato no elimina su política. Esta vista simula la política por capa del escenario con ocho roles, la clasificación de cada atributo, el enmascaramiento, la minimización con seudonimización simulada, la retención como decisión de gobernanza y el bloqueo de un producto que expondría un atributo restringido. No se implementa seguridad real.',
    variants: [
      { id: 'base', label: 'v1 · políticas por capa del escenario', note: 'Escenario base con las políticas de clasificación, acceso y minimización.', scenarioId: 'v1' },
      { id: 'retencion', label: 'v2 con la retención aplicada a Bronze, Silver y Gold', note: 'Se aplica la eliminación controlada de atributos restringidos de Bronze y la retención por capa; ambas quedan registradas.', scenarioId: 'ch14-retencion' },
      { id: 'i18', label: 'ventas_detalle configurado con la columna email (I18)', note: 'El reproceso v2 se ejecuta con ventas_detalle configurado para exponer email.', scenarioId: 'ch14-i18' },
    ],
    stage: 'governance', stages: ['governance'],
    conclusion: 'La política de acceso sigue al atributo y a la capa, no a la plataforma: quien lee Gold no lee Bronze, el correo es restringido allí donde exista una copia, Silver minimiza, Gold expone solo lo necesario y la compuerta gold→consumo bloquea un producto que exponga un atributo restringido. La retención es una decisión de gobernanza registrada.',
    limitations: [
      'Decisión del escenario: cliente (C01) es interno porque es un código opaco ficticio, mientras que email y documento son restringidos. No es un principio general: la clasificación la decide el Data Owner y cambia con el contexto.',
      'Limitación declarada: la seudonimización solo protege en el producto de detalle de Gold. Dentro de Silver cada fila conserva el código de cliente junto a su token, de modo que el seudónimo no impide reidentificar en esa capa y la protección depende del control de acceso a Silver.',
      'La seudonimización es simulada (token determinista con una sal fija del escenario) y no es anonimización: quien conozca la sal puede reidentificar. No se implementa seguridad real (cifrado, autenticación ni auditoría de accesos).',
      SYNTHETIC_LIMIT,
    ],
    prerequisite: 'Enmascaramiento y seudonimización: simulador «ETL frente a ELT».',
    notes: [
      'Cambie de rol en la tabla de acceso: el Consumidor lee Gold y nada más; el Data Scientist lee Silver y Gold pero no el correo; el Auditor lee metadatos de todas las capas, no los atributos restringidos.',
      'La clasificación de cliente como interna es una decisión del escenario: es un código opaco ficticio (C01). Los atributos personales email y documento son restringidos. En otra organización, el Data Owner puede decidir lo contrario.',
      'La seudonimización es simulada (token determinista con una sal fija del escenario). No es anonimización: quien conozca la sal puede reidentificar.',
      'La retención no es inmutabilidad indefinida: tras N versiones Bronze elimina de forma controlada los atributos restringidos, conserva la identidad y el hash de la fila como evidencia y registra la acción. Las cifras de Silver y Gold no cambian.',
      'En la variante I18 la compuerta gold→consumo bloquea la publicación y la versión vigente permanece: ningún consumidor recibe el atributo.',
    ],
  },
  scenarios: {
    'ch14-retencion': {
      label: 'v2 con la eliminación controlada de atributos restringidos de Bronze y la retención por capa (Silver y Gold: última versión)',
      accepts: [],
      run: () => {
        const v2 = scenarioV2();
        const bronze = applyBronzeRetention(v2.state, 1, { by: 'Data Custodian', reason: 'Retención de atributos restringidos de Bronze (decisión de gobernanza del escenario)' });
        const layers = applyLayerRetention(bronze.state, { silverKeepLast: 1, goldKeepLast: 1 }, { by: 'Data Custodian', reason: 'Retención por capa del escenario' });
        return { state: layers.state, run: v2.run };
      },
    },
    'ch14-i18': {
      label: 'v1 vigente y reproceso v2 con ventas_detalle configurado para exponer email (I18)',
      accepts: [],
      run: () => runPipeline(scenarioV1().state, applyIncident('I18', { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] })),
    },
  },
  elementKeys: {
    'gov:catalog': 'Evidencia · roles, datasets y columnas del escenario',
    'gov:classification': 'Evidencia · clasificación de cada atributo (public, internal, restricted)',
    'gov:product-columns': 'Evidencia · columnas que expone cada producto de Gold y su clasificación',
    'gov:matrix': 'Conclusión · decisión de acceso de cada rol sobre cada dataset (allow, masked, deny)',
    'gov:roledetail': 'Conclusión · valor que ve el rol seleccionado en cada columna y el motivo de la decisión',
    'gov:layers': 'Conclusión · tratamiento de cada capa (minimización, enmascaramiento, seudonimización, retención y demás políticas)',
    'gov:exposure': 'Conclusión · decisión de la compuerta gold→consumo ante una columna restringida y estado de la publicación',
    'gov:retention': 'Conclusión · acciones de retención registradas y evidencia conservada',
  },
  questions: [
    q('q14-1', 14, 'Una analista está autorizada para leer ventas_por_ciudad en Gold. ¿Puede leer el correo de los clientes en Bronze?',
      'Explicar por qué el acceso a una capa no concede acceso a las anteriores.',
      'Una analista del rol Consumidor pide acceso al correo para «verificar» un cliente de ventas_detalle.',
      'Seleccione el rol Consumidor y lea su fila en la tabla de acceso; compare con el Data Engineer.',
      'No. El acceso a Gold no es acceso automático a Bronze: cada capa tiene su propia política y el Consumidor solo lee Gold. Además, el correo es un atributo restringido y la política sigue al atributo, también en las copias; en Bronze solo roles con autorización explícita lo ven completo y otros solo lo ven enmascarado.',
      'La autorización se concede por capa y por atributo, no por «pertenecer» a la plataforma. Que un dato derive de otro no le hereda el permiso de leer el origen.',
      ['Creer que quien lee Gold puede leer el origen porque «es el mismo dato».', 'Creer que el acceso se concede una vez para toda la plataforma.'],
      ['gov:catalog', 'gov:classification'], ['gov:matrix', 'gov:roledetail', ...ALL_CONCLUSIONS]),
    q('q14-2', 14, '¿Qué atributos del cliente llegan a Silver y a Gold, y en qué forma?',
      'Describir la minimización y la seudonimización simulada entre capas.',
      'El CRM entrega código de cliente, correo y documento; los productos de Gold se consumen fuera del equipo de datos.',
      'Abra la sección de tratamiento por capa y siga el flujo del cliente C01 de Bronze a Gold.',
      'Silver minimiza: descarta los atributos restringidos (correo y documento) y conserva el código de cliente como clave interna más un seudónimo determinista. Gold detalle expone solo el seudónimo, la ciudad, el importe y la fecha, y Gold agregado no expone clientes. La seudonimización es simulada (hash con una sal fija): reduce la exposición pero no es anonimización. Dentro de Silver el seudónimo no oculta al cliente, porque la fila conserva también su código.',
      'Cada capa recibe solo lo que necesita para su función: quitar el dato en el origen de la derivación elimina el riesgo de que se copie más adelante.',
      ['Creer que seudonimizar equivale a anonimizar.', 'Creer que Gold debe conservar todo lo que tiene Bronze.'],
      ['gov:classification', 'gov:product-columns'], ['gov:layers', 'gov:matrix', ...ALL_CONCLUSIONS]),
    q('q14-3', 14, 'El Data Engineer necesita depurar Bronze: ¿ve el correo completo? ¿Y si lo copia a un conjunto de pruebas?',
      'Aplicar la regla de que la política sigue al atributo y no al lugar donde se copia.',
      'Un ingeniero propone copiar el catálogo de clientes a un dataset de pruebas «para trabajar más rápido».',
      'Elija el rol Data Engineer y lea la decisión y el motivo para las columnas email y documento de bronze.clientes_raw.',
      'En Bronze el Data Engineer ve el correo enmascarado (no el valor completo), con el motivo que registra la política. Una copia no elimina la política: email sigue siendo restringido allí donde exista una copia, así que el conjunto de pruebas necesita la misma autorización y el mismo tratamiento. Copiar el dato no es un modo de saltarse el control.',
      'La clasificación es una propiedad del atributo. Si dependiera del dataset, bastaría con copiar para dejar de proteger.',
      ['Creer que un dataset de pruebas no necesita controles.', 'Creer que el rol técnico más alto lo ve todo sin enmascarar.'],
      ['gov:catalog', 'gov:classification'], ['gov:roledetail', 'gov:matrix', ...ALL_CONCLUSIONS]),
    q('q14-4', 14, 'Un producto se configura para exponer la columna email a sus consumidores. ¿Qué ocurre al publicarlo y qué ve el consumidor?',
      'Predecir el efecto de la condición de clasificación en la compuerta gold→consumo y sobre la versión vigente.',
      'Se reprocesa el producto ventas_detalle con la columna email añadida por error de configuración.',
      'Abra la variante I18 y lea la decisión de la compuerta y el estado de las versiones de ventas_detalle.',
      'La compuerta gold→consumo bloquea la publicación porque una columna restringida supera la clasificación autorizada para los consumidores. El candidato queda bloqueado, la versión vigente anterior sigue publicada y ningún consumidor recibe el atributo. Se recupera quitando email de las columnas del producto y reintentando.',
      'La condición de clasificación es bloqueante: una exposición no se resuelve con una advertencia. La publicación atómica garantiza que el error no llegue a los consumidores.',
      ['Creer que se publica con una advertencia.', 'Creer que el candidato bloqueado reemplaza igualmente a la versión vigente.'],
      ['gov:product-columns', 'gov:classification'], ['gov:exposure', ...ALL_CONCLUSIONS]),
    q('q14-5', 14, 'La retención de Bronze elimina los atributos restringidos tras N versiones. ¿Eso borra la evidencia de lo que llegó o cambia los totales?',
      'Justificar que la retención es una decisión de gobernanza registrada y no un borrado silencioso ni una inmutabilidad indefinida.',
      'Una auditoría pide demostrar qué datos personales existieron y cuándo se eliminaron, y que las cifras publicadas no cambian.',
      'Abra la variante con la retención aplicada y lea las acciones registradas y el total de Gold.',
      'No borra la evidencia: la eliminación es una operación registrada con responsable, motivo e instante; la fila de Bronze conserva su identidad y el hash del payload original, y se eliminan solo los atributos restringidos. Silver y Gold no cambian de cifra. Es una decisión de gobernanza (cuánto conservar), no una inmutabilidad indefinida de los datos personales.',
      'Conservar para siempre los datos personales aumenta el riesgo; borrarlos sin registro destruye la trazabilidad. La eliminación controlada equilibra ambas cosas.',
      ['Creer que Bronze debe conservar el payload completo para siempre.', 'Creer que eliminar atributos cambia las cifras ya publicadas.'],
      ['gov:catalog', 'gov:classification'], ['gov:retention', ...ALL_CONCLUSIONS]),
    q('q14-6', 14, '¿Por qué el código de cliente C01 es interno si el correo del mismo cliente es restringido?',
      'Reconocer que la clasificación del escenario es una decisión de gobernanza y no un principio general.',
      'Un revisor pregunta por qué el mismo cliente tiene un atributo interno y otro restringido.',
      'Lea la tabla de clasificación y la nota del escenario sobre cliente.',
      'Es una decisión del escenario: el código C01 es un identificador opaco ficticio que no identifica a una persona por sí solo, mientras que el correo y el documento sí. No es un principio general: si el código fuese un número de documento real, el Data Owner lo clasificaría como restringido. La clasificación se decide por atributo y se revisa cuando cambia su contexto.',
      'Clasificar es evaluar el riesgo de identificar a una persona; el mismo nombre de columna puede tener un riesgo distinto según su contenido.',
      ['Creer que todo identificador es restringido por definición.', 'Creer que la clasificación del escenario aplica a cualquier organización.'],
      ['gov:catalog', 'gov:product-columns'], ['gov:layers', 'gov:matrix', ...ALL_CONCLUSIONS]),
  ],
};
