import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { INCIDENTS, stateAt } from '../src/simulations/change-data-capture/domain';
import type { IncidentScenario } from '../src/simulations/change-data-capture/domain';
import { finalRecon, go } from './cdc-helpers';

/**
 * La zona estructurada de docs/change-data-capture/incidentes.md (entre los marcadores `generado:incidentes`) se genera desde
 * `domain/incidents.ts` ejecutando el motor. La narrativa fuera de los marcadores es manual.
 * Regenerar: `UPDATE_CDC_DOCS=1 npx vitest run cdc-incidents-docs`. Sin la variable, la prueba falla si la zona quedó vieja. En CI no se regenera.
 */
const PATH = 'docs/change-data-capture/incidentes.md';
const START = '<!-- generado:incidentes:inicio -->';
const END = '<!-- generado:incidentes:fin -->';
const REGEN = 'regénerela con `UPDATE_CDC_DOCS=1 npx vitest run cdc-incidents-docs`';

const cop = (n: number): string => String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const signed = (n: number): string => (n === 0 ? '0' : `${n < 0 ? '−' : '+'}${cop(n)}`);

type Json = unknown;
/** Aplana un objeto JSON a pares `ruta: valor` (valores escalares y matrices en línea). */
function flat(v: Json, prefix = ''): Record<string, string> {
  if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
    const out: Record<string, string> = {};
    for (const [k, x] of Object.entries(v as Record<string, Json>)) Object.assign(out, flat(x, prefix ? `${prefix}.${k}` : k));
    return out;
  }
  return { [prefix]: JSON.stringify(v) };
}
const show = (m: Record<string, string>): string => Object.entries(m).map(([k, v]) => `${k}=${v}`).join(', ');
const activationText = (c: IncidentScenario['config']): string => `\`${show(flat(c))}\``;
/** Recuperación: solo lo que cambia o se añade respecto de la activación (y lo que se quita, como `-ruta`). */
function recoveryText(a: IncidentScenario, r: IncidentScenario | null): string {
  if (!r) return 'Ninguna: se recupera sola';
  const fa = flat(a.config);
  const fr = flat(r.config);
  const parts = Object.entries(fr).filter(([k, v]) => fa[k] !== v).map(([k, v]) => `${k}=${v}`);
  for (const k of Object.keys(fa)) if (!(k in fr)) parts.push(`-${k}`);
  return `\`${parts.join(', ')}\``;
}

function outcome(sc: IncidentScenario): string {
  const { script, run } = go(sc.scriptId, sc.config);
  const s = stateAt(run, run.operations.length);
  let rows = 0;
  let sum = 0;
  for (const list of Object.values(s.target.rows)) for (const r of list) { rows++; sum += Number(r.importe); }
  const rec = finalRecon(script, run);
  const diff = rec.verdict === 'evaluated' ? signed(rec.aggregates!.diffCOP) : 'not-evaluable';
  const bad = rec.rows.filter((x) => x.status !== 'match').map((x) => `${x.key} \`${x.status}\``);
  const state = [`conector \`${s.connector.status}\``, `consumidor \`${s.consumer.status}\``, s.target.inconsistent ? 'destino `inconsistent`' : null].filter(Boolean).join(', ');
  const verdict = rec.verdict === 'evaluated' ? (bad.length ? bad.join(', ') : 'sin diferencias') : 'sin veredicto';
  return `${rows} / ${cop(sum)} / ${diff}: ${verdict}. Estado: ${state}.`;
}

export function incidentsTable(): string {
  const p = [
    `Zona generada desde \`domain/incidents.ts\` ejecutando el motor (\`runScenario\`); no la edite a mano: ${REGEN}.`,
    'Activación: configuración completa aplanada (`ruta=valor`). Recuperación: solo las rutas que cambian respecto de la activación (`-ruta` la elimina). Resultado: filas del destino / suma en COP / divergencia contra el oráculo (destino − esperado), claves no coincidentes y estado final del conector, el consumidor y el destino.',
    '',
    '| Id | Clave (`key`) | Incidente | Guion | Activación | Resultado con el incidente | Recuperación | Resultado tras recuperar |',
    '|---:|---|---|---|---|---|---|---|',
  ];
  for (const i of INCIDENTS) {
    const rec = i.recoveryScenario;
    p.push(`| ${i.id} | \`${i.key}\` | ${i.title} | \`${i.activation.scriptId}\` | ${activationText(i.activation.config)} | ${outcome(i.activation)} | ${recoveryText(i.activation, rec)} | ${rec ? outcome(rec) : '—'} |`);
  }
  return p.join('\n');
}

function splice(doc: string, zone: string): string {
  const a = doc.indexOf(START);
  const b = doc.indexOf(END);
  if (a < 0 || b < a) throw new Error(`Faltan los marcadores ${START} … ${END} en ${PATH}`);
  return `${doc.slice(0, a + START.length)}\n${zone}\n${doc.slice(b)}`;
}

describe('catálogo de incidentes documentado', () => {
  it('la zona generada de incidentes.md está al día con el motor', () => {
    expect(existsSync(PATH)).toBe(true);
    const current = readFileSync(PATH, 'utf8').replace(/\r\n/g, '\n');
    const next = splice(current, incidentsTable());
    if (process.env.UPDATE_CDC_DOCS === '1') {
      if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_CDC_DOCS=1 o regenérela localmente.');
      writeFileSync(PATH, next, 'utf8');
    }
    expect(readFileSync(PATH, 'utf8').replace(/\r\n/g, '\n')).toBe(next);
  });
  it('la generación es determinista y cubre los 20 incidentes', () => {
    const t = incidentsTable();
    expect(t).toBe(incidentsTable());
    expect(t.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(INCIDENTS.length);
  });
});

describe('incidente 20: indicador inconsistent (F8-G02)', () => {
  it('se publica al fallar y se limpia al recargar con éxito', () => {
    const inc = INCIDENTS.find((x) => x.id === 20)!;
    const act = go(inc.activation.scriptId, inc.activation.config).run;
    expect(stateAt(act, act.operations.length).target.inconsistent).toBe(true);
    const rec = go(inc.recoveryScenario!.scriptId, inc.recoveryScenario!.config).run;
    expect(stateAt(rec, rec.operations.length).target.inconsistent).toBe(false);
  });
});
