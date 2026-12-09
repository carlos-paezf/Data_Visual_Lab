/**
 * Registro de TIPOS DE EXPERIENCIA. Cada capítulo declara el suyo (`Chapter.experience`) y el tipo dice cómo se construyen las
 * ejecuciones (`Run`) del capítulo a partir de la variante y la selección, qué ejecución conduce la reproducción, cómo se alinean
 * las demás y qué cifras derivadas del dominio alimentan la conclusión. Ni el almacén (`store.ts`) ni el modelo de vista (`view.ts`)
 * conocen capítulos concretos: preguntan a la experiencia.
 *
 *  - `comparator` (capítulo 1): los tres perfiles con el mismo escenario (S0/S1), alineados con el perfil conductor.
 *  - `query` (capítulo 9): una ejecución S2 que depende de la selección (perfil, formato, optimización) y de la variante de estadísticas.
 *  - `run` (capítulos 2 a 8 y Incremento E): una ejecución única de un escenario de `integration/` elegido por la variante.
 *
 * Añadir un tipo = añadir una entrada a `EXPERIENCES`; `ExperienceId` se deriva de sus claves.
 */
import { PROFILES, type ProfileId, type Run } from '../domain';
import type { Chapter, ChapterFacts, Variant } from '../content/chapters/common';
import { s2Facts, scenarioFacts, profileFacts, type S2Config } from './facts';
import { labRunFor, type LabSelection } from './lab';
import { alignPositions, runFor, runsOf, translatePosition } from './runs';

/** Selección del usuario sobre el escenario de consulta (capítulo 9): la variante fija la variante de estadísticas y la política. */
export interface S2Selection { readonly profile: ProfileId; readonly format: S2Config['format']; readonly optimization: S2Config['optimization'] }

export interface ExperienceCtx {
  readonly chapter: Chapter;
  readonly variant: Variant;
  /** Perfil que conduce la reproducción (solo lo usa `comparator`). */
  readonly focus: ProfileId;
  readonly s2: S2Selection;
  /** Capítulo 16: selección vigente del laboratorio (parámetros solicitados, hipótesis e incidente). Sin ella se usan los valores de la variante. */
  readonly lab?: LabSelection;
}

export interface BuiltRuns {
  readonly runs: readonly Run[];
  /** Índice de la ejecución que conduce la reproducción. */
  readonly driver: number;
}

export interface Experience {
  /** El estudiante puede cambiar el perfil que conduce la reproducción. */
  readonly focusable: boolean;
  /** El estudiante puede cambiar la selección S2 (perfil, formato, optimización). */
  readonly selectable: boolean;
  /** Al cambiar de variante: volver al inicio o conservar la posición (o ir al final si estaba al final). */
  readonly onVariant: 'start' | 'end-or-same';
  build(ctx: ExperienceCtx): BuiltRuns;
  /** Posición de cada ejecución cuando la conductora está en `position`. */
  align(built: BuiltRuns, position: number): readonly number[];
  /** Cifras derivadas del dominio para la conclusión y las respuestas. */
  facts(ctx: ExperienceCtx, built: BuiltRuns): Omit<ChapterFacts, 'variant'>;
  /** Perfil conductor y selección tras elegir capítulo o variante. */
  adapt(ctx: ExperienceCtx): { readonly focus: ProfileId; readonly s2: S2Selection };
  /** Posición equivalente al cambiar el perfil conductor (solo si `focusable`). */
  refocus?(ctx: ExperienceCtx, from: ProfileId, to: ProfileId, position: number): number;
}

/** Configuración S2 efectiva: la selección más la variante de estadísticas y la política de la variante. */
export const s2ConfigFor = (variant: Variant, sel: S2Selection): S2Config => ({ ...sel, stats: variant.stats ?? 'complete', policy: variant.policy ?? 'safe' });

const NO_FACTS = { scenario: null, s2: null, run: null } as const;

const comparator: Experience = {
  focusable: true, selectable: false, onVariant: 'start',
  build: ({ variant, focus }) => {
    const runs = runsOf(variant.scenario, {});
    return { runs: PROFILES.map((p) => runs[p]), driver: PROFILES.indexOf(focus) };
  },
  align: (built, position) => {
    const byProfile = Object.fromEntries(built.runs.map((r) => [r.profile, r])) as Record<ProfileId, Run>;
    const at = alignPositions(byProfile, built.runs[built.driver].profile, position);
    return built.runs.map((r) => at[r.profile]);
  },
  facts: ({ variant }) => ({ ...NO_FACTS, scenario: scenarioFacts(variant.scenario as 'S0-load' | 'S1-evolution') }),
  adapt: ({ variant, s2 }) => ({ focus: variant.focus, s2 }),
  refocus: ({ variant }, from, to, position) => translatePosition(runsOf(variant.scenario, {}), from, to, position),
};

const query: Experience = {
  focusable: false, selectable: true, onVariant: 'end-or-same',
  build: ({ variant, s2 }) => {
    const cfg = s2ConfigFor(variant, s2);
    return { runs: [runFor('S2-read', { profile: cfg.profile, variant: cfg.stats, optimization: cfg.optimization, statsPolicy: cfg.policy, format: cfg.format })], driver: 0 };
  },
  align: (_built, position) => [position],
  facts: ({ variant, s2 }) => ({ ...NO_FACTS, s2: s2Facts(s2ConfigFor(variant, s2)) }),
  // La estadística desactualizada solo existe en metadatos de tabla: en el Lake no aplica, así que se pasa al Lakehouse.
  adapt: ({ variant, focus, s2 }) => ({ focus, s2: variant.stats === 'stale' && s2.profile === 'lake' ? { ...s2, profile: 'lakehouse' } : s2 }),
};

const single: Experience = {
  focusable: false, selectable: false, onVariant: 'start',
  build: ({ variant }) => ({ runs: [runFor(variant.scenario, { ...variant.options, profile: variant.focus })], driver: 0 }),
  align: (_built, position) => [position],
  facts: (_ctx, built) => ({ ...NO_FACTS, run: profileFacts(built.runs[0]) }),
  adapt: ({ variant, s2 }) => ({ focus: variant.focus, s2 }),
};

/**
 * `lab` (capítulo 16): la ejecución sale de la selección del laboratorio (`labExecute`, solicitado → aceptado → efectivo) o del incidente elegido
 * (`runIncident`). La ejecución se calcula una vez por selección (caché de `state/lab.ts`); cambiar la selección es una acción explícita del estudiante.
 */
const lab: Experience = {
  focusable: false, selectable: false, onVariant: 'start',
  build: ({ variant, lab: sel }) => ({ runs: [labRunFor(variant, sel)], driver: 0 }),
  align: (_built, position) => [position],
  facts: (_ctx, built) => ({ ...NO_FACTS, run: profileFacts(built.runs[0]) }),
  adapt: ({ variant, s2 }) => ({ focus: variant.focus, s2 }),
};

export const EXPERIENCES = { comparator, query, run: single, lab } as const satisfies Record<string, Experience>;
export type ExperienceId = keyof typeof EXPERIENCES;
export const experienceOf = (chapter: Chapter): Experience => EXPERIENCES[chapter.experience];
