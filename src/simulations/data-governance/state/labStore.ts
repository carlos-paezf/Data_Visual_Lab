/**
 * Estado de la interfaz del laboratorio (agente D4). Es propio de la vista `lab`: el almacén compartido `useDg` no lo conoce.
 * Nada de lo guardado aquí es un resultado del motor: son las respuestas del estudiante y los parámetros del formulario.
 */
import { create } from 'zustand';
import { LAB_DEFAULTS, type LabParams } from './lab';
import { EMPTY_PREDICTION, type Prediction } from './models/lab';
import type { ExceptionDraftInput, ImpactKind, QueueChoice } from './labActivities';
import { EXCEPTION_DEFAULT } from './labActivities';

export type LabTab = 'casos' | 'actividades' | 'lote';
export type ActivityId = 'cola' | 'excepcion' | 'atacante' | 'comite' | 'auditor';

interface LabUi {
  tab: LabTab;
  activity: ActivityId;
  /** Predicción por solicitud. */
  predictions: Record<string, Prediction>;
  /** Solicitudes cuyo contraste con el oráculo ya se ejecutó. */
  contrasted: Record<string, true>;
  params: LabParams;
  queueApprover: string;
  queueChoices: Record<string, QueueChoice | undefined>;
  queueRan: boolean;
  exception: ExceptionDraftInput;
  exceptionRan: boolean;
  attackPair: string;
  attackRan: boolean;
  committeeGuesses: Record<string, ImpactKind | undefined>;
  committeeRan: boolean;
  auditFile: string;
  auditChoices: Record<string, string | undefined>;
  auditChecked: Record<string, true>;
  setTab: (t: LabTab) => void;
  setActivity: (a: ActivityId) => void;
  predict: (id: string, patch: Partial<Prediction>) => void;
  contrast: (id: string) => void;
  setParams: (p: LabParams) => void;
  patch: (p: Partial<LabUi>) => void;
  reset: () => void;
}

const initial = () => ({
  tab: 'casos' as LabTab, activity: 'cola' as ActivityId, predictions: {}, contrasted: {}, params: LAB_DEFAULTS,
  queueApprover: 'U-OWN', queueChoices: {}, queueRan: false, exception: EXCEPTION_DEFAULT, exceptionRan: false,
  attackPair: 'sin-cali', attackRan: false, committeeGuesses: {}, committeeRan: false, auditFile: 'expediente-1', auditChoices: {}, auditChecked: {},
});

export const useLab = create<LabUi>((set) => ({
  ...initial(),
  setTab: (tab) => set({ tab }),
  setActivity: (activity) => set({ activity }),
  predict: (id, patch) => set((s) => ({ predictions: { ...s.predictions, [id]: { ...(s.predictions[id] ?? EMPTY_PREDICTION), ...patch } }, contrasted: Object.fromEntries(Object.entries(s.contrasted).filter(([k]) => k !== id)) })),
  contrast: (id) => set((s) => ({ contrasted: { ...s.contrasted, [id]: true } })),
  setParams: (params) => set({ params }),
  patch: (p) => set(p),
  reset: () => set(initial()),
}));

/** Para pruebas y para el gancho de desarrollo. */
export const resetLab = (): void => useLab.getState().reset();
