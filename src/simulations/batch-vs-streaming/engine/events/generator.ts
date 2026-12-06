import type { Channel, GenParams, Incident, SimConfig, SimEvent } from '../types';

/** PRNG determinístico (mulberry32): misma semilla, misma secuencia. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHANNELS: Channel[] = ['web', 'app', 'marketplace', 'call-center'];
const pad = (n: number, w = 2) => String(n).padStart(w, '0');

function generated(gen: GenParams, startIndex: number): SimEvent[] {
  const rnd = mulberry32(gen.seed);
  const out: SimEvent[] = [];
  let n = startIndex;
  const width = 3;
  for (const seg of gen.segments) {
    if (seg.rate <= 0) continue;
    const gap = 1000 / seg.rate;
    for (let t = seg.from + gap; t <= seg.to + 1e-6; t += gap) {
      // Las llamadas al PRNG ocurren siempre en el mismo orden: reproducibilidad.
      const jitter = (rnd() - 0.5) * 0.4 * gap;
      const amount = (4 + Math.floor(rnd() * 37)) * 5000;
      const channel = CHANNELS[Math.floor(rnd() * CHANNELS.length)];
      const rErr = rnd(), rKind = rnd(), rDup = rnd(), rDupGap = rnd(), rDelay = rnd(), rDelayAmt = rnd();
      const arrival = Math.max(1, Math.round(t + jitter));
      const id = `E${pad(++n, width)}`;
      const ev: SimEvent = {
        id, txId: id, seq: 0, eventTime: arrival, arrival, value: amount, channel, kind: 'purchase', flags: {},
      };
      if (rErr < gen.errorProb) {
        if (rKind < 0.5) { ev.value = null; ev.flags.invalid = true; }
        else { ev.value = -amount; ev.flags.outOfDomain = true; }
      }
      if (rDelay < gen.delayProb && gen.maxDelay > 0) {
        const d = Math.round(rDelayAmt * gen.maxDelay);
        ev.eventTime = Math.max(0, arrival - d);
        if (d > 0) ev.flags.outOfOrder = true;
      }
      out.push(ev);
      if (rDup < gen.dupProb) {
        const at = arrival + 50 + Math.round(rDupGap * 750);
        out.push({ ...ev, id: `${id}d`, arrival: at, flags: { ...ev.flags, duplicate: true } });
      }
    }
  }
  return out;
}

/** Eventos adicionales producidos por incidentes de datos inyectados por el docente. */
function injected(base: SimEvent[], incidents: Incident[]): SimEvent[] {
  const out: SimEvent[] = [];
  let n = 0;
  const mk = (at: number, p: Partial<SimEvent>): SimEvent => {
    const id = `X${pad(++n)}`;
    return {
      id, txId: id, seq: 0, eventTime: at, arrival: at, value: 60000, channel: 'web',
      kind: 'purchase', flags: { injected: true }, ...p,
    };
  };
  for (const inc of incidents) {
    const at = inc.at;
    switch (inc.type) {
      case 'duplicate': {
        const prev = [...base].filter((e) => e.arrival <= at && !e.flags.duplicate).pop();
        // Sin un evento previo no hay nada que duplicar: el incidente no genera copia.
        if (prev) {
          out.push(mk(at, {
            txId: prev.txId, value: prev.value, channel: prev.channel, eventTime: prev.eventTime,
            flags: { injected: true, duplicate: true },
          }));
        }
        break;
      }
      case 'invalid': out.push(mk(at, { value: null, flags: { injected: true, invalid: true } })); break;
      case 'domain': out.push(mk(at, { value: -60000, flags: { injected: true, outOfDomain: true } })); break;
      case 'late': out.push(mk(at, { eventTime: Math.max(0, at - 6000), flags: { injected: true, late: true } })); break;
      case 'out_of_order': out.push(mk(at, { eventTime: Math.max(0, at - 1500), flags: { injected: true, outOfOrder: true } })); break;
      case 'saturation':
        for (let i = 0; i < 8; i++) out.push(mk(at + i * 20, { value: 20000 + i * 5000 }));
        break;
      default: break;
    }
  }
  return out;
}

/**
 * Construye la secuencia compartida por todas las arquitecturas.
 * Orden total: tiempo de llegada y, en empates, orden de definición.
 */
export function buildEvents(cfg: SimConfig): SimEvent[] {
  const explicit: SimEvent[] = cfg.events.map((e) => ({
    ...e, txId: e.id, seq: 0, kind: 'purchase', flags: e.eventTime < e.arrival ? { outOfOrder: true } : {},
  }));
  const base = [...explicit, ...(cfg.gen ? generated(cfg.gen, explicit.length) : [])];
  const all = [...base, ...injected(base, cfg.incidents)];
  const order = new Map(all.map((e, i) => [e.id, i]));
  all.sort((a, b) => a.arrival - b.arrival || (order.get(a.id) as number) - (order.get(b.id) as number));
  all.forEach((e, i) => { e.seq = i; });
  return all;
}
