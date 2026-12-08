import { useEffect, useState, type ReactNode } from 'react';
import { variantTag } from '../../state/view';
import { CodeListing } from '../../../../shared/code-viewer/CodeListing';
import { Tabs } from '../../../../shared/ui/Tabs';
import { QUARANTINE_VIEW } from '../../content/chapters/ch08';
import { fmtCop, metricText } from '../../content/format';
import { useMed } from '../../state/store';
import { NarrativeCard } from '../NarrativeCard';
import { QUARANTINE_SQL_DIALECT, QUARANTINE_SQL_FILE, QUARANTINE_SQL_KEYWORDS, quarantineKeyOf, quarantineSql } from './QuarantineCode';
import {
  actionsFor, CATEGORY_LABEL, compareVariants, ENGINE_ACTIONS, exceptionRowsAt, ledgerAt, PUBLICATION_LABEL, QUALITY_LABEL, ruleLabel, SEVERITY_GLYPH, SEVERITY_LABEL, statusText, versionsOf,
  type LedgerEntry, type RemediationKind,
} from './QuarantineModel';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/quarantine.css';

type Panel = 'libro' | 'remediacion' | 'versiones' | 'codigo';
const PANELS: readonly { id: Panel; label: string }[] = [
  { id: 'libro', label: 'Zona de cuarentena' }, { id: 'remediacion', label: 'Remediación' }, { id: 'versiones', label: 'Versiones' }, { id: 'codigo', label: 'Código' },
];
const KIND_LABEL: Readonly<Record<RemediationKind, string>> = {
  correction: 'Corrección versionada', catalog: 'Catálogo actualizado', exception: 'Excepción autorizada', 'source-request': 'Solicitud de corrección a la fuente', exclude: 'Exclusión de la publicación',
};
type Log = Readonly<Record<string, readonly RemediationKind[]>>;

const Sev = ({ s }: { s: keyof typeof SEVERITY_LABEL }) => <span className={`qv-sev qv-sev-${s}`}><span className="glyph" aria-hidden="true">{SEVERITY_GLYPH[s]}</span> {SEVERITY_LABEL[s]}</span>;

