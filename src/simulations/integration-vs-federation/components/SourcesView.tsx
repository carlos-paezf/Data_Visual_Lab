import { Tabs } from '../../../shared/ui/Tabs';
import { fmt, plural } from '../content/format';
import type { Source } from '../domain/types';
import { scenarioSources } from '../state/scenario';
import { useIvf } from '../state/store';
import { RelationTable } from './RelationTable';

const KIND_LABEL: Record<Source['kind'], string> = { postgresql: 'Base relacional', 'erp-sql': 'ERP con interfaz SQL', crm: 'CRM con API de objetos', rest: 'API REST', dwh: 'Almacén de datos' };

function Capability({ on, label, detail }: { on: boolean; label: string; detail?: string }) {
  return <li data-on={on ? 'true' : 'false'}><i className="glyph" aria-hidden="true">{on ? '✓' : '✕'}</i> {label}: <b>{on ? 'sí' : 'no'}</b>{on && detail ? <small> {detail}</small> : null}</li>;
}

/**
 * Explorador de las cuatro fuentes del escenario: motor simulado, capacidades del conector (lo que se puede delegar),
 * modelo de latencia y tablas con su versión y sus filas. Los conectores son simulados en memoria.
 */
export function SourcesView() {
  const selected = useIvf((s) => s.source);
  const set = useIvf((s) => s.set);
  const sources = scenarioSources();
  const src = sources.find((s) => s.id === selected) ?? sources[0];
  const cap = src.capabilities;
  return (
    <div className="sources" data-testid="sources-view">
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
