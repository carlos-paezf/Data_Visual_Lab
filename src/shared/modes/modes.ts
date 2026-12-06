/**
 * Modos docentes compartidos. Cambiar de modo nunca recalcula ni mueve la reproducción: solo cambia
 * qué se muestra y qué se puede editar. Qué significa cada modo dentro de un simulador (qué paneles
 * abre, qué se puede modificar) lo decide el módulo; aquí solo viven las transiciones y el candado.
 *
 *  - presentation: proyección en clase.
 *  - exploration: navegar e inspeccionar; la configuración no se edita.
 *  - lab: además, modificar parámetros (si el módulo los tiene).
 *  - evaluation: respuestas y explicaciones ocultas hasta que el docente las autorice.
 *
 * El modo evaluación es un control pedagógico de aula, no una medida de seguridad.
 */
export type Mode = 'presentation' | 'exploration' | 'lab' | 'evaluation';

export interface ModeInfo { id: Mode; label: string; tip: string }

export const MODES: readonly ModeInfo[] = [
  { id: 'presentation', label: 'Presentación', tip: 'Proyección en clase: solo reproducción y tipografía ampliada.' },
  { id: 'exploration', label: 'Exploración', tip: 'Navegar, inspeccionar y comparar. La configuración no se edita.' },
  { id: 'lab', label: 'Laboratorio', tip: 'Además, modificar parámetros e inyectar incidentes.' },
  { id: 'evaluation', label: 'Evaluación', tip: 'Preguntas con respuestas y explicaciones ocultas hasta que el docente las autorice.' },
];

export interface ModeState {
  mode: Mode;
  /** Huella del código del docente (nunca el código); null = evaluación sin código o fuera de evaluación. */
  evalCode: string | null;
  answersUnlocked: boolean;
}

/** Con el candado puesto no se muestran respuestas, explicaciones ni objetivos. */
export const answersLocked = (s: Pick<ModeState, 'mode' | 'answersUnlocked'>): boolean => s.mode === 'evaluation' && !s.answersUnlocked;

/** Huella del código (FNV-1a). No es criptografía: evita guardar o comparar el código en claro, nada más. */
export function codeMark(code: string | undefined): string | null {
  const text = code?.trim();
  if (!text) return null;
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `h${(h >>> 0).toString(16)}`;
}

/**
 * Transición de modo. Devuelve el estado nuevo o `null` si se rechaza: salir de una evaluación
 * protegida exige el código del docente.
 */
export function changeMode(state: ModeState, target: Mode, code?: string): ModeState | null {
  if (target === state.mode) return state;
  if (state.mode === 'evaluation' && state.evalCode && codeMark(code) !== state.evalCode) return null;
  if (target === 'evaluation') return { mode: target, evalCode: codeMark(code), answersUnlocked: false };
  return { mode: target, evalCode: null, answersUnlocked: false };
}

/** El docente autoriza mostrar respuestas durante la evaluación. `null` si el código no coincide. */
export function unlockAnswers(state: ModeState, code?: string): ModeState | null {
  if (state.mode !== 'evaluation') return state;
  if (state.evalCode && codeMark(code) !== state.evalCode) return null;
  return state.answersUnlocked ? state : { ...state, answersUnlocked: true };
}

/**
 * Marca de «evaluación en curso» de UN módulo en esta pestaña (`sessionStorage`): recargar no abandona
 * el modo ni su protección. La clave lleva el identificador del módulo: la evaluación de un simulador
 * no afecta a otro. Guarda la huella del código, nunca el código.
 */
export function evalStorage(moduleId: string) {
  const key = `dvl:${moduleId}:eval`;
  return {
    key,
    /** null = sin evaluación; '' = evaluación sin código; otro valor = huella del código. */
    read: (): string | null => { try { return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(key) : null; } catch { return null; } },
    write: (mark: string | null): void => {
      try {
        if (typeof sessionStorage === 'undefined') return;
        if (mark === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, mark);
      } catch { /* almacenamiento no disponible */ }
    },
  };
}

/** Estado inicial de modos de un módulo: retoma la evaluación si la pestaña se recargó en medio de una. */
export function initialModeState(moduleId: string, fallback: Mode = 'exploration'): ModeState {
  const mark = evalStorage(moduleId).read();
  return mark === null ? { mode: fallback, evalCode: null, answersUnlocked: false } : { mode: 'evaluation', evalCode: mark || null, answersUnlocked: false };
}

/** Guarda (o borra) la marca de evaluación del módulo según su estado. */
export function persistModeState(moduleId: string, state: ModeState): void {
  evalStorage(moduleId).write(state.mode === 'evaluation' ? state.evalCode ?? '' : null);
}

export interface ModeSession {
  readonly moduleId: string;
  /** Modos que ofrece el módulo, en el orden del selector. */
  readonly modes: readonly ModeInfo[];
  getState(): ModeState;
  subscribe(listener: () => void): () => void;
  /** false si se rechaza (código incorrecto al salir de una evaluación protegida). */
  setMode(mode: Mode, code?: string): boolean;
  unlockAnswers(code?: string): boolean;
}

/**
 * Sesión de modos lista para usar por los módulos que no tienen un almacén propio. Cada llamada crea
 * una sesión independiente, con su propia marca de almacenamiento.
 */
export function createModeSession(moduleId: string, options: { modes?: readonly Mode[]; initial?: Mode } = {}): ModeSession {
  const offered = options.modes ?? MODES.map((m) => m.id);
  const modes = MODES.filter((m) => offered.includes(m.id));
  const listeners = new Set<() => void>();
  let state = initialModeState(moduleId, options.initial ?? 'exploration');
  if (!offered.includes(state.mode)) state = { mode: options.initial ?? offered[0], evalCode: null, answersUnlocked: false };
  const commit = (next: ModeState | null): boolean => {
    if (!next) return false;
    if (next !== state) {
      state = next;
      persistModeState(moduleId, state);
      listeners.forEach((l) => l());
    }
    return true;
  };
  return {
    moduleId, modes,
    getState: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setMode: (mode, code) => (offered.includes(mode) ? commit(changeMode(state, mode, code)) : false),
    unlockAnswers: (code) => commit(unlockAnswers(state, code)),
  };
}
