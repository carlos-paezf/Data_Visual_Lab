import { joinsNote } from '../content/conclusions';
import { fmt, fmtMs, fmtValue, joinStrategyLabel, spanishStrategies, systemLabel } from '../content/format';
import type { JoinOutcome } from '../domain/joins';
import { JOIN_STRATEGIES, joinCaseInfos, joinCompareFor, joinFor } from '../state/explore';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';
import { RelationTable } from './RelationTable';

const KIND_TEXT: Record<string, string> = { '1:1': 'uno a uno', '1:N': 'uno a muchos', 'N:1': 'muchos a uno', 'N:M': 'muchos a muchos', none: 'sin claves en común' };

function Stats({ o }: { o: JoinOutcome }) {
  const s = o.stats;
  const item = (label: string, value: string | number, id: string) => <div key={id}><dt>{label}</dt><dd data-testid={`js-${id}`}>{typeof value === 'number' ? fmt(value) : value}</dd></div>;
  return (
    <dl className="facts-list stats" data-testid="join-stats">
      {item('Filas izquierda', s.leftRows, 'left')}{item('Filas derecha', s.rightRows, 'right')}{item('Filas del resultado', s.resultRows, 'result')}
      {item('Izquierda emparejada', s.matchedLeft, 'matched-left')}{item('Derecha emparejada', s.matchedRight, 'matched-right')}
      {item('Huérfanas izquierda', s.orphansLeft, 'orphans-left')}{item('Huérfanas derecha', s.orphansRight, 'orphans-right')}
      {item('Claves nulas (izq. / der.)', `${s.nullKeysLeft} / ${s.nullKeysRight}`, 'nulls')}
      {item('Claves repetidas (izq. / der.)', `${s.duplicateKeysLeft} / ${s.duplicateKeysRight}`, 'duplicates')}
      {item('Cardinalidad', `${s.cardinality} (${KIND_TEXT[s.cardinality]})`, 'cardinality')}
      {item('Multiplicación de filas', String(Math.round(s.fanOut * 100) / 100).replace('.', ','), 'fanout')}
    </dl>
  );
}

/**
 * Capítulo 8: visualizador de joins distribuidos. Elige un caso, el tipo de join y la estrategia; muestra qué viaja, dónde
 * corre el join, el resultado, las cardinalidades y los pares emparejados. Todo lo calcula `planJoin` del dominio. Broadcast y
 * shuffle son variantes ilustrativas: las particiones son lógicas, no hay un ejecutor distribuido real.
 */
