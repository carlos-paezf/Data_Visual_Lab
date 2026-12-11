import type { DgView } from '../../state/view';

export interface StageViewProps {
  readonly view: DgView;
  readonly hidden: ReadonlySet<string>;
  readonly locked: boolean;
  readonly reducedMotion: boolean;
}
