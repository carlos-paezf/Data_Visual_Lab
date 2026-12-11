import { LINK_MODES, LINK_VALUE, SIMULATION_ID, simulationHref, type LinkMode } from '../shared/links/links';
import { metaOf, type CatalogEntry } from './contracts';

/**
 * Catálogo público `catalog.json` (docs/github-pages.md, «Esquema de catalog.json»). Se genera en el build desde
 * las fuentes canónicas: `CATALOG` (fichas y estado) y el manifiesto de cada módulo, que a su vez se deriva de sus
 * capítulos. No hay un catálogo paralelo mantenido a mano. No contiene preguntas, respuestas ni explicaciones.
 *
 * Los `href` son relativos al directorio del sitio (`./#/sim/...`): resolverlos con `new URL(href, urlDelCatalogo)`
 * da la dirección completa en cualquier despliegue (GitHub Pages, otro subdirectorio o local).
 */
export const PUBLIC_CATALOG_SCHEMA_VERSION = 1;

export interface PublicVariant { id: string; title: string; href: string }
export interface PublicChapter { id: string; title: string; objectives: string[]; href: string; variants: PublicVariant[] }
interface PublicSimulationBase { id: string; title: string; term: string; summary: string; topics: string[] }
export interface PublicAvailableSimulation extends PublicSimulationBase {
  status: 'available';
  href: string;
  modes: LinkMode[];
  chapters: PublicChapter[];
}
/** Planificada: se anuncia el tema, pero no es un recurso funcional (sin `href` ni capítulos). */
export interface PublicPlannedSimulation extends PublicSimulationBase { status: 'planned' }
export type PublicSimulation = PublicAvailableSimulation | PublicPlannedSimulation;

export interface PublicCatalog {
  schemaVersion: typeof PUBLIC_CATALOG_SCHEMA_VERSION;
  app: { name: string; version: string; commit: string | null };
  /** Plantillas de las rutas admitidas (informativas). */
  routes: Record<'library' | 'simulation' | 'chapter' | 'variant' | 'mode', string>;
  modes: LinkMode[];
  simulations: PublicSimulation[];
}

export const ROUTE_TEMPLATES: PublicCatalog['routes'] = {
  library: './#/',
  simulation: './#/sim/{simulation}',
  chapter: './#/sim/{simulation}?chapter={chapter}',
  variant: './#/sim/{simulation}?chapter={chapter}&variant={variant}',
  mode: './#/sim/{simulation}?chapter={chapter}&mode={mode}',
};

const rel = (fragment: string) => `./${fragment}`;

export async function buildPublicCatalog(catalog: readonly CatalogEntry[], app: PublicCatalog['app']): Promise<PublicCatalog> {
  const simulations: PublicSimulation[] = [];
  for (const entry of catalog) {
    const m = metaOf(entry);
    const base = { id: m.id, title: m.title, term: m.term, summary: m.summary, topics: [...m.topics] };
    if (entry.status === 'planned') { simulations.push({ ...base, status: 'planned' }); continue; }
    if (!entry.module.manifest) throw new Error(`catalog.json: el módulo «${m.id}» no declara manifiesto de enlaces`);
    const manifest = await entry.module.manifest();
    simulations.push({
      ...base,
      status: 'available',
      href: rel(simulationHref(m.id)),
      modes: [...manifest.modes],
      chapters: manifest.chapters.map((c) => ({
        id: c.id,
        title: c.title,
        objectives: [...c.objectives],
        href: rel(simulationHref(m.id, { chapter: c.id })),
        variants: c.variants.map((v) => ({ id: v.id, title: v.title, href: rel(simulationHref(m.id, { chapter: c.id, variant: v.id })) })),
      })),
    });
  }
  return { schemaVersion: PUBLIC_CATALOG_SCHEMA_VERSION, app, routes: ROUTE_TEMPLATES, modes: [...LINK_MODES], simulations };
}

/** Claves que nunca deben aparecer en el catálogo público (contenido de evaluación o del candado). */
const FORBIDDEN_KEYS = new Set(['answer', 'answers', 'why', 'misconceptions', 'questions', 'evalCode', 'code', 'solution']);

