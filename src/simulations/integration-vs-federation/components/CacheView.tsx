import { cacheNote } from '../content/conclusions';
import { fmt, fmtMs, plural } from '../content/format';
import type { CacheOutcome } from '../domain/cache';
import { CACHE_POLICIES, CACHE_REQUESTS, cacheFor, MATERIALIZATIONS, materializationFor, TTL_RANGE } from '../state/operate';
import { useIvf } from '../state/store';

/** Glifo de cada resultado de la caché: el texto siempre acompaña al glifo (el color no es el único canal). */
const OUTCOME_GLYPH: Record<CacheOutcome, string> = {
  'sin caché': '○', fallo: '✕', acierto: '✓', 'acierto desactualizado': '▲', expirada: '◐', invalidada: '↻', denegada: '⊗',
};
const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;
const versions = (v: Readonly<Record<string, number>>): string => Object.entries(v).map(([k, n]) => `${k} v${n}`).join(', ') || '—';
const who = (at: number): string => CACHE_REQUESTS.find((r) => r.at === at)?.principal.name ?? '';

/**
 * Capítulo 10: caché y materialización con reloj simulado. Línea de tiempo de aciertos, expiraciones, invalidaciones y datos
 * viejos servidos (`simulateCache`) y consultas sobre una materialización ninguna, parcial o completa (`simulateMaterialization`).
 */
