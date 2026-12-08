import { runPipeline } from '../../domain/pipeline';
import { EVENT_CAT_V2, EVENT_COR_001 } from '../../domain/scenario';
import { scenarioV1 } from '../../domain/scenarios';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/** Escenarios propios del capítulo 8: cada remediación se aplica sola, como reproceso sobre el estado de v1 (Bronze solo recibe evidencia nueva). */
export const CH08_CORRECCION = 'ch08-correccion';
export const CH08_CATALOGO = 'ch08-catalogo';
/** Identificador de la vista del capítulo (registro en `components/views/index.ts`). */
export const QUARANTINE_VIEW = 'quarantine';

export const ch08: ChapterModule = {
  chapter: {
    id: 8, title: 'Cuarentena y remediación', status: 'available', node: 'silver', segment: ['silver', 'gold', 'publish'],
    objective: 'Inspeccionar los registros en cuarentena (qué incumplen, por qué y quién responde), distinguir un rechazo de un duplicado excedente y comparar las remediaciones posibles sin modificar Bronze.',
    guide: '¿Qué se hace con un registro que no pasó el gate, y cómo se corrige sin tocar el dato original?',
    intro: 'La cuarentena es una zona separada donde queda cada registro que no avanzó, con su registro original, la regla, el campo, el valor observado y el esperado, la severidad, el estado, el responsable y el historial. Un rechazo (el dato incumple una regla) no es lo mismo que un duplicado excedente (repite la clave de un registro ya aceptado y se aparta antes de validar). Las remediaciones agregan evidencia versionada y reprocesan: Bronze no cambia. Compare la corrección, el catálogo, ambas y la excepción autorizada.',
    variants: [
      { id: 'base', label: 'Cuarentena de la carga inicial (v1)', scenarioId: 'v1', note: 'Configuración: carga inicial v1 con contratos y reglas 1.0; cuatro registros quedan en cuarentena.' },
      { id: 'correccion', label: 'Con la corrección COR-001', scenarioId: CH08_CORRECCION, note: 'Configuración: reproceso sobre v1 con la corrección COR-001 vinculada a un registro; el catálogo sigue igual.' },
      { id: 'catalogo', label: 'Con el catálogo actualizado', scenarioId: CH08_CATALOGO, note: 'Configuración: reproceso sobre v1 con una nueva versión del catálogo de clientes; la corrección no se aplica.' },
      { id: 'v2', label: 'Corrección y catálogo (v2)', scenarioId: 'v2', note: 'Configuración: reproceso con la corrección y el catálogo nuevo (resultado v2 del escenario).' },
      { id: 'excepcion', label: 'Con excepción autorizada (GR-001)', scenarioId: 'exception', note: 'Configuración: carga inicial con la concesión GR-001 del Data Steward para un registro.' },
    ],
    stage: QUARANTINE_VIEW, stages: [QUARANTINE_VIEW],
    conclusion: 'La cuarentena es una zona con dueño, motivo, estado e historial y no una papelera: un rechazo (el dato incumple una regla) no es lo mismo que un duplicado excedente (repite una clave ya aceptada). Las remediaciones agregan evidencia versionada y reprocesan sin modificar Bronze: la corrección y la excepción dejan Gold en 320.000 pero con distinta garantía, y la corrección más el catálogo llegan a 400.000.',
    limitations: [
      'Decisión del escenario: la cuarentena no tiene una política propia, se deriva de la política de promoción. Entra el registro que incumple una regla y el duplicado excedente; el registro válido que el gate retiene (por ejemplo, con block-all) queda «retenido» y no en cuarentena.',
      'Decisión del escenario: el duplicado excedente R03 se aparta antes de validar y no se evalúa con las reglas de validez, de modo que no puede llamarse «válido»: solo repite la clave del registro ganador.',
      '«Solicitar a la fuente» y «excluir de la publicación» son registros de flujo de trabajo de la vista: no ejecutan nada ni cambian las cifras. No hay un flujo de aprobación completo.',
      SYNTHETIC_LIMIT,
    ],
    prerequisite: 'Cuarentena y deduplicación: simulador «Calidad e integridad de datos».',
    notes: [
      'Principio general: la cuarentena no es una papelera. Es una zona con dueño, motivo, estado e historial; un registro sale de ella cuando se resuelve (corregido, revalidado, exceptuado o excluido), nunca desaparece.',
      'Principio general: Bronze es la evidencia y no se modifica. Una corrección es un registro nuevo y versionado que se vincula al original; el reproceso produce una nueva versión de Silver y de Gold y deja las anteriores como superadas.',
      'Decisión del escenario: R05 (importe negativo) no es corregible ni exceptuable aquí; sin devolución modelada solo queda solicitar la corrección a la fuente o excluirlo de la publicación. R06 se corrige con COR-001 o se exceptúa con GR-001. R07 se resuelve con el catálogo actualizado.',
      'Decisión del escenario: el duplicado excedente (R03) no se corrige: ya existe el registro ganador. Se conserva en la cuarentena como evidencia de que se apartó, pero su resolución no cambia ninguna cifra.',
      'Limitación: «solicitar a la fuente» y «excluir de la publicación» son registros de flujo de trabajo de la vista; no ejecutan nada ni cambian las cifras del motor. Las remediaciones con efecto (corrección, catálogo, excepción) son las variantes del capítulo.',
      'Limitación: la corrección y la excepción dan la misma cifra en este escenario, pero no el mismo significado: la corrección arregla el dato; la excepción deja el incumplimiento visible y el producto lo declara. Este capítulo conecta con el resultado v2 sin repetir el capítulo de reprocesos.',
    ],
  },
  elementKeys: {
    'quarantine:data': 'Evidencia · registro original de Bronze, fuente, regla, campo, valor observado y esperado, severidad y responsable',
    'quarantine:reason': 'Conclusión · motivo de cada entrada y si es un rechazo o un duplicado excedente',
    'quarantine:status': 'Conclusión · estado de cada entrada (abierta o resuelta) y su historial',
    'quarantine:remediation': 'Conclusión · efecto de cada remediación sobre los registros recuperados, el total de Gold y la calidad',
  },
  scenarios: {
    [CH08_CORRECCION]: {
      label: 'v1 y reproceso con la corrección COR-001 (sin el catálogo nuevo)',
      accepts: [],
      run: () => runPipeline(scenarioV1().state, { kind: 'reprocess', deliveries: [EVENT_COR_001] }),
    },
    [CH08_CATALOGO]: {
      label: 'v1 y reproceso con la nueva versión del catálogo (sin la corrección)',
      accepts: [],
      run: () => runPipeline(scenarioV1().state, { kind: 'reprocess', deliveries: [EVENT_CAT_V2] }),
    },
  },
  questions: [
    q('q8-1', 8, 'R03 y R05 están en la cuarentena. ¿Son la misma clase de problema?',
      'Distinguir un registro rechazado de un duplicado excedente y explicar por qué se resuelven distinto.',
      'La cuarentena de la carga inicial contiene cuatro entradas: R03, R05, R06 y R07. Cada una tiene regla, campo, valor observado y esperado.',
      'Elija la variante «Cuarentena de la carga inicial (v1)», avance hasta que se apliquen las operaciones de cuarentena y compare en la tabla el campo observado y esperado de R03 con el de R05.',
      'No. R05, R06 y R07 son rechazos: su dato incumple una regla de validez (importe negativo, fecha inexistente, cliente fuera del catálogo). R03 es un duplicado excedente: se aparta antes de validar porque repite la transacción de otro registro que ya avanzó, y no se evalúa con las reglas de validez. Por eso un rechazo se corrige, se exceptúa o se reclama a la fuente, y el duplicado no se corrige: ya hay un registro ganador.',
      'El motivo determina la remediación: validez (se repara el dato o la evidencia) frente a unicidad (se elige un ganador y el sobrante se aparta).',
      ['Creer que todo registro en cuarentena es un dato inválido.', 'Creer que recuperar un duplicado excedente aumentaría el total de Gold.'],
      ['quarantine:data'], ['quarantine:reason', ...ALL_CONCLUSIONS]),
    q('q8-2', 8, 'Se ingiere la corrección COR-001 para R06. ¿Qué pasa con Bronze, con R06 y con el total de Gold?',
      'Predecir el efecto de una corrección versionada y justificar que Bronze no se modifica.',
      'COR-001 es una información complementaria vinculada a R06, cuya fecha de venta no existe en el calendario.',
      'Elija la variante «Con la corrección COR-001», avance hasta el final y revise la entrada de R06, el historial y la pestaña de remediación.',
      'Bronze no cambia: la fila original de R06 se conserva y la corrección entra como un registro nuevo vinculado. El reproceso revalida R06 con la fecha corregida, la entrada pasa a resuelta con su historial y R06 avanza a Silver; Gold pasa de 280.000 a 320.000. R05 y R07 siguen en cuarentena y la calidad no lleva excepciones, porque el dato quedó corregido.',
      'Una corrección repara con evidencia nueva y deja huella; no reescribe el original. Por eso el resultado se puede reproducir y auditar.',
      ['Creer que la corrección edita la fila de Bronze.', 'Creer que corregir un registro corrige también a los demás en cuarentena.'],
      ['quarantine:data'], ['quarantine:status', 'quarantine:remediation', 'metrics:gold', ...ALL_CONCLUSIONS]),
    q('q8-3', 8, 'Llega una nueva versión del catálogo. ¿Qué registro recupera y qué cifra publica Gold con el catálogo solo y con ambas remediaciones?',
      'Comparar remediaciones independientes y conectar con el resultado v2 sin repetir el reproceso.',
      'R07 apunta a un cliente que no estaba en el catálogo vigente. La nueva versión del catálogo incorpora ese cliente con su ciudad.',
      'Compare las variantes «Con el catálogo actualizado» y «Corrección y catálogo (v2)» en la pestaña de remediación.',
      'Con el catálogo solo se recupera R07 (la regla referencial se cumple con la nueva evidencia) y Gold publica 360.000. Con la corrección y el catálogo juntos se recuperan R06 y R07 y Gold publica 400.000, que es el resultado v2. R05 sigue en cuarentena en ambos casos, porque ninguna de las dos evidencias lo afecta.',
      'Cada remediación resuelve su propia causa y los efectos se suman; lo que ninguna evidencia toca permanece abierto.',
      ['Creer que actualizar el catálogo también corrige la fecha de R06.', 'Creer que una remediación resuelve todas las entradas de la cuarentena.'],
      ['quarantine:data'], ['quarantine:remediation', 'metrics:gold', ...ALL_CONCLUSIONS]),
    q('q8-4', 8, 'La excepción GR-001 y la corrección COR-001 dejan Gold en 320.000. ¿Son equivalentes?',
      'Diferenciar corregir el dato de autorizar que avance con el incumplimiento visible.',
      'Las dos variantes recuperan a R06 y publican la misma cifra, pero R05 y R07 siguen en cuarentena en ambas.',
      'Compare «Con la corrección COR-001» con «Con excepción autorizada (GR-001)»: qué ocurre con R06 en la cuarentena, la calidad del producto y la sección de promovidos por excepción.',
      'No. La corrección repara el dato: la entrada de R06 queda resuelta y el producto se publica sin observaciones. La excepción no repara nada: R06 avanza con su fecha inválida, rotulado con la referencia GR-001 (nunca entra a la cuarentena), y el producto se publica con calidad «con excepciones». Igual cifra, distinta garantía para el consumidor.',
      'Autorizar no es corregir: la excepción desplaza la responsabilidad a quien la concede y deja el incumplimiento declarado.',
      ['Creer que dos remediaciones con la misma cifra son equivalentes.', 'Creer que la excepción elimina el incumplimiento.'],
      ['quarantine:data'], ['quarantine:status', 'quarantine:remediation', 'metrics:gold', ...ALL_CONCLUSIONS]),
  ],
};
