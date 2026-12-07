import { Tabs } from '../../../shared/ui/Tabs';
import { delegableNote } from '../content/conclusions';
import { fmt, plural } from '../content/format';
import type { Classification } from '../domain/security';
import type { Source } from '../domain/types';
import { capabilityRows, schemaRows } from '../state/explore';
import { scenarioSources } from '../state/scenario';
import { useIvf } from '../state/store';
import { RelationTable } from './RelationTable';

const KIND_LABEL: Record<Source['kind'], string> = { postgresql: 'Base relacional', 'erp-sql': 'ERP con interfaz SQL', crm: 'CRM con API de objetos', rest: 'API REST', dwh: 'Almacén de datos' };

/** Marca de clasificación: glifo y texto (el color no es la única señal). */
const CLASS_GLYPH: Record<Classification, string> = { pública: '○', interna: '□', confidencial: '◇', personal: '◆' };

function Capability({ on, label, detail }: { on: boolean; label: string; detail?: string }) {
  return <li data-on={on ? 'true' : 'false'}><i className="glyph" aria-hidden="true">{on ? '✓' : '✕'}</i> {label}: <b>{on ? 'sí' : 'no'}</b>{on && detail ? <small> {detail}</small> : null}</li>;
}

/**
 * Explorador de las cuatro fuentes del escenario: motor simulado, capacidades del conector (lo que se puede delegar),
 * modelo de latencia y tablas con su versión y sus filas. Los conectores son simulados en memoria.
 */
export function SourcesView({ hidden }: { hidden: ReadonlySet<string> }) {
  const selected = useIvf((s) => s.source);
  const set = useIvf((s) => s.set);
  const sources = scenarioSources();
  const src = sources.find((s) => s.id === selected) ?? sources[0];
  const cap = src.capabilities;
  const schema = schemaRows(src.id);
  const matrix = capabilityRows();
  const yn = (on: boolean) => <><i className="glyph" aria-hidden="true">{on ? '✓' : '✕'}</i> {on ? 'sí' : 'no'}</>;
  return (
    <div className="sources" data-testid="sources-view">
      <table className="mini matrix" data-testid="caps-matrix">
        <caption>Capacidades declaradas por cada conector simulado (lo que se puede delegar)</caption>
        <thead><tr><th scope="col">Fuente</th><th scope="col">Filtro</th><th scope="col">Proyección</th><th scope="col">Agregación</th><th scope="col">Join</th><th scope="col">Latencia simulada</th><th scope="col">Fila completa</th></tr></thead>
        <tbody>
          {matrix.map((r) => (
            <tr key={r.id} data-source={r.id}>
              <th scope="row">{r.name}</th>
              <td data-on={r.predicate ? 'true' : 'false'}>{yn(r.predicate)}{r.predicate ? <small> ({r.ops.join(' ')})</small> : null}</td>
              <td data-on={r.projection ? 'true' : 'false'}>{yn(r.projection)}</td>
              <td data-on={r.aggregation ? 'true' : 'false'}>{yn(r.aggregation)}</td>
              <td data-on={r.join ? 'true' : 'false'}>{yn(r.join)}</td>
              <td>{r.connectMs} ms + {String(r.perRowMs).replace('.', ',')} ms/fila</td>
              <td>{fmt(r.rowBytes)} B</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!hidden.has('text:delegable') && <p className="diff" data-testid="delegable-note">{delegableNote()}</p>}
      <Tabs items={sources.map((s) => ({ id: s.id, label: s.name, testId: `source-${s.id}` }))} value={src.id} onChange={(id) => set({ source: id })} label="Fuente" panelId="ivf-source-panel" className="tabs source-tabs" />
      <div id="ivf-source-panel" role="tabpanel" className="source-body" data-source={src.id}>
        <div className="source-info">
          <h3 data-testid="source-name">{src.name}</h3>
          <dl className="facts-list">
            <div><dt>Motor simulado</dt><dd data-testid="source-engine">{src.engine}</dd></div>
            <div><dt>Tipo</dt><dd>{KIND_LABEL[src.kind]}</dd></div>
            <div><dt>Latencia simulada</dt><dd>conexión {src.latency.connectMs} ms · {String(src.latency.perRowMs).replace('.', ',')} ms por fila</dd></div>
            <div><dt>Fila completa</dt><dd>{fmt(src.rowBytes)} B por la red</dd></div>
          </dl>
          <ul className="caps" aria-label="Capacidades del conector (lo que se puede delegar)">
            <Capability on={cap.predicate} label="Filtro" detail={`(${cap.ops.join(' ')})`} />
            <Capability on={cap.projection} label="Proyección" />
            <Capability on={cap.aggregation} label="Agregación" />
            <Capability on={cap.join} label="Join" />
          </ul>
        </div>
        <div className="source-tables">
          <table className="mini schema" data-testid="schema-table">
            <caption>Esquema de {src.name}: tipos, nombre canónico y clasificación</caption>
            <thead><tr><th scope="col">Tabla</th><th scope="col">Columna</th><th scope="col">Tipo</th><th scope="col">Nombre canónico</th><th scope="col">Clasificación</th></tr></thead>
            <tbody>
              {schema.map((c) => (
                <tr key={`${c.table}.${c.column}`} data-column={c.column} data-class={c.classification}>
                  <td>{c.table}</td><td>{c.column}</td><td>{c.type === 'number' ? 'número' : 'texto'}</td><td>{c.canonical ?? '—'}</td>
                  <td className="cls"><i className="glyph" aria-hidden="true">{CLASS_GLYPH[c.classification]}</i> {c.classification}{c.classification === 'personal' ? ' (dato personal)' : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {src.tables.map((t) => (
            <section key={t.name} aria-label={`Tabla ${t.name}`} data-testid={`table-${src.id}-${t.name}`}>
              <h4>{t.name} <small>versión {t.version} · {plural(t.rows.length, 'fila', 'filas')} · clave {t.key}</small></h4>
              <RelationTable rel={{ columns: t.columns, rows: t.rows }} caption={`Tabla ${t.name} de ${src.name}`} limit={10} />
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
