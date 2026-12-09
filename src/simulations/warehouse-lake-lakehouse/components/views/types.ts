import type { WllView } from '../../state/view';

export interface StageViewProps {
  readonly view: WllView;
  readonly hidden: ReadonlySet<string>;
  readonly locked: boolean;
  readonly reducedMotion: boolean;
}
