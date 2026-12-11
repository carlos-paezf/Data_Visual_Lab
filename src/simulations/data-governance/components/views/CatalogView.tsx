import { useMemo, useState } from 'react';
import { Tabs } from '../../../../shared/ui/Tabs';
import { list, plural } from '../../content/format';
import { runFor } from '../../state/run';
import {
  CLASSIFICATION_LABEL, PURPOSE_GATE, fichaModel, gateApplies, latticeModel, requestAsset, requestInstant,
  type FichaModel, type LatticeModel, type LatticeRow,
} from '../../state/models/catalog';
import type { Classification } from '../../domain';
import { Masked } from '../bits';
import { useGridNav } from './raci/gridNav';
import '../../styles/views/catalog.css';
import type { StageViewProps } from './types';

type CatalogTab = 'ficha' | 'clasificacion';
const TABS: { id: CatalogTab; label: string; testId: string }[] = [
  { id: 'ficha', label: 'Ficha del activo', testId: 'catalog-tab-ficha' },
  { id: 'clasificacion', label: 'Retícula de clasificación', testId: 'catalog-tab-clasificacion' },
];

const Card = ({ title, testId, children }: { title: string; testId: string; children: React.ReactNode }) => (
  <section className="dg-cat-card" data-testid={testId} aria-label={title}>
    <h4>{title}</h4>
    <dl>{children}</dl>
  </section>
);
const Row = ({ k, children }: { k: string; children: React.ReactNode }) => <div><dt>{k}</dt><dd>{children}</dd></div>;

