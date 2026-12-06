/** Prioridades de este módulo para operaciones que coinciden en el mismo instante (menor primero). */
export const Prio = {
  /** Incidentes y control (caídas, recuperaciones, cambios de capacidad). */
  CONTROL: 0,
  /** La fuente genera el evento. */
  GENERATE: 1,
  /** El evento llega a cada arquitectura. */
  ARRIVE: 2,
  /** Disparo de schedulers y temporizadores de ventanas. */
  TRIGGER: 3,
  /** Pasos de procesamiento. */
  STEP: 4,
} as const;
