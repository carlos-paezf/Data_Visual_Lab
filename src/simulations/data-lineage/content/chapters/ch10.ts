import { versionsFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { fmtInt, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, SYNTHETIC_LIMIT, VERSION_KEYS, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const base = { graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL } as const;

export const CH10_VARIANTS: readonly Variant[] = [
  { id: 'e7-total', label: 'E7 · el total en v1 frente a v2', scenario: 'E7', ...base, analysis: { compare: { dataset: 'ind.total_ventas', from: 1, to: 2 } },
    note: 'El indicador cambia de versión tras reprocesar una venta corregida: la comparación muestra el valor antes y después sin escribir encima del anterior.' },
  { id: 'e7-silver', label: 'E7 · Silver v1 frente a v2', scenario: 'E7', ...base, analysis: { compare: { dataset: 'silver.ventas', from: 1, to: 2 } },
    note: 'Una capa intermedia: cambia una sola celda de una sola fila, y la nueva integración reutiliza sin cambio la versión de CRM que ya existía.' },
  { id: 'e7-asof', label: 'E7 · consulta histórica: el total de la versión 1', scenario: 'E7', ...base,
    analysis: { compare: { dataset: 'ind.total_ventas', from: 1, to: 2 }, asOf: { cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version: 1 }, pin: { dataset: 'ind.total_ventas', version: 1 } } },
    note: 'Preguntar al pasado: explicar el total que se informó con la versión 1 exige resolver cada dato con la versión que se usó entonces; con la última versión la explicación ya no cuadra.' },
  { id: 'e3', label: 'E3 · Silver con una fila menos', scenario: 'E3', ...base, analysis: { compare: { dataset: 'silver.ventas', from: 1, to: 2 } },
    note: 'No todo cambio es una celda: aquí la versión nueva pierde una fila entera y el resto queda igual.' },
  { id: 'e5', label: 'E5 · el esquema cambia y el resto no se ejecuta', scenario: 'E5', ...base, analysis: { compare: { dataset: 'raw.transacciones', from: 1, to: 2 } },
    note: 'Las filas son las mismas pero una columna cambia de nombre: la versión nueva existe, las ejecuciones siguientes quedan omitidas y los productos no se actualizan.' },
];

const byId = (id: string): Variant => CH10_VARIANTS.find((v) => v.id === id)!;
const total = versionsFacts(byId('e7-total'));
const silver = versionsFacts(byId('e7-silver'));
const e3 = versionsFacts(byId('e3'));
const e5 = versionsFacts(byId('e5'));
const cell = (m: typeof silver, i = 0) => m.changedRows[0].cells[i];
const row = (m: typeof silver) => m.changedRows[0].identity.replace(/#1$/, '');
const reusedOf = (m: typeof silver, runId: string) => m.reused.filter((r) => r.runId === runId).map((r) => r.input);
const omitted = silver.skipped[0];
const e5Failed = e5.failed[0];
const e5AfterFailure = e5.skipped.filter((s) => s.cause === 'upstream-failed');
const asof = versionsFacts(byId('e7-asof')).asOf!;

export const ch10: ChapterModule = {
  chapter: {
    id: 10, title: 'Versionado y linaje temporal', experience: 'trace', opens: 'end',
    objective: 'Comparar dos versiones de un dataset (versionado por contenido): qué filas, celdas y aristas de ejecución cambian y qué versiones se reutilizan sin cambio.',
    guide: '¿Qué cambió entre la versión 1 y la versión 2 de un dataset, y qué versiones siguen siendo las mismas?',
    intro: 'Un dataset no se sobrescribe: cada vez que su contenido cambia nace una versión nueva y la anterior sigue ahí, con la ejecución que la produjo. El versionado es por contenido: si una ejecución recalcula y obtiene el mismo contenido, no hay versión nueva; si su entrada no cambió, la ejecución ni siquiera se hace (queda omitida). El comparador pone dos versiones lado a lado y distingue tres cosas: las filas y celdas que cambian, las aristas de ejecución de cada versión (qué versiones leyó la ejecución que la produjo) y las versiones que se reutilizan sin cambio. Elija la variante y lea primero el resumen; después, la tabla de celdas. La consulta histórica (as-of) pregunta por el valor de una celda tal como era en una versión anterior: se resuelve con las versiones que registró la ejecución, no con las últimas.',
    prerequisite: 'Capítulo 9: ejecuciones y versiones de dataset.',
    variants: CH10_VARIANTS,
    stages: ['versions'],
    terms: { core: ['content-versioning'], support: ['dataset-version', 'process-execution', 'data-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'e7-silver') return `Entre ${silver.dataset} v${silver.from!.version} y v${silver.to!.version} cambia ${plural(silver.rowCounts.changed, 'fila', 'filas')} (${row(silver)}, columna ${cell(silver).column}: ${cell(silver).before} → ${cell(silver).after}) y ${plural(silver.rowCounts.same, 'fila queda igual', 'filas quedan iguales')}. La ejecución ${silver.to!.producedBy} lee ${list(reusedOf(silver, silver.to!.producedBy))} sin cambio, y ${omitted.runId} (${omitted.process}) quedó omitida porque ${omitted.reason}.`;
      if (variant.id === 'e3') return `Entre ${e3.dataset} v${e3.from!.version} y v${e3.to!.version} desaparece ${plural(e3.rowCounts.removed, 'fila', 'filas')} (${list(e3.removedRows.map((r) => r.replace(/#1$/, '')))}) y ${plural(e3.rowCounts.same, 'fila queda igual', 'filas quedan iguales')}: la versión nueva tiene ${plural(e3.to!.rows, 'fila', 'filas')} frente a ${fmtInt(e3.from!.rows)}.`;
      if (variant.id === 'e7-asof') return `La celda ${asof.cell} se consulta con ${asof.pinned}: con las versiones que registró la ejecución la reconstrucción es ${asof.recorded.kind === 'exact' ? 'exacta' : 'no coincide'} (suma ${fmtInt(asof.recorded.sum ?? 0)}, ${plural(asof.recorded.contributors.length, 'contribuyente', 'contribuyentes')}); con la última versión de cada dato ${asof.latest.kind === 'mismatch' ? `no coincide: suma ${fmtInt(asof.latest.sum ?? 0)} frente a ${fmtInt(asof.latest.expected ?? 0)}` : asof.latest.kind === 'exact' ? `también es exacta (suma ${fmtInt(asof.latest.sum ?? 0)})` : 'no es evaluable'}. Preguntar al pasado exige las versiones que se usaron entonces, no las de hoy.`;
      if (variant.id === 'e5') return `Las ${plural(e5.from!.rows, 'fila', 'filas')} de ${e5.dataset} son las mismas, pero la columna ${list(e5.columns.removed)} pasa a llamarse ${list(e5.columns.added)}: la versión ${e5.to!.version} existe con otro esquema y otra huella, aunque ninguna fila ni celda cambia de valor. ${e5Failed ? `La ejecución ${e5Failed.runId} (${e5Failed.process}) falla: ${e5Failed.reason}. ` : ''}${plural(e5AfterFailure.length, 'ejecución posterior queda omitida por ese fallo', 'ejecuciones posteriores quedan omitidas por ese fallo')} (${list(e5AfterFailure.map((s) => s.runId))}) y no se produce ninguna versión nueva más abajo; quedan desactualizados ${list(e5.stale)}.`;      return `${total.dataset} v${total.from!.version} vale ${total.changedRows[0].cells[0].before} y v${total.to!.version} vale ${total.changedRows[0].cells[0].after}: cambia ${plural(total.rowCounts.changed, 'fila', 'filas')}. Las dos versiones tienen huellas distintas y las produjeron las ejecuciones ${total.from!.producedBy} y ${total.to!.producedBy}; la primera sigue disponible para explicar lo que se informó con ella.`;
    },
    limitations: [
      'El versionado es por contenido de un dataset de la simulación: no modela ramas, etiquetas ni versiones de código o de esquema fuera de lo que cambia el contenido.',
      'La comparación empareja las filas por su clave de negocio y aparición: no detecta que una fila «se movió» de lugar.',
      'Las huellas se muestran abreviadas; dos versiones con la misma huella tienen el mismo contenido.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra E7 con el total: v1 y v2 tienen huellas distintas y cambia una sola fila.',
      'Cambie a Silver: una fila, una celda; lea qué versión de entrada reutiliza la nueva integración.',
      'E3: la versión nueva pierde una fila. E5: las filas son las mismas, cambia el esquema y lo de abajo no se ejecuta.',
    ],
  },
  guide: {
    minutes: 18,
    prepare: ['Variante E7 con el total y el panel lateral abierto.', 'Pregunta de arranque: «si el total pasó de una cifra a otra, ¿qué se conserva de la primera?»'],
    steps: [
      'Pida leer, en las dos versiones del total, la huella, el número de filas y la ejecución que cada una produjo.',
      'Pase a Silver y localice la única celda que cambia; pida que la ubiquen en la tabla de antes y después.',
      'Lea las aristas de ejecución: cuáles son «en ambas» y qué significa que se reutilicen.',
      'Cierre con E3 y E5: no todo cambio es una celda (una fila entera, un nombre de columna) y no todo cambio produce versiones aguas abajo.',
      'Termine con la consulta histórica: pida predecir qué cuadra al preguntar por el total de la versión 1 y comprobar la reconstrucción con las versiones registradas y con las últimas.',
    ],
    discuss: ['¿Cuándo conviene conservar versiones antiguas y cuándo cuesta demasiado?', '¿Qué decisión se tomó con la versión anterior y cómo se reconstruiría?'],
    pitfalls: ['Pensar que una versión nueva sobrescribe a la anterior.', 'Creer que una ejecución omitida es un error: significa que su entrada no cambió.'],
    assess: ['Nombra las filas y celdas que cambian entre dos versiones.', 'Explica por qué una versión se reutiliza sin cambio y qué ejecución se omite.'],
  },
  questions: [
    q('q10-1', 10, '¿Cuánto vale el total en la versión 1 y en la versión 2 de ind.total_ventas, y cuántas filas cambian?',
      'Leer en el comparador el valor de una celda antes y después.', 'Cada versión conserva su valor: comparar dos versiones es leer dos estados, no uno.',
      'En {{v:e7-total}}: lea la tabla de celdas que cambian.',
      `Vale ${total.changedRows[0].cells[0].before} en v${total.from!.version} y ${total.changedRows[0].cells[0].after} en v${total.to!.version}: cambia ${plural(total.rowCounts.changed, 'fila', 'filas')} (la única que tiene).`,
      'El indicador no se pisa: la versión anterior explica lo que se informó antes y la nueva, lo que se informa ahora.',
      ['Creer que el valor anterior se pierde al reprocesar.', 'Creer que cambia más de una fila porque cambió una venta.'],
      ['versions:meta', 'versions:rows'], ['versions:summary', 'versions:reused', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${total.changedRows[0].cells[0].after} en v${total.to!.version}`]),
    q('q10-2', 10, 'Entre silver.ventas v1 y v2, ¿qué fila y qué columna cambian y cuántas filas quedan iguales?',
      'Localizar la celda que cambia y reconocer lo que no cambia.', 'Una versión nueva rara vez cambia todo: la comparación separa lo que cambió de lo que se hereda.',
      'En {{v:e7-silver}}: lea la tabla de celdas y el resumen.',
      `Cambia la fila ${row(silver)}, columna ${cell(silver).column} (${cell(silver).before} → ${cell(silver).after}); ${plural(silver.rowCounts.same, 'fila queda igual', 'filas quedan iguales')}.`,
      'Saber qué celda cambió acota qué decisiones dependen de ella y evita reprocesar o revisar lo que no cambió.',
      ['Responder solo con el total, sin ubicar la fila.', 'Creer que Silver cambia en todas sus filas.'],
      ['versions:rows', 'versions:meta'], ['versions:summary', 'versions:reused', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${cell(silver).before} → ${cell(silver).after}`]),
    q('q10-3', 10, 'En {{v:e7-silver}}, prediga qué versión de entrada de la ejecución que produce silver.ventas v2 no cambió y explique cómo lo comprobaría en las aristas de ejecución de ambas versiones.',
      'Reconocer qué versiones de entrada se reutilizan sin cambio.', 'Una ejecución nueva puede leer versiones antiguas que no cambiaron: las aristas de ejecución lo muestran.',
      'En {{v:e7-silver}}: lea las aristas de ejecución de cada versión y fíjese en las que están «en ambas».',
      `${silver.to!.producedBy} reutiliza ${list(reusedOf(silver, silver.to!.producedBy))}: la misma versión entra en la ejecución que produjo v${silver.from!.version} y en la que produjo v${silver.to!.version}.`,
      'Reutilizar una versión es la prueba de que su contenido no cambió; el linaje lo registra para que ambas versiones sigan explicándose.',
      ['Creer que una ejecución omitida falló.', 'Creer que el reprocesamiento vuelve a crear todas las versiones.'],
      ['versions:edges'], ['versions:reused', 'versions:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${silver.to!.producedBy} reutiliza`]),
    q('q10-4', 10, 'En {{v:e7-asof}} se pregunta por el total de la versión 1 de ind.total_ventas. Compare la consulta con las versiones que registró la ejecución y la que usa la última versión de cada dato: ¿cuál reconstruye el valor y por qué la otra no?',
      'Razonar por qué una consulta histórica necesita las versiones registradas.', 'Una consulta as-of explica un valor pasado con las versiones de entrada que se usaron entonces; si se resuelve con las últimas, mezcla estados.',
      'En {{v:e7-asof}}: lea la sección «Consulta histórica» y compare, en cada lado, la suma de los aportes con el valor registrado y la versión de cada contribuyente.',
      `Con las versiones registradas la reconstrucción es ${asof.recorded.kind === 'exact' ? 'exacta' : 'distinta'} (suma ${fmtInt(asof.recorded.sum ?? 0)}); con la última versión de cada dato ${asof.latest.kind === 'mismatch' ? `los aportes suman ${fmtInt(asof.latest.sum ?? 0)} frente a ${fmtInt(asof.latest.expected ?? 0)}` : 'no se obtiene el mismo resultado'}, porque lee versiones posteriores a las que se usaron para el valor de la versión 1.`,
      'El linaje temporal conserva qué versión exacta leyó cada ejecución; sin ese registro, preguntar al pasado devolvería una explicación que no cuadra con el valor que se informó.',
      ['Creer que la última versión de cada dato explica cualquier valor pasado.', 'Creer que una reconstrucción que no coincide indica un error del linaje y no de la consulta.'],
      ['versions:asof'], ['versions:verdict', 'versions:summary', 'versions:reused', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['la reconstrucción es exacta']),
  ],
  elementKeys: VERSION_KEYS,
};
