import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { summarize } from '../src/simulations/change-data-capture/domain/l3-facts';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { saveDocShot } from './helpers';

/**
 * Línea de trabajo L3: capítulos 10 (Ordenamiento), 11 (Checkpoints e idempotencia) y 12 (Atomicidad). Las cifras esperadas salen del
 * motor (`runVariant`, `summarize`); aquí se comprueba que las vistas las muestran, que el candado oculta las respuestas y que la
 * interfaz no desborda ni tiene violaciones de accesibilidad.
 */
const ROUTE = '/#/sim/change-data-capture';
const READY = '.app[data-module="change-data-capture"][data-ready="true"]';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const CHAPTERS = [10, 11, 12] as const;
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]] as const;

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_cdc; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(150);
}
const watchErrors = (page: Page): string[] => {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
};
const pos = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().position');
const max = (page: Page) => page.evaluate<number>('window.__dvl_cdc.playback.getSnapshot().max');
const goto = (chapter: number, variant: string, stage: string, extra = 'p.seek(p.getSnapshot().max)') => `s.setChapter(${chapter}); s.setVariant("${variant}"); s.set({ stage: "${stage}" }); ${extra}`;
const num = (s: string | null) => Number((s ?? '').replace(/[^\d-]/g, '').replace('−', '-'));
const variant = (c: number, id: string) => variantsOf(chapterById(c)).find((v) => v.id === id)!;
const sumOf = (c: number, v: string, strategy: string) => summarize(runVariant(variant(c, v)).strategies.find((s) => s.spec.id === `${v}:${strategy}`)!.run);

test.describe('CDC L3 · capítulo 10, Ordenamiento', () => {
  test('recorrido: la llegada difiere del orden lógico, el destino ciego retrocede y el versionado conserva el valor', async ({ page }, info) => {
    const errors = watchErrors(page);
    await open(page, goto(10, 'reorder', 'order', 'p.seek(0)'));
    await expect(page.getByTestId('view-order')).toBeVisible();
    await expect(page.getByTestId('order-scope')).toBeVisible();
    const total = await max(page);
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(3);
    const at3 = await page.getByTestId('order').innerText();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowLeft');
    expect(await page.getByTestId('order').innerText()).toBe(at3);
    await page.evaluate(`window.__dvl_cdc.playback.seek(${total})`);
    await page.waitForTimeout(150);
    const arrival = (await page.getByTestId('order-arrival').innerText()).split(/\s+/).map(Number);
    const logical = (await page.getByTestId('order-logical').innerText()).split(/\s+/).map(Number);
    expect(arrival).not.toEqual(logical);
    expect([...arrival].sort((a, b) => a - b)).toEqual([...logical].sort((a, b) => a - b));
    const blind = sumOf(10, 'reorder', 'blind');
    const ver = sumOf(10, 'reorder', 'ver');
    expect(num(await page.getByTestId('order-T002-reorder:ver').textContent())).toBe(ver.value.T002);
    expect(num(await page.getByTestId('order-T002-reorder:blind').textContent())).toBe(blind.value.T002);
    expect(num(await page.getByTestId('order-T002-by-arrival').textContent())).toBe(blind.value.T002);
    expect(num(await page.getByTestId('order-T002-by-version').textContent())).toBe(ver.value.T002);
    await expect(page.getByTestId('order-decisions-reorder:ver')).toContainText('descartar: llegó una versión posterior antes');
    await expect(page.getByTestId('chapter-conclusion')).toBeVisible();
    await page.getByTestId('view-recovery').click();
    await expect(page.getByTestId('recovery')).toBeVisible();
    await expect(page.getByTestId('recovery-reorder:ver-steps')).toContainText('Entrega en otro orden');
    await page.getByTestId('view-recon').click();
    await expect(page.getByTestId('recon')).toBeVisible();
    expect(errors, info.project.name).toEqual([]);
  });

  test('las cinco variantes se recorren hasta el final y la conclusión cita cifras del motor', async ({ page }) => {
    await open(page, 's.setChapter(10)');
    for (const v of variantsOf(chapterById(10))) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v.id}")`);
      await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
      await expect(page.getByTestId('chapter-conclusion'), v.id).toBeVisible();
      const text = await page.getByTestId('chapter-conclusion').innerText();
      expect(text).toContain(String(runVariant(v).facts.expectedRows));
      await expect(page.getByTestId('order-targets')).toBeVisible();
    }
  });

  test('marcas updated_at iguales: se ven empatadas y las versiones las distinguen', async ({ page }) => {
    await open(page, goto(10, 'ties', 'order'));
    const rows = page.locator('.cdc-order-table tr[data-key="T008"], .cdc-order-table tr[data-key="T010"]');
    await expect(rows).toHaveCount(2);
    await expect(page.locator('.cdc-order-table')).toContainText('igual a otra transacción');
    await expect(page.getByTestId('order-flags')).toContainText('con la misma marca updated_at');
  });
});

