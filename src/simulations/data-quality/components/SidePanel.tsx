import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { listingOf, PY_KEYWORDS, SQL_KEYWORDS, type CodeKind } from '../content/code';
import { STATE_GLYPH } from '../content/explain';
import { checkpoints } from '../domain/evaluate';
import { playback, useDq, type SideTab } from '../state/store';
import type { DqView } from '../state/view';

function Listing({ kind, view, instant, locked }: { kind: CodeKind; view: DqView; instant: boolean; locked: boolean }) {
  const listing = listingOf(kind);
  const f = view.step;
  const active = f ? listing.lineOf[f.rule.id] ?? -1 : -1;
  return (
    <CodeListing file={listing.file} kind={listing.kind} kindTitle={listing.kindTitle}
      status={f ? `▶ ${f.rule.id}` : '○ sin evaluar'}
      variables={[['regla', f ? f.rule.id : '—'], ['evaluadas', `${view.n}/${view.evaluation.cells.length}`], ...(locked ? [] : [['incidencias', String(view.summary.incidents)] as [string, string]])]}
      lines={listing.lines} activeIndex={active}
      annotation={f?.cell ? `${f.cell.recordId} → ${STATE_GLYPH[f.cell.state]}` : undefined}
      footer={listing.footer} instant={instant} keywords={kind === 'pandas' ? PY_KEYWORDS : SQL_KEYWORDS} comment={listing.comment} />
  );
}

/** Explicación completa del paso: los mismos campos que la banda, sin recortes. */
function Explain({ view }: { view: DqView }) {
  const f = view.step;
  if (!f) return <div className="explain" data-testid="explain"><p className="muted">Avance un paso para ver qué comprueba la primera regla.</p></div>;
  return (
    <div className="explain" data-testid="explain">
      <section className="explain-block">
        <h3><span className="lane-tag">{f.rule.id}</span> {f.rule.name}</h3>
        <dl className="eos">
          <div><dt>Entrada</dt><dd>{f.input.table} · {f.input.columns} · {f.input.scope}</dd></div>
          <div><dt>Condición</dt><dd>{f.condition}</dd></div>
          <div><dt>Observado</dt><dd>{f.observed}</dd></div>
          <div><dt>Resultado</dt><dd>{f.resultText}</dd></div>
          <div><dt>Evidencia</dt><dd>{f.evidence}</dd></div>
          <div><dt>Impacto</dt><dd>{f.rule.id}: {f.impact.before} → {f.impact.after}; incidencias {f.impact.incidentsBefore} → {f.impact.incidentsAfter}</dd></div>
          <div className="why"><dt>Explicación</dt><dd>{f.explanation}</dd></div>
          <div className="why"><dt>Tratamiento</dt><dd>{f.treatment}</dd></div>
        </dl>
      </section>
    </div>
  );
}

/** Historial navegable: un punto de parada por entrada; al elegirlo, la reproducción salta a él. */
function History({ view, locked }: { view: DqView; locked: boolean }) {
  const cps = checkpoints(view.evaluation, view.granularity);
  const entries = Array.from({ length: view.position }, (_, i) => {
    const k = i + 1;
    const at = view.evaluation.cells.slice(cps[k - 1], cps[k]);
    const rule = at[0]?.ruleId ?? '';
    const worst = at.find((c) => c.state === 'ERROR') ?? at.find((c) => c.state === 'FAIL') ?? at.find((c) => c.state === 'UNKNOWN') ?? at[0];
    return {
      key: k, at: `Paso ${k}`, source: rule, sourceClass: !locked && worst?.state === 'FAIL' ? 'failed' : '',
      label: view.granularity === 'cell' ? `${at[0]?.recordId} · ${rule}` : `Regla ${rule}`,
      // Con el candado el historial no adelanta resultados: solo dice qué se inspeccionó.
      note: locked ? '' : view.granularity === 'cell' ? `${STATE_GLYPH[worst?.state ?? 'NOT_EVALUATED']} ${worst?.state ?? ''}` : `${at.filter((c) => c.state === 'FAIL').length} ✕`,
      onSelect: () => playback.seek(k),
    };
  });
  return <OperationLog entries={entries} empty="Sin pasos todavía." label="Historial de pasos de la evaluación" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: código de la regla en curso (Pandas y SQL), explicación e historial navegable. */
export function SidePanel({ view, locked, tabOverride }: { view: DqView; locked: boolean; /** Pestaña inyectada (render estático en pruebas). */ tabOverride?: SideTab }) {
  const stored = useDq((s) => s.sideTab);
  const tab = tabOverride ?? stored;
  const reducedMotion = useDq((s) => s.reducedMotion);
  const set = useDq((s) => s.set);
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === tab) ? tab : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="dq-side-panel" />
      <div id="dq-side-panel" role="tabpanel" className="side-body">
        {current === 'code' && (
          <div className="editors">
            <Listing kind="pandas" view={view} instant={reducedMotion} locked={locked} />
            <Listing kind="sql" view={view} instant={reducedMotion} locked={locked} />
          </div>
        )}
        {current === 'explain' && <Explain view={view} />}
        {current === 'history' && <History view={view} locked={locked} />}
      </div>
    </div>
  );
}

