import { plural } from '../../../content/format';
import { QUALITY_GLYPH, QUALITY_LABEL, type FitnessCell, type QualityModel } from '../../../state/models/indicators.quality';
import { Masked } from '../../bits';
import { GridTable, MaskedCell } from '../audit/grid';

const chip = (ok: boolean, good: string, bad: string) => <span className={`dg-chip ${ok ? 's-aplica' : 'o-deny'}`}><b aria-hidden="true">{ok ? '✓' : '✗'}</b> {ok ? good : bad}</span>;

interface AssetRow { readonly id: string; readonly layer: string; readonly qualityLabel: string; readonly qualityGlyph: string; readonly ok: boolean; readonly subjectKey: string | null; readonly hasConsent: boolean }

/** Calidad como control (capítulo 12): la puerta de calidad antes de Gold (M28) y la adecuación al propósito, que es otra cosa. */
export function QualityPanel({ model, hidden }: { model: QualityModel; hidden: ReadonlySet<string> }) {
  const assets: AssetRow[] = model.assets.map((a) => ({ id: a.id, layer: a.layer, qualityLabel: a.qualityLabel, qualityGlyph: a.qualityGlyph, ok: a.quality === 'aprobada', subjectKey: a.subjectKey, hasConsent: a.hasConsent }));
  const rows = model.assets.map((a) => ({ asset: a, cells: model.matrix.filter((c) => c.assetId === a.id) }));
  const g = model.gate;
  const sel = model.selected;
  const cellOf = (cells: readonly FitnessCell[], purpose: string) => cells.find((c) => c.purpose === purpose);
  const concealedFit = hidden.has('quality:fitness');
  return (
    <section className="dg-sec dg-quality" aria-labelledby="quality-h" data-testid="quality-panel">
      <h3 id="quality-h">Calidad como control</h3>
      <p className="muted">Dos preguntas distintas sobre un mismo dato: qué ve la puerta de calidad y si el dato sirve para el propósito. La adecuación que se muestra es un ejemplo declarativo del simulador, no una política ni un algoritmo de calidad.</p>

      <h4>Calidad de los activos en t = {model.t}</h4>
      <GridTable
        label={`Calidad de los activos de Silver y Gold en t = ${model.t}`} testId="quality-assets" rows={assets} rowKey={(a) => a.id}
        columns={[
          { key: 'id', header: 'Activo', cell: (a) => <code>{a.id}</code> },
          { key: 'layer', header: 'Capa', cell: (a) => a.layer },
          { key: 'quality', header: 'Calidad técnica', cell: (a) => <span className={`dg-chip ${a.ok ? 's-aplica' : 'o-deny'}`}><b aria-hidden="true">{a.qualityGlyph}</b> {a.qualityLabel}</span> },
          { key: 'key', header: 'Clave del titular', cell: (a) => (a.subjectKey ? <code>{a.subjectKey}</code> : <span className="muted">ninguna (agregado)</span>) },
          { key: 'consent', header: 'Trae el consentimiento', cell: (a) => (a.hasConsent ? <><b aria-hidden="true">✓</b> sí</> : <><b aria-hidden="true">–</b> no</>) },
        ]}
      />

      <h4>Puerta de calidad (P-PUBLISH-GOLD)</h4>
      {hidden.has('quality:gate') ? <Masked what="Resultado de la puerta de calidad" /> : g === null
        ? <p className="muted" data-testid="quality-gate-none">La solicitud de esta variante no es una publicación que la puerta de calidad evalúe.</p>
        : (
          <div data-testid="quality-gate" data-holds={g.conditionHolds ? 'true' : 'false'}>
            <p>{chip(g.conditionHolds, 'La condición se cumple', 'La condición falla')} <span className="muted">Se exige calidad «{g.required}» en <code>{g.assetId}</code>; vale «{g.quality}».</span></p>
            <p>{g.explanation}</p>
            <p className="muted">Razón principal que guardó la decisión: <code>{g.principal}</code>. {g.consistent ? 'Coincide con el estado de la regla en el registro.' : 'No coincide con el estado de la regla en el registro.'}</p>
          </div>
        )}

      <h4>Adecuación al propósito (ejemplo declarativo)</h4>
      <p className="muted">Cada celda dice si el activo sirve a esa finalidad según los criterios declarativos del ejemplo. Flechas: recorren la matriz.</p>
      <GridTable
        label="Adecuación de cada activo a cada finalidad" testId="quality-fitness" rows={rows} rowKey={(r) => r.asset.id}
        columns={[
          { key: 'asset', header: 'Activo', cell: (r) => <code>{r.asset.id}</code> },
          ...model.purposes.map((p) => ({
            key: p, header: p,
            cell: (r: { cells: readonly FitnessCell[] }) => {
              const c = cellOf(r.cells, p);
              if (!c) return null;
              if (concealedFit) return <MaskedCell />;
              const selected = sel !== null && sel.assetId === c.assetId && sel.purpose === c.purpose;
              return <span className={`dg-chip ${c.fit ? 's-aplica' : 'o-deny'}${selected ? ' dg-pick' : ''}`} data-fit={c.fit ? 'true' : 'false'} data-selected={selected ? 'true' : undefined}><b aria-hidden="true">{c.fit ? '✓' : '✗'}</b> {c.fit ? 'apto' : 'no apto'}{selected ? ' ◆' : ''}</span>;
            },
          })),
        ]}
      />
      {sel === null ? null : (
        <div data-testid="quality-selected">
          <h4>Criterios de {sel.assetId} para {sel.purpose} <span className="muted">(la solicitud de esta variante)</span></h4>
          {concealedFit ? <Masked what="Criterios de adecuación" /> : (
            <>
              <ul className="dg-reasons">
                {sel.criteria.map((c) => <li key={c.id} data-criterion={c.id} data-ok={c.ok ? 'true' : 'false'}>{chip(c.ok, 'cumple', 'no cumple')} <b>{c.label}.</b> {c.why}</li>)}
              </ul>
              <p>{chip(sel.fit, 'El activo es apto', 'El activo no es apto')} <span className="muted">Es apto solo si cumple los {plural(sel.criteria.length, 'criterio', 'criterios')} que aplican a la finalidad; la calidad técnica es necesaria, no suficiente.</span></p>
            </>
          )}
        </div>
      )}
      <p className="muted">Calidad técnica de un activo: {QUALITY_GLYPH.aprobada} {QUALITY_LABEL.aprobada} o {QUALITY_GLYPH.rechazada} {QUALITY_LABEL.rechazada}.</p>
    </section>
  );
}