test.describe('CDC L3 · capítulo 11, Checkpoints e idempotencia', () => {
  test('recorrido: el checkpoint prematuro acredita un offset sin efecto y la línea de tiempo cuenta el fallo', async ({ page }, info) => {
    const errors = watchErrors(page);
    await open(page, goto(11, 'before-commit', 'checkpoint'));
    await expect(page.getByTestId('view-checkpoint')).toBeVisible();
    const early = sumOf(11, 'before-commit', 'early');
    const late = sumOf(11, 'before-commit', 'late');
    const id = 'before-commit:early';
    await expect(page.getByTestId(`ckpt-${id}-evidence`)).toContainText(`offset ${early.creditedWithoutEffect.join(', ')}`);
    await expect(page.getByTestId(`ckpt-${id}-evidence`)).toContainText('Checkpoint prematuro');
    expect(num(await page.getByTestId(`ckpt-${id}-offset`).textContent())).toBe(early.checkpointOffset);
    await expect(page.getByTestId('ckpt-before-commit:late-evidence')).toContainText('Todo offset acreditado');
    expect(late.creditedWithoutEffect).toEqual([]);
    await expect(page.locator(`[data-testid="ckpt-${id}"] tr[data-offset="${early.creditedWithoutEffect[0]}"]`)).toContainText('sin efecto en el destino');
    await page.getByTestId('view-recovery').click();
    await expect(page.getByTestId(`recovery-${id}-steps`)).toContainText('Fallo');
    await expect(page.getByTestId(`recovery-${id}-steps`)).toContainText('Confirmación');
    expect(errors, info.project.name).toEqual([]);
  });

  test('fallo tras persistir: append aplica el cambio dos veces y la versionada no', async ({ page }) => {
    await open(page, goto(11, 'after-persist', 'checkpoint'));
    const a = sumOf(11, 'after-persist', 'append');
    const v = sumOf(11, 'after-persist', 'ver');
    const s = sumOf(11, 'after-persist', 'same');
    expect(num(await page.getByTestId('ckpt-after-persist:append-repeated').textContent())).toBe(a.repeatedEffects);
    expect(num(await page.getByTestId('ckpt-after-persist:ver-repeated').textContent())).toBe(v.repeatedEffects);
    expect(num(await page.getByTestId('ckpt-after-persist:same-repeated').textContent())).toBe(s.repeatedEffects);
    expect(a.repeatedEffects).toBeGreaterThan(0);
    await expect(page.getByTestId('ckpt-after-persist:append-facts')).toContainText('restartLsn');
    await expect(page.getByTestId('ckpt-after-persist:append-facts')).toContainText('confirmedCommitLsn');
  });

  test('reinicio del conector: la deduplicación por eventId no reconoce la re-captura', async ({ page }) => {
    await open(page, goto(11, 'restart', 'checkpoint'));
    expect(num(await page.getByTestId('ckpt-restart:event-id-repeated').textContent())).toBe(sumOf(11, 'restart', 'event-id').repeatedEffects);
    expect(num(await page.getByTestId('ckpt-restart:position-repeated').textContent())).toBe(0);
    await page.getByTestId('view-recovery').click();
    await expect(page.getByTestId('recovery-restart:event-id-steps')).toContainText('Reinicio del conector');
    await expect(page.getByTestId('recovery-restart:event-id-steps')).toContainText('Re-captura');
  });

  test('la línea de tiempo no adelanta lo que todavía no ocurrió', async ({ page }) => {
    await open(page, goto(11, 'after-persist', 'recovery', 'p.seek(1)'));
    await expect(page.getByTestId('recovery-after-persist:ver-empty')).toBeVisible();
    await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
    await expect(page.getByTestId('recovery-after-persist:ver-steps')).toContainText('Reentrega');
  });

  test('el panel de código ofrece los listados de L3 con el aviso de que son ilustrativos', async ({ page }) => {
    await open(page, `${goto(11, 'after-persist', 'checkpoint')}; s.set({ sideTab: "code", codeKind: "l3-tx" })`);
    await expect(page.locator('.code-pane')).toContainText('Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium');
    await expect(page.locator('.code-pane')).toContainText('checkpoint.persistir');
    await page.evaluate('window.__dvl_cdc.store.getState().set({ codeKind: "l3-upsert" })');
    await expect(page.locator('.code-pane')).toContainText('ON CONFLICT (txn) DO UPDATE');
  });
});

