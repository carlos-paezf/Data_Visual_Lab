import { useMemo } from 'react';
import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { firstMention, termById, type GlossaryTerm } from '../../../shared/glossary/glossary';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { activeLines, CODE_KINDS, DISCLAIMER, listingOf, LISTINGS, type CodeKind } from '../domain/code';
import { ACTOR_LABEL } from '../content/format';
import { maskedEffect, maskedLabel, maskedType, maskedWhy } from '../content/narrative';
import { playback, useCdc, type CodeChoice, type SideTab } from '../state/store';
import type { CdcView } from '../state/view';

const SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'TRUNCATE', 'ALTER', 'TABLE', 'RENAME', 'TO', 'CREATE', 'TRIGGER',
  'AFTER', 'OR', 'ON', 'FOR', 'EACH', 'ROW', 'EXECUTE', 'FUNCTION', 'ORDER', 'BY', 'FULL', 'OUTER', 'JOIN', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AS', 'IS', 'NULL', 'COALESCE',
]);
const PSEUDO_KEYWORDS: ReadonlySet<string> = new Set(['si', 'para', 'en', 'mientras', 'es', 'o', 'no', 'al', 'antes', 'que']);

/** Términos del glosario central que introduce cada capítulo (la primera aparición usa «español (inglés)»). */
export const CHAPTER_TERMS: Readonly<Record<number, readonly string[]>> = {
  1: ['full-load', 'incremental-load', 'change-data-capture', 'cursor-watermark', 'transaction-log', 'reconciliation', 'business-key'],
  2: ['transaction', 'transaction-log', 'log-position', 'before-after-image', 'atomicity'],
};

const CHOICES: readonly { id: CodeChoice; label: string }[] = [{ id: 'auto', label: 'Automático' }, ...CODE_KINDS.map((k) => ({ id: k as CodeChoice, label: LISTINGS[k].label }))];

const LISTING_LINES = Object.fromEntries(CODE_KINDS.map((k) => [k, LISTINGS[k].lines.map((l) => ({ text: l.text }))])) as unknown as Record<CodeKind, readonly { text: string }[]>;

function CodePane({ view, hidden, instant }: { view: CdcView; hidden: ReadonlySet<string>; instant: boolean }) {
  const choice = useCdc((s) => s.codeKind);
  const set = useCdc((s) => s.set);
  const op = view.op;
  const concealed = hidden.has('code:active');
  const auto = op && !concealed ? listingOf(op.codeRef) : null;
  const kind: CodeKind = choice === 'auto' ? auto ?? 'sql' : choice;
  const def = LISTINGS[kind];
  const lines = op && !concealed ? activeLines(kind, op.codeRef) : [];
  const vars: [string, string][] = [['operación', op ? `${view.position}/${view.total}` : '—'], ['actor', op ? ACTOR_LABEL[op.actor] ?? op.actor : '—'], ['listado', def.dialect]];
  return (
    <div className="code-pane">
      <div className="segmented code-kinds" role="group" aria-label="Listado de código">
        {CHOICES.map((c) => <button key={c.id} type="button" className={choice === c.id ? 'on' : ''} aria-pressed={choice === c.id} data-testid={`code-${c.id}`} onClick={() => set({ codeKind: c.id })}>{c.label}</button>)}
      </div>
      <div className="editors">
        <CodeListing file={def.file} kind={def.dialect} kindTitle={DISCLAIMER} status={op ? `▶ operación ${view.position}` : '○ sin iniciar'} variables={vars}
          lines={LISTING_LINES[kind]} activeIndex={lines[0] ?? -1} annotation={op && !concealed ? maskedLabel(op, hidden) : undefined}
          notice={op && !concealed && lines.length === 0 ? `Esta operación se muestra en el listado «${auto ? LISTINGS[auto].label : '—'}».` : concealed ? 'La línea activa se oculta en evaluación.' : undefined}
          footer={DISCLAIMER} instant={instant} keywords={kind === 'sql' || kind === 'reconcile' ? SQL_KEYWORDS : kind === 'event' ? undefined : PSEUDO_KEYWORDS} comment={def.comment} />
      </div>
    </div>
  );
}

