import type { Run } from '../../domain';
import { profileFacts } from '../../state/facts';
import { metadataModel } from '../../state/models-d';
import { runFor, stateOf } from '../../state/runs';
import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';

export const CH8_VARIANTS: readonly Variant[] = [
  { id: 'catalog', label: 'Catálogo técnico de una tabla', scenario: 'D8-metadata', focus: 'lakehouse', options: { variantId: 'catalogo-tabla' },
    note: 'Se registra la tabla con propietario y administrador, se inspeccionan esquema, manifiesto y versiones, y un commit sin registrar deja el catálogo desactualizado.' },
  { id: 'rename-fieldid', label: 'Renombrar una columna con identificador de campo', scenario: 'D8-metadata', focus: 'lakehouse', options: { variantId: 'evolucion-fieldid' },
    note: 'Desmonta «renombrar exige reescribir»: el esquema asocia el nombre nuevo al mismo identificador de campo y ningún archivo se reescribe.' },
  { id: 'rename-name', label: 'Renombrar una columna en archivos CSV sin identificador', scenario: 'D8-metadata', focus: 'lake', options: { variantId: 'evolucion-fieldid' },
    note: 'Contraejemplo: los archivos CSV solo conocen el nombre antiguo; leer por el nombre nuevo no encuentra la columna y el oráculo marca la diferencia.' },
];

const CAT = profileFacts(runFor('D8-metadata', { profile: 'lakehouse', variantId: 'catalogo-tabla' }));
const FID = profileFacts(runFor('D8-metadata', { profile: 'lakehouse', variantId: 'evolucion-fieldid' }));
const NAME = profileFacts(runFor('D8-metadata', { profile: 'lake', variantId: 'evolucion-fieldid' }));

const endState = (r: Run) => stateOf(r, r.steps.length);
const catEnd = metadataModel(endState(CAT.run));
const fidEnd = metadataModel(endState(FID.run));
const num = (n: number | null | undefined): string => (n === null || n === undefined ? 'no disponible' : fmtInt(n));
const staleStep = CAT.run.steps.find((s) => s.kind === 'inspect' && s.metrics['stale'] === 1);
const staleDetail = ((staleStep?.output['findings'] as readonly { detail?: string }[] | undefined)?.[0]?.detail) ?? 'no disponible';
const firstVerdict = (r: Run): number => r.steps.findIndex((s) => s.kind === 'verdict');
const filesAfter = (r: Run, key: 'filesWritten' | 'filesRewritten'): number => r.steps.slice(firstVerdict(r) + 1).reduce((a, s) => a + (typeof s.metrics[key] === 'number' ? (s.metrics[key] as number) : 0), 0);
const fidFiles = filesAfter(FID.run, 'filesRewritten');
const nameFiles = filesAfter(NAME.run, 'filesRewritten');
const fidV2 = FID.final.at(-1);
const nameV2 = NAME.final.at(-1);
const schemaNames = (m: typeof fidEnd): string => m.schemas.map((s) => `esquema ${s.id}: ${s.fields.map((f) => `${f.id}=${f.name}`).join(', ')}`).join(' → ');
const owner = catEnd.catalog?.owner ?? 'no disponible';
const steward = catEnd.catalog?.steward ?? 'no disponible';
const verdictText = (k: string | undefined): string => (k === 'equivalent' ? 'equivalente al oráculo' : k === 'divergent' ? 'DIVERGENTE del oráculo' : 'no evaluable');