test.describe('CDC L3 · capítulo 12, Atomicidad', () => {
  test('recorrido: con un commit por evento C104 queda a medias y con atomic no', async ({ page }, info) => {
    const errors = watchErrors(page);
    await open(page, goto(12, 'crash-between', 'boundary', 'p.seek(0)'));
    await expect(page.getByTestId('view-boundary')).toBeVisible();
    const v = variant(12, 'crash-between');
    const run = runVariant(v).primary.run;
    const crash = run.operations.find((o) => o.actor === 'consumer' && o.kind === 'crash')!;
    await page.evaluate(`window.__dvl_cdc.playback.seek(${crash.index})`);
    await page.waitForTimeout(150);
    await expect(page.getByTestId('boundary-crash-between:per-event-state')).toContainText('temporalmente inconsistente');
    await expect(page.getByTestId('boundary-crash-between:per-event-state')).toContainText('C104 con 1 de 2 operaciones');
    await expect(page.getByTestId('boundary-crash-between:atomic-state')).toContainText('completa o ausente');
    await expect(page.getByTestId('boundary-crash-between:per-event-tx-C104')).toHaveAttribute('data-status', 'partial');
    expect(num(await page.getByTestId('boundary-crash-between:per-event-T009').textContent())).toBe(0);
    await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
    await page.waitForTimeout(150);
    await expect(page.getByTestId('boundary-crash-between:per-event-state')).toContainText('completa o ausente');
    expect(num(await page.getByTestId('boundary-crash-between:per-event-T009').textContent())).toBe(sumOf(12, 'crash-between', 'per-event').value.T009);
    expect(errors, info.project.name).toEqual([]);
  });

  test('las cuatro variantes se recorren hasta el final con su conclusión', async ({ page }) => {
    await open(page, 's.setChapter(12)');
    for (const v of variantsOf(chapterById(12))) {
      await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v.id}")`);
      await page.evaluate('window.__dvl_cdc.playback.seek(window.__dvl_cdc.playback.getSnapshot().max)');
      await expect(page.getByTestId('chapter-conclusion'), v.id).toBeVisible();
      await expect(page.getByTestId('boundary')).toBeVisible();
    }
  });
});

test.describe('CDC L3 · candado de evaluación', () => {
  for (const chapter of CHAPTERS) {
    test(`capítulo ${chapter}: bajo el candado no aparece la respuesta ni la conclusión en ninguna vista y variante`, async ({ page }) => {
      await open(page, `m.setMode("evaluation", "clave"); s.setChapter(${chapter})`);
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'evaluation');
      const leaks = questionsOf(chapter).flatMap((q) => q.leaks);
      expect(leaks.length).toBeGreaterThan(0);
      for (const v of variantsOf(chapterById(chapter))) {
        for (const stage of stagesOf(chapterById(chapter))) {
          await page.evaluate(`(() => { const { store, playback: p } = window.__dvl_cdc; const s = store.getState(); s.setVariant("${v.id}"); s.set({ stage: "${stage}" }); p.seek(p.getSnapshot().max); })()`);
          await page.waitForTimeout(60);
          await expect(page.getByTestId('chapter-conclusion')).toHaveCount(0);
          const text = await page.locator('.stage-col').innerText();
          for (const leak of leaks) expect(text, `${v.id}/${stage}: «${leak}»`).not.toContain(leak);
        }
      }
    });
  }

  test('sin el candado, las respuestas sí se muestran en las vistas', async ({ page }) => {
    await open(page, goto(12, 'crash-between', 'boundary'));
    expect(await page.locator('.stage-col').innerText()).toContain('parcial:');
    await open(page, goto(10, 'reorder', 'order'));
    expect(await page.locator('.stage-col').innerText()).toContain('la llegada difiere de la versión');
  });
});