/** Ficha del activo: metadatos técnicos, de negocio y operativos, y lo que dejan ver las estadísticas. */
function Ficha({ model, hidden }: { model: FichaModel; hidden: ReadonlySet<string> }) {
  const stats = hidden.has('catalog:stats');
  const reveals = hidden.has('catalog:reveals');
  const t = model.technical;
  const b = model.business;
  const o = model.operational;
  return (
    <div className="dg-cat-ficha" data-testid="catalog-ficha">
      <header className="dg-cat-head">
        <h3>Ficha de <code>{model.asset}</code></h3>
        <span className="muted">Consulta de <code>{model.subject.id}</code> · {model.subject.label}</span>
        <span className="dg-fict" title="Los activos, las clasificaciones y las políticas son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      <div className="dg-cat-cards">
        <Card title="Metadatos técnicos" testId="meta-technical">
          <Row k="Capa"><code>{t.layer}</code></Row>
          <Row k="Columnas">{plural(t.columns, 'columna', 'columnas')} · tipos {list(t.types)}</Row>
          <Row k="Se deriva de">{t.derivedFrom.length > 0 ? list(t.derivedFrom) : 'es una fuente'}</Row>
        </Card>
        <Card title="Metadatos de negocio" testId="meta-business">
          <Row k="Owner · Steward · Custodian"><code>{b.owner}</code> · <code>{b.steward}</code> · <code>{b.custodian}</code></Row>
          <Row k="Datos personales">{plural(b.personal, 'columna', 'columnas')}</Row>
          <Row k="Identificadores directos">{b.directIdentifiers.length > 0 ? list(b.directIdentifiers) : 'ninguno'}</Row>
          <Row k="Cuasi-identificadores">{b.quasiIdentifiers.length > 0 ? list(b.quasiIdentifiers) : 'ninguno'}</Row>
        </Card>
        <Card title="Metadatos operativos" testId="meta-operational">
          <Row k="Calidad"><code>{o.quality}</code></Row>
          <Row k="Retención">{o.retentionTicks === null ? 'sin regla de retención' : `${plural(o.retentionTicks, 'tick', 'ticks')} tras la baja del titular`}</Row>
          <Row k="Estadísticas visibles">
            {!model.statsAvailable ? <span className="muted">no se consultó el catálogo en esta solicitud</span>
              : stats ? <Masked /> : <span data-testid="stats-count">{o.statsShown} de {model.columns.length} columnas ({o.statsHidden} ocultas)</span>}
          </Row>
          <Row k="Consultas de catálogo">{plural(o.catalogViews, 'consulta', 'consultas')} en esta ejecución</Row>
        </Card>
      </div>

      <div className="dg-table-wrap" role="region" aria-label="Columnas del activo" tabIndex={0}>
        <table className="dg-table dg-cat-columns" data-testid="catalog-columns">
          <caption className="sr-only">Columnas del activo con su tipo, su clasificación, sus etiquetas, las finalidades admitidas y sus estadísticas.</caption>
          <thead><tr><th scope="col">Columna</th><th scope="col">Tipo</th><th scope="col">Clasificación</th><th scope="col">Etiquetas</th><th scope="col">Finalidades admitidas</th><th scope="col">Estadísticas</th></tr></thead>
          <tbody>
            {model.columns.map((c) => (
              <tr key={c.id} data-column={c.id}>
                <th scope="row"><code>{c.id}</code></th>
                <td>{c.type}</td>
                <td><span className={`dg-cat-level l-${c.classification}`}>{CLASSIFICATION_LABEL[c.classification]}</span></td>
                <td>{c.tags.length > 0 ? c.tags.join(', ') : <span className="muted">sin etiquetas</span>}</td>
                <td>{c.purposes.length > 0 ? c.purposes.join(', ') : <span className="muted">no restringe</span>}</td>
                <td data-testid={`stats-${c.id}`}>
                  {!model.statsAvailable ? <span className="muted">—</span>
                    : stats ? <Masked />
                      : c.stats ? <span data-stats="visible"><b aria-hidden="true">▤</b> {c.stats.distinct} distintos · {c.stats.min} a {c.stats.max} · ej.: {c.stats.examples.join(', ')}</span>
                        : <span className="muted" data-stats="hidden"><b aria-hidden="true">⊘</b> ocultas</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {model.statsAvailable && (
        <section className="dg-cat-reveals" aria-labelledby="cat-reveals-h" data-testid="catalog-reveals">
          <h4 id="cat-reveals-h">Lo que revelan las estadísticas</h4>
          {reveals ? <Masked /> : <ul>{model.reveals.map((r) => <li key={`${r.column}-${r.text.length}`}>{r.column === '*' ? null : <code>{r.column}</code>} {r.text}</li>)}</ul>}
        </section>
      )}
    </div>
  );
}

const GATE_TEXT = `D-FINALIDAD vigila la finalidad desde «${CLASSIFICATION_LABEL[PURPOSE_GATE]}»`;

/** Retícula: una fila por columna, una columna por nivel. Las flechas recorren las celdas; elegir un nivel muestra la predicción. */
function Lattice({ model, hidden, current }: { model: LatticeModel; hidden: ReadonlySet<string>; current?: string }) {
  const nav = useGridNav(model.rows.length, model.levels.length);
  const [pick, setPick] = useState<{ column: string; level: Classification } | null>(null);
  const driftHidden = hidden.has('catalog:drift');
  const predictHidden = hidden.has('catalog:predict');
  const observedHidden = hidden.has('catalog:observed');
  const picked: LatticeRow | undefined = pick ? model.rows.find((r) => r.column === pick.column) : undefined;
  return (
    <div className="dg-cat-lattice" data-testid="catalog-lattice">
      <header className="dg-cat-head">
        <h3>Retícula de clasificación de <code>{model.asset}</code></h3>
        <span className="muted">público &lt; interno &lt; confidencial &lt; restringido</span>
        {model.at !== null && <span className="dg-cat-instant" data-testid="lattice-instant">Estado en t = {model.at} (instante de la solicitud de la variante)</span>}
        <span className="dg-fict" title="Las clasificaciones son ficticias">Políticas ficticias · datos sintéticos</span>
      </header>
      <div className="dg-table-wrap" role="region" aria-label="Retícula de clasificación" tabIndex={-1}>
        <table className="dg-lattice" data-testid="lattice-matrix" role="grid" aria-label="Retícula de clasificación">
          <caption className="sr-only">Retícula: una fila por columna y una columna por nivel de clasificación. Use las flechas para recorrer las celdas y Intro para ver qué cambiaría con ese nivel.</caption>
          <thead>
            <tr role="row">
              <th scope="col" role="columnheader">Columna</th>
              {model.levels.map((l) => (
                <th scope="col" role="columnheader" key={l} data-level={l}>
                  {CLASSIFICATION_LABEL[l]}
                  {gateApplies(l) ? <span className="dg-lat-gate" data-gate="true"><b aria-hidden="true">⚑</b> {GATE_TEXT}</span> : null}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={nav.ref} onKeyDown={nav.onKeyDown}>
            {model.rows.map((row, r) => (
              <tr key={row.column} data-column={row.column} role="row">
                <th scope="row" role="rowheader"><code>{row.column}</code><span className="dg-lat-tags muted">{row.tags.length > 0 ? row.tags.join(', ') : 'sin etiquetas'}</span></th>
                {model.levels.map((l, c) => {
                  const isNow = row.now === l;
                  const isBase = !driftHidden && row.base === l;
                  const sel = pick?.column === row.column && pick.level === l;
                  return (
                    <td key={l} role="gridcell">
                      <button type="button" {...nav.cell(r, c)} className={`dg-lat-cell${isNow ? ' now' : ''}${isBase && !isNow ? ' base' : ''}${row.drifted && !driftHidden && (isNow || isBase) ? ' drift' : ''}`}
                        aria-pressed={sel} data-testid={`lat-${row.column}-${l}`} data-now={isNow ? 'true' : 'false'}
                        onClick={() => setPick(sel ? null : { column: row.column, level: l })}>
                        <span className="sr-only">{row.column}, {CLASSIFICATION_LABEL[l]}: </span>
                        <span className="sr-only">{row.column}, {CLASSIFICATION_LABEL[l]}: </span>
                        {isNow && <span><b aria-hidden="true">●</b> ahora</span>}
                        {isBase && <span><b aria-hidden="true">◇</b> base{isNow ? '' : ' (antes)'}</span>}
                        {!isNow && !isBase && <span className="muted"><span aria-hidden="true">·</span><span className="sr-only">no es este nivel</span></span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="dg-cat-pred" role="status" data-testid="lattice-predict">
        {pick && picked
          ? predictHidden ? <Masked what="Predicción" />
            : <>Si <code>{pick.column}</code> fuese <b>{CLASSIFICATION_LABEL[pick.level]}</b>, D-FINALIDAD {gateApplies(pick.level) ? <b>vigilaría</b> : <b>no vigilaría</b>} su finalidad{gateApplies(pick.level) && picked.purposes.length > 0 ? <> (admite {list(picked.purposes)})</> : null}. <span className="muted">Es una lectura de la política, no una ejecución del motor.</span></>
          : <span className="muted">Elija una celda para predecir qué cambiaría si la columna tuviera ese nivel. Hoy {list(model.rows.filter((x) => x.gated).map((x) => x.column), 'ninguna columna')} {model.rows.filter((x) => x.gated).length === 1 ? 'está vigilada' : 'están vigiladas'} por D-FINALIDAD.</span>}
      </p>

      <section className="dg-cat-block" aria-labelledby="cat-drift-h" data-testid="lattice-drift">
        <h4 id="cat-drift-h">Deriva de clasificación</h4>
        {driftHidden ? <Masked /> : model.drift.length === 0
          ? <p><span className="dg-chip s-aplica"><b aria-hidden="true">✓</b> Sin deriva</span> <span className="muted">Todas las clasificaciones coinciden con la base.</span></p>
          : (
            <>
              <p><span className="dg-chip t-indeterminada"><b aria-hidden="true">⚠</b> Deriva detectada</span> <span className="muted">{plural(model.drift.length, 'columna difiere', 'columnas difieren')} de la base.</span></p>
              <ul className="dg-reasons">{model.drift.map((d) => <li key={`${d.asset}.${d.column}`}><code>{d.asset}.{d.column}</code>: {CLASSIFICATION_LABEL[d.was]} → {CLASSIFICATION_LABEL[d.now]}</li>)}</ul>
            </>
          )}
      </section>

      <section className="dg-cat-block" aria-labelledby="cat-obs-h" data-testid="lattice-observed">
        <h4 id="cat-obs-h">Solicitudes de la ejecución sobre <code>{model.asset}</code></h4>
        <div className="dg-table-wrap" role="region" aria-label="Solicitudes de la ejecución" tabIndex={0}>
          <table className="dg-table">
            <thead><tr><th scope="col">Solicitud</th><th scope="col">t</th><th scope="col">Columnas pedidas</th><th scope="col">Clasificación en ese instante</th><th scope="col">Decisión</th><th scope="col">Razón principal</th></tr></thead>
            <tbody>
              {model.observed.map((o) => (
                <tr key={o.requestId} data-request={o.requestId} aria-current={o.requestId === current ? 'true' : undefined} className={o.requestId === current ? 'is-current' : undefined}>
                  <th scope="row"><code>{o.requestId}</code>{o.requestId === current ? <span className="dg-cat-here"> <b aria-hidden="true">◀</b> solicitud de la variante</span> : null}</th>
                  <td>{o.t}</td>
                  <td>{o.columns.join(', ')}</td>
                  <td>{driftHidden ? <Masked /> : o.classified.length > 0 ? o.classified.map((x) => <span key={x.column}><code>{x.column}</code>: {CLASSIFICATION_LABEL[x.level]} </span>) : <span className="muted">ninguna reclasificada</span>}</td>
                  {observedHidden ? <td colSpan={2}><Masked /></td> : (
                    <>
                      <td><span className={`dg-chip o-${o.outcome === 'DENY' ? 'deny' : o.outcome === 'PERMIT' ? 'permit' : 'permit-o'}`} data-outcome={o.outcome}><b aria-hidden="true">{o.outcomeGlyph}</b> {o.outcomeLabel}</span></td>
                      <td><code>{o.principal}</code></td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** Cuerpo de la vista, sin el almacén: lo usan la vista y las pruebas. */
export function CatalogBody({ ficha, lattice, hidden, reducedMotion, initialTab = 'ficha', current }: { ficha: FichaModel | null; lattice: LatticeModel; hidden: ReadonlySet<string>; reducedMotion: boolean; initialTab?: CatalogTab; current?: string }) {
  const [tab, setTab] = useState<CatalogTab>(initialTab);
  return (
    <div className="dg-cat-view" data-testid="catalog-view" data-reduced={reducedMotion ? 'true' : 'false'} data-tab={tab}>
      <Tabs items={TABS} value={tab} onChange={setTab} label="Secciones del catálogo" panelId="dg-catalog-panel" className="tabs dg-cat-tabs" />
      <div id="dg-catalog-panel" role="tabpanel">
        {tab === 'ficha'
          ? (ficha ? <Ficha model={ficha} hidden={hidden} /> : <p className="muted" data-testid="catalog-none">La solicitud activa no apunta a un activo del catálogo.</p>)
          : <Lattice model={lattice} hidden={hidden} current={current} />}
      </div>
    </div>
  );
}

/** Vista `catalog`: ficha del activo y retícula de clasificación, proyectadas de la ejecución congelada del capítulo. */
export function CatalogView({ view, hidden, reducedMotion }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  const request = view.variant.request;
  // El estado de clasificación es el del INSTANTE de la solicitud de la variante, no el final de la ejecución (A.18, R4-M4).
  const at = requestInstant(run, request);
  const ficha = useMemo(() => fichaModel(run, request, at), [run, request, at]);
  const lattice = useMemo(() => latticeModel(run, requestAsset(run, request), at), [run, request, at]);
  return <CatalogBody key={view.chapter.id} current={request} ficha={ficha} lattice={lattice} hidden={hidden} reducedMotion={reducedMotion} initialTab={view.chapter.id === 4 ? 'clasificacion' : 'ficha'} />;
}




