import { create } from 'zustand';
import { checkHypothesis, LAB_PRESETS, resolveOffered, runLab, validateHypothesis, type HypothesisCheck, type LabHypothesis, type LabOffered, type LabOutcome } from '../domain/l5-lab';

/**
 * Estado del laboratorio (capítulo 16): local a la vista, sin relación con el armazón del módulo (`store.ts`).
 *
 * Flujo: (1) se piden parámetros (`draft`, tal como los escribe quien experimenta); (2) se REGISTRA la hipótesis, lo que congela los
 * parámetros y la hipótesis hasta «Nuevo experimento»; (3) se ejecuta; (4) se compara con las métricas y con el oráculo. Ejecutar sin
 * hipótesis registrada no se permite. No hay historial: un experimento reemplaza al anterior.
 */
export interface LabState {
  /** Lo solicitado, tal cual (sin sanear; la interfaz muestra `resolveOffered(draft)` como vista previa). */
  draft: Record<string, unknown>;
  /** Volumen experimental: admite hasta 10.000 operaciones o registros iniciales, rotulado. */
  experimental: boolean;
  hypothesis: LabHypothesis | null;
  /** Resolución (solicitado → aceptado → efectivo) congelada al registrar la hipótesis. */
  frozen: LabOffered | null;
  outcome: LabOutcome | null;
  check: HypothesisCheck | null;
  running: boolean;
  /** Mensaje visible si el cálculo diferido lanzó una excepción. */
  error: string | null;
  /** Errores de la última hipótesis rechazada. */
  hypothesisErrors: string[];

  setParam: (key: string, value: unknown) => void;
  setExperimental: (on: boolean) => void;
  applyPreset: (id: string) => void;
  registerHypothesis: (h: LabHypothesis) => boolean;
  execute: () => void;
  reset: () => void;
}

/**
 * Ejecuta `fn` después de que el navegador haya pintado un fotograma. Un `setTimeout(0)` solo no basta: el temporizador suele vencer
 * ANTES del siguiente fotograma y el cálculo síncrono bloquearía el hilo sin que «Ejecutando…» llegue a verse. Si no existe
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

const initial = () => ({
  draft: {} as Record<string, unknown>, experimental: false, hypothesis: null, frozen: null, outcome: null, check: null, running: false, error: null as string | null, hypothesisErrors: [] as string[],
});

/** Contador de experimentos: un cálculo diferido que termina después de «Nuevo experimento» se descarta. */
let epoch = 0;

export const useLab = create<LabState>((set, get) => ({
  ...initial(),
  setParam: (key, value) => { if (get().hypothesis === null && typeof key === 'string' && key.length <= 40 && key !== '__proto__') set((s) => ({ draft: { ...s.draft, [key]: value } })); },
  setExperimental: (on) => { if (get().hypothesis === null) set({ experimental: on === true }); },
  applyPreset: (id) => {
    const preset = LAB_PRESETS.find((p) => p.id === id);
    if (preset && get().hypothesis === null) set({ draft: { ...preset.params }, experimental: preset.experimental === true });
  },
  registerHypothesis: (h) => {
    const s = get();
    if (s.hypothesis !== null) return false;
    const v = validateHypothesis(h);
    if (!v.valid) { set({ hypothesisErrors: v.errors }); return false; }
    const frozen = resolveOffered(s.draft, s.experimental);
    if (frozen.status === 'rejected') { set({ hypothesisErrors: frozen.reasons.map((r) => r.replace(/^rechazado: /, 'Parámetros rechazados: ')) }); return false; }
    set({ hypothesis: Object.freeze({ ...h, statement: h.statement.trim() }), frozen, outcome: null, check: null, error: null, hypothesisErrors: [] });
    return true;
  },
  execute: () => {
    const s = get();
    if (s.hypothesis === null || s.frozen === null || s.outcome !== null || s.running) return;
    const mine = epoch;
    set({ running: true, error: null });
    // Se espera a que la interfaz pinte «Ejecutando…» antes de un cálculo que puede tardar varios segundos.
    afterPaint(() => {
      try {
        if (mine !== epoch) return;
        const current = get();
        if (current.hypothesis === null || current.frozen === null) return;
        const outcome = runLab(current.frozen);
        if (outcome === null) { set({ error: 'El experimento no se pudo ejecutar con estos parámetros.' }); return; }
        set({ outcome, check: checkHypothesis(current.hypothesis, outcome) });
      } catch (e) {
        if (mine === epoch) set({ error: `El experimento falló: ${e instanceof Error ? e.message : String(e)}` });
      } finally {
        if (mine === epoch) set({ running: false });
      }
    });
  },
  reset: () => { epoch++; set(initial()); },
}));

if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_cdc_lab: unknown }).__dvl_cdc_lab = { store: useLab };
}
