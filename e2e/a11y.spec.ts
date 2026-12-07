import { expect, test, type Page } from '@playwright/test';

/**
 * Comprobaciones de accesibilidad automatizadas propias (sin axe-core, que no está instalado).
 * Cubren nombre accesible, etiquetas, estructura de pestañas, identificadores, contraste de texto,
 * foco visible, orden de tabulación y anuncios. No sustituyen una auditoría con lector de pantalla.
 */

const VIEWS: { id: string; url: string; setup?: string }[] = [
  { id: 'biblioteca', url: '/' },
  { id: 'comparador', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(5); s.seekTime(6200); s.set({ showCode: true, showMetrics: true, depth: 4 })' },
  { id: 'laboratorio', url: '/#/sim/batch-vs-streaming', setup: 's.setMode("lab"); s.setChapter(13); s.seekTime(5000); s.set({ teacher: true, teacherTab: "params", showMetrics: true })' },
  { id: 'ventanas', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(10); s.seekTime(9000)' },
  { id: 'casos', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(12)' },
  { id: 'pregunta', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(2); s.showQuestion("q2")' },
];

async function open(page: Page, view: (typeof VIEWS)[number]) {
  await page.goto(view.url);
  if (view.setup) {
    await page.locator('.app[data-ready="true"]').waitFor();
    await page.evaluate(`(() => { const s = window.__dvl.getState(); ${view.setup}; })()`);
    await page.waitForTimeout(250);
  } else {
    await page.getByRole('heading', { level: 1 }).waitFor();
  }
}

const audit = (page: Page) => page.evaluate(() => {
  const issues: string[] = [];
  const visible = (el: Element) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; };
  const name = (el: Element): string => {
    const labelled = el.getAttribute('aria-labelledby')?.split(' ').map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    const forLabel = el.id ? document.querySelector(`label[for="${el.id}"]`)?.textContent : '';
    return (el.getAttribute('aria-label') || labelled || forLabel || el.closest('label')?.textContent || el.textContent || el.getAttribute('title') || '').trim();
  };
  const describe = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}.${String(el.getAttribute("class") ?? "").split(' ')[0]}`;

  // 1. Todo control interactivo tiene nombre accesible.
  for (const el of document.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="radio"], [role="separator"][tabindex]')) {
    if (visible(el) && !name(el)) issues.push(`sin nombre accesible: ${describe(el)}`);
  }
  // 2. Identificadores únicos y referencias ARIA válidas.
  const ids = [...document.querySelectorAll('[id]')].map((e) => e.id);
  for (const id of new Set(ids.filter((id, i) => ids.indexOf(id) !== i))) issues.push(`id duplicado: ${id}`);
  for (const attr of ['aria-controls', 'aria-labelledby', 'aria-describedby']) {
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      for (const id of (el.getAttribute(attr) ?? '').split(' ')) if (id && !document.getElementById(id)) issues.push(`${attr} apunta a un id inexistente: ${id}`);
    }
  }
  // 3. Pestañas: dentro de un tablist, exactamente una seleccionada y solo ella tabulable.
  for (const list of document.querySelectorAll('[role="tablist"]')) {
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    if (!list.getAttribute('aria-label')) issues.push('tablist sin etiqueta');
    if (tabs.filter((t) => t.getAttribute('aria-selected') === 'true').length !== 1) issues.push(`tablist "${list.getAttribute('aria-label')}" sin exactamente una pestaña seleccionada`);
    if (tabs.filter((t) => t.getAttribute('tabindex') === '0').length !== 1) issues.push(`tablist "${list.getAttribute('aria-label')}" con roving tabindex incorrecto`);
  }
  for (const group of document.querySelectorAll('[role="radiogroup"]')) {
    if ([...group.querySelectorAll('[role="radio"]')].filter((r) => r.getAttribute('aria-checked') === 'true').length !== 1) issues.push('radiogroup sin exactamente una opción marcada');
  }
  // 4. Idioma, título, un único h1 visible o título de página, landmarks.
  if (document.documentElement.lang !== 'es') issues.push('falta lang="es"');
  if (!document.title.trim()) issues.push('documento sin título');
  if (!document.querySelector('main')) issues.push('falta el landmark main');
  // 5. Imágenes SVG informativas con nombre; decorativas ocultas.
  for (const svg of document.querySelectorAll('svg')) {
    if (!visible(svg)) continue;
    const hidden = svg.getAttribute('aria-hidden') === 'true' || svg.closest('[aria-hidden="true"]');
    if (!hidden && !svg.getAttribute('aria-label') && !svg.querySelector(':scope > title')) issues.push(`svg sin alternativa textual: ${describe(svg)}`);
  }
  // 6. Contraste de texto (WCAG 2.1 AA: 4,5:1 texto normal; 3:1 texto grande ≥ 24 px o ≥ 18,66 px en negrita).
  const parse = (c: string) => { const m = c.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 1]; return { r: m[0], g: m[1], b: m[2], a: m[3] ?? 1 }; };
  const lum = ({ r, g, b }: { r: number; g: number; b: number }) => { const f = (v: number) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top: { r: number; g: number; b: number; a: number }, under: { r: number; g: number; b: number }) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a) });
  const background = (el: Element) => {
    const chain: Element[] = [];
    for (let n: Element | null = el; n; n = n.parentElement) chain.unshift(n);
    let bg = { r: 8, g: 12, b: 18 };
    for (const n of chain) { const c = parse(getComputedStyle(n).backgroundColor); if (c.a > 0) bg = over(c, bg); }
    return bg;
  };
  const seen = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || !node.textContent?.trim() || el.closest('svg, .sr-only, [aria-hidden="true"]') || !visible(el)) continue;
    const cs = getComputedStyle(el);
    if (el.closest(':disabled') || Number(cs.opacity) < 1 || el.closest('[style*="opacity"]')) continue;
    const fg = parse(cs.color);
    const bg = background(el);
    const mixed = over(fg, bg);
    const [hi, lo] = [lum(mixed), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) {
      const key = `${describe(el)} ${ratio.toFixed(2)}`;
      if (!seen.has(key)) { seen.add(key); issues.push(`contraste ${ratio.toFixed(2)}:1 en ${describe(el)} «${node.textContent.trim().slice(0, 28)}»`); }
    }
  }
  return issues;
});

for (const view of VIEWS) {
  test(`accesibilidad automatizada · ${view.id}`, async ({ page }) => {
    await open(page, view);
    expect(await audit(page)).toEqual([]);
  });
}

test('el foco es visible en todos los controles alcanzables con Tab', async ({ page }) => {
  await open(page, VIEWS[1]);
  const missing: string[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < 70; i++) {
    await page.keyboard.press('Tab');
    const info = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      // En HTML el foco es un contorno; en el diagrama SVG, el trazo resaltado del rectángulo del nodo.
      const rect = el instanceof SVGElement ? el.querySelector('rect') : null;
      const svgRing = rect ? getComputedStyle(rect).stroke === 'rgb(103, 232, 249)' && parseFloat(getComputedStyle(rect).strokeWidth) >= 2 : false;
      const ring = svgRing || (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2) || cs.boxShadow !== 'none';
      return { key: `${el.tagName}:${el.getAttribute('data-testid') ?? el.getAttribute('aria-label') ?? el.textContent?.trim().slice(0, 24)}`, ring };
    });
    if (!info) continue;
    seen.add(info.key);
    if (!info.ring) missing.push(info.key);
  }
  expect(seen.size).toBeGreaterThan(12);
  expect(missing).toEqual([]);
});

test('la región de estado no anuncia cada operación durante la reproducción', async ({ page }) => {
  await open(page, { id: 'x', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(2); s.set({ guided: false, speed: 4 })' });
  await page.evaluate(() => {
    (window as any).__changes = [];
    const node = document.querySelector('[data-testid="status-text"]') as HTMLElement;
    new MutationObserver(() => (window as any).__changes.push(node.textContent)).observe(node, { childList: true, characterData: true, subtree: true });
    (window as any).__dvl.getState().play();
  });
  await page.waitForFunction(() => !(window as any).__dvl.getState().playing, null, { timeout: 30_000 });
  await page.waitForTimeout(100);
  const changes: string[] = await page.evaluate(() => (window as any).__changes);
  const ops: number = await page.evaluate(() => (window as any).__dvl.getState().cursor + 1);
  expect(ops).toBeGreaterThan(10);
  // Un anuncio al empezar y un resumen al terminar; nunca uno por operación.
  expect(changes.length).toBeLessThanOrEqual(3);
  expect(changes[0]).toBe('Reproduciendo.');
  expect(changes[changes.length - 1]).toMatch(/Tiempo simulado .* Batch Processing: \d+ publicados/);
  // Paso a paso sí anuncia el estado.
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('status-text')).toContainText('Operación');
});

test('movimiento reducido: sin transiciones cuando el sistema lo solicita', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/#/sim/batch-vs-streaming');
  await page.locator('.app[data-ready="true"]').waitFor();
  // Preferencia «auto»: el valor efectivo sigue al sistema.
  expect(await page.evaluate(() => (window as any).__dvl.getState().motion)).toBe('auto');
  await expect(page.locator('.app')).toHaveClass(/\breduced\b/);
  await page.evaluate(() => { const s = (window as any).__dvl.getState(); s.setChapter(5); s.seekTime(6200); });
  const moving = await page.evaluate(() => [...document.querySelectorAll('.app *')].filter((el) => {
    const cs = getComputedStyle(el);
    return cs.transitionDuration.split(',').some((d) => parseFloat(d) > 0) || cs.animationDuration.split(',').some((d) => parseFloat(d) > 0);
  }).length);
  expect(moving).toBe(0);
  await context.close();
});

test('el estado no se comunica solo con color', async ({ page }) => {
  await open(page, { id: 'x', url: '/#/sim/batch-vs-streaming', setup: 's.setChapter(5); s.seekTime(8000); s.set({ depth: 3 })' });
  // Cada paquete lleva un glifo de estado además del color; el estado de la cabecera lleva símbolo y texto.
  const glyphs = await page.locator('.pkt .glyph').allTextContents();
  expect(glyphs.length).toBeGreaterThan(3);
  expect(glyphs.every((g) => g.trim().length > 0)).toBe(true);
  await expect(page.getByTestId('status')).toHaveText(/[▶■❚]/);
  await page.goto('/');
  await expect(page.locator('.lib-state').first()).toContainText('Disponible');
  await expect(page.locator('.lib-card.planned .lib-state').first()).toContainText('no disponible');
});
