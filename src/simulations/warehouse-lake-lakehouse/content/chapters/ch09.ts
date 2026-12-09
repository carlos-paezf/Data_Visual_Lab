import { S2_DEFAULT, cityTotals, s2Facts, type S2Config, type S2Facts } from '../../state/facts';
import { fmtInt, PROFILE_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';

export const OPTIMIZATION_LABEL: Readonly<Record<string, string>> = {
  none: 'sin optimización', partition: '+ poda de particiones', projection: '+ poda de proyección', stats: '+ descarte por estadísticas (data skipping)', all: 'todas (incluye predicate pushdown)',
};

export const CH9_VARIANTS: readonly Variant[] = [
  { id: 'complete', label: 'Estadísticas completas', scenario: 'S2-read', focus: 'lake', stats: 'complete', policy: 'safe',
    note: 'Todos los grupos de filas tienen estadísticas por columna: el descarte por estadísticas puede actuar sobre F5, F4.g2, F6.g2…' },
  { id: 'absent', label: 'Estadísticas ausentes', scenario: 'S2-read', focus: 'lake', stats: 'absent', policy: 'safe',
    note: 'Sin estadísticas no hay descarte posible: se leen los seis grupos de la partición aunque la optimización esté pedida; el resultado sigue siendo correcto.' },
  { id: 'incomplete', label: 'Estadísticas incompletas (F6 sin estadísticas)', scenario: 'S2-read', focus: 'lake', stats: 'incomplete', policy: 'safe',
    note: 'F6 no tiene estadísticas ni en el pie ni en el manifiesto: se lee entero; F5 sí se descarta. Lo que falta cuesta bytes, no corrección.' },
  { id: 'stale-safe', label: 'Estadísticas desactualizadas · política segura', scenario: 'S2-read', focus: 'lakehouse', stats: 'stale', policy: 'safe',
    note: 'F4 se reescribió fuera del protocolo: sus estadísticas de metadatos describen la versión 1. La política segura las ignora y abre el archivo: el resultado es correcto.' },
  { id: 'stale-unsafe', label: 'Estadísticas desactualizadas · política INSEGURA (rotulada)', scenario: 'S2-read', focus: 'lakehouse', stats: 'stale', policy: 'trust-stale',
    note: 'Variante deliberadamente INSEGURA: se confía en la estadística vieja y se omite la fila de Bogotá (120.000). El oráculo lo marca divergente: nunca queda en silencio.' },
];

const F = (over: Partial<S2Config>): S2Facts => s2Facts({ ...S2_DEFAULT, ...over });
const NONE = F({ optimization: 'none' });
const PART = F({ optimization: 'partition' });
const PROJ = F({ optimization: 'projection' });
const STATS = F({ optimization: 'stats' });
const ALL = F({ optimization: 'all' });
const CSV_PART = F({ format: 'csv', optimization: 'partition' });
const CSV_PROJ = F({ format: 'csv', optimization: 'projection' });
const LH_STATS = F({ profile: 'lakehouse', optimization: 'stats' });
const LH_SAFE = F({ profile: 'lakehouse', optimization: 'all', stats: 'stale', policy: 'safe' });
const LH_UNSAFE = F({ profile: 'lakehouse', optimization: 'all', stats: 'stale', policy: 'trust-stale' });
const LAKE_ALL = ALL;
const LAKE_STATS_NO_PUSH = STATS;

const cities = (f: S2Facts): string => Object.entries(cityTotals(f.rows)).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([c, n]) => `${c} ${fmtInt(n)}`).join(', ') || 'sin filas';
const B = (f: S2Facts): string => `${fmtInt(f.totals.bytesSimulated)} bytes simulados`;
const line = (f: S2Facts): string => `${f.totals.filesOpened} archivos abiertos, ${f.totals.groupsRead} grupos leídos, ${f.totals.columnsRead} columnas, ${f.totals.rowsExamined} filas examinadas, ${B(f)}`;

