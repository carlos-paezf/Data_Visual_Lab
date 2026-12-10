import type { DlView } from '../../state/view';

export interface StageViewProps {
  readonly view: DlView;
  readonly hidden: ReadonlySet<string>;
  readonly locked: boolean;
  readonly reducedMotion: boolean;
}