function Explain({ view, hidden }: { view: CdcView; hidden: ReadonlySet<string> }) {
  const op = view.op;
  const terms = (CHAPTER_TERMS[view.chapter.id] ?? []).map((id) => termById(id)).filter((t): t is GlossaryTerm => t !== undefined);
  const why = op ? maskedWhy(op, hidden) : null;
  return (
    <div className="explain" data-testid="explain" tabIndex={0} role="region" aria-label="Explicación de la posición actual">
      <section className="explain-block">
        <h3>{view.chapter.id}. {view.chapter.title}</h3>
        <p data-testid="explain-objective"><b>Objetivo.</b> {view.chapter.objective}</p>
        <p>{view.chapter.intro}</p>
        {view.chapter.guide && <p className="muted"><b>Pregunta guía.</b> {view.chapter.guide}</p>}
      </section>
      {op ? (
        <section className="explain-block" data-testid="explain-op">
          <h3><span className="lane-tag">{view.position}</span> {maskedLabel(op, hidden)} <small className="muted">{ACTOR_LABEL[op.actor]}</small></h3>
          <dl className="eos">
            <div><dt>Ocurrió</dt><dd>{maskedEffect(op, hidden)}</dd></div>
            {why && <div><dt>Por qué</dt><dd>{why}{op.note ? ` ${op.note}` : ''}</dd></div>}
            {view.changes.length > 0 && <div><dt>Valores</dt><dd>{view.changes.map((c) => `${c.label}: ${c.before} → ${c.after}`).join(' · ')}</dd></div>}
            <div className="why"><dt>Sigue</dt><dd>{view.next ? maskedEffect(view.next, hidden) : 'Fin de la ejecución.'}</dd></div>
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

/** Evento de cambio (o registro del log) asociado a la operación activa, como JSON ilustrativo. */
export function eventJson(view: CdcView, hidden: ReadonlySet<string>): { title: string; json: string } | null {
  const op = view.op;
  if (!op) return null;
  const run = view.cr.primary.run;
  const ev = op.refs.eventId ? run.events.find((e) => e.eventId === op.refs.eventId) : undefined;
  if (ev) {
    return {
      title: `Evento ${ev.eventId} (offset ${ev.offset})`,
      json: JSON.stringify({
        eventId: ev.eventId, op: ev.operation, businessKey: ev.businessKey, before: ev.before, after: ev.after,
        source: { table: ev.table, txId: ev.transactionId, logPosition: ev.logPosition, snapshotLsn: ev.snapshotLsn },
        transactionSequence: ev.transactionSequence, transactionSize: ev.transactionSize, commitTime: ev.commitTime, modifiedAt: ev.modifiedAt, capturedAt: ev.capturedAt,
        schemaVersion: ev.schemaVersion, version: ev.version,
      }, null, 2),
    };
  }
  const rec = op.refs.lsn !== undefined ? run.log.find((r) => r.lsn === op.refs.lsn) : undefined;
  if (rec) {
    return {
      title: `Registro del log, posición ${rec.lsn}`,
      json: JSON.stringify({ lsn: rec.lsn, type: maskedType(rec.type, hidden), txId: rec.txId, key: rec.key, before: rec.before, after: rec.after, seqInTx: rec.seqInTx, at: rec.at }, null, 2),
    };
  }
  return null;
}

function EventPane({ view, hidden }: { view: CdcView; hidden: ReadonlySet<string> }) {
  const ev = useMemo(() => eventJson(view, hidden), [view, hidden]);
  if (hidden.has('event:json')) return <p className="muted cdc-empty">El evento se oculta en evaluación.</p>;
  return (
    <div className="cdc-event" data-testid="event-pane">
      <p className="muted">JSON ilustrativo: no es el formato de Debezium ni de ningún producto.</p>
      {ev ? (
        <>
          <h3>{ev.title}</h3>
          <pre className="cdc-json" tabIndex={0} aria-label="Contenido del evento" data-testid="event-json">{ev.json}</pre>
        </>
      ) : <p className="muted" data-testid="event-empty">La operación activa no tiene un evento ni un registro del log propio. Avance hasta una sentencia del origen o una emisión del conector.</p>}
    </div>
  );
}

export function History({ view, hidden }: { view: CdcView; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('history:results');
  const entries = view.cr.primary.run.operations.slice(0, view.position).map((o, i) => ({
    key: o.index, at: `Op. ${i + 1}`, source: ACTOR_LABEL[o.actor] ?? o.actor, sourceClass: '',
    label: concealed ? `Operación ${i + 1}` : maskedLabel(o, hidden),
    note: concealed ? '' : `${maskedEffect(o, hidden)}`,
    onSelect: () => playback.seek(i + 1),
  }));
  return <OperationLog entries={entries} empty="Sin operaciones aplicadas todavía." label="Historial de operaciones de la ejecución" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'event', label: 'Evento', testId: 'side-event' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: Explicación · Código · Evento · Historial. */
export function SidePanel({ view, locked, hidden, instant }: { view: CdcView; locked: boolean; hidden: ReadonlySet<string>; instant: boolean }) {
  const stored = useCdc((s) => s.sideTab);
  const set = useCdc((s) => s.set);
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === stored) ? stored : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="cdc-side-panel" />
      <div id="cdc-side-panel" role="tabpanel" className="side-body">
        {current === 'explain' && <Explain view={view} hidden={hidden} />}
        {current === 'code' && <CodePane view={view} hidden={hidden} instant={instant} />}
        {current === 'event' && <EventPane view={view} hidden={hidden} />}
        {current === 'history' && <History view={view} hidden={hidden} />}
      </div>
    </div>
  );
}
