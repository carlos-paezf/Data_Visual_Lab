import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { create } from 'zustand';
import { History, indexAtTime } from '../engine/history/history';
import { runSimulation } from '../engine/simulate';
import type { Incident, IncidentType, Lane, SimConfig, SimState, Trace } from '../engine/types';
import { CHAPTERS, chapterById, type Chapter } from '../chapters';
import { PARAMS, paramDef, type ParamKey } from '../params';

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
/** Pausa visual (ms reales a 1x) entre operaciones que comparten instante simulado. */
const SAME_INSTANT_DWELL = 260;
/** Toda clave de almacenamiento lleva el identificador del módulo: dos simuladores no comparten preferencias. */
const STORAGE_KEY = 'dvl:batch-vs-streaming:settings:v1';
/** Clave anterior a la Fase 2.1 (sin identificador de módulo): solo se lee si no existe la nueva. */
const LEGACY_STORAGE_KEY = 'dvl:settings:v1';

export type ChartId = 'value' | 'pending' | 'completed' | 'latency' | 'throughput' | 'wait' | 'backlog' | 'buffer' | 'held' | 'gantt';

/**
 * Modos de uso. Cambiar de modo nunca recalcula ni mueve el cursor: solo cambia qué se muestra y qué se puede editar.
 *  - presentation: proyección en clase; solo reproducción, tipografía ampliada.
 *  - exploration: navegar, inspeccionar y cambiar profundidad o variante; la configuración no se edita.
 *  - lab: además, parámetros e incidentes.
 *  - evaluation: preguntas con respuestas y explicaciones ocultas hasta que el docente las autorice.
 */
export type Mode = 'presentation' | 'exploration' | 'lab' | 'evaluation';
export const MODES: { id: Mode; label: string; tip: string }[] = [
  { id: 'presentation', label: 'Presentación', tip: 'Proyección en clase: solo reproducción y tipografía ampliada.' },
  { id: 'exploration', label: 'Exploración', tip: 'Navegar, inspeccionar y comparar. La configuración no se edita.' },
  { id: 'lab', label: 'Laboratorio', tip: 'Además, modificar parámetros e inyectar incidentes.' },
  { id: 'evaluation', label: 'Evaluación', tip: 'Preguntas con respuestas y explicaciones ocultas hasta que el docente las autorice.' },
];

/**
 * Modalidades de reproducción.
 *  - temporal: el reloj simulado avanza proporcional al tiempo real (velocidad × tiempo real).
 *  - pedagogical: además se detiene brevemente entre operaciones del mismo instante para poder leerlas;
 *    la velocidad seleccionada es nominal y la efectiva resulta menor.
 */
export type Pacing = 'temporal' | 'pedagogical';

interface Settings {
  speed: number; guided: boolean; showCode: boolean; showMetrics: boolean;
  reducedMotion: boolean; fontScale: number; pacing: Pacing;
  /** Tamaños elegidos por el usuario para los paneles (px); null = tamaño por defecto. */
  sideW: number | null; metricsH: number | null;
}

export interface PlayerState extends Settings {
  chapterId: number;
  variantId: string | null;
  overrides: { key: ParamKey; value: number | string | boolean }[];
  injected: Incident[];
  /** Configuración cargada directamente (benchmarks o escenarios importados); sustituye a la del capítulo. */
  custom: SimConfig | null;
  config: SimConfig;
  trace: Trace;
  /** Envoltura superficial del estado del motor en el cursor actual. */
  sim: SimState;
  cursor: number;
  simTime: number;
  playing: boolean;
  depth: 1 | 2 | 3 | 4;
  teacher: boolean;
  teacherTab: 'incidents' | 'params' | 'questions' | 'notes';
  presentation: boolean;
  mode: Mode;
  /** Evaluación: código opcional fijado por el docente y estado del candado de respuestas. */
  evalCode: string | null;
  answersUnlocked: boolean;
  /** Tiempo real y simulado acumulados desde el último Reproducir (para la velocidad efectiva). */
  playWall: number;
  playSim: number;
  chart: ChartId;
  sideTab: 'code' | 'log' | 'reading';
  selected: string | null;
  node: { lane: Lane; id: string } | null;
  question: { id: string; revealed: boolean } | null;
  asked: string[];
  revealedCases: string[];