export const ch08: ChapterModule = {
  chapter: {
    id: 8, title: 'Catálogos y metadatos', experience: 'run',
    objective: 'Distinguir los metadatos de tabla (esquema por identificador de campo, manifiesto con estadísticas, versiones) del catálogo técnico que apunta a la tabla, y comprobar por qué renombrar una columna no exige reescribir archivos cuando existe un identificador de campo.',
    guide: '¿Qué sabe cada capa (archivo, metadatos de tabla, catálogo) de la tabla y qué ocurre cuando alguna de ellas queda desactualizada o no tiene identificador de campo?',
    intro: 'Una tabla de datos abiertos no es solo sus archivos: el formato de tabla guarda esquemas, un manifiesto de archivos con estadísticas y una lista de versiones; el catálogo técnico guarda dónde está la tabla, qué versión conoce, quién es su propietario y su administrador. El explorador de metadatos muestra cada capa por separado y reconoce cuando el perfil no tiene metadatos de tabla. La segunda mitad contrasta el esquema por identificador de campo (renombrar es un cambio de metadatos) con el esquema por nombre (renombrar rompe la lectura de archivos antiguos).',
    prerequisite: 'Capítulo 5 (Lakehouse) y capítulo 6 (formatos). Conceptos: formato de tabla y catálogo técnico.',
    variants: CH8_VARIANTS,
    stages: ['metadata'],
    terms: { core: ['field-id', 'technical-catalog'], support: ['table-metadata', 'table-format', 'schema-on-read', 'independent-reference'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta un escenario.';
      if (f.variant.id === 'catalog') {
        const c = metadataModel(endState(r.run)).catalog;
        return `La tabla se registra en la versión ${num(c?.registeredVersion)} con ${c?.activeFiles.length ?? 0} archivos activos, propietario «${c?.owner ?? 'no disponible'}» y administrador «${c?.steward ?? 'no disponible'}». Tras un commit sin registrar la inspección informa: «${staleDetail}». El catálogo es técnico: apunta a la tabla y puede quedar atrás; la política, la calidad y el acceso no los decide él.`;
      }
      if (f.variant.id === 'rename-fieldid') {
        const last = r.final.at(-1);
        return `Renombrar importe→monto por identificador de campo escribe ${fidFiles} archivos: ${schemaNames(fidEnd)}. La consulta por el nombre nuevo suma ${num(last?.total)} y es ${verdictText(last?.verdict.kind)}.`;
      }
      const last = r.final.at(-1);
      return `En el Lake con CSV sin identificador de campo el renombrado reescribe ${nameFiles} archivos, pero los archivos siguen llamando «importe» a la columna: leer por «monto» da ${num(last?.total)} y es ${verdictText(last?.verdict.kind)}. Sin identificador, el nombre es la única forma de encontrar la columna.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'El catálogo es técnico y educativo: registra ubicación, esquema, archivos activos, versión y responsables, pero no aplica políticas de acceso, calidad ni retención; eso es gobernanza, que es más que el catálogo.',
      'Decisión del escenario: una sola tabla (fact_ventas) con ocho filas y dos commits; el contraejemplo del Lake usa archivos CSV por diseño, porque el CSV no guarda identificador de campo ni tipos.',
      'Los tamaños son SIMULADOS (no hay codificación binaria ni compresión real) y el «formato de tabla» es el educativo de este módulo, no Iceberg, Delta Lake ni Hudi.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir si renombrar una columna obliga a reescribir los archivos de datos.',
      'En la variante del catálogo, recorra primero los metadatos de tabla y después el catálogo: son capas distintas con responsables distintos.',
      'Muestre el estado «catálogo desactualizado» y pregunte quién debe registrar la nueva versión y qué política lo exige.',
      'En la variante por identificador de campo, compare el esquema 1 y el esquema 2: cambia el nombre y el identificador se conserva.',
      'En el contraejemplo, abra el Lake: sin metadatos de tabla la vista lo dice y la consulta por el nombre nuevo no encuentra la columna.',
      'Cierre distinguiendo catálogo técnico, metadatos de tabla y gobernanza: tres cosas distintas que a veces se confunden.',
    ],
  },
  questions: [
    q('q8-1', 8, 'Tras registrar la tabla en el catálogo, ¿qué versión conoce el catálogo, cuántos archivos activos tiene registrados y quiénes son su propietario y su administrador?',
      'Reconocer el contenido de una entrada de catálogo técnico y distinguirla de los metadatos de tabla.',
      'La tabla tiene dos archivos de datos en su versión 1; el catálogo guarda una copia de lo que sabe en el momento de registrar.',
      'Elija la variante «Catálogo técnico», avance hasta después de registrar y lea la entrada del catálogo.',
      `El catálogo conoce la versión ${num(catEnd.catalog?.versions.at(-1))} tras el último registro (la entrada final muestra la versión ${num(catEnd.catalog?.registeredVersion)} con ${catEnd.catalog?.activeFiles.length ?? 0} archivos), con propietario «${owner}» y administrador «${steward}».`,
      'El catálogo técnico apunta a la tabla y guarda quién responde por ella; los esquemas y el manifiesto con estadísticas son metadatos de tabla y viven con ella.',
      ['Creer que el catálogo contiene los datos de la tabla.', 'Creer que el catálogo y los metadatos de tabla son lo mismo.'],
      ['meta:schema', 'meta:manifest'], ['meta:catalog', 'code:active', 'narrative:result', 'narrative:explanation', 'inspector:step', 'history:results'],
      [owner, steward]),
    q('q8-2', 8, 'Después de un segundo commit que nadie registró, ¿qué informa la inspección del catálogo?',
      'Reconocer que el catálogo técnico puede quedar atrás de la tabla y que la detección es una inspección, no un efecto automático.',
      'La tabla pasó de la versión 1 a la 2; el catálogo solo se actualiza cuando alguien registra.',
      'Avance hasta la inspección posterior al segundo commit y lea el resultado de la inspección.',
      `Informa: «${staleDetail}». El catálogo está desactualizado hasta que alguien vuelve a registrar la tabla.`,
      'Los metadatos de tabla y el catálogo evolucionan por separado: el commit actualiza la tabla, no el catálogo.',
      ['Creer que el catálogo se actualiza solo en cada commit.', 'Creer que un catálogo desactualizado corrompe los datos (solo apunta a una versión anterior).'],
      ['meta:schema', 'meta:versions'], ['meta:findings', 'code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results'],
      [staleDetail]),
    q('q8-3', 8, 'En el Lakehouse, al renombrar importe→monto, ¿cuántos archivos de datos se escriben y qué devuelve la consulta por el nombre nuevo?',
      'Desmontar «renombrar exige reescribir»: con identificador de campo es un cambio de metadatos.',
      'El esquema asocia nombres a identificadores; los archivos guardan los datos con el identificador.',
      'Elija la variante «Renombrar con identificador de campo», avance hasta el final y compare el esquema 1 con el 2.',
      `Se escriben ${fidFiles} archivos de datos (solo se publica una versión nueva con el esquema ${num(fidEnd.currentSchemaId)}). La consulta por «monto» suma ${num(fidV2?.total)} y es ${verdictText(fidV2?.verdict.kind)}.`,
      'El nombre es una etiqueta del esquema; el identificador de campo es lo que encuentra la columna en cada archivo.',
      ['Creer que cambiar un nombre exige reescribir toda la tabla.', 'Creer que el identificador de campo cambia al renombrar.'],
      ['meta:schema', 'meta:manifest'], ['meta:evolution', 'meta:reads', 'meta:catalog', 'code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results', 'metrics:storage', 'metrics:query'],
      [`${fidFiles} archivos de datos`, num(fidV2?.total)]),
    q('q8-4', 8, 'En el Lake con archivos CSV, si el esquema de lectura pasa a llamarse «monto», ¿qué devuelve la consulta y qué dice el oráculo?',
      'Mostrar que un esquema por nombre se rompe cuando el nombre cambia y el archivo no tiene identificador de campo.',
      'Los archivos CSV conservan en su encabezado el nombre antiguo; no hay identificador que lo relacione con el nuevo.',
      'Elija la variante «Renombrar en CSV sin identificador», avance hasta la última consulta y mire su resultado y su veredicto.',
      `La consulta por «monto» da ${num(nameV2?.total)} (no encuentra la columna) y es ${verdictText(nameV2?.verdict.kind)}; el renombrado no reescribió archivos (${nameFiles}) y por eso los datos siguen bajo el nombre antiguo.`,
      'Leer por nombre depende de que el nombre no cambie; sin identificador de campo, un renombrado es un cambio incompatible para los archivos antiguos.',
      ['Creer que un Lake «se adapta» a cualquier cambio de nombre.', 'Creer que un resultado nulo es lo mismo que un resultado correcto sin filas.'],
      ['meta:schema'], ['meta:evolution', 'meta:reads', 'code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results', 'metrics:query'],
      ['DIVERGENTE', 'diverge', 'no encuentra la columna']),
    q('q8-5', 8, 'Si el catálogo registra un propietario y un administrador de la tabla, ¿queda la tabla gobernada? ¿Qué muestra la ejecución?',
      'Distinguir catálogo técnico de gobernanza: registrar responsables no decide ni hace cumplir políticas.',
      'El catálogo guardó el propietario y el administrador, y aun así quedó atrás de la tabla tras un commit.',
      'Con la variante «Catálogo técnico», compare la entrada registrada con la inspección posterior al segundo commit.',
      `No. El catálogo guardó propietario «${owner}» y administrador «${steward}», y aun así «${staleDetail}»: nada obligó a registrar la versión nueva. Una política (quién actualiza, cada cuánto, con qué revisión) es gobernanza y no sale del catálogo.`,
      'El catálogo técnico guarda y expone información; la gobernanza son políticas, responsabilidades y controles que alguien define y hace cumplir.',
      ['Creer que tener catálogo equivale a gobernar los datos.', 'Creer que el propietario registrado actualiza solo el catálogo.'],
      ['meta:schema', 'meta:versions'], ['meta:catalog', 'meta:findings', 'code:active', 'narrative:result', 'narrative:explanation', 'inspector:step', 'history:results'],
      ['no queda gobernada']),
  ],
  elementKeys: {
    'meta:schema': 'Evidencia · esquemas de la tabla por identificador de campo (nombre, tipo, requerido)',
    'meta:manifest': 'Evidencia · manifiesto de archivos de la versión vigente con sus estadísticas',
    'meta:versions': 'Evidencia · versiones de la tabla (operación, padre, archivos)',
    'meta:catalog': 'Conclusión · entrada del catálogo técnico (versión registrada, archivos, propietario, administrador)',
    'meta:findings': 'Conclusión · resultado de la inspección del catálogo contra el almacén',
    'meta:evolution': 'Conclusión · efecto del cambio de esquema (archivos reescritos y esquema vigente)',
    'meta:reads': 'Conclusión · resultado y veredicto de cada consulta de la ejecución',
  },
};
