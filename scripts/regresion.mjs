#!/usr/bin/env node
/**
 * Ejecutor de la regresión por niveles (docs/metodologia-agentes.md, «Regresión por niveles (desde la Fase 9)»).
 *
 *   node scripts/regresion.mjs <n1|n2|n3|n4|n5> [--modules a,b] [--browsers chromium,webkit] [--workers N] [--base <commit>]
 *
 * - Los specs se pasan a Playwright nombrados uno a uno (nunca globs: un glob se interpreta como regex).
 * - Vitest corre completo en todos los niveles; `tsc` solo en n5. Sin reintentos (retries 0): las repeticiones se
 *   hacen a mano y se registran aparte.
 * - Al arrancar se valida que cada e2e/*.spec.ts y tests/*.test.ts pertenezca a exactamente un grupo; si no, falla.
 * - La evidencia queda en regresion-out/<nivel>-<commit corto>-<timestamp>/ (resumen.json y resumen.md).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const E2E_DIR = join(ROOT, 'e2e');
const TESTS_DIR = join(ROOT, 'tests');

// ---------------------------------------------------------------------------------------------------------------------
// Grupos. `names` son nombres exactos (sin sufijo); `prefixes` aceptan «p» y «p-*». Un archivo debe caer en un solo grupo.
// Para un simulador nuevo: añadir un grupo con su `dir` (carpeta de src/simulations) y su prefijo.
// ---------------------------------------------------------------------------------------------------------------------
const GROUPS = [
  {
    id: 'batch-vs-streaming', aliases: ['bvs'], dir: 'batch-vs-streaming',
    e2e: { names: ['a11y', 'app', 'axe', 'evaluation', 'layout', 'legibility', 'phase2', 'review2'] },
    unit: { names: ['engine', 'phase2'] },
  },
  {
    id: 'plataforma', aliases: ['platform'], dir: null,
    e2e: { names: ['library', 'shell', 'motion', 'smoke', 'g03-bundle'] },
    unit: { names: ['platform', 'extensibility', 'shell-contracts', 'motion', 'public-catalog', 'router-replace'], prefixes: ['shared', 'links'] },
  },
  { id: 'etl-vs-elt', aliases: ['etl'], dir: 'etl-vs-elt', e2e: { prefixes: ['etl'] }, unit: { prefixes: ['etl'] } },
  { id: 'data-quality', aliases: ['dq'], dir: 'data-quality', e2e: { prefixes: ['dq'] }, unit: { prefixes: ['dq'] } },
  { id: 'integration-vs-federation', aliases: ['ivf'], dir: 'integration-vs-federation', e2e: { prefixes: ['ivf'] }, unit: { prefixes: ['ivf'] } },
  { id: 'medallion', aliases: ['med'], dir: 'medallion', e2e: { prefixes: ['medallion'] }, unit: { prefixes: ['medallion'] } },
  { id: 'change-data-capture', aliases: ['cdc'], dir: 'change-data-capture', e2e: { prefixes: ['cdc'] }, unit: { prefixes: ['cdc'] } },
  { id: 'warehouse-lake-lakehouse', aliases: ['wll'], dir: 'warehouse-lake-lakehouse', e2e: { prefixes: ['wll'] }, unit: { prefixes: ['wll'] } },
  { id: 'data-lineage', aliases: ['dl'], dir: 'data-lineage', e2e: { prefixes: ['dl'] }, unit: { prefixes: ['dl'] } },
  { id: 'data-governance', aliases: ['dg'], dir: 'data-governance', e2e: { prefixes: ['dg'] }, unit: { prefixes: ['dg'] } },
];
const PLATFORM = 'plataforma';

/** Specs de los niveles transversales (N1 y N2). */
const N1_SPECS = ['smoke', 'library'];
const N2_SPECS = ['shell', 'motion', 'library', 'legibility', 'g03-bundle'];

const matches = (rule, base) => (rule?.names ?? []).includes(base) || (rule?.prefixes ?? []).some((p) => base === p || base.startsWith(`${p}-`));

