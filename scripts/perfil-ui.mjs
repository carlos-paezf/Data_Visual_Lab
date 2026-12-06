// Perfil de CPU del hilo principal (requiere `npm run dev`). Uso: node scripts/perfil-ui.mjs [eventos]
import { chromium } from '@playwright/test';
const n = Number(process.argv[2] ?? 10000);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.goto((process.env.BENCH_URL ?? 'http://localhost:5173/') + '#/sim/batch-vs-streaming');
await page.waitForFunction(() => Boolean(window.__dvl));
await page.evaluate(() => { const s = window.__dvl.getState(); s.setChapter(13); s.set({ showMetrics: true, showCode: true, guided: false }); });
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable');
await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start');
await page.evaluate(async (n) => {
  const store = window.__dvl;
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const cfg = structuredClone(store.getState().config);
  cfg.gen = { segments: [{ from: 0, to: (n / 50) * 1000, rate: 50 }], seed: 42, errorProb: 0.05, dupProb: 0, delayProb: 0, maxDelay: 0 };
  cfg.duration = (n / 50) * 1000 + 14000;
  cfg.stream = { ...cfg.stream, serviceTime: 100, consumers: 8, partitions: 8 };
  cfg.incidents = [];
  store.getState().loadCustom(cfg); await frame();
  store.getState().seekTime(store.getState().trace.endTime * 0.4); await frame();
  store.getState().inject('capacity'); await frame();
}, n);
const { profile } = await cdp.send('Profiler.stop');
const self = new Map();
const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((x) => [x.id, x]));
profile.samples.forEach((id, i) => {
  const f = byId.get(id).callFrame;
  const key = `${f.functionName || '(anónima)'} ${f.url.split('/').slice(-2).join('/').split('?')[0]}:${f.lineNumber + 1}`;
  self.set(key, (self.get(key) ?? 0) + dt[i] / 1000);
});
const total = [...self.values()].reduce((a, b) => a + b, 0);
console.log('total ms', Math.round(total));
for (const [k, v] of [...self.entries()].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(String(Math.round(v)).padStart(6), k);
await browser.close();
