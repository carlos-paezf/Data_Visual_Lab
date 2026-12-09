import type { ComponentType } from 'react';
import type { CdcView } from '../../state/view';

/** Lo que recibe toda vista del escenario (se calcula en `Stage`; una vista no toma estado del armazón por su cuenta). */
export interface StageViewProps {
  /** Instante actual de la ejecución del capítulo: función pura de (variante, posición). */
  readonly view: CdcView;
  /** Claves de elementos que el candado oculta en este capítulo (véase `concealedKeys`). Una vista debe respetarlas. */
  readonly hidden: ReadonlySet<string>;
  /** `true` con la evaluación bloqueada. */
  readonly locked: boolean;
  /** Movimiento reducido efectivo: la vista no puede cambiar de estado lógico por él. */
  readonly reducedMotion: boolean;
}

export interface StageViewDef {
  readonly id: string;
  /** Texto de la pestaña (corto). */
  readonly label: string;
  /** Descripción de la vista (título de la pestaña y nombre accesible del panel). */
  readonly hint: string;
  readonly Component: ComponentType<StageViewProps>;
}
