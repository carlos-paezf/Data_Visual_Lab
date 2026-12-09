import { cityTotals } from '../../state/facts';
import { fmtInt, PROFILE_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';
import { META_KEYS, RESULT_SURFACES, STORAGE_KEYS, counter, endMetadata, endStatusCount, factsOf, money, outText, queryLike, verdictWord } from './da-shared';

export const CH3_VARIANTS: readonly Variant[] = [
  { id: 'estrella', label: 'Esquema estrella', scenario: 'D3-warehouse', focus: 'warehouse', options: { variantId: 'estrella' },
    note: 'Una tabla de hechos y dos dimensiones, cargadas por el motor; la consulta por ciudad une el hecho con la dimensión. Enseña cómo se organiza un modelo analítico y qué ve (y qué no ve) quien consulta del almacenamiento.' },
  { id: 'schema-on-write', label: 'Esquema al escribir', scenario: 'D3-warehouse', focus: 'warehouse', options: { variantId: 'schema-on-write' },
    note: 'Un lote con una fila inválida se rechaza completo y la versión vigente no cambia; el bruto se conserva aparte y el lote corregido se publica. Enseña que validar al escribir no obliga a perder el dato bruto.' },
  { id: 'dml-retencion', label: 'DML atómico y retención', scenario: 'D3-warehouse', focus: 'warehouse', options: { variantId: 'dml-retencion' },
    note: 'Un UPDATE y un DELETE atómicos con una retención de solo dos versiones: la versión más antigua expira y un viaje en el tiempo hacia ella ya no es posible. Enseña que el Warehouse retiene un número limitado de versiones.' },
];

const EST = factsOf('D3-warehouse', 'estrella', 'warehouse');
const SOW = factsOf('D3-warehouse', 'schema-on-write', 'warehouse');
const DML = factsOf('D3-warehouse', 'dml-retencion', 'warehouse');
const CITY = queryLike(EST, 'ciudad');
const CITY_TEXT = Object.entries(cityTotals(CITY.rows)).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([c, n]) => `${c} ${fmtInt(n)}`).join(', ');
const CTRL = queryLike(SOW, 'control');
const FIXED = queryLike(SOW, 'lote corregido');
const UPD = queryLike(DML, 'UPDATE');
const DEL = queryLike(DML, 'DELETE');
const V1 = queryLike(DML, 'versión 1');
const V1_DETAIL = String(V1.query.failure?.output['detail'] ?? '');
const REJ = { reason: outText(SOW, 'schema-reject', 'reason'), detail: outText(SOW, 'schema-reject', 'detail'), current: outText(SOW, 'schema-reject', 'current') };
const DML_KEPT = (endMetadata(DML, 'versions') as readonly number[]).map((v) => `V${v}`).join(' y ');
const DML_EXPIRED = (endMetadata(DML, 'expired') as readonly number[]).map((v) => `V${v}`).join(', ');
const STAR_ROWS = Object.fromEntries(['dim_cliente', 'dim_fecha', 'fact_ventas'].map((t) => [t, Number(EST.run.steps.find((s) => s.kind === 'write-files' && s.input['table'] === t)?.output['rows'] ?? 0)]));

