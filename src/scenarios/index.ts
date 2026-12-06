import type { SimConfig } from '../engine/types';

type Explicit = SimConfig['events'];

const ev = (n: number, arrival: number, value: number, eventTime = arrival, channel: Explicit[number]['channel'] = 'web'): Explicit[number] => ({
  id: `E${String(n).padStart(2, '0')}`, arrival, eventTime, value, channel,
});

/** Escenario introductorio determinístico (E01–E06, total $400.000). */
export const INTRO_EVENTS: Explicit = [
  ev(1, 1000, 100000, 1000, 'web'),
  ev(2, 2000, 50000, 2000, 'app'),
  ev(3, 4000, 75000, 4000, 'marketplace'),
  ev(4, 6000, 40000, 6000, 'web'),
  ev(5, 7000, 80000, 7000, 'call-center'),
  ev(6, 9000, 55000, 9000, 'app'),
];

/** Configuración base: Batch cada 5 s; Streaming con 0,5 s de servicio por evento. */
export function introConfig(): SimConfig {
  return {
    name: 'Escenario introductorio',
    duration: 12000,
    events: INTRO_EVENTS,
    gen: null,
    batch: { interval: 5000, maxSize: 1000, startup: 200, perRecord: 150, commit: 150 },
    micro: { enabled: false, interval: 1000, maxSize: 1000, startup: 50, perRecord: 100, commit: 50 },
    stream: { serviceTime: 500, consumers: 1, partitions: 1, bufferCapacity: 0, overflow: 'block', delivery: 'at-least-once' },
    dedup: true,
    sinkIdempotent: false,
    retryBackoff: 500,
    windows: {
      enabled: false, type: 'tumbling', size: 3000, slide: 1500, gap: 2000,
      timeMode: 'event', watermarkDelay: 0, allowedLateness: 0, latePolicy: 'drop',
    },
    incidents: [],
  };
}

export function microConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Batch, Microbatch y Streaming';
  c.micro.enabled = true;
  // Llegadas desfasadas respecto del disparo de 1 s: así se observa la espera hasta el próximo microlote.
  const at = [1300, 2400, 4100, 6300, 7600, 9200];
  c.events = INTRO_EVENTS.map((e, i) => ({ ...e, arrival: at[i], eventTime: at[i] }));
  return c;
}

/** Carga sostenida de 4 eventos/s frente a un consumidor de 2 eventos/s. */
export function loadConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Carga sostenida';
  c.events = [];
  c.duration = 22000;
  c.gen = { segments: [{ from: 0, to: 10000, rate: 4 }], seed: 7, errorProb: 0, dupProb: 0, delayProb: 0, maxDelay: 0 };
  return c;
}

/** Tasa creciente: 1 → 2 → 4 eventos/s con capacidad de 2 eventos/s. */
export function pressureConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Arquitecturas bajo presión';
  c.events = [];
  c.duration = 30000;
  c.gen = {
    segments: [{ from: 0, to: 6000, rate: 1 }, { from: 6000, to: 12000, rate: 2 }, { from: 12000, to: 20000, rate: 4 }],
    seed: 11, errorProb: 0, dupProb: 0, delayProb: 0, maxDelay: 0,
  };
  return c;
}

export function windowsConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Ventanas temporales';
  c.duration = 16000;
  c.events = [
    ev(1, 1000, 100000), ev(2, 2000, 50000), ev(3, 2500, 75000), ev(4, 4000, 40000), ev(5, 5000, 80000),
    ev(6, 7000, 55000), ev(7, 7500, 30000), ev(8, 8000, 60000), ev(9, 11000, 45000), ev(10, 12000, 90000),
  ];
  c.windows.enabled = true;
  return c;
}

/** E04 llega fuera de orden; E08 llega tarde (ocurrió en t=2,5 s, llega en t=9 s). */
export function eventTimeConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Event Time vs. Processing Time';
  c.duration = 16000;
  c.events = [
    ev(1, 1000, 100000), ev(2, 2000, 50000), ev(3, 3000, 75000), ev(5, 5000, 80000),
    ev(4, 6000, 40000, 4000), ev(6, 7000, 55000), ev(7, 8000, 30000),
    ev(8, 9000, 60000, 2500), ev(9, 10000, 45000), ev(10, 12000, 90000),
  ];
  c.windows = { ...c.windows, enabled: true, watermarkDelay: 1000, allowedLateness: 5000, latePolicy: 'update' };
  return c;
}

/** El procesador se interrumpe mientras E03 está en curso en Streaming. */
export function faultConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Tolerancia a fallos';
  c.duration = 14000;
  c.incidents = [{ type: 'outage', at: 4450, duration: 2000 }];
  return c;
}

export function labConfig(): SimConfig {
  const c = introConfig();
  c.name = 'Laboratorio experimental';
  c.events = [];
  c.duration = 20000;
  c.micro.enabled = true;
  c.gen = { segments: [{ from: 0, to: 12000, rate: 3 }], seed: 42, errorProb: 0.05, dupProb: 0.05, delayProb: 0, maxDelay: 2000 };
  return c;
}