/** Valida un `catalog.json` ya parseado. Devuelve la lista de problemas (vacía si es válido). */
export function validatePublicCatalog(data: unknown): string[] {
  const errors: string[] = [];
  const err = (msg: string) => errors.push(msg);
  const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
  const str = (v: unknown, where: string) => { if (typeof v !== 'string' || v.trim() === '') err(`${where}: debe ser un texto no vacío`); };
  const walk = (v: unknown, path: string) => {
    if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
    else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (FORBIDDEN_KEYS.has(k)) err(`${path}.${k}: clave prohibida en el catálogo público`); walk(x, `${path}.${k}`); }
  };

  if (!isObj(data)) return ['el catálogo debe ser un objeto JSON'];
  walk(data, '$');
  if (data.schemaVersion !== PUBLIC_CATALOG_SCHEMA_VERSION) err(`schemaVersion debe ser ${PUBLIC_CATALOG_SCHEMA_VERSION}`);
  if (!isObj(data.app)) err('app: falta');
  else {
    str(data.app.name, 'app.name'); str(data.app.version, 'app.version');
    if (data.app.commit !== null && (typeof data.app.commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(data.app.commit))) err('app.commit: debe ser un hash de commit o null');
  }
  if (JSON.stringify(data.routes) !== JSON.stringify(ROUTE_TEMPLATES)) err('routes: no coincide con las plantillas admitidas');
  if (JSON.stringify(data.modes) !== JSON.stringify(LINK_MODES)) err('modes: no coincide con los modos admitidos');
  if (!Array.isArray(data.simulations) || data.simulations.length === 0) { err('simulations: debe ser una lista no vacía'); return errors; }

  const simIds = new Set<string>();
  data.simulations.forEach((s, i) => {
    const at = `simulations[${i}]`;
    if (!isObj(s)) { err(`${at}: debe ser un objeto`); return; }
    const id = s.id;
    if (typeof id !== 'string' || !SIMULATION_ID.test(id)) { err(`${at}.id: identificador inválido`); return; }
    if (simIds.has(id)) err(`${at}.id: «${id}» repetido`);
    simIds.add(id);
    for (const k of ['title', 'term', 'summary'] as const) str(s[k], `${at}.${k}`);
    if (!Array.isArray(s.topics) || s.topics.some((t) => typeof t !== 'string' || !t)) err(`${at}.topics: lista de textos`);
    if (s.status === 'planned') {
      for (const k of ['href', 'chapters', 'modes']) if (k in s) err(`${at}: una simulación planificada no publica «${k}»`);
      return;
    }
    if (s.status !== 'available') { err(`${at}.status: «available» o «planned»`); return; }
    if (s.href !== rel(simulationHref(id))) err(`${at}.href: debe ser ${rel(simulationHref(id))}`);
    if (!Array.isArray(s.modes) || s.modes.length === 0 || s.modes.some((m) => !(LINK_MODES as readonly string[]).includes(m as string))) err(`${at}.modes: modos no admitidos`);
    if (!Array.isArray(s.chapters) || s.chapters.length === 0) { err(`${at}.chapters: una simulación disponible necesita capítulos`); return; }
    const chapterIds = new Set<string>();
    s.chapters.forEach((c, j) => {
      const cat = `${at}.chapters[${j}]`;
      if (!isObj(c) || typeof c.id !== 'string' || !LINK_VALUE.test(c.id)) { err(`${cat}.id: identificador inválido`); return; }
      if (chapterIds.has(c.id)) err(`${cat}.id: «${c.id}» repetido`);
      chapterIds.add(c.id);
      str(c.title, `${cat}.title`);
      if (!Array.isArray(c.objectives) || c.objectives.length === 0 || c.objectives.some((o) => typeof o !== 'string' || !o.trim())) err(`${cat}.objectives: lista no vacía de textos`);
      if (c.href !== rel(simulationHref(id, { chapter: c.id }))) err(`${cat}.href: no corresponde al capítulo`);
      if (!Array.isArray(c.variants)) { err(`${cat}.variants: debe ser una lista`); return; }
      const variantIds = new Set<string>();
      c.variants.forEach((v, k) => {
        const vat = `${cat}.variants[${k}]`;
        if (!isObj(v) || typeof v.id !== 'string' || !LINK_VALUE.test(v.id)) { err(`${vat}.id: identificador inválido`); return; }
        if (variantIds.has(v.id)) err(`${vat}.id: «${v.id}» repetido en el capítulo`);
        variantIds.add(v.id);
        str(v.title, `${vat}.title`);
        if (v.href !== rel(simulationHref(id, { chapter: c.id as string, variant: v.id }))) err(`${vat}.href: no corresponde a la variante`);
      });
    });
  });
  return errors;
}
