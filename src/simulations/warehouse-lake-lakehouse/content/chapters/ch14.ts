import { stateOf, runFor } from '../../state/runs';
import { costModel, type LoadModel, type OptionModel, type QueueModel } from '../../state/models-e-cost';
import { fmtInt } from '../format';
import { q, SYNTHETIC_LIMIT, PROFILE_LIMIT, type ChapterModule, type Variant } from './common';
import { ANSWER_SURFACES } from './da-shared';
import { E14_ASSUMPTION, E14_BURST_CLIENTS, E14_SCALE_REQUEST } from '../../integration/scenarios-e14';

export const CH14_VARIANTS: readonly Variant[] = [
  { id: 'separacion-computo', label: 'Separar el cómputo del almacenamiento', scenario: 'E14-cost', focus: 'lakehouse', options: { variantId: 'separacion-computo' },
    note: 'La misma ráfaga de consultas contra 1, 2 y 4 unidades de cómputo, un intento de escalar fuera de ese conjunto y dos motores que leen el mismo almacenamiento. Enseña qué mejora y qué no mejora al añadir cómputo.' },
  { id: 'cargas-de-trabajo', label: 'Cinco cargas, una sola fórmula', scenario: 'E14-cost', focus: 'lakehouse', options: { variantId: 'cargas-de-trabajo' },
    note: 'Cinco cargas de trabajo normativas evaluadas en los tres perfiles y en una combinación híbrida con la misma fórmula de costo: el ganador emerge de la fórmula y a veces no existe. Enseña que ninguna arquitectura gana siempre.' },
  { id: 'sensibilidad-supuesto', label: 'Cambiar un supuesto', scenario: 'E14-cost', focus: 'lakehouse', options: { variantId: 'sensibilidad-supuesto' },
    note: 'Las cinco cargas se evalúan, se cambia un solo supuesto declarado y se evalúan de nuevo. Enseña que la decisión depende de supuestos que hay que declarar y probar, no de una verdad de cada arquitectura.' },
];

const runOf = (variantId: string) => runFor('E14-cost', { profile: 'lakehouse', variantId });
const modelOf = (variantId: string) => { const r = runOf(variantId); return costModel(stateOf(r, r.steps.length)); };

const SEP = modelOf('separacion-computo');
const LOADS = modelOf('cargas-de-trabajo');
const SENS = modelOf('sensibilidad-supuesto');

const unit = (u: number): QueueModel => SEP.burst!.units.find((x) => x.units === u)!;
const U1 = unit(1);
const U2 = unit(2);
const U4 = unit(4);
const engine = (p: string): QueueModel => SEP.engines.find((e) => e.profile === p)!;
const LH = engine('lakehouse');
const LAKE = engine('lake');
const load = (id: string): LoadModel => LOADS.loads.find((l) => l.id === id)!;
const best = (l: LoadModel): OptionModel => l.options.find((o) => o.option === l.winner)!;
const opt = (l: LoadModel, o: string): OptionModel => l.options.find((x) => x.option === o)!;
const BI = load('W-BI');
const ARCH = load('W-ARCH');
const MIX = load('W-MIX');
const HYB = load('W-HYB');
const NONE = load('W-NONE');
const OPT_WORD: Readonly<Record<string, string>> = { warehouse: 'Warehouse', lake: 'Lake', lakehouse: 'Lakehouse', hybrid: 'la combinación híbrida (Lake + Warehouse)', none: 'ninguna opción' };
const word = (o: string): string => OPT_WORD[o] ?? o;
const ms = (n: number | null): string => (n === null ? 'no disponible' : `${fmtInt(n)} ms`);
const mc = (n: number | null): string => (n === null ? 'no disponible' : fmtInt(n));
const singles = (l: LoadModel): readonly OptionModel[] => l.options.filter((o) => o.option !== 'hybrid');
const SINGLES_FEASIBLE = singles(HYB).filter((o) => o.feasible).length;
const HYB_SINGLES = singles(HYB).map((o) => `${word(o.option)} ${o.feasible ? 'cumple' : `no cumple (${o.blockers[0] ?? 'sin motivo'})`}`).join('; ');
const sensRow = (id: string) => ({ b: SENS.before.find((r) => r.workloadId === id)!, a: SENS.after.find((r) => r.workloadId === id)! });
const FLIPPED = SENS.changed.map((id) => `${id} (${word(sensRow(id).b.winner)} → ${word(sensRow(id).a.winner)})`).join(', ');
const FIRST_FLIP = SENS.changed[0] ?? 'ninguna';
const none1 = NONE.options.map((o) => `${word(o.option)}: ${o.blockers[0] ?? 'sin motivo'}`).join('; ');

