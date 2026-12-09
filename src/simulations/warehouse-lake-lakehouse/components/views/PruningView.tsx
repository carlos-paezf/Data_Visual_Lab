import { COUNTER_LABEL, fmtInt, PROFILE_LABEL } from '../../content/format';
import { OPTIMIZATION_LABEL } from '../../content/chapters/ch09';
import { PROFILES } from '../../domain';
import { s2Facts, S2_OPTIMIZATION_IDS, type S2Facts } from '../../state/facts';
import { filesOf, totalsOf } from '../../state/runs';
import { s2ConfigOf } from '../../state/store';
import type { WllView } from '../../state/view';
import { Masked } from '../bits';
import { QueryControls } from './QueryControls';
import { DivergenceBanner, QueryOutcome } from './QueryPlanView';
import type { StageViewProps } from './types';

interface Stage { id: string; label: string; value: number | null; base: number; needs: string }

const NA = '—';
const safeFacts = (v: WllView, patch: Partial<WllView['selection']>): S2Facts | null => {
  try { return s2Facts(s2ConfigOf(v.variant.id, { ...v.selection, ...patch })); } catch { return null; }
};

/** Embudo: de los archivos candidatos a las filas devueltas, frente a la ejecución sin optimización (que sale de la misma consulta en el dominio). */
function funnel(view: WllView): Stage[] {
  const s2 = view.s2 as S2Facts;
  const q = view.focus.query;
  const ran = new Set((q?.executed ?? []).map((o) => o.kind));
  const t = totalsOf(q?.executed ?? []);
  const base = safeFacts(view, { optimization: 'none' })?.totals ?? s2.totals;
  const hasPrune = s2.query.operators.some((o) => o.kind === 'PartitionPrune');
  const listed = ran.has('ListOrSelectFiles') && (!hasPrune || ran.has('PartitionPrune'));
  const v = (kind: string, n: number): number | null => (ran.has(kind) ? n : null);
  return [
    { id: 'candidates', label: COUNTER_LABEL['filesCandidates'], value: v('ListOrSelectFiles', t.filesCandidates), base: base.filesCandidates, needs: 'ListOrSelectFiles' },
    { id: 'afterPartition', label: 'Archivos tras la poda de particiones', value: listed ? t.filesCandidates - t.filesSkippedByPartition : null, base: base.filesCandidates, needs: 'PartitionPrune' },
    { id: 'opened', label: COUNTER_LABEL['filesOpened'], value: v('OpenFile', t.filesOpened), base: base.filesOpened, needs: 'OpenFile' },
    { id: 'groups', label: COUNTER_LABEL['groupsRead'], value: v('Scan', t.groupsRead), base: base.groupsRead, needs: 'Scan' },
    { id: 'columns', label: COUNTER_LABEL['columnsRead'], value: v('Scan', t.columnsRead), base: base.columnsRead, needs: 'Scan' },
    { id: 'examined', label: COUNTER_LABEL['rowsExamined'], value: v('Scan', t.rowsExamined), base: base.rowsExamined, needs: 'Scan' },
    { id: 'pushdown', label: COUNTER_LABEL['rowsAfterPushdown'], value: v('Scan', t.rowsAfterPushdown), base: base.rowsAfterPushdown, needs: 'Scan' },
    { id: 'bytes', label: COUNTER_LABEL['bytesSimulated'], value: v('OpenFile', t.bytesSimulated), base: base.bytesSimulated, needs: 'OpenFile' },
  ];
}

