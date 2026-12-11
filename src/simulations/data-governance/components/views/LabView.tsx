import { Tabs } from '../../../../shared/ui/Tabs';
import { useLab, type LabTab } from '../../state/labStore';
import '../../styles/views/lab.css';
import { Activities } from './lab/Activities';
import { BatchPanel } from './lab/BatchPanel';
import { CasePanel } from './lab/CasePanel';
import type { StageViewProps } from './types';

const TABS = [
  { id: 'casos' as const, label: 'Casos', testId: 'lab-tab-casos' },
  { id: 'actividades' as const, label: 'Actividades por rol', testId: 'lab-tab-actividades' },
  { id: 'lote' as const, label: 'Lote sintético', testId: 'lab-tab-lote' },
];

/** Vista `lab` (agente D4): predicción y contraste con el oráculo, cinco actividades por rol y un lote sintético. */
export function LabView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const tab = useLab((s) => s.tab);
  const setTab = useLab((s) => s.setTab);
  return (
    <div className="lab" data-testid="lab-view" data-reduced={reducedMotion ? 'true' : 'false'}>
      <p className="muted lab-note">Laboratorio · políticas ficticias y datos sintéticos.</p>
      <Tabs<LabTab> items={TABS} value={tab} onChange={setTab} label="Secciones del laboratorio" panelId="lab-panel" className="tabs lab-tabs" />
      <div id="lab-panel" role="tabpanel" className="lab-panel">
        {tab === 'casos' && <CasePanel view={view} hidden={hidden} locked={locked} />}
        {tab === 'actividades' && <Activities hidden={hidden} />}
        {tab === 'lote' && <BatchPanel hidden={hidden} />}
      </div>
    </div>
  );
}
