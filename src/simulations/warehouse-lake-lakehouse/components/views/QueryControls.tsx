import { PROFILES } from '../../domain';
import { OPTIMIZATION_LABEL } from '../../content/chapters/ch09';
import { PROFILE_LABEL } from '../../content/format';
import { S2_FORMATS, S2_OPTIMIZATION_IDS } from '../../state/facts';
import { useWll } from '../../state/store';
import type { WllView } from '../../state/view';

const FORMAT_LABEL = { parquet: 'Parquet (columnar)', csv: 'CSV (por filas)' } as const;

/** Selectores de la consulta Q-S2: perfil, formato (solo el Lake elige), optimización y, en el encabezado, la variante de estadísticas. */
export function QueryControls({ view }: { view: WllView }) {
  const sel = view.selection;
  const setS2 = useWll((s) => s.setS2);
  return (
    <div className="wll-qc" role="group" aria-label="Opciones de la consulta" data-testid="query-controls">
      <fieldset>
        <legend>Perfil</legend>
        <div className="segmented">
          {PROFILES.map((p) => <button key={p} type="button" className={sel.profile === p ? 'on' : ''} aria-pressed={sel.profile === p} data-testid={`s2-profile-${p}`} onClick={() => { setS2({ profile: p }); }}>{PROFILE_LABEL[p]}</button>)}
        </div>
      </fieldset>
      <fieldset>
        <legend>Formato de archivo</legend>
        <div className="segmented">
          {S2_FORMATS.map((f) => (
            <button key={f} type="button" className={sel.format === f ? 'on' : ''} aria-pressed={sel.format === f} disabled={sel.profile !== 'lake'} data-testid={`s2-format-${f}`} onClick={() => { setS2({ format: f }); }}>{FORMAT_LABEL[f]}</button>
          ))}
        </div>
        {sel.profile !== 'lake' && <small className="muted" data-testid="s2-format-note">{sel.profile === 'warehouse' ? 'El Warehouse usa segmentos propios.' : 'El Lakehouse del escenario usa Parquet.'}</small>}
      </fieldset>
      <fieldset>
        <legend>Optimización</legend>
        <div className="segmented">
          {S2_OPTIMIZATION_IDS.map((o) => <button key={o} type="button" className={sel.optimization === o ? 'on' : ''} aria-pressed={sel.optimization === o} data-testid={`s2-opt-${o}`} onClick={() => { setS2({ optimization: o }); }}>{OPTIMIZATION_LABEL[o]}</button>)}
        </div>
      </fieldset>
    </div>
  );
}