const MECHANISM_LABEL = { partition: 'poda de particiones', stats: 'estadísticas', none: 'ninguno' } as const;
const partitionText = (p: Readonly<Record<string, string>> | null): string => (p ? Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ') : '—');

/** Decisión por archivo de la ejecución (`ExecTrace.files`): qué se abrió, qué se descartó y qué mecanismo lo decidió. */
function FileDecisions({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const q = view.focus.query;
  if (hidden.has('pruning:files')) return <section aria-label="Decisión por archivo"><h4>Decisión por archivo</h4><Masked /></section>;
  const files = q?.complete ? filesOf(q.query) : [];
  return (
    <section className="wll-files-decision" aria-label="Decisión por archivo" data-testid="file-decisions">
      <h4>Decisión por archivo <small className="muted">de la traza ejecutada; las sumas por archivo son los contadores de arriba</small></h4>
      {files.length === 0 ? <p className="muted">Se muestra cuando la consulta termina de ejecutarse.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Tabla de decisiones por archivo">
          <table className="wll-table">
            <thead><tr><th scope="col">Archivo</th><th scope="col">Partición</th><th scope="col">Abierto</th><th scope="col">Decisión</th><th scope="col">Mecanismo</th><th scope="col">Grupos leídos</th><th scope="col">Grupos descartados</th></tr></thead>
            <tbody>{files.map((f) => (
              <tr key={f.path} data-testid={`filedec-${f.path.split('/').slice(-1)[0].replace(/\.[a-z]+$/, '')}`} data-decision={f.decision} data-mechanism={f.mechanism} data-opened={f.opened}>
                <th scope="row">{f.path.split('/').slice(-1)[0]}</th><td>{partitionText(f.partition)}</td><td>{f.opened ? 'sí' : 'no'}</td>
                <td>{f.decision === 'read' ? '▶ leído' : '✕ descartado'}{f.opened && f.decision === 'discarded' ? ' (tras abrirlo)' : ''}{f.statsIgnored ? ' · estadística ignorada' : ''}</td>
                <td>{MECHANISM_LABEL[f.mechanism]}</td><td className="num">{f.groupsRead}</td><td className="num">{f.groupsSkipped}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const REQUIRES: Readonly<Record<string, number>> = { partitionPruning: 1, projectionPruning: 2, dataSkipping: 3, predicatePushdown: 4 };

function Mechanism({ id, title, uses, optimizationKey, effect, view, wide }: { id: string; title: string; uses: string; optimizationKey: string; effect: string; view: WllView; wide?: boolean }) {
  const s2 = view.s2 as S2Facts;
  const level = S2_OPTIMIZATION_IDS.indexOf(s2.cfg.optimization);
  const asked = level >= REQUIRES[optimizationKey];
  const ignored = s2.ignored.find((i) => i.optimization === optimizationKey);
  const state = !asked ? 'no pedida' : ignored ? 'ignorada' : 'aplicada';
  return (
    <article className={`wll-mech ${wide ? 'wide' : ''}`} data-testid={`mech-${id}`} data-state={state} aria-label={title}>
      <h4>{title} <span className="status-chip">{state}</span></h4>
      <p className="muted">Usa: {uses}</p>
      <p data-testid={`mech-${id}-effect`}><b>Efecto medido:</b> {effect}</p>
      {ignored && <p className="muted">{ignored.reason}</p>}
    </article>
  );
}

/** Capítulo 9: el inspector de poda. El embudo y las cuatro tarjetas muestran contadores de la traza; ninguno es una estimación. */
export function PruningView({ view, hidden }: StageViewProps) {
  const s2 = view.s2;
  if (!s2) return null;
  const q = view.focus.query;
  const ran = new Set((q?.executed ?? []).map((o) => o.kind));
  const t = totalsOf(q?.executed ?? []);
  const scanned = ran.has('Scan');
  const n = (k: number): string => fmtInt(k);
  const stages = funnel(view);
  const cross = PROFILES.map((p) => ({ profile: p, facts: safeFacts(view, { profile: p }) }));
  return (
    <section className="wll-prune" aria-label="Inspector de poda" data-testid="pruning-inspector">
      <QueryControls view={view} />
      {hidden.has('pruning:funnel') ? <section aria-label="Embudo de poda"><h4>Embudo de poda</h4><Masked /></section> : (
        <section aria-label="Embudo de poda" data-testid="funnel">
          <h4>Embudo de poda <small className="muted">frente a la misma consulta sin optimización · bytes SIMULADOS</small></h4>
          <ul className="wll-funnel">
            {stages.map((s) => {
              const pct = s.value === null || s.base === 0 ? 0 : Math.max(0, Math.min(100, Math.round((s.value / s.base) * 100)));
              return (
                <li key={s.id} data-testid={`funnel-${s.id}`} data-value={s.value ?? ''}>
                  <span className="f-label">{s.label}</span>
                  <span className="f-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                  <b className="f-val">{s.value === null ? NA : n(s.value)}</b>
                  <small className="muted">{s.value === null ? 'aún no ejecutado' : `de ${n(s.base)} sin optimización`}</small>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <DivergenceBanner view={view} hidden={hidden} />
      {hidden.has('pruning:cards') ? <section aria-label="Mecanismos"><h4>Mecanismos</h4><Masked /></section> : (
        <section className="wll-mechs" aria-label="Mecanismos que evitan trabajo">
          <Mechanism id="partition" title="Poda de particiones" uses="la ruta del archivo (mes=…)" optimizationKey="partitionPruning" view={view}
            effect={ran.has('PartitionPrune') || ran.has('ListOrSelectFiles') ? `${n(t.filesSkippedByPartition)} archivos descartados sin abrirlos` : 'aún no ejecutado'} />
          <Mechanism id="projection" title="Poda de proyección" uses="las columnas que la consulta necesita" optimizationKey="projectionPruning" view={view}
            effect={scanned ? `${n(t.columnsRead)} columnas leídas por grupo (el archivo tiene 4)` : 'aún no ejecutado'} />
          <Mechanism id="stats" title="Descarte por estadísticas (data skipping)" uses="mínimo y máximo por columna de cada archivo o grupo" optimizationKey="dataSkipping" view={view}
            effect={ran.has('FileSkip') || ran.has('RowGroupSkip') || scanned ? `${n(t.filesSkippedByStats)} archivos y ${n(t.groupsSkipped)} grupos descartados; ${n(t.statsIgnoredStale)} estadísticas ignoradas por desactualizadas` : 'aún no ejecutado'} />
          <Mechanism id="pushdown" title="Predicate pushdown" uses="el filtro evaluado dentro del lector" optimizationKey="predicatePushdown" view={view}
            effect={scanned ? `${n(t.rowsExamined)} filas examinadas, ${n(t.rowsAfterPushdown)} entregadas al operador superior` : 'aún no ejecutado'} />
        </section>
      )}
      <FileDecisions view={view} hidden={hidden} />
      <section className="wll-cross" aria-label="Los tres perfiles con la misma selección" data-testid="cross-profile">
        <h4>Los tres perfiles con la misma selección <small className="muted">({OPTIMIZATION_LABEL[s2.cfg.optimization]}; ejecuciones completas del dominio)</small></h4>
        {hidden.has('plan:totals') ? <Masked /> : (
          <table className="wll-table">
            <thead><tr><th scope="col">Perfil</th><th scope="col">Archivos abiertos</th><th scope="col">Grupos leídos</th><th scope="col">Bytes SIMULADOS</th><th scope="col">Veredicto</th></tr></thead>
            <tbody>{cross.map(({ profile, facts }) => (
              <tr key={profile} data-testid={`cross-${profile}`} data-current={profile === s2.cfg.profile || undefined}>
                <th scope="row">{PROFILE_LABEL[profile]}{profile === s2.cfg.profile ? ' (actual)' : ''}</th>
                {facts ? <><td className="num">{n(facts.totals.filesOpened)}</td><td className="num">{n(facts.totals.groupsRead)}</td><td className="num">{n(facts.totals.bytesSimulated)}</td>
                  <td>{hidden.has('query:verdict') ? <Masked /> : facts.verdict.kind === 'equivalent' ? '✓ equivalente' : facts.verdict.kind === 'divergent' ? '⚠ DIVERGENTE' : '? no evaluable'}</td></>
                  : <td colSpan={4} className="muted">no aplica a esta variante</td>}
              </tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <QueryOutcome view={view} hidden={hidden} />
    </section>
  );
}