  setChapter: (id: number, opts?: { t?: number; variant?: string; keep?: boolean }) => void;
  setVariant: (id: string) => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  step: (dir: 1 | -1) => void;
  seekTime: (t: number) => void;
  restart: () => void;
  tick: (dtMs: number, wallMs: number) => void;
  inject: (type: IncidentType) => void;
  removeIncident: (index: number) => void;
  setParam: (key: ParamKey, value: number | string | boolean) => void;
  loadCustom: (config: SimConfig) => void;
  /** Cambia de modo. Para salir de una evaluación con código hay que entregarlo. Devuelve false si se rechaza. */
  setMode: (mode: Mode, code?: string) => boolean;
  /** El docente autoriza mostrar respuestas y explicaciones durante la evaluación. */
  unlockAnswers: (code?: string) => boolean;
  set: (patch: Partial<PlayerState>) => void;
  showQuestion: (id: string | null) => void;
  reveal: () => void;
  toggleCase: (id: string) => void;
}

let history: History;
let lastOpWall = 0;

function compose(ch: Chapter, variantId: string | null, overrides: PlayerState['overrides'], injected: Incident[], custom: SimConfig | null = null): SimConfig {
  const c = custom ? structuredClone(custom) : ch.build();
  if (!custom) ch.variants?.find((v) => v.id === variantId)?.apply(c);
  for (const o of overrides) paramDef(o.key).set(c, o.value);
  c.incidents = [...c.incidents, ...injected].sort((a, b) => a.at - b.at);
  return c;
}

function build(config: SimConfig): Trace {
  const trace = runSimulation(config);
  history = new History(trace);
  return trace;
}

export const segmentOf = (ch: Chapter, trace: Trace): [number, number] => ch.segment ?? [0, trace.endTime];

/** Capítulo (del mismo escenario) al que pertenece un instante de la traza. */
function chapterForTime(current: Chapter, t: number): Chapter {
  if (!current.segment) return current;
  const [from, to] = current.segment;
  if (t >= from && t <= to) return current;
  const same = CHAPTERS.filter((c) => c.scenario === current.scenario && c.segment);
  return same.find((c) => t > (c.segment as number[])[0] && t <= (c.segment as number[])[1])
    ?? (t <= (same[0].segment as number[])[0] ? same[0] : same[same.length - 1]);
}

const nextInScenario = (ch: Chapter) => CHAPTERS.find((c) => c.id === ch.id + 1 && c.scenario === ch.scenario);

const isCompact = (): boolean => typeof matchMedia === 'function' && matchMedia(COMPACT_QUERY).matches;

function loadSettings(): Settings {
  // Sin preferencia guardada se respeta la del sistema operativo (prefers-reduced-motion).
  const systemReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const base: Settings = { speed: 1, guided: true, showCode: true, showMetrics: false, reducedMotion: systemReduced, fontScale: 1, pacing: 'pedagogical', sideW: null, metricsH: null };
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY) : null;
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<Settings>;
    return {
      speed: SPEEDS.includes(saved.speed as (typeof SPEEDS)[number]) ? (saved.speed as number) : base.speed,
      guided: typeof saved.guided === 'boolean' ? saved.guided : base.guided,
      showCode: typeof saved.showCode === 'boolean' ? saved.showCode : base.showCode,
      showMetrics: typeof saved.showMetrics === 'boolean' ? saved.showMetrics : base.showMetrics,
      reducedMotion: typeof saved.reducedMotion === 'boolean' ? saved.reducedMotion : base.reducedMotion,
      fontScale: typeof saved.fontScale === 'number' ? Math.min(1.4, Math.max(0.85, saved.fontScale)) : base.fontScale,
      pacing: saved.pacing === 'temporal' || saved.pacing === 'pedagogical' ? saved.pacing : base.pacing,
      // Fuera de un rango razonable se descarta: el panel vuelve a su tamaño por defecto.
      sideW: typeof saved.sideW === 'number' && saved.sideW >= 280 && saved.sideW <= 1600 ? saved.sideW : null,
      metricsH: typeof saved.metricsH === 'number' && saved.metricsH >= 140 && saved.metricsH <= 1200 ? saved.metricsH : null,
    };
  } catch {
    return base;
  }
}