const listFiles = (dir, suffix) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(suffix)).sort() : []);
const specFiles = () => listFiles(E2E_DIR, '.spec.ts');
const testFiles = () => listFiles(TESTS_DIR, '.test.ts');
const baseOf = (file) => file.replace(/\.(spec|test)\.ts$/, '').replace(/\.ts$/, '');

/** Reparto de archivos por grupo; devuelve también los que no caen en ninguno o caen en varios. */
function assign() {
  const byGroup = new Map(GROUPS.map((g) => [g.id, { e2e: [], unit: [] }]));
  const unassigned = [];
  const ambiguous = [];
  for (const [kind, files, ruleKey] of [['e2e', specFiles(), 'e2e'], ['unit', testFiles(), 'unit']]) {
    for (const file of files) {
      const owners = GROUPS.filter((g) => matches(g[ruleKey], baseOf(file)));
      if (owners.length === 0) unassigned.push(`${kind === 'e2e' ? 'e2e' : 'tests'}/${file}`);
      else if (owners.length > 1) ambiguous.push(`${kind === 'e2e' ? 'e2e' : 'tests'}/${file} -> ${owners.map((g) => g.id).join(', ')}`);
      else byGroup.get(owners[0].id)[kind].push(file);
    }
  }
  // Nombres exactos que ya no existen (entrada obsoleta de la lista explícita).
  const stale = [];
  for (const g of GROUPS) {
    for (const [ruleKey, files, folder] of [['e2e', specFiles().map(baseOf), 'e2e'], ['unit', testFiles().map(baseOf), 'tests']]) {
      for (const n of g[ruleKey].names ?? []) if (!files.includes(n)) stale.push(`${folder}/${n} (grupo ${g.id})`);
    }
  }
  return { byGroup, unassigned, ambiguous, stale };
}

function validateAssignment() {
  const a = assign();
  const problems = [];
  if (a.unassigned.length) problems.push(`Archivos sin grupo (quedarían fuera de N5). Añádalos a GROUPS en scripts/regresion.mjs:\n  - ${a.unassigned.join('\n  - ')}`);
  if (a.ambiguous.length) problems.push(`Archivos en más de un grupo:\n  - ${a.ambiguous.join('\n  - ')}`);
  if (a.stale.length) problems.push(`Entradas de GROUPS que ya no existen:\n  - ${a.stale.join('\n  - ')}`);
  if (problems.length) {
    console.error(`\nERROR de asignación de specs/tests:\n${problems.join('\n')}\n`);
    process.exit(2);
  }
  return a;
}

// ---------------------------------------------------------------------------------------------------------------------
// Argumentos
// ---------------------------------------------------------------------------------------------------------------------
function parseArgs(argv) {
  const out = { level: null, modules: null, browsers: ['chromium', 'webkit'], workers: 2, base: null, validateOnly: false };
  const args = [...argv];
  while (args.length) {
    const a = args.shift();
    const val = () => { const v = args.shift(); if (!v || v.startsWith('--')) fail(`Falta el valor de ${a}`); return v; };
    if (a === '--modules') out.modules = val().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--browsers') out.browsers = val().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--workers') { out.workers = Number(val()); if (!Number.isInteger(out.workers) || out.workers < 1) fail('--workers debe ser un entero >= 1'); }
    else if (a === '--base') out.base = val();
    else if (a === '--validate') out.validateOnly = true;
    else if (/^n[1-5]$/.test(a) && !out.level) out.level = a;
    else fail(`Argumento desconocido: ${a}`);
  }
  const known = ['chromium', 'webkit', 'firefox'];
  for (const b of out.browsers) if (!known.includes(b)) fail(`Navegador no válido: ${b} (${known.join(', ')})`);
  return out;
}
function fail(msg) { console.error(`ERROR: ${msg}\nUso: node scripts/regresion.mjs <n1..n5> [--modules a,b] [--browsers chromium,webkit] [--workers N] [--base <commit>] | --validate`); process.exit(2); }

const groupByName = (name) => GROUPS.find((g) => g.id === name || g.aliases.includes(name));

