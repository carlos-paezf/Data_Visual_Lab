import { ALL_CONCLUSIONS, q, type ChapterModule } from './common';

export const ch02: ChapterModule = {
  chapter: {
    id: 2, title: 'Fuentes e ingestión', status: 'available', node: 'ingest', segment: ['ingest'],
    objective: 'Distinguir ingerir de validar: identificar el evento de ingestión (Ingestion Event) de cada registro y comprobar que la ingestión no rechaza datos sucios.',
    guide: '¿Qué hace la ingestión con un importe negativo o una fecha que no existe?',
    intro: 'Cinco fuentes heterogéneas entregan lotes mediante eventos de ingestión con identificador (EV-…). El contrato ingest→bronze solo exige que la carga útil traiga los campos del esquema: el contenido no se interpreta. Las recepciones, también las repetidas, quedan en el registro de recepciones (Receipt Log).',
    notes: [
      'Señale que R05 (importe «-5.000») y R06 (fecha «31/11/2026») se ingieren sin objeción.',
      'Contraste con el capítulo 4: la validación ocurre después, en Silver.',
      'Pregunte qué identifica a un evento y por qué esa clave sirve para la idempotencia (capítulo 9).',
    ],
  },
  questions: [
  q('q2-1', 2, '¿Qué diferencia existe entre ingerir y validar?',
    'Distinguir la ingestión (recibir y persistir con procedencia) de la validación (comprobar reglas) con ejemplos de la ejecución.',
    'R05 llega con importe «-5.000» y R06 con fecha «31/11/2026». Observe qué hace la ingestión con ellos.',
    'Avance por los eventos EV-0001 a EV-0005 y abra el registro R05 en el inspector.',
    'Ingerir es recibir lo que llega y persistirlo tal cual con su procedencia (fuente, lote, evento); no interpreta los valores. Validar es comprobar reglas de calidad y contratos de negocio, y ocurre después, en Silver. Por eso R05 y R06 se ingieren sin objeción y se rechazan más tarde.',
    'Separar las dos responsabilidades evita perder evidencia: si la ingestión rechazara datos «sucios», no habría nada que auditar ni reprocesar cuando cambien las reglas.',
    ['Creer que la ingestión limpia los datos.', 'Creer que un dato defectuoso no debe entrar al lago.'],
    ['diagram:fichas', 'narrative:input', 'narrative:values', 'record:original'], [...ALL_CONCLUSIONS]),
  q('q2-2', 2, '¿Qué identifica a un evento de ingestión y para qué sirve ese identificador?',
    'Identificar la clave de un evento (EV-…) y relacionarla con la procedencia y con la idempotencia.',
    'La ejecución recibe seis eventos: cinco de ventas y uno con el catálogo de clientes.',
    'Avance evento por evento y lea el identificador, la fuente, el lote y los registros de cada entrada.',
    'Lo identifica su eventId (EV-0001, EV-0002…). Sirve como clave de procedencia (de qué entrega viene cada fila de Bronze) y como clave de idempotencia: un evento ya persistido que se reentrega no se vuelve a escribir y solo queda anotado en el registro de recepciones.',
    'El identificador de evento es la unidad con la que el sistema distingue «una entrega nueva» de «la misma entrega otra vez».',
    ['Creer que el identificador del registro (R01) es el del evento.', 'Creer que reentregar un evento duplica los datos en Bronze.'],
    ['narrative:input', 'diagram:fichas', 'narrative:values'], [...ALL_CONCLUSIONS]),

  ],
};