/**
 * Marca de «evaluación en curso» para esta pestaña: recargar la página no abandona el modo evaluación
 * ni su protección. Guarda la huella del código del docente, nunca el código.
 */
const EVAL_KEY = 'dvl:batch-vs-streaming:eval';
/** Huella del código (FNV-1a). No es criptografía: evita guardar o comparar el código en claro, nada más. */
const codeMark = (code: string | undefined): string | null => {
  const text = code?.trim();
  if (!text) return null;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `h${(h >>> 0).toString(16)}`;
};
const evalMark = {
  /** null = sin evaluación; '' = evaluación sin código; otro valor = huella del código. */
  read: (): string | null => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(EVAL_KEY) : null; } catch { return null; } },
  write: (mark: string | null): void => {
    try {
      if (typeof sessionStorage === 'undefined') return;
      if (mark === null) sessionStorage.removeItem(EVAL_KEY); else sessionStorage.setItem(EVAL_KEY, mark);
    } catch { /* almacenamiento no disponible */ }
  },
};
const resumedMark = evalMark.read();
const resumedEval = resumedMark !== null;

const first = CHAPTERS[0];
const initialConfig = compose(first, null, [], []);
const initialTrace = build(initialConfig);

export const usePlayer = create<PlayerState>((set, get) => {
  /** Mueve el cursor y publica el estado correspondiente. */
  const at = (cursor: number, simTime: number, extra: Partial<PlayerState> = {}) => {
    set({ cursor, simTime, sim: { ...history.seek(cursor) }, ...extra });
  };

  const rebuild = (patch: Partial<PlayerState>, time: number | null) => {
    const s = { ...get(), ...patch };
    const ch = chapterById(s.chapterId);
    const config = compose(ch, s.variantId, s.overrides, s.injected, s.custom);
    const trace = build(config);
    const t = time ?? segmentOf(ch, trace)[0];
    const selected = s.selected && trace.events.some((e) => e.id === s.selected) ? s.selected : null;
    set({ ...patch, config, trace, selected });
    at(indexAtTime(trace, t), t);
  };

  return {
    ...loadSettings(),
    ...(resumedEval ? { guided: true } : {}),
    chapterId: first.id, variantId: null, overrides: [], injected: [], custom: null,
    config: initialConfig, trace: initialTrace, sim: { ...history.seek(-1) },
    cursor: -1, simTime: 0, playing: false, depth: first.depth,
    teacher: false, teacherTab: 'questions', presentation: false, mode: resumedEval ? 'evaluation' : 'exploration', evalCode: resumedMark || null, answersUnlocked: false,
    playWall: 0, playSim: 0, chart: 'value', sideTab: 'code',
    selected: null, node: null, question: null, asked: [], revealedCases: [],

    setChapter: (id, opts = {}) => {
      const s = get();
      const ch = chapterById(id);
      const prev = chapterById(s.chapterId);
      const variantId = opts.variant ?? ch.variants?.[0]?.id ?? null;
      const meta: Partial<PlayerState> = {
        chapterId: ch.id, depth: ch.depth, playing: false, question: null, selected: null, node: null,
        // En la maquetación compacta los paneles se abren solo bajo demanda: el capítulo no abre las métricas.
        showMetrics: ch.metrics && !isCompact() ? true : s.showMetrics, chart: (ch.chart as ChartId | undefined) ?? s.chart,
      };
      const reuse = !s.custom && ch.scenario === prev.scenario && variantId === s.variantId && !s.overrides.length && (opts.keep || !s.injected.length);
      if (reuse) {
        const t = opts.t ?? segmentOf(ch, s.trace)[0];
        at(indexAtTime(s.trace, t), t, meta);
      } else {
        rebuild({ ...meta, variantId, overrides: [], injected: [], custom: null }, opts.t ?? null);
      }
    },

    setVariant: (id) => rebuild({ variantId: id, overrides: [], injected: [], custom: null, playing: false, question: null }, null),

    play: () => {
      const s = get();
      const ch = chapterById(s.chapterId);
      const [from, to] = segmentOf(ch, s.trace);
      if (ch.view === 'cases') return;
      if (s.simTime >= to) {
        const next = nextInScenario(ch);
        if (next) get().setChapter(next.id, { keep: true });
        else at(indexAtTime(s.trace, from), from);
      }
      lastOpWall = 0;
      set({ playing: true, question: null, playWall: 0, playSim: 0 });
    },
    pause: () => set({ playing: false }),
    toggle: () => (get().playing ? get().pause() : get().play()),

    step: (dir) => {
      const s = get();
      if (chapterById(s.chapterId).view === 'cases') return;
      const cursor = Math.max(-1, Math.min(s.trace.ops.length - 1, s.cursor + dir));
      if (cursor === s.cursor) return;
      const t = cursor >= 0 ? s.trace.ops[cursor].t : 0;
      const ch = chapterForTime(chapterById(s.chapterId), t);
      at(cursor, t, { playing: false, chapterId: ch.id });
    },

    seekTime: (t) => {
      const s = get();
      if (!Number.isFinite(t)) return;
      const time = Math.max(0, Math.min(s.trace.endTime, t));
      const ch = chapterForTime(chapterById(s.chapterId), time);
      // Un salto invalida la velocidad efectiva medida durante la reproducción anterior (QA-10).
      at(indexAtTime(s.trace, time), time, { chapterId: ch.id, question: null, ...(s.playing ? {} : { playWall: 0, playSim: 0 }) });
    },

    restart: () => {
      const s = get();
      const ch = chapterById(s.chapterId);
      const asked = s.asked.filter((id) => !ch.questions.some((q) => q.id === id));
      if (s.injected.length) rebuild({ injected: [], playing: false, question: null, asked, selected: null }, null);
      else {
        const from = segmentOf(ch, s.trace)[0];
        at(indexAtTime(s.trace, from), from, { playing: false, question: null, asked, selected: null });
      }
    },

    tick: (dtMs, wallMs) => {
      const s = get();
      if (!s.playing) return;
      const { trace } = s;
      let ch = chapterById(s.chapterId);
      let limit = segmentOf(ch, trace)[1];
      const pending = s.guided
        ? ch.questions.filter((q) => q.at !== undefined && q.at >= s.simTime && !s.asked.includes(q.id)).sort((a, b) => (a.at as number) - (b.at as number))[0]
        : undefined;
      if (pending) limit = Math.min(limit, pending.at as number);

      // Escenarios guiados (eventos explícitos): operación por operación. Carga generada: por tiempo, a velocidad nominal.
      const detailed = s.pacing === 'pedagogical' && !trace.config.gen;
      const dwell = SAME_INSTANT_DWELL / s.speed;
      let time = Math.min(s.simTime + dtMs * s.speed, limit);
      let cursor = s.cursor;
      while (cursor + 1 < trace.ops.length) {
        const op = trace.ops[cursor + 1];
        if (op.t > time) break;
        const sameInstant = cursor >= 0 && trace.ops[cursor].t === op.t;
        if (detailed && sameInstant && wallMs - lastOpWall < dwell) { time = op.t; break; }
        cursor++;
        lastOpWall = wallMs;
        const following = trace.ops[cursor + 1];
        if (detailed && following && following.t === op.t) { time = op.t; break; }
      }
      const drained = cursor + 1 >= trace.ops.length || trace.ops[cursor + 1].t > limit;
      const patch: Partial<PlayerState> = { playWall: s.playWall + dtMs, playSim: s.playSim + Math.max(0, time - s.simTime) };
      if (time >= limit && drained) {
        if (pending && limit === pending.at) {
          Object.assign(patch, { playing: false, question: { id: pending.id, revealed: false }, asked: [...s.asked, pending.id] });
        } else {
          const next = nextInScenario(ch);
          if (!s.guided && next && limit < trace.endTime) {
            ch = next;
            Object.assign(patch, { chapterId: next.id, depth: next.depth });
          } else {
            patch.playing = false;
          }
        }
      }
      if (cursor !== s.cursor) at(cursor, time, patch);
      else set({ simTime: time, ...patch });
    },

    inject: (type) => {
      const s = get();
      // Al final de la traza un incidente no tendría efecto: no se registra.
      if (s.simTime >= s.trace.endTime) return;
      const incident: Incident = { type, at: Math.floor(s.simTime) + 1 };
      rebuild({ injected: [...s.injected, incident] }, s.simTime);
    },
    removeIncident: (index) => {
      const s = get();
      rebuild({ injected: s.injected.filter((_, i) => i !== index) }, s.simTime);
    },
    setParam: (key, value) => {
      const s = get();
      // Solo se aceptan claves conocidas y valores dentro de los límites declarados.
      const def = PARAMS.find((p) => p.key === key);
      if (!def) return;
      if (def.kind === 'range') {
        const n = Number(value);
        if (!Number.isFinite(n)) return;
        const step = def.step ?? 1;
        const snapped = Math.round(n / step) * step;
        value = Math.min(def.max ?? snapped, Math.max(def.min ?? snapped, Number(snapped.toFixed(4))));
      } else if (def.kind === 'select') {
        if (!def.options?.some((o) => o.value === value)) return;
      } else {
        value = Boolean(value);
      }
      rebuild({ overrides: [...s.overrides.filter((o) => o.key !== key), { key, value }], injected: [], playing: false, question: null, selected: null }, null);
    },

    setMode: (mode, code) => {
      const s = get();
      if (mode === s.mode) return true;
      // Salir de una evaluación protegida exige el código del docente.
      if (s.mode === 'evaluation' && s.evalCode && codeMark(code) !== s.evalCode) return false;
      const patch: Partial<PlayerState> = { mode, presentation: mode === 'presentation' };
      if (mode === 'presentation') patch.teacher = false;
      if (mode === 'lab' && (s.teacherTab === 'questions' || s.teacherTab === 'notes')) patch.teacherTab = 'incidents';
      if (mode === 'exploration' && (s.teacherTab === 'incidents' || s.teacherTab === 'params')) patch.teacherTab = 'questions';
      if (mode === 'evaluation') {
        Object.assign(patch, { teacher: false, guided: true, answersUnlocked: false, evalCode: codeMark(code), question: null, selected: null });
        if (s.sideTab === 'reading') patch.sideTab = 'code';
      } else if (s.mode === 'evaluation') {
        Object.assign(patch, { evalCode: null, answersUnlocked: false });
      }
      set(patch);
      evalMark.write(mode === 'evaluation' ? get().evalCode ?? '' : null);
      return true;
    },
    unlockAnswers: (code) => {
      const s = get();
      if (s.mode !== 'evaluation') return true;
      if (s.evalCode && codeMark(code) !== s.evalCode) return false;
      set({ answersUnlocked: true });
      return true;
    },

    loadCustom: (config) => rebuild({ custom: config, overrides: [], injected: [], playing: false, question: null, selected: null }, null),

    set: (patch) => set(patch),
    showQuestion: (id) => set((s) => ({
      question: id ? { id, revealed: false } : null, playing: false,
      asked: id && !s.asked.includes(id) ? [...s.asked, id] : s.asked,
    })),
    reveal: () => {
      const s = get();
      // En evaluación la respuesta solo se muestra si el docente la autorizó.
      if (s.mode === 'evaluation' && !s.answersUnlocked) return;
      if (s.question) set({ question: { ...s.question, revealed: true } });
    },
    // Con el candado de evaluación tampoco se revelan las referencias de los casos.
    toggleCase: (id) => set((s) => (s.mode === 'evaluation' && !s.answersUnlocked ? {} : { revealedCases: s.revealedCases.includes(id) ? s.revealedCases.filter((x) => x !== id) : [...s.revealedCases, id] })),
  };
});

usePlayer.subscribe((s, prev) => {
  if (s.speed === prev.speed && s.guided === prev.guided && s.showCode === prev.showCode && s.showMetrics === prev.showMetrics
    && s.reducedMotion === prev.reducedMotion && s.fontScale === prev.fontScale && s.pacing === prev.pacing
    && s.sideW === prev.sideW && s.metricsH === prev.metricsH) return;
  try {
    const { speed, guided, showCode, showMetrics, reducedMotion, fontScale, pacing, sideW, metricsH } = s;
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ speed, guided, showCode, showMetrics, reducedMotion, fontScale, pacing, sideW, metricsH }));
  } catch { /* almacenamiento no disponible: la app funciona igual */ }
});

// Gancho de inspección para pruebas e2e y benchmarks: solo en desarrollo o en la compilación de benchmark
// (VITE_DVL_BENCH=1); nunca en la de distribución.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl: typeof usePlayer }).__dvl = usePlayer;
}
