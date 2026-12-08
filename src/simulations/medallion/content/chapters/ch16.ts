import { q, V1_BASE, ALL_CONCLUSIONS, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/**
 * Capítulo 16 · Laboratorio experimental. El estudiante diseña un experimento con una semilla propia, registra una hipótesis ANTES de
 * ejecutar y la compara con el motor real y con una referencia independiente, distinguiendo lo solicitado, lo aceptado y lo efectivo.
 * Rige el escenario v1 como contexto de los paneles comunes; los resultados del laboratorio son de la propia vista (`state/lab.ts`).
 */
const LAB_CONCLUSIONS = ['lab:result', 'lab:gate', 'lab:comparison', 'lab:strategies'] as const;
const REVEALS = [...LAB_CONCLUSIONS, ...ALL_CONCLUSIONS];

export const ch16: ChapterModule = {
  chapter: {
    id: 16, title: 'Laboratorio experimental', status: 'available', node: 'consumption', segment: ['bronze', 'silver', 'gold', 'publish'],
    objective: 'Diseñar un experimento con una semilla propia, predecir sus válidas, su total publicado y la decisión del gate, y compararlos con el motor y con una referencia independiente, distinguiendo lo solicitado, lo aceptado y lo efectivo.',
    guide: '¿Qué habría que cambiar para que mi predicción fuera cierta, y por qué lo efectivo no siempre es lo que pedí?',
    intro: 'Aquí no hay un escenario escrito de antemano: usted lo construye. Elija los datos (semilla, registros, defectos), las reglas, los umbrales y la estrategia; registre una hipótesis y ejecútela. Lo solicitado puede ajustarse al aceptarlo (rango, coordinación entre parámetros) y lo efectivo se mide sobre lo que realmente se entregó: con 8 registros, 0,10 de inválidos es 1 registro, es decir 12,5 %. Una referencia independiente recalcula las cifras sin usar el código del motor. Límite honesto: los datos son sintéticos y el escenario base usa los ocho registros fijos de la especificación, porque un generador no puede reproducir esos importes con una semilla.',
    variants: [V1_BASE],
    stage: 'lab', stages: ['lab'],
    conclusion: 'Lo solicitado, lo aceptado y lo efectivo son tres valores distintos: con 8 registros, 0,10 de inválidos es 1 registro, es decir 12,5 %. Una hipótesis registrada antes de ejecutar se compara con el motor y con una referencia independiente; si estos dos coinciden y difieren de la predicción, lo razonable es revisar la predicción.',
    limitations: [
      'Decisión del escenario: el laboratorio es un experimento activo. Solo ofrece los incidentes I02, I10, I11 e I12, y los resultados son visibles aunque la evaluación esté bloqueada: las predicciones no se evalúan con el candado.',
      'Decisión del escenario: la política de cuarentena no se configura por separado, la determina la política de promoción. La tasa de rechazo es una advertencia salvo que se marque como bloqueante.',
      'Decisión del escenario: el escenario base usa los ocho registros fijos de la especificación, porque un generador no puede reproducir esos importes con una semilla; los demás experimentos usan datos generados con la semilla elegida.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece con el preset «Escenario base v1» y compare su predicción de 280.000 con el motor; luego pruebe «block-all» y vea por qué no se publica nada.',
      'Pida que registren la hipótesis ANTES de ejecutar: una hipótesis acertada por casualidad enseña menos que una errada razonada.',
      'Cambie solo un parámetro cada vez. La semilla fija los datos: dos estrategias comparan exactamente las mismas entregas.',
      'Compare «solicitado», «aceptado» y «efectivo» en las proporciones: lo efectivo sale de los datos entregados, no del número escrito.',
      'Con volúmenes grandes la ejecución puede tardar de forma perceptible: el motor real recalcula todo en el navegador.',
      'Límites: la tasa de rechazo es una advertencia salvo que se marque como bloqueante; la política de cuarentena la determina la política de promoción; solo I02, I10, I11 e I12 están disponibles como incidentes.',
    ],
  },
  elementKeys: {
    'lab:params': 'Evidencia · parámetros solicitados y aceptados del experimento, con sus ajustes y motivos',
    'lab:data': 'Evidencia · datos entregados medidos (registros, nulos, inválidos, duplicados y errores referenciales efectivos)',
    'lab:result': 'Conclusión · resultado por capa y publicación vigente del experimento',
    'lab:gate': 'Conclusión · decisión de los gates del experimento',
    'lab:comparison': 'Conclusión · hipótesis frente al resultado y equivalencia con la referencia independiente',
    'lab:strategies': 'Conclusión · comparación de dos estrategias sobre los mismos datos',
  },
  questions: [
    q('q16-1', 16, 'Pidió 0,10 de registros inválidos con solo 8 registros. ¿Qué proporción de inválidos hubo en realidad y por qué no es 0,10?',
      'Distinguir el valor solicitado, el aceptado y el efectivo de un parámetro de proporción sobre una población pequeña.',
      'Un colega afirma que su experimento tuvo exactamente 10 % de inválidos porque así lo configuró.',
      'Ponga registros = 8 y proporción de inválidos = 0,1, registre una hipótesis, ejecute y lea la tabla «Solicitado, aceptado y efectivo».',
      'Hubo 1 registro inválido de 8, es decir 12,5 %. El valor solicitado y el aceptado son 0,10, pero el efectivo se mide sobre lo entregado: una proporción se redondea a un número entero de registros.',
      'Lo configurado es una intención; lo que cuenta para interpretar un resultado es lo que de verdad se entregó, que se mide y se muestra aparte.',
      ['Creer que lo configurado es lo que ocurrió.', 'Creer que el sistema alteró la proporción para favorecer un resultado.'],
      ['lab:params', 'lab:data'], REVEALS),
    q('q16-2', 16, 'Con los mismos datos, la política reject-affected publica un total y block-all no publica ninguno. ¿Qué explica la diferencia y qué ocurre con las filas válidas?',
      'Interpretar el efecto de una política de promoción sobre los mismos datos usando la comparación de estrategias.',
      'Se debate si es mejor publicar lo que pasa o detener todo cuando un registro incumple una regla bloqueante.',
      'Cargue el preset «Escenario base v1», registre la hipótesis, ejecute y compare «Política de promoción» sobre los mismos datos.',
      'Con reject-affected se excluyen solo los registros afectados y las filas válidas avanzan y se publican. Con block-all una regla bloqueante incumplida detiene todo el conjunto: no se promueve ni se publica nada y el total no está disponible (no es 0).',
      'La política decide la unidad de decisión (el registro o el conjunto): publicar menos con certeza o no publicar nada, según el costo de un dato incorrecto frente a uno ausente.',
      ['Creer que block-all publica un total de 0.', 'Creer que reject-affected publica también los registros inválidos.'],
      ['lab:params', 'lab:data'], REVEALS),
    q('q16-3', 16, 'Su hipótesis predijo el total publicado, pero la referencia independiente y el motor coinciden entre sí y difieren de usted. ¿Qué conclusión es razonable?',
      'Usar una referencia independiente para distinguir un error de la predicción de un error del motor.',
      'Dos implementaciones distintas calculan la misma cifra; la persona que experimenta cree que ambas se equivocan.',
      'Ejecute un experimento con defectos (preset «Datos con defectos»), compare la hipótesis y lea la línea de la referencia independiente.',
      'Que probablemente la predicción omitió una regla (duplicados, referencias o publicación incompleta): dos cálculos independientes que coinciden son evidencia fuerte de que la cifra es correcta para esos parámetros.',
      'La coincidencia de dos implementaciones independientes reduce la probabilidad de un error común; la hipótesis es la que debe revisarse, rastreando qué paso (capa) quitó filas.',
      ['Creer que si el resultado difiere de la hipótesis el motor tiene un error.', 'Creer que la referencia es una copia del motor.'],
      ['lab:params', 'lab:data'], REVEALS),
  ],
};