export const ch03: ChapterModule = {
  chapter: {
    id: 3, title: 'Data Warehouse', experience: 'run',
    objective: 'Describir un Warehouse por sus mecanismos y comprobarlos en el motor: modelo en estrella (hechos y dimensiones), esquema exigido al escribir con rechazo atómico del lote, DML atómico y retención limitada de versiones.',
    guide: '¿Qué garantiza un Warehouse al escribir, y qué precio tiene: qué no puede entrar, qué se retiene y qué deja de poder consultarse?',
    intro: 'En este perfil el motor administra el almacenamiento: guarda segmentos propios que no se exponen como archivos, exige el esquema al escribir y publica cada escritura de una vez (todo o nada). Un lote que no cumple el esquema se rechaza completo y la versión vigente no cambia; el dato bruto puede seguir guardado en una zona de aterrizaje porque conservarlo es una política, no una consecuencia del perfil. El modelo analítico típico es una estrella: una tabla de hechos (las ventas) y dimensiones (clientes, fechas) a las que se une por clave. La retención conserva solo las últimas versiones: lo anterior expira.',
    prerequisite: 'Capítulos 1 y 2 (perfiles y tipos de almacenamiento). Conceptos: esquema y consulta.',
    variants: CH3_VARIANTS,
    stages: ['storage', 'metadata'],
    terms: { core: ['data-warehouse', 'schema-on-write'], support: ['star-schema', 'table-format', 'file-format', 'query-engine'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta consultas.';
      if (f.variant.id === 'estrella') {
        const c = r.final.find((x) => x.query.label.includes('ciudad'));
        if (!c) return 'Sin cifras: falta la consulta por ciudad.';
        const rows = Object.entries(cityTotals(c.rows)).sort((a, b) => a[0].localeCompare(b[0], 'es')).map(([k, n]) => `${k} ${fmtInt(n)}`).join(', ');
        return `${PROFILE_LABEL.warehouse}: la consulta por ciudad une el hecho con la dimensión y devuelve ${rows}, ${verdictWord(c.verdict)}. El motor abrió ${counter(c.query, 'filesOpened')} segmento del hecho; quien consulta ve tablas, no segmentos.`;
      }
      if (f.variant.id === 'schema-on-write') {
        const a = r.final.find((x) => x.query.label.includes('control'));
        const b = r.final.find((x) => x.query.label.includes('lote corregido'));
        if (!a || !b) return 'Sin cifras: faltan las consultas del escenario.';
        return `El lote con una fila inválida se rechazó completo (${outText(r, 'schema-reject', 'reason')}: ${outText(r, 'schema-reject', 'detail')}) y la versión vigente siguió siendo la ${outText(r, 'schema-reject', 'current')}: la consulta de control devolvió ${money(a.total)} COP. El bruto se conservó aparte; el lote corregido se publicó y el total pasó a ${money(b.total)} COP, ${verdictWord(b.verdict)}.`;
      }
      const u = r.final.find((x) => x.query.label.includes('UPDATE'));
      const d = r.final.find((x) => x.query.label.includes('DELETE'));
      const v = r.final.find((x) => x.query.label.includes('versión 1'));
      if (!u || !d || !v) return 'Sin cifras: faltan las consultas del escenario.';
      return `Tras el UPDATE el total es ${money(u.total)} COP y tras el DELETE ${money(d.total)} COP (ambos atómicos). Con retención de ${(endMetadata(r, 'versions') as readonly number[]).length} versiones quedan ${(endMetadata(r, 'versions') as readonly number[]).map((x) => `V${x}`).join(' y ')}; la consulta a la versión 1 no está disponible (${v.verdict.kind === 'not-evaluable' ? 'no evaluable' : verdictWord(v.verdict)}): no se devuelve el estado vigente ni cero.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: el esquema estrella es mínimo (tres tablas pequeñas, un join por cliente) y no modela claves foráneas impuestas por el motor ni dimensiones que cambian con el tiempo.',
      'Rechazar el lote completo es la política de este perfil simulado; un Warehouse real puede ofrecer otras (por ejemplo, apartar solo las filas inválidas).',
      'La retención de dos versiones del escenario de DML es deliberadamente corta para observar la expiración; el valor por defecto del perfil es mayor.',
      'Los segmentos del Warehouse no se exponen como archivos por diseño del perfil; los bytes y los tiempos son SIMULADOS.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué ocurre con las filas buenas de un lote que trae una fila inválida.',
      'Estrella: pida identificar cuál tabla guarda la ciudad y cuál el importe, y por qué la consulta necesita unirlas.',
      'Esquema al escribir: contraste «el lote se rechazó» con «el dato se perdió»; el bruto sigue en la zona de aterrizaje.',
      'DML y retención: pida explicar por qué la consulta a la versión 1 no devuelve ni el estado vigente ni cero.',
      'Cierre contrastando con el Lake (capítulo 4): allí el esquema se aplica al leer y la escritura no es atómica.',
    ],
  },
  questions: [
    q('q3-1', 3, 'En el esquema estrella, ¿qué devuelve la consulta de ventas por ciudad y qué dice el oráculo independiente?',
      'Reconocer que el modelo en estrella se consulta uniendo el hecho con una dimensión.',
      '`fact_ventas` guarda cliente, fecha e importe; `dim_cliente` guarda la ciudad de cada cliente.',
      'Elija la variante de esquema estrella y avance hasta el veredicto de la primera consulta.',
      `${CITY_TEXT} (COP), ${verdictWord(CITY.verdict)}.`,
      'La ciudad no está en el hecho: se obtiene uniendo por la clave del cliente con la dimensión, y el oráculo recalcula el mismo resultado sin usar el planificador.',
      ['Creer que cada tabla de hechos guarda todas las columnas descriptivas.', 'Creer que el join cambia los importes.'],
      ['storage:objects'], [...RESULT_SURFACES], [fmtInt(Math.max(...Object.values(cityTotals(CITY.rows))))]),
    q('q3-2', 3, '¿Cuántas filas tiene cada tabla del esquema estrella y puede el usuario listar los segmentos donde se guardan?',
      'Relacionar el modelo lógico (tablas y filas) con el almacenamiento administrado por el motor.',
      'El motor cargó tres tablas: una de hechos y dos de dimensiones.',
      'Recorra los pasos de carga y mire la tabla de tablas gestionadas.',
      `dim_cliente ${STAR_ROWS['dim_cliente']} filas, dim_fecha ${STAR_ROWS['dim_fecha']} filas y fact_ventas ${STAR_ROWS['fact_ventas']} filas. No: los segmentos los administra el motor y no se exponen como archivos; solo se ve el total por tabla.`,
      'La tabla es la unidad que ve el usuario; los segmentos son un detalle interno del motor.',
      ['Creer que cada tabla es un archivo que se puede abrir.', 'Creer que las dimensiones tienen tantas filas como los hechos.'],
      ['storage:objects'], [], [`fact_ventas ${STAR_ROWS['fact_ventas']} filas`, 'solo se ve el total por tabla']),
    q('q3-3', 3, 'Un lote de tres filas trae una con un importe que no es un número. ¿Cuántas de sus filas se publican y qué versión sigue vigente?',
      'Aplicar el esquema al escribir: el rechazo del lote es atómico.',
      'Las otras dos filas del lote son válidas.',
      'Elija «Esquema al escribir» y avance hasta el intento de escritura; compare las versiones antes y después.',
      `Ninguna: el lote se rechaza completo (${REJ.reason}: ${REJ.detail}) y sigue vigente la versión ${REJ.current}; la consulta de control devuelve ${money(CTRL.total)} COP, ${verdictWord(CTRL.verdict)}.`,
      'La escritura es todo o nada: publicar solo las filas buenas dejaría una versión que nadie pidió.',
      ['Creer que se publican las filas válidas y se descarta la inválida.', 'Creer que el rechazo cambia la versión vigente.'],
      ['storage:objects'], [...RESULT_SURFACES], [fmtInt(CTRL.total ?? 0), 'rechazó completo']),
    q('q3-4', 3, 'Después de corregir el lote y publicarlo, ¿qué total devuelve la consulta y dónde sigue el primer lote rechazado?',
      'Distinguir validar al escribir de descartar el dato bruto.',
      'La fuente reenvió el lote con el importe corregido.',
      'Avance hasta la consulta final y mire el árbol de carpetas: la zona de aterrizaje.',
      `${money(FIXED.total)} COP, ${verdictWord(FIXED.verdict)}. El primer lote sigue guardado en la zona de aterrizaje: hay ${endStatusCount(SOW, 'external')} objetos brutos, el lote original y el corregido.`,
      'Conservar el bruto es una política; el Warehouse rechaza el lote en la tabla pero nada obliga a borrar lo que llegó.',
      ['Creer que schema-on-write obliga a descartar el dato bruto.', 'Creer que el lote corregido reemplaza el archivo original.'],
      ['storage:tree'], [...RESULT_SURFACES], [fmtInt(FIXED.total ?? 0)]),
    q('q3-5', 3, 'Con un UPDATE y luego un DELETE atómicos, ¿qué total devuelve la consulta tras cada uno?',
      'Seguir el efecto de un DML atómico sobre el resultado de una consulta.',
      'El UPDATE cambia el importe de una venta y el DELETE elimina otra.',
      'Elija «DML atómico y retención» y avance hasta las dos consultas posteriores a cada cambio.',
      `Tras el UPDATE ${money(UPD.total)} COP (${verdictWord(UPD.verdict)}) y tras el DELETE ${money(DEL.total)} COP (${verdictWord(DEL.verdict)}).`,
      'Cada cambio se publica de una vez: la consulta ve el estado anterior o el nuevo, nunca uno intermedio.',
      ['Creer que un DELETE borra los archivos en el mismo instante.', 'Creer que la consulta puede ver el cambio a medias.'],
      ['storage:objects'], [...RESULT_SURFACES], [fmtInt(UPD.total ?? 0), fmtInt(DEL.total ?? 0)]),
    q('q3-6', 3, 'Con una retención de dos versiones, ¿qué versiones quedan y qué ocurre al consultar la versión 1?',
      'Entender que la retención limitada hace expirar versiones y que lo expirado no se reconstruye.',
      'La tabla pasó por tres versiones: la carga, el UPDATE y el DELETE.',
      'Avance hasta la última consulta y mire las versiones retenidas en las métricas de almacenamiento.',
      `Quedan ${DML_KEPT} y expira ${DML_EXPIRED}. La consulta a la versión 1 no está disponible (${V1_DETAIL}): no se devuelve el estado vigente ni cero.`,
      'Un resultado «no disponible» con su motivo es distinto de un resultado vacío o de un cero: informa que esa versión ya no existe para consultar.',
      ['Creer que el viaje en el tiempo siempre llega a la primera versión.', 'Creer que una versión expirada devuelve el estado actual.', 'Creer que «no disponible» significa cero filas.'],
      ['metrics:storage'], [...RESULT_SURFACES], ['expiró por retención']),
  ],
  elementKeys: { ...STORAGE_KEYS, ...META_KEYS },
};

