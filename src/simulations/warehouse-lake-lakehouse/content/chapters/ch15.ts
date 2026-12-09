import type { Json } from '../../domain';
import { formatMilli } from '../../domain';
import { govModel, type GovModel, type GovRead } from '../../state/models-e-gov';
import { runFor, stateOf } from '../../state/runs';
import { fmtInt } from '../format';
import { ANSWER_SURFACES } from './da-shared';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';

export const CH15_VARIANTS: readonly Variant[] = [
  { id: 'roles', label: 'Quién accede a qué zona', scenario: 'E15-governance', focus: 'lakehouse', options: { variantId: 'roles-y-acceso' },
    note: 'Siete roles probados en cuatro zonas (bruto, publicado, catálogo, auditoría) y dos lecturas reales del Analista: agregado por ciudad permitido y detalle por cliente rechazado. Enseña mínimo privilegio y minimización.' },
  { id: 'classification', label: 'Clasificar para enmascarar', scenario: 'E15-governance', focus: 'lakehouse', options: { variantId: 'clasificacion-y-mascaras' },
    note: 'Una sola tabla de clasificación de la que derivan máscaras, retención y rechazos; el mismo detalle de ventas lo reciben distinto el Data Engineer, el Data Scientist y el Analista. Enseña que enmascarar y minimizar son consecuencias de clasificar.' },
  { id: 'audit', label: 'Dejar evidencia y vencer', scenario: 'E15-governance', focus: 'lakehouse', options: { variantId: 'auditoria-y-retencion' },
    note: 'Siete intentos de acceso (los rechazos también quedan registrados), la revisión del Auditor y la retención evaluada en dos instantes lógicos. Enseña que auditar es dejar evidencia y que la retención depende de la clasificación del atributo más sensible.' },
  { id: 'decision', label: 'Elegir una arquitectura para cada carga', scenario: 'E15-governance', focus: 'lakehouse', options: { variantId: 'decision-arquitectonica' },
    note: 'Cinco cargas normativas evaluadas por criterios con la misma fórmula: el ganador emerge y no siempre es el mismo; en una carga ninguna opción cumple. Desmonta «el Lakehouse siempre gana».' },
];

const model = (variantId: string): GovModel => {
  const run = runFor('E15-governance', { profile: 'lakehouse', variantId });
  return govModel(stateOf(run, run.steps.length)) as GovModel;
};
const ROLES = model('roles-y-acceso');
const CLS = model('clasificacion-y-mascaras');
const AUD = model('auditoria-y-retencion');
const DEC = model('decision-arquitectonica');

const ZONE_IDS = ['raw', 'published', 'catalog', 'audit-log'] as const;
const roleLabel = (m: GovModel, id: string): string => m.roles.find((r) => r.id === id)?.label ?? id;
const num = (n: number | null | undefined): string => (n === null || n === undefined ? 'no disponible' : fmtInt(n));
const readOf = (m: GovModel, id: string) => m.reads.find((r) => r.id === id);
/** Ciudades entregadas y, si el umbral mínimo de celda del rol suprimió grupos, cuántos y por qué (visible, nunca silencioso: R2-06). */
const cityText = (read: GovRead | undefined): string => {
  const s = read?.suppressed;
  const base = rowsText(read?.rowsShown);
  return s && s.groups > 0 ? `${base} (se suprimieron ${num(s.groups)} grupo(s) con menos de ${num(s.minGroupSize)} filas: umbral mínimo de celda)` : base;
};
const rowsText = (rows: readonly Readonly<Record<string, Json>>[] | null | undefined): string =>
  (rows ?? []).map((r) => ({ c: String(r['ciudad']), n: Number(r['sum(importe)']) })).sort((a, b) => a.c.localeCompare(b.c, 'es')).map((x) => `${x.c} ${fmtInt(x.n)}`).join(', ') || 'sin filas';
const verdictText = (k: string | null | undefined): string => (k === 'equivalent' ? 'equivalente al oráculo' : k === 'divergent' ? 'DIVERGENTE del oráculo' : 'no evaluable por el oráculo (no hay resultado que comparar)');