export function CacheView({ hidden }: { hidden: ReadonlySet<string> }) {
  const policy = useIvf((s) => s.cachePolicy);
  const ttl = useIvf((s) => s.cacheTtl);
  const mode = useIvf((s) => s.materialization);
  const set = useIvf((s) => s.set);
  const sim = cacheFor(policy, ttl);
  const mat = materializationFor(mode);
  const last = Math.max(...sim.events.map((e) => e.at), 1);
  return (
    <div className="cache operate" data-testid="cache-view" data-policy={policy}>
      <div className="join-controls" role="group" aria-label="Parámetros de la caché">
        <div className="segmented" role="group" aria-label="Política de caché">
          {CACHE_POLICIES.map((p) => (
            <button key={p.id} type="button" className={policy === p.id ? 'on' : ''} aria-pressed={policy === p.id} data-testid={`cpol-${p.id}`} onClick={() => set({ cachePolicy: p.id })}>{p.label}</button>
          ))}
        </div>
        <label>TTL: <output data-testid="cache-ttl-value">{ttl} s</output>
          <input type="range" min={TTL_RANGE.min} max={TTL_RANGE.max} step={TTL_RANGE.step} value={ttl} data-testid="cache-ttl" aria-valuetext={`${ttl} segundos`} onChange={(e) => set({ cacheTtl: Number(e.target.value) })} />
        </label>
        <div className="segmented" role="group" aria-label="Materialización">
          {MATERIALIZATIONS.map((m) => (
            <button key={m.id} type="button" className={mode === m.id ? 'on' : ''} aria-pressed={mode === m.id} data-testid={`cmat-${m.id}`} onClick={() => set({ materialization: m.id })}>Materialización {m.label.toLowerCase()}</button>
          ))}
        </div>
      </div>

      {!hidden.has('cache:timeline') && (
        <section className="pl-card wide" aria-label="Línea de tiempo de la caché">
          <h3>Línea de tiempo <small>reloj simulado · la tienda en línea recibe T007 en t = 60 s</small></h3>
          <ol className="timeline" aria-hidden="true" data-testid="cache-strip">
            {sim.events.map((e, i) => (
              <li key={i} data-outcome={e.outcome} style={{ left: `${(e.at / last) * 100}%` }}><i className="glyph">{OUTCOME_GLYPH[e.outcome]}</i><span>{secs(e.at)}</span></li>
            ))}
          </ol>
          <div className="rel-wrap">
            <table className="mini counts timeline-table" data-testid="cache-timeline">
              <caption>Consultas en orden de tiempo, con política «{CACHE_POLICIES.find((p) => p.id === policy)?.label}»</caption>
              <thead><tr><th scope="col">Instante</th><th scope="col">Consulta de</th><th scope="col">Resultado</th><th scope="col">Transacc.</th><th scope="col">Ventas</th><th scope="col">Versiones servidas</th><th scope="col">Datos viejos</th><th scope="col">Latencia <small>(estimado por el modelo)</small></th><th scope="col">Bytes por la red</th></tr></thead>
              <tbody>
                {sim.events.map((e, i) => (
                  <tr key={i} data-outcome={e.outcome} data-stale={e.stale ? 'true' : 'false'}>
                    <th scope="row">{secs(e.at)}</th><td className="txt">{who(e.at)}</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{OUTCOME_GLYPH[e.outcome]}</i> {e.outcome}</td>
                    <td>{e.total ? e.total.transacciones : '—'}</td><td>{e.total ? fmt(e.total.ventas) : '—'}</td>
                    <td className="txt">{versions(e.servedVersions)}</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{e.stale ? '▲' : '·'}</i> {e.stale ? 'sí' : 'no'}</td>
                    <td>{fmtMs(e.latencyMs)} ms</td><td>{fmt(e.bytes)} B</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="facts" data-testid="cache-summary">
            <div><dt>Aciertos</dt><dd data-testid="cache-hits">{sim.hits}</dd></div>
            <div><dt>Consultas a las fuentes</dt><dd data-testid="cache-misses">{sim.misses}</dd></div>
            <div><dt>Denegadas</dt><dd data-testid="cache-denied">{sim.denied}</dd></div>
            <div><dt>Datos viejos servidos</dt><dd data-testid="cache-stale">{sim.staleServed}</dd></div>
            <div><dt>Latencia total <small>(estimado por el modelo)</small></dt><dd>{fmtMs(sim.totalLatencyMs)} ms</dd></div>
            <div><dt>Bytes por la red <small>(observado)</small></dt><dd data-testid="cache-bytes">{fmt(sim.totalBytes)} B</dd></div>
          </dl>
        </section>
      )}

      {!hidden.has('cache:materialization') && (
        <section className="pl-card wide" aria-label="Materialización">
          <h3>Materialización {MATERIALIZATIONS.find((m) => m.id === mode)?.label.toLowerCase()} <small>refrescos en t = 0 s y t = 80 s</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="mat-table">
              <caption>Consultas sobre la materialización elegida</caption>
              <thead><tr><th scope="col">Consulta en</th><th scope="col">Último refresco</th><th scope="col">Transacc.</th><th scope="col">Ventas</th><th scope="col">Bytes en la consulta</th><th scope="col">Datos viejos</th><th scope="col">Nota</th></tr></thead>
              <tbody>
                {mat.map((m) => (
                  <tr key={m.at} data-stale={m.stale ? 'true' : 'false'}>
                    <th scope="row">{secs(m.at)}</th><td>{m.refreshedAt === null ? 'ninguno' : secs(m.refreshedAt)}</td><td>{m.total.transacciones}</td><td>{fmt(m.total.ventas)}</td>
                    <td data-testid={`mat-${m.at}-bytes`}>{fmt(m.queryBytes)} B</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{m.stale ? '▲' : '·'}</i> {m.stale ? 'sí' : 'no'}</td><td className="txt">{m.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="mat-summary">
              <caption>Los tres modos con la misma secuencia de consultas</caption>
              <thead><tr><th scope="col">Modo</th><th scope="col">Bytes en las consultas</th><th scope="col">Consultas con datos viejos</th></tr></thead>
              <tbody>
                {MATERIALIZATIONS.map((m) => {
                  const ev = materializationFor(m.id);
                  return (
                    <tr key={m.id} data-mode={m.id} aria-current={m.id === mode ? 'true' : undefined}>
                      <th scope="row">{m.label}{m.id === mode ? ' (elegida)' : ''}</th>
                      <td data-testid={`mat-${m.id}-total`}>{fmt(ev.reduce((a, x) => a + x.queryBytes, 0))} B</td>
                      <td>{plural(ev.filter((x) => x.stale).length, 'consulta', 'consultas')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('text:cache') && <p className="diff wide" data-testid="cache-note">{cacheNote(sim, policy, ttl, mat, mode)}</p>}
    </div>
  );
}