function Table({ caption, head, children }: { caption: string; head: readonly ReactNode[]; children: ReactNode }) {
  return (
    <div className="qv-table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="qv-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export function QuarantineView({ view, hidden, locked }: StageViewProps) {
  const [picked, setPicked] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('libro');
  const [log, setLog] = useState<Log>({});
  const variantId = view.variant.id;
  useEffect(() => { setPicked(null); }, [variantId]);
  const showReason = !hidden.has('quarantine:reason');
  const showStatus = !hidden.has('quarantine:status');
  const showRemedy = !hidden.has('quarantine:remediation');
  const ledger = ledgerAt(view);
  const current = ledger.find((l) => l.entry.entryId === picked) ?? ledger[0] ?? null;
  const lines = quarantineSql();
  const key = hidden.has('code:active') ? null : quarantineKeyOf(view.op);
  const active = key ? lines.findIndex((l) => l.key === key) : -1;
  const toggle = (recordId: string, kind: RemediationKind) => setLog((p) => {
    const cur = p[recordId] ?? [];
    return { ...p, [recordId]: cur.includes(kind) ? cur.filter((k) => k !== kind) : [...cur, kind] };
  });

  return (
    <div className="qv" data-testid="quarantine-view">
      <Tabs items={PANELS.map((p) => ({ id: p.id, label: p.label, testId: `qv-panel-${p.id}` }))} value={panel} onChange={setPanel} label="Secciones de la cuarentena" panelId="qv-panel" className="tabs qv-tabs" />
      <div id="qv-panel" role="tabpanel" className="qv-panel" tabIndex={0} aria-label={PANELS.find((p) => p.id === panel)?.label}>
        {panel === 'libro' && <Ledger ledger={ledger} current={current} onPick={setPicked} showReason={showReason} showStatus={showStatus} locked={locked} />}
        {panel === 'remediacion' && <Remediation view={view} locked={locked} ledger={ledger} show={showRemedy} log={log} onToggle={toggle} />}
        {panel === 'versiones' && <Versions view={view} show={showRemedy} />}
        {panel === 'codigo' && (
          <div className="qv-code">
            <CodeListing file={QUARANTINE_SQL_FILE} kind="SQL" kindTitle={QUARANTINE_SQL_DIALECT} lines={lines.map((l) => ({ text: l.text }))} activeIndex={active}
              variables={[['dialecto', 'SQL estándar genérico'], ['Bronze', 'no se modifica']]} annotation={active >= 0 ? 'operación activa' : undefined}
              footer={`${QUARANTINE_SQL_DIALECT}. La aplicación solo simula estos conceptos; el listado no se ejecuta.`} keywords={QUARANTINE_SQL_KEYWORDS} comment="--" instant />
          </div>
        )}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </div>
  );
}

function EntryRows({ rows, current, onPick, showReason, showStatus, locked }: { rows: readonly LedgerEntry[]; current: LedgerEntry | null; onPick: (id: string) => void; showReason: boolean; showStatus: boolean; locked: boolean }) {
  return (
    <>
      {rows.map((l) => {
        const e = l.entry;
        const on = current?.entry.entryId === e.entryId;
        return (
          <tr key={e.entryId} className={on ? 'qv-on' : ''} data-testid={`qv-row-${e.recordId}`}>
            <th scope="row">
              <button type="button" className="qv-pick" aria-pressed={on} aria-label={`Inspeccionar ${e.recordId}`} onClick={() => onPick(e.entryId)}>{e.recordId}</button>
            </th>
            <td>{e.sourceId}</td><td>{ruleLabel(e.ruleId, locked)}<small> v{e.ruleVersion}</small></td><td className="qv-mono">{e.field || '—'}</td>
            <td className="qv-mono">{e.observed ?? 'sin valor'}</td><td>{e.expected}</td><td><Sev s={e.severity} /></td>
            {showReason && <td>{CATEGORY_LABEL[e.category]}</td>}
            {showStatus && <td data-state={l.status}><span className="glyph" aria-hidden="true">{l.status === 'open' ? '●' : l.status === 'excepted' ? '⚠' : '✓'}</span> {statusText(l)}</td>}
            <td>{e.owner}</td>
          </tr>
        );
      })}
    </>
  );
}

function Ledger({ ledger, current, onPick, showReason, showStatus, locked }: { ledger: readonly LedgerEntry[]; current: LedgerEntry | null; onPick: (id: string) => void; showReason: boolean; showStatus: boolean; locked: boolean }) {
  const head = ['Registro', 'Fuente', 'Regla', 'Campo', 'Observado', 'Esperado', 'Severidad', ...(showReason ? ['Clase'] : []), ...(showStatus ? ['Estado'] : []), 'Responsable'];
  const props = { current, onPick, showReason, showStatus, locked };
  const rejected = ledger.filter((l) => l.entry.category === 'rejected');
  const dups = ledger.filter((l) => l.entry.category === 'duplicate-excess');
  return (
    <div className="qv-stack">
      <p className="qv-note">La cuarentena es una zona separada: cada entrada conserva el registro original de Bronze, la regla que no cumplió y su historial. Bronze no se modifica; elija un registro para inspeccionarlo.</p>
      {ledger.length === 0 ? <p className="muted" data-testid="qv-empty">La cuarentena todavía está vacía: avance hasta las operaciones que apartan registros.</p> : showReason ? (
        <>
          <section className="qv-card" aria-label="Rechazados" data-testid="qv-rejected">
            <h3>Rechazados <small>el dato incumple una regla</small></h3>
            {rejected.length === 0 ? <p className="muted">Ningún registro rechazado en este instante.</p> : <Table caption="Registros rechazados en cuarentena" head={head}><EntryRows rows={rejected} {...props} /></Table>}
          </section>
          <section className="qv-card" aria-label="Duplicado excedente" data-testid="qv-duplicates">
            <h3>Duplicado excedente <small>el dato es válido, pero repite una transacción que ya avanzó</small></h3>
            {dups.length === 0 ? <p className="muted">Ningún duplicado excedente en este instante.</p> : <Table caption="Duplicados excedentes en cuarentena" head={head}><EntryRows rows={dups} {...props} /></Table>}
          </section>
        </>
      ) : (
        <section className="qv-card" aria-label="Entradas de la cuarentena" data-testid="qv-all">
          <h3>Entradas de la cuarentena</h3>
          <Table caption="Entradas de la cuarentena" head={head}><EntryRows rows={ledger} {...props} /></Table>
        </section>
      )}
      {current && <Inspector l={current} showReason={showReason} showStatus={showStatus} locked={locked} />}
    </div>
  );
}

function Inspector({ l, showReason, showStatus, locked }: { l: LedgerEntry; showReason: boolean; showStatus: boolean; locked: boolean }) {
  const e = l.entry;
  const payload = l.bronze ? Object.entries(l.bronze.payload) : [];
  return (
    <section className="qv-card qv-inspector" aria-label={`Inspector de la entrada de ${e.recordId}`} data-testid="qv-inspector">
      <h3>Entrada de {e.recordId}</h3>
      <div className="qv-cols">
        <div>
          <h4>Registro original en Bronze <small>sin modificar</small></h4>
          {payload.length === 0 ? <p className="muted">Sin fila de Bronze localizada.</p> : (
            <Table caption={`Atributos originales de ${e.recordId} tal como llegaron a Bronze`} head={['Atributo', 'Valor']}>
              {payload.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="qv-mono">{v}</td></tr>)}
            </Table>
          )}
          {l.bronze && <p className="qv-meta">Fila {l.bronze.rowId} · lote {l.bronze.batchId} · fuente {l.bronze.sourceId} · esquema {l.bronze.schemaVersion}</p>}
        </div>
        <dl className="qv-facts">
          <div><dt>Regla</dt><dd>{ruleLabel(e.ruleId, locked)} <small>versión {e.ruleVersion}</small></dd></div>
          <div><dt>Campo</dt><dd className="qv-mono">{e.field || '—'}</dd></div>
          <div><dt>Valor observado</dt><dd className="qv-mono">{e.observed ?? 'sin valor'}</dd></div>
          <div><dt>Valor esperado</dt><dd>{e.expected}</dd></div>
          <div><dt>Severidad</dt><dd><Sev s={e.severity} /></dd></div>
          <div><dt>Responsable</dt><dd>{e.owner}</dd></div>
          {showReason && <div><dt>Clase</dt><dd>{CATEGORY_LABEL[e.category]}{e.duplicateOf ? ` de ${e.duplicateOf}` : ''}</dd></div>}
          {showReason && <div className="qv-wide"><dt>Motivo</dt><dd>{e.reason}</dd></div>}
          {showReason && e.violations.length > 1 && (
            <div className="qv-wide"><dt>Reglas incumplidas</dt>
              <dd>{e.violations.map((v) => `${ruleLabel(v.ruleId, locked)} (${v.field || '—'}: ${v.observed ?? 'sin valor'})`).join('; ')}</dd></div>
          )}
          {showStatus && <div><dt>Estado</dt><dd>{statusText(l)}</dd></div>}
        </dl>
      </div>
      {showStatus && (
        <div>
          <h4>Historial</h4>
          {l.history.length === 0 ? <p className="muted">Sin eventos en este instante.</p> : (
            <ol className="qv-history" data-testid="qv-history">
              {l.history.map((h, i) => <li key={`${h.runId}-${i}`}><b>{h.event}</b> <small>({h.runId})</small> — {h.note}</li>)}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}

function Remediation({ view, ledger, show, log, onToggle, locked }: { locked: boolean; view: StageViewProps['view']; ledger: readonly LedgerEntry[]; show: boolean; log: Log; onToggle: (r: string, k: RemediationKind) => void }) {
  if (!show) return <p className="qv-hidden" data-testid="qv-remediation-hidden">El efecto de cada remediación se oculta en evaluación: anticipe qué registros se recuperan y qué cifra publica Gold antes de revelarlo.</p>;
  const rows = compareVariants(view);
  const open = ledger.filter((l) => l.status === 'open');
  const excepted = exceptionRowsAt(view);
  return (
    <div className="qv-stack" data-testid="qv-remediation">
      <p className="qv-note">Cada remediación agrega evidencia versionada y reprocesa; la fila original de Bronze no cambia. Elija una variante para ver su cuarentena paso a paso.</p>
      <section className="qv-card" aria-label="Comparación de remediaciones">
        <h3>Comparación de remediaciones <small>calculada con el motor para cada variante</small></h3>
        <Table caption="Registros recuperados, total de Gold y calidad por variante" head={['Variante', 'Recuperados', 'Entradas abiertas', 'Entradas resueltas', 'Total de Gold', 'Calidad', 'Bronze original', '']}>
          {rows.map((r) => {
            const t = metricText(r.goldTotal, fmtCop);
            const on = r.id === view.variant.id;
            return (
              <tr key={r.id} className={on ? 'qv-on' : ''} data-testid={`qv-var-${r.id}`}>
                <th scope="row">{locked ? variantTag(view.chapter, r.id) : r.label}</th>
                <td className="qv-mono">{r.recovered.join(', ') || 'ninguno'}</td><td className="qv-num">{r.open}</td><td className="qv-num">{r.resolved}</td>
                <td className="qv-mono">{t.text}{t.reason ? <small> ({t.reason})</small> : null}</td>
                <td>{r.quality ? (Object.hasOwn(QUALITY_LABEL, r.quality) ? QUALITY_LABEL[r.quality] : r.quality) : 'no publicada'}</td>
                <td>{r.bronzeIntact ? 'sin modificar' : 'modificada'} <small>({r.bronzeRows} filas)</small></td>
                <td><button type="button" className="qv-btn" aria-pressed={on} disabled={on} onClick={() => useMed.getState().setVariant(r.id)}>{on ? 'Variante actual' : 'Ver esta variante'}</button></td>
              </tr>
            );
          })}
        </Table>
      </section>
      <section className="qv-card" aria-label="Acciones sobre las entradas abiertas" data-testid="qv-actions">
        <h3>Acciones sobre las entradas abiertas</h3>
        {open.length === 0 ? <p className="muted">No hay entradas abiertas en este instante.</p> : (
          <Table caption="Remediaciones posibles por entrada abierta" head={['Registro', 'Clase', 'Remediaciones del motor', 'Flujo de trabajo (registro local de la vista)']}>
            {open.map((l) => {
              const e = l.entry;
              const acts = actionsFor(e.recordId, e.category);
              const engine = acts.filter((a): a is 'correction' | 'catalog' | 'exception' => a === 'correction' || a === 'catalog' || a === 'exception');
              const flow = acts.filter((a) => a === 'source-request' || a === 'exclude');
              const done = log[e.recordId] ?? [];
              return (
                <tr key={e.entryId}>
                  <th scope="row">{e.recordId}</th><td>{CATEGORY_LABEL[e.category]}</td>
                  <td>{engine.length === 0 ? <span className="muted">ninguna: no se corrige</span> : engine.map((a) => <span key={a} className="qv-chip">{KIND_LABEL[a]} <small>(variante «{ENGINE_ACTIONS[a]}»)</small></span>)}</td>
                  <td>
                    {flow.length === 0 ? <span className="muted">no aplica</span> : flow.map((a) => (
                      <button key={a} type="button" className="qv-btn" aria-pressed={done.includes(a)} onClick={() => onToggle(e.recordId, a)}>{done.includes(a) ? '✓ ' : ''}{KIND_LABEL[a]}</button>
                    ))}
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
        <p className="qv-note" data-testid="qv-log">{Object.values(log).some((l) => l.length > 0)
          ? `Registrado en esta vista: ${Object.entries(log).flatMap(([r, ks]) => ks.map((k) => `${KIND_LABEL[k]} (${r})`)).join('; ')}. Es un flujo de trabajo del simulador: no cambia ninguna cifra del motor.`
          : 'Solicitar a la fuente y excluir de la publicación son registros de flujo de trabajo de esta vista; no cambian ninguna cifra del motor.'}</p>
      </section>
      {excepted.length > 0 && (
        <section className="qv-card" aria-label="Registros promovidos por excepción" data-testid="qv-excepted">
          <h3>Promovidos por excepción <small>conservan su incumplimiento original</small></h3>
          <Table caption="Registros que avanzaron a Silver por una excepción autorizada" head={['Registro', 'Referencia de la concesión', 'Fecha de venta', 'Importe']}>
            {excepted.map((r) => <tr key={r.silverRowId}><th scope="row">{r.recordId}</th><td>{r.exceptionRef}</td><td className="qv-mono">{r.saleDate ?? 'sin fecha válida'}</td><td className="qv-mono">{fmtCop(r.amountCop)}</td></tr>)}
          </Table>
        </section>
      )}
      <p className="qv-note">Decisión del escenario: R05 (importe negativo) no es corregible ni exceptuable aquí, así que su entrada permanece abierta en todas las variantes.</p>
    </div>
  );
}

function Versions({ view, show }: { view: StageViewProps['view']; show: boolean }) {
  if (!show) return <p className="qv-hidden" data-testid="qv-versions-hidden">Las versiones que deja cada remediación se ocultan en evaluación junto con su efecto.</p>;
  const v = versionsOf(view);
  return (
    <div className="qv-stack" data-testid="qv-versions">
      <p className="qv-note">Bronze solo crece con evidencia nueva; cada reproceso produce una versión nueva de Silver y de Gold y deja la anterior como superada. Nada se sobrescribe.</p>
      <div className="qv-cols">
        <section className="qv-card" aria-label="Bronze y evidencia vinculada">
          <h3>Bronze y evidencia</h3>
          <Table caption="Versiones de Bronze" head={['Versión', 'Filas']}>{v.bronze.map((b) => <tr key={b.version}><th scope="row">{b.version}</th><td className="qv-num">{b.rows}</td></tr>)}</Table>
          <p className="qv-meta">Catálogos: {v.catalogs.join(', ') || 'ninguno'}</p>
          <p className="qv-meta">Correcciones vinculadas: {v.corrections.map((c) => `${c.id} → ${c.target} (${c.field})`).join('; ') || 'ninguna'}</p>
        </section>
        <section className="qv-card" aria-label="Versiones de Silver">
          <h3>Silver</h3>
          <Table caption="Versiones de Silver" head={['Versión', 'Filas', 'Catálogo', 'Reglas', 'Estado']}>
            {v.silver.map((s) => <tr key={s.version}><th scope="row">{s.version}</th><td className="qv-num">{s.rows}</td><td>{s.catalog ?? '—'}</td><td>{s.rules}</td><td>{s.current ? 'vigente' : 'superada'}</td></tr>)}
          </Table>
        </section>
      </div>
      <section className="qv-card" aria-label="Versiones de Gold">
        <h3>Gold · ventas_por_ciudad</h3>
        <Table caption="Versiones del producto de Gold" head={['Versión', 'Estado', 'Calidad', 'Total', 'Vigente para el consumo']}>
          {v.gold.map((g) => (
            <tr key={g.version}>
              <th scope="row">{g.version}</th><td>{Object.hasOwn(PUBLICATION_LABEL, g.publication) ? PUBLICATION_LABEL[g.publication] : g.publication}</td>
              <td>{Object.hasOwn(QUALITY_LABEL, g.quality) ? QUALITY_LABEL[g.quality] : g.quality}</td><td className="qv-mono">{g.total === null ? 'no disponible' : fmtCop(g.total)}</td><td>{g.published ? 'sí' : 'no'}</td>
            </tr>
          ))}
        </Table>
      </section>
    </div>
  );
}

export const quarantineView: StageViewDef = {
  id: QUARANTINE_VIEW, label: 'Cuarentena', hint: 'Zona de cuarentena inspeccionable y comparación de remediaciones versionadas sin modificar Bronze', Component: QuarantineView,
};