export const ch09: ChapterModule = {
  chapter: {
    id: 9, title: 'Consultas y optimización', experience: 'query',
    objective: 'Leer el plan ejecutado de una consulta (cada operador con sus contadores reales) y distinguir cuatro mecanismos que evitan trabajo: poda de particiones, poda de proyección, descarte por estadísticas y predicate pushdown, comprobando que ninguno cambia el resultado salvo una estadística insegura.',
    guide: '¿Cuánto trabajo evita cada mecanismo, dónde lo evita y qué ocurre si la estadística en la que confía ya no describe al archivo?',
    intro: 'La consulta Q-S2 pide las ventas de diciembre con importe ≥ 100.000 agrupadas por ciudad sobre 24 filas en seis archivos Parquet (dos particiones, dos grupos de filas por archivo). El plan es una lista de operadores y cada operador muestra los contadores de la EJECUCIÓN (no estimaciones): archivos abiertos, pies leídos, grupos leídos y descartados, columnas, filas examinadas, filas tras pushdown y bytes simulados. La poda de particiones usa la ruta; la de proyección, las columnas; el descarte por estadísticas, los mínimos y máximos por grupo; el pushdown evalúa el filtro dentro del lector.',
    prerequisite: 'Capítulo 1 (estratos y perfiles). Conceptos: formato de archivo y formato de tabla.',
    variants: CH9_VARIANTS,
    stages: ['plan', 'pruning'],
    terms: { core: ['partition-pruning', 'data-skipping'], support: ['projection-pruning', 'predicate-pushdown', 'row-group', 'independent-reference', 'file-format'] },
    conclusion: (f) => {
      const s = f.s2;
      if (!s) return 'Sin cifras: la variante no ejecuta una consulta.';
      const verdict = s.verdict.kind === 'equivalent' ? 'equivalente al oráculo independiente' : s.verdict.kind === 'divergent' ? `DIVERGENTE del oráculo (${s.verdict.reason ?? 'sin motivo'})` : 'no evaluable';
      const ign = s.ignored.length > 0 ? ` Optimizaciones no aplicables: ${s.ignored.map((i) => `${i.optimization} (${i.reason})`).join('; ')}.` : '';
      return `${PROFILE_LABEL[s.cfg.profile]} · ${OPTIMIZATION_LABEL[s.cfg.optimization]}: ${line(s)} (${s.totals.filesSkippedByPartition} archivos descartados por partición, ${s.totals.filesSkippedByStats} por estadísticas, ${s.totals.groupsSkipped} grupos descartados, ${s.totals.rowsAfterPushdown} filas tras pushdown). Resultado: ${cities(s)}, ${verdict}.${ign}`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Los bytes y los tiempos son SIMULADOS con los anchos declarados de la especificación (txn 6 B, ciudad 8 B, importe 8 B, fecha 4 B, pie 32 B); no son bytes reales leídos por el navegador ni una medición de rendimiento.',
      'Decisión del escenario: 24 filas en 6 archivos de 2 grupos y una sola consulta tipada (sin SQL arbitrario); el plan sigue el orden ResolveTable, ResolveMetadata, ListOrSelectFiles, PartitionPrune, FileSkip, OpenFile, RowGroupSkip, Scan, Filter, Aggregate y Result, y un operador que el perfil no puede aplicar no aparece.',
      'Límite de la política segura: compara la versión del archivo del manifiesto con la de las estadísticas y, si abre el archivo, también con la del almacén (la discrepancia queda en la traza y en el veredicto); NO detecta un objeto reescrito fuera del protocolo que se descarta SIN abrirse. Eso solo lo detecta el oráculo independiente.',
      'La variante «insegura» existe solo para mostrar el riesgo de confiar en una estadística desactualizada: el motor por defecto usa la política segura.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir cuántos archivos se abrirán sin optimización y con cada poda.',
      'Recorra el plan operador por operador: cada fila de la tabla muestra solo los contadores que ese operador produjo.',
      'Alterne la optimización (ninguna, partición, proyección, estadísticas, todas) y compruebe que el resultado no cambia mientras bytes y archivos sí.',
      'Cambie a CSV: la proyección no reduce bytes porque se leen filas completas, y el motor informa por qué la ignora.',
      'Estadísticas desactualizadas: compare la política segura (se ignora la estadística) con la insegura (se pierde Bogotá y el oráculo lo marca).',
    ],
  },
  questions: [
    q('q9-1', 9, 'Q-S2 en el Lake con Parquet: sin ninguna optimización y con poda de particiones, ¿cuántos archivos se abren, cuántos grupos se leen y cuántos bytes simulados se leen en cada caso?',
      'Cuantificar el efecto de la poda de particiones (la partición está en la ruta).',
      'La consulta filtra mes = 2026-12; la mitad de los archivos está en la partición de noviembre.',
      'Elija la variante «Estadísticas completas», perfil Lake y formato Parquet, y alterne «sin optimización» y «poda de particiones» mirando los contadores del operador OpenFile y Scan.',
      `Sin optimización: ${line(NONE)}. Con poda de particiones: ${line(PART)}. La poda descarta archivos por la ruta, sin abrirlos; el resultado es el mismo (${cities(NONE)}).`,
      'La partición está en la ruta, no en el archivo: el motor descarta carpetas enteras antes de abrir nada.',
      ['Creer que la poda de particiones usa estadísticas del archivo.', 'Creer que podar cambia el resultado.'],
      ['plan:operators'], ['code:active', 'plan:counters', 'plan:totals', 'pruning:funnel', 'pruning:cards', 'pruning:files', 'metrics:query', 'narrative:result', 'narrative:metrics', 'inspector:step', 'history:results'],
      [fmtInt(PART.totals.bytesSimulated)]),
    q('q9-2', 9, 'Al añadir la poda de proyección en Parquet, ¿cuántas columnas se leen y cuántos bytes simulados? ¿Qué pasa con el mismo plan en CSV?',
      'Explicar por qué la proyección solo ahorra bytes en formatos columnares.',
      'La consulta usa mes, ciudad e importe; el archivo tiene txn, ciudad, importe y fecha.',
      'Alterne Parquet y CSV con «poda de proyección» y compare las columnas leídas, los bytes y las optimizaciones no aplicables.',
      `En Parquet: ${line(PROJ)} (de 4 columnas del archivo se leen ${PROJ.totals.columnsRead}). En CSV: ${line(CSV_PROJ)} (los mismos bytes que solo con poda de particiones, ${B(CSV_PART)}), porque el formato es orientado a filas y se lee la fila entera; el motor informa que ignora la optimización.`,
      'Leer menos columnas solo reduce bytes si el formato las guarda por separado; CSV no tiene columnas ni estadísticas independientes.',
      ['Creer que cualquier formato se beneficia de leer menos columnas.', 'Creer que CSV y Parquet son equivalentes salvo por el tamaño.'],
      ['plan:operators'], ['code:active', 'plan:counters', 'plan:totals', 'pruning:funnel', 'pruning:cards', 'pruning:files', 'query:ignored', 'metrics:query', 'narrative:result', 'narrative:metrics', 'inspector:step', 'history:results'],
      [fmtInt(PROJ.totals.bytesSimulated), 'orientado a filas']),
    q('q9-3', 9, 'Con descarte por estadísticas completas, ¿abre menos archivos un Lakehouse que un Lake con Parquet? ¿Por qué?',
      'Distinguir estadísticas de metadatos de tabla (no abren el archivo) de estadísticas del pie (hay que abrirlo).',
      'F5 no puede contener importes ≥ 100.000 (máximo 90.000) y está en la partición pedida.',
      'Con la optimización «descarte por estadísticas», alterne los perfiles Lake y Lakehouse y compare «archivos abiertos» y «pies leídos».',
      `Sí. Lake: ${line(LAKE_STATS_NO_PUSH)} (F5 se abre para leer su pie y se descarta). Lakehouse: ${line(LH_STATS)} (el manifiesto descarta F5 sin abrirlo).`,
      'Las estadísticas del manifiesto viajan en los metadatos de la tabla; las del pie viajan con el archivo y obligan a abrirlo para consultarlas.',
      ['Creer que el descarte por estadísticas nunca abre archivos.', 'Creer que Lake y Lakehouse leen igual con el mismo formato.'],
      ['plan:operators'], ['code:active', 'plan:counters', 'plan:totals', 'pruning:funnel', 'pruning:cards', 'pruning:files', 'metrics:query', 'narrative:result', 'narrative:metrics', 'inspector:step', 'history:results'],
      [fmtInt(LH_STATS.totals.bytesSimulated), fmtInt(LAKE_STATS_NO_PUSH.totals.bytesSimulated)]),
    q('q9-4', 9, 'Si las estadísticas de F4 están desactualizadas (F4 se reescribió fuera del protocolo), ¿qué resultado devuelve la consulta con la política segura y con la política insegura?',
      'Reconocer el riesgo de confiar en una estadística que no describe la versión actual del archivo.',
      'F4 contiene un importe mayor que el máximo que declara su estadística de metadatos.',
      'Elija las variantes «desactualizadas», perfil Lakehouse y optimización «todas», y compare el resultado y el veredicto del oráculo.',
      `Política segura: ${cities(LH_SAFE)} (equivalente al oráculo; ${LH_SAFE.totals.statsIgnoredStale} estadística ignorada y el archivo se abre). Política insegura: ${cities(LH_UNSAFE)} (${LH_UNSAFE.verdict.kind === 'divergent' ? 'DIVERGENTE' : LH_UNSAFE.verdict.kind}: ${LH_UNSAFE.verdict.reason ?? ''}).`,
      'Una estadística solo es válida para la versión del archivo que describe; ignorar una estadística cuesta bytes, confiar en una vieja cuesta corrección, y el oráculo hace visible la diferencia.',
      ['Creer que una optimización «válida» nunca cambia el resultado, sin condiciones.', 'Creer que el error sería silencioso: el oráculo lo marca.'],
      ['plan:operators'], ['code:active', 'plan:counters', 'plan:totals', 'pruning:funnel', 'pruning:cards', 'pruning:files', 'query:result', 'query:verdict', 'variant:note', 'metrics:query', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results'],
      ['120.000', 'DIVERGENTE', 'diverge', 'falta ciudad=Bogotá']),
    q('q9-5', 9, 'En el plan con todas las optimizaciones, ¿qué diferencia hay entre filas examinadas, filas tras pushdown y filas devueltas?',
      'Distinguir el predicate pushdown (evita entregar filas) de las podas (evitan leer).',
      'El filtro importe ≥ 100.000 puede evaluarse dentro del lector.',
      'Mire el operador Scan con «descarte por estadísticas» (sin pushdown) y con «todas», y el operador Filter.',
      `Con todas las optimizaciones el lector examina ${LAKE_ALL.totals.rowsExamined} filas y entrega ${LAKE_ALL.totals.rowsAfterPushdown} al operador superior; se devuelven ${LAKE_ALL.totals.rowsReturned} filas agrupadas. Sin pushdown el lector entrega las ${LAKE_STATS_NO_PUSH.totals.rowsAfterPushdown} examinadas y el operador Filter descarta las que no cumplen.`,
      'Pushdown, partición, proyección y estadísticas son contadores distintos: las tres podas evitan leer; el pushdown evita entregar filas que el filtro descartaría.',
      ['Creer que el pushdown reduce los bytes leídos.', 'Creer que filas examinadas y filas devueltas son lo mismo.'],
      ['plan:operators'], ['code:active', 'plan:counters', 'plan:totals', 'pruning:funnel', 'pruning:cards', 'pruning:files', 'metrics:query', 'narrative:result', 'narrative:metrics', 'inspector:step', 'history:results'],
      ['operador superior', 'descarta las que no cumplen']),
  ],
  elementKeys: {
    'plan:operators': 'Evidencia · operadores del plan (ids, tipos, parámetros) sin contadores',
    'plan:counters': 'Conclusión · contadores de la ejecución por operador (ExecTrace)',
    'plan:totals': 'Conclusión · totales de la ejecución',
    'pruning:funnel': 'Conclusión · embudo de poda (de archivos candidatos a filas devueltas)',
    'pruning:cards': 'Conclusión · efecto de cada mecanismo (partición, proyección, estadísticas, pushdown)',
    'pruning:files': 'Conclusión · decisión por archivo (abierto o descartado, mecanismo y grupos)',
    'query:result': 'Conclusión · filas que devuelve la consulta',
    'query:verdict': 'Conclusión · veredicto del oráculo independiente',
    'query:ignored': 'Conclusión · optimizaciones pedidas que el perfil o el formato no admiten',
    'variant:note': 'Conclusión · estado de las estadísticas de la variante y política aplicada',
  },
};