const A_ZONES = ZONE_IDS.filter((z) => ROLES.matrix['analyst']?.[z]?.allowed);
const A_DENIED = ZONE_IDS.filter((z) => !ROLES.matrix['analyst']?.[z]?.allowed);
const A_RAW = ROLES.matrix['analyst']?.['raw']?.reason ?? 'no disponible';
const A_CITY = readOf(ROLES, 'analyst-city');
const A_CLIENT = readOf(ROLES, 'analyst-client');
const A_CITY_TEXT = cityText(A_CITY);
const A_CITY_FIRST = fmtInt(Number(A_CITY?.rowsShown?.[0]?.['sum(importe)'] ?? 0));
const A_CLIENT_REASON = A_CLIENT?.reason ?? 'no disponible';
const ZONE_WORD: Readonly<Record<string, string>> = { raw: 'bruto', published: 'publicado', catalog: 'catálogo', 'audit-log': 'auditoría' };
const zones = (ids: readonly string[]): string => (ids.length === 0 ? 'ninguna' : ids.map((z) => ZONE_WORD[z]).join(', '));

const DS = readOf(CLS, 'scientist-detail');
const MIN = readOf(CLS, 'analyst-minimized');
const DS_MASKED = DS?.masked.join(', ') ?? 'ninguna';
const DS_CLEAR = String(DS?.rowsClear?.[0]?.['cliente'] ?? 'no disponible');
const DS_SHOWN = String(DS?.rowsShown?.[0]?.['cliente'] ?? 'no disponible');
const DS_AMOUNT = fmtInt(Number(DS?.rowsShown?.[0]?.['importe'] ?? 0));
const DS_CLEARANCE = CLS.roles.find((r) => r.id === 'data-scientist')?.clearance ?? 'no disponible';
const CLASS_OF = (a: string): string => CLS.classification.find((c) => c.attribute === a)?.level ?? 'no disponible';
const MIN_TEXT = cityText(MIN);
const MIN_FIRST = fmtInt(Number(MIN?.rowsShown?.[0]?.['sum(importe)'] ?? 0));

const AUD_SUM = AUD.auditSummary;
const AUD_LAST = AUD.audit.filter((a) => a.decision === 'denied').map((a) => `${roleLabel(AUD, a.role)} → ${ZONE_WORD[a.zone] ?? a.zone}`).join('; ');
const RET_EARLY = AUD.retention[0];
const RET_LATE = AUD.retention[AUD.retention.length - 1];
const baseName = (p: string): string => p.split('/').slice(-1)[0];
const RET_LATE_NAMES = RET_LATE.affected.map(baseName).join(', ');
const RET_KEPT = RET_LATE.objects.filter((o) => !o.affected).map((o) => `${baseName(o.path)} (ventana ${fmtInt(o.window)} frente a antigüedad ${fmtInt(o.age)})`).join('; ');

const D = (id: string) => DEC.decisions.find((d) => d.id === id);
const winnerOf = (id: string): string => D(id)?.winnerLabel ?? 'no disponible';
const costOf = (id: string, option: string): string => formatMilli(D(id)?.options.find((o) => o.option === option)?.totalMilli ?? null);
const blockerOf = (id: string, option: string): string => D(id)?.options.find((o) => o.option === option)?.blockers[0] ?? 'sin motivo';
const winnerCost = (id: string): string => costOf(id, D(id)?.winner ?? '');
const DEC_DISTINCT = Object.keys(DEC.tally ?? {}).length;
const NONE_REASON = 'ninguna opción cumple las restricciones';

export const CH15_GUIDE: TeacherGuide = {
  minutes: 60,
  prepare: ['Repase el capítulo 8 (catálogo técnico) y el 14 (costos ilustrativos): aquí se usan sus resultados.', 'Tenga presente que todos los controles del simulador son simulados y que no sustituyen a un sistema de identidades.'],
  steps: ['Variante de roles: pida predecir qué zonas ve cada rol antes de avanzar, y compare con la matriz.', 'Variante de clasificación: contraste lo que recibe cada rol con el mismo detalle de ventas.', 'Variante de auditoría: pida contar de antemano los rechazos y verifique con la bitácora; luego observe la retención en los dos instantes.', 'Variante de decisión: avance carga por carga y pida justificar la elección por criterios antes de ver la recomendación.'],
  discuss: ['¿Por qué el Administrador de plataforma ve el catálogo pero no el contenido?', '¿Qué cambia si se reclasifica un atributo? ¿Qué se deriva automáticamente?', '¿Qué evidencia necesita un auditor y por qué los rechazos importan tanto como los accesos permitidos?', '¿Qué criterio descarta una opción aunque sea la más barata?'],
  pitfalls: ['Creer que tener catálogo equivale a gobernar.', 'Creer que enmascarar es cifrar o que clasificar protege por sí solo.', 'Creer que el Lakehouse (o cualquier perfil) gana siempre.', 'Creer que la auditoría impide el acceso.'],
  assess: ['Que el estudiante explique una decisión de acceso con su motivo y la ubique en la bitácora.', 'Que justifique una recomendación arquitectónica nombrando los criterios cumplidos e incumplidos y sin apelar a una preferencia por un perfil.'],
};

