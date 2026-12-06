import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { buildEvents } from '../src/simulations/batch-vs-streaming/engine/events/generator';
import { History } from '../src/simulations/batch-vs-streaming/engine/history/history';
import { computeMetrics } from '../src/simulations/batch-vs-streaming/engine/metrics/metrics';
import { runSimulation } from '../src/simulations/batch-vs-streaming/engine/simulate';
import type { SimConfig } from '../src/simulations/batch-vs-streaming/engine/types';
import { labConfig } from '../src/simulations/batch-vs-streaming/scenarios';

/**
 * Benchmark reproducible del motor (sin navegador).
 * Perfil "equilibrado": 8 consumidores de 100 ms (80 ev/s) frente a 50 ev/s: todo se procesa.
 * Perfil "saturado": un consumidor de 500 ms (2 ev/s): la mayoría queda en cola.
 */
const SIZES = [100, 500, 1500, 3000, 10000];
const RATE = 50;

function config(n: number, profile: 'equilibrado' | 'saturado'): SimConfig {
  const c = labConfig();
  const seconds = n / RATE;
  c.gen = { segments: [{ from: 0, to: seconds * 1000, rate: RATE }], seed: 42, errorProb: 0.05, dupProb: 0, delayProb: 0, maxDelay: 0 };
  c.duration = seconds * 1000 + 14000;
  if (profile === 'equilibrado') c.stream = { ...c.stream, serviceTime: 100, consumers: 8, partitions: 8 };
  return c;
}

const ms = (fn: () => void): number => { const t = performance.now(); fn(); return Math.round((performance.now() - t) * 10) / 10; };
const heapMb = () => { (globalThis as { gc?: () => void }).gc?.(); return Math.round(process.memoryUsage().heapUsed / 1048576); };

it('benchmark del motor', () => {
  const rows: Record<string, number | string>[] = [];
  for (const profile of ['equilibrado', 'saturado'] as const) {
    for (const n of SIZES) {
      const cfg = config(n, profile);
      const before = heapMb();
      let events = 0;
      const tGen = ms(() => { events = buildEvents(cfg).length; });
      let trace = runSimulation(cfg);
      const tSim = ms(() => { trace = runSimulation(cfg); });
      const h = new History(trace);
      const tReplay = ms(() => { h.seek(trace.ops.length - 1); });
      const tBack = ms(() => { for (let i = 0; i < 20; i++) h.seek(Math.floor((trace.ops.length * (19 - i)) / 20)); }) / 20;
      const end = h.seek(trace.ops.length - 1);
      const tMetrics = ms(() => { for (let i = 0; i < 20; i++) { computeMetrics(end, trace, 'batch'); computeMetrics(end, trace, 'micro'); computeMetrics(end, trace, 'stream'); } }) / 20;
      const tStep = ms(() => { h.seek(Math.floor(trace.ops.length / 2)); for (let i = 0; i < 200; i++) h.seek(Math.floor(trace.ops.length / 2) + i); }) / 200;
      rows.push({
        perfil: profile, eventos: events, operaciones: trace.ops.length,
        generar_ms: tGen, simular_ms: tSim, reproducir_todo_ms: tReplay, retroceder_ms: Math.round(tBack * 10) / 10,
        paso_ms: Math.round(tStep * 1000) / 1000, metricas_ms: Math.round(tMetrics * 100) / 100, heap_mb: heapMb() - before,
      });
    }
  }
  writeFileSync(`bench-results/${process.env.BENCH_LABEL ?? 'motor'}.json`, JSON.stringify(rows, null, 2));
});