export const ch14: ChapterModule = {
  chapter: {
    id: 14, title: 'Rendimiento y costos', experience: 'run',
    objective: 'Comprobar con el motor qué cambia y qué no al separar el cómputo del almacenamiento (cola, plazas, escalado 1/2/4 y límites) y decidir con una sola fórmula de costo ilustrativo qué arquitectura conviene a cada carga, sabiendo que el ganador depende de supuestos declarados y que a veces ninguna cumple las restricciones.',
    guide: '¿Qué mejora al añadir cómputo, qué no mejora, y cómo se comprueba que el ganador de una carga no depende de que alguien haya manipulado la fórmula sino de sus supuestos?',
    intro: 'Separar el almacenamiento del cómputo permite dimensionar cada uno por su cuenta: más unidades de cómputo añaden plazas de ejecución simultánea y reducen la espera de una ráfaga, pero no aceleran una consulta individual, la cola puede seguir desbordándose y el escalado se acota a 1, 2 o 4 unidades. Dos motores independientes pueden leer el mismo almacenamiento. Para comparar arquitecturas, el módulo evalúa cada carga con una sola fórmula (precio × cantidad por parámetro) cuyas cantidades salen del motor y de la cola simulada; los precios son unidades ilustrativas, no de proveedor. El ganador emerge de la fórmula, puede ser una combinación híbrida o no existir, y cambia si se altera un supuesto.',
    prerequisite: 'Capítulos 5 (Lakehouse) y 9 (consultas y optimización). Conceptos: separación de almacenamiento y cómputo y unidad de costo ilustrativa.',
    variants: CH14_VARIANTS,
    stages: ['cost'],
    terms: { core: ['compute-storage-separation', 'illustrative-cost-unit'], support: ['object-storage', 'query-engine', 'lakehouse', 'independent-reference'] },
    conclusion: (f) => {
      if (f.variant.id === 'separacion-computo') {
        return `Con ${fmtInt(E14_BURST_CLIENTS)} consultas simultáneas, 1 unidad (${U1.slots} plazas) rechaza ${fmtInt(U1.rejected)} por sobrecarga; con 2 unidades el peor cliente responde en ${ms(U2.maxResponseMs)} SIMULADOS y con 4 en ${ms(U4.maxResponseMs)}. Pedir ${fmtInt(E14_SCALE_REQUEST)} unidades se rechaza: no hay escalabilidad ilimitada. Sobre el mismo almacenamiento, el Lakehouse responde al peor cliente en ${ms(LH.maxResponseMs)} y el Lake en ${ms(LAKE.maxResponseMs)}.`;
      }
      if (f.variant.id === 'cargas-de-trabajo') {
        return `Con una sola fórmula: W-BI → ${word(BI.winner)} (${mc(best(BI).totalMilli)} milli-uc), W-ARCH → ${word(ARCH.winner)} (${mc(best(ARCH).totalMilli)}), W-MIX → ${word(MIX.winner)} (${mc(best(MIX).totalMilli)}), W-HYB → ${word(HYB.winner)} (${mc(best(HYB).totalMilli)}) y W-NONE → ${word(NONE.winner)}. Ninguna arquitectura gana todas las cargas, y el costo es ilustrativo, no de proveedor.`;
      }
      return `Al cambiar un solo supuesto (precio de «${SENS.assumption?.label ?? 'no disponible'}» en ${word(E14_ASSUMPTION.profile)}, de ${fmtInt(SENS.assumption?.from ?? 0)} a ${fmtInt(SENS.assumption?.to ?? 0)} milli-uc) cambia el ganador de: ${FLIPPED || 'ninguna carga'}. La decisión dependía de ese supuesto: hay que declararlo y probar qué pasa si cambia.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Los costos son ILUSTRATIVOS: milli-uc enteras (milésimas de unidad de costo), sin precios, proveedores ni productos reales. Los precios por perfil son supuestos declarados del módulo (cada parámetro dice el suyo) y cambiarlos puede cambiar el ganador.',
      'La cola es un modelo educativo con tiempos SIMULADOS: cada consulta usa el ancho de banda de una unidad, escalar solo añade plazas de ejecución y no se afirma escalabilidad ilimitada (solo 1, 2 o 4 unidades).',
      'Decisión del escenario: las cargas son cinco casos normativos con cantidades declaradas (consultas, kB, clientes en el pico, objetivo de latencia) y la demanda por consulta es la medida por el motor en la consulta de ventas por ciudad; no representan una empresa concreta.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir la variante de cómputo, pida predecir cuántos clientes de la ráfaga esperan con 1, 2 y 4 unidades y si alguno se rechaza.',
      'Insista en que escalar no acelera una consulta individual: compare el tiempo de servicio de una consulta aislada con la respuesta del peor cliente.',
      'Pida explicar por qué «dos motores sobre el mismo almacenamiento» no significa «mismo costo ni mismo tiempo»: cada motor trae su configuración.',
      'En las cargas, pida predecir el ganador antes de abrir el desglose; después busque qué parámetro explica la diferencia.',
      'Con W-NONE discuta que «ninguna opción cumple» es un resultado válido de la decisión, no un fallo del simulador.',
      'En la variante de sensibilidad, pida adivinar qué carga cambia antes de mostrar el resultado y qué supuesto habría que defender para sostener la decisión.',
    ],
  },
  guide: {
    minutes: 50,
    prepare: ['Repase el capítulo 5 (Lakehouse) y el 9 (qué cuenta una consulta: archivos abiertos y bytes simulados).', 'Tenga a mano la fórmula única de costo y la tabla de parámetros con su supuesto declarado.'],
    steps: ['Variante de cómputo: ráfaga contra 1, 2 y 4 unidades, escalado rechazado y dos motores.', 'Variante de cargas: parámetros, cinco cargas y el desglose de cada opción.', 'Variante de sensibilidad: cambiar un supuesto y comparar antes y después.'],
    discuss: ['¿Qué mejora al añadir unidades de cómputo y qué no? ¿Por qué la cola puede seguir desbordándose?', '¿Qué significa que ninguna arquitectura cumpla las restricciones de una carga?', '¿Qué supuesto defendería para sostener su decisión y cómo lo comprobaría?'],
    pitfalls: ['Creer que separar almacenamiento y cómputo es exclusivo del Lakehouse o que escala sin límite.', 'Creer que el Lakehouse (o el Warehouse) siempre es más barato.', 'Leer los costos ilustrativos como precios de un proveedor.'],
    assess: ['Pida el ganador de una carga con su desglose y el parámetro que lo explica.', 'Pida un supuesto cuyo cambio invierta una decisión y la evidencia en el simulador.'],
  },
  questions: [
    q('q14-1', 14, `Con ${fmtInt(E14_BURST_CLIENTS)} consultas simultáneas, ¿cuántas se rechazan con 1 unidad de cómputo y cuánto tarda el peor cliente con 2 y con 4 unidades?`,
      'Observar el efecto de añadir plazas de ejecución sobre la espera de una ráfaga y reconocer la sobrecarga de la cola.',
      'Todas las consultas llegan a la vez, piden lo mismo y se atienden por orden de llegada; la cola admite un máximo de consultas esperando.',
      'Elija la variante de cómputo, avance hasta las tres simulaciones de la cola y compare las tres tarjetas.',
      `Con 1 unidad (${U1.slots} plazas) se rechazan ${fmtInt(U1.rejected)} consultas por sobrecarga y el peor cliente aceptado responde en ${ms(U1.maxResponseMs)}; con 2 unidades nadie se rechaza y el peor responde en ${ms(U2.maxResponseMs)}; con 4 unidades, en ${ms(U4.maxResponseMs)} (tiempos SIMULADOS).`,
      'Más unidades añaden plazas de ejecución simultánea: la espera baja porque hay más consultas en paralelo, y la cola deja de desbordarse cuando las plazas alcanzan para absorber la ráfaga.',
      ['Creer que una unidad más hace más rápida cada consulta.', 'Creer que la cola nunca rechaza consultas.'],
      ['cost:burst-config'], ['cost:queue', ...ANSWER_SURFACES],
      [`${ms(U2.maxResponseMs)}`, `${ms(U4.maxResponseMs)}`, `rechazadas ${fmtInt(U1.rejected)}`, 'sobrecarga']),
    q('q14-2', 14, `Si se pide escalar el cómputo a ${fmtInt(E14_SCALE_REQUEST)} unidades, ¿qué responde el simulador y por qué?`,
      'Reconocer que el escalado del cómputo está acotado y que el módulo no afirma escalabilidad ilimitada.',
      'El escalado es manual y solo admite algunos valores; un valor fuera de ese conjunto se rechaza con motivo.',
      'Avance hasta el paso de escalado manual y lea el aviso de la vista.',
      `Se rechaza: ${SEP.scaling?.reason ?? 'no disponible'}.`,
      'Un modelo honesto declara sus límites: añadir cómputo tiene un conjunto acotado de tamaños y no garantiza que cualquier carga se absorba.',
      ['Creer que la separación de almacenamiento y cómputo permite escalar sin límite.'],
      ['cost:burst-config'], ['cost:queue', ...ANSWER_SURFACES],
      [`${SEP.scaling?.reason ?? 'sin motivo'}`, 'escalabilidad ilimitada']),
    q('q14-3', 14, 'Con el mismo almacenamiento y 1 unidad cada uno, ¿qué motor responde antes al peor cliente de la ráfaga, el Lakehouse o el Lake, y cuántas consultas rechaza cada uno?',
      'Comprobar que varios motores pueden leer el mismo almacenamiento y que cada uno trae su propia configuración de cómputo y su propia demanda.',
      'Los dos motores leen la misma carpeta de objetos Parquet; el Lakehouse usa los metadatos de tabla y el Lake lista la carpeta.',
      'Avance hasta el último paso de la variante de cómputo y compare las dos filas de la tabla de motores.',
      `El Lakehouse responde al peor cliente en ${ms(LH.maxResponseMs)} y rechaza ${fmtInt(LH.rejected)}; el Lake, en ${ms(LAKE.maxResponseMs)} y rechaza ${fmtInt(LAKE.rejected)} (tiempos SIMULADOS).`,
      'El almacenamiento es el mismo, pero cada motor abre distinto número de archivos por consulta y tiene sus propias plazas, costo fijo y ancho de banda.',
      ['Creer que dos motores sobre los mismos datos rinden igual.', 'Creer que compartir almacenamiento obliga a compartir cómputo.'],
      ['cost:burst-config'], ['cost:engines', ...ANSWER_SURFACES],
      [`${ms(LH.maxResponseMs)}`, `${ms(LAKE.maxResponseMs)}`]),
    q('q14-4', 14, 'Con la fórmula única y los supuestos por defecto, ¿qué opción gana la carga W-BI y cuál la W-ARCH, y cuánto cuesta cada una?',
      'Ver que el ganador emerge de la fórmula y que cargas distintas favorecen arquitecturas distintas.',
      'W-BI son tableros SQL repetitivos con muchos clientes a la vez; W-ARCH es un archivo grande de brutos semiestructurados y no estructurados de acceso esporádico.',
      'Elija la variante de cargas, avance hasta las dos primeras cargas y compare sus opciones y el desglose.',
      `W-BI: ${word(BI.winner)} con ${mc(best(BI).totalMilli)} milli-uc ILUSTRATIVAS. W-ARCH: ${word(ARCH.winner)} con ${mc(best(ARCH).totalMilli)} milli-uc. Cada una gana donde sus requisitos (concurrencia y latencia; objetos no estructurados y bajo costo de almacenamiento) pesan en la fórmula.`,
      'No hay un ganador universal: la misma fórmula, aplicada a cantidades y restricciones distintas, favorece a cada perfil en su carga.',
      ['Creer que el Lakehouse siempre es más barato.', 'Creer que el Warehouse solo sirve para datos estructurados pequeños.'],
      ['cost:requirements'], ['cost:winner', 'cost:totals', ...ANSWER_SURFACES],
      [mc(best(BI).totalMilli), mc(best(ARCH).totalMilli)]),
    q('q14-5', 14, 'En la carga W-HYB, ¿cumple alguna sola arquitectura las necesidades de la carga? ¿Qué gana y cuánto cuesta?',
      'Entender que una combinación puede ser la única opción factible cuando los componentes de una carga tienen necesidades distintas, y que mover datos entre perfiles también cuesta.',
      'W-HYB tiene un archivo de brutos no estructurados y una capa pequeña servida a tableros con objetivo de latencia exigente.',
      'Avance hasta la carga W-HYB, mire qué opciones cumplen las restricciones y abra el desglose de la opción ganadora.',
      `${SINGLES_FEASIBLE === 0 ? 'Ninguna sola arquitectura cumple' : `Solo ${SINGLES_FEASIBLE} arquitectura(s) única(s) cumple(n)`}: ${HYB_SINGLES}. Gana ${word(HYB.winner)} con ${mc(best(HYB).totalMilli)} milli-uc ILUSTRATIVAS, que incluyen ${mc(best(HYB).transferMilli)} de transferencia entre perfiles.`,
      'Cada componente va al perfil factible más barato para sus necesidades; el movimiento de datos entre perfiles se suma a la factura con la misma fórmula.',
      ['Creer que una arquitectura híbrida es siempre más cara por su complejidad.', 'Creer que la transferencia entre sistemas es gratis.'],
      ['cost:requirements'], ['cost:winner', 'cost:totals', ...ANSWER_SURFACES],
      [mc(best(HYB).totalMilli)]),
    q('q14-6', 14, 'En la carga W-NONE, ¿qué opción gana y qué impide a cada arquitectura cumplir?',
      'Aceptar que una decisión puede resultar en «ninguna opción cumple las restricciones» y leer el motivo de cada descarte.',
      'W-NONE pide respuesta subsegundo con miles de clientes simultáneos y un presupuesto mínimo.',
      'Avance hasta la carga W-NONE y lea el aviso de la decisión y la columna de restricciones.',
      `Ninguna: ${NONE.reason}. Por opción: ${none1}.`,
      'Las restricciones (latencia, concurrencia y presupuesto) se evalúan antes del costo: una opción barata que no las cumple no puede ganar.',
      ['Creer que siempre hay una arquitectura que gana.', 'Creer que más cómputo siempre cubre cualquier objetivo de latencia.'],
      ['cost:requirements'], ['cost:winner', 'cost:totals', ...ANSWER_SURFACES],
      ['ninguna opción cumple las restricciones', mc(opt(NONE, 'warehouse').totalMilli)]),
    q('q14-7', 14, `Si el precio de «${SENS.assumption?.label ?? 'un parámetro'}» en el Warehouse sube del valor por defecto a ${fmtInt(E14_ASSUMPTION.value)} milli-uc, ¿en qué cargas cambia el ganador y cuál es el nuevo?`,
      'Mostrar que la decisión arquitectónica depende de un supuesto declarado y que conviene probar su sensibilidad.',
      'Solo cambia un precio de un perfil; la fórmula, las cargas y los demás precios son los mismos.',
      'Elija la variante de sensibilidad y compare los ganadores antes y después en la tabla.',
      `Cambia el ganador de ${FLIPPED || 'ninguna carga'}; en ${FIRST_FLIP} pasa de ${mc(sensRow(FIRST_FLIP).b.winnerTotalMilli)} a ${mc(sensRow(FIRST_FLIP).a.winnerTotalMilli)} milli-uc.`,
      'El supuesto era lo que sostenía la ventaja: si es discutible, la decisión también lo es. Declarar supuestos y probarlos es parte de decidir.',
      ['Creer que el ganador de una carga es una propiedad de la arquitectura y no de sus supuestos.', 'Creer que un cambio pequeño de precio nunca invierte una decisión.'],
      ['cost:assumption'], ['cost:sensitivity', ...ANSWER_SURFACES],
      [mc(sensRow(FIRST_FLIP).b.winnerTotalMilli), mc(sensRow(FIRST_FLIP).a.winnerTotalMilli)]),
  ],
  elementKeys: {
    'cost:burst-config': 'Evidencia · configuración de la ráfaga (consultas simultáneas, límite de la cola) y demanda medida por consulta',
    'cost:queue': 'Conclusión · resultado de la cola por unidades de cómputo (plazas, rechazos, espera y respuesta) y del escalado fuera de 1/2/4',
    'cost:engines': 'Conclusión · resultado de dos motores sobre el mismo almacenamiento',
    'cost:requirements': 'Evidencia · requisitos de la carga (componentes, clientes en el pico, objetivo de latencia y necesidades)',
    'cost:winner': 'Conclusión · si cada opción cumple las restricciones y cuál gana',
    'cost:totals': 'Conclusión · costo total por opción, comparación y desglose por parámetro',
    'cost:assumption': 'Evidencia · supuesto declarado que se altera (parámetro, perfil y valores)',
    'cost:sensitivity': 'Conclusión · ganador y costo de cada carga antes y después del cambio de supuesto',
  },
};
