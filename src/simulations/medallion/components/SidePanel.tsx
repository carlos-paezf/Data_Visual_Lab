import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { firstMention, termById } from '../../../shared/glossary/glossary';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { activeLines, CODE_KINDS, LISTINGS, type CodeKind } from '../domain/code';
import { LAYER_SHORT, OP_LABEL, STATE_GLYPH } from '../content/format';
import { codeSummary } from './NarrativeCard';
import { closeRecord } from '../state/focus';
import { RecordInspector } from './RecordInspector';
import { playback, useMed, type SideTab } from '../state/store';
import type { MedView } from '../state/view';

const SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'LEFT', 'JOIN', 'ON', 'USING', 'INSERT', 'INTO', 'MERGE', 'WHEN', 'MATCHED', 'THEN', 'UPDATE', 'SET', 'NOT', 'EXISTS', 'CREATE', 'OR', 'REPLACE',
  'TEMP', 'VIEW', 'TABLE', 'GROUP', 'BY', 'ORDER', 'PARTITION', 'OVER', 'CASE', 'AND', 'IS', 'NULL', 'UNION', 'ALL', 'INSERT', 'VALUES', 'COUNT', 'SUM', 'COALESCE',
]);
const PY_KEYWORDS: ReadonlySet<string> = new Set(['import', 'from', 'def', 'return', 'if', 'in', 'and', 'or', 'not', 'assert', 'as', 'True', 'False', 'None']);

/** Términos del glosario que introduce cada capítulo (la primera aparición usa «español (inglés)»). */
export const CHAPTER_TERMS: Readonly<Record<number, readonly string[]>> = {
  1: ['medallion', 'bronze-layer', 'silver-layer', 'gold-layer', 'lakehouse', 'data-product'],
  2: ['ingestion-event', 'idempotence', 'receipt-log', 'checkpoint'],
  3: ['bronze-layer', 'raw-zone', 'append-only'],
  4: ['silver-layer', 'quality-gate', 'promotion', 'quarantine', 'data-contract'],
  5: ['gold-layer', 'data-product', 'publication-manifest', 'atomic-publication', 'data-lineage'],
  6: ['data-contract', 'sla', 'severity', 'acceptance-condition', 'business-rule', 'quality-expectation'],
  7: ['quality-gate', 'severity', 'counterfactual', 'authorized-exception', 'product-states'],
  8: ['quarantine', 'quarantine-ledger', 'excess-duplicate', 'authorized-exception', 'revalidation', 'versioned-correction'],
  9: ['idempotence', 'delivery-vs-business-duplicate', 'receipt-log', 'checkpoint', 'incident-vs-warning'],
  10: ['schema-evolution', 'compatibility-modes', 'strict-schema-consumer', 'column-alias'],
  11: ['snapshot', 'time-travel', 'rollback', 'restore', 'retention'],
  12: ['backfill', 'reprocessing', 'product-states', 'atomic-publication', 'incomplete-publication'],
  13: ['data-lineage', 'column-lineage', 'record-lineage', 'impact-analysis', 'link-status'],
  14: ['data-classification', 'data-minimization', 'data-masking', 'pseudonymization', 'controlled-deletion', 'retention', 'data-owner', 'data-steward', 'data-custodian'],
  15: ['observability', 'incident-vs-warning', 'incomplete-publication', 'atomic-publication'],
  16: ['seed', 'prior-hypothesis', 'requested-accepted-effective', 'independent-reference'],
};

/**
 * Líneas del visor por formato, calculadas una vez. Con un arreglo nuevo en cada render, `CodeListing` (que depende de
 * `lines` para desplazarse a la línea activa y para no volver a resaltar) repetía ese trabajo en cada actualización.
 */
const LISTING_LINES: Readonly<Record<CodeKind, readonly { text: string }[]>> = Object.fromEntries(
  CODE_KINDS.map((k) => [k, LISTINGS[k].lines.map((l) => ({ text: l.text }))]),
) as unknown as Record<CodeKind, readonly { text: string }[]>;

function CodePane({ view, hidden, instant }: { view: MedView; hidden: ReadonlySet<string>; instant: boolean }) {
  const kind = useMed((s) => s.codeKind);
  const set = useMed((s) => s.set);
  const def = LISTINGS[kind];
  const op = view.op;
  const concealed = hidden.has('code:active');
  const lines = op && !concealed ? activeLines(kind, op) : [];
  const vars: [string, string][] = [['operación', op ? `${view.position}/${view.total}` : '—'], ['capa', op ? LAYER_SHORT[op.layer] : '—'], ['dialecto', def.dialect]];
  return (
    <div className="code-pane">
      <div className="segmented code-kinds" role="group" aria-label="Formato del código">
        {CODE_KINDS.map((k) => <button key={k} type="button" className={kind === k ? 'on' : ''} aria-pressed={kind === k} data-testid={`code-${k}`} onClick={() => set({ codeKind: k as CodeKind })}>{LISTINGS[k].label}</button>)}
      </div>
      <div className="editors">
        <CodeListing file={def.file} kind={def.dialect} kindTitle={def.disclaimer} status={op ? `▶ operación ${view.position}` : '○ sin iniciar'} variables={vars}
          lines={LISTING_LINES[kind]} activeIndex={lines[0] ?? -1} annotation={op && !concealed ? OP_LABEL[op.kind] : undefined}
          notice={op && !concealed && lines.length === 0 ? 'Esta operación no tiene una línea propia en este formato.' : concealed ? 'La línea activa se oculta en evaluación.' : undefined}
          footer={def.disclaimer} instant={instant} keywords={kind === 'yaml' ? undefined : kind === 'sql' ? SQL_KEYWORDS : PY_KEYWORDS} comment={def.comment} />
      </div>
    </div>
  );
}

