import { fmtInt, list, plural } from '../../content/format';
import { STAGE_REGISTRY } from '../../content/stages';
import { CHECK_LABEL, contractModel, isContractVariant, type ColumnRow, type ContractModel } from '../../state/models/contract';
import { runFor } from '../../state/run';
import { Masked } from '../bits';
import { useGridNav } from './comparator/gridNav';
import '../../styles/views/contract.css';
import type { StageViewProps } from './types';

const PROBLEM_TEXT: Readonly<Record<ColumnRow['problem'], string>> = {
  ok: 'Cumple', missing: 'Falta la columna', 'type-changed': 'Cambió el tipo', undeclared: 'Columna no declarada', classification: 'Supera la clasificación',
};

function Verdict({ ok, text }: { ok: boolean; text?: string }) {
  return <span className={`dg-chip ${ok ? 't-verdadera' : 'o-deny'}`} data-ok={ok ? 'true' : 'false'}><b aria-hidden="true">{ok ? '✓' : '✗'}</b> {text ?? (ok ? 'Cumple' : 'Viola')}</span>;
}

/** Esquema prometido frente a esquema entregado: matriz con flechas; la columna de resultado es lo que oculta el candado. */
function SchemaGrid({ model, hidden }: { model: ContractModel; hidden: ReadonlySet<string> }) {
  const nav = useGridNav();
  const verdictHidden = hidden.has('contract:verdict');
  return (
    <div className="dg-table-wrap" role="region" aria-label="Esquema prometido frente a entregado" tabIndex={-1}>
      <table className="dg-table dg-ct-grid" role="grid" aria-label="Columnas prometidas y entregadas" data-testid="contract-schema" ref={nav.ref} onKeyDown={nav.onKeyDown}>
        <thead><tr><th scope="col">Columna</th><th scope="col">Prometido</th><th scope="col">Entregado</th><th scope="col">Clasificación entregada</th><th scope="col">Resultado</th></tr></thead>
        <tbody>
          {model.columns.map((c, r) => (
            <tr key={c.column} data-column={c.column} data-problem={verdictHidden ? undefined : c.problem}>
              <th scope="row" {...nav.cell(r, 0)}><code>{c.column}</code></th>
              <td {...nav.cell(r, 1)}>{c.promised}</td>
              <td {...nav.cell(r, 2)}>{c.delivered}</td>
              <td {...nav.cell(r, 3)}>{c.classification ?? '—'}</td>
              <td {...nav.cell(r, 4)}>{verdictHidden ? <Masked /> : <Verdict ok={c.problem === 'ok'} text={PROBLEM_TEXT[c.problem]} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Vista `contract`: contrato de datos frente a entrega, con las cuatro variantes del dominio (cumplido, finalidad violada, esquema roto
 * y nivel de servicio incumplido). El contrato es una promesa entre productor y consumidor: no es una política y no decide permisos.
 */
export function ContractView({ view, hidden }: StageViewProps) {
  const { label } = STAGE_REGISTRY.contract;
  const variant = isContractVariant(view.variant.id) ? view.variant.id : 'cumplido';
  const model = contractModel(variant, runFor(view.variant.scenario));
  const verdictHidden = hidden.has('contract:verdict');
  const nBad = model.violations.length;
  return (
    <div className="dg-ct" data-testid="contract-view" data-variant={model.variant}>
      <header className="dg-ct-head">
        <h3>{label}</h3>
        <span className="dg-fict" title="Los contratos de ejemplo son material didáctico ficticio, no una política">Contrato de ejemplo · ficticio</span>
      </header>
      <section className="dg-ct-sec" aria-labelledby="dg-ct-terms-h" data-testid="contract-terms">
        <h4 id="dg-ct-terms-h">Lo prometido · <code>{model.id}</code></h4>
        {hidden.has('contract:terms') ? <Masked /> : (
          <dl className="dg-ct-dl">
            <div><dt>Contrato</dt><dd>{model.label}</dd></div>
            <div><dt>Productor → consumidor</dt><dd><code>{model.producer}</code> → <code>{model.consumer}</code></dd></div>
            <div><dt>Finalidades</dt><dd>{list(model.checks.find((c) => c.id === 'purpose')?.promised.split(', ') ?? [])}</dd></div>
            <div><dt>Frescura máxima</dt><dd>{plural(model.freshnessTicks, 'tick', 'ticks')}</dd></div>
            <div><dt>Responsable</dt><dd><code>{model.responsible}</code></dd></div>
          </dl>
        )}
      </section>
      <section className="dg-ct-sec" aria-labelledby="dg-ct-del-h" data-testid="contract-delivery">
        <h4 id="dg-ct-del-h">Lo entregado</h4>
        {hidden.has('contract:delivery') ? <Masked /> : (
          <p>
            Finalidad de uso <code>{model.checks.find((c) => c.id === 'purpose')?.delivered}</code> · entrega en t = {fmtInt(model.deliveredAt)} con datos actualizados en t = {fmtInt(model.sourceUpdatedAt)} (edad {plural(model.ageTicks, 'tick', 'ticks')}).
          </p>
        )}
      </section>
      <section className="dg-ct-sec" aria-labelledby="dg-ct-schema-h">
        <h4 id="dg-ct-schema-h">Esquema</h4>
        {hidden.has('contract:delivery') ? <Masked /> : <SchemaGrid key={model.variant} model={model} hidden={hidden} />}
      </section>
      <section className="dg-ct-sec" aria-labelledby="dg-ct-checks-h" data-testid="contract-checks">
        <h4 id="dg-ct-checks-h">Comprobación del contrato</h4>
        {verdictHidden ? <Masked /> : (
          <>
            <ul className="dg-ct-checks">
              {model.checks.map((c) => (
                <li key={c.id} data-check={c.id} data-violated={c.violated ? 'true' : 'false'}>
                  <Verdict ok={!c.violated} /> <b>{CHECK_LABEL[c.id]}</b>: prometido {c.promised}; entregado {c.delivered}. <span className="muted">{c.detail}.</span>
                </li>
              ))}
            </ul>
            <p data-testid="contract-summary" data-violations={nBad}>
              <b aria-hidden="true">{nBad > 0 ? '⚠' : '✓'}</b> {nBad === 0 ? 'La entrega cumple el contrato.' : <>El contrato se viola: {plural(nBad, 'infracción', 'infracciones')}. Responde <code>{model.responsible}</code>.</>}
            </p>
            {model.use && (
              <p data-testid="contract-use"><b aria-hidden="true">⚠</b> Uso registrado en la ejecución ({model.use.requestId}): la decisión fue para <code>{model.use.decided ?? 'sin finalidad'}</code> y el uso, para <code>{model.use.used ?? 'sin finalidad'}</code>.</p>
            )}
          </>
        )}
        <p className="muted dg-ct-note">Un contrato no es una política: el motor decide si alguien puede leer; el contrato dice qué se prometió entregar. Pueden discrepar.</p>
      </section>
    </div>
  );
}
