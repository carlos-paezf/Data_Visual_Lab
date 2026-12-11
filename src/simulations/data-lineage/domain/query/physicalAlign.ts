/**
 * Alineación FÍSICA de las filas de una fuente entre dos versiones (Gate F10 · G03).
 *
 * Cada fila de la fuente inicial recibe un id físico (su posición original). Las operaciones de las épocas (`run.config.epochs`) se
 * reproducen EN ORDEN con la misma función que el motor (`applyChanges`, módulo neutro `../sourceChanges`; los selectores
 * `clave#ocurrencia` se resuelven en el momento de cada operación, sobre el estado de entonces): `delete-row` quita el id,
 * `duplicate-row` inserta uno nuevo, `set-cell` (también de la clave) lo conserva. Así dos versiones se alinean por la fila física
 * y no por una heurística de clave o posición.
 *
 * Si alguna versión no coincide con el estado de ninguna época (no es un prefijo del registro de operaciones), devuelve `null` y el
 * llamador cae a la alineación heurística, marcada como tal en el resultado (`alignment: 'heuristic'`).
 */
import type { Change, Scalar, SourceId } from '../contract';
import { SOURCE_IDS } from '../contract';
import { applyChanges, initSources, SOURCE_DATASET } from '../sourceChanges';
import type { DatasetVersion, PipelineRun } from '../types';

interface PhysState {
  readonly ids: readonly number[];
  readonly sigs: readonly string[];
  readonly schema: string;
  readonly available: boolean;
}
type Timeline = Readonly<Record<string, readonly PhysState[]>>; // por dataset: estado físico en que nació cada versión (índice = versión - 1)

const timelines = new WeakMap<PipelineRun, Timeline | null>();
const NEW_ID_BASE = 1_000_000;

function snapshot(src: { rows: readonly (readonly Scalar[])[]; schema: readonly string[]; available: boolean }): PhysState {
  const rows = src.rows;
  return { ids: rows.map((r) => r[r.length - 1] as number), sigs: rows.map((r) => JSON.stringify(r.slice(0, -1))), schema: src.schema.join('|'), available: src.available };
}

function buildTimeline(run: PipelineRun): Timeline | null {
  try {
    const cfg = run.config;
    const state = initSources(cfg.sources);
    let next = NEW_ID_BASE;
    for (const id of SOURCE_IDS) state[id].rows = state[id].rows.map((r, i) => [...r, i + 1]);
    const out: Record<string, PhysState[]> = {};
    for (const id of SOURCE_IDS) out[SOURCE_DATASET[id]] = [snapshot(state[id])];
    let rule = cfg.rule;
    cfg.epochs.forEach((ep, e) => {
      ep.changes.forEach((ch: Change, i) => {
        const before = new Map<SourceId, number>(SOURCE_IDS.map((id) => [id, state[id].rows.length]));
        const applied = applyChanges(state, rule, [ch], `$.epochs[${e}].changes[${i}]`);
        if (applied.reasons.length > 0) throw new Error('cambio inaplicable');
        rule = applied.rule;
        for (const id of SOURCE_IDS) {
          const rows = state[id].rows;
          if (rows.length > (before.get(id) ?? 0)) rows[rows.length - 1][rows[rows.length - 1].length - 1] = next++; // duplicate-row: fila nueva
        }
      });
      for (const id of SOURCE_IDS) out[SOURCE_DATASET[id]].push(snapshot(state[id]));
    });
    // Una versión de la fuente nace en la época cuyo estado difiere del de la versión vigente (A7: sin cambio de contenido no hay versión nueva).
    const created: Record<string, PhysState[]> = {};
    for (const [ds, states] of Object.entries(out)) {
      const list: PhysState[] = [];
      for (const st of states) {
        const last = list[list.length - 1];
        if (last === undefined) list.push(st);
        else if (st.available && (st.schema !== last.schema || st.sigs.length !== last.sigs.length || st.sigs.some((x, i) => x !== last.sigs[i]))) list.push(st);
      }
      created[ds] = list;
    }
    return created;
  } catch {
    return null;
  }
}

function timelineOf(run: PipelineRun): Timeline | null {
  if (!Object.isFrozen(run)) return buildTimeline(run);
  let t = timelines.get(run);
  if (t === undefined) timelines.set(run, (t = buildTimeline(run)));
  return t;
}

/** Estado físico en que nació una versión (época que la creó). 
ull si el registro no la explica (contenido, esquema o número de versiones no coinciden). */
function stateOf(run: PipelineRun, tl: Timeline, v: DatasetVersion): PhysState | null {
  const states = tl[v.dataset];
  const table = run.tables[`${v.dataset}@${v.version}`];
  if (!states || !table) return null;
  if (states.length !== run.versions.filter((x) => x.dataset === v.dataset).length) return null;
  const st = states[v.version - 1];
  if (!st || st.schema !== v.schema.join('|') || st.sigs.length !== table.length) return null;
  return table.every((r, i) => JSON.stringify(r) === st.sigs[i]) ? st : null;
}

/**
 * `result[i]` = ordinal (1-based) en `cur` de la fila física que es la fila `i + 1` de `old` (0 si fue borrada); `null` si las
 * versiones no se derivan del registro de operaciones de la ejecución (no aplica la identidad física).
 */
export function physicalAlignment(run: PipelineRun, old: DatasetVersion, cur: DatasetVersion): Int32Array | null {
  if (!(old.dataset in SOURCE_ID_OF)) return null;
  const tl = timelineOf(run);
  if (tl === null) return null;
  const a = stateOf(run, tl, old);
  const b = stateOf(run, tl, cur);
  if (a === null || b === null) return null;
  const pos = new Map<number, number>();
  b.ids.forEach((id, j) => pos.set(id, j + 1));
  return Int32Array.from(a.ids, (id) => pos.get(id) ?? 0);
}

const SOURCE_ID_OF: Readonly<Record<string, true>> = Object.fromEntries(SOURCE_IDS.map((id) => [SOURCE_DATASET[id], true]));
