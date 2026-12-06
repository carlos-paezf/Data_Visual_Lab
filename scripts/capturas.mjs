// Genera capturas reales de la interfaz en docs/capturas (requiere `npm run dev` activo).
// Uso: node scripts/capturas.mjs [url]
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const url = (process.argv[2] ?? 'http://localhost:5173/') + '#/sim/batch-vs-streaming';
const out = new URL('../docs/capturas/', import.meta.url);
mkdirSync(out, { recursive: true });

const shots = [
  ['01-introduccion', (s) => { s.setChapter(1); }],
  ['02-llegada-e01', (s) => { s.setChapter(2); s.seekTime(1300); }],
  ['03-acumulacion', (s) => { s.setChapter(3); s.seekTime(4600); }],
  ['04-primer-lote', (s) => { s.setChapter(4); s.seekTime(5450); s.set({ node: { lane: 'batch', id: 'proc' } }); }],
  ['05-segundo-ciclo', (s) => { s.setChapter(5); s.seekTime(12000); }],
  ['06-latencia-throughput', (s) => { s.setChapter(6); s.seekTime(12000); }],
  ['06b-carga-sostenida', (s) => { s.setChapter(6, { variant: 'load' }); s.seekTime(12000); s.set({ chart: 'latency' }); }],
  ['07-microbatch', (s) => { s.setChapter(7); s.seekTime(4300); }],
  ['08-presion', (s) => { s.setChapter(8); s.seekTime(19000); }],
  ['08b-backpressure', (s) => { s.setChapter(8, { variant: 'bounded' }); s.seekTime(16000); }],
  ['09-ventanas', (s) => { s.setChapter(9); s.seekTime(9500); }],
  ['10-event-time', (s) => { s.setChapter(10); s.seekTime(9000); }],
  ['11-tolerancia-fallos', (s) => { s.setChapter(11); s.seekTime(5200); }],
  ['11b-duplicado-final', (s) => { s.setChapter(11); s.seekTime(14000); }],
  ['12-casos', (s) => { s.setChapter(12); s.toggleCase('c1'); s.toggleCase('c3'); }],
  ['13-laboratorio-docente', (s) => { s.setChapter(13); s.seekTime(9000); s.setMode('lab'); s.set({ teacher: true, teacherTab: 'params' }); }],
  ['14-inspector', (s) => { s.setMode('exploration'); s.set({ teacher: false }); s.setChapter(5); s.seekTime(8000); s.set({ selected: 'E02' }); }],
  ['15-pregunta', (s) => { s.set({ selected: null }); s.setChapter(3); s.seekTime(4900); s.showQuestion('q3'); s.reveal(); }],
  ['16-incidente-docente', (s) => { s.showQuestion(null); s.setChapter(5); s.seekTime(6200); s.setMode('lab'); s.set({ teacher: true, teacherTab: 'incidents', depth: 3 }); s.inject('sink_down'); s.seekTime(7800); }],
];

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url);
await page.waitForFunction(() => Boolean(window.__dvl));
const only = process.argv[3];
for (const [name, act] of shots) {
  if (only && !name.startsWith(only)) continue;
  await page.evaluate(`(${act.toString()})(window.__dvl.getState())`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: fileURLToPath(new URL(`${name}.png`, out)) });
  console.log('captura', name);
}
await browser.close();
if (errors.length) { console.error('Errores de consola:', errors); process.exit(1); }