// ---------------------------------------------------------------------------------------------------------------------
// Git
// ---------------------------------------------------------------------------------------------------------------------
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
function gitInfo() {
  const head = git('rev-parse', 'HEAD');
  const status = git('status', '--porcelain');
  const commit = head.status === 0 ? head.stdout.trim() : 'desconocido';
  return { commit, short: commit.slice(0, 8), dirty: status.status === 0 ? status.stdout.trim().length > 0 : null };
}

/** n4: grupos afectados por `git diff --name-only <base>..HEAD`. Devuelve { ids, all, reasons }. */
function affectedGroups(base, assignment) {
  const diff = git('diff', '--name-only', `${base}..HEAD`);
  if (diff.status !== 0) fail(`git diff ${base}..HEAD falló: ${diff.stderr.trim()}`);
  const files = diff.stdout.split(/\r?\n/).filter(Boolean);
  const ids = new Set();
  const reasons = [];
  let all = false;
  const everything = (why) => { all = true; reasons.push(why); };
  for (const f of files) {
    let m;
    if (/^src\/(shared|platform|styles)\//.test(f)) everything(`${f} (compartido: plataforma + todos)`);
    else if ((m = f.match(/^src\/simulations\/([^/]+)\//))) {
      const g = GROUPS.find((x) => x.dir === m[1]);
      if (g) ids.add(g.id);
      else everything(`${f} (carpeta sin grupo en GROUPS: se ejecuta todo)`);
    } else if (/^(vite\.config\.ts|playwright\.config\.ts|tsconfig[^/]*\.json|package(-lock)?\.json|index\.html)$/.test(f)) everything(`${f} (configuración global)`);
    else if (f === 'e2e/helpers.ts') everything(`${f} (ayudante común de E2E)`);
    else if ((m = f.match(/^(e2e|tests)\/([^/]+)$/)) || (m = f.match(/^(tests)\/fixtures\//))) {
      if (!m[2]) { ids.add(PLATFORM); continue; }
      const base = baseOf(m[2]);
      const kind = m[1] === 'e2e' ? 'e2e' : 'unit';
      const owner = GROUPS.find((g) => matches(g[kind], base)) ?? GROUPS.find((g) => matches(g.unit, base) || matches(g.e2e, base));
      if (owner) ids.add(owner.id);
    }
  }
  if (all) for (const g of GROUPS) ids.add(g.id);
  void assignment;
  return { ids: [...ids], all, reasons, changed: files.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// Selección de specs por nivel
// ---------------------------------------------------------------------------------------------------------------------
function plan(opts, assignment) {
  const allSpecs = specFiles().map((f) => `e2e/${f}`);
  const specsOf = (ids) => ids.flatMap((id) => assignment.byGroup.get(id).e2e.map((f) => `e2e/${f}`));
  const named = (names) => names.map((n) => `e2e/${n}.spec.ts`).filter((f) => allSpecs.includes(f));
  const notes = [];
  let specs;
  let runTsc = false;
  let groups = [];
  switch (opts.level) {
    case 'n1': specs = named(N1_SPECS); break;
    case 'n2': specs = named(N2_SPECS); break;
    case 'n3': {
      if (!opts.modules?.length) fail('n3 exige --modules <a,b> (módulo nuevo o módulos a cerrar)');
      groups = opts.modules.map((m) => groupByName(m) ?? fail(`Módulo desconocido: ${m}. Grupos: ${GROUPS.map((g) => `${g.id} (${g.aliases.join(', ')})`).join('; ')}`)).map((g) => g.id);
      specs = specsOf(groups);
      break;
    }
    case 'n4': {
      if (!opts.base) fail('n4 exige --base <commit> (la última N5 cerrada)');
      const aff = affectedGroups(opts.base, assignment);
      groups = aff.ids;
      specs = specsOf(groups);
      notes.push(`git diff --name-only ${opts.base}..HEAD: ${aff.changed} archivos`);
      if (aff.reasons.length) notes.push(`Disparadores de ejecución total: ${aff.reasons.slice(0, 10).join('; ')}${aff.reasons.length > 10 ? '; …' : ''}`);
      if (!specs.length) notes.push('Ningún simulador afectado: solo se ejecuta Vitest completo.');
      break;
    }
    case 'n5': specs = allSpecs; runTsc = true; groups = GROUPS.map((g) => g.id); break;
    default: fail('Indique el nivel: n1, n2, n3, n4 o n5');
  }
  // Sin duplicados y en orden estable.
  specs = [...new Set(specs)].sort();
  return { specs, runTsc, groups, notes };
}

// ---------------------------------------------------------------------------------------------------------------------
// Ejecución de etapas
// ---------------------------------------------------------------------------------------------------------------------
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
function runStage(name, args, env = {}) {
  console.log(`\n=== ${name}: npx ${args.join(' ')}`);
  const t0 = Date.now();
  const quoted = args.map((a) => (/\s/.test(a) ? `"${a}"` : a));
  const r = spawnSync(NPX, quoted, { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  return { name, exitCode: r.status ?? (r.error ? 1 : -1), seconds: round((Date.now() - t0) / 1000), error: r.error?.message };
}
const round = (n) => Math.round(n * 10) / 10;
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };

function parsePlaywright(json) {
  const tests = [];
  const files = new Set();
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      files.add((spec.file ?? suite.file ?? '').replace(/\\/g, '/'));
      for (const t of spec.tests ?? []) {
        const skipNote = (t.annotations ?? []).find((a) => a.type === 'skip' || a.type === 'fixme');
        tests.push({
          file: (spec.file ?? '').replace(/\\/g, '/'),
          title: [...titles, spec.title].join(' › '),
          project: t.projectName,
          status: t.status, // expected | unexpected | flaky | skipped
          reason: skipNote?.description ?? null,
          durationMs: (t.results ?? []).reduce((s, r) => s + (r.duration ?? 0), 0),
          error: t.status === 'unexpected' || t.status === 'flaky' ? (t.results?.find((r) => r.error)?.error?.message ?? '').split('\n').slice(0, 4).join(' | ').slice(0, 400) : null,
        });
      }
    }
    for (const s of suite.suites ?? []) walk(s, s.file && s.title === s.file ? titles : [...titles, s.title]);
  };
  for (const s of json?.suites ?? []) walk(s, s.file && s.title === s.file ? [] : [s.title]);
  return { tests, files: [...files] };
}

function parseVitest(json) {
  const tests = [];
  for (const f of json?.testResults ?? []) {
    const file = (f.name ?? '').replace(/\\/g, '/').replace(`${ROOT.replace(/\\/g, '/')}/`, '');
    if (!f.assertionResults?.length && f.status === 'failed') tests.push({ file, title: '(el archivo no se pudo cargar)', status: 'failed', error: (f.message ?? '').slice(0, 400) });
    for (const a of f.assertionResults ?? []) {
      tests.push({ file, title: a.fullName ?? a.title, status: a.status, error: a.status === 'failed' ? (a.failureMessages ?? []).join(' | ').split('\n').slice(0, 4).join(' | ').slice(0, 400) : null });
    }
  }
  return tests;
}

// ---------------------------------------------------------------------------------------------------------------------
// Principal
// ---------------------------------------------------------------------------------------------------------------------
const opts = parseArgs(process.argv.slice(2));
const assignment = validateAssignment();

const counts = [...assignment.byGroup].map(([id, v]) => ({ id, e2e: v.e2e.length, unit: v.unit.length }));
if (opts.validateOnly || !opts.level) {
  console.log('Asignación válida: todos los specs y tests pertenecen a un grupo.');
  console.table(counts);
  console.log(`Total: ${counts.reduce((s, c) => s + c.e2e, 0)} specs E2E, ${counts.reduce((s, c) => s + c.unit, 0)} archivos de Vitest.`);
  if (!opts.level) process.exit(opts.validateOnly ? 0 : 2);
  process.exit(0);
}

const info = gitInfo();
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
const outDirRel = `regresion-out/${opts.level}-${info.short}-${stamp}`;
const outDir = join(ROOT, outDirRel);
const selection = plan(opts, assignment);
mkdirSync(outDir, { recursive: true });
console.log(`Nivel ${opts.level.toUpperCase()} · commit ${info.short}${info.dirty ? ' (árbol con cambios)' : ''} · navegadores ${opts.browsers.join('+')} · workers ${opts.workers}`);
console.log(`Specs E2E (${selection.specs.length}):\n  ${selection.specs.join('\n  ') || '(ninguno)'}`);
for (const n of selection.notes) console.log(`Nota: ${n}`);
console.log(`Salida: ${outDirRel}`);

const stages = [];
if (selection.runTsc) stages.push(runStage('tsc', ['tsc', '--noEmit']));

const vitestJson = join(outDir, 'vitest.json');
stages.push(runStage('vitest', ['vitest', 'run', '--reporter=default', '--reporter=json', `--outputFile.json=${vitestJson}`]));

const pwJson = join(outDir, 'playwright.json');
if (selection.specs.length) {
  const pwArgs = ['playwright', 'test', ...opts.browsers.map((b) => `--project=${b}`), `--workers=${opts.workers}`, '--retries=0', '--reporter=dot,json', ...selection.specs];
  stages.push(runStage('playwright', pwArgs, { PLAYWRIGHT_JSON_OUTPUT_FILE: pwJson }));
}

// ---- Resumen
const vt = parseVitest(readJson(vitestJson));
const pw = parsePlaywright(readJson(pwJson));
const pwStage = stages.find((s) => s.name === 'playwright');
const vtStage = stages.find((s) => s.name === 'vitest');
const tscStage = stages.find((s) => s.name === 'tsc');

const bucket = (list, ok, skipped, failed) => ({
  passed: list.filter((t) => ok.includes(t.status)),
  skipped: list.filter((t) => skipped.includes(t.status)),
  failed: list.filter((t) => failed.includes(t.status)),
});
const vtB = bucket(vt, ['passed'], ['skipped', 'pending', 'todo'], ['failed']);
const pwB = bucket(pw.tests, ['expected'], ['skipped'], ['unexpected']);
const flaky = pw.tests.filter((t) => t.status === 'flaky');

// Comprobación: los specs ejecutados son exactamente los pedidos (un nombre que no coincidiera deja un spec fuera).
// El JSON de Playwright da la ruta relativa a testDir (`library.spec.ts`); se normaliza a `e2e/library.spec.ts`.
const ran = new Set(pw.files.filter(Boolean).map((f) => `e2e/${f.replace(/^.*?e2e\//, '')}`));
const notRun = selection.specs.filter((s) => !ran.has(s));
const unexpectedRun = [...ran].filter((s) => !selection.specs.includes(s));

const failures = [];
if (tscStage && tscStage.exitCode !== 0) failures.push('tsc terminó con errores');
if (vtStage.exitCode !== 0) failures.push('Vitest terminó con fallos');
if (pwStage && pwStage.exitCode !== 0) failures.push('Playwright terminó con fallos');
if (selection.specs.length && !pwStage) failures.push('Playwright no se ejecutó');
if (selection.specs.length && notRun.length) failures.push(`Specs pedidos que no aparecen en el JSON de Playwright: ${notRun.join(', ')}`);
if (unexpectedRun.length) failures.push(`Specs ejecutados que no se pidieron: ${unexpectedRun.join(', ')}`);
if (!vt.length) failures.push('Sin resultados de Vitest (JSON ausente o vacío)');
const result = failures.length ? 'FALLA' : 'OK';

const slim = (t) => ({ file: t.file, title: t.title, ...(t.project ? { project: t.project } : {}), ...(t.reason ? { reason: t.reason } : {}), ...(t.error ? { error: t.error } : {}) });
const summary = {
  level: opts.level,
  result,
  commit: info.commit,
  dirtyTree: info.dirty,
  startedAt: new Date().toISOString(),
  options: { modules: opts.modules, browsers: opts.browsers, workers: opts.workers, base: opts.base, retries: 0 },
  groups: selection.groups,
  notes: selection.notes,
  specs: selection.specs,
  stages: stages.map((s) => ({ name: s.name, exitCode: s.exitCode, seconds: s.seconds })),
  vitest: { files: new Set(vt.map((t) => t.file)).size, passed: vtB.passed.length, skipped: vtB.skipped.map(slim), failed: vtB.failed.map(slim) },
  playwright: {
    passed: pwB.passed.length,
    skipped: pwB.skipped.map(slim),
    failed: pwB.failed.map(slim),
    flaky: flaky.map(slim),
    specsNotRun: notRun,
  },
  problems: failures,
  outDir: outDirRel,
};
writeFileSync(join(outDir, 'resumen.json'), JSON.stringify(summary, null, 2));

const list = (items, fmt) => (items.length ? items.map(fmt).join('\n') : '- ninguna');
const md = `# Regresión ${opts.level.toUpperCase()} · ${result}

- Commit: \`${info.commit}\`${info.dirty ? ' (**árbol con cambios sin confirmar**)' : ' (árbol limpio)'}
- Navegadores: ${opts.browsers.join(', ')} · workers: ${opts.workers} · retries: 0
${opts.modules ? `- Módulos: ${opts.modules.join(', ')}\n` : ''}${opts.base ? `- Base (n4): \`${opts.base}\`\n` : ''}${selection.notes.map((n) => `- ${n}\n`).join('')}
## Duración por etapa
| Etapa | Salida | Segundos |
|---|---|---|
${stages.map((s) => `| ${s.name} | ${s.exitCode} | ${s.seconds} |`).join('\n')}

## Vitest (completo)
Aprobadas: ${vtB.passed.length} · omitidas: ${vtB.skipped.length} · fallidas: ${vtB.failed.length} · archivos: ${summary.vitest.files}

## Playwright (${selection.specs.length} specs)
Aprobadas: ${pwB.passed.length} · omitidas: ${pwB.skipped.length} · fallidas: ${pwB.failed.length} · flaky: ${flaky.length}

### Omitidas
${list(pwB.skipped, (t) => `- [${t.project}] ${t.file} › ${t.title}${t.reason ? ` — ${t.reason}` : ' — sin motivo registrado'}`)}

### Fallidas
${list(pwB.failed, (t) => `- [${t.project}] ${t.file} › ${t.title}${t.error ? `\n  - ${t.error}` : ''}`)}

### Flaky (pasó tras reintento)
${list(flaky, (t) => `- [${t.project}] ${t.file} › ${t.title}`)}

### Vitest omitidas
${list(vtB.skipped, (t) => `- ${t.file} › ${t.title}`)}

### Vitest fallidas
${list(vtB.failed, (t) => `- ${t.file} › ${t.title}${t.error ? `\n  - ${t.error}` : ''}`)}

## Specs ejecutados
${selection.specs.map((s) => `- ${s}`).join('\n') || '- ninguno'}

## Problemas del ejecutor
${list(failures, (f) => `- ${f}`)}

Las repeticiones manuales de pruebas fallidas se registran aparte; este resumen refleja solo la ejecución única (retries 0).
`;
writeFileSync(join(outDir, 'resumen.md'), md);

console.log(`\n=== Resumen ${opts.level.toUpperCase()}: ${result}`);
for (const s of stages) console.log(`  ${s.name}: salida ${s.exitCode}, ${s.seconds} s`);
console.log(`  Vitest: ${vtB.passed.length} aprobadas, ${vtB.skipped.length} omitidas, ${vtB.failed.length} fallidas`);
console.log(`  Playwright: ${pwB.passed.length} aprobadas, ${pwB.skipped.length} omitidas, ${pwB.failed.length} fallidas, ${flaky.length} flaky`);
for (const f of failures) console.log(`  PROBLEMA: ${f}`);
console.log(`  Resumen: ${outDirRel}/resumen.md`);
process.exit(failures.length ? 1 : 0);