function Explain({ view, hidden, lab }: { view: MedView; hidden: ReadonlySet<string>; lab: boolean }) {
  const n = view.narrative;
  const terms = (CHAPTER_TERMS[view.chapter.id] ?? []).map((id) => termById(id)).filter((t): t is NonNullable<typeof t> => t !== undefined);
  return (
    <div className="explain" data-testid="explain" tabIndex={0} role="region" aria-label="Explicación de la posición actual">
      <section className="explain-block">
        <h3>{view.chapter.id}. {view.chapter.title}</h3>
        <p data-testid="explain-objective"><b>Objetivo.</b> {view.chapter.objective}</p>
        <p>{view.chapter.intro}</p>
        {view.chapter.guide && <p className="muted"><b>Pregunta guía.</b> {view.chapter.guide}</p>}
      </section>
      {lab ? <p className="muted" data-testid="explain-lab">En el laboratorio no hay reproducción por operaciones: el resultado de cada experimento está en la propia vista.</p> : n ? (
        <section className="explain-block" data-testid="explain-op">
          <h3><span className="lane-tag">{n.position}</span> {n.operation} <small className="muted">{n.layer}</small></h3>
          <dl className="eos">
            <div><dt>Entrada</dt><dd>{n.input.map(([k, v]) => `${k}: ${v}`).join(' · ')}</dd></div>
            <div><dt>Contrato</dt><dd>{n.contract}</dd></div>
            {n.rule && !hidden.has('narrative:rule') && <div><dt>Regla</dt><dd>{n.rule}</dd></div>}
            <div><dt>Valores</dt><dd>{n.values.length ? n.values.map((v) => `${v.label}: ${v.from} → ${v.concludes && hidden.has('narrative:result') ? '…' : v.to}`).join(' · ') : 'no cambia valores'}</dd></div>
            {!hidden.has('narrative:result') && <div><dt>Resultado</dt><dd>{n.result} · {n.stateText}</dd></div>}
            {!hidden.has('narrative:evidence') && <div><dt>Evidencia</dt><dd>{n.evidence}</dd></div>}
            <div><dt>Impacto</dt><dd>{n.impact.join(' · ')}</dd></div>
            {!hidden.has('narrative:advance') && <div className="why"><dt>Avance</dt><dd>{n.advance}</dd></div>}
            {codeSummary(n, hidden).length > 0 && <div><dt>Código</dt><dd>{codeSummary(n, hidden).join(' · ')}</dd></div>}
          </dl>
        </section>
      ) : <p className="muted">Avance una operación para ver su explicación.</p>}
      {terms.length > 0 && (
        <section className="explain-block">
          <h3>Conceptos del capítulo</h3>
          <dl className="eos eos-terms">{terms.map((t) => <div key={t.id}><dt>{firstMention(t)}</dt><dd>{t.definition}</dd></div>)}</dl>
        </section>
      )}
    </div>
  );
}

export function History({ view, hidden }: { view: MedView; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('history:results');
  const entries = view.mr.run.operations.slice(0, view.position).map((o, i) => ({
    key: o.opId, at: `Op. ${i + 1}`, source: LAYER_SHORT[o.layer], sourceClass: !concealed && o.state !== 'applied' ? 'failed' : '',
    label: concealed ? `Operación ${i + 1}` : `${STATE_GLYPH[o.state]} ${OP_LABEL[o.kind]}`,
    note: concealed ? '' : `${o.effect.recordIds.join(', ')}${o.effect.recordIds.length ? ' · ' : ''}${o.result}`,
    onSelect: () => playback.seek(i + 1),
  }));
  return <OperationLog entries={entries} empty="Sin operaciones aplicadas todavía." label="Historial de operaciones de la ejecución" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'record', label: 'Registro', testId: 'side-record' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: explicación completa, código con la línea activa, inspector de registro e historial navegable. */
export function SidePanel({ view, locked, hidden, instant, lab = false }: { view: MedView; locked: boolean; hidden: ReadonlySet<string>; instant: boolean; lab?: boolean }) {
  const stored = useMed((s) => s.sideTab);
  const record = useMed((s) => s.record);
  const set = useMed((s) => s.set);
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === stored) ? stored : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="med-side-panel" />
      <div id="med-side-panel" role="tabpanel" className="side-body">
        {current === 'explain' && <Explain view={view} hidden={hidden} lab={lab} />}
        {current === 'code' && <CodePane view={view} hidden={hidden} instant={instant} />}
        {current === 'record' && (record
          ? <RecordInspector view={view} recordId={record} hidden={hidden} onClose={closeRecord} />
          : <p className="muted med-empty" data-testid="record-empty">Seleccione una ficha del diagrama para inspeccionar su registro.</p>)}
        {current === 'history' && <History view={view} hidden={hidden} />}
      </div>
    </div>
  );
}
