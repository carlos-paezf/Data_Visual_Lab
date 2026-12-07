import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { AVAILABLE_CHAPTERS, stagesOf, variantsOf } from '../src/simulations/integration-vs-federation/content/chapters';
import { aggregationNote, availabilityNote, cacheNote, costsNote, delegableNote, freshnessNote, joinsNote, physicalNote, predicateNote, semanticNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import { aggregateRows, joinCaseInfos, joinFor, JOIN_STRATEGIES, labFor, schemaRows, transferRows } from '../src/simulations/integration-vs-federation/state/explore';
import {
  availabilityRun, cacheFor, costsFor, costSweep, DEFAULT_AVAIL, DEFAULT_COST_REQUEST, FRESHNESS_IDS, freshnessPair, incidentFor, materializationFor, routeMetrics,
  sanitizeCosts, semanticFor, type AvailParams,
} from '../src/simulations/integration-vs-federation/state/operate';
import { totalsOf } from '../src/simulations/integration-vs-federation/domain/summary';
import { EQUIVALENCE_FAIL, EQUIVALENCE_OK, LATENCY_NOTE, PHASE_CAPTION, pedagogyOf } from '../src/simulations/integration-vs-federation/content/explain';
import { fmt, fmtMoney } from '../src/simulations/integration-vs-federation/content/format';
import { concealedKeys, QUESTIONS } from '../src/simulations/integration-vs-federation/content/questions';
import { hybridNote, labNote, lineageNote, securityNote } from '../src/simulations/integration-vs-federation/content/conclusions';
import { joinStrategyLabel, systemLabel } from '../src/simulations/integration-vs-federation/content/format';
import { bestFor, cacheKeyRows, DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO, hybridOptions, labAccept, labExecute, lineageFor, optimizationRows, securityFor } from '../src/simulations/integration-vs-federation/state/govern';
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
        if (!variant.shape || (variant.shape !== 'filtered' && variant.shape !== 'bogota')) {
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
            ...(hidden.has('text:semantic') && shape === 'bogota' ? [norm(semanticNote(semanticFor(variant.pushdown)))] : []),
            ...(hidden.has('text:freshness') ? FRESHNESS_IDS.map((id) => norm(freshnessNote(freshnessPair(id, join)))) : []),
            ...(hidden.has('text:cache') ? [norm(cacheNote(cacheFor('ttl', 100), 'ttl', 100, materializationFor('completa'), 'completa'))] : []),
            ...(hidden.has('text:costs') ? [norm(costsNote(sanitizeCosts(DEFAULT_COST_REQUEST).accepted, costsFor(sanitizeCosts(DEFAULT_COST_REQUEST).accepted, variant.pushdown), costSweep(sanitizeCosts(DEFAULT_COST_REQUEST).accepted, variant.pushdown)))] : []),
            ...(hidden.has('text:availability') ? [norm(availabilityNote(availabilityRun(DEFAULT_AVAIL, join), DEFAULT_AVAIL)), norm(incidentFor(1, '').explanation)] : []),
            ...(hidden.has('text:security') ? [norm(securityNote('Analista comercial', securityFor('analista', 'ventas', variant.strategy, variant.pushdown), optimizationRows('analista', 'ventas')))] : []),
            ...(hidden.has('text:lineage') ? [norm(lineageNote(lineageFor(variant.strategy, join, 'base', 'Bogotá'), 'ventas', 'base'))] : []),
            ...(hidden.has('text:hybrid') ? [norm(hybridNote('bytes', hybridOptions()))] : []),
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
        's.setChapter(6); s.setVariant("semantic-unsafe")', 's.setChapter(6); s.setVariant("semantic-safe"); s.set({ stage: "plan" }); p.seek(p.getSnapshot().max)',
        's.setChapter(9)', 's.setChapter(9); s.set({ freshnessId: "sin-coordinacion" })', 's.setChapter(10)', 's.setChapter(10); s.set({ cachePolicy: "ttl-invalidate", materialization: "parcial" })',
        's.setChapter(11)', 's.setChapter(11); s.setVariant("delegated"); s.set({ showMetrics: true })', 's.setChapter(12)', 's.setChapter(12); s.set({ availDown: ["erp"], availPolicy: "partial", incidentId: 17 })',
        's.setChapter(12); s.set({ availDown: ["crm"], availPolicy: "partial" })', 's.setChapter(12); s.set({ stage: "plan" }); p.seek(p.getSnapshot().max)',
        's.setChapter(13)', 's.setChapter(13); s.set({ secRole: "auditoria", secRequest: "clientes" })', 's.setChapter(13); s.set({ secRole: "gestor-bogota" }); s.setVariant("delegated")', 's.setChapter(14)', 's.setChapter(14); s.set({ lineageScenario: "cambio", lineageGroup: "Sin correspondencia" })',
        's.setChapter(15)', 's.setChapter(15); s.set({ hybridCriterion: "availability" })', 's.setChapter(16)', 's.setChapter(16); s.set({ labReq: { ...s.labReq, records: 50, selectivityPct: 250 }, labPredRows: 100, labPredBest: "predicate", labRegistered: true, labRan: true, labDown: ["erp"] })',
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
      'capítulo 6, semántica insegura': 's.setChapter(6); s.setVariant("semantic-unsafe")',
      'capítulo 6, semántica correcta y evaluación': 's.setChapter(6); s.setVariant("semantic-safe"); m.setMode("evaluation", "clave")',
      'capítulo 9, vigencia': 's.setChapter(9); s.set({ freshnessId: "versiones-distintas" })',
      'capítulo 9, evaluación': 's.setChapter(9); m.setMode("evaluation", "clave")',
      'capítulo 10, caché': 's.setChapter(10)',
      'capítulo 10, evaluación': 's.setChapter(10); m.setMode("evaluation", "clave")',
      'capítulo 11, costos': 's.setChapter(11); s.set({ costRequest: { ...s.costRequest, cacheHitPct: 150, queries: -5 } })',
      'capítulo 11, evaluación': 's.setChapter(11); m.setMode("evaluation", "clave")',
      'capítulo 12, parcial': 's.setChapter(12); s.set({ availDown: ["erp"], availPolicy: "partial" })',
      'capítulo 12, fallo': 's.setChapter(12); s.set({ availDown: ["crm"], availPolicy: "fail", incidentId: 2 })',
      'capítulo 12, evaluación': 's.setChapter(12); m.setMode("evaluation", "clave")',
      'capítulo 12, pregunta abierta': 's.setChapter(12); s.set({ question: { id: "q-ivf-erp-caido", revealed: true } })',
      'capítulo 13, gestor': 's.setChapter(13); s.set({ secRole: "gestor-bogota" })',
      'capítulo 13, detalle enmascarado': 's.setChapter(13); s.set({ secRole: "auditoria", secRequest: "clientes" })',
      'capítulo 13, denegado': 's.setChapter(13); s.set({ secRequest: "clientes" })',
      'capítulo 13, evaluación': 's.setChapter(13); m.setMode("evaluation", "clave")',
      'capítulo 14, linaje': 's.setChapter(14); s.set({ lineageScenario: "cambio" })',
      'capítulo 14, evaluación': 's.setChapter(14); m.setMode("evaluation", "clave")',
      'capítulo 15, híbridas': 's.setChapter(15); s.set({ hybridCriterion: "stale" })',
      'capítulo 15, evaluación': 's.setChapter(15); m.setMode("evaluation", "clave")',
      'capítulo 16, laboratorio': 's.setChapter(16)',
      'capítulo 16, ejecutado': 's.setChapter(16); s.set({ labReq: { ...s.labReq, records: 50 }, labPredRows: 100, labPredBest: "predicate", labRegistered: true, labRan: true })',
      'capítulo 16, evaluación': 's.setChapter(16); m.setMode("evaluation", "clave")',
      'capítulo 16, pregunta abierta': 's.setChapter(16); s.set({ question: { id: "q-ivf-lab-prediccion", revealed: true } })',
      'panel docente con notas extensas': 's.setChapter(13); s.set({ teacher: true, teacherTab: "notes" })',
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
      await expect(page.getByTestId('join-used')).toHaveText('Centralizado');
      for (const s of JOIN_STRATEGIES) {
        await page.getByTestId(`jstrat-${s.id}`).click();
        const o = joinFor('escenario', 'left', s.id, 4).outcome!;
        await expect(page.getByTestId('join-requested')).toHaveText(joinStrategyLabel(s.id));
        await expect(page.getByTestId('join-used')).toContainText(joinStrategyLabel(o.used));
        await expect(page.getByTestId('join-ext-bytes')).toHaveText(`${fmt(o.totals.externalBytes)} B`);
        await expect(page.getByTestId('join-system')).toHaveText(systemLabel(o.joinSystem));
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
      for (const id of [2, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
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
  test.describe('variante semántica y capítulos 9 a 12', () => {
    test('capítulo 6, semántica distinta: el plan correcto coincide con la referencia y la insegura muestra el grupo «bogota»', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(6); s.setVariant("semantic-safe")');
      await expect(page.getByTestId('semantic-match')).toHaveAttribute('data-match', 'true');
      await expect(page.locator('[data-testid="semantic-table"] tr[data-group="Bogotá"]')).toHaveAttribute('data-state', 'coincide');
      await expect(page.locator('[data-testid="semantic-table"] tr[data-group="bogota"]')).toHaveCount(0);
      await expect(page.getByTestId('semantic-pushed')).toContainText('no: se filtra en el motor federado');
      await expect(page.getByTestId('semantic-count')).toHaveText(String(semanticFor('predicate').total.transacciones));
      await expect(page.getByTestId('semantic-decisions')).toContainText(semanticFor('predicate').decisions[0].slice(0, 40));
      await run(page, 's.setVariant("semantic-unsafe")');
      const u = semanticFor('unsafe');
      await expect(page.getByTestId('semantic-match')).toHaveAttribute('data-match', 'false');
      await expect(page.locator('[data-testid="semantic-table"] tr[data-group="bogota"]')).toHaveAttribute('data-state', 'sobra');
      await expect(page.getByTestId('semantic-count')).toHaveText(String(u.total.transacciones));
      await expect(page.getByTestId('semantic-sales')).toHaveText(fmt(u.total.ventas));
      await expect(page.getByTestId('semantic-pushed')).toContainText('sí');
      await expect(page.getByTestId('semantic-note')).toContainText('configuración que ignora la semántica');
      // En el plan, el resultado también trae el grupo y el conmutador LEFT/INNER no se ofrece (la consulta es fija).
      await run(page, 's.set({ stage: "plan" }); p.seek(p.getSnapshot().max)');
      await expect(page.locator('[data-testid="result-table"] tr[data-city="bogota"]')).toHaveCount(1);
      await expect(page.getByTestId('join-left')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('capítulo 9: cada escenario de vigencia muestra versiones y cifras del dominio', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(9)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'freshness');
      for (const id of FRESHNESS_IDS) {
        await page.getByTestId('fresh-select').selectOption(id);
        const p = freshnessPair(id, 'left');
        await expect(page.getByTestId('fresh-integration-count')).toHaveText(String(p.integration.report.total.transacciones));
        await expect(page.getByTestId('fresh-federation-sales')).toHaveText(fmt(p.federation.report.total.ventas));
        await expect(page.getByTestId('fresh-federation-consistent')).toHaveAttribute('data-consistent', p.federation.report.consistentSnapshot ? 'true' : 'false');
        await expect(page.locator('[data-testid="fresh-integration-table"] tr[data-stale="true"]')).toHaveCount(p.staleIntegration.length);
        await expect(page.locator('[data-testid="fresh-federation-table"] tbody tr')).toHaveCount(p.federation.report.reads.length);
      }
      // «Copia vieja»: la diferencia es de una transacción y 60.000, y la tabla lo dice con texto (no solo con color).
      await page.getByTestId('fresh-select').selectOption('copia-vieja');
      await expect(page.getByTestId('fresh-diff-count')).toHaveText('1');
      await expect(page.getByTestId('fresh-diff-sales')).toHaveText('60.000');
      await expect(page.locator('[data-testid="fresh-integration-table"] tr[data-stale="true"] td.txt')).toContainText('▲ desactualizada');
      await expect(page.getByTestId('freshness-note')).toContainText('no por un defecto del motor');
      expect(errors).toEqual([]);
    });

    test('capítulo 10: política, TTL y materialización cambian la línea de tiempo como el dominio', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(10)');
      for (const policy of ['none', 'ttl', 'ttl-invalidate'] as const) {
        await page.getByTestId(`cpol-${policy}`).click();
        const sim = cacheFor(policy, 100);
        await expect(page.locator('[data-testid="cache-timeline"] tbody tr')).toHaveCount(sim.events.length);
        await expect(page.getByTestId('cache-stale')).toHaveText(String(sim.staleServed));
        await expect(page.getByTestId('cache-hits')).toHaveText(String(sim.hits));
        await expect(page.getByTestId('cache-bytes')).toHaveText(`${fmt(sim.totalBytes)} B`);
        expect(await page.locator('[data-testid="cache-timeline"] tbody tr').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-outcome')))).toEqual(sim.events.map((e) => e.outcome));
      }
      // Con solo TTL hay un acierto con datos viejos, marcado con glifo y texto.
      await page.getByTestId('cpol-ttl').click();
      await expect(page.locator('[data-testid="cache-timeline"] tr[data-stale="true"]')).toHaveCount(1);
      await expect(page.locator('[data-testid="cache-timeline"] tr[data-stale="true"]')).toContainText('▲ acierto desactualizado');
      // TTL con el teclado: hasta 300 s el acierto ya no expira.
      await page.getByTestId('cache-ttl').focus();
      await page.keyboard.press('End');
      await expect(page.getByTestId('cache-ttl-value')).toHaveText('300 s');
      expect(await page.locator('[data-testid="cache-timeline"] tbody tr').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-outcome')))).toEqual(cacheFor('ttl', 300).events.map((e) => e.outcome));
      // Materialización: la completa no mueve bytes en la consulta; la parcial, solo la dimensión.
      for (const mode of ['ninguna', 'parcial', 'completa'] as const) {
        await page.getByTestId(`cmat-${mode}`).click();
        await expect(page.getByTestId(`mat-${mode}-total`)).toHaveText(`${fmt(materializationFor(mode).reduce((a, m) => a + m.queryBytes, 0))} B`);
      }
      await expect(page.getByTestId('mat-completa-total')).toHaveText('0 B');
      expect(errors).toEqual([]);
    });

    test('capítulo 11: observado, estimado y supuesto separados; el valor solicitado y el aceptado se muestran', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(11)');
      for (const kind of ['observed', 'estimated', 'assumed']) await expect(page.locator(`.badge-kind[data-kind="${kind}"]`).first()).toBeVisible();
      await expect(page.locator('.badge-kind[data-kind="observed"]').first()).toContainText('Observado');
      await expect(page.locator('.badge-kind[data-kind="estimated"]').first()).toContainText('Estimado por el modelo');
      await expect(page.locator('.badge-kind[data-kind="assumed"]').first()).toContainText('Supuesto');
      for (const v of ['plain', 'delegated'] as const) {
        await run(page, `s.setVariant("${v}")`);
        const m = routeMetrics('left', v === 'plain' ? 'none' : 'full');
        await expect(page.getByTestId('co-federation-query-bytes')).toHaveText(`${fmt(m.federation.observed.queryBytes)} B`);
        await expect(page.getByTestId('ce-federation-latency')).toContainText(String(m.federation.estimated.latencyMs).replace('.', ',').slice(0, 4));
        await expect(page.getByTestId('co-integration-load-bytes')).toHaveText(`${fmt(m.integration.observed.loadBytes)} B`);
      }
      // Un valor fuera de rango se acota y se informa.
      await page.getByTestId('cost-in-cacheHitPct').fill('150');
      await expect(page.getByTestId('cost-acc-cacheHitPct')).toHaveText('100');
      await expect(page.getByTestId('cost-adj-cacheHitPct')).toContainText('ajustado');
      await expect(page.locator('[data-testid="cost-params"] tr[data-key="cacheHitPct"]')).toHaveAttribute('data-adjusted', 'true');
      await page.getByTestId('cost-in-queries').fill('-5');
      await expect(page.getByTestId('cost-acc-queries')).toHaveText('0');
      await page.getByTestId('cost-in-queries').fill('10000');
      const total = costsFor(sanitizeCosts({ ...DEFAULT_COST_REQUEST, cacheHitPct: 150, queries: 10_000 }).accepted, 'full');
      await expect(page.getByTestId('cost-total-integration')).toHaveText(fmtMoney(total.integration.total));
      await expect(page.getByTestId('cost-total-federation')).toHaveText(fmtMoney(total.federation.total));
      await page.getByTestId('cost-reset').click();
      await expect(page.getByTestId('cost-acc-cacheHitPct')).toHaveText('0');
      await expect(page.locator('[data-testid="cost-params"] tr[data-adjusted="true"]')).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('capítulo 12: un fallo no es «cero filas»; el parcial lleva su marca y completitud; el CRM es indispensable', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(12)');
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'complete');
      await expect(page.getByTestId('avail-answered')).toHaveText('3 de 3');
      // ERP caído con «Fallar»: sin cifra y sin tabla vacía. El teclado marca la fuente.
      await page.getByTestId('down-erp').focus();
      await page.keyboard.press('Space');
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'failed');
      await expect(page.getByTestId('avail-status')).toContainText('FALLIDO');
      await expect(page.getByTestId('avail-failed')).toContainText('No es «cero filas»');
      await expect(page.getByTestId('avail-table')).toHaveCount(0);
      await expect(page.getByTestId('av-erp-rows')).toHaveText('desconocido');
      // Parcial: marca, completitud y tabla rotulada.
      await page.getByTestId('apol-partial').click();
      const part = availabilityRun({ ...DEFAULT_AVAIL, down: ['erp'], policy: 'partial' }, 'left');
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'partial');
      await expect(page.getByTestId('avail-status')).toContainText('PARCIAL');
      await expect(page.getByTestId('avail-answered')).toHaveText(`${part.answered.length} de ${part.needed.length}`);
      await expect(page.getByTestId('avail-missing')).toContainText('ERP');
      await expect(page.locator('[data-testid="avail-table"] caption')).toContainText('PARCIAL');
      await expect(page.getByTestId('availability-note')).toContainText('Lo que falta es desconocido, no cero');
      // CRM caído: ni siquiera un parcial es posible.
      await page.getByTestId('down-erp').uncheck();
      await page.getByTestId('down-crm').check();
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'failed');
      await expect(page.getByTestId('availability-note')).toContainText('Aun con política parcial no hay resultado posible');
      // Lentitud y tiempo máximo con el teclado: CRM ×50 con 200 ms agota el tiempo.
      await page.getByTestId('down-crm').uncheck();
      await page.getByTestId('slow-source').selectOption('crm');
      await page.getByTestId('avail-factor').focus();
      await page.keyboard.press('End');
      await expect(page.getByTestId('avail-factor-value')).toHaveText('×50');
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'complete');
      await page.getByTestId('avail-timeout').focus();
      for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
      await expect(page.getByTestId('avail-timeout-value')).toHaveText('200 ms');
      await expect(page.getByTestId('avail-status')).toHaveAttribute('data-status', 'failed');
      await expect(page.locator('[data-testid="avail-sources"] tr[data-source="crm"]')).toContainText('tiempo agotado');
      // Incidente: reintento con la política predeterminada.
      await page.getByTestId('incident-select').selectOption('17');
      const retry = incidentFor(17, '');
      await expect(page.getByTestId('incident-indicator')).toHaveText(retry.indicator);
      await expect(page.getByTestId('incident-retries')).toHaveText(String(retry.retries));
      await page.getByTestId('incident-select').selectOption('1');
      await page.getByTestId('incident-policy').selectOption('parcial');
      await expect(page.getByTestId('incident-indicator')).toHaveText(incidentFor(1, 'parcial').indicator);
      await expect(page.getByTestId('incident-completeness')).toContainText('parcial');
      expect(errors).toEqual([]);
    });

    test('con el candado y un estado no predeterminado, los capítulos 9 a 12 no filtran su lectura', async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1920, height: 1080 });
      await open(page);
      const params: AvailParams = { ...DEFAULT_AVAIL, down: ['erp'], policy: 'partial' };
      const cases: { setup: string; texts: string[]; visible: string[] }[] = [
        { setup: 's.setChapter(9); s.set({ freshnessId: "versiones-distintas" })', texts: [freshnessNote(freshnessPair('versiones-distintas', 'left'))], visible: ['fresh-integration-table', 'fresh-routes'] },
        { setup: 's.setChapter(10); s.set({ cachePolicy: "ttl-invalidate", cacheTtl: 50, materialization: "parcial" })', texts: [cacheNote(cacheFor('ttl-invalidate', 50), 'ttl-invalidate', 50, materializationFor('parcial'), 'parcial')], visible: ['cache-timeline', 'mat-table'] },
        { setup: 's.setChapter(11); s.set({ costRequest: { ...s.costRequest, queries: 50 } })', texts: [costsNote(sanitizeCosts({ ...DEFAULT_COST_REQUEST, queries: 50 }).accepted, costsFor(sanitizeCosts({ ...DEFAULT_COST_REQUEST, queries: 50 }).accepted, 'none'), costSweep(sanitizeCosts({ ...DEFAULT_COST_REQUEST, queries: 50 }).accepted, 'none'))], visible: ['costs-observed', 'cost-table', 'cost-params'] },
        { setup: 's.setChapter(12); s.set({ availDown: ["erp"], availPolicy: "partial" })', texts: [availabilityNote(availabilityRun(params, 'left'), params), incidentFor(1, '').explanation], visible: ['avail-sources', 'avail-status', 'incident-outcome'] },
      ];
      for (const c of cases) {
        await run(page, `m.setMode("exploration", "clave"); ${c.setup}; m.setMode("evaluation", "clave")`);
        const text = await corpus(page);
        for (const t of c.texts) expect(text, c.setup).not.toContain(norm(t));
        for (const id of c.visible) await expect(page.getByTestId(id), `${c.setup}/${id}`).toBeVisible();
      }
      // Al autorizar, la lectura aparece.
      await run(page, 'm.unlockAnswers("clave")');
      await expect(page.getByTestId('availability-note')).toBeVisible();
    });
  });
  test.describe('capítulos 13 a 16 y glosario', () => {
    test('capítulo 13: la política del gestor añade filtro e INNER; la optimización no cambia lo que recibe; el detalle personal se deniega o se enmascara', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(13)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'security');
      await expect(page.getByTestId('sec-status')).toContainText('Autorizada');
      await expect(page.getByTestId('sec-table-count')).toHaveText('6');
      await page.getByTestId('sec-role-gestor-bogota').click();
      await expect(page.getByTestId('sec-filter')).toHaveText('city = Bogotá');
      await expect(page.getByTestId('sec-join')).toHaveText('INNER');
      const g = securityFor('gestor-bogota', 'ventas', 'federation', 'none');
      await expect(page.getByTestId('sec-table-count')).toHaveText(String(g.total!.transacciones));
      await expect(page.getByTestId('sec-table-sales')).toHaveText(fmt(g.total!.ventas));
      await expect(page.getByTestId('sec-reference')).toHaveAttribute('data-match', 'true');
      // Con cualquier optimización (variante delegada, copia) el gestor recibe lo mismo.
      for (const v of ['delegated', 'integration', 'federation']) {
        await run(page, `s.setVariant("${v}")`);
        await expect(page.getByTestId('sec-table-sales')).toHaveText(fmt(g.total!.ventas));
      }
      const rows = page.locator('[data-testid="sec-opt-table"] tbody tr');
      await expect(rows).toHaveCount(4);
      for (const r of optimizationRows('gestor-bogota', 'ventas')) await expect(page.locator(`[data-testid="sec-opt-table"] tr[data-route="${r.id}"] td`).nth(2)).toHaveText(fmt(r.result.total!.ventas));
      // Detalle de clientes: el analista es denegado (sin tabla vacía), auditoría ve enmascarado, administración ve completo.
      await page.getByTestId('sec-request').selectOption('clientes');
      await page.getByTestId('sec-role-analista').click();
      await expect(page.getByTestId('sec-status')).toContainText('Denegada');
      await expect(page.getByTestId('sec-denied')).toContainText('No es «cero filas»');
      await expect(page.getByTestId('sec-detail')).toHaveCount(0);
      await page.getByTestId('sec-role-auditoria').click();
      await expect(page.getByTestId('sec-masked')).toHaveText('name, email');
      await expect(page.locator('[data-testid="sec-detail"] tbody tr').first()).toContainText('a***@');
      await page.getByTestId('sec-role-administrador').click();
      await expect(page.locator('[data-testid="sec-detail"] tbody tr').first()).toContainText('ana@ejemplo.test');
      // Exposición en el motor: sin delegación hay columnas personales; con delegación completa, ninguna.
      await page.getByTestId('sec-request').selectOption('ventas');
      await run(page, 's.setVariant("federation")');
      await expect(page.getByTestId('sec-exposure-table')).toBeVisible();
      await run(page, 's.setVariant("delegated")');
      await expect(page.getByTestId('sec-exposure-none')).toBeVisible();
      // Caché: claves distintas por contexto de autorización y la última solicitud, denegada (glifo y texto).
      const keys = cacheKeyRows();
      await expect(page.locator('[data-testid="sec-keys"] tbody tr')).toHaveCount(keys.length);
      await expect(page.locator('[data-testid="sec-cache-table"] tbody tr').last()).toContainText('⊗ denegada');
      // Teclado: Enter sobre el botón del rol.
      await page.getByTestId('sec-role-analista').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('security-view')).toHaveAttribute('data-role', 'analista');
      await expect(page.getByTestId('security-note')).toContainText('ninguna optimización salta el permiso');
      expect(errors).toEqual([]);
    });

    test('capítulo 14: una cifra se rastrea hasta registros, operadores y versiones; el cambio del CRM separa las rutas', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(14)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'lineage');
      const b = lineageFor('federation', 'left', 'base', 'Bogotá');
      await expect(page.getByTestId('lin-cell')).toHaveText(fmt(Number(b.lineage.value!.ventas)));
      await expect(page.locator('[data-testid="lin-provenance-table"] tbody tr')).toHaveCount(b.lineage.provenance.length);
      await expect(page.locator('[data-testid="lin-provenance-table"] tr[data-record="T001"]')).toHaveCount(1);
      await expect(page.getByTestId('lin-sum')).toHaveText(fmt(b.sum));
      await expect(page.getByTestId('lin-reconstructs')).toHaveAttribute('data-ok', 'true');
      await expect(page.getByTestId('lin-reconstructs')).toContainText('Se reconstruye');
      await page.getByTestId('lin-col-transacciones').click();
      await expect(page.getByTestId('lin-cell')).toHaveText(fmt(Number(b.lineage.value!.transacciones)));
      await expect(page.locator('[data-testid="lin-execution-table"] tbody tr')).toHaveCount(b.lineage.execution.length);
      await page.getByTestId('lin-group').selectOption('Sin correspondencia');
      await expect(page.locator('[data-testid="lin-provenance-table"] tr[data-record="T005"]')).toContainText('ninguna');
      // Cambio del CRM: la federación lee la versión 2 y la integración, la 1.
      await page.getByTestId('lin-group').selectOption('Bogotá');
      await page.getByTestId('lin-scenario').selectOption('cambio');
      await expect(page.locator('[data-testid="lin-versions-table"] tr[data-table="crm.customers"] td').first()).toHaveText('v2');
      await run(page, 's.setVariant("integration")');
      await expect(page.locator('[data-testid="lin-versions-table"] tr[data-table="crm.customers"] td').first()).toHaveText('v1');
      const int = lineageFor('integration', 'left', 'cambio', 'Bogotá');
      await expect(page.locator('[data-testid="lin-provenance-table"] tbody tr')).toHaveCount(int.lineage.provenance.length);
      await expect(page.getByTestId('lineage-note')).toContainText('reconstruyen la celda exacta');
      expect(errors).toEqual([]);
    });

    test('capítulo 15: cada criterio marca la opción del dominio; no hay un ganador universal y «—» no es cero', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(15)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'hybrid');
      const options = hybridOptions();
      await expect(page.locator('[data-testid="hybrid-table"] tbody tr')).toHaveCount(options.length);
      const winners = new Set<string>();
      for (const c of ['bytes', 'stale', 'latency', 'cost'] as const) {
        await page.getByTestId(`hyb-crit-${c}`).click();
        const best = bestFor(c, options);
        winners.add(best.join('|'));
        expect(await page.locator('[data-testid="hybrid-table"] tr[data-best="true"]').evaluateAll((rs) => rs.map((r) => r.getAttribute('data-option')))).toEqual(options.filter((o) => best.includes(o.id)).map((o) => o.id));
        await expect(page.locator('[data-testid="hybrid-table"] tr[data-best="true"]').first()).toContainText('◆ mejor cifra');
        await expect(page.getByTestId('hybrid-note')).toContainText('no hay una combinación mejor en general');
      }
      expect(winners.size).toBeGreaterThan(2);
      await expect(page.getByTestId('hyb-cache-ttl-cost')).toHaveText('—');
      await expect(page.getByTestId('hyb-integration-bytes')).toHaveText(`${fmt(options[0].bytesPerQuery!)} B`);
      await expect(page.getByTestId('hyb-mat-partial-stale')).toHaveText(`${options.find((o) => o.id === 'mat-partial')!.staleQueries} de ${options.find((o) => o.id === 'mat-partial')!.queries}`);
      expect(errors).toEqual([]);
    });

    test('capítulo 16: solicitado, aceptado y generado; la predicción se registra antes de ejecutar; los mismos parámetros dan el mismo resultado', async ({ page }) => {
      const errors = watchErrors(page);
      await open(page, 's.setChapter(16)');
      await expect(page.locator('#ivf-view')).toHaveAttribute('data-view', 'lab');
      await expect(page.getByTestId('lab-register')).toBeDisabled();
      await expect(page.getByTestId('lab-run')).toBeDisabled();
      await expect(page.getByTestId('lab-gen-records')).toHaveText('se genera al ejecutar');
      await page.getByTestId('lab-pred-rows').fill('1000');
      await expect(page.getByTestId('lab-register')).toBeDisabled();
      await page.getByTestId('lab-pred-predicate').check();
      await expect(page.getByTestId('lab-register')).toBeEnabled();
      await page.getByTestId('lab-register').focus();
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('lab-status')).toContainText('Predicción registrada');
      await expect(page.getByTestId('lab-pred-rows')).toBeDisabled();
      await expect(page.getByTestId('lab-run')).toBeEnabled();
      await expect(page.getByTestId('lab-result')).toHaveCount(0);
      await page.getByTestId('lab-run').click();
      const e = labExecute(DEFAULT_LAB_REQUEST, DEFAULT_LAB_SCENARIO);
      await expect(page.getByTestId('lab-result')).toBeVisible();
      await expect(page.getByTestId('lab-v-predicate-rows')).toHaveText(fmt(e.predicateTransferred));
      await expect(page.getByTestId('lab-gen-records')).toContainText(`${fmt(e.generated.rows)} filas generadas`);
      await expect(page.getByTestId('lab-note')).toContainText(labNote(e, 1000, 'predicate').slice(0, 40));
      const first = await page.getByTestId('lab-gen-seed').textContent();
      expect(first).toContain(e.generated.sample.map(fmt).join(', '));
      // Cambiar un parámetro invalida el registro y el resultado.
      await page.getByTestId('lab-in-seed').fill('7');
      await expect(page.getByTestId('lab-view')).toHaveAttribute('data-registered', 'false');
      await expect(page.getByTestId('lab-result')).toHaveCount(0);
      // Mismo parámetro de nuevo, mismo resultado (la semilla es determinista).
      await page.getByTestId('lab-in-seed').fill('42');
      await run(page, 's.set({ labRegistered: true })');
      await run(page, 's.set({ labRan: true })');
      await expect(page.getByTestId('lab-gen-seed')).toHaveText(first!);
      // Valor fuera de rango: se muestran el solicitado y el aceptado.
      await page.getByTestId('lab-in-records').fill('50');
      await expect(page.getByTestId('lab-acc-records')).toHaveText('100');
      await expect(page.getByTestId('lab-adj-records')).toContainText('ajustado');
      await expect(page.locator('[data-testid="lab-params"] tr[data-key="records"]')).toHaveAttribute('data-adjusted', 'true');
      await expect(page.getByTestId('lab-adjustments')).toContainText('mínimo');
      expect(labAccept({ ...DEFAULT_LAB_REQUEST, records: 50 }).params.records).toBe(100);
      // Fuente caída: el escenario no entrega cifra.
      await page.getByTestId('lab-down-erp').check();
      await run(page, 's.set({ labPredRows: 5, labPredBest: "none" }); s.set({ labRegistered: true }); s.set({ labRan: true })');
      await expect(page.getByTestId('lab-scenario')).toContainText('FALLIDO');
      await page.getByTestId('lab-reset').click();
      await expect(page.getByTestId('lab-status')).toContainText('Sin registrar');
      expect(errors).toEqual([]);
    });

    test('glosario: el botón del módulo se ofrece, con candado solo muestra definiciones y no hay violaciones de accesibilidad', async ({ page }) => {
      for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await open(page);
        await expect(page.getByTestId('glossary-open')).toBeVisible();
        await page.getByTestId('glossary-open').click();
        await page.getByTestId('glossary').waitFor();
        await expect(page.locator('.glossary-list')).toContainText('Federación');
        const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('glossary')).toHaveCount(0);
      }
      await open(page, 'm.setMode("evaluation", "clave")');
      await page.getByTestId('glossary-open').click();
      await expect(page.getByTestId('glossary')).toContainText('solo definiciones');
      await expect(page.locator('[data-testid="glossary"] dd small')).toHaveCount(0);
    });

    test('el panel docente muestra notas extensas en los 16 capítulos', async ({ page }) => {
      await open(page);
      for (const id of Array.from({ length: 16 }, (_, i) => i + 1)) {
        await run(page, `s.setChapter(${id}); s.set({ teacher: true, teacherTab: "notes" })`);
        await expect(page.getByTestId('teacher-guide'), `capítulo ${id}`).toContainText('Errores frecuentes');
        await expect(page.getByTestId('teacher-guide')).toContainText('Cómo evaluar');
      }
    });

    test('con el candado y un estado no predeterminado, los capítulos 13 a 16 no filtran su lectura', async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1920, height: 1080 });
      await open(page);
      const labReq = { ...DEFAULT_LAB_REQUEST, records: 50 };
      const lab = labExecute(labReq, { ...DEFAULT_LAB_SCENARIO, down: ['erp'] });
      const denied = securityFor('analista', 'clientes', 'federation', 'none');
      const cases: { setup: string; texts: string[]; visible: string[]; absent?: string[] }[] = [
        { setup: 's.setChapter(13); s.set({ secRequest: "clientes" })', texts: [securityNote('Analista comercial', denied, []), ...denied.outcome.decision.reasons], visible: ['sec-decision', 'sec-result', 'sec-optimization', 'sec-cache'] },
        { setup: 's.setChapter(13); s.set({ secRole: "gestor-bogota", secRequest: "ventas" })', texts: [securityNote('Gestor regional (Bogotá)', securityFor('gestor-bogota', 'ventas', 'federation', 'none'), optimizationRows('gestor-bogota', 'ventas'))], visible: ['sec-decision', 'sec-table'] },
        { setup: 's.setChapter(14); s.set({ lineageScenario: "cambio", lineageGroup: "Sin correspondencia" })', texts: [lineageNote(lineageFor('federation', 'left', 'cambio', 'Sin correspondencia'), 'ventas', 'cambio')], visible: ['lin-value', 'lin-provenance', 'lin-versions', 'lin-execution'] },
        { setup: 's.setChapter(15); s.set({ hybridCriterion: "latency" })', texts: [hybridNote('latency', hybridOptions())], visible: ['hybrid-table'] },
        {
          setup: 's.setChapter(16); s.set({ labReq: { ...s.labReq, records: 50 }, labDown: ["erp"], labPredRows: 100, labPredBest: "predicate" }); s.set({ labRegistered: true }); s.set({ labRan: true })',
          texts: [labNote(lab, 100, 'predicate'), lab.lab.insight], visible: ['lab-params', 'lab-prediction'], absent: ['lab-result', 'lab-note'],
        },
      ];
      for (const c of cases) {
        await run(page, `m.setMode("exploration", "clave"); ${c.setup}; m.setMode("evaluation", "clave")`);
        const text = await corpus(page);
        for (const t of c.texts) if (t.length > 12) expect(text, c.setup).not.toContain(norm(t));
        for (const id of c.visible) await expect(page.getByTestId(id).first(), `${c.setup}/${id}`).toBeVisible();
        for (const id of c.absent ?? []) await expect(page.getByTestId(id), `${c.setup}/${id}`).toHaveCount(0);
      }
      // En el laboratorio con candado, lo generado no se muestra (solo el solicitado y el aceptado).
      await expect(page.getByTestId('lab-gen-records')).toHaveText('—');
      await run(page, 'm.unlockAnswers("clave")');
      await expect(page.getByTestId('lab-result')).toBeVisible();
      await expect(page.getByTestId('lab-note')).toBeVisible();
    });
  });

  test.describe('correcciones de las revisiones independientes', () => {
    test('R3-01 y R3-05: a 1280×720 con Código y Métricas, lo estimado se ve entero, no queda tapado y las métricas ocupan como mucho ~30 % del alto', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, 's.setChapter(1); p.seek(6); s.set({ showSide: true, showMetrics: true, sideTab: "code" })');
      const est = page.locator('[data-testid="metrics"] section[data-kind="estimated"]');
      await expect(est).toBeVisible();
      const geo = await page.evaluate(() => {
        const e = document.querySelector('[data-testid="metrics"] section[data-kind="estimated"]') as HTMLElement;
        const side = document.querySelector('.side-col') as HTMLElement;
        const metrics = document.querySelector('[data-testid="metrics"]') as HTMLElement;
        const stage = document.querySelector('.stage-col') as HTMLElement;
        const r = e.getBoundingClientRect();
        const s = side.getBoundingClientRect();
        // Cada punto de la franja de «Estimado por el modelo» debe pertenecer a las métricas (no al panel lateral).
        const probes = [[r.left + 4, r.top + 4], [r.right - 4, r.top + 4], [r.left + r.width / 2, r.top + r.height / 2], [r.right - 4, r.bottom - 4]];
        const covered = probes.filter(([x, y]) => { const t = document.elementFromPoint(x, y); return !t || !metrics.contains(t); }).length;
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, sideLeft: s.left, covered, vw: window.innerWidth, vh: window.innerHeight, mh: metrics.getBoundingClientRect().height, sh: stage.getBoundingClientRect().height };
      });
      expect(geo.covered).toBe(0);
      expect(geo.right).toBeLessThanOrEqual(geo.sideLeft + 1);
      expect(geo.left).toBeGreaterThanOrEqual(0);
      expect(geo.bottom).toBeLessThanOrEqual(geo.vh);
      expect(geo.mh / geo.sh).toBeLessThanOrEqual(0.32);
      await expect(page.getByTestId('e-latency')).toBeVisible();
      await expect(page.locator('[data-testid="metrics"] .badge-kind[data-kind="estimated"]')).toContainText('Estimado por el modelo');
    });

    test('VF-01: en Presentación a 1280×720 y 1366×768 el bloque «Estimado» no queda recortado dentro de las métricas', async ({ page }) => {
      for (const [w, h] of [[1280, 720], [1366, 768]] as const) {
        for (const ch of [1, 15]) {
          await page.setViewportSize({ width: w, height: h });
          await open(page, `s.setChapter(${ch}); p.seek(6); s.set({ showSide: true, showMetrics: true, sideTab: "code" }); m.setMode("presentation")`);
          await expect(page.locator('.app')).toHaveAttribute('data-mode', 'presentation');
          const est = page.locator('[data-testid="metrics"] section[data-kind="estimated"]');
          await expect(est).toBeVisible();
          const g = await page.evaluate(() => {
            const e = document.querySelector('[data-testid="metrics"] section[data-kind="estimated"]') as HTMLElement;
            const wrap = e.closest('.metric-wrap') as HTMLElement;
            const r = e.getBoundingClientRect();
            const c = wrap.getBoundingClientRect();
            return { overflow: wrap.scrollHeight - wrap.clientHeight, top: r.top, bottom: r.bottom, wTop: c.top, wBottom: c.bottom, vh: window.innerHeight };
          });
          const at = `${w}×${h} cap. ${ch}`;
          expect(g.overflow, at).toBeLessThanOrEqual(1);
          expect(g.top, at).toBeGreaterThanOrEqual(g.wTop - 1);
          expect(g.bottom, at).toBeLessThanOrEqual(g.wBottom + 1);
          expect(g.bottom, at).toBeLessThanOrEqual(g.vh);
        }
      }
    });

    test('R4-02, R4-03, R4-05 y R4-01: con candado los capítulos 6, 9 y 15 no exponen veredictos, data-* ni el nombre de la variante', async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width: 1920, height: 1080 });
      await open(page);
      const cases: { setup: string; absent: string[]; present: string[] }[] = [
        {
          setup: 's.setChapter(6); s.setVariant("semantic-unsafe"); s.set({ stage: "transfer" })',
          absent: ['data-match=', 'data-state=', 'data-unsafe=', 'data-variant=', 'semantic-unsafe', 'Semántica distinta: delegación insegura', 'no coincide con la referencia', 'configuración insegura', 'ignoreSemantics', 'sobra: la referencia'],
          present: ['Referencia: ventas'],
        },
        {
          setup: 's.setChapter(9); s.set({ freshnessId: "copia-vieja", stage: "freshness" })',
          absent: ['data-consistent=', 'data-stale=', 'data-variant=', 'desactualizada', 'Lecturas coordinadas', 'Instantánea consistente ✕'],
          present: ['Versión leída', 'Modificada en'],
        },
        {
          setup: 's.setChapter(15); s.set({ hybridCriterion: "bytes" })',
          absent: ['data-best=', 'mejor cifra', 'no es la mejor'],
          present: ['Latencia de carga'],
        },
      ];
      for (const c of cases) {
        await run(page, `m.setMode("exploration", "clave"); ${c.setup}; m.setMode("evaluation", "clave")`);
        const text = await corpus(page);
        for (const a of c.absent) expect(text, `${c.setup} no debe contener «${a}»`).not.toContain(a);
        for (const p of c.present) expect(text, `${c.setup} debe contener «${p}»`).toContain(p);
        // Sin candado esas mismas marcas sí existen (la prueba falla si el candado no las oculta).
        await run(page, 'm.unlockAnswers("clave")');
        const open = await corpus(page);
        expect(c.absent.some((a) => open.includes(a)), `${c.setup}: sin candado debe haber alguna de las marcas`).toBe(true);
      }
    });

    test('R3-02: la vista de joins muestra las estrategias y los sistemas en español', async ({ page }) => {
      await open(page, 's.setChapter(8); s.set({ stage: "joins", joinCase: "escenario", joinStrategy: "delegated" })');
      const text = await page.getByTestId('joins-view').innerText();
      for (const en of ['centralized', 'ship-small', 'repartition', 'delegated', ' fed ', '→ fed ']) expect(text.toLowerCase(), en).not.toContain(en);
      expect(text).toContain('Centralizado');
      expect(text).toContain('Motor federado');
    });

    test('R3-04 y R3-10: fuera del plan, el reloj y el código se rotulan como plan del escenario; el laboratorio no dice «SIN EJECUTAR»', async ({ page }) => {
      await open(page, 's.setChapter(13)');
      await expect(page.getByTestId('sim-time')).toContainText('Plan del escenario');
      await expect(page.getByTestId('status')).not.toContainText('SIN EJECUTAR');
      await run(page, 's.setChapter(1)');
      await expect(page.getByTestId('status')).toContainText('SIN EJECUTAR');
      await run(page, 's.setChapter(16)');
      await expect(page.getByTestId('status')).toHaveCount(0);
      expect(await page.locator('.app-header').innerText()).not.toContain('SIN EJECUTAR');
      await run(page, 's.setChapter(6); s.set({ stage: "transfer", showSide: true, sideTab: "code" })');
      await expect(page.locator('.side-body')).toContainText('plan del escenario');
    });

    test('R4-07: el código del capítulo 13 sale de la consulta efectiva del rol y anota la política', async ({ page }) => {
      await open(page, 's.setChapter(13); s.set({ secRole: "gestor-bogota", secRequest: "ventas", showSide: true, sideTab: "code", codeKind: "sql" })');
      await expect(page.locator('.side-body')).toContainText('Filtrado por fila');
      await expect(page.locator('.side-body')).toContainText('Bogot');
      await run(page, 's.set({ secRole: "analista" })');
      await expect(page.locator('.side-body')).not.toContainText('Filtrado por fila');
      await run(page, 's.set({ secRequest: "clientes" })');
      await expect(page.locator('.side-body')).toContainText('Denegada antes de planificar');
    });

    test('R3-03: la presentación amplía la tipografía al menos 1,2 veces y el capítulo 8 oculta pares y cardinalidades', async ({ page }) => {
      await page.setViewportSize({ width: 1280, height: 720 });
      await open(page, 's.setChapter(8); s.set({ stage: "joins" })');
      const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.app') as Element).fontSize));
      const base = await size();
      await run(page, 'm.setMode("presentation")');
      const big = await size();
      expect(big / base).toBeGreaterThanOrEqual(1.19);
      await expect(page.locator('.joins section[aria-label="Pares emparejados"]')).toBeHidden();
      await expect(page.locator('.joins section[aria-label="Cardinalidades"]')).toBeHidden();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1 || document.documentElement.scrollHeight > window.innerHeight + 1);
      expect(overflow).toBe(false);
    });
  });

  test('capturas de documentación (capítulos 3, 4, 5, 6, 8, 9, 10, 11, 12, 13, 14, 15 y 16 a 1920×1080, solo Chromium)', async ({ page, browserName }) => {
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
    await run(page, 's.setChapter(6); s.setVariant("semantic-unsafe"); s.set({ showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-6-semantica-distinta.png');
    await run(page, 's.setChapter(9); s.set({ freshnessId: "versiones-distintas", showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-9-vigencia-y-consistencia.png');
    await run(page, 's.setChapter(10); s.set({ cachePolicy: "ttl", cacheTtl: 100, materialization: "parcial", showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-10-cache-y-materializacion.png');
    await run(page, 's.setChapter(11); s.setVariant("delegated"); s.set({ costRequest: { ...s.costRequest, cacheHitPct: 150 }, showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-11-rendimiento-y-costos.png');
    await run(page, 's.setChapter(12); s.set({ availDown: ["erp"], availPolicy: "partial", incidentId: 17, showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-12-disponibilidad.png');
    await run(page, 's.setChapter(13); s.set({ secRole: "gestor-bogota", showSide: true, showMetrics: false }); s.setVariant("delegated")');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-13-seguridad-y-privacidad.png');
    await run(page, 's.setChapter(14); s.set({ lineageScenario: "cambio", showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-14-gobernanza-y-linaje.png');
    await run(page, 's.setChapter(15); s.set({ hybridCriterion: "stale", showSide: true, showMetrics: false })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-15-arquitecturas-hibridas.png');
    await run(page, 's.setChapter(16); s.set({ labReq: { ...s.labReq, records: 50 }, labPredRows: 1000, labPredBest: "predicate", showSide: true, showMetrics: false }); s.set({ labRegistered: true }); s.set({ labRan: true })');
    await page.waitForTimeout(500);
    await saveShot(page, 'docs/capturas/integration-vs-federation/capitulo-16-laboratorio.png');
  });
});