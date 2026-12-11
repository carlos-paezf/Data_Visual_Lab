/**
 * Cotas del dominio (§5.4, §18). Las del laboratorio se calibran con `bench-dg-ui` antes de exponerse en la interfaz:
 * el formulario solo ofrece lo medido.
 */

/** Ventana de la diferenciación (v2), en ticks. */
export const DIFF_WINDOW = 30;
/** Respuestas agregadas que conserva el historial de diferenciación por sujeto y finalidad. */
export const DIFF_HISTORY = 64;

/** Umbral de grupo pequeño en la política canónica (v1 y v2). */
export const K_V1 = 3;
export const K_V2 = 5;

/** TTL de la caché de decisiones del PEP en el incidente «revocación no aplicada». */
export const INCIDENT_CACHE_TTL = 3;

/** Capacidad oficial del motor (§18). */
export const OFFICIAL_MAX_SUBJECTS = 1_000;
export const OFFICIAL_MAX_RULES = 50;
export const OFFICIAL_MAX_REQUESTS = 5_000;

/** Capacidad experimental (solo dominio; el estimador avisa o rechaza). */
export const EXPERIMENTAL_MAX_SUBJECTS = 10_000;
export const EXPERIMENTAL_MAX_REQUESTS = 20_000;

/** Umbrales del estimador del laboratorio, en milisegundos estimados (provisionales hasta medir). */
export const LAB_WARN_MS = 1_000;
export const LAB_REJECT_MS = 3_000;

/** Límites de las entradas externas (laboratorio y enlaces). */
export const LAB_MIN_SUBJECTS = 8;
export const LAB_MIN_RULES = 5;
export const LAB_MAX_CITIES = 12;
export const LAB_MAX_SALES_PER_SUBJECT = 6;
export const LAB_K_MIN = 2;
export const LAB_K_MAX = 10;
export const LAB_DIFF_WINDOW_MAX = 60;
export const LAB_CACHE_TTL_MAX = 10;
export const SEED_MAX = 4_294_967_295;
