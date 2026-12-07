import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { AVAILABLE_CHAPTERS, stagesOf, variantsOf } from '../src/simulations/integration-vs-federation/content/chapters';
import { aggregationNote, delegableNote, joinsNote, physicalNote, predicateNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import { aggregateRows, joinCaseInfos, joinFor, JOIN_STRATEGIES, labFor, schemaRows, transferRows } from '../src/simulations/integration-vs-federation/state/explore';
import { totalsOf } from '../src/simulations/integration-vs-federation/domain/summary';
import { EQUIVALENCE_FAIL, EQUIVALENCE_OK, LATENCY_NOTE, PHASE_CAPTION, pedagogyOf } from '../src/simulations/integration-vs-federation/content/explain';
import { fmt } from '../src/simulations/integration-vs-federation/content/format';
import { concealedKeys, QUESTIONS } from '../src/simulations/integration-vs-federation/content/questions';
import { saveShot } from './helpers';
import { joinDifference, runFor } from '../src/simulations/integration-vs-federation/state/scenario';

/**
 * Simulador «Integración frente a federación» (capítulos 1, 3 y 4). Las cifras esperadas salen del motor
 * (`runFor`), no están escritas a mano, salvo las del enunciado (6 / 400.000 y 5 / 320.000), que se fijan aquí
 * a propósito para que un cambio del dominio no las mueva en silencio.
 */

const ROUTE = '/#/sim/integration-vs-federation';
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const SIZES = [[1920, 1080], [1280, 720]] as const;
const READY = '.app[data-module="integration-vs-federation"][data-ready="true"]';

async function open(page: Page, setup = ''): Promise<void> {
  await page.goto(ROUTE);
  await page.locator(READY).waitFor();
  await run(page, setup);
}
/** Ejecuta código contra el gancho de pruebas (`store`, `playback` y `modes`) y deja que React pinte. */
async function run(page: Page, setup: string): Promise<void> {
  if (setup) await page.evaluate(`(() => { const { store, playback: p, modes: m } = window.__dvl_ivf; const s = store.getState(); ${setup}; })()`);
  await page.waitForTimeout(120);
}
const pos = (page: Page) => page.evaluate<number>(`window.__dvl_ivf.playback.getSnapshot().position`);
const max = (page: Page) => page.evaluate<number>(`window.__dvl_ivf.playback.getSnapshot().max`);

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

/** Todo lo que el DOM expone: texto (visible u oculto), `sr-only`, `title`, `aria-label` y `data-*`. */
async function corpus(page: Page): Promise<string> {
  const text = await page.evaluate(() => {
    const out: string[] = [document.body.textContent ?? ''];
    for (const el of document.querySelectorAll('*')) {
      out.push(el.getAttribute('title') ?? '', el.getAttribute('aria-label') ?? '');
      for (const a of el.getAttributeNames()) if (a.startsWith('data-')) out.push(`${a}=${el.getAttribute(a)}`);
    }
    return out.join(' | ');
  });
  return text.replace(/\s+/g, ' ');
}
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

test.describe('Integración frente a federación', () => {
  test('el simulador monta con el capítulo 1, el plan sin ejecutar y la biblioteca lo ofrece como disponible', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await expect(page.getByRole('link', { name: /Integración frente a federación/ }).first()).toBeVisible();
    await open(page);
    await expect(page.getByTestId('step-idle')).toBeVisible();
    await expect(page.getByTestId('diagram')).toBeVisible();
    await expect(page.getByTestId('result-wait')).toBeVisible();
    // 16 capítulos declarados, solo 3 con interfaz: el selector no ofrece los pendientes.
    const options = await page.locator('select option, [role="option"]').allTextContents();
    expect(options.join(' ')).not.toMatch(/pendiente/i);
    expect(errors).toEqual([]);
  });

  for (const chapter of AVAILABLE_CHAPTERS) {
    for (const variant of variantsOf(chapter)) {
      test(`recorrido paso a paso · capítulo ${chapter.id} · ${variant.id}`, async ({ page }) => {
        const errors = watchErrors(page);
        const r = runFor(variant.strategy, 'left', variant.pushdown, variant.shape);
        await open(page, `s.setChapter(${chapter.id}); s.setVariant(${JSON.stringify(variant.id)}); s.set({ stage: "plan", showMetrics: true })`);
        expect(await max(page)).toBe(r.steps.length);
        for (let n = 1; n <= r.steps.length; n++) {
          await page.keyboard.press('ArrowRight');
          const step = r.steps[n - 1];
          expect(await pos(page)).toBe(n);
          const chip = page.getByTestId(`op-${step.node.id}`);
          await expect(chip).toHaveAttribute('data-state', n === r.steps.length ? 'done' : 'current');
          await expect(chip).toHaveAttribute('data-pushed', step.node.pushed ? 'true' : 'false');
          await expect(page.getByTestId('step')).toHaveAttribute('data-op', step.node.id);
          await expect(page.locator('[data-field="operador"]')).toHaveText(step.node.label);
          await expect(page.locator('[data-field="ubicacion"]')).toBeVisible();
          await expect(page.locator('[data-field="delegado"] dd')).toHaveAttribute('data-delegated', step.node.pushed ? 'true' : 'false');
          await expect(page.locator('[data-field="bytes"] dd')).toHaveAttribute('data-bytes', String(step.bytes));
          await expect(page.getByTestId('step-note')).toContainText(step.note);
          await expect(page.getByTestId('step-pedagogy')).toHaveText(norm(pedagogyOf(step, variant.strategy)));
          // El operador siguiente aún no se ha ejecutado.
          if (n < r.steps.length) await expect(page.getByTestId(`op-${r.steps[n].node.id}`)).toHaveAttribute('data-state', 'pending');
          // Lista ordenada alternativa del plan, con estado.
          await expect(page.getByTestId('plan-list').locator('li').nth(n - 1)).toContainText('Estado:');
        }
        // El resultado solo aparece al terminar, con las cifras del motor.
        const tot = totalsOf(r.result);
        await expect(page.getByTestId('result-table-count')).toHaveText(String(tot.transacciones));
        await expect(page.getByTestId('result-table-sales')).toHaveText(fmt(tot.ventas));
        const label = r.result.columns[0].name;
        const expected = r.result.rows.map((row) => `${row[label]}|${row.transacciones}|${fmt(Number(row.ventas))}`);
        const cities = await page.locator('[data-testid="result-table"] tbody tr').evaluateAll((rows) => rows.map((tr) => [...tr.children].map((c) => c.textContent).join('|')));
        expect(cities).toEqual(expected);
        // Las cifras del enunciado, fijadas a propósito, para la consulta completa (sin filtro).
        if (!variant.shape || variant.shape !== 'filtered') {
          expect([tot.transacciones, fmt(tot.ventas)]).toEqual([6, '400.000']);
          expect(cities).toEqual(expect.arrayContaining(['Bogotá|2|175.000', 'Medellín|1|50.000', 'Cali|1|40.000', 'Barranquilla|1|55.000', 'Sin correspondencia|1|80.000']));
        }
        // Métricas observadas = las del motor; estimadas, rotuladas como tales.
        const o = r.metrics.observed;
        await expect(page.getByTestId('m-rows-read')).toHaveText(fmt(o.rowsRead));
        await expect(page.getByTestId('m-rows-transferred')).toHaveText(fmt(o.rowsTransferred));
        await expect(page.getByTestId('m-load-bytes')).toHaveText(`${fmt(o.loadBytes)} B`);
        await expect(page.getByTestId('m-query-bytes')).toHaveText(`${fmt(o.queryBytes)} B`);
        await expect(page.getByTestId('m-operators')).toHaveText(`${r.steps.length} de ${r.steps.length}`);
        await expect(page.locator('[data-kind="estimated"] .badge-kind')).toHaveText('Estimado por el modelo');
        await expect(page.locator('[data-kind="observed"] .badge-kind')).toHaveText('Observado');
        // Un paso más allá del final no cambia nada; el anuncio vivo se actualizó.
        await page.keyboard.press('ArrowRight');
        expect(await pos(page)).toBe(r.steps.length);
        await expect(page.getByTestId('announcer')).toContainText(`Operador ${r.steps.length} de ${r.steps.length}`);
        expect(errors).toEqual([]);
      });
    }
  }

  test('la integración separa la carga de la consulta y la federación no', async ({ page }) => {
    await open(page, 's.setChapter(3)');
    await expect(page.getByTestId('phase-load')).toBeVisible();
    await expect(page.getByTestId('phase-query')).toBeVisible();
    await run(page, 's.setChapter(4)');
    await expect(page.getByTestId('phase-load')).toHaveCount(0);
    await expect(page.getByTestId('diagram')).toHaveAttribute('data-strategy', 'federation');
  });

  test('LEFT frente a INNER: 6 / 400.000 frente a 5 / 320.000 con la explicación de C99', async ({ page }) => {
    await open(page, 's.setChapter(4); p.seek(p.getSnapshot().max)');
    await expect(page.getByTestId('join-left')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('result-table-count')).toHaveText('6');
    await expect(page.getByTestId('result-table-sales')).toHaveText('400.000');
    await expect(page.getByTestId('join-explain')).toContainText('C99');
    await page.getByTestId('join-inner').click();
    await expect(page.getByTestId('join-inner')).toHaveAttribute('aria-pressed', 'true');
    // La posición se conserva y el resultado sigue visible.
    expect(await pos(page)).toBe(await max(page));
    await expect(page.getByTestId('result-table-count')).toHaveText('5');
    await expect(page.getByTestId('result-table-sales')).toHaveText('320.000');
    await expect(page.locator('[data-testid="result-table"] tr[data-city="Sin correspondencia"]')).toHaveCount(0);
    const d = joinDifference('federation', 'full');
    await expect(page.getByTestId('join-explain')).toContainText(`${fmt(d.dropped.ventas)}`);
    await expect(page.getByTestId('join-explain')).toContainText('C99');
    await page.getByTestId('join-left').click();
    await expect(page.getByTestId('result-table-count')).toHaveText('6');
  });

  test('comparador: las dos rutas son equivalentes (verificadas con la referencia) con LEFT y con INNER', async ({ page }) => {
    await open(page, 's.setChapter(1); s.set({ stage: "comparison" })');
    await expect(page.getByTestId('equivalence')).toHaveAttribute('data-equal', 'true');
    await expect(page.getByTestId('equivalence')).toContainText('Equivalentes');
    for (const id of ['route-integration-table', 'route-federation-table']) {
      await expect(page.getByTestId(`${id}-count`)).toHaveText('6');
      await expect(page.getByTestId(`${id}-sales`)).toHaveText('400.000');
    }
    const integ = runFor('integration', 'left', 'none');
    await expect(page.getByTestId('route-integration-load')).toHaveText(`${fmt(integ.metrics.observed.loadBytes)} B`);
    await expect(page.getByTestId('route-integration-query')).toHaveText('0 B');
    await run(page, 's.setJoin("inner")');
    await expect(page.getByTestId('equivalence')).toHaveAttribute('data-equal', 'true');
    await expect(page.getByTestId('route-federation-table-count')).toHaveText('5');
    await expect(page.getByTestId('route-federation-table-sales')).toHaveText('320.000');
  });

  test('explorador de fuentes: cuatro fuentes con motor simulado, capacidades y filas', async ({ page }) => {
    await open(page, 's.set({ stage: "sources" })');
    for (const id of ['ecommerce', 'erp', 'crm', 'segments']) await expect(page.getByTestId(`source-${id}`)).toBeVisible();
    // Cada fuente muestra su nombre y su motor simulado.
    for (const id of ['ecommerce', 'erp', 'crm', 'segments']) {
      await page.getByTestId(`source-${id}`).click();
      await expect(page.getByTestId('source-name')).toHaveCount(1);
      await expect(page.getByTestId('source-engine')).not.toBeEmpty();
      await expect(page.locator('.caps li')).toHaveCount(4);
    }
    // Nunca se afirma que un motor real se ejecute.
    expect(await page.getByTestId('sources-view').innerText()).toMatch(/simulad/i);
  });

  test('panel de código: SQL, pandas y EXPLAIN con la línea activa resaltada, dialecto e aviso de ilustrativo', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, 's.setChapter(4); p.seek(6); s.set({ showSide: true, sideTab: "code" })');
    const lines = page.locator('.side-body [aria-current], .side-body .active, .side-body [data-active="true"]');
    for (const kind of ['sql', 'python', 'explain']) {
      await page.getByTestId(`code-${kind}`).click();
      await expect(page.getByTestId(`code-${kind}`)).toHaveAttribute('aria-pressed', 'true');
      await expect(lines.first()).toBeVisible();
    }
    await expect(page.locator('.side-body')).toContainText(/ilustrativo/i);
    await expect(page.locator('.side-body')).toContainText(/dialecto|ANSI|pandas/i);
    await page.getByTestId('side-history').click();
    await expect(page.locator('.side-body')).toContainText('Operador');
    await page.getByTestId('side-explain').click();
    await expect(page.locator('.side-body')).toContainText('Por qué');
  });

  test('el historial salta al operador elegido (saltar = reproducir)', async ({ page }) => {
    await open(page, 's.setChapter(3); p.seek(8); s.set({ showSide: true, sideTab: "history" })');
    await page.locator('.side-body .log button, .side-body .log [role="button"], .side-body li button').first().click();
    expect(await pos(page)).toBe(1);
    await expect(page.getByTestId('m-operators')).toHaveCount(0);
  });

  test.describe('modos y candado de evaluación', () => {
    test('cuatro modos: presentación, exploración, laboratorio y evaluación', async ({ page }) => {
      await open(page);
      for (const m of ['presentation', 'exploration', 'lab', 'evaluation']) await expect(page.getByTestId(`mode-${m}`)).toBeVisible();
      await page.getByTestId('mode-presentation').click();
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
      await page.getByTestId('mode-exploration').click();
      await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
    });

    for (const chapter of AVAILABLE_CHAPTERS) {
      test(`con el candado, el capítulo ${chapter.id} deja la evidencia visible y no adelanta la conclusión (texto, sr-only, title, aria-label, data-*)`, async ({ page }) => {
        // Recorre variantes, pestañas, tipos de join y posiciones: en WebKit supera el límite por defecto de 45 s.
        test.setTimeout(240_000);
        await page.setViewportSize({ width: 1920, height: 1080 });
        await open(page);
        const hidden = concealedKeys(chapter.id, true);
        for (const variant of variantsOf(chapter)) {
          const r = runFor(variant.strategy, 'left', variant.pushdown, variant.shape);
          const shape = variant.shape ?? 'base';
          /** Conclusiones de los exploradores: dependen del tipo de join elegido. */
          const explorerTexts = (join: 'left' | 'inner'): string[] => [
            ...(hidden.has('text:delegable') ? [norm(delegableNote())] : []),
            ...(hidden.has('text:physical') ? [norm(physicalNote(runFor(variant.strategy, join, variant.pushdown, shape)))] : []),
            ...(hidden.has('text:predicate') ? [norm(predicateNote(transferRows(join, variant.pushdown, shape), labFor(10, 5)))] : []),
            ...(hidden.has('text:aggregation') ? [norm(aggregationNote()), ...aggregateRows().flatMap((a) => (a.reason ? [norm(a.reason)] : []))] : []),
            ...(hidden.has('text:joins') ? [norm(joinsNote(joinFor('escenario', join, 'centralized', 4).outcome!)), ...joinCaseInfos().map((c) => norm(c.description))] : []),
          ];
          const forbidden: string[] = [
            // El texto pedagógico de cada operador es siempre conclusión.
            ...r.steps.map((s) => norm(pedagogyOf(s, variant.strategy))),
            ...QUESTIONS.filter((q) => q.chapter === chapter.id).flatMap((q) => [norm(q.answer), norm(q.why)]),
            ...(hidden.has('text:phases') ? [norm(PHASE_CAPTION[variant.strategy])] : []),
            ...(hidden.has('text:latency') ? [norm(LATENCY_NOTE)] : []),
            ...(hidden.has('routes:equivalence') ? [norm(EQUIVALENCE_OK), norm(EQUIVALENCE_FAIL)] : []),
            ...(hidden.has('plan:decisions') ? r.plan.decisions.map(norm) : []),
          ].filter((t) => t.length > 12);
          for (const stage of stagesOf(chapter)) {
            for (const join of ['left', 'inner'] as const) {
              for (const at of [0, 4, r.steps.length]) {
                await run(page, `m.setMode("exploration", "clave"); s.setChapter(${chapter.id}); s.setVariant(${JSON.stringify(variant.id)}); s.setJoin(${JSON.stringify(join)}); s.set({ stage: ${JSON.stringify(stage)}, showSide: true, showMetrics: true, sideTab: "code" }); p.seek(${at}); m.setMode("evaluation", "clave")`);
                const text = await corpus(page);
                for (const f of [...forbidden, ...explorerTexts(join)]) if (f.length > 12) expect(text, `${chapter.id}/${variant.id}/${stage}/${join}@${at}`).not.toContain(f);
                // La pestaña pedida existe en el capítulo y se muestra.
                await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', stage);
                // El conmutador del resultado y la marca de equivalencia no delatan nada en atributos.
                if (hidden.has('routes:equivalence')) expect(text).not.toMatch(/data-equal=|data-matches=/);
                if (hidden.has('text:difference')) await expect(page.getByTestId('join-explain')).toHaveCount(0);
                await expect(page.getByTestId('side-explain')).toHaveCount(0);
                await expect(page.getByTestId('step-pedagogy')).toHaveCount(0);
              }
            }
          }
        }
        // La evidencia declarada por las preguntas sigue a la vista.
        await run(page, `m.setMode("exploration", "clave"); s.setChapter(${chapter.id}); s.set({ stage: "plan" }); p.seek(p.getSnapshot().max); m.setMode("evaluation", "clave")`);
        await expect(page.getByTestId('result-table')).toBeVisible();
        await expect(page.getByTestId('plan-list')).toHaveCount(1);
      });
    }

    test('la pregunta proyectada no muestra la respuesta hasta que el docente autoriza; al autorizar aparece', async ({ page }) => {
      await open(page, 's.setChapter(1); m.setMode("evaluation", "clave"); s.set({ question: { id: "q-ivf-misma-cifra", revealed: false } })');
      await expect(page.getByTestId('question')).toBeVisible();
      const q = QUESTIONS.find((x) => x.id === 'q-ivf-misma-cifra')!;
      expect(await corpus(page)).not.toContain(norm(q.answer));
      await expect(page.getByTestId('reveal')).toHaveCount(0);
      await run(page, 'm.unlockAnswers("clave")');
      await page.getByTestId('reveal').click();
      await expect(page.getByTestId('question')).toContainText('6 transacciones por 400.000');
      expect(await corpus(page)).toContain(norm(q.answer));
    });

    test('abandonar la evaluación exige el código del docente', async ({ page }) => {
      await open(page, 'm.setMode("evaluation", "clave")');
      expect(await page.evaluate(`window.__dvl_ivf.modes.setMode("exploration", "mal")`)).toBe(false);
      expect(await page.evaluate(`window.__dvl_ivf.modes.getState().mode`)).toBe('evaluation');
      // Recargar no abandona la evaluación.
      await page.reload();
      await page.locator(READY).waitFor();
      expect(await page.evaluate(`window.__dvl_ivf.modes.getState().mode`)).toBe('evaluation');
    });
  });

  test('teclado: flechas, Inicio/Fin, atajos y diagrama navegable con roving tabindex', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, 's.setChapter(4)');
    await page.locator('body').click({ position: { x: 5, y: 5 } });
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(2);
    await page.keyboard.press('ArrowLeft');
    expect(await pos(page)).toBe(1);
    await page.keyboard.press('c');
    await expect(page.locator('.side-panel')).toHaveCount(0);
    await page.keyboard.press('c');
    await expect(page.locator('.side-panel')).toBeVisible();
    await page.keyboard.press('m');
    await expect(page.getByTestId('metrics')).toBeVisible();
    await page.keyboard.press('p');
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
    await page.keyboard.press('p');
    await expect(page.locator('.app')).toHaveAttribute('data-mode', 'exploration');
    // Un solo operador del diagrama está en el orden de tabulación y las flechas dentro del diagrama no mueven la reproducción.
    expect(await page.locator('button.op[tabindex="0"]').count()).toBe(1);
    const start = Number(await page.locator('button.op[tabindex="0"]').getAttribute('data-index'));
    await page.locator('button.op[tabindex="0"]').focus();
    const before = await pos(page);
    await page.keyboard.press('ArrowRight');
    expect(await pos(page)).toBe(before);
    await expect(page.locator('button.op:focus')).toHaveAttribute('data-index', String(start + 1));
    await page.keyboard.press('End');
    await expect(page.locator('button.op:focus')).toHaveAttribute('data-index', String((await max(page)) - 1));
    await page.keyboard.press('Home');
    await expect(page.locator('button.op:focus')).toHaveAttribute('data-index', '0');
    // Intro sobre un operador salta a él.
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    expect(await pos(page)).toBe(3);
    // Todo botón es alcanzable con el teclado y tiene nombre accesible.
    const nameless = await page.locator('button:visible').evaluateAll((bs) => bs.filter((b) => !(b.textContent?.trim() || b.getAttribute('aria-label') || b.getAttribute('title'))).length);
    expect(nameless).toBe(0);
  });

  test('Esc cierra la pregunta proyectada', async ({ page }) => {
    await open(page, 's.setChapter(3); s.set({ question: { id: "q-ivf-fases", revealed: false } })');
    await expect(page.getByTestId('question')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('question')).toHaveCount(0);
  });

  test('movimiento reducido: la preferencia del docente y la del sistema anulan la pulsación del operador en curso', async ({ page }) => {
    await open(page, 's.setChapter(3); p.seek(3); s.set({ motion: "full" })');
    await expect(page.locator('.app')).not.toHaveClass(/reduced/);
    expect(await page.locator('button.op[data-state="current"]').evaluate((el) => getComputedStyle(el).animationName)).toBe('ivf-pulse');
    await run(page, 's.set({ motion: "reduced" })');
    await expect(page.locator('.app')).toHaveClass(/reduced/);
    const d = await page.locator('button.op[data-state="current"]').evaluate((el) => { const c = getComputedStyle(el); return { name: c.animationName, dur: c.animationDuration }; });
    expect(d.name === 'none' || parseFloat(d.dur) === 0).toBe(true);
    // El sistema pide reducir el movimiento y el docente deja «automático».
    await run(page, 's.set({ motion: "auto" })');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator('.app')).toHaveClass(/reduced/);
    // El estado sigue distinguiéndose sin animación: glifo y texto.
    await expect(page.locator('button.op[data-state="current"] .op-state')).toHaveText('en curso');
    await expect(page.locator('button.op[data-state="current"] .glyph')).toHaveText('▶');
  });

  test('el estado de cada operador se distingue por glifo y texto, no solo por color', async ({ page }) => {
    await open(page, 's.setChapter(3); p.seek(5)');
    const states = await page.locator('button.op').evaluateAll((bs) => bs.map((b) => ({ s: b.getAttribute('data-state'), g: b.querySelector('.glyph')?.textContent ?? '', t: b.querySelector('.op-state')?.textContent ?? '' })));
    const by = new Map(states.map((x) => [x.s, `${x.g} ${x.t}`]));
    expect(by.get('pending')).toBe('○ pendiente');
    expect(by.get('current')).toBe('▶ en curso');
    expect(by.get('done')).toBe('✓ hecho');
    expect(new Set(by.values()).size).toBe(by.size);
  });

  for (const [width, height] of SIZES) {
    test(`sin desbordamiento ni texto menor de 10,5 px a ${width}×${height}`, async ({ page }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height });
      const views = ['s.setChapter(2)', 's.setChapter(2); s.set({ source: "crm" })', 's.setChapter(5); p.seek(8); s.set({ showSide: true })', 's.setChapter(6)', 's.setChapter(6); s.setVariant("predicate")',
        's.setChapter(7)', 's.setChapter(7); s.setVariant("distinct")', 's.setChapter(8)', 's.setChapter(8); s.set({ joinCase: "N:M", joinStrategy: "repartition" })', 's.setChapter(8); s.set({ joinCase: "tipos-incompatibles" })',
        's.setChapter(8); s.set({ stage: "plan" }); p.seek(p.getSnapshot().max)',
        's.setChapter(1); p.seek(7)', 's.setChapter(3); p.seek(p.getSnapshot().max); s.set({ showMetrics: true })', 's.setChapter(4); p.seek(9); s.set({ showMetrics: true, showSide: true })',
        's.setChapter(1); s.set({ stage: "comparison" })', 's.set({ stage: "sources" })', 's.setChapter(4); s.set({ stage: "plan", teacher: true }); s.setJoin("inner"); p.seek(p.getSnapshot().max)'];
      await open(page);
      for (const setup of views) {
        await run(page, setup);
        const o = await page.evaluate(() => {
          const app = document.querySelector('.app') as HTMLElement;
          const small = [...document.querySelectorAll<HTMLElement>('.ivf *')].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim()) && el.offsetParent !== null && !el.closest('.sr-only')
            && parseFloat(getComputedStyle(el).fontSize) < 10.5).map((el) => `${el.tagName}.${el.className}`);
          return { doc: document.documentElement.scrollWidth - window.innerWidth, docY: document.documentElement.scrollHeight - window.innerHeight, app: app.scrollWidth - app.clientWidth, small };
        });
        expect(o.doc, setup).toBeLessThanOrEqual(0);
        expect(o.docY, setup).toBeLessThanOrEqual(0);
        expect(o.app, setup).toBeLessThanOrEqual(0);
        expect(o.small, setup).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }

  for (const [width, height] of SIZES) {
    const VIEWS: Record<string, string> = {
      'capítulo 1, plan': 's.setChapter(1); p.seek(5)',
      'capítulo 1, comparador': 's.setChapter(1); s.set({ stage: "comparison" }); p.seek(p.getSnapshot().max)',
      'fuentes': 's.set({ stage: "sources" })',
      'capítulo 3, código y métricas': 's.setChapter(3); p.seek(p.getSnapshot().max); s.set({ showSide: true, showMetrics: true, sideTab: "code" })',
      'capítulo 4, INNER y explicación': 's.setChapter(4); s.setJoin("inner"); p.seek(p.getSnapshot().max); s.set({ showSide: true, sideTab: "explain" })',
      'capítulo 4, EXPLAIN e historial': 's.setChapter(4); p.seek(8); s.set({ showSide: true, sideTab: "code", codeKind: "explain" })',
      'evaluación con candado': 's.setChapter(1); p.seek(6); m.setMode("evaluation", "clave")',
      'pregunta abierta': 's.setChapter(4); s.set({ question: { id: "q-ivf-delegado", revealed: true } })',
      'panel docente': 's.setChapter(3); s.set({ teacher: true, teacherTab: "questions" })',
      'capítulo 2, fuentes': 's.setChapter(2); s.set({ source: "erp" })',
      'capítulo 2, evaluación': 's.setChapter(2); m.setMode("evaluation", "clave")',
      'capítulo 5, planificación y EXPLAIN': 's.setChapter(5); p.seek(7); s.set({ showSide: true, sideTab: "code" })',
      'capítulo 5, evaluación': 's.setChapter(5); p.seek(7); m.setMode("evaluation", "clave")',
      'capítulo 6, transferencia y laboratorio': 's.setChapter(6); s.setVariant("predicate")',
      'capítulo 6, pregunta abierta': 's.setChapter(6); s.set({ question: { id: "q-ivf-selectividad", revealed: true } })',
      'capítulo 7, agregados': 's.setChapter(7); s.setVariant("distinct")',
      'capítulo 7, evaluación': 's.setChapter(7); m.setMode("evaluation", "clave")',
      'capítulo 8, joins': 's.setChapter(8); s.set({ joinCase: "N:M", joinStrategy: "repartition" })',
      'capítulo 8, error de tipos': 's.setChapter(8); s.set({ joinCase: "tipos-incompatibles" })',
      'capítulo 8, evaluación': 's.setChapter(8); m.setMode("evaluation", "clave")',
      'capítulo 8, plan': 's.setChapter(8); s.set({ stage: "plan" }); p.seek(9)',
    };
    for (const [id, setup] of Object.entries(VIEWS)) {
      test(`axe ${width}×${height} · ${id}`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page, setup);
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        const summary = violations.map((v) => `${v.id} [${v.impact}] ×${v.nodes.length}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} — ${(n.failureSummary ?? '').split('\n')[1]?.trim() ?? ''}`).join(' | ')}`);
        expect(summary).toEqual([]);
      });
    }
  }
  test.describe('exploradores de los capítulos 2 y 5 a 8', () => {
    test('capítulo 2: matriz de capacidades, esquema con nombres canónicos y datos personales marcados', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(2)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'sources');
      await expect(page.locator('[data-testid="caps-matrix"] tbody tr')).toHaveCount(4);
      await expect(page.locator('[data-testid="caps-matrix"] tr[data-source="erp"] td').nth(2)).toContainText('no');
      await expect(page.locator('[data-testid="caps-matrix"] tr[data-source="crm"] td').first()).toContainText('(=)');
      await expect(page.getByTestId('delegable-note')).toContainText(delegableNote().slice(0, 30));
      await page.getByTestId('source-erp').click();
      for (const c of schemaRows('erp').filter((x) => x.canonical)) {
        await expect(page.locator(`[data-testid="schema-table"] tr[data-column="${c.column}"]`)).toContainText(c.canonical!);
      }
      await page.getByTestId('source-crm').click();
      await expect(page.locator('[data-testid="schema-table"] tr[data-class="personal"]')).toHaveCount(2);
      await expect(page.locator('[data-testid="schema-table"] tr[data-column="email"] td.cls')).toContainText('◆ personal (dato personal)');
      expect(errors).toEqual([]);
    });

    test('capítulo 5: plan lógico y físico, decisiones y EXPLAIN enlazado a cada nodo', async ({ page }) => {
      await page.setViewportSize({ width: 1920, height: 1080 });
      await open(page, 's.setChapter(5); s.set({ showSide: true })');
      const full = runFor('federation', 'left', 'full');
      await expect(page.locator('[data-testid="logical-plan"] li')).not.toHaveCount(0);
      await expect(page.locator('[data-testid="physical-plan"] tbody tr')).toHaveCount(full.plan.nodes.length);
      await expect(page.locator('[data-testid="planning-decisions"] li')).toHaveCount(full.plan.decisions.length);
      await expect(page.locator('[data-testid="physical-plan"] tr[data-pushed="true"]')).toHaveCount(full.plan.nodes.filter((n) => n.pushed).length);
      // Pulsar un nodo salta a él y resalta su línea del EXPLAIN.
      await page.getByTestId('pp-project:erp').click();
      const idx = full.steps.findIndex((s) => s.node.id === 'project:erp');
      expect(await pos(page)).toBe(idx + 1);
      await expect(page.locator('[data-testid="explain-lines"] li[data-active="true"]').first()).toContainText('Project');
      await expect(page.locator('.side-body .code-line.active')).toHaveCount(1);
      // Sin delegación el plan lógico es el mismo y el físico cambia.
      const logical = await page.locator('[data-testid="logical-plan"] li').allTextContents();
      await run(page, 's.setVariant("plain")');
      expect(await page.locator('[data-testid="logical-plan"] li').allTextContents()).toEqual(logical);
      await expect(page.locator('[data-testid="physical-plan"] tr[data-pushed="true"]')).toHaveCount(0);
      await expect(page.getByTestId('physical-note')).toContainText(physicalNote(runFor('federation', 'left', 'none')).slice(0, 40));
    });

    test('capítulo 6: la transferencia por fuente y el laboratorio son los del dominio; la selectividad se maneja con el teclado', async ({ page }) => {
      await open(page, 's.setChapter(6)');
      for (const [variantId, pd] of [['none', 'none'], ['predicate', 'predicate']] as const) {
        await run(page, `s.setVariant("${variantId}")`);
        for (const r of transferRows('left', pd, 'filtered')) {
          await expect(page.getByTestId(`tr-${r.source}-bytes`)).toHaveText(`${fmt(r.bytes)} B`);
          await expect(page.getByTestId(`tr-${r.source}-rows`)).toHaveText(fmt(r.rows));
          await expect(page.getByTestId(`tr-${r.source}-plain-bytes`)).toHaveText(`${fmt(r.plainBytes)} B`);
        }
      }
      // Laboratorio: 10 % → 100 % con el teclado.
      const slider = page.getByTestId('lab-selectivity');
      await expect(page.getByTestId('lab-predicate-bytes')).toHaveText(`${fmt(labFor(10, 5).variants[1].bytes)} B`);
      await slider.focus();
      await page.keyboard.press('End');
      await expect(page.getByTestId('lab-selectivity-value')).toHaveText('100 %');
      await expect(page.getByTestId('lab-predicate-bytes')).toHaveText(`${fmt(labFor(100, 5).variants[1].bytes)} B`);
      await expect(page.getByTestId('lab-predicate-bytes')).toHaveText(await page.getByTestId('lab-none-bytes').innerText());
      await page.keyboard.press('Home');
      await expect(page.getByTestId('lab-selectivity-value')).toHaveText('1 %');
      await expect(page.getByTestId('predicate-note')).toContainText('En el laboratorio (1 %');
    });

    test('capítulo 7: AVG se delega y COUNT DISTINCT no; el ERP no agrega; las variantes cambian las cifras', async ({ page }) => {
      await open(page, 's.setChapter(7)');
      for (const a of aggregateRows()) await expect(page.locator(`[data-testid="agg-table"] tr[data-fn="${a.fn}"]`)).toHaveAttribute('data-delegated', a.delegated ? 'true' : 'false');
      await expect(page.locator('[data-testid="agg-table"] tr[data-fn="avg"]')).toContainText('Se descompone en SUM y COUNT');
      await expect(page.locator('[data-testid="agg-table"] tr[data-fn="count_distinct"]')).toContainText('no');
      for (const variant of variantsOf(AVAILABLE_CHAPTERS.find((c) => c.id === 7)!)) {
        await run(page, `s.setVariant("${variant.id}")`);
        for (const r of transferRows('left', variant.pushdown, variant.shape ?? 'base')) await expect(page.getByTestId(`tr-${r.source}-bytes`)).toHaveText(`${fmt(r.bytes)} B`);
      }
      // En el plan, la agregación parcial del ERP corre en el motor federado.
      await run(page, 's.setVariant("avg"); s.set({ stage: "plan" }); p.seek(p.getSnapshot().max)');
      await expect(page.getByTestId('op-pagg:erp')).toHaveAttribute('data-pushed', 'false');
      await expect(page.getByTestId('op-pagg:ecommerce')).toHaveAttribute('data-pushed', 'true');
      await expect(page.locator('[data-testid="result-table"] tr[data-total="true"] td').first()).toHaveText('6');
    });

    test('capítulo 8: caso, tipo de join, estrategia y particiones; las cifras son las de planJoin', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(8)');
      await expect(page.getByTestId('join-used')).toHaveText('centralized');
      for (const s of JOIN_STRATEGIES) {
        await page.getByTestId(`jstrat-${s.id}`).click();
        const o = joinFor('escenario', 'left', s.id, 4).outcome!;
        await expect(page.getByTestId('join-requested')).toHaveText(s.id);
        await expect(page.getByTestId('join-used')).toContainText(o.used);
        await expect(page.getByTestId('join-ext-bytes')).toHaveText(`${fmt(o.totals.externalBytes)} B`);
        await expect(page.getByTestId('join-system')).toHaveText(o.joinSystem);
      }
      // Con el CRM «delegated» no es posible: se marca como alternativa.
      await page.getByTestId('jstrat-delegated').click();
      await expect(page.getByTestId('join-used')).toHaveAttribute('data-fallback', 'true');
      await expect(page.getByTestId('join-note')).toContainText('sistemas distintos');
      // Muchos a muchos con broadcast: particiones con el teclado.
      await page.getByTestId('join-case').selectOption('N:M');
      await page.getByTestId('jstrat-broadcast').click();
      const nm = joinFor('N:M', 'left', 'broadcast', 4).outcome!;
      await expect(page.getByTestId('js-result')).toHaveText(fmt(nm.stats.resultRows));
      await expect(page.getByTestId('js-cardinality')).toContainText('N:M');
      await expect(page.locator('[data-testid="join-partitions"] tbody tr')).toHaveCount(4);
      await page.getByTestId('join-partitions-range').focus();
      await page.keyboard.press('End');
      await expect(page.locator('[data-testid="join-partitions"] tbody tr')).toHaveCount(8);
      // Claves nulas: INNER descarta las filas con clave NULL.
      await page.getByTestId('join-case').selectOption('claves-nulas');
      await page.getByTestId('jv-inner').click();
      await expect(page.getByTestId('js-result')).toHaveText('1');
      await expect(page.locator('[data-testid="join-perkey"] tr[data-null="true"]')).toContainText('NULL (no empareja)');
      // Tipos incompatibles: error explícito y legible, sin conversión silenciosa.
      await page.getByTestId('join-case').selectOption('tipos-incompatibles');
      await expect(page.getByTestId('join-error')).toContainText('incompatible');
      await expect(page.getByTestId('join-error')).toHaveAttribute('role', 'alert');
      expect(errors).toEqual([]);
    });

    test('cada capítulo nuevo muestra su pregunta y la respuesta sale del dominio', async ({ page }) => {
      for (const id of [2, 5, 6, 7, 8]) {
        await open(page, `s.setChapter(${id}); s.set({ teacher: true, teacherTab: "questions" })`);
        const qs = QUESTIONS.filter((q) => q.chapter === id);
        expect(qs.length).toBeGreaterThanOrEqual(2);
        for (const q of qs) {
          await run(page, `s.set({ question: { id: ${JSON.stringify(q.id)}, revealed: true } })`);
          await expect(page.getByTestId('question')).toContainText(q.prompt.slice(0, 30));
          await expect(page.getByTestId('question')).toContainText(q.answer.slice(0, 40));
        }
      }
    });

    test('con el candado, el capítulo 8 oculta la lectura del join y conserva las transferencias', async ({ page }) => {
      await open(page, 's.setChapter(8); m.setMode("evaluation", "clave")');
      await expect(page.getByTestId('join-transfers')).toBeVisible();
      await expect(page.getByTestId('join-stats')).toBeVisible();
      await expect(page.getByTestId('join-compare')).toBeVisible();
      await expect(page.getByTestId('join-note')).toHaveCount(0);
      await run(page, 'm.unlockAnswers("clave")');
      await expect(page.getByTestId('join-note')).toBeVisible();
    });
  });
  test('capturas de documentación (capítulos 3, 4, 5, 6 y 8 a 1920×1080, solo Chromium)', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Las capturas de documentación se toman solo con Chromium.');
    await page.setViewportSize({ width: 1920, height: 1080 });
    await open(page, 's.setChapter(3); p.seek(p.getSnapshot().max - 3); s.set({ showSide: true, showMetrics: true, sideTab: "code" })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-3-integracion-materializada.png');
    await run(page, 's.setChapter(4); p.seek(9); s.set({ showSide: true, showMetrics: true, sideTab: "code", codeKind: "explain" })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-4-federacion-delegada.png');
    await run(page, 's.setChapter(5); p.seek(6); s.set({ showSide: true, showMetrics: false, sideTab: "code" })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-5-plan-de-ejecucion.png');
    await run(page, 's.setChapter(6); s.setVariant("predicate"); s.set({ labSelectivity: 10, showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-6-predicate-pushdown.png');
    await run(page, 's.setChapter(8); s.set({ joinCase: "N:M", joinStrategy: "repartition", showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-8-joins-distribuidos.png');
  });});