export const ch15: ChapterModule = {
  guide: CH15_GUIDE,
  chapter: {
    id: 15, title: 'Gobernanza y decisión arquitectónica', experience: 'run',
    objective: 'Aplicar roles, una única clasificación de atributos, enmascaramiento, minimización, auditoría y retención sobre el mismo dato, y justificar una decisión arquitectónica por criterios (sin asumir que un perfil gana siempre), reconociendo que los controles del simulador son simulados.',
    guide: '¿Quién puede ver qué, con qué máscara y con qué evidencia, y cómo se elige entre Warehouse, Lake, Lakehouse o una combinación cuando se razona por criterios y no por preferencia?',
    intro: 'La gobernanza no es el catálogo: son decisiones sobre quién accede a qué (roles y zonas), cómo se presenta lo sensible (clasificación única de la que derivan máscaras, minimización y retención) y qué evidencia queda (auditoría, incluidos los rechazos). El Inspector de gobernanza muestra cada decisión tal como la tomó el motor. La última variante cierra el módulo: la misma fórmula de costo se aplica a cinco cargas y la recomendación sale de los criterios que cada carga exige; una opción que incumple un criterio obligatorio se descarta aunque sea la más barata, y a veces ninguna cumple.',
    prerequisite: 'Capítulos 8 (catálogo técnico) y 14 (costos ilustrativos). Conceptos: clasificación de datos y auditoría de acceso.',
    variants: CH15_VARIANTS,
    stages: ['governance'],
    terms: { core: ['data-classification', 'access-audit'], support: ['data-masking', 'data-minimization', 'retention', 'data-owner', 'data-steward', 'technical-catalog', 'architecture-decision'] },
    conclusion: (f) => {
      const id = f.variant.id;
      if (id === 'roles') {
        return `El Analista accede a ${A_ZONES.length} de 4 zonas (${zones(A_ZONES)}) y se le rechazan ${zones(A_DENIED)}. Su consulta por ciudad devuelve ${A_CITY_TEXT} (${verdictText(A_CITY?.verdict)}); la consulta por cliente se rechaza: «${A_CLIENT_REASON}». Todas las decisiones quedaron en la bitácora (${num(ROLES.auditSummary.total)} entradas, ${num(ROLES.auditSummary.denied)} rechazos). Los controles son simulados.`;
      }
      if (id === 'classification') {
        return `Con la misma consulta de detalle, el Data Engineer recibe cliente en claro (${DS_CLEAR}) y el Data Scientist lo recibe enmascarado (${DS_SHOWN}; enmascaradas: ${DS_MASKED}) con el importe en claro; el Analista no recibe el detalle y se le entrega el agregado por ciudad (${MIN_TEXT}, ${verdictText(MIN?.verdict)}). Todo deriva de una sola tabla: cliente es ${CLASS_OF('cliente')}, importe ${CLASS_OF('importe')}, ciudad ${CLASS_OF('ciudad')}. Clasificar no cifra nada: la política debe aplicarse.`;
      }
      if (id === 'audit') {
        return `La bitácora registra ${num(AUD_SUM.total)} decisiones, ${num(AUD_SUM.allowed)} permitidas y ${num(AUD_SUM.denied)} rechazadas (${AUD_LAST}): los rechazos también quedan registrados. La retención afecta ${num(RET_EARLY?.affected.length)} objetos en el reloj lógico ${num(RET_EARLY?.clock)} y ${num(RET_LATE?.affected.length)} en el ${num(RET_LATE?.clock)} (${RET_LATE_NAMES}): la ventana depende del atributo más sensible de cada objeto.`;
      }
      const lines = DEC.decisions.map((d) => `${d.id}: ${d.winner === 'none' ? 'ninguna opción cumple' : d.winnerLabel}`).join('; ');
      return `La misma fórmula da ${num(DEC_DISTINCT)} resultados distintos en ${num(DEC.decisions.length)} cargas (${lines}). El Lakehouse no gana siempre: gana donde las actualizaciones, el historial y varios motores son criterios obligatorios, y en la carga con restricciones incompatibles ninguna opción cumple. Costos en milli-uc ilustrativas; sin precios reales.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Los controles de acceso, el enmascaramiento y la auditoría son SIMULADOS: no protegen nada real, no cifran, y no sustituyen a un sistema de gestión de identidades. El catálogo técnico (capítulo 8) no es la gobernanza completa.',
      'La seudonimización simulada es un hash determinista sin clave: es reversible por diccionario (se calcula el hash de cada identificador candidato y se compara), así que NO anonimiza ni protege de quien conozca el espacio de identificadores. Una protección real exigiría un HMAC con clave custodiada o una tokenización con bóveda, fuera de este módulo.',
      'Minimización: los roles de solo agregados no reciben min/max/primeros de identificadores y solo reciben celdas con al menos 2 filas (umbral mínimo de celda, k = 2); los grupos más pequeños se suprimen y la supresión se informa. Es una defensa simple, no garantiza anonimato (k-anonimato) frente a consultas diferenciales repetidas. Además, a un rol restringido se le ocultan en la traza los valores de partición de columnas no autorizadas (por ejemplo «cliente=***») y los contadores de filas cuando hubo supresión; aun así, el resto de la traza (archivos abiertos, mínimos y máximos, diferencias entre consultas) permite reconstruir parte de lo suprimido: es una limitación declarada y no se intenta resolver.',
      'Decisión del escenario: la gobernanza del módulo no depende del perfil (las mismas políticas aplican en Warehouse, Lake y Lakehouse), por eso «gobernanza» es un criterio que no discrimina entre ellos; sí discriminan las capacidades de D.4.',
      'La retención usa el reloj lógico y dos instantes elegidos por el escenario; las ventanas son las de la clasificación y no corresponden a ninguna norma.',
      'Las cargas, las cantidades y los precios de la decisión arquitectónica son ILUSTRATIVOS (milli-uc), sin proveedores ni precios reales; la recomendación vale para esos supuestos y cambia si cambian.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de avanzar, pida predecir qué zonas puede leer cada rol; la matriz confirma o corrige.',
      'Insista en que cada celda de la matriz es una decisión real del motor y que todas quedaron en la bitácora.',
      'En la variante de clasificación, compare tres lectores del mismo detalle: claro, enmascarado y minimizado.',
      'En la variante de auditoría, pregunte qué se perdería si la bitácora solo guardara los accesos permitidos.',
      'En la variante de decisión, pida justificar por criterios cumplidos e incumplidos, y señale la carga donde ninguna opción cumple.',
      'Cierre diciendo que gobernar es definir y hacer cumplir políticas; el catálogo y la clasificación solo las hacen posibles.',
    ],
  },
  questions: [
    q('q15-1', 15, '¿A cuántas de las cuatro zonas probadas (bruto, publicado, catálogo y auditoría) accede el Analista y por qué se le rechaza la zona bruta?',
      'Leer la matriz de roles y zonas como decisiones del motor y explicar el mínimo privilegio.',
      'Cada rol se probó con una solicitud por zona; las decisiones las tomó el motor y quedaron auditadas.',
      'Elija «Quién accede a qué zona», avance hasta que el Analista aparezca en la matriz y lea sus cuatro celdas (el motivo está en cada celda).',
      `Accede a ${A_ZONES.length} de 4 (${zones(A_ZONES)}); se le rechazan ${zones(A_DENIED)}. Motivo del rechazo del bruto: «${A_RAW}».`,
      'El bruto no es lo publicado: sin validar ni curar, y el Analista consume la capa publicada. El rol define las zonas, no la persona.',
      ['Creer que todo rol interno puede leer el bruto.', 'Creer que la matriz es una lista estática y no una decisión del motor.'],
      ['gov:roles'], ['gov:matrix', ...ANSWER_SURFACES], ['no accede a la zona']),
    q('q15-2', 15, 'El Analista pide las ventas por cliente. ¿Qué responde el motor y qué devuelve su consulta por ciudad?',
      'Ver la minimización en acción: el motor rechaza lo que supera la autorización y entrega agregados.',
      'Las dos consultas pasaron por el mismo autorizador; la segunda pide un identificador.',
      'Avance hasta el final de la variante de roles y lea las dos lecturas del Analista y su veredicto.',
      `La consulta por cliente se rechaza («${A_CLIENT_REASON}») y no devuelve ningún resultado; la consulta por ciudad devuelve ${A_CITY_TEXT} y es ${verdictText(A_CITY?.verdict)}.`,
      'El rechazo es de la solicitud, no del dato: lo que no identifica a nadie (agregados por ciudad) sí se entrega. El oráculo valida el resultado permitido, no el permiso.',
      ['Creer que un rechazo devuelve un resultado vacío.', 'Creer que el oráculo decide quién tiene permiso.'],
      ['gov:roles'], ['gov:reads', ...ANSWER_SURFACES], [A_CITY_FIRST, 'solo recibe agregados']),
    q('q15-3', 15, 'Cuando el Data Scientist consulta txn, cliente e importe, ¿qué columnas recibe enmascaradas y cómo se ve el cliente C01?',
      'Relacionar la clasificación de un atributo con su máscara y con la autorización del rol.',
      'La tabla de clasificación asigna un nivel a cada atributo y el rol tiene una autorización máxima.',
      'Elija «Clasificar para enmascarar», avance hasta la lectura del Data Scientist y compare las dos tablas (sin y con enmascaramiento).',
      `Recibe enmascarada: ${DS_MASKED}. El cliente ${DS_CLEAR} se ve como ${DS_SHOWN}; el importe llega en claro (${DS_AMOUNT} para la primera fila) porque su autorización máxima (${DS_CLEARANCE}) lo cubre.`,
      'Se enmascara lo que supera la autorización del rol y la máscara sale del nivel del atributo (seudónimo con hash para el restringido). El mismo cliente da siempre el mismo seudónimo, así que se pueden contar y enlazar filas por cliente. Es SEUDONIMIZACIÓN simulada, no anonimización: el hash no lleva clave y cualquiera que pruebe los identificadores candidatos reproduce los seudónimos (ataque por diccionario).',
      ['Creer que se enmascara todo lo sensible por igual.', 'Creer que el hash es un cifrado que protege de verdad (aquí es una máscara ilustrativa).'],
      ['gov:classification', 'gov:roles'], ['gov:reads', ...ANSWER_SURFACES], [DS_SHOWN]),
    q('q15-4', 15, 'Si el Analista pide el detalle (txn, cliente e importe), ¿qué recibe finalmente y cuál es el veredicto del oráculo?',
      'Distinguir rechazar de minimizar: la consulta se reduce al agregado autorizado.',
      'El detalle contiene un identificador que el Analista no puede recibir; la minimización sustituye la consulta.',
      'En «Clasificar para enmascarar», avance hasta la última lectura y lea la nota de minimización.',
      `El detalle se rechaza y se le entrega el agregado por ciudad: ${MIN_TEXT}, ${verdictText(MIN?.verdict)}.`,
      'La minimización conserva la utilidad analítica entregando solo lo necesario; el veredicto compara el agregado entregado con el esperado.',
      ['Creer que minimizar es lo mismo que rechazar.', 'Creer que el agregado es menos exacto que el detalle.'],
      ['gov:classification', 'gov:roles'], ['gov:reads', ...ANSWER_SURFACES], [MIN_FIRST]),
    q('q15-5', 15, 'Tras siete intentos de acceso y la revisión del Auditor, ¿cuántas decisiones registra la bitácora y cuántas son rechazos?',
      'Reconocer que la auditoría registra todas las decisiones, rechazos incluidos.',
      'Algunos de los intentos de la variante son accesos que el motor debe rechazar; el Auditor también lee la bitácora.',
      'Elija «Dejar evidencia y vencer», avance hasta el final y lea el resumen de la bitácora.',
      `${num(AUD_SUM.total)} decisiones: ${num(AUD_SUM.allowed)} permitidas y ${num(AUD_SUM.denied)} rechazadas (${AUD_LAST}). El Auditor vio ${num(AUD.auditRead?.entriesSeen)} entradas; su propia lectura quedó registrada.`,
      'Los rechazos son evidencia de intentos indebidos; una bitácora solo de éxitos oculta justo lo que el auditor necesita. Leer la bitácora también es un acceso auditado.',
      ['Creer que se audita solo lo permitido.', 'Creer que la auditoría impide el acceso.'],
      ['gov:roles'], ['gov:audit', ...ANSWER_SURFACES], [`${num(AUD_SUM.total)} decisiones`, `rechazadas: ${num(AUD_SUM.denied)}`]),
    q('q15-6', 15, `Con el reloj lógico en ${num(RET_LATE?.clock)}, ¿qué objetos afecta la retención y por qué el archivo servido por ciudad no?`,
      'Derivar la retención de la clasificación del atributo más sensible de cada objeto.',
      'Cada objeto tiene la ventana del atributo más sensible que contiene; el reloj es lógico.',
      'Avance hasta la segunda evaluación de la retención y compare ventana y antigüedad de cada objeto.',
      `Afecta ${num(RET_LATE?.affected.length)} objetos (${RET_LATE_NAMES}); no afecta a ${RET_KEPT}. En el reloj ${num(RET_EARLY?.clock)} no afecta a ninguno (${num(RET_EARLY?.affected.length)}).`,
      'La tabla con cliente y los documentos e imágenes (restringidos) tienen la ventana más corta; el servido por ciudad no contiene cliente y su atributo más sensible (importe) tiene una ventana mayor.',
      ['Creer que la retención es igual para todos los objetos.', 'Creer que depende de fechas reales y no de la clasificación.'],
      ['gov:classification'], ['gov:retention', ...ANSWER_SURFACES], [...RET_LATE.affected.map(baseName)]),
    q('q15-7', 15, 'En las cargas W-BI y W-ARCH, ¿qué opción recomienda la evaluación en cada una y por qué no es la misma?',
      'Razonar la decisión por criterios y descartar la idea de un ganador universal.',
      'La misma fórmula de costo se aplica a todas las opciones; los criterios de cada carga descartan opciones antes de comparar costos.',
      'Elija «Elegir una arquitectura para cada carga», avance hasta W-BI y W-ARCH y lea la tabla de opciones y los motivos de descarte.',
      `W-BI: ${D('W-BI')?.winner === 'none' ? 'ninguna' : winnerOf('W-BI')} (${winnerCost('W-BI')}). W-ARCH: ${winnerOf('W-ARCH')} (${winnerCost('W-ARCH')}); el Warehouse queda descartado («${blockerOf('W-ARCH', 'warehouse')}»).`,
      'W-BI exige latencia en una ráfaga sobre datos estructurados y el Warehouse la cumple al menor costo; W-ARCH exige almacenar documentos e imágenes, algo que solo el Lake ofrece en este perfil simulado.',
      ['Creer que el Lakehouse es siempre la mejor opción.', 'Creer que la opción más barata gana aunque incumpla un criterio.'],
      ['gov:criteria'], ['gov:decision', ...ANSWER_SURFACES], [winnerCost('W-BI'), winnerCost('W-ARCH')]),
    q('q15-8', 15, 'En W-HYB y en W-NONE, ¿qué recomienda la evaluación?',
      'Reconocer la opción híbrida y el caso en que no hay opción viable.',
      'W-HYB combina brutos no estructurados con una capa servida a BI; W-NONE exige latencia y presupuesto incompatibles.',
      'Avance hasta W-HYB y W-NONE y lea la recomendación y los motivos de descarte de cada opción.',
      `W-HYB: ${winnerOf('W-HYB')} (${winnerCost('W-HYB')}), porque ningún perfil único cumple los dos componentes. W-NONE: ${D('W-NONE')?.winner === 'none' ? NONE_REASON : winnerOf('W-NONE')}; por ejemplo, ${blockerOf('W-NONE', 'warehouse')}.`,
      'Cuando los componentes de una carga necesitan capacidades distintas, la combinación gana; cuando las restricciones son incompatibles, la respuesta honesta es que ninguna opción cumple y hay que cambiar el requisito.',
      ['Creer que siempre existe una opción que cumple.', 'Creer que la combinación es solo una moda y no sale de los criterios.'],
      ['gov:criteria'], ['gov:decision', ...ANSWER_SURFACES], [winnerCost('W-HYB'), NONE_REASON]),
  ],
  elementKeys: {
    'gov:roles': 'Evidencia · roles con su autorización máxima y lo que hacen con lo que la supera',
    'gov:classification': 'Evidencia · tabla única de clasificación (nivel, papel, presentación y retención)',
    'gov:criteria': 'Evidencia · criterios que exige cada carga (sin la evaluación)',
    'gov:matrix': 'Conclusión · matriz de roles y zonas (permitido o rechazado, con motivo)',
    'gov:reads': 'Conclusión · lecturas gobernadas: resultado con y sin enmascaramiento, minimización y veredicto',
    'gov:audit': 'Conclusión · bitácora de auditoría (decisiones y rechazos)',
    'gov:retention': 'Conclusión · elementos afectados por la retención',
    'gov:decision': 'Conclusión · evaluación por criterios, costos ilustrativos y recomendación',
  },
};