test.describe('CDC L3 · accesibilidad (axe a 1280×720)', () => {
  const cases: Array<[string, string]> = [];
  for (const c of CHAPTERS) {
    for (const v of variantsOf(chapterById(c))) for (const stage of stagesOf(chapterById(c))) cases.push([`capítulo ${c}, ${v.id}, vista ${stage}, final`, goto(c, v.id, stage)]);
    for (const stage of stagesOf(chapterById(c))) cases.push([`capítulo ${c}, vista ${stage}, evaluación`, `m.setMode("evaluation", "clave"); ${goto(c, variantsOf(chapterById(c))[1].id, stage)}`]);
  }
  cases.push(['capítulo 11, código l3-upsert', `${goto(11, 'after-persist', 'checkpoint')}; s.set({ sideTab: "code", codeKind: "l3-upsert" })`]);
  for (const [id, setup] of cases) {
    test(`axe 1280×720 · ${id}`, async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, setup);
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
      expect(summary).toEqual([]);
    });
  }
});

const SHOTS: ReadonlyArray<{ name: string; chapter: number; variant: string; stage: string; at?: 'end' | 'crash' }> = [
  { name: 'cap10-ordenamiento', chapter: 10, variant: 'reorder', stage: 'order' },
  { name: 'cap10-recuperacion', chapter: 10, variant: 'duplicate', stage: 'recovery' },
  { name: 'cap11-checkpoint', chapter: 11, variant: 'before-commit', stage: 'checkpoint' },
  { name: 'cap11-recuperacion', chapter: 11, variant: 'after-persist', stage: 'recovery' },
  { name: 'cap12-limite-transaccional', chapter: 12, variant: 'crash-between', stage: 'boundary', at: 'crash' },
];

test.describe('CDC L3 · cinco resoluciones sin desbordes ni solapes y capturas', () => {
  for (const [width, height] of SIZES) {
    test.describe(`${width}×${height}`, () => {
      test.use({ viewport: { width, height } });
      for (const chapter of CHAPTERS) {
        test(`capítulo ${chapter}: cada vista cabe en el ancho y la narrativa no se superpone`, async ({ page, browserName }) => {
          await open(page, `s.setChapter(${chapter})`);
          for (const v of variantsOf(chapterById(chapter))) {
            await page.evaluate(`window.__dvl_cdc.store.getState().setVariant("${v.id}")`);
            for (const stage of stagesOf(chapterById(chapter))) {
              await page.evaluate(`(() => { const { store, playback: p } = window.__dvl_cdc; store.getState().set({ stage: "${stage}" }); p.seek(p.getSnapshot().max); })()`);
              await page.waitForTimeout(60);
              const g = await page.evaluate(() => {
                const root = document.documentElement;
                const rects = ['.app-header', '.stage-col', '.controls'].map((sel) => document.querySelector(sel)?.getBoundingClientRect().toJSON() ?? null);
                const wide = Array.from(document.querySelectorAll('.cdc-view-body, .cdc-narr, .cdc-compare, .cdc-order, .cdc-scope')).filter((el) => el.getBoundingClientRect().right > innerWidth + 1 || el.getBoundingClientRect().left < -1).map((el) => el.className);
                return { sw: root.scrollWidth, cw: root.clientWidth, rects, wide };
              });
              expect(g.sw, `${v.id}/${stage}: sin desborde horizontal`).toBeLessThanOrEqual(g.cw);
              expect(g.wide, `${v.id}/${stage}`).toEqual([]);
              const [head, stageBox, controls] = g.rects;
              if (head && stageBox) expect(head.bottom).toBeLessThanOrEqual(stageBox.top + 1);
              if (stageBox && controls) expect(stageBox.bottom).toBeLessThanOrEqual(controls.top + 1);
            }
          }
          if (browserName === 'chromium' && [1280, 1920].includes(width)) {
            for (const s of SHOTS.filter((x) => x.chapter === chapter)) {
              const v = variant(s.chapter, s.variant);
              const run = runVariant(v).primary.run;
              const at = s.at === 'crash' ? run.operations.find((o) => o.actor === 'consumer' && o.kind === 'crash')!.index : run.operations.length;
              await open(page, goto(s.chapter, s.variant, s.stage, `p.seek(${at})`));
              await saveDocShot(page, browserName, `docs/capturas/change-data-capture/${s.name}-${width}x${height}.png`);
            }
          }
        });
      }
    });
  }
});