export function JoinsView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const caseId = useIvf((s) => s.joinCase);
  const strategy = useIvf((s) => s.joinStrategy);
  const partitions = useIvf((s) => s.partitions);
  const set = useIvf((s) => s.set);
  const setJoin = useIvf((s) => s.setJoin);
  const cases = joinCaseInfos();
  const info = cases.find((c) => c.id === caseId) ?? cases[0];
  const { outcome, error } = joinFor(info.id, view.join, strategy, partitions);
  const compare = joinCompareFor(info.id, view.join, partitions);
  const partitioned = strategy === 'broadcast' || strategy === 'repartition';
  return (
    <div className="joins" data-testid="joins-view" data-case={info.id}>
      <div className="join-controls" role="group" aria-label="Parámetros del join">
        <label>Caso <select value={info.id} data-testid="join-case" onChange={(e) => set({ joinCase: e.target.value })}>
          {cases.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select></label>
        <div className="segmented" role="group" aria-label="Tipo de join">
          {(['left', 'inner'] as const).map((t) => (
            <button key={t} type="button" className={view.join === t ? 'on' : ''} aria-pressed={view.join === t} data-testid={`jv-${t}`} onClick={() => setJoin(t)}>{t.toUpperCase()}</button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Estrategia de join">
          {JOIN_STRATEGIES.map((s) => (
            <button key={s.id} type="button" className={strategy === s.id ? 'on' : ''} aria-pressed={strategy === s.id} data-testid={`jstrat-${s.id}`} onClick={() => set({ joinStrategy: s.id })}>{s.label}</button>
          ))}
        </div>
        {partitioned && (
          <label>Particiones: <output data-testid="join-partitions-value">{partitions}</output>
            <input type="range" min={1} max={8} step={1} value={partitions} data-testid="join-partitions-range" aria-valuetext={`${partitions} particiones`} onChange={(e) => set({ partitions: Number(e.target.value) })} />
          </label>
        )}
      </div>

      {error && <p className="join-error" role="alert" data-testid="join-error"><i className="glyph" aria-hidden="true">✕</i> {spanishStrategies(error)}</p>}

      {outcome && (
        <>
          <section className="pl-card" aria-label="Resumen del join">
            <dl className="facts-list" data-testid="join-summary">
              <div><dt>Pedida</dt><dd data-testid="join-requested">{joinStrategyLabel(outcome.requested)}</dd></div>
              <div><dt>Aplicada</dt><dd data-testid="join-used" data-fallback={outcome.fallback ? 'true' : 'false'}>{joinStrategyLabel(outcome.used)}{outcome.fallback ? ' (alternativa)' : ''}</dd></div>
              <div><dt>El join corre en</dt><dd data-testid="join-system">{systemLabel(outcome.joinSystem)}</dd></div>
              <div><dt>Bytes por la red</dt><dd data-testid="join-ext-bytes">{fmt(outcome.totals.externalBytes)} B</dd></div>
              <div><dt>Bytes internos</dt><dd data-testid="join-int-bytes">{fmt(outcome.totals.internalBytes)} B</dd></div>
              <div><dt>Solicitudes</dt><dd data-testid="join-requests">{fmt(outcome.totals.requests)}</dd></div>
              <div><dt>Tiempo</dt><dd>{fmtMs(outcome.totals.estimatedMs)} ms <small>(estimado por el modelo)</small></dd></div>
            </dl>
          </section>

          {!hidden.has('joins:transfers') && (
            <section className="pl-card wide" aria-label="Transferencias del join">
              <h3>Qué viaja <small>observado: lo cuenta el dominio</small></h3>
              <div className="rel-wrap">
                <table className="mini counts" data-testid="join-transfers">
                  <caption>Transferencias de la estrategia elegida</caption>
                  <thead><tr><th scope="col">N.º</th><th scope="col">Qué</th><th scope="col">Desde → hacia</th><th scope="col">Filas</th><th scope="col">Col.</th><th scope="col">Bytes</th><th scope="col">Solicitudes</th><th scope="col">Alcance</th></tr></thead>
                  <tbody>
                    {outcome.transfers.length ? outcome.transfers.map((t) => (
                      <tr key={t.step} data-scope={t.scope}>
                        <td>{t.step}</td><td className="txt">{t.what}</td><td className="txt">{systemLabel(t.from)} → {systemLabel(t.to)}</td><td>{fmt(t.rows)}</td><td>{t.columns}</td><td>{fmt(t.bytes)} B</td><td>{t.requests}</td>
                        <td className="txt">{t.scope === 'external' ? 'red' : 'interno'}</td>
                      </tr>
                    )) : <tr><td className="txt" colSpan={8}>Nada viaja: las dos relaciones ya están donde corre el join.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {!hidden.has('joins:transfers') && compare.length > 0 && (
            <section className="pl-card wide" aria-label="Comparación de estrategias">
              <h3>Las seis estrategias <small>misma entrada</small></h3>
              <div className="rel-wrap">
                <table className="mini counts" data-testid="join-compare">
                  <caption>Comparación de estrategias con el mismo caso y tipo de join</caption>
                  <thead><tr><th scope="col">Estrategia</th><th scope="col">Aplicada</th><th scope="col">Corre en</th><th scope="col">Bytes por la red</th><th scope="col">Bytes internos</th><th scope="col">Solicitudes</th><th scope="col">Tiempo <small>(estimado por el modelo)</small></th><th scope="col">Filas</th></tr></thead>
                  <tbody>
                    {compare.map((c) => (
                      <tr key={c.requested} data-strategy={c.requested} data-fallback={c.fallback ? 'true' : 'false'} aria-current={c.requested === strategy ? 'true' : undefined}>
                        <th scope="row">{joinStrategyLabel(c.requested)}{c.requested === strategy ? ' (elegida)' : ''}</th><td className="txt">{joinStrategyLabel(c.used)}</td><td className="txt">{systemLabel(c.joinSystem)}</td>
                        <td data-testid={`jc-${c.requested}-bytes`}>{fmt(c.totals.externalBytes)} B</td><td>{fmt(c.totals.internalBytes)} B</td><td>{c.totals.requests}</td>
                        <td>{fmtMs(c.totals.estimatedMs)} ms</td><td>{c.stats.resultRows}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {!hidden.has('joins:stats') && (
            <>
              <section className="pl-card" aria-label="Cardinalidades">
                <h3>Cardinalidades y claves</h3>
                <Stats o={outcome} />
                <table className="mini counts" data-testid="join-perkey">
                  <caption>Filas por clave</caption>
                  <thead><tr><th scope="col">Clave</th><th scope="col">Izq.</th><th scope="col">Der.</th><th scope="col">Resultado</th></tr></thead>
                  <tbody>
                    {outcome.stats.perKey.map((k, i) => (
                      <tr key={i} data-null={k.key === null ? 'true' : 'false'}><th scope="row">{k.key === null ? 'NULL (no empareja)' : String(k.key)}</th><td>{k.leftRows}</td><td>{k.rightRows}</td><td>{k.resultRows}</td></tr>
                    ))}
                  </tbody>
                </table>
              </section>
              <section className="pl-card" aria-label="Pares emparejados">
                <h3>Pares emparejados <small>{outcome.pairs.length}</small></h3>
                <ol className="pairs" data-testid="join-pairs">
                  {outcome.pairs.slice(0, 12).map((p, i) => (
                    <li key={i} data-matched={p.rightIndex === null ? 'false' : 'true'}>
                      <i className="glyph" aria-hidden="true">{p.rightIndex === null ? '○' : '✓'}</i> izquierda {p.leftIndex + 1} ({fmtValue(p.key)}) {p.rightIndex === null ? 'sin pareja: se conserva con NULL' : `con derecha ${p.rightIndex + 1}`}
                    </li>
                  ))}
                </ol>
                {outcome.pairs.length > 12 && <p className="muted note">Se muestran 12 de {outcome.pairs.length} pares.</p>}
              </section>
              <section className="pl-card wide" aria-label="Resultado del join">
                <RelationTable rel={outcome.result} caption={`Resultado del ${view.join.toUpperCase()} JOIN`} limit={8} testId="join-result" />
              </section>
            </>
          )}

          {outcome.partitions && (
            <section className="pl-card" aria-label="Particiones">
              <h3>Particiones <small>lógicas, ilustrativas</small></h3>
              <table className="mini counts" data-testid="join-partitions">
                <caption>Filas por partición</caption>
                <thead><tr><th scope="col">Partición</th><th scope="col">Izq.</th><th scope="col">Der.</th><th scope="col">Resultado</th></tr></thead>
                <tbody>{outcome.partitions.map((p) => <tr key={p.index}><th scope="row">{p.index}</th><td>{p.leftRows}</td><td>{p.rightRows}</td><td>{p.resultRows}</td></tr>)}</tbody>
              </table>
            </section>
          )}

          {!hidden.has('text:joins') && (
            <p className="diff wide" data-testid="join-note"><b>{info.title}.</b> {info.description} {joinsNote(outcome)}</p>
          )}
        </>
      )}
    </div>
  );
}
