import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { integrityCode, profileActive, profileCode } from '../content/programs';
import { causeCode, governanceCodeOf, remediationCodeOf, type ProgramCode } from '../content/programs2';
import { generatorCode, mlCode } from '../content/programs3';
import { listingOf, neutralLine, PY_KEYWORDS, SQL_KEYWORDS, type CodeKind } from '../content/code';
import { STATE_GLYPH, STATE_LABEL } from '../content/explain';
import { checkpoints } from '../domain/evaluate';
import { playback, useDq, type SideTab } from '../state/store';
import type { DqView } from '../state/view';
import { useReducedMotion } from '../../../shared/ui/motion';

const NEUTRAL_FOOT = 'Ilustrativo: el simulador calcula con funciones del dominio, no ejecuta este código.';

function Listing({ kind, view, instant, locked }: { kind: CodeKind; view: DqView; instant: boolean; locked: boolean }) {
  const listing = listingOf(kind);
  const f = view.step;
  const active = f ? listing.lineOf[f.rule.id] ?? -1 : -1;
  return (
    <CodeListing file={listing.file} kind={listing.kind} kindTitle={listing.kindTitle}
      status={f ? `▶ ${f.rule.id}` : '○ sin evaluar'}
      variables={[['regla', f ? f.rule.id : '—'], ['evaluadas', `${view.n}/${view.evaluation.cells.length}`], ...(locked ? [] : [['incidencias', String(view.summary.incidents)] as [string, string]])]}
      lines={locked ? listing.lines.map((l) => ({ text: neutralLine(l.text, listing.comment) })) : listing.lines} activeIndex={active}
      annotation={f?.cell && !locked ? `${f.cell.recordId} → ${STATE_GLYPH[f.cell.state]}` : undefined}
      footer={locked ? NEUTRAL_FOOT : listing.footer} instant={instant} keywords={kind === 'sql' ? SQL_KEYWORDS : PY_KEYWORDS} comment={listing.comment} />
  );
}

/** Listados de los programas de perfilamiento e integridad: ilustrativos, con la línea de la operación en curso. */
function ProgramListings({ view, instant, locked }: { view: DqView; instant: boolean; locked: boolean }) {
  const comment = { py: '#', sql: '--' } as const;
  let sql: string[]; let pandas: string[]; let sqlActive: number; let pandasActive: number;
  if (view.program === 'profile' && view.profile) {
    const idx = view.profile.index;
    const col = idx === null ? null : view.profile.profile.columns[idx];
    const numeric = !!col?.profile.numeric;
    ({ pandas, sql } = profileCode(view.profile.table.id, col?.name ?? 'columna', numeric));
    pandasActive = col ? profileActive(numeric) : -1; sqlActive = col ? 0 : -1;
  } else {
    let code: ProgramCode;
    if (view.program === 'cause' && view.cause) code = causeCode(view.cause);
    else if (view.program === 'remediation' && view.remediation) code = remediationCodeOf(view.remediation);
    else if (view.program === 'governance' && view.governance) code = governanceCodeOf(view.governance, view.position);
    else if (view.program === 'ml' && view.ml) code = mlCode(view.ml);
    else if (view.program === 'generator' && view.generator) code = generatorCode(view.generator);
    else code = integrityCode(view.integrity?.op ?? null);
    ({ sql, pandas, sqlActive, pandasActive } = code);
  }
  const status = view.band ? `▶ ${view.unit} ${view.position}` : '○ sin ejecutar';
  const current = view.profile?.index == null ? '—' : view.profile.profile.columns[view.profile.index].name;
  // Variables del instante: solo datos de entrada; el número de violaciones es un resultado y se omite con el candado.
  const variables: [string, string][] = view.program === 'profile'
    ? [['columna', current], ['filas', String(view.profile?.table.rows.length ?? 0)]]
    : view.program !== 'integrity' ? [['paso', `${view.position}/${view.steps}`]]
    : [['operación', `${view.position}/${view.steps}`], ['ventas', String(view.integrity?.state.sales.length ?? 0)], ...(locked ? [] : [['violaciones', String(view.integrity?.state.violations.length ?? 0)] as [string, string]])];
  const foot = 'Ilustrativo: el simulador calcula con funciones del dominio, no ejecuta este código.';
  return (
    <div className="editors">
      <CodeListing file="calidad.py" kind="Python · pandas" kindTitle="Ilustrativo" status={status} variables={variables} lines={pandas.map((text) => ({ text: locked ? neutralLine(text, '#') : text }))} activeIndex={pandasActive} footer={foot} instant={instant} keywords={PY_KEYWORDS} comment={comment.py} />
      <CodeListing file="calidad.sql" kind="SQL · PostgreSQL" kindTitle="Ilustrativo" status={status} variables={variables} lines={sql.map((text) => ({ text: locked ? neutralLine(text, '--') : text }))} activeIndex={sqlActive} footer={foot} instant={instant} keywords={SQL_KEYWORDS} comment={comment.sql} />
    </div>
  );
}

/** Explicación completa del paso: los mismos campos que la banda, sin recortes. */
function Explain({ view }: { view: DqView }) {
  if (view.program !== 'rules') {
    return (
      <div className="explain" data-testid="explain">
        {!view.band ? <p className="muted">Avance un paso para ver la explicación.</p> : (
          <section className="explain-block"><dl className="eos">{view.band.fields.map((f) => <div key={f.id} className={f.wide ? 'why' : undefined}><dt>{f.label}</dt><dd>{f.text}</dd></div>)}</dl></section>
        )}
      </div>
    );
  }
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
  if (view.history) {
    const entries = view.history.map((h, i) => ({ key: i + 1, at: `Paso ${i + 1}`, source: locked ? '' : h.source, sourceClass: !locked && h.bad ? 'failed' : '', label: locked ? h.lockedLabel ?? h.label : h.label, note: locked ? '' : h.note, onSelect: () => playback.seek(i + 1) }));
    return <OperationLog entries={entries} empty="Sin pasos todavía." label="Historial de pasos" />;
  }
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
      note: locked ? '' : view.granularity === 'cell' ? `${STATE_GLYPH[worst?.state ?? 'NOT_EVALUATED']} ${STATE_LABEL[worst?.state ?? 'NOT_EVALUATED']}` : `${at.filter((c) => c.state === 'FAIL').length} ✕`,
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
  const reducedMotion = useReducedMotion(useDq((s) => s.motion));
  const set = useDq((s) => s.set);
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === tab) ? tab : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="dq-side-panel" />
      <div id="dq-side-panel" role="tabpanel" className="side-body">
        {current === 'code' && (
          view.program === 'rules' ? (
            <div className="editors">
              <Listing kind="pandas" view={view} instant={reducedMotion} locked={locked} />
              <Listing kind="sql" view={view} instant={reducedMotion} locked={locked} />
              <Listing kind="pandera" view={view} instant={reducedMotion} locked={locked} />
            </div>
          ) : <ProgramListings view={view} instant={reducedMotion} locked={locked} />
        )}
        {current === 'explain' && <Explain view={view} />}
        {current === 'history' && <History view={view} locked={locked} />}
      </div>
    </div>
  );
}

