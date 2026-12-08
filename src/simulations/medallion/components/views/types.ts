import type { ComponentType } from 'react';
import type { MedView } from '../../state/view';

/** Lo que recibe toda vista del escenario (se calcula en `Stage`; una vista no toma estado del armazón por su cuenta). */
export interface StageViewProps {
  /** Instante actual de la ejecución del capítulo: función pura de (ejecución, posición). `view.mr` es la ejecución completa. */
  readonly view: MedView;
  /**
   * Claves de elementos que el candado oculta en este capítulo (véase `concealedKeys`). Una vista que muestre un elemento
   * cuya clave está aquí debe ocultar su contenido, y bajo el candado no puede distinguir aprobado de bloqueado o fallido (VC-01).
   */
  readonly hidden: ReadonlySet<string>;
  /** `true` con la evaluación bloqueada (equivale a que `hidden` pueda no estar vacío). */
  readonly locked: boolean;
  /** Movimiento reducido efectivo: la vista no puede cambiar de estado lógico por él. */
  readonly reducedMotion: boolean;
}

/** Registro de una vista del escenario (una entrada de `STAGE_VIEWS`). */
export interface StageViewDef {
  /** Identificador que los capítulos nombran en `stage` y `stages`. Único. */
  readonly id: string;
  /** Texto de la pestaña (corto). */
  readonly label: string;
  /** Descripción de la vista (título de la pestaña y nombre accesible del panel). */
  readonly hint: string;
  readonly Component: ComponentType<StageViewProps>;
}
