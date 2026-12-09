import { create } from 'zustand';
import {
  labAccept, labCheckHypothesis, labCompareStrategies, labExecute, LAB_PRESETS, LAB_STRATEGY_PAIRS, type LabAcceptance, type LabComparison, type LabExecution, type LabHypothesis, type LabHypothesisCheck,
} from '../domain/lab';

/**
 * Estado del laboratorio (capítulo 16): local a la vista, sin relación con el armazón del módulo (`store.ts`).
 *
 * Flujo: (1) se piden parámetros (`draft`, tal como los escribe quien experimenta); (2) se REGISTRA la hipótesis, lo que congela los
 * parámetros y la hipótesis hasta «Nuevo experimento»; (3) se ejecuta; (4) se compara. Ejecutar sin hipótesis registrada no se permite.
 * No hay historial de resultados: un experimento reemplaza al anterior.
 */
export interface LabState {
  /** Lo solicitado, tal cual (valores sin sanear; la interfaz muestra `labAccept(draft)` como vista previa). */
  draft: Record<string, unknown>;
  /** Hipótesis registrada antes de ejecutar; `null` hasta que se registra. Una vez registrada no se puede cambiar. */
  hypothesis: LabHypothesis | null;
  /** Aceptación (solicitado → aceptado) congelada al registrar la hipótesis. */
  acceptance: LabAcceptance | null;
  execution: LabExecution | null;
  check: LabHypothesisCheck | null;
  running: boolean;
  /** Mensaje visible si el cálculo diferido lanzó una excepción; `null` si no. */
  error: string | null;
  comparison: LabComparison | null;
  pairId: string;

  setParam: (key: string, value: unknown) => void;
  applyPreset: (id: string) => void;
  registerHypothesis: (h: LabHypothesis) => boolean;
  execute: () => void;
  compare: (pairId: string) => void;
  reset: () => void;
}

/**
 * Ejecuta `fn` después de que el navegador haya pintado un fotograma. Un `setTimeout(0)` solo no basta: el temporizador suele
 * vencer ANTES del siguiente fotograma, de modo que el cálculo síncrono bloquea el hilo y «Ejecutando…» nunca llega a verse
 * (medido con 5.000 registros: el primer fotograma tras el clic llegaba al terminar el motor, ≈ 0,3–0,5 s). Si no hay
 * `requestAnimationFrame` (pruebas en Node) o la pestaña está oculta (no hay fotogramas), una guarda de 100 ms ejecuta igual.
 */
export function afterPaint(fn: () => void): void {
  let done = false;
  const go = () => { if (!done) { done = true; fn(); } };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => setTimeout(go, 0));
    setTimeout(go, 100);
  } else setTimeout(go, 0);
}

const initial = () => ({ draft: {} as Record<string, unknown>, hypothesis: null, acceptance: null, execution: null, check: null, running: false, error: null as string | null, comparison: null, pairId: LAB_STRATEGY_PAIRS[0].id });

const validHypothesis = (h: LabHypothesis): boolean =>
  Number.isInteger(h.accepted) && h.accepted >= 0 && (h.total === null || (Number.isInteger(h.total) && h.total >= 0))
  && (h.gate === 'authorized' || h.gate === 'partial' || h.gate === 'blocked' || h.gate === 'review-required');

export const useLab = create<LabState>((set, get) => ({
  ...initial(),
  setParam: (key, value) => { if (get().hypothesis === null) set((s) => ({ draft: { ...s.draft, [key]: value } })); },
  applyPreset: (id) => {
    const preset = LAB_PRESETS.find((p) => p.id === id);
    if (preset && get().hypothesis === null) set({ draft: { ...preset.params } });
  },
  registerHypothesis: (h) => {
    const s = get();
    if (s.hypothesis !== null || !validHypothesis(h)) return false;
    set({ hypothesis: Object.freeze({ ...h }), acceptance: labAccept(s.draft), execution: null, check: null, comparison: null });
    return true;
  },
  execute: () => {
    const s = get();
    if (s.hypothesis === null || s.acceptance === null || s.execution !== null || s.running) return;
    set({ running: true, error: null });
    // Se espera a que la interfaz pinte «Ejecutando…» antes de un cálculo que puede tardar varios segundos.
    afterPaint(() => {
      try {
        const current = get();
        if (current.hypothesis === null || current.acceptance === null) return;
        const execution = labExecute(current.acceptance.accepted);
        set({ execution, check: labCheckHypothesis(current.hypothesis, execution.result) });
      } catch (e) {
        set({ error: `El experimento falló: ${e instanceof Error ? e.message : String(e)}` });
      } finally {
        set({ running: false });
      }
    });
  },
  compare: (pairId) => {
    const s = get();
    const pair = LAB_STRATEGY_PAIRS.find((p) => p.id === pairId);
    if (!pair || s.acceptance === null || s.execution === null) return;
    set({ pairId, comparison: labCompareStrategies(s.acceptance.accepted, pair) });
  },
  reset: () => set(initial()),
}));

if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_lab: unknown }).__dvl_lab = { store: useLab };
}
